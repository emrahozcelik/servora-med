# Servora-Med Schema Draft

> **Authority scope:** retained baseline data-model contract with accepted
> amendments. This is not an executable schema or a complete current migration
> inventory. Read the latest [DECISIONS.md](DECISIONS.md) records, especially
> SALE-QTY-001, and the [Sale quantity amendment](docs/features/visit-to-sale/integer-quantity-policy.md).
> The exact release's `MigrationCatalog` and migration SQL define the executable
> schema. Preserve baseline rules unless an accepted decision explicitly amends them.

> Date: 2026-07-10  
> Status: Living schema contract; implemented incrementally through slice migrations
> Responsibility: Data model, database constraints, and persisted invariant SSOT

Product behavior is defined in `PRODUCT_REQUIREMENTS.md`. Architecture boundaries are defined in `SERVORA_MED_ARCHITECTURE_PLAN.md`. API JSON uses camelCase; database columns use snake_case.

## 1. Global Data Rules

- PostgreSQL 16 or newer
- UUID primary keys generated with `gen_random_uuid()`
- `TIMESTAMPTZ` for instants; `DATE` only for date-only business values
- Product-delivery quantity uses `NUMERIC(12,3)` and must be greater than zero;
  the API writer accepts whole units only (DELIVERY-QTY-001), while historical
  fractional rows stay stored and readable. Sale quantity follows the separate
  accepted SALE-QTY-001 amendment linked above.
- Money fields do not exist in the MVP delivery model
- Business history uses status-based deactivation or append-only records instead of hard deletion
- `organization_id` is an ownership boundary even though V1 runs one organization
- Critical multi-row mutations and their activity events use one transaction
- Applied migrations are never edited

## 2. Controlled Vocabularies

### user_role

```text
admin | manager | staff
```

### customer_type

```text
clinic | hospital | dealer | company | other
```

### customer_status

```text
prospect | active | inactive
```

### job_card_type

```text
PRODUCT_DELIVERY | GENERAL_TASK | SALES_MEETING
```

Quote and collection types are outside MVP.

### job_card_status

```text
NEW | ACCEPTED | IN_PROGRESS | WAITING_APPROVAL | REVISION_REQUESTED | COMPLETED | CANCELLED
```

`PLANNED` is not an active status after migration 009. Legacy rows were remapped
`PLANNED -> NEW`. Historical `JOB_PLANNED` activity events remain readable.

### job_card_priority

```text
low | normal | high | urgent
```

### delivery_purpose

```text
SALE | SAMPLE | CONSIGNMENT | RETURN | OTHER
```

### activity_event_type

```text
JOB_CREATED
JOB_ASSIGNED
JOB_PLANNED
JOB_ACCEPTED
JOB_STARTED
JOB_SUBMITTED_FOR_APPROVAL
JOB_APPROVED
JOB_REVISION_REQUESTED
JOB_RESUMED
JOB_CANCELLED
JOB_FIELDS_UPDATED
DELIVERY_ITEM_ADDED
DELIVERY_ITEM_UPDATED
DELIVERY_ITEM_REMOVED
NOTE_ADDED
MEETING_DETAILS_UPDATED
JOB_APPROVAL_WITHDRAWN
```

### idempotency_status

```text
processing | completed | failed
```

## 3. MVP Tables

### 3.1 organizations

One organization per V1 deployment.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| name | VARCHAR(255) NOT NULL | |
| timezone | VARCHAR(64) NOT NULL | default `Europe/Istanbul` |
| is_active | BOOLEAN NOT NULL | default true |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

### 3.2 users

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| name | VARCHAR(255) NOT NULL | |
| email | VARCHAR(255) NOT NULL | normalized for login |
| password_hash | VARCHAR(255) NOT NULL | raw password never persisted |
| role | VARCHAR(20) NOT NULL | `user_role` check |
| must_change_password | BOOLEAN NOT NULL | default false |
| is_active | BOOLEAN NOT NULL | default true |
| version | INTEGER NOT NULL | default 1; optimistic concurrency |
| last_login_at | TIMESTAMPTZ NULL | |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

Constraints and indexes:

- unique index on `lower(email)` for unambiguous V1 email login
- index on `(organization_id, role)`
- partial index on `(organization_id)` where `is_active = true`

### 3.3 sessions

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| user_id | UUID NOT NULL | FK to users |
| token_hash | VARCHAR(255) NOT NULL | unique; raw token never persisted |
| expires_at | TIMESTAMPTZ NOT NULL | |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| revoked_at | TIMESTAMPTZ NULL | set by logout or forced revoke |

Indexes:

- unique on `token_hash`
- index on `user_id`
- index on `expires_at` for cleanup

### 3.4 staff_profiles

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| user_id | UUID NOT NULL | FK to users; unique |
| title | VARCHAR(255) NULL | |
| phone | VARCHAR(50) NULL | |
| region | VARCHAR(100) NULL | |
| manager_user_id | UUID NULL | FK to users |
| version | INTEGER NOT NULL | default 1; optimistic concurrency |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

Profile lifecycle follows `users.is_active`. No duplicate active flag, internal notes, or undefined target value is stored. Profile user and optional manager must belong to the same organization; the user must have role `STAFF`, and the manager must be an active `MANAGER` according to backend invariants.

### 3.5 audit_events

People, security, CRM, and Product administration use an audit stream separate from JobCard activity.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| actor_user_id | UUID NOT NULL | same-organization FK to users |
| subject_type | VARCHAR(40) NOT NULL | `USER`, `STAFF_PROFILE`, `CUSTOMER`, `CONTACT`, or `PRODUCT` |
| subject_id | UUID NOT NULL | audited subject identifier |
| event_type | VARCHAR(80) NOT NULL | canonical People, CRM, or Product audit event |
| old_value | JSONB NULL | safe changed fields only |
| new_value | JSONB NULL | safe changed fields only |
| metadata | JSONB NOT NULL | default empty object |
| created_at | TIMESTAMPTZ NOT NULL | default now |

Passwords, password hashes, temporary passwords, tokens, cookies, and session identifiers are forbidden in audit payloads.

Canonical CRM audit events are:

```text
CUSTOMER_CREATED
CUSTOMER_FIELDS_UPDATED
CUSTOMER_ASSIGNEE_CHANGED
CUSTOMER_ACTIVATED
CUSTOMER_DEACTIVATED
CONTACT_CREATED
CONTACT_FIELDS_UPDATED
CONTACT_MADE_PRIMARY
CONTACT_ACTIVATED
CONTACT_DEACTIVATED
```

Canonical Product audit events are:

```text
PRODUCT_CREATED
PRODUCT_FIELDS_UPDATED
PRODUCT_ACTIVATED
PRODUCT_DEACTIVATED
```

### 3.6 customers

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| name | VARCHAR(255) NOT NULL | |
| customer_type | VARCHAR(30) NOT NULL | `customer_type` check |
| tax_number | VARCHAR(50) NULL | normalized; unique per organization when present |
| phone | VARCHAR(50) NULL | |
| email | VARCHAR(255) NULL | |
| city | VARCHAR(100) NULL | |
| district | VARCHAR(100) NULL | |
| address | TEXT NULL | |
| assigned_staff_user_id | UUID NULL | FK to users |
| status | VARCHAR(20) NOT NULL | `customer_status` check |
| version | INTEGER NOT NULL | default 1; optimistic concurrency |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

Customer lifecycle has one source: `status`. There is no second `is_active` field.
Customer tax numbers are normalized before persistence and unique per organization when present. Customer references use composite organization-scoped foreign keys.

Indexes:

- `(organization_id, name)`
- `(organization_id, assigned_staff_user_id)`
- `(organization_id, status)`

### 3.7 contacts

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| customer_id | UUID NOT NULL | FK to customers |
| name | VARCHAR(255) NOT NULL | |
| title | VARCHAR(255) NULL | |
| phone | VARCHAR(50) NULL | |
| email | VARCHAR(255) NULL | |
| is_primary | BOOLEAN NOT NULL | default false |
| is_active | BOOLEAN NOT NULL | default true |
| version | INTEGER NOT NULL | default 1; optimistic concurrency |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

The contact and its customer must belong to the same organization through a composite foreign key. At most one active primary Contact may exist per Customer, enforced by a partial unique index on `(organization_id, customer_id)` where `is_primary = true` and `is_active = true`.

### 3.8 products

Informational catalog only; no stock, accounting, pricing-engine, or ERP-master behavior.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| sku | VARCHAR(100) NULL | optional; duplicates allowed; no case conversion |
| name | VARCHAR(255) NOT NULL | |
| brand | VARCHAR(100) NULL | |
| category | VARCHAR(100) NULL | simple MVP text |
| model | VARCHAR(100) NULL | |
| unit | VARCHAR(30) NULL | optional informational text; no default |
| default_price | NUMERIC(12,2) NULL | null or non-negative reference only; API `referencePrice` |
| is_active | BOOLEAN NOT NULL | default true |
| version | INTEGER NOT NULL | default 1; optimistic concurrency |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

There is no SKU uniqueness or format constraint. Product name may also repeat. Optional
text is trimmed by the service and empty values are persisted as `NULL`.

Product-level lot, serial, and expiry requirement flags are not part of MVP.

### 3.9 job_cards

Optimistic concurrency column:

```text
version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
```

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| type | VARCHAR(40) NOT NULL | `job_card_type` check |
| status | VARCHAR(30) NOT NULL | default `NEW`; status check |
| version | INTEGER NOT NULL | default 1; greater than zero |
| title | VARCHAR(255) NOT NULL | |
| description | TEXT NULL | |
| customer_id | UUID NULL | FK to customers |
| contact_id | UUID NULL | composite organization-scoped FK to contacts |
| assigned_to | UUID NOT NULL | FK to users |
| created_by | UUID NOT NULL | FK to users |
| priority | VARCHAR(20) NOT NULL | default `normal` |
| due_date | DATE NULL | |
| planned_at | TIMESTAMPTZ NULL | legacy only; not written by new code |
| scheduled_at | TIMESTAMPTZ NULL | canonical planned work instant |
| accepted_at | TIMESTAMPTZ NULL | set on `ACCEPT_ASSIGNMENT` or self-create |
| accepted_by | UUID NULL | org-scoped FK to users; cleared on acceptance invalidation |
| started_at | TIMESTAMPTZ NULL | |
| staff_completed_at | TIMESTAMPTZ NULL | approval-submission time |
| staff_completed_by | UUID NULL | FK to users |
| staff_completion_note | TEXT NULL | |
| manager_approved_at | TIMESTAMPTZ NULL | |
| manager_approved_by | UUID NULL | FK to users |
| manager_approval_note | TEXT NULL | |
| revision_requested_at | TIMESTAMPTZ NULL | |
| revision_requested_by | UUID NULL | FK to users |
| revision_reason | TEXT NULL | |
| cancelled_at | TIMESTAMPTZ NULL | |
| cancelled_by | UUID NULL | FK to users |
| cancel_reason | TEXT NULL | |
| follow_up_cycle_end_reason | VARCHAR(40) NULL | JOB-009, migration `062`: `NOT_INTERESTED`, `WORKS_WITH_COMPETITOR`, `CUSTOMER_INACTIVE`, `DUPLICATE_RECORD` or `OTHER`; allowed only on a cancelled `SALES_MEETING` / `FOLLOW_UP` JobCard (check constraint) |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

Indexes:

- `(organization_id, status)`
- `(organization_id, assigned_to, status)`
- `(organization_id, type, status)`
- `(organization_id, customer_id)`
- `(organization_id, contact_id)`
- partial `(organization_id, due_date)` for active statuses
- `(organization_id, created_at DESC)`

Persisted integrity:

- `version > 0`
- `ACCEPTED` requires both `accepted_at` and `accepted_by`
- `COMPLETED` requires manager approval identity and time
- `WAITING_APPROVAL` requires staff submission identity and time
- `REVISION_REQUESTED` requires a non-empty revision reason
- `CANCELLED` requires cancellation identity, time, and reason according to command policy

The service remains responsible for transition order, authorization, type-specific submit requirements, and immutable-state rules.

### 3.10 job_card_delivery_items

Only `PRODUCT_DELIVERY` JobCards can own delivery items.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| job_card_id | UUID NOT NULL | FK to job_cards; delete restricted |
| product_id | UUID NOT NULL | FK to products |
| delivery_purpose | VARCHAR(20) NOT NULL | `delivery_purpose` check |
| delivered_at | TIMESTAMPTZ NULL | actual delivery time; nullable before submission |
| quantity | NUMERIC(12,3) NOT NULL | check greater than zero; API input is whole-unit only (DELIVERY-QTY-001) |
| unit | VARCHAR(30) NULL | optional product snapshot; no invented default |
| product_name_snapshot | VARCHAR(255) NOT NULL | |
| product_sku_snapshot | VARCHAR(100) NULL | |
| product_model_snapshot | VARCHAR(100) NULL | |
| lot_no | VARCHAR(100) NULL | optional |
| serial_no | VARCHAR(100) NULL | optional |
| expiry_date | DATE NULL | optional |
| delivery_note | TEXT NULL | |
| sort_order | INTEGER NOT NULL | default 0 |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

Indexes:

- `(job_card_id, sort_order)`
- `(organization_id, job_card_id)`
- `(organization_id, product_id, delivered_at)`
- `(organization_id, delivery_purpose, delivered_at)`

There are no unit-price, discount, line-total, stock-movement, invoice, or payment fields.

### 3.11 job_card_notes

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| job_card_id | UUID NOT NULL | FK to job_cards |
| author_id | UUID NOT NULL | FK to users |
| note | TEXT NOT NULL | non-empty after trim |
| created_at | TIMESTAMPTZ NOT NULL | default now |

Notes are append-only through the MVP application contract. Public routes, service and
repository surfaces expose no note update/delete operation, and the UI exposes no such
control. This does not claim physical immutability for controlled database maintenance;
no mutation-prevention trigger is required. Product Delivery and General Task preserve the
existing note policy. Sales Meeting note writes are service-guarded to `IN_PROGRESS` and
`REVISION_REQUESTED`; persisted notes remain readable in review and terminal states without
changing JobCard version or unlocking commercial fields.

### 3.12 job_card_activity_logs

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| job_card_id | UUID NOT NULL | FK to job_cards |
| actor_id | UUID NULL | FK to users; null for system actor |
| event_type | VARCHAR(50) NOT NULL | canonical activity check |
| old_value | JSONB NULL | |
| new_value | JSONB NULL | |
| metadata | JSONB NULL | bounded event metadata |
| client_action_id | VARCHAR(255) NULL | correlation |
| created_at | TIMESTAMPTZ NOT NULL | default now |

Indexes:

- `(job_card_id, created_at, id)`
- `(organization_id, created_at DESC)`
- `(organization_id, event_type, created_at DESC)`

Application permissions expose no update or delete path.

### 3.13 processed_actions

Used only for critical business commands.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | |
| organization_id | UUID NOT NULL | FK to organizations |
| user_id | UUID NOT NULL | FK to users |
| client_action_id | VARCHAR(255) NOT NULL | |
| operation_key | VARCHAR(100) NOT NULL | canonical command name |
| status | VARCHAR(20) NOT NULL | idempotency status check |
| status_code | INTEGER NULL | |
| response_body | JSONB NULL | |
| error_code | VARCHAR(50) NULL | |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| completed_at | TIMESTAMPTZ NULL | |

Constraint: unique `(organization_id, user_id, client_action_id, operation_key)`.

Atomic sequence:

```text
insert processing claim
  -> execute service transaction and activity append
  -> store completed response
```

No business side effect occurs before the claim is secured.

## 4. Ownership Invariants

For every mutation, the authenticated organization must match all referenced records:

```text
job_card.organization_id
customer.organization_id
contact.organization_id
product.organization_id
delivery_item.organization_id
assigned_user.organization_id
actor.organization_id
```

The API never accepts organization ownership as a trusted client choice. Service validation is mandatory. Composite unique keys and foreign keys may reinforce ownership for relationships where the added constraint remains clear.

## 5. Domain Invariant Matrix

| Invariant | Protection |
| --- | --- |
| Staff cannot approve | service authorization and test |
| Approval only from `WAITING_APPROVAL` | transition service and test |
| Product delivery requires customer, assignee, valid items | transaction query and test |
| Delivery item requires purpose, delivered time, product, positive quantity | DB checks plus service (API input: whole units only) |
| Review-state commercial fields are immutable | service update policy |
| Completed and cancelled are immutable | service update policy |
| Revision requires reason | service plus persisted check |
| Lifecycle activity uses same transaction | service transaction test |
| Duplicate critical command is safe | processed-action unique claim |
| Stale JobCard update does not overwrite | atomic version predicate |
| Cross-organization reference is rejected | service plus selected composite constraints |
| Login email is unambiguous | global unique index on `lower(email)` |
| Controlled address allocation | `USER_OFFBOARDED.metadata.addressReservationVersion` must match the inactive Staff row version. Departure replaces the address immediately. `addressDigest` stores SHA-256 of the binary user UUID followed by lowercased UTF-8 email. Ordinary creation and imports check outstanding reservations. A conditional update matching both digest and version consumes it once. Creation and `USER_CREATED.metadata.reassignEmailFromUserId` commit with the update. |
| Stale Customer or Contact mutation does not overwrite | atomic version predicate |
| Customer assignee is active same-organization Staff | service validation under User lock |
| At most one active primary Contact exists | partial unique index plus transaction policy |
| Customer or Contact with active JobCards cannot deactivate | locked guard query and service test |
| Staff deactivation clears Customer assignments atomically | caller-owned People transaction plus CRM cleanup port |

Cross-module mutations use the lock order `users -> customers -> contacts -> job_cards`.
Multiple rows of the same type are locked in stable UUID order. Customer/Contact
lifecycle guards, JobCard relationship validation, and Staff-assignment cleanup reuse
the caller-owned transaction so the eligibility check cannot interleave with the write.

### Controlled ENG-B.1 one-off evidence

The candidate ledger adds `eng_one_off_plan_check` and extends the resolution
decision vocabulary. Its presence gates the isolated writer. Approval links
the typed request, confirmed proposal, approved schedule and child creation.
The immutable creation activity carries `engSource.kind = NON_ROUTINE`.
Manual side visits carry `manualFollowUp`. Replacements retain the original
source and record `replacesJobCardId`. The cancellation carries `engOneOff`.
A manual marker requires an exact completed `JOB_FOLLOW_UP_CREATE:<source>`
receipt for the same organization, actor, action ID and child. Cancellations
bind the completed intent and request hash, actor, version, reserved time,
reason note and receipt. A replacement must match its first schedule revision.
A one-off cancellation requires the JSON boolean `engOneOff: true` and no
`engCycle` key, including in base-table verification after restore.
The restore verifier checks the receipt, action, note and initial schedule
against base tables. No cycle row, membership, backfill or release migration
is required for these visits.

### Controlled ENG-B.1 visit cycles

The [pending ledger](server/pending/eng-b1.sql) runs in the isolated
installation on 088. An ACTIVE chain has version + 1 members. A terminal
decision increments the version without adding a member. ENDED has exactly
version members, no current card and a unique approval or cancellation
activity. A manager termination links the request, resolution and receipt.
JOB-009 links the authorized cancellation, reason, intent and receipt. The first approval can create an ended one-member cycle.
A marked cancellation must retain its membership even if restored evidence
views report success. The live and restore checks match the reason note and
reserved instant to the cancelled card.
Both deferred checks and restore verification compare GY successor times
with revision 1 (FOLLOW_UP_CREATE), even after later schedule changes.
GY has no prior proposal to preserve or shift. Both flags must be false.
Manager adjustment is false for an accepted end or automatic continuation,
true for a rescheduled continuation, and can be either for a rejected end.
The operational change flag must agree with the recorded change list.
The previous ACTIVE-only ledger (#836) remains readable and restorable.
GY requires the review schema (visit_cycles_review_end_unique and terminal
evidence columns) and runtime UPDATE on current_id, version, state and
end_activity_id. An old dump does not acquire this capability on restore.

Independent starts use the same controlled schema. The JOB_CREATED row
records the actor and client action ID. Its protected metadata holds
`engSource.kind = ROUTINE_START` and the normalized `independentRoutine`
command, including the reason and review ID. The INDEPENDENT_ROUTINE_START
receipt commits with that row. A successor's purpose comes from the creation
activity of visit_cycles.root_id. Creation, draft and submission alone add
no membership. The 088 installation follows retirement of managed demo
datasets in 080. No new columns, grants or data migration are needed.

Restore checks each independent creation and completed receipt in both
directions. Customer review runs the same check within that customer's scope.
The original command must reproduce the request hash, actor, action, card,
customer and creation evidence. Exactly one CREATE schedule row must exist
at revision 1, with the original actor, start and canonical meeting end.
Exactly one CREATE assignment must go from NULL to the original assignee
under the same actor. Both histories are scoped to the organization and
card. Subsequent rescheduling and reassignment leave the original evidence
intact. An older marked root with neither an independent command nor a
corresponding receipt retains its original semantics.

The pending `independent_routine_identity` trigger protects the organization,
card, customer, type, engagement kind, source and creator as soon as the
independent JOB_CREATED record exists. This also covers a writer running
without the ledger reader before the first approval. Unmarked cards keep
their existing rules. Before allowing shared writes on an older installation
or restored copy with independent roots, verify the trigger is installed and
enabled and validate the histories. Keep the guard during application rollback.
If it is absent, isolate that database from writers until it is protected.

## 6. Structured Sales Meeting

Migration `007_sales_meeting.sql` adds the third type, the fifteenth canonical activity
event `MEETING_DETAILS_UPDATED`, and this one-to-one detail table together:

```text
job_card_meeting_details
- job_card_id
- organization_id
- meeting_at
- outcome
- next_follow_up_at
- meeting_summary
```

`job_card_id` is the primary key. `(organization_id, job_card_id)` references the parent
JobCard ownership key with `ON DELETE RESTRICT`. Draft result fields are nullable;
`outcome`, when present, is one of `POSITIVE`, `FOLLOW_UP_REQUIRED`, `NO_DECISION`, or
`NOT_INTERESTED`. A summary is at most 4000 characters and contains at least one
non-whitespace character. A non-null `next_follow_up_at` requires a non-null
`meeting_at` and must be strictly later. The partial
`meeting_details_org_time_job_idx` indexes only rows with actual meeting time.

The database does not infer the parent type through a trigger. Create and mutation
services enforce that only `SALES_MEETING` owns a detail row, while PostgreSQL integration
tests protect the one-to-one, ownership, vocabulary, chronology, and migration rollback
contracts. `job_cards.version` remains the only concurrency version.

## 7. Development Seed and Production Bootstrap

Development and test reference data is loaded by:

```bash
npm run db:seed:dev
```

The command must refuse to run in production. It may create one organization, admin/manager/staff users, minimal customers, contacts, products, and representative JobCards.

Production creates the first admin through a separate bootstrap CLI or environment-controlled one-shot command. Known demo credentials are never installed by a production migration.

## 8. Migration Groups

Applied slice-aligned migrations:

The rows below preserve this draft's baseline 001–009 records. Additive
migrations 010–070 are owned by their accepted decision/feature records and the
exact release catalog; this draft does not restate them. The current head after
SALE-002 S1 is `071_sale_standalone_and_delivery_link`; SALE-002 S2 adds
`072_sale_submit_without_start` as the new head.

| Group | Content |
| --- | --- |
| `001_auth_foundation.sql` | organizations, users, sessions, auth indexes |
| `002_delivery_tracer.sql` | minimal customers, products, job_cards, delivery_items, activity, processed_actions |
| `003_people.sql` | user versions, organization timezone, staff_profiles, audit_events |
| `004_crm_contacts.sql` | versioned Customers, Contacts, JobCard Contact relationship, CRM indexes and audits |
| `005_product_catalog.sql` | nullable informational Product fields, Product versions/audits, duplicate SKU support, nullable delivery unit snapshots |
| `006_jobcard_workspace.sql` | application-contract append-only JobCard notes, workspace indexes, planned/started timestamp guards |
| `007_sales_meeting.sql` | Sales Meeting type/event vocabularies, one-to-one structured results, constraints and report index |
| `008_meeting_approval_withdrawal.sql` | additive `JOB_APPROVAL_WITHDRAWN` activity constraint value |
| `009_job_acceptance_and_scheduling.sql` | `ACCEPTED` status, `accepted_at`/`accepted_by`/`scheduled_at`, `JOB_ACCEPTED`, nullable delivery `delivered_at`, legacy `PLANNED -> NEW` |
| `071_sale_standalone_and_delivery_link.sql` | SALE-002 S1: replaces `job_cards_sale_source_present_check` with "only a SALE may carry a source"; adds the nullable, non-self `delivery_source_sale_id` same-organization FK restricted to `PRODUCT_DELIVERY`, excludes a sale-linked follow-up child, and creates the partial unique `job_cards_one_delivery_per_sale_idx`; makes the three required sale-source snapshots nullable and adds the all-or-none `job_card_sale_details_source_shape_check`; adds assignment-offer reason `SALE_APPROVAL` and activity event `SALE_DELIVERY_CREATED`. Additive, no DML/backfill; the one-active-sale-per-visit index is unchanged. |
| `072_sale_submit_without_start.sql` | SALE-002 S2 / R9 (accepted Q1): relaxes 006's `job_cards_started_status_timestamp_check` so a `SALE` may reach `IN_PROGRESS`/`WAITING_APPROVAL`/`REVISION_REQUESTED`/`COMPLETED` without a `started_at` (the sale may be submitted from `ACCEPTED` without `START`; the accountability facts stay the evidence and nothing is fabricated). Additive and weaker: every existing row still satisfies it; no DML/backfill. `HEALTH_SCHEMA_VERSION` moves to `072_sale_submit_without_start`. |
| `078_sale_delivery_attempt_foundation.sql` | SALE-003.1A: adds the nullable, non-self `delivery_predecessor_id` same-organization FK (only on a sale-linked `PRODUCT_DELIVERY`) with the partial unique indexes `job_cards_one_successor_per_delivery_idx` (no fork) and `job_cards_one_root_delivery_per_sale_idx` (one root per sale); adds the write-once delivery evidence marker `delivery_evidence` (`DECLARED`/`UNVERIFIABLE`), `delivery_evidence_source`, `delivery_evidence_occurred_at` and `delivery_evidence_recorded_at` with the all-or-none, type/source-paired `job_cards_delivery_evidence_shape_check`; adds assignment-offer reason `SALE_DELIVERY_ATTEMPT`. Additive, no DML/backfill, no triggers; 071 and `job_cards_one_delivery_per_sale_idx` are unchanged. The marker is written only by the repository's `markDeliveryEvidence` (item delivery time, delivery submission) and by the re-runnable `sale-delivery-evidence:verify` job for legacy sale-linked deliveries; a NULL marker on an unlinked legacy delivery means "not evaluated". |
| `079_sale_delivery_attempts_writer.sql` | SALE-003.1C (M2): fails with a clear error when any sale already has more than one linked delivery whose status is not `CANCELLED`/`INVALIDATED`; then, in the same transaction, drops 071's `job_cards_one_delivery_per_sale_idx` and creates the partial unique `job_cards_one_open_or_completed_delivery_per_sale_idx` on `(organization_id, delivery_source_sale_id)` where `delivery_source_sale_id IS NOT NULL AND status NOT IN ('CANCELLED','INVALIDATED')`. A sale may now carry a chain of attempts (078's no-fork and one-root indexes still hold) with at most one open or completed attempt. No DML/backfill; 071 and 078 are unchanged. Writer: `POST /api/job-cards/:id/delivery-attempts` behind `SALE_DELIVERY_ATTEMPTS_ENABLED` (default off). |
| `080_demo_data_retirement.sql` | DATA-001 slice B (`DECISIONS.md` DATA-001, B-D5): forward-only retirement of the managed demo data schema. Locks the affected tables, then aborts without any change unless `DEMO`-classified rows, rows carrying a demo dataset id, `demo_datasets` rows and `demo_dataset_purge_operations` receipts are all zero; never deletes, updates or reclassifies a row. Recreates `job_cards_sale_fields_check` with the same predicates as 057 minus the classification one, drops `customers_duplicate_source_idx` (059; unpredicated it equals the unique `customers_organization_id_id_key`, which now serves the duplicate scan), then drops every demo partial index, FK, class check and the `demo_dataset_id`/`data_class` columns of `users`, `customers`, `products`, `job_cards`, `conversations` and `calendar_events`, and finally `demo_dataset_purge_operations` and `demo_datasets` by name. No `CASCADE`, no DML. Historical migrations and the `DEMO_DATASET*` audit vocabulary stay. `HEALTH_SCHEMA_VERSION` moves to `080_demo_data_retirement`. |
| `081_user_avatars.sql` | PEOPLE-001 slice B (`DECISIONS.md` PEOPLE-001): adds the per-user profile photo table `user_avatars` (`user_id` PK, `organization_id` + `user_id` FK to `users` with `ON DELETE CASCADE`, `content_type` restricted to `image/webp`/`image/jpeg`, `image BYTEA` with `byte_size BETWEEN 1 AND 204800 AND byte_size = octet_length(image)`, lowercase 64-hex `sha256`, timestamps). Additive, no DML/backfill. Widens `audit_events_event_type_check` (061 definition) with `USER_AVATAR_SET` and `USER_AVATAR_REMOVED`. `HEALTH_SCHEMA_VERSION` moves to `081_user_avatars`. |
| `082_past_meeting_recovery.sql` | PM past-meeting recovery PR-1 (`docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md` §3): adds nullable `job_cards.retrospective_recorded_at`, widens `job_cards_started_status_timestamp_check` (072 definition) to exempt `retrospective_recorded_at IS NOT NULL`, and adds `job_cards_retrospective_record_check` (`retrospective_recorded_at IS NULL OR (type = 'SALES_MEETING' AND started_at IS NULL)`); adds nullable `job_card_change_requests.reported_meeting_at`, widens `job_card_change_requests_resolution_check` (077 definition) with `MEETING_HELD`, and adds `job_card_change_requests_meeting_held_check` (null-safe `MEETING_HELD <=> reported_meeting_at IS NOT NULL AND resolved_at IS NOT NULL AND reported_meeting_at <= resolved_at`); widens `job_card_activity_logs_event_type_check` (071 definition) with `JOB_PAST_MEETING_RECORDED` and `job_card_lifecycle_intents_command_check` (065 definition) with `RECORD_PAST_MEETING`; fails closed on prior-definition drift. Additive, no DML/backfill. `HEALTH_SCHEMA_VERSION` moves to `082_past_meeting_recovery`. |

Applied migrations 001–008 are immutable. Migration 009 is additive for acceptance and
scheduling. Reports and General Task required no dedicated schema migration beyond the
shared JobCard engine.

### 8.1 MOD-002 installation operator and module state (migration 074)

Migration `074_installation_operator_and_module_state.sql`. Contract:
[docs/features/operator-module-pilot.md](docs/features/operator-module-pilot.md) §2, §5, §6.

All five tables are installation level. None has `organization_id` (same precedent as
the backup tables). The operator is never a `users` row; `sessions`,
`processed_actions` and `audit_events` are unchanged.

#### operator_accounts

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | default `gen_random_uuid()` |
| email | TEXT NOT NULL | unique index `operator_accounts_email_unique_idx`; CHECK `email = lower(btrim(email))` and non-empty |
| name | TEXT NOT NULL | CHECK non-empty after trim |
| password_hash | TEXT NOT NULL | CHECK non-empty; scrypt V2 hash from `auth/crypto.ts` |
| is_active | BOOLEAN NOT NULL | default `TRUE` |
| version | INTEGER NOT NULL | default 1; CHECK `>= 1` |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| updated_at | TIMESTAMPTZ NOT NULL | default now |

#### operator_account_capabilities

| Column | Type | Rules |
| --- | --- | --- |
| operator_id | UUID NOT NULL | FK to `operator_accounts(id)` |
| capability | TEXT NOT NULL | CHECK `IN ('MODULE_MANAGEMENT')`; PK `(operator_id, capability)` |

The capability list is fixed in code (`OPERATOR_CAPABILITIES`). Later slices extend both
the code list and this CHECK.

#### operator_sessions

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | default `gen_random_uuid()` |
| operator_id | UUID NOT NULL | FK to `operator_accounts(id)`; index `operator_sessions_operator_id_idx` |
| token_hash | CHAR(64) NOT NULL | UNIQUE; CHECK `^[0-9a-f]{64}$` (SHA-256 of the opaque token) |
| created_at | TIMESTAMPTZ NOT NULL | default now |
| expires_at | TIMESTAMPTZ NOT NULL | CHECK `expires_at > created_at` |
| revoked_at | TIMESTAMPTZ NULL | set by logout, CLI revoke/reset and restore reset |

#### installation_module_state

One typed row per registry key. It is not a generic settings bag (UI-002).

| Column | Type | Rules |
| --- | --- | --- |
| module_key | TEXT PK | CHECK `IN ('OVERVIEW')` (shape CHECK since 075, §8.2) |
| enabled | BOOLEAN NOT NULL | effective state |
| version | INTEGER NOT NULL | default 1; CHECK `>= 1` |
| source | TEXT NOT NULL | CHECK `IN ('ENV_TAKEOVER', 'OPERATOR')` (`FRESH_INSTALL` added in 075, §8.2) |
| updated_at | TIMESTAMPTZ NOT NULL | default now |
| updated_by_operator_id | UUID NULL | FK to `operator_accounts(id)` |

CHECK `(source = 'OPERATOR') = (updated_by_operator_id IS NOT NULL)`.

#### operator_audit_events

Installation-level audit trail, separate from `audit_events`.

| Column | Type | Rules |
| --- | --- | --- |
| id | UUID PK | default `gen_random_uuid()` |
| actor_kind | TEXT NOT NULL | CHECK `IN ('OPERATOR', 'HOST_CLI', 'SYSTEM')` |
| operator_id | UUID NULL | FK to `operator_accounts(id)` `ON DELETE RESTRICT`; required iff `actor_kind = 'OPERATOR'` |
| event_type | TEXT NOT NULL | CHECK `IN` `OPERATOR_GRANTED`, `OPERATOR_PASSWORD_RESET`, `OPERATOR_REVOKED`, `OPERATOR_LOGIN_SUCCEEDED`, `MODULE_STATE_TAKEN_OVER`, `MODULE_STATE_CHANGED`, `OPERATOR_ACCESS_RESET_BY_RESTORE` |
| target_operator_id | UUID NULL | FK to `operator_accounts(id)` `ON DELETE RESTRICT` |
| module_key | TEXT NULL | CHECK `NULL` or `'OVERVIEW'` (shape CHECK since 075, §8.2) |
| old_value | JSONB NULL | JSON object, text length at most 512 |
| new_value | JSONB NULL | JSON object, text length at most 512 |
| occurred_at | TIMESTAMPTZ NOT NULL | default now |

Shape checks:

- Account events (`OPERATOR_GRANTED`, `OPERATOR_PASSWORD_RESET`, `OPERATOR_REVOKED`,
  `OPERATOR_LOGIN_SUCCEEDED`, `OPERATOR_ACCESS_RESET_BY_RESTORE`) require
  `target_operator_id` and no `module_key`.
- Module events (`MODULE_STATE_TAKEN_OVER`, `MODULE_STATE_CHANGED`) require `module_key`
  and no `target_operator_id`.
- Module events require `new_value` with a boolean `enabled`. `MODULE_STATE_TAKEN_OVER`
  has no `old_value`; `MODULE_STATE_CHANGED` requires an `old_value` object with a
  boolean `enabled`.

Indexes:

- `operator_audit_events_login_idx` on `(target_operator_id, occurred_at DESC)`, partial
  on `OPERATOR_LOGIN_SUCCEEDED` (last login in the CLI `list`).
- `operator_audit_events_takeover_idx` on `(module_key)`, partial on
  `MODULE_STATE_TAKEN_OVER` (fail-closed takeover lookup).

### 8.2 MOD-003 shared registry widening (migration 075)

Migration `075_installation_module_registry_widening.sql`. Decision: `DECISIONS.md`
MOD-003. It replaces constraints of §8.1 with the same names and adds one index; no
data is changed.

- `installation_module_state.module_key` and `operator_audit_events.module_key`: shape
  CHECK `^[A-Z][A-Z0-9_]{1,31}$` (audit column still nullable) instead of
  `IN ('OVERVIEW')`. The list of valid keys lives in the code registry; startup refuses
  a row whose key is not registered.
- `installation_module_state.source`: `IN ('ENV_TAKEOVER', 'OPERATOR', 'FRESH_INSTALL')`.
  `FRESH_INSTALL` is the first row of a module without a legacy env key (created off).
- `operator_audit_events.event_type`: adds `MODULE_STATE_INITIALIZED`. It is a module
  event (requires `module_key`, no `target_operator_id`) and follows the
  `MODULE_STATE_TAKEN_OVER` value rule (boolean `enabled` in `new_value`, no
  `old_value`).
- Index `operator_audit_events_module_idx` on `(module_key, occurred_at)`, partial on
  `module_key IS NOT NULL`.

### 8.3 JOB-013 assignment answer suggestion (migration 076)

Migration `076_assignment_offer_suggested_solution.sql`. Decision: `DECISIONS.md`
JOB-013; contract: `docs/features/assignment-time-proposal.md` § JOB-013. Additive, no
data is changed; existing rows keep a null suggestion.

- `job_card_assignment_offers.close_reason`: the `DECLINED`/`RELEASED` reasons gain
  `OUT_OF_TOWN`, `CUSTOMER_POSTPONED`, `WRONG_PRODUCT` (close-reason and closure CHECKs
  replaced with the same names and the complete lists).
- `suggested_solution TEXT NULL`: `RESCHEDULE_SELF`, `REASSIGN`, `CORRECT_DETAILS`,
  `CANCEL_REQUEST`, `MANAGEMENT_DECIDES`; only on `DECLINED`/`RELEASED`.
- `proposed_scheduled_at` is allowed only with `RESCHEDULE_SELF`, or with a null
  suggestion and `SCHEDULE_CONFLICT` (earlier clients); `RESCHEDULE_SELF` requires it.
- The migration refuses to run if the 065/073 constraints it replaces differ from their
  accepted definitions.

### 8.4 RESCUE-003/B neutral change-request acknowledgement (migration 077)

Migration `077_change_request_acknowledged_only.sql`. Decision: `DECISIONS.md` JOB-014;
contract: [docs/features/assignment-acceptance-sla.md](docs/features/assignment-acceptance-sla.md#neutral-acknowledgement-for-rescue-003).
Additive-only with zero DML/backfill (all pre-existing `OPEN` and `CLOSED` rows satisfy
both widened constraints).

- Precondition (fail-closed): verifies `job_card_change_requests` exists with
  `resolution`, `resolution_note`, and `linked_job_card_id`, and that
  `job_card_change_requests_resolution_check` and
  `job_card_change_requests_closure_check` match their exact migration `064` definitions
  before replacing them.
- `job_card_change_requests_resolution_check`: accepts `NULL` or
  `('CANCELLED', 'CORRECTED', 'RESCHEDULED', 'LINKED_JOB_CREATED', 'REJECTED',
  'SUPERSEDED', 'ACKNOWLEDGED_ONLY')`.
- `job_card_change_requests_closure_check`: keeps the `OPEN` all-null guards and
  `LINKED_JOB_CREATED` non-self link invariant (`linked_job_card_id <> job_card_id`), and
  requires `resolution_note IS NOT NULL` for both `REJECTED` and `ACKNOWLEDGED_ONLY`
  (`resolution NOT IN ('REJECTED', 'ACKNOWLEDGED_ONLY') OR resolution_note IS NOT NULL`).
- Post-check verifies both replaced constraints preserve the full `064` vocabulary and
  enforce the `ACKNOWLEDGED_ONLY` rules.

## 9. Explicit Omissions

- stock quantity and stock movements
- product tracking requirement flags
- price snapshot, discount, and delivery totals
- invoice and payment records
- backup status table
- attachments
- custom fields and settings JSON bags
- WebSocket event replay table
- quote and collection JobCard types
