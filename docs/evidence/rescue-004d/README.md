# RESCUE-004/D1 Server-Derived Recovery Timing — Local Candidate Acceptance

Captured on November 29, 2026 from source commit
[`94d52b830ccf193217cdff8b4ea922614ac535c9`](https://github.com/emrahozcelik/servora-med/commit/94d52b830ccf193217cdff8b4ea922614ac535c9)
(`fix(web): apply RESCUE-004/D1 review guards and shared status styling`)
on `fleet/20261129-115919-deepseek-c0d1`.

That source commit is based on the reviewed backend
[`0a5614eecda7a35856c1db2fb5ba80548ffba498`](https://github.com/emrahozcelik/servora-med/commit/0a5614eecda7a35856c1db2fb5ba80548ffba498)
(`feat(job-cards): add server-derived recovery timing facts`), imports the completed
Hydrogen `web/**` net source
[`d1e59537f15b8d3d531f24b2648032fd1cea8cfb`](https://github.com/emrahozcelik/servora-med/commit/d1e59537f15b8d3d531f24b2648032fd1cea8cfb)
(base `ca9107792ec1bb7b0b5ea1c8175614c4e57e1e6d`), then applies the review
corrections below. Only `docs/evidence/rescue-004d/**` changed after
`94d52b830ccf193217cdff8b4ea922614ac535c9`; the evidence commit's direct parent
is that source commit. No push, PR, merge, deploy, or production write was made.

## Scope

- The client consumes only the optional top-level `JobCard.recoveryTiming`
  (`evaluatedAt`, `proposalStatus: NONE | VALID | EXPIRED`,
  `scheduledStartPassed`, `scheduledEndPassed`) returned by the server.
- `resolveJobRecoveryTiming` fails closed to `UNKNOWN` when the field is absent,
  malformed, internally contradictory, or lacks the bounds needed for a factual
  status. No browser `Date.now()` is read on any recovery timing surface.
- Proposal validity and appointment boundary facts are shown as factual server
  observations. `ACCEPT_PROPOSED_TIME` remains gated by existing permissions,
  conflict, and mutation checks; the client does not add eligibility, risk,
  priority, occupancy, or ranking rules.
- The open `ManagerRecoveryDrawer` re-evaluates a same-version canonical
  `recoveryTiming` refresh without discarding the user-entered draft. If the
  selected action disappears (for example `ACCEPT_PROPOSED_TIME` after server
  `EXPIRED`), only that selection is replaced by the current safe default.
- The assigned STAFF view keeps its existing offer facts but never receives
  management-only proposal expiry/unknown instructions.
- `GENERAL_TASK` planned time is not called a customer appointment.

## Review corrections verified in the source commit

1. **Temporal `VALID` copy no longer promises action availability.** The note
   now says `Sunucunun son kontrolünde önerilen zaman henüz gelmedi.` instead
   of `sunucu zamanına göre doğrudan onaylanabilir.` Actual eligibility remains
   decided by the existing permission, conflict, and mutation gates.
2. **STAFF role guard restored in `AssignmentOfferSection`.** `proposalFact` is
   resolved only inside `recovery = management && hasManagementRecoveryOffer(job)`.
   The new DOM regression renders the real section as the owning STAFF member on
   `EXPIRED` and `UNKNOWN` timing, proves no management expiry note or
   `personelden yeni bir zaman isteyin` guidance appears, and proves the existing
   offer state row (`Reddedildi`) remains visible.
3. **Same-version drawer freshness.** `ManagerRecoveryDrawer` keeps the open form
   draft but builds its plan from the latest matching `job.recoveryTiming` when
   id, version, change request id, and assignment offer id all match. A new DOM
   regression opens the drawer on `VALID`, supplies a same-version canonical
   `EXPIRED` snapshot with a contradictory future browser clock (`2035`), and
   proves `ACCEPT_PROPOSED_TIME` is removed, `RESCHEDULE` becomes selected, the
   draft field set survives, and the expired note renders. Both this test and
   the STAFF guard test were also run against the pre-fix source and failed
   before the fixes were restored.
4. **Shared spacing/status classes.** The proposed local
   `.assignment-offer-timing-note` gap/margin/font rules were removed. Notes use
   the existing `.field-status` inline status sizing and `.detail-feedback-icon`
   icon sizing; `.job-recovery-header` retains its original `0.75rem` gap with
   only wrapping/overflow handling added. Icon + text states remain; no new card
   or picker was added.
5. **`GENERAL_TASK` wording.** The policy accepts a `planned` subject and the
   drawer/offer fact row says `Planlanan zaman durumu` (not `Randevu zaman
   durumu`) for `GENERAL_TASK`; the `UNKNOWN` label becomes `Planlanan zaman
   durumu bilinmiyor`. The existing AppShell `general-task-reassign` lane now
   asserts this wording inside the real drawer while backend facts remain
   `UNKNOWN`.

## Environment

| Item | Value |
| --- | --- |
| Source | `94d52b830ccf193217cdff8b4ea922614ac535c9` |
| Parent import commit | `d767a1c` (cherry-pick of Hydrogen `d1e59537f15b8d3d531f24b2648032fd1cea8cfb`, `web/**` only) |
| Backend base | `0a5614eecda7a35856c1db2fb5ba80548ffba498` |
| Imported Hydrogen base | `ca9107792ec1bb7b0b5ea1c8175614c4e57e1e6d` |
| Node.js / npm | `v22.23.3` / bundled npm |
| Browser | Headless Chromium `140.0.7339.186` (Playwright) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Dependencies | Real ignored `web/node_modules` directory cloned copy-on-write (`cp -cR`) from worktree `20261129-103135-deepseek-b578`; no symlink, linked dependency tree, or CSS fallback |
| Role / module flags | Synthetic `MANAGER` for AppShell; synthetic owning `STAFF` for the guard test; `overviewDashboard: false`, `calendar: false`, `messaging: false` |
| Runner | `web/scripts/connected-workflows-recovery-acceptance.mjs` |

The runner drove the real React entry, `ServoraAntProvider`, `AppShell`, the
`/jobs/:id` route and production CSS, including the self-hosted `Source Sans 3
Variable` webfont files served by Vite from that real dependency tree
(`sourceSansLoaded: true` in all seven modes). No production, live backend, or
PostgreSQL database was used by the UI acceptance runner.

## Seven matrix settings

| Setting | CSS viewport | Drawer | Overflow | Min target (CSS px) | Capture |
| --- | --- | --- | --- | --- | --- |
| Small mobile | `320 × 800` | `320` (1 col) | `false` | `44` | [320](screenshots/small-mobile.png) / [drawer](screenshots/small-mobile-drawer.png) |
| Standard phone | `390 × 844` | `390` (1 col) | `false` | `44` | [390](screenshots/phone.png) / [drawer](screenshots/phone-drawer.png) |
| Tablet | `768 × 1024` | `480` (1 col) | `false` | `44` | [768](screenshots/tablet.png) / [drawer](screenshots/tablet-drawer.png) |
| Desktop | `1440 × 900` | `896` (2 col, 24 px gap) | `false` | `44` | [1440](screenshots/desktop.png) / [drawer](screenshots/desktop-drawer.png) |
| 200% text | `390 × 844`, root `32px` | `390` (1 col) | `false` | `88` | [200%](screenshots/text-200.png) / [drawer](screenshots/text-200-drawer.png) |
| 400% reflow equivalent | `320 × 225`, DPR 4 | `320` (1 col) | `false` | `44` | [400%](screenshots/reflow-400-equivalent.png) / [drawer](screenshots/reflow-400-equivalent-drawer.png) |
| Reduced motion | `390 × 844` | `390` (1 col) | `false` | `44` | [reduced](screenshots/reduced-motion.png) / [drawer](screenshots/reduced-motion-drawer.png) |

Raw values are in [measurements.json](measurements.json) and the derived table in
[logs/acceptance-7mode-summary.log](logs/acceptance-7mode-summary.log). The real
shared navigations, wheel datetime fields, loading/error/pending/success states,
and D1 clock-skew scenes all ran in the same pass.

## D1 and regression captures (`390 × 844` unless noted)

- Server `VALID` + contradictory browser `2035` clock: [recovery-timing-valid-upcoming-390.png](screenshots/recovery-timing-valid-upcoming-390.png)
- Server `EXPIRED` + `END_REACHED` with contradictory browser `2020` clock: [recovery-timing-end-reached-390.png](screenshots/recovery-timing-end-reached-390.png)
- Start reached without claiming the job started: [recovery-timing-start-reached-390.png](screenshots/recovery-timing-start-reached-390.png) / [drawer](screenshots/recovery-timing-start-reached-drawer-390.png)
- Unknown/legacy timing matrix: [phone](screenshots/recovery-timing-unknown-phone-390.png) / [drawer](screenshots/recovery-timing-unknown-phone-drawer-390.png), [320](screenshots/recovery-timing-unknown-small-mobile-320.png) / [drawer](screenshots/recovery-timing-unknown-small-mobile-drawer-320.png), [1440](screenshots/recovery-timing-unknown-desktop-1440.png) / [drawer](screenshots/recovery-timing-unknown-desktop-drawer-1440.png), [200% text](screenshots/recovery-timing-unknown-text-200-390.png) / [drawer](screenshots/recovery-timing-unknown-text-200-drawer-390.png)
- `409 ASSIGNMENT_PROPOSAL_EXPIRED` reload: [before reload](screenshots/recovery-timing-409-reload-390.png) / [reloaded EXPIRED](screenshots/recovery-timing-409-reloaded-expired-390.png)
- Reschedule drawer with the wheel datetime field open (`Yarın · 17 · 00`): [decision-reschedule-wheel-open.png](screenshots/decision-reschedule-wheel-open.png)
- Existing `GENERAL_TASK` keep-time lane with corrected planned-time wording: [recovery-keep-time-general-task-390.png](screenshots/recovery-keep-time-general-task-390.png)
- Existing recovery regressions: [keep time](screenshots/recovery-keep-time-phone-390.png), [loading](screenshots/recovery-keep-time-loading-390.png), [validation](screenshots/recovery-keep-time-validation-390.png), [no availability](screenshots/recovery-keep-time-no-availability-390.png), [slot comparison](screenshots/recovery-slot-comparison-desktop-1440.png), [pending transfer](screenshots/decision-transfer-pending.png), [successful transfer](screenshots/decision-transfer-success.png), [unknown transfer outcome](screenshots/decision-transfer-outcome-unknown.png)

## Verification (all run from `web/` on clean source `94d52b8`, `TZ=UTC`)

| Check | Command | Result | Log |
| --- | --- | --- | --- |
| Build | `npm run build` | passed (`1753` modules transformed; `tsc -b` + `vite build`) | [web-build.log](logs/web-build.log) |
| Bundle budget | `npm run bundle:check` | passed (`95` JS chunks, each ≤ `500000` bytes) | [bundle-check.log](logs/bundle-check.log) |
| Focused Vitest | `npx vitest run` (004d, 004c, 004b, 003b, 002, 001, assignment-offer-detail, assignment-transfer-reschedule, job-detail-child-receipts, jobs-api) | passed (`10/10` files, `280/280` tests) | [web-tests-focused.log](logs/web-tests-focused.log) |
| Full web Vitest | `npx vitest run` | passed (`283/283` files, `3843/3843` tests) | [web-tests-full.log](logs/web-tests-full.log) |
| Playwright 7-mode AppShell acceptance | `FLEET_EVIDENCE_DIR=… CONNECTED_VISUAL_SOURCE=94d52b8… node scripts/connected-workflows-recovery-acceptance.mjs` | passed (`completed: true`, `issues: []`, `samples: 7`, `keepTimeMatrix: 7`, `slotComparisonMatrix: 7`, D1 5/5, `Source Sans 3` loaded in every mode) | [acceptance-7mode-summary.log](logs/acceptance-7mode-summary.log) |

Full-suite count increased from the Hydrogen baseline `3840` to `3843`
(+3 new regressions). The source tree was clean at the time of every logged
command; [source-state.log](logs/source-state.log) records the exact SHA,
branch, status, and bases.

## Evidence files

- [measurements.json](measurements.json) — raw runner report; `source` is
  `94d52b830ccf193217cdff8b4ea922614ac535c9`, `completed: true`, `issues: []`.
- [comparison-vs-a.json](comparison-vs-a.json) — runner comparison;
  `candidateSource` is `94d52b830ccf193217cdff8b4ea922614ac535c9`.
- [logs/](logs/) — build, bundle, focused/full test, acceptance summary, and
  source-state records.
- [screenshots/](screenshots/) — curated D1, `GENERAL_TASK`, matrix, and
  regression captures.

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do
  not replace Safari/WebKit or physical mobile devices.
- The synthetic `/api/**` boundary verifies client transport, same-version
  snapshot handling, proposal/appointment rendering, and rendered UI. Backend
  timing computation is governed by the reviewed backend at `0a5614e` and its
  separate server evidence; it was not re-run or modified by this web worker.
- The evidence commit is local-only. The GitHub commit URL above is the future
  publish reference and will resolve only after an authorized push.
