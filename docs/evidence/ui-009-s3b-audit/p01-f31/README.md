# P-01 / F31 weekly report removal (`WeeklyReportRemovalAction`)

F31 (`web/src/jobs/WeeklyReportRemovalAction.tsx:123-126`) now renders `Vazgeç` (`secondary-button`) before `Devam et` (`primary-button`) in DOM order, and `web/src/styles.css:4844` adds `.weekly-report-removal .form-actions { flex-direction: column; }` inside `@media (max-width: 720px)` so both mobile and desktop match DOM and Tab order (`Vazgeç → Devam et`). In addition, `web/src/styles.css:7128-7138` adds scoped `scroll-padding` and `scroll-margin` rules under `.authenticated-shell--mobile .weekly-report-removal` so focused controls clear `.mobile-top-bar` and `.mobile-bottom-nav` (including at `200%` text resize) during `Tab`/`Shift+Tab` navigation. The final red destructive confirmation (`Raporu kaldır ve haftayı aç` in `ConfirmationAction`) and global `.mobile-bottom-nav` / `.form-actions` rules remain unchanged.

On the `01a626f` baseline, bottom-nav occlusion during focus navigation was already present (pre-existing, not a regression): `F31-A-open-320x800` had `47.75` px overlap (`hitTest: false`) and `F31-A-open-text200-390x844` had `87.75` px overlap (`hitTest: false`).

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `01a626f3e132f72eac029694875c273b5795dfd2` | 4 | `4 CAPTURED, 0 BLOCKED` |
| After (targeted) | `b5c41abb1f0975834f3686411cdd7aedd56c98d8` | 4 | `4 CAPTURED, 0 BLOCKED` |
| Full F31 S3-B run | `b5c41abb1f0975834f3686411cdd7aedd56c98d8` | 15 | `14 CAPTURED, 1 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`01a626f`) order / overlap / hit | After (`b5c41ab`) order / overlap / hit | Tab / DOM order | Initial focus |
| --- | --- | --- | --- | --- |
| `F31-A-open-320x800` | Vazgeç → Devam et / `47.75px` / FAIL | Vazgeç → Devam et / `0px` / PASS (5/5) | Vazgeç → Devam et | `textarea` |
| `F31-A-open-390x844` | Vazgeç → Devam et / `0px` / PASS | Vazgeç → Devam et / `0px` / PASS (5/5) | Vazgeç → Devam et | `textarea` |
| `F31-A-open-1440x960` | Devam et → Vazgeç / `0px` / PASS | Vazgeç → Devam et / `0px` / PASS (5/5) | Vazgeç → Devam et | `textarea` |
| `F31-A-open-text200-390x844` | Vazgeç → Devam et / `87.75px` / FAIL | Vazgeç → Devam et / `0px` / PASS (5/5) | Vazgeç → Devam et | `textarea` |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df…`, `fixtures: 0ce91ecd…`). In all four targeted `after` cases, both `Vazgeç` and `Devam et` stay simultaneously clear of `.mobile-top-bar` and `.mobile-bottom-nav`, `Tab` and `Shift+Tab` move through them in DOM order with visible `solid` focus outlines and 5/5 `elementFromPoint` hit-test passes, all targets measure `>= 44 × 44` CSS px, and form/document horizontal overflow is `0`. All `98` local evidence files (`28` before + `28` after + `42` full-after) matched their manifest SHA-256 digests.

Local pre-checks on `b5c41ab`: targeted Vitest (`5/5` files, `162/162` tests), full web Vitest (`301/301` files, `4082/4082` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), `weekly-report-removal-smoke.mjs` (`11/11` cases PASS), and `focus-target-geometry.mjs` passed.

## Rendered evidence

The linked ZIP contains `before/` (`28` files + `manifest.json`), `after/` (`28` files + `manifest.json`), `full-after/manifest.json`, `capture-footer.mjs`, and `measurements.json`; the `42` raw files of the full `--rows F31` regression run are omitted from the ZIP (all `98` local files were verified against their manifest SHA-256 digests locally). [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f31-evidence-b5c41ab/p01-f31-before-after.zip)

SHA-256 `2fd8648c3348e02d3a4db3634ce78616931d3b564ee7e14b05fae2bf689e1f3f`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/f31-full node web/scripts/ui-009-s3b-audit.mjs --rows F31
S3B_ASSERT_VISIBLE=1 S3B_OUT=/absolute/evidence/f31-footer node --import /absolute/path/capture-footer.mjs web/scripts/ui-009-s3b-audit.mjs --rows F31
```

The supplemental loader is [capture-footer.mjs](capture-footer.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
