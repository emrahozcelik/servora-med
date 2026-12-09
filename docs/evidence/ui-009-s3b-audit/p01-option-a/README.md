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

Not covered: `F32` `G3a`/`G3b` (owner decision D2-b, separate), WebKit/Safari,
real devices, assistive technology.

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

Raw archive (`10321` files: full-harness before/after, D2 after, short-viewport
before/after, run logs): `web/.ui-evidence/ui-009-p01-option-a-b2e0d37.zip` in
the main checkout, SHA-256
`3c24be8824ad62bb550bb0421a06a01c01fb8ee6a77dc1d8d2d0f0c2ed973233` (780 MB;
gitignored, not a release asset).

Independent read-only review (Hydrogen Medium, run
`20261209-225429-hydrogen-medium-9a88`): no P1/P2/P3. It confirmed specificity
and source order against every per-surface block (including the WR-WEEK
`max-height: 540px` fallback), desktop and drawer scrolling unaffected, the
guard test's failure without the rule, and every README number against
`measurements.json`.
