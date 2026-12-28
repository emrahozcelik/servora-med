# UI-009 · PM and V3 recovery screens

13 December 2026 · [UI contract](../../../DESIGN.md#pattern-catalog) · [Connected Workflows gate](../../features/connected-workflows-ui-acceptance.md)

Source `6cba3457899f02de46299612f9fc71edeb182b0e`, tree `c75e211a230b8697b915382240ac90da7b99f0af`, against main `01c41cbe75c4937c84e0b68073541376c36794c6`. Clean tracked checkout at capture. The evidence commit adds files under this directory only.

## Scope and review

- Detail, decision form and queue. The P-14 job signature stays above the P-01 responsibility group. ManagerRecoveryDrawer presents the intervention context and rejection, one explicit choice, conditional fields, consequence and one submit. A choice to review does not commit the decision.
- Under P-02, staff use the existing PM start and record controls, the direct report drawer for eligible current meetings, or the inline outcome section. Delivery quantities are formatted for display only. Missing or uncertain delivery has its own action. FieldVerification keeps the existing approval gate.
- Existing owners include JobDetail, JobDecisionPanel, ManagerRecoverySection, ManagerRecoveryDrawer, ResponsiveFormDrawer, WheelDateTimeField and the approval dialog. UI-005 keeps normal START primary. No P-14 change, API, schema, runtime switch or policy change.
- The scoped Impeccable audit and first Hydrogen High review (`20261213-121926-hydrogen-576f`, source `5f59e97`) identified loss of the negative meeting answer in the subdialog, a stranded drawer after an ambiguous response, conflict reload and draft issues, reservation invalidation, feedback focus and competing defaults. The follow-up keeps the snapshot, invalidates stale holds, requires a fresh choice after adoption, preserves same-context free text, closes unknown outcomes into focused feedback, and refreshes the parent after success. JobDetailScreen already remounts by job and actor. The duplicated legend and direct report time controls were also addressed. See PR for independent recheck.

## Reproduction

Node 22, local PostgreSQL 17 with isolated synthetic fixtures and a test database name including `outcome_`. Run from the indicated package directory with an absolute writable evidence directory in OUT. No live CRM, jobs or credentials.

```sh
# web
npm run build
PM_PROFILE=candidate PM_EVIDENCE_DIR="$OUT/pm" node scripts/pm-past-meeting-acceptance.mjs
npm test -- --run --maxWorkers=5
# server
npm run build
OUTCOME_MIXED_VERSION=1 OUTCOME_BROWSER_DIR="$OUT/browser" npm test -- --run tests/outcome-review-postgres.test.ts tests/pm-record-past-meeting-postgres.test.ts tests/pm-meeting-held-postgres.test.ts tests/pm-runtime-postgres.test.ts
```

PM uses built AppShell with synthetic HTTP and a fixed clock. [Raw PM measurements](pm/measurements.json) record locale, browser, time, mocks and geometry. V3 uses the built web client, local authenticated endpoints and database, Istanbul time with the host clock and Chromium default locale. Simulated responses cover 503 for verification and unknown T2/G2 writes. The ten synthetic user flows reached approval. The separate mixed-client test exercises the older d5ae4c7 client against the V6 endpoints.

## Rendered evidence

The matrix covers 320×800, 390×844, 768×1024, 1440×900, 200% root text, 320×225 CSS pixels for 400% reflow and reduced motion at page load. Links open actual rendered images. The PM file lists additional states. Supplemental captures outside the matrix and the linked examples remain in the owner’s local archive.

| Screen | 320 | 390 | Tablet | Desktop | Text 200% | Reflow 400% | Reduced |
|---|---|---|---|---|---|---|---|
| a-flag-on-entry | [PNG](pm/a-flag-on-phone-320-entry.png) | [PNG](pm/a-flag-on-phone-390-entry.png) | [PNG](pm/a-flag-on-tablet-entry.png) | [PNG](pm/a-flag-on-desktop-entry.png) | [PNG](pm/a-flag-on-text-200-entry.png) | [PNG](pm/a-flag-on-reflow-400-entry.png) | [PNG](pm/a-flag-on-reduced-motion-entry.png) |
| b-flag-on-options | [PNG](pm/b-flag-on-phone-320-options.png) | [PNG](pm/b-flag-on-phone-390-options.png) | [PNG](pm/b-flag-on-tablet-options.png) | [PNG](pm/b-flag-on-desktop-options.png) | [PNG](pm/b-flag-on-text-200-options.png) | [PNG](pm/b-flag-on-reflow-400-options.png) | [PNG](pm/b-flag-on-reduced-motion-options.png) |
| manager-delivery | [PNG](browser/manager-delivery-phone-320.png) | [PNG](browser/manager-delivery-phone-390.png) | [PNG](browser/manager-delivery-tablet.png) | [PNG](browser/manager-delivery-desktop.png) | [PNG](browser/manager-delivery-text-200.png) | [PNG](browser/manager-delivery-reflow-400.png) | [PNG](browser/manager-delivery-reduced-motion.png) |
| T1-APPLY | [PNG](browser/T1-APPLY-phone-320.png) | [PNG](browser/T1-APPLY-phone-390.png) | [PNG](browser/T1-APPLY-tablet.png) | [PNG](browser/T1-APPLY-desktop.png) | [PNG](browser/T1-APPLY-text-200.png) | [PNG](browser/T1-APPLY-reflow-400.png) | [PNG](browser/T1-APPLY-reduced-motion.png) |
| E1-CONFIRM | [PNG](browser/E1-CONFIRM-phone-320.png) | [PNG](browser/E1-CONFIRM-phone-390.png) | [PNG](browser/E1-CONFIRM-tablet.png) | [PNG](browser/E1-CONFIRM-desktop.png) | [PNG](browser/E1-CONFIRM-text-200.png) | [PNG](browser/E1-CONFIRM-reflow-400.png) | [PNG](browser/E1-CONFIRM-reduced-motion.png) |
| S1-DECLARE | [PNG](browser/S1-DECLARE-phone-320.png) | [PNG](browser/S1-DECLARE-phone-390.png) | [PNG](browser/S1-DECLARE-tablet.png) | [PNG](browser/S1-DECLARE-desktop.png) | [PNG](browser/S1-DECLARE-text-200.png) | [PNG](browser/S1-DECLARE-reflow-400.png) | [PNG](browser/S1-DECLARE-reduced-motion.png) |
| G1-DIRECT_REPORT | [PNG](browser/G1-DIRECT_REPORT-phone-320.png) | [PNG](browser/G1-DIRECT_REPORT-phone-390.png) | [PNG](browser/G1-DIRECT_REPORT-tablet.png) | [PNG](browser/G1-DIRECT_REPORT-desktop.png) | [PNG](browser/G1-DIRECT_REPORT-text-200.png) | [PNG](browser/G1-DIRECT_REPORT-reflow-400.png) | [PNG](browser/G1-DIRECT_REPORT-reduced-motion.png) |
| field-verification | [PNG](browser/field-verification-phone-320.png) | [PNG](browser/field-verification-phone-390.png) | [PNG](browser/field-verification-tablet.png) | [PNG](browser/field-verification-desktop.png) | [PNG](browser/field-verification-text-200.png) | [PNG](browser/field-verification-reflow-400.png) | [PNG](browser/field-verification-reduced-motion.png) |

PM contains 14 of 123 captures here. The other 109 are local-only. BROWSER contains 44 of 78 captures here. The other 34 are local-only.

## Results and boundaries

Local builds passed. Web tests passed 4,240/4,240 in 313 files. PostgreSQL tests passed 68/68 in four files, including the mixed-client test and the real ten-card browser sequence. The two [manager](browser/T2-unknown.png) and [staff](browser/G2-unknown.png) unknown-outcome captures show focused feedback after one intercepted POST. Both flows resumed after a user-requested canonical read. [Completed fixtures](browser/completed.json) · [SHA-256 of included captures and machine results](SHA256SUMS).

Hydrogen High re-review `20261213-123125-hydrogen-d922` inspected the source at `6cba345` and twelve synthetic images. All eight dispositions were resolved, with zero open P1 or P2. The reviewer did not rerun tests. With a stale draft the disabled field actions remain visible above the enabled recovery footer. Static reduced motion passed. Changing motion preference while the drawer is already open previously closed it and remains a separate observation.

### Connected Workflows applicability

| Case | Evidence or boundary |
| --- | --- |
| MF-01 | PASS for PM and V3. One manager entry, a single radio group and no competing outcome submit. |
| MF-02 | PASS for the changed default and suggestion suppression. Existing suggestion policy unchanged. |
| MF-03 | PASS for touched groups. Keyboard selection, cancel focus, conditions, previews and payload separation. |
| MF-04 | Existing proposal command unchanged. Recovery regression suite only. |
| MF-05 | Atomic transfer transaction unchanged. Secondary prompt preserves the meeting answer. No new transfer transaction claim. |
| MF-06 | PASS for covered conflict adoption, fresh proof and duplicate-submit cases. No new concurrency protocol. |
| MF-07 | PASS for PM, declaration, reset and linked approval paths exercised. No attribution or reporting changes. |
| MF-08 | Neutral acknowledgement, quiet hours and reminder policy outside this diff. |
| MF-09 | PASS for the tested follow-up, delivery, linked approval and protected verification scenarios. Other terminal transitions unchanged. |
| MF-10 | PASS for covered 409, 503, feedback focus, verification retry and canonical read. No new exhaustive access-loss matrix. |
| MF-11 | PASS for the seven-mode matrix below the reproduction instructions. Supplemental states sampled at selected widths. |
| MF-12 | PASS for measured PM geometry and V3 overflow probes. Target-size measurements for every V3 control and a fresh complete before/after pixel comparison were not run. |
| MF-13 | Existing role and tenant guards preserved. Two roles in local fixtures. Optional module permutations not rerun in full. |
| MF-14 | Source, runner, evidence and reviewer linked here. Check hosted CI on the PR head separately. |

Chromium emulation only. Device, screen-reader and additional WebKit acceptance were not run locally. Existing P-12, P-02.2 and unrelated UI exceptions are not closed by this work.
