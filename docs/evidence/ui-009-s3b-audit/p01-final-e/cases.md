# UI-009 P-01 Final E — supplemental coverage cases

This file describes the supplemental Final E capture: one loader
(`docs/evidence/ui-009-s3b-audit/p01-final-e/capture-final-e.mjs`) that extends
the frozen S3-B harness through a `node:module` `registerHooks` load hook. The
harness and fixtures were not edited. Raw output lives under
`web/.ui-evidence/p01-final-e-verify/` (gitignored).

Status vocabulary in this file is only **CAPTURED** and
**NOT_APPLICABLE_FOR_HARNESS**. No case is judged PASS or FAIL here; the probe
records observations.

## Run context

| Item | Value |
| --- | --- |
| Branch | `docs/ui-009-p01-final-e-coverage` |
| Base commit | `56f28963468b952c81ca6e858fbcf6c0252ce672` (main 56f2896) |
| Verify run (UTC) | 2026-12-09T18:31:27.360Z |
| F16 run (UTC) | 2026-12-09T18:31:35.117Z |
| Harness SHA-256 (audit) | `64fe28dfc842da5eb60548fdb59c44073704988da21a0243938368d0a0b08754` |
| Harness SHA-256 (fixtures) | `0ce91ecd969c0516f24c27054d97fb3c377248e4d9133a2ff8cf7cc730776b59` |
| Node / Playwright / Chromium | v22.23.3 / 1.55.1 / 140.0.7339.186 |
| Viewports | 320x800, 390x844, 720x844, 1440x960, plus 200% text at 390x844 (forms); lists at 390x844 and 1440x960 |

Exact verify command:

```bash
cd web && rm -rf <abs>/web/.ui-evidence/p01-final-e-verify && \
  PATH=/opt/homebrew/opt/node@22/bin:$PATH \
  S3B_OUT=<abs>/web/.ui-evidence/p01-final-e-verify \
  node --import <abs>/docs/evidence/ui-009-s3b-audit/p01-final-e/capture-final-e.mjs \
  scripts/ui-009-s3b-audit.mjs --rows R02,R15,R16,R17,R18,R19,R23,R36,R37,R40,R43
```

Observed output:

```text
S3-B capture complete: 197 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED
```

F16 is not in the fixed `--rows` list above, so it was captured in a second run
with the same loader:

```text
S3-B capture complete: 5 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED
```

Across both runs: **202 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED**.
No case recorded a page error or an unexpected request; every probe has
`captureStatus: "CAPTURED"` and `docOverflow: 0`.

## Method and limits

- The loader replaces three markers in the harness source at load time:
  the case matrix, the fixture-user construction (adds
  `mustChangePassword: true` for F16), and the per-case file writer (adds
  `<prefix>-e.json` measurements).
- Screenshots and harness probes keep the harness naming:
  `<role>-<state>[-text200]-<width>x<height>-full.png` and `-viewport.png`,
  under `web/.ui-evidence/p01-final-e-verify/<row>/`. The supplemental probe is
  `<role>-<state>[-text200]-<width>x<height>-e.json`.
- **DOM order** is the order of visible `button` and `a[href]` elements inside
  the measured group. **Visual order** sorts the same elements by document
  position (12 px row tolerance, then x). The tables print labels; the probe JSON
  carries full geometry and classes.
- **Tab ok** = the group's enabled controls were focused in forward order with
  `Tab`, then in reverse with `Shift+Tab`; each focus had to be
  `:focus-visible`, with a non-`none` outline, no nav/top-bar overlap and a
  passing hit-test. A group whose only control is disabled reports
  `n/a (0 enabled)`.
- **Min 44x44** = every visible control in the group is at least 44 px wide and
  44 px high. **Hit-test** = all five points (center, top, bottom, left, right)
  resolve to the control. **Nav/top** = overlap with
  `.mobile-bottom-nav` / `.mobile-top-bar` or `.desktop-shell-topbar`.
- Page-header measurements cover `main .page-header .page-header-actions` only.
  Where a create action is rendered outside that container at 1440x960 (R02,
  R36, R43), the header group is empty; the control inventory below is taken at
  390x844 and does not claim to enumerate controls outside the header.
- Lists were not asked to run the Tab probe on pagination; pagination is
  measured for order, target size, hit-test and overlap only.
- R37 `next-page` is a fixture state: the handler returns
  `page.nextCursor = "cursor-2"` on first load so the pagination control is
  visible. No click to page 2 is performed.
- Loading states hold the list request open; the ready selector gates the
  capture, but the exact skeleton frame is timing-dependent.
- Full-page screenshots place the fixed mobile bottom nav at its viewport
  position, so it can appear mid-page in the image. Overlap measurements use the
  control's centered viewport position, not the full-page image.
- Determinism: the five earlier smoke runs (smoke1–smoke5) and the final runs
  produced no `MEASUREMENT_ERROR`, no page error and no unexpected request. The
  only timing-sensitive observation is the loading skeleton frame noted above.

## Stubbed endpoints

Only the paths below are intercepted by case handlers. All other requests are
served by the frozen harness fixtures. No unexpected request was recorded.

| Method | Path | Response used | Case |
| --- | --- | --- | --- |
| POST | `/api/job-cards/customer-schedule/evaluate` | 200 `{ level: "CLEAR", safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null }` | R19-A/M |
| POST | `/api/job-cards/available-slots` | 200 `{ slots: [] }` | R19-A/M |
| GET | `/api/job-cards/<SALES_MEETING_ID>/follow-up-suggestion` | 200 `{ scheduledAt: "2026-11-12T10:00:00.000Z", type: "SALES_MEETING", assignedTo: <STAFF_ID>, followUpInstructions, evaluation }` | R19-A/M |
| GET | `/api/job-cards/weekly-reports/reference` | 200 `{ timezone: "Europe/Istanbul", today: "2026-11-05", periodStart: "2026-11-02", periodEnd: "2026-11-07", dueDate: "2026-11-09" }` | R18-A/S |
| GET | `/api/calendar` | 200 `{ items: [] }`; held request; 503 `{ code: "SERVICE_UNAVAILABLE", error: "Takvim yüklenemedi." }` | R02 empty / loading / error |
| GET | `/api/users` | 200 `[]`; held request; 503 `{ code: "SERVICE_UNAVAILABLE", error: "Kullanıcılar yüklenemedi." }` | R23 empty / loading / error |
| GET | `/api/customers` | 200 `{ items: [], total: 0, limit, offset }`; held request; 503 `{ code: "SERVICE_UNAVAILABLE", error: "Müşteriler yüklenemedi." }` | R36 empty / loading / error |
| GET | `/api/customers/duplicate-candidates` | empty page fixture; 2-item page with `nextCursor: "cursor-2"`; held request; 503 `{ code: "SERVICE_UNAVAILABLE", error: "Aday listesi yüklenemedi." }` | R37 empty / next-page / loading / error |
| GET | `/api/products` | 200 `{ items: [], total: 0, limit, offset }`; held request; 503 `{ code: "SERVICE_UNAVAILABLE", error: "Ürünler yüklenemedi." }` | R43 empty / loading / error |

The F16 user is built by the harness with `mustChangePassword: true`; the
app's own session/bootstrap branch then renders the password-change panel. No
API stub was needed for F16.

## 1. F07 FollowUpCreatePage — R19-A / R19-M / R19-S

R19-A and R19-M load `/jobs/new-follow-up?source=<SALES_MEETING_ID>` with the
follow-up endpoints stubbed. R19-S is role-gated before the page renders:
`web/src/shell/route-access.ts:43-53` (`followUpCreate -> role !== STAFF`) and
`web/src/AppRouter.tsx:387` (`ForbiddenView`). The STAFF capture shows
"Erişim yetkiniz yok" with a secondary "İşlere dön" action; the case is
CAPTURED as a role-gated state, not blocked.

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R19-A-open-320x800 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-A-open-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-A-open-720x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-A-open-1440x960 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R19-A-open-text200-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R19-M-open-320x800 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-M-open-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-M-open-720x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R19-M-open-1440x960 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R19-M-open-text200-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | primary: Takip işini oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R19-S-role-gated-320x800 | CAPTURED | P(servora-result-state): İşlere dön | P(servora-result-state): İşlere dön | yes | yes | yes | no/no | panel [data-servora-result-state="true"] text "Erişim yetkiniz yok Bu alana erişim yetkiniz bulunmuyor. Yetkili olduğunuz alanlara dönebilirsiniz. İşlere dön"; primary: none (enabled); secondary: İşlere dön; STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView). |
| R19-S-role-gated-390x844 | CAPTURED | P(servora-result-state): İşlere dön | P(servora-result-state): İşlere dön | yes | yes | yes | no/no | panel [data-servora-result-state="true"] text "Erişim yetkiniz yok Bu alana erişim yetkiniz bulunmuyor. Yetkili olduğunuz alanlara dönebilirsiniz. İşlere dön"; primary: none (enabled); secondary: İşlere dön; STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView). |
| R19-S-role-gated-720x844 | CAPTURED | P(servora-result-state): İşlere dön | P(servora-result-state): İşlere dön | yes | yes | yes | no/no | panel [data-servora-result-state="true"] text "Erişim yetkiniz yok Bu alana erişim yetkiniz bulunmuyor. Yetkili olduğunuz alanlara dönebilirsiniz. İşlere dön"; primary: none (enabled); secondary: İşlere dön; STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView). |
| R19-S-role-gated-1440x960 | CAPTURED | P(servora-result-state): İşlere dön | P(servora-result-state): İşlere dön | yes | yes | yes | no/no | panel [data-servora-result-state="true"] text "Erişim yetkiniz yok Bu alana erişim yetkiniz bulunmuyor. Yetkili olduğunuz alanlara dönebilirsiniz. İşlere dön"; primary: none (enabled); secondary: İşlere dön; STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView). |
| R19-S-role-gated-text200-390x844 | CAPTURED | P(servora-result-state): İşlere dön | P(servora-result-state): İşlere dön | yes | yes | yes | no/no | panel [data-servora-result-state="true"] text "Erişim yetkiniz yok Bu alana erişim yetkiniz bulunmuyor. Yetkili olduğunuz alanlara dönebilirsiniz. İşlere dön"; primary: none (enabled); secondary: İşlere dön; text 200%; STAFF is role-gated before the page renders: web/src/shell/route-access.ts:43-53 (followUpCreate -> role !== STAFF) and web/src/AppRouter.tsx:387 (ForbiddenView). |

## 2. F04 DeliveryCreateView — R15-A / R15-M / R15-S

`/jobs/new-delivery`. The primary "Teslimat oluştur" is disabled in the initial
state for every role (customer/product not yet selected); the secondary
"Vazgeç" is enabled.

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R15-A-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-A-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-A-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-A-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex row (expected row) |
| R15-A-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R15-M-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-M-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-M-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-M-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex row (expected row) |
| R15-M-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R15-S-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-S-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-S-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column) |
| R15-S-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex row (expected row) |
| R15-S-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (disabled); secondary: Vazgeç; flex column (expected column); text 200% |

## 3. F09 CustomerCreateForm — R40-A / R40-M / R40-S

`/customers/new`. The primary is `primary-button compact-button`; its measured
height is **43.59 px at 320x800, 390x844 and 720x844** (below 44), **47.75 px at
1440x960**, and **80 px at 200% text (390x844)**. This is the compact-button
height the brief asked to report.

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R40-A-open-320x800 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-A-open-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-A-open-720x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-A-open-1440x960 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R40-A-open-text200-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R40-M-open-320x800 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-M-open-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-M-open-720x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-M-open-1440x960 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R40-M-open-text200-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R40-S-open-320x800 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-S-open-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-S-open-720x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | no (min 43.6px) | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); primary height 43.6px |
| R40-S-open-1440x960 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R40-S-open-text200-390x844 | CAPTURED | Vazgeç → Müşteriyi oluştur | Vazgeç → Müşteriyi oluştur | yes | yes | yes | no/no | primary: Müşteriyi oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |

## 4. Missing role variants of captured create forms

Primary enabled/disabled state by role (all viewports):

| Row | Route | Role | Primary label | State |
| --- | --- | --- | --- | --- |
| R16-A | `/jobs/new-task` | ADMIN | Görevi oluştur | enabled |
| R16-M | `/jobs/new-task` | MANAGER | Görevi oluştur | enabled |
| R17-A | `/jobs/new-meeting` | ADMIN | Görüşme / ziyareti planla | enabled |
| R17-M | `/jobs/new-meeting` | MANAGER | Görüşme / ziyareti planla | enabled |
| R18-A | `/jobs/new-weekly-report` | ADMIN | Rapor isteklerini oluştur | enabled |
| R18-S | `/jobs/new-weekly-report` | STAFF | Raporu oluştur | enabled |

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R16-A-open-320x800 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-A-open-390x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-A-open-720x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-A-open-1440x960 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R16-A-open-text200-390x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R16-M-open-320x800 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-M-open-390x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-M-open-720x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R16-M-open-1440x960 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R16-M-open-text200-390x844 | CAPTURED | Vazgeç → Görevi oluştur | Vazgeç → Görevi oluştur | yes | yes | yes | no/no | primary: Görevi oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R17-A-open-320x800 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-A-open-390x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-A-open-720x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-A-open-1440x960 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex row (expected row) |
| R17-A-open-text200-390x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R17-M-open-320x800 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-M-open-390x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-M-open-720x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column) |
| R17-M-open-1440x960 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex row (expected row) |
| R17-M-open-text200-390x844 | CAPTURED | Vazgeç → Görüşme / ziyareti planla | Vazgeç → Görüşme / ziyareti planla | yes | yes | yes | no/no | primary: Görüşme / ziyareti planla (enabled); secondary: Vazgeç; flex column (expected column); text 200% |

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R18-A-open-320x800 | CAPTURED | Vazgeç → Rapor isteklerini oluştur | Vazgeç → Rapor isteklerini oluştur | yes | yes | yes | no/no | primary: Rapor isteklerini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-A-open-390x844 | CAPTURED | Vazgeç → Rapor isteklerini oluştur | Vazgeç → Rapor isteklerini oluştur | yes | yes | yes | no/no | primary: Rapor isteklerini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-A-open-720x844 | CAPTURED | Vazgeç → Rapor isteklerini oluştur | Vazgeç → Rapor isteklerini oluştur | yes | yes | yes | no/no | primary: Rapor isteklerini oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-A-open-1440x960 | CAPTURED | Vazgeç → Rapor isteklerini oluştur | Vazgeç → Rapor isteklerini oluştur | yes | yes | yes | no/no | primary: Rapor isteklerini oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R18-A-open-text200-390x844 | CAPTURED | Vazgeç → Rapor isteklerini oluştur | Vazgeç → Rapor isteklerini oluştur | yes | yes | yes | no/no | primary: Rapor isteklerini oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |
| R18-S-open-320x800 | CAPTURED | Vazgeç → Raporu oluştur | Vazgeç → Raporu oluştur | yes | yes | yes | no/no | primary: Raporu oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-S-open-390x844 | CAPTURED | Vazgeç → Raporu oluştur | Vazgeç → Raporu oluştur | yes | yes | yes | no/no | primary: Raporu oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-S-open-720x844 | CAPTURED | Vazgeç → Raporu oluştur | Vazgeç → Raporu oluştur | yes | yes | yes | no/no | primary: Raporu oluştur (enabled); secondary: Vazgeç; flex column (expected column) |
| R18-S-open-1440x960 | CAPTURED | Vazgeç → Raporu oluştur | Vazgeç → Raporu oluştur | yes | yes | yes | no/no | primary: Raporu oluştur (enabled); secondary: Vazgeç; flex row (expected row) |
| R18-S-open-text200-390x844 | CAPTURED | Vazgeç → Raporu oluştur | Vazgeç → Raporu oluştur | yes | yes | yes | no/no | primary: Raporu oluştur (enabled); secondary: Vazgeç; flex column (expected column); text 200% |

## 5. F16 PasswordChangeScreen

Reached with a fixture user carrying `mustChangePassword: true`; the app renders
`main.login-panel section.login-form-wrap form` at `/jobs`. There is **no
`.form-actions` action group** on this screen (`formActionsPresent: false`,
`formActionsCount: 0`); the two buttons sit directly in the form. No page header
is present. The buttons are a primary "Parolayı değiştir" (submit, 47.75 px;
88 px at 200% text) and a secondary "Oturumu kapat".

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| F16-open-320x800 | CAPTURED | Parolayı değiştir → Oturumu kapat | Parolayı değiştir → Oturumu kapat | yes | yes | yes | no/no | no .form-actions group (formActionsPresent=false, count=0); primary: Parolayı değiştir (enabled); secondary: Oturumu kapat |
| F16-open-390x844 | CAPTURED | Parolayı değiştir → Oturumu kapat | Parolayı değiştir → Oturumu kapat | yes | yes | yes | no/no | no .form-actions group (formActionsPresent=false, count=0); primary: Parolayı değiştir (enabled); secondary: Oturumu kapat |
| F16-open-720x844 | CAPTURED | Parolayı değiştir → Oturumu kapat | Parolayı değiştir → Oturumu kapat | yes | yes | yes | no/no | no .form-actions group (formActionsPresent=false, count=0); primary: Parolayı değiştir (enabled); secondary: Oturumu kapat |
| F16-open-1440x960 | CAPTURED | Parolayı değiştir → Oturumu kapat | Parolayı değiştir → Oturumu kapat | yes | yes | yes | no/no | no .form-actions group (formActionsPresent=false, count=0); primary: Parolayı değiştir (enabled); secondary: Oturumu kapat |
| F16-open-text200-390x844 | CAPTURED | Parolayı değiştir → Oturumu kapat | Parolayı değiştir → Oturumu kapat | yes | yes | yes | no/no | no .form-actions group (formActionsPresent=false, count=0); primary: Parolayı değiştir (enabled); secondary: Oturumu kapat; text 200% |

## 6. R02 /calendar — list states

States captured at 390x844 and 1440x960: populated, empty, loading, error,
filter-active (personnel filter set to the STAFF id). R02-S filter-active is
NOT_APPLICABLE_FOR_HARNESS because the personnel filter is rendered only for
non-STAFF users (`web/src/calendar/CalendarPage.tsx:860-869`).

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R02-A-populated-390x844 | CAPTURED | H: Kişisel plan ekle | H: Kişisel plan ekle | H yes | H yes | H yes | H no/no |  |
| R02-A-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R02-A-empty-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-empty-state): — | H: Kişisel plan ekle; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-A-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-A-loading-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H n/a (0 enabled) / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Kişisel plan ekle; panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-A-loading-1440x960 | CAPTURED | H: —; P(servora-loading-skeleton): — | H: —; P(servora-loading-skeleton): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-A-error-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H n/a (0 enabled) / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | disabled: Kişisel plan ekle; panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-A-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-A-filter-active-390x844 | CAPTURED | H: Kişisel plan ekle | H: Kişisel plan ekle | H yes | H yes | H yes | H no/no |  |
| R02-A-filter-active-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R02-M-populated-390x844 | CAPTURED | H: Kişisel plan ekle | H: Kişisel plan ekle | H yes | H yes | H yes | H no/no |  |
| R02-M-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R02-M-empty-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-empty-state): — | H: Kişisel plan ekle; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-M-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-M-loading-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H n/a (0 enabled) / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Kişisel plan ekle; panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-M-loading-1440x960 | CAPTURED | H: —; P(servora-loading-skeleton): — | H: —; P(servora-loading-skeleton): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-M-error-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H n/a (0 enabled) / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | disabled: Kişisel plan ekle; panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-M-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-M-filter-active-390x844 | CAPTURED | H: Kişisel plan ekle | H: Kişisel plan ekle | H yes | H yes | H yes | H no/no |  |
| R02-M-filter-active-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R02-S-populated-390x844 | CAPTURED | H: Kişisel plan ekle | H: Kişisel plan ekle | H yes | H yes | H yes | H no/no |  |
| R02-S-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R02-S-empty-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-empty-state): — | H: Kişisel plan ekle; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-S-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Bu gün için plan bulunmuyor Seçili tarihte herhangi bir plan kaydı yok." |
| R02-S-loading-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H: Kişisel plan ekle; P(servora-loading-skeleton): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-S-loading-1440x960 | CAPTURED | H: —; P(servora-loading-skeleton): — | H: —; P(servora-loading-skeleton): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-loading-skeleton="true"] text "Takvim yükleniyor…" |
| R02-S-error-390x844 | CAPTURED | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H: Kişisel plan ekle; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-S-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Takvim yüklenemedi Takvim yüklenemedi. Tekrar dene" |
| R02-S-filter-active-390x844 | NOT_APPLICABLE_FOR_HARNESS | — | — | — | — | — | — | CalendarPage renders the personnel filter only for non-STAFF users (web/src/calendar/CalendarPage.tsx:860-869); STAFF has no list filter. |
| R02-S-filter-active-1440x960 | NOT_APPLICABLE_FOR_HARNESS | — | — | — | — | — | — | CalendarPage renders the personnel filter only for non-STAFF users (web/src/calendar/CalendarPage.tsx:860-869); STAFF has no list filter. |

## 7. R23 /users — list states

States: populated, empty, loading, error, filter-active ("Pasif"). In the
loading and error branches the screen renders no `main .page-header`, so no
header action group is measured; the error panel itself carries the secondary
"Tekrar dene".

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R23-A-populated-390x844 | CAPTURED | H: Kullanıcı oluştur | H: Kullanıcı oluştur | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R23-A-populated-1440x960 | CAPTURED | H: Kullanıcı oluştur | H: Kullanıcı oluştur | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R23-A-empty-390x844 | CAPTURED | H: Kullanıcı oluştur; P(servora-empty-state): — | H: Kullanıcı oluştur; P(servora-empty-state): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz kullanıcı yok İlk kullanıcıyı oluşturarak başlayın." |
| R23-A-empty-1440x960 | CAPTURED | H: Kullanıcı oluştur; P(servora-empty-state): — | H: Kullanıcı oluştur; P(servora-empty-state): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz kullanıcı yok İlk kullanıcıyı oluşturarak başlayın." |
| R23-A-loading-390x844 | CAPTURED | H: (absent) | H: (absent) | H n/a | H n/a | H n/a | H n/a | page header absent |
| R23-A-loading-1440x960 | CAPTURED | H: (absent) | H: (absent) | H n/a | H n/a | H n/a | H n/a | page header absent |
| R23-A-error-390x844 | CAPTURED | H: (absent); P(servora-result-state): Tekrar dene | H: (absent); P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | page header absent; panel [data-servora-result-state="true"] text "Kullanıcılar yüklenemedi Tekrar dene" |
| R23-A-error-1440x960 | CAPTURED | H: (absent); P(servora-result-state): Tekrar dene | H: (absent); P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | page header absent; panel [data-servora-result-state="true"] text "Kullanıcılar yüklenemedi Tekrar dene" |
| R23-A-filter-active-390x844 | CAPTURED | H: Kullanıcı oluştur | H: Kullanıcı oluştur | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R23-A-filter-active-1440x960 | CAPTURED | H: Kullanıcı oluştur | H: Kullanıcı oluştur | H yes | H no (min 43.6px) | H yes | H no/no |  |

## 8. R36 /customers — list states

States: populated, empty, loading, error, filter-active (`?q=zzzz`). At
390x844 the header carries the secondary "Olası mükerrerler" and the primary
"Yeni müşteri"; at 1440x960 only "Olası mükerrerler" is inside
`.page-header-actions`.

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R36-A-populated-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri | H: Olası mükerrerler → Yeni müşteri | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R36-A-populated-1440x960 | CAPTURED | H: Olası mükerrerler | H: Olası mükerrerler | H yes | H yes | H yes | H no/no |  |
| R36-A-empty-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): — | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-A-empty-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-empty-state): — | H: Olası mükerrerler; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-A-loading-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(customer-loading): — | H: Olası mükerrerler → Yeni müşteri; P(customer-loading): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-A-loading-1440x960 | CAPTURED | H: Olası mükerrerler; P(customer-loading): — | H: Olası mükerrerler; P(customer-loading): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-A-error-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-result-state): Tekrar dene | H: Olası mükerrerler → Yeni müşteri; P(servora-result-state): Tekrar dene | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-A-error-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-result-state): Tekrar dene | H: Olası mükerrerler; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-A-filter-active-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |
| R36-A-filter-active-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-empty-state): Filtreleri temizle | H: Olası mükerrerler; P(servora-empty-state): Filtreleri temizle | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |
| R36-M-populated-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri | H: Olası mükerrerler → Yeni müşteri | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R36-M-populated-1440x960 | CAPTURED | H: Olası mükerrerler | H: Olası mükerrerler | H yes | H yes | H yes | H no/no |  |
| R36-M-empty-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): — | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-M-empty-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-empty-state): — | H: Olası mükerrerler; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-M-loading-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(customer-loading): — | H: Olası mükerrerler → Yeni müşteri; P(customer-loading): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-M-loading-1440x960 | CAPTURED | H: Olası mükerrerler; P(customer-loading): — | H: Olası mükerrerler; P(customer-loading): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-M-error-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-result-state): Tekrar dene | H: Olası mükerrerler → Yeni müşteri; P(servora-result-state): Tekrar dene | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-M-error-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-result-state): Tekrar dene | H: Olası mükerrerler; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-M-filter-active-390x844 | CAPTURED | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H: Olası mükerrerler → Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |
| R36-M-filter-active-1440x960 | CAPTURED | H: Olası mükerrerler; P(servora-empty-state): Filtreleri temizle | H: Olası mükerrerler; P(servora-empty-state): Filtreleri temizle | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |
| R36-S-populated-390x844 | CAPTURED | H: Yeni müşteri | H: Yeni müşteri | H yes | H no (min 43.6px) | H yes | H no/no |  |
| R36-S-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R36-S-empty-390x844 | CAPTURED | H: Yeni müşteri; P(servora-empty-state): — | H: Yeni müşteri; P(servora-empty-state): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-S-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Henüz müşteri kaydı yok İlk müşteri kaydı eklendiğinde burada görünecek." |
| R36-S-loading-390x844 | CAPTURED | H: Yeni müşteri; P(customer-loading): — | H: Yeni müşteri; P(customer-loading): — | H yes / P n/a | H no (min 43.6px) / P n/a | H yes / P n/a | H no/no / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-S-loading-1440x960 | CAPTURED | H: —; P(customer-loading): — | H: —; P(customer-loading): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel section.customer-loading text "Müşteriler yükleniyor" |
| R36-S-error-390x844 | CAPTURED | H: Yeni müşteri; P(servora-result-state): Tekrar dene | H: Yeni müşteri; P(servora-result-state): Tekrar dene | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-S-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Müşteriler yüklenemedi Müşteriler yüklenemedi. Tekrar dene" |
| R36-S-filter-active-390x844 | CAPTURED | H: Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H: Yeni müşteri; P(servora-empty-state): Filtreleri temizle | H yes / P yes | H no (min 43.6px) / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |
| R36-S-filter-active-1440x960 | CAPTURED | H: —; P(servora-empty-state): Filtreleri temizle | H: —; P(servora-empty-state): Filtreleri temizle | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun müşteri bulunamadı Filtreleri değiştirerek yeniden deneyin. Filtreleri temizle" |

## 9. R37 /customers/duplicate-candidates — list states and row actions

States: populated, empty, loading, error, filter-active (`?view=ALL`),
next-page. Header actions are stable secondary controls "İnceleme kayıtları"
and "Yenile"; "Yenile" is disabled while loading. The error panel adds the
secondary "Tekrar dene".

Per-row actions (identical for ADMIN and MANAGER; 2 rows in populated,
filter-active and next-page):

| Role | State | Rows | Per-row actions (first row) | Pagination |
|------|-------|------|-----------------------------|------------|
| R37-A | populated | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | (present, no visible controls) |
| R37-A | empty | 0 | — | (present, no visible controls) |
| R37-A | loading | 0 | — | (absent) |
| R37-A | error | 0 | — | (absent) |
| R37-A | filter-active | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | (present, no visible controls) |
| R37-A | next-page | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | Sonraki sayfa |
| R37-M | populated | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | (present, no visible controls) |
| R37-M | empty | 0 | — | (present, no visible controls) |
| R37-M | loading | 0 | — | (absent) |
| R37-M | error | 0 | — | (absent) |
| R37-M | filter-active | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | (present, no visible controls) |
| R37-M | next-page | 2 | Bu müşterinin adayları [link]<br>Bu müşterinin adayları [link]<br>İki müşteriyi karşılaştır : Anadolu Ağız ve Diş Sağlığı Polikliniği / Anadolu Ağız ve Diş Polikliniği Şube [secondary-button] | Sonraki sayfa |

No merge/dismiss control is visible in the captured row surface: each row
exposes two customer-name anchor links ("Bu müşterinin adayları", href
`/customers/duplicate-candidates?anchorCustomerId=...`) and one secondary
anchor "İki müşteriyi karşılaştır : A / B" (href
`/customers/duplicate-review-pairs/<a>/<b>`). No row contains a primary
control. The only primary on this screen is the pagination "Sonraki sayfa"
button that appears in the next-page state; the default populated/empty states
render `.duplicate-pagination` with no visible controls.

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R37-A-populated-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-A-populated-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-A-empty-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu kapsamda aday bulunamadı Tarama başarıyla tamamlandı. Bu sonuç, kayıtların aynı müşteri olduğuna ilişkin bir karar de"; pagination present []; rows 0 |
| R37-A-empty-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu kapsamda aday bulunamadı Tarama başarıyla tamamlandı. Bu sonuç, kayıtların aynı müşteri olduğuna ilişkin bir karar de"; pagination present []; rows 0 |
| R37-A-loading-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Yenile; panel [data-servora-loading-skeleton="true"] text "Adaylar yükleniyor"; pagination absent; rows 0 |
| R37-A-loading-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Yenile; panel [data-servora-loading-skeleton="true"] text "Adaylar yükleniyor"; pagination absent; rows 0 |
| R37-A-error-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Karşılaştırma yüklenemedi Aday listesi yüklenemedi. Sonuç tamamlanamadı; aday bulunmadığı anlamına gelmez. Tekrar dene"; pagination absent; rows 0 |
| R37-A-error-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Karşılaştırma yüklenemedi Aday listesi yüklenemedi. Sonuç tamamlanamadı; aday bulunmadığı anlamına gelmez. Tekrar dene"; pagination absent; rows 0 |
| R37-A-filter-active-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-A-filter-active-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-A-next-page-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present [Sonraki sayfa]; rows 2 |
| R37-A-next-page-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present [Sonraki sayfa]; rows 2 |
| R37-M-populated-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-M-populated-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-M-empty-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu kapsamda aday bulunamadı Tarama başarıyla tamamlandı. Bu sonuç, kayıtların aynı müşteri olduğuna ilişkin bir karar de"; pagination present []; rows 0 |
| R37-M-empty-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H: İnceleme kayıtları → Yenile; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Bu kapsamda aday bulunamadı Tarama başarıyla tamamlandı. Bu sonuç, kayıtların aynı müşteri olduğuna ilişkin bir karar de"; pagination present []; rows 0 |
| R37-M-loading-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Yenile; panel [data-servora-loading-skeleton="true"] text "Adaylar yükleniyor"; pagination absent; rows 0 |
| R37-M-loading-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H: İnceleme kayıtları → Yenile; P(servora-loading-skeleton): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | disabled: Yenile; panel [data-servora-loading-skeleton="true"] text "Adaylar yükleniyor"; pagination absent; rows 0 |
| R37-M-error-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Karşılaştırma yüklenemedi Aday listesi yüklenemedi. Sonuç tamamlanamadı; aday bulunmadığı anlamına gelmez. Tekrar dene"; pagination absent; rows 0 |
| R37-M-error-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H: İnceleme kayıtları → Yenile; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Karşılaştırma yüklenemedi Aday listesi yüklenemedi. Sonuç tamamlanamadı; aday bulunmadığı anlamına gelmez. Tekrar dene"; pagination absent; rows 0 |
| R37-M-filter-active-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-M-filter-active-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present []; rows 2 |
| R37-M-next-page-390x844 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present [Sonraki sayfa]; rows 2 |
| R37-M-next-page-1440x960 | CAPTURED | H: İnceleme kayıtları → Yenile | H: İnceleme kayıtları → Yenile | H yes | H yes | H yes | H no/no | pagination present [Sonraki sayfa]; rows 2 |

## 10. R43 /products — list states

States: populated, empty, loading, error, filter-active (`?q=zzzz`). At
390x844 the header primary "Yeni ürün" is `primary-button compact-button`
(height 44.0 px, so 44x44 passes); at 1440x960 it is outside
`.page-header-actions`. The filter-active panel adds the secondary
"Aramayı temizle"; the error panel adds "Tekrar dene".

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
|------|--------|-----------|--------------|--------|-----------|----------|---------|-------|
| R43-A-populated-390x844 | CAPTURED | H: Yeni ürün | H: Yeni ürün | H yes | H yes | H yes | H no/no |  |
| R43-A-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R43-A-empty-390x844 | CAPTURED | H: Yeni ürün; P(servora-empty-state): — | H: Yeni ürün; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-A-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-A-loading-390x844 | CAPTURED | H: Yeni ürün; P(product-results): — | H: Yeni ürün; P(product-results): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-A-loading-1440x960 | CAPTURED | H: —; P(product-results): — | H: —; P(product-results): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-A-error-390x844 | CAPTURED | H: Yeni ürün; P(servora-result-state): Tekrar dene | H: Yeni ürün; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-A-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-A-filter-active-390x844 | CAPTURED | H: Yeni ürün; P(servora-empty-state): Aramayı temizle | H: Yeni ürün; P(servora-empty-state): Aramayı temizle | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |
| R43-A-filter-active-1440x960 | CAPTURED | H: —; P(servora-empty-state): Aramayı temizle | H: —; P(servora-empty-state): Aramayı temizle | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |
| R43-M-populated-390x844 | CAPTURED | H: Yeni ürün | H: Yeni ürün | H yes | H yes | H yes | H no/no |  |
| R43-M-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R43-M-empty-390x844 | CAPTURED | H: Yeni ürün; P(servora-empty-state): — | H: Yeni ürün; P(servora-empty-state): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-M-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-M-loading-390x844 | CAPTURED | H: Yeni ürün; P(product-results): — | H: Yeni ürün; P(product-results): — | H yes / P n/a | H yes / P n/a | H yes / P n/a | H no/no / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-M-loading-1440x960 | CAPTURED | H: —; P(product-results): — | H: —; P(product-results): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-M-error-390x844 | CAPTURED | H: Yeni ürün; P(servora-result-state): Tekrar dene | H: Yeni ürün; P(servora-result-state): Tekrar dene | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-M-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-M-filter-active-390x844 | CAPTURED | H: Yeni ürün; P(servora-empty-state): Aramayı temizle | H: Yeni ürün; P(servora-empty-state): Aramayı temizle | H yes / P yes | H yes / P yes | H yes / P yes | H no/no / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |
| R43-M-filter-active-1440x960 | CAPTURED | H: —; P(servora-empty-state): Aramayı temizle | H: —; P(servora-empty-state): Aramayı temizle | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |
| R43-S-populated-390x844 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R43-S-populated-1440x960 | CAPTURED | H: — | H: — | H n/a | H n/a | H n/a | H n/a |  |
| R43-S-empty-390x844 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-S-empty-1440x960 | CAPTURED | H: —; P(servora-empty-state): — | H: —; P(servora-empty-state): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel [data-servora-empty-state="true"] text "Henüz ürün kaydı yok Ürünler eklendiğinde katalog burada görünecek." |
| R43-S-loading-390x844 | CAPTURED | H: —; P(product-results): — | H: —; P(product-results): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-S-loading-1440x960 | CAPTURED | H: —; P(product-results): — | H: —; P(product-results): — | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | H n/a / P n/a | panel main.product-workspace .product-results[aria-busy="true"] text "Ürünler yükleniyor" |
| R43-S-error-390x844 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-S-error-1440x960 | CAPTURED | H: —; P(servora-result-state): Tekrar dene | H: —; P(servora-result-state): Tekrar dene | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-result-state="true"] text "Ürünler yüklenemedi Ürünler yüklenemedi. Tekrar dene" |
| R43-S-filter-active-390x844 | CAPTURED | H: —; P(servora-empty-state): Aramayı temizle | H: —; P(servora-empty-state): Aramayı temizle | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |
| R43-S-filter-active-1440x960 | CAPTURED | H: —; P(servora-empty-state): Aramayı temizle | H: —; P(servora-empty-state): Aramayı temizle | H n/a / P yes | H n/a / P yes | H n/a / P yes | H n/a / P no/no | panel [data-servora-empty-state="true"] text "Filtrelere uygun ürün bulunamadı Arama metnini değiştirin. Aramayı temizle" |

## Appendix A — header/panel control inventory at 390x844

Every visible control in the page header and in the empty/error/loading panel
for the first 390x844 probe of each row/state. Kind is derived from the class
(`primary-button`, `secondary-button`, otherwise link/plain).

| Row | State | Region | Label | Class | Kind | Disabled | Height (px) |
|-----|-------|--------|-------|-------|------|----------|-------------|
| R19-S | role-gated | panel .servora-result-state | İşlere dön | secondary-button | secondary | no | 47.8 |
| R02-A | populated | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-A | empty | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-A | loading | header | Kişisel plan ekle | primary-button page-create-action | primary | yes | 47.8 |
| R02-A | error | header | Kişisel plan ekle | primary-button page-create-action | primary | yes | 47.8 |
| R02-A | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R02-A | filter-active | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-M | populated | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-M | empty | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-M | loading | header | Kişisel plan ekle | primary-button page-create-action | primary | yes | 47.8 |
| R02-M | error | header | Kişisel plan ekle | primary-button page-create-action | primary | yes | 47.8 |
| R02-M | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R02-M | filter-active | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-S | populated | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-S | empty | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-S | loading | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-S | error | header | Kişisel plan ekle | primary-button page-create-action | primary | no | 47.8 |
| R02-S | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R23-A | populated | header | Kullanıcı oluştur | primary-button compact-button | primary | no | 43.6 |
| R23-A | empty | header | Kullanıcı oluştur | primary-button compact-button | primary | no | 43.6 |
| R23-A | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R23-A | filter-active | header | Kullanıcı oluştur | primary-button compact-button | primary | no | 43.6 |
| R36-A | populated | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-A | populated | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-A | empty | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-A | empty | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-A | loading | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-A | loading | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-A | error | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-A | error | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-A | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R36-A | filter-active | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-A | filter-active | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-A | filter-active | panel .servora-empty-state | Filtreleri temizle | secondary-button | secondary | no | 47.8 |
| R36-M | populated | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-M | populated | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-M | empty | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-M | empty | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-M | loading | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-M | loading | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-M | error | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-M | error | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-M | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R36-M | filter-active | header | Olası mükerrerler | secondary-button | secondary | no | 47.8 |
| R36-M | filter-active | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-M | filter-active | panel .servora-empty-state | Filtreleri temizle | secondary-button | secondary | no | 47.8 |
| R36-S | populated | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-S | empty | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-S | loading | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-S | error | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-S | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R36-S | filter-active | header | Yeni müşteri | primary-button compact-button page-create-action | primary | no | 43.6 |
| R36-S | filter-active | panel .servora-empty-state | Filtreleri temizle | secondary-button | secondary | no | 47.8 |
| R37-A | populated | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | populated | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-A | empty | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | empty | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-A | loading | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | loading | header | Yenile | secondary-button | secondary | yes | 47.8 |
| R37-A | error | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | error | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-A | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R37-A | filter-active | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | filter-active | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-A | next-page | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-A | next-page | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-M | populated | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | populated | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-M | empty | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | empty | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-M | loading | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | loading | header | Yenile | secondary-button | secondary | yes | 47.8 |
| R37-M | error | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | error | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-M | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R37-M | filter-active | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | filter-active | header | Yenile | secondary-button | secondary | no | 47.8 |
| R37-M | next-page | header | İnceleme kayıtları | secondary-button | secondary | no | 47.8 |
| R37-M | next-page | header | Yenile | secondary-button | secondary | no | 47.8 |
| R43-A | populated | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-A | empty | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-A | loading | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-A | error | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-A | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R43-A | filter-active | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-A | filter-active | panel .servora-empty-state | Aramayı temizle | secondary-button | secondary | no | 47.8 |
| R43-M | populated | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-M | empty | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-M | loading | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-M | error | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-M | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R43-M | filter-active | header | Yeni ürün | primary-button compact-button product-create-link page-create-action | primary | no | 44.0 |
| R43-M | filter-active | panel .servora-empty-state | Aramayı temizle | secondary-button | secondary | no | 47.8 |
| R43-S | error | panel .servora-result-state | Tekrar dene | secondary-button | secondary | no | 47.8 |
| R43-S | filter-active | panel .servora-empty-state | Aramayı temizle | secondary-button | secondary | no | 47.8 |

## Appendix B — NOT_APPLICABLE and role-gated cases

| Case | Status | Reason | Source |
| --- | --- | --- | --- |
| R02-S-filter-active-390x844 | NOT_APPLICABLE_FOR_HARNESS | STAFF has no personnel filter, so no filter-active state exists | `web/src/calendar/CalendarPage.tsx:860-869` |
| R02-S-filter-active-1440x960 | NOT_APPLICABLE_FOR_HARNESS | same | `web/src/calendar/CalendarPage.tsx:860-869` |
| R19-S (all five viewports) | CAPTURED (role-gated) | Route access denies STAFF before the page renders; ForbiddenView shows "Erişim yetkiniz yok" + secondary "İşlere dön" | `web/src/shell/route-access.ts:43-53`, `web/src/AppRouter.tsx:387` |

## Appendix C — per-case raw artifacts

For the verify run, each case has these files under
`web/.ui-evidence/p01-final-e-verify/<row>/`:

- `<role>-<state>[-text200]-<width>x<height>-full.png`
- `<role>-<state>[-text200]-<width>x<height>-viewport.png`
- `<role>-<state>[-text200]-<width>x<height>-probe.json`
- `<role>-<state>[-text200]-<width>x<height>-e.json`

F16 uses the same naming under `web/.ui-evidence/p01-final-e-verify-f16/F16/`.
