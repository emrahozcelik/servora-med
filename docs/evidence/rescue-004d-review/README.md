# RESCUE-004/D1 P2 — Untrusted Recovery Preview Guard (final candidate)

Captured on November 29, 2026 from local source commit
`9ecc090f0d4f558d02575efd6df15125873a68bf`
(`fix(web): stop previewing the recorded recovery choice while timing is unverified (RESCUE-004/D1 P2)`)
on branch `fleet/20261129-145552-deepseek-4b1e`, based exactly on
`947cbd86659021d51a635deee1efc6c8fd9dd4e6`. This evidence commit's direct parent
is the source commit; only `docs/evidence/rescue-004d-review/**` is added after
it. No push, PR, merge, deploy, or production write was made.

## Finding

The pre-fix raw matrix (`runs/20261129-144709-deepseek-61b4/evidence/raw2`)
was visually correct except for one cold-open state. While the opening canonical
read was pending or had failed, the old recorded/default `ACCEPT_PROPOSED_TIME`
selection stayed in state even though its radio was no longer rendered. The
preview still said the work would be moved to the proposed interval and accepted,
and the disabled footer still said `Önerilen zamanı onayla`, while that timing
was unverified. The same inconsistency named the plan after a failed opening
read.

## Fix

`web/src/jobs/ManagerRecoveryDrawer.tsx` now projects the existing
`selectedDecision` to `displayDecision` (line 620):

```ts
const displayDecision =
  blocked || canonicalBlocked || !selectedDecisionEligible ? null : selectedDecision;
```

- `selectedDecision`, every draft, the synchronous submission guard, and actual
  option eligibility are unchanged.
- `buildManagerRecoveryPreview` receives `displayDecision`; `data-recovery-preview`
  and the disabled footer label/destructive class use it too.
- A pending or failed canonical read, an invalidated choice, or the existing
  stale/refresh-required block renders the neutral
  `Devam etmek için yukarıdan bir karar seçin.` preview and `Kararı uygula`.
- A genuine eligible recorded choice still renders its exact preview
  (`ACCEPT` → `taşınacak … kabul edilmiş olacak`) and `Önerilen zamanı onayla`;
  an in-flight real write keeps its confirmation effects because the canonical
  facts are settled there.

## Regression (red then green)

`web/tests/rescue-004d1-recovery-freshness.test.tsx` adds
`never previews or labels the recorded ACCEPT choice while the opening canonical
read is pending or failed`:

1. Gated opening read → preview `NONE`, no `taşınacak` / `kabul edilmiş olacak`,
   disabled label `Güncel bilgiler yükleniyor…`.
2. Gate settles on the exact eligible VALID snapshot → ACCEPT checked, preview
   `ACCEPT_PROPOSED_TIME` with the acceptance text, label `Önerilen zamanı onayla`.
3. Reopen with a rejected read → preview `NONE`, neutral text, disabled
   `Kararı uygula`, while the recorded choice tolerated by the existing
   clearing effect is preserved.

The new test was executed first against the unmodified
`ManagerRecoveryDrawer.tsx` from the base commit and failed at the pending
preview assertion (`1 failed | 10 passed`; log
[regression-red-old-source.log](logs/regression-red-old-source.log)). It passes
on the source commit (`11 passed`; log
[regression-green-fixed-source.log](logs/regression-green-fixed-source.log)).

`web/scripts/connected-workflows-recovery-acceptance.mjs` adds exact AppShell
assertions inside the existing 16f and 16i blocks: one
`[data-recovery-preview="NONE"]` and zero
`[data-recovery-preview="ACCEPT_PROPOSED_TIME"]` while untrusted
(lines 2721 and 2958). 16f's later expired/invalidated and 16i's successful
retry-then-accept flows were unchanged and passed.

## Environment

| Item | Value |
| --- | --- |
| Source | `9ecc090f0d4f558d02575efd6df15125873a68bf` |
| Base | `947cbd86659021d51a635deee1efc6c8fd9dd4e6` |
| Node.js | `v22.23.3` |
| Browser | Headless Chromium `140.0.7339.186` (Playwright driver `1.55.1`; the browser version is Chromium 140, not “Playwright 140”) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Dependencies | Real ignored `web/node_modules` cloned copy-on-write (`cp -cR`) from worktree `20261129-115919-deepseek-c0d1`; no symlink or CSS fallback |
| Runner | `web/scripts/connected-workflows-recovery-acceptance.mjs` |

The runner drives the real React entry, `ServoraAntProvider`, `AppShell`, the
`/jobs/:id` route, and production CSS against a synthetic `/api/**` boundary. No
production, live backend, or PostgreSQL database was used.

## Seven matrix settings (all passed)

| Setting | CSS viewport | Drawer | Capture |
| --- | --- | --- | --- |
| Small mobile | `320 × 800` | `320` | [page](screenshots/small-mobile.png) / [drawer](screenshots/small-mobile-drawer.png) / [keep-time](screenshots/recovery-keep-time-small-mobile-320.png) / [comparison](screenshots/recovery-slot-comparison-small-mobile-320.png) |
| Standard phone | `390 × 844` | `390` | [page](screenshots/phone.png) / [drawer](screenshots/phone-drawer.png) / [keep-time](screenshots/recovery-keep-time-phone-390.png) / [comparison](screenshots/recovery-slot-comparison-phone-390.png) |
| Tablet | `768 × 1024` | `480` | [page](screenshots/tablet.png) / [drawer](screenshots/tablet-drawer.png) / [keep-time](screenshots/recovery-keep-time-tablet-768.png) / [comparison](screenshots/recovery-slot-comparison-tablet-768.png) |
| Desktop | `1440 × 900` | `896` | [page](screenshots/desktop.png) / [drawer](screenshots/desktop-drawer.png) / [keep-time](screenshots/recovery-keep-time-desktop-1440.png) / [comparison](screenshots/recovery-slot-comparison-desktop-1440.png) |
| 200% text | `390 × 844`, root `32px` | `390` | [page](screenshots/text-200.png) / [drawer](screenshots/text-200-drawer.png) / [keep-time](screenshots/recovery-keep-time-text-200-390.png) / [comparison](screenshots/recovery-slot-comparison-text-200-390.png) |
| 400% reflow equivalent | `320 × 225`, DPR 4 | `320` | [page](screenshots/reflow-400-equivalent.png) / [drawer](screenshots/reflow-400-equivalent-drawer.png) / [keep-time](screenshots/recovery-keep-time-reflow-400-equivalent-320.png) / [comparison](screenshots/recovery-slot-comparison-reflow-400-equivalent-320.png) |
| Reduced motion | `390 × 844` | `390` | [page](screenshots/reduced-motion.png) / [drawer](screenshots/reduced-motion-drawer.png) / [keep-time](screenshots/recovery-keep-time-reduced-motion-390.png) / [comparison](screenshots/recovery-slot-comparison-reduced-motion-390.png) |

## Preview and timing captures (`390 × 844` unless noted)

- **Before the fix** (raw2, same base): pending open showed the ACCEPT plan
  [before-fix-open-pending-390.png](screenshots/before-fix-open-pending-390.png);
  failed open did too
  [before-fix-open-error-390.png](screenshots/before-fix-open-error-390.png).
- **After the fix**: pending open is neutral
  [recovery-timing-open-pending-390.png](screenshots/recovery-timing-open-pending-390.png);
  failed open is neutral with `Kararı uygula`
  [recovery-timing-open-error-390.png](screenshots/recovery-timing-open-error-390.png).
- Unknown-timing manual retry: [ready](screenshots/recovery-timing-unknown-refresh-ready-390.png)
  → [reloaded VALID](screenshots/recovery-timing-unknown-reloaded-valid-390.png).
- Untrusted older VALID reply rejected: [recovery-timing-monotonic-old-reply-rejected-390.png](screenshots/recovery-timing-monotonic-old-reply-rejected-390.png);
  current EXPIRED fact after retry: [fact](screenshots/recovery-timing-monotonic-expired-fact-390.png).
- Valid upcoming / end reached / start reached: [valid](screenshots/recovery-timing-valid-upcoming-390.png),
  [end](screenshots/recovery-timing-end-reached-390.png),
  [start](screenshots/recovery-timing-start-reached-390.png) / [drawer](screenshots/recovery-timing-start-reached-drawer-390.png).
- 409 reload: [before](screenshots/recovery-timing-409-reload-390.png) /
  [reloaded EXPIRED](screenshots/recovery-timing-409-reloaded-expired-390.png);
  invalidated explicit choice: [expired](screenshots/recovery-timing-open-expired-invalidated-390.png) /
  [reschedule success](screenshots/recovery-timing-invalidated-reschedule-success-390.png).
- Eligible ACCEPT: [selected drawer](screenshots/decision-accept-proposed-time-drawer.png) /
  [successful receipt](screenshots/decision-accept-proposed-time-success.png).
  The exact eligible preview text and enabled submit before this success are
  asserted by the new test and by 16i's retry→ACCEPT→submit path.
- Open wheel: [reschedule](screenshots/decision-reschedule-wheel-open.png) /
  [slot comparison](screenshots/recovery-slot-comparison-wheel-390.png).
- Pending and errors: [real write pending](screenshots/recovery-keep-time-pending-390.png),
  [opening error](screenshots/recovery-timing-open-error-390.png),
  [comparison loading](screenshots/recovery-slot-comparison-loading-390.png),
  [comparison error](screenshots/recovery-slot-comparison-error-390.png).
- Successful real writes: [keep-time](screenshots/recovery-keep-time-success-390.png),
  [slot comparison](screenshots/recovery-slot-comparison-success-390.png),
  [transfer](screenshots/decision-transfer-success.png).

## Verification (run from `web/` on source `9ecc090`, `TZ=UTC`, Node 22)

| Check | Command | Result | Log |
| --- | --- | --- | --- |
| Regression red | base `ManagerRecoveryDrawer.tsx` + new test, `vitest run tests/rescue-004d1-recovery-freshness.test.tsx` | failed as expected (`1 failed | 10 passed`) | [regression-red-old-source.log](logs/regression-red-old-source.log) |
| Regression green | `vitest run tests/rescue-004d1-recovery-freshness.test.tsx` | passed (`11/11`) | [regression-green-fixed-source.log](logs/regression-green-fixed-source.log) |
| Focused Vitest | `vitest run` (004d1, 004d, 004c, 004b, assignment-offer-detail, assignment-transfer-reschedule) | passed (`6/6` files, `110/110` tests) | [web-tests-focused.log](logs/web-tests-focused.log) |
| Build | `tsc -b && vite build` | passed | [web-build.log](logs/web-build.log) |
| AppShell acceptance | `FLEET_EVIDENCE_DIR=… CONNECTED_VISUAL_SOURCE=9ecc090… node scripts/connected-workflows-recovery-acceptance.mjs` | passed (`completed: true`, `issues: []`, `samples: 7`, `keepTimeMatrix: 7`, `slotComparisonMatrix: 7`, D1 `11/11`, Chromium `140.0.7339.186`) | [acceptance-run.log](logs/acceptance-run.log) / [summary](logs/acceptance-summary.log) |

Full web Vitest was independently re-run by the Codex reviewer at the exact
source `9ecc090f0d4f558d02575efd6df15125873a68bf` (`TZ=UTC`, Node 22):
`284` files and `3854/3854` tests passed, `exit=0`
([reviewer-web-tests-full-summary.log](logs/reviewer-web-tests-full-summary.log)).
The earlier `3853/3853` result predates this preview guard; the focused `110/110`
plus the 7-mode AppShell run remain the local executed evidence.

The first acceptance attempt failed before reaching 16f/16i in the pre-existing
RESCUE-004/C slot-comparison block (`current` state `ready` instead of `loading`
at `connected-workflows-recovery-acceptance.mjs:2327`, after a Vite proxy
`ECONNREFUSED`). That block is outside this D1 preview change and its assertions
were untouched. The identical command was rerun once and passed; both logs are
kept for transparency in
[acceptance-run-attempt1-failed.log](logs/acceptance-run-attempt1-failed.log).

## Evidence files

- [measurements.json](measurements.json) — raw runner report; `source` is
  `9ecc090f0d4f558d02575efd6df15125873a68bf`, `completed: true`, `issues: []`.
- [comparison-vs-a.json](comparison-vs-a.json) — baseline
  `d2bc099d4bd3131228f951d54e425ac24e75d9be`, candidate `9ecc090f…`.
- [logs/](logs/) — build, focused, red/green regression, acceptance, summary,
  source state, and the failed first attempt.
- [screenshots/](screenshots/) — before/after preview proof, seven matrix
  examples, unknown retry, old-reply rejection, pending, error, wheel, and
  success captures.

## Scope boundary

Remaining RESCUE-004 work is **D2 only**: future remaining/elapsed offer
response and appointment durations. No D2 behavior is claimed or changed here;
the prior base and test-runner commit subjects that said D2 were mislabeled. The
scope of this evidence is RESCUE-004/D1 P2.

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do
  not replace Safari/WebKit or physical devices.
- The synthetic `/api/**` boundary verifies client transport and rendered UI,
  not backend timing computation or PostgreSQL.
- The evidence commit is local-only; any repository URL would resolve only after
  an authorized push.
