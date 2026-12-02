# RESCUE-005 — Agent execution plan

Status: design handoff only. The predecessor checks in the [feature contract](../../features/intervention-center.md#completed-prerequisites) are complete on main `035f39a9e0a4253b86db657cbb0a5f081fa7e61a`. Implementation remains HOLD until the owner accepts the final #553 design and releases 005/A. Review [AGENTS.md](../../../AGENTS.md), [DESIGN.md](../../../DESIGN.md), [PRODUCT.md](../../../PRODUCT.md), [DECISIONS.md](../../../DECISIONS.md), the [mandatory UI/UX gate](../../features/connected-workflows-ui-acceptance.md), feature contract and [JOB-016 proposal](job-016-draft.md) before editing.

## 0. Coordinator / preflight (read-only until authorized)

1. Check the owner's final #553 acceptance and explicit 005/A release. Keep the work read-only until both are recorded. Production remains HOLD.
2. Fetch origin/main and record its SHA, the accepted #553 SHA, the accountable owner and the independent reviewer. Use a clean isolated worktree. Recheck [completed prerequisites](../../features/intervention-center.md#completed-prerequisites), the pinned [#522 decision mapping](https://github.com/emrahozcelik/servora-med/blob/56b27c9b918daca97c438a6622296bb9290169f3/docs/backlog/2026-11-26-connected-workflows/09-current-main-disposition.md), JOB-016 availability, existing route names, permissions and reusable components.
3. Use the final design settings: a 15-minute cursor measured from the first server evaluation, a 7-day default and 31-day maximum for organization-local history, and Randevu riski membership limited to `WATCH`, `HIGH` and `CRITICAL`.
4. Record the 005/A DTO, source predicates, count semantics, sort tuple, cursor expiry and what invalidates the client list, and the tests for IC-01–07 and applicable IC-14. If the facts on current main conflict with the design, report the discrepancy and keep the affected slice on HOLD pending an owning decision.

## 1. RESCUE-005/A — backend active queue

Single integration owner, branch from then-current main. Scope server read model, repository, policy SQL helper, route/handler/service/DTO and API/owning decision docs. Reuse existing membership predicates and preserve existing consumers and ordering. Define the DTO, keyset tuple, count semantics, `nextRefreshAt` and explicit cursor rejection before dependent work. Test no page gaps or duplicates on unchanged data, the expiry boundary and the role/organization checks. Record that server pages do not detect every intervening write. B tests delivered events, in-flight invalidation and first-page refresh after a missed event. Add JOB-016 and the explicit queue-only NOT_APPLICABLE exception in the implementing PR. Backend test ownership starts after the DTO is agreed. Review performance with representative PostgreSQL query plans. Independent review checks IC-01–07 as applicable to A and IC-14 with exact head, actual PostgreSQL results and normal hosted CI. A merge is prerequisite for B.

## 2. RESCUE-005/B — core UI active queue

Branch from accepted A on current main, after D3B/UI gate merged. UI owner exclusively edits web route/nav, center screen, shared panel links and web tests; docs owner updates only affected SLA overflow clause and current feature/UI links in coordination. No backend risk calculations, duplicate form/picker, new commands or API changes; if contract gap found stop and return to A owner via separate reviewed amendment. Reuse existing Job Detail and ManagerRecoveryDrawer; canonical refresh and receipt behavior preserved. Implement active tab only; no fake tracking/history UI. Compact panel stays three rows, responsive disclosure and first-screen budget; full center reachable even empty/Overview disabled. Use existing design tokens/components. Browser evidence agent owns new runner/measurement/screenshots directory only; coordinates stable synthetic API fixtures with UI owner. No parallel edits to same source. Test IC-08–11 and applicable 05/06/07/14; inspect real PNGs at seven required AppShell modes and MF-01–14 applicability. Record exact source SHA, any evidence-only later commit diff, runner/command, mocks, viewports and measurements; no screenshot-only green claim. Independent reviewer verifies evidence and normal hosted CI before merge.

## 3. RESCUE-005/C — tracking and history

Status: implementation complete on 2026-12-02. The final C4-b merge
`1fafe33` passed all nine main CI jobs, including release packaging.
Production remains **HOLD**. [Closeout and acceptance evidence](../2026-12-01-rescue-005c/README.md#kapanış-kaydı).

Read-only evidence audit first, on current main after B. Backend agent identifies existing persisted causal links, transaction evidence and closure semantics, and provides positive and negative fixtures. If insufficient, report UNKNOWN and obtain an owning decision before adding storage, inference or backfill. Record the cohort, DTO and endpoint naming and verify the accepted 7-day default and 31-day maximum using organization-local calendar boundaries. Backend owner implements bounded reads, counts and actor/outcome facts. Web owner implements tabs after the API contract is accepted. Preserve active queue and existing endpoints. Distinguish active decisions from waiting acceptance and count history by episode. A new refusal is a new case. Run IC-12/13 and affected A/B/14 regressions, with seven-mode AppShell evidence for UI changes. If C is deferred, explicitly record missing tracking/history.

## 4. Collaboration and review protocol

One accountable integrator per slice. Use separate branches/worktrees, explicit file ownership and handoff SHA; no two agents edit the same file, no broad refactor, no force-push of shared history or unrelated fixes. Test agents may create isolated fixtures/tests, reviewer agents read-only; findings P0/P1/P2/P3 with path/line, reproduction, impact and minimal fix. No self-approval substitutes for independent review. Each PR body states baseline/head, scope/non-scope, contract changes, acceptance matrix PASS/FAIL/DEFERRED/N/A with rationale, commands and exact results, CI link, limitations and follow-up. Evidence commit must identify accessible source tree; recapture if relevant source/runner/style changes. All implementation PRs normal CI, no skip ci, no merge on pending/failing required jobs; owner approves merge and separate production activation. Never assume green CI is UI acceptance. Stop on scope or policy drift, report rather than inventing rules. Keep prior accepted UI/UX, lifecycle order, shared wheel/date controls and 44x44 targets intact.

## 5. Handoff checklist per agent

- Input: exact current main and accepted upstream PR SHA; feature sections and applicable IC IDs.
- Output: branch/PR, changed paths, tests/CI and evidence links, known gaps, explicit status and next owner.
- Review: independent contract/tenant/role/SQL or UI review; resolve material findings before merge.
- Coordinator: record accepted decisions in owning docs with implementation, not historical roadmap. Keep 005 incomplete until A/B/C accepted or explicitly revise scope. No dispatch or rollback without separate owner release.
