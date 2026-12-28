# UI-009 P-01 Option A — shell-level mobile scroll clearance

Owner decision D2-a (2026-12-09): apply Option A as its own slice. Fix commit
`b2e0d37` on `main` `6657b93`; `web/` is byte-identical between `56f2896` (the
D2 review base, [`#650`](https://github.com/emrahozcelik/servora-med/pull/650))
and `6657b93`, so the D2 baseline is a valid "before".

## Change

`web/src/styles.css` — one rule before the per-surface P-01 clearance blocks:

```css
html:has(.authenticated-shell--mobile) {
  scroll-padding-top: calc(4.5rem + env(safe-area-inset-top, 0px));
  scroll-padding-bottom: calc(6.5rem + env(safe-area-inset-bottom, 0px));
}
```

Same values as the accepted F31 / R22.1 / Final B blocks, which stay unchanged
and keep precedence through their more specific selectors. `.authenticated-shell--mobile`
renders only below `64rem` (`AppShell.tsx:282`), so desktop is unaffected. Guard:
`web/tests/ui-button-contract.test.ts` (fails without the rule, checked).

Screen spec (AGENTS.md §15 preflight): screen type = authenticated mobile shell
composition (every route below `64rem`); regions = sticky `.mobile-top-bar`,
content, fixed `.mobile-bottom-nav`; patterns = P-01 action groups (consumer),
AppShell composition contract (owner); no new pattern, component or ARIA. P-14
(JobCard stepper) is not touched.

## Evidence

Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v22.23.3`. Both sides were
run from `.worktrees/*` checkouts with their own `npm ci` (same-environment rule).

| Set | Before | After |
| --- | --- | --- |
| D2 keyboard path (34 cases, loader in `#650`) | 11 failing cases | **0** |
| D2 programmatic path | 22 (21 `G1`/`FD-1` + 1 `F32` `G3b`) | **1** (`F32` `G3b`, out of scope) |
| Short viewport `390/720 × 540`, 100% and 200% text (`F13`, `F05`; 8 cases) | keyboard 6, programmatic 8 | **0 / 0** |
| Full frozen S3-B harness, all 82 rows | 1609 CAPTURED / 147 NA / 0 BLOCKED | same statuses (R13 rerun after a cold-start timeout) |
| Full harness: action groups, targets, overflow, min text, Tab order | — | identical except one hover artifact (below) |
| Full harness: keyboard steps landing in the top/bottom chrome band | — | 59 probes better, **0 worse** |

`F26` pending at `390x844` shows Ant's `14` px picker "Clear" icon in the after
run. The same icon already appears in the before run (`F26-M` pending `1440`,
`F26-S` validation-error `1440`): it is the input's hover affordance under the
resting cursor, not a layout change.

### Owner close-out scope (2026-12-09)

Loader [`capture-scope.mjs`](capture-scope.mjs): the D2 loader plus the `540` px
cases, a WebKit switch (`OPTA_ENGINE=webkit`), the `F40` recovery drawer with
the D2 measurement on the drawer footer, and the `R29` report opened with the
`#rapor-ayrintilari` hash. Before = `docs/ui-009-p01-d2-scroll-review` at
`cf421ec` (`gitDirty: false`); after = this branch.

| Set | Chromium 140 before → after | WebKit 26 before → after |
| --- | --- | --- |
| `34` D2 cases, keyboard (`a`) | `11` → **`0`** | `7` → `2` (`33` applicable; both `200%` text) |
| D2, programmatic (`b`) | `22` → **`1`** (`F32` `G3b`) | `22` → `11` (all `200%` text) |
| `540` px, `8` cases, `a` / `b` | `6`/`8` → **`0`/`0`** | `5`/`8` → `3`/`4` (all `200%` text) |
| User wheel to the end (`c`) | `2`+`3` → unchanged | unchanged |
| `F40` drawer footer, `4` cases | `0` → `0`, positions identical | `0` → `0`, positions identical |
| `R29` `#rapor-ayrintilari` at `390x844`: focused heading | under the bottom nav (bottom `844` > nav top `782`) → **clear** (`391`–`421`) | under the nav → **clear** (`710`–`740`) |
| `R29` at `1440x960` | unchanged | unchanged |

- **Real product code:** every "after" run uses the committed rule, no probe.
  The `34` D2 cases reproduce the probe result in Chromium.
- **WebKit limits:** plain Tab skips buttons in WebKit, so the keyboard path
  uses `Alt+Tab` (Safari's "every item" traversal). `fs32` uses Chromium-only
  CDP and is `NOT_APPLICABLE`. WebKit resolves `rem` in the root element's own
  `scroll-padding` against the initial `16` px font size even when the harness
  sets `html { font-size: 200% }` (isolated check: Chromium `144` px, WebKit
  `72` px). So WebKit `200%` cases keep the `100%` clearance; every WebKit
  residual is such a case. The product sets no root font size; Safari's own text
  size setting was not reproducible in Playwright. The accepted F31/R22.1/Final B
  rules use the same `rem` values and share this limit.
- **Path `c`** (wheel to the end) is the user's own scrolling, which
  `scroll-padding` does not change; it stays with the D2 review findings.
- **Earlier accepted surfaces** (their own loaders, `S3B_ASSERT_VISIBLE=1`):
  F31 `4/4` and R22.1 `12/12` identical; Final B `285/285` captured on both
  sides with no pass/fail field changed. The differences are random
  `clientActionId`s (`F44B`), a `16` px larger `scrollY` with an unchanged
  viewport position (`F42B`, sticky footer, reproduced twice), and `16` px on
  `F08E` at `200%` `680`/`720` px, where `.product-form` declares only the top
  clearance and now also gets the bottom one.

Not covered: `F32` `G3a`/`G3b` (owner decision D2-b, separate design), real
devices, Safari's own text-size setting, assistive technology.

### `gitDirty`

The harness sets `gitDirty` from `git status --porcelain` over the whole
repository. The "after" manifests show `true` because this evidence directory
(and, for the scope runs, `DESIGN.md`) was uncommitted while they ran; `web/`
had no uncommitted change (`git status --porcelain -- web` empty), so they
measure `b2e0d37`'s product code. The "before" runs are clean (`gitDirty: false`).

Files: [`measurements.json`](measurements.json) (D2 and short-viewport booleans
before/after, full-harness comparison) and
[`capture-short-viewport.mjs`](capture-short-viewport.mjs) (the D2 loader plus
the eight `540` px cases). Raw output is archived locally (see the PR).

Verification on `b2e0d37` (Node `v22.23.3`): `npm run build` passed; full web
Vitest `303/303` files, `4108/4108` tests; `npm run bundle:check` (`108`
chunks, each `<= 500000` bytes); `npm run smoke:responsive` passed (includes
`job-detail-mobile-priority-geometry`, `focus-target-geometry`,
`mobile-shell-nav-geometry`, `weekly-report-*`). Server build/tests were not
run: no server file changed.

Raw archive (`16114` files: full-harness before/after, D2 after, `540` px,
the Chromium and WebKit scope runs, the F31/R22.1/Final B before/after runs
and the run logs): pre-release asset `p01-option-a-close-out.zip` of
[`ui-009-p01-option-a-evidence-b2e0d37`](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-option-a-evidence-b2e0d37),
SHA-256 `4d8ef9f3c2353bf4fd2ea5750ce68ed59c4976b71e335a42be85b45317ed8895`
(`1.05` GB). It supersedes the earlier local-only `ui-009-p01-option-a-b2e0d37.zip`.

Independent read-only review (Hydrogen Medium, run
`20261209-225429-hydrogen-medium-9a88`): no P1/P2/P3. It confirmed specificity
and source order against every per-surface block (including the WR-WEEK
`max-height: 540px` fallback), desktop and drawer scrolling unaffected, the
guard test's failure without the rule, and every README number against
`measurements.json`.

Re-verified after merging `main` `8e95307` (#649) into this branch: `npm run
build`, full web Vitest `303/303` files and `4108/4108` tests,
`npm run bundle:check` and `npm run smoke:responsive` passed.

### WebKit delta after UI-010

The [WebKit follow-up](webkit-follow-up/README.md) records the aligned baseline,
the root-font findings, the targeted browser reruns and the UI-010 keyboard
regression at product capture commit `2818533`. Its
[separate delta release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-option-a-webkit-delta-2818533)
contains the scoped measurements, selected captures and per-file manifest.
The [delta ZIP SHA-256](webkit-follow-up/p01-option-a-webkit-delta-2818533.zip.sha256)
belongs to the new archive. The original 16,114-file archive and its checksum
remain the historical evidence for `b2e0d37`.
