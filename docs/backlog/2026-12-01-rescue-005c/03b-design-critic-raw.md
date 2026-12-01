# 03b — Independent design critic (raw)

> Provenance: read-only fleet run `20261201-152354-hydrogen-b836` (Gemini 4 Hydrogen High) against the first drafts of 02, 03 and 04. The lead verified the PATCH placement, the 005/A millisecond ceiling and the 005/B stale behaviour in code and revised 02, 03, 04 and 07; line references to those documents below point to the first drafts.

Target documents (`docs/backlog/2026-12-01-rescue-005c/`):
- `02-c2-storage-architecture.md`
- `03-c2-transaction-contract.md`
- `04-c3-tracking-architecture.md`

Verified against `origin/main` checkout (`server/src/modules/job-cards/*`, `server/src/modules/people/offboarding.ts`, `server/src/modules/realtime/event-mapper.ts`, `server/src/db/migrations/*`, `web/src/jobs/*`, `docs/features/intervention-center.md`, `docs/features/intervention-history.md`, `DECISIONS.md`).

---

## 1. `03 §2` & `03 §4` — Snapshot Predicate Reuse & PATCH Placement

**Verdict:** `PARTIAL`  
**Severity:** `P2`

### Findings
1. **Reusing queue SQL predicates without copying SQL — `CONFIRMED`:**
   - `server/src/modules/job-cards/repository.ts:5418-5499` exports `openChangeRequestStateSql`, `assignmentOfferNeedsActionSql`, `latestAssignmentOfferLateralSql`, and `unacceptedPastStartSql`.
   - `matchesUnacceptedPastStart` (`repository.ts:4888-4912`) already proves these helpers can evaluate a **single** job (`WHERE j.organization_id = $1 AND j.id = $3`) against `requestTime`.
   - `intervention-queue-repository.ts:89-92` demonstrates wrapping `assignmentOfferNeedsActionSql` in `COALESCE(..., FALSE)` (required when no offer exists) and pairing it with `effective_offer_state`.
   - Minor caveat: `assignmentOfferNeedsActionSql` only returns a boolean (`offer_case`), so mapping `effectiveState` (`DECLINED`, `RELEASED`, `EXPIRED`, `WITHDRAWN_PLANNED_WINDOW_PASSED`, `OPEN_URGENT`) must still be written in the snapshot reader alongside `assignmentOfferNeedsActionSql` (same pattern as `intervention-queue-repository.ts:91-92`).

2. **No earlier mutation in `patch` before `:4340` — `CONFIRMED`:**
   - Between `getJobForUpdate` (`service.ts:3952`) / `requestTime` (`:3963`) and `updateFieldsWithVersion` (`:4340`), `patch` performs only validations, read-only lookups (`getLifecyclePair` `:4058`, `validateJobReferences` `:4090`, `getSubmissionMeetingDetails` `:4093`, `getChangeRequestForUpdate` `:4195`, `getLatestAssignmentOffer` `:4228`, `assessCustomerSchedule` `:4287`, `assertCalendarAvailability` `:4298`, `getJobLifecycleInstants` `:4314`), and `materializeLateSubmissionIfBreached` (`:4325`, which runs only for `IN_PROGRESS` / `REVISION_REQUESTED` — states already rejected at `:4275` when `scheduleChanged || assigneeChanged`).
   - `updateFieldsWithVersion` (`:4340`), `appendScheduleRevision` (`:4453`), `resolveChangeRequestInTransaction` (`:4511`), `voidEarlyStartAuthorizations` (`:4576`), `withdrawOpenAssignmentOffer` (`:4586`), and `openAssignmentOffer` (`:4592`) all execute at or after `:4340`.

3. **PATCH snapshot placement at `:3952–3963` — `REFUTED`:**
   - `03 §4` places the snapshot read right after `getJobForUpdate` + `requestTime` (`service.ts:3952–3963`) and states: *"Yalnız `assigneeChanged || scheduleChanged` ve doğrudan yönetici yolu için okunur."*
   - At `:3963`, `scheduleChanged` has **not** even been computed preliminarily yet (preliminary computation is at `:4037`), and **authoritative** `scheduleChanged` is not computed until **Phase B at `service.ts:4162`** (after `START_ONLY` interval repair at `:4147-4157`, e.g. `10:30/null -> 10:30/11:00`).
   - Furthermore, validations (`JOB_NOT_EDITABLE` `:4275`, `assertCalendarAvailability` `:4298`, etc.) run between `:3965` and `:4306`; reading at `:3963` wastes a query on 400/403/409 rejections and risks mismatching Phase B's `scheduleChanged`.

### Minimal Doc Fix
In `03-c2-transaction-contract.md` §4 (`PATCH` row):
- Move snapshot placement to **after Phase B (`:4164`) and validation (`:4306`), immediately before `updateFieldsWithVersion` (`:4340`)**, gated by `this.assignmentWindowEnabled() && isManagementRole(actor.role) && isAssignmentOfferJobType(job.type) && (assigneeChanged || scheduleChanged)`.

---

## 2. `03 §3` — Recovery Computation & Edge Cases

**Verdict:** `PARTIAL`  
**Severity:** `P2`

### Findings
1. **`offerCase` and `pastStartCase` mutually exclusive — `CONFIRMED`:**
   - `unacceptedPastStartSql` (`repository.ts:5495-5498`) explicitly includes `AND latest.state IS DISTINCT FROM 'OPEN' AND NOT COALESCE(assignmentOfferNeedsActionSql(refs), FALSE)`. They can never both be true.
2. **Job with no offer (`latestOffer === null`) and past-start — `CONFIRMED`:**
   - `offerCase = false`, `pastStartCase = true` -> `sources: [{ kind: 'UNACCEPTED_PAST_START' }]`. If moved forward (`scheduledAt >= openedAt + 60m`), enters Tracking; if still past-start (`START_PASSED`), stays in Active Queue (`04 §2` excludes `urgent_reason IS NOT NULL`).
3. **`REOFFER` on job whose latest is `OPEN` on-time — `CONFIRMED`:**
   - `reofferAssignment` (`service.ts:5697-5704`) throws 409 `ASSIGNMENT_OFFER_ALREADY_OPEN` whenever `latest.state === 'OPEN' && isAcceptanceOnTime(requestTime, latest.acceptanceDueAt)` (including on-time urgent `OPEN` offers). Thus `REOFFER` never chains via `predecessorRecovery`.
4. **Urgent successor written with `recovery` — `CONFIRMED`:**
   - Safe: `04 §2` item 2 requires `urgent_reason IS NULL`, so an urgent successor stays in Active Queue (`assignmentOfferNeedsActionSql` at `repository.ts:5448`) and never enters Tracking. If later moved to a non-urgent future slot via `PATCH`, its snapshot sees `offerCase = true` (`OPEN_URGENT`) and `predecessorRecovery = null`, writing `{ kind: 'OFFER', id: urgentOffer.id, state: 'OPEN_URGENT' }`.
5. **Precedence gap when `OPEN` + urgent + expired (`acceptance_due_at <= requestTime`) — `PARTIAL`:**
   - Both `EXPIRED` and `OPEN_URGENT` conditions hold when an urgent `OPEN` offer has passed `acceptance_due_at`. `02 §2` and `03 §2–3` do not state which `state` wins. In `assignment-offer-policy.ts:106-113` (`effectiveAssignmentOfferState`) and `intervention-queue-repository.ts:91-92`, `EXPIRED` takes precedence over `OPEN` urgency.
6. **Chain + `CHANGE_REQUEST` resolved together (`03 §3` steps 5–6) — `PARTIAL`:**
   - If a tracked offer `O2` (`predecessorRecovery` from `O1`) receives an `OPEN` change request `R1`, and manager runs `PATCH` with `changeRequestResolution: 'RESCHEDULED'` (closing `R1` and replacing `O2` with `O3`), `03 §3` step 3 populates `sources: [{ kind: 'CHANGE_REQUEST', id: R1, resolution: 'RESCHEDULED' }]`, step 5 writes `{ v: 1, sources }`, and step 6 (`continuesOfferId`) is skipped.
   - This is consistent with `02 §2` (`continuesOfferId` keeps predecessor `sources` unchanged) because `R1` is the active decision being resolved, and `O3` still enters Tracking. However, `03 §3` should explicitly state that resolving a `CHANGE_REQUEST` starts a new `sources` episode rather than preserving `continuesOfferId`.
7. **`ACCEPTED` + open `CHANGE_REQUEST` + `PATCH` reschedule *without* `changeRequestResolution` — `PARTIAL`:**
   - If a manager reschedules an `ACCEPTED` job via `PATCH` while a request `R1` is `OPEN` *without* passing `changeRequestResolution`, `offerCase = false`, `pastStartCase = false`, `predecessorRecovery = null`, and `R1` was not closed, so no `recovery` is written on the new `OPEN` offer. If the manager later closes `R1` via `resolveChangeRequest` (`REJECTED` or `ACKNOWLEDGED_ONLY`), the job leaves the active queue without entering Tracking.
8. **Boundary inequality for `predecessorRecovery` (`03 §2` line 31) — `PARTIAL`:**
   - `03 §2` says *"süresi dolmamışsa"* without specifying strict `acceptance_due_at > requestTime` (equality `<=` is `EXPIRED` per `assignment-offer-policy.ts:101-103` and `repository.ts:5449`).

### Minimal Doc Fix
- In `02 §2` / `03 §3`: specify that effective state evaluation checks `acceptance_due_at <= requestTime` (`EXPIRED`) before `urgent_reason IS NOT NULL` (`OPEN_URGENT`), matching `effectiveAssignmentOfferState`.
- In `03 §2`: write `acceptance_due_at > requestTime` explicitly for `predecessorRecovery`.
- In `03 §3`: add a note that (a) closing a `CHANGE_REQUEST` supersedes chaining (`continuesOfferId` is omitted because the request is the direct cause), and (b) leaving an open `CHANGE_REQUEST` open during an `ACCEPTED -> NEW` `PATCH` does not write `recovery`.

---

## 3. `03 §5` — Concurrency Table Verification

**Verdict:** `CONFIRMED` (minor wording nuance only)  
**Severity:** `P3`

### Findings
1. **Decline / release / accept bump `job_cards.version` — `CONFIRMED`:**
   - `acceptAssignment` (`service.ts:6188`), `declineAssignment` (`:6206`), and `releaseAssignment` (`:6233`) all execute via `runLifecycle` (`:7487`) -> `tx.transitionWithVersion` (`:7718`) -> `UPDATE job_cards SET ... version = version + 1 ... WHERE ... version = $3` (`repository.ts:3544-3580`), even when `DECLINE_ASSIGNMENT` transitions `NEW -> NEW`.
   - Therefore, any concurrent/stale manager `PATCH` (`service.ts:3904, 3954, 4340`) or `REOFFER` (`:5680, 5784`) carrying the pre-answer `expectedVersion` fails with 409 `VERSION_CONFLICT`.
2. **Reverse race (Manager `PATCH`/`REOFFER` between Staff `049` reserve and finalize) — `CONFIRMED`:**
   - `reserveLifecycleIntent` (`repository.ts:5610-5729`) commits the `PENDING` intent and releases the `job_cards` row lock.
   - Neither `PATCH` nor `REOFFER` checks `job_card_lifecycle_intents` (only clock-only workers check it), so a concurrent `PATCH`/`REOFFER` with the old `expectedVersion` can commit first and bump `version`.
   - Staff's `finalizeLifecycleIntent` (`repository.ts:5780-5801`) then re-acquires `getJobForUpdate` and fails on `job.version !== claim.expectedVersion` with 409 `VERSION_CONFLICT`.
3. **Expiry worker concurrency & lock order — `CONFIRMED`:**
   - `PostgresAssignmentOfferExpiryRepository.processCandidate` (`assignment-offer-expiry-worker.ts:117-121`) locks `users` first (`lockAssigneesInOrder`), then `job_cards` (`getJobForUpdate`), matching `PATCH` (`service.ts:3946-3952`) and `REOFFER` (`:5670-5671`). When `PATCH` does not change assignee/schedule (`!snapshotNeedsAssigneeLock`), it takes only `job_cards` and never locks `users`, preventing lock inversion.
   - Worker does not bump `job_cards.version`; under the `job_cards` lock, `PATCH`/`REOFFER` either sees the worker's `EXPIRED` close completely or runs first and causes the worker to skip (`skipped-no-open-offer` / `skipped-state-changed` at `:129-136`).
4. **Minor precision nuances in `03 §5`:**
   - *Same REOFFER twice:* while the first request is in flight, the second returns 409 `ACTION_IN_PROGRESS` (`service.ts:5802-5804`), not the stored receipt.
   - *Two managers concurrently:* starting from the same `expectedVersion`, the second always hits `VERSION_CONFLICT` (`service.ts:3954`, `:5680`), since both `PATCH` and `REOFFER` (`:5784`) bump `version`. `ASSIGNMENT_OFFER_ALREADY_OPEN` only triggers if the second manager already read the bumped version.

### Minimal Doc Fix
- Optionally note `ACTION_IN_PROGRESS` (409) for concurrent in-flight `REOFFER` replay in `03 §5`.

---

## 4. `04 §2` — Membership, Disjointness, Limbo & Edge Cases

**Verdict:** `PARTIAL` (Refuted on stale/mismatched `assignee_user_id`)  
**Severity:** `P1`

### Findings
1. **Disjointness & shareability of active predicate — `CONFIRMED`:**
   - `intervention-queue-repository.ts:89-90, 120` defines active membership as `offer_case OR past_start_case OR request_id IS NOT NULL` using `assignmentOfferNeedsActionSql`, `unacceptedPastStartSql`, and `openChangeRequestStateSql`.
   - Extracting this boolean expression into a shared SQL helper and negating it in Tracking guarantees strict disjointness between Active Queue and Tracking.
2. **Effective expiry with live `049` reservation (C1 vs Queue rule) — `CONFIRMED`:**
   - C1 History (`intervention-history-repository.ts:75-86`) guards effective `OPEN` expiry with `NOT EXISTS (... job_card_lifecycle_intents ... PENDING ...)`, whereas `005/A` Active Queue (`assignmentOfferNeedsActionSql`, `repository.ts:5449`) does **not** have the `049` guard.
   - Because `04 §2` omits the `049` guard (`acceptance_due_at > evaluatedAt` and `NOT active`), a job whose `acceptance_due_at <= evaluatedAt` with a live `049` reservation stays in Active Queue and out of Tracking, preserving disjointness with `005/A`.
3. **Business / demo scope — `CONFIRMED`:**
   - `intervention-queue-repository.ts:110` and `intervention-history-repository.ts:218` filter solely by `organization_id = $1::uuid` with no `data_class` exclusion, matching `04 §2`.
4. **Mismatched offer assignee (`latest.assignee_user_id !== job.assigned_to`) — `REFUTED`:**
   - `04 §2` does **not** require `latest.assignee_user_id = job.assigned_to`!
   - How this arises: if `JOB_ASSIGNMENT_WINDOW_ENABLED` is toggled off during a `PATCH` reassignment (`service.ts:4585` skips `withdrawOpenAssignmentOffer`), or via legacy/toggled state, `job.assigned_to` becomes User B while `latest` remains User A's non-urgent, on-time `OPEN` offer with valid `recovery`.
   - Under `policy.ts:123-136` and `service.ts:1544`, User B **cannot accept** (`offer.assigneeUserId !== actor.id`), and User A gets 403 (`actorCanReachJob`). Under `recovery-risk-policy.ts:160`, `assignmentOffer` is treated as `null` (`MISSING_OFFER` / `UNKNOWN`).
   - Meanwhile, `assignmentOfferNeedsActionSql` (`repository.ts:5436`) does **not** check `assignee_user_id`, so the job is absent from Active Queue, and `04 §2` as written would admit it into **Tracking** displaying `assignee: User B` (`04 §3`) as awaiting acceptance when the offer is actually addressed to User A.
5. **Job types outside `PRODUCT_DELIVERY` / `SALES_MEETING` — `CONFIRMED` (defensive improvement):**
   - `openAssignmentOffer` (`service.ts:1352`, `assignment-offer-policy.ts:37-39`) only creates offers for `PRODUCT_DELIVERY` and `SALES_MEETING`, so other types won't match item 2/3, though adding `job.type IN ('PRODUCT_DELIVERY', 'SALES_MEETING')` to `04 §2` makes the contract explicit and aids planner pruning.

### Minimal Doc Fix
- Add `latest.assignee_user_id = job.assigned_to` and `job.type IN ('PRODUCT_DELIVERY', 'SALES_MEETING')` to `04 §2`. Note explicitly that a mismatched `OPEN` offer (possible only on flag-toggle/drift) is excluded from Tracking so it never misattributes awaiting acceptance to the wrong assignee.

---

## 5. `04 §5` — `nextRefreshAt` Sufficiency

**Verdict:** `REFUTED` (missing sub-millisecond ceiling & `isfinite` guard)  
**Severity:** `P1`

### Findings
1. **Only `acceptance_due_at` drives time-based Tracking exit — `CONFIRMED`:**
   - `job.status`, `recovery` validity, `openChangeRequest`, and `urgent_reason` change only on writes.
   - `past_start_case` (`unacceptedPastStartSql`, `repository.ts:5495`) requires `latest.state IS DISTINCT FROM 'OPEN'`, so `scheduled_at` passing while `latest.state = 'OPEN'` cannot move a tracked job into `past_start_case` (and for non-urgent offers `acceptance_due_at = scheduled_at - 60 min < scheduled_at` anyway).
   - The `04 §3` DTO contains no `recoveryRisk` or time-derived fields.
2. **Missing sub-millisecond ceiling rule — `REFUTED`:**
   - PostgreSQL `TIMESTAMPTZ` stores microseconds, whereas `nextRefreshAt` in JSON is millisecond-precision ISO (`Date.toISOString()`).
   - If a tracked offer's `acceptance_due_at` has non-zero microseconds (e.g. `09:00:00.123456Z`) and `04 §5` returns `MIN(acceptance_due_at)` unrounded (`09:00:00.123Z`), the client refreshes at `09:00:00.123Z`, where `acceptance_due_at (.123456) > evaluatedAt (.123000)` is still true — causing a **perpetual immediate refresh loop**!
   - `005/A` already solved this in `intervention-queue-repository.ts:160-163` (`CASE WHEN at = date_trunc('milliseconds', at) THEN at ELSE date_trunc('milliseconds', at) + interval '1 millisecond' END`) and `intervention-center.md:35, 37`. `04 §5` omitted both this ceiling rule and the `isfinite(latest.acceptance_due_at)` guard (`intervention-queue-repository.ts:94`).
3. **Minor realtime behavior discrepancy (`04 §5` line 91 vs `005/B`):**
   - `04 §5` says on a relevant realtime event the client *"listeyi bayat işaretler, devam isteklerini iptal eder, ilk sayfayı yeniden okur"*, whereas `005/A` (`intervention-center.md:33`) and `005/B` (`useInterventionQueue.ts:90-108`) mark the list `stale` and require manual click (`Listeyi yenile`) on `change` events (auto-refreshing only on `reconnect`, `visibility`, `fallback`, or boundary).

### Minimal Doc Fix
- In `04 §5`: specify `isfinite(latest.acceptance_due_at)` and apply the `005/A` millisecond ceiling (`date_trunc('milliseconds', at) + interval '1 millisecond'` when `at <> date_trunc('milliseconds', at)`) to `nextRefreshAt`.
- Align `04 §5` realtime event handling with `005/A`/`005/B` (mark stale + disable paging vs auto-refresh) explicitly.

---

## 6. `04 §3` — DTO Privacy & `005/A` Precedent

**Verdict:** `CONFIRMED` (minor nullability fix)  
**Severity:** `P3`

### Findings
- No private free text (`closeText`, `reasonText`, `ackText`, `resolutionNote`, `description`, `notes`) or `clientActionId` is included.
- Including `title`, `customer: { id, name }`, and `assignee: { id, name, active }` matches `005/A` (`intervention-queue.ts:29-32`, `intervention-queue-repository.ts:220-226`).
- `openedByUserId` exposes only UUID (matching C1 `intervention-history.md:86-88`).
- Minor schema inaccuracy: `04 §3` example shows `customer` and `scheduledEndsAt` as non-null, whereas `job_cards.customer_id` (`002_delivery_tracer.sql:64`) and `scheduled_ends_at` (`START_ONLY` legacy rows) are nullable in `005/A` (`intervention-queue.ts:31, 33`).

### Minimal Doc Fix
- Annotate `customer` (`{ id, name } | null`) and `scheduledEndsAt` (`string | null`) as nullable in `04 §3`, matching `005/A`.

---

## 7. `02 §4` & `04 §7` — Uniqueness of `JOB_ASSIGNMENT_OFFER_OPENED` per `offerId`

**Verdict:** `REFUTED` (on enforcement in `04 §7` query plan)  
**Severity:** `P1`

### Findings
1. **No DB uniqueness guarantee — `CONFIRMED`:**
   - `job_card_activity_logs` (`002_delivery_tracer.sql:169-195` and all subsequent migrations) has **no** unique constraint on `(event_type, (metadata->>'offerId'))`.
   - Current producers emit one `JOB_ASSIGNMENT_OFFER_OPENED` row per freshly generated offer UUID (`service.ts:1394-1427`, `offboarding.ts:822-850`), but duplicate rows can exist in test/seed/corrupted data or via a future bug.
2. **`02 §4` vs `04 §7` mismatch — `REFUTED`:**
   - `02 §4` lines 68–69 rightly require: *"aynı teklif için birden çok OPENED activity var -> UNKNOWN asla takibe alınmaz."*
   - **However**, `04 §7` lines 107–113 specify a plain join:
     `⋈ OPENED activity (activity_job_time_idx; event_type + metadata->>'offerId' = latest.id) WHERE recovery geçerli`
   - A plain join against 2 `JOB_ASSIGNMENT_OFFER_OPENED` rows for the same `offerId` will **emit duplicate job rows** in Tracking, inflate `totalJobs`, break keyset pagination, and violate `02 §4`! (Compare `intervention-history-repository.ts:260-286`, which explicitly uses `GROUP BY` + `count(DISTINCT s.id) = 1` for `JOB_ACCEPTED`!)
   - `04 §7` also omits `a.organization_id = j.organization_id` in the join predicate, which `02 §4` requires.
   - Same guard is needed when reading `predecessorRecovery` in `03 §2`.

### Minimal Doc Fix
- In `04 §7` (and `03 §2` for `predecessorRecovery`): replace the plain `OPENED activity` join with a per-offer `LATERAL` / aggregate (`WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id AND a.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED' AND a.metadata->>'offerId' = latest.id::text` with `COUNT(*) = 1`), treating `COUNT(*) <> 1` as `UNKNOWN` (excluded).

---

## 8. Other Safety / Completeness Findings

**Verdict:** `PARTIAL`  
**Severity:** `P2`

### Findings
1. **SQL-side `recovery` JSONB validation required for `totalJobs`, `LIMIT`, and `nextRefreshAt` (`04 §7`, `P2`):**
   - `04 §7` says `WHERE recovery geçerli`. Because `totalJobs`, keyset `LIMIT`, and `nextRefreshAt` are computed in SQL before returning rows to TypeScript, schema validation (`v = 1`, `sources` array length 1..3, unique `kind`s, valid UUIDs for `OFFER`/`CHANGE_REQUEST` `id` and `continuesOfferId`, valid enums, `continuesOfferId <> latest.id`) **must** run in SQL (just as `intervention-history-repository.ts:22-32` validates enums and `UUID_TEXT` in SQL).
2. **Microsecond cursor precision (`04 §4–5`, `P2`):**
   - `04 §4` sorts by `acceptance_due_at ASC, offer.opened_at ASC, job.id ASC`. Both timestamps must be formatted with `to_char(... AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` in the signed keyset cursor (matching `intervention-queue-repository.ts:70-71` and `intervention-history-repository.ts:33-34`) and guarded with `isfinite(...)`, rather than truncated through JS `Date`.
3. **`latestAssignmentOfferLateralSql` column list (`04 §7`, `P3`):**
   - `latestAssignmentOfferLateralSql` (`repository.ts:5466`) does not select `o.opened_at`, `o.opened_reason`, `o.opened_by`, or `o.assignee_user_id` by default; `04 §7` must pass an explicit `columns` list.

### Minimal Doc Fix
- Add to `04 §4–5` & `04 §7`: (a) SQL-level JSONB schema validation for `recovery` (including `continuesOfferId` UUID & `<> latest.id`), (b) `.US` microsecond cursor format + `isfinite(...)` guards on `acceptance_due_at` and `opened_at`, and (c) explicit `columns` on `latestAssignmentOfferLateralSql`.
