# P-01 / F41 & F42 mobile form drawer actions (`MeetingDetailsSection` & `SaleDeliveryAttemptDrawer`)

F41 (`web/src/jobs/meeting-details.css`) and F42 (`web/src/jobs/sale-delivery-attempt.css`) now override `.form-actions` on mobile (`@media (max-width: 720px)` for F41, `@media (max-width: 720px), (max-width: 30rem)` for F42) with `flex-direction: column` instead of inheriting or setting `column-reverse`. Global `.form-actions` in `web/src/styles.css` and desktop row layout remain unchanged.

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `1fb293a68e3bee6df33e98592fb9479ac2884f02` | 4 | `4 CAPTURED, 0 BLOCKED` |
| After (targeted) | `ebff24dc87d174b26684f5d4bd3202a4e661e62c` | 4 | `4 CAPTURED, 0 BLOCKED` |
| Full F41/F42 S3-B run | `ebff24dc87d174b26684f5d4bd3202a4e661e62c` | 71 | `70 CAPTURED, 1 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`1fb293a`) visual order | After (`ebff24d`) visual order | Tab / DOM order | Initial focus |
| --- | --- | --- | --- | --- |
| `F41-M-open-390x844` (`MeetingDetailsSection`, mobile) | Görüşme sonucunu kaydet → Vazgeç | Vazgeç → Görüşme sonucunu kaydet | Vazgeç → Görüşme sonucunu kaydet | Formu kapat |
| `F41-M-open-1440x960` (`MeetingDetailsSection`, desktop) | Vazgeç → Görüşme sonucunu kaydet | Vazgeç → Görüşme sonucunu kaydet | Vazgeç → Görüşme sonucunu kaydet | Formu kapat |
| `F42-A-open-390x844` (`SaleDeliveryAttemptDrawer`, mobile) | Teslimat oluştur → Vazgeç | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | Formu kapat |
| `F42-A-open-1440x960` (`SaleDeliveryAttemptDrawer`, desktop) | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | Vazgeç → Teslimat oluştur | Formu kapat |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df…`, `fixtures: 0ce91ecd…`). In all four targeted cases before and after, initial focus lands on `Formu kapat`, `Tab` and `Shift+Tab` move through the footer buttons in DOM order with visible `solid` focus outlines, all targets measure `47.75` px tall (`>= 44 × 44` CSS px), and form/document horizontal overflow is `0`. All `258` local evidence files (`24` before + `24` after + `210` full-after) matched their manifest SHA-256 digests.

Local pre-checks on `ebff24d`: targeted Vitest (`7/7` files, `112/112` tests), full web Vitest (`301/301` files, `4079/4079` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), and `focus-target-geometry.mjs` passed.

## Rendered evidence

The linked ZIP contains `before/` (`24` files + `manifest.json`), `after/` (`24` files + `manifest.json`), `full-after/manifest.json`, `capture-footer.mjs`, and `measurements.json`; the `210` raw files of the full `--rows F41,F42` regression run are omitted from the ZIP (all `258` local files were verified against their manifest SHA-256 digests locally). [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f41-f42-evidence-ebff24d/p01-f41-f42-before-after.zip)

SHA-256 `e83b12e5f79ac7beb893bb2d5766a2ab30d6b69e01474ac1c31c67a6e402c7bb`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/f41-f42-full node web/scripts/ui-009-s3b-audit.mjs --rows F41,F42
S3B_OUT=/absolute/evidence/f41-f42-footer node --import /absolute/path/capture-footer.mjs web/scripts/ui-009-s3b-audit.mjs --rows F41,F42
```

The supplemental loader is [capture-footer.mjs](capture-footer.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
