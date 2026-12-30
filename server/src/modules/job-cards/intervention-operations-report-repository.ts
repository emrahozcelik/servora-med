import type { Pool } from 'pg';

import { AppError } from '../../errors/index.js';
import {
  INTERVENTION_DECISION_RESOLUTIONS_SQL,
  interventionEpisodeCte,
  interventionOfferOutcomeSql,
  interventionProposalAssociationCte,
  interventionRangeCtes,
  interventionUtcSql as utc,
} from './intervention-history-repository.js';
import type {
  InterventionOperationsReportQuery,
  InterventionOperationsReportRead,
  InterventionReportDetail,
} from './intervention-operations-report.js';
import { interventionQueueMembershipCtes } from './intervention-queue-repository.js';
import { verifiedRecoveryEvidenceSql } from './intervention-recovery-evidence.js';
import { interventionTrackingMembershipCtes } from './intervention-tracking-repository.js';

const evaluatedAt = '$2::timestamptz';

// All of the callers below pass fixed SQL expressions. Every request value is bound separately.
const inRange = (at: string) => `(${at} >= r.start_at AND ${at} < r.end_exclusive_at AND ${at} <= ${evaluatedAt})`;
const seconds = (from: string, to: string) =>
  `CASE WHEN isfinite(${from}) AND isfinite(${to}) AND ${to} >= ${from}
        THEN extract(epoch FROM ${to} - ${from})::double precision END`;
const ageSummary = `jsonb_build_object(
  'medianSeconds', percentile_cont(0.5) WITHIN GROUP (ORDER BY age_seconds),
  'longestSeconds', max(age_seconds), 'unknownStart', count(*) FILTER (WHERE age_seconds IS NULL)
)`;

export const INTERVENTION_OPERATIONS_REPORT_SQL = `
  WITH RECURSIVE ${interventionRangeCtes('$3', '$4')},
  ${interventionEpisodeCte({ includeReportAnchors: true })},
  report_jobs AS MATERIALIZED (
    SELECT j.id, j.organization_id, j.type, j.status, j.manager_approved_at
      FROM job_cards j
     WHERE j.organization_id = $1::uuid AND j.status <> 'INVALIDATED'
  ), reason_cases AS MATERIALIZED (
    SELECT e.*, CASE WHEN outcome_code IN ('OFFER_DECLINED', 'OFFER_RELEASED') THEN close_reason
                     ELSE request_reason_code END AS reason_code
      FROM episodes e CROSS JOIN resolved r WHERE ${inRange('e.event_at')}
  ), reason_groups AS (
    SELECT source_kind, outcome_code, reason_code, count(*) AS count,
           sum(count(*)) OVER (PARTITION BY source_kind) AS denominator
      FROM reason_cases GROUP BY source_kind, outcome_code, reason_code
  ), decision_cases AS MATERIALIZED (
    SELECT e.* FROM episodes e CROSS JOIN resolved r
     WHERE NOT e.invalidated AND ${inRange('e.source_case_at')}
  ), live_queue AS MATERIALIZED (
    WITH ${interventionQueueMembershipCtes()}
    SELECT id, type, risk_level, offer_case, offer_id, offer_decision_at, request_id,
           requested_at, past_start_case, scheduled_at
      FROM active
  ), live_tracking AS MATERIALIZED (
    WITH ${interventionTrackingMembershipCtes()}
    SELECT id, job_card_id, type, opened_at, ${seconds('opened_at', evaluatedAt)} AS age_seconds
      FROM members
  ), live_cases AS MATERIALIZED (
    SELECT q.id AS job_card_id, q.type AS job_type, q.risk_level,
           x.source_kind, x.source_id, CASE WHEN isfinite(x.since) THEN x.since END AS since,
           ${seconds('x.since', evaluatedAt)} AS age_seconds
      FROM live_queue q
      CROSS JOIN LATERAL (VALUES
        ('ASSIGNMENT_OFFER', q.offer_id, q.offer_decision_at, q.offer_case),
        ('CHANGE_REQUEST', q.request_id, q.requested_at, q.request_id IS NOT NULL),
        ('UNACCEPTED_PAST_START', q.id, q.scheduled_at, q.past_start_case)
      ) x(source_kind, source_id, since, active)
     WHERE x.active
  ), live_job_ages AS (
    SELECT job_card_id, max(age_seconds) AS age_seconds FROM live_cases GROUP BY job_card_id
  ), eligible_offers AS MATERIALIZED (
    SELECT o.id, o.organization_id, o.job_card_id, o.assignee_user_id, o.opened_at,
           o.opened_reason, o.opened_by, o.acceptance_due_at, o.state, o.closed_at,
           o.closed_by, j.type AS job_type, ${inRange('o.opened_at')} AS opened_in_range,
           ${interventionOfferOutcomeSql} AS c1_outcome
      FROM report_jobs j
      JOIN job_card_assignment_offers o ON o.organization_id = j.organization_id AND o.job_card_id = j.id
      LEFT JOIN reason_cases e ON e.source_kind = 'ASSIGNMENT_OFFER' AND e.source_id = o.id
      LEFT JOIN (SELECT DISTINCT job_card_id FROM decision_cases) d ON d.job_card_id = o.job_card_id
      LEFT JOIN live_queue q ON q.offer_case AND q.offer_id = o.id
      CROSS JOIN resolved r
     WHERE o.opened_reason IN ('REASSIGN', 'RESCHEDULE', 'REOFFER')
       AND isfinite(o.opened_at)
       -- A clock-safe logical opening can be later than the C2 decision.
       -- Root decisions have their own observedAt cutoff below.
       AND (d.job_card_id IS NOT NULL OR (o.opened_at <= ${evaluatedAt}
         AND (${inRange('o.opened_at')} OR e.source_id IS NOT NULL OR q.id IS NOT NULL)))
  ), verified_offers AS MATERIALIZED (
    -- Only openings carrying recovery data can produce evidence. The shared
    -- validator still counts every matching activity, including duplicates.
    SELECT o.id, ${verifiedRecoveryEvidenceSql({ offer: 'o' })} AS evidence
      FROM eligible_offers o
      JOIN (
        SELECT DISTINCT a.job_card_id, lower(a.metadata ->> 'offerId') AS offer_id
          FROM job_card_activity_logs a
         WHERE a.organization_id = $1::uuid
           AND a.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED' AND a.metadata ? 'recovery'
      ) candidate ON candidate.job_card_id = o.job_card_id AND candidate.offer_id = o.id::text
  ), report_offers AS MATERIALIZED (
    SELECT o.*, v.evidence FROM eligible_offers o LEFT JOIN verified_offers v USING (id)
  ), accepted_proposals AS MATERIALIZED (
    SELECT o.id AS source_id, o.job_card_id, j.type AS job_type,
           o.assignee_user_id, o.proposal_accepted_by, o.proposal_accepted_at,
           'ASSIGNMENT_OFFER'::text AS source_kind
      FROM report_jobs j
      JOIN job_card_assignment_offers o ON o.organization_id = j.organization_id AND o.job_card_id = j.id
     WHERE o.proposal_accepted_at <= ${evaluatedAt}
  ), proposal_sources AS (
    SELECT o.* FROM accepted_proposals o CROSS JOIN resolved r
     WHERE (${inRange('o.proposal_accepted_at')}
         OR EXISTS (SELECT 1 FROM decision_cases d
                    WHERE d.source_kind = 'ASSIGNMENT_OFFER' AND d.source_id = o.source_id)
         OR EXISTS (SELECT 1 FROM reason_cases e
                     WHERE e.job_card_id = o.job_card_id AND e.opened_reason = 'PROPOSAL_ACCEPTED')
         OR EXISTS (SELECT 1 FROM live_queue q WHERE q.id = o.job_card_id AND q.offer_case))
  ), ${interventionProposalAssociationCte('proposal_sources')},
  proposals AS MATERIALIZED (
    SELECT p.*, a.successor_offer_id::uuid AS successor_offer_id
      FROM proposal_sources p JOIN association a USING (source_id)
     WHERE a.successor_offer_id IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM job_card_activity_logs other
          WHERE other.organization_id = $1::uuid AND other.job_card_id = p.job_card_id
            AND other.event_type = 'JOB_ACCEPTED' AND other.metadata ->> 'via' = 'TIME_PROPOSAL'
            AND lower(other.metadata ->> 'offerId') = a.successor_offer_id
            AND other.metadata ->> 'proposalOfferId' IS DISTINCT FROM p.source_id::text
       )
  ), root_decisions AS MATERIALIZED (
    SELECT o.id, o.job_card_id, o.opened_reason AS action, o.opened_by AS actor_id,
           (o.evidence ->> 'observedAt')::timestamptz AS decision_at,
           s.value ->> 'kind' AS kind, (s.value ->> 'id')::uuid AS source_id
      FROM report_offers o
      CROSS JOIN LATERAL jsonb_array_elements(o.evidence -> 'sources') s(value)
     WHERE o.evidence IS NOT NULL AND NOT (o.evidence ? 'continuesOfferId')
       AND s.value ->> 'role' IN ('INTERVENED', 'RESOLVED')
       AND s.value ->> 'kind' IN ('OFFER', 'CHANGE_REQUEST')
       AND (o.evidence ->> 'observedAt')::timestamptz <= ${evaluatedAt}
  ), decision_events AS (
    SELECT CASE kind WHEN 'OFFER' THEN 'ASSIGNMENT_OFFER' ELSE 'CHANGE_REQUEST' END AS source_kind,
           source_id, job_card_id, id AS decision_id, 'C2' AS decision_kind, decision_at, action
      FROM root_decisions
    UNION ALL
    SELECT 'ASSIGNMENT_OFFER', source_id, job_card_id, successor_offer_id, 'JOB_012',
           proposal_accepted_at, 'PROPOSAL_ACCEPTED' FROM proposals
    UNION ALL
    SELECT d.source_kind, d.source_id, d.job_card_id, d.source_id, 'REQUEST',
           d.physical_closed_at, d.request_resolution
      FROM decision_cases d
     WHERE d.request_resolution IN ${INTERVENTION_DECISION_RESOLUTIONS_SQL}
       AND d.closed_by_user_id IS NOT NULL AND d.physical_closed_at <= ${evaluatedAt}
       AND NOT EXISTS (
         SELECT 1 FROM root_decisions r
          WHERE r.kind = 'CHANGE_REQUEST' AND r.source_id = d.source_id
            AND r.job_card_id = d.job_card_id AND r.decision_at = d.physical_closed_at
            AND r.actor_id = d.closed_by_user_id
       )
  ), first_decisions AS MATERIALIZED (
    SELECT DISTINCT ON (source_kind, source_id) source_kind, source_id, job_card_id,
           decision_id, decision_kind, decision_at, action
      FROM decision_events
     ORDER BY source_kind, source_id, decision_at, decision_kind, decision_id
  ), decision_results AS MATERIALIZED (
    SELECT d.*, f.decision_id, f.decision_kind, f.decision_at, f.action,
           ${seconds('d.source_case_at', 'f.decision_at')} AS elapsed_seconds
      FROM decision_cases d
      LEFT JOIN first_decisions f
        ON f.source_kind = d.source_kind AND f.source_id = d.source_id AND f.job_card_id = d.job_card_id
  ), offer_answers AS MATERIALIZED (
    SELECT o.*, CASE
      WHEN o.evidence IS NULL THEN 'UNVERIFIED'
      WHEN o.state = 'ACCEPTED' AND o.closed_by = o.assignee_user_id
           AND isfinite(o.closed_at) AND o.closed_at <= ${evaluatedAt} THEN 'ACCEPTED'
      WHEN o.c1_outcome = 'OFFER_RELEASED' AND isfinite(o.closed_at)
           AND o.closed_at <= ${evaluatedAt} AND EXISTS (
        SELECT 1 FROM job_card_activity_logs a
         WHERE a.organization_id = o.organization_id AND a.job_card_id = o.job_card_id
           AND a.event_type = 'JOB_ACCEPTED' AND a.actor_id = o.assignee_user_id
           AND a.metadata ->> 'offerId' = o.id::text
           AND a.metadata ->> 'via' IS DISTINCT FROM 'TIME_PROPOSAL'
      ) THEN 'ACCEPTED'
      WHEN o.c1_outcome = 'OFFER_DECLINED' AND o.closed_at <= ${evaluatedAt}
           AND o.closed_by = o.assignee_user_id THEN 'DECLINED'
      WHEN o.c1_outcome = 'OFFER_EXPIRED' AND o.acceptance_due_at <= ${evaluatedAt} THEN 'EXPIRED'
      WHEN o.state = 'OPEN' THEN 'OPEN'
      WHEN o.state = 'WITHDRAWN' AND isfinite(o.closed_at) AND o.closed_at < o.acceptance_due_at
           AND o.closed_at <= ${evaluatedAt} THEN 'WITHDRAWN'
      ELSE 'UNKNOWN' END AS outcome,
      COALESCE(o.c1_outcome = 'OFFER_RELEASED' AND o.closed_at <= ${evaluatedAt}, FALSE) AS released
      FROM report_offers o
     WHERE o.opened_in_range
  ), proposal_answers AS MATERIALIZED (
    SELECT p.*, COALESCE(o.state = 'RELEASED' AND o.closed_at <= ${evaluatedAt}, FALSE) AS released
      FROM proposals p JOIN job_card_assignment_offers o
        ON o.organization_id = $1::uuid AND o.job_card_id = p.job_card_id AND o.id = p.successor_offer_id
      CROSS JOIN resolved r WHERE ${inRange('p.proposal_accepted_at')}
  ), verified_successors AS (
    SELECT id, job_card_id FROM report_offers
     WHERE evidence IS NOT NULL AND opened_at <= ${evaluatedAt}
    UNION ALL
    SELECT successor_offer_id, job_card_id FROM proposals GROUP BY successor_offer_id, job_card_id
  ), repeat_cases AS MATERIALIZED (
    SELECT e.source_id, e.job_card_id, e.job_type, e.event_at, e.outcome_code, q.id IS NOT NULL AS in_live_queue
      FROM reason_cases e JOIN verified_successors s ON s.id = e.source_id AND s.job_card_id = e.job_card_id
      LEFT JOIN live_queue q ON q.id = e.job_card_id AND q.offer_case AND q.offer_id = e.source_id
     WHERE e.source_kind = 'ASSIGNMENT_OFFER' AND NOT e.invalidated
       AND e.outcome_code IN ('OFFER_DECLINED', 'OFFER_RELEASED', 'OFFER_EXPIRED')
  ), live_reentries AS (
    SELECT DISTINCT q.id
      FROM live_queue q
      JOIN verified_successors s ON q.offer_case AND q.offer_id = s.id AND q.id = s.job_card_id
      JOIN job_card_assignment_offers o ON o.organization_id = $1::uuid AND o.id = s.id AND o.job_card_id = s.job_card_id
     WHERE CASE ${interventionOfferOutcomeSql}
             WHEN 'OFFER_EXPIRED' THEN o.acceptance_due_at <= ${evaluatedAt}
             WHEN 'OFFER_DECLINED' THEN o.closed_at <= ${evaluatedAt}
             WHEN 'OFFER_RELEASED' THEN o.closed_at <= ${evaluatedAt}
             ELSE FALSE END
  ), cancellations AS MATERIALIZED (
    SELECT j.organization_id, j.id, j.type, j.engagement_kind, j.source_job_card_id,
           j.customer_id, j.cancelled_at, j.cancelled_by, j.follow_up_cycle_end_reason
      FROM job_cards j JOIN report_jobs included ON included.id = j.id AND included.organization_id = j.organization_id
      CROSS JOIN resolved r
     WHERE j.status = 'CANCELLED' AND ${inRange('j.cancelled_at')}
       AND EXISTS (
         SELECT 1 FROM episodes e WHERE e.job_card_id = j.id AND e.physical_closed_at = j.cancelled_at AND e.closed_by_user_id = j.cancelled_by
           AND (e.request_resolution = 'CANCELLED' OR (e.persisted_state = 'WITHDRAWN' AND e.close_reason = 'CANCELLED'))
       )
  ), follow_up_cancels AS MATERIALIZED (
    SELECT c.*, a.actor_id, a.client_action_id, a.metadata -> 'followUpContinuity' AS continuity
      FROM cancellations c
      JOIN LATERAL (
        SELECT l.actor_id, l.client_action_id, l.metadata, count(*) OVER () AS matching
          FROM job_card_activity_logs l
         WHERE l.organization_id = c.organization_id AND l.job_card_id = c.id
           AND l.event_type = 'JOB_CANCELLED' AND l.actor_id = c.cancelled_by AND l.new_value ->> 'status' = 'CANCELLED'
      ) a ON a.matching = 1
     WHERE c.type = 'SALES_MEETING' AND c.engagement_kind = 'FOLLOW_UP'
  ), replacements AS (
    SELECT c.id, c.cancelled_at, c.type, replacement.id AS visit_job_id
      FROM follow_up_cancels c
      JOIN LATERAL (
        SELECT j.id, count(*) OVER () AS matching
          FROM job_card_activity_logs a
          JOIN job_cards j ON j.organization_id = a.organization_id AND j.id = a.job_card_id
         WHERE a.organization_id = c.organization_id AND a.event_type = 'JOB_CREATED'
           AND a.actor_id = c.actor_id AND a.client_action_id = c.client_action_id
           AND a.metadata ->> 'replacesJobCardId' = c.id::text
           AND a.metadata ->> 'sourceJobCardId' = c.source_job_card_id::text
           AND j.id <> c.id AND j.type = 'SALES_MEETING' AND j.engagement_kind = 'FOLLOW_UP'
           AND j.customer_id IS NOT DISTINCT FROM c.customer_id
           AND j.source_job_card_id = c.source_job_card_id
      ) replacement ON replacement.matching = 1
      JOIN report_jobs valid_replacement ON valid_replacement.id = replacement.id
     WHERE c.continuity ->> 'decision' = 'RESCHEDULE'
  ), continuity_actions AS MATERIALIZED (
    SELECT o.id AS source_id, o.job_card_id, o.job_type, o.opened_at AS action_at,
           CASE o.opened_reason WHEN 'REASSIGN' THEN 'STAFF_CHANGED'
             WHEN 'RESCHEDULE' THEN 'RESCHEDULED_SAME_STAFF' ELSE 'REOFFERED' END AS action,
           CASE WHEN o.job_type = 'SALES_MEETING' THEN o.job_card_id END AS visit_job_id
      FROM report_offers o WHERE o.opened_in_range AND o.evidence IS NOT NULL
    UNION ALL
    SELECT successor_offer_id, job_card_id, job_type, proposal_accepted_at, 'PROPOSAL_ACCEPTED',
           CASE WHEN job_type = 'SALES_MEETING' THEN job_card_id END
      FROM proposal_answers
    UNION ALL
    SELECT id, id, type, cancelled_at, 'REPLACEMENT_VISIT_CREATED', visit_job_id FROM replacements
    UNION ALL
    SELECT id, id, type, cancelled_at, 'JOB_CANCELLED', NULL::uuid FROM cancellations
    UNION ALL
    SELECT id, id, type, cancelled_at, 'FOLLOW_UP_CYCLE_ENDED', NULL::uuid FROM follow_up_cancels c
     WHERE c.continuity ->> 'decision' = 'END_CYCLE'
       AND c.continuity ->> 'endReason' = c.follow_up_cycle_end_reason
  ), continuity AS MATERIALIZED (
    SELECT c.*, COALESCE(j.status = 'COMPLETED' AND j.manager_approved_at <= ${evaluatedAt} AND d.meeting_at <= ${evaluatedAt}
       AND isfinite(d.meeting_at) AND d.outcome IS NOT NULL, FALSE) AS visit_held
      FROM continuity_actions c
      LEFT JOIN report_jobs j ON j.id = c.visit_job_id
      LEFT JOIN job_card_meeting_details d ON d.organization_id = j.organization_id AND d.job_card_id = j.id
  ), acceptance_counts AS (
    SELECT count(*) FILTER (WHERE outcome <> 'UNVERIFIED') AS total,
           count(*) FILTER (WHERE outcome = 'ACCEPTED') AS accepted,
           count(*) FILTER (WHERE outcome IN ('ACCEPTED', 'DECLINED', 'EXPIRED')) AS denominator,
           count(*) FILTER (WHERE outcome = 'DECLINED') AS declined,
           count(*) FILTER (WHERE outcome = 'EXPIRED') AS expired,
           count(*) FILTER (WHERE outcome = 'OPEN') AS open,
           count(*) FILTER (WHERE outcome = 'WITHDRAWN') AS withdrawn,
           count(*) FILTER (WHERE outcome = 'UNKNOWN') AS unknown,
           count(*) FILTER (WHERE outcome = 'UNVERIFIED') AS unverified,
           count(*) FILTER (WHERE outcome <> 'UNVERIFIED' AND released) AS released
      FROM offer_answers
  ), summary AS (
    SELECT jsonb_build_object(
      'reasons', (SELECT jsonb_build_object(
        'totalCases', count(*), 'totalJobs', count(DISTINCT job_card_id),
        'invalidatedCases', count(*) FILTER (WHERE invalidated),
        'groups', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'sourceKind', source_kind, 'outcomeCode', outcome_code, 'reasonCode', reason_code,
          'count', count, 'denominator', denominator
        ) ORDER BY source_kind, outcome_code, reason_code), '[]'::jsonb) FROM reason_groups)
      ) FROM reason_cases),
      'decisions', (SELECT jsonb_build_object(
        'totalCases', count(*), 'measurableCases', count(elapsed_seconds),
        'totalDecisions', count(DISTINCT (decision_kind, decision_id)) FILTER (WHERE decision_id IS NOT NULL),
        'actions', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', action, 'count', count)
                        ORDER BY action), '[]'::jsonb)
                      FROM (SELECT action, count(DISTINCT (decision_kind, decision_id))
                              FROM decision_results WHERE decision_id IS NOT NULL GROUP BY action) a),
        'medianSeconds', percentile_cont(0.5) WITHIN GROUP (ORDER BY elapsed_seconds),
        'meanSeconds', avg(elapsed_seconds::numeric)::double precision, 'notMeasurable', jsonb_build_object(
          'noVerifiedDecision', count(*) FILTER (WHERE decision_id IS NULL),
          'inconsistentTime', count(*) FILTER (WHERE decision_id IS NOT NULL AND elapsed_seconds IS NULL))
      ) FROM decision_results),
      'acceptance', (SELECT jsonb_build_object(
        'totalOffers', total, 'numerator', accepted, 'denominator', denominator,
        'rate', accepted::double precision / NULLIF(denominator, 0),
        'declined', declined, 'expired', expired, 'open', open, 'withdrawn', withdrawn,
        'unknownOutcome', unknown, 'unverifiedCandidates', unverified, 'released', released,
        'proposalAccepted', (SELECT count(*) FROM proposal_answers)
      ) FROM acceptance_counts),
      'repeat', (SELECT jsonb_build_object(
        'totalOffers', count(*), 'declined', count(*) FILTER (WHERE outcome_code = 'OFFER_DECLINED'),
        'released', count(*) FILTER (WHERE outcome_code = 'OFFER_RELEASED'),
        'expired', count(*) FILTER (WHERE outcome_code = 'OFFER_EXPIRED'),
        'liveReenteredJobs', (SELECT count(*) FROM live_reentries)
      ) FROM repeat_cases),
      'waiting', jsonb_build_object(
        'totalCases', (SELECT count(*) FROM live_cases), 'totalJobs', (SELECT count(*) FROM live_queue),
        'appointmentRiskJobs', (SELECT count(*) FROM live_queue WHERE risk_level IN ('WATCH', 'HIGH', 'CRITICAL')),
        'cases', (SELECT ${ageSummary} FROM live_cases),
        'jobs', (SELECT ${ageSummary} FROM live_job_ages)),
      'tracking', (SELECT ${ageSummary} || jsonb_build_object('totalOffers', count(*)) FROM live_tracking),
      'continuity', (SELECT jsonb_build_object(
        'actions', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', action, 'count', count)
           ORDER BY action), '[]'::jsonb) FROM (SELECT action, count(*) FROM continuity GROUP BY action) a),
        'heldVisits', count(DISTINCT visit_job_id) FILTER (WHERE visit_held)
      ) FROM continuity)
    ) AS metrics
  ), detail(metric, kind, source_id, job_card_id, job_type, at, facts) AS MATERIALIZED (
    SELECT 'REASONS', source_kind, source_id, job_card_id, job_type, event_at,
           jsonb_build_object('sourceKind', source_kind, 'outcomeCode', outcome_code,
                              'reasonCode', reason_code, 'invalidated', invalidated)
      FROM reason_cases WHERE $5::text = 'REASONS'
    UNION ALL
    SELECT 'DECISIONS', source_kind, source_id, job_card_id, job_type, source_case_at,
           jsonb_build_object('sourceKind', source_kind, 'decisionAt', ${utc('decision_at')},
             'decisionAction', action, 'seconds', elapsed_seconds,
             'notMeasurable', CASE WHEN decision_id IS NULL THEN 'NO_VERIFIED_DECISION'
                                   WHEN elapsed_seconds IS NULL THEN 'INCONSISTENT_TIME' END)
      FROM decision_results WHERE $5::text = 'DECISIONS'
    UNION ALL
    SELECT 'ACCEPTANCE', 'ASSIGNMENT_OFFER', id, job_card_id, job_type, opened_at,
           jsonb_build_object('outcome', outcome, 'released', outcome <> 'UNVERIFIED' AND released)
      FROM offer_answers WHERE $5::text = 'ACCEPTANCE'
    UNION ALL
    SELECT 'ACCEPTANCE', 'PROPOSAL_ACCEPTED', successor_offer_id, job_card_id, job_type, proposal_accepted_at,
           jsonb_build_object('outcome', 'PROPOSAL_ACCEPTED', 'released', released)
      FROM proposal_answers WHERE $5::text = 'ACCEPTANCE'
    UNION ALL
    SELECT 'REPEAT', 'ASSIGNMENT_OFFER', source_id, job_card_id, job_type, event_at,
           jsonb_build_object('outcome', outcome_code, 'inLiveQueue', in_live_queue)
      FROM repeat_cases WHERE $5::text = 'REPEAT'
    UNION ALL
    SELECT 'WAITING', source_kind, source_id, job_card_id, job_type, since,
           jsonb_build_object('sourceKind', source_kind, 'seconds', age_seconds, 'riskLevel', risk_level)
      FROM live_cases WHERE $5::text = 'WAITING'
    UNION ALL
    SELECT 'TRACKING', 'ASSIGNMENT_OFFER', id, job_card_id, type, opened_at,
           jsonb_build_object('seconds', age_seconds)
      FROM live_tracking WHERE $5::text = 'TRACKING'
    UNION ALL
    SELECT 'CONTINUITY', action, source_id, job_card_id, job_type, action_at,
           jsonb_build_object('action', action, 'visitJobId', visit_job_id, 'visitHeld', visit_held)
      FROM continuity WHERE $5::text = 'CONTINUITY'
  ), detail_snapshot AS (
    -- Compare the full selected cohort across pages using fixed-length row hashes.
    SELECT count(*)::int AS total,
           COALESCE(string_agg(
             sha256(convert_to(jsonb_build_array(
               metric, kind, source_id, job_card_id, job_type, ${utc('at')}, facts
             )::text, 'UTF8')),
             ''::bytea ORDER BY at DESC NULLS LAST, kind, source_id
           ), ''::bytea) AS row_hashes
      FROM detail
  ), detail_page AS (
    SELECT *, COALESCE(at, '-infinity'::timestamptz) AS sort_at
      FROM detail
     WHERE $7::timestamptz IS NULL OR COALESCE(at, '-infinity'::timestamptz) < $7::timestamptz
       OR (COALESCE(at, '-infinity'::timestamptz) = $7::timestamptz AND (kind, source_id) > ($8::text, $9::uuid))
     ORDER BY sort_at DESC, kind, source_id
     LIMIT $6::int
  )
  SELECT jsonb_build_object(
      'fromDate', to_char(r.from_date, 'YYYY-MM-DD'), 'toDate', to_char(r.to_date, 'YYYY-MM-DD'),
      'timeZone', r.timezone, 'startAt', ${utc('r.start_at')}, 'endExclusiveAt', ${utc('r.end_exclusive_at')}
    ) AS range, metrics AS summary, detail_snapshot.total AS detail_total,
    encode(sha256(convert_to(metrics::text, 'UTF8') || detail_snapshot.row_hashes), 'hex') AS snapshot_fingerprint,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object(
       'key', jsonb_build_array(COALESCE(${utc('at')}, '-infinity'), kind, source_id),
       'item', facts || jsonb_build_object('metric', metric, 'sourceId', source_id, 'jobCardId', job_card_id,
                                          'jobType', job_type, 'at', ${utc('at')})
     ) ORDER BY sort_at DESC, kind, source_id), '[]'::jsonb) FROM detail_page) AS items
    FROM resolved r CROSS JOIN summary CROSS JOIN detail_snapshot
`;

export function interventionOperationsReportParameters(input: InterventionOperationsReportQuery) {
  return [
    input.organizationId, input.evaluatedAt, input.fromDate, input.toDate,
    input.metric, input.limit, ...(input.after ?? [null, null, null]),
  ];
}

type ReportRow = Pick<InterventionOperationsReportRead, 'range' | 'summary'> & {
  detail_total: number;
  snapshot_fingerprint: string;
  items: Array<{ item: InterventionReportDetail; key: InterventionOperationsReportRead['rows'][number]['key'] }>;
};

export class PostgresInterventionOperationsReportReader {
  constructor(private readonly pool: Pool) {}

  async read(input: InterventionOperationsReportQuery): Promise<InterventionOperationsReportRead> {
    const result = await this.pool.query<ReportRow>(
      INTERVENTION_OPERATIONS_REPORT_SQL, interventionOperationsReportParameters(input),
    );
    const row = result.rows[0];
    if (!row) throw new AppError('NOT_FOUND', 404, 'Kurum bulunamadı.');
    return {
      range: row.range, summary: row.summary, detailTotal: row.detail_total,
      snapshotFingerprint: row.snapshot_fingerprint, rows: row.items,
    };
  }
}
