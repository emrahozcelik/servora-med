import { createHash } from 'node:crypto';
import { AppError } from '../../errors/index.js';
import type { JobCard, VisitCycleRef } from './types.js';
import { readVisitSource } from './visit-cycle.js';
import type { PoolClient } from 'pg';
import { boundedTrimmedString, isoInstant, requireActionId, validation } from './validation.js';

const reasons = new Set(['CUSTOMER_REQUEST', 'CUSTOMER_UNAVAILABLE', 'AWAITING_EVALUATION',
  'STAFF_AVAILABILITY', 'ROUTE_PLAN', 'EARLIER_ATTENTION', 'OTHER']);
const fields = new Set(['clientActionId', 'expectedVersion', 'contextId', 'selectedAt', 'reason', 'explanation']);

export function parseTimePreference(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !fields.has(key))) throw validation('body');
  const { clientActionId, expectedVersion, contextId, selectedAt, reason, explanation } = body as Record<string, unknown>;
  if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion)
    || expectedVersion < 1 || expectedVersion > 2147483647) {
    throw validation('expectedVersion');
  }
  if (typeof contextId !== 'string' || !/^[0-9a-f]{64}$/.test(contextId)) throw validation('contextId');
  if (reason != null && (typeof reason !== 'string' || !reasons.has(reason))) throw validation('reason');
  if (reason !== 'OTHER' && explanation != null) throw validation('explanation');
  const note = reason === 'OTHER' ? boundedTrimmedString(explanation, 'explanation', 1, 240) : null;
  if (note?.includes('\0')) throw validation('explanation');
  return { clientActionId: requireActionId(clientActionId), expectedVersion, contextId,
    selectedAt: isoInstant(selectedAt, 'selectedAt'), reason: reason ?? null, explanation: note };
}

type TimeContext = {
  jobCardId: string; jobCardVersion: number; visitCycle: VisitCycleRef | null;
  policyVersion: number; assignedTo: string; type: string; timezone: string;
  targetDays: number | null; scheduledAt: string; scheduledEndsAt: string;
};

// Rebuild the v1 key order explicitly: jsonb does not preserve object order.
export function timeContextId(org: string, source: string, signature: string, calendar: boolean, c: TimeContext) {
  const context = {
    jobCardId: c.jobCardId, jobCardVersion: c.jobCardVersion,
    visitCycle: c.visitCycle && { id: c.visitCycle.id, version: c.visitCycle.version },
    policyVersion: c.policyVersion, assignedTo: c.assignedTo, type: c.type, timezone: c.timezone,
    targetDays: c.targetDays, scheduledAt: c.scheduledAt, scheduledEndsAt: c.scheduledEndsAt,
  };
  return createHash('sha256').update(JSON.stringify([
    'D03-6/v1', org, source, signature, calendar, context,
  ])).digest('hex');
}

export type DraftTimePreference = {
  savedVersion: number;
  suggestion: TimeContext & { contextId: string; verifiedAt: string };
  selectedAt: string;
  reason: string | null;
  explanation: string | null;
};

export async function recordPreference(client: PoolClient, org: string, activity: string, p: DraftTimePreference) {
  await client.query(`INSERT INTO draft_time_preferences
    (organization_id,job_card_id,staff_id,saved_version,activity_id,suggestion,selected_at,reason,explanation)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [org, p.suggestion.jobCardId, p.suggestion.assignedTo, p.savedVersion, activity, p.suggestion,
    p.selectedAt, p.reason, p.explanation]);
}

// Read only the completed command, never the latest preference for the card.
// Missing and still in flight are indistinguishable on a read-only snapshot.
export async function preferenceReceipt(client: PoolClient, org: string, id: string, staff: string, action: string) {
  const { rows } = await client.query<{ preference: DraftTimePreference }>(
    `SELECT response_body->'preference' AS preference FROM processed_actions
     WHERE organization_id=$1 AND user_id=$2::uuid AND client_action_id=$3
       AND operation_key='DRAFT_TIME_PREFERENCE' AND status='completed'
       AND response_body->>'jobCardId'=$4
       AND response_body#>>'{preference,suggestion,jobCardId}'=$4
       AND response_body#>>'{preference,suggestion,assignedTo}'=$2::uuid::text
       AND response_body->'jobCardVersion'=response_body#>'{preference,savedVersion}'`,
    [org, staff, action, id]);
  const saved = rows[0]?.preference;
  if (!saved) return null;
  const { savedVersion, selectedAt, reason, explanation, suggestion } = saved;
  return { savedVersion, selectedAt, reason, explanation, contextId: suggestion.contextId };
}

export async function lastPreference(client: PoolClient, org: string, id: string, staff: string,
  forSubmission = false): Promise<DraftTimePreference | null> {
  const { rows } = await client.query(`SELECT saved_version, suggestion, selected_at, reason, explanation
    FROM draft_time_preferences WHERE organization_id=$1 AND job_card_id=$2 AND staff_id=$3
    ${forSubmission ? `AND saved_version > COALESCE((SELECT max(submitted_version)
      FROM job_card_meeting_submissions WHERE organization_id=$1 AND job_card_id=$2),0)` : ''}
    ORDER BY saved_version DESC LIMIT 1`, [org, id, staff]);
  const row = rows[0];
  return row ? { savedVersion: row.saved_version, suggestion: row.suggestion,
    selectedAt: row.selected_at.toISOString(), reason: row.reason, explanation: row.explanation } : null;
}

// The card is locked. Confirmation may have advanced its version since the
// selection. Validate the original context against the confirmed effect,
// without replacing the displayed slot with a newly computed one.
export async function submissionPreference(client: PoolClient, job: JobCard, signature: string) {
  const choice = await lastPreference(client, job.organizationId, job.id, job.assignedTo, true);
  if (!choice) return null;
  const { source, target } = await readVisitSource(client, job, true);
  const shown = choice.suggestion;
  // v1 hashes the Calendar flag but does not store it separately. Verify the
  // historical binding in either mode. Availability uses today's actual mode.
  if (choice.savedVersion > job.version || shown.visitCycle?.id !== target?.id
    || shown.visitCycle?.version !== target?.version
    || ![false, true].some(calendar =>
      timeContextId(job.organizationId, source, signature, calendar, shown) === shown.contextId)) {
    throw new AppError('VERSION_CONFLICT', 409, 'Takip zamanı tercihini yenileyin.');
  }
  return choice;
}
