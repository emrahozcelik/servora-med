# Connected Workflows UI/UX acceptance gate

Status: required for all new Connected Workflows slices (including RESCUE,
UI-FEEDBACK, ENG, FLOW and related CRM/reporting UI). This is the owning
feature UI/UX acceptance gate; it supplements, not replaces, the application-wide
[AGENTS.md](../../AGENTS.md), [PRODUCT.md](../../PRODUCT.md), [DESIGN.md](../../DESIGN.md)
and accepted [UI-001/003/005 decisions](../../DECISIONS.md).

## Current-main and regression contract

Start from the current main and applicable accepted domain and UI contracts.
A dated handoff, old mockup, draft PR (#522), or session transcript is context,
not authority to revert an accepted surface or start a deferred slice. Preserve
working behavior and evidence; explicit, owner-approved supersession belongs in
the owning contract and tested implementation PR. Do not reapply an old branch
wholesale. Distinguish accepted requirements, observed implementation, proposals,
and known evidence limitations.

## Implementation

- Follow [DESIGN.md](../../DESIGN.md), UI-001, UI-003, UI-005 and subsequent applicable accepted UI decisions in [DECISIONS.md](../../DECISIONS.md), including the UI-007 [screen principles and screen types](../../DESIGN.md#screen-principles-and-screen-types). Preserve the current job detail lifecycle order and mobile layout.
- Use `WheelDateTimeField` for every date and time input. Reuse shared time shortcuts and available-slot components.
- Build decision forms with the existing `ReasonDialog`, form controls, status labels and feedback mechanisms. Use one primary action per form. Show conditional fields only for the selected decision.
- Use existing spacing and surface rules. Avoid redundant nested containers and repeated headings. Give each interactive target at least 44 × 44 CSS px.
- Communicate every action outcome through text, a status icon and a semantic status color. Follow DESIGN.md: confirmed success is distinct from neutral acknowledgement/rejection, error, conflict, stale reads and unknown writes.
- Keep simple direct actions direct. Use a decision form when the user must choose among meaningful alternatives, supply conditional input, or review consequences; do not wrap unrelated straightforward commands merely to copy the recovery pattern.
- Reuse the accepted recovery layout when a management recovery decision is involved: one entry and one owned ResponsiveFormDrawer, distinct offer/request facts, native accessible decision selection, only the selected fields, truthful consequence preview and one explicit primary submit plus cancel. Recommendations never execute a decision; destructive cancellation is not auto-selected. Keep existing shared component, spacing, typography, focus and semantic-color ownership; no competing picker, ad hoc controls, or duplicate wrappers.
- Preserve server authority and existing command guards. Candidate and slot previews are advisory; version/conflict handling and a fresh authoritative read must not silently retarget or resend a write. D1/D2 timing and duration come from the server; unknown or invalidated inputs stay unknown/unavailable, not a guessed safe state. Preserve the applicable draft during refresh/conflicts and require renewed review for invalid decisions; do not automatically choose a replacement. Preserve JOB-014, SCH-001, OVR-7 and current permission/optional-module semantics.
- Reuse page-owned confirmed receipts and existing canonical refresh/locking. Distinguish pending, definitive error, conflict, ambiguous write, successful commit with stale read, and post-commit access loss. Do not claim success on a mere GET, retry mutations automatically, or erase a confirmed receipt on read failure. Restore focus; keep controls, footer, wheel and dismissal reachable with mobile shell, safe areas and enlarged text.

## Rendered evidence required in each UI PR

| Case | Required setting |
| --- | --- |
| Small phone | 320 × 800 CSS px viewport |
| Standard phone | 390 × 844 CSS px |
| Tablet | 768 × 1024 CSS px |
| Desktop | 1440 × 900 CSS px |
| Text enlargement | 200% text |
| Reflow | 400% zoom equivalent, using a calibrated CSS viewport |
| Reduced motion | `prefers-reduced-motion: reduce` |

Follow the [UI-003 rendered evidence workflow](../ui/visual-review-workflow.md). Run the actual app entry, AppShell and navigation with production styles. A component fixture provides supplementary evidence. Exercise the open wheel picker, conditional fields, validation errors, pending submission and a successful result in the applicable workflows. Use deterministic synthetic data at the API boundary and identify mocked services.

Link measurements and screenshots in the PR. Record the exact accessible source SHA/tree, any uncommitted source diff, viewport, text and zoom methods, motion preference, roles and scenarios, runner/command and mocked services. Measure target sizes and horizontal overflow; preserve DESIGN.md reflow without unintended horizontal task scroll/clipped meaning. For affected manager-recovery MF-12, no horizontal document/form overflow; intentionally scrollable shared chip/slot strips keep the overflow affordance and remain usable. Inspect the actual PNGs for hierarchy, section gaps, touch targets, wrapping, keyboard interaction, visible focus, lifecycle order and the settled outcome, not just a passing screenshot script. Use the actual standard-phone viewport (390 × 844), not a tall mobile viewport as a substitute for first-screen evidence. Compare with the accepted baseline at identical settings where a surface changes. If visual evidence predates the final head, make the source accessible and verify the relevant source/runner/style diff; recapture if relevant changes or provenance cannot be established. Never label old screenshots as the current head without proof. List any missing case, failed check and emulation/accessibility limitation before acceptance.

For the recovery decision form and its reuse, evaluate each applicable
[MF-01–MF-14 case](../backlog/2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md#7-acceptance-and-implementation-handoff)
individually (PASS / FAIL / DEFERRED or justified not-applicable), including the
later accepted amendments, and retain relevant R-A/UI-F regression coverage.
Record exact head, evidence links, independent visual/reviewer findings and
remaining limitations. Green CI alone is not UI acceptance: affected rendered
flows, accessible interactions, applicable domain/integration tests and reviewer
sign-off must also satisfy the slice contract. A docs-only change does not claim
new rendered or runtime evidence.

When raw measurements name supplemental screenshots that are absent from the
published evidence, record their scenario, count and archival status in the
acceptance report. Distinguish measured results from images a reviewer can
open. Keep every required AppShell capture and every report-linked image
available for review.

The [RESCUE-003 capture runner](../../web/scripts/connected-workflows-recovery-acceptance.mjs)
runs the real job detail route. From `web/`, set `FLEET_EVIDENCE_DIR` to the
output path and `CONNECTED_VISUAL_SOURCE` to the tested SHA, then run
`node scripts/connected-workflows-recovery-acceptance.mjs`. For RESCUE-003/A
(preserved in [RESCUE-003/A evidence](../evidence/rescue-003-connected-workflows/README.md)),
it captured the combined transfer form at each required setting and exercised an
open wheel, validation, a calendar rejection, pending submission and the
committed receipt through the real AppShell on a standard phone. For comparison,
run the same script from the baseline checkout's `web/` directory with
`CONNECTED_VISUAL_BASELINE=1`, a separate evidence directory and the baseline SHA.

## RESCUE-003/B

Specification: [RESCUE-003/B manager recovery form UI spec](../backlog/2026-11-28-rescue-003b/09-manager-recovery-form-ui-spec.md).
RESCUE-003/B replaces the scattered Job Detail recovery buttons with one
**Görevi çözüme ulaştır** trigger (`ManagerRecoverySection`) and unified
`ManagerRecoveryDrawer` (`ResponsiveFormDrawer`), and stores its rendered
acceptance evidence in [RESCUE-003/B evidence](../evidence/rescue-003b-manager-recovery-form/README.md)
using the same [capture runner](../../web/scripts/connected-workflows-recovery-acceptance.mjs)
against the real AppShell and production styles across all required viewports,
text/zoom scales, reduced-motion, coexisting source facts, conditional decision
fields, and error/pending/settled/unknown states (preserving RESCUE-003/A's
evidence directory untouched).

## Later accepted recovery slices — regression starting points

- [004/A](../evidence/rescue-004a/README.md): released reservation is the accepted SCH-001 rule, not a UI-inferred availability decision.
- [004/B](../evidence/rescue-004b/README.md): same-interval candidate list, refresh and conflict recovery.
- [004/C](../evidence/rescue-004c/README.md): compare earliest available slots in the existing form; source/version guard and server conflict feedback.
- [004/D1](../evidence/rescue-004d/README.md) and [004/D2](../evidence/rescue-004d2/README.md): server-owned timing/freshness/durations and responsive evidence. Preserve these through future risk UI and queues; review the exact main source and applicable feature/API contracts. No draft risk thresholds or new queue ordering are authorized by this index.
- [004/D3A](assignment-recovery-risk.md) and [004/D3B](../evidence/rescue-004d3b/README.md): JOB-015 supplies a management-only risk read model. The existing decision form preserves valid time proposals and correction priority. A stale read offers a canonical reload even when the server supplies no next evaluation boundary. This risk display confers no new decision permission or queue membership.
