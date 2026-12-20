# Open Accessibility Tracking — WebKit Overlay Focus & Latent F39 Records (P-02 Follow-Up)

**Historical capture date** 2026-12-11

**Current status on 2026-12-12** P-02.1 CLOSED in the measured scope after #669 and #670. The owner accepted four open P-12 exceptions. The original six verdicts are preserved below.

The four PM candidates passed in the measured P-02.1 scope, with the visible retry outline and original manual replay verified. The two historical F39 reverse cases remain NOT PASS on macOS. Its loading focus passed separately on the candidate. The two live F40 desktop reverse cases also remain NOT PASS, alongside the two F39 records in the [P-12 native-control follow-up](2026-12-12-p12-native-date-time-keyboard-follow-up.md). F40/F36 outline clipping stays open under P-02.2. The six [dismissal observations](2026-12-12-ui-009-p02-overlay-focus-plan.md#21-focus-return-inventory-for-p-02) stay NOT_RUN.

See the [P-02.1 closure review](2026-12-12-ui-009-p02-overlay-focus-plan.md#6-closure-readiness-and-owner-decision) for the owner disposition, measured candidate evidence and merge gates. The sections below record the original observations used during P-01 closure.

## 1. Historical `PM-DRAWER-RETRY` WebKit `:focus-visible` findings (4 cases)

Observed during the post-#662 D3-G targeted PM delta (`docs/evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/measurements.json`) on **both** `main` `2589403` (before D3-G) and aligned `655e5f4` (after D3-G):

| Case ID | Engine | Viewport & Text Scale | Focus Arrival (`Alt+Tab` / `Alt+Shift+Tab`) | Dialog Trap | 44/88 px Floor & Hit-Test | `:focus-visible` | Verdict |
| --- | --- | --- | :---: | :---: | :---: | :---: | --- |
| `PM-DRAWER-RETRY-390x844-100` | WebKit | `390x844` @ 100% | Yes | Yes | PASS | **False** | **NOT PASS (P-02 follow-up)** |
| `PM-DRAWER-RETRY-390x540-200` | WebKit | `390x540` @ 200% | Yes | Yes | PASS | **False** | **NOT PASS (P-02 follow-up)** |
| `PM-DRAWER-RETRY-1440x960-100` | WebKit | `1440x960` @ 100% | Yes | Yes | PASS | **False** | **NOT PASS (P-02 follow-up)** |
| `PM-DRAWER-RETRY-1440x960-200` | WebKit | `1440x960` @ 200% | Yes | Yes | PASS | **False** | **NOT PASS (P-02 follow-up)** |

**Observed mechanism:** When `PastMeetingRecordDrawer` enters `unknownOutcome = true`, all other dialog controls (`Şimdi`, `#past-meeting-at`, `Vazgeç`, close button) lock/disable, leaving `Özgün isteği tekrar dene` as the sole focusable element (`focusable.length === 1`). In `web/src/ui/antd/overlay-focus.ts`, `trapTabKey` intercepts `Tab` / `Shift+Tab` with `event.preventDefault(); first.focus();`. Chromium paints `:focus-visible`, whereas WebKit moves `document.activeElement` and traps focus inside the dialog without painting `:focus-visible` on programmatic `.focus()` after `preventDefault()`.

**Disposition:**
- Not a D3-G regression (identical on `2589403` before and `655e5f4` after).
- Explicitly **NOT PASS** (remains an active WebKit visible-focus accessibility gap on single-focusable locked drawers).
- Tracked for a separate shared `overlay-focus` / `P-02` design and acceptance slice; **excluded from F32**.

---

## 2. Preserved latent F39 WebKit transfer reverse-focus findings (2 cases)

Preserved unchanged from the `993cf40` D3-G evidence archive (`docs/evidence/ui-009-s3b-audit/p01-d3-g/measurements.json`) and `pm-delta/source-baseline.json`:

| Case ID | Engine | Viewport & Text Scale | Forward Focus / Floor / Hit-Test | Reverse (`Option+Shift+Tab`) | Verdict |
| --- | --- | --- | :---: | :---: | --- |
| `D3-DENSE-TRANSFER-1440x960-100` | WebKit | `1440x960` @ 100% | PASS | **Skipped retry** | **LATENT_F39 (NOT PASS)** |
| `D3-DENSE-TRANSFER-1440x960-200` | WebKit | `1440x960` @ 200% | PASS | **Skipped retry** | **LATENT_F39 (NOT PASS)** |

**Disposition:** Pre-existing latent F39 component gap (identical before and after D3-G); not an active F40 or D3-G regression; never marked PASS.
