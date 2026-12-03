# RESCUE-006 — Intervention operations report (V1 contract)

**Status:** V1 design accepted in #576. The owner released 006/A on
2026-12-02. [JOB-018](../../DECISIONS.md#job-018--intervention-operations-report-rescue-006a)
owns the read API and data scope. 006/B owns the UI. Production stays HOLD.

Baseline: main `6077dc6`. Owning contracts read for this design:
[Intervention Center](intervention-center.md) (JOB-016),
[C1 history](intervention-history.md), JOB-017 (C2 recovery evidence),
JOB-012, JOB-014, JOB-015, JOB-009, REPORT-002, OVR-6/7, DOM-006 and UI-007.
Source draft: [#522 06 §7](https://github.com/emrahozcelik/servora-med/blob/56b27c9b918daca97c438a6622296bb9290169f3/docs/backlog/2026-11-26-connected-workflows/06-assignment-recovery-contract.md#7-operational-report-rescue-006).

## 1. Purpose and boundaries

The report measures, for one organization, why jobs needed intervention, how
long management took to decide, and what happened to the new assignment
afterwards. It is process measurement.

- No staff score, ranking, comparison or automatic blame.
- REPORT-002 attribution and OVR-6/7 results keep their own rules.
- No migration, worker, notification, lifecycle state or new relationship
  store. JOB-017 storage B is reused only through JOB-018.
- Free-text reasons, private notes and raw activity rows are never returned.
  Reason codes are aggregated.

## 2. Units

| Unit | Identity | Rule |
| --- | --- | --- |
| Case | `(sourceKind, sourceId)` from C1 | An offer and a change request closed by one transaction are two cases and one job. |
| Job | job ID | Live job age is the age of its oldest open case. |
| Manager decision | the verified decision event (§5.2) | One decision may resolve several cases; it is still one decision. Case, decision and offer counts are reported separately. |
| Offer | offer ID | A new offer is counted once by offer ID. |

## 3. Evidence sources

- **History:** C1 episodes, cohort and time rules, including deadline anchors,
  049 reservations and late-finalized answers. A recomputation can change an
  effective expiry when a valid answer finalizes later.
- **Recovery evidence:** the existing SQL validator in
  `intervention-recovery-evidence.ts` (JOB-017). The report calls the same
  validator; it does not reimplement it. `INTERVENED` and `RESOLVED` link a
  decision to a new offer. `CONTEXT` alone is never a causal link. Missing,
  malformed, duplicate or contradictory evidence is **Unknown**. A later offer
  on the same job, the same customer or a near time is not a link.
- **JOB-012:** a staff time proposal accepted by management, through C1's
  verified `proposal_accepted_at/by` association.
- **Change requests:** the recorded resolution and `resolved_at`.
- **Live state:** the JOB-016 queue and C3 tracking at the evaluation instant.
  Today's queue is never presented as a past day's queue.

## 4. Scope, window and computation

- **Data scope:** the report selector offers **Tümü** (default),
  **Gerçek veriler** (`BUSINESS`) and **Demo** (`DEMO`). Links between the
  report and the Intervention Center carry the selected scope. The Center
  displays a non-default scope as text and opens in **Tümü** by default.
  Authorization applies independently of the selected scope. Other reports
  keep their current scope.
- **Window:** today and the previous six organization-local days by default,
  at most 31 days, from the first day's local midnight up to, excluding, the
  day after the last date, as in C1. Each metric names its anchor date.
  Live metrics use the evaluation instant, not the window.
- **Consistency:** summary and detail use the same filters, unit and scope.
  Totals cover all matching rows; detail pages are bounded. Each response
  reads one PostgreSQL snapshot. Continuation keeps the first evaluation
  instant and checks that the resolved date bounds, report summary and full
  selected detail cohort still match. A changed answer, invalidation or
  other relevant committed change can require a fresh first page. A changed
  report or expired cursor returns `409 CURSOR_RESTART_REQUIRED` without
  a continuation page.
- **Invalidated jobs:** shown and marked in historical case volume; excluded
  from the numerators and denominators of decision time, acceptance, repeat
  and continuity metrics (consistent with DOM-006).
- **No historical priority filter in V1.** `JOB_FIELDS_UPDATED` stores old and
  new values, but no verified priority-at-event model exists.

## 5. Metrics

### 5.1 Intervention reasons

C1 cases by `eventAt`. Offer outcomes `DECLINED`, `RELEASED`, `EXPIRED` and the
C1-qualifying `WITHDRAWN` outcomes are shown separately. Staff decline/release
reason codes and change-request reason codes are grouped within their own code
sets. A percentage's denominator is every case of the same source kind that
matches the filter. A case without a reason shows under its outcome; an
unverifiable reason shows as Unknown.

### 5.2 Time to manager decision

Cohort: C1 cases whose `sourceCaseAt` falls in the window. Start: the C1 source
case time. End: the first verified manager decision for that case.

| Evidence | Counts as a decision |
| --- | --- |
| First verified C2 decision (`observedAt`) | Yes |
| C2 chain continuation (copied `observedAt`) | No, never a second decision |
| Verified JOB-012 `PROPOSAL_ACCEPTED` (`proposal_accepted_at`) | Yes |
| `CORRECTED`, `RESCHEDULED`, `LINKED_JOB_CREATED`, `REJECTED` | Yes |
| `ACKNOWLEDGED_ONLY` | Yes, shown as its own action; not a successful correction |
| `SUPERSEDED`, lifecycle `CANCELLED` | No |
| Expiry or worker closure | No |
| Action without a verified causal link | Not measurable |

C2 uses the verified root `observedAt` for the decision and its evaluation
cutoff. Under the clock-regression behavior accepted in #573, the
successor's logical `opened_at` can be later than that cutoff. The decision
still counts when `observedAt` is in bounds. The offer-opening cohorts use
logical `opened_at` independently.

Show median, mean, measurable count, total count and the not-measurable count
by cause. A negative or inconsistent duration is not clamped to zero; it moves
to the not-measurable group. Unaccepted past-start cases have no C1 episode and
are not in this metric; the live queue shows them.

### 5.3 Post-intervention acceptance

Cohort: new offers with verified C2 `INTERVENED` or `RESOLVED` evidence, opened
in the window, each counted once by offer ID.

`acceptance rate = accepted / (accepted + declined + expired)`

- **Accepted:** verified staff acceptance. An offer accepted and later released
  stays accepted if the acceptance is proven by `JOB_ACCEPTED.metadata.offerId`;
  the release is reported separately.
- **Expired:** persisted or effective expiry under C1 and the 049 reservation
  rule.
- Not in the denominator, shown as separate counts: still open, withdrawn
  before the deadline without an answer, unknown outcome. C1
  `OFFER_WITHDRAWN_AFTER_DEADLINE` stays a withdrawal in case volume; withdrawal
  alone does not supply an expiry or staff answer for this ratio.
- JOB-012 `PROPOSAL_ACCEPTED` offers start accepted; they are shown as their
  own count, not in the rate.
- Show `numerator / denominator` and the evaluation instant. Denominator 0 →
  **Hesaplanamadı**; numerator 0 with a positive denominator → **%0**.

### 5.4 Repeat refusal and re-intervention

The historical repeat cohort counts distinct successor offers with verified
C2 or JOB-012 evidence and a C1 refusal, release or expiry. The selected
date window uses the successor offer's C1 event time. Evidence-free cases
remain in the general case volume.

`repeat.liveReenteredJobs` counts distinct JOB-016 active-queue jobs at the
evaluation instant whose current active offer case is that verified successor
and has reached a C1 refusal, release or expiry. A change request, an
unaccepted past start or an appointment risk by itself supplies no evidence
for this counter. It uses the selected data scope across all dates. A
historical `REPEAT` row has `inLiveQueue: true` only when that same offer is
the job's current active offer case. The historical detail is a
date-filtered cohort and can omit offers represented by the live count.

### 5.5 Unresolved waiting age (live)

For each case in the live decision queue: `evaluatedAt − decisionSinceAt`, with
the JOB-016 start rules (offer start as in C1 and the queue, open request
`requestedAt`, unaccepted past start at the planned start). Show case and job
counts, median, longest wait and the count with unknown start. Offers waiting
for a staff answer (C3 tracking) are aged from their own opening and shown
separately.

### 5.6 Intervention outcomes and continuity actions

The window uses the offer opening time for C2 actions, the recorded approval
time for JOB-012 and the actual cancellation time for cancellation,
replacement and cycle-end actions. Held visits count distinct visit job IDs
linked to those actions with a completed, canonical meeting result as of the
evaluation.

V1 counts only actions that current evidence proves. The section is named
**Müdahale sonuçları ve süreklilik işlemleri**.

| Action | V1 | Evidence |
| --- | --- | --- |
| Staff changed | Included | C2-evidenced offer with `opened_reason = REASSIGN`. The time may also have changed. |
| Rescheduled with the same staff | Included | C2-evidenced offer with `opened_reason = RESCHEDULE`. |
| Re-offered | Included | C2-evidenced offer with `opened_reason = REOFFER`. |
| Staff time proposal accepted | Included | Verified JOB-012 association. |
| Replacement visit created | Included | JOB-009 `JOB_CREATED.replacesJobCardId` on a job whose case closed by that cancellation. |
| Job cancelled | Included | C1 case closed by cancellation. |
| Follow-up cycle ended | Included | JOB-009 explicit end decision on that cancellation. |
| Original appointment time kept | Deferred | 043 schedule revisions carry no decision ID; a revision-linked evidence decision is needed. |
| Hours saved by the intervention | Deferred | No proven baseline. |
| Customer appointment loss prevented | Deferred | No proven counterfactual. |

`opened_reason` only classifies an offer that already has verified C2 evidence;
it is never a causal link on its own (Intervention Center §5). A new plan, its
acceptance and the visit actually taking place are separate facts; a visit
counts as held only from its canonical meeting result. 006/A confirms each
included association on positive and negative fixtures first; one it cannot
prove moves to Deferred instead of being inferred. Live appointment risk stays
with JOB-015 and is never recomputed backwards.

## 6. Access and placement

- One canonical report, **Müdahale Operasyon Analizi**, owned by the Reports
  screen. The Intervention Center links to it with the current scope and
  window. No second copy.
- `ADMIN` and `MANAGER` read their own organization; `STAFF` gets 403. Existing
  permission and optional module rules stay.
- Responses are private/no-store, tenant-scoped and free of private text, as
  in C1. See the [read API contract](../../SERVORA_MED_API_DRAFT.md#job-018-intervention-operations-report).

## 7. Slices

| Slice | Scope | Exit |
| --- | --- | --- |
| 006/0 | This contract, the JOB-018 draft, metric definitions, cohorts and denominators | Owner acceptance (this PR) |
| 006/A | Read-only PostgreSQL report query, shared C1/C2 validation, API, the shared data scope parameter for the JOB-016 queue, C1 and C3 reads | PostgreSQL acceptance (§8), `EXPLAIN (ANALYZE, BUFFERS)` on a dense 31-day dataset, independent review, normal hosted CI; JOB-018 into DECISIONS.md |
| 006/B | [UI handoff](../backlog/2026-12-02-rescue-006/006b-ui-handoff.md), report in Reports, shared scope navigation, filters and job links | Seven AppShell modes, UI-007 and the Connected Workflows gate, independent visual review |
| 006/C | Performance follow-up, the deferred C3 performance rerun reported separately, closeout | [Measurements](../evidence/rescue-006c-performance/README.md) and [closure record](../backlog/2026-12-02-rescue-006/006c-closeout.md) |

## 8. Acceptance

1. **Cases and jobs.** One transaction closing an offer and a request shows two
   cases, one job and one decision. Paging does not change totals.
2. **Time boundaries.** A worker-delayed expiry anchors at the deadline; a valid
   049 reservation follows C1; a later-finalized valid answer changes a new
   computation; organization day boundaries and a DST transition are tested.
3. **Decision and acceptance.** A decision accepted two days later ends the
   decision time at the decision. A later release keeps the earlier acceptance
   only when `JOB_ACCEPTED.offerId` proves it. A release between pages
   invalidates a changed result and a new first page reads the released
   offer. A chain continuation is not a second decision. Clock regression
   can put the logical opening after evaluation while the verified decision
   remains measurable. A negative duration is not measurable, not zero.
4. **Evidence.** Missing or malformed C2 evidence, an unrelated edit, a
   `CONTEXT`-only relation and a `BASELINE` revision produce no decision or
   success. Each included continuity action has a positive and a negative
   fixture.
5. **Scope and access.** Organizations and data classes never mix in rows or
   totals; the Tümü/Gerçek/Demo totals add up; `STAFF` gets 403; no private
   text; REPORT-002 and OVR-7 results are unchanged; the Intervention Center
   default shows the same rows as before.
6. **Performance.** One bounded query per page, measured plans and payload on
   representative synthetic tenants; no index proposed without a measured need.

### 006/A local PostgreSQL profile

PostgreSQL 17.11, 31 synthetic days, two offers per job and verified C2 evidence
on the second offer. The data includes repeat declines and live tracked offers.
The actual report query was run with `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`,
with one bounded read for the 25-row reasons detail, the full summary and
the selected-cohort fingerprint.

| Jobs | Offers | Planning | Execution | Shared buffer hits | Temp writes | Response bytes |
| --- | --- | --- | --- | --- | --- | --- |
| 310 | 620 | 10.64 ms | 20.59 ms | 5,134 | 0 | 9,358 |
| 3,100 | 6,200 | 11.39 ms | 191.33 ms | 69,647 | 0 | 9,381 |

The plan uses the existing assignment offer, job and activity indexes. The
report resolves the job for each selected source using its tenant/job key
and computes first verified decisions once for the cohort. Measurements are
local. The separate C3 performance rerun belongs to 006/C.

## 9. V1 choices recorded by this contract

| Choice | V1 |
| --- | --- |
| Acceptance rate | Per offer, over offers with a decided outcome (§5.3) |
| Window | 7-day default, 31-day maximum |
| Invalidated jobs | Marked in volume, outside ratios and durations |
| C2 validator | Shared through JOB-018 |
| Data scope | Report selector and shared navigation, default Tümü |
| Continuity | Only provable actions (§5.6) |
| Historical priority | Out of V1 |
| Placement | Reports, linked from the Intervention Center |
| Migration / worker | None in V1 |
| Staff score | Out of scope |

Production data coverage of C1/C2 has not been measured; no coverage
percentage for past periods is assumed.
