import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { canonicalScheduledEnd } from './job-card-duration.js';
import { boundedTrimmedString, isoInstant, uuidString, validation } from './validation.js';

export const ROUTINE_START_OPERATION = 'INDEPENDENT_ROUTINE_START';

export function parseRoutineStart(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw validation('body');
  const input = body as Record<string, unknown>;
  const v2 = input.commandVersion === 2;
  const fields = ['clientActionId', 'purpose', 'assignedTo', 'scheduledAt', 'reviewId',
    ...(v2 ? ['commandVersion'] : ['reason', 'confirmIndependent'])];
  if (Object.keys(input).some(key => !fields.includes(key))) throw validation('body');
  if (!v2 && input.confirmIndependent !== true) throw validation('confirmIndependent');
  if (typeof input.reviewId !== 'string' || !/^[0-9a-f]{64}$/.test(input.reviewId)) throw validation('reviewId');
  const purpose = boundedTrimmedString(input.purpose, 'purpose', 1, 255).normalize('NFC').replace(/\s+/gu, ' ');
  const identity = {
    clientActionId: uuidString(input.clientActionId, 'clientActionId').toLowerCase(),
    purpose: boundedTrimmedString(purpose, 'purpose', 1, 255),
  };
  const reason = v2 ? undefined : boundedTrimmedString(input.reason, 'reason', 1, 1000);
  const plan = {
    assignedTo: uuidString(input.assignedTo, 'assignedTo').toLowerCase(),
    scheduledAt: isoInstant(input.scheduledAt, 'scheduledAt'),
  };
  // The unversioned property order is part of the persisted request hash.
  if (reason !== undefined) {
    return { ...identity, reason, ...plan, confirmIndependent: true as const, reviewId: input.reviewId };
  }
  return { commandVersion: 2 as const, ...identity, ...plan, reviewId: input.reviewId };
}

export type RoutineStart = ReturnType<typeof parseRoutineStart>;
export function routineStartHash(customerId: string, command: RoutineStart) {
  return createHash('sha256').update(JSON.stringify([ROUTINE_START_OPERATION, customerId, command])).digest('hex');
}

function corrupt(): never {
  throw new AppError('MEETING_SOURCE_INTEGRITY_VIOLATION', 500, 'Bağımsız rutin başlangıcı doğrulanamadı.');
}

// A dump can lose either side before triggers are restored. Ordinary marked
// roots predate this command and have neither an independent payload nor a receipt.
// Customer review only reads committed results, excluding its own in-flight claim.
export async function assertRoutineStartEvidence(db: Pick<PoolClient, 'query'>,
  scope?: { organizationId: string; customerId: string }) {
  const { rows } = await db.query(`WITH starts AS (
      SELECT a.organization_id, a.actor_id, a.client_action_id, a.job_card_id, a.event_type,
        a.new_value, a.metadata, j.customer_id, j.created_by, j.type, j.source_job_card_id, j.engagement_kind,
        schedule.*, assignment.valid AS assigned
      FROM job_card_activity_logs a LEFT JOIN job_cards j
        ON j.organization_id=a.organization_id AND j.id=a.job_card_id
      CROSS JOIN LATERAL (
        SELECT count(*)=1 AND bool_and((s.revision_no=1 AND s.source='CREATE' AND s.created_by=a.actor_id
            AND s.scheduled_at=date_trunc('milliseconds',s.scheduled_at)
            AND s.scheduled_ends_at=date_trunc('milliseconds',s.scheduled_ends_at)) IS TRUE) AS scheduled,
          min(s.scheduled_at) AS initial_start, min(s.scheduled_ends_at) AS initial_end
        FROM job_card_schedule_revisions s WHERE s.organization_id=a.organization_id
          AND s.job_card_id=a.job_card_id AND (s.revision_no=1 OR s.source='CREATE')
      ) schedule
      CROSS JOIN LATERAL (
        SELECT count(*)=1 AND bool_and((h.from_user_id IS NULL AND h.changed_by=a.actor_id
          AND h.to_user_id::text=a.new_value->>'assignedTo') IS TRUE) AS valid
        FROM job_card_assignment_history h WHERE h.organization_id=a.organization_id
          AND h.job_card_id=a.job_card_id AND h.source='CREATE'
      ) assignment
      WHERE a.metadata ? 'independentRoutine'
        ${scope ? 'AND a.organization_id=$2 AND j.customer_id=$3' : ''}
    ), receipts AS (
      SELECT * FROM processed_actions WHERE operation_key=$1
        ${scope ? "AND organization_id=$2 AND response_body->>'customerId'=$3::uuid::text" : ''}
    )
    SELECT a.*, p.status, p.status_code, p.completed_at, p.response_body, p.request_hash,
      p.user_id AS receipt_actor, p.client_action_id AS receipt_key,
      CASE WHEN p.response_body->>'source'='ROUTINE_NOT_STARTED' THEN EXISTS (
        SELECT 1 FROM job_card_activity_logs e WHERE e.organization_id=p.organization_id
          AND e.actor_id=p.user_id AND e.client_action_id=p.client_action_id
          AND e.event_type='JOB_CREATED' AND e.metadata ? 'independentRoutine'
      ) END AS has_creation
    FROM starts a FULL JOIN receipts p ON p.organization_id=a.organization_id
      AND p.user_id=a.actor_id AND p.client_action_id=a.client_action_id`,
  scope ? [ROUTINE_START_OPERATION, scope.organizationId, scope.customerId] : [ROUTINE_START_OPERATION]);
  for (const row of rows) {
    if (row.response_body?.source === 'ROUTINE_NOT_STARTED') {
      // Only a V2 negative receipt may stand alone. Never accept a
      // rewritten receipt alongside a real JOB_CREATED event.
      if (row.has_creation || row.job_card_id !== null || row.status !== 'completed' || row.status_code !== 200 || !row.completed_at) corrupt();
      const { actorId, customerId, source, ...raw } = row.response_body;
      let closed: RoutineStart;
      try {
        closed = parseRoutineStart(raw);
        if (uuidString(customerId, 'customerId').toLowerCase() !== customerId) corrupt();
      } catch { corrupt(); }
      if (!('commandVersion' in closed) || closed.commandVersion !== 2 || actorId !== row.receipt_actor
        || closed.clientActionId !== row.receipt_key || !isDeepStrictEqual(raw, closed)
        || row.request_hash !== routineStartHash(customerId, closed)) corrupt();
      continue;
    }
    if (row.event_type !== 'JOB_CREATED' || !row.customer_id || row.actor_id !== row.created_by
      || row.type !== 'SALES_MEETING' || row.source_job_card_id !== null || row.engagement_kind !== 'CUSTOMER_VISIT'
      || row.status !== 'completed' || row.status_code !== 200 || !row.completed_at) corrupt();
    const raw = row.metadata.independentRoutine;
    let command: RoutineStart;
    try { command = parseRoutineStart(raw); } catch { corrupt(); }
    // Compare only the two creation records. Later moves and transfers are legitimate.
    const end = canonicalScheduledEnd('SALES_MEETING', command.scheduledAt);
    if (!row.scheduled || !row.assigned || !end
      || !isDeepStrictEqual(row.initial_start, new Date(command.scheduledAt))
      || !isDeepStrictEqual(row.initial_end, new Date(end))
      || !isDeepStrictEqual(raw, command) || command.clientActionId !== row.client_action_id
      || row.request_hash !== routineStartHash(row.customer_id, command)
      || !isDeepStrictEqual(row.metadata.engSource, { version: 1, kind: 'ROUTINE_START',
        customerId: row.customer_id, engagementKind: 'CUSTOMER_VISIT' })
      || !isDeepStrictEqual(row.new_value, { status: 'NEW', version: 1, assignedTo: command.assignedTo,
        scheduledAt: command.scheduledAt, engagementKind: 'CUSTOMER_VISIT' })
      || !isDeepStrictEqual(row.response_body, { jobCardId: row.job_card_id, customerId: row.customer_id,
        actorId: row.actor_id, source: 'ROUTINE_ROOT', ...command })) corrupt();
  }
}
