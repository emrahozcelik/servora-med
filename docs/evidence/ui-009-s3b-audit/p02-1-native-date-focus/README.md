# UI-009 P-02.1 — macOS native date/time keyboard diagnosis

Status: **diagnosis complete for the captured Playwright environment; native
reverse traversal remains NOT PASS.** This is a test/evidence handoff for
[#670](https://github.com/emrahozcelik/servora-med/pull/670), not a new UI
implementation or merge authorization.

## Finding and recommended disposition

The same native reverse-key departure occurs without React, OPNEX, or a focus
trap. In the real application, `keydown` reaches the intermediate date/time
control without cancellation, followed by native blur/focusout, BODY as the
active element and `document.hasFocus() === false`. The isolated F39 transfer
fixture and the live F40 recovery route both reproduce the departure on the
unchanged baseline and the P-02.1 candidate. This is evidence of an existing
platform/control boundary, not a regression caused by P-02.1. It does not
establish an upstream WebKit defect identifier or the behavior of installed
Safari with every macOS keyboard-navigation setting.

**Recommended solution for this slice:** keep the already accepted P-02.1
overlay changes. Leave intermediate native control navigation to the browser;
do not add a global Tab/Shift+Tab interception, browser sniffing, artificial
tab stops, or a focus-on-window-blur handler that steals browser/OS focus.
The candidate fixes the distinct F39 retry-removal/loading handoff. The two
historic F39 reverse cases stay NOT PASS, as do the newly measured desktop F40
native reverse cases. Keep the compact F40/F36 clipping record separately
OPEN under P-02.2.

The owner described macOS keyboard work as low priority. Propose a scoped
disposition of the existing native-control finding, not an unconditional
accessibility pass. P-12 (special input controls) is the proposed follow-up
owner; its product implementation remains HOLD. If the owner elects to
continue P-02.1 independently, explicitly record both the latent F39 and
sampled live F40 desktop limitations before closing or merging. Do not infer
that exception merely from this diagnostic. No runtime source is changed by
this handoff.

**If a product remedy is needed:** first repeat the native-only and live F40
cases on installed Safari with documented macOS/Safari keyboard settings and
physical keyboard use. Compare against the headless WebKit probes. If the
native-control departure persists and affects actual work, evaluate an
explicit desktop alternative owned by the existing
`WheelDateTimeField` (e.g. an accessible keyboard-operable date/time picker),
rather than changing the shared trap. Preserve the desktop native-input
contract until an alternate design is accepted. A separate scoped P-12
proposal must establish the applicable surfaces, labels/hints, required and
invalid semantics, minute precision and min/max, date/time conversion,
commit/cancel, containment, return focus and unchanged requests. It must
preserve native control segments on platforms where they work and preserve
the existing mobile wheel. No broad browser-specific rewrite is warranted by
these findings. If actual Safari does not reproduce the departure, record the
difference rather than shipping a speculative workaround.

## Reproduce (Codex / reviewer)

From a checkout of the current #670 evidence commit, set an absolute script
directory and create a new temporary output root. Use Node >=22.12 with
`registerHooks` available (measured Node 22.23.3), the exact lockfile and
Playwright 1.55.1. Install the browser binaries if absent. No credentials,
server database, production data or network service are needed; the product
probes serve a local synthetic API.

```sh
PROBE="$PWD/docs/evidence/ui-009-s3b-audit/p02-1-native-date-focus"
OUT="$(mktemp -d /tmp/opnex-native-focus.XXXXXX)"
BASE=d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18
CANDIDATE=03d51ce1a7fcc7639004cb85f54d4b440d99824b
git worktree add --detach "$OUT/base" "$BASE"
git worktree add --detach "$OUT/candidate" "$CANDIDATE"
for phase in base candidate; do
  (
    cd "$OUT/$phase"
    cd web
    npm ci
    npx playwright install chromium webkit
  )
done
(
  cd "$OUT/candidate"
  node "$PROBE/native-focus.mjs" "$OUT/native"
)
for phase in base candidate; do
  (
    cd "$OUT/$phase"
    ENGINES=webkit F39_KEY_PROFILE=option,tab \
      node "$PROBE/capture-f39.mjs" "$OUT/f39-$phase"
    ENGINE=webkit \
      node "$PROBE/live-f40-focus.mjs" "$OUT/f40-$phase"
  )
done
```

Use absolute output paths outside the source tree and do not remove prior
results. On Linux the same commands are controls, not proof of macOS closure.
For F40, `ENGINE=chromium` provides a separate engine control. When replaying
the baseline use the **same runner bytes** from the evidence commit. The
live F40 runner uses the matching checkout's existing Connected Workflows
runner and fixtures, selects only a native traversal diagnostic in memory,
and deliberately marks the broad acceptance report `completed: false`.
It does not rewrite the tracked acceptance runner or make a full-gate claim.
The F39 fixture instruments its transfer callback and synthetic requests; it
does not mount a new product route.

The scripts intentionally preserve browser observations of FAIL. A process
exit of zero means the diagnostic ran, not that keyboard traversal passed.
Inspect capture status, errors, reverse verdict, loading verdict and request
counts in the JSON. BLOCKED and NOT_RUN are not PASS. For standalone native
HTML the initial retry focus is deterministic setup; the two subsequent
movements use real key events. F39 uses natural keyboard entry and traversal.
F40 opens the real routed drawer with the existing pointer-based opener and
then traverses by keyboard; this narrow probe is not a complete keyboard-only
workflow acceptance.

## Captured comparison — 2026-12-12

Sources: main `d5ae4c72`, candidate `03d51ce1`. Both tracked trees were clean;
the review checkouts used an untracked web/node_modules symlink to the
matching locally installed dependencies. The same diagnostic files were used
in both checkouts. Platform Darwin 24.6.0 arm64, Node 22.23.3, Playwright
1.55.1; Chromium 140.0.7339.186 and WebKit 26.0. The 200% viewport setting is
CSS root font scaling, not native browser font or physical-device evidence.

| Probe | Baseline | Candidate |
| --- | --- | --- |
| Standalone native controls (no application) | Chromium 8/8 return to retry; WebKit 1/8 return, 7/8 departure | Application-independent |
| F39, 1440x960, 100% and 200%, Option+Tab profile | 2 reverse FAIL; 2 loading FAIL | 2 reverse FAIL; 2 loading PASS |
| F39, same sizes, plain Tab profile | 2 BLOCKED at opener | 2 BLOCKED at opener |
| F39, four captured Option-profile traces | Two staff GETs and zero writes per trace | Two staff GETs and zero writes per trace |
| Live F40, 1440x960, 100% and 200%, Option+Tab profile | 2 reverse FAIL | 2 reverse FAIL |
| Live F40, four captured traces | Draft unchanged; zero mutations; no unexpected requests | Draft unchanged; zero mutations; no unexpected requests |

The standalone WebKit text input returns under the Option profile; it
departs under the plain Tab profile. Date, datetime-local and time depart
under both profiles. Chromium returns under both profiles for all four
input types. In the captured F39 and F40 Option-profile cases the native
control is reached before reversing; the reverse lands at BODY and
`document.hasFocus()` is false. The plain Tab F39 route could not reach the
opener and was not counted as reverse evidence. The candidate's F39 loading
checkpoint is inside the drawer, separately from the reverse verdict.

See [measurements.json](measurements.json) for exact runner hashes and
condensed raw-derived results. Full JSON/PNG captures, diagnostics and
manifest are in the [macOS native diagnostic evidence release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-mac-native-evidence-03d51ce1)
bound to the captured candidate. Existing [03d51ce1 verification delta](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-evidence-03d51ce1)
and [7f75d88f evidence](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-evidence-7f75d88f)
remain immutable.

## Gates and limits

Existing PM acceptance, in-place recovery test reconciliation, 26-interaction
full Connected Workflows results, and exact-head nine-job CI on 03d51ce1
remain their own source-bound records. This handoff adds diagnostics and
documents a proposed disposition only. Installed Safari, actual keyboard
settings/assistive technology, all desktop consumers, P-12 implementation
and any remedy's acceptance are NOT_RUN. No new full suite is claimed here.
#669/#670 merge HOLD and main freeze remain in force. P-02.2 onward, UI-010
next slice, P-12 implementation and production/PM activation remain HOLD.
