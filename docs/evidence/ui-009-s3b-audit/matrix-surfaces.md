# S3-B audit matrix — form and decision surfaces off the route list

The 45 product surfaces from [p02-p14.md](../ui-009-s3a-inventory/p02-p14.md) (§B 44 rows plus `JobWorkflowDialog` from §A). The five owned primitives (`ResponsiveFormDrawer`, `ResponsiveDrawer`/`FilterSheet`, `ConfirmationAction`, `CompactConfirmationAction`, `ReasonDialog`) are audited through these surfaces, not as separate screens. Roles: A = ADMIN, M = MANAGER, S = STAFF. "Host route" points at the row in [matrix-routes.md](matrix-routes.md). Each surface is checked at 390×844 and 1440×960 with: open, initial, validation error, pending, server error, dismiss and focus return, keyboard order versus visual order.

## Create / edit pages

| ID | Surface | Owner | Host route (matrix row) | Kind | Opened by | Roles | Patterns | Priority | Runner that opens it | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F01 | SalesMeetingCreateScreen | `web/src/SalesMeetingCreate.tsx:45` | /jobs/new-meeting (R17) | page | route | A M S | P-02 P-01 P-03 | Low | c2-patterns-geometry, job-create-ui-smoke (M); jobcard-idempotency (L) | — | NOT_RUN |
| F02 | VisitSaleCreateScreen | `web/src/SaleCreate.tsx:40` | /jobs/:id/new-sale (R20) | page | "Satış oluştur" on a completed visit | A M S | P-02 P-01 P-03 | High | — | via R20-A (CAPTURED), R20-M (CAPTURED), R20-S (CAPTURED) | CAPTURED |
| F03 | StandaloneSaleCreateScreen | `web/src/SaleCreate.tsx:157` | /jobs/new-sale (R21) | page | new-job menu | A M S | P-02 P-01 P-03 | High | — | via R21-A (CAPTURED), R21-M (CAPTURED), R21-S (CAPTURED) | CAPTURED |
| F04 | DeliveryCreateView | `web/src/DeliveryCreate.tsx:100` | /jobs/new-delivery (R15) | page | route | A M S | P-02 P-01 P-03 | Low | c2-patterns-geometry, job-create-ui-smoke (M); jobcard-idempotency (L) | — | NOT_RUN |
| F05 | GeneralTaskCreateScreen | `web/src/GeneralTaskCreate.tsx:37` | /jobs/new-task (R16) | page | route | A M S | P-02 P-01 P-03 | Low | c2-patterns-geometry, job-create-ui-smoke (M); jobcard-idempotency (L) | — | NOT_RUN |
| F06 | WeeklyReportCreateScreen | `web/src/WeeklyReportCreate.tsx:64` | /jobs/new-weekly-report (R18) | page | route | A M S | P-02 P-01 P-03 | Low | weekly-report-create-layout (C); weekly-report-retirement, sof2c (L) | — | NOT_RUN |
| F07 | FollowUpCreatePage | `web/src/jobs/FollowUpCreatePage.tsx:98` | /jobs/new-follow-up (R19) | page | route | A M | P-02 P-01 P-03 | Low | f4-acceptance, f4-reflow, jobcard-idempotency (L) | — | NOT_RUN |
| F08 | ProductForm (create + edit) | `web/src/ProductForm.tsx:33` | /products/new (R44), /products/:id (R45) | page / inline edit | route; edit disclosure | A M | P-02 P-01 | Low | visual-improvements-smoke (M) | — | NOT_RUN |
| F09 | CustomerCreateForm | `web/src/CustomerList.tsx:321;` CustomerCreateSideFlow.tsx:28 | /customers/new (R40); drawer from job create forms | page + drawer | route; "Yeni müşteri ekle" in a create form | A M S | P-02 P-01 | Low | visual-improvements-smoke (M, page); job-create-ui-smoke (M, drawer + Escape focus return) | — | NOT_RUN |
| F10 | UserCreateForm | `web/src/UserManagement.tsx:66` | /users/new (R24) | page | route | A | P-02 P-01 P-03 | Low | — | — | NOT_RUN |
| F11 | UserDetailView (3 forms) | `web/src/UserManagement.tsx:127` | /users/:id (R25) | page | route | A | P-02 P-01 | Low | c2-patterns-geometry (M, delete dialog); of01, r4b, sof2c, msg003 (L) | — | NOT_RUN |
| F12 | StaffProfileEditView | `web/src/StaffProfiles.tsx:223` | /staff/:id (R27) | page | route | A M | P-02 P-01 | High | c2-patterns-geometry, visual-improvements-smoke (M) | via R27-A (CAPTURED), R27-M (CAPTURED) | CAPTURED |
| F13 | ContactDetailView | `web/src/ContactManagement.tsx:91` | /customers/:id/contacts/:id (R42) | page | route | A M S | P-02 P-01 | High | — | [24 captured · 5 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F14 | Security settings password form | `web/src/settings/SettingsPages.tsx:144` | /settings/security (R08) | page | route | A M S | P-02 P-01 P-05 | Medium | — | [36 captured · 6 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | CAPTURED |
| F15 | Backup policy form | `web/src/settings/BackupRecoveryPage.tsx:402` | /settings/data-management/backup-recovery (R12) | page | route | A | P-02 P-01 P-05 | Medium | — | [8 captured · 4 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | CAPTURED |
| F16 | PasswordChangeScreen | `web/src/PasswordChange.tsx:20` | state, no route (X05) | page (auth) | mustChangePassword | A M S | P-02 P-01 | Low | login-overview-smoke (F) | — | NOT_RUN |
| F17 | Login form | `web/src/App.tsx:102` | state, no route (X04) | page (auth) | unauthenticated | anonymous | P-02 | Low | login-overview-smoke (F); f4, r3b, r4b, msg003, production smokes (L) | — | NOT_RUN |
| F18 | Operator login | `web/src/operator/OperatorLogin.tsx:56` | state, no route (X06) | page (auth) | operator area | operator | P-02 | Low | operator-modules-capture (M); msg003 (L) | — | NOT_RUN |
| F19 | Messaging create-conversation panel | `web/src/messaging/MessagingPage.tsx:924-1103` | /messages (R03) | page panel | "Yeni konuşma" | A M S | P-02 P-01 | Medium | — | [24 captured · 1 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | CAPTURED |

## Inline forms and sections

| ID | Surface | Owner | Host route (matrix row) | Kind | Opened by | Roles | Patterns | Priority | Runner that opens it | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F20 | CustomerEnrichmentForm | `web/src/CustomerEnrichmentForm.tsx:5` | /customers/:id (R41); job detail completeness | inline | enrich control | A M S | P-02 P-01 | High | visual-improvements-smoke (M) | [12 captured · 4 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F21 | CustomerEditForm | `web/src/CustomerDetail.tsx:167` | /customers/:id (R41) | inline | edit disclosure | A M S | P-02 P-01 | High | visual-improvements-smoke (M) | [28 captured · 1 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F22 | ContactCreateForm | `web/src/ContactManagement.tsx:77` | /customers/:id (R41) | inline section | "İlgili kişi ekle" | A M S | P-02 P-01 | High | — | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F23 | "Şimdi yedekle" action | `web/src/settings/BackupRecoveryPage.tsx:245-262` | /settings/…/backup-recovery (R12) | inline (no form) | button | A | P-01 P-02 | Medium | — | [8 captured · 4 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | CAPTURED |
| F24 | Planlanan zamanı düzenle | `web/src/JobDetail.tsx:807` | /jobs/:id (R22.*) | inline | edit schedule | A M S | P-02 P-01 | High | — | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F25 | DeliveryActualTimeForm | `web/src/JobDetail.tsx:471` | /jobs/:id PRODUCT_DELIVERY (R22.1) | inline | completion step | A M S | P-02 P-01 | High | — | [36 captured · 6 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F26 | SalesMeetingEditForm | `web/src/jobs/SalesMeetingEditForm.tsx:85` | /jobs/:id SALES_MEETING (R22.3) | inline section | edit | A M S | P-02 P-01 | High | — | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F27 | GeneralTaskEditForm | `web/src/jobs/GeneralTaskEditForm.tsx:134` | /jobs/:id GENERAL_TASK (R22.2) | inline | edit | A M S | P-02 P-01 | High | — | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F28 | DeliveryAssigneeEditForm | `web/src/jobs/DeliveryAssigneeEditForm.tsx:51` | /jobs/:id PRODUCT_DELIVERY (R22.1) | inline | change assignee | A M | P-02 P-01 | High | — | [28 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F29 | Job notes add form | `web/src/jobs/JobNotes.tsx:232` | /jobs/:id (R22.*) | inline | notes section | A M S | P-02 P-01 | High | — | [36 captured · 6 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F30 | JobInvalidationAction | `web/src/jobs/JobInvalidationAction.tsx:206` (dialog :270) | /jobs/:id terminal card (R22.*) | inline + dialog | "Geçersiz kıl" (ADMIN) | A | P-02 P-01 | High | r3b-jobcard-invalidation-acceptance (L) | [14 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F31 | WeeklyReportRemovalAction | `web/src/jobs/WeeklyReportRemovalAction.tsx:118` (dialog :133) | /jobs/:id WEEKLY_REPORT (R22.5) | inline + dialog | removal | A M | P-02 P-01 | High | weekly-report-removal-smoke (C) | [14 captured · 1 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F32 | WeeklyReportDetail draft / answer form | `web/src/jobs/WeeklyReportDetail.tsx:1018` | /jobs/:id WEEKLY_REPORT (R22.5) | page section | route | A M S | P-02 P-01 P-14 | High | weekly-report-detail-layout (C); sof2c (L) | [10 captured · 6 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F33 | DuplicateReviewPanel | `web/src/DuplicateReviewPanel.tsx:33` (dialog :237) | /customers/duplicate-review-pairs/:a/:b (R39) | inline fieldset + dialog | decision | A M | P-02 P-01 | High | — | [24 captured · 4 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F34 | StaffConfidentialNotes form | `web/src/StaffConfidentialNotes.tsx:178` | /staff/:id (R27) | inline | notes section | A M | P-02 P-01 | High | — | [24 captured · 4 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F35 | CustomerCompletenessAction "Yeni ilgili kişi ekle" | `web/src/jobs/CustomerCompletenessAction.tsx:237-258` | /jobs/:id (R22.*) | inline section | completeness action | A M S | P-02 P-01 | High | f10-meeting-acceptance (M) | [14 captured · 2 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |

## Drawers and dialogs

| ID | Surface | Owner | Host route (matrix row) | Kind | Opened by | Roles | Patterns | Priority | Runner that opens it | Evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| F36 | EventForm | `web/src/calendar/CalendarPage.tsx:177` (drawer :917) | /calendar (R02) | drawer child | top-bar create / day | A M S | P-02 P-01 | Low | — | — | NOT_RUN |
| F37 | Change-request create drawer | `web/src/jobs/ChangeRequests.tsx:167` | /jobs/:id (R22.*) | drawer child | staff change request | S (A M view) | P-02 P-01 | High | — | [14 captured · 2 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F38 | Change-request closure drawer | `web/src/jobs/ChangeRequests.tsx:651` | /jobs/:id (R22.*) | drawer child | manager closure | A M | P-02 P-01 | High | — | [0 captured · 2 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | NOT_APPLICABLE_FOR_HARNESS |
| F39 | AssignmentTransferAction | `web/src/jobs/AssignmentTransferForm.tsx:50` | /jobs/:id (R22.*); /jobs/interventions (R14) | drawer child | "Devret ve planla" | A M | P-02 P-01 | High | — | [0 captured · 4 n/a](runs/2026-12-05-73fbed7/cases.jsonl) | NOT_APPLICABLE_FOR_HARNESS |
| F40 | Manager recovery drawer | `web/src/jobs/ManagerRecoveryDrawer.tsx:1890` | /jobs/:id (R22.*); /jobs/interventions (R14) | drawer child | recovery trigger | A M | P-02 P-01 | High | connected-workflows-recovery-acceptance (M) | [80 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F41 | MeetingDetailsSection | `web/src/jobs/MeetingDetails.tsx:142` (drawer :464) | /jobs/:id SALES_MEETING (R22.3) | drawer child | "Görüşme sonucunu kaydet" | A M S | P-02 P-01 | High | f10-meeting-acceptance (M); jobcard-idempotency (L) | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F42 | SaleDeliveryAttemptDrawer | `web/src/jobs/SaleDeliveryAttemptDrawer.tsx:104` (drawer :403) | /jobs/:id SALE (R22.4) | drawer child | delivery attempt action | A M S | P-02 P-01 | High | sale-003-1c-delivery-attempt-capture (M) | [28 captured · 1 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F43 | PastStartAcknowledgementDrawer | `web/src/jobs/PastStartAcknowledgementDrawer.tsx:25` (drawer :94) | /jobs/:id (R22.*) | drawer child | past-start acceptance | S | P-02 P-01 | High | — | [42 captured](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F44 | StaffOffboardingWorkflow | `web/src/people/StaffOffboardingWorkflow.tsx:199` (drawer :530, dialog :624) | /users/:id (R25) | drawer + dialog | offboarding | A | P-02 P-01 | High | of01, of09, r4b, sof2c, msg003 (L) | [22 captured · 2 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |
| F45 | JobWorkflowDialog (dialog router) | `web/src/jobs/JobWorkflowDialog.tsx:44` | /jobs/:id (R22.*) | dialog (ReasonDialog / ConfirmationAction) | lifecycle commands (approve, revise, cancel, complete) | A M S | P-02 P-01 | High | follow-up-dialog-geometry, rescue-002-assignment-suggestion-capture (C) | [104 captured · 8 n/a](runs/20261205T211905Z-ce38754-bf583a91/cases.jsonl) | CAPTURED |

## Other overlays (not form/decision surfaces)

Checked only where they host a P-01/P-05 control: navigation drawer (`AppShell.tsx:374`), notification center (`NotificationCenter.tsx:332`, contains a `CompactConfirmationAction`), command palette (`shell/CommandPalette.tsx:312`, no runner), `WheelDateTimeField` sheet, new-job menu, jobs `FilterSheet` (`jobs-control-surface-geometry`, C), report range filter form (`reports/report-shell.tsx:284`).
