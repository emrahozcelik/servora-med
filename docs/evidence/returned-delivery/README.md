# Returned delivery responsibility

Source is this PR's web tree based on 7327f58. The change affects the
responsibility text on JobDetail for a NEW delivery with a matching withdrawn
offer and no public reason. UI-005 and UI-009 P-09/P-11 apply. The P-14 strip
and command layout are unchanged.

[Staff at 390 × 844](STAFF-phone.png) · [Manager at 390 × 844](MANAGER-phone.png)

[Staff with JOB-010 off](OFF-STAFF-phone.png) · [Manager with JOB-010 off](OFF-MANAGER-phone.png)

## Local AppShell checks

A temporary Playwright driver reused the matrixSamples and openCase helpers in
web/scripts/connected-workflows-recovery-acceptance.mjs with the Vite app entry,
production styles, Turkish locale, Istanbul timezone, fixed clock
2026-11-26T11:00:00Z, mocked API and identity, EventSource and service workers off.
All saved images are Chromium captures with fictional records.

To repeat, open the delivery detail as the assignee, manager and admin.
Use baseJob with NEW status, no change request, no acceptedAt or acceptedBy,
and makeOffer with WITHDRAWN, null close reason, text and suggestion.
Set the outcome reader header to 1 and return no active review for the same
job version. Set x-job-assignment-window to 1. Supply no Staff commands and CANCEL for management.
Check the responsibility region after the read settles. Staff wait for a
manager decision. Both management roles see the instruction to review the
delivery plan. No role sees the Staff accept button. Both management roles can reoffer.

Repeat with x-job-assignment-window set to 0 and ACCEPT_ASSIGNMENT for Staff.
Only Staff see the acceptance button. Management waits for Staff acceptance
and has no reoffer button. Each table entry covers both modes.

| Setting | Chromium, 3 roles | WebKit, 3 roles |
| --- | --- | --- |
| 320 × 800 | pass | pass |
| 390 × 844 | pass | pass |
| 768 × 1024 | pass | pass |
| 1440 × 900 | pass | pass |
| 390 × 844 with 200% root font | pass | pass |
| 320 × 225 at DPR 4, reflow equivalent | pass | pass |
| 390 × 844 reduced motion | pass | pass |

All 84 checks found the expected role copy, zero horizontal document overflow,
no unexpected mock requests, no job mutations and no page errors.
The PostgreSQL test covers the actual early report, return,
both modes for all three roles, same-time reoffer and acceptance separately.
Physical devices, native browser zoom and assistive technology were not tested.

## Dynamic checks after the 94ce722 review

A temporary Playwright driver exercised the real AppShell at 1440 × 900
with the same synthetic API and manager identity. The driver dispatched a
window focus event and delayed outcome reads. This exercises the application
listener without depending on operating-system tab switching.

| Scenario | Chromium | WebKit |
| --- | --- | --- |
| Return 409 PAST_START_ACKNOWLEDGEMENT_REQUIRED on the first reoffer. Fill the reason and explanation, refresh, edit while waiting, and call requestSubmit. Only one POST was recorded. Both values survived and the submit button unlocked after a verified empty read. | pass | pass |
| Start with an OPEN offer and empty review. On focus return WITHDRAWN for the same offer and job version. No reoffer appeared while the read was held or after it returned an active review. A later empty read restored the action. | pass | pass |
| Start with a withdrawn offer, open change request, RESOLVE_CHANGE_REQUEST and active review. The external reoffer remained absent with the recovery drawer closed and appeared after a verified empty read. | pass | pass |

These six checks are separate from the 84 layout checks above. Vitest also
changes just the offer ID without a state or version change.

## Retry inside the open acknowledgement form

On fef00c4, a mocked 500 during the focus refresh left submit disabled
and no retry button in the form in Chromium and WebKit. The same temporary
AppShell driver then checked the following cases after the fix.

| Review response | Chromium | WebKit |
| --- | --- | --- |
| 500 at 1440 × 844, retry to verified empty | pass | pass |
| Aborted network request at 390 × 844, retry to verified empty | pass | pass |
| 403 at 1440 × 844, draft removed | pass | pass |
| 404 at 1440 × 844, draft removed | pass | pass |

Start with the past-start 409 above. Select a reason and enter an explanation.
After the failed review refresh, edit the text and navigate backwards from
the textarea through the reason select to Tekrar dene. Chromium used Shift+Tab
twice. Playwright WebKit skipped the button with plain Shift+Tab and reached
it with Option+Shift+Tab twice. Enter moved focus back to the textarea.
Holding the retry response confirmed one additional outcome GET, a locked
submit and no extra POST even with requestSubmit. Releasing an empty review
preserved focus, reason and edited text, and enabled submission. Physical
Safari and assistive technology were not tested. Vitest also covers 401.
