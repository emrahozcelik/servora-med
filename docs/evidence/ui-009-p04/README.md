# UI-009 P-04 · Customer, staff and job lists

14 December 2026 · [Source](https://github.com/emrahozcelik/servora-med/commit/556a4de0b74c99eb6be85f6231cd1e09b9182617) · [Measurements](results.json) · [Checksums](SHA256SUMS)

The final candidate has web tree `84909247652de57be5fcfe2e3fc93bd4134cf09e`. The captures ran on the same tracked sources before the final source commit. Base `d3b8b29abad729d44f7316ab02a1b3ffd0cab97d`. No server, route key, API or production change.

## Screen specification

The owner approved three list pilots under [UI-009](../../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog). Preserve [P-03 identity, P-05 controls, P-01 commands, P-02 interaction and P-14 lifecycle](../../../DESIGN.md#pattern-catalog). Title links share a visual cue. Existing list owners retain their domain data and interaction models. No new shared card or row component. The three surfaces still use ServoraListPagination.

| Pilot | Information and behavior | Small | Desktop |
| --- | --- | --- | --- |
| CustomerList | Name first, status, type and location, then distinct staff and contact facts. Missing assignments stay explicit. Authorized duplicate candidate navigation uses “Olası yinelenenler” and “Olası yinelenenlere dön”. | [320](customers-phone-320.png) · [390](customers-phone-390.png) | [1440](customers-desktop-1440.png) |
| StaffProfiles | Name, inactive marker, title and labelled manager. The local page lives alongside the status filter while a profile is open. | [Inactive](staff-phone-390-inactive.png) · [Scrolled pager](staff-phone-390-pager.png) | [1440](staff-desktop-1440.png) |
| JobList and JobRow | Title link, type and delivery count, relations, status and priority, protected workflow, assignee and schedule, independent commands. Only positive server lateness appears with the schedule. No risk inferred. | [320](jobs-phone-320.png) · [390](jobs-phone-390.png) | [1440](jobs-desktop-1440.png) |

## Routed checks

Run from web/ with Node 22 and the installed Playwright browsers. Use a fresh output path for each capture.

```sh
npm run build
npm run bundle:check
P04_OUT=/tmp/p04-review node scripts/ui-009-p04-acceptance.mjs
PEOPLE_CAPTURE_DIR=/tmp/p04-people node scripts/people-lifecycle-ui-smoke.mjs
CUSTOMER_PAGING_CAPTURE_DIR=/tmp/p04-paging node --experimental-strip-types scripts/customer-pagination-smoke.mjs
npm test -- --run
npm run smoke:responsive
```

- 21 Chromium AppShell samples use synthetic manager customers, admin staff and staff jobs. Each pilot covers 320×800, 390×844, 768×1024, 1440×900, 200% root text, 320×225 reflow equivalent and reduced motion. Next and Previous exercise a second data page and restore first-page order. The 390 px staff case also opens and returns from the second-page profile.
- 77 sampled targets. The minimum is 44 CSS px per axis, 88 at double root text. Check dimensions and nine pointer hit points across the center, axes and inscribed diagonals after scrolling. Measure customer/staff link ownership on the stretched row, job title on its own anchor, visible first job command, duplicate link and active paging controls. The job type click stays on the list. Forward and reverse Tab separate the title and command. This sample does not establish target coverage outside the named controls.
- Seven additional 390 px journeys cover customer manager/staff, staff admin/manager and job staff/manager return, plus the staff command from filtered page two. The last journey follows the actual button and checks the same URL including `?q=Titanyum&offset=25`. Both entity lists use a blank-area click. P-03 desktop hierarchy remains canonical.
- Supporting tests cover version-bearing command intents, missing or zero lateness, capability gates, long names, duplicated labels, staff status and last-page bounds. The responsive row smoke checks the long overdue text inside the schedule. The paging smoke supplies the existing synthetic lateness report to avoid unrelated unhandled requests. People lifecycle fixtures use controlled pagination.
- Connected Workflows coverage concerns list navigation and entry points only. No recovery form, assignment, submission, approval, notification, lifecycle mapping or transition behavior changed. Decision-form MF-01–14 are outside this change. The simulated role checks do not prove backend authorization. No production service, native device, installed Safari, real browser zoom or assistive technology was used. Existing NAV-200 and native P-12 exceptions remain separate.

## Verification and independent review

- The coordinator ran the web build, bundle budget, 4,276 tests across 314 files, responsive smoke, 36 customer paging captures and 28 people lifecycle scenarios in Chromium/WebKit. The [P-04 runner](../../../web/scripts/ui-009-p04-acceptance.mjs) recorded 28 successful journeys and samples, with 28 PNGs. The supporting suites have separate scopes and counts.
- Initial Model Fleet Hydrogen review `20261214-001042-hydrogen-131c` at `60161ad` was excluded from acceptance. A concurrent coordinator smoke run wrote ignored artifacts during its read-only check. The findings led to explicit command-return context, controlled staff fixture paging, real compact-column assertions and removal of separators at the start of wrapped lines.
- Final read-only Hydrogen High review `20261214-002057-hydrogen-f0c3` inspected the source delta through `556a4de`, measurements and synthetic screenshots. No files changed during review. Both P2 findings and both P3 observations were closed. No open P1/P2.
- Staff page and filter state are local to the mounted screen. They survive the tested profile round trip, with no new deep-link or reload persistence. Unrelated follow-up termination reason labels remain outside the customer vocabulary change.
