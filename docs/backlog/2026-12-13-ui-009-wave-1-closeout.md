# UI-009 Wave 1 closeout

13 December 2026 · [Program roadmap](2026-12-12-ui-009-standardization-roadmap.md) · [Pattern catalog](../../DESIGN.md#pattern-catalog)

**CLOSED in measured scope.** The owner accepted P-02 and authorized the P-03 merge. [#690](https://github.com/emrahozcelik/servora-med/pull/690) merged at 20:12:27 UTC. The resulting main passed hosted CI. P-14 stays protected. Production remains on hold.

## Accepted scope

| Pattern | Evidence and boundary |
| --- | --- |
| P-05 · CLOSED | [View selection and control strips](2026-12-06-ui-009-p05-packet.md#closeout--2026-12-06). Preserve distinct navigation, selection and scrolling semantics. |
| P-01 · CLOSED | [Action placement ledger](2026-12-08-ui-009-p01-closeout-review.md). The 99 route/role identities and 43 surfaces include explicit exclusions. Capture alone does not imply acceptance. |
| P-02 · CLOSED | [Owner closeout](2026-12-12-ui-009-p02-overlay-focus-plan.md#owner-closeout--13-december-2026). Shared keyboard focus, F36/F40 clearance (206 sampled frames and 24 opener returns), [contact and staff validation](../evidence/ui-009-p02-3/README.md) (14 checks), [state transitions](../evidence/ui-009-p02-4/revision-1/README.md) (21 runs, 91 states). Other forms still need their own evidence. |
| P-03 · CLOSED | [Header and context evidence](../evidence/ui-009-p03/README.md). CRM contact, staff direct entry, manager return, delivery report and Intervention Center across seven AppShell modes. 35 routed Chromium measurements, 80 targeted links and 19 supplemental RESCUE checks. |
| P-14 · PROTECTED | Keep the existing lifecycle indicator, including its compact list and board presentation. No new state mapping or redesign. |

## P-03 integration receipt

- [Measured source](https://github.com/emrahozcelik/servora-med/commit/2710c8de7e893c2e4b86d0d837f07bbfd27606e3) and [review limits](../evidence/ui-009-p03/README.md#independent-review-and-limits) remain tied to the original captures. Both Hydrogen High reviews reported no new P1/P2 findings. All 83 [manifest entries](../evidence/ui-009-p03/SHA256SUMS) verified at merge.
- Reviewed head `6f29bb6db8512fc5f80f1daf25b21ede2867d852` against `abe7e48705de9a029c28561197b5061a43dc17a9` and aligned head `329887ee9e3d97db8cc33a4c05cfa555ef5b6010` against `5a4b015ba81f668a31569a70f16c685a4cb9d97f` had identical P-03 deltas. Both local `git diff --binary <base> <head>` outputs hashed to `70be953bd1cac25f74bd45d34967eabe92997ee1002568f7f5b616efac3e9cca`.
- [PR CI](https://github.com/emrahozcelik/servora-med/actions/runs/49155644615) passed 9/9 executed jobs. Packaging was skipped on the PR. The aligned head and [resulting main](https://github.com/emrahozcelik/servora-med/commit/4d93c075dce68d4c7c6a4f49525751f67abd6f85) share tree `a80c5faf071f366f2685e11864fddca4db0d03a4`.
- [Main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49158078440) passed 10/10 including packaging for `4d93c075dce68d4c7c6a4f49525751f67abd6f85`. [Artifact 16695552327](https://github.com/emrahozcelik/servora-med/actions/runs/49158078440/artifacts/16695552327) passed ZIP integrity checks and both SHA-256 comparisons.

| Verified bytes | SHA-256 |
| --- | --- |
| GitHub ZIP against artifact metadata | `e5aedab5c5ca1f64283f58adfdd0c41253eb5017599bd11d307cf7f7e2dd697e` |
| servora-med-4d93c075dce68d4c7c6a4f49525751f67abd6f85.tar.gz against packaged checksum | `6df318a61425601065425c6acf041b6a44a47cbe959748ddeb72c26114f8b4dd` |

## Limits carried forward

- Four active historical PM retry cases passed in the P-02.1 sample. Two latent F39 and two active F40 native reverse-focus cases remain **NOT PASS** under [P-12](2026-12-12-p12-native-date-time-keyboard-follow-up.md).
- Dismissal return for F26, F27, F28, F30, F35 and F43 remains **NOT_RUN** in the historical ledger. Keep R37 reverse traversal and actual page-two loading unverified. Preserve [other inventory limits](2026-12-12-ui-009-standardization-roadmap.md#5-current-handoff-and-unresolved-work).
- NAV-200 and PM/V3 target coverage remain open. The P-03 link measurements do not settle the 33 earlier small-target observations or establish 44/88 px coverage for all V3 controls. General enforcement and UI-010 follow-up remain separate.
- P-03 used synthetic data and simulated viewport/text settings. No physical device, installed Safari, actual browser zoom or assistive-technology acceptance is claimed.
- [Retirement review](../operations/local-ci-resource-recovery.md#8-mandatory-post-merge-resource-retirement-not-ci-cleanup) · Hosted CI created no local CI guest or lock for this merge. Colima and Lima listed no instances or additional Lima disks in the inspected context. No exclusive retirement window or disposable ownership established. Existing environments, databases, worktrees, archives and package copies remain on HOLD for cleanup. No deletion or production operation.

## P-04 pilot proposal

Start Wave 2 with lists, rows and cards. These are source observations at the merge SHA. No new rendering verdict or implementation approval follows from this inventory.

| Pilot order | What users need to see | What must stay distinct |
| --- | --- | --- |
| 1. [Customers](../../web/src/CustomerList.tsx) | Identify the customer, status, type, location, assigned staff and primary contact. | Preserve the name link, empty-space opening and page callback. Check long clinic names and missing facts. |
| 2. [Staff](../../web/src/StaffProfiles.tsx) | Distinguish people with similar names by title, manager and inactive state. | Keep the short row compact. Preserve empty-space opening, local page bounds and reset on status changes. |
| 3. [Jobs](../../web/src/jobs/JobList.tsx) and [job rows](../../web/src/jobs/JobRow.tsx) | Scan the task, customer, assignee, time, priority, status and overdue indicators before acting. | Keep the detail link separate from authorized commands. Preserve version checks, P-14 and delivery-specific facts. No blanket card click. |

All three already use [ServoraListPagination](../../web/src/ui/antd/ServoraPagination.tsx). Compare identity, metadata order, navigation and command placement before adding shared code. Keep paging and authorization with their current owners. Treat the Intervention Center as a separate queue.

For owner review, show matched current and proposed screens with synthetic data on phone and desktop first. Include long Turkish text, missing values, keyboard order, touch targets, a real second page and return from detail. Record applicable roles and limits under the [visual workflow](../ui/visual-review-workflow.md) and [Connected Workflows gate](../features/connected-workflows-ui-acceptance.md). Keep unchanged layouts where no task benefit is demonstrated. P-06 search and filters, P-07 screen states and P-08 feedback and confirmation remain planned.
