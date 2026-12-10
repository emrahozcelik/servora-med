# PM — Past-meeting recovery: implementation contract (PR-1, server)

**Status:** implementation contract for PM PR-1. Product and design authority:
[ENG-A2.1 §10 "Öncelikli saha vakası"](ENG-A2.1-fiziksel-sema-ve-restore.md#10-bağımlılık-sınırları-ve-inceleme-kararları)
(rev.4.5, merged in #658) and the roadmap §7 decision row of 2026-12-10. This
file fixes the technical shape for PR-1; it does not widen scope. Owner
decisions 2026-12-10: platform contract label `v5` (ENG later `v6`), two PRs
(server, then web), PM released as one integrated feature after integrated
acceptance and a separate production approval.

## 1. Scope of PR-1

In scope: migration `082`, platform access contract `v5`, the
`RECORD_PAST_MEETING` command, the `MEETING_HELD` change-request decision,
actual-time validation on every write path, DTO facts, a disabled-by-default
feature flag, tests. Out of scope: web (PR-2), reports, weekly report, ENG
history tables, notifications beyond what the existing resolve path already
emits, any change to the normal START/live meeting flow.

## 2. Release safety (old web compatibility)

PR-1 can reach production through any later unrelated release, so it must be
inert on its own:

- Env flag `PAST_MEETING_RECOVERY_ENABLED`, read like `SALE_DELIVERY_ATTEMPTS_ENABLED`
  (`server/src/config.ts`), default `false`. When false: the new endpoint
  answers `409 PAST_MEETING_RECOVERY_DISABLED`; `MEETING_HELD` is rejected
  with `400 VALIDATION_ERROR` on `resolution`; both DTO availability facts are
  `false`. Migration 082 applies regardless of the flag.
- `RECORD_PAST_MEETING` is **never** added to `allowedCommands`. The old web
  renders every `allowedCommands` entry as a transition button
  (`web/src/jobs/job-workflow-presentation.ts` ~L810). Availability is a separate
  DTO boolean `pastMeetingRecordAvailable` that the old web ignores.
- `MEETING_HELD` is accepted only from the resolve endpoint and only when the
  flag is on; the old web never sends it.

Old web compatibility rule (owner review 2026-12-10): the current web parses many
response objects with strict key sets (`exactObject`). With the flag off, every response
object that the current web parses strictly keeps its exact pre-PM key set. New PM
fields may appear only on objects the current web parses leniently (job detail and
list/board/follow-up item roots) or on responses that exist only when the flag is on
(`MEETING_HELD` receipts, `JOB_PAST_MEETING_RECORDED` activity, `REQUEST_MEETING_HELD`
history). A server regression test pins these key sets.

## 3. Migration `082_past_meeting_recovery.sql`

Additive, no DML/backfill, fails clearly if the prior definitions differ (same
style as 072/077):

1. `job_cards.retrospective_recorded_at timestamptz NULL`.
2. Replace `job_cards_started_status_timestamp_check` (current text from 072):
   `status NOT IN ('IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED','COMPLETED') OR started_at IS NOT NULL OR type = 'SALE' OR retrospective_recorded_at IS NOT NULL`.
3. New `job_cards_retrospective_record_check`:
   `retrospective_recorded_at IS NULL OR (type = 'SALES_MEETING' AND started_at IS NULL)`.
4. `job_card_change_requests.reported_meeting_at timestamptz NULL`.
5. `job_card_change_requests_resolution_check` (current text from 077) gains `'MEETING_HELD'`.
6. New `job_card_change_requests_meeting_held_check`:
   `(resolution = 'MEETING_HELD') = (reported_meeting_at IS NOT NULL)` written null-safely, i.e.
   `(resolution IS DISTINCT FROM 'MEETING_HELD' AND reported_meeting_at IS NULL) OR (resolution = 'MEETING_HELD' AND reported_meeting_at IS NOT NULL AND resolved_at IS NOT NULL AND reported_meeting_at <= resolved_at)`.
7. `job_card_activity_logs_event_type_check` (current text from 071) gains `'JOB_PAST_MEETING_RECORDED'`.
8. `job_card_lifecycle_intents_command_check` (current text from 065) gains `'RECORD_PAST_MEETING'`.
9. A final DO block asserts the new constraint texts exist.

## 4. Platform access contract `v5`

- `PLATFORM_ACCESS_V5 = 'servora-platform-db-access-v5'`, head `082_past_meeting_recovery`,
  application table list identical to V4 (no new table).
- Review **every head-specific branch** in `server/src/db/platform-access.ts`.
  Known: L309 `retired = head === V3_HEAD || head === V4_HEAD` must also accept
  V5 (DEMO retirement stays true for every head after 080); L268
  `current = head !== V1_HEAD` already holds. V1–V4 historical behaviour must
  not change.
- Update `server/tests/platform-access-catalog.test.ts` (marker list) and any
  platform test that assumes the repository head is V4.
- `docs/operations/platform-db-access.md`: add the v5 row; note that the
  design names V5a/V5b (ENG) will use marker `v6`.

## 5. `RECORD_PAST_MEETING`

Endpoint `POST /api/job-cards/:id/record-past-meeting`, body
`{ clientActionId, expectedVersion, meetingAt }`. Implemented through the
existing lifecycle runner (`runLifecycle`, 049 intent reservation), definition
`{ command: 'RECORD_PAST_MEETING', operationKey: 'JOB_RECORD_PAST_MEETING',
target: 'IN_PROGRESS', event: 'JOB_PAST_MEETING_RECORDED' }`. Idempotent by
`clientActionId`; stale `expectedVersion` rejected like other commands.

**Eligibility** — one pure function `evaluatePastMeetingRecordEligibility(facts, requestTime)`
used by (a) the DTO fact `pastMeetingRecordAvailable`, (b) the 049 preflight under
the JobCard lock, (c) the command. All must hold:

1. Flag on.
2. `type = 'SALES_MEETING'`, `status = 'ACCEPTED'`, `started_at IS NULL`,
   `retrospective_recorded_at IS NULL`.
3. Actor is STAFF, is the current `assigned_to`, and the existing START offer rule
   holds (no open offer, or the latest offer is this acceptance) — reuse the
   START branch of `getAllowedLifecycleCommands`.
4. Late by the existing LATE_START rule, computed, not read from incidents:
   `requestTime >= lateStartBreachAt({ deadlineAt: lateStartDeadlineAt(scheduled_ends_at), acceptedAt, revisionEffectiveAt })`
   (`overdue-incidents.ts`). No `scheduled_ends_at` → not eligible.
5. A **current-cycle related request** exists on this card: a change request with
   `job_status_at_request = 'ACCEPTED'`, `requested_by = current assigned_to`,
   `requested_at >= current accepted_at`, and either `state = 'OPEN'` or
   `resolution = 'MEETING_HELD'`. A request from an earlier assignee or an
   earlier acceptance cycle never qualifies.

Failure → `409 PAST_MEETING_RECORD_NOT_ELIGIBLE` (no detail leak beyond the code). Actor errors keep START's existing semantics: a non-STAFF actor or a STAFF who is not the current assignee gets the same `403 FORBIDDEN` that START returns (rule 3 is evaluated after those guards; the DTO fact is simply false for them).

**Effects, one transaction, under the JobCard lock:**

- `meetingAt` validated `accepted_at <= meetingAt <= requestTime` → else `400 VALIDATION_ERROR` (`meetingAt`).
- Meeting detail `meeting_at` set to `meetingAt` on the existing detail row. SALES_MEETING
  creation always inserts that row, so a missing row is an invariant violation, exactly as
  in the existing meeting-details writer.
- If the LATE_START episode-1 incident does not exist yet, materialize it exactly
  as START does, then recover it at `requestTime` with the actor (reuse
  `resolveOverdueRecoveryTarget` with a `RECORD_PAST_MEETING` case equal to START's).
- Add `'RECORD_PAST_MEETING'` to `DISCHARGING_COMMANDS_BY_DELAY_TYPE.LATE_START`
  (`overdue-incidents.ts`) so scanner and command converge on one incident.
- `status = 'IN_PROGRESS'`, `retrospective_recorded_at = requestTime` (first-wins,
  never rewritten), `started_at` stays NULL, no 044 STARTED fact, no location.
- Activity `JOB_PAST_MEETING_RECORDED` with metadata `{ meetingAt }`.
- An OPEN related request stays OPEN (APPROVE later supersedes it as today).
- Receipt/realtime like other lifecycle commands.

After this, the existing paths apply unchanged: `EDIT_MEETING_RESULT`,
SALE-002 linked sale (source is IN_PROGRESS), single and pair
`SUBMIT_FOR_APPROVAL`, APPROVE, REQUEST_REVISION, WITHDRAW, RESUME.

## 6. Actual-time rule on every write path

For a card with `retrospective_recorded_at IS NOT NULL`:
`accepted_at <= meeting_at <= requestTime` is enforced in
`PATCH /:id/meeting-details`, in any other path that can write `meeting_at`
(check the general `PATCH /:id`), and in submission readiness
(`submission-policy.ts`, `meetingAtValid`). A retrospective card records a meeting that
took place, so `meeting_at` can never be cleared on it (`meetingAt: null` → `400
VALIDATION_ERROR`) and the "not held visit" readiness exception does not apply to it.
Normal cards keep today's rule
(`meeting_at <= now + 15 min`) unchanged.

## 7. `MEETING_HELD`

- Added to `JOB_CHANGE_REQUEST_RESOLUTIONS` and `JOB_CHANGE_REQUEST_DECISIONS`.
- Resolve input gains `reportedMeetingAt` (required for `MEETING_HELD`, forbidden
  otherwise). Valid only when flag on, card is `SALES_MEETING` in `ACCEPTED`,
  the request is OPEN and is a current-cycle related request (rule 5 above).
  `accepted_at <= reportedMeetingAt <= requestTime`. Note optional. An inapplicable `MEETING_HELD` (wrong type/status/cycle) reuses the resolve path's existing error for a decision that does not apply; the request stays OPEN.
- Effects: closes the request with `resolved_by`, `resolved_at`,
  `reported_meeting_at`; does not change the card, offer, overdue incidents or
  schedule. Activity `JOB_CHANGE_REQUEST_RESOLVED` with `resolution: 'MEETING_HELD'`.
- Intervention history/RESCUE-006 mapping: new event kind `REQUEST_MEETING_HELD`
  wherever `ACKNOWLEDGED_ONLY` → `REQUEST_ACKNOWLEDGED` is mapped
  (`intervention-history-repository.ts`, `intervention-history.ts`,
  `intervention-operations-report.ts`). It is a management decision unit.

## 8. DTO facts

- Job DTO: `retrospectiveRecordedAt: string | null`;
  `pastMeetingRecordAvailable: boolean` (viewer-specific, false for non-eligible
  viewers); `pastMeetingResultPending: boolean` = `retrospectiveRecordedAt !== null`
  and status in (`IN_PROGRESS`, `REVISION_REQUESTED`).
- Resolve receipt: carries `reportedMeetingAt` **only** when the resolution is
  `MEETING_HELD`; every other resolve receipt keeps its exact pre-PM key set. The open `changeRequest`
  projection keeps its meaning (the single OPEN request only) and gains no PM field.
- Owner review 2026-12-10 (three P2s):
  1. **Persistent declaration.** Job detail `meetingHeldDeclaration:
     { changeRequestId, reportedMeetingAt, declaredBy: { id, name }, declaredAt, note } | null`
     is the latest closed `MEETING_HELD` request on the card. It stays readable after the
     card moves on (IN_PROGRESS, WAITING_APPROVAL, COMPLETED …) to every viewer who may
     read the job detail today (no new visibility rule). The manager-declared time
     (`meetingHeldDeclaration.reportedMeetingAt`) and the staff-recorded time
     (`meetingDetails.meetingAt`) are read separately; neither overwrites the other.
  2. **List and board.** `pastMeetingResultPending` (same definition as on the detail)
     is projected on the existing job list, board and follow-up list items, computed
     in the projection SQL. No new status, report, filter or lateness engine. It is not
     added to any report item (for example the approvals report).
  3. **Manager decision availability.** Job detail `meetingHeldDecisionAvailable:
     boolean`, viewer-specific, computed on the server by the same pure function the
     resolve path uses to accept or reject `MEETING_HELD` (flag, existing resolve
     authorization, SALES_MEETING in ACCEPTED, open current-cycle request). The web
     shows the option only from this fact and never re-derives the rule.
- New fields are additive; no existing field changes meaning.

## 9. Tests (PostgreSQL 17, real DB)

- `pm-migration-082-postgres.test.ts`: upgrade from 081, every CHECK positive and
  negative, prior-definition guard fails clearly on a tampered DB.
- `pm-record-past-meeting-postgres.test.ts`: eligibility matrix (each of the five
  rules failing alone), flag off, planned end not passed, old-cycle request,
  other assignee, meetingAt bounds, idempotent replay, stale version, LATE_START
  materialize+recover, scanner/command race converges on one incident, no
  `started_at`/STARTED fact/location, not in `allowedCommands`.
- `pm-meeting-held-postgres.test.ts`: flag off, wrong status, wrong cycle,
  reportedMeetingAt bounds/required/forbidden, card unchanged, manager-first then
  staff record, intervention history kind.
- `pm-sale-pair-postgres.test.ts`: record → edit result → create linked sale →
  pair submit → approve; revision, withdraw, resume; no duplicate sale; normal
  START path unchanged.
- Actual-time rule on PATCH and submit readiness for retrospective cards only.
- Update existing tests that enumerate resolutions/commands/heads; keep the
  Faz 1.4 baseline SQL test green (M3 groups by `resolution`).
