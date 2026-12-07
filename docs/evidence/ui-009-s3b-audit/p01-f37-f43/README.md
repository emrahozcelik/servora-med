# P-01 / F37 & F43 staff decision drawers (`StaffChangeRequestAction` & `PastStartAcknowledgementDrawer`)

F37 (`StaffChangeRequestAction` in `web/src/jobs/ChangeRequests.tsx:221`) and F43 (`PastStartAcknowledgementDrawer` in `web/src/jobs/PastStartAcknowledgementDrawer.tsx:154`) now opt into `review-buttons--dom-order` so visual and Tab/DOM action order match on both mobile and desktop. In addition, `.past-start-acknowledgement-form .review-buttons button` joins the sibling drawer form rule in `web/src/styles.css:4109-4115` (`min-height: var(--control-height)`), preventing `Onayla ve devam et` (`compact-button`) from dropping to `43.59375px` (`< 44` CSS px) when it wraps onto its own row at `1440×960`.

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `e5548145c75a42e56e0da4c07317e871ce2669ec` | 4 | `4 CAPTURED, 0 BLOCKED` |
| After (targeted) | `3d902af66e88e647fba43f994148bd3b6c629bc6` | 4 | `4 CAPTURED, 0 BLOCKED` |
| Full F37/F43 S3-B run | `3d902af66e88e647fba43f994148bd3b6c629bc6` | 58 | `56 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`e554814`) visual order | After (`3d902af`) visual order | Tab / DOM order | Initial focus |
| --- | --- | --- | --- | --- |
| `F37-S-open-390x844` (`StaffChangeRequestAction`, mobile) | Öneriyi gönder → Vazgeç | Vazgeç → Öneriyi gönder | Vazgeç → Öneriyi gönder | Formu kapat |
| `F37-S-open-1440x960` (`StaffChangeRequestAction`, desktop) | Öneriyi gönder → Vazgeç | Vazgeç → Öneriyi gönder | Vazgeç → Öneriyi gönder | Formu kapat |
| `F43-S-open-390x844` (`PastStartAcknowledgementDrawer`, mobile) | Onayla ve devam et → Saati şimdiye / geleceğe al → Vazgeç | Saati şimdiye / geleceğe al → Vazgeç → Onayla ve devam et | Saati şimdiye / geleceğe al → Vazgeç → Onayla ve devam et | Formu kapat |
| `F43-S-open-1440x960` (`PastStartAcknowledgementDrawer`, desktop) | Onayla ve devam et → Saati şimdiye / geleceğe al → Vazgeç | Saati şimdiye / geleceğe al → Vazgeç → Onayla ve devam et | Saati şimdiye / geleceğe al → Vazgeç → Onayla ve devam et | Formu kapat |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df…`, `fixtures: 0ce91ecd…`). In all four targeted cases before and after, initial focus lands on `Formu kapat`, `Tab` and `Shift+Tab` move through the footer buttons in DOM order with visible `solid` focus outlines, all targets measure at least `44 × 44` CSS px (`44`–`47.75` px), and form/document horizontal overflow is `0`.

Local pre-checks on `3d902af`: targeted Vitest (`8/8` files, `168/168` tests), full web Vitest (`301/301` files, `4076/4076` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), and `focus-target-geometry.mjs` passed.

## Rendered evidence

The linked ZIP contains the four before/after Chromium visual pairs (`before/` 24 files + manifest, `after/` 24 files + manifest), `full-after/manifest.json` (the 168 raw files of the full `--rows F37,F43` regression run are omitted from the ZIP; all 216 local files were SHA-256 verified against their manifests), `capture-footer.mjs`, and `measurements.json`. [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f37-f43-evidence-3d902af/p01-f37-f43-before-after.zip)

SHA-256 `58227b39edc78b2f03a72cf65a7332d34a0b192d8d068ee5db44fa5ffc174a29`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/f37-f43-full node web/scripts/ui-009-s3b-audit.mjs --rows F37,F43
S3B_OUT=/absolute/evidence/f37-f43-footer node --import /absolute/path/capture-footer.mjs web/scripts/ui-009-s3b-audit.mjs --rows F37,F43
```

The supplemental loader is [capture-footer.mjs](capture-footer.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
