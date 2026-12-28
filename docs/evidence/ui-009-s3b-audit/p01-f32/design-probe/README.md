# F32 (G3a & G3b) Design-Stage Probe Archive

This directory permanently preserves the read-only design-stage reproduction script
and its 72 raw Chromium + WebKit measurements (`9 viewports × 2 engines × 4 modes`)
captured on `main` + Option A + D3-G (`54d42d5` / `777147c`) prior to F32 product
implementation.

- `f32-design-probe.mjs`: read-only Playwright probe comparing `baseline`,
  `design-a-shell-geometry`, `design-b-static-mobile`, and `design-c-hybrid`
  without modifying product code.
- `f32-comparison.json`: 72 raw measurements (`36` Chromium + `36` WebKit).

> **Important:** The 18/18 forward-Tab hit-test pass in this design-stage probe
> was design input only and is **not** used as final F32 product acceptance. Final
> F32 product acceptance lives in the parent `p01-f32/` evidence suite with
> bidirectional keyboard traversal (`Tab` + `Shift+Tab`), real browser font
> enlargement, 320 px reflow, threshold boundaries, live resize/rotation, content
> changes, mobile↔desktop transitions, safe-area and drawer scroll checks.
