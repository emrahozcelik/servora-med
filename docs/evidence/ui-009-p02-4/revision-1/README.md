# UI-009 P-02.4 revision 1

Source `ed06cb9fb6335117602351e11f25973e2c250785` includes main `e1a7e9ad95fca91339b11bc24401e232359ab988`. The [initial pilot decision table and reproduction commands](../README.md) still apply with the following corrections. The staff workflow is unchanged in this revision.

## Regressions and decisions

- F36 previously suppressed the calendar refresh along with a dismissed form's callbacks. A confirmed save now refreshes the page using the current range and assignee. A superseded read cannot replace newer data. Only the mounted form may dismiss its drawer or offer reassignment.
- In the regression fixture the calendar clock is fixed to 13 December 2026 in Istanbul and EventSource is disabled. Escape dismisses pending A. After B opens, releasing A causes exactly one additional calendar read and renders A on the agenda. B retains its title, focus and input bounds. Compare [before](phone-390-calendar-draft.png) and [after](phone-390-calendar-late.png). The agenda is behind the drawer and verified in the DOM.
- A conflicted contact draft stays editable after returning from comparison. Saving, making primary and deleting remain locked. Enter cannot issue a second write. Comparing again includes new edits. Transferring choices is local until explicit save against the refreshed version.
- [Transfer is enabled](desktop-1440-crm-choose.png). Missing choices show field-specific errors and focus the first unresolved radio. The browser verifies the associated error is unobscured at its center and the focused label has an outline. See [mobile](phone-320-crm-missing.png) and [short viewport](reflow-400-crm-missing.png). Component tests cover successive unresolved groups, preserving choices, and distinguishing an initially blank value from a cleared value.

## Verification

Node 22 build, bundle budget and 4,270 web tests across 314 files passed. Playwright Chromium passed 21 routed runs across the same seven modes. [Results](results.json) and [SHA-256 checksums](SHA256SUMS) cover 91 synthetic captures. Of these, 70 assert a focus selector, bounds and center hit. For CRM locked, CRM review and staff receipt the focus booleans are unconditional and only overflow and workflow checks apply. No physical device, installed Safari, assistive technology, actual browser zoom, live services or production tests.

Read-only Model Fleet Hydrogen High review `20261213-195121-hydrogen-138f` examined the seven-file revision, tests and five synthetic screenshots. No new P1, P2 or P3 findings. The coordinator checked the reviewed diff, shared clock, disabled realtime and test results. The review identified existing scrollable content outside the small drawer viewport. It did not run the test suites.
