# P-12 native date and time keyboard follow-up

- Recorded 2026-12-12. The owner accepted the four findings as open, low-priority NOT PASS exceptions. P-12 remains a candidate and implementation is HOLD.
- The [P-02.1 acceptance review](2026-12-12-ui-009-p02-overlay-focus-plan.md#6-closure-readiness-and-owner-decision) records the owner's scoped exception decision. The table records keyboard verdicts independently of P-02.1's measured PM and shared-overlay acceptance.
- Sources for the recordings are main `d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18` and candidate `03d51ce1a7fcc7639004cb85f54d4b440d99824b`. The [diagnostic README and scripts](https://github.com/emrahozcelik/servora-med/tree/0fba4c663dcb49dde92b3b6aa260ecc09ae33536/docs/evidence/ui-009-s3b-audit/p02-1-native-date-focus) are checked into [#670](https://github.com/emrahozcelik/servora-med/pull/670). Its `0fba4c66` head has the same web tree as the measured candidate.

## Recorded native reverse traversal

All four cases used Playwright 1.55.1 and headless WebKit 26.0 on Darwin 24.6.0 arm64, with the Option+Tab profile. After reaching the native `datetime-local` field, Option+Shift+Tab moved focus to `BODY` and `document.hasFocus()` returned false. The 200% rows use CSS root-font scaling.

| Surface and record | Desktop viewport and text | Main | Candidate |
| --- | --- | --- | --- |
| F39 isolated transfer fixture, `D3-DENSE-TRANSFER-1440x960-100` | 1440×960 at 100% | NOT PASS | NOT PASS |
| F39 isolated transfer fixture, `D3-DENSE-TRANSFER-1440x960-200` | 1440×960 at 200% | NOT PASS | NOT PASS |
| Live routed F40 recovery, reschedule field | 1440×960 at 100% | NOT PASS | NOT PASS |
| Live routed F40 recovery, reschedule field | 1440×960 at 200% | NOT PASS | NOT PASS |

F39 opened via the keyboard in the Option profile. With plain Tab the F39 opener was BLOCKED on both revisions at both scales, so its reverse traversal was NOT_RUN. Each captured F39 Option-profile run issued two staff GETs and zero transfer writes. The independent retry-removal/loading handoff remains **PASS on the candidate**, with focus inside the drawer. The live F40 drawer opened by pointer and the traversal itself used the keyboard. All four F40 traces kept the draft unchanged and recorded zero mutations and zero unexpected requests. The F40/F36 outline-clipping follow-up remains OPEN under P-02.2. The six [historical focus-return observations](2026-12-12-ui-009-p02-overlay-focus-plan.md#21-focus-return-inventory-for-p-02) retain NOT_RUN.

A standalone HTML probe reproduced the native field departure outside OPNEX, React and the shared trap. WebKit returned to retry in 1/8 cases, the text field under the Option profile. Its `date`, `time` and `datetime-local` inputs departed under both profiles. Chromium 140 returned in all 8 cases. The F39 fixture runner recorded the native field's raw `keydown` with `defaultPrevented` false, followed by `focusout` and `blur` as focus left the document. The live F40 runner recorded the keyboard steps, active element, drawer containment, `document.hasFocus()`, draft state, mutations and requests. The F40 trace shows focus left the document while the draft stayed unchanged. Together with the standalone probe, these observations support a pre-existing native-control behavior in the measured WebKit environment. An upstream issue identifier and installed Safari behavior with real keyboard settings remain unverified. The earlier Linux result remains [platform-specific](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-evidence-03d51ce1).

The [macOS evidence release](https://github.com/emrahozcelik/servora-med/releases/tag/ui-009-p02-1-mac-native-evidence-03d51ce1) has 28 diagnostic records across standalone HTML (16), F39 (8) and F40 (4). The downloaded ZIP passed CRC and all 49 manifest checks. Archive SHA-256 is `ac9a5da9d033c6705587f2eb0fbfbeb64f167feeb8660e535dd90a54fe07bc93`. Reproduction commands, the platform and the distinction between a successful capture and a passing verdict are in the [evidence README](https://github.com/emrahozcelik/servora-med/blob/0fba4c663dcb49dde92b3b6aa260ecc09ae33536/docs/evidence/ui-009-s3b-audit/p02-1-native-date-focus/README.md).

## First follow-up measurement

1. Reproduce with installed Safari and a physical keyboard. Record Safari and macOS builds, keyboard-access settings, the plain and Option-enabled key paths, the first and last active elements and whether the document loses focus. Include the standalone controls and the real F40 route. Installed Safari, physical keyboard, assistive technology and other desktop consumers are NOT_RUN in the current evidence.
2. Evaluate an alternate desktop control only if real usage reproduces the failure and an owner grants a separate P-12 scope. The existing owner is [WheelDateTimeField](../../web/src/ui/WheelDateTimeField.tsx). Preserve the native value, validation, labels and errors, required/min/max, minute precision, date/time conversion, commit/cancel, focus return, request semantics and compact wheel. Leave intermediate native key handling with the browser under the existing overlay contract.
3. Report a measured platform difference if installed Safari passes. An accepted desktop remedy needs a fresh contrast against the current native control and the mobile wheel, plus a separate owner approval.
