# F32 review delta for PR #664

The [original 50-payload F32 archive](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f32-evidence-85f42f1) and its manifest remain valid for its original claims. This follow-up covers the two findings at `a91009a77bbedcee1484021b4b5aa629cfbdb3fb` and repeats the original core and dynamic matrix on the fixed product commit `5c6c67cb948cb81727aeef5719b2a491ff5a52eb`.

## P2 — Textarea keyboard clearance

Each source was built separately with Node 22 from its exact Git tree. The same fixture and delta harness run native Tab and Shift+Tab on Chromium and Option+Tab and Option+Shift+Tab on WebKit. The harness waits for three consecutive stable animation frames after each step. It follows seven fields forward from the first textarea, passes the action buttons and follows all eight fields back. The candidate assertion checks full clearance, visible focus and a center hit on all 120 textarea transitions. The original harness covers action buttons with five-point hit tests.

| Engine | Viewport and CSS text scale | Forward center misses at pre-F32 `777147c` | At reviewed `a91009a` | At fixed `5c6c67c` |
| --- | --- | ---: | ---: | ---: |
| Chromium | 390×541, 100% | 0 | 1 | 0 |
| Chromium | 390×700, 200% | 0 | 1 | 0 |
| Chromium | 720×844, 200% | 0 | 3 | 0 |
| Chromium | 800×844, 200% | 0 | 2 | 0 |
| WebKit | 390×541, 100% | 0 | 6 | 0 |
| WebKit | 390×700, 200% | 6 | 6 | 0 |
| WebKit | 720×844, 200% | 7 | 6 | 0 |
| WebKit | 800×844, 200% | 7 | 6 | 0 |

At the reviewed HEAD, the browser could leave the focused textarea partly under the sticky footer or the bottom navigation even with a computed nonzero document scroll padding. Adding a measured scroll margin or moving the sticky height from padding to margin left the natural focus failure counts unchanged in a CSS-only probe. In the fix, scroll padding reserves measured AppShell chrome, and scroll margin reserves measured sticky height for controls outside the bar. The F32 textarea focus handler checks rendered rectangles after native scrolling and corrects remaining overlap. This also covers the static-bar case where the measured bottom navigation is the only lower obstruction.

## P3 — Layout and height cleanup

With CSS root font-size 200%, both engines reproduced desktop AppShell and CSS static layout alongside the stale `sticky` state and `129px` value at 1024px and 1440px. On the fixed source, the same transitions clear the weekly CSS property and report static. Returning to 720px restores sticky geometry. A 540px viewport hands off to static and navigation to `/jobs` removes the weekly geometry while retaining AppShell geometry and Option A scroll padding. The stylesheet source outside the F32 block, AppShell source and P-14 implementation are unchanged by this patch.

The separate Chromium CDP default-font experiment uses 32px without altering CSS root font-size. At 1024px real browser font enlargement keeps AppShell mobile, and the fixed weekly layout remains sticky. At 2048px AppShell switches to desktop and the weekly height clears. The WebKit 200% path is CSS text simulation.

## Retained acceptance and archive

- Original F32 matrix **18/18**, Chromium real font **2/2** and dynamic boundary, resize, rotation, route, drawer and safe-area checks passed. The dirty-state and manager-question test exercised a 409 conflict and successful draft save. The targeted Vitest set also covers conflict and ambiguous lifecycle retries.
- The permanent [review delta Release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f32-review-delta-5c6c67c) is tagged at the fixed product source. Its ZIP includes raw captures, the unchanged core harness, the delta harness, source and built CSS hashes, and `SHA256SUMS` with 63 verified payloads. The failing source runs retain their measurements and exit status 1. The fixed source exits 0.
- [Result summary](summary.json), [reproduction harness](capture-review-delta.mjs) and [ZIP SHA-256](p01-f32-review-delta-5c6c67c.zip.sha256).

PR #664 remains on merge HOLD. F32-external overlay focus and the final #650, #652 and #637 reconciliation remain deferred. P-01, P-02 and Production remain on HOLD. P-14 remains protected.
