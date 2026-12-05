# S3-A — Route × Role × Module × Screen-type Inventory (READ-ONLY)

- Repository: `<checkout>`
- Checkout: `bae2fb7` — "Merge pull request #600: UI-009 OPNEX Wave 1 pattern catalog" (`git log --oneline -3`)
- Scope: authenticated customer SPA (`web/src`) plus the installation-operator area (`web/src/operator`).
- Method: read-only. Files were only read; no project file was created, modified or deleted. Counts were produced with `rg`/`sed`/`awk` and the exact commands are listed at the end.
- DESIGN.md "Pattern catalog" (P-05, P-01, P-02, P-03, P-14) was read only to know what each pattern covers; no catalog text is reproduced here and no pattern is applied as a verdict.

## How to read the columns

- **Route path**: literal path. Dynamic segments are written `:param` (React Router notation used in `AppRouter.tsx`).
- **Route id / identity title**: `RouteId` and fallback title from `web/src/shell/route-identity.ts` (`IDENTITIES`, lines 47–100). The identity title is the document-title fallback; a page may set a runtime label later (`web/src/shell/resolved-identity.tsx`).
- **Roles allowed**: derived from `canAccessRoute` in `web/src/shell/route-access.ts`. `default: true` is `route-access.ts:67-68`; routes that never call `canAccessRoute` are marked "no guard".
- **Module/feature gate**: only `user.capabilities` flags and the server modules that produce them. No client-side feature-flag module gates routes in `web/src`; the only client env reads are `import.meta.env.DEV` at `web/src/jobs/JobTimeline.tsx:269` and build identity env at `web/src/build-identity.ts:81-86`.
- **Navigation entry** legend:
  - `sidebar` = desktop destination list (`navigation-model.ts:88-102`, rendered at `AppShell.tsx:288`).
  - `menu panel` = mobile drawer built from the same destinations (`AppShell.tsx:166`, `381-385`).
  - `bottom nav` = mobile only, from the `direct` list (`navigation-model.ts:104-114`, rendered at `AppShell.tsx:355-367`).
  - `command palette` = desktop only (`AppShell.tsx:217`, `390-398`); "pages" group = destinations (`CommandPalette.tsx:170-179`), "actions" group = `NEW_JOB_OPTIONS` + new customer (`CommandPalette.tsx:150-168`).
  - `link-only` = reachable only through in-page links (source cited).
  - `none` = no navigation entry found.

Bottom-nav membership is role/capability dependent (`navigation-model.ts:104-110`):
STAFF + `overviewDashboard` → `[overview, jobs, calendar|customers]`; STAFF without → `[jobs, customers, products]`; non-STAFF + `overviewDashboard` → `[overview, jobs, calendar|reports]`; non-STAFF without → `[jobs, customers, reports]`; then sliced to 3 (`:114`).

Navigation destinations are filtered only by `user.role` and `user.capabilities` in `navigation-model.ts:88-102`; there is no separate navigation module flag in the client. `route-access.ts` likewise has no module concept beyond the `capabilities` checks listed per route.

## Inventory

| route path | route id / identity title (file:line) | page component + file | screen type | roles allowed (from route-access, file:line) | module/feature gate (or none) | navigation entry |
| --- | --- | --- | --- | --- | --- | --- |
| `/overview` | `overview` — Genel Bakış (route-identity.ts:48) | OverviewPage — web/src/overview/OverviewPage.tsx:81 | dashboard | `capabilities.overviewDashboard === true` (route-access.ts:35-36); otherwise redirect to `/jobs` (AppRouter.tsx:408-409) | `capabilities.overviewDashboard`; installation module `OVERVIEW` (server/src/modules/installation-modules/registry.ts:42-56; server/src/config.ts:925-928); a 404 from the module endpoint triggers identity revalidation (OverviewPage.tsx:108, App.tsx:235) | sidebar + bottom nav (conditional) + menu panel + command palette |
| `/calendar` | `calendar` — Takvim (route-identity.ts:49) | CalendarPage — web/src/calendar/CalendarPage.tsx:723 | other (calendar month view) | `capabilities.calendar === true` (route-access.ts:39-40); otherwise redirect to `/jobs` (AppRouter.tsx:410-411) | `capabilities.calendar`; env `CALENDAR_ENABLED` (server/src/config.ts:929); not in the installation-module registry | sidebar + bottom nav (conditional) + menu panel + command palette |
| `/messages` | `messages` — Mesajlar (route-identity.ts:50) | MessagingPage — web/src/messaging/MessagingPage.tsx:155 | other (conversation list + thread pane) | `capabilities.messaging === true` (route-access.ts:41-42); otherwise redirect to `/jobs` (AppRouter.tsx:412-413) | `capabilities.messaging`; installation module `MESSAGING` (registry.ts:57-75; config.ts:930); 404 triggers identity revalidation (MessagingPage.tsx:283) | sidebar + menu panel + command palette |
| `/docs` | `docs` — Dokümantasyon (route-identity.ts:98) | DocumentationPage — web/src/content/DocumentationPage.tsx:11 | other (static content) | all authenticated — no guard (AppRouter.tsx:414; default true route-access.ts:67-68) | none | sidebar + menu panel + command palette |
| `/help` | `help` — Yardım Merkezi (route-identity.ts:99) | HelpCenterPage — web/src/content/HelpCenterPage.tsx:9 | other (static content) | all authenticated — no guard (AppRouter.tsx:415; default true route-access.ts:67-68) | none | sidebar + menu panel + command palette |
| `/settings` | `settings` — Ayarlar (route-identity.ts:91) | SettingsLandingPage — web/src/settings/SettingsPages.tsx:41 | settings | all authenticated — no guard (AppRouter.tsx:416; default true route-access.ts:67-68) | none | sidebar + menu panel + command palette |
| `/settings/profile` | `settingsProfile` — Profil (route-identity.ts:92) | ProfileSettingsPage — web/src/settings/SettingsPages.tsx:73 | settings | all authenticated — no guard (AppRouter.tsx:417; default true route-access.ts:67-68) | none | link-only (desktop user menu ShellUserMenu.tsx:120-126; SettingsTabs SettingsPages.tsx:28; landing card SettingsPages.tsx:35) |
| `/settings/security` | `settingsSecurity` — Güvenlik (route-identity.ts:93) | SecuritySettingsPage — web/src/settings/SettingsPages.tsx:99 | settings | all authenticated — no guard (AppRouter.tsx:418; default true route-access.ts:67-68) | none | link-only (ShellUserMenu.tsx:127-133; SettingsTabs SettingsPages.tsx:29; landing card SettingsPages.tsx:36) |
| `/settings/notifications` | `settingsNotifications` — Bildirimler (route-identity.ts:94) | NotificationSettingsPage — web/src/settings/SettingsPages.tsx:170 | settings | all authenticated — no guard (AppRouter.tsx:419; default true route-access.ts:67-68) | none | link-only (SettingsTabs SettingsPages.tsx:30; landing card SettingsPages.tsx:37) |
| `/settings/application` | `settingsApplication` — Uygulama (route-identity.ts:95) | ApplicationSettingsPage — web/src/settings/SettingsPages.tsx:197 | settings | all authenticated — no guard (AppRouter.tsx:420; default true route-access.ts:67-68) | none | link-only (SettingsTabs SettingsPages.tsx:31; landing card SettingsPages.tsx:38) |
| `/settings/data-management` | `settingsDataManagement` — Veri Yönetimi (route-identity.ts:96) | DataManagementPage — web/src/settings/DataManagementPage.tsx:44 | settings | ADMIN only (route-access.ts:54-58); otherwise ForbiddenView (AppRouter.tsx:421-422) | none (role only) | link-only (ADMIN card on SettingsLandingPage, SettingsPages.tsx:46-51) |
| `/settings/data-management/backup-recovery` | `settingsBackupRecovery` — Yedekleme ve Kurtarma (route-identity.ts:97) | BackupRecoveryPage — web/src/settings/BackupRecoveryPage.tsx:479 | settings | ADMIN and `capabilities.backup === true` (route-access.ts:59-60); otherwise ForbiddenView (AppRouter.tsx:423-424) | `capabilities.backup`; env `BACKUP_ENABLED` (server/src/config.ts:934); not in the installation-module registry | sidebar + menu panel + command palette (navigation-model.ts:80-86, 101) + settings landing card (SettingsPages.tsx:52-57) |
| `/jobs` | `jobs` — İşler (route-identity.ts:51); STAFF display title "İşlerim" (navigation-model.ts:170) | JobWorkspace — web/src/jobs/JobWorkspace.tsx:70 | list (list/board view switch, JobWorkspace.tsx:125, 355-360) | all authenticated — no guard (AppRouter.tsx:425; default true route-access.ts:67-68) | none | sidebar + bottom nav (always) + menu panel + command palette |
| `/jobs/interventions` | `interventions` — Müdahale Merkezi (route-identity.ts:52) | InterventionCenterPage — web/src/jobs/InterventionCenterPage.tsx:220 | queue | ADMIN or MANAGER (route-access.ts:37-38); otherwise ForbiddenView (AppRouter.tsx:427-428) | none | link-only (JobAttentionPanel.tsx:271, 317 inside `/jobs`; report back-link InterventionOperationsReport.tsx:137) |
| `/jobs/new-delivery` | `jobCreateDelivery` — Yeni ürün teslimi (route-identity.ts:53) | DeliveryCreateView — web/src/DeliveryCreate.tsx:100 | form-create | all authenticated — no guard (AppRouter.tsx:429; default true route-access.ts:67-68) | none | command palette (actions, new-job-options.ts:19) + shell create menu (AppShell.tsx:321-329, 362-366) |
| `/jobs/new-task` | `jobCreateTask` — Yeni genel görev (route-identity.ts:54) | GeneralTaskCreateScreen — web/src/GeneralTaskCreate.tsx:37 | form-create | all authenticated — no guard (AppRouter.tsx:431; default true route-access.ts:67-68) | none | command palette (actions, new-job-options.ts:18) + shell create menu (AppShell.tsx:321-329, 362-366) |
| `/jobs/new-meeting` | `jobCreateMeeting` — Görüşme / ziyaret planla (route-identity.ts:55) | SalesMeetingCreateScreen — web/src/SalesMeetingCreate.tsx:45 | form-create | all authenticated — no guard (AppRouter.tsx:433; default true route-access.ts:67-68) | none | command palette (actions, new-job-options.ts:17) + shell create menu (AppShell.tsx:321-329, 362-366) |
| `/jobs/new-weekly-report` | `jobCreateWeeklyReport` — Yeni iş (route-identity.ts:56) | WeeklyReportCreateScreen — web/src/WeeklyReportCreate.tsx:64 | form-create | all authenticated — no guard (AppRouter.tsx:435; default true route-access.ts:67-68) | none | command palette (actions, new-job-options.ts:21) + shell create menu (AppShell.tsx:321-329, 362-366); offboarding deep link StaffOffboardingWorkflow.tsx:182 |
| `/jobs/new-follow-up` | `followUpCreate` — Yeni iş (route-identity.ts:57) | FollowUpCreatePage — web/src/jobs/FollowUpCreatePage.tsx:98 | form-create | role != STAFF (route-access.ts:43-53; checked at AppRouter.tsx:385); the page also renders its own 403 (FollowUpCreatePage.tsx:282) | none | link-only (JobDetail "create follow-up" callback, AppRouter.tsx:259) |
| `/jobs/:jobCardId/new-sale` | `saleCreate` — Satış kaydı oluştur (route-identity.ts:58-59) | SaleCreateScreen (mode visit) — web/src/SaleCreate.tsx:32 | form-create | all authenticated — `canAccessRoute('saleCreate')` returns true (route-access.ts:29-30; AppRouter.tsx:273); the page re-authorizes through sale create-context (route-access.ts:28) | none | link-only (SaleDetails.tsx:77 "Satış kaydı oluştur") |
| `/jobs/new-sale` | `saleStandaloneCreate` — Satış kaydı oluştur (route-identity.ts:60) | SaleCreateScreen (standalone mode) — web/src/SaleCreate.tsx:32 | form-create | all authenticated — true (route-access.ts:33-34; AppRouter.tsx:280) | none | command palette (actions, new-job-options.ts:20) + shell create menu (AppShell.tsx:321-329, 362-366) |
| `/jobs/:jobCardId` | `jobDetail` — İş detayı (route-identity.ts:61) | JobDetailScreen — web/src/JobDetail.tsx:1672 | detail | all authenticated — no guard (AppRouter.tsx:441; default true route-access.ts:67-68) | none | link-only (job list/board, palette job results CommandPalette.tsx:210-225, overview/report links) |
| `/users` | `users` — Kullanıcılar (route-identity.ts:82) | UserListScreen — web/src/UserManagement.tsx:261 | list | ADMIN only (route-access.ts:54-58); otherwise ForbiddenView (AppRouter.tsx:442) | none | sidebar + menu panel + command palette (ADMIN only, navigation-model.ts:96) |
| `/users/new` | `userCreate` — Yeni kullanıcı (route-identity.ts:83) | UserCreateScreen — web/src/UserManagement.tsx:276 | form-create | ADMIN only (route-access.ts:54-58); otherwise ForbiddenView (AppRouter.tsx:443) | none | link-only (UserList onCreate, UserManagement.tsx:272) |
| `/users/:userId` | `userDetail` — Kullanıcı (route-identity.ts:84) | UserDetailScreen — web/src/UserManagement.tsx:300 | detail (record + inline edit/lifecycle forms, UserManagement.tsx:127-255) | ADMIN only (route-access.ts:54-58); otherwise ForbiddenView (AppRouter.tsx:444) | none | link-only (UserList onOpen, UserManagement.tsx:273) |
| `/staff` | `staff` — Personel (route-identity.ts:85); STAFF display title "Profilim" (navigation-model.ts:171) | StaffProfilesScreen — web/src/StaffProfiles.tsx:254 | list (MANAGER/ADMIN directory, StaffProfiles.tsx:292; STAFF variant is detail, StaffProfiles.tsx:290) | all authenticated — no guard (AppRouter.tsx:445); `StaffRoute` checks `staffProfile` only when a `staffUserId` param exists (AppRouter.tsx:288) | none | sidebar + menu panel + command palette; label "Personel"/"Profilim" (navigation-model.ts:69-76) |
| `/staff/:staffUserId` | `staffProfile` — Personel profili (route-identity.ts:86); STAFF display title "Profilim" (navigation-model.ts:171) | StaffProfilesScreen → StaffProfileEditRoute for MANAGER/ADMIN (StaffProfiles.tsx:291, 243); OwnStaffProfileView for STAFF (StaffProfiles.tsx:290, 86) | form-edit (MANAGER/ADMIN; STAFF variant is detail) | STAFF: own id only; MANAGER/ADMIN: all (route-access.ts:61-66; AppRouter.tsx:288) | none | link-only (StaffDirectoryView onOpen, StaffProfiles.tsx:294) |
| `/staff/:staffUserId/reports` | `staffReport` — Personel raporu (route-identity.ts:87-90) | StaffOperationalReportScreen — web/src/reports/StaffOperationalReport.tsx:289 | report | role != STAFF (route-access.ts:43-53; AppRouter.tsx:298) | none | link-only (StaffProfileEditView action, StaffProfiles.tsx:230) |
| `/reports/interventions` | `reportInterventions` — Müdahale Operasyon Analizi (route-identity.ts:79) | InterventionOperationsReport — web/src/reports/InterventionOperationsReport.tsx:42 | report | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:448) | none | link-only (report section nav, report-shell.tsx:13-20 + report-navigation.ts:17) |
| `/reports` | `reports` — Raporlar (route-identity.ts:75) | ReportsDashboard — web/src/reports/ReportsDashboard.tsx:193 | report (report shell + KPI sections, ReportsDashboard.tsx:287-319) | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:450) | none | sidebar + bottom nav (conditional) + menu panel + command palette |
| `/reports/staff` | `reportStaff` — Personel Operasyon Analizi (route-identity.ts:76) | StaffPerformanceReport — web/src/reports/StaffPerformanceReport.tsx:81 | report | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:451-452) | none | link-only (report section nav, report-shell.tsx:13-20 + report-navigation.ts:29) |
| `/reports/deliveries` | `reportDeliveries` — Teslim raporu (route-identity.ts:78) | DeliveryReport — web/src/reports/DeliveryReport.tsx:147 | report | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:454) | none | link-only (report section nav, report-navigation.ts:34) |
| `/reports/customers` | `reportCustomers` — Müşteri operasyon aktivitesi (route-identity.ts:77) | CustomerReport — web/src/reports/CustomerReport.tsx:163 | report | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:455) | none | link-only (report section nav, report-navigation.ts:31) |
| `/reports/approvals` | `reportApprovals` — Onay kuyruğu (route-identity.ts:80) | ApprovalReport — web/src/reports/ApprovalReport.tsx:100 | queue (inside report shell, ApprovalReport.tsx:136) | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:456) | none | link-only (report section nav, report-navigation.ts:18) |
| `/reports/sales-follow-up` | `reportSalesFollowUp` — Satış ve Takip Operasyon Analizi (route-identity.ts:81) | SalesFollowUpReport — web/src/reports/SalesFollowUpReport.tsx:498 | report | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:457) | none | link-only (report section nav, report-navigation.ts:33) |
| `/customers` | `customers` — Müşteriler (route-identity.ts:62) | CustomerListScreen — web/src/CustomerList.tsx:450 | list | all authenticated — no guard (AppRouter.tsx:458; default true route-access.ts:67-68) | none | sidebar + bottom nav (conditional) + menu panel + command palette |
| `/customers/duplicate-candidates` | `duplicateCustomers` — Olası mükerrerler (route-identity.ts:63) | DuplicateCustomersScreen — web/src/DuplicateCustomers.tsx:84 | queue (candidate review; default `ATTENTION` view, DuplicateCustomers.tsx:94) | role != STAFF and `capabilities.duplicateCustomerComparison === true` (route-access.ts:24-27); otherwise ForbiddenView (AppRouter.tsx:459) | `capabilities.duplicateCustomerComparison`; env `CRM_DUPLICATE_COMPARISON_ENABLED` (server/src/config.ts:885, 924); optional flag excluded from the installation-module registry (registry.ts:6-8) | link-only (CustomerList header, CustomerList.tsx:264) |
| `/customers/duplicate-reviews` | `duplicateReviewRegister` — İnceleme kayıtları (route-identity.ts:64) | DuplicateReviewRegisterScreen — web/src/DuplicateReviewRegister.tsx:105 | list (register with `ATTENTION`/`ALL` view, DuplicateReviewRegister.tsx:80-84) | role != STAFF and `capabilities.duplicateCustomerComparison === true` (route-access.ts:24-27); otherwise ForbiddenView (AppRouter.tsx:460) | `capabilities.duplicateCustomerComparison` (config.ts:885, 924) | link-only (DuplicateCustomers.tsx:45 "İnceleme kayıtları") |
| `/customers/duplicate-review-pairs/:aId/:bId` | `duplicateComparison` — Müşteri karşılaştırması (route-identity.ts:65) | DuplicateComparisonScreen — web/src/DuplicateCustomers.tsx:158 | detail | role != STAFF and `capabilities.duplicateCustomerComparison === true` (route-access.ts:24-27); otherwise ForbiddenView (AppRouter.tsx:461) | `capabilities.duplicateCustomerComparison` (config.ts:885, 924) | link-only (DuplicateCustomers.tsx:71; DuplicateReviewRegister.tsx:61) |
| `/customers/new` | `customerCreate` — Yeni müşteri (route-identity.ts:66) | CustomerCreateScreen — web/src/CustomerList.tsx:685 | form-create | all authenticated — no guard (AppRouter.tsx:462; default true route-access.ts:67-68) | none | command palette (actions, CommandPalette.tsx:158-166) + link-only (CustomerList.tsx:264, 534) |
| `/customers/:customerId` | `customerDetail` — Müşteri (route-identity.ts:67) | CustomerDetailScreen — web/src/CustomerDetail.tsx:261 | detail | all authenticated — no guard (AppRouter.tsx:463; default true route-access.ts:67-68) | none | link-only (customer list rows, palette customer results CommandPalette.tsx:195-208) |
| `/customers/:customerId/contacts/:contactId` | `contactDetail` — İlgili kişi (route-identity.ts:68-71) | ContactDetailScreen — web/src/ContactManagement.tsx:159 | detail | all authenticated — no guard (AppRouter.tsx:464); the route passes `canManage = user.role !== 'STAFF'` to the page (AppRouter.tsx:316) | none | link-only (customer detail contact list) |
| `/products` | `products` — Ürünler (route-identity.ts:72) | ProductListScreen — web/src/ProductList.tsx:149 | list | all authenticated — no guard (AppRouter.tsx:465; default true route-access.ts:67-68) | none | sidebar + bottom nav (STAFF without overview only) + menu panel + command palette |
| `/products/new` | `productCreate` — Yeni ürün (route-identity.ts:73) | ProductCreateScreen — web/src/ProductForm.tsx:99 | form-create | role != STAFF (route-access.ts:43-53); otherwise ForbiddenView (AppRouter.tsx:466) | none | link-only (ProductList header + page create action, ProductList.tsx:94, 103) |
| `/products/:productId` | `productDetail` — Ürün (route-identity.ts:74) | ProductDetailScreen — web/src/ProductDetail.tsx:66 | detail (inline edit form, ProductDetail.tsx:185-195) | all authenticated — no guard (AppRouter.tsx:469; default true route-access.ts:67-68) | none | link-only (product list rows) |
| `/operator/modules` | no RouteId; static title set by the area (OperatorArea.tsx:10) | OperatorModulesPage — web/src/operator/OperatorModulesPage.tsx:92 | settings (module on/off switches) | operator session, outside the ADMIN/MANAGER/STAFF matrix (OperatorArea.tsx:55-57) | installation modules `OVERVIEW` and `MESSAGING` are the only switchable modules (registry.ts:40-76) | none (operator area has no app shell nav) |
| `/` | no identity; redirect (AppRouter.tsx:406) | — (Navigate) | other (redirect) | all authenticated | none | none |
| `/login` | no identity; redirect (AppRouter.tsx:407) | — (Navigate) | other (redirect) | all authenticated (redirect to landing) | none | none |
| `/operator` | no identity; redirect via `*` (OperatorArea.tsx:65) | — (Navigate) | other (redirect) | operator area | none | none |

## (1) Redirects and aliases

- `/` → `resolveHomePath(user)`: `/overview` when `capabilities.overviewDashboard === true`, otherwise `/jobs` (`AppRouter.tsx:406`, `402`; `navigation-model.ts:160-162`).
- `/login` → the same landing redirect (`AppRouter.tsx:407`). It is not a login page: when there is no authenticated user the router is not mounted and `LoginScreen` renders for any pathname (`App.tsx:232-233`).
- `/operator` and any `/operator/<unknown>` → `/operator/modules` (the `path="*"` route, `OperatorArea.tsx:65`).
- Customer router catch-all `*` → `NotFoundView` (404), not a redirect (`AppRouter.tsx:470`).
- Query-parameter variants of the same path (not separate routes):
  - `/jobs/new-follow-up?source=<uuid>` built by `paths.followUpCreate` (`paths.ts:25-26`); the route rejects a missing/invalid `source` (`AppRouter.tsx:386-391`).
  - `/staff/:staffUserId/reports?from=&to=` built by `paths.staffReport` (`paths.ts:47-52`).
  - `/customers/duplicate-candidates?view=ALL&anchorCustomerId=` (`DuplicateCustomers.tsx:57, 66, 94`).
  - `/customers/duplicate-reviews?view=ALL&cursor=` (`DuplicateReviewRegister.tsx:105-115`).
  - `/settings/data-management/backup-recovery?section=overview|backups|schedule|storage` (`BackupRecoveryPage.tsx:37-40`).
  - `/jobs?status=...`, `?overdue=true`, `?view=list|board`, `?offset=` (JobWorkspace quick views, `JobWorkspace.tsx:300-336`).
- Path aliases with different meaning (same screen component, different mode): `/jobs/:jobCardId/new-sale` vs `/jobs/new-sale` both render `SaleCreateScreen` (`SaleCreate.tsx:32`) with `mode.kind = 'visit' | 'standalone'` (`AppRouter.tsx:274, 281`).

## (2) Routes whose role access could not be determined

No customer-app route has an UNKNOWN `route-access` rule: every path above resolves to an explicit rule or to the documented `default: true` (`route-access.ts:67-68`). The following limits remain:

- `/operator/modules` (and `/operator`): the operator area authenticates against a separate operator session (`OperatorArea.tsx:23-33, 55-57`), so it cannot be expressed in the ADMIN/MANAGER/STAFF matrix. UNKNOWN relative to app roles.
- Routes where `route-access` returns "all authenticated" but record-level authorization is server-owned and was not traced in this web-only pass: `/jobs/:jobCardId`, `/customers/:customerId`, `/customers/:customerId/contacts/:contactId`, `/products/:productId`, `/jobs/:jobCardId/new-sale`. `ProductDetail` shows a page-level 403 when the API answers `FORBIDDEN` (`ProductDetail.tsx:40-44`); the other pages' server rules were not inspected.
- `/jobs/new-delivery`, `/jobs/new-task`, `/jobs/new-meeting`, `/jobs/new-weekly-report`, `/jobs/new-sale`, `/customers/new`: no route guard; whether the backend rejects a role was not traced.
- `/staff` for STAFF users: the route guard is absent, and the page chooses the own-profile view by role (`StaffProfiles.tsx:281, 290`). The exact set of records a STAFF user can reach through `/staff/:staffUserId` is fixed by `route-access.ts:61-66` (own id only); no further rule was found.

## (3) Total counts per screen type

Command used (screen type is column 5 of the table; first token counted):

```bash
awk -F'|' '/^\| `/{gsub(/^ +| +$/,"",$5); if ($5 ~ /^other \(redirect\)/) print "other (redirect)"; else {split($5,a," "); print a[1]}}' docs/evidence/ui-009-s3a-inventory/routes.md | sort | uniq -c | sort -rn
```

| screen type | count |
| --- | --- |
| list | 6 |
| detail | 6 |
| form-create | 10 |
| settings | 8 |
| report | 7 |
| other | 4 |
| queue | 3 |
| dashboard | 1 |
| form-edit | 1 |
| auth | 0 |
| other (redirect) | 3 |
| **total rows** | **49** |

Notes on counting:
- 46 rows are screen-bearing routes (45 customer-app identities + `/operator/modules`).
- 3 rows are redirect-only (`/`, `/login`, `/operator`) and are excluded from the screen-type total; they are listed separately as `other (redirect)`.
- `/staff` is counted once as `list` and `/staff/:staffUserId` once as `form-edit`; their STAFF-role variants are `detail` (not double-counted).
- `/reports/approvals` is counted as `queue`; it is rendered inside the shared report shell.
- `auth` is 0 because no auth route exists: customer login, forced password change and operator login are state-rendered, not routed (`App.tsx:233-234`, `OperatorArea.tsx:55-57`).

## Commands used for counts and verification

```bash
# checkou
git log --oneline -3
git status --shor

# route definitions
rg -n "^\s*<Route\b" web/src/AppRouter.tsx | wc -l          # 48 Route elements (45 identities + "/" + "/login" + "*")
rg -n "^\s*<Route\b" web/src/operator/OperatorArea.tsx        # 2 Route elements (plus <Routes> container)

# identity registry
sed -n '12,22p' web/src/shell/route-identity.ts | tr '|' '\n' | rg -o "'[a-zA-Z]+'" | wc -l   # 45 RouteId values
sed -n '47,100p' web/src/shell/route-identity.ts | rg -c "^  [a-zA-Z]+:"                      # 45 IDENTITIES entries
rg -c "^  \{ id: '" web/src/shell/route-identity.ts                                            # 45 PATTERNS entries

# route-access switch cases
rg -n "case '" web/src/shell/route-access.ts

# navigation model
rg -n "const destinations|const direct|mobileDirectLimit|buildBottomNavItems" web/src/shell/navigation-model.ts

# feature-flag / module search (no client flag system)
rg -n "featureFlag|feature_flag|FEATURE_|isModuleEnabled|moduleEnabled|enabled\b" web/src --glob '*.ts' --glob '*.tsx'
rg -n "import\.meta\.env|VITE_" web/src

# table row and screen-type counts
rg -c '^\| `/' docs/evidence/ui-009-s3a-inventory/routes.md
awk -F'|' '/^\| `/{gsub(/^ +| +$/,"",$5); if ($5 ~ /^other \(redirect\)/) print "other (redirect)"; else {split($5,a," "); print a[1]}}' docs/evidence/ui-009-s3a-inventory/routes.md | sort | uniq -c | sort -rn
```

## Evidence limits

- This is a static, source-level inventory of the checked-out commit `bae2fb7`. No browser render, no running server and no API call was used; therefore no runtime route behaviour, redirect timing or server-side authorization result is claimed.
- `AppRouter.tsx` defines flat routes; no nested `<Route>` children were found (`rg "<Route\b"` returned only `AppRouter.tsx` and `OperatorArea.tsx`).
- Screen-type labels are a reading of each page's composition (PageHeader + list/table/form/detail sections), not an acceptance verdict; see DESIGN.md "Screen types" (lines 126-179) for the vocabulary.
- No project file was modified. The only written file is this report, under the run evidence directory.
