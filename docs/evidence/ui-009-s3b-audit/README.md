# UI-009 S3-B — rendered and behavioral audit matrix

- Date: 2026-12-05
- Stage: S3-B of the [OPNEX UI pattern catalog plan](../../backlog/2026-12-03-opnex-ui-pattern-catalog.md), under [DECISIONS.md UI-009](../../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog), the [DESIGN.md Pattern catalog](../../../DESIGN.md#pattern-catalog) and the [rendered UI evidence workflow](../../ui/visual-review-workflow.md) (UI-003).
- Source: main `e8cb841` (S3-A inventory merge).
- Status: **matrix plus capture harness; capture in progress.** The matrix fixes *what* S3-B must capture so no route row or off-route form is missed; it does not classify anything. PASS / FAIL / NOT_APPLICABLE / PROPOSAL belong to S3-C. The Evidence/Status columns stay `NOT_RUN` until reviewed evidence is published (see [Capture harness](#capture-harness)).

## Files

| File | Rows | Content |
| --- | --- | --- |
| [matrix-routes.md](matrix-routes.md) | 144 + 6 | Every screen route × allowed role (and × job type for `/jobs/:jobCardId`), one denied-role row per gated route, then redirects and state-rendered screens (login, forced password change, operator login) |
| [matrix-surfaces.md](matrix-surfaces.md) | 45 | Every product form and decision surface from S3-A `p02-p14.md` (§B 44 rows plus `JobWorkflowDialog`), linked to its host route row |

Both matrices cover all 49 route rows of [routes.md](../ui-009-s3a-inventory/routes.md): 46 screens as `R01`–`R46`, the 3 redirects as `X01`–`X03`.

## Columns

| Column | Meaning |
| --- | --- |
| ID | `Rnn-A/M/S/O` = route row × ADMIN / MANAGER / STAFF / operator; `R22.n` = job type (1 PRODUCT_DELIVERY, 2 GENERAL_TASK, 3 SALES_MEETING, 4 SALE, 5 WEEKLY_REPORT); `-X` = denied roles; `Fnn` = off-route surface |
| States to capture | Baseline states by screen type (UI-003 §3): list = populated, empty, loading, error, filter-active; detail = populated, record-not-found, error, action-pending; form = initial, validation-error, submit-pending, server-error; settings = populated, saving, error; report = populated, empty-period, loading, error; queue = populated, empty, error, decision-pending |
| Patterns | Wave 1 cards that apply to the screen: P-01 action groups, P-02 forms and decisions, P-03 header and context, P-05 view selection, P-14 workflow stepper (`P-14(list)` = the `CompactWorkflowSummary` list/board variant) |
| Priority | Owner priority (2026-12-05). **High:** Müdahale Merkezi, İşler (list and every job type detail), manager recovery and decision forms, sale creation, weekly report detail, customer and staff details. **Medium:** report navigation, settings tabs, messaging controls. **Low:** everything else |
| Viewports / checks | All rows: 390×844 and 1440×960. High rows add a 320 px reflow probe, 200% text and a keyboard pass; Medium/Low rows with P-05 or P-02 add a keyboard pass. Responsive transitions (768/1024) only where the screen changes layout there |
| Capability | Rows whose route depends on an installation or user capability; the off state (redirect or hidden entry) is a separate case |
| Existing runners | Runners under `web/scripts/` that render the route or open the surface (see legend) |
| Evidence / Status | Filled by S3-B: evidence path, then `CAPTURED`, `PARTIAL` (some states missing, named) or `BLOCKED` (reason) |

### Runner legend

| Mark | Meaning | Reusable for S3-B? |
| --- | --- | --- |
| M | Real `App` / `AppRouter` with a mocked API (`page.route`), Vite dev server or preview | Yes: the base for new cases |
| F | Real component tree through an app fixture (real `AppShell` or `App`, synthetic boot) | Yes, for the screens it mounts |
| L | Live Fastify + PostgreSQL, real login | No: needs a seeded database; evidence only as context |
| C | Isolated component fixture, not the route | Partial: component behavior only, not route chrome |
| Sh | Shell only; the page body is synthetic | No, for page content |

## Coverage today

Runner coverage was mapped by two read-only fleet scouts (`20261205-104319-deepseek-wb-sg-7492`, whose evidence file was complete before a provider 429, and `20261205-105013-hydrogen-medium-db3a`). They agree. The lead verified the role model in `c2-patterns-geometry.mjs:113-128` and the absence of runner references for the uncovered routes.

- **Screens:** 26 of 46 have an M or F runner. 3 have only L or C runners (`/messages`, `/jobs/new-weekly-report`, `/jobs/new-follow-up`). 17 have none: `/docs`, `/help`, `/settings/profile`, `/settings/security`, `/settings/notifications`, `/settings/application`, `/settings/data-management/backup-recovery`, `/jobs/:jobCardId/new-sale`, `/jobs/new-sale`, `/users/new`, `/staff/:staffUserId/reports`, `/reports/customers`, `/reports/approvals`, `/customers/duplicate-candidates`, `/customers/duplicate-reviews`, `/customers/duplicate-review-pairs/:aId/:bId`, `/customers/:customerId/contacts/:contactId`.
- **High-priority gaps:** both sale create routes, the contact detail, and on job detail the inline edit forms, notes, change-request drawers, assignment transfer, past-start acknowledgement, plus `DuplicateReviewPanel` and the staff confidential notes form.
- **Surfaces:** 23 of 45 are opened by some runner; 22 are not.
- **Role model:** the App-based helpers model only STAFF versus everything else. In `c2-patterns-geometry.mjs` an `ADMIN` case renders the manager identity with `role: 'ADMIN'` and fixed capabilities. Only `mobile-shell-nav-geometry.mjs` (shell only) has three full user objects. Only `rescue-005b-intervention-acceptance.mjs` varies capabilities per role. UI-003 requires that ADMIN does not stand in for MANAGER or STAFF, so S3-B needs a three-role, capability-aware boot.
- **No shared boot helper exists.** The real-App + role + mocked-API pattern is copied inline in at least four runners. `min-text-size.mjs` and `follow-up-dialog-geometry-lib.mjs` are the only shared modules.

## Audit notes carried from S3-A and owner review

- `.review-buttons` (20 sites): record DOM/focus order and visual order together for each site. A finding stays site-specific; no global CSS change that would break accepted footers.
- `CompactWorkflowSummary` on `/jobs` list and board is the P-14 list variant. Check it as itself; do not expect the detail stepper there.
- `WeeklyReportDetail` (R22.5): confirm that one primary is visible at a time at 390 and 1440, in clean and dirty form states, and record focus order.
- `SettingsTabs`: the `panelId` branch (R14) and the Ant branch (R07–R12) are checked separately, including arrow keys.
- Filter groups with `role="tab"` (`PeopleStatusFilterTabs`, `CustomerDetail`, `StaffProfiles`): keyboard behavior check.
- `ReportShell` passes `ReportNavigation` into `PageHeader.actions` (drift I-20, owner decision pending): capture it, do not judge it.
- Screens without an owned component that the card requires in S5 (overflow menu, field wrapper, two-edge strip affordance) are not failures; S3-C records them against the readiness order.

## Capture harness

Approved by the owner on 2026-12-05 (step 1 of the order below).

- [`web/scripts/ui-009-s3b-audit.mjs`](../../../web/scripts/ui-009-s3b-audit.mjs) runs the real `App` with production CSS and the owned Ant provider through Vite. It boots one of three distinct users (ADMIN, MANAGER, STAFF) with per-case capabilities, fixes the clock (2026-11-05T06:00Z), locale (tr-TR), timezone (Europe/Istanbul) and reduced motion, and takes viewport and full-page PNGs. It also writes a probe JSON per case: action-group DOM versus visual order, Tab sequence with a focus-indicator hint, targets under 44 px, horizontal overflow, and sub-minimum text. The probes measure; they do not judge.
- [`web/scripts/ui-009-s3b-fixtures.mjs`](../../../web/scripts/ui-009-s3b-fixtures.mjs) holds the synthetic data and a fail-closed API. An undeclared request, a page error or a readiness timeout marks the case `BLOCKED`. Payload shapes follow the web parsers; lifecycle commands follow `server/src/modules/job-cards/policy.ts` for each role.
- Cases come from one `ROWS` table. Run: `cd web && node scripts/ui-009-s3b-audit.mjs --rows R13,R14,R22` (output in the ignored `web/.ui-evidence/ui-009-s3b/`, or `S3B_OUT`). It is not an npm script and not in CI.
- Surface cases (`F` rows) open the real trigger on their host page and capture these states: open, validation-error, pending (mutation held), server-error (503), rejected (409 with the server's real error code) and dismissed. They also record where focus lands after closing, and whether Tab stays inside a modal. A state or role that the product never shows is recorded as `NOT_APPLICABLE_FOR_HARNESS`, with the reason and source line.
- Local result on 2026-12-05, all High- and Medium-priority rows: routes R03, R06–R14, R20–R22 (five job types), R26–R35, R39, R41 and R42, and surfaces F14, F15, F19–F35 and F37–F43, plus F45. The run used the production font. Result: 1349 cases `CAPTURED`, 120 `NOT_APPLICABLE_FOR_HARNESS`, 0 `BLOCKED`, with no page errors, no unexpected requests and no modal containment failure. These are unreviewed captures, not S3-C verdicts. The page forms F02, F03 and F12 are covered by their route rows R20, R21 and R27. **F13 is PARTIAL**: R42 captures the contact detail populated, not-found and load-error states, but not the edit form's validation, pending, server-error or rejected states (NOT_RUN; a later slice adds them). Result: 1016 cases `CAPTURED`, 71 `NOT_APPLICABLE_FOR_HARNESS`, 0 `BLOCKED`, with no page errors and no unexpected requests. These are unreviewed captures, not S3-C verdicts.
- The virtual entry loads the production font (`@fontsource-variable/source-sans-3`, as `web/src/main.tsx` does). Captures made before this fix used a fallback font and were replaced. A declared mutation that is not requested within 15 s marks the case `BLOCKED` instead of hanging. In a modal, focus that reaches `body` counts as an escape (`escapedToBody`).
- Observations to pass to S3-C (not verdicts):
  - Settings tabs (`SettingsTabs` Ant branch, R07–R10 and R12): pressing Tab on a tab returns focus to the same tab, so forward Tab cannot move past the tablist. The source explains why. Each `div[role="tab"]` contains a focusable `<Link>` (`web/src/ui/antd/SettingsTabs.tsx:72`). When focus moves into the link, the bubbling `onBlur`/`onFocus` reset and then restore rc-tabs' `focusKey`, and the `TabNode` focus effect pulls focus back to the tab (`@rc-component/tabs/es/TabNavList/TabNode.js:51-55`, `TabNavList/index.js:408-425`). This is a keyboard-trap candidate (WCAG 2.1.2).
  - After dismiss, focus falls to `body` instead of the trigger in F26, F27, F28, F30, F35 and F43. For F30 this is confirmed in source: `JobInvalidationAction` `resetForm` does not refocus the trigger.
  - F38 (change-request closure drawer) and F39 (assignment transfer) are not reachable for management in the routed app. When a recovery action exists, `JobDetail.tsx:4585` and `:4608` replace those sections with the manager recovery drawer (F40).
  - For the idempotent commands, 503 shows the "outcome not verified" retry state; 409 shows the definitive refusal.
  - Both `SaleCreate` footers (R20, R21) put the primary action first in DOM and visual order, and the two orders do not differ. R21's primary is disabled in the initial state.

## Proposed execution order (needs approval)

1. Build one S3-B capture harness with a three-role, capability-aware boot over the real `App` and a fail-closed mocked API, reusing the `c2-patterns-geometry.mjs` approach. Evidence goes to the ignored `web/.ui-evidence/ui-009-s3b/`. It is not wired into npm scripts or CI.
2. High rows first: R14 Müdahale Merkezi, R13 İşler, R22.1–R22.5 with their F-surfaces, R20/R21 sale create, R26/R27 staff, R41/R42 customer and contact.
3. Medium rows: reports (R29–R35, R28), settings (R06–R12), messaging (R03).
4. Low rows and denied-role rows.
5. Inspect the PNGs and keyboard logs (lead, with a Hydrogen visual pass), fill Evidence/Status, hand over to S3-C.

## Limits

This matrix is generated from the S3-A static inventory and the runner scouts. Patterns and states per row are the lead's mapping from screen type and S3-A records; S3-B may add or remove a pattern when the rendered screen shows otherwise, and records that change. Job type mapping for existing detail runners was traced only where the runner name names the type. Nothing here ran a browser. S3-C, S3-D, S4, S5, S6, runtime code, CI changes, migration and production remain HOLD.
