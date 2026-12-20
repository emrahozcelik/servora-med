# UI-009 / P-01 / Final C2 — Shared Mobile `.form-actions` Column Default Evidence

## Source Commits

- **Baseline (`before/`, `before-delta/`, `regression-s3b-before/`):** `125831b` (current `main` incl. `#643` PEOPLE-001)
- **Implementation (`after/`, `after-delta/`, `regression-s3b-after/`):** `c588849178e0b30e45e5183900814a414401f833`
- **Untouched core S3-B harness:** `web/scripts/ui-009-s3b-audit.mjs`, `web/scripts/ui-009-s3b-fixtures.mjs`

## Permanent Release & Archive Integrity

- **Permanent GitHub Release tag:** `ui-009-p01-final-c2-evidence-c588849`
- **Archive download URL:** `https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-final-c2-evidence-c588849/p01-final-c2-before-after.zip`
- **Archive SHA-256:** `a6e30922de8d7da4fd848c2532147fc4c0d04c0343edf96464df4f4a4f9da04a`
- **Raw files verified across all 6 bundles:** `4934 / 4934` (`100%` SHA-256 manifest match, `0` missing, `0` mismatches)
  - `before/`: `320 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`1600 / 1600` files verified)
  - `after/`: `320 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`1600 / 1600` files verified)
  - `before-delta/` (`C2-F12`, `C2-F34`, `C2-F41-CONTACT`): `39 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`195 / 195` files verified)
  - `after-delta/` (`C2-F12`, `C2-F34`, `C2-F41-CONTACT`): `39 CAPTURED, 0 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`195 / 195` files verified)
  - `regression-s3b-before/`: `224 CAPTURED, 24 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`672 / 672` files verified)
  - `regression-s3b-after/`: `224 CAPTURED, 24 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` (`672 / 672` files verified)

## Delta Merge & Consumer Mapping Methodology

- Existing `4544` core raw files (`before/`, `after/`, `regression-s3b-before/`, `regression-s3b-after/`) were preserved untouched on disk.
- Three targeted delta rows (`C2-F12` `/staff/:id` `StaffProfileEditView`, `C2-F34` `StaffConfidentialNotesSection`, and `C2-F41-CONTACT` nested `MeetingDetails` inline `Yeni ilgili kişi ekle`, `3 × 13 = 39` cases) were captured cleanly on `125831b` (`before-delta/`) and `c588849` (`after-delta/`), returning `39 / 39` `PASS` (`0` new P3s, `0` regressions) and merged into `measurements.json` (`320 + 39 = 359` targeted pairs).
- All `26 / 26` `.form-actions` JSX consumers on `125831b` / `c588849` are classified in `inventory.json` without mislabeling unmeasured variants:
  - `18` `direct`: directly measured in Final C2 (`C2-F02`, `C2-F04`, `C2-F08C`, `C2-F09`, `C2-F10`, `C2-F12`, `C2-F13`, `C2-F22`, `C2-F31`, `C2-F32`, `C2-F34`, `C2-F35`, `C2-F35-KAPAT`, `C2-F36`, `C2-F41`, `C2-F41-CONTACT`, `C2-F42`, `C2-F44`).
  - `8` `equivalent`: unmeasured surfaces mapped with explicit CSS/DOM equivalence (`F03` `SaleCreate.tsx:268`, `F01` `SalesMeetingCreate.tsx:341`, `F05` `GeneralTaskCreate.tsx:276`, `F07` `FollowUpCreatePage.tsx:681`, `F21` `CustomerDetail.tsx:183`, `F06` `WeeklyReportCreate.tsx:400,578`, `F20` `CustomerEnrichmentForm.tsx:21`).
  - Non-`.form-actions` regression rows (`C2-F11` `UserDetailView` and `C2-R07` `.profile-photo-actions`) are documented separately in `nonFormActionsRegressionRows`.

## P2-1 & P2-2 Verification Summary

- **P2-1 (`rem` threshold equivalence):** Flipped global `@media (max-width: 720px) .form-actions` default to `column`, preserved functional `40rem` / `30rem` rules for `>= 20px` browser default font sizes, removed redundant `720px` overrides, updated `DESIGN.md` & CSS contract tests, and verified `99 / 99` CDP `Page.setFontSizes` (`16 / 20 / 24 / 32px`) threshold cases (`0` regressions).
- **P2-2 (Verdict separation across `359` targeted pairs):**
  - `PASS`: `314` (`275` core + `39` delta)
  - `IMPROVED_TO_PASS`: `4` (`C2-F35-open-text200-{390x844,720x844}` and `C2-F35-KAPAT-open-text200-{390x844,720x844}`, where `flex-direction` flipped `column-reverse -> column` and `text200` heights already met `>= 44px`)
  - `BASELINE_P3_UNCHANGED`: `41` (`C2-F09: 8`, `C2-F13: 8`, `C2-F32: 2`, `C2-F35: 10`, `C2-F35-KAPAT: 10`, `C2-FS-F09: 1`, `C2-FS-F32: 1`, `C2-R07: 1`; reconciled with v1 `36` baseline scenarios incl. `C2-F22` bottom-scroll overlap in PR #637 for Final D tracking)
  - `FAIL` (new regressions vs baseline): `0`

## PEOPLE-001 (`#643`) & S3-B Regression Verification

- Verified `C2-R07` (`.profile-photo-actions`), `C2-F11` (`UserDetailView`), `C2-F12` (`StaffProfileEditView`), and S3-B `R07-A/M/S` (`6` captured, `12` NA, `0` new regressions).
- Verified `224 / 224` captured S3-B regression pairs (`R07, R25, R20, R21, F31, F32, F35, F41, F42, F44`) with `0` probe regressions.
