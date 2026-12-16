# P-06.5 · Live search

[Design rule](../../../DESIGN.md#p-065--live-search) · [UI-009](../../../DECISIONS.md#ui-009-opnex-ui-pattern-catalog)

## Screen specification

Customer, product and job lists keep the P-03 header, applicable P-05 views,
P-06.5 search, applied filters, P-04 results and pagination, and P-07 states.
The list updates without a submit step. Remote typing waits 300 ms. Enter
flushes the pending text. The separate Jobs desktop form action still validates
advanced criteria. Compact Jobs retains one 44 px magnifier button. Customer
and product selectors keep explicit selection and existing API contracts.

| Real AppShell with synthetic data | Phone | Desktop |
| --- | --- | --- |
| Customers, manager | [390](customers-phone.png) | [1440](customers-desktop.png) |
| Products, manager | [390](products-phone.png) | [1440](products-desktop.png) |
| Jobs, staff, after typing Seramik | [390](jobs-phone.png) | [1440](jobs-desktop.png) |

## Reproduction

From `web/` with the locked dependencies, Chromium and WebKit installed:

```sh
npm run build
npm run bundle:check
npm test -- --run
npm run smoke:responsive
node scripts/ui-009-p06-acceptance.mjs
node scripts/ui-009-p065-products.mjs
node scripts/ui-009-p07-acceptance.mjs
CUSTOMER_SEARCH_CAPTURE_DIR=.ui-evidence/p065-select node scripts/customer-search-load-more-smoke.mjs
```

The local web suite passed 4,503 tests. The runners passed 22 customer/job
journeys, 14 product journeys and 44 P-07 regressions. The customer/job and
state runners cover seven Chromium modes and four WebKit modes. Products
cover seven modes per engine. The images here are selected Chromium captures.
They supplement the tests for rapid input, composition, request ordering,
Enter, clearing, page reset and uncommitted advanced filters.

The supplementary customer selector fixture passed 16 checks across Chromium
and WebKit at 390 and 1440 px, covering pointer selection, keyboard selection,
focus during loading and duplicate-free paging. The runner traverses the virtual
list in viewport steps because option heights vary as rows mount.

The source inventory detects literal raw search inputs in TSX. It cannot infer
the purpose of plain text fields. Check the screen behavior during review.
Legacy report filters, staff, messaging, help, documentation, sale contact
lookup and the global palette have separate workflows. No claim of a complete
legacy migration, physical devices, installed Safari, screen readers,
production data or live API authorization.
