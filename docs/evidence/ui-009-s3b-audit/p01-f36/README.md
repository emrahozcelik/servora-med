# P-01 / F36 calendar `EventForm` mobile action order (`CalendarPage`)

F36 (`web/src/styles.css:4870-4871`) adds `.calendar-form .form-actions { flex-direction: column; }` inside `@media (max-width: 720px)` so mobile `EventForm` footers stack in DOM and Tab order (`Vazgeç → Kaydet`, or `Vazgeç → Özgün isteği tekrar dene → Kaydet` during ambiguous-retry recovery) while leaving desktop layout, `CalendarPage.tsx`, and global `.form-actions` unchanged.

On the `e57426a` baseline, `@media (max-width: 720px) { .form-actions { flex-direction: column-reverse } }` reversed the visual stack on mobile (`Kaydet` above `Vazgeç`, and `Kaydet → Özgün isteği tekrar dene → Vazgeç` during ambiguous retry). All `12` targeted `after` cases pass with `visualMatchesDom: true`, `>= 44 × 44` CSS px targets, `5/5` `elementFromPoint` hit-test passes, `0` horizontal overflow, and preserved normal-save, pending, `409` conflict, and ambiguous-retry behavior.

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `e57426a04328318111b424b63a69f29b0417980f` | 12 | `12 CAPTURED, 0 BLOCKED` |
| After (targeted, `S3B_ASSERT_VISIBLE=1`) | `30819815f4ed18f4f7da0061110896f45dfc35b7` | 12 | `12 CAPTURED, 0 BLOCKED` |
| Full S3-B regression (`--rows R02,F41,F42,F31`) | `30819815f4ed18f4f7da0061110896f45dfc35b7` | 92 | `90 CAPTURED, 2 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`e57426a`) visual order / match | After (`3081981`) visual order / match | DOM / Tab order | Overflow |
| --- | --- | --- | --- | --- |
| `F36-M-open-320x800` | `Kaydet → Vazgeç` / FAIL | `Vazgeç → Kaydet` / PASS (5/5) | `Vazgeç → Kaydet` | `0` |
| `F36-M-open-390x844` | `Kaydet → Vazgeç` / FAIL | `Vazgeç → Kaydet` / PASS (5/5) | `Vazgeç → Kaydet` | `0` |
| `F36-M-open-1440x960` | `Vazgeç → Kaydet` / PASS | `Vazgeç → Kaydet` / PASS (5/5) | `Vazgeç → Kaydet` | `0` |
| `F36-M-open-text200-390x844` | `Kaydet → Vazgeç` / FAIL | `Vazgeç → Kaydet` / PASS (5/5) | `Vazgeç → Kaydet` | `0` |
| `F36-M-open-390x844` (ambiguous retry) | `Kaydet → Özgün isteği tekrar dene → Vazgeç` / FAIL | `Vazgeç → Özgün isteği tekrar dene → Kaydet` / PASS | `Vazgeç → Özgün isteği tekrar dene → Kaydet` | `0` |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df…`, `fixtures: 0ce91ecd…`). Pending, `409` `CALENDAR_CONFLICT`, `503` server error, `Vazgeç` dismiss, and normal `POST /api/calendar/events` save (`1` request, drawer closes cleanly) all passed on `390×844` and `1440×960`. All `398` local evidence files (`64` before + `64` after + `270` full-after) matched their manifest SHA-256 digests locally.

Local pre-checks on `3081981`: targeted Vitest (`4/4` files, `84/84` tests), full web Vitest (`301/301` files, `4086/4086` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), and `focus-target-geometry.mjs` (`ok: true`) passed. Server build/test (`server/`), actual browser zoom, assistive technology, and physical device checks were not run.

## Rendered evidence

The linked ZIP contains `before/` (`64` files + `manifest.json`), `after/` (`64` files + `manifest.json`), `full-after/manifest.json`, `capture-f36.mjs`, `measurements.json`, and `summary.json`; the `270` raw files of the full `--rows R02,F41,F42,F31` regression run are omitted from the ZIP (all `398` local files were verified against their manifest SHA-256 digests locally). [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f36-evidence-3081981/p01-f36-before-after.zip)

SHA-256 `2711556600e1e20916c133c4870576646b65c6912133071d33514d6d39f2a482`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/f36-full node web/scripts/ui-009-s3b-audit.mjs --rows R02,F41,F42,F31
S3B_ASSERT_VISIBLE=1 S3B_OUT=/absolute/evidence/f36-after node --import /absolute/path/capture-f36.mjs web/scripts/ui-009-s3b-audit.mjs --rows F36
```

The supplemental loader is [capture-f36.mjs](capture-f36.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
