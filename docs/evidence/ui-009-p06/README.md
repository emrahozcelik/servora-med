# UI-009 P-06 · Search, filters and return

14 December 2026 · [Measurements](results.json) · [File checksums](SHA256SUMS) · [Runner](../../../web/scripts/ui-009-p06-acceptance.mjs)

## Screen specification

Owner-approved customer and job list pilots. Preserve the [P-03 header and safe return, P-05 membership and P-01 actions, P-02 dialog and P-14 lifecycle contracts](../../../DESIGN.md#pattern-catalog). Search and applied criteria precede the [P-04 results](../ui-009-p04/README.md) and existing pagination. The staff status selector remains the control case. The shared controls render a search input, clear action and labelled removable criteria. Domain owners keep URL, request timing, option labels and membership transitions. No new filter engine or API.

| Surface | Mobile | Desktop | Behavior |
| --- | --- | --- | --- |
| Manager customers | [320](chromium-customers-phone-320.png) · [390](chromium-customers-phone-390.png) | [1440](chromium-customers-desktop-1440.png) | Debounced text stays visible. Active and city count as two. Individual removal leaves the other query state intact. |
| Staff jobs | [Search draft](chromium-jobs-phone-390-search.png) · [Filter draft](chromium-jobs-phone-390-draft.png) | [Advanced form](chromium-jobs-desktop-1440-draft.png) | An unsubmitted search survives the sheet. Apply uses the previous applied query. Ara or Enter submits the search. |
| Clear | [Overdue](chromium-jobs-phone-390-reset.png) | [Overdue](chromium-jobs-desktop-1440-reset.png) | Removing one criterion preserves membership. Full reset discloses its return to active jobs before the action. |
| Detail return | [Job](chromium-jobs-phone-390-return.png) | [Customer](chromium-customers-desktop-1440-return.png) | A validated filtered or paginated destination is distinct from the canonical hierarchy. Direct and unsafe entries keep the P-03 fallback. |
| Reflow | [200% text](webkit-customers-text-200-draft.png) | [Short viewport](webkit-jobs-reflow-400-draft.png) | Enlarged text and short panels use scrollable content. These are browser emulations. |

## Local verification

Run in web/ under Node 22 with the installed Playwright engines and a fresh capture directory. Use `npm run build`, `npm run bundle:check`, `npm test -- --run`, `npm run smoke:responsive`, `P06_OUT=/tmp/p06-review node scripts/ui-009-p06-acceptance.mjs` and `P04_OUT=/tmp/p04-review node scripts/ui-009-p04-acceptance.mjs`.

- The runner opens the built AppShell with deterministic synthetic API responses. Chromium covers both lists at seven modes. Playwright WebKit covers both at 390, 1440, 200% root text and 320×225 reflow equivalent. The 22 journeys produced 74 PNGs. 201 target samples check dimensions and nine hit points after scrolling at 44 CSS px or 88 with enlarged root text. This is sampled coverage.
- Check independent removal, clear scope, keyboard submission, surviving outer draft, visible focus target after removal, page-two detail and exact URL return. Eight retry samples use one synthetic 503 followed by a filtered empty result and compare the request queries. Extra mobile criteria exercise reverse and forward Tab. Pagination uses synthetic pages at the API boundary. This does not verify server filtering or authorization.
- All 22 returns exercise first-page URL and request offset after removing a filter on page two. Mobile customer runs hold the debounced response until the city draft changes, check the accessible name, dismiss and reapply. Desktop jobs reopen collapsed invalid fields, and all job journeys verify reset from both follow-up and overdue views. Overdue membership has no manual date bounds.
- The 28 P-04 regression journeys include role-specific controls, staff paging and a second-page job command. Additional unit coverage includes board destinations, invalid entry, closed-job refinement, administrative job types and restricted fields. Normal job state and transition policy remain unchanged.
- An early browser run exposed a priority rollback when submitting a search just after sheet Apply. Both now complete the panel transition with the router. The WebKit runner awaits completed list responses before simulating a fresh navigation. A later geometry check protects the dismissal target from compression beside a reset hint.
- No production connection, native device, installed Safari, real zoom, virtual keyboard or assistive technology acceptance. Existing NAV-200 and native P-12 exceptions remain open. No report, intervention, global search or staff directory redesign.
