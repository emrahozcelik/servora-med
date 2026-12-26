import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { ACTIVE_JOB_CARD_STATUSES, type JobCardActor } from './types.js';
import type { Visit } from './meeting-source.js';
import { readVisitSources, supportsRoutineReview } from './visit-cycle.js';
import { boundedTrimmedString, isoInstant, uuidString, validation } from './validation.js';

export function parseRoutineStart(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw validation('body');
  const input = body as Record<string, unknown>;
  const fields = ['clientActionId', 'purpose', 'reason', 'assignedTo', 'scheduledAt', 'confirmIndependent', 'reviewId'];
  if (Object.keys(input).some(key => !fields.includes(key))) throw validation('body');
  if (input.confirmIndependent !== true) throw validation('confirmIndependent');
  if (typeof input.reviewId !== 'string' || !/^[0-9a-f]{64}$/.test(input.reviewId)) throw validation('reviewId');
  return {
    clientActionId: uuidString(input.clientActionId, 'clientActionId').toLowerCase(),
    purpose: boundedTrimmedString(input.purpose, 'purpose', 1, 255).normalize('NFC').replace(/\s+/gu, ' '),
    reason: boundedTrimmedString(input.reason, 'reason', 1, 1000),
    assignedTo: uuidString(input.assignedTo, 'assignedTo').toLowerCase(),
    scheduledAt: isoInstant(input.scheduledAt, 'scheduledAt'),
    confirmIndependent: true, reviewId: input.reviewId,
  };
}

export type RoutineStart = ReturnType<typeof parseRoutineStart>;
type Plan = Visit & { version: number; title: string; purpose: string | null; assignedTo: string | null;
  scheduledAt: Date | null; scheduledEndsAt: Date | null };
export type RoutineReview = (actor: JobCardActor, customerId: string) => ReturnType<typeof reviewRoutineStart>;

export function unavailable(): never {
  throw new AppError('VERSION_CONFLICT', 409, 'Bağımsız rutin başlatma kullanılamıyor.');
}

// GET uses one read snapshot. POST already holds the staff and customer locks.
// Follow the immutable root purpose even after the active card has changed.
export async function reviewRoutineStart(client: PoolClient, actor: JobCardActor, customerId: string, lock: boolean) {
  if (!await supportsRoutineReview(client)) unavailable();
  const key = [actor.organizationId, customerId];
  const { rows: [customer] } = await client.query(`SELECT status FROM customers
    WHERE organization_id=$1 AND id=$2`, key);
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
  if (customer.status === 'inactive') throw new AppError('CUSTOMER_INACTIVE', 409, 'Müşteri aktif değil.');
  const { rows } = await client.query<Plan>(`SELECT j.id, j.organization_id AS "organizationId",
      j.customer_id AS "customerId", j.type, j.engagement_kind AS "engagementKind", j.status,
      j.source_job_card_id AS "sourceJobCardId", j.title, j.version, j.assigned_to AS "assignedTo",
      j.scheduled_at AS "scheduledAt", j.scheduled_ends_at AS "scheduledEndsAt",
      a.metadata#>>'{independentRoutine,purpose}' AS purpose
    FROM job_cards j
    LEFT JOIN visit_cycle_members m ON m.organization_id=j.organization_id AND m.job_card_id=j.id
    LEFT JOIN visit_cycles c ON c.organization_id=m.organization_id AND c.id=m.cycle_id
    LEFT JOIN job_card_activity_logs a ON a.organization_id=j.organization_id
      AND a.job_card_id=coalesce(c.root_id,j.id) AND a.event_type='JOB_CREATED'
    WHERE j.organization_id=$1 AND j.customer_id=$2 AND j.type='SALES_MEETING'
      AND j.status=ANY($3::varchar[]) ORDER BY j.id ${lock ? 'FOR UPDATE OF j NOWAIT' : ''}`,
  [...key, [...ACTIVE_JOB_CARD_STATUSES]]).catch((error: unknown) => {
    // A lifecycle command can already own the card and be waiting for our customer.
    if (lock && error instanceof Error && 'code' in error && error.code === '55P03') {
      throw new AppError('VERSION_CONFLICT', 409, 'Ziyaret planları güncelleniyor. Tekrar deneyin.');
    }
    throw error;
  });
  const sources = await readVisitSources(client, actor.organizationId, rows);
  const plans = rows.map((row, i) => ({ ...row, source: sources[i]!.source, visitCycle: sources[i]!.target ?? null }));
  const { rows: [history] } = await client.query(`SELECT EXISTS (
    SELECT 1 FROM job_cards j WHERE j.organization_id=$1 AND j.customer_id=$2 AND j.type='SALES_MEETING'
      AND NOT EXISTS (SELECT 1 FROM job_card_activity_logs a WHERE a.organization_id=j.organization_id
        AND a.job_card_id=j.id AND a.event_type='JOB_CREATED' AND a.metadata ? 'engSource')) AS legacy,
    EXISTS (SELECT 1 FROM visit_cycle_evidence WHERE organization_id=$1 AND customer_id=$2 AND NOT valid)
    OR EXISTS (SELECT 1 FROM visit_origin_evidence o JOIN job_card_activity_logs a ON a.id=o.id
      JOIN job_cards j ON j.id=a.job_card_id WHERE j.organization_id=$1 AND j.customer_id=$2 AND NOT o.valid) AS broken`, key);
  if (history.broken) throw new AppError('MEETING_SOURCE_INTEGRITY_VIOLATION', 500, 'Görüşme kaynağı doğrulanamadı.');
  const reviewId = createHash('sha256').update(JSON.stringify([actor.id, ...key, history.legacy, plans])).digest('hex');
  return { reviewId, hasLegacyHistory: history.legacy as boolean, plans };
}

export function validateStart(review: Awaited<ReturnType<RoutineReview>>, input: RoutineStart, now: Date) {
  if (review.reviewId !== input.reviewId) {
    throw new AppError('VERSION_CONFLICT', 409, 'Ziyaret planları değişti. Güncel planları inceleyin.');
  }
  if (Date.parse(input.scheduledAt) <= now.getTime()) throw validation('scheduledAt');
  const scope = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('tr');
  if (review.plans.some(plan => scope(plan.purpose ?? plan.title) === scope(input.purpose))) {
    throw new AppError('VERSION_CONFLICT', 409, 'Bu amaçla açık bir ziyaret var. Mevcut planı inceleyin.');
  }
}
