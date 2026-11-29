# RESCUE-004/C Manager Recovery `REASSIGN_AND_RESCHEDULE` Versioned Slot Comparison — Rendered Acceptance

Captured on November 29, 2026 from source commit
[`44d0a921ab33e5c25bdf24f42bce59ee98652fd1`](https://github.com/emrahozcelik/servora-med/commit/44d0a921ab33e5c25bdf24f42bce59ee98652fd1)
(`fix(web): confirm versioned slot anchors and invalidate whole comparisons on bad receipts`)
on `fleet/20261129-103135-deepseek-b578`. That source commit is based on the accepted
backend `5591d8bcd06a4e0ea5c9dd6c19d631d8a329295a` and imports the completed
Hydrogen `web/**` net diff `b60c878ed853cf6db4d49e8ee6af28358e869500..956591fc2b09c64b535269307e984202c6e6bc0b`,
then applies the PR #546 review corrections below. Only `docs/evidence/rescue-004c/**`
changed after `44d0a921ab33e5c25bdf24f42bce59ee98652fd1`; the evidence commit's
direct parent is that source commit.

## Scope

- Scoped to `REASSIGN_AND_RESCHEDULE` (`Personeli ve zamanı değiştir`) inside the
  existing `ManagerRecoveryDrawer` (`StaffSlotComparison` + `useAvailableSlotSearch`),
  active only when an eligible active replacement `STAFF` user is selected and a valid
  on-site schedule/search input exists (`SALES_MEETING` or `PRODUCT_DELIVERY`, non-empty
  `customerId`, valid datetime).
- Both comparison requests send the shared canonical anchor plus
  `expectedJobVersion` (and `jobCardId`). Every versioned response must echo the
  exact matching `jobVersion`; the anchor adopts the server-confirmed version when
  the receipt arrives.
- The preserved-anchor shortcut is based on the settled `resolvedScope`:
  server-confirmed `jobVersion`, matching assignee/job card, matching requested
  anchor scope, and the clicked local time present in the returned slots. Choosing
  a returned slot therefore keeps the prior shared anchor and fires no new current
  Staff lookup; the selected row never stays stale against a moved anchor.
- An absent, non-integer, or mismatched `jobVersion` receipt now invalidates the
  **whole** versioned comparison exactly like `409 VERSION_CONFLICT`: both rows
  become `Güncel değil`, selectable chips are removed, the fieldset and submit are
  disabled, and the shared `En güncel bilgileri yükle` control reloads canonical
  state. Ordinary unversioned/HTTP errors stay row-local and never claim a
  comparison conflict.
- Legacy `REASSIGN_KEEP_TIME` (`GET /recovery-staff-candidates`, manual refresh,
  `409` reselect), unversioned `RESCHEDULE`, past-start/reason drawers,
  `GENERAL_TASK` / `START_ONLY` lanes, `RESCHEDULE`, `CORRECT`,
  `ACKNOWLEDGED_ONLY`, `REJECT_CHANGE_REQUEST`, `CANCEL`, mobile lifecycle/nav,
  and both optional modules off remain unchanged. No new picker, ranking,
  workload metric, or algorithm was added.

## Review corrections verified in the source commit

1. **Anchor confirmed by the server, not by the request label.** When a versioned
   result arrives, `useAvailableSlotSearch` stores `{ ...requestedScope, jobVersion: receipt.jobVersion }`
   as both `anchor` and `resolvedScope`. A caller whose request scope carries
   `jobVersion: null` still gets a confirmed version on the anchor.
2. **Preserved-anchor decision cannot mix anchors.** `ManagerRecoveryDrawer`
   no longer tests `anchor.jobVersion`; it requires the settled `resolvedScope`
   to match the reviewed job version, the selected assignee, the job card, and
   the currently requested anchor scope (request identity), plus the clicked slot
   in the returned list. The DOM test clicks a returned slot on a versioned
   comparison and proves zero additional `/available-slots` calls after 300 ms.
3. **Bad receipt fails the whole comparison.** Missing/mismatched receipts (both
   the resolved-response path and the `ApiError INVALID_RESPONSE` path) set the
   shared comparison-invalidated flag, so neither row can look valid. A new DOM
   test covers a missing receipt on the selected side followed by a late valid
   current reply, and a wrong receipt on the current side followed by a late
   valid selected reply; both stay stale with no chips and only the shared reload.
4. **Generic isolation retained.** Unversioned `INVALID_RESPONSE`, ordinary 404
   `unavailable`, and 500 `error` remain row-local; the unversioned `RESCHEDULE`
   lane still receives `{ slots }` without `jobVersion` and shows its chip.

## Environment

| Item | Value |
| --- | --- |
| Source | `44d0a921ab33e5c25bdf24f42bce59ee98652fd1` |
| Base | `5591d8bcd06a4e0ea5c9dd6c19d631d8a329295a` |
| Imported Hydrogen diff | `b60c878ed853cf6db4d49e8ee6af28358e869500..956591fc2b09c64b535269307e984202c6e6bc0b` (`web/**` only) |
| Node.js / npm | `v22.23.3` / `10.9.9` |
| Browser | Headless Chromium `140.0.7339.186` (Playwright) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Dependencies | Real `web/node_modules` hardlink-copied from the existing Hydrogen worktree; no symlinked/linked dependency tree and no CSS fallback |
| Role / module flags | Synthetic `MANAGER`; `overviewDashboard: false`, `calendar: false`, `messaging: false` |
| Runner | `web/scripts/connected-workflows-recovery-acceptance.mjs` |

The runner drove the real React entry, `ServoraAntProvider`, `AppShell`, the
`/jobs/:id` route and production CSS, including the self-hosted
`Source Sans 3 Variable` webfont files served by Vite from that real dependency
tree (`sourceSansLoaded: true` in all seven modes). No production, live backend,
or PostgreSQL database was used by the UI acceptance runner.

## Seven matrix settings (`REASSIGN_AND_RESCHEDULE` slot comparison active)

| Setting | CSS viewport | Drawer | Overflow | Min target (CSS px) | Capture |
| --- | --- | --- | --- | --- | --- |
| Small mobile | `320 × 800` | `320` (1 col) | `false` | `44` | [320](screenshots/recovery-slot-comparison-small-mobile-320.png) |
| Standard phone | `390 × 844` | `390` (1 col) | `false` | `44` | [390](screenshots/recovery-slot-comparison-phone-390.png) |
| Tablet | `768 × 1024` | `480` (1 col) | `false` | `44` | [768](screenshots/recovery-slot-comparison-tablet-768.png) |
| Desktop | `1440 × 900` | `896` (2 col, 24 px gap) | `false` | `44` | [1440](screenshots/recovery-slot-comparison-desktop-1440.png) |
| 200% text | `390 × 844`, root `32px` | `390` (1 col) | `false` | `88` | [200%](screenshots/recovery-slot-comparison-text-200-390.png) |
| 400% reflow equivalent | `320 × 225`, DPR 4 | `320` (1 col) | `false` | `44` | [400%](screenshots/recovery-slot-comparison-reflow-400-equivalent-320.png) |
| Reduced motion | `390 × 844` | `390` (1 col) | `false` | `44` | [reduced](screenshots/recovery-slot-comparison-reduced-motion-390.png) |

The versioned fixture is JOB-011-compliant in every mode: the current Staff cell
is `2026-11-28T13:30:00.000Z`, rendered as `Cmt 28 Kas · 16:30–17:30`
(Europe/Istanbul), on the 30-minute grid with no Sunday, past, or
request-time-or-earlier candidate.

## Interactive state & existing UI captures (`390 × 844` unless noted)

- Independent loading (`current` searching while `selected` ready): [recovery-slot-comparison-loading-390.png](screenshots/recovery-slot-comparison-loading-390.png)
- Independent error (`current` 500 `Yüklenemedi` while `selected` ready and submit enabled): [recovery-slot-comparison-error-390.png](screenshots/recovery-slot-comparison-error-390.png)
- Mixed-version race `409 VERSION_CONFLICT`: both rows stale, chips removed, shared reload: [recovery-slot-comparison-conflict-390.png](screenshots/recovery-slot-comparison-conflict-390.png)
- Open `WheelDateTimeField` inside `REASSIGN_AND_RESCHEDULE`: [recovery-slot-comparison-wheel-390.png](screenshots/recovery-slot-comparison-wheel-390.png)
- Pending `PATCH` (`Kaydediliyor…`, disabled): [recovery-slot-comparison-pending-390.png](screenshots/recovery-slot-comparison-pending-390.png)
- Confirmed receipt (`detail-feedback-confirmed`): [recovery-slot-comparison-success-390.png](screenshots/recovery-slot-comparison-success-390.png)
- Existing UI regressions:
  - Recovery drawer baseline (`390`): [phone-drawer.png](screenshots/phone-drawer.png)
  - Recovery drawer baseline (`1440`): [desktop-drawer.png](screenshots/desktop-drawer.png)
  - `REASSIGN_KEEP_TIME` (`390`): [recovery-keep-time-phone-390.png](screenshots/recovery-keep-time-phone-390.png)
  - `RESCHEDULE` open wheel (`390`): [decision-reschedule-wheel-open.png](screenshots/decision-reschedule-wheel-open.png)
  - Transfer `PATCH` committed receipt (`390`): [decision-transfer-success.png](screenshots/decision-transfer-success.png)

## Verification (all run from `web/` on source `44d0a921ab33e5c25bdf24f42bce59ee98652fd1`, `TZ=UTC`)

| Check | Command | Result | Log |
| --- | --- | --- | --- |
| Build | `npm run build` | passed (`1753` modules transformed; `tsc -b` + `vite build`) | [build.log](logs/build.log) |
| Bundle budget | `npm run bundle:check` | passed (`95` JS chunks, each ≤ `500000` bytes) | [bundle-check.log](logs/bundle-check.log) |
| Focused Vitest | `npx vitest run` (available-slots hook/notice/job-detail; rescue-001/002/003b/004b/004c) | passed (`8/8` files, `93/93` tests) | [web-tests-focused.log](logs/web-tests-focused.log) |
| Full web Vitest | `npx vitest run` | passed (`282/282` files, `3831/3831` tests) | [web-tests-full.log](logs/web-tests-full.log) |
| Playwright 7-mode AppShell acceptance | `FLEET_EVIDENCE_DIR=… CONNECTED_VISUAL_SOURCE=44d0a921ab33e5c25bdf24f42bce59ee98652fd1 node scripts/connected-workflows-recovery-acceptance.mjs` | passed (`completed: true`, `issues: []`, `samples: 7`, `keepTimeMatrix: 7`, `slotComparisonMatrix: 7`, `slotComparisonSnapChecks: 7`, `83` screenshots, `Source Sans 3` loaded in every mode) | [acceptance-7mode.log](logs/acceptance-7mode.log) |

The full `282/3831` web pass is the current baseline; the prior Hydrogen
`3829`-test pass is treated as a prior baseline only. The focused suite includes
the corrected receipt expectations, the two new DOM scenarios, and the existing
recovery/legacy lanes.

Version-conflict proof from the same acceptance run (`measurements.json` →
`interactions.slotComparisonVersionConflictProof`): both rows invalidated,
selectable suggestions removed, shared reload recovered at version 5, requests
`expectedJobVersion: 4, 4 → 5, 5`, `mutations: 0`, no page errors or unexpected
requests.

## Evidence files

- [measurements.json](measurements.json) — raw runner report; `source` is
  `44d0a921ab33e5c25bdf24f42bce59ee98652fd1`, `completed: true`, `issues: []`.
- [comparison-vs-a.json](comparison-vs-a.json) — runner comparison; `candidateSource`
  is `44d0a921ab33e5c25bdf24f42bce59ee98652fd1`.
- [screenshots/](screenshots/) — representative refreshed captures, including the
  version-conflict screen.
- [logs/](logs/) — build, bundle, focused/full test, and acceptance run records.

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do not
  replace Safari/WebKit or physical mobile devices.
- The synthetic `/api/**` boundary verifies client transport, versioned receipt
  handling, anchor reuse, stale-response rejection, whole-comparison invalidation,
  and rendered UI. The backend `POST /api/job-cards/available-slots` behavior is
  governed by the existing server suite at the accepted backend commit.
