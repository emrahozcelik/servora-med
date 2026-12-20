-- Faz 1.4 aggregate-only production baseline (read-only).
--
-- Owning roadmap: docs/backlog/2026-12-09-opnex-roadmap/README.md ("Faz 1.4
-- başlangıç örneklemi"). This file is the measurement instrument for that
-- baseline sample; it records nothing and writes nothing.
--
-- WHAT THIS EMITS
--   Exactly one result set with the columns
--     metric text, granularity text ('total'|'week'|'month'),
--     bucket_start date (NULL for 'total'), d1 text, d2 text, d3 text,
--     n bigint
--   and one row per (metric, granularity, bucket, d1, d2, d3).
--   d1/d2/d3 are the metric's own dimensions; NULL means "not used by this
--   metric". Their meaning is documented per metric below. Time buckets are
--   Europe/Istanbul calendar buckets: 'week' starts on Monday (ISO week),
--   'month' starts on the 1st. Week and month buckets at window edges can be
--   partial (for example, bucket_start may precede start_date).
--
--   ZERO VS NO DATA:
--   Every metric in the fixed metric list emits a 'total' row even when it has
--   zero events in the window (n = 0, d1/d2/d3 NULL). 'week' and 'month' rows
--   are only emitted when events exist.
--   - An n = 0 'total' row means MEASURED AND ZERO EVENTS.
--   - A metric missing from the output means NOT MEASURED (script error).
--   - Rates are computed later in the analysis step and must be reported as
--     "not computable" when the denominator is 0.
--
--   RUN-TIME VS EVENT-TIME STATE:
--   Some dimensions and metrics reflect the state AT RUN TIME, not at event
--   time: notification read/dismissed state (N1_in_app_notifications),
--   job_invalidated (j.status = 'INVALIDATED'), current follow-up proposal
--   (PROXY_revision_on_job_with_current_proposal, D1_jobs_with_current_proposal),
--   replacement flag (D2_follow_up_jobs_opened), and C0_jobs_created status
--   class. Therefore, the run timestamp must be recorded alongside the CSV,
--   and a later re-run can differ for the same window.
--
--   PAIRED DECISION DE-DUPLICATION PROOF (M4 / M4B / Q_):
--   Paired visit+sale manager decisions (REQUEST_REVISION, WITHDRAW_APPROVAL,
--   RESUME) go through applyPairCardTransition (server/src/modules/job-cards/
--   service.ts). The VISIT card's activity row is written UNCONDITIONALLY and
--   the SALE card's activity row is written CONDITIONALLY (only when the sale
--   also moves), both in the same transaction via appendActivity with
--   created_at DEFAULT NOW() (so they share created_at), and both carry metadata
--   pair = true and linkedJobCardId = the other card.
--   - M4_revision_requested_activity_rows / M4B_approval_withdrawn_activity_rows
--     count raw activity rows (including both halves of a pair).
--   - M4_revision_decisions / M4B_approval_withdrawal_decisions count one row
--     per manager decision by excluding SALE rows when pair = 'true' (the
--     visit row stands for the pair).
--   - Q_pair_sale_rows_without_visit_row verifies the proof: it counts pair
--     SALE rows that lack a matching pair row of the same event_type and
--     created_at on linkedJobCardId in the same organization. Expected value is
--     0; if Q_ is non-zero, the de-duplication proof does not hold and the
--     analysis must report the *_activity_rows counts instead of *_decisions.
--
-- WHAT THIS DELIBERATELY DOES NOT DO
--   - It emits COUNTS ONLY. No ratio, rate, percentage, median, duration or
--     ranking appears anywhere. A rate whose denominator is zero must stay
--     "not computable" in the later analysis step, so this script never
--     divides.
--   - It does not reimplement the RESCUE-006 / JOB-018 intervention report
--     (docs/features/intervention-operations-report.md). Decision time,
--     acceptance rate, repeat refusal, waiting age and the C1/C2 evidence
--     validators belong to that contract. This script only counts events so a
--     later, reviewed computation has a fixed numerator/denominator spine.
--   - The M0/M1/M1A/M2/M2A metrics measure overlapping populations on purpose.
--     An assignment decline is both an offer row and a JOB_ASSIGNMENT_DECLINED
--     activity; they are cross-checks and must NEVER be summed into a single
--     "negative event" figure (event-catalog §0.1, §1.5, §2.5).
--
-- OUTPUT PRIVACY
--   The result set contains counts and enum codes only. It never selects a
--   UUID, organization/user/customer name, e-mail, phone, job title, note or
--   any other free text. Free-text columns (close_text,
--   job_card_change_requests.reason_text/resolution_note, job_cards
--   .revision_reason/.cancel_reason, follow_up_*_instructions,
--   job_card_notes.note) are never read; where their presence matters, only a
--   'true'/'false' derived flag is emitted. Do not add such a column to this
--   script.
--   Even as aggregate counts, the emitted CSV is sensitive (small cells can
--   re-identify people) and must stay in the private operational record.
--
-- READ-ONLY GUARANTEES
--   - One REPEATABLE READ READ ONLY transaction pins a single MVCC snapshot
--     for the whole result set and makes any accidental write fail.
--   - statement_timeout / lock_timeout / idle_in_transaction_session_timeout
--     bound the run so a baseline sample cannot become an incident.
--   - The script ends with ROLLBACK; it never commits.
--
-- REQUIRED psql VARIABLES (the script aborts if any is missing; there are no
-- defaults):
--   org_id     = organization UUID to report on. Every metric subquery filters
--                organization_id = :'org_id'.
--   start_date = first organization-local day of the window, YYYY-MM-DD
--                (inclusive).
--   end_date   = last organization-local day of the window, YYYY-MM-DD
--                (inclusive). The half-open window is
--                [start_date 00:00, end_date + 1 day 00:00) in Europe/Istanbul.
--
-- CONNECTION / CREDENTIAL RULES
--   - NEVER pass a credential-bearing PostgreSQL URL in psql process argv
--     (never `psql "$PRODUCTION_DATABASE_URL"`); the password would land in the
--     shell history and in the process list.
--   - Use local OS peer authentication as a preauthorized read-only role, OR a
--     preauthorized read-only service alias (PGSERVICE / ~/.pg_service.conf)
--     paired with PGPASSFILE (mode 0600). This file does not create, assume or
--     store any credential or connection alias.
--   - Keep the emitted CSV outside the repository; it is an operational
--     record, not a source artifact.
--
-- EXAMPLE INVOCATION (no URL and no password on argv):
--   PGSERVICE=<readonly_service_alias> PGPASSFILE=/path/to/readonly.pgpass \
--     psql -X --csv -v ON_ERROR_STOP=1 \
--       -v org_id=<organization_uuid> \
--       -v start_date=YYYY-MM-DD \
--       -v end_date=YYYY-MM-DD \
--       -f docs/operations/sql/faz-1-4-baseline-v1.sql
--
-- VERIFIED AGAINST
--   Schema head 081_user_avatars. Table/column/vocabulary decisions were
--   checked against server/src/db/migrations; where the pre-analysis event
--   catalog and the code disagreed, the code wins. The corrections that matter
--   for reading this output:
--
--   1. A DECLINED/RELEASED offer always carries close_text at head 081 (065
--      job_card_assignment_offers_closure_check). "Declined without close
--      text" is therefore not representable; the optional answer detail is
--      suggested_solution (076), which is what d2 reports. The close_text
--      presence flag is kept only as a structural guard.
--   2. The decline/release close_reason vocabulary is wider than the five
--      codes 065 introduced: 076 adds OUT_OF_TOWN, CUSTOMER_POSTPONED and
--      WRONG_PRODUCT (076:133-144). d1 passes the stored code through instead
--      of enumerating it, so a later widening cannot silently drop rows.
--   3. `job.accepted` is a realtime_events event_type, NOT an
--      in_app_notifications kind. The head kind vocabulary is owned by 069;
--      N1 passes it through for the same reason as (2).
--   4. D3's window instant is confirmed as cancelled_at: the CANCEL branch
--      writes cancelled_at and follow_up_cycle_end_reason in the same update
--      (server/src/modules/job-cards/repository.ts:3699 and :3702), and the 062
--      CHECK forbids a reason without a cancelled_at.
--
--   The one thing the schema does not record is a follow-up proposal
--   rejection: the proposal columns are last-write-wins and no history exists,
--   which is why PROXY_* is a proxy and no rejection rate may be computed.

\set ON_ERROR_STOP on

-- Suppress command tags (BEGIN/SET/ROLLBACK) so --csv emits ONLY the single
-- result set. Without this, a CSV consumer sees five non-CSV status lines.
\set QUIET on

-- Open the protected read-only snapshot transaction and set all safety
-- timeouts BEFORE any database-accessing validation or query.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '1s';
SET LOCAL idle_in_transaction_session_timeout = '120s';
SET LOCAL datestyle = 'ISO, YMD';

-- Fail fast and legibly on a missing required variable instead of letting an
-- unexpanded :'name' surface as a confusing syntax error later.
\if :{?org_id}
\else
  \warn 'ERROR: -v org_id=<organization_uuid> is required'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_MISSING_VARIABLE: -v org_id=<organization_uuid> is required'; END $$;
\endif
\if :{?start_date}
\else
  \warn 'ERROR: -v start_date=YYYY-MM-DD is required'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_MISSING_VARIABLE: -v start_date=YYYY-MM-DD is required'; END $$;
\endif
\if :{?end_date}
\else
  \warn 'ERROR: -v end_date=YYYY-MM-DD is required'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_MISSING_VARIABLE: -v end_date=YYYY-MM-DD is required'; END $$;
\endif

-- Read-only input/precondition guard inside the protected transaction.
SELECT
  (:'org_id'::text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') AS org_id_valid,
  (:'start_date'::text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') AS start_fmt_valid,
  (:'end_date'::text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') AS end_fmt_valid
\gset _g_

\if :_g_org_id_valid
\else
  \warn 'ERROR: org_id must be a valid UUID'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: org_id must be a valid UUID'; END $$;
\endif
\if :_g_start_fmt_valid
\else
  \warn 'ERROR: start_date must match YYYY-MM-DD'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: start_date must match YYYY-MM-DD'; END $$;
\endif
\if :_g_end_fmt_valid
\else
  \warn 'ERROR: end_date must match YYYY-MM-DD'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: end_date must match YYYY-MM-DD'; END $$;
\endif

SELECT
  (:'start_date'::date <= :'end_date'::date) AS range_valid,
  (:'end_date'::date < (NOW() AT TIME ZONE 'Europe/Istanbul')::date) AS window_complete,
  EXISTS (
    SELECT 1
      FROM organizations o
     WHERE o.id = :'org_id'::uuid
       AND o.timezone = 'Europe/Istanbul'
  ) AS org_valid
\gset _g_

\if :_g_range_valid
\else
  \warn 'ERROR: start_date must be <= end_date'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: start_date must be <= end_date'; END $$;
\endif
\if :_g_window_complete
\else
  \warn 'ERROR: end_date must be before the current date in Europe/Istanbul'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: end_date must be before current date in Europe/Istanbul'; END $$;
\endif
\if :_g_org_valid
\else
  \warn 'ERROR: organization not found or timezone is not Europe/Istanbul'
  DO $$ BEGIN RAISE EXCEPTION 'FAZ14_BASELINE_INVALID_INPUT: organization not found or timezone is not Europe/Istanbul'; END $$;
\endif

WITH bounds AS (
  -- Inclusive organization-local dates turned into one half-open timestamptz
  -- window. The organization timezone is Europe/Istanbul for every baseline
  -- sample; do not rely on the session TimeZone setting for bucket edges.
  SELECT (:'start_date'::date)::timestamp AT TIME ZONE 'Europe/Istanbul' AS window_start,
         ((:'end_date'::date + 1)::timestamp) AT TIME ZONE 'Europe/Istanbul' AS window_end
),
events AS (

  -- M0_assignment_accepted_events
  --   Count of JOB_ACCEPTED activity rows in the window. The activity log is
  --   the only place a staff acceptance survives: accepting and then releasing
  --   rewrites the offer row and clears job_cards.accepted_at/accepted_by
  --   (event-catalog §2.5, repository.ts release path). d1 = job_invalidated,
  --   'true'/'false' from the job's CURRENT status so invalidated history stays
  --   visible without being dropped from the count. d2 = acceptance kind:
  --   'TIME_PROPOSAL' (manager confirmation of a JOB-012 time proposal, NOT a
  --   staff acceptance; RESCUE-006 §5.3 and intervention-operations-report-
  --   repository.ts:166-169 exclude it), 'OFFER' (offer-backed staff
  --   acceptance), or 'NO_OFFER' (offer-less/legacy acceptance).
  SELECT 'M0_assignment_accepted_events'::text AS metric,
         10::int AS metric_rank,
         a.created_at AS at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END AS d1,
         CASE
           WHEN a.metadata->>'via' = 'TIME_PROPOSAL' THEN 'TIME_PROPOSAL'
           WHEN a.metadata ? 'offerId' THEN 'OFFER'
           ELSE 'NO_OFFER'
         END AS d2,
         NULL::text AS d3
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_ACCEPTED'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M1_assignment_declined
  --   Staff answers that declined an assignment offer. Window: closed_at.
  --   state='DECLINED' is required in addition to the reason vocabulary,
  --   because decline and release share close_reason codes (065/076 closure
  --   CHECK). d1 = close_reason, d2 = suggested_solution ('NOT_RECORDED' when
  --   NULL: legacy pre-076 or untyped answer), d3 = job_invalidated.
  SELECT 'M1_assignment_declined',
         20,
         o.closed_at,
         o.close_reason,
         COALESCE(o.suggested_solution, 'NOT_RECORDED'),
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END
    FROM job_card_assignment_offers o
    JOIN job_cards j
      ON j.id = o.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE o.organization_id = :'org_id'::uuid
     AND o.state = 'DECLINED'
     AND o.closed_at >= b.window_start
     AND o.closed_at <  b.window_end

  UNION ALL

  -- M1_assignment_declined_close_text_present
  --   Same population as M1; d1 = 'true'/'false' for a non-empty close_text,
  --   and the text itself is never selected. Note that the 065/076 closure
  --   CHECK already requires close_text on DECLINED/RELEASED, so at head 081
  --   this dimension is expected to be uniformly 'true'. It is kept as an
  --   independent structural guard (and as proof that the writer never stores
  --   a blank answer), NOT as an input to any rate.
  SELECT 'M1_assignment_declined_close_text_present',
         30,
         o.closed_at,
         CASE WHEN length(btrim(o.close_text)) > 0 THEN 'true' ELSE 'false' END,
         NULL::text,
         NULL::text
    FROM job_card_assignment_offers o
    CROSS JOIN bounds b
   WHERE o.organization_id = :'org_id'::uuid
     AND o.state = 'DECLINED'
     AND o.closed_at >= b.window_start
     AND o.closed_at <  b.window_end

  UNION ALL

  -- M2_assignment_released
  --   Staff released an assignment they had accepted. Window: closed_at.
  --   Same dimensions as M1.
  SELECT 'M2_assignment_released',
         40,
         o.closed_at,
         o.close_reason,
         COALESCE(o.suggested_solution, 'NOT_RECORDED'),
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END
    FROM job_card_assignment_offers o
    JOIN job_cards j
      ON j.id = o.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE o.organization_id = :'org_id'::uuid
     AND o.state = 'RELEASED'
     AND o.closed_at >= b.window_start
     AND o.closed_at <  b.window_end

  UNION ALL

  -- M1A_activity_declined
  --   JOB_ASSIGNMENT_DECLINED activity rows. This is a CROSS-CHECK of M1, not a
  --   second component of it: a difference means a writer path skipped the
  --   activity or the offer, and it must be investigated, never summed away.
  SELECT 'M1A_activity_declined',
         50,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         NULL::text,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_ASSIGNMENT_DECLINED'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M2A_activity_released
  --   JOB_ASSIGNMENT_RELEASED activity rows; cross-check of M2, never summed
  --   with it.
  SELECT 'M2A_activity_released',
         60,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         NULL::text,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_ASSIGNMENT_RELEASED'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M3_change_requests_opened
  --   Staff change/termination requests raised in the window. d1 = reason_code,
  --   d2 = job_status_at_request, d3 = job_invalidated. This window is
  --   independent of M3_change_requests_resolved: a request can open in one
  --   window and close in another, so the two are never combined into one rate
  --   by this script.
  SELECT 'M3_change_requests_opened',
         70,
         r.requested_at,
         r.reason_code,
         r.job_status_at_request,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END
    FROM job_card_change_requests r
    JOIN job_cards j
      ON j.id = r.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE r.organization_id = :'org_id'::uuid
     AND r.requested_at >= b.window_start
     AND r.requested_at <  b.window_end

  UNION ALL

  -- M3_change_requests_resolved
  --   Recorded resolutions in the window (window column: resolved_at).
  --   d1 = resolution, d2 = resolution_note present 'true'/'false' (the note
  --   text is never read), d3 = job_invalidated. SUPERSEDED and CANCELLED are
  --   side effects of the job's own command, not a management decision
  --   (event-catalog §3.5); they stay in the count under their own code and are
  --   separated at analysis time, never merged with REJECTED.
  SELECT 'M3_change_requests_resolved',
         80,
         r.resolved_at,
         r.resolution,
         CASE WHEN length(btrim(r.resolution_note)) > 0 THEN 'true' ELSE 'false' END,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END
    FROM job_card_change_requests r
    JOIN job_cards j
      ON j.id = r.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE r.organization_id = :'org_id'::uuid
     AND r.state = 'CLOSED'
     AND r.resolved_at >= b.window_start
     AND r.resolved_at <  b.window_end

  UNION ALL

  -- M4_revision_requested_activity_rows
  --   Raw manager revision request activity rows (NOT de-duplicated manager
  --   decisions; a paired visit+sale revision writes two rows). The activity
  --   log is the count source: job_cards.revision_requested_* columns are
  --   overwritten by every revision and the status is transient (event-catalog
  --   §4.1, §4.5). d1 = job_invalidated, d2 = pair ('true'/'false'), d3 = job
  --   type. There is no revision reason code in the schema.
  SELECT 'M4_revision_requested_activity_rows',
         90,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE WHEN a.metadata->>'pair' = 'true' THEN 'true' ELSE 'false' END,
         j.type
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_REVISION_REQUESTED'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M4_revision_decisions
  --   Manager revision decisions: same population as M4_revision_requested_
  --   activity_rows restricted to rows where NOT pair OR job type <> 'SALE'
  --   (the visit row stands for a paired visit+sale decision; non-pair SALE
  --   revisions still count). Valid when Q_pair_sale_rows_without_visit_row = 0.
  --   d1 = job_invalidated, d2 = pair ('true'/'false'), d3 = NULL.
  SELECT 'M4_revision_decisions',
         95,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE WHEN a.metadata->>'pair' = 'true' THEN 'true' ELSE 'false' END,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_REVISION_REQUESTED'
     AND (a.metadata->>'pair' IS DISTINCT FROM 'true' OR j.type <> 'SALE')
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M4B_approval_withdrawn_activity_rows
  --   Raw approval-withdrawn activity rows (NOT de-duplicated decisions).
  --   Separate management action from a revision request and never added to M4
  --   (event-catalog §4.5). d1 = job_invalidated, d2 = pair ('true'/'false'),
  --   d3 = job type.
  SELECT 'M4B_approval_withdrawn_activity_rows',
         100,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE WHEN a.metadata->>'pair' = 'true' THEN 'true' ELSE 'false' END,
         j.type
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_APPROVAL_WITHDRAWN'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M4B_approval_withdrawal_decisions
  --   Manager approval-withdrawal decisions: same population as M4B_approval_
  --   withdrawn_activity_rows restricted to rows where NOT pair OR job type <>
  --   'SALE'. Valid when Q_pair_sale_rows_without_visit_row = 0.
  --   d1 = job_invalidated, d2 = pair ('true'/'false'), d3 = NULL.
  SELECT 'M4B_approval_withdrawal_decisions',
         105,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE WHEN a.metadata->>'pair' = 'true' THEN 'true' ELSE 'false' END,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_APPROVAL_WITHDRAWN'
     AND (a.metadata->>'pair' IS DISTINCT FROM 'true' OR j.type <> 'SALE')
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- M4C_job_cancelled
  --   Job cancellation activities in the window. d1 = job type, d2 =
  --   job_invalidated.
  SELECT 'M4C_job_cancelled',
         110,
         a.created_at,
         j.type,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_CANCELLED'
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- PROXY_revision_on_job_with_current_proposal
  --   *** THIS IS A PROXY AND NOT A FOLLOW-UP PROPOSAL REJECTION RATE. ***
  --   It counts M4 decision events whose job CURRENTLY carries a follow-up
  --   proposal (follow_up_proposed_at IS NOT NULL). Uses the M4 decision
  --   population (NOT pair OR type <> 'SALE'); SALE cards can never match
  --   anyway because migration 080 job_cards_sale_fields_check forbids
  --   follow_up_* columns on SALE cards. The proposal columns are
  --   last-write-wins: a later SUBMIT_FOR_APPROVAL overwrites or clears them,
  --   and APPROVE does not clear them, so this counter can include a revision
  --   raised before the proposal existed and can miss one raised when a
  --   proposal was present but was later overwritten (event-catalog §5.5,
  --   §8.2-§8.3). The schema persists no proposal-rejection fact, so no
  --   rejection rate exists and none may be computed from this row. d1 =
  --   job_invalidated, d2 = pair ('true'/'false').
  SELECT 'PROXY_revision_on_job_with_current_proposal',
         120,
         a.created_at,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE WHEN a.metadata->>'pair' = 'true' THEN 'true' ELSE 'false' END,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type = 'JOB_REVISION_REQUESTED'
     AND (a.metadata->>'pair' IS DISTINCT FROM 'true' OR j.type <> 'SALE')
     AND j.follow_up_proposed_at IS NOT NULL
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end

  UNION ALL

  -- D1_jobs_with_current_proposal
  --   Jobs whose CURRENT follow-up proposal was recorded in the window.
  --   d1 = follow_up_proposed_type, d2 = follow_up_proposal_origin
  --   (SYSTEM = the slot was chosen automatically, STAFF_ADJUSTED = a staff
  --   member chose it; it says nothing about who approved), d3 =
  --   job_invalidated. This counts the last write per job, not proposal
  --   history.
  SELECT 'D1_jobs_with_current_proposal',
         130,
         j.follow_up_proposed_at,
         j.follow_up_proposed_type,
         j.follow_up_proposal_origin,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END
    FROM job_cards j
    CROSS JOIN bounds b
   WHERE j.organization_id = :'org_id'::uuid
     AND j.follow_up_proposed_at >= b.window_start
     AND j.follow_up_proposed_at <  b.window_end

  UNION ALL

  -- D2_follow_up_jobs_opened
  --   Jobs created in the window that carry a source_job_card_id. d1 = job
  --   type, d2 = job_invalidated, d3 = is_replacement_visit ('true' when a
  --   JOB_CREATED activity for this job carries metadata.replacesJobCardId).
  --   The link is not necessarily the immediate parent (a cancellation
  --   replacement copies the same source) and it also appears on
  --   PRODUCT_DELIVERY / GENERAL_TASK children, so this is "linked child
  --   jobs", not "routine follow-up visits".
  SELECT 'D2_follow_up_jobs_opened',
         140,
         j.created_at,
         j.type,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         CASE
           WHEN EXISTS (
             SELECT 1
               FROM job_card_activity_logs a
              WHERE a.organization_id = :'org_id'::uuid
                AND a.job_card_id = j.id
                AND a.event_type = 'JOB_CREATED'
                AND a.metadata ? 'replacesJobCardId'
           ) THEN 'true'
           ELSE 'false'
         END
    FROM job_cards j
    CROSS JOIN bounds b
   WHERE j.organization_id = :'org_id'::uuid
     AND j.source_job_card_id IS NOT NULL
     AND j.created_at >= b.window_start
     AND j.created_at <  b.window_end

  UNION ALL

  -- D3_job009_cycle_end_decisions
  --   Recorded JOB-009 follow-up cycle end decisions. Window column is
  --   cancelled_at, verified as the instant the writer stores together with
  --   follow_up_cycle_end_reason in the same CANCEL update
  --   (server/src/modules/job-cards/repository.ts:3699 and :3702:
  --   cancelled_at = $5 and follow_up_cycle_end_reason = $17), and as required
  --   by the 062 CHECK (reason NOT NULL implies cancelled_at NOT NULL). d1 =
  --   reason code, d2 = job_invalidated.
  --   This counts recorded TERMINATION DECISIONS on visits, not the number of
  --   routine cycles: a cycle that ends silently (customer simply goes away,
  --   no new visit opened) leaves no row, and one cycle can span several
  --   visits, so this is neither complete nor cycle-level.
  SELECT 'D3_job009_cycle_end_decisions',
         150,
         j.cancelled_at,
         j.follow_up_cycle_end_reason,
         CASE WHEN j.status = 'INVALIDATED' THEN 'true' ELSE 'false' END,
         NULL::text
    FROM job_cards j
    CROSS JOIN bounds b
   WHERE j.organization_id = :'org_id'::uuid
     AND j.follow_up_cycle_end_reason IS NOT NULL
     AND j.cancelled_at >= b.window_start
     AND j.cancelled_at <  b.window_end

  UNION ALL

  -- N1_in_app_notifications
  --   In-app notification rows created in the window. d1 = kind, d2 = derived
  --   reader state: 'dismissed' when dismissed_at is set (dismissal wins
  --   because 028 lets a row be read and then dismissed without clearing
  --   read_at), else 'read' when read_at is set, else 'unread'. This is the
  --   current Notification Center state, not a delivery/attention lifecycle.
  --   One domain event fans out to one row per recipient, so this is not an
  --   event count. No kind filter is applied: the vocabulary is owned by the
  --   migration CHECK and a hard-coded list here would silently drift.
  SELECT 'N1_in_app_notifications',
         160,
         n.created_at,
         n.kind,
         CASE
           WHEN n.dismissed_at IS NOT NULL THEN 'dismissed'
           WHEN n.read_at IS NOT NULL THEN 'read'
           ELSE 'unread'
         END,
         NULL::text
    FROM in_app_notifications n
    CROSS JOIN bounds b
   WHERE n.organization_id = :'org_id'::uuid
     AND n.created_at >= b.window_start
     AND n.created_at <  b.window_end

  UNION ALL

  -- N2_web_push_deliveries
  --   Per-device web push queue rows created in the window. d1 = delivery
  --   state (PENDING/CLAIMED/DELIVERED/ABANDONED). A DELIVERED row means the
  --   push provider accepted the message for the device; it is NOT a read
  --   receipt and must never be reported as one. Rows exist only while the
  --   push feature is enabled, so n = 0 means zero push deliveries were queued
  --   (not "not read").
  SELECT 'N2_web_push_deliveries',
         170,
         d.created_at,
         d.state,
         NULL::text,
         NULL::text
    FROM web_push_deliveries d
    CROSS JOIN bounds b
   WHERE d.organization_id = :'org_id'::uuid
     AND d.created_at >= b.window_start
     AND d.created_at <  b.window_end

  UNION ALL

  -- C0_jobs_created
  --   Jobs created in the window, as volume context for every other metric.
  --   d1 = job type, d2 = current status class 'INVALIDATED'/'CANCELLED'/
  --   'OTHER' (an INVALIDATED or CANCELLED job still counts: its historical
  --   events really happened).
  SELECT 'C0_jobs_created',
         180,
         j.created_at,
         j.type,
         CASE
           WHEN j.status = 'INVALIDATED' THEN 'INVALIDATED'
           WHEN j.status = 'CANCELLED' THEN 'CANCELLED'
           ELSE 'OTHER'
         END,
         NULL::text
    FROM job_cards j
    CROSS JOIN bounds b
   WHERE j.organization_id = :'org_id'::uuid
     AND j.created_at >= b.window_start
     AND j.created_at <  b.window_end

  UNION ALL

  -- Q_pair_sale_rows_without_visit_row
  --   Integrity check for the M4/M4B decision de-duplication proof: counts
  --   pair = 'true' SALE rows (JOB_REVISION_REQUESTED or JOB_APPROVAL_WITHDRAWN)
  --   for which NO pair = 'true' row of the same event_type exists on the card
  --   named by metadata->>'linkedJobCardId' with the same created_at in the
  --   same organization. Expected 0; d1 = event_type. A non-zero value means
  --   decisions must be read from *_activity_rows instead of *_decisions.
  SELECT 'Q_pair_sale_rows_without_visit_row',
         190,
         a.created_at,
         a.event_type,
         NULL::text,
         NULL::text
    FROM job_card_activity_logs a
    JOIN job_cards j
      ON j.id = a.job_card_id
     AND j.organization_id = :'org_id'::uuid
    CROSS JOIN bounds b
   WHERE a.organization_id = :'org_id'::uuid
     AND a.event_type IN ('JOB_REVISION_REQUESTED', 'JOB_APPROVAL_WITHDRAWN')
     AND a.created_at >= b.window_start
     AND a.created_at <  b.window_end
     AND a.metadata->>'pair' = 'true'
     AND j.type = 'SALE'
     AND NOT EXISTS (
       SELECT 1
         FROM job_card_activity_logs v
        WHERE v.organization_id = :'org_id'::uuid
          AND v.job_card_id::text = a.metadata->>'linkedJobCardId'
          AND v.event_type = a.event_type
          AND v.created_at = a.created_at
          AND v.metadata->>'pair' = 'true'
     )

),
metrics (metric, metric_rank) AS (
  -- Fixed metric catalog so every metric emits a 'total' row even when it has
  -- zero events in the window (n = 0, d1/d2/d3 NULL).
  VALUES
    ('M0_assignment_accepted_events'::text, 10::int),
    ('M1_assignment_declined'::text, 20::int),
    ('M1_assignment_declined_close_text_present'::text, 30::int),
    ('M2_assignment_released'::text, 40::int),
    ('M1A_activity_declined'::text, 50::int),
    ('M2A_activity_released'::text, 60::int),
    ('M3_change_requests_opened'::text, 70::int),
    ('M3_change_requests_resolved'::text, 80::int),
    ('M4_revision_requested_activity_rows'::text, 90::int),
    ('M4_revision_decisions'::text, 95::int),
    ('M4B_approval_withdrawn_activity_rows'::text, 100::int),
    ('M4B_approval_withdrawal_decisions'::text, 105::int),
    ('M4C_job_cancelled'::text, 110::int),
    ('PROXY_revision_on_job_with_current_proposal'::text, 120::int),
    ('D1_jobs_with_current_proposal'::text, 130::int),
    ('D2_follow_up_jobs_opened'::text, 140::int),
    ('D3_job009_cycle_end_decisions'::text, 150::int),
    ('N1_in_app_notifications'::text, 160::int),
    ('N2_web_push_deliveries'::text, 170::int),
    ('C0_jobs_created'::text, 180::int),
    ('Q_pair_sale_rows_without_visit_row'::text, 190::int)
),
bucketed AS (
  -- Europe/Istanbul calendar buckets. week = Monday start (ISO).
  SELECT metric,
         metric_rank,
         d1,
         d2,
         d3,
         date_trunc('week',  at AT TIME ZONE 'Europe/Istanbul')::date AS week_start,
         date_trunc('month', at AT TIME ZONE 'Europe/Istanbul')::date AS month_start
    FROM events
),
aggregated AS (
  -- One pass produces total, weekly and monthly rows.
  SELECT metric,
         metric_rank,
         d1,
         d2,
         d3,
         week_start,
         month_start,
         grouping(week_start) AS week_ungrouped,
         grouping(month_start) AS month_ungrouped,
         count(*) AS n
    FROM bucketed
   GROUP BY GROUPING SETS (
     (metric, metric_rank, d1, d2, d3),
     (metric, metric_rank, d1, d2, d3, week_start),
     (metric, metric_rank, d1, d2, d3, month_start)
   )
),
zero_totals AS (
  -- Emit one n = 0 'total' row for any metric with zero events; do not emit
  -- zero rows for week/month.
  SELECT m.metric,
         m.metric_rank,
         'total'::text AS granularity,
         NULL::date AS bucket_start,
         NULL::text AS d1,
         NULL::text AS d2,
         NULL::text AS d3,
         0::bigint AS n
    FROM metrics m
    LEFT JOIN aggregated a
      ON a.metric = m.metric
     AND a.week_ungrouped = 1
     AND a.month_ungrouped = 1
   WHERE a.metric IS NULL
),
combined AS (
  SELECT metric,
         metric_rank,
         CASE
           WHEN week_ungrouped = 1 AND month_ungrouped = 1 THEN 'total'
           WHEN week_ungrouped = 0 THEN 'week'
           ELSE 'month'
         END AS granularity,
         COALESCE(week_start, month_start) AS bucket_start,
         d1,
         d2,
         d3,
         n::bigint AS n
    FROM aggregated
  UNION ALL
  SELECT metric,
         metric_rank,
         granularity,
         bucket_start,
         d1,
         d2,
         d3,
         n
    FROM zero_totals
)
SELECT metric,
       granularity,
       bucket_start,
       d1,
       d2,
       d3,
       n
  FROM combined
 ORDER BY metric_rank,
          CASE granularity
            WHEN 'total' THEN 0
            WHEN 'week' THEN 1
            ELSE 2
          END,
          bucket_start NULLS FIRST,
          d1 NULLS FIRST,
          d2 NULLS FIRST,
          d3 NULLS FIRST;

ROLLBACK;
