# Open Accessibility Tracking — WebKit Overlay Focus & Latent F39 Records (P-02 Follow-Up)

**Date:** 2026-12-11
**Status:** Open / tracked separately — **NOT PASS**, **NOT mixed into D3-G (#663) or F32**.
**Authorization boundary:** Any shared `overlay-focus.ts` / focus-trap change requires separate owner acceptance under `P-02`.

### First prioritized P-02 implementation slice

[Proposed P-02 delivery sequence and overlay-focus acceptance plan](2026-12-12-ui-009-p02-overlay-focus-plan.md) is submitted for owner review; this link does not authorize implementation.

Correct shared `overlay-focus.ts` focus indication on locked single-control drawers in the first prioritized P-02 implementation slice. The acceptance scope covers visible focus across Chromium and WebKit, forward and reverse Tab containment, focus return, pending locks and retry identity. Keep the four active PM cases and two latent F39 fixture cases independently traceable.

P-02 remains HOLD. On 2026-12-11 the owner accepted the four active PM cases as a limited exception for P-01 closure. All four active PM cases and both latent F39 cases remain **NOT PASS**. [P-01 closure](2026-12-08-ui-009-p01-closeout-review.md#5-open-accessibility-and-owner-decisions).

---

## 1. Active `PM-DRAWER-RETRY` WebKit `:focus-visible` findings (4 cases)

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
