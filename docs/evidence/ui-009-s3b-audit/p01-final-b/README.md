# UI-009 / P-01 / Final B — Responsive Action Groups Evidence

- Baseline commit: `98e8a49b6ead1b2c8cb2a6f4419077eaa4f0cc43`
- Implementation commit: `4b82358c7cc01131d4983a9381cf4740c1e18c2c`
- Archive SHA-256: `3cd4f93b6a89f1dbd42e5253d1ea966a8a545dcb4913f8d3f16bd46f88731746`

## Scope
- `F08` (`ProductForm` create & edit, `ADMIN` & `MANAGER`): `.product-form .form-actions { flex-direction: column; }` inside `@media (max-width: 720px)`, scoped `.product-form .form-actions .compact-button { min-height: var(--control-height); }`, and top/bottom scroll clearance for sticky/fixed navigation.
- `F10` (`UserCreateForm`, `ADMIN`): `.people-form .form-actions { flex-direction: column; }` inside `@media (max-width: 720px)`, scoped `.people-form .form-actions .compact-button { min-height: var(--control-height); }`, and top/bottom scroll clearance.
- `F44` (`StaffOffboardingWorkflow` drawer, `ADMIN`): `.offboarding-form .form-actions { flex-direction: column; }` inside `@media (max-width: 720px)` (preserving destructive confirmation, responsibility transfer, and 3-request `clientActionId` retry identity across `SUCCESS` and `UNCERTAIN` outcomes).
- `F11` (`UserDetailView` — verification only, untouched): verified across all 10 widths + `200%` text scale.
- `F42` (`SaleDeliveryAttemptDrawer` — intermediate width & threshold verification only, untouched): verified across all 10 widths (`480/481` `column`, `720/721` `column → row`) + `200%` text scale (`ADMIN` & `MANAGER`).

## Verification Summary
- `before/` (`98e8a49`): `285/285` `CAPTURED` (`1608/1608` files SHA-256 verified), reproducing `641–720px` `column-reverse` on `F08C` (`ADMIN` & `MANAGER`), `F08E` (`ADMIN` & `MANAGER`), `F10`, and `F44B`, `< 44px` (`43.59px`) `.compact-button` targets on `F08C`/`F08E`/`F10`, and mobile bottom-nav overlap on `F08C`/`F08E`/`F10`.
- `after/` (`4b82358`, `S3B_ASSERT_VISIBLE=1`): `285/285` `CAPTURED`, `0 BLOCKED` (`1608/1608` files SHA-256 verified):
  - `279` `MEASURED` cases (`zeroEmptyMeasuredButtons: true`, `allVisualMatchesDom: true`, `allTargets44Pass: true`, `allHitTestsPass: true`, `allTabMatchesDom: true`, `maxDocOverflow: 0`, `maxSurfaceOverflow: 0`, `anyNavOverlap: false`, `anyTopBarOverlap: false`).
  - `6` `NOT_APPLICABLE` cases (`F44B` `pending` / `pending-text200`: `StaffOffboardingWorkflow` intentionally renders 0 action buttons during submitting/reconciling lock; overflow remains `0`).
  - `F44` 3-request retry identity (`10/10` cases: `6` `SUCCESS` with `parseOffboardingResponse`-compliant `{ status: 'OFFBOARDED', targetUserId, planHash, summary }`, `4` `UNCERTAIN` with `409 ACTION_IN_PROGRESS` remaining in `retry-ready`): `allTested: true`, `allDistinctThreeRequests: true` (`initialExecute`, `autoReconciliation`, `userRetry`), `allClientActionIdsMatch: true`, `allDecisionsMatch: true`, `allBodyHashesMatch: true`, `allPreserved: true`.
  - `F44` `open-ready` & `open-confirm` Tab/Shift+Tab (`13/13` cases): `allForwardTabPresent: true`, `allReverseTabPresent: true`, `allTabMatchesDom: true`.
  - `F08` `MANAGER` role (`56/56` `F08C-M` + `F08E-M` cases): `allVisualMatchesDom: true`, `allTargets44Pass: true`, `allHitTestsPass: true`, `anyNavOverlap: false`.
- `regression-f36/` (`4b82358`, `S3B_ASSERT_VISIBLE=1`): `12/12` `CAPTURED`, `0 BLOCKED` (`64/64` files SHA-256 verified).
- `regression-s3b/` (`4b82358`, `--rows R22,F31,F40,F41,F42,F44`): `376/376` `CAPTURED` (`4 NOT_APPLICABLE_FOR_HARNESS`), `0 BLOCKED` (`1128/1128` files SHA-256 verified).
- Total local evidence files SHA-256 verified: `4408/4408`.

## Incremental Evidence Merge Methodology
The final `285`-case `before/` (`98e8a49`) and `after/` (`4b82358`) bundles were assembled incrementally without re-running valid rows:
1. The `180` previously captured valid cases (`F08C-A` `38`, `F08E-A` `38`, `F10-A` `38`, `F11B-A` `20`, `F42B-A` `38`, `F42B-M` `8`) were preserved verbatim.
2. Clean `105`-case delta captures (`before-delta/` on `98e8a49`, `after-delta/` on `4b82358`) were run for `--rows F44B,F08C-M,F08E-M` (`49` `F44B-A` cases including 3-request retry identity + `NOT_APPLICABLE` pending + `open-ready`/`open-confirm` Tab/Shift+Tab, plus `28` `F08C-M` and `28` `F08E-M` `MANAGER` cases).
3. Superseded `F44B-A` directories and manifest entries were replaced with the `before-delta/` / `after-delta/` outputs, `F08C-M` and `F08E-M` were appended to the manifests, and all `4408/4408` local files (`1608` `before/` + `1608` `after/` + `64` `regression-f36/` + `1128` `regression-s3b/`) were SHA-256 verified against their manifest digests.

The linked ZIP contains `before/` (`1608` files + `manifest.json`), `after/` (`1608` files + `manifest.json`), `regression-f36/manifest.json`, `regression-s3b/manifest.json`, `capture-final-b.mjs`, `measurements.json`, and `summary.json`; the `1192` raw files of the `regression-f36/` and `regression-s3b/` runs are omitted from the ZIP (all `4408` local files were verified against their manifest SHA-256 digests locally). [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-final-b-evidence-4b82358/p01-final-b-before-after.zip)

## Shared-selector regression: R27 / F12 / F34 (added in review)
`.people-form` is also the page class of `StaffProfileEditView` (`web/src/StaffProfiles.tsx:238`, F12), which embeds `StaffConfidentialNotesSection` (F34). The new `.people-form .form-actions .compact-button` target rule and the `.people-form` scroll-clearance rules therefore also apply to R27. F11 (`UserDetailView`) is likewise inside `.people-form`: its markup is unchanged, but the new CSS applies and was verified above.

- Command (frozen harness, no harness change): `cd web && S3B_OUT=.ui-evidence/final-b-r27/<side> node scripts/ui-009-s3b-audit.mjs --rows R27,F34`.
- `before` on `98e8a49`, `after` on PR head `77a730b` (only `web/src/styles.css` differs under `web/`): each `66` cases, `50` `CAPTURED`, `16` `NOT_APPLICABLE_FOR_HARNESS`, `0` `BLOCKED`. Manifests with file SHA-256 digests: [before](regression-r27/before-manifest.json), [after](regression-r27/after-manifest.json). Raw PNG/probe files stay local, as for `regression-f36/` and `regression-s3b/`.
- [Comparison](regression-r27/comparison.txt) ([script](regression-r27/compare-probes.py)): the only change in all `66` case pairs is that `Profili kaydet` / `Kaydediliyor…` (F12) and `Not ekle` / `Ekleniyor…` (F34) are no longer below `44` CSS px (`43.59` → `≥44`) in the `40` ADMIN/MANAGER cases where they render. Tab sequence, document overflow and the STAFF rows (`R27-S`, `R27-X`) are unchanged. A side-by-side `390×844` full-page view was inspected: no other visible difference.
- Out of scope and unchanged: desktop shell `Yeni iş` remains `43.59` CSS px (shell / P-14 protected), the same on both sides.
