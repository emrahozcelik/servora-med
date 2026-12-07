# P-01 / F40 manager decision drawer

F40 is the existing `ResponsiveFormDrawer` reached from job detail (R22) or the
Intervention Center (R14). The drawer keeps the record and request facts, the
recommendation and alternatives, the selected fields and outcome preview, and the
confirmation controls. Its footer opts into the existing
`review-buttons--dom-order` CSS rule. P-02 and the Connected Workflows acceptance
gate own the decision lifecycle.

| Capture | Clean source | Visible footer order | Tab order |
| --- | --- | --- | --- |
| Before | `0d0769f177d3821d2b3bc96399179d5066c0660e` | Confirm proposed time → Cancel | Cancel → Confirm proposed time |
| After | `cb0cdd8e21f6b96a77f2003fd558ec629b3ccdb4` | Cancel → Confirm proposed time | Cancel → Confirm proposed time |

Both source commits contain the same S3-B runner and fixture hashes. Both runs
captured the same 80 F40 cases with zero blocked cases, page errors or unexpected
API requests. The 64 drawer footer states have matching DOM labels and disabled
states. The after run renders every footer in DOM order. Tab remained inside the
drawer on the eight standard opening traces, and Escape returned focus to the
trigger on all eight dismissal cases.

The fixture checks include three alternative decisions and their previews,
validation, pending with both buttons disabled, a rejected 409 and the existing 503
refresh notice. The targeted recovery and Intervention Center tests also cover
the destructive confirmation handoff and version conflict. Targeted tests 50/50,
full web suite 4070/4070, and web build passed.

## Rendered evidence

The linked ZIP contains four before/after pairs, using the same viewport, role
and fixture per pair. [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f40-evidence-cb0cdd8/p01-f40-before-after.zip)

- R14 Admin, 390 × 844, recommended time with outcome preview.
- R22 Manager, 1440 × 960, recommended time and horizontal footer.
- R14 Manager, 390 × 844 with 200% root font size, footer and wrapping.
- R22 Admin, 390 × 844, decline-request alternative.

SHA-256 `833a3fa29e329e04f0f45001809176b175ff58240025fcd55de92c8be4abe878`. [Measurements](measurements.json)

## Reproduction

Run from the matching source checkout after installing the web dependencies.
Use Chromium 140.0.7339.186, Playwright 1.55.1, and Node
v22.23.3. The runner uses Turkish locale, Istanbul time, reduced motion,
the fixed fixture clock `2026-11-05T06:00:00.000Z`, mobile touch emulation and
synthetic roles and API responses. Realtime is disabled.

```sh
S3B_OUT=/absolute/evidence/f40 node web/scripts/ui-009-s3b-audit.mjs --rows F40
S3B_OUT=/absolute/evidence/f40-footer node --import /absolute/evidence/capture-footer.mjs web/scripts/ui-009-s3b-audit.mjs --rows F40
```

The supplemental loader is [capture-footer.mjs](capture-footer.mjs). Source
snapshots taken before the evidence-only commit can use its copy from the ZIP.
It records real Tab and Shift+Tab, visible focus, minimum 44 × 44 CSS px button
targets and form overflow for the four pictured scenarios. The underlying S3-B
run also covers 320 CSS px reflow and records zero document horizontal overflow.
Actual browser zoom, assistive technology and physical devices are outside this
Chromium run. The first and last visible footers sit within a scrolling drawer.
The viewport can crop part of the bottom focus outline at the scroll edge in
both versions.
