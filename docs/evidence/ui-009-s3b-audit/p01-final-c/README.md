# UI-009 / P-01 / Final C — SaleCreate Action Order Evidence

- Baseline commit: `085b993dc9fe3f332bead24b2ad274bd36974f72` (Merge PR [#642](https://github.com/emrahozcelik/servora-med/pull/642))
- Implementation commit: `265c602b79bbcab8e5b9437779a9db3867b35b8d`
- Release: [ui-009-p01-final-c-evidence-265c602](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-final-c-evidence-265c602) ([Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-final-c-evidence-265c602/p01-final-c-before-after.zip))
- Archive SHA-256: `90e1b024abf5923a456f28ee9e6d2144ce5482188546f93836ccf01e8408e40f`

## Scope
- `F02` / `R20` (`VisitSaleCreateScreen`, `/jobs/:jobCardId/new-sale`, `ADMIN` / `MANAGER` / `STAFF`): reordered `.form-actions` buttons in `web/src/SaleCreate.tsx:144-145` to `Vazgeç` (`type="button"`) → `Satış kaydını oluştur` (`type="submit"`).
- `F03` / `R21` (`StandaloneSaleCreateScreen`, `/jobs/new-sale`, `ADMIN` / `MANAGER` / `STAFF`): reordered `.form-actions` buttons in `web/src/SaleCreate.tsx:268-272` to `Vazgeç` (`type="button"`) → `Satış kaydını oluştur` (`type="submit"`).
- Preserved existing business logic, disabled/pending gates, `503` ambiguous state (`Özgün isteği tekrar dene`), `clientActionId` retry identity, and CSS (`.task-form .form-actions { flex-direction: column; }` under `@media (max-width: 720px)`).

## Commands
- Frozen S3-B regression (`before` on `085b993`, `after` on `265c602`):
  `cd web && S3B_OUT=<out> node scripts/ui-009-s3b-audit.mjs --rows R20,R21`
- Targeted Final C capture (`before` on `085b993`, `after` on `265c602` with `S3B_ASSERT_VISIBLE=1`):
  `cd web && S3B_OUT=<out> S3B_ASSERT_VISIBLE=1 node --import <path>/capture-final-c.mjs scripts/ui-009-s3b-audit.mjs --rows F02C-A,F02C-M,F02C-S,F03C-A,F03C-M,F03C-S`

## Verification Summary
- `before/` (`085b993`): `120/120` `CAPTURED`, `0 BLOCKED` (`690/690` files SHA-256 verified), capturing baseline `['Satış kaydını oluştur', 'Vazgeç']` order (`['Kaydediliyor…', 'Vazgeç']` in `submit-pending`).
- `after/` (`265c602`, `S3B_ASSERT_VISIBLE=1`): `120/120` `CAPTURED`, `0 BLOCKED` (`690/690` files SHA-256 verified):
  - `114` `MEASURED` cases (`zeroEmptyMeasuredButtons: true`, `allVisualMatchesDom: true`, `allDomOrderVazgecFirst: true`, `allTargets44Pass: true`, `allHitTestsPass: true`, `allTabMatchesDom: true`, `maxDocOverflow: 0`, `maxSurfaceOverflow: 0`, `anyNavOverlap: false`, `anyTopBarOverlap: false`).
  - `6` `NOT_APPLICABLE` cases (`F02C-A/M/S` `not-eligible` at `390×844` and `1440×960`): `SaleCreateScreen` (`web/src/SaleCreate.tsx:108-113`) renders an ineligible notice without `.form-actions` when `context.eligible` is `false`.
  - `18/18` `server-error` retry identity checks (`F02C` & `F03C` across `ADMIN`, `MANAGER`, `STAFF` at `390×844`, `1440×960`, `text200-390×844`): `allTested: true`, `allTwoRequests: true`, `allClientActionIdsMatch: true`, `allBodyHashesMatch: true`, `allPreserved: true`.
- `regression-s3b-before/` (`085b993`) & `regression-s3b-after/` (`265c602`): each `78/78` `CAPTURED`, `0 NOT_APPLICABLE_FOR_HARNESS`, `0 BLOCKED` (`234/234` files SHA-256 verified per side).
- Total local evidence files SHA-256 verified: `1848/1848`.
