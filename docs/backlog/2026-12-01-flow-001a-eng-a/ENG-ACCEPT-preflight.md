# ENG-ACCEPT · preflight and evidence matrix

Use [the release order](ENG-yol-haritasi-ve-karar-kaydi.md#8-uygulama-sırası-ve-kabul)
and [the FP scenarios](ENG-B-follow-up-planning.md#8-acceptance-scenarios--implementation-evidence-required).
This is a working checklist for the candidate based on #855. V2 remains off.
Record each run against the exact commit and tree. Use PASS for a verified
expectation, FAIL for a reproduced deviation, HOLD for a blocked prerequisite
and NOT RUN for unexecuted cases. A fixture covers only its specific assertion.

## Screen scope and local checks

- Customer detail retains identity, summary, contacts and planning, then shows
  read-only visit groups before general job history. P-04/07/09 use job history
  rows, title links, native disclosure, ServoraListPagination, LoadingSkeleton,
  EmptyState and ResultState. No count or link survives a denied page. The
  server exposes visible cards, not a separate closure or decision timeline.
  An active cycle may have no visible current member on this page.
- Delivery detail retains the P-12 WheelDateTimeField and P-01 inline actions.
  The click instant is shared by all selected lines. A manual repeated minute
  needs an explicit occurrence. Existing canonical times do not require another save.
  P-14 lifecycle and server defaults stay unchanged.
- Run from web with Node 22. Use both Europe/Berlin and UTC for the time tests.
  Verify production CSS in the AppShell. Record role, fixture, commands, exit
  codes, browser and viewports alongside the screenshot hashes and source diff.

| Check | Expected | Observed | Status and evidence |
| --- | --- | --- | --- |
| Delivery | Both occurrences remain distinct and unchanged saves send no request | Second occurrence previously shifted one hour. Both single and batch paths preserve the minute | PASS · [delivery regression](../../../web/tests/job-detail-committed-refresh.test.tsx) |
| Cancellation | No false success after loss of authority or an unrelated receipt | Wrong organization rejected and explicit retry retains original payload | PASS · [drawer](../../../web/tests/rescue-003b-manager-recovery-form.test.tsx) and [transport](../../../web/tests/jobs-api.test.ts) |
| Customer visits | Only authorized links, distinct roots, active and ended groups, legacy and one-off states | Browser fixtures for staff and manager, missing reader hidden on real sessions | PASS · [customer regressions](../../../web/tests/crm-detail-screen.test.tsx) |
| Controlled reader | Same PG17 ledger, authentication, roles, effective grants and profile | Default reader absent. Positive browser responses are fixtures | HOLD · [reader contract](../../../SERVORA_MED_API_DRAFT.md#eng-b1-controlled-customer-visit-history) |

## End-to-end acceptance

For each open row add observed IDs or redacted before/after effects and a link
to its run. Keep the same authenticated candidate across scenarios. A previous
server test or a browser stub cannot close an end-to-end row.

| Scenario | Expected | Observed | Status |
| --- | --- | --- | --- |
| FP-01a | Move the same job, preserve one reservation, retire prior reminders, lateness and adverse metrics | No scheduler run | NOT RUN |
| FP-01b | Complete and approve, replay and refresh. One successor in the same cycle or zero after end. No resurrection | No full chain | NOT RUN |
| FP-01c | Abort, conflict and lost response separately. Keep the plan or resolve by receipt | No combined run | NOT RUN |
| FP-02 | Preserve supported kind and scope transitions. Offer separate work for incompatible intent | Pending | NOT RUN |
| FP-03 | Explicitly select one authorized purpose without changing another | Pending | NOT RUN |
| FP-04 | Keep unrelated delivery, training and product work independent | Pending | NOT RUN |
| FP-05 | Distinguish self-service, another assignee and invalid offers | Read scope only | NOT RUN |
| FP-06 | Cancel or change customer without mutation, draft or receipt leakage | Pending | NOT RUN |
| FP-07 | Keep, change, explain OTHER, restore or invalidate suggested times | Pending | NOT RUN |
| FP-08 | Distinguish preference from confirmed appointment even at equal times | Pending | NOT RUN |
| FP-09 | Preserve preference and reason through late, past or occupied plan review | Pending | NOT RUN |
| FP-10 | Create one child on approval only, with no repeated data entry | Pending | NOT RUN |
| FP-11 | Race two keys. Replay the winning receipt and the original rejection for the losing key. Neither replay adds effects | Pending | NOT RUN |
| FP-12 | Recheck start, reassignment, expiry and version without retargeting | Pending | NOT RUN |
| FP-13 | Distinguish failed, empty and unactionable reads, Calendar off with Core checks, unknown legacy and corrupt modern data | Reader fixtures only | NOT RUN |
| FP-14 | Exercise D03 continuation, no extra visit, end, training and phone decisions | Pending | NOT RUN |
| FP-15 | Force late failure and verify rollback of jobs, ledger, reservation and receipts. Restore and verify old client behavior | Pending | NOT RUN |
| FP-16 | Both roles and seven modes with real commands, refresh, errors and focus | Fixture geometry only | HOLD |
| AK-03 | Bring forward a selected existing card or create separate work without a duplicate | Pending | NOT RUN |
| AK-05 | Highlight changed fields, preserve drafts and reuse recorded context | Pending | NOT RUN |
| AK-06 | Verify A/B/C, paired sale, two managers, no preselection or fabricated confirmation | Pending | NOT RUN |
| Compatibility | Published old and new readers and writers in both directions. Read and finish open typed records during writer pause. Check PM/V3, reports, linked sales and restore | Published builds and controlled ledger required | HOLD |

## Remaining gates in order

1. Review the exact PR head and hosted CI. Merge needs explicit authorization.
   Verify resulting main CI and the exact release package digest after any merge.
2. Use isolated PG17 with real authenticated sessions and explicitly authorized
   controlled bindings. Capture before/after production CSS, 320×800, 390×844,
   768×1024, 1440×900, 200% text, calibrated 400% zoom and reduced motion.
   Check 44×44 targets, focus, keyboard, touch and real command effects.
3. After acceptance, rehearse BR5 on the exact official package in protected
   isolation. Cover deploy, hotfix, backup and restore, pre-migration abort,
   forward recovery, permitted rollback, reboot and reseal. BR7 requires
   format 2 and legacy format 1 reader coverage and a separate real R2 restore
   with dedicated isolated credentials and mandatory phases. Both remain NOT RUN.
4. Confirm baseline, exact release, effective V5b ACL and profile. Obtain separate
   product owner and operations approval before activation or deployment.
