# UI-009 / P-01 D3-G — Post-#662 PM delta evidence

This supplemental package aligns PR #663 (`fix/ui-009-p01-d3g-compact-height`)
with `main` `2589403b4247380b20ae67544896c34bea9ad461` (after PM web PR #662
merged) without altering the preserved 148-case D3-G evidence archive
(`ui-009-p01-d3-g-evidence-993cf40`, SHA-256 `bf26fd2c…`, 729/729 verified).

## Source baseline ledger

Full record: [source-baseline.json](source-baseline.json).

- **Preserved prior baseline:** `a71493fcda88ecdd8a7c1b08e8542c022d784a3a`
  (`ui-009-s3b-audit.mjs` `64fe28df…`, `ui-009-s3b-fixtures.mjs` `0ce91ecd…`,
  33 files / 72 mentions / 67 JSX sites). Left unchanged.
- **Authorized new source baseline (`#662`):**
  `2589403b4247380b20ae67544896c34bea9ad461` (aligned merge commit
  `655e5f41934ece0e97f6e07a1cadbf79a47fbda4`).
  - `web/scripts/ui-009-s3b-audit.mjs` SHA-256:
    `64fe28dfc842da5eb60548fdb59c44073704988da21a0243938368d0a0b08754` (unchanged)
  - `web/scripts/ui-009-s3b-fixtures.mjs` SHA-256:
    `84ee42a7651be4263ec808c9a826681e86d5770a8bc69a86ac7f1320454e84c8`
    (+11 lines adding `PAST_MEETING_FLAG_OFF` defaults; kept as-is, never rolled back)

## Inventory delta

Full AST inventory across `a71493f`, `2589403` and `655e5f4`:
[inventory-delta.json](inventory-delta.json).

| Revision | Files | Mentions | Unique JSX sites |
| --- | ---: | ---: | ---: |
| `a71493f` (prior D3-G base) | 33 | 72 | 67 |
| `2589403` (`main` after #662) | 34 | 76 | 71 |
| `655e5f4` (#663 aligned merge) | 34 | 76 | 71 |

Four new `compact-button` JSX sites added by #662:
1. `web/src/jobs/JobDecisionPanel.tsx` (+1): `Geçmiş görüşmeyi kaydet`
   (`data-past-meeting-record-trigger="true"`).
2. `web/src/jobs/PastMeetingRecordDrawer.tsx` (+3):
   - `Şimdi` (`.meeting-actual-at-row button.compact-button`),
   - `Özgün isteği tekrar dene` (uncertain-outcome submit branch),
   - `Geçmiş görüşmeyi kaydet` (normal submit branch; mutually exclusive with retry).

## Targeted PM / F40 / UI-010 results

Full before (`2589403`) vs after (`655e5f4`) paired readings:
[measurements.json](measurements.json).

- **7 targeted scenarios × 4 viewports (`390x844@100%`, `390x540@200%`,
  `1440x960@100%`, `1440x960@200%`) × 2 engines (Chromium + WebKit) = 56
  before/after pairs (28 per engine):**
  - `PM-FLAG-OFF-DECISION`: flag-off hides trigger; desktop `İşi başlat`
    lifted from `43.59 px` / `80 px` (`2589403`) to `44 px` / `88 px`
    (`655e5f4`) in both Chromium and WebKit.
  - `PM-FLAG-ON-TRIGGER`: trigger visible, `İşi başlat` remains primary,
    meets `44/88 px` floor, 5-point hit-test, bidirectional keyboard focus,
    zero overflow.
  - `PM-DRAWER-NOW`: `Şimdi` populates `#past-meeting-at`, meets `44/88 px`
    floor, hit-test, bidirectional keyboard focus, zero overflow.
  - `PM-DRAWER-SUBMIT`: normal save posts `{ clientActionId, expectedVersion,
    meetingAt }` once and settles to `IN_PROGRESS` + pending badge; meets
    `44/88 px` floor, hit-test, bidirectional keyboard focus, zero overflow.
  - `PM-DRAWER-RETRY`: network abort triggers `unknownOutcome` with no
    auto-retry, locks inputs/dismiss, and manual replay sends the exact same
    `clientActionId` (ARC-001). Meets `44/88 px` floor, 5-point hit-test,
    zero overflow, and keyboard focus arrival + dialog trap in both directions
    in both engines (`28/28` Chromium, `28/28` WebKit focus arrival).
    **WebKit baseline observation (not marked PASS for `:focus-visible`):**
    in `PM-DRAWER-RETRY` across all 4 viewports, `overlay-focus.ts` `trapTabKey`
    intercepts `Alt+Tab`/`Alt+Shift+Tab` (`event.preventDefault(); first.focus()`)
    when the retry button is the sole enabled dialog control; WebKit moves
    `document.activeElement` to the button and traps it, but does not paint
    `:focus-visible` on that programmatic `.focus()` on **both** `2589403`
    before and `655e5f4` after. Recorded as a baseline observation outside D3-G
    scope; PM / ARC-001 / overlay-focus logic was not modified.
  - `PM-F40-MEETING-HELD-SUBMIT`: Manager F40 `MEETING_HELD` submit meets
    `44/88 px` floor, hit-test, bidirectional keyboard focus, zero overflow,
    and resolves once.
  - `PM-F40-UI010-RELOAD-SUBMIT`: UI-010 SSE deferred reload inside F40
    preserves user draft, reloads, adopts fresh version, and passes `44/88 px`
    floor, hit-test, bidirectional keyboard focus, zero overflow.
- **Zero document, drawer or group overflow** across all 56 candidate captures.
- **Supplemental regressions on `655e5f4`:**
  - `pm-past-meeting-acceptance.mjs` (`PM_PROFILE=candidate`, separate `/tmp`
    output): **123/123 PNGs passed**, `0` overflows, and compact-button
    `43.59 px` target violations dropped from **10 (`2589403`) → 0 (`655e5f4`)**
    (remaining 33 unenforced baseline items are non-compact `summary`/`a` links).
  - Option A short-viewport WebKit delta (`D2-SHORT-F13`, `D2-SHORT-F05`):
    **8/8 CAPTURED, 0 BLOCKED**.
  - UI-010 cross-engine actions (`ui010-actions.mjs`, Chromium + WebKit,
    `390x844@100%` & `390x540@200%`): **4/4 runs passed** (refresh, 503,
    retry, F40 reload, reconciled submit).

## Preserved latent component records (not PASS)

The two pre-existing WebKit reverse-focus findings from the prior 148-case
D3-G archive remain explicitly recorded as **latent F39 component gaps**
(`pass: false`, never marked PASS):

- `D3-DENSE-TRANSFER-1440x960-100` (WebKit, Option+Shift+Tab skips retry)
- `D3-DENSE-TRANSFER-1440x960-200` (WebKit, Option+Shift+Tab skips retry)

## Reproduce

```sh
cd web && npm run build && cd ..
PM_DELTA_OUT=/tmp/d3g-pm-delta-after \
  PM_DELTA_PHASE=after \
  PM_DELTA_WEB_ROOT="$PWD/web" \
  node docs/evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/capture-pm-delta.mjs
```

## Archive

The separate [D3-G PM delta release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d3-g-pm-delta-evidence-655e5f4)
contains `p01-d3-g-pm-delta-655e5f4.zip` (224 payload files with internal
`SHA256SUMS`, CRC and per-file SHA-256 verified locally before upload) and its
[SHA-256 sidecar](p01-d3-g-pm-delta-655e5f4.zip.sha256).
