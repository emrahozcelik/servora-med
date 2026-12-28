# SALE-003.1C Delivery Attempt — Rendered Acceptance Evidence

Captured on December 3, 2026 from source commit
`9123fc67a5cdb0de12f36dd410d2f94f0a3a5481`
(`feat(sales): SALE-003.1C delivery attempt drawer and receipt`) on
`feat/sale-003-1c-delivery-attempt`. `sale-003-1c-measurements.json` records
`sourceDirty: false`: the tracked `web/` and `server/` sources were exactly that
commit. The evidence commit is a direct child of `9123fc6` and changes only
`docs/evidence/sale-003-1c-delivery-attempt/**`. No merge, deploy, production
write, flag activation or credential change was made.

Scope: the manager's single delivery-attempt action in the SALE job detail
"Teslimat" section, its `ResponsiveFormDrawer` form, the class-2 confirmation,
the page receipt and the in-drawer conflict and past-start answers
([contract](../../../SERVORA_MED_API_DRAFT.md) "POST `/api/job-cards/:saleId/delivery-attempts` (SALE-003.1C)";
[DECISIONS.md SALE-003](../../../DECISIONS.md)). The server decides whether the
action exists (`availableAction` / `blockedReason`); the client computes no
eligibility. `SALE_DELIVERY_ATTEMPTS_ENABLED` stays off by default; these
captures mock the API boundary with the flag's "on" answers.

**Before:** the read-only slice-B section, accepted in
[SALE-003.1B evidence](../sale-003-1b-delivery-continuity/README.md) at `ba6274c`
(no write or disabled button in any state). **After:** this folder.

## Method

| Item | Value |
| --- | --- |
| Runner | `web/scripts/sale-003-1c-delivery-attempt-capture.mjs` (real entry, AppShell, routes, production CSS, `ServoraAntProvider`) |
| Data | Fictional dental sale, deterministic mocked API boundary; the only mocked write is `POST delivery-attempts`; unexpected requests fail the run |
| Clock / locale | Fixed clock `2026-12-15T10:00:00Z`, `Europe/Istanbul`, `tr-TR` |
| Browser | Playwright Chromium 140.0.7339.186 |
| Modes | 320, 390, 768, 1440, 200% text, `reflow-400-equivalent`, reduced motion for the drawer cases; 390 and 1440 for the rest |
| 400% reflow | Calibrated CSS viewport 320×225 at deviceScaleFactor 4; an equivalent, not real browser zoom |
| 200% text | `html { font-size: 200%; }` after first paint; not OS text scaling |
| Role | MANAGER (STAFF and the no-button states are covered by `web/tests/sale-003-1c-delivery-attempt-drawer.test.tsx`) |

Reproduce from `web/`:

```bash
SALE_003_1C_SOURCE=$(git rev-parse HEAD) FLEET_EVIDENCE_DIR=$(cd ../docs/evidence/sale-003-1c-delivery-attempt && pwd) node scripts/sale-003-1c-delivery-attempt-capture.mjs
```

## Cases

| Case | What it shows | Screenshots |
| --- | --- | --- |
| `open-first` | Sale without delivery: one primary "Teslimat oluştur" | `open-first-{390,1440}.png` |
| `drawer-first` | Drawer open, prefilled from the sale's items and assignee | `drawer-first-*.png` (7 modes) |
| `replacement-confirmation` | Replacement after a started attempt: info line, "Gerekçe", confirmation unchecked, submit disabled | `replacement-confirmation-*.png` (7 modes) |
| `replacement-confirmation-actions` | The confirmation checkbox directly above the single submit it gates (32 px gap at 200% text, footer in view) | `replacement-confirmation-actions-{390,1440,text-200}.png` |
| `reconciliation-disabled` | Same button `aria-disabled`, neutral look, `aria-describedby` → the warning with reason and next step | `reconciliation-disabled-{390,1440}.png` |
| `past-start-ack` | A mocked `PAST_START_ACKNOWLEDGEMENT_REQUIRED`: acknowledgement fields appear, focus on the planned start | `past-start-ack-{390,1440}.png` |
| `receipt` | A mocked `201`: drawer closed, page receipt, refreshed section | `receipt-{390,1440}.png` |
| `conflict` | A mocked `409 VERSION_CONFLICT`: input kept, one Turkish `role="alert"` message focused, canonical re-read | `conflict-{390,1440}.png` |

Keyboard pass at 390×844 (`keyboard-focus-390.png`): Tab reaches the action in
4 stops; Enter opens the drawer with focus inside it; Escape closes it and
returns focus to "Teslimat oluştur". Focus indicator: 3 px solid outline.

## Measurements (`sale-003-1c-measurements.json`)

- 25 captures, `failures: []`.
- No horizontal overflow in any capture (document width equals the viewport; no
  section or drawer overflow offenders).
- 229 interactive targets measured; the smallest is 44×44 CSS px.
- 200% text: drawer body text 26 px in `drawer-first`,
  `replacement-confirmation` and `replacement-confirmation-actions`.
- Every capture stores its ARIA snapshot, POST bodies (where sent) and
  continuity read count.

## Review trail

- Independent visual/accessibility review (Gemini Hydrogen, read-only) of the
  first web run: 1 blocker (server delivery errors were not mapped, so a
  past-start delivery could not be created), 3 major (confirmation placement,
  approval-only copy in attempt mode, alert focus and icon), 2 minor. All were
  fixed before this capture; the `past-start-ack` and
  `replacement-confirmation-actions` cases were added for them.
- Lead review fixed a shared `ResponsiveFormDrawer` regression (a drawer closing
  while mounted did not return focus) with
  `web/tests/responsive-form-drawer-focus.test.tsx`, and the attempt-mode
  past-start wording ("tekrar gönderin", not "tekrar onaylayın").

## Limitations

- Chromium emulation only: no physical device, no Safari/WebKit, no screen reader run.
- The 201, 409 and past-start answers are mocked at the API boundary; this proves
  rendered UI behaviour only. Server behaviour is covered by the PostgreSQL suites.
- Realtime is disabled (EventSource removed); the receipt read is the canonical reload.
