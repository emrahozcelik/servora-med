# UI-009 packet 2 — P-01 Final D coverage reconciliation

- Date: 2026-12-09
- Status: **DRAFT FOR OWNER REVIEW — P-01 HOLD (NOT CLOSED)**. `P-02 HOLD` · `P-14 protected` · `Production HOLD`.
- Evidence baseline: `357905511ddf6701326dba731d2e01947555ec3a` (merge of PR [#646](https://github.com/emrahozcelik/servora-med/pull/646)).
- Original capture roots (local scratch, outside the repository): the capturing Antigravity session's scratch directory, `~/.gemini/antigravity/brain/1b94855e-6942-4921-be44-5c0b32421aec/scratch/p01-final-d-evidence/{s3b-f20-f21,targeted,targeted-f07}` (with `capture-final-d.mjs`). `FD/…` IDs below are relative to that original root.
- Historical local archive in the main checkout: `web/.ui-evidence/ui-009-p01-final-d-3579055.zip`, SHA-256 `c08ae317b705a7999e3f1bd6cad53c312cc8cd92633c9cb1783a7b41ce4b9b5a` (`17` MB). It holds the raw tree (`276` manifest-listed files, `3` manifests, `capture-final-d.mjs`), `SHA256SUMS-raw.txt` (`280` lines) and `ARCHIVE-MANIFEST.json` (capture commit `3579055`, reviewed main `56f2896`, frozen harness/fixture hashes, capture-script hash, documentation commits `d135b2c`/`d5a5729`). Local ZIP CRC and `280/280` manifest hashes verified.
- Published evidence: [Final D Release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-d-evidence-3579055), asset `p01-final-d-raw.zip`. GitHub asset digest matches SHA-256 `c08ae317b705a7999e3f1bd6cad53c312cc8cd92633c9cb1783a7b41ce4b9b5a`.
- Governing contracts: [P-01 packet](2026-12-06-ui-009-p01-packet.md), [DESIGN.md P-01](../../DESIGN.md#p-01--action-groups-and-command-placement), [UI-007](../../DECISIONS.md#ui-007-screen-principles-screen-types-and-decision-form-surface), [UI-003](../ui/visual-review-workflow.md), [P-01 closeout review (#637)](2026-12-08-ui-009-p01-closeout-review.md).

> **Scope guard:** This document is D1–D3 reporting plus D4 inventory. It changes no product code, publishes no Release, opens no PR and marks nothing `CLOSED`.

## 0. Evidence base and independent verification

| Root | Cases | Disposition | Files |
| --- | --- | --- | --- |
| `s3b-f20-f21` | 45 | `40` `CAPTURED`, `5` `NOT_APPLICABLE_FOR_HARNESS` | `120` |
| `targeted` | 36 | `30` `CAPTURED`, `6` `BLOCKED` (superseded F07 attempt) | `126` |
| `targeted-f07` | 6 | `6` `BLOCKED` | `30` |
| **Total** | **87** | **`70` usable `CAPTURED`** | **`276`** |

- SHA-256 recomputed for all `276` files: `0` mismatch, `0` missing.
- Every run records `gitDirty: false`, `gitHead 3579055`, `harnessSha256` `audit 64fe28df…`, `fixtures 0ce91ecd…`.
- `web/scripts/ui-009-s3b-audit.mjs` and `web/scripts/ui-009-s3b-fixtures.mjs` are byte-identical to `3579055` (S3-B harness/fixture immutability preserved).
- Toolchain: Node `22.23.3`, Playwright `1.55.1`, Chromium `140.0.7339.186`.

**Main has advanced since capture.** `origin/main` is now `56f2896` (after PR #596 platform DB role ACL, #647 and #648 docs). `git diff --stat 3579055 56f2896 -- web DESIGN.md` is **empty**: no `web/` and no `DESIGN.md` change. The Final D captures therefore remain bound to the current product UI source tree, but the manifests stay attributed to `3579055` and must not be re-labelled.

## 1. D1 — Coverage reconciliation

### 1.1 Rows that moved out of `NOT_RUN`

| Row | Surface | Role | Evidence ID | States × viewports | Verdict |
| --- | --- | --- | --- | --- | --- |
| `R17-S` | `F01` `SalesMeetingCreate` | STAFF | `FD/targeted/D-F01-*` (`6`) | `open` + `open-text200` × `320/390/720/1440` | **PASS** |
| `R16-S` | `F05` `GeneralTaskCreate` | STAFF | `FD/targeted/D-F05-*` (`6`) | `open` + `open-text200` × `320/390/720/1440` | **PASS** (order, target size, keyboard path); `720×844` programmatic-scroll hit-test note in `FD-1` |
| `R18-M` | `F06` `WeeklyReportCreate` | MANAGER | `FD/targeted/D-F06-*` (`6`) | `open` + `open-text200` × `320/390/720/1440` | **PASS** |
| `R41-S` (re-verify) | `F20` `CustomerEnrichmentForm` | STAFF | `FD/s3b-f20-f21/F20-S-*` (`12` captured) + `FD/targeted/D-F20-*` (`6`) | `open/pending/rejected/server-error/validation-error/dismissed` + `open-text200` | **PASS** |
| `R41-A`/`R41-M` (re-verify) | `F21` `CustomerEditForm` | ADMIN/MANAGER | `FD/s3b-f20-f21/F21-A-*`, `F21-M-*` (`14` each) + `FD/targeted/D-F21-*` (`6`) | as above | **PASS on order/hit/overflow — see `FD-2` on target height** |
| `R19-M` | `F07` `FollowUpCreatePage` | MANAGER | `FD/targeted-f07/D-F07-*` (`6`) | `open` + `open-text200` | **BLOCKED (harness)** |

`F20-A`, `F20-M` and `F21-S` return `surface-not-shown`: `CustomerEnrichmentForm` is STAFF-only and `CustomerEditForm` is gated by `canManage` (`CustomerDetail.tsx:206,218`). These are role-gated `NOT_APPLICABLE`, not harness gaps.

### 1.2 `CAPTURED` is not `PASS` — measured verdicts

Every targeted `CAPTURED` case carries `visualMatchesDom`, `tabMatchesDom`, `allTargets44Pass`, `allHitTestsPass`, `anyNavOverlap`, `anyTopBarOverlap`, `docOverflow`/`surfaceOverflow` and five-point hit-test data. The S3-B probes carry action-group order, overflow, text-growth and (for four cases) keyboard data, but no button height or hit-test.

- `30/30` targeted cases: `visualMatchesDom = true`, `tabMatchesDom = true`, `docOverflow = 0`, `surfaceOverflow = 0`.
- `40/40` S3-B cases: action-group `differs = false`, no document overflow, no sub-`44`px text-growth target.
- `27/30` targeted cases: all targets `>= 44` CSS px. `3` fail on the primary only (`43.59` px, §`FD-2`).
- `29/30` targeted cases: all hit-tests pass. `1` fails: `FD/targeted/D-F05-open-720x844` (`hitTest`, `navOverlap`) — on the programmatic-scroll probe only; its forward and reverse Tab probes pass (§`FD-1`).
- `30/30` targeted cases: forward and reverse Tab probes pass (focus visible, no nav/top-bar overlap, hit-test pass).
- `0` cases fail top-bar overlap.

`F20`/`F21` S3-B probes carry order, overflow and text-growth data but **no** button-height or hit-test measurement. Their `CAPTURED` status therefore does not assert target-size conformance; the targeted `D-F20`/`D-F21` runs supply that dimension.

### 1.3 Role coverage limit and why it is defensible

The targeted rows capture one representative role per surface (`F01`/`F05`/`F20` STAFF, `F06`/`F07` MANAGER, `F21` ADMIN). Source shows the footer composition and order are role-invariant in all five forms: the same `Vazgeç` + single `primary-button` pair is rendered unconditionally, and only the primary's `disabled` predicate varies (`staffUnavailable`, `referencesUnavailable`, `referenceLoadingWithoutPeriod`, `pending || ambiguous`).

Consequence: the **order** dimension transfers to the remaining roles; the **enabled/disabled** dimension does not. Disabled primaries are skipped by Tab, so those role variants stay `NOT_RUN` rather than being silently promoted.

### 1.4 What is still not covered, and why

| Rows | Reason | Evidence |
| --- | --- | --- |
| `R15-A/M/S`, `F04` | Applicable (`DeliveryCreate.tsx:345` `.delivery-form.job-create-form`, `:423` `.form-actions`); not captured in Final D | — |
| `R16-A/M`, `R17-A/M`, `R18-A/S` | Applicable; role variants of captured surfaces | §1.3 |
| `R19-A/S`, `F07` | **`BLOCKED`**: the harness rejects the run on `unexpectedRequests` `POST /api/job-cards/customer-schedule/evaluate` and `POST /api/job-cards/available-slots`. Adding them requires a fixture change, which is out of scope here | `FD/targeted-f07/manifest.json` |
| `R40-A/M/S`, `F09` | Applicable (`CustomerList.tsx:346` `.customer-form`, `:387` `.form-actions`, primary is `compact-button`); not captured | — |
| `R01-A/M/S` | **`NOT_APPLICABLE`** (source): `OverviewPage.tsx:130` renders a single `secondary-button` refresh; no action group | — |
| `R45-S` | **`NOT_APPLICABLE`** (source): `ProductDetail.tsx:116` `canManage = user.role !== 'STAFF'`; STAFF never renders `ProductForm`'s footer | — |
| `R46-O` | **`NOT_APPLICABLE`** (source): `OperatorModulesPage.tsx:191,208,219,241` are secondary-only; no primary/secondary pair | — |
| `F16` | **`NOT_APPLICABLE`** (source): `PasswordChange.tsx:66-67` stacks a primary submit and a secondary sign-out directly in the `<form>`; no `.form-actions`/`.review-buttons` group, so no ordering contract applies | — |

### 1.5 The 12 `PARTIAL` rows

`R02-A/M/S`, `R23-A`, `R36-A/M/S`, `R37-A/M`, `R43-A/M/S` are missing `empty` / `loading` / `error` / `filter-active` states.

Source check of every affected list shows the action group is **state-invariant**: the header keeps exactly one `page-create-action` primary (`ProductList.tsx:103`, `CustomerList.tsx:264`), and the empty/filter states add at most a *secondary* action (`ProductList.tsx:127`, `CustomerList.tsx:275`), while `DuplicateCustomers.tsx:59` adds none.

Disposition: **`PASS` for the P-01 action group in the captured populated state, with a recorded non-action-group state gap.** The missing states stay `PARTIAL` for UI-003 coverage purposes; they are not P-01 failures and are not promoted to `PASS`.

### 1.6 F38 / F39 — unreachable in the routed App (correction, 2026-12-09)

The first Final D draft said both surfaces are live with an open footer-order mismatch, and the first independent review confirmed it after checking only that `JobDetail.tsx` builds the render prop. **That was wrong.** Tracing the gates on `origin/main` `56f2896` shows that neither footer can mount in the routed App, which is what the frozen harness's `NOT_APPLICABLE_FOR_HARNESS` reasons (`ui-009-s3b-audit.mjs:953-977`) already record:

| Row | Only render path | Gate that closes it |
| --- | --- | --- |
| `F38` closure form (`ChangeRequests.tsx:652`, footer `:741`) | `JobDetail.tsx:4594` → `ChangeRequestSection` → `ManagementChangeRequestPanel` (`ChangeRequests.tsx:793`); the closure triggers need `canResolve` (`:329`, `:461`) | For management `ChangeRequestSection` mounts only when `hasManagementRecoveryAction` is false (`JobDetail.tsx:4593`), i.e. `changeRequest == null` or no `RESOLVE_CHANGE_REQUEST` (`:4383-4390`). Without `RESOLVE_CHANGE_REQUEST` there are no closure triggers; without a `changeRequest` the panel returns `null` (`ChangeRequests.tsx:409-410`). |
| `F39` transfer form (`AssignmentTransferForm.tsx:50`, footer `:349`) | `renderTransferAction` (`JobDetail.tsx:4407`) is passed either to `ChangeRequestSection` (`:4600`, only when `transferFromChangeRequest`) or to `AssignmentOfferSection` (`:4625`) | Through `ChangeRequestSection`: `transferFromChangeRequest` (`:4405-4406`) equals `hasOpenChangeRequest`, which unmounts that section for management. Through `AssignmentOfferSection`: the prop is only invoked in the `recovery` branch (`AssignmentOffer.tsx:483`, `:566`), which needs `hasManagementRecoveryOffer`, while `JobDetail.tsx:4616` mounts the section for management only when that is false. `canTransfer` requires a management user, so STAFF never gets the prop. |

Both decisions are owned on `/jobs/:id` by `ManagerRecoverySection` / `ManagerRecoveryDrawer` (`F40`): change-request closure (`resolveChangeRequest`, `ManagerRecoveryDrawer.tsx:56`) and reassign-with-new-time (`REASSIGN_AND_RESCHEDULE`, `:255`). No other file renders `ChangeRequestSection`, `ManagementChangeRequestPanel`, `AssignmentOfferSection` or `AssignmentTransferAction`.

Consequences:

- `F38`/`F39` stay `NOT_APPLICABLE` for P-01 in the routed App: no fixture can open them, because each needs two mutually exclusive conditions.
- The two footers still lack `review-buttons--dom-order` in source (`ChangeRequests.tsx:741`, `AssignmentTransferForm.tsx:349`), so the mismatch would reappear if a later change re-mounts either component. That is a latent code-hygiene item, not a user-facing P-01 failure.
- Target size was never part of the finding: both forms already set `min-height: var(--control-height)` (`styles.css:4131-4137`).

## 2. D2 — Baseline finding reclassification

The `49` recorded baseline scenarios (`36` v1 ∪ `41` v2) de-duplicate to three root causes. "Baseline" is not a severity.

| Group | Root cause | Scenarios | Real user impact | Proposed severity |
| --- | --- | --- | --- | --- |
| `G1` | Focused/action element scrolled under the fixed `.mobile-bottom-nav`; no `scroll-padding`/`scroll-margin` on that surface | `17` — `F13` `8`, `F22` `8`, `R07` `1` | Keyboard and small-screen users lose sight of the control they just focused; hit-test fails at the covered edge. Reproduced identically before/after | **P2** |
| `G2` | `compact-button` renders `43.59` px, `0.41` px under the internal `44` px target | `29` — `F09` `8` + `C2-FS-F09` `1`, `F35` `10`, `F35-KAPAT` `10` | No measurable interaction loss; AA `24` px is met. Internal AAA-style standard is missed by a sub-pixel margin | **P3** |
| `G3` | `F32` `.weekly-editor-actions` sticky bar collides with the sticky top bar under large text (`C2-P3-3`) | `3` — `C2-F32-open-text200-{390x844,720x844}`, `C2-FS-F32-fs32-800x844` | Large-text configurations only; the bar stays operable but overlaps the header | **P3** |

`G1` and `G3` share one mechanism (fixed/sticky shell chrome versus scrolled content) and one fix family. `G2` is a token/height issue, not a layout-order issue.

Counting notes (independent review):

- The `#637` record files the two `F32` `200%` scenarios with the `32` px one under `C2-P3-3` (sticky bar versus top bar), so they belong to `G3`, not `G1`. Totals stay `49` (`17` + `29` + `3`).
- The `8` `F13` scenarios also carry the `43.59` px compact target (`C2-P3-2`). They are counted once, in `G1`; fixing `G1` alone does not close their `G2` dimension.
- The `8` `F22` scenarios are v1-only: they appeared under a non-zero initial scroll and did not reproduce with the deterministic `scrollTo(0,0)` in v2 (`C2-P3-1`). Their `G1` membership needs a keyboard-path re-check before a fix is sized against them.

Newly observed in Final D and not part of the 49:

| ID | Finding | Evidence | Severity |
| --- | --- | --- | --- |
| `FD-1` | `F05` `GeneralTaskCreate` at `720×844`: after `scrollTo(0,0)` + `scrollIntoViewIfNeeded()`, `Vazgeç` (`docY 837.8`, height `47.75`) stops at the viewport's bottom edge under the fixed nav; all five hit points miss, `navOverlap = true`. The **forward and reverse Tab probes of the same case pass**: `Vazgeç` is focused, focus-visible, clear of the nav and hit-testable, and the primary below it scrolls clear. The other five `D-F05` cases pass. `.task-form.job-create-form` has no scroll clearance, unlike `.weekly-report-removal`, `.delivery-actual-time-form`, `.product-form` and `.people-form` (`styles.css:7164-7229`) | `FD/targeted/D-F05-open-720x844` | **P3 — needs secondary verification**; not a keyboard-focus defect, so not the `G1`/`F31`/`R22.1` P2 class |
| `FD-2` | `F21` `CustomerEditForm` primary `Bilgileri kaydet` measures `43.59` px at `320/390/720`; `Vazgeç` is `47.75`. At `200%` both are `>= 44` | `FD/targeted/D-F21-open-{320x800,390x844,720x844}` | **P3**, same family as `G2` |
| `FD-3` | ~~`F38` closure form footer order mismatch~~ — **withdrawn**: the footer cannot mount in the routed App (§1.6); latent source-only hygiene item | source `ChangeRequests.tsx:741` | **None for P-01** (latent) |
| `FD-4` | ~~`F39` assignment-transfer footer order mismatch~~ — **withdrawn**, same reason (§1.6) | source `AssignmentTransferForm.tsx:349` | **None for P-01** (latent) |

`FD-1` was first reported as a reproduction of the `F31`/`R22.1` P2 class. The independent review downgrades it: `F31` and `R22.1` failed on keyboard focus scrolling, while `FD-1` fails only on the programmatic edge-scroll probe and passes both Tab directions. A user who scrolls by touch can bring `Vazgeç` clear of the nav because the page scrolls far enough for the primary below it. It is also **not** a Final C2 regression: before `c588849`, `.task-form .form-actions` already restored `column` inside the `max-width: 720px` block (`styles.css`, "T4A repair"), so the `720×844` order is unchanged by the C2 flip; only the missing scroll clearance is involved.

## 3. D3 — Fix proposal (no implementation in this slice)

Findings are grouped so that one shared mechanism serves each group. No per-screen CSS is proposed.

**Option A — shared shell clearance (recommended for `G1` + `G3`; would also cover `FD-1`)**
Move the mobile scroll clearance from per-surface opt-ins to the authenticated mobile scroll container, keeping the existing `scroll-padding` values and the `200%` text case. Replaces five surface-specific blocks with one contract.
- Removes the class of defect instead of the six known instances.
- Touches `AppShell` scroll behaviour, which is `P-14` protected: needs explicit owner approval before any code.
- Requires re-running the existing `F31`, `R22.1`, `F08/F10/F44`, `F13/F22`, `R07` evidence sets.

**Option B — extend the existing opt-in pattern (narrowest)**
Add the same `scroll-padding-bottom` / `scroll-margin-bottom` pair to `.task-form.job-create-form`, `.delivery-form.job-create-form`, `.customer-form` and the two closure/transfer footers.
- Follows the established precedent exactly and stays inside `P-01`.
- Grows the opt-in list and leaves the root cause in place for the next surface.

**Option C — accept `G2` / `FD-2` as baseline**
Keep `43.59` px, or fix it once in the shared compact-button token (`--control-height` is already used at `styles.css:4133`).
- `29` + `3` scenarios close without layout risk.
- Contradicts the internal `44` px rule unless `DESIGN.md` records the exception explicitly.

**Option D — `FD-3` / `FD-4` (withdrawn as P-01 findings, §1.6)**
Either add `review-buttons--dom-order` to the two unreachable footers as a latent-consistency change backed by component tests only (no browser evidence is possible), or remove the unreachable render paths in a separate cleanup slice. Neither changes what a user sees today.

Recommended sequence, subject to owner decision: **B → C** (Option D is no longer a P-01 fix), with **A** scheduled as a separate shell review if the owner wants the class closed.

## 4. D4 — Remaining closeout items

1. `F04` (`DeliveryCreate`) and `F09` (`CustomerCreateForm`) still need targeted capture; `F09` also needs the `FD-2` height check on its `compact-button` primary.
2. `F07` needs a fixture decision (`customer-schedule/evaluate`, `available-slots`) before it can be captured; the harness/fixture files stay untouched until the owner rules.
3. `FD-3` / `FD-4`: no browser evidence is possible (§1.6); the owner decides between a latent class fix, a dead-path cleanup slice, or no change.
4. The `#637` closeout document's `F38`/`F39` `NOT_APPLICABLE` cells stand; its pre-Final-D coverage table is superseded only for the rows listed in its Final D delta note.
5. The P-01 packet (`2026-12-06-ui-009-p01-packet.md`) may add the §1.6 gate trace next to the harness-inapplicable note.
6. The original scratch evidence and merged P-01 worktrees were retained at review. The raw capture is preserved in the published Final D archive listed above.

## 5. Owner decisions required

| # | Decision | Default if silent |
| --- | --- | --- |
| `D-1` | Fix path for `G1` (+ `G3`; `FD-1` only if the secondary check confirms it): Option A or Option B | Stays open, `P-01` HOLD |
| `D-2` | `G2` / `FD-2`: Option C acceptance or shared-token fix | Stays P3, tracked |
| `D-3` | `FD-3` / `FD-4` (unreachable): latent class fix with component tests, dead-path cleanup slice, or no change | Recorded as latent, no P-01 impact |
| `D-4` | `F07` fixture scope | `F07` stays `BLOCKED` |
| `D-5` | Accept the §1.5 disposition for the `12` `PARTIAL` rows | They stay `PARTIAL`, not `PASS` |

## 6. What this document does not claim

- It does not close `P-01`; `P-01` remains `HOLD` pending owner acceptance.
- It does not assert that `70` captured cases equal `70` passes: `4` cases carry a recorded failure (`1` `FD-1` on the programmatic-scroll probe only, `3` `FD-2`).
- It does not claim browser verification for `FD-3` / `FD-4`; they are unreachable in the routed App (§1.6).
- It does not re-run the full regression suites; it re-uses the `#637` accepted evidence and adds only the Final D delta.
- It does not publish a Release, push a branch, or open a PR.

## 7. Independent review — 2026-12-09

Reviewed by a separate agent session against `origin/main` `56f2896` and the raw evidence root; no product code, harness or fixture was changed.

| Check | Result |
| --- | --- |
| SHA-256 of all manifest-listed files (`120` + `126` + `30`) | `276/276` match, `0` missing |
| Manifest run metadata | all three: `gitHead 3579055`, `gitDirty false`, Node `22.23.3`, Playwright `1.55.1`, Chromium `140.0.7339.186` |
| `ui-009-s3b-audit.mjs` / `ui-009-s3b-fixtures.mjs` | `64fe28df…` / `0ce91ecd…` at both `3579055` and `56f2896` |
| `git diff 3579055 56f2896 -- web DESIGN.md` | empty |
| Targeted failures recomputed from `*-d.json` | exactly `D-F05-open-720x844` (`Vazgeç` hit/nav, programmatic probe) and `D-F21-open-{320x800,390x844,720x844}` (`Bilgileri kaydet` `43.59375` px); all `30` pass both Tab directions |
| `F38` / `F39` source (`ChangeRequests.tsx:741`, `AssignmentTransferForm.tsx:349`, `JobDetail.tsx:4401-4415`) | first marked "confirmed: live"; **corrected**: the footers lack `review-buttons--dom-order`, but neither can mount in the routed App (§1.6) |
| Pre-C2 `.task-form .form-actions` | confirmed `column` in the `720px` block at `c588849^` ("T4A repair") |

Corrections applied in this review:

1. §1.6: removed the claim that the `F38`/`F39` primaries are `43.59` px; both forms already force `44` px.
2. `FD-1`: downgraded from P2 to P3 / needs secondary verification, because only the programmatic edge-scroll probe fails and both keyboard directions pass.
3. §2: moved the two `F32` `200%` scenarios from `G1` to `G3` to match `C2-P3-3`; recorded the `F13` double membership and the `F22` v1-only caveat.
4. §0: updated the main reference to `56f2896` and recorded the real evidence location.
5. §1.6, `FD-3`/`FD-4`, Option D and `D-3` (second correction, same day): withdrew the claim that `F38`/`F39` are live. The first review checked only that the render prop is built; the full gate trace shows both footers are unreachable, matching the frozen harness. `F40` owns both decisions on `/jobs/:id`.
