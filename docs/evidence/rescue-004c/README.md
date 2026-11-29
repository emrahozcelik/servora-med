# RESCUE-004/C Manager Recovery `REASSIGN_AND_RESCHEDULE` Earliest Slot Comparison — Rendered Acceptance

Captured on November 29, 2026, from base `8d28787e46fea92942fc2da1beb591681e90c6ec` on `fleet/20261129-081419-hydrogen-6fd8`, rendered directly from web source commit `1d6890a59eeb46c395759280f554326340468da6` (only `docs/evidence/rescue-004c/**` updated afterwards).

The runner drove the real React entry, `ServoraAntProvider`, `AppShell`, the `/jobs/:id` route, and production CSS (including self-hosted `Source Sans 3 Variable` webfont files served from Vite) through a local Vite dev server against a deterministic synthetic `/api/**` boundary (`EventSource` disabled, `serviceWorkers: 'block'`). No production, live backend, or PostgreSQL database was used by the UI acceptance runner.

## Scope

- Scoped to `REASSIGN_AND_RESCHEDULE` (`Personeli ve zamanı değiştir`) inside the existing `ManagerRecoveryDrawer` (`StaffSlotComparison` + `useAvailableSlotSearch`), active only when an eligible active replacement `STAFF` user is selected and a valid on-site schedule/search input exists (`SALES_MEETING` or `PRODUCT_DELIVERY`, non-empty `customerId`, valid datetime).
- Flattened directly beneath `AvailableSlotsNotice` (`Personel için uygun saatler`) using shared `.field-group`, `.job-row-facts`, `.form-help`, and `.status-chip` spacing and typography with a scoped `@media (min-width: 64rem)` 2-column layout rule — no nested card padding/border/background, no duplicate heading, no repeated `En erken öneri` chip label, and a stably mounted `role="status"` live region (`data-slot-comparison-status="true"`) that stays silent while loading and announces settled results.
- Reuses `transferSlotSearch` (`useAvailableSlotSearch`) for the selected replacement Staff and fires at most one matching canonical `POST /api/job-cards/available-slots` request for the current Staff on the exact same schedule anchor (`comparisonAnchor`), preserving that anchor when selecting chips in `AvailableSlotsNotice` and avoiding duplicate current-Staff requests when switching replacement Staff on the same anchor.
- Independently handles `loading`, `empty`, `error`, `unavailable` (`404 NOT_FOUND`), `stale` (mismatching assignee/time/job/version), and `ready` (earliest canonical slot `slots[0]` rendered directly inside `.status-chip--accepted` + `SignalGlyph`) states using shared `formatWheelDisplay` / `formatScheduledSlotRange` clock formatting, without workload metrics, risk/travel scores, ranking, auto-selection, or nested permanent cards.
- Preserves replacement time choice via `AvailableSlotsNotice`, `WheelDateTimeField`, and `ScheduleQuickControls`, one primary submit action (`Devret ve planla`), non-mutating preview, and the existing atomic versioned `PATCH`.
- Preserves `REASSIGN_KEEP_TIME` (`GET /recovery-staff-candidates`, manual refresh, `409` reselect), past-start/reason drawers, legacy `GENERAL_TASK` / `START_ONLY` lanes, `RESCHEDULE`, `CORRECT`, `ACKNOWLEDGED_ONLY`, `REJECT_CHANGE_REQUEST`, `CANCEL`, mobile lifecycle/nav, and both optional modules off (`overviewDashboard: false, calendar: false, messaging: false`).

## Environment

| Item | Value |
| --- | --- |
| Node.js | `v22.23.3` |
| Browser | Headless Chromium `140.0.7339.186` (Playwright emulation) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Role / module flags | Synthetic `MANAGER`; `overviewDashboard: false`, `calendar: false`, `messaging: false` |
| Runner | `web/scripts/connected-workflows-recovery-acceptance.mjs` |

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

## Interactive state & existing UI captures (`390 × 844` unless noted)

- Independent loading (`current` searching while `selected` ready): [recovery-slot-comparison-loading-390.png](screenshots/recovery-slot-comparison-loading-390.png)
- Independent error (`current` 500 `Yüklenemedi` while `selected` ready and submit enabled): [recovery-slot-comparison-error-390.png](screenshots/recovery-slot-comparison-error-390.png)
- Open `WheelDateTimeField` inside `REASSIGN_AND_RESCHEDULE`: [recovery-slot-comparison-wheel-390.png](screenshots/recovery-slot-comparison-wheel-390.png)
- Pending `PATCH` (`Kaydediliyor…`, disabled): [recovery-slot-comparison-pending-390.png](screenshots/recovery-slot-comparison-pending-390.png)
- Confirmed receipt (`detail-feedback-confirmed`): [recovery-slot-comparison-success-390.png](screenshots/recovery-slot-comparison-success-390.png)
- Existing UI regressions:
  - Recovery drawer baseline (`390`): [phone-drawer.png](screenshots/phone-drawer.png)
  - Recovery drawer baseline (`1440`): [desktop-drawer.png](screenshots/desktop-drawer.png)
  - `REASSIGN_KEEP_TIME` (`390`): [recovery-keep-time-phone-390.png](screenshots/recovery-keep-time-phone-390.png)
  - `RESCHEDULE` open wheel (`390`): [decision-reschedule-wheel-open.png](screenshots/decision-reschedule-wheel-open.png)
  - Transfer `PATCH` committed receipt (`390`): [decision-transfer-success.png](screenshots/decision-transfer-success.png)

## Verification summary (all run against commit `1d6890a59eeb46c395759280f554326340468da6`)

- `npm run build` (`tsc -b && vite build`): passed (`1753` modules transformed)
- `npm run bundle:check`: passed (`95` JS chunks, all within `500000` byte limit)
- Focused Vitest suite (8 files: `available-slots-hook`, `available-slots-notice`, `available-slots-job-detail`, `rescue-001`, `rescue-002`, `rescue-003b`, `rescue-004b`, `rescue-004c`): passed (`8/8` files, `88/88` tests)
- Full web Vitest suite (`TZ=UTC npx vitest run`): passed (`282/282` files, `3825/3825` tests)
- Playwright 7-mode AppShell acceptance (`connected-workflows-recovery-acceptance.mjs`): passed (`completed: true`, `issues: []`, `samples: 7`, `keepTimeMatrix: 7`, `slotComparisonMatrix: 7`, `slotComparisonSnapChecks: 7` including `320` and `200%`, `Source Sans 3 Variable` loaded in every mode, flattened no-card / zero-heading / non-redundant label checks passed, `23` interaction groups)

## Evidence files

- [measurements.json](measurements.json)
- [comparison-vs-a.json](comparison-vs-a.json)

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do not replace Safari/WebKit or physical mobile devices.
- Synthetic `/api/**` boundary verifies client transport, anchor reuse, stale response rejection, independent error/loading/empty states, and rendered UI; backend `POST /api/job-cards/available-slots` behavior is governed by the existing server suite.
