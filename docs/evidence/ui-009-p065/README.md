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

The local web suite passed 4,510 tests. The runners passed 22 customer/job
journeys, 14 product journeys and 44 P-07 regressions. The customer/job and
state runners cover seven Chromium modes and four WebKit modes. Products
cover seven modes per engine. The images here are selected Chromium captures.
They supplement the tests for rapid input, composition, request ordering,
Enter, clearing, page reset and uncommitted advanced filters.

## Review fixes · 2026-12-17

Four new regression tests failed on `c7034f2` and passed after the fixes.
The final focused run covers 230 tests across nine files (jobs, customers,
products, both record selectors, the filter sheet, the source inventory,
general task creation and sales meeting creation).

- P2-01. The Jobs pilot types `diş` followed by a space, waits for the first
  result, then types `seti`. The field retains the space and the second request
  uses `diş seti`. A separate regression verifies browser history.
- P2-02. The product runner also opens the standalone sale form. It holds the
  Ege customer and BioOss product responses. In both selectors the previous
  options disappear before the request starts and stay unavailable until the
  new response arrives. Unit tests cover failed searches, retry, pagination
  and keeping already-selected products.

The Jobs empty-state clear action cancels pending text and clears the applied
query while keeping priority and focus. The regression advances the clock
400 ms to ensure no delayed request restores the draft. After selecting Ege,
the standalone sale test holds a second search open and checks for “Aranıyor…”
and then “Sonuç bulunamadı” with only the disabled selection remaining.

Both the clear and pinned-status regressions failed on `bf01894` and passed
on `083ee93`. Two additional retry tests failed on `083ee93` with duplicate
actions after an empty page or a failed initial load. The sale form runner
returns a synthetic 503 for Anadolu, verifies one retry and clicks it. It
repeats this with Ege selected, confirming the popup does not cover the
button and the retry sends the same search text.

The supplementary customer selector fixture passed 16 checks across Chromium
and WebKit at 390 and 1440 px, covering pointer selection, keyboard selection,
focus during loading and duplicate-free paging. The runner traverses the virtual
list in viewport steps because option heights vary as rows mount.

The source inventory detects literal raw search inputs in TSX. It cannot infer
the purpose of plain text fields. Check the screen behavior during review.

## Remaining nine fields

2026-12-17 · Follow-up to #733, based on `143283d`. The captures use the
web changes in this follow-up, including the new browser runner.

| Fields | What to check |
| --- | --- |
| Staff directory, help, documentation and staff performance | Filter locally on each edit. Keep Turkish matching and the page's existing role and category scope. |
| Customer report | Search applied criteria at offset zero. Keep focus, pending date and choice drafts, and the explicit Apply button. |
| Messaging job and customer | Delay reads by 300 ms. Hide old options on edit and ignore late responses after switching context. |
| Sale contact | Only active contacts of the current customer. Show matching names without opening the native list. Typing does not choose a contact. |
| Desktop command palette | Local actions and pages, two-character remote threshold, arrows, Enter, Escape, clear and dialog close. |

The TSX search inventory has zero exceptions. As before, review plain text
fields separately. The customer report and messaging regression tests use
fake timers to exercise the 300 ms boundary and cancellation.

From `web/` with locked dependencies and Playwright browsers installed:

```sh
npm run build
npm run bundle:check
npm test -- --run
P065_OUT=.ui-evidence/p065-nine node scripts/ui-009-p065-nine.mjs
npm run smoke:responsive
```

The runner uses real AppShell routes with a synthetic manager, the S3-B
fixture and local GET responses. The test clock is fixed at 2026-11-05
06:00 UTC, with tr-TR and Europe/Istanbul. Local API overrides supply an
empty result for Kuzey and a single sale contact for Ece. No production
data, live backend authorization, physical devices, installed Safari or
screen reader checks are claimed.

### Results

- Web build, bundle budget and 4,518 tests passed. The CSS contracts assert
  the same grid placement and responsive resets for the new search wrapper.
- Chromium 140.0.7339.186 and WebKit 26.0 passed 34 field journeys at
  390 × 844 and 1440 × 844. Each engine also checked that the desktop-only
  palette shortcut stays inactive on mobile. Checks cover typing without
  submit, clear and focus, target size and horizontal overflow.
- Initial review found clipped messaging feedback and two adjacent × icons
  in the palette. Empty results now fit the messaging list. The palette
  distinguishes “Temizle” from closing the dialog. The staff report keeps
  search mounted while refreshing its date range.

Selected Chromium captures from the same build:

[Report](390-customer-report-search.png) · [Messaging](390-create-customer-search.png) ·
[Sale contact](390-sale-contact-search-matches.png) · [Palette](1440-command-palette-search.png)
