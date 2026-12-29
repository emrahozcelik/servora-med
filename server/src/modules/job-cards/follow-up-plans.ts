import type { Pool, PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import { ACTIVE_JOB_CARD_STATUSES, type JobCard, type JobCardActor } from './types.js';
import { assignmentOfferNeedsActionSql, latestAssignmentOfferLateralSql, withJobCardReadSnapshot } from './repository.js';
import { readVisitSources } from './visit-cycle.js';

type Page = { limit: number; offset: number };
type Plan = Pick<JobCard, 'organizationId' | 'id' | 'type' | 'customerId' | 'status' | 'version'
  | 'engagementKind' | 'sourceJobCardId' | 'title' | 'assignedTo' | 'followUpInstructions'> & {
  scheduledAt: Date | null;
  scheduledEndsAt: Date | null;
  assigneeName: string;
  started: boolean;
  assignmentIntervention: boolean;
  needsReview: boolean;
};

// Discovery only. A schedule review is not permission to move, accept or start
// the job. JOB-010 still owns customer time and assignment interventions.
function nextStep(plan: Plan, management: boolean, now: Date, moveEnabled: boolean) {
  if (plan.started || (plan.status !== 'NEW' && plan.status !== 'ACCEPTED')) return 'OPEN_JOB';
  // JOB-010 owns these NEW offers even after the planned start has passed.
  if (plan.assignmentIntervention) return 'REVIEW_ASSIGNMENT';
  if (!plan.scheduledAt || !plan.scheduledEndsAt || plan.scheduledAt <= now
    || plan.scheduledEndsAt <= plan.scheduledAt) return 'REVIEW_TIMING';
  if (plan.needsReview) return 'REVIEW_ASSIGNMENT';
  return management || moveEnabled ? 'REVIEW_EARLIER_TIME' : 'CONTACT_MANAGEMENT';
}

export type FollowUpPlanReader = (actor: JobCardActor, customerId: string, page: Page, moveEnabled?: boolean) =>
  ReturnType<typeof readFollowUpPlans>;

// Called inside the ledger reader's REPEATABLE READ READ ONLY transaction.
// Scope before counting or paging. No calendar join or arbitrary time horizon.
async function readFollowUpPlans(client: PoolClient, actor: JobCardActor, customerId: string, page: Page, moveEnabled: boolean) {
  const management = isManagementRole(actor.role);
  const offer = { job: 'p', latest: 'o', requestTime: 'transaction_timestamp()' };
  const scope = `FROM job_cards j
    WHERE j.organization_id=$1 AND j.customer_id=$2
      AND j.type='SALES_MEETING' AND j.engagement_kind='FOLLOW_UP'
      AND j.status=ANY($3::varchar[]) AND ($4::boolean OR j.assigned_to=$5)`;
  const values = [actor.organizationId, customerId, [...ACTIVE_JOB_CARD_STATUSES], management, actor.id];
  const { rows: [summary] } = await client.query<{ total: number; instant: Date }>(
    `SELECT count(*)::int AS total, transaction_timestamp() AS instant ${scope}`, values);
  const { rows } = await client.query<Plan>(`
    SELECT p.id, p.organization_id AS "organizationId", p.customer_id AS "customerId",
      p.type, p.engagement_kind AS "engagementKind", p.source_job_card_id AS "sourceJobCardId",
      p.title, p.follow_up_instructions AS "followUpInstructions", p.status, p.version, p.assigned_to AS "assignedTo", u.name AS "assigneeName",
      p.scheduled_at AS "scheduledAt", p.scheduled_ends_at AS "scheduledEndsAt",
      (p.started_at IS NOT NULL OR p.retrospective_recorded_at IS NOT NULL) AS started,
      COALESCE(${assignmentOfferNeedsActionSql(offer)}, FALSE) AS "assignmentIntervention",
      (NOT u.is_active OR EXISTS (SELECT 1 FROM job_card_change_requests cr
        WHERE cr.organization_id=p.organization_id AND cr.job_card_id=p.id AND cr.state='OPEN')
        OR (o.id IS NOT NULL AND (o.assignee_user_id IS DISTINCT FROM p.assigned_to
          OR CASE WHEN p.status='NEW' THEN o.state<>'OPEN'
                  ELSE o.state<>'ACCEPTED' END))) AS "needsReview"
    FROM (SELECT j.* ${scope} ORDER BY j.scheduled_at ASC NULLS LAST, j.id LIMIT $6 OFFSET $7) p
    JOIN users u ON u.organization_id=p.organization_id AND u.id=p.assigned_to
    LEFT JOIN ${latestAssignmentOfferLateralSql({ ...offer,
      columns: 'o.id, o.assignee_user_id, o.state, o.acceptance_due_at, o.urgent_reason, o.close_reason' })} ON TRUE
    ORDER BY p.scheduled_at ASC NULLS LAST, p.id`, [...values, page.limit, page.offset]);
  const sources = await readVisitSources(client, actor.organizationId, rows);
  const items = rows.map((plan, index) => {
    const { source, target } = sources[index]!;
    return {
      followUpInstructions: plan.followUpInstructions,
      id: plan.id, version: plan.version, title: plan.title, status: plan.status,
      assignedTo: plan.assignedTo, assigneeName: plan.assigneeName,
      scheduledAt: plan.scheduledAt, scheduledEndsAt: plan.scheduledEndsAt,
      source, visitCycle: target ?? null,
      nextStep: source === 'HISTORICAL_MEMBER' ? 'OPEN_JOB' : nextStep(plan, management, summary.instant, moveEnabled),
    };
  });
  return { items, total: summary.total, limit: page.limit, offset: page.offset };
}

// The request can outlive a transfer, a role change or deactivation. Recheck
// the actor and read both the page and its evidence in the same snapshot.
function customerSnapshot<T>(pool: Pool, actor: JobCardActor, read: (client: PoolClient) => Promise<T>) {
  return withJobCardReadSnapshot(pool, async client => {
    const actorRow = await client.query(`SELECT 1 FROM users
      WHERE organization_id=$1 AND id=$2 AND is_active AND role=$3`,
    [actor.organizationId, actor.id, actor.role]);
    if (actorRow.rowCount !== 1) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
    return read(client);
  });
}

// Explicit installation only, alongside the controlled ledger schema.
export function createFollowUpPlanReader(pool: Pool): FollowUpPlanReader {
  return (actor, customerId, page, moveEnabled = false) => customerSnapshot(pool, actor,
    client => readFollowUpPlans(client, actor, customerId, page, moveEnabled));
}

type HistoryVisit = Omit<Plan, 'followUpInstructions' | 'started' | 'assignmentIntervention' | 'needsReview'>;

export function createVisitHistoryReader(pool: Pool) {
  return (actor: JobCardActor, customerId: string, page: Page) => customerSnapshot(pool, actor, async client => {
    const scope = `FROM job_cards j WHERE j.organization_id=$1 AND j.customer_id=$2
      AND j.type='SALES_MEETING' AND ($3::boolean OR j.assigned_to=$4)`;
    const values = [actor.organizationId, customerId, isManagementRole(actor.role), actor.id];
    const { rows: [summary] } = await client.query<{ total: number }>(
      `SELECT count(*)::int AS total ${scope}`, values);
    const { rows } = await client.query<HistoryVisit>(`
      SELECT p.id, p.organization_id AS "organizationId", p.customer_id AS "customerId",
        p.type, p.engagement_kind AS "engagementKind", p.source_job_card_id AS "sourceJobCardId",
        p.title, p.status, p.version, p.assigned_to AS "assignedTo", u.name AS "assigneeName",
        p.scheduled_at AS "scheduledAt", p.scheduled_ends_at AS "scheduledEndsAt"
      FROM (SELECT j.* ${scope} ORDER BY j.created_at DESC, j.id LIMIT $5 OFFSET $6) p
      JOIN users u ON u.organization_id=p.organization_id AND u.id=p.assigned_to
      ORDER BY p.created_at DESC, p.id`, [...values, page.limit, page.offset]);
    const evidence = await readVisitSources(client, actor.organizationId, rows);
    const items = rows.map((job, index) => {
      // Never expose the hidden predecessor, tip, membership count or a write target.
      const { source, cycle } = evidence[index]!;
      return {
        id: job.id, title: job.title, status: job.status, version: job.version, engagementKind: job.engagementKind,
        assignedTo: job.assignedTo, assigneeName: job.assigneeName,
        scheduledAt: job.scheduledAt, scheduledEndsAt: job.scheduledEndsAt, source, cycle: cycle ?? null,
      };
    });
    return { items, total: summary.total, limit: page.limit, offset: page.offset };
  });
}
