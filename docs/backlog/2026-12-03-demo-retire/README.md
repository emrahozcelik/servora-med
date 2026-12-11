# DEMO-RETIRE — Managed demo data retirement research

Date: 2026-12-03. Status: **research accepted as `DECISIONS.md` DATA-001; slice A merged in #598 and slice B merged in #606; program closed in the [closeout record](closeout.md). Released to production in R1 on 2026-12-10 (`a273411`); the guard update and host profile re-seal were completed on 2026-12-09**. Sections 0–8 are the original research text, kept for provenance; where they disagree with the reconciliation section, the reconciliation and DATA-001 win.
Product: OPNEX — Integrated Enterprise Operations Management Platform.
Baseline: [main @ 7e2094defe0c370b9ddfdd54addcfa2212a6580d](https://github.com/emrahozcelik/servora-med/commit/7e2094defe0c370b9ddfdd54addcfa2212a6580d).
Tree: ea7cb99f27a95109cdfda3c6e9fe7d524a7e265c. **Production HOLD.**

## Reconciliation with DATA-001 (2026-12-03, slice A)

**Slice mapping.** The research's R0–R4 plan was simplified by the owner into two slices:
R0 = this document; R1 + R2 = **slice A** (product surface and write closure, no migration, #598);
R3 + R4 = **slice B** (schema and consumers, forward-only migration with a migration-time zero check).
A per-environment production census is no longer a separate operational step: the slice B migration
itself aborts unless demo roots, `demo_datasets` rows and purge receipts are all zero, and changes
nothing in that case.

**Owner decisions (resolving §5).**

| ID | Resolution |
| --- | --- |
| DR-D1 | Zero path only, no production purge. Any demo row aborts the slice B migration. Ordinary-workflow test records (staff + job created and later deactivated/cancelled/invalidated) are BUSINESS and out of scope (§0 clarification 2). |
| DR-D2 | Stricter than the draft: the slice B migration also aborts if any purge receipt exists. Audit rows and the `DEMO_DATASET*` vocabulary stay permanently. A non-zero receipt count would need a new owner decision. |
| DR-D3 | Done in slice A: the screen, route and API are removed; the old URL falls through to the ordinary not-found view and `/api/admin/demo-datasets` returns 404. No hidden management capability. |
| DR-D4 | Coordinated client and server removal in slice B. A stale `dataScope` request or cursor is rejected, never reinterpreted as ALL/BUSINESS. No compatibility alias is planned. |
| DR-D5 | `demo:dev` removed; `db:seed:dev` kept and now writes ordinary BUSINESS rows. A local database that still holds demo rows fails the slice B migration and is recreated. Test isolation guards stay. |
| DR-D6 | Production HOLD; each slice needs its own release decision. |

**Slice A guarantee, stated precisely.** No new managed demo dataset can be created (API, CLI and
dev seed are closed). Derivation from legacy demo rows is unchanged until slice B: while a `DEMO`
job exists, manual and automatic follow-ups and cancelled-visit replacements still inherit its class
and dataset, and a legacy `DEMO` user still cannot be permanently deleted. Production has no `DEMO`
source rows, so this creates nothing there. No refactor of the ordinary follow-up flows is made in
slice A.

**D3 provenance (closed).** No demo-series "D3" exists. Merged demo PRs are R1 #196, R2A #197,
R2B #198, D0 #210, D1 #211, D2 #220, D4 #226 and fixes #229/#231/#232/#233/#288/#467/#485; #224
(Admin data-management hub) sits between D2 and D4 but is unnumbered and is not D3. Neither
`DECISIONS.md` nor the D1 contract nor the D4 PR mentions a D3. Nothing named D3 needs retiring.

**Dependency inventory.** The classified inventory of the slice-A tree is in
[inventory.md](inventory.md). It must be reviewed before slice B starts.

**Evidence.** Slice A rendered UI evidence: [docs/evidence/demo-retire-a](../../evidence/demo-retire-a/README.md).

## 0. Owner direction and evidence boundary

The owner requests complete removal of product-managed demo datasets, classification filters and management screens. Synthetic scenarios will be created through ordinary application workflows in isolated test environments. Automated fixtures and their isolation are retained. Existing business data, audit history, security, other modules and accepted Connected Workflows behavior must not change. Historical migrations are immutable.

**Owner clarification (2026-12-03): production contains no demo data, uses real business data, and no demo-originated followed-up job has generated data historically.** This is the product owner's statement, not a database census. It changes the preferred retirement path to **verify zero demo data, then retire the machinery; no production purge planned**. A discrepancy is a hard STOP, not permission to delete, reclassify, or detach records. Treat all production rows as protected unless a separate owner decision establishes otherwise. Do not schedule a speculative purge, write a general cleanup engine, or delete any business data. Production access, backup, migration and release each require separate authorization.

**Owner clarification 2 (2026-12-03): a test staff account (owner-recalled label "geo locator") and job(s) tied to it may have been created through the ordinary application in production and later deleted. No real business job was ever opened on top of demo data.** These are ordinary-workflow test records, not managed demo datasets. They are expected to be `data_class = BUSINESS` / `demo_dataset_id IS NULL` and are **not** a zero-demo discrepancy by themselves. DEMO-RETIRE does not clean them up, reclassify them, or use them as a purge reason. Source facts on current main (365dabc) that bound what "deleted" can mean:

- There is no JobCard hard-delete path outside the demo-data purge repository. Normal removal is CANCELLED or the ADMIN `invalidate()` command; both keep the row, its child facts and audit.
- Permanent user deletion (`people/service.ts` `deleteUser`) is blocked by HAS_BUSINESS_HISTORY when the user is assignee/creator/acceptor/approver/canceller/invalidator of any JobCard, or has assignment history, activity log, accountability fact, job action location, note or non-lifecycle audit actor rows ([people repository](../../../server/src/modules/people/repository.ts) 160–262). It is blocked by HAS_ACTIVE_RESPONSIBILITIES for open assigned jobs.

Expected outcomes for the census: (a) the staff account is deactivated and the job is cancelled/invalidated — both rows remain as protected BUSINESS history; or (b) the staff account was permanently deleted only because it had no job history, a USER_DELETED audit row with actor snapshot remains, and any job remains with its own creator/assignee. **Neither case is touched by DEMO-RETIRE.** If the census finds the account or job tied to a demo dataset, finds DEMO_DATASET_PURGED audit for it, or finds that both the user and its job references disappeared with no ordinary audit trail, that is a discrepancy (demo purge or out-of-band SQL) and a hard STOP. Identify these records by ID and audit trail only, never by the label.

Authority: [AGENTS.md](../../../AGENTS.md) §§3, 6, 8, 9, 13, 15; [DECISIONS.md](../../../DECISIONS.md); [PRODUCT_REQUIREMENTS.md](../../../PRODUCT_REQUIREMENTS.md); [API](../../../SERVORA_MED_API_DRAFT.md); [schema](../../../SERVORA_MED_SCHEMA_DRAFT.md); applicable feature contracts. This draft does not supersede accepted decisions or release implementation.

Evidence status: complete recursive Git tree (3,523 entries, not truncated) and targeted source, migrations, tests, contract and historical PR reads; pinned to baseline for current files. GitHub code search returned zero results with incomplete_results=true despite known positive matches; remote local workstation offline. **Preliminary source inventory, not an exhaustively closed transitive inventory.** Exact live release/schema, actual row counts, worker state and receipts, archive/restore state UNKNOWN. No DB access, SQL execution, build, test, new rendered evidence, deployment or production mutation. A complete checkout-wide source scan and catalog/relationship inventory on disposable PostgreSQL 17 are prerequisites to implementation approval; per-environment read-only census is a later operational gate. Never label historic test or screenshot evidence as current verification.

## 1. Historical decisions and architecture

| Evidence | Observed contract / consequence |
| --- | --- |
| [R1 #196](https://github.com/emrahozcelik/servora-med/pull/196), migration 034 | Six classified roots, safe preview. Existing rows received BUSINESS default; historical seeds were not inferred as DEMO. |
| [R2A #197](https://github.com/emrahozcelik/servora-med/pull/197), [R2B #198](https://github.com/emrahozcelik/servora-med/pull/198), 035 | Purge transaction, plan hash, technical receipts, audit attribution, admin UI. R2 product-facing PURGED tombstones are superseded. |
| [D0 #210](https://github.com/emrahozcelik/servora-med/pull/210), [D1 #211](https://github.com/emrahozcelik/servora-med/pull/211), [D1 contract](../../architecture/demo-dataset-creation-d1.md), 038 | Creation disabled by default, ADMIN only, deterministic clientActionId, transaction/organization lock, audit. One ACTIVE dataset per org at service level. |
| [D2 #220](https://github.com/emrahozcelik/servora-med/pull/220) | Capability-discovered UI, one-click 3/5/5/8 seed, confirmation, idempotency, disabled/forbidden/conflict/ambiguous response handling. |
| D3 | Exact standalone historical D3 decision/PR not established. Recover from git log/PR history in §7; do not invent it. [#224](https://github.com/emrahozcelik/servora-med/pull/224) separately adds Admin data-management hub; not presumed D3. |
| [D4 #226](https://github.com/emrahozcelik/servora-med/pull/226), 040, DECISIONS.md lines 1176–1189 | create → use → purge completely → recreate. Registry row absent after purge; minimal COMPLETED receipt may remain for retry, historical audit survives. Fail closed for PROCESSING or remaining roots. |
| [#229](https://github.com/emrahozcelik/servora-med/pull/229), [#231](https://github.com/emrahozcelik/servora-med/pull/231), [#232](https://github.com/emrahozcelik/servora-med/pull/232), [#233](https://github.com/emrahozcelik/servora-med/pull/233), [#288](https://github.com/emrahozcelik/servora-med/pull/288) | Personnel availability, cross-scope artifacts, follow-up provenance and effective legacy lineage, frozen-attempt classifier. Reuse safety evidence; do not assume old purge is a retirement engine. |
| [#467](https://github.com/emrahozcelik/servora-med/pull/467), [#485](https://github.com/emrahozcelik/servora-med/pull/485) | Development-only managed demo CLI; whole-unit delivery and demo-safe product rules. |
| [JOB-018 #576](https://github.com/emrahozcelik/servora-med/pull/576), [006/A #583](https://github.com/emrahozcelik/servora-med/pull/583) | Shared data scope on intervention read APIs, explicit supersession required. |
| [#589](https://github.com/emrahozcelik/servora-med/pull/589), [#590](https://github.com/emrahozcelik/servora-med/pull/590) | Both OPEN/unmerged at discovery; heads 631ea90d and fbcd58fb, respectively. 006/B includes selector and mobile strip improvements; SALE-003.1A adds migration 078 delivery predecessor and evidence markers. Reconcile resulting main and open changes; never revert either feature. |

D1 seeds 3 users (1 MANAGER, 2 STAFF, no ADMIN), 5 customers, 5 products and 8 jobs with a small child set; no initial calendar/messaging/push/realtime creation. Key standard-v1-clientActionId, seed demo-standard-v1. Flag disables only creation; list/detail/preview/purge remain. D4 replay can survive registry deletion. No flag-only "retirement."

## 2. Dependency map: observed sources and closure candidates

### 2.1 Durable database model

[034](../../../server/src/db/migrations/034_demo_data_foundation.sql), [035](../../../server/src/db/migrations/035_demo_data_purge_foundation.sql), [038](../../../server/src/db/migrations/038_demo_dataset_audit_types.sql), [040](../../../server/src/db/migrations/040_demo_lifecycle_simplification.sql), [041](../../../server/src/db/migrations/041_user_lifecycle_reconciliation.sql), [057](../../../server/src/db/migrations/057_sale_from_visit.sql), [071](../../../server/src/db/migrations/071_sale_standalone_and_delivery_link.sql).

Each of the six roots carries data_class NOT NULL DEFAULT BUSINESS, nullable demo_dataset_id, paired BUSINESS/null vs DEMO/non-null CHECK, tenant+dataset FK RESTRICT, partial DEMO index. Names follow <table>_data_class_check, <table>_demo_dataset_fk, <table>_demo_dataset_idx.

| Root | Transitive relations / candidates for catalog verification |
| --- | --- |
| users | staff_profiles, manager hierarchy, customer assignment, sessions, processed_actions, notifications/push, audit actor, backup actor/owner, active responsibilities, weekly reports |
| customers | contacts, job/customer/visit origin, customer ownership, duplicate review/decisions, conversation, sales and reports |
| products | delivery and sale items, catalog/search, product snapshots and historical references |
| job_cards | source_job_card_id, sale_source_visit_id, delivery_source_sale_id, future delivery_predecessor_id, all child facts, requests/offers/revisions, report evidence, weekly reports |
| conversations | messages, participants, conversation_user_states, messaging activity, realtime JSON and notification payloads |
| calendar_events | activities, reminders, user references, job/source links, occupancy |

- demo_datasets: org/creator FKs, unique org/id and org/key, status/time and attribution checks, org/status index; 040 active-only status and creator attribution. Legacy purged_at and created_by_user_id_snapshot remain. D1 one-active guarantee is service-serialized; verify actual indexes, do not invent a uniqueness constraint.
- demo_dataset_purge_operations: org/client action unique, dataset lookup index, plan hash, PROCESSING/COMPLETED, response JSON, requesting actor snapshot, key/version and timestamps. 040 removes registry FK and normalizes completed receipts.
- audit_events: actor_user_id_snapshot, attribution CHECK and partial index originate in 035; 038/040/041 carry DEMO_DATASET, DEMO_DATASET_CREATED and DEMO_DATASET_PURGED vocabulary. **Keep historical audit event types, rows, metadata and actor snapshot infrastructure.** People repository line 428 uses actor snapshot for ordinary permanent user deletion. Demo-origin code does not mean demo-only security semantics.
- 057 job_cards_sale_fields_check contains data_class = BUSINESS; 071 evolves other sale link constraints. Verify deployed definition and remove only classification predicate; preserve every other predicate/FK/index and approved SALE lifecycle/quantity. Do not drop entire SALE CHECK.
- 043 explicitly permits authorized purge of immutable history as an exception. No global weakening of append-only history.
- New forward-only migration(s), numbered from actual catalog at implementation time (do not reserve 078/079 here). Never modify old migrations, historical hashes, use DROP CASCADE, or backfill/relabel BUSINESS. Catalog-derived schema compatibility/health stays intact.

### 2.2 Runtime and relationship graph

[app.ts](../../../server/src/app.ts#L578-L584) registers demo service and repository under admin prefix. [demo-data routes](../../../server/src/modules/demo-data/routes.ts) expose GET /api/admin/demo-datasets, GET /:datasetId, GET /:datasetId/preview, POST /api/admin/demo-datasets, POST /:datasetId/purge (same prefix). handlers validate UUID, exact query/body, clientActionId, planHash. service checks ADMIN, actor-derived tenant, opaque not-found and creation flag. types.ts defines DTO, plan, statuses and historical audit constants. [plan.ts](../../../server/src/modules/demo-data/plan.ts) hashes canonical exact identities, semantic edges, blockers and counts. [analyzer.ts](../../../server/src/modules/demo-data/analyzer.ts) computes ownership. [repository.ts](../../../server/src/modules/demo-data/repository.ts) owns transactions, locks, exact IDs, receipts, audit detachment, postconditions and create.

Analyzer scans roots plus staff_profiles, contacts, job_card_delivery_items, job_card_activity_logs, job_card_notes, job_card_meeting_details, job_action_locations, staff_confidential_notes, calendar_event_activity_logs, calendar_reminders, conversation_participants, conversation_user_states, messages, messaging_activity_logs, realtime_events, in_app_notifications, web_push_subscriptions, web_push_deliveries, sessions, processed_actions, audit_events, backup_runs, backup_policy and other dataset creators. Mixed ownership, cross-dataset/org references and worker claims can block. Repository executePlan lines 442–490 additionally deletes job_card_overdue_incidents, job_card_submission_episode_activations, job_card_lifecycle_intents, job_card_accountability_facts, job_card_schedule_revisions, job_card_assignment_history, job_card_early_start_authorizations, job_card_change_requests, job_card_assignment_offer_notifications and job_card_assignment_offers by job scope. Typed plan does not individually enumerate every one of these rows. Verify FK/cascade/trigger effects and semantic JSON references; inspect later sales, CRM and weekly report additions separately.

**Latent P1 STOP condition, not an observed live record:** analyzer lines 558–590 expands deterministic source_job_card_id lineage to legacy follow-ups persisted BUSINESS/null; repository lines 222–249 can delete these by ID. The owner's clarification says this situation does not occur in production. Nevertheless prove it in the census; legacy or ambiguous lineage must never be automatically purged. Independent BUSINESS rows always protected; do not infer from name/email/SKU/title/time or even a single graph edge that business-authored content is disposable. Mixed/unknown rows are a blocker. No planned production call to existing purge endpoint or CLI.

### 2.3 Business domain dependencies

| Area | Observed source / requirements |
| --- | --- |
| People | [repository](../../../server/src/modules/people/repository.ts) 149–312 and 428; service/types, web/services/people-api.ts. DEMO_USER and DEMO_USER_DELETE_FORBIDDEN; dataset creator lookup; preserve SELF, LAST_ADMIN, HAS_BUSINESS_HISTORY, HAS_ACTIVE_RESPONSIBILITIES, ordinary offboarding, sessions, audit. |
| Customers/contacts | CRM repository token scan no direct classification match; analyzer and data-management counts do depend on class. Catalog-check assignment, contact, duplicate decisions, historical visits, sale and report refs. Preserve Müşteriler 2.0 and duplicate rules. |
| Products | [handlers](../../../server/src/modules/products/handlers.ts), repository line 129, types, web/services/products-api.ts: optional dataClass=BUSINESS filter. Preserve tenant, active status, pagination, search, deletion/inactivation and reference protection. |
| JobCards | [service](../../../server/src/modules/job-cards/service.ts) 537–546, 2942–2944, 3075–3078, 3228–3303, 3336–3364, 8123–8130; repository 4059–4076, 5356–5374. Manual/auto follow-up and JOB-009 replacement provenance; delivery class-aware eligibility. Remove only demo-specific parts after zero proof; retain scheduling, source links, eligibility, lifecycle, quantity, idempotency and approvals. |
| SALE | [sale-policy](../../../server/src/modules/job-cards/sale-policy.ts), sale-service.ts, sale-repository.ts, sale-reader.ts: BUSINESS visit/customer/product eligibility; 057 CHECK. Preserve completed-visit/customer/contact/status/role/approval rules, independent sale and linked delivery (SALE-002/003). |
| Calendar | analyzer events/reminders; calendar repository token scan no direct class match. Preserve SCH-001, occupancy, timezones, slots and worker claims. |
| Messaging | analyzer conversation/message/state/participants/realtime; messaging repository token scan no direct class match. Preserve MOD-004 runtime toggle/access port, sender attribution and private/tenant scope. Never delete a mixed thread. |
| Auth/realtime/notifications | analyzer sessions, processed_actions, push, notifications, realtime. Preserve auth/KDF, RBAC, outbox claims, dedup/replay, worker logic; no blanket queue clear. |
| Other reports | reports/repository.ts and business-trend.ts had no direct classification predicate in inspected matches. Compare all existing reporting results; preserve REPORT-002, OVR-6/7, weekly reports and attribution. |
| PRODUCT_DEMO | Legitimate product demonstration engagement_kind (job-cards/types.ts and sale-policy.ts). **NOT managed DEMO dataset.** Keep real customer visit type, labels, reports and tests. |

### 2.4 JOB-018 and Connected Workflows

[JOB-018](../../../DECISIONS.md#job-018--intervention-operations-report-rescue-006a), [report contract](../../features/intervention-operations-report.md), API § intervention reads. Main contains 006/A server contract ALL (default) / BUSINESS / DEMO; 006/B frontend on #589. [intervention-data-scope.ts](../../../server/src/modules/job-cards/intervention-data-scope.ts) shared enum/parser/SQL predicate; intervention-queue, -history, -tracking and -operations-report services and repositories use it in query, DTO, SQL and cursor. Report repository lines 211, 242–243 also uses data_class and demo_dataset_id equality to prove replacement continuity. Preserve exact source relation and same-org evidence; do not substitute proximity or weaken C2 validation.

End state one operational data universe; no selector, class label, URL/query, filter state or DTO scope. Propose versioned transition for cached clients/cursors: never reinterpret DEMO as ALL/BUSINESS; fail closed with a clear restart; temporary ALL/BUSINESS alias only after zero proof and with bounded removal (owner decision). Keep queue risk ordering, C1/C2/C3, JOB-012/015/016/017, JOB-018 report units, range, snapshot/detail cohort, no-store, 409 restart, invalidation exclusions, empty denominators, report links/return context. Remove class condition only with equivalence tests. Amend accepted JOB-018 decision and owning feature/API contracts explicitly at approved implementation, not silently in this draft.

Preserve #589 UI-01 tab/filter single strip and intentional horizontal scroll/affordance; do not replace with stacked controls or undo first action visibility at 390×844. Follow [Connected Workflows UI gate](../../features/connected-workflows-ui-acceptance.md), UI-001/003/005/007, DESIGN.md and PRODUCT.md. Scope removal is not a redesign of the report or recovery workflows.

### 2.5 Product surface, configuration and CLI

- web/src/settings/DemoDataPage.tsx (849 lines); web/src/services/demo-data-api.ts; web/src/settings/SettingsPages.tsx card and copy; web/src/settings/DataManagementPage.tsx demo summary card/link; web/src/services/data-management-api.ts parser; server/src/modules/data-management/{repository,types,service,routes}. Remove demo card, count, route and copy while retaining general data management (counts for normal customers, contacts, products, personnel). No removal of backup screen or ordinary domain deletion tools.
- web/src/AppRouter.tsx lazy route; web/src/paths.ts settingsDemoData = /settings/data-management/demo-data; web/src/shell/route-access.ts, route-identity.ts; inspect navigation, links, route ancestry, permissions and lazy/bundle tests. Old deep link should land in an intentional not-found or safe settings destination, never an active destructive route.
- server/src/config.ts demoDataCreationEnabled and demoDatasetCreation capability, server/src/modules/capabilities/{types,service}. Remove flag/capability/config/docs and all client parsers only after write closure; inspect .env examples, release env validation, staging and deployment docs. No change to generic role/auth or installation module registry; demo-data is not a new optional module.
- server/src/db/demo-dev.ts, demo-dev-guard.ts, server/package.json demo:dev; README and ops/examples/servora-med.env.example. Retire managed CLI. No replacement production utility or hidden admin endpoint. Ordinary db:seed:dev (server/src/db/seed-dev.ts) is separate and creates local reference data historically classed BUSINESS; never classify by names. Preserve bootstrap/test infrastructure; owner to decide whether nonessential sample-data part of developer seed should also retire or move to test-only harness. Real scenario data via ordinary UI/API in isolated env.
- Historical documentation and evidence retained: D1 contract, docs/evidence/r2b-demo-data, docs/demo-visual, PR history. Mark historical/superseded in current owning docs, do not erase old evidence.

## 3. Risk register

| Severity | Risk | Required mitigation |
| --- | --- | --- |
| P1 | Silent BUSINESS conversion by dropping classification before proof; old purge deletes legacy BUSINESS lineage | Zero-demo census first, fail closed. No purge on expected production path; discrepancy requires separate approval. |
| P1 | Cascade/mixed dependencies delete or modify protected business rows | Full FK/trigger/JSON closure, exact protected-row comparison; no broad delete, reparent, null, truncate or DROP CASCADE. |
| P1 | Audit event or actor attribution loss | Retain historical audit rows/types/snapshot and general user deletion invariants; compare exact audit records. |
| P1 | Old writers/worker claim/restore reintroduce demo after census | Fence writers and compatible releases; final transaction-time recheck; pre-retirement dumps restore only through compatible release and repeat zero gate. |
| P2 | Sale CHECK removed wholesale or continuity proof weakened | Surgical constraint replacement; preserve SALE and JOB-018 predicates/invariants with PostgreSQL tests. |
| P2 | #589 or #590 regression, stale scope cursors broaden access | Reconcile current main, version/reject old cursors, no access widening, preserve UI and delivery chain evidence. |
| P2 | Removing fixtures/guards breaks CI or permits tests on production | Separate product demo code from synthetic fixture and generic isolation guards; maintain TEST_DATABASE_URL fail-closed. |
| P2 | Dropped receipts or old backup schema incompatible | Owner disposition for receipts, preserve audit, verified release/restore rehearsal, forward-only recovery. |

## 4. Safe data transition: expected zero path (owner clarification)

1. **Discovery only**: establish environment identity, exact deployed release/catalog and org scope without credentials in evidence. Read-only PostgreSQL catalog inventory of columns, defaults, constraints, indexes, triggers, views, functions, FKs (including all incoming references and delete action); inspect semantic UUIDs in JSON, source IDs, dedup keys and external artifacts. Build table/edge manifest, explicit exclusions and tests; compare against application source and migration catalog.
2. **Read-only per-environment census** (separately authorized): enumerate every org; count roots grouped by data_class, non-null demo_dataset_id, invalid pairings, orphans, active registry, receipt states, historical audit types/actor snapshots; legacy effective follow-up lineage and independently derived sale/delivery/conversation/calendar/notification relationships; identify pending claims, cross-org/mixed references. Evidence contains counts, IDs only in restricted manifest, no names/PII/passwords. Owner expects zero demo roots, registry and demo-derived job data in production. Historical audit/receipts may exist even when roots zero; report separately, not a reason to remove audit. Existing BUSINESS rows stay untouched. Report owner-declared ordinary test records (§0 clarification 2) as a separate line: their data_class/demo_dataset_id, lifecycle state (deactivated/cancelled/invalidated) and the ordinary audit events (USER_DEACTIVATED/USER_DELETED, job cancel/invalidate). They count as BUSINESS and are left unchanged; only a demo link or an unexplained disappearance makes them a discrepancy.
3. **If discrepancy**: STOP. Do not purge anything, map DEMO → BUSINESS, patch class or create quarantine by mutating live records. Present exact evidence and separately approved remediation or isolated archival plan. Dev/staging may be disposable only after target and data ownership proven and authorized; do not touch production backup/live shared DB. No general production data-purge implementation in DEMO-RETIRE.
4. **After approved implementation**: creation closed and old binaries/CLI cannot write demo; maintain compatibility for a bounded transition. Before schema drop obtain verified encrypted backup and isolated restore rehearsal, record source/release/schema and retention. Quiesce/guard writes with approved operations protocol. Recheck zero roots/datasets/ambiguous edges, no PROCESSING receipts and approved disposition of COMPLETED receipts *inside* the destructive DDL gate under appropriate locks/isolation; fail on unexpected state. No implicit defaults converting records. DDL explicit dependencies in correct order, no data DELETE/UPDATE in expected zero path; preserve all non-demo column values and key sets including audit. New audit event types only if separately approved, not required to invent them here.
5. **Verification**: compare protected counts/PK sets and canonical content hashes (excluding retired columns, and any separately approved technical metadata), FK checks, invariants and representative report results; do not rely on totals alone. Zero active product demo API/UI/runtime references, historical migration/evidence references expected. Compare old ALL/BUSINESS equivalence on verified all-business DB; test old DEMO scope rejected. Verify restore from pre-retire dump with matching historical release/catalog, then forward migration and zero gate; post-retire backup restore exact new release. Follow existing forward-only failure/recovery gates; no arbitrary schema downgrade or restore over live business writes.

Backup references: [backup/restore](../../operations/backup-restore.md), [backup recovery](../../operations/backup-recovery/README.md), [forward-only release](../../operations/forward-only-release.md), [restore service](../../../server/src/modules/backup/restore/service.ts), [restore postgres](../../../server/src/modules/backup/restore/postgres.ts). Restore checks archive migration history and release catalog. Do not rewrite historic backups, shorten retention, alter manifest/checksum, or bypass release identity. Restore rehearsal isolated and tested; old archives may retain obsolete schema and must not silently introduce demo into current runtime.

## 5. Open owner decisions (original recommendations; resolved in the reconciliation section)

| ID | Decision | Recommendation |
| --- | --- | --- |
| DR-D1 | Production discrepancy handling | Zero path only; unexpected rows stop and require a new decision, never auto-purge. Owner already states no demo data/history. Ordinary-workflow test records (staff + job created and later deleted through the application) are BUSINESS, not a discrepancy, and are out of DEMO-RETIRE scope; any cleanup of them would be a separate owner decision. |
| DR-D2 | Historical completed purge receipts | Preserve audit permanently under existing retention. If receipt count zero, drop empty receipt table at final migration; otherwise preserve exact technical evidence in existing approved archival mechanism before drop, owner/security approval and replay-window closure. Avoid new permanent product demo table. |
| DR-D3 | Old route/deep links and cached clients | Remove UI controls, return deliberate not-found/retired response or safe settings destination; don't keep hidden demo management capability. |
| DR-D4 | JOB-018 / product filter API compatibility | Temporary ALL/BUSINESS compatibility only after zero proof if needed, explicit contract and sunset; reject DEMO and invalidate stale cursors. Prefer coordinated client/server removal if no independent consumers. |
| DR-D5 | Non-managed development sample seed | Keep isolated test fixtures/bootstrap; remove only obsolete convenience sample-data behavior if owner confirms, no production data touch. |
| DR-D6 | Release sequence and environment gate | Implementation, any DB inventory access, production cutover separate explicit owner releases. Current Production HOLD. |

## 6. Proposed staged implementation (original plan; superseded by slices A/B above)

| Slice | Scope | Gate |
| --- | --- | --- |
| R0 — research | This draft; complete source/catalog closure, decisions, test matrix and current-main drift review | Owner reviews research and outstanding gaps; no implementation |
| R1 — safety/inventory | Only after approval: read-only census/manifest and tests on disposable PG17, catalog discovery; rehearse zero and discrepancy cases. No destructive production action | Complete dependency manifest + independent review; explicitly authorize any environment access |
| R2 — product surface/write closure | Retire managed create/CLI and product UI routes/settings cards/capability; coordinate cached clients. Preserve existing data class safeguards and report API until zero gate. Any temporary internal inventory path read-only and bounded; no hidden management UI | Tests for removed controls/routes/writes, normal modules, seven AppShell cases; separate compatibility plan |
| R3 — consumers and schema contract | After zero proof on target class, explicit JOB-018, sale, People, products, data-management and domain contract changes; forward migration with assert-zero and precise DDL; one compatible rollout plan for API/SQL/schema. No intermediate binary querying dropped fields | Old-head populated-business upgrade and empty replay; discrepancy rollback; protected-row and metric equivalence; restore rehearsal |
| R4 — final retirement review | Remove remaining demo runtime code and transient compatibility, obsolete scripts/flags, update current docs and archive historical provenance. Keep audit and fixtures. Exact-source verification and independent review | No live product-managed demo surface/refs, general safeguards remain, production still HOLD until explicit release |

R2/R3 order must be validated for rollout compatibility; do not deploy a binary referencing dropped columns. If zero cannot be proven, stop before weakening classification or user/product protections. No parallel destructive migrations. Rebase onto latest main and account for #589/#590; no undo of accepted UX/SALE work.

## 7. Closure procedure and acceptance matrix

Required before implementation GO: full git checkout at exact SHA, recursively search tracked source/docs/config/scripts/tests for demo_dataset, DemoDataset, data_class, dataClass, demoDatasetId, dataScope, data_scope, DEMO_USER, DEMO_DATA_CREATION_ENABLED, demo:dev, settingsDemoData, demoDatasetCreation, BUSINESS, DEMO and translated labels; review semantic equivalents, not only token hits. Classify every hit as retire, preserve, amend, historical, or unrelated (e.g. PRODUCT_DEMO). Trace imports, callers, DI wiring, API/query/DTO/URL/cache/permissions, SQL joins/filters, workers, restore, migrations and all transitive dependencies. Recover D3 provenance through git log/PR history. Produce exact file/symbol/line evidence and complete schema object/edge manifest with no unresolved references; use catalog introspection on disposable exact-head PostgreSQL 17; identify source-only checks and tests. Compare actual #589/#590 merged SHA, and update decision/acceptance mappings. Do not claim this closure is already done.

| Test family | Required evidence in implementation |
| --- | --- |
| Database | Historical migration chain immutable; clean install; upgrade exact old head with representative business data; assert-zero success; DEMO root/non-null/registry/legacy/mixed/PROCESSING receipt causes fail-closed no mutation; no orphan/DDL cascade; protected rows and audit content equal. |
| Old demo tests | server/tests/demo-data-{migration,purge-migration,lifecycle-migration,create-postgres,purge-acceptance-postgres,purge-postgres,postgres,routes,service,follow-up-provenance-postgres,effective-artifact-closure-postgres}.test.ts; demo-personnel-integration-postgres, demo-dev-guard, demo-database-guard. Retain historical migration evidence and adapt valuable negative/closure tests to retirement gate; remove runtime-feature-only tests only with equivalent safety proof. |
| Isolation | server/tests/support/demo-destructive-guard.ts and generic test preflight: protect actual DB, explicit TEST_DATABASE_URL, no fallback, isolated loopback PG17, exact catalog. Preserve synthetic fixtures and normal bootstrap; no production paths. |
| Domain / auth | People self/last-admin/history/responsibilities and audit actor snapshot; customer/contact duplicate/ownership; product reference/lifecycle; delivery quantity; SALE-002/003, follow-up/replacement, calendar/occupancy, notifications, messaging MOD-004 and roles/cross-org boundaries. PRODUCT_DEMO business engagement remains. |
| Report | server/tests/intervention-{queue,history,tracking,operations-report}* tests; prior ALL/BUSINESS exact cohorts on zero DB, C1/C2/C3 and continuity, report rates/empty denominator, invalidated rows, snapshots/ranges/cursors/restart, queue ordering, dense 31-day query profile, other reports unchanged. |
| Frontend | web/tests/demo-data-api.test.ts and demo-data-page.test.tsx, data-management, settings, router/access/identity/navigation, bundle split, capabilities, reports and intervention tests. Retire obsolete R2B acceptance runner web/scripts/r2b-demo-data-acceptance.mjs and web/package.json command only after preserving historical evidence. Preserve ordinary browser fixtures; assert retired controls absent and all normal surfaces work. |
| Visual | Actual React AppShell with production CSS, deterministic isolated synthetic data, baseline vs head, 320×800, 390×844, 768×1024, 1440×900, 200% text, 400% reflow, reduced motion. Verify intentional strip scroll, first action on standard phone, 44px targets, keyboard/focus, no overflow, recovery drawer/pending/unknown/receipts, date and report context, ADMIN/MANAGER/STAFF. Follow UI gate, exact SHA evidence and independent review. |
| Operations | Pre/post encrypted backup verified, restore in isolated target with matching release and historical migration chain, zero gate after old restore, schema compatibility/health/release identity, no rollback of live writes, no env/secrets exposure. |
| CI | AGENTS.md §9: server build/tests, web build/tests and existing normal hosted CI exact head; main CI/release package only after separately approved merge; no bypass. Evidence not executed here. |

Historical proof of existing purge safety: [demo-data-purge-acceptance-postgres](../../../server/tests/demo-data-purge-acceptance-postgres.test.ts) tests full graph and exact business sentinels, stale plans, atomic rollback, concurrency and blockers. [effective artifact closure](../../../server/tests/demo-data-effective-artifact-closure-postgres.test.ts) proves deterministic legacy follow-up cases; no inference that such records exist in production. [report tests](../../../server/tests/intervention-operations-report-postgres.test.ts) cover scope, consistency and continuity. Existing R2B evidence preserved, not re-run.

## 8. Definition of done and non-goals

Final product: no managed demo dataset creation/list/preview/purge, settings card/route, demo classification filters, runtime class/dataset fields, demo flag/capability or managed CLI; no active registry/receipt table unless a separately approved unresolved retention decision blocks final retirement. Historical migration files, legitimate PRODUCT_DEMO engagement, audit vocabulary/records/attribution, normal business functionality and automated synthetic tests remain. Historical docs/evidence can still mention demo; zero string matches is not success criteria. No production deployment or data deletion is authorized. **This research PR stays draft; incomplete inventory and D3 provenance must be closed before implementation owner GO. Production HOLD.**
