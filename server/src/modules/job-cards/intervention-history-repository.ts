import type { Pool } from 'pg';
import { interventionDataScopeSql } from './intervention-data-scope.js';

import { AppError } from '../../errors/index.js';
import { INTERVENTION_HISTORY_DEFAULT_RANGE_DAYS } from './intervention-history.js';
import type {
  InterventionHistoryItem,
  InterventionHistoryQuery,
  InterventionHistoryRead,
  InterventionHistoryReadPort,
  InterventionHistorySortKey,
} from './intervention-history.js';

/**
 * RESCUE-005/C1 PostgreSQL reader.
 *
 * One statement resolves the organization time zone, its local day boundaries,
 * the full episode cohort, the filtered count and the keyset page. Count and
 * page therefore share exactly one snapshot, and the JOB-012 association runs
 * only for the already-limited page (never N+1, never a second read).
 */

const STAFF_CLOSE_REASONS = `(
  'SCHEDULE_CONFLICT', 'ON_LEAVE', 'TOO_FAR', 'MISSING_STOCK_OR_EQUIPMENT',
  'OTHER', 'OUT_OF_TOWN', 'CUSTOMER_POSTPONED', 'WRONG_PRODUCT'
)`;
const WITHDRAW_REASONS = `(
  'REASSIGNED', 'RESCHEDULED', 'CANCELLED', 'INVALIDATED', 'OFFBOARDING_TRANSFER'
)`;
export const INTERVENTION_DECISION_RESOLUTIONS_SQL = `(
  'CORRECTED', 'RESCHEDULED', 'LINKED_JOB_CREATED', 'REJECTED', 'ACKNOWLEDGED_ONLY'
)`;
const UUID_TEXT = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
export const interventionUtcSql = (expression: string) =>
  `to_char(${expression} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/**
 * Range membership anchor. Terminal facts come first; the `PLANNED_WINDOW_PASSED`
 * branch keeps its own outcome and uses the earlier of the close and the
 * computed deadline, so a compound producer that closes a short window at
 * opening never disappears behind a deadline that lies in the future.
 */
const personJson = (alias: string) => `CASE WHEN ${alias}.id IS NOT NULL THEN
  jsonb_build_object('id', ${alias}.id, 'name', ${alias}.name, 'active', ${alias}.is_active) END`;

const offerEventAt = `CASE
  WHEN o.state IN ('DECLINED', 'RELEASED') THEN o.closed_at
  WHEN o.state IN ('EXPIRED', 'OPEN') THEN o.acceptance_due_at
  WHEN o.state = 'WITHDRAWN' AND o.close_reason = 'PLANNED_WINDOW_PASSED'
    THEN LEAST(o.closed_at, o.acceptance_due_at)
  WHEN o.state = 'WITHDRAWN' AND o.close_reason IN ${WITHDRAW_REASONS}
       AND o.closed_at >= o.acceptance_due_at THEN o.acceptance_due_at
  WHEN o.state = 'WITHDRAWN' THEN o.closed_at
END`;

const offerSourceCaseAt = `CASE
  WHEN o.state IN ('DECLINED', 'RELEASED') THEN o.closed_at
  WHEN o.state IN ('EXPIRED', 'OPEN') THEN o.acceptance_due_at
  WHEN o.state = 'WITHDRAWN' AND o.close_reason = 'PLANNED_WINDOW_PASSED'
    THEN LEAST(o.closed_at, o.acceptance_due_at)
  WHEN o.state = 'WITHDRAWN' AND o.close_reason IN ${WITHDRAW_REASONS}
       AND o.closed_at >= o.acceptance_due_at THEN o.acceptance_due_at
  WHEN o.state = 'WITHDRAWN' THEN o.opened_at
END`;

/**
 * Positive inclusion matrix. An unrecognized state/reason pairing, a
 * non-terminal row or a missing finite anchor contributes nothing. Effective
 * expiry needs the 049 reservation predicate: a live, on-time ACCEPT/DECLINE
 * reservation hides it, and `expires_at = evaluatedAt` is already dead.
 */
export const interventionOfferOutcomeSql = `CASE
  WHEN o.state = 'DECLINED' AND o.close_reason IN ${STAFF_CLOSE_REASONS}
       AND o.closed_at IS NOT NULL THEN 'OFFER_DECLINED'
  WHEN o.state = 'RELEASED' AND o.close_reason IN ${STAFF_CLOSE_REASONS}
       AND o.closed_at IS NOT NULL THEN 'OFFER_RELEASED'
  WHEN o.state = 'EXPIRED' AND o.close_reason IS NULL
       AND o.closed_at IS NOT NULL AND o.acceptance_due_at IS NOT NULL THEN 'OFFER_EXPIRED'
  WHEN o.state = 'OPEN' AND o.closed_at IS NULL AND o.acceptance_due_at IS NOT NULL
       AND o.acceptance_due_at <= $2::timestamptz
       AND NOT EXISTS (
         SELECT 1
           FROM job_card_lifecycle_intents i
          WHERE i.organization_id = o.organization_id
            AND i.job_card_id = o.job_card_id
            AND i.state = 'PENDING'
            AND i.command IN ('ACCEPT_ASSIGNMENT', 'DECLINE_ASSIGNMENT')
            AND i.reserved_at < o.acceptance_due_at
            AND i.expires_at > $2::timestamptz
       ) THEN 'OFFER_EXPIRED'
  WHEN o.state = 'WITHDRAWN' AND o.close_reason = 'PLANNED_WINDOW_PASSED'
       AND o.closed_at IS NOT NULL THEN 'OFFER_PLANNED_WINDOW_PASSED'
  WHEN o.state = 'WITHDRAWN' AND o.close_reason IN ${WITHDRAW_REASONS}
       AND o.closed_at IS NOT NULL AND o.acceptance_due_at IS NOT NULL
       AND o.closed_at >= o.acceptance_due_at THEN 'OFFER_WITHDRAWN_AFTER_DEADLINE'
  WHEN o.state = 'WITHDRAWN' AND o.close_reason IN ${WITHDRAW_REASONS}
       AND o.closed_at IS NOT NULL AND o.acceptance_due_at IS NOT NULL
       AND o.closed_at < o.acceptance_due_at
       AND o.urgent_reason IN ('SHORT_NOTICE', 'START_PASSED') THEN 'OFFER_URGENT_WITHDRAWN'
END`;

const offerExpirySource = `CASE
  WHEN o.state = 'EXPIRED' THEN 'PERSISTED'
  WHEN o.state = 'OPEN' THEN 'EFFECTIVE'
END`;

const requestOutcome = `CASE cr.resolution
  WHEN 'CANCELLED' THEN 'REQUEST_CLOSED_BY_CANCELLATION'
  WHEN 'CORRECTED' THEN 'REQUEST_CORRECTION_RECORDED'
  WHEN 'RESCHEDULED' THEN 'REQUEST_RESCHEDULE_RECORDED'
  WHEN 'LINKED_JOB_CREATED' THEN 'REQUEST_LINK_RECORDED'
  WHEN 'REJECTED' THEN 'REQUEST_REJECTED'
  WHEN 'SUPERSEDED' THEN 'REQUEST_SUPERSEDED'
  WHEN 'ACKNOWLEDGED_ONLY' THEN 'REQUEST_ACKNOWLEDGED'
END`;

/**
 * Find the first occurrence of each local midnight. During a forward jump
 * that skips midnight, bisect between the instants on either side of the
 * gap to find the first real instant of the date (or the next existing date).
 * Range, cohort and page use the same database snapshot.
 */
export const interventionRangeCtes = `organization AS (
    SELECT timezone, ($2::timestamptz AT TIME ZONE timezone)::date AS today
      FROM organizations
     WHERE id = $1::uuid
  ), bounds AS (
    SELECT timezone, COALESCE($4::date, today - ${INTERVENTION_HISTORY_DEFAULT_RANGE_DAYS - 1}) AS from_date,
           COALESCE($5::date, today) AS to_date
      FROM organization
  ), days AS (
    SELECT b.timezone, d.kind, d.local_midnight,
           d.local_midnight AT TIME ZONE b.timezone AS probe
      FROM bounds b
      CROSS JOIN LATERAL (VALUES
        (0, b.from_date::timestamp), (1, (b.to_date + 1)::timestamp)
      ) d(kind, local_midnight)
  ), candidates AS (
    SELECT d.kind, d.timezone, d.local_midnight, d.probe,
           min(c.instant) FILTER (WHERE c.local_time = d.local_midnight) AS exact_midnight,
           max(c.instant) FILTER (WHERE c.local_time < d.local_midnight) AS before_gap,
           min(c.instant) FILTER (WHERE c.local_time > d.local_midnight) AS after_gap
      FROM days d
      CROSS JOIN LATERAL (VALUES
        (d.probe - interval '24 hours'), (d.probe), (d.probe + interval '24 hours')
      ) sample(instant)
      CROSS JOIN LATERAL (
        SELECT (d.local_midnight - (
          (sample.instant AT TIME ZONE d.timezone) - (sample.instant AT TIME ZONE 'UTC')
        )) AT TIME ZONE 'UTC' AS instant
      ) candidate
      CROSS JOIN LATERAL (
        SELECT candidate.instant, candidate.instant AT TIME ZONE d.timezone AS local_time
      ) c
     GROUP BY d.kind, d.timezone, d.local_midnight, d.probe
  ), gap(kind, timezone, local_midnight, low, high) AS (
    SELECT kind, timezone, local_midnight, before_gap, after_gap
      FROM candidates
     WHERE exact_midnight IS NULL AND before_gap < after_gap
    UNION ALL
    SELECT g.kind, g.timezone, g.local_midnight,
           CASE WHEN probe.reaches_date THEN g.low ELSE midpoint.instant END,
           CASE WHEN probe.reaches_date THEN midpoint.instant ELSE g.high END
      FROM gap g
      CROSS JOIN LATERAL (SELECT g.low + (g.high - g.low) / 2 AS instant) midpoint
      CROSS JOIN LATERAL (
        SELECT (midpoint.instant AT TIME ZONE g.timezone) >= g.local_midnight AS reaches_date
      ) probe
     WHERE g.high - g.low > interval '1 microsecond'
  ), first_instants AS (
    SELECT c.kind, COALESCE(c.exact_midnight, (
      SELECT g.high FROM gap g
       WHERE g.kind = c.kind AND g.high - g.low <= interval '1 microsecond'
    ), c.probe) AS instant
      FROM candidates c
  ), resolved AS (
    SELECT b.*, lo.instant AS start_at, hi.instant AS end_exclusive_at
      FROM bounds b
      JOIN first_instants lo ON lo.kind = 0
      JOIN first_instants hi ON hi.kind = 1
  )`;

export function interventionEpisodeCte({ scope, filter, includeReportAnchors = false }: {
  scope: string;
  filter?: string;
  includeReportAnchors?: boolean;
}) {
  const eventInWindow = 'event_at >= start_at AND event_at < end_exclusive_at';
  const inWindow = includeReportAnchors
    ? `((${eventInWindow}) OR (source_case_at >= start_at AND source_case_at < end_exclusive_at)
       OR (physical_closed_at >= start_at AND physical_closed_at < end_exclusive_at))`
    : eventInWindow;
  // For reporting, select matching source events first and look up their owning jobs
  // by the tenant/job key. The lateral fence avoids a cross-product nested loop
  // when PostgreSQL underestimates the combined report time anchors.
  const jobJoin = (source: 'o' | 'cr') => {
    const key = `j.organization_id = ${source}.organization_id AND j.id = ${source}.job_card_id`;
    return includeReportAnchors
      ? `JOIN LATERAL (
           SELECT j.type, j.status, j.data_class FROM job_cards j WHERE ${key} OFFSET 0
         ) j ON TRUE`
      : `JOIN job_cards j ON ${key}`;
  };
  return `episodes AS MATERIALIZED (
    SELECT source_kind, source_kind_rank, source_id, organization_id, job_card_id, job_type,
           event_at, source_case_at, physical_closed_at, outcome_code, closed_by_user_id,
           persisted_state, opened_at, opened_reason, acceptance_due_at, urgent_reason,
           close_reason, opened_by_user_id, assignee_user_id, proposal_accepted_at,
           proposal_accepted_by, expiry_source, request_reason_code, request_resolution,
           linked_job_card_id, invalidated
      FROM (
        SELECT 'ASSIGNMENT_OFFER'::text AS source_kind,
               0 AS source_kind_rank,
               o.id AS source_id,
               o.organization_id,
               o.job_card_id,
               j.type AS job_type,
               ${offerEventAt} AS event_at,
               ${offerSourceCaseAt} AS source_case_at,
               o.closed_at AS physical_closed_at,
               ${interventionOfferOutcomeSql} AS outcome_code,
               o.closed_by AS closed_by_user_id,
               o.state AS persisted_state,
               o.opened_at,
               o.opened_reason,
               o.acceptance_due_at,
               o.urgent_reason,
               o.close_reason,
               o.opened_by AS opened_by_user_id,
               o.assignee_user_id,
               o.proposal_accepted_at,
               o.proposal_accepted_by,
               ${offerExpirySource} AS expiry_source,
               NULL::text AS request_reason_code,
               NULL::text AS request_resolution,
               NULL::uuid AS linked_job_card_id,
               j.status = 'INVALIDATED' AS invalidated,
               r.start_at,
               r.end_exclusive_at
          FROM job_card_assignment_offers o
          ${jobJoin('o')}
          CROSS JOIN resolved r
         WHERE o.organization_id = $1::uuid
           AND ${interventionDataScopeSql('j', scope)}
           ${filter ? `AND ${filter}::text IN ('ALL', 'ASSIGNMENT_OFFER')` : ''}
           AND isfinite(o.opened_at)
           AND isfinite(o.acceptance_due_at)
           AND (o.closed_at IS NULL OR isfinite(o.closed_at))
           AND o.state <> 'ACCEPTED'
           AND (o.opened_reason <> 'PROPOSAL_ACCEPTED' OR o.state = 'RELEASED')
        UNION ALL
        SELECT 'CHANGE_REQUEST', 1,
               cr.id, cr.organization_id, cr.job_card_id, j.type,
               cr.resolved_at, cr.requested_at, cr.resolved_at,
               ${requestOutcome}, cr.resolved_by,
               NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
               cr.reason_code, cr.resolution, cr.linked_job_card_id,
               j.status = 'INVALIDATED',
               r.start_at, r.end_exclusive_at
          FROM job_card_change_requests cr
          ${jobJoin('cr')}
          CROSS JOIN resolved r
         WHERE cr.organization_id = $1::uuid
           AND ${interventionDataScopeSql('j', scope)}
           ${filter ? `AND ${filter}::text IN ('ALL', 'CHANGE_REQUEST')` : ''}
           AND cr.state = 'CLOSED'
           AND isfinite(cr.requested_at)
           AND cr.resolution IS NOT NULL
           AND cr.resolved_at IS NOT NULL
      ) e
     WHERE outcome_code IS NOT NULL
       AND event_at IS NOT NULL
       AND isfinite(event_at)
       AND ${inWindow}
       AND event_at <= $2::timestamptz
  )`;
}

export function interventionProposalAssociationCte(episodeSource: string) {
  return `association AS (
    SELECT p.source_id,
           CASE WHEN count(DISTINCT s.id) = 1 THEN min(s.id::text) END AS successor_offer_id
      FROM ${episodeSource} p
      JOIN job_card_activity_logs a
        ON a.organization_id = $1::uuid
       AND a.job_card_id = p.job_card_id
       AND a.event_type = 'JOB_ACCEPTED'
       AND a.metadata->>'via' = 'TIME_PROPOSAL'
       AND a.metadata->>'proposalOfferId' = p.source_id::text
       AND a.actor_id = p.proposal_accepted_by
       AND a.metadata->>'proposerId' = p.assignee_user_id::text
      JOIN job_card_assignment_offers s
        ON s.organization_id = a.organization_id
       AND s.job_card_id = a.job_card_id
       AND s.id = CASE WHEN lower(a.metadata->>'offerId') ~ '${UUID_TEXT}'
         THEN (a.metadata->>'offerId')::uuid END
       AND s.id <> p.source_id
       AND s.opened_reason = 'PROPOSAL_ACCEPTED'
       AND s.state IN ('ACCEPTED', 'RELEASED')
       AND s.assignee_user_id = p.assignee_user_id
       AND s.opened_by = p.proposal_accepted_by
       AND s.opened_at = p.proposal_accepted_at
     WHERE p.source_kind = 'ASSIGNMENT_OFFER'
       AND isfinite(p.proposal_accepted_at)
       AND p.proposal_accepted_by IS NOT NULL
     GROUP BY p.source_id
  )`;
}

const historySql = `
  WITH RECURSIVE ${interventionRangeCtes},
  ${interventionEpisodeCte({ scope: '$10', filter: '$3' })},
  page AS MATERIALIZED (
    SELECT e.*
      FROM episodes e
     WHERE $7::timestamptz IS NULL
        OR e.event_at < $7::timestamptz
        OR (e.event_at = $7::timestamptz
            AND (e.source_kind_rank, e.source_id) > ($8::int, $9::uuid))
     ORDER BY e.event_at DESC, e.source_kind_rank ASC, e.source_id ASC
     LIMIT $6::int
  ), ${interventionProposalAssociationCte('page')}
  SELECT r.timezone AS time_zone,
         to_char(r.from_date, 'YYYY-MM-DD') AS from_date,
         to_char(r.to_date, 'YYYY-MM-DD') AS to_date,
         ${interventionUtcSql('r.start_at')} AS start_at,
         ${interventionUtcSql('r.end_exclusive_at')} AS end_exclusive_at,
         (SELECT count(*)::int FROM episodes) AS total_episodes,
         COALESCE((
           SELECT jsonb_agg(
             (jsonb_build_object(
               'sourceKind', p.source_kind,
               'sourceId', p.source_id,
               'jobCardId', p.job_card_id,
               'jobType', p.job_type,
               'eventAt', ${interventionUtcSql('p.event_at')},
               'sourceCaseAt', ${interventionUtcSql('p.source_case_at')},
               'physicalClosedAt', CASE WHEN p.physical_closed_at IS NULL
                 THEN NULL ELSE ${interventionUtcSql('p.physical_closed_at')} END,
               'outcomeCode', p.outcome_code,
               'closedByUserId', p.closed_by_user_id,
               'managerResolution', CASE
                 WHEN p.source_kind = 'ASSIGNMENT_OFFER'
                  AND isfinite(p.proposal_accepted_at)
                  AND p.proposal_accepted_by IS NOT NULL
                   THEN jsonb_build_object(
                     'kind', 'PROPOSAL_ACCEPTED',
                     'at', ${interventionUtcSql('p.proposal_accepted_at')},
                     'actorUserId', p.proposal_accepted_by,
                     'successorOfferId', association.successor_offer_id)
                 WHEN p.source_kind = 'CHANGE_REQUEST'
                  AND p.request_resolution IN ${INTERVENTION_DECISION_RESOLUTIONS_SQL}
                   THEN jsonb_build_object(
                     'kind', p.request_resolution,
                     'at', ${interventionUtcSql('p.event_at')},
                     'actorUserId', p.closed_by_user_id,
                     'successorOfferId', NULL)
                 END
             ) || CASE WHEN p.source_kind = 'ASSIGNMENT_OFFER' THEN jsonb_build_object(
               'offer', jsonb_build_object(
                 'openedAt', ${interventionUtcSql('p.opened_at')},
                 'openedReason', p.opened_reason,
                 'acceptanceDueAt', ${interventionUtcSql('p.acceptance_due_at')},
                 'persistedState', p.persisted_state,
                 'expirySource', p.expiry_source,
                 'urgentReason', p.urgent_reason,
                 'closeReason', p.close_reason,
                 'openedByUserId', p.opened_by_user_id))
             ELSE '{}'::jsonb END)
             || CASE WHEN p.source_kind = 'CHANGE_REQUEST' THEN jsonb_build_object(
               'request', jsonb_build_object(
                 'status', 'CLOSED',
                 'reasonCode', p.request_reason_code,
                 'resolution', p.request_resolution,
                 'linkedJobCardId', p.linked_job_card_id))
             ELSE '{}'::jsonb END
             || jsonb_build_object('currentContext', jsonb_build_object(
               'jobTitle', current_job.title,
               'customer', CASE WHEN c.id IS NOT NULL THEN
                 jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status) END,
               'offerAssignee', ${personJson('assignee')},
               'closedBy', ${personJson('closer')},
               'resolutionActor', CASE
                 WHEN p.source_kind = 'ASSIGNMENT_OFFER' AND isfinite(p.proposal_accepted_at)
                   THEN ${personJson('approver')}
                 WHEN p.request_resolution IN ${INTERVENTION_DECISION_RESOLUTIONS_SQL} THEN ${personJson('closer')}
                 END,
               'linkedJobAvailable', linked_job.id IS NOT NULL))
             ORDER BY p.event_at DESC, p.source_kind_rank ASC, p.source_id ASC
           )
           FROM page p
           LEFT JOIN association ON p.source_kind = 'ASSIGNMENT_OFFER'
             AND association.source_id = p.source_id
           LEFT JOIN job_cards current_job ON current_job.organization_id = p.organization_id
             AND current_job.id = p.job_card_id
           LEFT JOIN customers c ON c.organization_id = current_job.organization_id
             AND c.id = current_job.customer_id
           LEFT JOIN users assignee ON assignee.organization_id = p.organization_id
             AND assignee.id = p.assignee_user_id
           LEFT JOIN users closer ON closer.organization_id = p.organization_id
             AND closer.id = p.closed_by_user_id
           LEFT JOIN users approver ON approver.organization_id = p.organization_id
             AND approver.id = p.proposal_accepted_by
           LEFT JOIN job_cards linked_job ON linked_job.organization_id = p.organization_id
             AND linked_job.id = p.linked_job_card_id
         ), '[]'::jsonb) AS items
    FROM resolved r
`;

type HistoryRow = {
  time_zone: string;
  from_date: string;
  to_date: string;
  start_at: string;
  end_exclusive_at: string;
  total_episodes: number;
  items: InterventionHistoryItem[];
};

export class PostgresInterventionHistoryReader implements InterventionHistoryReadPort {
  constructor(private readonly pool: Pool) {}

  async read(input: InterventionHistoryQuery): Promise<InterventionHistoryRead> {
    const after = input.after;
    const result = await this.pool.query<HistoryRow>(historySql, [
      input.organizationId,
      input.evaluatedAt,
      input.filter,
      input.fromDate,
      input.toDate,
      input.limit,
      after === null ? null : after[0],
      after === null ? null : after[1],
      after === null ? null : after[2],
      input.dataScope,
    ]);
    const row = result.rows[0];
    if (!row) throw new AppError('NOT_FOUND', 404, 'Kurum bulunamadı.');
    return {
      timeZone: row.time_zone,
      fromDate: row.from_date,
      toDate: row.to_date,
      startAt: row.start_at,
      endExclusiveAt: row.end_exclusive_at,
      totalEpisodes: row.total_episodes,
      rows: row.items.map(item => ({
        item,
        key: [
          item.eventAt,
          item.sourceKind === 'ASSIGNMENT_OFFER' ? 0 : 1,
          item.sourceId,
        ] as InterventionHistorySortKey,
      })),
    };
  }
}
