# 01b — Independent critic (raw)

> Provenance: read-only fleet run `20261201-150934-hydrogen-a9d1` (Gemini 4 Hydrogen High, model verified) against the first drafts of 01 and 07. The lead verified the refutations of claims 1, 2, 3 and 5 in code and revised 01 and 07; line references to 01/07 below point to those first drafts.

Target documents reviewed:
- `docs/backlog/2026-12-01-rescue-005c/01-c2-evidence-matrix.md`
- `docs/backlog/2026-12-01-rescue-005c/07-decisions-and-risks.md`
- `docs/backlog/2026-12-01-rescue-005c/01a-producer-evidence-raw.md`
- `docs/features/intervention-center.md` (§4, §5, §7 IC-12/IC-14)
- `docs/features/intervention-history.md`

Codebase inspected (read-only): `server/src/modules/job-cards/` (`service.ts`, `repository.ts`, `assignment-offer-policy.ts`, `activity-presenter.ts`, `handlers.ts`, `policy.ts`, `sale-service.ts`, `critical-action-request-hash.ts`, `intervention-queue-repository.ts`, `intervention-history-repository.ts`), `server/src/modules/people/offboarding.ts`, `server/src/db/critical-action.ts`, `server/src/modules/realtime/`, `server/src/modules/demo-data/`, `server/src/modules/backup/`, `server/src/modules/reports/`, `server/src/db/migrations/` (`002`, `064`, `065`, `071`, `073`, `076`), `server/tests/`, and `web/src/jobs/`.

All findings are from static inspection; no database or test suite was executed.

---

## Claim 1
> Every path that can leave a job with a current, answerable, NON-urgent OPEN offer produced by a manager decision after an actionable source is one of: PATCH REASSIGN, PATCH RESCHEDULE, REOFFER (and PATCH with changeRequestResolution). Are there others (e.g. lifecycle commands, sale/follow-up, offboarding, worker) on the SAME job?

**Verdict:** **PARTIAL** (REFUTED as an exhaustive state-machine claim; CONFIRMED only after applying `07` policy scope exclusion `C3-S1`)

**Evidence & Counterexample:**
1. **Counterexample on the SAME job — `OFFBOARDING_TRANSFER` (`server/src/modules/people/offboarding.ts:339-483, 579-635, 773-861`):**
   - `PostgresStaffOffboardingService.executeOnce` requires `ADMIN` (`assertAdmin(actor)` at `:340`; `isManagementRole('ADMIN') === true`).
   - In `applyMutations` (`:579-635`), for any `NEW` or `ACCEPTED` eligible job (`PRODUCT_DELIVERY` / `SALES_MEETING` with `scheduledAt !== null`) transferred to a different active `STAFF` user, `appendAssignmentOfferEffect` (`:773-861`) withdraws any `OPEN` offer (`:803-810`) and inserts a new `OPEN` offer (`opened_reason = 'OFFBOARDING_TRANSFER'`, `opened_by = actor.id`, `:822-836`) whenever `decision.kind !== 'planned-window-passed'`.
   - If the job's `scheduledAt >= openedAt + 60 min`, `resolveAssignmentUrgentReason` (`server/src/modules/job-cards/assignment-offer-policy.ts:72-82`) returns `urgentReason = null`.
   - Because `readPlan` (`offboarding.ts:1106-1116`) selects all active jobs assigned to `targetUserId` (including `NEW` jobs whose latest offer is `DECLINED`, `RELEASED`, `EXPIRED`, or overdue `OPEN`), offboarding can leave the **same job** with a current, answerable, non-urgent `OPEN` offer produced by an `ADMIN` decision after an actionable source.
   - Note: `01-c2-evidence-matrix.md:30` documents P13 and `07-decisions-and-risks.md:49` (`C3-S1`) proposes excluding it by product policy ("Merkez kararı değil; ADMIN işlemi"), not because the path cannot occur. (Note also that `PATCH` and `REOFFER` can likewise be invoked directly from Job Detail outside the Intervention Center.)
2. **All other same-job paths checked (no other counterexamples):**
   - `acceptAssignmentProposal` (`server/src/modules/job-cards/service.ts:5817-6044`, P12) inserts `openedReason: 'PROPOSAL_ACCEPTED'` with `closeImmediately: { state: 'ACCEPTED', ... }` (`:5983-6001`); never `OPEN`.
   - `create` (`:2073`), `createProductDelivery` (`:3130`), `createSaleApprovalDelivery` (`:2992`), `createFollowUpChild` (`:3540`, called by `createFollowUp`, `createApprovalFollowUpChild`, and `CANCEL` with `CANCEL_REPLACEMENT` `:8046`) all create a **new** `job_cards` row.
   - `runLifecycle` / `runPairLifecycle` (`service.ts:7487`, `:7031`) and `invalidate` (`:1702`) only close or withdraw offers (`:7735-7794`, `:1883-1888`), never call `openAssignmentOffer` / `insertAssignmentOffer` on the same job.
   - `resolveChangeRequest` (`:5510`), `sale-service.ts`, and `assignment-offer-expiry-worker.ts` never insert offers (`assignment-offer-expiry-worker.ts:201` only closes `OPEN` -> `EXPIRED`).
   - `STAFF` calling `PATCH` on a job with `latestOffer === null` cannot self-open an offer because `isAssignmentOfferEligible` (`assignment-offer-policy.ts:46-54`) requires `job.assignedTo !== actorId`, and `STAFF` cannot reassign (`policy.ts:251-252`).

**Severity:** **P3** (if `C3-S1` is accepted as an explicit scope rule; **P1** if tracking claimed to cover all management-created non-urgent `OPEN` offers after an actionable source without `C3-S1`).

---

## Claim 2
> openAssignmentOffer reads the canonical latest offer under the JobCard FOR UPDATE lock and always writes opened_at strictly greater than it, so for REASSIGN/RESCHEDULE/REOFFER the canonical predecessor at commit time is exactly the offer the transaction read. Can any later writer insert an offer that sorts between them?

**Verdict:** **PARTIAL** (Commit-time predecessor claim **CONFIRMED**; post-commit *"predecessor relationship never changes"* / *"no later writer can sort between them"* **REFUTED**)

**Evidence:**
1. **At commit time (CONFIRMED):**
   - Both `patch` (`server/src/modules/job-cards/service.ts:3952`) and `reofferAssignment` (`:5671`) call `getJobForUpdate` (`server/src/modules/job-cards/repository.ts:3453-3463`, `SELECT ... FROM job_cards ... FOR UPDATE`).
   - Every other writer to `job_card_assignment_offers` on an existing `job_card_id` also locks the `job_cards` row `FOR UPDATE` (`acceptAssignmentProposal` `service.ts:5859`, `runLifecycle` `:7542`, `invalidate` `:1746`, `offboarding.ts:1106-1114` `readPlan(..., true)` with `FOR UPDATE`, `assignment-offer-expiry-worker.ts:121`).
   - `openAssignmentOffer` (`service.ts:1361-1366`) reads `latestOffer` (`ORDER BY opened_at DESC, id DESC LIMIT 1`, `repository.ts:4345-4350`) under that lock and computes `openedAt = nextAssignmentOfferOpenedAt(input.requestTime, latestOffer?.openedAt ?? null)` (`assignment-offer-policy.ts:142-150`), which returns `max(requestTime, latestOpenedAt + 1 ms)`. Thus at commit time of `O2`, `O2.opened_at > latestOffer.openedAt`, and `latestOffer` is strictly the canonical predecessor.
2. **After commit, later writers CAN insert an offer `O3` that sorts between `O1` (`latestOffer`) and `O2` (`REFUTED` — refutes `01-c2-evidence-matrix.md:41-42` *"P09/P10/P11 için öncül ilişkisi sonradan değişmez"*):**
   - **By P13 `offboarding.ts:785, 822-836` (Severity: P1):** `appendAssignmentOfferEffect` sets `openedAt = this.now()` without reading `getLatestAssignmentOffer` or calling `nextAssignmentOfferOpenedAt`. If `O1` was at `t0`, `O2` was opened at `t1 > t0` (e.g., via multi-instance clock ahead of Instance B, or bumped by `+1 ms` ahead of wall clock), and later an ADMIN runs offboarding on Instance B whose `this.now()` is `t_mid` (`t0 < t_mid < t1`, or `t_mid = t0` with `O3.id > O1.id`), then `O3` is inserted with `opened_at = t_mid`. Under `ORDER BY opened_at DESC, id DESC`, the order becomes **`O2 -> O3 -> O1`**: `O3` sorts strictly between `O1` and `O2`, mutating `O2`'s canonical predecessor from `O1` to `O3` (and if `O2` was `OPEN`, `offboarding` withdraws `O2` leaving `O3` `OPEN` buried below `O2`!).
   - **By P12 `acceptAssignmentProposal` (`service.ts:5835, 5987`) (Severity: P2):** Samples `requestTime = this.now()` **before** `executeCriticalAction` and inserts `O3` (`PROPOSAL_ACCEPTED`) with `openedAt: requestTime` without `nextAssignmentOfferOpenedAt`. If `O1` was at `10:00:00.000`, `O2` was bumped by `nextAssignmentOfferOpenedAt` to `10:00:00.001`, Staff declined `O2` with a proposal (using DB `reserved_at`), and `acceptAssignmentProposal` runs while `this.now()` is `10:00:00.000` (e.g., pre-lock/skewed instance) or `10:00:00.001` with `O3.id < O2.id`: `O3` sorts below `O2` and above `O1` (`O2 > O3 > O1`), again changing `O2`'s canonical predecessor.
   - Any later call via `openAssignmentOffer` itself cannot sort below `O2` because it always applies `nextAssignmentOfferOpenedAt`.

---

## Claim 3
> An urgent OPEN successor (urgent_reason not null) always keeps the job in the active queue, so past-start interventions can never enter tracking.

**Verdict:** **PARTIAL** (First clause **CONFIRMED** modulo R2; second clause **REFUTED** for `UNACCEPTED_PAST_START` reschedules)

**Evidence:**
1. **Urgent OPEN successor keeps job in active queue (CONFIRMED, modulo R2):**
   - `openAssignmentOffer` only creates an offer when `job.status === 'NEW'` (`service.ts:1352`, `assignment-offer-policy.ts:51`).
   - `assignmentOfferNeedsActionSql` (`server/src/modules/job-cards/repository.ts:5443-5451`) admits every row where `job.status = 'NEW' AND latest.state = 'OPEN' AND latest.urgent_reason IS NOT NULL`, and `intervention-queue-repository.ts:89, 120` includes it in the active queue. (Only an R2 offboarding bug burying the urgent `OPEN` offer behind a newer-timestamped `WITHDRAWN` row could break `latest`.)
2. **"So past-start interventions can never enter tracking" (REFUTED — Severity: P1):**
   - `01-c2-evidence-matrix.md:33, 51-53` and `07-decisions-and-risks.md:40` (`C2-D05`) assume every intervention on `UNACCEPTED_PAST_START` yields a `START_PASSED` urgent offer.
   - Counterexample: Take a job in `UNACCEPTED_PAST_START` (`unacceptedPastStartSql` `repository.ts:5481-5499`: `status = 'NEW'`, `scheduled_at <= evaluatedAt`, `latest.state IS DISTINCT FROM 'OPEN'`, e.g. `latest` is `NULL` from pre-window creation or a prior non-`PLANNED_WINDOW_PASSED` `WITHDRAWN` offer).
   - If the manager intervenes via **`PATCH` (`RESCHEDULE` or `REASSIGN_AND_RESCHEDULE`, `service.ts:4585-4601`)** and moves `scheduledAt` to **`>= openedAt + 60 min`**, `resolveAssignmentUrgentReason` (`assignment-offer-policy.ts:72-82`) evaluates the **new** `scheduledAt` against `openedAt` and returns **`urgentReason = null`** (and requires no `pastStartAcknowledgement`).
   - Resulting state: `latest.state = 'OPEN'`, `urgent_reason = NULL`, `acceptance_due_at > evaluatedAt`, `scheduled_at > evaluatedAt`. Both `assignmentOfferNeedsActionSql` and `unacceptedPastStartSql` are now **`FALSE`**, so the job **leaves the active queue**.
   - Because `C2-D05` writes **no** `recovery` object for `UNACCEPTED_PAST_START`, that non-urgent `OPEN` offer also fails to enter `Takip edilenler` (tracking) and silently disappears from both views while awaiting Staff acceptance.

---

## Claim 4
> At most one OPEN change request exists per job (migration 064 partial unique index), so a single decision closes at most one predecessor offer plus one change request.

**Verdict:** **CONFIRMED**

**Evidence:**
- `server/src/db/migrations/064_job_card_change_requests.sql:110-112`:
  `CREATE UNIQUE INDEX job_card_change_requests_open_key ON job_card_change_requests (organization_id, job_card_id) WHERE state = 'OPEN';`
- `server/src/db/migrations/065_job_card_assignment_offers.sql:158-160`:
  `CREATE UNIQUE INDEX job_card_assignment_offers_open_key ON job_card_assignment_offers (organization_id, job_card_id) WHERE state = 'OPEN';`
- Active offer membership (`assignmentOfferNeedsActionSql`, `repository.ts:5443-5451`) inspects only the single canonical `latest` row from `latestAssignmentOfferLateralSql` (`:5459-5472`).
- In `patch` (`service.ts:4510-4601`), at most one `changeRequestResolution` is resolved (`:4511`) and `withdrawOpenAssignmentOffer` (`:4586` -> `:1480-1492`) closes at most one `OPEN` offer. In `reofferAssignment` (`:5724-5769`), at most one overdue `OPEN` offer is closed (`EXPIRED`) and zero change requests are touched.
- Note on `07` (`C2-D03`) wording (see Claim 5): when the canonical predecessor offer is already `DECLINED`/`RELEASED`/`EXPIRED`/`PLANNED_WINDOW_PASSED`, it is *superseded*, not closed by this transaction; still, at most one canonical predecessor offer and one `OPEN` change request are involved.

---

## Claim 5
> Option B in 07 (server-computed "recovery" object added to JOB_ASSIGNMENT_OFFER_OPENED metadata inside the same transaction) gives explicit evidence without a migration, and does not violate intervention-center.md §5 / IC-14. Look for anything that makes this unsafe: activity presenter or API that would leak/render new metadata keys, tests that snapshot metadata exactly, realtime payloads that copy metadata, critical-action request hashes, retention/purge, demo-data, backup/restore.

**Verdict:** **PARTIAL** (All checked transport/UI/test/ops surfaces are **SAFE**; however, `07`'s specification has **P1 implementation-order/gating bugs** and **P2 §5 / IC-14 contract tension**)

**Evidence on checked surfaces (SAFE):**
1. **Activity presenter & API:** `server/src/modules/job-cards/activity-presenter.ts:400-414` returns `{ kind: 'NONE' }` for `JOB_ASSIGNMENT_OFFER_OPENED`; `presentActivity` (`:455-469`) never passes raw `metadata` through to `JobCardActivityDto`.
2. **Realtime payloads:** `appendRealtimeForActivity` (`service.ts:1052-1181, 1428-1438`) and `PostgresRealtimeEventTransaction.append` (`server/src/modules/realtime/repository.ts:123-159`) emit bodyless invalidation events without `job_card_activity_logs.metadata`.
3. **Critical-action request hashes:** `PATCH` does not use `executeCriticalAction` (`service.ts:3901`); `REOFFER` uses `reofferAssignmentRequestHash(jobCardId, expectedVersion, acknowledgement)` (`server/src/modules/job-cards/critical-action-request-hash.ts:519-530`), which hashes only client inputs, never server-computed activity metadata.
4. **Tests:** Checked `server/tests/job-card-activity.test.ts:468-475`, `server/tests/job-card-assignment-offer-postgres.test.ts:597, 1028, 1314`, `server/tests/job-card-overdue-extension-writers-postgres.test.ts:1853`, `server/tests/normal-scheduling-service.test.ts:142-145`, `server/tests/sales-meeting-service.test.ts:157-162`, `server/tests/job-card-crud-service.test.ts:182-186`. None assert exact equality on `JOB_ASSIGNMENT_OFFER_OPENED` `metadata`. (`assignment-time-proposal.test.ts:740-742` only asserts `JOB_ASSIGNMENT_OFFER_OPENED` is absent for `PROPOSAL_ACCEPTED`.)
5. **Demo-data, backup/restore, retention, reports:**
   - `server/src/modules/demo-data/analyzer.ts:618-624` and `server/src/modules/demo-data/repository.ts:480` select and delete `job_card_activity_logs` by `id` without inspecting `metadata`.
   - `server/src/modules/backup/restore/postgres.ts:11-25` uses `pg_dump`/`pg_restore` and checks `CORE_RELATIONS` without JSONB key assertions.
   - No retention/purge job deletes from `job_card_activity_logs` (grep across `server/src` found only `demo-data/repository.ts:480`).
   - `server/src/modules/reports/repository.ts:813-821` joins `job_card_activity_logs` only on `event_type = 'JOB_REVISION_REQUESTED'`, not `metadata`.

**Problems found that make Option B as written in `07` unsafe or incomplete:**
1. **Mutation-order trap inside `patch` (`service.ts:4510-4601`) and `reofferAssignment` (`:5724-5769`) (Severity: P1):**
   - In `patch`, `resolveChangeRequestInTransaction` (`:4511`) closes the `OPEN` CR and `withdrawOpenAssignmentOffer` (`:4586`) updates an overdue/urgent `OPEN` offer to **`state = 'WITHDRAWN', close_reason = 'REASSIGNED'|'RESCHEDULED'`** *before* `openAssignmentOffer` runs at `:4592`.
   - Likewise in `reofferAssignment`, `closeAssignmentOffer` (`:5725`) updates an overdue `OPEN` offer to `state = 'EXPIRED'` *before* `openAssignmentOffer` runs at `:5769`.
   - If `openAssignmentOffer` inspects `latestOffer` (`:1361`) after withdrawal to decide whether the predecessor was an active-queue source, an overdue `OPEN` or urgent `OPEN` offer recovered via `PATCH` already reads as a routine `WITHDRAWN` row and **fails `assignmentOfferNeedsActionSql`** — silently omitting `recovery`! `patch` and `reofferAssignment` must snapshot the predecessor offer and resolved CR *before* mutating them and pass those facts into `openAssignmentOffer`.
2. **Wrong gating rule on `ACCEPTED` jobs + CR resolution (`07` line 20 & `C2-D03`, Severity: P1):**
   - `07` line 20 says *"Yalnız öncül o an gerçekten aktif kuyruk kaynağıysa yazılır"* (only written when the predecessor offer is an active-queue source), and `C2-D03` says *"Yalnız gerçekten kapatılanlar yazılır"*.
   - Counterexample: If a job is `ACCEPTED` (so `latestOffer.state === 'ACCEPTED'`, **not** an active-queue source) and has an `OPEN` change request, `PATCH` with `scheduleChanged` or `assigneeChanged` + `changeRequestResolution` resets `ACCEPTED -> NEW` (`service.ts:4279-4282`), resolves the CR (`:4511`), and opens a new `OPEN` offer (`:4592`). Gating `recovery` on the predecessor offer being an active-queue source would drop this CR-driven recovery! And conversely, `DECLINED`/`RELEASED`/`EXPIRED`/`PLANNED_WINDOW_PASSED` predecessor offers are *already closed*, not closed by the recovery transaction (`C2-D03`'s *"yalnız gerçekten kapatılanlar"* wording is inaccurate).
3. **`intervention-center.md §5` and `IC-14` contract conflict unless §5 is amended (Severity: P2):**
   - `docs/features/intervention-center.md:72` states *"No migration, new correlation store or speculative backfill; escalate if evidence insufficient."* `IC-14` (`:118`) requires *"docs and API match code."*
   - Writing a new `recovery` correlation object into `JOB_ASSIGNMENT_OFFER_OPENED.metadata` uses `job_card_activity_logs.metadata` as a new forward correlation store, and `07:57-60` keeps open a future index migration if `EXPLAIN (ANALYZE, BUFFERS)` demands one. As `07:29-32` notes, implementing Option B without first amending `intervention-center.md §5` creates §5 / IC-14 drift. (Note: `activity_job_time_idx` `(job_card_id, created_at, id)` in `002_delivery_tracer.sql:192` already supports per-job lookups.)

---

## Claim 6
> Option B's idempotency claims: REOFFER replay returns the stored receipt; PATCH has no receipt but expectedVersion prevents a double write. Is there any retry/replay path that could write the recovery object twice or for the wrong source?

**Verdict:** **CONFIRMED**

**Evidence:**
- **REOFFER (`service.ts:5656-5801`):** Wrapped in `executeCriticalAction` (`server/src/db/critical-action.ts:142-222`). The `processed_actions` row is claimed and updated to `'completed'` inside the same SQL transaction as `openAssignmentOffer` (`:5769`) and `bumpVersion` (`:5784`). An exact replay returns `{ kind: 'replay', response }` (`critical-action.ts:186-188`) without re-executing `work()`. A retry with a new `clientActionId` and the stale `expectedVersion` hits `409 VERSION_CONFLICT` at `service.ts:5680`. The source offer is never client-supplied; `getLatestAssignmentOffer` is read under `getJobForUpdate` (`:5671, 5693`).
- **PATCH (`service.ts:3852-4618`):** Checks `expectedVersion` at `:3854-3856`, `:3904`, `:3954` (under `getJobForUpdate`), and `WHERE version = $3` in `updateFieldsWithVersion` (`repository.ts:5115-5120`), which always executes `version = version + 1` whenever `assignments.length > 0` (`:3874` rejects empty patches). Any `changeRequestResolution` is locked via `getChangeRequestForUpdate` and requires `request.state === 'OPEN'` (`service.ts:4195-4207, 1268-1280`). Thus a retried or concurrent duplicate `PATCH` fails with `409 VERSION_CONFLICT` (or `409 CHANGE_REQUEST_NOT_OPEN`) and cannot write `recovery` twice or bind to a stale source.
- *Minor note (non-refuting):* `reofferAssignment` samples `requestTime = this.now()` before `executeCriticalAction` (`service.ts:5654`) rather than under the lock, unlike `patch` (`:3963`) and `runLifecycle` (`:7528`). Also, if a client auto-refreshes `version` after an ambiguous `PATCH` timeout and issues a *new* `PATCH` (`V+1`), that is a new user command, not a replay (see Claim 8 item 1).

---

## Claim 7
> The two pre-existing risks R1 (JOB-012 PROPOSAL_ACCEPTED opened_at = requestTime sampled before the lock, no monotonic bump) and R2 (offboarding opened_at = this.now() with no latest read; WITHDRAWN update scoped only by state='OPEN') are real. Show whether they can actually produce a wrong canonical latest offer.

**Verdict:** **CONFIRMED** (Both R1 and R2 can produce a wrong canonical latest offer; R2 can also trigger a permanent `23505` crash on subsequent `PATCH`/`REOFFER`)

**Evidence & Concrete Failure Scenarios:**
1. **R1 — `acceptAssignmentProposal` (`service.ts:5835, 5873-5881, 5983-6001`):**
   - `requestTime = this.now()` is sampled at `:5835` before `executeCriticalAction` (`:5842`) and `getJobForUpdate` (`:5859`), and `insertAssignmentOffer` writes `openedAt: requestTime` (`:5987`) without `nextAssignmentOfferOpenedAt`.
   - **Scenario:** Prior offer `O0` (`opened_at = 10:00:00.000`) -> same-ms `REOFFER` bumps `O1` (`opened_at = 10:00:00.001`) -> Staff declines `O1` with a proposal -> Manager calls `acceptAssignmentProposal` on `O1` when `this.now()` is `10:00:00.001` (same-ms tie with `O2.id < O1.id`) or `10:00:00.000` (multi-instance clock skew, or `O1` bumped past wall clock).
   - **Wrong canonical latest:** `latestAssignmentOfferLateralSql` (`ORDER BY opened_at DESC, id DESC LIMIT 1`, `repository.ts:4348, 5470`) returns **`O1` (`DECLINED`)** instead of **`O2` (`PROPOSAL_ACCEPTED`, `ACCEPTED`)** while `job_cards.status = 'ACCEPTED'`. `detail()` reports `DECLINED` on an `ACCEPTED` job and `policy.ts:127-129, 151` silently disables `RELEASE_ASSIGNMENT`.
2. **R2 — `offboarding.ts:785, 803-836`:**
   - `appendAssignmentOfferEffect` computes `openedAt = this.now()` (`:785`) with no `getLatestAssignmentOffer` read and no monotonic bump.
   - **Scenario A (prior `DECLINED`/`RELEASED`/`EXPIRED` offer `O1`):** `O1` has `opened_at = 10:00:05.000` (or bumped `10:00:00.001`). Offboarding runs with `this.now() = 10:00:02.000` (clock skew or bumped `O1` ahead of wall clock, or same-ms tie with `O2.id < O1.id`). `O2` (`OPEN`, `OFFBOARDING_TRANSFER`) is inserted with `opened_at <= O1.opened_at`.
     - **Result:** `latest` remains **`O1` (`DECLINED`)**! Staff B cannot accept `O2` (`policy.ts:135-137`); active queue (`assignmentOfferNeedsActionSql`) keeps the job as `DECLINED`; and any subsequent `PATCH`/`REOFFER` calls `withdrawOpenAssignmentOffer` (`service.ts:1480-1481`), sees `O1.state === 'DECLINED' !== 'OPEN'`, no-ops, and then `insertAssignmentOffer` (`state = 'OPEN'`) **crashes with PostgreSQL `23505` unique violation on `job_card_assignment_offers_open_key` (HTTP 500)!** (Severity: **P1**)
   - **Scenario B (prior `OPEN` offer `O1`):** `offboarding.ts:803-810` updates `O1` to `WITHDRAWN` (`OFFBOARDING_TRANSFER`), then inserts `O2` (`OPEN`) with `opened_at < O1.opened_at`.
     - **Result:** `latest` stays **`O1` (`WITHDRAWN`)**, hiding `O2` (`OPEN`) from Staff B, allowing `unacceptedPastStartSql` (`repository.ts:5495`) to misclassify the job after `scheduled_at`, and causing the same `23505` crash on the next `PATCH`/`REOFFER`.
   - **R2 `WHERE state = 'OPEN'` scope (`offboarding.ts:807`):** Because `job_card_assignment_offers_open_key` allows at most one `OPEN` row per job, `WHERE state = 'OPEN'` closes any `OPEN` row on the job without checking `assignee_user_id = targetUserId`. If an earlier anomaly left an `OPEN` row for another user, offboarding closes it as `OFFBOARDING_TRANSFER` (and note `:814` passes `assigneeUserId: offer.assigneeUserId` — the *replacement* user — to `appendAssignmentOfferFact` for the withdrawal event instead of `targetUserId`).

---

## Claim 8
> Anything the documents missed that changes the recommendation.

**Verdict:** **PARTIAL / MATERIAL GAPS FOUND** (Option B remains viable, but `07` and `01` miss six points that must be fixed in the decision/design before approval)

1. **Follow-up routine `PATCH` on a tracked `OPEN` offer drops it from tracking (Severity: P2):**
   If `O1` (`DECLINED`) -> `REOFFER` -> `O2` (`OPEN`, non-urgent, with `recovery` pointing to `O1`), and before Staff responds the manager tweaks `scheduledAt` or `assignedTo` via `PATCH`, `O2` is `WITHDRAWN` (`RESCHEDULED`/`REASSIGNED`) and `O3` (`OPEN`, non-urgent) is opened. Under `07`'s rule, `O2` was not an active-queue source, so `O3` receives no `recovery` and vanishes from `Takip edilenler` (appearing `UNKNOWN`) even though the job is still awaiting Staff acceptance from the same intervention. `07` needs an explicit decision: either chain `recovery` forward from a tracked `OPEN` predecessor, or explicitly document that a second routine edit drops tracking.
2. **`UNACCEPTED_PAST_START` -> future `RESCHEDULE` limbo (Severity: P1):**
   Refutes `C2-D05` (`07:40`) and `01:33, 51-53`: rescheduling an `UNACCEPTED_PAST_START` job to `>= openedAt + 60 min` produces a non-urgent `OPEN` offer that leaves the active queue without entering tracking unless `UNACCEPTED_PAST_START` is handled.
3. **Pre-mutation read-order & `ACCEPTED`+CR gating defects in `07` (Severity: P1):**
   In `PATCH`, `resolveChangeRequestInTransaction` (`:4511`) and `withdrawOpenAssignmentOffer` (`:4586`) mutate the CR and offer *before* `openAssignmentOffer` (`:4592`). Furthermore, `ACCEPTED` + `OPEN` CR resolved via `PATCH` has a non-actionable `ACCEPTED` predecessor offer (`07:20` must trigger when *either* pre-mutation offer is actionable *or* an `OPEN` CR is resolved in this tx). Also fix `C2-D03`'s *"yalnız gerçekten kapatılanlar"* wording so already-closed `DECLINED`/`RELEASED`/`EXPIRED`/`PLANNED_WINDOW_PASSED` offers are included.
4. **R2 is NOT independent of C2/C3 (`07:51` `R-FIX`, Severity: P1):**
   Both 005/A and C3 ("Takip edilenler") depend on `latestAssignmentOfferLateralSql` returning the true newest offer. R2 (`offboarding.ts:785`) can bury an `OPEN` offer under a `WITHDRAWN` or `DECLINED` offer and cause `23505` crashes on later `PATCH`/`REOFFER`. R2 (and R1) should be treated as prerequisites / fixed alongside C2, not deferred indefinitely.
5. **Co-occurring `OPEN` CR + `PATCH` without `changeRequestResolution` (`01` Finding 4, Severity: P2):**
   `01` Finding 4 notes `REOFFER` leaves an `OPEN` CR open, but `PATCH` without `changeRequestResolution` (`REASSIGN_KEEP_TIME` or unchecked `RESCHEDULE` in `ManagerRecoveryDrawer.tsx`) also leaves an `OPEN` CR open while superseding a `DECLINED` offer `O1` with `O2`. If the manager later resolves the CR via `ACKNOWLEDGED_ONLY` / `REJECTED` / `CORRECTED`, the job leaves the active queue with `O2` still `OPEN`. `recovery` on `O2` must still record `O1` even when the CR remains `OPEN` (omitting only `changeRequestId`).
6. **C3 query plan / §5 no-migration boundary (Severity: P2):**
   `07:57-60` notes C3 joins on `(organization_id, job_card_id, event_type, metadata->>'offerId')` and might propose an index later. Note that `002_delivery_tracer.sql:192` already indexes `(job_card_id, created_at, id)` (`activity_job_time_idx`), which makes per-job lookups cheap once candidate jobs are narrowed by `job_cards.status = 'NEW'` + `latest.state = 'OPEN'`, whereas an org-wide `JOB_ASSIGNMENT_OFFER_OPENED` scan without `job_card_id` join selectivity would degrade. Verify with `EXPLAIN (ANALYZE, BUFFERS)` before assuming an index migration (which would conflict with §5/IC-14) is or isn't needed.
