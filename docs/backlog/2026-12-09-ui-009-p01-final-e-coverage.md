# UI-009 / P-01 — Final E supplemental coverage (D4)

Original capture: 2026-12-09. **Current measured acceptance: §10 (2026-12-11).**
Capture status and acceptance verdict are recorded separately.
Answers owner decision D4 of 2026-12-09:

- complete the `F07` API fixture contract with a temporary supplemental loader,
  without changing the frozen harness or fixture files;
- complete `F04`, `F09` and the missing role variants;
- verify `F16` password change directly;
- evaluate the `12` `PARTIAL` rows state by state;
- check `R37`'s state-dependent actions separately.

Base: `main` `56f2896`. Node `v22.23.3`, Playwright `1.55.1`, Chromium
`140.0.7339.186`. Frozen harness SHA-256 unchanged (audit `64fe28df…`,
fixtures `0ce91ecd…`). All data synthetic.

Related: [Final D reconciliation](https://github.com/emrahozcelik/servora-med/blob/docs/ui-009-p01-closeout-review/docs/backlog/2026-12-09-ui-009-p01-final-d-reconciliation.md)
(§1.4, §1.5, §4; on the [#637](https://github.com/emrahozcelik/servora-med/pull/637) branch, not merged), [D2/D3 review](https://github.com/emrahozcelik/servora-med/blob/docs/ui-009-p01-d2-scroll-review/docs/backlog/2026-12-09-ui-009-p01-d2-d3-shared-fix-review.md)
([#650](https://github.com/emrahozcelik/servora-med/pull/650) branch, not merged). These two links point at PR branches and become relative links once the documents are on `main`; evidence [`p01-final-e`](../evidence/ui-009-s3b-audit/p01-final-e/).

## 1. Run and reproducibility

Loader: [`capture-final-e.mjs`](../evidence/ui-009-s3b-audit/p01-final-e/capture-final-e.mjs)
(`node:module` load-time marker replacement, like Final C2/D). It replaces three
harness markers: the case matrix, the fixture-user construction (adds
`mustChangePassword: true` for `F16`), and the per-case writer (adds
`<prefix>-e.json`). Per-case detail: [`cases.md`](../evidence/ui-009-s3b-audit/p01-final-e/cases.md).

| Run | Rows | Result |
| --- | --- | --- |
| Worker, canonical | `R02,R15,R16,R17,R18,R19,R23,R36,R37,R40,R43` | `197 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |
| Worker, `F16` | `F16` | `5 CAPTURED` |
| Worker, rerun | same rows | identical case/status set |
| **Lead, independent** | all of the above incl. `F16` | **`202 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED`**; `204/204` case statuses identical to the worker runs |

Every case: `pageErrors = 0`, `unexpectedRequests = 0`, `docOverflow = 0`.

The two `NOT_APPLICABLE_FOR_HARNESS` cases are `R02-S filter-active`
(`390`, `1440`): the personnel filter renders only for non-STAFF users
(`web/src/calendar/CalendarPage.tsx:860-869`).

### Run provenance (`gitDirty=true`)

Every manifest in this archive records `gitHead` `56f2896` and `gitDirty: true`.
The harness sets `gitDirty` from `git status --porcelain` over the whole
repository (`web/scripts/ui-009-s3b-audit.mjs:3966-3970`), not over `web/`. At
run time the only uncommitted paths were the new, untracked files under
`docs/` (this loader, `cases.md`, `measurements.json`). Product source
equivalence:

- this branch changes only `docs/` relative to `56f2896` (`git diff --name-only 56f2896 HEAD` lists no file outside `docs/`);
- `web/` is identical between `56f2896` and then-main `6657b93` (`git diff --name-only 56f2896 6657b93 -- web` is empty);
- a clean rerun is recorded in §8.1.

## 2. `F07` fixture contract (supplemental loader only)

`F07` (`/jobs/new-follow-up`, `R19`) was `BLOCKED` in Final D because the
harness rejected two unexpected requests. The loader now answers them per case,
shaped by the client parsers in `web/src/jobs/jobs-api.ts`:

| Endpoint | Stub |
| --- | --- |
| `POST /api/job-cards/customer-schedule/evaluate` | no conflicts, no recent visit, no suggested alternative |
| `POST /api/job-cards/available-slots` | `{ slots: [] }` (`AvailableSlotsResponse`, `jobs-api.ts:288`) |
| `GET /api/job-cards/<sales meeting>/follow-up-suggestion` | fixed `2026-11-12T10:00Z` `SALES_MEETING` suggestion for the fixture STAFF user |

The original loader kept the frozen fixtures intact and captured the empty slot
strip. The supplemental loader in §5.1 separately captures the populated strip
with three slots across two days and checks its controls.

`R19-S` (STAFF) is role-gated before the form mounts: the route renders
"Erişim yetkiniz yok" with a secondary "İşlere dön"
(`web/src/shell/route-access.ts:43-53`, `web/src/AppRouter.tsx:387`). It is
recorded as role-gated, not as a missing capture.

## 3. Form footers — `F04`, `F07`, `F09`, missing role variants, `F16`

`75` form cases at `320x800`, `390x844`, `720x844`, `1440x960` and `200%` text at
`390x844`. Lead aggregation of the `-e.json` probes:

| Check | Result |
| --- | --- |
| Visual order = DOM order | `75/75` |
| Forward Tab matches enabled DOM order | `75/75` |
| Reverse Shift+Tab matches | `75/75` |
| Every reached button `:focus-visible`, clear of nav/top bar, hit-test on all 5 points | `75/75` |
| Any button under the nav at the centered measurement position (`scrollIntoView({block:'center'})`, `capture-final-e.mjs:172-179`) | `0/75` |
| Buttons under `44` px | `9` cases, all one button: `R40` (`F09`) `Müşteriyi oluştur` `43.59` px at `320/390/720` for ADMIN, MANAGER and STAFF |

| Row | Surface | Roles | Footer (DOM order) | Notes |
| --- | --- | --- | --- | --- |
| `R15` | `F04` DeliveryCreate | A, M, S | `Vazgeç` → `Teslimat oluştur` | primary disabled at open in every role (required fields empty); Tab skips it, as designed |
| `R16` | `F05` GeneralTaskCreate | **A, M** (new) | `Vazgeç` → `Görevi oluştur` | primary enabled |
| `R17` | `F01` SalesMeetingCreate | **A, M** (new) | `Vazgeç` → `Görüşme / ziyareti planla` | primary enabled |
| `R18` | `F06` WeeklyReportCreate | **A, S** (new) | `Vazgeç` → `Rapor isteklerini oluştur` (A) / `Raporu oluştur` (S) | label is role-specific, primary enabled in both |
| `R19` | `F07` FollowUpCreate | A, M; S role-gated | `Vazgeç` → `Takip işini oluştur` | first capture of `F07` |
| `R40` | `F09` CustomerCreate | A, M, S | `Vazgeç` → `Müşteriyi oluştur` | primary is `compact-button`: `43.59` px below `1440`, `47.75` at `1440`, `80` at `200%` (D3 group A) |
| — | `F16` PasswordChange | ADMIN (`mustChangePassword`) | `Parolayı değiştir` → `Oturumu kapat` | no `.form-actions` group; full-width primary `47.75` px (`88` at `200%`) and a separate sign-out secondary; visual = DOM = Tab |

Disposition:

- `F04`, `F07`, `F09`, `R16-A/M`, `R17-A/M`, `R18-A/S`: move from `NOT_RUN` to
  **`CAPTURED`**. Order, forward/reverse Tab, focus-visible, hit-test and nav
  clearance were measured (`75/75` with §3's whole set) and raised no new
  finding. `F09`'s `43.59` px primary is the known `G2` family; its fix
  is the D3 decision (`#650`), not a new finding.
- `F16`: **`CAPTURED`, footer pattern not applicable** (no action group). The
  closeout's `NOT_APPLICABLE` reading for the P-01 footer pattern is confirmed by
  measurement, and its two controls meet the measured checks.
- These captures measure buttons where they sit when the form opens, plus the Tab path.
  They do not repeat the D2 initial-scroll matrix. The `G1` scroll class is
  measured in `#650`, including `F05` (`FD-1`).

## 4. The `12` `PARTIAL` rows — state by state

States: populated, empty, loading, error, filter-active (where the screen has a
filter), at `390x844` and `1440x960`. "Header" means the page header actions
inside `main`. Below `64rem` the registered page create actions (`Yeni müşteri`,
`Yeni ürün`, `Kişisel plan ekle`) live there; at and above `64rem` they move to
the top bar (`DESIGN.md` §shell create control), so they are absent from the
`1440` header by design. Other header actions stay at `1440`: `/users` keeps
`Kullanıcı oluştur` (not a registered page create action) and `/customers`
keeps `Olası mükerrerler`.

| Row | States captured | Action group per state | Observations |
| --- | --- | --- | --- |
| `R02-A/M/S` `/calendar` | all five (S: four; filter NA) | header `Kişisel plan ekle` (primary, `390` only); error panel `Tekrar dene` (secondary) | ADMIN/MANAGER: header primary **disabled** in loading and error; STAFF enabled. Recorded only; it is a state rule, not an order issue |
| `R23-A` `/users` | all five | header `Kullanıcı oluştur` (primary, `43.6` px, all widths); error `Tekrar dene` | header primary absent while loading; `43.6` px is D3 group C (`UserManagement.tsx:50`) |
| `R36-A/M/S` `/customers` | all five | header `Olası mükerrerler` (secondary, A/M) + `Yeni müşteri` (primary, `43.6` px, `390` only); error `Tekrar dene`; filter-active empty panel `Filtreleri temizle` | STAFF has no duplicates link (`canManage` and `duplicateCustomerComparison` capability, `CustomerList.tsx:264`); `Yeni müşteri` `43.6` px is D3 group C |
| `R37-A/M` `/customers/duplicate-candidates` | all five + next-page | header `İnceleme kayıtları`, `Yenile` (both secondary; `Yenile` disabled while loading); error `Tekrar dene` | see §5 |
| `R43-A/M/S` `/products` | all five | header `Yeni ürün` (primary, `44` px, A/M at `390` only); error `Tekrar dene`; filter-active `Aramayı temizle` | STAFF has no create action (catalog management role rule) |

Across the measured action groups (header, state panels, pagination) in every
state of every row: at most one primary per region, secondary actions at
`47.75` px, no visual/DOM order mismatch, no nav/top-bar overlap at the centered
measurement position, no hit-test miss. Among them the only sub-`44` px targets
are the page-header compact actions already listed in D3 group C (`R23`, `R36`).
`R37` row links were recorded by label, tag and class only; their size,
hit-test and overlap were not measured (§5).

Disposition: the `12` rows move from `PARTIAL` to **`CAPTURED` for all listed
states**. Whether that is a P-01 `PASS` is a review judgement for the closeout
owner, not something this capture can claim. Pagination controls were measured
for order, size, hit-test and overlap, but not with a Tab probe.

## 5. `R37` — state-dependent actions

| State | Header | Per candidate row | Pagination |
| --- | --- | --- | --- |
| populated | `İnceleme kayıtları`, `Yenile` (secondary) | 2 × link `Bu müşterinin adayları` + secondary `İki müşteriyi karşılaştır : <A> / <B>` | present, no controls |
| filter-active | same | same | present, no controls |
| next-page | same | same | **primary `Sonraki sayfa`** |
| empty | same | none (empty state panel, no action) | present, no controls |
| loading | `Yenile` disabled | none | — |
| error | same as populated | none; panel `Tekrar dene` (secondary) | — |

Source: `DuplicateCustomers.tsx:45` (header; `Yenile` becomes `İlk sayfayı yenile` on a later page) and `:72` (the compare link renders only when `comparisonStatus === 'READY'`, so rows without a ready comparison carry the two links only). The fixture rows were all `READY`; a non-ready row was not captured. No row carries a primary, a merge or a dismiss command; decisions happen on the
comparison screen (`DuplicateReviewPanel`, already lifted to `44` px in D3 group
B). The only state that adds a primary is next-page, where `Sonraki sayfa` is the
sole primary on the page. The next-page state comes from a fixture cursor, not
from clicking through to page 2.

## 5.1 Targeted delta — `F04` enabled submit, `F07` populated slots, `R37` keyboard (owner request 2026-12-09)

Loader [`capture-final-e-delta.mjs`](../evidence/ui-009-s3b-audit/p01-final-e/capture-final-e-delta.mjs)
(same frozen-harness marker pattern; `capture-final-e.mjs` unchanged), cases in
[`delta-cases.md`](../evidence/ui-009-s3b-audit/p01-final-e/delta-cases.md), values in
[`delta-measurements.json`](../evidence/ui-009-s3b-audit/p01-final-e/delta-measurements.json).
Rows `E-F04,E-F07,E-R37`: **`29 CAPTURED`, `0` NA, `0 BLOCKED`**. The worker ran it
twice and the lead once more; all three produced the same
`delta-measurements.json` (SHA-256 `e45968f9…72c93fb9`).

| Gap | Cases | What was measured | Observation |
| --- | --- | --- | --- |
| `F04` `/jobs/new-delivery`, primary **enabled** (customer and product chosen through the real UI, no submit) | `E-F04-A/M/S`, 5 viewports each (`15`) | footer order, forward/reverse Tab, `44` px, 5-point hit-test, nav/top overlap, flex direction | enabled primary in all `15`; checks measured, no new finding (min `47.75` px) |
| `F07` `/jobs/new-follow-up`, `available-slots` returning **3 slots** over 2 days | `E-F07-A/M`, 5 viewports each (`10`) | footer as above plus the `AvailableSlotsNotice` slot controls | `3` slot controls, each `>= 44` px. The two 390px-wide cases at 200% text report 122 CSS px of inner horizontal overflow in the designed scrollable slot strip and zero document overflow. |
| `R37` `/customers/duplicate-candidates`, page with one `READY` and one `OVER_BUDGET` candidate plus `nextCursor` | `E-R37-A/M` × `390x844`, `1440x960` (`4`) | every row link, the compare link, `Sonraki sayfa`: size, hit-test, nav/top overlap; Tab traversal from the page heading | `5` row controls (compare only on the `READY` row) and `1` pagination control; all `>= 44` px; Tab order matches DOM, focus visible; checks measured, no new finding |

This closes the §5 limit ("row links were recorded by label only") for the
measured states. It is still `CAPTURED`, not `PASS`.

## 6. Final E capture changes contributed to `#637`

| Item | Before | After Final E |
| --- | --- | --- |
| `F04` / `R15-A/M/S` | `NOT_RUN` | `CAPTURED` (disabled and enabled primary, §3, §5.1); checks measured, no new finding |
| `F07` / `R19-A/M` | `BLOCKED` (fixture) | `CAPTURED` (empty and populated slots, §3, §5.1); checks measured, no new finding; `R19-S` role-gated |
| `F09` / `R40-A/M/S` | `NOT_RUN` | `CAPTURED`; `G2` `43.59` px primary (D3) |
| `R16-A/M`, `R17-A/M`, `R18-A/S` | `NOT_RUN` | `CAPTURED`; checks measured, no new finding |
| `F16` | `NOT_RUN` / `NOT_APPLICABLE` | `CAPTURED`; footer pattern not applicable (measured) |
| `R02`, `R23`, `R36`, `R37`, `R43` (12 rows) | `PARTIAL` | `CAPTURED` for all states listed in §4 |

This document does not edit the `#637` closeout table. `#637` stays HOLD, and the
owner decides whether and when these cells are applied there.

## 7. Capture limits

- Capture dispositions remain tied to the historical runs. Section 10 records the verdict for each measured predicate.
- The footer and slot probes use native Tab and Shift+Tab to move focus, then center the expected control before reading geometry. R37 records forward focus arrival from the heading and measures its target geometry separately. See #650 for initial-scroll keyboard on the Option A surfaces.
- The evidence PR adds documentation and supplemental loaders. The frozen harness and fixture files retain their published source revisions.
- Final E was captured in Chromium using synthetic data. WebKit, real devices and assistive technology remain outside its measured scope.
- The original F07 baseline in §§2–3 used an empty slot list and a fixed follow-up suggestion. The 10 targeted F07 cases in §5.1 used three slots across two days and measured the slot controls as well as the footer.

## 8. Evidence archive

- Committed: loader, `cases.md` (`204` case rows), and
  [`measurements.json`](../evidence/ui-009-s3b-audit/p01-final-e/measurements.json)
  (lead aggregation behind §3 to §5).
- Raw: pre-release asset `p01-final-e-close-out.zip` of
  [`ui-009-p01-final-e-evidence-56f2896`](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-e-evidence-56f2896),
  SHA-256 `b4ce6aa88d6622501a5a08374619cad8aedc4d25f6e19d58c35c8f3a54462737`
  (`3453` files). It holds the original lead run and three worker runs
  (`2408` files, earlier local archive SHA-256 `87e59689…a3dcb7626`), the two
  worker delta runs, the lead delta run and the clean rerun of §8.1.
- Production: the worker fleet ran out of free quota mid-task. The loader was
  started by DeepSeek (WorkBuddy), and the run was finished on the paid
  DeepSeek SG route. The lead reran it independently with identical statuses.

### 8.1 Clean rerun

From this branch at `93a057b` (`gitDirty: false`), rows
`R02,R15,R16,R17,R18,R19,R23,R36,R37,R40,R43,F16`: `202 CAPTURED`, `2`
`NOT_APPLICABLE_FOR_HARNESS`, `0 BLOCKED`. All `204` case statuses and all `202`
per-case measurement files (`<prefix>-e.json`) are identical to the archived
lead run made with `gitDirty: true`.

## 9. Independent review — 2026-12-09

Read-only review (DeepSeek SG, run `20261209-215226-deepseek-wb-sg-5c9f`)
recounted §3 from `measurements.json` and the raw lead probes, checked every
§3–§5 cell, the seven source references, the `F07` stubs against the client
parsers, the four manifests and the archive hash. No P1; all counts and cells
confirmed. Four wording corrections applied in this commit:

| Severity | Finding | Correction |
| --- | --- | --- |
| P2 | §4 said the `1440` header is empty for those routes; `/users` and `/customers` keep header actions at `1440` | scoped to registered page create actions |
| P2 | "`CAPTURED`, no observation" could read as "not measured" though §3 measured `75/75` | "checks measured, no new finding" |
| P3 | §4 completeness claim covered `R37` row links, which were not size/hit-tested | scoped to measured groups; limit stated |
| P3 | "at rest" was the centered measurement position | wording corrected; limit added to §7 |

## 10. Measured acceptance proposed for owner review — 2026-12-11

The original **204** records remain **202 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED**. The original **29** targeted delta records remain **29 CAPTURED**, with the following judgments based on the recorded assertions. Historical Final E data remain in [the original archive](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-e-evidence-56f2896).

| Item and route/role | Historical capture → supplemental capture | Judgment for measured predicates | Coverage boundary |
| --- | --- | --- | --- |
| F04 / R15 A, M, S | Original footer opens with disabled primary. Delta enables it via customer and product selection in 15 cases. | **PASS in measured scope** for footer order, forward/reverse Tab, visible focus, target height, centered hit-test and clearance. Enabled primary min 47.75 CSS px. | Creating the delivery and after-submit states were outside the run. |
| F07 / R19 A, M | Final D fixture BLOCKED. Original Final E empty slots CAPTURED. Delta captures 3 slots across 2 days in 10 cases. | **PASS in measured scope** for footer and slot controls including forward/reverse Tab, order, height, centered hit-test and clearance. | STAFF remains role-gated. In the two 390px-wide 200% cases, 122 CSS px of inner overflow belongs to the designed horizontal slot strip. Document overflow is zero. |
| R37 A, M | Original list captures include populated, filter, next-page, empty, loading and error. Delta adds 4 mixed READY / OVER_BUDGET cases with a cursor. | **PASS in measured scope** for five row links/actions and one pagination action: centered sizing/hit-test/clearance, forward Tab from the heading, DOM order and visible focus. Compare link appears on the READY row only. | Reverse traversal of row links and activating pagination to fetch page 2 remain `NOT_RUN`. The four-case keyboard result applies to the mixed fixture. |
| F09 / R40 A, M, S | Original CAPTURED with 43.59 CSS px primary at 320/390/720. | **Minimum-height finding CLOSED** in the separate D3-G delta. The measured compact action meets 44 CSS px at normal text and 88 CSS px at 200%. | Final E remains the historical order, focus and hit-test record for its captured roles. The D3-G measurement does not extend to unsampled layouts or states. |
| R23-A / R36-A,M,S headers | Original CAPTURED by state, with compact header actions around 43.6 CSS px. | **Minimum-height finding CLOSED** by D3-G. Tested header actions also passed native bidirectional focus in Chromium and WebKit. | The D3-G verdict applies to rendered targets in the recorded viewport, role and state. Loading/role exclusions and registered desktop shell placement retain their original meaning. |
| F05 / R16 A,M, F01 / R17 A,M, F06 / R18 A,S | Original Final E CAPTURED for added role variants. | **PASS in measured scope** for enabled footer path and button geometry recorded in §3. | Existing owner role and state coverage limits stay in force. |
| F16 | Original Final E CAPTURED for forced password change. | **NOT APPLICABLE** to the grouped-footer pattern. Separate controls met the measured order and size checks. | Scope is the captured forced-password state. |
| Remaining R02/R43 and R37 state actions | Original PARTIAL → Final E CAPTURED for §4 states. | Recorded at the measured centered positions for grouping, order, size and hit-test. | Keyboard coverage is limited to the stated probes. The state inventory alone carries no blanket PASS. |

**Source impact and focused recheck.** Since Final E, Option A changed the authenticated mobile document's scroll padding and D3-G changed the global compact-button floor. F09 and the header height findings are covered by the existing [D3-G evidence](../evidence/ui-009-s3b-audit/p01-d3-g/README.md) and [post-PM evidence](../evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/README.md). [#663](https://github.com/emrahozcelik/servora-med/pull/663) merged as `777147cd14e2176a6c6cda589d448e37825f53b3`. F32's sticky code is specific to the weekly editor. For the targeted Final E keyboard and geometry scope, the original delta loader alone was replayed on clean `82fe657335204b9598f18cfb25251d9e8544831b`. Its entire Git tree equals resulting main `fcd40c540533c9b2da811cb8d56675f8631ae957`. The frozen audit hash is unchanged. The fixture hash is the post-#662 hash documented in the PM evidence. The 29-case measurement file is byte-identical to the original delta, SHA-256 `e45968f90ec29af49d07df86bd840768680368dfa21de7fdbad0d57872c93fb9`. The [separate replay archive](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-e-post-f32-delta-82fe657) contains 121 manifest-verified payloads, ZIP SHA-256 `8963edc439eba58f516dc4a80e49bc9a2e97fc63000546aeb81c8e4d67b0ca73`. The original 204-case and 29-case evidence package remains intact.

The [P-02 WebKit overlay follow-up](2026-12-11-p02-overlay-focus-webkit-tracking.md) keeps two latent F39 reverse-focus and four active PM retry focus-visible findings open, all **NOT PASS**. The Final E judgments cover this PR's measured controls and are submitted for independent review before #637. #637 merge, P-01 final closeout, P-02 and Production remain HOLD. P-14 remains protected.
