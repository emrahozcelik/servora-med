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
