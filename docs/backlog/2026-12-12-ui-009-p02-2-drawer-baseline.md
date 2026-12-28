# UI-009 P-02.2 · Drawer focus visibility

12 December 2026 · Baseline and design review. F40 and F36 remain OPEN. Product and merge HOLD. The [P-02.1 decision](2026-12-12-ui-009-p02-overlay-focus-plan.md#6-closure-readiness-and-owner-decision) stands.

## Decision requested

Authorize a CSS pilot limited to the two affected forms. Reserve real space at the end of their scrolling content and keep the focused control's ring clear at intermediate stops. Test the existing focus behavior before extending any rule to other drawers. Track the separate calendar pending-state focus loss below.

## Evidence and method

Clean main `de296e63185e70ba05b3c74e2faff8492356968c`, Linux, Node 26.15.0, Playwright 1.55.1, Chromium 140.0.7339.186 and WebKit 26.0. S3-B uses the routed React application, synthetic API fixtures, tr-TR, Europe/Istanbul, 2026-11-05T06:00Z and reduced motion. Text 200% sets the HTML font size. Viewports use CSS pixels. The clean checkout stayed on main while external Node loaders selected cases and recorded them. See [source and runner hashes](../evidence/ui-009-s3b-audit/p02-2/manifest.json).

[Review ZIP](../evidence/ui-009-s3b-audit/p02-2/baseline-de296e63.zip) contains 58 traces including diagnostic repeats, 18 selected PNGs, loader snapshots, paint samples and 83 verified SHA-256 entries. CRC passed. ZIP SHA-256 `6b75e8463bdef24b9dc975a7c51291da0a2fa9097d31a19ac0ef35b61a242c82`. The complete 273-frame set is local. Trace filenames also identify omitted frames. Use the JSON named for each case, not the parent audit summary, which the capture hook bypasses.

Extract outside the checkout. From the clean repository root, set PROBES to that directory and OUT to an empty absolute output directory. Use installed Playwright browsers and run sequentially.

```bash
for profile in chromium plain option; do
  PROFILE="$profile" S3B_OUT="$OUT/$profile" node --import "$PROBES/probe.mjs" web/scripts/ui-009-s3b-audit.mjs --rows F36,F40
done
for batch in extra recheck transition; do
  PROFILE=chromium MATRIX=extra S3B_OUT="$OUT/chromium-$batch" node --import "$PROBES/$batch.mjs" web/scripts/ui-009-s3b-audit.mjs --rows F36,F40
done
cp "$PROBES/paint.py" "$OUT/"
python3 "$OUT/paint.py"
```

The last step uses Pillow on the freshly generated frames. Navigation starts with Tab, Enter on the routed link where needed, Enter on the opener, directional keys for the reject radio, Tab through the footer, reverse Tab after wrap and Escape. WebKit plain uses Tab and Shift+Tab. Its separate Option profile uses Alt+Tab and Alt+Shift+Tab. No programmatic focus or target scrolling in the probe. The historical probes seeded focus, so the new traces provide a separate comparison.

At each frame the probe records the active control, effective clipping rectangles, scroll position and maximum, focus style, button size and five hit points. Left, top, right and bottom paint samples at 3.5, 4.5 and 5.5 px from the edge check the actual blue ring (RGB 0/114/186). Signed bottom clearance is the lower clip boundary minus the button bottom minus the 6 px ring extent. Fractional client geometry can round by a pixel. The PNG resolves ambiguous edges.

## Historical cases replayed on main

Each number is forward submit clearance in CSS px. A/M denote ADMIN/MANAGER. R14 starts at /jobs/interventions and follows İşi incele. R22 starts at /jobs/:id. F36 starts at /calendar. Cases use 100% text unless marked.

| S3-B case | Chromium | WebKit Tab | WebKit Option | Bottom clipping |
| --- | ---: | ---: | ---: | --- |
| F40-A-r14-open-390x844 | -6.25 | -6.36 | -6.36 | REPRODUCED |
| F40-M-r22-open-1440x960 | -6.00 | -6.22 | -6.22 | REPRODUCED |
| F40-M-r14-open-text200-390x844 | -5.69 | -6.19 | -6.19 | REPRODUCED |
| F40-A-r22-open-decision-reject-390x844 | -5.78 | -6.02 | -6.02 | REPRODUCED |
| F36-M-open-320x800 | -5.84 | -5.80 | -5.80 | REPRODUCED |
| F36-M-open-390x844 | -5.84 | -5.80 | -5.80 | REPRODUCED |
| F36-M-open-1440x960 | +202.9 | +206 | +206 | NOT_REPRODUCED |
| F36-M-open-text200-390x844 | -6.0 | -5.6 | -5.6 | REPRODUCED |

Each profile captured both actions in both directions in all eight cases. All 32 footer frames per profile hit the intended control at five points. The bottom ink was missing in 17 per profile, including the desktop F40 pair and forward Cancel at F36 320. The other three sides painted. Escape restored the opener in all 24 cases. Earlier P-01 order verdicts stand.

| F40 · ADMIN from interventions | F36 · MANAGER create |
| --- | --- |
| ![F40 clipped approval ring](../evidence/ui-009-s3b-audit/p02-2/F40-A-r14-open-390x844.png) | ![F36 clipped Save ring](../evidence/ui-009-s3b-audit/p02-2/F36-M-open-390x844.png) |

Historical ZIP SHA-256 values match the [P-01 ledger](2026-12-08-ui-009-p01-closeout-review.md) and CRC passed. Compare [F40](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f40-evidence-cb0cdd8) `after/F40-A-r14-open-390x844.png` and [F36](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-f36-evidence-3081981) `after/F36-M/manager-open-390x844-focus-save.png`. These are historical references.

## Ownership and observed transitions

[ResponsiveFormDrawer](../../web/src/ui/antd/ResponsiveFormDrawer.tsx) owns the dialog, close target, containment, restoration and reference-counted body lock. In both forms the fixed .form-drawer is the scrollport. Its grid uses auto 1fr with a min-height: 0 body. Descendants can extend past that track. On overflowing forms the outer padding does not provide usable trailing space at maximum scroll. The content ends at the button. A 3 px outline plus 3 px offset extends beyond that edge. The existing locked-panel rule draws inward and changes the grid when Close is disabled. [Styles](../../web/src/styles.css)

**F40.** [ManagerRecoveryDrawer](../../web/src/jobs/ManagerRecoveryDrawer.tsx) owns .manager-recovery-footer.review-buttons--dom-order. In the Chromium R14 390 frame the scroll position reached 2155/2155, the button ended at 843.66 and the clip at 843.41. The two-column desktop layout still overflowed. In the additional Chromium R22 runs, delayed availability settled to empty, populated (14:00) and error (503). All three submit rings clipped. Compare the loading shot, recorded status, notice and subsequent footer frames. The mocked pending action kept focus on the locked dialog with an inset ring even after Tab. The expired proposal 409 removed submit and focused feedback. The first assertion expecting a disabled submit timed out. The transition rerun records the actual alert and absence of submit. No new eligibility, flag or Outcome Review V3 activation was exercised.

**F36.** [CalendarPage and EventForm](../../web/src/calendar/CalendarPage.tsx) own .calendar-form .form-actions. The 390 create form reaches its 47 px Chromium scroll limit. At 1440 the form fits without scrolling. At 390, long content, required-field validation and the last edit opener clipped. The first edit opener retained 10 px clearance after accounting for the ring. The initial edit fixture missed the slot lookup. Use the recheck with the existing slot handler and HTTP 200. The 409 case preserved its draft message. Only reverse footer traversal completed after that conflict.

**Separate F36 containment finding.** Two Chromium pending traces at 390×844 show Save becoming disabled, focus moving to BODY and the next Tab reaching the background calendar help link while the body remains locked. EventForm owns the local pending update. Inspect the parent layout-effect timing before proposing a fix. Introduction date unknown. Keep this NOT PASS separate from the clipping pilot. See both pending traces and the recheck transition and locked frames.

**Limits.** S3-B uses synthetic traffic including notification acknowledgement, slot lookups and explicitly held or rejected submissions. Development console output included Vite WebSocket connection errors during concurrent captures and a 404 on F40 pages. Chromium response logging on R14 and R22 identified the job conversation lookup at /api/messaging/conversations/job/:id. Core traces recorded zero page errors and zero unmatched fixture requests. Extra runs are Chromium only. Physical keyboards, installed Safari, device safe-area insets, native fonts, AT, real browser zoom, default-motion parity and real services are NOT_RUN. No conclusion about the P-12 native Tab findings follows from these Linux traces.

## Proposed correction and acceptance after GO

1. Scope the first CSS trial to the two form bodies. Make the grid track account for the form's minimum content height so the existing end padding remains reachable. Measure scroll range again. If needed reserve trailing space in the content flow based on the computed ring extent. Scroll padding alone cannot extend a scroll range already at maximum.
2. Test block scroll padding or target scroll margin for intermediate keyboard stops, especially F36 Cancel at 320. Preserve existing outline, header, footer flow, body lock, user scroll, dismiss locks and natural Tab order. Avoid global overflow changes, sticky footer changes, JS recentering and new traps. Keep #589 compactness and F32 static/sticky clearance.
3. Replay each row on matched clean before/after sources in both engines and both WebKit profiles. Check actual four-sided ink, viewport and ancestor clearance, sticky overlays, safe areas, five-point hits, logical action order, 44 px minima and existing 88 px targets. Confirm large targets at short heights, first/last focus, both directions, wrap, native intermediate keys, valid opener fallback and Escape.
4. Bind the seven Connected Workflows settings (320×800, 390×844, 768×1024, 1440×900, 390×844 at 200%, 320×225 reflow equivalent and reduced motion). Add 390×540 at 200%, 1440×960, 640/641, 720/721 and 1023/1024. Chromium supplemental records show both short cases clip on both forms. At tablet size F40 clipped and F36 fit. Exercise loading → ready/empty/error, locked pending, conflict, long create/edit, validation and ambiguous retry. Check settled state and the actual enabled control before measuring.
5. Preserve UI-010 D2–D5, the #671 eligibility boundaries, nested picker, one visible retry, manual ARC-001 replay of the original identity and payload, and absence of automatic writes. If the selector expands to all form drawers, repeat relevant checks for CustomerCreateSideFlow, StaffOffboardingWorkflow, AssignmentTransferForm, ChangeRequests, MeetingDetails, PastMeetingRecordDrawer, PastStartAcknowledgementDrawer and SaleDeliveryAttemptDrawer. [ResponsiveDrawer](../../web/src/ui/antd/ResponsiveDrawer.tsx) is the separate FilterSheet used by CustomerList and JobFilters. Retest those only if shared rules reach them.
6. Require targeted tests, full web suite, build, bundle budget, responsive smoke and affected feature acceptance. Retain matched traces and screenshots in a hash-verified archive with exact runner and source equivalence. Require exact PR CI, independent review and owner merge approval, then exact main CI and downloaded release-package verification.

P-02.3, P-02.4, P-03, P-12 implementation, UI-010 follow-on, NAV-200 and production remain HOLD. P-14 is protected. F26/F27/F28/F30/F35/F43 reassessment remains NOT_RUN.
