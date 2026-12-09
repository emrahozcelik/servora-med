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

Related: [Final D reconciliation](2026-12-09-ui-009-p01-final-d-reconciliation.md)
(on the `#637` branch, §1.4, §1.5, §4), [D2/D3 review](2026-12-09-ui-009-p01-d2-d3-shared-fix-review.md)
(`#650`), evidence [`p01-final-e`](../evidence/ui-009-s3b-audit/p01-final-e/).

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

## 6. Updated closeout cells (for the `#637` owner to apply)

| Item | Before | After Final E |
| --- | --- | --- |
| `F04` / `R15-A/M/S` | `NOT_RUN` | `CAPTURED`; checks measured, no new finding |
| `F07` / `R19-A/M` | `BLOCKED` (fixture) | `CAPTURED`; checks measured, no new finding; `R19-S` role-gated |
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
- Raw (lead run plus the three worker runs; `2408` files):
  `web/.ui-evidence/ui-009-p01-final-e-56f2896.zip` in the main checkout,
  SHA-256 `87e59689ef5691320306ddd515eabf0fac7dbe1dcb42d7bfdcb3974a3dcb7626`.
  Not a release asset; gitignored like the Final D archive.
- Production: the worker fleet ran out of free quota mid-task. The loader was
  started by DeepSeek (WorkBuddy), and the run was finished on the paid
  DeepSeek SG route. The lead reran it independently with identical statuses.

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
