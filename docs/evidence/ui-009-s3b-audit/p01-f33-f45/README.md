# P-01 / F33 & F45 shared confirmation dialogs (`ConfirmationAction` & `ReasonDialog`)

F33 (`DuplicateReviewPanel` confirmation) and F45 (`JobWorkflowDialog` approval, revision, submit, cancel, and withdraw-to-edit confirmations) share the owned `ConfirmationAction` and `ReasonDialog` adapters. Both adapters now opt into the existing `review-buttons--dom-order` CSS rule, and `.product-dialog-actions` at `@media (max-width: 40rem)` switches from `flex-direction: column-reverse` to `flex-direction: column` so visual and Tab/DOM order match on both desktop and mobile for ordinary and destructive confirmations.

| Capture | Clean source (`gitDirty: false`) | Cases | Result |
| --- | --- | --- | --- |
| Before (targeted) | `5b791c3149387c305af3959ae8a2435da717f9b9` | 6 | `6 CAPTURED, 0 BLOCKED` |
| After (targeted) | `83fc9361b5bad5041a32a0b0ea9bd50294c4c06d` | 6 | `6 CAPTURED, 0 BLOCKED` |
| Full F33/F45 S3-B run | `83fc9361b5bad5041a32a0b0ea9bd50294c4c06d` | 140 | `128 CAPTURED, 12 NOT_APPLICABLE_FOR_HARNESS, 0 BLOCKED` |

| Case | Before (`5b791c3`) visual order | After (`83fc936`) visual order | Tab / DOM order | Initial focus |
| --- | --- | --- | --- | --- |
| `F33-A-open-1440x960` (`ConfirmationAction`, ordinary, desktop) | Kararı kaydet → Vazgeç | Vazgeç → Kararı kaydet | Vazgeç → Kararı kaydet | Vazgeç |
| `F33-A-open-390x844` (`ConfirmationAction`, ordinary, mobile) | Vazgeç → Kararı kaydet | Vazgeç → Kararı kaydet | Vazgeç → Kararı kaydet | Vazgeç |
| `F45-M-approve-open-1440x960` (`ReasonDialog`, ordinary, desktop) | İşi onayla → Vazgeç | Vazgeç → İşi onayla | Vazgeç → İşi onayla | Vazgeç |
| `F45-M-approve-open-390x844` (`ReasonDialog`, ordinary, mobile) | Vazgeç → İşi onayla | Vazgeç → İşi onayla | Vazgeç → İşi onayla | Vazgeç |
| `F45-M-cancel-open-1440x960` (`ReasonDialog`, destructive, desktop) | Vazgeç → İşi iptal et | Vazgeç → İşi iptal et | Vazgeç → İşi iptal et | Vazgeç |
| `F45-M-cancel-open-390x844` (`ReasonDialog`, destructive, mobile) | İşi iptal et → Vazgeç | Vazgeç → İşi iptal et | Vazgeç → İşi iptal et | Vazgeç |

All three capture runs recorded `gitDirty: false` and identical S3-B harness hashes (`audit: 64fe28df…`, `fixtures: 0ce91ecd…`). In all six targeted cases before and after, initial focus lands on `Vazgeç`, `Tab` moves to the confirmation/destructive button and `Shift+Tab` returns to `Vazgeç` with visible focus outlines, all targets measure at least `44 × 44` CSS px, and document/dialog horizontal overflow is `0`.

Local pre-checks on `83fc936`: targeted Vitest (`168/168`), full web Vitest (`300/300` files, `4073/4073` tests under Node `v24.14.0` — Hosted CI on Node 22 remains the final gate), `npm run build`, `npm run bundle:check` (`104` chunks, max `<= 500000` bytes), `follow-up-dialog-geometry.mjs` (Chromium + WebKit), and `focus-target-geometry.mjs` passed.

## Rendered evidence

The linked ZIP contains the six before/after Chromium visual pairs, probe JSONs, clean `gitDirty: false` manifests, `capture-dialog-actions.mjs`, and `measurements.json`. [Download ZIP](https://github.com/emrahozcelik/servora-med/releases/download/ui-009-p01-f33-f45-evidence-83fc936/p01-f33-f45-before-after.zip)

SHA-256 `7961783ff680f5cc195a3a9ca40979d70f40598de439d1a08e1fd7c30841f021`. [Measurements](measurements.json)

## Reproduction

Run from the matching clean source checkout (`gitDirty: false`) after installing `web/node_modules` (Chromium `140.0.7339.186`, Playwright `1.55.1`, Node `v24.14.0`; Hosted CI runs Node 22):

```sh
S3B_OUT=/absolute/evidence/f33-f45-full node web/scripts/ui-009-s3b-audit.mjs --rows F33,F45
S3B_OUT=/absolute/evidence/f33-f45-actions node --import /absolute/path/capture-dialog-actions.mjs web/scripts/ui-009-s3b-audit.mjs --rows F33,F45
```

The supplemental loader is [capture-dialog-actions.mjs](capture-dialog-actions.mjs). Actual browser zoom, assistive technology, and physical devices are outside this Chromium run.
