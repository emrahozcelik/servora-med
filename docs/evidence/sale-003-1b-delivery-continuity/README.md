# SALE-003.1B Delivery Continuity — Rendered Acceptance Evidence

Captured on December 3, 2026 from source commit
`ba6274c234bc05eec638f06d00fda34433a603f7`
(`fix(sales): close SALE-003.1B review findings`) on
`feat/sale-003-1b-continuity-read` (PR #593). `measurements.json` records
`sourceDirty: false`: the tracked `web/` and `server/` sources were exactly that
commit. The evidence commit is a direct child of `ba6274c` and changes only
`docs/evidence/sale-003-1b-delivery-continuity/**`. No merge, deploy, production
write or credential change was made.

Scope: the read-only "Teslimat" section of the SALE job detail
([design §5–§6](../../backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md)).
Slice B has no command: no write or disabled action button is rendered.

## Method

| Item | Value |
| --- | --- |
| Runner | `web/scripts/sale-003-1b-delivery-continuity-capture.mjs` (real entry, AppShell, routes, production CSS, `ServoraAntProvider`) |
| Data | Fictional dental sale, deterministic mocked API boundary; unexpected requests and any mutation fail the run |
| Clock / locale | Fixed clock, `Europe/Istanbul`, `tr-TR` |
| Browser | Playwright Chromium 140.0.7339.186 |
| Modes | 320×800, 390×844, 768×1024, 1440×900, 200% text at 390×844, `reflow-400-equivalent`, reduced motion at 390×844 |
| 400% reflow | Calibrated CSS viewport 320×225 at deviceScaleFactor 4; an equivalent, not real browser zoom |
| 200% text | `html { font-size: 200%; }` after first paint; not OS text scaling |
| Reduced motion | Playwright `prefers-reduced-motion: reduce` |
| Role | MANAGER, plus STAFF for `staff-other-assignee` |

Reproduce from `web/`:

```bash
SALE_003_1B_SOURCE=$(git rev-parse HEAD) FLEET_EVIDENCE_DIR=../docs/evidence/sale-003-1b-delivery-continuity node scripts/sale-003-1b-delivery-continuity-capture.mjs
```

The baseline was captured by the same runner, copied into a detached checkout of
pre-feature main `9dae8c0`, with `SALE_003_1B_BASELINE=1 SALE_003_1B_SOURCE=9dae8c0`
and `FLEET_EVIDENCE_DIR=<this folder>/baseline`. `web/scripts/sale-003-1b-delivery-baseline-compare.mjs`
then wrote `comparison.json`.

## Cases

| Case | What it shows |
| --- | --- |
| `no-delivery` | "Henüz planlanmadı" |
| `one-completed` | Status chip, "Teslim işi", planned date, "Teslim işini aç" |
| `three-attempts` | "3. teslimat denemesi", expanded "Önceki denemeler (2)", newest previous first |
| `reconciliation` | Cancelled attempt with a physical delivery declaration: one reconciliation warning (icon + text), not a status |
| `invalid-chain` | `chainStatus: INVALID`: one integrity warning and the legacy linked-delivery facts; no attempt number, no history |
| `read-error` | Continuity read failed: heading, error line, legacy facts, one "Yeniden yükle" button |
| `staff-other-assignee` | STAFF sale owner, delivery assigned to someone else: no link, "başka bir personel teslim ediyor" |

Files are `<case>-<mode>.png` (`staff-other-assignee` at 390 and 1440 only).

## Results

`measurements.json` lists every capture with its geometry and ARIA snapshot; `failures` is empty.

- Horizontal overflow: none in any capture (document width equals the viewport).
- 200% text: every section body line is 32px (root 32px); the section scales because
  its root keeps `font-size: 1rem` against the Ant App px reset.
- 400% reflow equivalent: `scrollX` 0 and document width 320 in every case; the section
  is reachable by vertical scrolling and nothing in it is clipped.
- Targets: "Teslim işini aç" 92×44, "Önceki denemeler" summary 44.8 high, "Yeniden yükle"
  132×48 (262×94 at 200% text).
- Buttons: none outside `read-error`; exactly one enabled "Yeniden yükle" there.
- Warnings: exactly one in `reconciliation` and in `invalid-chain`.
- Keyboard (390×844): Tab reaches "Teslim işini aç" (4 tabs) and then the summary;
  focus indicator is a 3px solid outline; Enter expands the history. In `read-error`,
  Enter on "Yeniden yükle" sends exactly one continuity request and, after success,
  focus lands on the "Teslimat" heading (`keyboard-summary-focus-390.png`,
  `keyboard-reload-focus-390.png`).

## Before / after and regression

- Before: `baseline/` shows the legacy "Bağlı teslimat" panel for `no-delivery`,
  `one-completed` and `staff-other-assignee`. The other cases are new surfaces with no
  baseline. The legacy inline link was 22px high; it is now a 44px target.
- Regression (`comparison.json`): `jobs-panel-390/1440` and `delivery-detail-390/1440`
  (PRODUCT_DELIVERY detail with "Satış kaydını aç") are pixel-identical to the baseline
  (0 differing pixels, same dimensions). The comparison would exclude the desktop shell
  rail (x < 280 at 1440) as a known nondeterministic area; it had 0 differing pixels here.

## Independent visual review

An independent visual critic (Gemini 4 Hydrogen High, read-only, fleet run
`20261203-142905-hydrogen-d8d1`) reviewed these files at `ba6274c`: **pass with nits**,
no blocker, major or minor finding. An earlier review of the first version (run
`20261203-122203-hydrogen-b23a`) found 2 major and 4 minor issues (200% text scaling,
read-error structure, link target, status chip, warning icon, capture checks); all were
fixed before this capture.

Open nits, not changed in this slice:

1. The shared `SignalGlyph` "exclamation" icon is visually light next to the status chip.
   The warnings still carry colour, icon and text. Changing the shared glyph affects other
   screens, so it is left for a separate design pass.
2. At 200% text on a 390px viewport, the longest Turkish words in the warning box
   (`doğrulanamıyor`, `netleştirilmelidir`) wrap mid-word. There is no overflow or clipping.

## Limitations

- Chromium emulation only: no physical device, no Safari/WebKit, no screen reader run.
- 400% reflow and 200% text are the emulations described above.
- Realtime is disabled in the runner; the live refresh after a linked delivery change
  (P2-01) is covered by web tests and by the server realtime PostgreSQL tests, not by
  these stills.
- Full-page captures show the existing AppShell fixed top bar and bottom navigation over
  content; that is how a full-page screenshot renders fixed elements, not part of this
  change.
