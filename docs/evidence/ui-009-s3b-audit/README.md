# UI-009 S3-B — rendered and behavioral audit matrix

- Date: 2026-12-05
- Stage: S3-B of the [OPNEX UI pattern catalog plan](../../backlog/2026-12-03-opnex-ui-pattern-catalog.md), under [DECISIONS.md UI-009](../../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog), the [DESIGN.md Pattern catalog](../../../DESIGN.md#pattern-catalog) and the [rendered UI evidence workflow](../../ui/visual-review-workflow.md) (UI-003).
- Source: main `e8cb841` (S3-A inventory merge).
- Status: **matrix, capture harness and High/Medium evidence; Low rows pending.** The matrix fixes *what* S3-B must capture so no route row or off-route form is missed; it does not classify anything. PASS / FAIL / NOT_APPLICABLE / PROPOSAL belong to S3-C. The Evidence/Status columns are recomputed from the [committed run records](#current-evidence); `NOT_RUN` marks rows not captured yet.

## Files

| File | Rows | Content |
| --- | --- | --- |
| [matrix-routes.md](matrix-routes.md) | 144 + 6 | Every screen route × allowed role (and × job type for `/jobs/:jobCardId`), one denied-role row per gated route, then redirects and state-rendered screens (login, forced password change, operator login) |
| [matrix-surfaces.md](matrix-surfaces.md) | 45 | Every product form and decision surface from S3-A `p02-p14.md` (§B 44 rows plus `JobWorkflowDialog`), linked to its host route row |
| [runs/](runs/) | per run | Committed record of each published capture run: `run.json` (metadata, counts, bundle hash) and `cases.jsonl` (every case with per-file SHA-256) |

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

Approved by the owner on 2026-12-05.

- [`web/scripts/ui-009-s3b-audit.mjs`](../../../web/scripts/ui-009-s3b-audit.mjs) runs the real `App` through Vite with production CSS, the production font (`@fontsource-variable/source-sans-3`, as `web/src/main.tsx` loads it) and the owned Ant provider.
  - Boot: one of three distinct users (ADMIN, MANAGER, STAFF) with per-case capabilities. Clock, locale, timezone and reduced motion are fixed.
  - Output per case: viewport and full-page PNGs, plus one probe JSON.
  - Probes measure; they do not judge. They record action-group DOM versus visual order, the Tab sequence with a focus-indicator hint (non-modal: from the document start via a `tabindex=-1` sentinel; modal: from the focus inside the modal; the start is recorded as `keyboardStart`), targets under 44 px, horizontal overflow, sub-minimum text, focus after dismiss, and modal containment. Focus that reaches `body` from a modal counts as an escape.
  - The settings-tabs probe records Arrow, Tab, Shift+Tab, End+Tab and Escape+Tab sequences.
- [`web/scripts/ui-009-s3b-fixtures.mjs`](../../../web/scripts/ui-009-s3b-fixtures.mjs) holds the synthetic data and a fail-closed API.
  - A case is marked `BLOCKED` on an undeclared request, a page error, a readiness timeout, or a declared mutation that is not requested within 15 s.
  - Payload shapes follow the web parsers. Lifecycle commands and role visibility follow the server policies, with the source lines cited in the harness.
- Cases come from one `ROWS` table. Run: `cd web && node scripts/ui-009-s3b-audit.mjs --rows <ids>`. Output goes to `S3B_OUT`, or by default to the ignored `web/.ui-evidence/ui-009-s3b/`. It is not an npm script and not in CI.
- Surface cases (`F` rows) open the real trigger and capture these states:
  - open, validation-error, pending (the mutation is held);
  - server-error: 503, the product's uncertain-outcome view (for example "Özgün işlemi tekrar dene");
  - rejected: 409 with the server's real error code, the definitive refusal;
  - dismissed.

  A state or role the product never shows is recorded as `NOT_APPLICABLE_FOR_HARNESS`, with the reason and the source line.
- [`web/scripts/ui-009-s3b-publish-manifest.mjs`](../../../web/scripts/ui-009-s3b-publish-manifest.mjs) turns one run into a committed record. It never overwrites one.
  - The run id is `<capture time>-<harness head>-<cases.jsonl digest>`. An existing run directory, an already published `cases.jsonl` or an existing bundle file is refused. The first record (`2026-12-05-73fbed7`) predates this id format.
  - `runs/<run-id>/run.json`: harness git head and dirty flag, harness file hashes, tool versions, counts, and the evidence bundle's name, size, SHA-256 and URL.
  - `runs/<run-id>/cases.jsonl`: one line per case, with a SHA-256 for every evidence file.
  - Matrix status is recomputed from all committed runs, with the newest run winning per case. A row is `CAPTURED` only when every required state is present at 390 and 1440, as `CAPTURED` or as a recorded `NOT_APPLICABLE_FOR_HARNESS`. A High row also needs a 320 px reflow and a 200% text capture; for a High surface both must be of an open state (`open`, or a named one such as `approve-open`).
  - The required states are the row's "States to capture" plus `capability-off` when the row is capability-gated; surfaces need open, validation-error, pending, server-error, rejected and dismissed for each listed role. A row missing any of them is `PARTIAL` and lists what is missing.
  - `action-pending`, `decision-pending` and `saving` on a route are met by the row's own case or NA record, or by a `CAPTURED` pending surface case on the same route, role and viewport. A `surface-not-shown` record never meets them.
  - Page forms F02, F03 and F12 take their status from the host route's role rows (R20, R21, R27) for the form's own roles only; the worst status wins. R27-S (read-only own profile) does not count for F12.
  - The bundle is packed with neutral owner fields by bsdtar or GNU tar (detected from `tar --version`; `S3B_TAR` selects the binary). Any other tar is refused.
  - `--matrix-only` recomputes the matrix without publishing. Regression tests: `cd web && node --test scripts/ui-009-s3b-publish-lib.test.mjs`.

## Current evidence

Ten committed records hold the evidence; the matrix takes each case from the newest record that has it.

| Run | Harness | Cases | Bundle |
| --- | --- | --- | --- |
| [`2026-12-05-73fbed7`](runs/2026-12-05-73fbed7/run.json) | `73fbed7`, clean | 1526: 1405 `CAPTURED`, 121 NA, 0 `BLOCKED` | [`…-2026-12-05-73fbed7.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-2026-12-05-73fbed7/ui-009-s3b-evidence-2026-12-05-73fbed7.tar.gz), 352,064,412 bytes, SHA-256 `ef50d883d1f00a072aee5c7bd797adbea3b842bcf412c22c7b5a7bd3b128b7a8` |
| [`20261205T211905Z-ce38754-bf583a91`](runs/20261205T211905Z-ce38754-bf583a91/run.json) | `ce38754`, clean | 1064: 984 `CAPTURED`, 80 NA, 0 `BLOCKED` | [`…-20261205T211905Z-ce38754-bf583a91.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261205T211905Z-ce38754-bf583a91/ui-009-s3b-evidence-20261205T211905Z-ce38754-bf583a91.tar.gz), 287,943,591 bytes, SHA-256 `374704ecefa93a2fa80ffd41633e03090cd5ad4ce13b19530d0c214eb8770d67` |
| [`20261205T213224Z-13b9d41-81145fa9`](runs/20261205T213224Z-13b9d41-81145fa9/run.json) | `13b9d41`, clean | 277 keyboard-probe cases: 277 `CAPTURED` | [`…-20261205T213224Z-13b9d41-81145fa9.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261205T213224Z-13b9d41-81145fa9/ui-009-s3b-evidence-20261205T213224Z-13b9d41-81145fa9.tar.gz), 71,245,852 bytes, SHA-256 `0e163c6ea52519f15b43323c2b2c41699b9da4b94ff889528038f14970aee955` |
| [`20261206T090033Z-8f7ca59-f510ec6f`](runs/20261206T090033Z-8f7ca59-f510ec6f/run.json) | `8f7ca59`, clean | 40 (P-05 packet step A, limited): 40 `CAPTURED` | [`…-20261206T090033Z-8f7ca59-f510ec6f.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T090033Z-8f7ca59-f510ec6f/ui-009-s3b-evidence-20261206T090033Z-8f7ca59-f510ec6f.tar.gz), 6,966,673 bytes, SHA-256 `e5d0d9923649ed7bb510de1aeecce299e4118dae9e0a591975da647630d5068c` |
| [`20261206T103043Z-21b3d21-6e88903b`](runs/20261206T103043Z-21b3d21-6e88903b/run.json) | `21b3d21`, clean | 30 (P-05 C1 after-capture of R14): 30 `CAPTURED` | [`…-20261206T103043Z-21b3d21-6e88903b.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T103043Z-21b3d21-6e88903b/ui-009-s3b-evidence-20261206T103043Z-21b3d21-6e88903b.tar.gz), 5,579,022 bytes, SHA-256 `b3662ec610121e24ee9c4d5d4bb3aa7e5a6ae6d533c58a804a1fe6be82140876` |
| [`20261206T131644Z-8274783-12fea4e5`](runs/20261206T131644Z-8274783-12fea4e5/run.json) | `8274783`, clean | 110 (P-05 C2a after-capture of R07–R10, R12, R14): 74 `CAPTURED`, 36 NA | [`…-20261206T131644Z-8274783-12fea4e5.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T131644Z-8274783-12fea4e5/ui-009-s3b-evidence-20261206T131644Z-8274783-12fea4e5.tar.gz), 10,617,733 bytes, SHA-256 `3da747a9355201c415a547b7539ae4556483c0c38f40c4fe6cb0824ed4bd7d60` |
| [`20261206T151101Z-d8be907-0dddf47c`](runs/20261206T151101Z-d8be907-0dddf47c/run.json) | `d8be907`, clean | 149 (P-05 C2b before, R03/R04/R23/R26/R27/R41): 131 `CAPTURED`, 18 NA | [`…-20261206T151101Z-d8be907-0dddf47c.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T151101Z-d8be907-0dddf47c/ui-009-s3b-evidence-20261206T151101Z-d8be907-0dddf47c.tar.gz), 19,652,379 bytes, SHA-256 `71633b248b4229eb2fc25d4421569899b3f573e26e10f006baf87cebefae841e` |
| [`20261206T151454Z-9a403db-b7791950`](runs/20261206T151454Z-9a403db-b7791950/run.json) | `9a403db`, clean | 149 (P-05 C2b after, R03/R04/R23/R26/R27/R41): 131 `CAPTURED`, 18 NA | [`…-20261206T151454Z-9a403db-b7791950.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T151454Z-9a403db-b7791950/ui-009-s3b-evidence-20261206T151454Z-9a403db-b7791950.tar.gz), 19,782,133 bytes, SHA-256 `699933047d959b720b59d1a5e5ef1fc8a87c3203bae4604fdaa48460df78c759` |
| [`20261206T170141Z-952ece4-921bcc71`](runs/20261206T170141Z-952ece4-921bcc71/run.json) | `952ece4`, clean | 112 (P-01 before, F26–F28), all `CAPTURED` | [`…-20261206T170141Z-952ece4-921bcc71.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T170141Z-952ece4-921bcc71/ui-009-s3b-evidence-20261206T170141Z-952ece4-921bcc71.tar.gz), 36,959,239 bytes, SHA-256 `edce4d29f9bda94ce20ed7c65d0f3eb2ae0c2e4977f028d8021a57dc4378b159` |
| [`20261206T170544Z-ff33e4f-236cf11b`](runs/20261206T170544Z-ff33e4f-236cf11b/run.json) | `ff33e4f`, clean | 112 (P-01 after, F26–F28), all `CAPTURED` | [`…-20261206T170544Z-ff33e4f-236cf11b.tar.gz`](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T170544Z-ff33e4f-236cf11b/ui-009-s3b-evidence-20261206T170544Z-ff33e4f-236cf11b.tar.gz), 37,032,335 bytes, SHA-256 `7832a0011841efb0b79a061fe9f93845808baae14563eca6da70edaa2bce58a0` |

- All runs: Chromium 140.0.7339.186, Playwright 1.55.1. No page errors, no unexpected requests, no modal containment failure.
- The first run covers every High- and Medium-priority row. Routes: R03, R06–R14, R20–R22 (five job types), R25–R35, R39, R41 and R42. Surfaces: F13–F15, F19–F35 and F37–F45.
- The second run re-captured 32 rows from the harness that closes the S3-B2 gaps. All 874 earlier case ids of those rows were kept, with the same status. It adds:
  - a 320 px reflow and a 200% text capture of the open state of every role of the 23 High surfaces (F13, F20–F22, F24–F35, F37, F40–F45);
  - `record-not-found` and `error` on R22.1, R22.3, R22.4 and R22.5 for every role; a held `action-pending` decision on R22.4-S (Düzeltmeye başla) and R22.5-M (Kontrolden geri çek); the 503 `error` view of R11-A;
  - `NOT_APPLICABLE_FOR_HARNESS` records, each with its source line, for states the page does not have for that role: R06 `error` and `saving` (`SettingsLandingPage` is a link hub with no GET and no save), R08 `error` (no initial GET), R11-A `saving` (read-only summary), R26-S `record-not-found` (`/api/staff/me` has no id; failures show the captured generic error view) and `action-pending` (read-only own profile), R42-S `action-pending` (`canManage={false}` for STAFF, `AppRouter.tsx:316`).
- The third run re-captured every case that runs a keyboard probe (`--keyboard-only`, same case ids, same status) after the probe fix in `13b9d41`. Before it, non-modal probes called `document.body.focus()`, which does not move focus, so on a surface that autofocuses a field the sequence started after that field: F22-A at 1440 recorded 5 Tab steps instead of 39. 47 of the 277 cases had focus on an element at probe start (F20–F22, F24, F26–F28, F30, F31 and R03); their earlier sequences were incomplete and are superseded. Every probe now records `keyboardStart`: `document-start` (non-modal) or `current-focus` (modal), plus the element that held focus before it.
- The fourth run is the P-05 packet's limited capture (owner-approved 2026-12-06): R02, R04, R05, R23, R36, R37, R38 and R43, populated state only at 390 and 1440 with the keyboard probe. Their other required states stay S3-B3 backlog, so these 20 role rows are `PARTIAL` by design; R04 and R05 now list P-05.
- The fifth run is the after-capture of R14 for P-05 slice C1 (`HorizontalControlStrip`); it supersedes the earlier R14 cases, which remain the before evidence in their own records and bundles.
- The sixth run is the after-capture for P-05 slice C2a (settings route navigation as a named nav of links; panel tabs without ArrowUp/ArrowDown). The R07 ready selector follows the new nav, and the settings tab-key probe records not-applicable when no tablist exists; earlier records stay the before evidence.
- Runs seven and eight compare the same 149 cases for P-05 C2b. The app and synthetic fixtures were captured on clean commits. The only capture-script adjustment is the R26 selector for the named staff status group and its corresponding applicability note. The case IDs and statuses match, and the recorded probes show no document-level horizontal overflow in either run.
- Illustrative C2b comparisons: R04-A at 390 shows the category controls moving from two 40 px rows to a single scrollable row with 44 px controls and an edge cue. R03-A empty at 390 shows the named conversation filter above the list. The R27-A and R41-A full-page captures show the existing history lists and selected scope below their section heading. The R41 count remains visible as `Label · count` and has an accessible name such as `Tümü, 3 kayıt`. These captures cover the implementation slice. D–E and owner visual sign-off are pending.
- Runs nine and ten cover the same 112 F26–F28 cases on clean commits with the same Chromium harness and synthetic fixtures. They include editable role variants and capture open, validation, pending, 503, 409 and dismissal states. Every case was captured. The open-state probes show the visual order change from `Değişiklikleri kaydet → Vazgeç` to `Vazgeç → Değişiklikleri kaydet`.
- The focused footer runs press Tab from the last field and Shift+Tab across the action pair in 40 cases per source commit. They cover Admin and Manager on all three forms, Staff on F26 and F27, widths of 320, 390, 768 and 1440 CSS px, and a 200% root text size at 390 CSS px. After the change, the visual order matches the keyboard order in all cases. The runner checks visible focus, 44 px targets and footer overflow. Enter saves once through the synthetic API in each Admin form at 390 CSS px and shows its success receipt. The packages contain the runner, measurements and 15 footer images each. [Before ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T170141Z-952ece4-921bcc71/p01-f26-f28-focused-before.zip) (SHA-256 `0d6b4c06c4c2ebb90380b9d27ab3521527492813cd671f5d4351d6c5ebad899b`). [After ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-s3b-evidence-20261206T170544Z-ff33e4f-236cf11b/p01-f26-f28-focused-after.zip) (SHA-256 `2dee46cb296e8afb7c5ea84a143f257897a8610f95006218738741e06325f596`).
- All bundles are pre-release assets on this repository (owner approval 2026-12-05). To verify: check the download against its SHA-256 (GitHub shows the same digest on the release page), extract it, then compare each file with that run's `cases.jsonl`.
- Status: the lead spot-checked these captures; they are not visually reviewed in full (that is S3-B4) and they are not S3-C verdicts.
- Result: the matrices have 195 rows: 144 route rows, the 6 redirect and state-rendered rows X01–X06 (S3-B3, not counted by the publisher) and 45 surface rows. Across all 195 rows, 121 are `CAPTURED`, 20 `PARTIAL`, 2 `NOT_APPLICABLE_FOR_HARNESS` and 52 `NOT_RUN`. Of the 189 rows counted by the publisher, 104 High/Medium rows are `CAPTURED` (64 High, 40 Medium), 2 High rows are `NOT_APPLICABLE_FOR_HARNESS`, 17 Low rows are `CAPTURED`, 20 Low role rows are `PARTIAL` by design (the P-05 Step A limited captures), and 46 Low rows are `NOT_RUN`. The remaining 6 `NOT_RUN` rows are X01–X06. The 2 NA rows are F38 and F39 (see observations). Page forms F02, F03 and F12 are `CAPTURED` through R20, R21 and R27. `CAPTURED` records evidence coverage, not design conformance.

### Remaining coverage (S3-B3, backlog)

Rows a pattern packet needs are captured by that packet first (catalog plan §12).

- `PARTIAL` (20 Low route/role rows): R02, R04, R05, R23, R36–R38 and R43 have populated-state evidence for the allowed roles; their other required states remain backlog.
- `NOT_RUN` Low routes: R01, R15–R19, R24, R40 and R44–R46, plus the denied-role rows still not run (R19-X, R23-X, R24-X, R37-X, R38-X, R44-X).
- `NOT_RUN` Low surfaces: F01, F04–F11, F16–F18 and F36.
- `NOT_RUN` redirects and state-rendered screens: X01–X06.

## Observations to pass to S3-C (not verdicts)

| Area | Observation | Pattern |
| --- | --- | --- |
| Settings tabs (`SettingsTabs` Ant branch, R07–R10, R12) | Forward Tab, End+Tab and Escape+Tab keep focus on the tab; forward keyboard navigation cannot reach the settings forms. Shift+Tab leaves the tablist backward, and a reverse Shift+Tab from the R08 form walks through all four tabs and out. Source: each `div[role="tab"]` contains a focusable `<Link>` (`web/src/ui/antd/SettingsTabs.tsx:72`). The bubbling `onBlur`/`onFocus` reset and restore rc-tabs' `focusKey`, and the `TabNode` focus effect pulls focus back (`@rc-component/tabs/es/TabNavList/TabNode.js:51-55`, `TabNavList/index.js:408-425`). Candidate for WCAG 2.1.1 (keyboard reachability); 2.1.2 needs S3-C judgement because a backward exit exists. | P-05 |
| Six form surfaces | After dismiss, focus falls to `body` instead of the trigger in F26, F27, F28, F30, F35 and F43. For F30 this is confirmed in source: `JobInvalidationAction` `resetForm` does not refocus the trigger. | P-02 |
| Sale creation (R20, R21) | The primary action comes first in both DOM and visual order, and the two orders do not differ. R21's primary is disabled initially. | P-01 |
| Superseded recovery surfaces | F38 (change-request closure drawer) and F39 (assignment transfer) are not reachable for management in the routed app. `JobDetail.tsx:4585` and `:4608` replace them with the manager recovery drawer (F40). | P-02 |
| Idempotent commands | 503 shows the uncertain-outcome retry view with locked fields; 409 shows the definitive refusal with a refresh action. | P-02 |
| 200% text (spot-check) | In `F29-A open-text200` the mobile bottom navigation labels break inside words ("Bakı/ş", "Takv/im", "Men/ü"). Recorded only; the other text200 captures are reviewed in S3-B4. | P-03 |

## Stages

| Stage | Scope | State |
| --- | --- | --- |
| S3-A | Inventory | Done (#608) |
| S3-B1 | Audit matrix and capture harness | Built (this PR) |
| S3-B2 | High- and Medium-priority routes and surfaces, review fixes | Done (#612) |
| S3-B3 | Low-priority rows, denied-role rows, X01–X06 | Backlog; rows a pattern packet needs are captured by that packet (catalog plan §12) |
| S3-B4 | Visual review (lead, with a Hydrogen pass) and evidence publication | Per packet, own rows only |
| S3-C | Classification | Per pattern packet (catalog plan §12) |

## Run history (superseded; not evidence)

Each of these local runs was superseded by the next; only the committed records above are evidence.

| Run | Result | Superseded because |
| --- | --- | --- |
| R13, R14, R22 | 210 `CAPTURED` | Coverage grew |
| + job detail inline forms | 476 `CAPTURED`, 29 NA | Coverage grew |
| + drawers and rejected state | 708 `CAPTURED`, 44 NA | Coverage grew |
| + sale, staff, customer | 1016 `CAPTURED`, 71 NA | Coverage grew |
| + reports | 1172 `CAPTURED`, 75 NA | Fallback font (production font missing) |
| + settings, messaging, font fix | 1349 `CAPTURED`, 120 NA | 503/409 not separated on F29–F31 and F35; F13 and F44 missing; no file hashes |

## Limits

This matrix is generated from the S3-A static inventory and the runner scouts. Patterns and states per row are the lead's mapping from screen type and S3-A records; S3-B may add or remove a pattern when the rendered screen shows otherwise, and records that change. Job type mapping for existing detail runners was traced only where the runner name names the type. Nothing here ran a browser. S3-C, S3-D, S4, S5, S6, runtime code, CI changes, migration and production remain HOLD.
