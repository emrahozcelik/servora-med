# UI-009 P-01 Option A WebKit evidence delta

## Scope and source

The product capture commit is `28185330d5bc871ad6466ef9655237b794f63e58`.
The unchanged-rule comparison is `daef17fd9f334ee6ea6dcd1679af6f90085c280b`.
Both contain `main` `7ea637acb1ba802dbd557e08a811004a2b96338c`
through normal merge. This includes the UI-010 Slice 1 merge and the ENG-PM
server change in #661. The only product file changed by #653 relative to that
main is `web/src/styles.css`. The shared stylesheet also appears in #662
(`b3c92b6`). A read-only three-way merge of that file succeeded and its diff
relative to #662 contained only the Option A block.

The [original release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-option-a-evidence-b2e0d37)
records `b2e0d37`. Its ZIP, all 16,114 files, manifest and SHA-256 remain
the evidence for that revision. The frozen S3-B harness and fixture module
are byte-identical at both capture commits. AppShell, its shell components,
WorkflowSteps and the scoped clearance rules retain their source. The focused
reruns cover consumers of the changed root rule. JobDetail, the F40 drawer,
assignment transfer and change requests received intervening main changes,
so the older job-screen results remain historical and this delta covers the
requested current keyboard paths. The delta stores the raw targeted scope
measurements, selected screenshots, and prior-surface regression results.
Final B and the synthetic UI-010 browser probe used a disposable checkout
of the same product source. The archive includes its verified input hashes.

## Browser findings

The browser preference and CSS scaling measurements use separate probes.
Playwright Chromium uses CDP default font sizing. The non-persistent macOS
WKWebView probe sets the WebKit default font preference, with no CSS root
font override for that case. This is engine-level evidence. The app runs
use actual keyboard traversal in Playwright Chromium and WebKit. WebKit
uses Option+Tab and Option+Shift+Tab for all-controls traversal.

| Mode | Root font | Chromium root `rem` top/bottom | WebKit root `rem` top/bottom | Root `em` in both |
| --- | --- | --- | --- | --- |
| Browser default 16 | 16 px | 72 / 104 px | 72 / 104 px | 72 / 104 px |
| CSS `html { font-size: 200% }`, default 16 | 32 px | 144 / 208 px | 72 / 104 px | 144 / 208 px |
| Browser default 32, no root CSS override | 32 px | 144 / 208 px | 144 / 208 px | 144 / 208 px |

The two D2 keyboard cases include R07 and one separate F32 case. The
11 aligned WebKit programmatic cases include the same F32 case. Deduplicating
by case ID across forward, reverse and programmatic paths gives 11 D2 cases
and four 540 px cases on the aligned baseline. The historical archive's
short-screen keyboard count was three. In the aligned rerun, F13 at 720 × 540
also crossed the chrome boundary at 200% text. The raw results preserve this
difference and list distinct targets per path.

The root clearance now uses `em` with the existing safe-area terms on the
mobile document selector. The measured G1 and FD-1 actions clear the shell
on both engines, including forward and reverse keyboard paths on 390 × 540
and 720 × 540 at 200%. F32's existing keyboard and programmatic residuals
belong to G3a/G3b, a separate slice.

One 390 × 540 F13 programmatic sample initially landed with a button bottom
of 331.625 px, then moved to 400.625 px during the next frames while the
previous keyboard probe's email field still had focus. The nav started at
390.266 px. A neutral-focus run restored the stable 331.625 px result. The
separate raw samples preserve the WebKit focus interaction and the independent
`scrollIntoView({ block: 'nearest' })` result. This focus reset belongs to the
evidence harness only. Wheel-to-end measurements retain the existing findings.

## Regression coverage

- Chromium 48/48 captured. WebKit 47 captured and one separate F32 CDP font
  case is inapplicable. No case was blocked in either run. R07 covers 320,
  390 and 720 px; the drawer footer remained in its own scroll container.
- Existing F31 and R22.1 acceptance loaders captured 4/4 and 12/12 cases.
  The Final B acceptance loader captured 285/285 cases.
- R29 details heading remained focused and clear after native anchor
  scrolling in both engines at 390 × 844 and on desktop. Measurements
  precede the generic screenshot harness's usual scroll reset.
- UI-010 used the actual mounted JobDetail and F40 inside AppShell and a
  deterministic fixture for canonical reads and realtime delivery. At
  390 × 844 and 390 × 540 at 200% in both engines, the refresh notice appeared,
  the failure notice appeared after an injected 503, Tab reached the retry
  and drawer reload, and Enter activated each exactly through its UI.
  F40 retained the note, refocused the submit after adoption, and kept drawer
  scrolling local. Geometry, hit testing and focus are recorded per control.
- AppShell and the P-14 WorkflowSteps implementation and styling retain their
  source. The responsive JobDetail and mobile shell checks passed.

A local browser test in `mobile-shell-nav-geometry.mjs` failed before the
unit change and passed after it. The full web suite, build, bundle budget,
and responsive smoke passed. The delta does not include live multi-session
testing, physical devices, assistive technology, or the Safari application
settings UI.

## Reproduce

From the checkout at the product capture commit, run the focused S3-B loader with
the evidence tooling in this directory. Set `OPTA_ENGINE` to `chromium` or
`webkit` and `OPTA_PROGRAMMATIC_FOCUS=neutral` to isolate the programmatic
measurement. Node 22 and Playwright 1.55.1 were used.

```shell
S3B_OUT=/tmp/p01-scope OPTA_ENGINE=webkit OPTA_PROGRAMMATIC_FOCUS=neutral \
  node --import ./docs/evidence/ui-009-s3b-audit/p01-option-a/capture-scope.mjs \
  web/scripts/ui-009-s3b-audit.mjs \
  --rows D2-F13,D2-F22,D2-R07,D2-F32,D2-F05,D2-SHORT-F13,D2-SHORT-F05,OPTA-F40-DRAWER,OPTA-R29-ANCHOR
```

Use the same worktree's web package for the two JavaScript probes.

```shell
cd web
evidence=../docs/evidence/ui-009-s3b-audit/p01-option-a/webkit-follow-up
node "$evidence/root-font-probe.mjs"
OUT=/tmp/p01-ui010 node "$evidence/ui010-actions.mjs"
```

Compile the native engine probe with
`clang -fobjc-arc -framework AppKit -framework WebKit native-font-probe.m -o font-probe`
and run it on macOS. It uses an ephemeral test view and does not change Safari
preferences.
