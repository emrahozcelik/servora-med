# UI-009 / P-01 F32 — AppShell Mobile Geometry & Weekly Editor Hybrid Sticky/Static Evidence

This package captures the before/after browser verification for F32 (G3a & G3b)
implementing accepted Design C (hybrid sticky/static placement) and the shared
AppShell mobile geometry contract (`--shell-mobile-top-height`,
`--shell-mobile-bottom-height`).

## Provenance

- **Before source:** `777147cd14e2176a6c6cda589d448e37825f53b3` (post-#663 `main`
  with Option A, PM #662 and D3-G).
- **Product commit:** `85f42f18240c093ed6e94da8f9e4e54bc5af2da0`
  (`DESIGN.md`, `AppShell.tsx`, `weekly-editor-sticky.ts`,
  `WeeklyReportDetail.tsx`, `styles.css`, and unit/contract tests).
- **Design-stage probe archive (preserved permanently, not used as final acceptance):**
  [design-probe/README.md](design-probe/README.md) (`f32-design-probe.mjs` and
  72 raw measurements in `f32-comparison.json`), paired with
  [2026-12-11-ui-009-p01-f32-design.md](../../../backlog/2026-12-11-ui-009-p01-f32-design.md).
- **Separate open accessibility follow-up (not mixed into F32):**
  [2026-12-11-p02-overlay-focus-webkit-tracking.md](../../../backlog/2026-12-11-p02-overlay-focus-webkit-tracking.md)
  (2 preserved latent F39 WebKit records + 4 active `PM-DRAWER-RETRY` WebKit
  `:focus-visible` records tracked under `overlay-focus` / `P-02`).

## Acceptance summary

Full paired readings: [measurements.json](measurements.json).

| Acceptance Dimension | Before (`777147c`) | After (`85f42f1`) |
| --- | :---: | :---: |
| Core 9-screen × 2-engine matrix (Chromium + WebKit: forward `Tab` + reverse `Shift+Tab` on both actions, `:focus-visible`, 5-point hit-test, 0 overflow, primary singularity, DOM order, P-14 intact) | 6 / 18 PASS | **18 / 18 PASS** |
| `G3a` (sticky bar over `.mobile-top-bar`) | 8 FAIL | **0 FAIL** |
| `G3b` mid-editor sticky pin overlap with `.mobile-bottom-nav` | 12 FAIL | **0 FAIL** |
| `G3b` programmatic `scrollIntoView({block:'nearest'})` | 4 FAIL | **0 FAIL** |
| Real Chromium browser font enlargement (`CDP Page.setFontSizes` = 32 px: `390x844` & `800x844`) | 0 / 2 PASS | **2 / 2 PASS** |
| Threshold boundaries (`541:sticky`, `540:static`, `360:sticky`, `359:static` × 2 engines) | — | **8 / 8 PASS** |
| Manager question fields, dirty state, long blocked-submit hint, 409 conflict & draft save (Chromium + WebKit) | — | **2 / 2 PASS** |
| Live resize, portrait ↔ landscape rotation, content growth, mobile → desktop cleanup, `/jobs` route cleanup & Option A parity (Chromium + WebKit) | — | **2 / 2 PASS** |
| Safe-area non-duplication (`+34 px` inset via `{ box: 'border-box' }`) & AppShell drawer scroll lock (Chromium + WebKit) | — | **2 / 2 PASS** |
| Normal phone `390x844@100%` sticky ergonomics preserved | Sticky | **Sticky (%76.8 usable)** |

## Reproduce

```sh
cd web && npm run build && cd ..
F32_OUT=/tmp/f32-after \
  F32_PHASE=after \
  F32_WEB_ROOT="$PWD/web" \
  node docs/evidence/ui-009-s3b-audit/p01-f32/capture-f32.mjs
```

## Archive

The [F32 evidence release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f32-evidence-85f42f1)
contains `p01-f32-before-after-85f42f1.zip` (50 payload files verified via
internal `SHA256SUMS` + ZIP CRC) and its
[SHA-256 sidecar](p01-f32-before-after-85f42f1.zip.sha256).
