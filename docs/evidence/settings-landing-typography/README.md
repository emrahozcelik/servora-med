# Settings landing card typography — rendered evidence

UI-003 evidence for the Settings landing (`/settings`, `SettingsLandingPage`)
card title/description hierarchy fix.

## Defect (before)

Each landing card passed its title as a plain string to `OperationalCard`, so
the Ant card title rendered at the fixed `bodySizePx: 16` token (16px, weight
600). The `<small>` description used `0.9rem` and inherited `font-weight: 700`
from `.settings-card-grid a`:

- 100% text: description (14.4px / 700) looked heavier than the title (16px / 600).
- 200% text: the title stayed 16px while the description grew to 28.8px,
  inverting the hierarchy.

## Fix (after)

- The title is an `<h2 className="settings-card-title">`, sharing the existing
  `.data-management-card-title` rule (1rem, line-height 1.35, wrap), the same
  pattern `DataManagementPage.tsx` already uses. The page `h1` is `Ayarlar`, so
  the card titles are level 2.
- `.settings-card-grid small` sets `font-weight: 400`; size and color unchanged.

Measured (every card, every case): title 16px/700 vs description 14.4px/400 at
100%; title 32px/700 vs description 28.8px/400 at 200%. Title box is above the
description, not clipped; no horizontal overflow at 320/390/768/1440.

Layout side effects: card heights at 100% shrink by 2px (title line-height 1.35
instead of Ant's 1.5). At 320px some descriptions take one line fewer because
regular weight is narrower. At 200% cards grow by one title line-height where the
larger title is taller; this is the intended scaling.

## Method

- Runner: [`web/scripts/settings-landing-typography-capture.mjs`](../../../web/scripts/settings-landing-typography-capture.mjs),
  run from the repository root:
  `SETTINGS_PHASE=before|after SETTINGS_CAPTURE_DIR=<dir> node web/scripts/settings-landing-typography-capture.mjs`.
  `after` asserts the hierarchy contract above.
- Real `App`/AppShell inside `ServoraAntProvider` and `BrowserRouter`, production
  `styles.css`, self-hosted font. Synthetic ADMIN user with the `backup`
  capability (shows all seven landing cards). Only
  `GET /api/notifications/unread-count` and `GET /api/web-push/status` are
  mocked; any other request fails the run. EventSource disabled.
- Headless Chromium 140.0.7339.186 (Playwright 1.55.1), locale `tr-TR`,
  timezone `Europe/Istanbul`, fixed clock `2026-12-03T07:00:00Z`, reduced
  motion. Viewports 320×844, 390×844, 768×960, 1440×960; touch emulation below
  768px.
- 200% text is `html { font-size: 200%; }` (text-size simulation), not real
  browser zoom, and not Safari/WebKit or physical-device evidence.
- Before: base `e1c0b7f` (clean). After: `e1c0b7f` plus this change's working
  tree diff, before commit.

Measurements: [`measurements-before.json`](measurements-before.json),
[`measurements-after.json`](measurements-after.json).

Screenshots (viewport and full page, 32 PNGs) are local-only in the product
owner's session notes folder and are not part of the Git package. SHA-256 of
the viewport captures:

| Case | Before | After |
| --- | --- | --- |
| 320 / 100% | `edb17cc7…` | `28d41000…` |
| 320 / 200% | `ae38b3fc…` | `8740fca0…` |
| 390 / 100% | `9ad88cfe…` | `c8614536…` |
| 390 / 200% | `6db83783…` | `e681600a…` |
| 768 / 100% | `87f6fae4…` | `f6acb843…` |
| 768 / 200% | `374ac9f2…` | `47d17f2c…` |
| 1440 / 100% | `b9cf1a01…` | `30db332e…` |
| 1440 / 200% | `39c93007…` | `c6c197dd…` |

## Not run / out of scope

- Keyboard and focus: the change does not alter the link element or tab order;
  not re-exercised in this run.
- Contrast: colors unchanged; not re-measured.
- Observed, not fixed (separate scope): at 390px and 200% text the bottom
  navigation labels `Müşt.`, `Rapor` and `Menü` break mid-word onto two lines
  (`.mobile-bottom-nav-item`, `styles.css`). Any fix (shorter labels, icon-only
  at large text, different wrapping) needs a design decision. At 1440px / 200%
  the header `Yeni iş` button label and the user menu name stay small or
  truncate because they use fixed px sizes.
