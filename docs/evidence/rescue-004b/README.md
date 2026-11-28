# RESCUE-004/B Manager Recovery `REASSIGN_KEEP_TIME` Candidate List — Rendered Acceptance

Recaptured on November 29, 2026, from base `86537cd2f0d4a45b45f766db28c1dc267f3ff6fd` (`Merge PR #544: RESCUE-004/A staff reservation recovery`) on `fleet/20261128-232641-hydrogen-f484`, rendered directly from web source commit `7d6e274f112842954c7ca0cb2af3f6d1ef332bb0` (code parity preserved to HEAD; only `docs/evidence/rescue-004b/**` updated afterwards).

The runner drove the real React entry, `ServoraAntProvider`, `AppShell`, the `/jobs/:id` route, and production CSS through a local Vite dev server against a deterministic synthetic `/api/**` boundary (`EventSource` disabled, `serviceWorkers: 'block'`). No production, live backend, or PostgreSQL database was used by the UI acceptance runner.

## Scope

- Scoped to `REASSIGN_KEEP_TIME` (`Başka personele devret`) inside the existing `ManagerRecoveryDrawer` (no new screen, drawer, or alternative slot picker).
- **Scheduled candidate lane:** Strictly gated by `selectedDecision === 'REASSIGN_KEEP_TIME'`, pre-start status (`NEW` or `ACCEPTED`), and `plannedIntervalShape(reviewedJob) === 'VALID'` (positive stored `SALES_MEETING` / `PRODUCT_DELIVERY` interval). Consumes `GET /api/job-cards/:id/recovery-staff-candidates?limit=25&offset=0` returning `{ jobCardId, jobVersion, scheduledAt, scheduledEndsAt, items: [{ id, name, availability: 'AVAILABLE' | 'CALENDAR_CONFLICT' }], limit, offset, hasMore }`. Never falls back to `listStaff` on eligible endpoint errors.
- **Legacy `listStaff → PATCH` lane:** Preserved for other valid `REASSIGN_KEEP_TIME` cases (`GENERAL_TASK`, historical on-site `START_ONLY` / `INCOMPLETE`, and unscheduled on-site `MISSING` jobs) with zero `/recovery-staff-candidates` calls, zero `/available-slots` calls, no availability claims, and the same atomic `PATCH { expectedVersion, assignedTo }`.
- Enforces `jobCardId`, `jobVersion`, and `scheduledAt`/`scheduledEndsAt` freshness against `reviewedJob`; drift blocks submission and exposes `En güncel bilgileri yükle`.
- Preserves native `<select required>`, `aria-invalid="false"` until invalid/interacted blur or submit, active-error-only `aria-describedby`, and focus restoration onto the actual invalid `<select>` after failed submission in both lanes.
- Labels `CALENDAR_CONFLICT` options as `disabled` with textual `(Takvim çakışması)` suffix in the scheduled lane, handles loading/error/retry/empty/no-availability and `hasMore` append paging (`offset + items.length`) with load-more retry, removes `AvailableSlotsNotice` from `REASSIGN_KEEP_TIME`, and keeps the existing preview and atomic `PATCH` + `onReassigned` cleanup path.
- Preserves `RESCHEDULE` and `REASSIGN_AND_RESCHEDULE` choose-new-time flows (`listStaff`, `WheelDateTimeField`, `ScheduleQuickControls`, `AvailableSlotsNotice`, `ReasonDialog`).

## Environment

| Item | Value |
| --- | --- |
| Node.js | `v22.23.3` |
| Browser | Headless Chromium `140.0.7339.186` (Playwright emulation) |
| Locale / timezone / clock | `tr-TR` / `Europe/Istanbul` / fixed `2026-11-26T11:00:00.000Z` (`TZ=UTC` process) |
| Role / module flags | Synthetic `MANAGER`; `overviewDashboard: false`, `calendar: false`, `messaging: false` |

## Seven matrix settings (`REASSIGN_KEEP_TIME` active)

| Setting | CSS viewport | Drawer | Overflow | Min target (CSS px) | Capture |
| --- | --- | --- | --- | --- | --- |
| Small mobile | `320 × 800` | `320` (1 col) | `false` | `44` | [320](screenshots/recovery-keep-time-small-mobile-320.png) |
| Standard phone | `390 × 844` | `390` (1 col) | `false` | `44` | [390](screenshots/recovery-keep-time-phone-390.png) |
| Tablet | `768 × 1024` | `480` (1 col) | `false` | `44` | [768](screenshots/recovery-keep-time-tablet-768.png) |
| Desktop | `1440 × 900` | `896` (2 col, 24 px gap) | `false` | `44` | [1440](screenshots/recovery-keep-time-desktop-1440.png) |
| 200% text | `390 × 844`, root `32px` | `390` (1 col) | `false` | `88` | [200%](screenshots/recovery-keep-time-text-200-390.png) |
| 400% reflow equivalent | `320 × 225`, DPR 4 | `320` (1 col) | `false` | `44` | [400%](screenshots/recovery-keep-time-reflow-400-equivalent-320.png) |
| Reduced motion | `390 × 844` | `390` (1 col) | `false` | `44` | [reduced](screenshots/recovery-keep-time-reduced-motion-390.png) |

## Interactive state captures (`390 × 844`)

- Loading: [recovery-keep-time-loading-390.png](screenshots/recovery-keep-time-loading-390.png)
- Initial load error + retry (`44 px` target): [recovery-keep-time-error-390.png](screenshots/recovery-keep-time-error-390.png)
- Paged conflict list + `Daha fazla personel göster` (`limit=25&offset=0` → `offset=25`, `44 px` target): [recovery-keep-time-paging-390.png](screenshots/recovery-keep-time-paging-390.png)
- Terminal no-availability state (submit disabled): [recovery-keep-time-no-availability-390.png](screenshots/recovery-keep-time-no-availability-390.png)
- Native select validation + active error `aria-describedby` + focus on `<select>`: [recovery-keep-time-validation-390.png](screenshots/recovery-keep-time-validation-390.png)
- Stale `jobVersion` / interval freshness lock + `En güncel bilgileri yükle`: [recovery-keep-time-stale-390.png](screenshots/recovery-keep-time-stale-390.png)
- `409 CALENDAR_CONFLICT` preserving draft: [recovery-keep-time-conflict-390.png](screenshots/recovery-keep-time-conflict-390.png)
- Controlled `PATCH` pending state: [recovery-keep-time-pending-390.png](screenshots/recovery-keep-time-pending-390.png)
- Confirmed receipt (`detail-feedback-confirmed`): [recovery-keep-time-success-390.png](screenshots/recovery-keep-time-success-390.png)
- Legacy `listStaff → PATCH` (`GENERAL_TASK`, no candidate/slot lookup, no availability claim): [recovery-keep-time-general-task-390.png](screenshots/recovery-keep-time-general-task-390.png)
- Legacy `listStaff → PATCH` (historical `START_ONLY` `PRODUCT_DELIVERY`, no candidate/slot lookup, no availability claim): [recovery-keep-time-start-only-390.png](screenshots/recovery-keep-time-start-only-390.png)

## Evidence files

- [measurements.json](measurements.json)
- [comparison-vs-a.json](comparison-vs-a.json)

## Known limitations

- Chromium emulation only; `320 × 225` DPR 4 and `html { font-size: 200% }` do not replace Safari/WebKit or physical mobile devices.
- Synthetic `/api/**` boundary verifies client transport, freshness guards, validation, and rendered UI; backend endpoint `GET /api/job-cards/:id/recovery-staff-candidates` correctness belongs to the backend/integration slice.
- Pre-existing unrelated wall-clock limitation observed during full Vitest run at `23:56` local time: `tests/meeting-details.test.tsx:60` and `tests/sale-create.test.tsx:50` press `ArrowUp` on the `Saat` wheel when `max` is `now` in hour `23`, leaving the value unchanged (`23:56`).
