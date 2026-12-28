# UI-009 P-02.4 — form transitions

> See [revision 1](revision-1/README.md) for the current CRM and late-save behavior, regression tests and updated captures. The following measurements are retained for the original source.

13 December 2026 · Initial review · Source `22c338863e24411386d819537d28e1984fb20a62` on `571206dba1d10f35ab375b0e8bda1e0841b5f0a1`

This pilot applies [P-02 and P-01](../../../DESIGN.md#pattern-catalog), UI-007 and the [Connected Workflows gate](../../features/connected-workflows-ui-acceptance.md) to three existing surfaces. Existing JobCard lifecycle rules, the server, shared overlay behavior and P-02.3 field validation are unchanged. No change to UI-010 rollout, native P-12 exceptions or deployment.

## Pilot decision table

| State | Contact detail page | Staff proposal drawer |
| --- | --- | --- |
| Pending | Serialize writes including confirmation actions. During comparison only the latest read may populate the decision. | One request at a time. Freeze the exact body. Keep the drawer during writes. |
| Definitive rejection | Keep entered fields. Display the server error or operation history restriction. | Show the rejection at form level, retain reason and explanation. |
| Conflict | Compare opening values, local fields and the latest version. Show sources for unopposed changes. Require an unselected radio choice for every divergent field. | An existing open proposal blocks a new one. A matching description alone cannot prove delivery. |
| Unknown outcome | Lock save, promotion and delete. Read before explicitly transferring into the form. Do not attribute a matching read to this user. | Read first. Failure offers another read. Only allow explicit replay for unchanged eligible context, same actor, job, body and action ID. Closing and reopening the panel on the same mounted job preserves the attempt. |
| Confirmed | Display the returned contact or return to the customer after delete. Restore the command region after promotion. | The page owns the receipt. Sending a proposal does not change the schedule. |
| Confirmed with stale read | No mandatory second read on normal PATCH. A new edit uses the returned version. | Retain the receipt and use the existing committed-stale notice with a read-only refresh. |
| Lost access | Remove the record and local draft on denial. Discard responses from previous sessions. | Remove private content. Do not carry a retained attempt to another user or assignee. |

Apply these distinctions to the two pilots. No generic state machine or automatic rollout. A CRM transfer does not write. A second conflict starts from the reviewed version. Trim, optional blank values and email casing follow the API. Initial and transferred drafts are held in memory, with no browser storage. Full page reload does not recover an action ID. The retry option is unavailable without that identity.

F36 retains CalendarPage, EventForm and ResponsiveFormDrawer. During save, a visible status occupies the submit position. Local layout repair handles a disappearing or disabled target. The shared Tab handling keeps both directions inside. A still-valid target retains focus on rejection. Escape returns to the opener. Late responses from an unmounted form must not close a new panel.

## Rendered acceptance

Run against the built web app with Node 22 and Playwright Chromium installed.

```sh
cd web
npm run build
P024_OUT=.ui-evidence/p024 node scripts/ui-009-p02-4-acceptance.mjs
P023_EVIDENCE_DIR=.ui-evidence/p023 node scripts/ui-009-p02-3-acceptance.mjs
npm test -- --run
npm run bundle:check
```

[Measurements](results.json) cover 21 routed runs across 320×800, 390×844, 768×1024, 1440×900, 200% text, 320×225 reflow equivalent and reduced motion. The shared pilot fixtures use synthetic responses, Turkish locale and Istanbul time. Deliberate HTTP 409 and network aborts are expected. Unexpected API routes, page errors, other console errors and tested overflow fail the run.

| Surface | Assertions in each mode | Examples |
| --- | --- | --- |
| CRM, admin | Three locked commands, no preselection, one conflict, transfer without PATCH, then explicit save of combined values at version 2 | [Phone](phone-390-crm-choose.png) · [Desktop](desktop-1440-crm-choose.png) |
| Staff | Lost POST response, failed read, successful check, same-body manual retry, receipt with failed read and read-only recovery | [Uncertain](phone-390-staff-unknown.png) · [Retry](desktop-1440-staff-retry.png) · [Receipt](phone-390-staff-receipt.png) |
| F36, manager | Hold POST, Enter and Space do not duplicate it, Tab to close, reverse through status to cancel, retain cancel after 409, Escape to opener | [Phone](phone-390-calendar-pending.png) · [Reflow](reflow-400-calendar-back.png) · [Desktop](desktop-1440-calendar-pending.png) |

70 captured states include 49 with explicit focus selector, bounds and center-hit assertions. The other 21 check overflow and workflow state only. The suite exercises the current browser UI against fixtures. Server race safety and idempotency remain server contracts. Native devices, physical Safari, assistive technology, actual browser zoom, live services and production acceptance were not run. The P-02.3 shared-fixture regression passed 14/14 on the preceding build.

## Independent review

Model Fleet Hydrogen High performed two isolated read-only reviews of the relevant source, synthetic screenshots and test material. No P1/P2 findings. Run `20261213-190403-hydrogen-160a` identified three minor focus and late-response observations. Run `20261213-190818-hydrogen-b7a0` confirmed those fixes and noted a stale fallback when a later version retained the staff trigger. The final change scopes that fallback to a missing trigger and adds a regression. The coordinator verified this last change locally. Browser acceptance ran again on the source commit above.
