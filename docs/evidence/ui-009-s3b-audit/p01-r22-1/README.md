# P-01 / R22.1 delivery item actual-time actions (`DeliveryItemActualTimeForm`)

R22.1 Option A (`web/src/JobDetail.tsx:477-513`) aligns `DeliveryItemActualTimeForm` with the `MeetingDetails.tsx` / `.meeting-actual-at-row` pattern: `Şimdi` (`secondary-button compact-button`, `type="button"`) now sits beside `WheelDateTimeField` inside `.meeting-actual-at-row`, while `Gerçekleşen teslim zamanını kaydet` remains the sole `secondary-button` (`type="submit"`) inside `.review-buttons.inline-form-actions` and `Kontrole gönder` stays the sole record-level `primary-button`.

In `web/src/styles.css:3603-3623`, `4759-4761`, and `7162-7172`, `.delivery-actual-time-form` spans the full `.delivery-line-item` width, preserves `>= 44 x 44` CSS px interaction targets (`.meeting-actual-at-row .secondary-button` keeps `min-height: var(--control-height)` and `min-width: var(--control-height)` at `max-width: 720px`), wraps cleanly without horizontal overflow at `200%` text resize, and adds scoped `scroll-padding` / `scroll-margin` under `.authenticated-shell--mobile .delivery-actual-time-form` so mobile `Tab`/`Shift+Tab` focus scrolling clears `.mobile-top-bar` and `.mobile-bottom-nav`.

On the `064f03c` baseline, mobile focus scrolling had pre-existing bar occlusion (`F25-A-open-320x800`: `47.70` px top-bar overlap; `F25-A-open-390x844`: `48.56` px bottom-nav overlap and `47.75` px top-bar overlap; `F25-A-open-text200-390x844`: `6.125` px bottom-nav overlap). All four targeted `after` viewports have `0` px overlap and `5/5` `elementFromPoint` hit-test passes on every `Tab` and `Shift+Tab` stop across both delivery items.

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `064f03c201bfb3e37ffaf01630333f9ab3e1b1db` | 12 | `12 CAPTURED, 0 BLOCKED` |
| After (targeted, `S3B_ASSERT_VISIBLE=1`) | `352078507d58d320435a766c3c5d0ecb4361ec7b` | 12 | `12 CAPTURED, 0 BLOCKED` |
| Full S3-B regression (`--rows R22.1,F25,F24,F31,F41,F42`) | `352078507d58d320435a766c3c5d0ecb4361ec7b` | 206 | `198 CAPTURED, 8 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`064f03c`) max overlap / hit | After (`3520785`) max overlap / hit | `Şimdi` size (`item 1`) | Doc overflow |
| --- | --- | --- | --- | --- |
| `F25-A-open-320x800` | `47.70px` topBar / FAIL | `0px` / PASS (5/5) | `70x44` | `0` |
| `F25-A-open-390x844` | `48.56px` botNav, `47.75px` topBar / FAIL | `0px` / PASS (5/5) | `70x44` | `0` |
| `F25-A-open-1440x960` | `0px` / PASS | `0px` / PASS (5/5) | `120x44` | `0` |
| `F25-A-open-text200-390x844` | `6.125px` botNav / FAIL | `0px` / PASS (5/5) | `97x88` | `0` |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df...`, `fixtures: 0ce91ecd...`). Multi-item `Şimdi` isolation was verified on both `F25-A-open-390x844` and `F25-A-open-1440x960`: clicking item 1's `Şimdi` updated only item 1's draft value, left item 2 untouched (`2026-11-04T14:35`), and triggered `0` `PATCH`/`POST` requests. Validation-error, pending, and server-error states were captured on both `390x844` and `1440x960`. All `722` local evidence files (`64` before + `64` after + `594` full-after) matched their manifest SHA-256 digests locally.

Local pre-checks on `3520785`: targeted Vitest (`3/3` files, `172/172` tests), full web Vitest (`301/301` files, `4084/4084` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), and `focus-target-geometry.mjs` (`ok: true`) passed. Server build/test (`server/`), actual browser zoom, assistive technology, and physical device checks were not run.

## Rendered evidence

The linked ZIP contains `before/` (`64` files + `manifest.json`), `after/` (`64` files + `manifest.json`), `full-after/manifest.json`, `capture-r22-1.mjs`, `measurements.json`, and `summary.json`; the `594` raw files of the full `--rows R22.1,F25,F24,F31,F41,F42` regression run are omitted from the ZIP (all `722` local files were verified against their manifest SHA-256 digests locally). [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-r22-1-evidence-3520785/p01-r22-1-before-after.zip)

SHA-256 `472b0f68543e0b686167fd55f5a9415ea84b77c1c2348d590402b7d1737f0735`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/r22-1-full node web/scripts/ui-009-s3b-audit.mjs --rows R22.1,F25,F24,F31,F41,F42
S3B_ASSERT_VISIBLE=1 S3B_OUT=/absolute/evidence/r22-1-after node --import /absolute/path/capture-r22-1.mjs web/scripts/ui-009-s3b-audit.mjs --rows R22.1,F25
```

The supplemental loader is [capture-r22-1.mjs](capture-r22-1.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
