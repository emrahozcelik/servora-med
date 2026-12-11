# UI-009 / P-01 — Final E supplemental coverage (D4)

Date: 2026-12-09. Status: **evidence only. `CAPTURED` is not `PASS`.**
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
- `web/` is identical between `56f2896` and the current `main` `6657b93` (`git diff --name-only 56f2896 6657b93 -- web` is empty);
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

The frozen fixtures are untouched. Limit: the slot strip renders its
empty state; a populated slot list was not captured. That does not affect the
footer action group, which is what P-01 measures.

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
| `R17` | `F06` SalesMeetingCreate | **A, M** (new) | `Vazgeç` → `Görüşme / ziyareti planla` | primary enabled |
| `R18` | WeeklyReportCreate | **A, S** (new) | `Vazgeç` → `Rapor isteklerini oluştur` (A) / `Raporu oluştur` (S) | label is role-specific, primary enabled in both |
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
| `F07` `/jobs/new-follow-up`, `available-slots` returning **3 slots** over 2 days | `E-F07-A/M`, 5 viewports each (`10`) | footer as above plus the `AvailableSlotsNotice` slot controls | `3` slot controls, each `>= 44` px; checks measured, no new finding |
| `R37` `/customers/duplicate-candidates`, page with one `READY` and one `OVER_BUDGET` candidate plus `nextCursor` | `E-R37-A/M` × `390x844`, `1440x960` (`4`) | every row link, the compare link, `Sonraki sayfa`: size, hit-test, nav/top overlap; Tab traversal from the page heading | `5` row controls (compare only on the `READY` row) and `1` pagination control; all `>= 44` px; Tab order matches DOM, focus visible; checks measured, no new finding |

This closes the §5 limit ("row links were recorded by label only") for the
measured states. It is still `CAPTURED`, not `PASS`.

## 6. Updated closeout cells (for the `#637` owner to apply)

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

## 7. What this document does not claim

- No `PASS`. `CAPTURED` with no new finding is not acceptance.
- Overlap was measured at the centered position, not at the form's initial
  scroll; the initial-scroll keyboard matrix is in `#650`.
- No product, harness, fixture or test file changed.
- No WebKit/Safari, real device or assistive-technology run.
- `F07` was captured with an empty slot list and a fixed follow-up suggestion
  only.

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

## Current G2 and header cross-reference (2026-12-11)

[Option A #653](https://github.com/emrahozcelik/servora-med/pull/653) merged as `a71493f`. G1 and FD-1 are closed in the measured Chromium/WebKit scope. Resulting-main CI passed 10/10 and the downloaded release tarball matched SHA-256 `23defbf2b2dbfe2564c3fcde1d463ad7d5e5fc47fd04b6c5ff99f9d23d331ba5`. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/48745338580) · [Option A delta](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-option-a-webkit-delta-2818533)

[D3-G #663](https://github.com/emrahozcelik/servora-med/pull/663) is a separate product candidate from `a71493f`. Both global compact-action minimum heights use `--control-height`. Exact PR HEAD `cdc3d0a99896b6a38eafebecdd7f1d1551be85bd` passed Hosted CI 9/9 and is ready for separate merge review. [D3-G CI](https://github.com/emrahozcelik/servora-med/actions/runs/48751122007) The refreshed inventory contains 67 distinct JSX sites across 33 files. The before/after delta covers 148 pairs, including the 12 dense layouts. All candidate heights meet 44/88 CSS px. Two WebKit desktop transfer retry cases retain a reverse-focus FAIL on both sides. [D3-G evidence](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d3-g-evidence-993cf40)

The D3-G delta passes the height and both keyboard directions for F09 and the measured R23/R36 header actions in both engines. Final E capture dispositions and counts retain the original CAPTURED results. The D3-G PASS values apply to the separate predicates tested in its delta. General P-01 and P-02 remain HOLD.
