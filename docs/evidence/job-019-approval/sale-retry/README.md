# JOB-019 · Linked sale and confirmation history

Tested application commit `9517c37177bebbcd2a532b8c0caefbbe237a64a4` on 26 December 2026.
Use the [original reproduction commands and environment](../README.md#reproduction-and-coverage).
The following checks use local synthetic sessions and the existing legacy approval API.

## P2-01 · Determine the approval scope before submitting

In Chromium and WebKit, a manager opened an existing historical visit with a sale assigned
to the same staff member. PostgreSQL confirmed both were waiting for approval.
The browser intercepted one sale details GET with HTTP 503.

- [Unknown scope](webkit-paired-scope.png) presents retry beside the warning and keeps
  cancellation available. A disabled button click and a direct form request produced
  zero approval POSTs. Enter on retry reloaded the sale without approving the job.
- [After retry](webkit-paired-recovered.png) the actual sale, products, follow-up and
  delivery choice were visible. The note, findings and edited follow-up survived.
  The single approval POST carried the expected sale version, follow-up and delivery.
  Both cards completed. SQL found one verification, one follow-up with the edited
  instructions and one delivery sourced from the sale. The visit retained a null START.
- Unit tests cover a sale version change, preserving the delivery note only for the
  same sale, confirmed absence and restricted access, and replay of an uncertain
  approval during a failed or pending refresh. The replay used the original body.

## P3-01 · Read-only history

The same completed card returned two HTTP 503s for its history read.
[The error state](chromium-paired-history-error.png) offered one read action.
Keyboard focus stayed on retry after the second failure. Enter then restored
[the saved confirmation](chromium-paired-history-restored.png) with no additional approval.
Unit tests distinguish absent, invalid and stale records and discard late responses.

## Acceptance boundary

- Both builds and 4,769 web tests passed. Four workflows passed per engine.
  PM candidate produced 123 mock-API captures. The real V3 HTTP suite passed T1,
  T2, E1, S1 and G1–G6. The combined historical visit and sale used real local
  HTTP and PostgreSQL 17 with injected browser read failures.
- [36 samples](checks.json), 332 measured target instances, zero horizontal
  overflow and zero undersized targets at the 44×44 CSS pixel threshold.
  The measurements count visible buttons, labels for checkboxes, selects, inputs,
  summaries and textareas. Links, hidden fields and wheel proxies are excluded.
  [Checksums](SHA256SUMS) cover the four images and the measurements.
- The protected P-14 current step stays a ring. The seven viewport configurations
  do not certify all AppShell modes. Physical devices, installed Safari, screen
  readers, real virtual keyboards, native zoom, ENG activation and production
  readiness remain outside this run.
