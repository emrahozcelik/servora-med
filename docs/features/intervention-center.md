# RESCUE-005 — Müdahale Merkezi / Intervention Center

Design `3953509` was accepted in #553. The 005/A server queue merged in [#554](https://github.com/emrahozcelik/servora-med/pull/554) at `950ea014f20f426fdb5f0fae7160cc667892aeb7` and passed [main CI and release packaging](https://github.com/emrahozcelik/servora-med/actions/runs/46447615234). 005/B starts from that commit. C requires its own evidence gate and acceptance. Production remains HOLD.

## 1. Purpose and authority

A core Jobs management read surface that answers "Which job needs my decision now, why, and what is the result of an earlier decision?" It navigates to the existing job detail and unified recovery form; it does not become a second workflow engine, command path, risk engine, notification producer, OVR incident producer, or persisted lifecycle state. No new table, worker, scheduler, availability query or migration is planned. Server owns admission, permissions, risk, counts, ordering, clocks and outcome facts. Preserve JOB-010/014/015, SCH-001, OVR-2/6/7, REPORT-002 and existing occupancy, offer and command semantics.

Read [AGENTS.md](../../AGENTS.md), [DESIGN.md](../../DESIGN.md), [PRODUCT.md](../../PRODUCT.md), [DECISIONS.md](../../DECISIONS.md), [assignment acceptance SLA](assignment-acceptance-sla.md), [JOB-015 risk contract](assignment-recovery-risk.md), [API contract](../../SERVORA_MED_API_DRAFT.md), and the mandatory [Connected Workflows UI/UX acceptance gate](connected-workflows-ui-acceptance.md) merged in #550. The pinned [#522 current-main decision mapping](https://github.com/emrahozcelik/servora-med/blob/56b27c9b918daca97c438a6622296bb9290169f3/docs/backlog/2026-11-26-connected-workflows/09-current-main-disposition.md) records what shipped, where remaining decisions belong, and which historical proposals still need owner acceptance.

## 2. Membership, cases and risk

005/A active decision queue = union of the existing three source predicates, using canonical latest offer (opened_at DESC, id DESC) and current open request:
- assignmentOfferNeedsActionSql (JOB-010);
- open change request (including GENERAL_TASK, IN_PROGRESS, WAITING_APPROVAL where existing policy admits the request);
- unacceptedPastStartSql (OVR-6, existing mutually exclusive offer/past-start ownership).
Reuse source predicates, not copies; keep organization and visibility scope. Do not narrow membership to JOB-015 applicable types/states. Do not broaden membership based on risk alone. An ACCEPTED job without a source is not admitted solely because WATCH or CRITICAL. No OVR ownership transfer. Preserve effective expiry even with worker disabled, and existing rollback semantics. Do not conflate canonical latest-offer membership with current-assignee risk identity; cover stale/mismatched offers explicitly.

One job row per jobCardId with every distinct source case retained. Offer case keyed by offer ID, request case keyed by request ID, past-start case keyed by job ID plus source kind (current read fact, not historical episode). Never count each risk reason as a case. Active job total is distinct jobs; case total is source cases. Filter counts count distinct jobs per filter, may overlap; never add filter counts to obtain total. Counts refer to all qualifying rows, not loaded page. Risk filters intersect membership; no client severity computation. Source identifiers survive navigation and refresh; no private reason text copied into risk facts. Risk and recorded priority are separate.

JOB-015 applies only to NEW/ACCEPTED PRODUCT_DELIVERY and SALES_MEETING. NEW critical reasons include APPOINTMENT_END_REACHED_UNACCEPTED, APPOINTMENT_START_REACHED_UNACCEPTED and OFFER_START_PASSED; ACCEPTED critical is LATE_START_BOUNDARY_REACHED, which is not evidence of a materialized OVR incident. Start reached alone does not establish lateness in ACCEPTED. Preserve the 60/10 minute rules, inclusive boundaries, malformed interval treatment, millisecond SQL/TS normalization, source identities, no 24h cutoff, no due_date fallback, no quiet-hours dependency. Unknown never masks verified risk.

Queue rank only: CRITICAL, HIGH, WATCH, UNKNOWN, NORMAL and NOT_APPLICABLE tied. Keep NOT_APPLICABLE in the DTO as its real level, with no fabricated reasons or risk boundary. Amend the JOB-015 preparation exclusion explicitly for this queue only in 005/A; do not change the shared policy rank or detail semantics. Sort by queue rank ASC, earliest verified boundary of highest-severity active reasons ASC NULLS LAST (past clamped to evaluatedAt), recorded priority urgent/high/normal/low, oldest applicable management decisionSinceAt ASC NULLS LAST, stable job ID ASC. NORMAL and NOT_APPLICABLE both have null risk boundary. Age: effective/persisted expiry uses deadline, urgent effective OPEN uses openedAt, other actionable closed offers use closedAt, request uses requestedAt, past-start case uses planned start; choose oldest applicable case instant, no invented timestamps. Do not truncate candidates before risk ordering or filter counts. Specify exact null and ID ordering in SQL and cursor tests.

## 3. API and refresh

The active, history and tracking reads cover one operational data universe.
The JOB-018 `dataScope` selection is retired (`DECISIONS.md` DATA-001 B-D2):
the key is no longer accepted and returns `400 VALIDATION_ERROR`. Cursors drop
the scope element and are version 2; they are never reinterpreted. A cursor
minted before the slice B release fails the per-process signature check and
returns `400 VALIDATION_ERROR` with a `cursor` field error; a version 1 payload
signed by the current process would return `409 CURSOR_RESTART_REQUIRED`.
Clients restart from the first page on either answer (`DECISIONS.md` DATA-001
B-D3).

005/A adds the read-only [JOB-016 API](../../SERVORA_MED_API_DRAFT.md#job-016-active-intervention-queue) at `GET /api/job-cards/interventions`. Its static route precedes job detail. Every request checks management access and scopes queries to the authenticated organization. The bounded page includes source cases, the actual planned interval, any current-assignee proposal and canonical recovery risk. Counts cover the full active queue and filter counts can overlap. A single repository read supplies rows, counts and refresh time. Free-text reasons remain in job detail. Existing needs-action, change-requests/open and OVR list endpoints keep their order.

The first page supplies one server `evaluatedAt`. Subsequent pages use that same instant. The opaque, integrity-protected cursor binds the tenant, normalized filters, sort policy version, evaluation instant, and the complete last sort tuple including null markers and job ID. Reauthorize each request and validate format, bounds, version and age. The cursor expires **15 minutes** after the first page's server evaluation instant. Fetching another page does not extend it. At expiry the server rejects continuation and the UI offers a first-page refresh.

Within each response, rows, counts and the refresh boundary use one read snapshot. Across responses, keyset pagination has no gaps or duplicates for unchanged data. The fixed evaluation instant controls time-based ranking. Concurrent writes can still move rows across the cursor. An undelivered or delayed event can leave a gap until the next canonical refresh. No server-side pagination session or cross-page mutation detection is required by this design.

When a relevant realtime event is received, mark the list stale, keep the visible rows, show **Listeyi yenile**, and disable further paging. Ignore any continuation response from the invalidated list, including one that was already in flight. On reconnect, visibility return or manual refresh, read the first page with a new evaluation instant and start a new list. Keep the server evaluation time visible. A cursor expiry also requires a first-page refresh. Tests must cover a delivered event during a pending request and a missed event followed by a refresh.

nextRefreshAt is the earliest strictly future transition affecting active list membership, reasons, order or relevant counts across all qualifying and potentially entering rows. Include normal OPEN offer expiry, possible unaccepted past-start entry under existing predicates and relevant risk boundaries at start-60m, start, end, deadline-10m and deadline. Exclude unrelated ACCEPTED risk-only rows. Extend the existing SQL catalogue/helper and add PostgreSQL parity tests. A documented conservative earlier refresh is acceptable with no missed entry and no perpetual loop. Membership comparisons retain their owning policy precision. Risk comparisons use JOB-015 milliseconds. The empty queue still supplies nextRefreshAt when future membership is possible.

The queue SQL uses the shared JOB-015 candidate boundaries for active rows. It can refresh early when a candidate belongs to a rule whose other conditions no longer apply. It only reports strictly future instants. Sub-millisecond source membership transitions are rounded up for the response, while membership itself uses the original database instant.

At a known server boundary, invalidate pending continuation and attempt one automatic first-page read. On failure retain the visible rows and show stale/error with manual retry. The client does not compute risk or membership. Use actual server time for refresh and current command guards.

## 4. New screen design (005/B, 005/C)

Core route /jobs/interventions, accessible directly from Jobs for ADMIN/MANAGER, including Overview/Calendar/Messaging disabled; register ahead of /jobs/:jobCardId or verify router precedence. Keep existing compact panel mobile first-screen budget, disclosure preference, three-row previews, independent errors and direct job links. Change overflow destination to core route; make full center reachable even with <=3 or no rows. Overview cards may link to core route without changing their data/order. Keep existing navigation hierarchy; no new optional module or duplicated menu. Staff has no entry; direct access denied.

Three conceptual views, not four competing lists:
1. Müdahale gerekenler (A/B): one risk-ordered list with Tümü, Randevu riski, Personel talepleri, Teklifler and Kabul edilmemiş işler filters. **Randevu riski** includes only eligible queue jobs at `WATCH`, `HIGH` or `CRITICAL`. `UNKNOWN`, `NORMAL` and `NOT_APPLICABLE` do not enter this filter. Existing queue membership is preserved in Tümü. Filters overlap and each view shows one row per job.
2. Yanıt beklenenler (C4-b): evidence-linked intervention completed, awaiting new acceptance; not a manager-decision backlog. If same job again needs a decision, active view wins; follow-up facts shown as secondary context, not duplicate active row.
3. Geçmiş (C4-a): actual completed/closed source episodes and outcomes; never inferred from later unrelated edit.

B ships the active view. C4-a adds Geçmiş on the same route using the C1 endpoint. C4-b opens Yanıt beklenenler from the C3 endpoint with `?view=tracking`. The URL selects the view and holds the history filter and applied date range. Unrecognized views fall back to Müdahale gerekenler. Only the selected view mounts its data reader. Active summarizes jobs and open cases, tracking summarizes jobs waiting for a response, and history summarizes the filtered episode count and selected range. History labels the current job title with its current record context. Each view owns its count. History defaults to **7 calendar days** in the organization's time zone: today and the previous six days. The maximum selectable range is **31 calendar days**, inclusive of the selected dates. Query from the first selected day's local midnight up to, excluding, the day after the last selected date at local midnight. Keep pagination bounded and test a daylight saving transition.

Desktop concept (use existing spacing, typography, tokens and controls):
    Jobs / Müdahale Merkezi
    Müdahale gerekenler | Yanıt beklenenler | Geçmiş
    [Müdahale gerekenler: 8 iş / 11 vaka]
    Tümü · 8   Randevu riski · 4   Personel talepleri · 3   Teklifler …
    [Liste değişti · Yenile] (only when stale)
    [Kritik risk]                   Kayıtlı öncelik: Yüksek
    Ürün teslimatı — Örnek Diş Kliniği
    Planlanan: 10.00–11.00 | Personel: …
    Randevu süresi sona erdi.
    Teklif reddedildi · Açık değişiklik talebi (2 vaka)
    [İşi incele]
    … [Daha fazla yükle]

Mobile concept: header/back, compact summary, accessible wrapping filter controls, same single-column list cards in server order; no horizontal task scroll. Cards show risk and recorded priority separately, job/customer, staff, actual appointment vs proposed appointment when present, concise source facts, case count and one existing job-detail entry. Unknown and not applicable are distinct neutral labels, never green "safe". Do not repeat full reason text or nested wrappers. No inline destructive action; no auto-selected cancellation, no automatic opening of form because risk rises. Navigate to canonical detail, reuse one existing ManagerRecoveryDrawer and applicable source context; preserve return focus/list position where safe, refresh on return. No second drawer/form or new picker. Preserve confirmed receipt and entered draft during refresh, pending/conflict/unknown writes; never auto-retry a mutation or silently retarget it. Distinguish loading, true empty, error, partial/stale read, refresh, access loss; stale count cannot look authoritative. One primary action, meaningful labels, text+icon+semantic color. Keyboard focus, 44×44 targets, 320/390 viewport, 200% text, 400% reflow and reduced motion mandatory.

The [005/B local acceptance record](../evidence/rescue-005b-intervention-center/README.md) covers the active queue, seven AppShell modes, the Jobs panel baseline comparison and the shared recovery-form regression.

## 5. Tracking and history evidence gate (005/C)

Before implementation, inspect persisted offer IDs, close codes/actors, request resolution IDs/actors/times and existing activity metadata/receipts for a provable relationship between a resolved intervention and subsequent OPEN offer. REASSIGN/RESCHEDULE opened_reason, chronological proximity or same job alone is insufficient. Require explicit causal link or transaction evidence, report unknown if absent. No migration, new correlation store or speculative backfill; escalate if evidence insufficient. Track only current canonical answerable offers proven to arise from intervention; expired/urgent actionable offer or new request returns job to active queue. Accepted/withdrawn outcomes update tracking; re-refusal is a new offer episode. No routine first offer in tracking. Keep history as separate paginated read of source episodes, using actual closed_at/resolved_at and effective expiry facts where applicable. Expiry/worker close is not manager action, ACKNOWLEDGED_ONLY is not correction, SUPERSEDED/CANCELLED not automatically a successful recovery. Show known actor/action/outcome, distinguish decision resolved from acceptance pending, no invented causal link. Include closed episode once by source kind + ID; historical count uses same date/filter cohort as history results, separate from active unique jobs. Do not collapse or alter REPORT-002, introduce employee scoring, or prematurely implement RESCUE-006 metrics.

### 005/C1 history backend

The owner accepted the separate [history cohort and API contract](intervention-history.md)
on 2026-12-01. C1 reads closed source episodes and effective expiry. IC-13 and the
applicable IC-07/14 protections apply. The C2 evidence decision and IC-12 tracking
remain separately gated. UI acceptance belongs to C4.

### 005/C2 recovery evidence (write side)

The owner selected storage B for V1 (2026-12-01, K-01; JOB-017). A PATCH
reassignment/reschedule or REOFFER that opens a new offer while the job was in
the active queue at the decision instant adds a `recovery` key to that offer's
existing `JOB_ASSIGNMENT_OFFER_OPENED` activity metadata, in the same
transaction. The key records roles (`INTERVENED`, `RESOLVED`, `CONTEXT`), the
lock-time `observedAt` and, for a reworked tracked offer, `continuesOfferId`.
This key is **not** a new correlation store in the sense of §5: it adds no
table, column, migration, backfill or worker, and it is append-only evidence
of the opening transaction. A missing, malformed, duplicated or unverifiable
record reads as UNKNOWN and never enters tracking. The full data and
transaction contracts are in the RESCUE-005/C design package
([02](../backlog/2026-12-01-rescue-005c/02-c2-storage-architecture.md),
[03](../backlog/2026-12-01-rescue-005c/03-c2-transaction-contract.md)). C2 adds
no read surface; IC-12 tracking membership belongs to C3.

### 005/C3 tracking backend

The [tracking contract](../backlog/2026-12-01-rescue-005c/04-c3-tracking-architecture.md)
adds the management-only `GET /api/job-cards/interventions/tracking` projection.
It returns currently answerable canonical offers for NEW Product Delivery and
Sales Meeting jobs with verified C2 evidence. An open change request keeps the
job in the active queue until it closes. Totals and the next acceptance boundary
cover the complete verified organization cohort, while the page has its own
signed continuation. C4-b owns display and refresh behavior. Production
activation remains gated on C2 and the separate release decision.

## 6. Implementation gates and supersessions

### 005/C closeout

The tracking and history implementation is complete on `main` as of
2026-12-02. C4-b merged in [#570](https://github.com/emrahozcelik/servora-med/pull/570)
at `1fafe33a36c126af0e569776d5cf256fd0acd435`. All nine
[main CI jobs](https://github.com/emrahozcelik/servora-med/actions/runs/46855296288)
passed, including release packaging. The
[closeout record](../backlog/2026-12-01-rescue-005c/README.md#kapanış-kaydı)
links the implementation PRs and acceptance evidence. Production remains
**HOLD**, subject to the separate release decision.

### Completed prerequisites

| Prerequisite | Verified result |
| --- | --- |
| [#542](https://github.com/emrahozcelik/servora-med/pull/542) | Closed as superseded without merge. |
| [#552](https://github.com/emrahozcelik/servora-med/pull/552) | SALE-002 test fix merged at `425968a`. [Main CI and release package](https://github.com/emrahozcelik/servora-med/actions/runs/46387454964) passed. |
| [#551](https://github.com/emrahozcelik/servora-med/pull/551) | D3B independent acceptance and [exact-head CI](https://github.com/emrahozcelik/servora-med/actions/runs/46391662312) passed. Merged at `0a6b71b`. [Main CI and release package](https://github.com/emrahozcelik/servora-med/actions/runs/46395457272) passed. |
| [#550](https://github.com/emrahozcelik/servora-med/pull/550) | Mandatory UI/UX gate merged at `035f39a`. [Main CI and release package](https://github.com/emrahozcelik/servora-med/actions/runs/46402957300) passed. Read the [accepted gate](connected-workflows-ui-acceptance.md) through AGENTS.md. |
| #522 | [Pinned decision mapping](https://github.com/emrahozcelik/servora-med/blob/56b27c9b918daca97c438a6622296bb9290169f3/docs/backlog/2026-11-26-connected-workflows/09-current-main-disposition.md) completed. Historical draft stays open and its remaining scope stays governed by the owning decisions. |

### 005/A start conditions

1. The owner accepts the final #553 design and lifts the implementation HOLD for 005/A. Production remains HOLD and has a separate release decision and RESCUE-004/A rollback gate.
2. Start in a clean isolated worktree from the then-current main. Record its exact SHA, accepted design SHA, owner and reviewer. Verify JOB-016 is still available. Read the owning SLA, JOB-015, API and UI/UX contracts from that main.
3. Confirm the active queue read contract before assigning dependent work. Record source membership and ownership, the SQL order and null rules, DTO and count meanings, the fixed 15-minute cursor and stale behavior, and how future entrants drive `nextRefreshAt`. Map IC-01–07 and applicable IC-14 to PostgreSQL/route checks and normal hosted CI. B starts after A acceptance. C still requires causal evidence and its own acceptance.

005/A implementation PR updates DECISIONS.md JOB-016, assignment-recovery-risk.md queue-only NOT_APPLICABLE exception and API contract with tests. Until that merge current rules remain. 005/B amends only the SLA Jobs panel overflow-link rule (currently near 1122–1145); preserve three-row limit, disclosure, independent errors, old endpoint ordering near 570/1115 and OVR-6 ownership. Cross-link accepted UI gate and owning docs. 005/C adds explicitly accepted tracking/history clauses and API contract when evidence validated. Do not mark whole 005 complete after A or B. If owner elects to defer C, record DEFERRED and missing functionality explicitly. No speculative risk-only admission; future expansion needs separate owner decision.

## 7. Acceptance matrix

| ID | Required evidence |
| --- | --- |
| IC-01 | SQL parity to existing three sources incl worker disabled, exact expiry, stale latest offer, past-start exclusivity, rollback and all request types/states. |
| IC-02 | Multiple sources on one job; distinct job/case/filter totals, no risk-reason count inflation; empty and >3 rows. |
| IC-03 | SQL/TS risk rank/boundary parity, ±1ms, malformed/missing schedule, NOT_APPLICABLE queue-only rank, oldest case age, null and stable ID ties. |
| IC-04 | No candidate truncation; PostgreSQL EXPLAIN ANALYZE on representative synthetic tenant sizes and high overlap, bounded payload, no N+1; document actual latency/query plan and baseline before proposing indexes. |
| IC-05 | Unchanged rows are paged once with the complete sort tuple, null rules and fixed evaluatedAt. Invalid and mismatched cursors are rejected. Expiry at 15 minutes requires a first-page refresh. A delivered relevant event marks the list stale and invalidates an in-flight append. A missed event can leave a gap until a first-page refresh sees the changed rows. |
| IC-06 | nextRefreshAt across unseen pages and future entrants, empty queue expiry/past-start, no irrelevant ACCEPTED refresh, correct precision, one automatic first-page read at the known boundary and no stale append or retry loop. |
| IC-07 | ADMIN/MANAGER permitted, STAFF 403, tenant isolation of rows/counts/cursors, static route precedence; no private text leakage. |
| IC-08 | Overview/Calendar/Messaging off singly and together, Jobs core route and direct reload, >3 rows reachable, existing endpoint ordering/OVR ownership unchanged; R05 reversal. |
| IC-09 | Active UI mobile/desktop, actual appointment vs proposal, source facts, separate risk/priority, overlapping filters and Randevu riski limited to WATCH/HIGH/CRITICAL, keyboard/focus, loading/empty/error/stale counts. |
| IC-10 | Existing detail/drawer, draft and receipt preserved through live update, conflict, pending, unknown write, refresh failure and return; no duplicate mutation. |
| IC-11 | The seven real AppShell modes in the mandatory UI/UX gate, 44×44 targets, horizontal overflow/reflow, required screenshots and measurements, exact source provenance, documented supplemental gaps and relevant MF-01–14/R-A/UI-F regressions. |
| IC-12 | C: causal proof vs routine offer, no double membership active/tracking, re-refusal new episode; unknown evidence not guessed. |
| IC-13 | C: 7-day default and 31-day maximum in organization-local calendar days, DST and exclusive upper bound, actor/action distinction, expiry vs management decision, ACKNOWLEDGED_ONLY not correction, count/drilldown parity, bounded pagination. |
| IC-14 | No runtime migration/new worker/new status/notification/OVR event, existing SCH/JOB/REPORT/OVR regressions; docs and API match code. The C2 `recovery` key in existing OPENED activity metadata is not a new correlation store (JOB-017). |

All implementation PRs normal CI; docs-only design PR skip ci does not establish runtime, PG or visual acceptance. Independent reviewer must report PASS/FAIL/DEFERRED or justified N/A for applicable rows, exact head, actual commands/results and remaining limitations. See [agent execution plan](../backlog/2026-11-30-rescue-005/agent-execution-plan.md) and [JOB-016 proposal](../backlog/2026-11-30-rescue-005/job-016-draft.md).

### 005/A local SQL baseline

PostgreSQL 17, synthetic tenants with one open request on every job, an effective expired offer on half, and an unaccepted past start on the other half. The test uses the production query, runs `ANALYZE`, verifies one application query per page, then runs `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` with the same parameters. The default page returns 25 jobs and full-queue counts. The measured payload is the serialized JSON for that page, before transport compression.

| Jobs | Cases | Planning | Execution | Shared buffer hits | Temporary writes | Page bytes |
| --- | --- | --- | --- | --- | --- | --- |
| 300 | 600 | 1.32 ms | 6.22 ms | 920 | 0 | 48,187 |
| 3,000 | 6,000 | 1.32 ms | 41.39 ms | 7,677 | 0 | 48,243 |

Both plans sort and aggregate the tenant-scoped candidates. The 3,000-job plan uses the existing `job_card_assignment_offers_job_idx` for the latest-offer join. These are local measurements. No new index is proposed in A.
