# UI-009 packet 2 — P-01 general closeout review (PENDING OWNER APPROVAL)

- Date: 2026-12-09
- Status: **PENDING OWNER CLOSEOUT REVIEW — P-01 HOLD (NOT CLOSED)**
- Latest reconciled `main` commit: `4feb4614dfdecd9e49129085aa8dcf943b0c2137` (Merge PR [#644](https://github.com/emrahozcelik/servora-med/pull/644))
- Resulting-main CI: [Main CI 48265784150](https://github.com/emrahozcelik/servora-med/actions/runs/48265784150) (**9/9** jobs `success`)
- Release package artifact: `servora-med-4feb4614dfdecd9e49129085aa8dcf943b0c2137.tar.gz` (SHA-256: `8c8eb563269bce169fe9a137115b5bb6c62d1f60512c790f06327c04adb1e767`, verified `OK` against `.sha256` sidecar)
- Governing contracts: [UI-009 P-01 packet](2026-12-06-ui-009-p01-packet.md), [DESIGN.md P-01](../../DESIGN.md#p-01--action-groups-and-command-placement), [UI-007](../../DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface), [UI-003](../ui/visual-review-workflow.md), [Connected Workflows UI gate](../features/connected-workflows-ui-acceptance.md)

> **Closure guard:** This document is submitted for independent owner review. Do **not** mark P-01 closed without explicit owner acceptance. **P-02 HOLD · P-14 protected · Production HOLD.**

## 1. Shipped P-01 slices and evidence ledger

| Slice | Scope | PR / Commit | Main CI / Release evidence | Disposition |
| --- | --- | --- | --- | --- |
| `F26–F28` | Inline job-detail edit footers (`SalesMeetingEditForm`, `GeneralTaskEditForm`, `DeliveryAssigneeEditForm`) | [#621](https://github.com/emrahozcelik/servora-med/pull/621) (`0d0769f177d3821d2b3bc96399179d5066c0660e`) | [Main CI 47680442839](https://github.com/emrahozcelik/servora-med/actions/runs/47680442839) (`push: main`, `success`) · Recorded in PR #621 & `S3-B` | Merged & accepted |
| `F40` | Manager recovery decision drawer footer (`review-buttons--dom-order`) | [#622](https://github.com/emrahozcelik/servora-med/pull/622) (`fd3cc828e573c048ea7a21cea9241c8831583420`) | [Main CI 47686785463](https://github.com/emrahozcelik/servora-med/actions/runs/47686785463) (`push: main`, `success`) · [ui-009-p01-f40-evidence-cb0cdd8](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f40-evidence-cb0cdd8) · ZIP SHA-256 `833a3fa29e329e04f0f45001809176b175ff58240025fcd55de92c8be4abe878` | Merged & accepted (open non-blocking P3-1) |
| Hierarchy review | Action hierarchy assessment & P-02 focus follow-up | [#623](https://github.com/emrahozcelik/servora-med/pull/623) (`5b791c3149387c305af3959ae8a2435da717f9b9`) | [Main CI 47692643523](https://github.com/emrahozcelik/servora-med/actions/runs/47692643523) (`push: main`, `success`) · [P-01 packet](2026-12-06-ui-009-p01-packet.md) | Merged & accepted |
| `F33 / F45` | Shared confirmation dialogs (`ConfirmationAction`, `ReasonDialog`) | [#624](https://github.com/emrahozcelik/servora-med/pull/624) (`e5548145c75a42e56e0da4c07317e871ce2669ec`) | [Main CI 47808589226](https://github.com/emrahozcelik/servora-med/actions/runs/47808589226) (9/9) · [ui-009-p01-f33-f45-evidence-83fc936](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f33-f45-evidence-83fc936) · ZIP SHA-256 `7961783ff680f5cc195a3a9ca40979d70f40598de439d1a08e1fd7c30841f021` | Merged & accepted |
| `F37 / F43` | Staff decision drawers (`StaffChangeRequestAction`, `PastStartAcknowledgementDrawer`) | [#630](https://github.com/emrahozcelik/servora-med/pull/630) (`1fb293a68e3bee6df33e98592fb9479ac2884f02`) | [Main CI 47829559650](https://github.com/emrahozcelik/servora-med/actions/runs/47829559650) (9/9) · [ui-009-p01-f37-f43-evidence-3d902af](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f37-f43-evidence-3d902af) · ZIP SHA-256 `58227b39edc78b2f03a72cf65a7332d34a0b192d8d068ee5db44fa5ffc174a29` | Merged & accepted |
| `F41 / F42` | Mobile form drawer actions (`MeetingDetailsSection`, `SaleDeliveryAttemptDrawer`) | [#634](https://github.com/emrahozcelik/servora-med/pull/634) (`01a626f3e132f72eac029694875c273b5795dfd2`) | [Main CI 47877736540](https://github.com/emrahozcelik/servora-med/actions/runs/47877736540) (9/9) · [ui-009-p01-f41-f42-evidence-ebff24d](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f41-f42-evidence-ebff24d) · ZIP SHA-256 `e83b12e5f79ac7beb893bb2d5766a2ab30d6b69e01474ac1c31c67a6e402c7bb` | Merged & accepted |
| `F31` | Weekly report removal preview (`WeeklyReportRemovalAction`) & mobile focus scroll clearance | [#635](https://github.com/emrahozcelik/servora-med/pull/635) (`064f03c201bfb3e37ffaf01630333f9ab3e1b1db`) | [Main CI 47903818130](https://github.com/emrahozcelik/servora-med/actions/runs/47903818130) (`push: main`, **9/9** `success`; earlier `workflow_dispatch` [47902729290](https://github.com/emrahozcelik/servora-med/actions/runs/47902729290) 8/8) · [ui-009-p01-f31-evidence-b5c41ab](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f31-evidence-b5c41ab) · ZIP SHA-256 `2fd8648c3348e02d3a4db3634ce78616931d3b564ee7e14b05fae2bf689e1f3f` | Merged & accepted |
| `R22.1 / F25` | Delivery item actual-time helper (`DeliveryItemActualTimeForm` Option A) & mobile focus scroll clearance | [#636](https://github.com/emrahozcelik/servora-med/pull/636) (`352078507d58d320435a766c3c5d0ecb4361ec7b` → `e57426a04328318111b424b63a69f29b0417980f`) | [Main CI 48020906170](https://github.com/emrahozcelik/servora-med/actions/runs/48020906170) (9/9) · [ui-009-p01-r22-1-evidence-3520785](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-r22-1-evidence-3520785) · ZIP SHA-256 `472b0f68543e0b686167fd55f5a9415ea84b77c1c2348d590402b7d1737f0735` | Merged & verified (open baseline P3-2) |
| `F36` (Final A) | Calendar `EventForm` mobile action order (`.calendar-form .form-actions`) | [#638](https://github.com/emrahozcelik/servora-med/pull/638) (`30819815f4ed18f4f7da0061110896f45dfc35b7` → `98e8a49b6ead1b2c8cb2a6f4419077eaa4f0cc43`) | [Main CI 48044231076](https://github.com/emrahozcelik/servora-med/actions/runs/48044231076) (9/9) · [ui-009-p01-f36-evidence-3081981](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f36-evidence-3081981) · ZIP SHA-256 `2711556600e1e20916c133c4870576646b65c6912133071d33514d6d39f2a482` | Merged & verified (open baseline P3-1) |
| `F08 / F10 / F44` + `F11 / F42 / R27 / F12 / F34` (Final B) | Responsive ≤720px action order (`ProductForm` create/edit, `UserCreateForm`, `StaffOffboardingWorkflow`), compact target `>=44px`, scroll clearance, `F11` & `F42` (`481–720px`) verification, plus shared-selector `R27/F12/F34` (`66/66` pairs: `50` `CAPTURED`, `16` `NOT_APPLICABLE_FOR_HARNESS`, `0` `BLOCKED`) | [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`4b82358c7cc01131d4983a9381cf4740c1e18c2c` → `085b993dc9fe3f332bead24b2ad274bd36974f72`) | [Main CI 48243017583](https://github.com/emrahozcelik/servora-med/actions/runs/48243017583) (9/9) · [ui-009-p01-final-b-evidence-4b82358](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-b-evidence-4b82358) · ZIP SHA-256 `3cd4f93b6a89f1dbd42e5253d1ea966a8a545dcb4913f8d3f16bd46f88731746` (`4408/4408` local files) | Merged & accepted (open baseline P3-2) |
| `F02 / R20` & `F03 / R21` (Final C) | `SaleCreate` visit & standalone `.form-actions` DOM order (`Vazgeç → Satış kaydını oluştur`) across `ADMIN` / `MANAGER` / `STAFF` | [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602b79bbcab8e5b9437779a9db3867b35b8d` → `4feb4614dfdecd9e49129085aa8dcf943b0c2137`) | [Main CI 48265784150](https://github.com/emrahozcelik/servora-med/actions/runs/48265784150) (9/9) · [ui-009-p01-final-c-evidence-265c602](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-c-evidence-265c602) · ZIP SHA-256 `90e1b024abf5923a456f28ee9e6d2144ce5482188546f93836ccf01e8408e40f` (`1848/1848` local files, `1380/1380` published raw files) | Merged & accepted |

## 2. Matrix reconciliation summary (99 route/role rows + 43 surface rows)

Reconciled directly from [matrix-routes.md](../evidence/ui-009-s3b-audit/matrix-routes.md) (144 total rows, **99** carrying `P-01`) and [matrix-surfaces.md](../evidence/ui-009-s3b-audit/matrix-surfaces.md) (45 total rows, **43** carrying `P-01`; `F17` Login and `F18` Operator login carry `P-02` only and are `NOT_APPLICABLE` to P-01):

| Scope | Breakdown | Total |
| --- | --- | --- |
| **99 P-01 route/role rows** | `38` High `CAPTURED` + `19` Medium `CAPTURED` + `8` Low `CAPTURED` + `12` Low `PARTIAL` + `22` Low `NOT_RUN` (initial #637 baseline: `3` Low `CAPTURED` + `12` `PARTIAL` + `27` `NOT_RUN`; `5` moved `NOT_RUN → CAPTURED` in Final B: `R24-A`, `R44-A`, `R44-M`, `R45-A`, `R45-M`) | **99** |
| **43 P-01 surface rows** | `26` High `CAPTURED` + `4` Medium `CAPTURED` + `4` Low `CAPTURED` (`F08`, `F10`, `F11`, `F36`) + `2` High `NOT_APPLICABLE_FOR_HARNESS` (`F38`, `F39`) + `7` Low `NOT_RUN` (initial #637 baseline: `11` Low `NOT_RUN`; remaining after Final A & Final B: `12` `PARTIAL` + `29` `NOT_RUN` (`22` routes + `7` surfaces) = `41`) | **43** |

## 3. Role-based primary/secondary action policy (preserved unchanged)

No role-based action hierarchy or backend authorization rule was altered in any P-01 slice:

- **`PRODUCT_DELIVERY` (`R22.1` / `F25`) & lifecycle role-ownership (`policy.ts:156`, `job-workflow-presentation.ts:675-688,815-828`):** In `IN_PROGRESS` (and `NEW`, `ACCEPTED`, `REVISION_REQUESTED`), `expectedRoleForStatus(status)` is `STAFF`. `viewerOwnsPrimary()` returns `true` only when `user.role === 'STAFF' && job.assignedTo === user.id`, so the assigned `STAFF` viewer receives `Kontrole gönder` as `primary-button`. Because backend `policy.ts:156` also permits `['SUBMIT_FOR_APPROVAL', 'CANCEL']` for management roles, `ADMIN` / `MANAGER` viewers receive `Kontrole gönder` inside `secondaryTransitions` (`secondary-button`), rather than hiding it. Conversely, in `WAITING_APPROVAL`, `expectedRoleForStatus` is `MANAGEMENT`, so `ADMIN` / `MANAGER` own `primary-button` (`Onayla`) while `STAFF` sees `Kontrolden geri çek` as `secondary-button`. Per-item `Şimdi` (`secondary-button compact-button`) and `Gerçekleşen teslim zamanını kaydet` (`secondary-button`) remain secondary across all roles.
- **Workflow & review panels (`R22.*`, `R14`, `R34`):** `STAFF` sees one primary submission/start action where applicable, secondary transitions, and a separate destructive cancel beneath the divider; `ADMIN` / `MANAGER` see review approval (`primary-button`), secondary revision/reopen transitions, and destructive cancel separated beneath `.review-buttons-separator`.
- **Shared dialogs & drawers (`F33`, `F37`, `F40`, `F43`, `F45`):** Destructive confirmations (`ConfirmationAction`, `ReasonDialog`) preserve `destructive-button` styling and initial focus on Cancel; staff request/past-start drawers preserve non-primary alternatives and validation gates.
- **CRM, Products, People & Settings:** Populated list/detail headers retain a single primary create action, with secondary navigation/duplicate-review links distinct.

## 4. Tracked non-blocking follow-ups (owners & tracking status)

| ID | Finding | Owner | Target / Tracking | Status |
| --- | --- | --- | --- | --- |
| `P3-1` | **`F40` (#622) & `F36` (`3081981`) mobile drawer focus outline:** In `F40-A-r14-open-390x844`, the lower button ends at ~`843.8` CSS px, clipping the bottom edge of the focus outline; in `F36`, the mobile drawer bottom edge also partially clips the focus outline (baseline-present, action remains accessible). | UI / P-02 | `UI-009 / P-02` (`ResponsiveFormDrawer` padding & focus-visibility check) | Open, non-blocking (HOLD for P-02) |
| `P3-2` | **`R22.1` (#636) & `F44` (`4b82358`) baseline `< 44` CSS px compact-button height:** `R22.1` staff desktop `Kontrole gönder` (`43.59375 CSS px`, identical on `064f03c` baseline) and `F44` (`StaffOffboardingWorkflow.tsx:559`) success-screen `Tamam` (`.primary-button.compact-button`, `< 44` CSS px across 5 normal-text scenarios, identical on `98e8a49` baseline). Role-based primary/secondary policy unchanged. | UI / P-01 follow-up | Tracked in P-01 closeout review (evaluate target height without altering role hierarchy) | Open, non-blocking |
| `F42-IW` | **`F42` intermediate width `481–720px`:** `sale-delivery-attempt.css` covers `@media (max-width: 720px), (max-width: 30rem)`; verified in Final B (`480/481` `column`, `720/721` `column → row`, `ADMIN` & `MANAGER`, `+ 200%`). | UI / P-01 Final B | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`) | **Resolved (Final B)** |
| `NAV-200` | **Mobile bottom navigation at `%200` text scale:** `.mobile-bottom-nav` wraps Turkish labels (`Bakı/ş`, `Takv/im`, `Men/ü`) at `text200-390×844`. | Shell / P-14 | Out of P-01 action-group scope (**P-14 / shell nav protected**) | Open, tracked outside P-01 |
| `SHELL-44` | **Desktop shell `Yeni iş` button height (`43.59 CSS px`):** Observed in `R27/F34` regression captures (`1440×960`) identically on `98e8a49` baseline and `77a730b` after-state. | Shell / P-14 | Out of P-01 action-group scope (**P-14 / shell nav protected**; no P-01 action) | Open, tracked outside P-01 |
| `C2-P3-1` | **`F13` (`ContactDetailView`) & `F22` (`ContactCreateForm`) mobile bottom-nav overlap & keyboard focus impact (`16` v1 baseline scenarios; `8` `F13` shared in v2):** Across `320–720px` (`8` widths), action buttons overlap `.mobile-bottom-nav` and fail focus/hit-test checks identically on baseline and after-state (`F22` `8` scenarios observed in Final C2 v1 under non-zero initial scroll; deterministic `scrollTo(0,0)` in v2 centers `F22`, leaving the underlying bottom-scroll overlap in v1). | UI / Final D | Reclassify in **Final D** (no unrelated product fix in Final C2) | Open, tracked for Final D |
| `C2-P3-2` | **`F09` (`8` `320–720px` + `1` `C2-FS-F09-fs16-720x844`), `F13` (`8` `320–720px`), `F35` (`10`), and `F35-KAPAT` (`10`) baseline `< 44` CSS px (`43.59px`) compact targets:** `20` `F35`/`F35-KAPAT` + `9` `F09` (+ `8` `F13` already counted in `C2-P3-1`), identical on baseline and after-state. | UI / P-01 follow-up | Tracked in P-01 closeout review (evaluate compact-button height without altering hierarchy) | Open, non-blocking |
| `C2-P3-3` | **`F32` (`WeeklyReportDetail` `.weekly-editor-actions`) `%200` text scale & `32px` font-size sticky/topbar overlap (`3` baseline scenarios):** `C2-F32-open-text200-390x844`, `C2-F32-open-text200-720x844`, and `C2-FS-F32-fs32-800x844` fail keyboard focus / topbar clearance identically on baseline and after-state. | UI / P-01 follow-up | Tracked in P-01 closeout review | Open, non-blocking |
| `C2-P3-4` | **`R07` (`SettingsPages` `.profile-photo-actions`, `#643` PEOPLE-001) `%200` text scale nav overlap (`1` baseline scenario):** `C2-R07-open-text200-720x844` fails `hitTest`/`navOverlap`/`forwardTab`/`reverseTab` identically on `125831b` baseline and `c588849` after-state. **Reconciliation (`36` v1 vs `41` v2 + `0` delta):** `28` shared (`8` `F09` + `8` `F13` + `2` `F32` + `10` `F35`) + `8` v1-only (`F22`) = `36` v1; `28` shared + `13` v2-only (`10` `F35-KAPAT` + `1` `C2-FS-F09` + `1` `C2-FS-F32` + `1` `C2-R07`) = `41` v2 (union `49` scenarios; `39/39` delta `PASS`). | UI / Final D | Tracked in P-01 closeout review & Final D (`F13`/`F22`/`R07` nav overlap) | Open, non-blocking |

## 5. Missing Low, PARTIAL, and NOT_RUN inventory

### 5.1 `PARTIAL` Low route rows (12)

| ID | Route | Role | Priority | Missing states |
| --- | --- | --- | --- | --- |
| R02-A | `/calendar` | ADMIN | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, error@390, error@1440 +2 |
| R02-M | `/calendar` | MANAGER | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, error@390, error@1440 +2 |
| R02-S | `/calendar` | STAFF | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, error@390, error@1440 +2 |
| R23-A | `/users` | ADMIN | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T151454Z-9a403db-b7791950/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R36-A | `/customers` | ADMIN | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R36-M | `/customers` | MANAGER | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R36-S | `/customers` | STAFF | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R37-A | `/customers/duplicate-candidates` | ADMIN | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, error@390, error@1440 +4 |
| R37-M | `/customers/duplicate-candidates` | MANAGER | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, error@390, error@1440 +4 |
| R43-A | `/products` | ADMIN | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R43-M | `/products` | MANAGER | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |
| R43-S | `/products` | STAFF | Low | [2 captured](../evidence/ui-009-s3b-audit/runs/20261206T090033Z-8f7ca59-f510ec6f/cases.jsonl) · missing: empty@390, empty@1440, loading@390, loading@1440 +4 |

### 5.2 `NOT_RUN` Low route rows (22 remaining after Final B; initial #637 baseline: 27)

| ID | Route | Role | Priority |
| --- | --- | --- | --- |
| R01-A | `/overview` | ADMIN | Low |
| R01-M | `/overview` | MANAGER | Low |
| R01-S | `/overview` | STAFF | Low |
| R15-A | `/jobs/new-delivery` | ADMIN | Low |
| R15-M | `/jobs/new-delivery` | MANAGER | Low |
| R15-S | `/jobs/new-delivery` | STAFF | Low |
| R16-A | `/jobs/new-task` | ADMIN | Low |
| R16-M | `/jobs/new-task` | MANAGER | Low |
| R16-S | `/jobs/new-task` | STAFF | Low |
| R17-A | `/jobs/new-meeting` | ADMIN | Low |
| R17-M | `/jobs/new-meeting` | MANAGER | Low |
| R17-S | `/jobs/new-meeting` | STAFF | Low |
| R18-A | `/jobs/new-weekly-report` | ADMIN | Low |
| R18-M | `/jobs/new-weekly-report` | MANAGER | Low |
| R18-S | `/jobs/new-weekly-report` | STAFF | Low |
| R19-A | `/jobs/new-follow-up` | ADMIN | Low |
| R19-M | `/jobs/new-follow-up` | MANAGER | Low |
| R40-A | `/customers/new` | ADMIN | Low |
| R40-M | `/customers/new` | MANAGER | Low |
| R40-S | `/customers/new` | STAFF | Low |
| R45-S | `/products/:productId` | STAFF | Low |
| R46-O | `/operator/modules` | OPERATOR | Low |

### 5.3 `NOT_RUN` Low surface rows (7 remaining after Final A & Final B; initial #637 baseline: 11)

| ID | Surface | Host route | Priority |
| --- | --- | --- | --- |
| F01 | SalesMeetingCreateScreen | /jobs/new-meeting (R17) | Low |
| F04 | DeliveryCreateView | /jobs/new-delivery (R15) | Low |
| F05 | GeneralTaskCreateScreen | /jobs/new-task (R16) | Low |
| F06 | WeeklyReportCreateScreen | /jobs/new-weekly-report (R18) | Low |
| F07 | FollowUpCreatePage | /jobs/new-follow-up (R19) | Low |
| F09 | CustomerCreateForm | /customers/new (R40); drawer from job create forms | Low |
| F16 | PasswordChangeScreen | state, no route (X05) | Low |

### 5.4 `NOT_APPLICABLE_FOR_HARNESS` High surface rows (2)

| ID | Surface | Host route | Priority |
| --- | --- | --- | --- |
| F38 | Change-request closure drawer | /jobs/:id (R22.*) | High |
| F39 | AssignmentTransferAction | /jobs/:id (R22.*); /jobs/interventions (R14) | High |

## 6. Approved pre-closure work sequence (pending execution & review)

Owner review of PR #637 established the following four-step pre-closure sequence (each implementation slice requires its own PR, clean commit-bound permanent before/after evidence, Hosted CI, and independent review; **P-01 remains HOLD**):

1. **Final A — `F36` (`CalendarPage.tsx:512`) — Merged & verified (`#638` → `98e8a49`, Main CI `48044231076` 9/9):** Fixed `.calendar-form .form-actions` mobile `column` ordering, preserved normal save, pending, `409` conflict, and ambiguous retry (`Özgün isteği tekrar dene`) behavior, and recorded baseline `P3-1` under P-02 `ResponsiveFormDrawer`.
2. **Final B — Responsive thresholds — Merged & accepted (`#642` → `085b993`, Main CI `48243017583` 9/9):** Fixed `641–720px` `column-reverse` inheritance for `F08` (`ProductForm` create+edit, `ADMIN`/`MANAGER`), `F10` (`UserCreateForm`), and `F44` (`StaffOffboardingWorkflow`, preserving destructive confirmation and 3-request `clientActionId` retry identity across `SUCCESS`/`UNCERTAIN`), verified `F11` and `F42` (`480/481` `column`, `720/721` `column → row`), and verified shared `.people-form` selector impact on `R27/F12/F34` (`66/66` pairs, `43.59 → ≥44 CSS px` in `40` `ADMIN`/`MANAGER` cases).
3. **Final C — `SaleCreate` (`F02` / `R20`, `F03` / `R21`) — Merged & accepted (`#644` → `4feb461`, Main CI `48265784150` 9/9):** Aligned DOM, visual, and Tab order to `Vazgeç → Satış kaydını oluştur` in both visit and standalone modes (`265c602`), preserving pending gates and `18/18` `503` `clientActionId` retry identity checks (`120/120` targeted + `78/78` frozen S3-B).
4. **Final C2 (§6.1) — Global mobile `.form-actions` default `column`:** Next slice before Final D (re-inventory all consumers on `4feb461`, flip `@media (max-width: 720px) .form-actions` to `column`, remove only provably redundant overrides, preserve special horizontal groups, update `DESIGN.md` & CSS contract tests).
5. **Final D — Coverage reconciliation:** Identify missing P-01 action groups across the remaining `12` `PARTIAL` and `29` `NOT_RUN` rows (`22` routes + `7` surfaces; initial #637 baseline: `12` `PARTIAL` and `38` `NOT_RUN`), reuse existing evidence, perform targeted capture only for uncaptured applicable action groups (keeping `CAPTURED` distinct from `PASS`), and record source-verified evidence that `F38` / `F39` are superseded by `F40` in the current implementation.
6. **Post-closure archival rule:** Raw local evidence in `scratch/` and merged P-01 worktrees/branches remain **HOLD** until local evidence archiving is completed.

### 6.1 OWNER DECISION — mobile `.form-actions` default (`Option 1` selected; separate slice after Final C)

Source inventory on `main` `8f8ccf4` plus PR [#642](https://github.com/emrahozcelik/servora-med/pull/642): `web/src/styles.css` sets the global mobile rule `.form-actions { flex-direction: column-reverse; }` inside `@media (max-width: 720px)` and then restores `column` with scoped overrides for almost every consumer: `.task-form`, `.delivery-form`, `.customer-form`, `.record-form`, `.inline-record-form`, `.weekly-report-removal`, `.calendar-form`, `.product-form`, `.people-form`, `.offboarding-form` (styles.css), `.job-create-form` (`job-create.css`), `.meeting-result-form` (`meeting-details.css`) and `.sale-delivery-attempt-form` (`sale-delivery-attempt.css`). The `.weekly-editor-actions` group sets its own `row` layout.

All 26 `.form-actions` consumers in `web/src/**/*.tsx` were traced to their nearest form/section owner. **No multi-button group still depends on `column-reverse`.** The only groups that inherit it are the two single-button groups in `jobs/CustomerCompletenessAction.tsx` (`İlgili kişiyi ekle`, `Kapat`), where order has no effect. Static source trace only; rendered confirmation is **NOT_RUN**.

**Owner decision:** **Option 1 selected** (`runtime implementation scheduled as a separate slice after Final C closure — not started`):
- Make `column` the global mobile `.form-actions` default.
- Remove only scoped overrides proven redundant (including the older `@media (max-width: 40rem)` T4C `.product-form`/`.people-form` rule and `.offboarding-form .form-actions` stacking now covered at `720px`).
- Re-inventory all `26` consumers plus any newly added consumers.
- Preserve special horizontal action groups (e.g. `.weekly-editor-actions`).
- Verify before/after render equivalence, keyboard traversal, hit-test, `>=44px` targets, overflow, and breakpoint transitions.
- Update `DESIGN.md` and shared CSS contract tests.

## 7. Complete reconciliation — 99 P-01 route/role rows

| ID | Route | Screen | Role | Priority | S3-B Status | P-01 Verdict | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R01-A | `/overview` | OverviewPage | ADMIN | Low | NOT_RUN | NOT_APPLICABLE / PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; dashboard/operator shell actions outside form-footer remediations. |
| R01-M | `/overview` | OverviewPage | MANAGER | Low | NOT_RUN | NOT_APPLICABLE / PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; dashboard/operator shell actions outside form-footer remediations. |
| R01-S | `/overview` | OverviewPage | STAFF | Low | NOT_RUN | NOT_APPLICABLE / PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; dashboard/operator shell actions outside form-footer remediations. |
| R02-A | `/calendar` | CalendarPage | ADMIN | Low | PARTIAL | PROPOSAL (partial capture) | Populated state captured; empty/error states missing for Final D. Embedded `F36` (`EventForm`) remediated & verified via PR [#638](https://github.com/emrahozcelik/servora-med/pull/638) (`98e8a49`). |
| R02-M | `/calendar` | CalendarPage | MANAGER | Low | PARTIAL | PROPOSAL (partial capture) | Populated state captured; empty/error states missing for Final D. Embedded `F36` (`EventForm`) remediated & verified via PR [#638](https://github.com/emrahozcelik/servora-med/pull/638) (`98e8a49`). |
| R02-S | `/calendar` | CalendarPage | STAFF | Low | PARTIAL | PROPOSAL (partial capture) | Populated state captured; empty/error states missing for Final D. Embedded `F36` (`EventForm`) remediated & verified via PR [#638](https://github.com/emrahozcelik/servora-med/pull/638) (`98e8a49`). |
| R03-A | `/messages` | MessagingPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R03-M | `/messages` | MessagingPage | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R03-S | `/messages` | MessagingPage | STAFF | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R07-A | `/settings/profile` | ProfileSettingsPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R07-M | `/settings/profile` | ProfileSettingsPage | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R07-S | `/settings/profile` | ProfileSettingsPage | STAFF | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R08-A | `/settings/security` | SecuritySettingsPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R08-M | `/settings/security` | SecuritySettingsPage | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R08-S | `/settings/security` | SecuritySettingsPage | STAFF | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R09-A | `/settings/notifications` | NotificationSettingsPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R09-M | `/settings/notifications` | NotificationSettingsPage | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R09-S | `/settings/notifications` | NotificationSettingsPage | STAFF | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R10-A | `/settings/application` | ApplicationSettingsPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R10-M | `/settings/application` | ApplicationSettingsPage | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R10-S | `/settings/application` | ApplicationSettingsPage | STAFF | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R11-A | `/settings/data-management` | DataManagementPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R12-A | `/settings/data-management/backup-recovery` | BackupRecoveryPage | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R13-A | `/jobs` | JobWorkspace | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R13-M | `/jobs` | JobWorkspace | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R13-S | `/jobs` | JobWorkspace | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R14-A | `/jobs/interventions` | InterventionCenterPage | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R14-M | `/jobs/interventions` | InterventionCenterPage | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R15-A | `/jobs/new-delivery` | DeliveryCreateView | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R15-M | `/jobs/new-delivery` | DeliveryCreateView | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R15-S | `/jobs/new-delivery` | DeliveryCreateView | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R16-A | `/jobs/new-task` | GeneralTaskCreateScreen | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R16-M | `/jobs/new-task` | GeneralTaskCreateScreen | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R16-S | `/jobs/new-task` | GeneralTaskCreateScreen | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R17-A | `/jobs/new-meeting` | SalesMeetingCreateScreen | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R17-M | `/jobs/new-meeting` | SalesMeetingCreateScreen | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R17-S | `/jobs/new-meeting` | SalesMeetingCreateScreen | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R18-A | `/jobs/new-weekly-report` | WeeklyReportCreateScreen | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R18-M | `/jobs/new-weekly-report` | WeeklyReportCreateScreen | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R18-S | `/jobs/new-weekly-report` | WeeklyReportCreateScreen | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R19-A | `/jobs/new-follow-up` | FollowUpCreatePage | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R19-M | `/jobs/new-follow-up` | FollowUpCreatePage | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R20-A | `/jobs/:jobCardId/new-sale` | SaleCreateScreen (mode visit) | ADMIN | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R20-M | `/jobs/:jobCardId/new-sale` | SaleCreateScreen (mode visit) | MANAGER | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R20-S | `/jobs/:jobCardId/new-sale` | SaleCreateScreen (mode visit) | STAFF | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R21-A | `/jobs/new-sale` | SaleCreateScreen (standalone mode) | ADMIN | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R21-M | `/jobs/new-sale` | SaleCreateScreen (standalone mode) | MANAGER | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R21-S | `/jobs/new-sale` | SaleCreateScreen (standalone mode) | STAFF | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `Vazgeç → Satış kaydını oluştur` DOM=visual=Tab order, `>=44px`, `18/18` retry identity preserved. |
| R22.1-A | `/jobs/:jobCardId` | JobDetailScreen [PRODUCT_DELIVERY] | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.1-M | `/jobs/:jobCardId` | JobDetailScreen [PRODUCT_DELIVERY] | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.1-S | `/jobs/:jobCardId` | JobDetailScreen [PRODUCT_DELIVERY] | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.2-A | `/jobs/:jobCardId` | JobDetailScreen [GENERAL_TASK] | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.2-M | `/jobs/:jobCardId` | JobDetailScreen [GENERAL_TASK] | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.2-S | `/jobs/:jobCardId` | JobDetailScreen [GENERAL_TASK] | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.3-A | `/jobs/:jobCardId` | JobDetailScreen [SALES_MEETING] | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.3-M | `/jobs/:jobCardId` | JobDetailScreen [SALES_MEETING] | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.3-S | `/jobs/:jobCardId` | JobDetailScreen [SALES_MEETING] | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.4-A | `/jobs/:jobCardId` | JobDetailScreen [SALE] | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.4-M | `/jobs/:jobCardId` | JobDetailScreen [SALE] | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.4-S | `/jobs/:jobCardId` | JobDetailScreen [SALE] | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.5-A | `/jobs/:jobCardId` | JobDetailScreen [WEEKLY_REPORT] | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.5-M | `/jobs/:jobCardId` | JobDetailScreen [WEEKLY_REPORT] | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R22.5-S | `/jobs/:jobCardId` | JobDetailScreen [WEEKLY_REPORT] | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R23-A | `/users` | UserListScreen | ADMIN | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R24-A | `/users/new` | UserCreateScreen | ADMIN | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F10-A` `38/38` cases across `320–1440px` + `200%`): ≤720px `column`, compact target `>=44px`, Tab/hit-test/overflow pass. |
| R25-A | `/users/:userId` | UserDetailScreen | ADMIN | Low | CAPTURED | PASS | Captured in S3-B/P-01 runs; `F11` & `F44` verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`). |
| R26-A | `/staff` | StaffProfilesScreen (directory) | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R26-M | `/staff` | StaffProfilesScreen (directory) | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R26-S | `/staff` | StaffProfilesScreen (own profile, detail variant) | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R27-A | `/staff/:staffUserId` | StaffProfilesScreen → StaffProfileEditRoute for MANAGER/ADMIN (StaffProfiles.tsx:291, 243); OwnStaffProfileView for STAFF (StaffProfiles.tsx:290, 86) | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; shared `.people-form` regression verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `Profili kaydet` & `Not ekle` `43.59 → ≥44 CSS px`, Tab/overflow unchanged. |
| R27-M | `/staff/:staffUserId` | StaffProfilesScreen → StaffProfileEditRoute for MANAGER/ADMIN (StaffProfiles.tsx:291, 243); OwnStaffProfileView for STAFF (StaffProfiles.tsx:290, 86) | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; shared `.people-form` regression verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `Profili kaydet` & `Not ekle` `43.59 → ≥44 CSS px`, Tab/overflow unchanged. |
| R27-S | `/staff/:staffUserId` | StaffProfilesScreen → StaffProfileEditRoute for MANAGER/ADMIN (StaffProfiles.tsx:291, 243); OwnStaffProfileView for STAFF (StaffProfiles.tsx:290, 86) | STAFF (own id) | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R34-A | `/reports/approvals` | ApprovalReport | ADMIN | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R34-M | `/reports/approvals` | ApprovalReport | MANAGER | Medium | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R36-A | `/customers` | CustomerListScreen | ADMIN | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R36-M | `/customers` | CustomerListScreen | MANAGER | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R36-S | `/customers` | CustomerListScreen | STAFF | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R37-A | `/customers/duplicate-candidates` | DuplicateCustomersScreen | ADMIN | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R37-M | `/customers/duplicate-candidates` | DuplicateCustomersScreen | MANAGER | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R39-A | `/customers/duplicate-review-pairs/:aId/:bId` | DuplicateComparisonScreen | ADMIN | Low | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R39-M | `/customers/duplicate-review-pairs/:aId/:bId` | DuplicateComparisonScreen | MANAGER | Low | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R40-A | `/customers/new` | CustomerCreateScreen | ADMIN | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R40-M | `/customers/new` | CustomerCreateScreen | MANAGER | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R40-S | `/customers/new` | CustomerCreateScreen | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R41-A | `/customers/:customerId` | CustomerDetailScreen | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R41-M | `/customers/:customerId` | CustomerDetailScreen | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R41-S | `/customers/:customerId` | CustomerDetailScreen | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R42-A | `/customers/:customerId/contacts/:contactId` | ContactDetailScreen | ADMIN | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R42-M | `/customers/:customerId/contacts/:contactId` | ContactDetailScreen | MANAGER | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R42-S | `/customers/:customerId/contacts/:contactId` | ContactDetailScreen | STAFF | High | CAPTURED | PASS | Captured in S3-B/P-01 runs; action grouping, primary/secondary hierarchy, and Tab/visual parity verified in sampled states. |
| R43-A | `/products` | ProductListScreen | ADMIN | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R43-M | `/products` | ProductListScreen | MANAGER | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R43-S | `/products` | ProductListScreen | STAFF | Low | PARTIAL | PASS (sampled states) / PROPOSAL (missing states) | Populated state captured (single primary CTA in header / list actions); empty/loading/error/filter-active states remain uncaptured. |
| R44-A | `/products/new` | ProductCreateScreen | ADMIN | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F08C-A` `38/38` cases across `320–1440px` + `200%`): ≤720px `column`, compact target `>=44px`, Tab/hit-test/overflow pass. |
| R44-M | `/products/new` | ProductCreateScreen | MANAGER | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F08C-M` `28/28` cases across `320–1440px` + `200%`): ≤720px `column`, compact target `>=44px`, Tab/hit-test/overflow pass. |
| R45-A | `/products/:productId` | ProductDetailScreen | ADMIN | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F08E-A` `38/38` cases across `320–1440px` + `200%`): ≤720px `column`, compact target `>=44px`, Tab/hit-test/overflow pass. |
| R45-M | `/products/:productId` | ProductDetailScreen | MANAGER | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F08E-M` `28/28` cases across `320–1440px` + `200%`): ≤720px `column`, compact target `>=44px`, Tab/hit-test/overflow pass. |
| R45-S | `/products/:productId` | ProductDetailScreen | STAFF | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; host form surface audited by source inspection in Surface Table. |
| R46-O | `/operator/modules` | OperatorModulesPage | OPERATOR | Low | NOT_RUN | NOT_APPLICABLE / PROPOSAL (NOT_RUN) | Low-priority route not captured in S3-B; dashboard/operator shell actions outside form-footer remediations. |

## 8. Complete reconciliation — 43 P-01 surface rows

| ID | Surface | Host route | Priority | S3-B Status | P-01 Verdict | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| F01 | SalesMeetingCreateScreen | /jobs/new-meeting (R17) | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F02 | VisitSaleCreateScreen | /jobs/:id/new-sale (R20) | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `SaleCreate.tsx:144-145` aligned to `Vazgeç → Satış kaydını oluştur` (DOM=visual=Tab, `120/120` targeted + `78/78` S3-B). |
| F03 | StandaloneSaleCreateScreen | /jobs/new-sale (R21) | High | CAPTURED | PASS | Remediated & verified via PR [#644](https://github.com/emrahozcelik/servora-med/pull/644) (`265c602` → `4feb461`): `SaleCreate.tsx:268-272` aligned to `Vazgeç → Satış kaydını oluştur` (DOM=visual=Tab, `120/120` targeted + `78/78` S3-B). |
| F04 | DeliveryCreateView | /jobs/new-delivery (R15) | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F05 | GeneralTaskCreateScreen | /jobs/new-task (R16) | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F06 | WeeklyReportCreateScreen | /jobs/new-weekly-report (R18) | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F07 | FollowUpCreatePage | /jobs/new-follow-up (R19) | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F08 | ProductForm (create + edit) | /products/new (R44), /products/:id (R45) | Low | CAPTURED | PASS | Remediated & verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `.product-form .form-actions { flex-direction: column }` at `max-width: 720px`, compact target `>=44px`, scroll clearance (`132/132` `F08C`/`F08E` `ADMIN` & `MANAGER` cases). |
| F09 | CustomerCreateForm | /customers/new (R40); drawer from job create forms | Low | NOT_RUN | PROPOSAL (NOT_RUN) | Low / NOT_RUN: uncaptured in S3-B; source uses `.task-form`/`.delivery-form`/`.customer-form`/`.record-form` `column` override at `max-width: 720px`. |
| F10 | UserCreateForm | /users/new (R24) | Low | CAPTURED | PASS | Remediated & verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `.people-form .form-actions { flex-direction: column }` at `max-width: 720px`, compact target `>=44px`, scroll clearance (`38/38` `F10-A` cases). |
| F11 | UserDetailView (3 forms) | /users/:id (R25) | Low | CAPTURED | PASS | Verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `F11B-A` `20/20` cases across `320–1440px` + `200%`): untouched markup, `.people-form` CSS verified. |
| F12 | StaffProfileEditView | /staff/:id (R27) | High | CAPTURED | PASS | Captured in S3-B runs; shared `.people-form` regression verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `Profili kaydet` `43.59 → ≥44 CSS px` in `ADMIN`/`MANAGER` cases; Tab/overflow unchanged. |
| F13 | ContactDetailView | /customers/:id/contacts/:id (R42) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F14 | Security settings password form | /settings/security (R08) | Medium | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F15 | Backup policy form | /settings/data-management/backup-recovery (R12) | Medium | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F16 | PasswordChangeScreen | state, no route (X05) | Low | NOT_RUN | NOT_APPLICABLE / PROPOSAL (NOT_RUN) | Low / NOT_RUN: single full-width primary submit button (`PasswordChangeScreen`); no multi-button cancel/submit ordering conflict. |
| F19 | Messaging create-conversation panel | /messages (R03) | Medium | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F20 | CustomerEnrichmentForm | /customers/:id (R41); job detail completeness | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F21 | CustomerEditForm | /customers/:id (R41) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F22 | ContactCreateForm | /customers/:id (R41) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F23 | "Şimdi yedekle" action | /settings/…/backup-recovery (R12) | Medium | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F24 | Planlanan zamanı düzenle | /jobs/:id (R22.*) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F25 | DeliveryActualTimeForm | /jobs/:id PRODUCT_DELIVERY (R22.1) | High | CAPTURED | PASS (baseline P3-2) | Remediated & verified via PR #636 (`3520785` / `e57426a`): `Şimdi` (`secondary-button compact-button`) beside `WheelDateTimeField`, mobile focus clearance. Baseline P3-2: staff desktop `Kontrole gönder` `43.59375px`. |
| F26 | SalesMeetingEditForm | /jobs/:id SALES_MEETING (R22.3) | High | CAPTURED | PASS | Remediated & verified via PR #621 (`0d0769f`): `review-buttons--dom-order` aligns visual, DOM, and Tab order. |
| F27 | GeneralTaskEditForm | /jobs/:id GENERAL_TASK (R22.2) | High | CAPTURED | PASS | Remediated & verified via PR #621 (`0d0769f`): `review-buttons--dom-order` aligns visual, DOM, and Tab order. |
| F28 | DeliveryAssigneeEditForm | /jobs/:id PRODUCT_DELIVERY (R22.1) | High | CAPTURED | PASS | Remediated & verified via PR #621 (`0d0769f`): `review-buttons--dom-order` aligns visual, DOM, and Tab order. |
| F29 | Job notes add form | /jobs/:id (R22.*) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F30 | JobInvalidationAction | /jobs/:id terminal card (R22.*) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F31 | WeeklyReportRemovalAction | /jobs/:id WEEKLY_REPORT (R22.5) | High | CAPTURED | PASS | Remediated & verified via PR #635 (`064f03c`): `Vazgeç → Devam et` (`primary-button`), mobile `column` + nav focus clearance; separate red delete confirmation preserved. |
| F32 | WeeklyReportDetail draft / answer form | /jobs/:id WEEKLY_REPORT (R22.5) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F33 | DuplicateReviewPanel | /customers/duplicate-review-pairs/:a/:b (R39) | High | CAPTURED | PASS | Remediated & verified via PR #624 (`e554814`): shared `ConfirmationAction` & `ReasonDialog` align visual/DOM/Tab order and preserve destructive styling. |
| F34 | StaffConfidentialNotes form | /staff/:id (R27) | High | CAPTURED | PASS | Captured in S3-B runs; shared `.people-form` regression verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`): `Not ekle` `43.59 → ≥44 CSS px` in `ADMIN`/`MANAGER` cases; Tab/overflow unchanged. |
| F35 | CustomerCompletenessAction "Yeni ilgili kişi ekle" | /jobs/:id (R22.*) | High | CAPTURED | PASS | Captured in S3-B runs; single primary / secondary hierarchy and visual=DOM=Tab order verified in sampled states. |
| F36 | EventForm | /calendar (R02) | Low | CAPTURED (Final A) | PASS (open baseline P3-1) | Remediated & verified via PR [#638](https://github.com/emrahozcelik/servora-med/pull/638) (`3081981` → `98e8a49`): scoped `@media (max-width: 720px)` `.calendar-form .form-actions { flex-direction: column }`; 24/24 browser scenarios & 6/6 retry identity checks passed. |
| F37 | Change-request create drawer | /jobs/:id (R22.*) | High | CAPTURED | PASS | Remediated & verified via PR #630 (`1fb293a`): `review-buttons--dom-order` + F43 desktop `min-height: var(--control-height)`. |
| F38 | Change-request closure drawer | /jobs/:id (R22.*) | High | NOT_APPLICABLE_FOR_HARNESS | NOT_APPLICABLE | `NOT_APPLICABLE_FOR_HARNESS` (0 captured) in current S3-B fixture set; trigger conditions not active in static R14/R22 fixtures. |
| F39 | AssignmentTransferAction | /jobs/:id (R22.*); /jobs/interventions (R14) | High | NOT_APPLICABLE_FOR_HARNESS | NOT_APPLICABLE | `NOT_APPLICABLE_FOR_HARNESS` (0 captured) in current S3-B fixture set; trigger conditions not active in static R14/R22 fixtures. |
| F40 | Manager recovery drawer | /jobs/:id (R22.*); /jobs/interventions (R14) | High | CAPTURED | PASS (non-blocking P3-1) | Remediated & verified via PR #622 (`fd3cc82`): `review-buttons--dom-order`. Open P3-1: mobile bottom scroll-edge outline (`~843.8px`). |
| F41 | MeetingDetailsSection | /jobs/:id SALES_MEETING (R22.3) | High | CAPTURED | PASS | Remediated & verified via PR #634 (`01a626f`): scoped `@media (max-width: 720px)` `flex-direction: column`. F42 intermediate `481–720px` width tracked as verification follow-up. |
| F42 | SaleDeliveryAttemptDrawer | /jobs/:id SALE (R22.4) | High | CAPTURED | PASS | Remediated & verified via PR #634 (`01a626f`); intermediate widths & transitions (`480/481` `column`, `720/721` `column → row`, `ADMIN` & `MANAGER`, `+ 200%`) verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `46/46` cases). |
| F43 | PastStartAcknowledgementDrawer | /jobs/:id (R22.*) | High | CAPTURED | PASS | Remediated & verified via PR #630 (`1fb293a`): `review-buttons--dom-order` + F43 desktop `min-height: var(--control-height)`. |
| F44 | StaffOffboardingWorkflow | /users/:id (R25) | High | CAPTURED | PASS (open baseline P3-2) | Remediated & verified via PR [#642](https://github.com/emrahozcelik/servora-med/pull/642) (`085b993`, `49/49` `F44B-A` cases): `@media (max-width: 720px)` `.offboarding-form .form-actions { flex-direction: column }`, 10/10 3-request `clientActionId` retry identity (`6` `SUCCESS` + `4` `UNCERTAIN`), `13/13` Tab/Shift+Tab. Baseline P3-2: success-screen `Tamam` `< 44px` in 5 normal-text scenarios. |
| F45 | JobWorkflowDialog (dialog router) | /jobs/:id (R22.*) | High | CAPTURED | PASS | Remediated & verified via PR #624 (`e554814`): shared `ConfirmationAction` & `ReasonDialog` align visual/DOM/Tab order and preserve destructive styling. |
