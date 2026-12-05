# UI-009 S3-A — read-only screen and pattern inventory

- Date: 2026-12-05
- Stage: S3-A of the [OPNEX UI pattern catalog plan](../../backlog/2026-12-03-opnex-ui-pattern-catalog.md), under [DECISIONS.md UI-009](../../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog) and the [DESIGN.md Pattern catalog](../../../DESIGN.md#pattern-catalog).
- Source: main [`bae2fb7`](https://github.com/emrahozcelik/servora-med/commit/bae2fb782bc0f574cd0c3e3bb63a4b3e466fba1a) (UI-009 merge). Static source reading only.
- Status: **inventory, not classification.** Nothing here is a PASS, FAIL or required change. S3-B (rendered/behavioral check) and S3-C (classification) use it as input. No screen, component, test, CI or policy changed.

## Method

Four read-only scouts from the model fleet inventoried the source in parallel; the lead verified the key counts and lines against the same checkout before recording them. Each table file lists the commands used for its counts.

| File | Scope | Scout run |
| --- | --- | --- |
| [routes.md](routes.md) | Route × role × module × screen type, navigation entry, redirects | `20261205-100451-deepseek-wb-565f` |
| [p05-p03.md](p05-p03.md) | P-05 view selection use sites, CSS horizontal overflow; P-03 PageHeader, return/context, create actions | `20261205-100401-deepseek-wb-756a` |
| [p01.md](p01.md) | P-01 action-group CSS classes, use sites, button order, footers, multiple primaries | `20261205-101515-deepseek-wb-sg-671a` |
| [p02-p14.md](p02-p14.md) | P-02 form and decision surfaces; P-14 stepper implementations | `20261205-100400-deepseek-wb-b914` |

The scout tables are kept as produced, with local paths removed. Their own "UNKNOWN / not done" sections stay authoritative for what they did not determine.

### Lead verification (current session, `bae2fb7`)

| Claim | Verified with | Result |
| --- | --- | --- |
| 45 `RouteId` values; `overview`, `calendar`, `messages` gated by user capabilities, `interventions` by ADMIN/MANAGER | `web/src/shell/route-identity.ts:12-23`, `web/src/shell/route-access.ts:35-42` | Confirmed |
| 58 `PageHeader` calls in 31 files; one explicit `returnSlot` override | `rg -c '<PageHeader'`, `DuplicateCustomers.tsx:167` | Confirmed |
| Three pages register the top-bar create action (Ürünler, Müşteriler, Takvim) | `ProductList.tsx:93`, `CustomerList.tsx:258`, `calendar/CalendarPage.tsx:814` | Confirmed |
| 37 distinct `*-actions/-buttons/-footer/-toolbar` CSS classes; four have no TSX/TS use (`people-actions`, `workspace-actions`, `workspace-create-actions`, `workspace-heading--route-actions`) | `rg -o` over `*.css` (one extra regex hit was `-actions-label`), `rg -c` per class | Confirmed |
| Two primary-first form footers | `SaleCreate.tsx:144`, `SaleCreate.tsx:268-272` | Confirmed |
| `.review-buttons` reorders buttons visually with CSS `order` (primary 0, secondary 1, destructive 2) while DOM order is cancel first | `styles.css:3673-3687`, e.g. `jobs/AssignmentTransferForm.tsx:349` | Confirmed |
| `ResponsiveFormDrawer` 10, `ReasonDialog` 6, `ConfirmationAction` 14, `CompactConfirmationAction` 2 call sites | `rg -c '<Name\b'` | Confirmed |
| `İşlem sonucu` outcome preview rendered only in `ManagerRecoveryDrawer` and `MeetingDetails`; other hits are "İşlem sonucu doğrulanamadı" error copy or history categories | `rg -n 'İşlem sonucu'` | Confirmed |
| `WorkflowSteps` has two consumers (`JobDetail.tsx:1216`, `jobs/WeeklyReportDetail.tsx:850`); list and board rows use `CompactWorkflowSummary` (`N / M · label`) from the same presentation model | `rg -n CompactWorkflowSummary` → `jobs/JobRow.tsx:152`, `jobs/JobBoard.tsx:76` | Confirmed |

### Review corrections (PR #608)

An owner-side review of the first version found four record errors; they are corrected in this version:

- `WeeklyReportDetail`: two `primary-button` classes in one container are not two visible primary actions; CSS keeps one primary at a time (P-01 summary, [p01.md](p01.md) Table C).
- Form inventory: the 50 rows separate into 5 owned primitives and 45 product surfaces (P-02 summary, [p02-p14.md](p02-p14.md) Counts).
- `SettingsTabs`: the `ArrowUp`/`ArrowDown` capture belongs to the `panelId` branch, not the Ant `Tabs` branch (S3-B inputs).
- Reproducibility: count commands in [routes.md](routes.md) now point at the repository file names; rerunning them gives 49 rows and the screen-type counts above.

Not re-verified by the lead: every individual row of the four tables. Treat a row as a scout record until S3-B or S3-C cites it with its own check.

## Inventory summary

**Screens.** 49 route rows: 46 screens (45 `RouteId`s plus `/operator/modules`) and 3 redirects (`/`, `/login`, `/operator`). Screen types: form-create 10, settings 8, report 7, list 6, detail 6, other 4, queue 3, dashboard 1, form-edit 1. Login, forced password change and operator login render from state, not routes. The operator area sits outside the ADMIN/MANAGER/STAFF matrix.

**P-05 view selection.** 7 `SettingsTabs` calls (1 with `panelId` and `scrollable`, 6 on the Ant `Tabs` branch), 3 `HorizontalControlStrip` calls, 2 `IconSegmented`, 2 `FilterSheet`, `ReportNavigation` shared by 7 report pages, the JobWorkspace quick-view `nav`, schedule preset and available-slot chip strips, and 6 CSS `overflow-x: auto` rules (one is the report table scroll). Three filter groups use `role="tab"` buttons (`PeopleStatusFilterTabs`, `CustomerDetail`, `StaffProfiles`).

**P-03 header and context.** `PageHeader` owns return chrome everywhere except the `DuplicateCustomers` override. Screens without `PageHeader`: the password-change screens and the settings security confirmation state. `ReportShell` passes `ReportNavigation` into `PageHeader.actions` (recorded drift I-20, owner decision pending).

**P-01 action groups.** 37 group classes, 90 TSX use sites (`form-actions` 26, `review-buttons` 20). 36 form/drawer footers: 27 cancel-first in DOM, 2 primary-first, 7 without cancel. One container carries two `primary-button` classes in the DOM (`WeeklyReportDetail.tsx:1101-1116`), but this is not two visible primary actions: the second (sticky transition) button is hidden at base (`styles.css:2726-2728`) and shown only below 64rem, and below 64rem a clean form restyles the draft-save submit to a neutral look (`styles.css:7167-7175`); a dirty form makes the transition button secondary. Rendered emphasis is one primary at a time by source; S3-B must confirm it. `btn-full` is used in 2 TSX files.

**P-02 forms and decisions.** The scout table has 50 rows, which mix two kinds of record. **5 owned primitives** (`ResponsiveFormDrawer`, `ResponsiveDrawer`/`FilterSheet`, `ConfirmationAction`, `CompactConfirmationAction`, `ReasonDialog`) with 10, 2, 14, 2 and 6 call sites. **45 product surfaces** that use them or render their own form: 20 page forms, 15 inline forms, 9 drawer children and 1 dialog router (`JobWorkflowDialog`); several inline surfaces also open a dialog. S3-B audits the 45 product surfaces; primitive call sites are not separate screens. Visible required-field marking varies (native `required`, `(zorunlu)`, `*`); there is no owned field wrapper component. `clientActionId` appears in 25 TSX files.

**P-14 stepper.** One adapter (`WorkflowSteps`) with two detail consumers, plus the list/board `CompactWorkflowSummary` text variant. Ant `Steps` is imported only inside the adapter. `RequirementsChecklist` (`N / M hazır`) and `AppleInstallSteps` are not workflow steppers.

## Inputs for S3-B and S3-C (observations, not verdicts)

- `.review-buttons` visual reordering versus DOM/focus order (20 sites) — compare with P-01 "no CSS visual reordering that breaks keyboard order", noting the card's preservation of existing accepted footers.
- `role="tab"` on filter groups without tab keyboard semantics (3 sites) — compare with P-05 semantics; render and keyboard check needed.
- `SettingsTabs` has two branches. The `panelId` branch (owned `role="tab"` links, used once by the Müdahale Merkezi with `scrollable`) runs `focusTab`, which also captures `ArrowUp`/`ArrowDown` on a horizontal tablist (`web/src/ui/antd/SettingsTabs.tsx:22-34`, `:56`). The Ant `Tabs` branch (no `panelId`; the five settings pages and Yedekleme) renders a `Link` inside each Ant tab and gets Ant's own keyboard handling; the settings pages pass no `ariaLabel` (Yedekleme does). antd was not installed in this checkout, so the Ant branch's rendered markup and keyboard behavior are UNKNOWN until S3-B.
- Five horizontal overflow implementations (HCS, JobWorkspace, schedule chips, available slots, ReportNavigation) — P-05 readiness and D03 two-edge affordance belong to S4/S5; existing local strips are not failures by themselves.
- Primary-first footers (`SaleCreate`) — check against P-01 at the rendered level and the owning feature contracts. `WeeklyReportDetail` has two `primary-button` classes in one container but CSS keeps one visible primary at a time (see P-01 summary); S3-B confirms the rendered result and focus order, it is not a double-primary finding.
- Required-field marking variance and the absence of an owned field wrapper — P-02 PROPOSAL candidate; no owned component exists, so it cannot be a FAIL (UI-009 readiness).
- Four unused action-group CSS classes — clean-up candidates, outside UI-009 enforcement.
- `CompactWorkflowSummary` as an unlisted P-14 list variant — record for the P-14 card owner; no behavior change implied.

## Limits

Static source only: no build, Playwright, rendered DOM, keyboard, screen reader, zoom or physical-device check was run, and `web/node_modules` was not installed in the inventory checkout. Record-level server authorization behind detail routes was not traced. Rows not listed in the lead verification table are scout records. S3-B must confirm rendered behavior on the real AppShell before S3-C classifies anything. S4, S5, S6, runtime code, CI changes and production remain HOLD.
