# UI-009 P-03 · Page identity and return context

13 December 2026 · Review candidate · [P-02 measured closure](../../backlog/2026-12-12-ui-009-p02-overlay-focus-plan.md) · [P-03 contract](../../../DESIGN.md#p-03--page-header-return-and-context)

The owner accepted the comparison for contact, job and report screens and the preservation of the Intervention Center. The web source is [2710c8d](https://github.com/emrahozcelik/servora-med/commit/2710c8de7e893c2e4b86d0d837f07bbfd27606e3), web tree `8f5fda7e61ce382d892a4e25074209a347f7d9b0`. Both suites ran before commit on the final web sources. The unchanged RESCUE runner records the checkout HEAD `abe7e48` and tracked working changes. The [full delta](https://github.com/emrahozcelik/servora-med/compare/abe7e48705de9a029c28561197b5061a43dc17a9...2710c8de7e893c2e4b86d0d837f07bbfd27606e3) includes the new P-03 runner. No local product edits remain outside this commit.

## Observations

| Surface | 390 × 844 | 1440 × 900 | Measured outcome |
| --- | --- | --- | --- |
| CRM admin | [Phone](phone-390-contact.png) | [Desktop](desktop-1440-contact.png) | Primary status beside the fields heading or record name. Name input starts at 220 px on phone. Save clears the bottom navigation. |
| Staff direct entry | [Phone](phone-390-staff.png) | [Desktop](desktop-1440-staff.png) | Full record name, role-aware return to İşlerim. Compact lifecycle starts at 172 px. |
| Manager via Center | [Phone](phone-390-job.png) | [Desktop](desktop-1440-job.png) | Explicit return restores the same card. Desktop hierarchy and return remain separate. Resolution still requires scrolling on this phone. The desktop command ends at 889 px. |
| Delivery report | [Phone](phone-390-report.png) | [Desktop](desktop-1440-report.png) | Seven links follow the header. Date presets start at 180 px on phone and 257 px on desktop. The current link stays visible on resize. Manual scrolling survives a later resize. |
| Intervention Center | [Phone](phone-390-center.png) | [Desktop](desktop-1440-center.png) | Return and analysis share a row. Both strips remain. The phone action spans 525–573 px with bottom chrome starting near 783 px. No new global tolerance. |

The original matched 390 px review fixture placed the first contact input at 343 px, staff lifecycle at 224 px, report presets at 223 px and Center action at 525–573 px. The implemented report composition kept the original desktop preset position despite the prototype's 8 px increase.

## Verification and reproduction

From web/ with Node 22, installed dependencies and Playwright browsers, choose fresh local output directories.

```sh
npm run build
npm run bundle:check
P03_OUT=/tmp/p03-review node scripts/ui-009-p03-acceptance.mjs
RESCUE_006B_EVIDENCE_DIR=/tmp/p03-rescue node scripts/rescue-006b-operations-acceptance.mjs
node scripts/mobile-shell-nav-geometry.mjs
node scripts/job-detail-spacing-geometry.mjs
node scripts/job-detail-mobile-priority-geometry.mjs
npm test -- --run
```

[35 measurements](measurements.json) and all 35 corresponding PNGs use Chromium with the routed app, synthetic S3-B auth, CRM, job, calendar-slot, messaging and reporting responses, disabled EventSource, Turkish locale and Istanbul time. Names match the measurement IDs. The seven modes are 320×800, 390×844, 768×1024, 1440×900, 390×844 with 200% root text, 320×225 reflow equivalent, and 390×844 with reduced motion. Checks include one H1, title clipping boundaries, document overflow, current section visibility and 80 rendered return/context/report links at 44 px or 88 px with doubled text. These counts exclude breadcrumb links and unrelated commands. The extra long-name stress probe temporarily replaces the contact title in the rendered DOM and checks input clearance and pinning recovery. It does not persist a contact.

[RESCUE measurements](rescue/measurements.json) include 19 checks with all 46 supplemental captures in [rescue](rescue/). They cover intervention filters, permissions, keyboard and touch, range handling, invalid state, browser and explicit return, refresh and pagination. [Checksums](SHA256SUMS) cover both sets. The existing shell geometry fixture now mounts report navigation after the header. Its size limits are unchanged. The job spacing and priority checks passed. No new CI workflow or global geometry threshold.

On the development builds, 4,274 web tests passed across 314 files, including the new header and contact tests. A targeted rerun passed 136 tests across 13 files. P-02.3 and P-02.4 pilot regression runs passed 14 and 21 cases respectively before final title and minimum-width refinements. The final P-03 run, RESCUE run, shell geometry, build and bundle budget passed after those refinements.

## Independent review and limits

Model Fleet Hydrogen High, read-only review `20261213-215432-hydrogen-7df8`, covered the source delta and 11 synthetic captures. The coordinator found a 57 × 88 px staff return target at 200% and added minimum widths plus explicit manual scroll and tall-title checks. Follow-up `20261213-215804-hydrogen-821e` checked the final delta, 35 measurements and 13 captures. Both reviews found zero new P1/P2/P3 issues. The coordinator ran the tests. NAV-200 label wrapping remains visible in [enlarged staff text](text-200-staff.png). P-12 exceptions remain open. No physical devices, installed Safari, assistive technology, actual browser zoom or live services were tested in the P-03 matrix.

### Connected Workflows boundaries

- MF-01 · Entry preserved on the manager job. The detailed recovery form remains outside this change.
- MF-02 · N/A. No decision ranking change.
- MF-03 · N/A. No recovery fields or previews changed.
- MF-04 · Staff proposal unchanged. P-02.4 regression passed.
- MF-05 · N/A. Transfer transactions unchanged.
- MF-06 · N/A. No new offer or scheduling behavior.
- MF-07 · N/A. No lifecycle transitions changed.
- MF-08 · N/A. No time or reminder policy changed.
- MF-09 · N/A. No linked sale or approval behavior changed.
- MF-10 · Existing P-02 reconciliation tested on the pilot build. No additional mutation paths.
- MF-11 · PASS for the seven-mode route matrix.
- MF-12 · PASS for the measured title, return, report and overflow checks only.
- MF-13 · Existing role and context validation covered by unit and RESCUE tests. No server policy changes.
- MF-14 · Sources, evidence and reviews above. Hosted CI is bound to the PR head separately.
