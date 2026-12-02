import type { Pool } from 'pg';
import { interventionDataScopeSql } from './intervention-data-scope.js';
import { assignmentProposedInterval } from './assignment-offer-policy.js';
import type {
  InterventionCase, InterventionItem, InterventionQuery, InterventionQueueRead, InterventionSortKey,
} from './intervention-queue.js';
import { deriveRecoveryRisk, RECOVERY_RISK_ORDER, recoveryRiskSql } from './recovery-risk-policy.js';
import {
  assignmentOfferNeedsActionSql, latestAssignmentOfferLateralSql,
  openChangeRequestStateSql, unacceptedPastStartSql,
} from './repository.js';
import type {
  JobAssignmentOfferState, JobAssignmentOfferUrgentReason, JobCardPriority,
  JobCardStatus, JobCardType, JobChangeRequestReasonCode,
} from './types.js';

type QueueRow = {
  id: string;
  title: string;
  type: JobCardType;
  status: JobCardStatus;
  priority: JobCardPriority;
  customer_id: string | null;
  customer_name: string | null;
  assigned_to: string;
  assignee_name: string | null;
  assignee_active: boolean | null;
  scheduled_at: string | null;
  scheduled_ends_at: string | null;
  offer_id: string | null;
  offer_state: JobAssignmentOfferState | null;
  effective_offer_state: JobAssignmentOfferState | null;
  offer_assignee: string | null;
  offer_urgency: JobAssignmentOfferUrgentReason | null;
  offer_due_at: string | null;
  offer_opened_at: string | null;
  offer_closed_at: string | null;
  offer_close_reason: string | null;
  offer_decision_at: string | null;
  proposed_at: string | null;
  proposal_accepted_at: string | null;
  request_id: string | null;
  requested_at: string | null;
  request_reason: JobChangeRequestReasonCode | null;
  offer_case: boolean;
  past_start_case: boolean;
  risk_rank: number;
  priority_rank: number;
  boundary_cursor: string | null;
  decision_cursor: string | null;
};

type QueryResult = {
  jobs: number; cases: number; appointment_risk: number; change_request: number;
  assignment_offer: number; unaccepted_past_start: number;
  refresh_at: Date | null; items: QueueRow[];
};

/** SQL inputs are trusted expressions for the three JOB-016 source cases. */
export function activeInterventionMembershipSql(refs: {
  offerCase: string; pastStartCase: string; requestId: string;
}): string {
  return `(COALESCE((${refs.offerCase}), FALSE) OR (${refs.pastStartCase}) OR ${refs.requestId} IS NOT NULL)`;
}

/** A fractional boundary must advance past the millisecond returned to clients. */
export function refreshInstantSql(at: string): string {
  return `CASE WHEN ${at} = date_trunc('milliseconds', ${at}) THEN ${at}
          ELSE date_trunc('milliseconds', ${at}) + interval '1 millisecond' END`;
}

const evaluatedAt = '$2::timestamptz';
const ownership = { job: 'j', latest: 'latest', requestTime: evaluatedAt };
const risk = recoveryRiskSql({
  jobType: 's.type', jobStatus: 's.status', assignedTo: 's.assigned_to',
  scheduledAt: 's.scheduled_at', scheduledEndsAt: 's.scheduled_ends_at',
  offerId: 's.offer_id', offerAssigneeUserId: 's.offer_assignee', offerState: 's.offer_state',
  offerUrgentReason: 's.offer_urgency', offerAcceptanceDueAt: 's.offer_due_at',
  offerCloseReason: 's.offer_close_reason', changeRequestId: 's.request_id', evaluatedAt,
});
const order = (alias: 's' | 'page') =>
  `${alias}.risk_rank ASC, ${alias}.risk_boundary ASC NULLS LAST, ${alias}.priority_rank ASC,
   ${alias}.decision_at ASC NULLS LAST, ${alias}.id ASC`;
const cursorTimestamp = (column: 'risk_boundary' | 'decision_at') =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const riskRanks = RECOVERY_RISK_ORDER.filter(level => level !== 'NOT_APPLICABLE');
const riskRankSql = riskRanks.map((level, index) => `WHEN '${level}' THEN ${index}`).join(' ');

// JOB-010 ownership uses actual DB instants even when an offer belongs to a
// former assignee. The JOB-015 SQL/TS helpers independently match the assignee
// for risk. Never filter the latest offer join by assignee.
export function interventionQueueMembershipCtes(scope: string) {
  return `sources AS MATERIALIZED (
    SELECT j.id, j.organization_id, j.title, j.type, j.status, j.priority,
           j.assigned_to, j.customer_id, j.scheduled_at, j.scheduled_ends_at,
           latest.id AS offer_id, latest.state AS offer_state,
           latest.assignee_user_id AS offer_assignee, latest.urgent_reason AS offer_urgency,
           latest.acceptance_due_at AS offer_due_at, latest.opened_at AS offer_opened_at,
           latest.closed_at AS offer_closed_at, latest.close_reason AS offer_close_reason,
           latest.proposed_scheduled_at AS proposed_at,
           latest.proposal_accepted_at,
           cr.id AS request_id, cr.requested_at, cr.reason_code AS request_reason,
           COALESCE(${assignmentOfferNeedsActionSql(ownership)}, FALSE) AS offer_case,
           ${unacceptedPastStartSql(ownership)} AS past_start_case,
           CASE WHEN latest.state = 'OPEN' AND latest.acceptance_due_at <= ${evaluatedAt}
                THEN 'EXPIRED' ELSE latest.state END AS effective_offer_state,
           LEAST(
             CASE WHEN latest.state = 'OPEN' AND isfinite(latest.acceptance_due_at)
               AND latest.acceptance_due_at > ${evaluatedAt}
               AND (${assignmentOfferNeedsActionSql({ ...ownership, requestTime: 'latest.acceptance_due_at' })})
               THEN latest.acceptance_due_at END,
             CASE WHEN isfinite(j.scheduled_at) AND j.scheduled_at > ${evaluatedAt}
               AND (${unacceptedPastStartSql({ ...ownership, requestTime: 'j.scheduled_at' })})
               THEN j.scheduled_at END
           ) AS source_refresh_at
      FROM job_cards j
      LEFT JOIN ${latestAssignmentOfferLateralSql({
        job: 'j', latest: 'latest',
        columns: 'o.id, o.assignee_user_id, o.state, o.urgent_reason, o.acceptance_due_at, o.opened_at, o.closed_at, o.close_reason, o.proposed_scheduled_at, o.proposal_accepted_at',
      })} ON TRUE
      LEFT JOIN job_card_change_requests cr
        ON cr.organization_id = j.organization_id AND cr.job_card_id = j.id
       AND ${openChangeRequestStateSql('cr')}
     WHERE j.organization_id = $1::uuid AND ${interventionDataScopeSql('j', scope)}
       AND (j.status = 'NEW' OR cr.id IS NOT NULL)
  ), active AS MATERIALIZED (
    SELECT s.*, ${risk.level} AS risk_level,
           ${risk.boundaryAt} AS risk_boundary, ${risk.nextCandidateAt} AS risk_refresh_at,
           CASE WHEN offer_case AND effective_offer_state = 'EXPIRED' AND isfinite(offer_due_at)
                  THEN offer_due_at
                WHEN offer_case AND effective_offer_state = 'OPEN' AND isfinite(offer_opened_at)
                  THEN offer_opened_at
                WHEN offer_case AND isfinite(offer_closed_at) THEN offer_closed_at END AS offer_decision_at
      FROM sources s
     WHERE ${activeInterventionMembershipSql({
       offerCase: 's.offer_case', pastStartCase: 's.past_start_case', requestId: 's.request_id',
     })}
  )`;
}

const queueSql = `
  WITH ${interventionQueueMembershipCtes('$10')}, ranked AS MATERIALIZED (
    SELECT a.*,
           CASE risk_level ${riskRankSql} ELSE ${riskRanks.indexOf('NORMAL')} END AS risk_rank,
           CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END AS priority_rank,
           LEAST(offer_decision_at, CASE WHEN isfinite(requested_at) THEN requested_at END,
                 CASE WHEN past_start_case AND isfinite(scheduled_at) THEN scheduled_at END) AS decision_at
      FROM active a
  ), page AS (
    SELECT s.*, c.name AS customer_name, u.name AS assignee_name, u.is_active AS assignee_active,
           ${cursorTimestamp('risk_boundary')} AS boundary_cursor,
           ${cursorTimestamp('decision_at')} AS decision_cursor
      FROM ranked s
      LEFT JOIN users u ON u.organization_id = s.organization_id AND u.id = s.assigned_to
      LEFT JOIN customers c ON c.organization_id = s.organization_id AND c.id = s.customer_id
     WHERE CASE $3::text WHEN 'ALL' THEN TRUE
             WHEN 'APPOINTMENT_RISK' THEN risk_level IN ('WATCH', 'HIGH', 'CRITICAL')
             WHEN 'CHANGE_REQUEST' THEN request_id IS NOT NULL
             WHEN 'ASSIGNMENT_OFFER' THEN offer_case
             WHEN 'UNACCEPTED_PAST_START' THEN past_start_case ELSE FALSE END
       AND ($5::int IS NULL OR
             (risk_rank, COALESCE(risk_boundary, 'infinity'::timestamptz), priority_rank,
              COALESCE(decision_at, 'infinity'::timestamptz), s.id)
             > ($5::int, COALESCE($6::timestamptz, 'infinity'::timestamptz), $7::int,
                COALESCE($8::timestamptz, 'infinity'::timestamptz), $9::uuid))
     ORDER BY ${order('s')}
     LIMIT $4::int
  ), totals AS (
    SELECT count(*)::int AS jobs,
           COALESCE(sum(offer_case::int + (request_id IS NOT NULL)::int + past_start_case::int), 0)::int AS cases,
           count(*) FILTER (WHERE risk_level IN ('WATCH', 'HIGH', 'CRITICAL'))::int AS appointment_risk,
           count(*) FILTER (WHERE request_id IS NOT NULL)::int AS change_request,
           count(*) FILTER (WHERE offer_case)::int AS assignment_offer,
           count(*) FILTER (WHERE past_start_case)::int AS unaccepted_past_start
      FROM ranked
  ), refresh AS (
    SELECT LEAST((SELECT MIN(source_refresh_at) FROM sources),
                 (SELECT MIN(risk_refresh_at) FROM active)) AS at
  )
  SELECT totals.*,
         ${refreshInstantSql('at')} AS refresh_at,
         COALESCE((SELECT jsonb_agg(page ORDER BY ${order('page')}) FROM page), '[]'::jsonb) AS items
    FROM totals CROSS JOIN refresh
`;

function iso(raw: string | null): string | null {
  if (raw === null) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function mapQueueRow(row: QueueRow, now: Date) {
  const cases: InterventionCase[] = [];
  if (row.offer_case) {
    cases.push({
      kind: 'ASSIGNMENT_OFFER', sourceId: row.offer_id!,
      decisionSinceAt: iso(row.offer_decision_at), state: row.effective_offer_state!,
      assigneeId: row.offer_assignee!, urgency: row.offer_urgency,
      acceptanceDueAt: new Date(row.offer_due_at!).toISOString(), closeReason: row.offer_close_reason,
    });
  }
  if (row.request_id !== null) {
    cases.push({
      kind: 'CHANGE_REQUEST', sourceId: row.request_id,
      decisionSinceAt: new Date(row.requested_at!).toISOString(), reasonCode: row.request_reason!,
    });
  }
  if (row.past_start_case) {
    cases.push({
      kind: 'UNACCEPTED_PAST_START', sourceId: row.id,
      decisionSinceAt: iso(row.scheduled_at),
    });
  }
  const recoveryRisk = deriveRecoveryRisk({
    id: row.id, type: row.type, status: row.status, assignedTo: row.assigned_to,
    scheduledAt: row.scheduled_at, scheduledEndsAt: row.scheduled_ends_at,
    assignmentOffer: row.offer_id === null ? null : {
      id: row.offer_id, assigneeUserId: row.offer_assignee!, state: row.offer_state!,
      urgentReason: row.offer_urgency, acceptanceDueAt: new Date(row.offer_due_at!),
      openedAt: new Date(row.offer_opened_at!),
      closedAt: row.offer_closed_at === null ? null : new Date(row.offer_closed_at),
      closeReason: row.offer_close_reason,
    },
    changeRequest: row.request_id === null ? null : {
      id: row.request_id, requestedAt: new Date(row.requested_at!).toISOString(),
    },
  }, now);
  const proposedAt = iso(row.proposed_at);
  const proposal = row.offer_id !== null && row.offer_assignee === row.assigned_to
    && row.proposal_accepted_at === null && proposedAt !== null
    ? {
      offerId: row.offer_id, scheduledAt: proposedAt,
      scheduledEndsAt: assignmentProposedInterval({
        type: row.type, scheduledAt: iso(row.scheduled_at), scheduledEndsAt: iso(row.scheduled_ends_at),
      }, proposedAt)?.endsAt.toISOString() ?? null,
    }
    : null;
  const item: InterventionItem = {
    jobCardId: row.id, jobPath: `/jobs/${row.id}`, title: row.title, type: row.type,
    status: row.status, priority: row.priority,
    customer: row.customer_id === null ? null : { id: row.customer_id, name: row.customer_name ?? 'Belirtilmedi' },
    assignee: {
      id: row.assigned_to, name: row.assignee_name ?? 'Belirtilmedi', active: row.assignee_active === true,
    },
    scheduledAt: iso(row.scheduled_at), scheduledEndsAt: iso(row.scheduled_ends_at),
    proposal,
    recoveryRisk, decisionSinceAt: iso(row.decision_cursor), cases,
  };
  const key: InterventionSortKey = [
    row.risk_rank, row.boundary_cursor, row.priority_rank, row.decision_cursor, row.id,
  ];
  return { item, key };
}

export class PostgresInterventionQueueReader {
  constructor(private readonly pool: Pool) {}

  async read(input: InterventionQuery): Promise<InterventionQueueRead> {
    const { organizationId, evaluatedAt, filter, limit, after, dataScope } = input;
    const { rows: [result] } = await this.pool.query<QueryResult>(queueSql, [
      organizationId, evaluatedAt, filter, limit, ...(after ?? [null, null, null, null, null]), dataScope,
    ]);
    return {
      rows: result.items.map(row => mapQueueRow(row, evaluatedAt)),
      nextRefreshAt: result.refresh_at?.toISOString() ?? null,
      totals: { jobs: result.jobs, cases: result.cases },
      filterCounts: {
        ALL: result.jobs, APPOINTMENT_RISK: result.appointment_risk,
        CHANGE_REQUEST: result.change_request, ASSIGNMENT_OFFER: result.assignment_offer,
        UNACCEPTED_PAST_START: result.unaccepted_past_start,
      },
    };
  }
}
