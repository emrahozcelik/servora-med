# RESCUE-004/D2 Duplicate Offer Duration Audit — Local Candidate Acceptance

Captured on November 29, 2026 from source commit
`672fa37a38ba49b477f78c3f6c99820d5e63e237`
(`test(web): center D2 duration captures`) on
`fleet/20261129-163119-deepseek-4fb3`.

The source commit builds directly on the delegated base
`8e6e7b4b420cd58405bfa54deeb0888f4baa2a71` (`8e6e7b4`,
`test(web): fix D2 acceptance offer and shared-duration scopes`). It contains the
already-integrated server D2 facts and the end-only / change-request web fixes.
The evidence commit is a direct child of `672fa37` and changes only
`docs/evidence/rescue-004d2/**`. No push, PR, merge, deploy, production write,
or credential change was made.

## Finding

`ManagerRecoverySection` is mounted for an open change request even when the
job's current assignment offer is `OPEN`. Its D2 offer deadline fact was derived
unconditionally from the shared recovery timing, so an `OPEN` offer plus a
coexisting change request rendered the same `Yanıt süresi` twice:

1. once in `ManagerRecoverySection`'s flat shared facts; and
2. once in the normal `AssignmentOfferSection`.

That made the same offer duration appear twice on one `JobDetail` and made a
global visual locator such as `[data-assignment-offer-deadline-delta]` hit two
matches. Appointment durations for change-request-only jobs were correct and
must stay in the shared facts.

## Product correction

`web/src/jobs/ManagerRecoverySection.tsx` now derives the offer deadline fact
only for the section's own local recovery offer:

```ts
const offerDeadlineFact = offer !== null ? describeOfferDeadlineDurationFact(timing) : null;
```

- `ManagerRecoverySection` owns the response duration only when its existing
  local `offer` is a management recovery offer (`DECLINED`, `RELEASED`,
  `EXPIRED`, or the planned-window `WITHDRAWN` shape).
- Normal `AssignmentOfferSection` continues to own `OPEN` / normal `EXPIRED`
  offer durations.
- Appointment start/end facts and `evaluatedAt` remain in the flat
  `.job-recovery-shared-facts` block for change-request-only jobs.
- No business rule, risk score, remote action, or label vocabulary was added.
  The normal relative offer row already uses the neutral `Yanıt süresi` label.

## Regression test

`web/tests/rescue-004d2-recovery-durations.test.tsx` gained a JobDetail-level
test that renders a job with an `OPEN` offer plus an open change request and
proves:

- the manager recovery section is mounted for the change request;
- the recovery section has no recovery offer branch and no
  `[data-assignment-offer-deadline-delta]`;
- the normal `OPEN` offer section owns exactly one
  `[data-assignment-offer-deadline-delta="remaining"]` (`30 dakika kaldı`);
- the recovery section still renders the flat appointment facts
  (`Planlanan başlangıç: 2 saat 30 dakika kaldı`,
  `Planlanan bitiş: 3 saat 30 dakika kaldı`).

The test failed against the pre-fix source with the duplicated span inside
`[data-manager-recovery="true"]`
([d2-red-before-fix.log](logs/d2-red-before-fix.log)) and passes after the fix.

The existing AppShell D2 lane was also tightened: the three 16j samples now
assert `count() === 1` for the offer duration and scroll the delta into the
captured viewport; the 16k change-request / end-only captures scroll the shared
facts into the captured viewport. The stale end-only expectation was corrected
from `3 saat 30 dakika` to the actual server value `1 gün 3 saat kaldı`; the
fixture and product behavior were not changed.

## Environment

| Item | Value |
| --- | --- |
| Final source | `672fa37a38ba49b477f78c3f6c99820d5e63e237` |
| Delegated base | `8e6e7b4b420cd58405bfa54deeb0888f4baa2a71` |
| Review range base | `7f16084e5b83489c50a3a3244d30e87717cb0438` |
| Node.js / npm | `v22.23.3` / `10.9.9` |
| Browser | Headless Chromium `140.0.7339.186` (Playwright `1.55.1`) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Dependencies | Real ignored `web/node_modules` clone (`cp -cR`) from worktree `20261129-145552-deepseek-4b1e`; no symlink or linked dependency tree |
| Role / module flags | Synthetic `MANAGER`; `overviewDashboard: false`, `calendar: false`, `messaging: false` |
| Runner | `web/scripts/connected-workflows-recovery-acceptance.mjs` |

The runner drove the real React entry, `ServoraAntProvider`, `AppShell`, the
`/jobs/:id` route and production CSS, including the self-hosted `Source Sans 3
Variable` webfont from the real dependency tree. No live backend, PostgreSQL
database, production environment, or remote action was used.

## Seven matrix settings

| Setting | CSS viewport | Drawer | Overflow | Min page target | Capture |
| --- | --- | --- | --- | --- | --- |
| Small mobile | `320 × 800` | `320` (1 col) | `false` | `44` | [page](screenshots/small-mobile.png) / [drawer](screenshots/small-mobile-drawer.png) |
| Standard phone | `390 × 844` | `390` (1 col) | `false` | `44` | [page](screenshots/phone.png) / [drawer](screenshots/phone-drawer.png) |
| Tablet | `768 × 1024` | `480` (1 col) | `false` | `44` | [page](screenshots/tablet.png) / [drawer](screenshots/tablet-drawer.png) |
| Desktop | `1440 × 900` | `896` (2 col) | `false` | `44` | [page](screenshots/desktop.png) / [drawer](screenshots/desktop-drawer.png) |
| 200% text | `390 × 844`, root `32px` | `390` (1 col) | `false` | `88` drawer | [page](screenshots/text-200.png) / [drawer](screenshots/text-200-drawer.png) |
| 400% reflow equivalent | `320 × 225`, DPR 4 | `320` (1 col) | `false` | `44` | [page](screenshots/reflow-400-equivalent.png) / [drawer](screenshots/reflow-400-equivalent-drawer.png) |
| Reduced motion | `390 × 844` | `390` (1 col) | `false` | `44` | [page](screenshots/reduced-motion.png) / [drawer](screenshots/reduced-motion-drawer.png) |

All seven modes have `triggerCount === duplicateTriggerCount === 1`, zero
horizontal document overflow, zero permanent-card nesting, a reachable drawer
footer, and every page/drawer target at or above the required minimum. Raw
values are in [measurements.json](measurements.json); the derived summary is in
[logs/acceptance-7mode-summary.log](logs/acceptance-7mode-summary.log).

## Comparison vs baseline A

[comparison-vs-a.json](comparison-vs-a.json) compares this candidate with the
stored baseline `d2bc099d4bd3131228f951d54e425ac24e75d9be`. In all seven modes:
page action buttons `9 → 1`, document overflow stayed zero, all targets stayed
at least `44` CSS px, and lifecycle order was preserved. Desktop remains the
only two-column drawer mode; every other mode is single-column.

## D2 duration captures

- `OPEN` offer + coexisting change request: exactly one offer duration in the
  normal section, `30 dakika kaldı` —
  [390](screenshots/recovery-durations-offer-open-390.png)
- `EXPIRED` offer in the past: `1 saat geçti` —
  [390](screenshots/recovery-durations-offer-expired-past-390.png)
- `EXPIRED` offer at the exact boundary: `sınır geldi` —
  [390](screenshots/recovery-durations-offer-expired-zero-390.png)
- Change-request-only shared planned facts at three widths:
  [320](screenshots/recovery-durations-change-request-320.png) /
  [390](screenshots/recovery-durations-change-request-390.png) /
  [1440](screenshots/recovery-durations-change-request-1440.png)
  (`Planlanan başlangıç: 1 gün 2 saat kaldı`,
  `Planlanan bitiş: 1 gün 3 saat kaldı`, evaluated-at visible)
- End-only schedule: only the end duration, no invented start —
  [390](screenshots/recovery-durations-end-only-390.png)
- D2 enough/elapsed clock-skew scene —
  [390](screenshots/recovery-durations-clock-skew-390.png)
- Legacy timing without durations: no countdown —
  [390](screenshots/recovery-durations-legacy-390.png)

## State and regression captures

- Reschedule drawer with the wheel datetime field open —
  [decision-reschedule-wheel-open.png](screenshots/decision-reschedule-wheel-open.png)
- Canonical open-read pending: D2 durations masked —
  [recovery-timing-open-pending-390.png](screenshots/recovery-timing-open-pending-390.png)
- Canonical open-read error: D2 durations masked, retry target reachable —
  [recovery-timing-open-error-390.png](screenshots/recovery-timing-open-error-390.png)
- 16f canonical reload invalidates the old proposal and renders the expired
  state —
  [recovery-timing-open-expired-invalidated-390.png](screenshots/recovery-timing-open-expired-invalidated-390.png)
- Transfer pending / success / unknown outcome —
  [pending](screenshots/decision-transfer-pending.png) /
  [success](screenshots/decision-transfer-success.png) /
  [unknown](screenshots/decision-transfer-outcome-unknown.png)
- Existing keep-time lane —
  [390](screenshots/recovery-keep-time-phone-390.png)
- Existing slot-comparison lane —
  [desktop 1440](screenshots/recovery-slot-comparison-desktop-1440.png)

## Verification (all run from `web/` on clean source `672fa37`, `TZ=UTC`)

| Check | Command | Result | Log |
| --- | --- | --- | --- |
| Web build | `npm run build` | passed (`tsc -b` + `vite build`, exit 0) | [web-build.log](logs/web-build.log) |
| Focused Vitest | `npx vitest run` (004d2, 004d1, 004d, 003b, assignment-offer-detail, assignment-offers-overview, job-detail) | passed (`7/7` files, `262/262` tests) | [web-tests-focused.log](logs/web-tests-focused.log) |
| Full web Vitest | `npx vitest run` | passed (`285/285` files, `3863/3863` tests) | [web-tests-full.log](logs/web-tests-full.log) |
| D2 red-before-fix regression | `TZ=UTC npx vitest run tests/rescue-004d2-recovery-durations.test.tsx` with the product fix reverted by patch | failed as expected (duplicate deadline span inside manager recovery), then reverted | [d2-red-before-fix.log](logs/d2-red-before-fix.log) |
| Playwright 7-mode AppShell acceptance | `FLEET_EVIDENCE_DIR=… CONNECTED_VISUAL_SOURCE=672fa37… node scripts/connected-workflows-recovery-acceptance.mjs` | passed (`completed: true`, `issues: []`, `samples: 7`, `keepTimeMatrix: 7`, `slotComparisonMatrix: 7`, D2 `10/10`) | [acceptance-7mode-summary.log](logs/acceptance-7mode-summary.log) |

Backend server build and the 358 focused server tests were already verified at
`e541457` (`feat(server): add recovery timing durations to job detail
(RESCUE-004/D2)`) and were not re-run by this web worker. The server source is
byte-identical to that verified commit:

```bash
git diff --stat e541457..HEAD -- server   # no output
```

The working tree was clean at the time of every logged command;
[source-state.log](logs/source-state.log) records the exact SHA, branch, clean
status, Node/npm/Playwright versions, and the clean whitespace check over
`7f16084..HEAD`. [git-commits.log](logs/git-commits.log) records the exact
source/evidence-range commits.

## Evidence files

- [measurements.json](measurements.json) — raw runner report:
  `source: 672fa37…`, `completed: true`, `issues: []`.
- [comparison-vs-a.json](comparison-vs-a.json) — seven-mode comparison against
  baseline A.
- [logs/](logs/) — build, focused/full tests, red-before-fix, acceptance
  summary, source state, and commit list.
- [screenshots/](screenshots/) — curated 7-mode, D2, pending/error, wheel,
  navigation, and success captures.

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do
  not replace Safari/WebKit or physical mobile devices.
- The synthetic `/api/**` boundary verifies client transport and rendered UI;
  it does not exercise a live PostgreSQL or production backend. The reviewed
  server behavior is owned by `e541457` and its separate evidence.
- The acceptance fixture for the 16j OPEN case intentionally keeps the
  coexisting change request so the manager recovery entry remains mounted. The
  expired samples keep the base `ACCEPTED` status, so the normal offer section
  owns their durations; the recovery section is mounted only for the change
  request.
- The evidence commit is local-only; it will resolve as a repository commit
  only after an authorized push.
