# UI-009 P-01 Final E — delta coverage cases

This file records the delta Final E capture: one loader
(`docs/evidence/ui-009-s3b-audit/p01-final-e/capture-final-e-delta.mjs`) that
extends the frozen S3-B harness (`web/scripts/ui-009-s3b-audit.mjs`) through a
`node:module` `registerHooks` load hook without editing the harness or fixtures.
Raw output lives under `web/.ui-evidence/p01-final-e-delta/` (gitignored).

Status vocabulary in this file is only **CAPTURED** and
**NOT_APPLICABLE_FOR_HARNESS**. No case is judged PASS or FAIL here; the probe
records observations.

## Run context

| Item | Value |
| --- | --- |
| Base commit | `a158d09c63ad95bf71339eb702f299c93230e58e` |
| Run 2 (UTC) | `2026-12-09T20:23:35.564Z` |
| Harness SHA-256 (audit) | `64fe28dfc842da5eb60548fdb59c44073704988da21a0243938368d0a0b08754` |
| Harness SHA-256 (fixtures) | `0ce91ecd969c0516f24c27054d97fb3c377248e4d9133a2ff8cf7cc730776b59` |
| `delta-measurements.json` SHA-256 (Run 1 = Run 2) | `e45968f90ec29af49d07df86bd840768680368dfa21de7fdbad0d57872c93fb9` |
| Node / Playwright / Chromium | `v22.23.3` / `1.55.1` / `140.0.7339.186` |
| Viewports | Forms (`E-F04`, `E-F07`): `320x800`, `390x844`, `720x844`, `1440x960`, plus `200%` text at `390x844`; List (`E-R37`): `390x844`, `1440x960` |

Exact run command:

```bash
cd web && rm -rf <abs>/web/.ui-evidence/p01-final-e-delta && \
  PATH=/opt/homebrew/opt/node@22/bin:$PATH \
  S3B_OUT=<abs>/web/.ui-evidence/p01-final-e-delta \
  node --import <abs>/docs/evidence/ui-009-s3b-audit/p01-final-e/capture-final-e-delta.mjs \
  scripts/ui-009-s3b-audit.mjs --rows E-F04,E-F07,E-R37
```

Observed output (Run 1 and Run 2):

```text
S3-B capture complete: 29 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED (out: .../web/.ui-evidence/p01-final-e-delta)
```

Across all 3 row groups (7 role rows, 29 cases): **29 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED**.
Every probe recorded `docOverflow: 0`, `allTargets44: true`, `allHitTests: true`,
`anyNavOverlap: false`, `anyTopBarOverlap: false`, and `tabOrderOk: true` /
`traversalOrderMatchesDom: true`.

## Stubbed endpoints

| Method | Path | Response used | Case |
| --- | --- | --- | --- |
| POST | `/api/job-cards/customer-schedule/evaluate` | 200 `{ level: "CLEAR", safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null }` | `E-F04`, `E-F07` |
| POST | `/api/job-cards/available-slots` | 200 `{ slots: [] }` | `E-F04` |
| POST | `/api/job-cards/available-slots` | 200 `{ slots: [3 ISO slots across 2026-11-12 and 2026-11-13] }` | `E-F07` |
| GET | `/api/job-cards/<SALES_MEETING_ID>/follow-up-suggestion` | 200 `{ scheduledAt: "2026-11-12T10:00:00.000Z", type: "SALES_MEETING", assignedTo: <STAFF_ID>, followUpInstructions, evaluation }` | `E-F07` |
| GET | `/api/customers/duplicate-candidates` | 200 2-item page (`READY` + `OVER_BUDGET`) with `page.nextCursor: "cursor-2"`, `exhausted: false` | `E-R37` |

## 1. E-F04: F04 DeliveryCreateView (`/jobs/new-delivery`, submit enabled)

Through the real UI (`CustomerSearchSelect`, `#delivery-assignee`, `ProductSelect`),
a customer and product are selected so the primary `"Teslimat oluştur"` button is
enabled (`primaryDisabledCount: 0`) without submitting (`web/src/DeliveryCreate.tsx`).

| Case | Status | DOM order | Visual order | Tab ok | Min 44x44 | Hit-test | Nav/top | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-F04-A-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 288x47.75 |
| E-F04-A-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 358x47.75 |
| E-F04-A-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 688x47.75 |
| E-F04-A-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex row (expected row); min 112x47.75 |
| E-F04-A-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 326x88; text 200% |
| E-F04-M-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 288x47.75 |
| E-F04-M-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 358x47.75 |
| E-F04-M-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 688x47.75 |
| E-F04-M-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex row (expected row); min 112x47.75 |
| E-F04-M-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 326x88; text 200% |
| E-F04-S-open-320x800 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 288x47.75 |
| E-F04-S-open-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 358x47.75 |
| E-F04-S-open-720x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 688x47.75 |
| E-F04-S-open-1440x960 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex row (expected row); min 112x47.75 |
| E-F04-S-open-text200-390x844 | CAPTURED | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | yes | yes | yes | no/no | primary: Teslimat oluştur (enabled); secondary: Vazgeç; flex column (expected column); min 326x88; text 200% |

## 2. E-F07: F07 FollowUpCreatePage (`/jobs/new-follow-up`, non-empty slots)

Loads `/jobs/new-follow-up?source=80000000-0000-4000-8000-000000000003` with
`POST /api/job-cards/available-slots` returning 3 slots (`{ startsAt, endsAt }`).
Records both the form footer (`form.task-form.follow-up-form .form-actions`) and
the slot strip (`section.available-slots-notice`, `AvailableSlotsNotice`).

| Case | Status | Footer DOM order | Footer visual order | Footer Tab ok | Footer Min 44x44 | Footer Hit-test | Footer Nav/top | Slot Tab ok | Slot Min 44x44 | Slot Hit-test | Slot Nav/top | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-F07-A-open-320x800 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 288x47.75; slots=3, min 68x44 |
| E-F07-A-open-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 358x47.75; slots=3, min 68x44 |
| E-F07-A-open-720x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 672x47.75; slots=3, min 68x44 |
| E-F07-A-open-1440x960 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex row (expected row), min 112x47.75; slots=3, min 68x44 |
| E-F07-A-open-text200-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 326x88; slots=3, min 136x88; text 200% |
| E-F07-M-open-320x800 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 288x47.75; slots=3, min 68x44 |
| E-F07-M-open-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 358x47.75; slots=3, min 68x44 |
| E-F07-M-open-720x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 672x47.75; slots=3, min 68x44 |
| E-F07-M-open-1440x960 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex row (expected row), min 112x47.75; slots=3, min 68x44 |
| E-F07-M-open-text200-390x844 | CAPTURED | Vazgeç → Takip işini oluştur | Vazgeç → Takip işini oluştur | yes | yes | yes | no/no | yes | yes | yes | no/no | footer flex column (expected column), min 326x88; slots=3, min 136x88; text 200% |

## 3. E-R37: DuplicateCustomers (`/customers/duplicate-candidates`, mixed `READY` + `OVER_BUDGET` + `nextCursor`)

Mixes a `READY` candidate (2 `"Bu müşterinin adayları"` links + 1 `"İki müşteriyi karşılaştır"` link)
and an `OVER_BUDGET` candidate (2 `"Bu müşterinin adayları"` links + `.duplicate-warning`, no compare link),
with `page.nextCursor: "cursor-2"` rendering `"Sonraki sayfa"` (`web/src/DuplicateCustomers.tsx:71-79`).
Keyboard `Tab` traversal starts from the page heading (`main.duplicate-workspace .page-header h1`)
and visits all row controls and pagination in DOM order with `:focus-visible` and arrival rects recorded.

| Case | Status | Rows (controls) | Min 44x44 | Hit-test | Nav/top | Tab order matches DOM | Focus-visible | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E-R37-A-mixed-next-page-390x844 | CAPTURED | 2 (5 row controls + 1 pagination) | yes (row min 151.39x44; pg min 129.11x47.75) | yes | no/no | yes (6/6) | yes | READY + OVER_BUDGET; nextCursor=cursor-2 |
| E-R37-A-mixed-next-page-1440x960 | CAPTURED | 2 (5 row controls + 1 pagination) | yes (row min 151.39x44; pg min 129.11x47.75) | yes | no/no | yes (6/6) | yes | READY + OVER_BUDGET; nextCursor=cursor-2 |
| E-R37-M-mixed-next-page-390x844 | CAPTURED | 2 (5 row controls + 1 pagination) | yes (row min 151.39x44; pg min 129.11x47.75) | yes | no/no | yes (6/6) | yes | READY + OVER_BUDGET; nextCursor=cursor-2 |
| E-R37-M-mixed-next-page-1440x960 | CAPTURED | 2 (5 row controls + 1 pagination) | yes (row min 151.39x44; pg min 129.11x47.75) | yes | no/no | yes (6/6) | yes | READY + OVER_BUDGET; nextCursor=cursor-2 |
