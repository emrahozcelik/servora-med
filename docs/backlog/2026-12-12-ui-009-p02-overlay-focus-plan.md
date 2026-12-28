# UI-009 / P-02 — Delivery sequence and overlay-focus acceptance plan

- Date: 2026-12-12 (consolidates the 2026-12-11 owner-review proposal and technical review).
- **Closed in the measured scope, 13 December 2026.** The owner accepted the P-02 assessment after #685. The dated decisions below preserve the original authorization sequence. Four native P-12 findings remain NOT PASS.
- Original planning baseline: `9f60ef3915cb67ea7bf89d566a1b5b894424f3a9`. Documentation baseline: `d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18`. The relevant `web/`, `DESIGN.md`, `PRODUCT.md` and `DECISIONS.md` trees are unchanged between these revisions. Start implementation, if separately authorized, from the then-current clean main; recheck any source drift before reusing evidence.
- P-01 is **CLOSED — measured scope, tracked exceptions** ([#637](https://github.com/emrahozcelik/servora-med/pull/637), merge `df9d07daf25af21a23c4cc2521d8d95353e53f67`). Its closeout preserved four PM visible-focus exceptions and two latent F39 failures as historical **NOT PASS** records. See §3 for current candidate dispositions.

Governing contracts: [AGENTS.md](../../AGENTS.md), [PRODUCT.md](../../PRODUCT.md), [DESIGN.md P-01/P-02](../../DESIGN.md#p-02--form-anatomy-and-decision-surfaces), [DECISIONS.md UI-001/007/008/009 and ARC-001](../../DECISIONS.md), [UI-009 P-01 closeout](2026-12-08-ui-009-p01-closeout-review.md), [WebKit tracking](2026-12-11-p02-overlay-focus-webkit-tracking.md), [UI-003 evidence workflow](../ui/visual-review-workflow.md), [Connected Workflows UI/UX gate](../features/connected-workflows-ui-acceptance.md). The vendored impeccable scope is binding for later UI work; its findings do not replace accepted product contracts or measured acceptance.

## 1. Delivery sequence

Program context, completed packets and the remaining catalog families are summarized in the [UI/UX standardization roadmap](2026-12-12-ui-009-standardization-roadmap.md). This document owns the proposed detailed P-02 handoff, not the whole-program acceptance.

| Order | Slice | Scope and exit gate |
| --- | --- | --- |
| 1 | P-02.1 — Shared overlay-focus | CLOSED. See §6 for integration and evidence. |
| 2 | P-02.2 — Drawer focus visibility | Evaluate the remaining F40/F36 outline-clipping cases, internal scrolling, safe areas and dismiss locks. A separate design/acceptance decision precedes implementation. |
| 3 | P-02.3 — Form anatomy and validation pilot | Propose one page form and one decision drawer from the current inventory. Verify labels, hints/errors, first-invalid-field focus, form-level feedback, meaningful consequence preview where required, and the existing P-01 footer. Obtain separate owner approval for the pilot surfaces. |
| 4 | P-02.4 — State transitions and consumer rollout | Use the pilot evidence to prioritize pending, definitive errors, conflict, unknown outcomes, confirmed receipts and their consumers. Each behavior/rollout slice has an independent acceptance gate. The UI-010 follow-up remains separate and HOLD. |

### Owner closeout · 13 December 2026

| Slice | Accepted boundary |
| --- | --- |
| P-02.1 | Shared keyboard ownership in [#670](https://github.com/emrahozcelik/servora-med/pull/670), subject to the four P-12 exceptions in §6. |
| P-02.2 | [#673](https://github.com/emrahozcelik/servora-med/pull/673) covers F36 and F40 focus clearance. [Archive](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-2-evidence-68549f36) covers 206 sampled frames and 24 core opener returns. |
| P-02.3 | [#681](https://github.com/emrahozcelik/servora-med/pull/681) covers contact edit and staff proposals. [14 routed checks](../evidence/ui-009-p02-3/README.md). |
| P-02.4 | [#685](https://github.com/emrahozcelik/servora-med/pull/685) covers contact reconciliation, staff proposal retries and calendar focus. [21 runs and 91 states](../evidence/ui-009-p02-4/revision-1/README.md). |

A conflicted contact stays editable while writes are locked. Transfer is local and requires all divergent choices. An uncertain staff proposal requires a read before an explicit same-identity replay. A confirmed calendar save refreshes the page even after its drawer unmounts. Only the submitting drawer can dismiss itself.

This closes the measured pilots. The six historical NOT_RUN records, NAV-200 and PM/V3 target-size follow-up retain their own dispositions. Other forms require their own evidence. P-03 is authorized for the accepted header, return and report composition only. P-14 stays protected.

## 2. P-02.1 — Shared ownership and evidence requirements

The current shared source is [overlay-focus.ts](../../web/src/ui/antd/overlay-focus.ts). [ResponsiveFormDrawer](../../web/src/ui/antd/ResponsiveFormDrawer.tsx) owns the form dialog, containment, scroll lock and focus return; child forms own submit/cancel and business state. The measured PM correction covers a single effective tab stop. The separate native-control reverse-traversal diagnosis is in the [P-12 follow-up](2026-12-12-p12-native-date-time-keyboard-follow-up.md). Keep it distinct from the asynchronous list-loading focus transition in [AssignmentTransferForm.tsx](../../web/src/jobs/AssignmentTransferForm.tsx).

- On explicit owner implementation approval, create a separate branch from current main. Establish a clean baseline before making a product change. Replay the existing probe and then the natural keyboard path in both engines.
- Reuse the existing helper and owning dialog components. Prefer the smallest shared, semantic correction to the source over a browser-name branch, PM-only CSS patch, new overlay framework, second focus-trap engine, artificial tabindex ordering, or hidden helper controls. Do not change dependencies or invent a parallel visual system.
- Preserve the existing natural focus order. A keyboard-driven programmatic focus handoff must have a real visible indicator. If explicit keyboard-focus state is needed, define its ownership and cleanup on blur, pointer interaction, close/unmount and target changes. Do not indiscriminately paint pointer focus or remove legitimate browser focus styles.
- The topmost active overlay alone owns keyboard containment and dismissal. Nested overlay handoff must not cause a competing parent focus trap or restore stale focus. Preserve scroll-lock ownership.
- Preserve P-01 action order, target sizes, AppShell geometry, P-14, domain ownership, server validation/authorization, and all existing command and receipt semantics.
- If F39's root cause is unrelated to the shared correction, report its separate cause, evidence and proposed follow-up for owner review. Do not broaden the first slice, mount F39 in the live App, or modify F40 simply to pass an isolated fixture. No automatic approval or PASS for an unresolved F39 case.

### 2.1 Focus return inventory for P-02

The [S3-B audit](../evidence/ui-009-s3b-audit/README.md#observations-to-pass-to-s3-c-not-verdicts) observed focus on `body` after dismissal on six [form surfaces](../evidence/ui-009-s3b-audit/matrix-surfaces.md). Each observation is open for reassessment on current main. P-01 action-order acceptance did not establish focus return.

| Surface | Path to recheck | Current reassessment |
| --- | --- | --- |
| F26 | Cancel the inline sales meeting edit (R22.3). | NOT_RUN |
| F27 | Cancel the inline general task edit (R22.2). | NOT_RUN |
| F28 | Cancel the inline delivery assignee edit (R22.1). | NOT_RUN |
| F30 | Activate **Vazgeç** on the terminal job invalidation form. Check [resetForm](../../web/src/jobs/JobInvalidationAction.tsx) separately from closing the confirmation dialog. | NOT_RUN |
| F35 | Dismiss **Yeni ilgili kişi ekle** in CustomerCompletenessAction. | NOT_RUN |
| F43 | Dismiss PastStartAcknowledgementDrawer and check focus in the invoking surface. | NOT_RUN |

For each path, record the source SHA, role, opener, keyboard dismissal and settled focus target. Verify visible focus on the live opener or a valid fallback when the opener is unavailable. Record a verdict and evidence per surface. These observations do not expand the P-02.1 browser matrix in §3 or authorize changes to individual forms.

## 3. Case dispositions

The original six WebKit findings retain their historical NOT PASS verdicts in [overlay-focus tracking](2026-12-11-p02-overlay-focus-webkit-tracking.md). Current PM verdicts refer to the measured candidate. The native cases below refer to the macOS Playwright evidence.

| Existing evidence identity | Viewport and text | Current candidate disposition |
| --- | --- | --- |
| `PM-DRAWER-RETRY-390x844-100` | 390×844, 100% | PASS in measured PM scope |
| `PM-DRAWER-RETRY-390x540-200` | 390×540, 200% | PASS in measured PM scope |
| `PM-DRAWER-RETRY-1440x960-100` | 1440×960, 100% | PASS in measured PM scope |
| `PM-DRAWER-RETRY-1440x960-200` | 1440×960, 200% | PASS in measured PM scope |
| `D3-DENSE-TRANSFER-1440x960-100` | 1440×960, 100% | F39 reverse traversal NOT PASS under macOS Option+Shift+Tab |
| `D3-DENSE-TRANSFER-1440x960-200` | 1440×960, 200% | F39 reverse traversal NOT PASS under macOS Option+Shift+Tab |

The F39 retry-removal/loading handoff passed separately on the candidate. Plain Tab was blocked at the F39 opener on macOS, so reverse traversal is NOT_RUN in that profile. Chromium and Linux WebKit results remain platform-specific evidence.

| Additional measured live F40 case | Main and candidate |
| --- | --- |
| Native reschedule field, 1440×960, 100%, macOS Option+Shift+Tab | NOT PASS |
| Native reschedule field, 1440×960, 200%, macOS Option+Shift+Tab | NOT PASS |

The [P-12 follow-up](2026-12-12-p12-native-date-time-keyboard-follow-up.md) owns the four open native reverse-traversal records and their evidence limits. F40/F36 outline clipping remains a separate P-02.2 issue. §2.1 retains each historical dismissal observation as NOT_RUN.

### 3.1 Active PM — keyboard focus, locks and ARC-001

Use an eligible STAFF job through the real job-detail route and production AppShell, with deterministic synthetic data. See [PastMeetingRecordDrawer](../../web/src/jobs/PastMeetingRecordDrawer.tsx), [PM delta runner](../evidence/ui-009-s3b-audit/p01-d3-g/pm-delta/capture-pm-delta.mjs) and [PM evidence](../evidence/pm-past-meeting/README.md).

1. Open the drawer using the keyboard, enter a valid past-meeting value and activate the original submit using the keyboard. Hold the first request pending, verify the zero-effective-tab-stop state, then deliberately interrupt the response to produce `unknownOutcome`. Record exactly one mutation POST, not simulated success. Editing, close and cancel remain locked.
2. Measure the transition from pending to the single enabled **Özgün isteği tekrar dene** control. First arrival in either direction and at least two complete forward/reverse cycles must keep focus within the drawer, on the intended enabled target, with a fully visible and unclipped keyboard indicator. Include the transition into the second pending state and safe focus placement when no effective tab stop remains. Record document/inner scroll changes, focus target and geometry; no background focus or unintended scrolling. Preserve the measured 44/88 CSS px minimum height and applicable 44×44 CSS px target contract.
3. Try Escape, the close control, backdrop and **Vazgeç** during locked states. None may dismiss or submit. Tab and Shift+Tab must never send a write. No automatic retry, retarget, implicit submission caused by focus repair, or unlocked duplicate submission.
4. Activate retry explicitly with the keyboard. This is the second and only retransmitted POST in the scenario. Compare `clientActionId`, `expectedVersion` and the complete original payload for equality; use only synthetic, non-sensitive request data in evidence. Keep ARC-001, pending guards and canonical receipt/reconciliation behavior intact.
5. Verify the existing settled receipt/pending-badge behavior, valid focus return, and release of the owned scroll lock after the actual close. Do not change domain state, eligibility, payload construction or receipt semantics to satisfy an accessibility test.

### 3.2 Latent F39 — natural reverse traversal and read-only retry

Use the same isolated [AssignmentTransferAction fixture](../evidence/ui-009-s3b-audit/p01-d3-g/fragments.tsx) and [transfer form](../../web/src/jobs/AssignmentTransferForm.tsx), preserving its route-inapplicable classification from [Final D](2026-12-09-ui-009-p01-final-d-reconciliation.md).

- Return a controlled candidate-staff read failure. Record the natural forward and reverse path from the actual neighboring controls to **Tekrar dene**. A skipped target or escaped focus is FAIL. A direct `.focus()` used to identify or measure a control is not natural traversal evidence.
- Verify the real keyboard indicator, hit-test and 44/88 CSS px height. Activate retry by keyboard; it initiates exactly one additional candidate-list read and no transfer write. Instrument relevant callbacks/API requests, including transfer attempts, so a stub cannot silently mask a write.
- Record focus during loading, when the staff list resolves, and on normal close. Retain the existing valid handoff/return target. Do not invent a new transfer state.
- F39 remains an isolated latent component; F40 remains the live routed recovery owner. Recheck the existing route guards. Fixture results cannot substitute for live F40 evidence. If the cause requires a distinct correction, keep F39 NOT PASS and seek a separate scope decision.

## 4. Shared consumer regression contract

Inventory every direct helper consumer on the implementation baseline. The present inventory includes six owners; FilterSheet delegates to ResponsiveDrawer rather than introducing a new trap. Preserve the existing ownership of AppShell's separately implemented focus behavior and P-14; it is not a reason to consolidate unrelated code.

| Consumer | Required regression coverage |
| --- | --- |
| [ResponsiveFormDrawer](../../web/src/ui/antd/ResponsiveFormDrawer.tsx), live F40 and PM | Initial focus; locked zero/one/multiple-stop states; contained Tab/Shift+Tab; actual indicator; dismiss/submit locks; internal scroll and valid return focus. Use the real routed F40 path. |
| [ResponsiveDrawer](../../web/src/ui/antd/ResponsiveDrawer.tsx) / FilterSheet | Draft filter Apply/Clear behavior; focus containment and return; Escape, close and scroll lock unchanged. |
| [ConfirmationAction](../../web/src/ui/antd/ConfirmationAction.tsx) | Existing safe initial Cancel focus, pending and destructive confirmation guards, zero/one/multiple tab stops, and settled focus return. |
| [ReasonDialog](../../web/src/ui/antd/ReasonDialog.tsx) | Initial focus, reason validation, pending lock, return target and existing command behavior. |
| [WheelDateTimeField](../../web/src/ui/WheelDateTimeField.tsx) | Nested wheel overlay: only the topmost active overlay handles keys; Escape closes the wheel only when appropriate; return to the correct live outer-dialog target. Preserve committed date/time semantics and shared scroll lock. |
| [NotificationCenter](../../web/src/notifications/NotificationCenter.tsx) | Open/close focus, settings/back transition, pending/dismiss handling, list changes and focus return; no competing trap, escaped focus or stale restore after navigation. Preserve read/navigation behavior. |

Test shared helpers and owning dialog lifecycle with existing unit/fixture infrastructure, including [overlay-focus.test.ts](../../web/tests/overlay-focus.test.ts) and [responsive-form-drawer-focus.test.tsx](../../web/tests/responsive-form-drawer-focus.test.tsx).

- Zero, one and multiple effective tab stops; forward/reverse wrap; native semantic controls; disabled controls/fieldsets; hidden and inert controls; a target that disappears or becomes invalid while focused. Verify the actual browser's effective focus order rather than only a selector match.
- Opener disconnected, disabled, hidden or inert; restore a valid connected and focusable fallback. Connectedness alone is insufficient. Do not steal focus from another still-open topmost overlay.
- StrictMode setup/cleanup replay, close followed by immediate reopen, actual unmount, asynchronous pending-to-settled changes, and nested overlays. Verify cleanup of any explicit indication state and listeners; preserve body scroll-lock reference ownership.
- Separate observed baseline limitations from new regressions. F40/F36 edge-clipping records and NAV-200 stay open unless a separately measured and authorized correction establishes closure. No unrelated P-02.2 layout change.
- Do not let the six core cases replace direct-consumer regression checks or the applicable Connected Workflows gate. Include required small/standard phone, tablet and desktop settings, enlarged text, reflow and reduced-motion where applicable; use real AppShell for routed flows. Report missing settings and emulation limits explicitly.

## 5. Evidence and acceptance procedure

### 5.1 Clean baseline and candidate

Preserve all prior valid archives: [D3-G original](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d3-g-evidence-993cf40) and [D3-G PM delta](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p01-d3-g-pm-delta-evidence-655e5f4). Use the same six identities and synthetic data, with separately identified clean baseline and candidate source SHAs.

Two engines × six cases = **12 browser-case records per revision**, or 24 across baseline and candidate, excluding supplementary direct-consumer regression runs and any independent native-font probes. Reuse the old probe for comparability, then exercise the natural keyboard lifecycle. Explicitly label CSS 200% text simulation; distinguish actual browser default-font enlargement and calibrated reflow from CSS simulation. Record the actual engine/version, keyboard settings and viewport.

### 5.2 Natural interaction and visible indicator

The existing PM probe centers targets for geometry, starts focus at the dialog root and clicks retry. Preserve it as a historical comparison; it is not sufficient evidence of natural arrival or keyboard activation. Begin the new path with actual keyboard opening and submit. Use Tab/Shift+Tab in Chromium and separately record the WebKit Option+Tab/Option+Shift+Tab profile where needed. Avoid direct focus or forced scroll in the acceptance path. Wait for focus and scrolling to settle.

Record key sequence, active target, actual focus containment, `:focus-visible` match, computed indication and inspected screenshot of the visible indicator. The real painted indicator, not the pseudo-class boolean alone, determines focus visibility. Record viewport/drawer clipping, center and edge hit-test, target dimensions and scroll deltas. Preserve complete raw observations even where the verdict is FAIL. See [WCAG Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html) and [ARIA modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/).

### 5.3 Permanent delta and merge gate

- Publish a distinct before/after evidence archive for affected scenarios with exact source and runner/fixture hashes, clean-tree status, commands, environment, browser settings, natural keyboard traces, inspected focus screenshots, geometry/hit-test results and synthetic request identity comparisons. Validate ZIP CRC and every SHA-256 manifest entry. Keep historical evidence unchanged. A later evidence-only commit must establish source equivalence to the capture commit.
- Run relevant shared-helper, drawer, PM, ARC-001, transfer, wheel, notification and UI-010 regression tests plus the full web suite, web build, bundle budget, responsive smoke and required domain/feature acceptance checks. Preserve normal Hosted CI on the exact implementation HEAD (and, after any separately authorized merge, exact resulting-main CI and release-package verification). Use the current CI job inventory; do not assert a historical count without checking.
- Adjudicate each of the six named cases independently, plus each shared consumer. Distinguish capture status CAPTURED/BLOCKED/NOT_RUN from PASS/FAIL and scoped N/A. A historical NOT PASS cannot be cleared just because CI is green. Any unresolved active failure blocks technical closure of its scope; an unrelated latent failure needs explicit owner disposition, not a silent waiver.
- Present the implementation PR and evidence for independent technical review and owner merge decision. P-02.1 completion is not P-02 completion.

## 6. Closure readiness and owner decision

| Check | Verified disposition |
| --- | --- |
| Shared overlay and PM | Technical acceptance in the measured scope. All four active PM cases passed. The measured drawer locks, manual ARC-001 replay with the original request identity, nested picker return and common-consumer keyboard paths remain accepted. |
| Connected Workflows acceptance | CLOSED for this candidate's measured gate. The same updated runner passed clean main and candidate `03d51ce1`, with 26 interaction records, 118 PNGs and zero reported issues for each source. [Verification delta](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-evidence-03d51ce1). |
| [Implementation PR #670](https://github.com/emrahozcelik/servora-med/pull/670) | Historical draft HEAD `0fba4c663dcb49dde92b3b6aa260ecc09ae33536`, base `d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18`. Its five added diagnostic files preserve the full measured `03d51ce1` web tree and recovery acceptance runner. [Exact-head CI](https://github.com/emrahozcelik/servora-med/actions/runs/48976122994) passed 9/9 executed jobs, with 4,220 web tests in 311 files. The PR release-package job was skipped. |
| macOS native cases | Two latent F39 fixture and two live F40 reverse-traversal findings remain NOT PASS in the measured profile. Owner approved low-priority [P-12 tracking](2026-12-12-p12-native-date-time-keyboard-follow-up.md). |
| Remaining sequence | P-02.2 design and baseline GO for open F40/F36 clipping. P-02.2 implementation, P-02.3, P-02.4, P-03, P-12 implementation, UI-010 next slice and NAV-200 remain HOLD. P-14 is protected. Production and PM activation remain HOLD. |

**Independent technical decision.** Review is complete and P-02.1 is ACCEPTED in the measured scope. The technical review supports low-priority P-12 tracking for the four open native desktop findings.

**Owner decision, 2026-12-12.** The owner approved retaining the two latent F39 and two live F40 findings as specific open P-12 exceptions with their NOT PASS verdicts. F40/F36 clipping remains OPEN under P-02.2. The six §2.1 historical observations retain NOT_RUN. The owner lifted the main freeze solely for #669 followed by #670.

**CLOSED — measured scope, four tracked native exceptions.** [#669](https://github.com/emrahozcelik/servora-med/pull/669) merged at `b35e14fcd35040fd8e26477e2d114c7359385e06` (docs-only CI NOT_RUN). After #671, the recovery runner checked focus and retained selections before Escape and waited for slot results before measuring the footer. Final #670 head `691fd72c6ffb53165d019ab2dfb63ae6e5bc095d` and merge `de296e63185e70ba05b3c74e2faff8492356968c` share tree `225f91b2d826c4141479c41f6412a5fda82e78bc`. [PR CI](https://github.com/emrahozcelik/servora-med/actions/runs/49005593566) passed 9/9 executed jobs. [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49007553992) passed 10/10.

[Final recovery evidence](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-recovery-691fd72c) contains the original measurements, 26 interactions, 118 PNGs, zero reported issues and runner SHA-256 `21d4bd2a04ea00f3c6c4cd4e9c64133a2474e570bd7497b6f108abe68798f1e0`. Downloaded ZIP SHA-256 `d4281596d30c09852b2330b761bd34f7f225ad78d49a1168e33ed5b6bbcdc695`, CRC and 122/122 manifest entries verified.

The downloaded main package passed gzip and tar checks with 17,674,975 bytes, 10,032 entries and 83 SQL files matching source. SHA-256 `2ff203f7d341b5e084c977badf5ba8ed86b60859a93a870f22cdc55a2dd2d735`. Docker inventory and resource retirement remain HOLD. P-02 stays open. [P-02.2 baseline and design](2026-12-12-ui-009-p02-2-drawer-baseline.md) may proceed under the main freeze.

## 7. Documentation verification

[#669](https://github.com/emrahozcelik/servora-med/pull/669) owns the roadmap, plan, WebKit tracking update and new P-12 follow-up. #670 owns the product changes and the diagnostic source, with the disposition linked from its PR description. Their tracked paths do not overlap at the recorded heads.

Readback of the Mac archive verified CRC, SHA-256 and all 49 manifest entries against the released ZIP. The five diagnostic files match the checked-in bytes, and the recorded source and runner hashes match their Git revisions. The 28 diagnostic records provide separate capture and verdict fields. This is documentation and evidence verification. Browser probes were not rerun. Fresh CI for the docs-only #669 update is skipped by the existing documentation convention, while #670 retains its own successful exact-head CI.
