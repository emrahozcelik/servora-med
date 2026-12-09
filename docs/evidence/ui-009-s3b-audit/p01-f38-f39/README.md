# P-01 / F38 & F39 drawer footers (`ManagementChangeRequestPanel` closure form & `AssignmentTransferAction`)

F38 (closure form footer, `web/src/jobs/ChangeRequests.tsx:741`) and F39 (assignment-transfer form footer, `web/src/jobs/AssignmentTransferForm.tsx:349`) now opt into the existing `review-buttons--dom-order` rule (`web/src/styles.css:3710`), as F37, F40 and F43 already do. `Vazgeç` is drawn first, matching DOM and Tab order. No CSS rule was added or changed.

## Reachability

Neither form can be mounted by the routed App on `origin/main` `56f2896`. Each one needs two conditions that `JobDetail.tsx` keeps mutually exclusive (`:4383-4390`, `:4405-4406`, `:4593`, `:4616`; `AssignmentOffer.tsx:483`, `:566`; `ChangeRequests.tsx:409-410`). On `/jobs/:id`, `ManagerRecoveryDrawer` (`F40`) owns change-request closure and reassign-with-new-time. The full gate trace is in the Final D reconciliation §1.6 (`docs/backlog/2026-12-09-ui-009-p01-final-d-reconciliation.md`, PR #637 branch).

This slice is therefore a **latent consistency fix**. It changes nothing a user sees today. It prevents the old order from returning if a later change mounts either component again. The frozen S3-B harness keeps reporting both rows as `NOT_APPLICABLE_FOR_HARNESS`; that harness was not changed.

## Evidence method

Because no route reaches the forms, the browser evidence comes from an isolated mount, not from the routed App:

- [`web/scripts/p01-f38-f39-footer-fixture.tsx`](../../../../web/scripts/p01-f38-f39-footer-fixture.tsx) mounts the real components inside `ServoraAntProvider`, with production `src/styles.css`.
- [`web/scripts/p01-f38-f39-footer-capture.mjs`](../../../../web/scripts/p01-f38-f39-footer-capture.mjs) serves the fixture through Vite. It stubs every `/api/**` call with `page.route`, pins the clock to `2026-11-26T08:00:00Z` (`tr-TR`, `Europe/Istanbul`), drives the real controls, and records the following for each case:
  - footer DOM and visual order, plus the computed `order` and `flex-direction`;
  - Tab and Shift+Tab through the enabled footer buttons;
  - a 5-point `elementFromPoint` hit-test;
  - button sizes and form/document overflow;
  - state evidence: the error text inside the drawer, held requests, the `onRefresh` call, and focus return after `Vazgeç`.

Coverage is `36` cases:

- `F38`: `open`, `pending`, `error`, `cancel`.
- `F39`: `open`, `pending`, `error`, `refresh` (`409 VERSION_CONFLICT` shows `En güncel bilgileri yükle`), `cancel`.
- Each state runs at `390x844`, `720x844`, `1440x960` and `200%` text at `390x844`.

| Capture | Clean source (`gitDirty: false`) | Cases | Visual = DOM |
| --- | --- | --- | --- |
| Before | `ae1713c` (tool only, no fix) | `36 CAPTURED`, `0 BLOCKED` | `0/28` |
| After | `2d7c7d6` (tool + fix) | `36 CAPTURED`, `0 BLOCKED` | `28/28` |

Both runs used Node `v22.23.3`, Playwright `1.55.1` and Chromium `140.0.7339.186`. All `100` + `100` written files match their manifest SHA-256 (toolchain and per-file hashes are in the raw manifests of the local archive below). No case made an unexpected request or raised a page error.

## Results

| Surface / state | Before visual order | After visual order (= DOM = Tab) |
| --- | --- | --- |
| `F38` open / error | `Öneriyi kapat → Vazgeç` | `Vazgeç → Öneriyi kapat` |
| `F38` pending | `Kaydediliyor… → Vazgeç` (both disabled) | `Vazgeç → Kaydediliyor…` |
| `F39` open / error | `Devret ve planla → Vazgeç` | `Vazgeç → Devret ve planla` |
| `F39` pending | `Kaydediliyor… → Vazgeç` (both disabled) | `Vazgeç → Kaydediliyor…` |
| `F39` refresh | `En güncel bilgileri yükle → Vazgeç` | `Vazgeç → En güncel bilgileri yükle` |

The same order holds at all four viewports. Results for the remaining checks in the after run:

- **Target size:** every enabled footer button is at least `44 × 44` CSS px. Heights are `44`–`47.8` px at `100%` text and `88`–`103.2` px at `200%`. Both forms already set `min-height: var(--control-height)` (`styles.css:4131-4137`).
- **Keyboard:** forward and reverse Tab follow DOM order with a visible focus outline in every case with enabled buttons. In `pending`, both buttons are disabled, so there is no Tab step; `measurements.json` records `tabAfter: null` there rather than a pass.
- **Hit-test:** all `5` points hit every enabled button.
- **Overflow:** document overflow is `0` in every case; form overflow is `0` in every open-drawer case (`cancel` is measured after the drawer closed, so it has no form).
- **Behaviour:** the recorded state evidence (`stateEvidence`) is identical in before and after for every case:
  - `F38` and `F39` `error`: the drawer stays open with the error inside it.
  - `F39` `refresh`: `onRefresh` runs once.
  - `cancel`: the drawer closes and focus returns to the trigger.

[`measurements.json`](measurements.json) holds the per-case comparison, produced by [`compare.py`](compare.py) with `problems: []`. Besides order, size, hit-test and overflow, `compare.py` fails on a missing footer or a footer without exactly two buttons (except `cancel`), a changed `stateEvidence`, unexpected requests and page errors. `compare.py` exits `1` and lists the problems on stderr when any check fails (including a case present on only one side), and exits `0` with `PASS: problems: []` otherwise; the capture script itself exits non-zero only for `BLOCKED` cases, so `compare.py` is the gate. Checked on the archived raw data: exit `0` and a byte-identical `measurements.json`; with one synthetic `pageErrors` entry: exit `1`. The `12` browser console errors in the raw data are the scripted `500`/`422`/`409` responses, not page errors.

## Tests

- [`change-request-management.test.tsx`](../../../../web/tests/change-request-management.test.tsx): the closure drawer footer carries `review-buttons--dom-order`, with secondary `Vazgeç` first and primary `Öneriyi kapat` second.
- [`assignment-transfer-reschedule.test.tsx`](../../../../web/tests/assignment-transfer-reschedule.test.tsx): the same contract for `Vazgeç → Devret ve planla`, and for `Vazgeç → En güncel bilgileri yükle` after a version conflict.
- Red/green check: without the two class changes, `4` of these tests fail; with them, all `44` tests in the three change-request/transfer files pass.

## Raw evidence

The raw before/after trees (`200` files plus manifests) are kept locally in the main checkout as `web/.ui-evidence/ui-009-p01-f38-f39-2d7c7d6.zip`, SHA-256 `72ed46983ce6ca43fdcef4a1b36dab286625f2f9570eff98c90260d423b3e78f`. They are not published as a Release.

## Reproduction

From a clean checkout of the matching commit, with `web/node_modules` installed under Node 22:

```sh
cd web
P01_F38_F39_OUT=/absolute/evidence/before node scripts/p01-f38-f39-footer-capture.mjs   # at ae1713c
P01_F38_F39_OUT=/absolute/evidence/after node scripts/p01-f38-f39-footer-capture.mjs    # at 2d7c7d6
python3 docs/evidence/ui-009-s3b-audit/p01-f38-f39/compare.py <dir holding before/ and after/>
```

The capture exits `1` if any case is `BLOCKED`.

Limits:

- This is an isolated component mount, not routed-App evidence.
- Physical devices, real browser zoom and assistive technology were not tested.
