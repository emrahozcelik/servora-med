# DEMO-RETIRE slice B — dependency inventory

> **Status (2026-12-03):** produced for the DATA-001 slice B gate; review before slice B starts.
> Source scan: read-only fleet worker over a snapshot of `cdc4c9e`, reviewed by the lead.
> Schema objects were additionally verified against a PostgreSQL 17.11 catalog at migration head
> `078_sale_delivery_attempt_foundation` (section "Catalog verification"). Already fixed after the
> snapshot in slice A review: `README.md` demo lifecycle line, `server/.env.example` flag line.


Snapshot: `git archive cdc4c9e` (slice A applied, before the review-fix commit aff3be1). Hits: 1758 token occurrences on 229 files.
Classes: RETIRE_B (slice B must remove/change), CURRENT_DOC (owning doc to amend), PRESERVE (must stay), HISTORICAL_DOC (dated evidence), UNRELATED (false positive), UNRESOLVED.
A line may carry several tokens; `inventory.json` has one entry per (path, line, token).

## Totals

| class | occurrences | files |
| --- | ---: | ---: |
| RETIRE_B | 964 | 103 |
| CURRENT_DOC | 82 | 16 |
| PRESERVE | 532 | 64 |
| HISTORICAL_DOC | 175 | 42 |
| UNRELATED | 5 | 4 |
| UNRESOLVED | 0 | 0 |
| **total** | **1758** | **229** |

| area | RETIRE_B | CURRENT_DOC | PRESERVE | HISTORICAL_DOC | UNRELATED | UNRESOLVED |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| server | 349 | 0 | 2 | 0 | 1 | 0 |
| migrations | 0 | 0 | 283 | 0 | 0 | 0 |
| web | 78 | 0 | 0 | 0 | 0 | 0 |
| ops | 71 | 0 | 20 | 0 | 0 | 0 |
| tests | 466 | 0 | 222 | 0 | 0 | 0 |
| docs | 0 | 82 | 5 | 175 | 4 | 0 |

## server

### server — RETIRE_B (26 files)

- `server/src/modules/crm/duplicate-register.ts` 48 — RETIRE_B — Comment says a customer "converted to DEMO" is unavailable; the conversion concept disappears.
- `server/src/modules/crm/duplicate-repository.ts` 10, 12, 17 — RETIRE_B — data_class=BUSINESS predicates (indexes from 059 rely on them).
- `server/src/modules/crm/duplicate-review-repository.ts` 23, 38, 166 — RETIRE_B — Locks and rejects a non-BUSINESS pair.
- `server/src/modules/crm/duplicate-service.ts` 61 — RETIRE_B — Response scope object carries dataClass: BUSINESS.
- `server/src/modules/data-management/repository.ts` 28-31, 36-38, 46-48, 53-55 — RETIRE_B — Every count is FILTER (data_class = BUSINESS).
- `server/src/modules/job-cards/intervention-data-scope.ts` 3-4, 6-7, 10, 12, 17-18 — RETIRE_B — Whole module is the JOB-018 DEMO/BUSINESS/ALL scope; interventionDataScopeSql emits j.data_class.
- `server/src/modules/job-cards/intervention-history-repository.ts` 2, 200, 244, 264, 435 — RETIRE_B — Scope predicate on both episode branches; j.data_class selected in the report lateral (unused output).
- `server/src/modules/job-cards/intervention-history.ts` 4, 141, 176, 189, 215, 276, 288, 311, 314, 326-327, 340, 359, 372, 407, 431, 433, 461 — RETIRE_B — dataScope query key, response field and 13-element cursor payload.
- `server/src/modules/job-cards/intervention-operations-report-repository.ts` 4, 42, 211, 242-243, 399 — RETIRE_B — Scope param $3 threaded into five CTEs; replacement matching joins on data_class + demo_dataset_id.
- `server/src/modules/job-cards/intervention-operations-report.ts` 5, 92, 111, 133, 153, 169, 174, 193 — RETIRE_B — dataScope selection, echo field, cursor binding and mismatch validation.
- `server/src/modules/job-cards/intervention-queue-repository.ts` 2, 124, 259, 261 — RETIRE_B — Scope predicate on the live queue membership CTE (also reused by the report).
- `server/src/modules/job-cards/intervention-queue.ts` 4, 49, 61, 72, 86, 114, 116-117, 119, 121, 126, 129, 138-139, 155, 161 — RETIRE_B — dataScope query key, response field and 6-element cursor payload.
- `server/src/modules/job-cards/intervention-tracking-repository.ts` 2, 63, 126, 128 — RETIRE_B — Scope predicate on the tracking membership CTE (also reused by the report).
- `server/src/modules/job-cards/intervention-tracking.ts` 4, 44, 62, 71, 81, 103, 105-106, 108, 110, 115, 117, 126-127, 143, 149 — RETIRE_B — dataScope query key, response field and 5-element cursor payload.
- `server/src/modules/job-cards/repository.ts` 532-533, 900, 903-904, 1156-1157, 2577, 2596, 2617-2618, 4093-4095, 4101, 4108, 5390, 5392, 5397-5398, 5403, 5405, 5408 — RETIRE_B — Row types carry data_class + demo_dataset_id; separate DEMO INSERT branch (4093-4110) omits delivery_source_sale_id; getJobDeliveryScope only exists for eligibility.
- `server/src/modules/job-cards/sale-policy.ts` 16 — RETIRE_B — Rejects a DEMO source visit.
- `server/src/modules/job-cards/sale-reader.ts` 50, 55 — RETIRE_B — SELECT j.data_class and c.data_class=BUSINESS inside the sale-create context query.
- `server/src/modules/job-cards/sale-repository.ts` 6, 14, 62, 127, 137-138, 154 — RETIRE_B — Selects data_class into sale read DTOs that only the eligibility guards consume.
- `server/src/modules/job-cards/sale-service.ts` 135, 202, 221, 300, 317 — RETIRE_B — Four SALE_REFERENCE_NOT_ELIGIBLE guards on product/customer dataClass.
- `server/src/modules/job-cards/service.ts` 538-541, 545-547, 2945, 3077, 3079, 3229, 3261-3264, 3266-3267, 3271-3272, 3303-3304, 3337, 3339, 3361, 3364-3365, 3415-3416, 3498, 8175-8176, 8179, 8181-8182 — RETIRE_B — Follow-up + JOB-009 replacement dataset inheritance, delivery product eligibility, BUSINESS-scope literals, createJobCard dataClass pass-through.
- `server/src/modules/people/repository.ts` 13, 30, 33, 149, 154, 159, 302, 312 — RETIRE_B — Selects data_class; has_active_responsibilities counts demo_datasets rows created by the user (schema dependency).
- `server/src/modules/people/service.ts` 67, 75, 84, 305-306, 337 — RETIRE_B — DEMO_USER blocker + DEMO_USER_DELETE_FORBIDDEN + dataClass in the USER_DELETED audit oldValue.
- `server/src/modules/people/types.ts` 43, 50, 58, 62 — RETIRE_B — DEMO member in the blocker union and dataClass in deletion types.
- `server/src/modules/products/handlers.ts` 9, 133, 135 — RETIRE_B — dataClass query key validation and pass-through.
- `server/src/modules/products/repository.ts` 129 — RETIRE_B — where.push(data_class=BUSINESS).
- `server/src/modules/products/types.ts` 52 — RETIRE_B — Filter type member.

### server — PRESERVE (2 files)

- `server/src/modules/job-cards/repository.ts` 5948 — PRESERVE — Comment only; no dependency.
- `server/src/modules/job-cards/types.ts` 1 — PRESERVE — Verified: the JobCard DTO carries no dataClass field, so no API DTO change is needed for job detail/list.

### server — UNRELATED (1 files)

- `server/src/modules/auth/setup.ts` 102 — UNRELATED — Dev seed product SKU DEMO-001 / "Demo İmplant Seti"; ordinary BUSINESS seed rows after slice A.

## migrations

### migrations — PRESERVE (10 files)

- `server/src/db/migrations/034_demo_data_foundation.sql` 5, 7, 20, 22, 24, 27, 34-35, 41-43, 45-46, 48-50, 52-54, 57-59, 61-62, 64-66, 68-70, 73-75, 77-78, 80-82, 84-86, 89-91, 93-94, 96-98, 100-102, 107-109, 111-112, 114-116, 118-120, 125-127, 129-130, 132-134, 136-138 — PRESERVE — Historical applied migration; slice B adds a new forward-only migration, never edits this file.
- `server/src/db/migrations/035_demo_data_purge_foundation.sql` 3, 7, 10, 45, 59, 61-62, 64, 66, 71, 73, 77-78 — PRESERVE — Historical applied migration.
- `server/src/db/migrations/038_demo_dataset_audit_types.sql` 6, 20, 39 — PRESERVE — Audit vocabulary (DEMO_DATASET / DEMO_DATASET_CREATED) is kept by DATA-001 point 3.
- `server/src/db/migrations/039_contact_deleted_audit.sql` 34 — PRESERVE — Audit vocabulary redefinition; kept.
- `server/src/db/migrations/040_demo_lifecycle_simplification.sql` 1, 3, 27-28, 34-35, 43, 46, 54, 82, 92, 99, 103, 107, 111, 115, 119, 121, 125, 135-138, 140-141, 143 — PRESERVE — Historical applied migration.
- `server/src/db/migrations/041_user_lifecycle_reconciliation.sql` 28-29 — PRESERVE — Audit vocabulary redefinition; kept.
- `server/src/db/migrations/057_sale_from_visit.sql` 18 — PRESERVE — Historical migration defines the SALE CHECK that contains data_class = BUSINESS; slice B redefines it in the NEW migration, 057 stays byte-identical.
- `server/src/db/migrations/059_crm_duplicate_read_indexes.sql` 4 — PRESERVE — Historical partial index WHERE data_class = BUSINESS; slice B must drop/recreate it in the new migration.
- `server/src/db/migrations/060_crm_duplicate_review_decisions.sql` 98, 117-118 — PRESERVE — Audit vocabulary redefinition; kept.
- `server/src/db/migrations/061_weekly_report_removal.sql` 70-71 — PRESERVE — Audit vocabulary redefinition; kept.

## web

### web — RETIRE_B (18 files)

- `web/src/DeliveryCreate.tsx` 60, 65 — RETIRE_B — Sends dataClass: BUSINESS; comment explains DEMO concealment.
- `web/src/jobs/intervention-data-scope.css` 1 — RETIRE_B — CSS imported only by InterventionDataScopeField; delete with the component.
- `web/src/jobs/intervention-filters.ts` 3-5, 8, 13-14, 16, 20-22, 56, 58, 78, 82 — RETIRE_B — Defines ALL|BUSINESS|DEMO plus the Turkish labels Tümü / Gerçek veriler / Demo.
- `web/src/jobs/intervention-history-api.ts` 4, 8, 114 — RETIRE_B — dataScope in selection and query params.
- `web/src/jobs/intervention-queue-api.ts` 4, 65, 67 — RETIRE_B — scope parameter + setInterventionDataScope.
- `web/src/jobs/intervention-tracking-api.ts` 1, 107, 109 — RETIRE_B — scope parameter + setInterventionDataScope.
- `web/src/jobs/InterventionCenterPage.tsx` 12-13, 127, 225 — RETIRE_B — readInterventionDataScope, "Kapsam: ..." badge, scope in returnKey and tab hrefs.
- `web/src/jobs/InterventionDataScopeField.tsx` 1, 4-6, 11, 14 — RETIRE_B — The data-scope select; only consumer is the report screen.
- `web/src/jobs/InterventionHistoryView.tsx` 16, 65, 69, 163 — RETIRE_B — scope prop and selection.
- `web/src/jobs/InterventionTrackingView.tsx` 12, 98 — RETIRE_B — scope prop forwarded to the tracking API.
- `web/src/jobs/sale-form.ts` 3 — RETIRE_B — Sends dataClass: BUSINESS.
- `web/src/jobs/useInterventionQueue.ts` 6, 10 — RETIRE_B — scope parameter defaulted to ALL.
- `web/src/reports/intervention-report-api.ts` 3-4, 13, 167, 199 — RETIRE_B — dataScope in selection, request params and response validation.
- `web/src/reports/InterventionOperationsReport.tsx` 4, 7, 37, 59, 83, 128-129 — RETIRE_B — Reads scope from the URL, renders the field, threads it into center links and return state.
- `web/src/services/duplicate-customers-api.ts` 80, 82 — RETIRE_B — Strictly requires scope.dataClass === BUSINESS.
- `web/src/services/people-api.ts` 18, 96 — RETIRE_B — DEMO_USER member and the allowed-blocker list.
- `web/src/services/products-api.ts` 13, 28 — RETIRE_B — Client filter field.
- `web/src/UserManagement.tsx` 113, 118 — RETIRE_B — DEMO_USER label and message.

## ops

### ops — RETIRE_B (7 files)

- `ops/scripts/deploy-production-host.sh` 771 — RETIRE_B — Parses demo_data, compares PRE/POST and passes it as the 7th migration-intent value.
- `ops/scripts/deployment-attempt.mjs` 411 — RETIRE_B — Journal schema pins demoData.
- `ops/scripts/deployment-controller.mjs` 2081, 2185, 2293, 2754 — RETIRE_B — Validates the demo_data key and maps it to journal key demoData in four places.
- `ops/scripts/deployment-db-guard.mjs` 18, 28-35 — RETIRE_B — SQL counts demo_datasets + six data_class columns; must work on both schema sides.
- `ops/scripts/migration-state.mjs` 19, 111 — RETIRE_B — Second consumer of the invariant SQL; prints demo_data=<n> for deploy-production-host.sh.
- `web/scripts/fixtures/intervention-operations-report.mjs` 27, 73 — RETIRE_B — dataScope: scope in the fixture payload.
- `web/scripts/rescue-006b-operations-acceptance.mjs` 97, 123, 398, 402, 431, 444, 458, 479, 494, 503, 538, 619, 623, 626, 632, 639, 645, 650, 658, 672, 680 — RETIRE_B — Whole DEMO-scope section (~617-682): Kapsam: Demo, dataScope=DEMO on history/tracking/queue/report, demo screenshots.

### ops — PRESERVE (10 files)

- `ops/ci/server-vitest-weights.json` 118-121 — PRESERVE — Weights for the preserved demo migration/guard tests; stale entries are harmless (3000ms fallback).
- `ops/recovery-tools/profile-reseal-e2e-fixture.mjs` 204 — PRESERVE — Conditional: fixture baseline demoData: 0.
- `ops/tests/deployment-attempt.test.mjs` 223, 275, 296 — PRESERVE — Conditional: baseline + an invalid 1.5 value case.
- `ops/tests/deployment-controller-host.test.mjs` 67, 113, 148 — PRESERVE — Conditional: journal baseline carries demoData: 0.
- `ops/tests/deployment-db-guard-host.test.mjs` 73 — PRESERVE — Conditional: only changes if the demo_data invariant key is removed.
- `ops/tests/emergency-handoff-fixture.mjs` 387 — PRESERVE — Conditional: baseline demoData: 0.
- `ops/tests/historical-recovery-fixture.mjs` 93 — PRESERVE — Conditional: fixture baseline demoData: 0.
- `ops/tests/installed-old-adoption.test.mjs` 330 — PRESERVE — Conditional: baseline demoData: 0.
- `ops/tests/r4-runtime-fixture.mjs` 87 — PRESERVE — Conditional: demoData/demo_data pair.
- `ops/tests/trusted-admission-host.mjs` 175 — PRESERVE — Conditional: baseline demoData: 0.

## tests

### tests — RETIRE_B (52 files)

- `server/tests/auth-setup-postgres.test.ts` 30-31, 59, 76, 78, 80, 82, 84, 94-98, 110, 117 — RETIRE_B — UPDATE users SET data_class / DELETE FROM demo_datasets / data_class=BUSINESS counts.
- `server/tests/auth-setup.test.ts` 78, 90 — RETIRE_B — Slice A leftover: asserts the seed request has no demoDataset property; the concept no longer exists.
- `server/tests/crm-duplicate-postgres.test.ts` 32-34 — RETIRE_B — Seeds demo_datasets + DEMO customers to prove they are excluded.
- `server/tests/crm-duplicate-recovery-postgres.test.ts` 43 — RETIRE_B — Column list includes data_class.
- `server/tests/crm-duplicate-register-perf.test.ts` 59, 64, 66, 70-71, 170, 183 — RETIRE_B — Seeds a demo dataset + DEMO customers and asserts they are excluded (line 183).
- `server/tests/crm-duplicate-register-postgres.test.ts` 51 — RETIRE_B — Column list includes data_class.
- `server/tests/crm-duplicate-review-command-postgres.test.ts` 43 — RETIRE_B — Column list includes data_class.
- `server/tests/crm-duplicate-review-heads-perf.test.ts` 225 — RETIRE_B — Column list includes data_class.
- `server/tests/crm-duplicate-review-race-postgres.test.ts` 32 — RETIRE_B — Column list includes data_class.
- `server/tests/data-management-postgres.test.ts` 44, 48, 52, 58, 70-71, 75, 78, 94-95, 99, 101, 106, 117, 123, 132 — RETIRE_B — Helpers insert data_class/demo_dataset_id and build DEMO rows to prove the BUSINESS-only counts.
- `server/tests/data-management-routes.test.ts` 96 — RETIRE_B — Asserts the summary SQL matches data_class = BUSINESS.
- `server/tests/delivery-item-service.test.ts` 13-17, 412, 428, 430, 444, 446 — RETIRE_B — DEMO dataset eligibility cases for add/patch delivery item.
- `server/tests/intervention-operations-report-postgres.test.ts` 32, 35, 37-38, 120, 130-132, 135, 166, 210, 229, 272, 296, 304, 382, 411-412, 414-415, 419 — RETIRE_B — DEMO datasets and BUSINESS/DEMO scope assertions across queue, tracking, history and report.
- `server/tests/intervention-tracking.test.ts` 13, 16 — RETIRE_B — Mocked read input/result carry dataScope: ALL.
- `server/tests/job-acceptance-postgres.test.ts` 180-181, 184 — RETIRE_B — Exact appliedVersions array must gain the new slice B migration.
- `server/tests/job-card-follow-up-postgres.test.ts` 47-48, 60-61, 147, 150, 152, 155-156, 160-161, 167-169, 175-176, 199-200, 207, 229-230, 266-267, 703, 726, 732-733, 747, 749, 752, 765, 771-772 — RETIRE_B — createDemoFixture helper, dataClass/demoDatasetId in createSource, tests at 703/726/765 (DEMO concealment, own-dataset, foreign dataset).
- `server/tests/job-card-lifecycle-service.test.ts` 149, 579 — RETIRE_B — Two getJobDeliveryScope mocks.
- `server/tests/job-card-notes.test.ts` 59, 590-591 — RETIRE_B — getJobDeliveryScope mock returns BUSINESS scope.
- `server/tests/job-card-service.test.ts` 146 — RETIRE_B — getJobDeliveryScope mock.
- `server/tests/migration-catalog.test.ts` 280-281, 284 — RETIRE_B — Hard-coded count 78, head 078 and the BEHIND pending list must be updated.
- `server/tests/normal-scheduling-service.test.ts` 68 — RETIRE_B — getJobDeliveryScope mock.
- `server/tests/people-repository.test.ts` 218, 222, 226, 241, 244, 248 — RETIRE_B — Mock row carries data_class; line 248 asserts the facts query mentions demo_datasets.
- `server/tests/people-service.test.ts` 8, 52, 96, 103, 304, 329, 331 — RETIRE_B — deletionDataClasses map, DEMO_USER_DELETE_FORBIDDEN case, dataClass in USER_DELETED oldValue expectation.
- `server/tests/product-delivery-create-postgres.test.ts` 283-284, 286, 291-292 — RETIRE_B — Inserts demo_datasets + DEMO product at 286-291.
- `server/tests/product-delivery-create-service.test.ts` 15-18, 268 — RETIRE_B — DEMO product in the fixture list used for eligibility.
- `server/tests/production-deploy-automation.test.ts` 635, 639, 646, 921-922 — RETIRE_B — Lines 921-922 assert the deployment guard SQL still counts demo_datasets and lists demo_data.
- `server/tests/sale-002-s1-migration-071-postgres.test.ts` 141 — RETIRE_B — Column list includes data_class.
- `server/tests/sale-002-s1-standalone-create-postgres.test.ts` 107, 118, 303-304, 309-311 — RETIRE_B — Inserts demo_datasets + DEMO product, asserts data_class in row reads.
- `server/tests/sale-002-s2-migration-072-postgres.test.ts` 89, 169 — RETIRE_B — Column lists include data_class.
- `server/tests/sale-002-s3-approval-delivery-postgres.test.ts` 126, 132, 542 — RETIRE_B — SELECT/expect data_class = BUSINESS.
- `server/tests/sale-002-s3-independent-postgres.test.ts` 155, 167, 303, 305, 307, 314, 396, 834, 837, 842 — RETIRE_B — SELECT data_class in assertions, extraProduct(demoDatasetId), DEMO product rejection case at 837.
- `server/tests/sale-origin-policy-postgres.test.ts` 5, 7, 10 — RETIRE_B — Creates a demo dataset and flips rows to DEMO.
- `server/tests/sale-product-filter.test.ts` 12-13, 21, 27-28 — RETIRE_B — Entire file tests the dataClass product filter (including 400 for other values).
- `server/tests/sale-standalone-policy.test.ts` 18, 37, 40 — RETIRE_B — DEMO source rejected case.
- `server/tests/sale-standalone-postgres.test.ts` 44, 118-119, 134, 136, 143, 162, 168 — RETIRE_B — Flips products/customers to DEMO to assert SALE_REFERENCE_NOT_ELIGIBLE.
- `server/tests/sales-meeting-schema.test.ts` 248-249, 252 — RETIRE_B — Exact appliedVersions array must gain the new slice B migration.
- `server/tests/sd2-startup-readiness-guard.test.ts` 136, 150-151, 154 — RETIRE_B — Exact pending version array must gain the new slice B migration.
- `server/tests/staff-legacy-recurrence-guards-postgres.test.ts` 56 — RETIRE_B — Column list includes data_class.
- `server/tests/staff-offboarding-migration.test.ts` 97, 100, 116, 118, 120 — RETIRE_B — Exact appliedVersions array must gain the new slice B migration.
- `server/tests/user-lifecycle-postgres.test.ts` 71, 75, 80 — RETIRE_B — Inserts data_class column (option type BUSINESS|DEMO).
- `web/tests/delivery-create-screen.test.tsx` 154, 346 — RETIRE_B — Expects dataClass: BUSINESS in the products request.
- `web/tests/duplicate-candidates.test.tsx` 14 — RETIRE_B — scope.dataClass in the response fixture.
- `web/tests/duplicate-customers.test.tsx` 12 — RETIRE_B — scope.dataClass in the response fixture.
- `web/tests/duplicate-navigation.test.tsx` 102 — RETIRE_B — scope.dataClass in the response fixture.
- `web/tests/duplicate-refresh.test.tsx` 12 — RETIRE_B — scope.dataClass in the response fixture.
- `web/tests/duplicate-review-browser-regression.mjs` 21 — RETIRE_B — scope.dataClass in the mocked response.
- `web/tests/duplicate-review-decision-browser.mjs` 62 — RETIRE_B — scope.dataClass in the mocked response.
- `web/tests/follow-up-create.test.tsx` 682, 685 — RETIRE_B — Expects dataClass: BUSINESS.
- `web/tests/intervention-operations-report.test.tsx` 20, 40, 74-75, 134-135, 146, 149 — RETIRE_B — selection/URL/request assertions carry dataScope.
- `web/tests/sale-approval-delivery-dialog.test.tsx` 482 — RETIRE_B — Expects dataClass=BUSINESS in the URL.
- `web/tests/sale-create-standalone.test.tsx` 147 — RETIRE_B — Expects dataClass: BUSINESS.
- `web/tests/sale-create.test.tsx` 65 — RETIRE_B — Expects dataClass: BUSINESS.

### tests — PRESERVE (40 files)

- `server/tests/auth-routes.test.ts` 103-104 — PRESERVE — Slice A regression guard.
- `server/tests/capabilities.test.ts` 44-46 — PRESERVE — Slice A regression guard.
- `server/tests/config.test.ts` 837-838 — PRESERVE — Slice A regression guard.
- `server/tests/crm-duplicate-review-migration.test.ts` 212, 215 — PRESERVE — Asserts DEMO_DATASET subject type and DEMO_DATASET_PURGED event survive.
- `server/tests/demo-data-lifecycle-migration.test.ts` 12, 97, 100, 107-108, 118, 204, 212-213, 220-221, 245-246, 248-251, 267, 278, 316-317, 323, 329, 340, 343, 346, 353, 371, 376, 382, 395, 409, 416, 425 — PRESERVE — Applies migrations only through 040 in an isolated schema; still valid after slice B.
- `server/tests/demo-data-migration.test.ts` 6, 16-21, 32-37 — PRESERVE — Reads 034 SQL text only.
- `server/tests/demo-data-purge-migration.test.ts` 6, 9, 17, 28 — PRESERVE — Reads 035 SQL text only.
- `server/tests/demo-database-guard.test.ts` 6, 9, 13-17, 24-25, 79 — PRESERVE — Isolation guard (protects servora_med), unrelated to demo data semantics.
- `server/tests/foundation-1-direct-writers-postgres.test.ts` 10 — PRESERVE — Applies a historical migration subset; imports the destructive-test-database guard.
- `server/tests/job-action-location-postgres.test.ts` 43-44 — PRESERVE — Applies a historical migration subset.
- `server/tests/job-card-request-identity-postgres.test.ts` 32 — PRESERVE — Applies a historical migration subset.
- `server/tests/job-card-workspace-follow-up-postgres.test.ts` 37-38 — PRESERVE — Applies a historical migration subset.
- `server/tests/job-card-workspace-postgres.test.ts` 51-52 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-authorization-runtime.test.ts` 36-37 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-context-runtime.test.ts` 36-37 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-cursor-precision.test.ts` 40-41 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-m4-multiparticipant-create.test.ts` 40-41 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-m5-job-detail-lookup.test.ts` 40-41 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-m7-concurrency-race.test.ts` 36-37 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-m9-job-assignee-sync.test.ts` 44-45, 48 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-org-wide-manager-rbac.test.ts` 36-37 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-request-identity.test.ts` 37-38 — PRESERVE — Applies a historical migration subset.
- `server/tests/messaging-sender-attribution.test.ts` 38-39 — PRESERVE — Applies a historical migration subset.
- `server/tests/migrate-runner.test.ts` 96-97, 100 — PRESERVE — Fixture migration set includes 034/035/038.
- `server/tests/notification-delivery-projection.test.ts` 42-43 — PRESERVE — Applies a historical migration subset.
- `server/tests/overview-r2-postgres.test.ts` 39-40 — PRESERVE — Applies a historical migration subset.
- `server/tests/production-recovery.test.ts` 524, 574 — PRESERVE — Fixture applies through 038 and asserts that head.
- `server/tests/r3-interval-start-invariant-postgres.test.ts` 49-50 — PRESERVE — Applies a historical migration subset.
- `server/tests/realtime-job-card-integration.test.ts` 48-49 — PRESERVE — Applies a historical migration subset.
- `server/tests/reports-postgres.test.ts` 53-54 — PRESERVE — Applies a historical migration subset.
- `server/tests/reports-r2a-aggregation.test.ts` 46-47 — PRESERVE — Applies a historical migration subset.
- `server/tests/reports-r2c-customer-aggregation.test.ts` 46-47 — PRESERVE — Applies a historical migration subset.
- `server/tests/reports-sales-follow-up-postgres.test.ts` 46-47 — PRESERVE — Applies a historical migration subset.
- `server/tests/sales-meeting-postgres.test.ts` 40-41 — PRESERVE — Applies a historical migration subset.
- `server/tests/support/demo-destructive-guard.ts` 25, 30 — PRESERVE — Isolation guard shared with foundation-1-direct-writers.
- `server/tests/web-push-dispatch-postgres.test.ts` 42-43 — PRESERVE — Applies a historical migration subset.
- `server/tests/web-push-integrated-normal-path.test.ts` 55-56 — PRESERVE — Applies a historical migration subset.
- `web/tests/data-management-page.test.tsx` 15 — PRESERVE — Slice A regression guard: no "Demo verileri" card.
- `web/tests/router.test.tsx` 14 — PRESERVE — Slice A regression guard: /settings/data-management/demo-data falls through.
- `web/tests/settings-pages.test.tsx` 22 — PRESERVE — Slice A regression guard: the demo settings link is gone.

## docs

### docs — CURRENT_DOC (16 files)

- `DECISIONS.md` 4503, 4510, 4514, 4526, 4529-4530, 4533, 4537-4538, 4542-4544, 4547-4549, 4553 — CURRENT_DOC — DATA-001 record (owns slice B scope).
- `docs/features/assignment-acceptance-sla.md` 858, 1210 — CURRENT_DOC — Two lines state the demo purge must cover the new tables — stale after slice B.
- `docs/features/crm-duplicate-review/CRM_SLICE4A_API_CONTRACT.md` 50, 64 — CURRENT_DOC — Documents scope:{dataClass:BUSINESS,...}.
- `docs/features/crm-duplicate-review/CRM_SLICE4A_DATA_MODEL.md` 38, 44, 150, 210, 217, 224, 236, 363 — CURRENT_DOC — Owns the BUSINESS scan predicates and index definition.
- `docs/features/crm-duplicate-review/CRM_SLICE4A_TEST_MATRIX.md` 21, 69, 186 — CURRENT_DOC — Test matrix rows A10 / SEC-03 / PERF-04 assert the BUSINESS-only scan and DEMO exclusion.
- `docs/features/crm-duplicate-review/README.md` 43, 64 — CURRENT_DOC — Says a customer "converted to DEMO" is an unavailable source.
- `docs/features/intervention-center.md` 27 — CURRENT_DOC — dataScope on active/history/tracking.
- `docs/features/intervention-history.md` 71, 81 — CURRENT_DOC — dataScope in query and response.
- `docs/features/intervention-operations-report.md` 55 — CURRENT_DOC — Describes Gerçek veriler (BUSINESS) / Demo (DEMO) and cross-scope links.
- `docs/features/visit-to-sale/sale-002-contract.md` 263-264, 576-577, 736, 1000 — CURRENT_DOC — Describes the DEMO insert branch and the 057 BUSINESS-only sale rule.
- `docs/features/visit-to-sale/visit-to-sale-data-lifecycle.md` 195 — CURRENT_DOC — Turkish text about demo purge order and the BUSINESS-only sale reference rule; no exact token.
- `docs/features/visit-to-sale/write-ui-integration.md` 156, 158 — CURRENT_DOC — Documents GET /api/products?dataClass=BUSINESS.
- `docs/operations/production-deployment.md` 706 — CURRENT_DOC — Documents that demo-data counts are compared before/after migration.
- `PRODUCT_REQUIREMENTS.md` 56 — CURRENT_DOC — Slice A already rewrote the line; slice B must drop the "until the schema slice lands" caveat.
- `README.md` 112 — CURRENT_DOC — Still advertises the disposable demo lifecycle that slice A retired; README must be corrected.
- `SERVORA_MED_API_DRAFT.md` 110, 273, 507-508, 1336, 1865, 1869, 1898, 1907, 1916, 1918, 1936, 1943, 1948 — CURRENT_DOC — Owns the HTTP contract slice B must amend.

### docs — PRESERVE (2 files)

- `docs/features/crm-duplicate-review/CRM_SLICE4A_DATA_MODEL.md` 174, 189-190 — PRESERVE — Audit subject/event vocabulary kept by DATA-001 point 3.
- `docs/operations/production-deployment.md` 828 — PRESERVE — Still true after slice B (no demo importer/seed in the deploy path).

### docs — HISTORICAL_DOC (42 files)

- `DECISIONS.md` 1223-1224, 1273, 3304, 3666-3667, 4305, 4413 — HISTORICAL_DOC — Dated decision text; superseded by DATA-001, kept as history.
- `docs/architecture/demo-dataset-creation-d1.md` 5, 10, 35, 49, 92, 98, 121, 131, 137-138, 142 — HISTORICAL_DOC — Dated design; DATA-001 keeps it as superseded history.
- `docs/backlog/2026-11-25-core-modules-architecture-research.md` 162 — HISTORICAL_DOC — Dated research.
- `docs/backlog/2026-11-26-messaging-module-registry/01-prior-decisions.md` 189 — HISTORICAL_DOC — Backlog research; references the removed demo-data module.
- `docs/backlog/2026-11-26-messaging-module-registry/02-runtime-gates.md` 149, 179, 191, 193-195, 385 — HISTORICAL_DOC — Mentions the removed demoDatasetCreation capability.
- `docs/backlog/2026-11-26-messaging-module-registry/03-disable-semantics.md` 43, 185, 449, 454-455, 459, 526, 684 — HISTORICAL_DOC — Demo purge analysis of the removed module.
- `docs/backlog/2026-11-26-messaging-module-registry/04-access-and-read-port.md` 16, 228 — HISTORICAL_DOC — Demo-data reverse dependency table.
- `docs/backlog/2026-11-26-messaging-module-registry/05-slice-contract-draft.md` 43, 303 — HISTORICAL_DOC — Draft slice contract referencing demo-data.
- `docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md` 9, 236, 238-239, 242, 244, 261, 270, 296, 300 — HISTORICAL_DOC — Dated design note referencing the removed demo analyzer.
- `docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-veri-ve-okuma.md` 113, 115, 123 — HISTORICAL_DOC — Dated design note.
- `docs/backlog/2026-12-01-flow-001a-eng-a/ENG-B.1-dongu-ve-karar.md` 11, 40, 98 — HISTORICAL_DOC — Backlog proposal (visit_cycles) referencing BUSINESS/DEMO and demo purge.
- `docs/backlog/2026-12-01-flow-001a-eng-a/FLOW-001A-ENG-A.md` 153, 187 — HISTORICAL_DOC — Backlog programme doc.
- `docs/backlog/2026-12-01-rescue-005c/01a-producer-evidence-raw.md` 70, 72, 320, 326 — HISTORICAL_DOC — Raw producer evidence; mentions demo-data module paths.
- `docs/backlog/2026-12-01-rescue-005c/01b-independent-critic-raw.md` 12, 93, 103, 105 — HISTORICAL_DOC — Raw critic notes.
- `docs/backlog/2026-12-01-rescue-005c/03b-design-critic-raw.md` 110 — HISTORICAL_DOC — Raw design critique mentioning Business/DEMO scope.
- `docs/backlog/2026-12-02-rescue-006/job-018-draft.md` 26 — HISTORICAL_DOC — Draft that introduced ALL/BUSINESS/DEMO; superseded by the accepted contract.
- `docs/backlog/2026-12-03-ui-standard-001.md` 66 — HISTORICAL_DOC — Dated record; explicitly says demo architecture retirement is separate.
- `docs/evidence/documentation-reconciliation-20261017/inventory.json` 5280, 6465, 6485 — HISTORICAL_DOC — Dated evidence.
- `docs/evidence/job-create-implementation-20261105/web-build-node22.log` 78 — HISTORICAL_DOC — Dated evidence log; lists the old DemoDataPage chunk.
- `docs/evidence/msg003-messaging-module/restore-drill.md` 68 — HISTORICAL_DOC — Capability snapshot mentions demoDatasetCreation (removed by slice A).
- `docs/evidence/msg003-messaging-module/restore-results.json` 217, 483 — HISTORICAL_DOC — Capability snapshot mentions demoDatasetCreation.
- `docs/evidence/pr412-independent-review-20261106/bundle.log` 25 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/pr412-independent-review-20261106/web-build.log` 78 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/r2b-demo-data/README.md` 9, 28 — HISTORICAL_DOC — Evidence record.
- `docs/evidence/r2b-demo-data/runtime-results.json` 99, 101 — HISTORICAL_DOC — Dated runtime evidence.
- `docs/evidence/rescue-004c/logs/build.log` 100 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004c/logs/bundle-check.log` 29 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004d-review/logs/web-build.log` 96 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004d/logs/bundle-check.log` 29 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004d/logs/web-build.log` 100 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004d2-p3/logs/web-build.log` 100 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-004d2/logs/web-build.log` 101 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/rescue-006b-followup/README.md` 53, 55 — HISTORICAL_DOC — Dated acceptance evidence.
- `docs/evidence/rescue-006b/README.md` 34-35 — HISTORICAL_DOC — Dated acceptance evidence for the DEMO scope selector.
- `docs/evidence/staff-report-p1-20261106/red.log` 112, 115, 124, 292, 295, 304, 472, 475, 484, 652, 655, 664, 832, 835, 844 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/staff-report-p1-20261106/revision-v2/ci-contract-red.log` 112, 115, 124 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/visual-improvements-implementation-20261105/build.log` 78 — HISTORICAL_DOC — Dated evidence log.
- `docs/evidence/visual-improvements-implementation-20261105/bundle.log` 25 — HISTORICAL_DOC — Dated evidence log.
- `docs/features/visit-to-sale/product-selection-surface-inventory.md` 54 — HISTORICAL_DOC — Dated 2026-10-14 inventory; references the removed DemoDataPage.
- `docs/features/visit-to-sale/visit-to-sale-design.md` 67 — HISTORICAL_DOC — Design record; its demo-sale/purge paragraph is superseded by DATA-001.
- `docs/features/visit-to-sale/visit-to-sale-implementation-plan.md` 73, 234 — HISTORICAL_DOC — Plan record; the DEMO sale generator/purge row is superseded.
- `test-results/ux-shell-design-decisions-2026-09-21.md` 234, 290 — HISTORICAL_DOC — Dated record.

### docs — UNRELATED (3 files)

- `docs/superpowers/plans/2026-07-12-customers-contacts.md` 627 — UNRELATED — Historical plan; the token is the dev seed product SKU.
- `docs/superpowers/plans/2026-07-13-product-catalog.md` 685, 738 — UNRELATED — Historical plan; the token is the dev seed product SKU.
- `README.md` 286 — UNRELATED — Dev seed product SKU; explicitly excluded.

## DB objects

Objects that reference `data_class`, `demo_dataset_id`, `demo_datasets` or `demo_dataset_purge_operations`.
"Owner" is the migration that defines the object today; slice B must not edit it and must drop/redefine in the new migration.

| object | kind | table | defined in | redefined in | slice B action |
| --- | --- | --- | --- | --- | --- |
| `demo_datasets` | table | — | 034 | 035 (adds column), 040 (constraints) | DROP TABLE |
| `demo_datasets_organization_id_id_unique` | unique | demo_datasets | 034 | — | dropped with table |
| `demo_datasets_key_unique` | unique | demo_datasets | 034 | — | dropped with table |
| `demo_datasets_created_by_fk` | FK → users | demo_datasets | 034 | — | dropped with table |
| `demo_datasets_status_check` | check | demo_datasets | 034 | dropped by 040 | dropped with table |
| `demo_datasets_status_time_check` | check | demo_datasets | 034 | dropped by 040 | dropped with table |
| `demo_datasets_creator_attribution_check` | check | demo_datasets | 035 | dropped by 040 | dropped with table |
| `demo_datasets_active_status_check` | check | demo_datasets | 040 | — | dropped with table |
| `demo_datasets_active_creator_attribution_check` | check | demo_datasets | 040 | — | dropped with table |
| `demo_datasets_organization_status_idx` | index | demo_datasets | 034 | — | dropped with table |
| `demo_dataset_purge_operations` | table | — | 035 | 040 (drops FK) | DROP TABLE |
| `demo_dataset_purge_operations_dataset_fk` | FK → demo_datasets | demo_dataset_purge_operations | 035 | dropped by 040 | dropped with table |
| `demo_dataset_purge_operations_client_action_unique` | unique | demo_dataset_purge_operations | 035 | — | dropped with table |
| `demo_dataset_purge_operations_status_check` | check | demo_dataset_purge_operations | 035 | — | dropped with table |
| `demo_dataset_purge_operations_completion_check` | check | demo_dataset_purge_operations | 035 | — | dropped with table |
| `demo_dataset_purge_operations_key_check` | check | demo_dataset_purge_operations | 035 | — | dropped with table |
| `demo_dataset_purge_operations_version_check` | check | demo_dataset_purge_operations | 035 | — | dropped with table |
| `demo_dataset_purge_operations_dataset_idx` | index | demo_dataset_purge_operations | 035 | — | dropped with table |
| `users.data_class` | column | users | 034 | — | DROP COLUMN |
| `users.demo_dataset_id` | column | users | 034 | — | DROP COLUMN |
| `users_data_class_check` | check | users | 034 | — | DROP CONSTRAINT |
| `users_demo_dataset_fk` | FK → demo_datasets | users | 034 | — | DROP CONSTRAINT |
| `users_demo_dataset_idx` | partial index (WHERE data_class='DEMO') | users | 034 | — | DROP INDEX |
| `customers.data_class` | column | customers | 034 | — | DROP COLUMN |
| `customers.demo_dataset_id` | column | customers | 034 | — | DROP COLUMN |
| `customers_data_class_check` | check | customers | 034 | — | DROP CONSTRAINT |
| `customers_demo_dataset_fk` | FK → demo_datasets | customers | 034 | — | DROP CONSTRAINT |
| `customers_demo_dataset_idx` | partial index | customers | 034 | — | DROP INDEX |
| `products.data_class` | column | products | 034 | — | DROP COLUMN |
| `products.demo_dataset_id` | column | products | 034 | — | DROP COLUMN |
| `products_data_class_check` | check | products | 034 | — | DROP CONSTRAINT |
| `products_demo_dataset_fk` | FK → demo_datasets | products | 034 | — | DROP CONSTRAINT |
| `products_demo_dataset_idx` | partial index | products | 034 | — | DROP INDEX |
| `job_cards.data_class` | column | job_cards | 034 | — | DROP COLUMN |
| `job_cards.demo_dataset_id` | column | job_cards | 034 | — | DROP COLUMN |
| `job_cards_data_class_check` | check | job_cards | 034 | — | DROP CONSTRAINT |
| `job_cards_demo_dataset_fk` | FK → demo_datasets | job_cards | 034 | — | DROP CONSTRAINT |
| `job_cards_demo_dataset_idx` | partial index | job_cards | 034 | — | DROP INDEX |
| `conversations.data_class` | column | conversations | 034 | — | DROP COLUMN |
| `conversations.demo_dataset_id` | column | conversations | 034 | — | DROP COLUMN |
| `conversations_data_class_check` | check | conversations | 034 | — | DROP CONSTRAINT |
| `conversations_demo_dataset_fk` | FK → demo_datasets | conversations | 034 | — | DROP CONSTRAINT |
| `conversations_demo_dataset_idx` | partial index | conversations | 034 | — | DROP INDEX |
| `calendar_events.data_class` | column | calendar_events | 034 | — | DROP COLUMN |
| `calendar_events.demo_dataset_id` | column | calendar_events | 034 | — | DROP COLUMN |
| `calendar_events_data_class_check` | check | calendar_events | 034 | — | DROP CONSTRAINT |
| `calendar_events_demo_dataset_fk` | FK → demo_datasets | calendar_events | 034 | — | DROP CONSTRAINT |
| `calendar_events_demo_dataset_idx` | partial index | calendar_events | 034 | — | DROP INDEX |
| `job_cards_sale_fields_check` | check (contains `data_class = 'BUSINESS'`) | job_cards | 057 | — | DROP + re-ADD without the classification predicate |
| `customers_duplicate_source_idx` | partial index (WHERE data_class='BUSINESS') | customers | 059 | — | DROP + re-ADD without the predicate |
| `audit_events_subject_type_check` | check (DEMO_DATASET) | audit_events | 038 | 060 | KEEP |
| `audit_events_event_type_check` | check (DEMO_DATASET_CREATED/PURGED) | audit_events | 038 | 039, 040, 041, 060, 061 | KEEP |

No view, function, trigger or materialized view references these objects (no `CREATE VIEW|FUNCTION|TRIGGER` in any migration).

## Cross-cutting: new migration head pins

Slice B adds one forward-only migration. These files pin the current catalog head (`078_sale_delivery_attempt_foundation`) or an exact applied/pending version list and must gain the new version even though they contain no demo token (except the five marked in the tests section above):

- `ops/examples/servora-med-staging.env.example`
- `ops/examples/servora-med.env.example`
- `server/tests/backup-domain-postgres.test.ts`
- `server/tests/backup-engine-postgres.test.ts`
- `server/tests/backup-restore-postgres.test.ts`
- `server/tests/crm-duplicate-review-migration.test.ts`
- `server/tests/foundation-1-migration-backfill-postgres.test.ts`
- `server/tests/installation-module-registry-r0-postgres.test.ts`
- `server/tests/job-acceptance-postgres.test.ts`
- `server/tests/job-card-accountability-facts-postgres.test.ts`
- `server/tests/job-card-early-start-authorization-postgres.test.ts`
- `server/tests/job-card-lifecycle-intents-postgres.test.ts`
- `server/tests/job-card-overdue-extension-readers-postgres.test.ts`
- `server/tests/job-card-overdue-incidents-postgres.test.ts`
- `server/tests/job-card-request-identity-postgres.test.ts`
- `server/tests/job-card-revision-correction-deadline-postgres.test.ts`
- `server/tests/job-card-workspace-postgres.test.ts`
- `server/tests/lateness-alerts-migration-postgres.test.ts`
- `server/tests/migrate-runner.test.ts`
- `server/tests/migration-catalog.test.ts`
- `server/tests/migration-reader-order-postgres.test.ts`
- `server/tests/notification-state-realtime-check-postgres.test.ts`
- `server/tests/r3-interval-start-invariant-postgres.test.ts`
- `server/tests/rescue-002-assignment-suggestion-postgres.test.ts`
- `server/tests/rescue-003b-neutral-acknowledgement-postgres.test.ts`
- `server/tests/sale-002-s1-migration-071-postgres.test.ts`
- `server/tests/sale-002-s2-migration-072-postgres.test.ts`
- `server/tests/sale-003-1a-migration-078-postgres.test.ts`
- `server/tests/sale-integer-migration-postgres.test.ts`
- `server/tests/sale-schema-postgres.test.ts`
- `server/tests/sale-standalone-migration-071-postgres.test.ts`
- `server/tests/sales-meeting-postgres.test.ts`
- `server/tests/sales-meeting-schema.test.ts`
- `server/tests/schema-check.test.ts`
- `server/tests/sd2-startup-readiness-guard.test.ts`
- `server/tests/staff-offboarding-migration.test.ts`
- `server/tests/user-lifecycle-postgres.test.ts`
- `server/tests/weekly-report-workweek-postgres.test.ts`

Also: `ops/examples/servora-med.env.example` and `ops/examples/servora-med-staging.env.example` pin `HEALTH_SCHEMA_VERSION=078_...`.

## UNRESOLVED

Token hits with no classification: **none** — every hit file and every override has a class.

Open questions the inventory could not settle (they need an implementation decision, not more search):

1. **Deployment invariant key set.** DATA-001 says the probes "stop counting demo rows in a way that works on both schema sides", but does not say whether the `demo_data` key survives. Two shapes are possible: (a) keep the key and make the SQL schema-tolerant (`to_regclass`/`to_regattribute` guards, value 0 after the drop) — then the 10 ops fixtures and the host journal stay valid; (b) drop the key — then `deployment-controller.mjs`, `deployment-attempt.mjs`, `deploy-production-host.sh`, `migration-state.mjs` and 8 ops fixtures must change together. The inventory marks those files PRESERVE + "conditional" because option (a) needs no edit.
2. **Stale `dataScope` rejection semantics.** DATA-001 requires rejecting, not reinterpreting, a stale request or cursor. The current code rejects an unknown value with `400 VALIDATION_ERROR` (parseInterventionDataScope) and an expired cursor with `409 CURSOR_RESTART_REQUIRED`. Whether `dataScope=BUSINESS` after slice B should be 400 (unknown key/value) or 409 is not specified.
3. **Cursor versioning.** The queue/tracking/history cursors validate an exact array length (6/5/13). Removing `dataScope` changes the length, so old cursors fail validation anyway; whether to also bump `CURSOR_VERSION` to 2 is a style choice, not something the documents decide.
4. **CRM duplicate response contract.** Removing `scope.dataClass` changes a public response body that the web parser enforces strictly (`web/src/services/duplicate-customers-api.ts:80`). The API draft does not version this response, so the server and web changes must ship in the same release; no compatibility path exists.
5. **`DROP COLUMN` mechanics.** PostgreSQL drops the dependent CHECK/FK/index with the column, but the migration must still drop `job_cards_sale_fields_check` and `customers_duplicate_source_idx` explicitly (they are re-added without the predicate). Whether to name the implicit drops explicitly is a migration-style decision.
6. **Dev seed naming.** `DEMO-001` / `Demo İmplant Seti` in the development seed are ordinary BUSINESS rows after slice A. They are UNRELATED to slice B, but the name will keep confusing greps; renaming is a product/seed decision outside this slice.

## Catalog verification (PostgreSQL 17.11, head 078)

Read-only `pg_catalog` / `information_schema` queries on the disposable local test database at
head 078 (no data, no mutation). Results agree with the source-derived table above:

- Columns `data_class` (`NOT NULL DEFAULT 'BUSINESS'`) and `demo_dataset_id` (nullable) on exactly six
  tables: `users`, `customers`, `products`, `job_cards`, `conversations`, `calendar_events`.
- Per root: `<table>_data_class_check` (CHECK), `<table>_demo_dataset_fk` (FK → `demo_datasets`,
  `ON DELETE RESTRICT`), `<table>_demo_dataset_idx` (partial index). No other incoming FK to
  `demo_datasets` or `demo_dataset_purge_operations`.
- Non-demo-named objects that embed the class: `customers_duplicate_source_idx`
  (`WHERE data_class = 'BUSINESS'`, migration 059) and `job_cards_sale_fields_check`
  (`data_class = 'BUSINESS'` among the SALE predicates, migration 057/071).
- `demo_datasets` and `demo_dataset_purge_operations` with their own PK/unique/check/FK/index set.
- `audit_events_event_type_check` and `audit_events_subject_type_check` contain the `DEMO_DATASET*`
  vocabulary: **PRESERVE** (historical audit rows).
- No view, materialized view, function, procedure, trigger, rule or row-level policy references
  `data_class` or `demo_dataset*`.

Queries:

```sql
select table_name, column_name, column_default, is_nullable from information_schema.columns
 where table_schema='public' and column_name in ('data_class','demo_dataset_id');
select conrelid::regclass, conname, contype from pg_constraint c join pg_namespace n on n.oid=c.connamespace
 where n.nspname='public' and (pg_get_constraintdef(c.oid) ~* 'data_class|demo_dataset' or conname ~* 'demo');
select tablename, indexname, indexdef from pg_indexes where schemaname='public' and indexdef ~* 'data_class|demo_dataset';
select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('v','m') and pg_get_viewdef(c.oid) ~* 'data_class|demo_dataset';
select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.prokind in ('f','p') and pg_get_functiondef(p.oid) ~* 'data_class|demo_dataset';
select conrelid::regclass, conname, confdeltype from pg_constraint
 where contype='f' and confrelid::regclass::text in ('demo_datasets','demo_dataset_purge_operations');
select tablename, policyname from pg_policies where qual ~* 'data_class|demo' or with_check ~* 'data_class|demo';
select tablename, rulename from pg_rules where schemaname='public' and definition ~* 'data_class|demo_dataset';
```

## Source scan commands

```
# DEMO-RETIRE slice B — read-only inventory: rg command log
#
# Working directory for every command (read-only snapshot, commit cdc4c9e + slice A):
#   SNAP=<snapshot>
#   EVIDENCE=<path>
# All output was redirected under $EVIDENCE. Nothing was written inside $SNAP.
# Every search excludes node_modules.

# ---------------------------------------------------------------- 1. per-token sweep
# One dump per token; these files are preserved verbatim in raw/.
rg -n -S --glob '!node_modules' -e 'data_class'          . > "$EVIDENCE/raw/data_class.txt"
rg -n -S --glob '!node_modules' -e 'dataClass'           . > "$EVIDENCE/raw/dataClass.txt"
rg -n -S --glob '!node_modules' -e 'demo_dataset'        . > "$EVIDENCE/raw/demo_dataset.txt"
rg -n -S --glob '!node_modules' -e 'demoDataset'         . > "$EVIDENCE/raw/demoDataset.txt"
rg -n -S --glob '!node_modules' -e 'DEMO_USER'           . > "$EVIDENCE/raw/DEMO_USER.txt"
rg -n -S --glob '!node_modules' -e 'demo_data'           . > "$EVIDENCE/raw/demo_data.txt"
rg -n -S --glob '!node_modules' -e 'demoData'            . > "$EVIDENCE/raw/demoData.txt"
rg -n -S --glob '!node_modules' -e 'dataScope'           . > "$EVIDENCE/raw/dataScope.txt"
rg -n -S --glob '!node_modules' -e 'data_scope'          . > "$EVIDENCE/raw/data_scope.txt"
rg -n -S --glob '!node_modules' -e 'INTERVENTION_DATA_SCOPES' . > "$EVIDENCE/raw/INTERVENTION_DATA_SCOPES.txt"
rg -n -S --glob '!node_modules' -e 'demo-data'           . > "$EVIDENCE/raw/demo-data.txt"
rg -n -S --glob '!node_modules' -e 'demo-destructive'    . > "$EVIDENCE/raw/demo-destructive.txt"
rg -n -S --glob '!node_modules' -e 'demo-database'       . > "$EVIDENCE/raw/demo-database.txt"
rg -n -S --glob '!node_modules' -e 'settingsDemoData'    . > "$EVIDENCE/raw/settingsDemoData.txt"

# ---------------------------------------------------------------- 2. combined sweep
# Covers the remaining spellings in one pass (output truncated by the harness and
# re-checked per file with targeted sed/rg reads):
rg -n -S --glob '!node_modules' -e 'data_class|dataClass|DataClass|demo_dataset|demoDataset|DemoDataset|DEMO_DATASET|DEMO_USER|demo_data|demoData|DemoData|dataScope|data_scope|DataScope|INTERVENTION_DATA_SCOPES|settingsDemoData|demo-data|demo-destructive|demo-database' .

# 3. DEMO literal and bare word (PRODUCT_DEMO excluded at classification time):
rg -n -S --glob '!node_modules' -e "'DEMO'|\"DEMO\"|\bDEMO\b" .

# 4. BUSINESS used as a data class:
rg -n -S --glob '!node_modules' -e 'BUSINESS' .

# 5. Turkish data-scope UI labels:
rg -n -S --glob '!node_modules' -e 'Demo veri|demo veri|Gerçek veriler|Tümü' .

# 6. Purge vocabulary (demo context only):
rg -n -S -i --glob '!node_modules' -e 'purge|PURGE_' .

# ---------------------------------------------------------------- 7. migration head pins
rg -l '078_sale_delivery_attempt_foundation' server/tests ops | sort > "$EVIDENCE/raw/head-pin-files.txt"
rg -n 'HEALTH_SCHEMA_VERSION' ops/examples

# ---------------------------------------------------------------- 8. DB object structure
# Confirm no view/function/trigger is involved:
rg -n 'CREATE (OR REPLACE )?(VIEW|FUNCTION|TRIGGER|MATERIALIZED VIEW)' server/src/db/migrations
# All SQL references:
rg -n 'data_class|demo_dataset|demo_data|demoDataset' server/src/db/migrations
# Object definitions/redefinitions in the owning migrations:
rg -n 'ADD CONSTRAINT|CREATE (UNIQUE )?INDEX|DROP CONSTRAINT|DROP INDEX|DROP TABLE|ADD COLUMN|DROP COLUMN' \
  server/src/db/migrations/034_demo_data_foundation.sql \
  server/src/db/migrations/035_demo_data_purge_foundation.sql \
  server/src/db/migrations/038_audit_event_vocabulary.sql \
  server/src/db/migrations/040_demo_lifecycle_simplification.sql \
  server/src/db/migrations/041_demo_purge_receipts.sql \
  server/src/db/migrations/057_sale_fields.sql \
  server/src/db/migrations/059_crm_duplicate_review.sql \
  server/src/db/migrations/060_audit_event_vocabulary_expansion.sql \
  server/src/db/migrations/061_audit_event_vocabulary_sale.sql

# ---------------------------------------------------------------- 9. per-file counts
# Count pass used to order the work (raw/file_counts.txt: "<count> <path>"):
rg -c -S --glob '!node_modules' -e 'data_class|dataClass|DataClass|demo_dataset|demoDataset|DemoDataset|DEMO_DATASET|DEMO_USER|demo_data|demoData|DemoData|dataScope|data_scope|DataScope|INTERVENTION_DATA_SCOPES|settingsDemoData|demo-data|demo-destructive|demo-database|BUSINESS|purge' . \
  | awk -F: '{print $2, $1}' | sort -rn > "$EVIDENCE/raw/file_counts.txt"

# ---------------------------------------------------------------- 10. targeted reads
# Symbol tracing (imports/callers) and exact-assertion checks, run per file, e.g.:
rg -n 'assertDeliveryProductEligible|getJobDeliveryScope|JobDeliveryScope' server/src server/tests web/src
rg -n 'interventionDataScopeSql|INTERVENTION_DATA_SCOPES|parseInterventionDataScope' server/src server/tests
rg -n 'BUSINESS_INVARIANT_KEYS|BUSINESS_DATA_INVARIANTS_SQL|INVARIANT_KEYS|demoData' ops/scripts ops/tests
rg -n 'scope\.dataClass|dataClass' web/src/services web/src/components
rg -n 'toEqual|toMatchObject|dataScope' server/tests/intervention-queue.test.ts server/tests/intervention-queue-postgres.test.ts
rg -n 'demo|DEMO|data_class|dataClass' server/tests/auth-setup.test.ts
rg -n 'demoDataset|demo_dataset|DEMO' server/src/modules/auth/setup.ts server/src/modules/crm/duplicate-register.ts
```
