import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { ACTIVE_JOB_CARD_STATUSES, type JobCardActor } from './types.js';
import type { Visit } from './meeting-source.js';
import { readVisitSources, supportsRoutineReview } from './visit-cycle.js';
import { assertRoutineStartEvidence, type RoutineStart } from './routine-start-command.js';
import { validation } from './validation.js';

type Plan = Visit & { version: number; title: string; purpose: string | null; assignedTo: string | null;
  scheduledAt: Date | null; scheduledEndsAt: Date | null };
export type RoutineReview = (actor: JobCardActor, customerId: string) => ReturnType<typeof reviewRoutineStart>;

export function unavailable(): never {
  throw new AppError('VERSION_CONFLICT', 409, 'Bağımsız rutin başlatma kullanılamıyor.');
}

// GET uses one read snapshot. POST already holds the staff and customer locks.
// Follow the immutable root purpose even after the active card has changed.
export async function reviewRoutineStart(client: PoolClient, actor: JobCardActor, customerId: string, lock: boolean) {
  const current = await client.query(`SELECT 1 FROM users WHERE id=$1 AND organization_id=$2
    AND role=$3 AND is_active AND role IN ('MANAGER','ADMIN')`, [actor.id, actor.organizationId, actor.role]);
  if (!current.rowCount) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
  if (!await supportsRoutineReview(client)) unavailable();
  // A pre-guard installation can serve the earlier ledger but cannot safely
  // open independent roots to concurrent writers without a ledger reader.
  const guard = await client.query(`SELECT 1 FROM pg_trigger
    WHERE tgrelid='job_cards'::regclass AND tgname='independent_routine_identity'
      AND tgenabled IN ('O','A') AND NOT tgisinternal`);
  if (guard.rowCount !== 1) unavailable();
  const { plans, history } = await readRoutinePlans(client, actor, customerId, lock);
  const reviewId = createHash('sha256').update(JSON.stringify([actor.id, actor.organizationId, customerId, history.legacy, plans])).digest('hex');
  return { reviewId, hasLegacyHistory: history.legacy as boolean, plans };
}

// The older active-only ledger supports evidence reads, even when an
// independent start is unavailable. Keep writer capability checks above.
async function readRoutinePlans(client: PoolClient, actor: JobCardActor, customerId: string, lock: boolean) {
  const key = [actor.organizationId, customerId];
  const { rows: [customer] } = await client.query(`SELECT status FROM customers
    WHERE organization_id=$1 AND id=$2`, key);
  if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
  if (customer.status === 'inactive') throw new AppError('CUSTOMER_INACTIVE', 409, 'Müşteri aktif değil.');
  await assertRoutineStartEvidence(client, { organizationId: actor.organizationId, customerId });
  const { rows } = await client.query<Plan>(`SELECT j.id, j.organization_id AS "organizationId",
      j.customer_id AS "customerId", j.type, j.engagement_kind AS "engagementKind", j.status,
      j.source_job_card_id AS "sourceJobCardId", j.title, j.version, j.assigned_to AS "assignedTo",
      j.scheduled_at AS "scheduledAt", j.scheduled_ends_at AS "scheduledEndsAt",
      -- A verified marker-only cycle has no structured purpose. Use its
      -- stored root title, never a generated or truncated approval title.
      coalesce(a.metadata#>>'{independentRoutine,purpose}',root.title) AS purpose
    FROM job_cards j
    LEFT JOIN visit_cycle_members m ON m.organization_id=j.organization_id AND m.job_card_id=j.id
    LEFT JOIN visit_cycles c ON c.organization_id=m.organization_id AND c.id=m.cycle_id
    LEFT JOIN job_cards root ON root.organization_id=c.organization_id AND root.id=c.root_id
      AND root.customer_id=j.customer_id AND root.type='SALES_MEETING'
    LEFT JOIN job_card_activity_logs a ON a.organization_id=j.organization_id
      AND a.job_card_id=coalesce(c.root_id,j.id) AND a.event_type='JOB_CREATED'
    WHERE j.organization_id=$1 AND j.customer_id=$2 AND j.type='SALES_MEETING'
      AND j.status=ANY($3::varchar[]) ORDER BY j.id ${lock ? 'FOR UPDATE OF j NOWAIT' : ''}`,
  [...key, [...ACTIVE_JOB_CARD_STATUSES]]).catch((error: unknown) => {
    // A lifecycle command can already own the card and be waiting for our customer.
    if (lock && error instanceof Error && 'code' in error && error.code === '55P03') {
      throw new AppError('VERSION_CONFLICT', 409, 'Ziyaret planları güncelleniyor. Tekrar deneyin.',
        { reason: 'ROUTINE_PLAN_BUSY' });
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
  return { plans, history };
}

function samePurpose(plan: Pick<Plan, 'purpose' | 'title'>, candidate: string) {
  const scope = (s: string) => s.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('tr');
  return scope(plan.purpose ?? plan.title) === scope(candidate);
}

// Ordinary FOLLOW_UP and CUSTOMER_VISIT creates share the same purpose check.
// Only a verified open routine establishes this cross-date conflict.
// The caller holds the customer lock. Never return the other card to Staff.
export async function hasOpenRoutinePurpose(client: PoolClient, actor: JobCardActor, customerId: string, title: string) {
  // A pre-090 tenant can share a search path with a newer installation.
  // Never join its cards to a ledger found later on that path.
  const { rows: [schema] } = await client.query(`
    SELECT EXISTS (
      SELECT FROM pg_class cards JOIN pg_class cycles ON cycles.relnamespace=cards.relnamespace
      WHERE cards.oid='job_cards'::regclass AND cycles.oid=to_regclass('visit_cycles')
    ) AS installed`);
  if (!schema.installed) return false;
  const { plans } = await readRoutinePlans(client, actor, customerId, true);
  return plans.some(plan => (plan.source === 'ACTIVE_MEMBER' || plan.source === 'ROUTINE_ROOT') && samePurpose(plan, title));
}

export function validateStart(review: Awaited<ReturnType<RoutineReview>>, input: RoutineStart, now: Date) {
  if (review.reviewId !== input.reviewId) {
    throw new AppError('VERSION_CONFLICT', 409, 'Ziyaret planları değişti. Güncel planları inceleyin.');
  }
  if (Date.parse(input.scheduledAt) <= now.getTime()) throw validation('scheduledAt');
  if (review.plans.some(plan => samePurpose(plan, input.purpose))) {
    throw new AppError('VERSION_CONFLICT', 409, 'Bu amaçla açık bir ziyaret var. Mevcut planı inceleyin.');
  }
}
