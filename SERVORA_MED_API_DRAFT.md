# Servora-Med API Draft

> **Authority scope:** retained baseline HTTP contract with accepted amendments.
> Read it with the latest applicable [DECISIONS.md](DECISIONS.md) records and
> approved [feature contracts](docs/features/). Its slice-era endpoint coverage
> is not an exhaustive inventory of the current API; verify registration in the
> current source before claiming an endpoint is shipped. Report policy/code
> disagreements through [AGENTS.md §15](AGENTS.md#15-document-authority-and-reading-map).

> Date: 2026-07-10  
> Status: Living API contract; implemented and verified through Slice 11 Production Deployment and U3 User/Staff lifecycle reconciliation
> Responsibility: HTTP contract, authorization behavior, command semantics, and error model SSOT

## 1. General Contract

### Base

- Prefix: `/api`
- JSON: camelCase
- Database mapping: snake_case in module `types.ts`
- Default content type: `application/json`
- Organization identity: authenticated session only
- Date-time values: ISO 8601 with offset or `Z`

### Authentication cookie

Successful login sets a high-entropy opaque token in a cookie:

```text
HttpOnly
Secure in production
SameSite=Lax
Path=/
explicit Max-Age or Expires
```

Only the token hash is persisted. Login JSON does not return the token. Frontend requests use browser credentials.

### CSRF and CORS posture

- Production allows one configured web origin with credentials.
- Unsafe methods (`POST`, `PATCH`, `PUT`, `DELETE`) require an `Origin` matching the configured web origin.
- Production rejects a missing or mismatched `Origin` on unsafe browser requests.
- Mutation bodies use `application/json`; simple cross-site form payloads are not accepted.
- `SameSite=Lax` is defense in depth, not the only origin check.
- If later deployment requires multiple origins or cross-site embedding, CSRF design is revisited before enabling it.

### Pagination

Request:

```text
?limit=50&offset=0
```

Response:

```json
{
  "items": [],
  "total": 0,
  "limit": 50,
  "offset": 0
}
```

Default limit is 50; maximum is 200.

### Error shape

```json
{
  "error": "Kullanıcıya yönelik Türkçe açıklama",
  "code": "VALIDATION_ERROR",
  "details": null
}
```

Canonical codes:

```text
UNAUTHORIZED
FORBIDDEN
NOT_FOUND
VALIDATION_ERROR
CONFLICT
ACTION_IN_PROGRESS
INVALID_TRANSITION
INVARIANT_VIOLATION
FOLLOW_UP_CANCEL_DECISION_REQUIRED
FOLLOW_UP_CANCEL_DECISION_INVALID
FOLLOW_UP_RESCHEDULE_IN_PAST
VERSION_CONFLICT
EMAIL_ALREADY_EXISTS
STAFF_PROFILE_REQUIRED
STAFF_PROFILE_NOT_ALLOWED
STAFF_PROFILE_NOT_FOUND
MANAGER_NOT_ELIGIBLE
STAFF_ROLE_CHANGE_NOT_SUPPORTED
USER_HAS_ACTIVE_JOB_CARDS
MANAGER_HAS_ASSIGNED_STAFF
SELF_ROLE_CHANGE_FORBIDDEN
SELF_DEACTIVATION_FORBIDDEN
LAST_ACTIVE_ADMIN_REQUIRED
USER_VERSION_CONFLICT
STAFF_PROFILE_VERSION_CONFLICT
USER_NOT_FOUND
USER_PERMANENT_DELETE_BLOCKED
SELF_DELETE_FORBIDDEN
OFFBOARDING_REQUIRED
OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN
OFFBOARDING_UNAVAILABLE
OFFBOARDING_TARGET_NOT_STAFF
OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW
OFFBOARDING_WEEKLY_REPORT_REQUIRES_RESOLUTION
WEEKLY_REPORT_ASSIGNMENT_IMMUTABLE
USER_ALREADY_INACTIVE
INVALID_REPLACEMENT_STAFF
CALENDAR_CONFLICT
STALE_PLAN
CLIENT_ACTION_REUSED
PASSWORD_CHANGE_REQUIRED
CUSTOMER_NOT_FOUND
CONTACT_NOT_FOUND
CUSTOMER_TAX_NUMBER_EXISTS
CUSTOMER_HAS_ACTIVE_JOB_CARDS
CONTACT_HAS_ACTIVE_JOB_CARDS
CUSTOMER_INACTIVE
INVALID_CUSTOMER_STATUS_TRANSITION
INVALID_CONTACT_STATUS_TRANSITION
CONTACT_PRIMARY_REQUIRES_ACTIVE
CONTACT_ALREADY_PRIMARY
CUSTOMER_ASSIGNEE_NOT_ELIGIBLE
ASSIGNEE_NOT_FOUND
ASSIGNEE_NOT_ELIGIBLE
INVALID_JOB_TYPE
JOB_CARD_NOT_FOUND
JOB_NOT_EDITABLE
MEETING_NOT_READY
```

Validation details may identify fields but must not expose SQL, stack traces, hashes, tokens, cookies, or internal infrastructure.

## 2. Idempotency Contract

Critical business commands include `clientActionId` in their JSON body:

- JobCard creation
- delivery-item creation
- JobCard note addition
- every named JobCard lifecycle command

Rules:

- trimmed string, 1 to 255 characters
- scoped by organization, user, operation, and action identifier
- atomic processing claim before business side effects
- completed duplicate returns the original status and response body
- concurrent duplicate returns `409 ACTION_IN_PROGRESS`
- a transaction rolled back by PostgreSQL deadlock (`40P01`) or serialization failure (`40001`) also returns `409 ACTION_IN_PROGRESS`; no receipt remains, so the identical request may be retried; a failing `ROLLBACK` never replaces the original error and the broken connection is not returned to the pool
- a failed command may return its recorded failure according to the processed-action policy

Ordinary profile, customer, contact, product, and field updates do not use full processed-response caching by default. Their validation, authorization, database constraints, and applicable version checks still apply.

## 3. JobCard Concurrency Contract

Every JobCard DTO contains `version`.

These requests require `expectedVersion`:

- JobCard field patch
- delivery-item add, patch, and removal
- every named lifecycle command

The service updates with a version predicate and increments atomically. A stale request returns:

```http
HTTP/1.1 409 Conflict
```

```json
{
  "error": "İş kartı başka bir kullanıcı tarafından güncellendi. Güncel veriyi yükleyip tekrar deneyin.",
  "code": "VERSION_CONFLICT",
  "details": {
    "currentVersion": 8
  }
}
```

No partial mutation or activity event is written on version conflict.

## 4. Auth `/api/auth`

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| POST | `/login` | public | email/password; rate limited; sets session cookie |
| POST | `/logout` | session | revokes session and clears cookie |
| GET | `/me` | session | current safe user identity |
| POST | `/change-password` | session | validates current password and changes hash |

### Mandatory password change guard

After session authentication, requests from a user whose `mustChangePassword` value is `true` return `403 PASSWORD_CHANGE_REQUIRED` before domain authorization or handler execution. Only these endpoints remain available:

- `GET /api/auth/me`
- `POST /api/auth/change-password`
- `POST /api/auth/logout`

A successful password change clears the mandatory-change flag, revokes every session including the current one, clears the current cookie, and requires a new login.

### POST `/api/auth/login`

Request:

```json
{
  "email": "staff@demo.local",
  "password": "user-supplied-secret"
}
```

Response:

```json
{
  "user": {
    "id": "uuid",
    "name": "Ayşe Yılmaz",
    "email": "staff@demo.local",
    "role": "staff",
    "organizationId": "uuid",
    "mustChangePassword": false
  },
  "staffProfile": {
    "id": "uuid",
    "title": "Saha Uzmanı",
    "region": "İstanbul Avrupa"
  }
}
```

Optional boolean `rememberMe` defaults to false. The application cookie Max-Age and server TTL use the configured duration (1–604800 seconds, default 28800) or exactly 604800 seconds when selected, for every application role. Expiry is absolute. Operator sessions remain separate.

Email comparison is case-insensitive. Failure returns a generic `401 UNAUTHORIZED` message. The response never reveals whether the email exists.

### GET `/api/auth/sessions` and POST `/api/auth/sessions/revoke-others`

Both require a valid session and completed password change. GET returns `{ "activeCount": 2 }` including this session, excluding expired and revoked sessions. POST takes no parameters, preserves the authenticated session by ID, revokes other active sessions of that user and returns `{ "activeCount": 1 }`. No tokens or session identifiers are exposed.

### POST `/api/auth/logout`

Logout is safe to repeat. It revokes the current session when present and clears the cookie.

## 5. Users `/api/users`

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/` | admin | safe organization user list |
| POST | `/` | admin | create user and required or forbidden Staff profile according to role |
| GET | `/:userId` | admin | safe organization user detail |
| DELETE | `/:userId` | admin | permanently delete an eligible pristine user; returns `204` |
| PATCH | `/:userId` | admin | update only `name` |
| POST | `/:userId/change-role` | admin | apply an allowed Admin/Manager role command |
| POST | `/:userId/activate` | admin | activate an eligible user |
| POST | `/:userId/deactivate` | admin | deactivate an eligible user and revoke all sessions |
| POST | `/:userId/reset-password` | admin | set an Admin-provided temporary password and revoke all sessions |
| POST | `/:userId/offboarding/preview` | admin | return the current Staff responsibility plan |
| GET | `/:userId/offboarding/weekly-report-blockers` | admin | read a bounded metadata page of unresolved WeeklyReport blockers |
| POST | `/:userId/offboarding/execute` | admin | apply an exact, idempotent Staff offboarding plan |

Staff reads their identity through `/api/auth/me` and profile through `/api/staff/me`.

**Controlled address allocation (PL-D5.3).** An ADMIN creating a new user
may supply `reassignEmailFromUserId` (UUID) alongside the normal creation
fields. The server rechecks the current ADMIN and requires the exact same
organization, normalized address and unused reservation version recorded by
a committed Staff departure. A malformed ID returns 400. A missing, foreign,
active, legacy, mismatched or consumed source returns the same
`409 EMAIL_REALLOCATION_UNAVAILABLE`. There is no fallback to ordinary creation.
Omitting the field keeps the existing `EMAIL_ALREADY_EXISTS` conflict.
PATCH remains name-only.

At departure the server replaces the email with a random non-deliverable
alias and removes name and email from the creation audit payload. The
reservation blocks ordinary creation and imports before allocation.
On allocation the historical account keeps its inactive state and alias. The new holder has a fresh ID, explicit role, new temporary credential
and mandatory password change. The creation audit records both identities.
Allocation is operational history for permanent deletion. No session, device,
message, assignment or historical permission moves with the address.

Safe user responses include `id`, `organizationId`, `name`, normalized `email`, `role`, `isActive`, `mustChangePassword`, `lastLoginAt`, `version`, `createdAt`, and `updatedAt`. `GET /api/users/:userId` additionally returns the server-derived `canPermanentlyDelete` boolean and `permanentDeleteBlockers` array. Password hashes, temporary passwords, tokens, cookies, and session data are never returned.

PATCH and the ordinary named user commands require `expectedVersion`, perform an atomic version-predicate update, and increment `version`. A stale mutation returns `409 USER_VERSION_CONFLICT`. Named commands accept only the fields required for that command; role and activation changes cannot be combined with a general patch. `DELETE /api/users/:userId` accepts an optional body containing only `expectedVersion` and returns `204` on success.

Permanent deletion is Admin-only and succeeds only for a pristine user with no meaningful business or operational history and no blocking active responsibilities. The server computes `permanentDeleteBlockers` from `SELF`, `LAST_ADMIN`, `HAS_BUSINESS_HISTORY`, and `HAS_ACTIVE_RESPONSIBILITIES`; the UI must not infer eligibility. Self-delete, deletion of the last active Admin, and deletion with business blockers return their corresponding `409` error codes, including `USER_PERMANENT_DELETE_BLOCKED` where applicable. Technical login/session history alone does not create a business-history blocker. A successful deletion writes the `USER_DELETED` audit event with `metadata.deletionMode=PERMANENT` and returns no user payload.

Role changes to or from `STAFF` are rejected with `STAFF_ROLE_CHANGE_NOT_SUPPORTED`. An Admin cannot change their own role or deactivate their own account. Generic deactivation of a Staff user returns `409 OFFBOARDING_REQUIRED`; history-bearing Staff users must use the dedicated offboarding flow. Activating an inactive (offboarded) Staff user returns `409 OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN`; Admin and Manager users can still be reactivated. Offboarding revokes the target's sessions, resolves explicitly planned jobs, customers, calendar assignments, follow-ups, and reminders, deactivates the Staff user, preserves historical attribution, and appends `USER_OFFBOARDED`.

`POST /api/users/:userId/offboarding/preview` is Admin-only and accepts `{}`. It returns the current plan and its `planHash`. The Admin then submits that exact plan to the idempotent, serializable execute command:

```json
{
  "clientActionId": "<operator-action-id>",
  "planHash": "<sha256>",
  "reasonCode": "ACCESS_ENDED",
  "jobDecisions": [{ "jobCardId": "<uuid>", "replacementUserId": "<staff-uuid>" }],
  "calendarDecisions": [{ "calendarEventId": "<uuid>", "replacementUserId": "<staff-uuid>" }],
  "followUpDecisions": [{ "jobCardId": "<uuid>", "replacementUserId": "<staff-uuid>" }],
  "customerDecisions": [{ "customerId": "<uuid>", "action": "REASSIGN", "replacementUserId": "<staff-uuid>" }],
  "reminderDecisions": [{ "reminderId": "<uuid>", "action": "TRANSFER", "replacementUserId": "<staff-uuid>" }]
}
```

Terminal JobCards are never mutable offboarding responsibilities. If a `COMPLETED`, `CANCELLED`, or `INVALIDATED` card retains a future follow-up proposal assigned to the target Staff, both preview and fresh execute validation return `409 OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW`. The operation makes no partial transfers, session revocations, user deactivation or durable receipt/audit changes. A linked child alone does not prove that the persisted proposal has been resolved; this case requires separate explicit domain review, not a rewrite of historical assignment or proposal fields. See [SOF-1 terminal integrity](docs/features/staff-offboarding-terminal-integrity.md).

Unfinished WeeklyReports linked through either root assignee or original report
owner block preview/fresh execute as `409 OFFBOARDING_WEEKLY_REPORT_REQUIRES_RESOLUTION`.
SOF-1 keeps priority. `details.weeklyReports` returns the complete `total`,
`limit: 50`, `hasMore` and deterministic metadata-only `items`; missing report
rows, ownership mismatches and attached-report/root-type inconsistencies fail
closed. A completed original intent still replays its receipt. Actual ordinary
WeeklyReport reassignment is rejected at the locked PATCH boundary as
`409 WEEKLY_REPORT_ASSIGNMENT_IMMUTABLE`. Same-value PATCH retains existing
version/update semantics without assignment history or acceptance reset. See
[SOF-2 ownership and detail fields](docs/features/staff-offboarding-weekly-report-ownership.md).

The SOF-2C metadata continuation accepts `limit=1..50` (default 50), and an
exclusive `afterJobCardId=<uuid>&afterPeriodStart=<YYYY-MM-DD|null>` cursor.
Both cursor fields are required together. It rechecks active Admin and target
Staff in the same organization and returns the 409's `weeklyReports` shape in
a read-only response. Each page has a consistent total; clients must refresh
the authoritative offboarding preview after any resolution or changed page.
No draft or historical submission content is returned.

SOF-2B WeeklyReport draft/cancellation contract:

- Draft PATCH retains complete replacement and the WeeklyReport's own
  `expectedVersion`; it is not the JobCard version. One transaction locks the
  current Staff user (`FOR SHARE`), root (`FOR UPDATE`) and report (`FOR UPDATE`),
  validates tenant, active STAFF role, assignee/original owner and
  ACCEPTED/IN_PROGRESS status, then writes through that same client.
- A non-editable current status returns `409 WEEKLY_REPORT_DRAFT_LOCKED` before
  UPDATE; stale/future report versions return `409 VERSION_CONFLICT`. Unauthorized
  authors remain 403, inaccessible/missing reports 404. No draft-only lifecycle
  activity or processed-action receipt is introduced.
- STAFF WEEKLY_REPORT CANCEL is absent from canonical `workflowContext.allowedCommands`
  and rejected by reservation preflight and locked finalize as
  `409 INVALID_TRANSITION`. Existing reasoned MANAGER/ADMIN cancellation remains;
  non-weekly permissions are unchanged. Exact completed historical scoped intent
  receipts replay before fresh authorization; different intent hashes still fail.
- Frozen submission/PDF content and owner attribution are preserved. No new
  endpoint, migration, replacement flow or OF-09 recovery behavior is introduced.

`reasonCode` is one of `ACCESS_ENDED`, `ROLE_CHANGED`, `ACCOUNT_CORRECTION`, or `OTHER_ADMINISTRATIVE`; replacement users must be active Staff in the same organization. A changed plan returns `409 STALE_PLAN`; reusing a `clientActionId` for different input returns `409 CLIENT_ACTION_REUSED`. The response is `{ status: "OFFBOARDED", targetUserId, planHash, summary }`.

During an assignment-window transfer, an open offer on the job that belongs
to someone other than the departing Staff user returns `409 VERSION_CONFLICT`.
The transaction rolls back the transfer, session changes, audit and receipt.


## 6. Staff `/api/staff`

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/` | admin, manager | organization Staff list with role-aware status filtering |
| GET | `/me` | staff | own profile and counters |
| GET | `/:userId` | admin, manager | organization-scoped profile and operational summary |
| PATCH | `/:userId` | admin, manager | update title, phone, region, and manager |

Staff cannot use the ID routes or edit profiles in this slice. No `notes` or undefined monthly-target field is accepted.

`GET /api/staff` defaults to `status=active`. Admin may request `status=active`, `status=inactive`, or `status=all`; Manager may request only `status=active`. Inactive Staff remain resolvable where historical JobCard records need their persisted identity.

Staff profile responses include backend-derived counters:

```json
{
  "counters": {
    "open": 0,
    "waitingApproval": 0,
    "revisionRequested": 0,
    "completedThisMonth": 0,
    "overdue": 0
  }
}
```

- `open`: assigned JobCards in `NEW`, `ACCEPTED`, or `IN_PROGRESS`
- `waitingApproval`: assigned JobCards in `WAITING_APPROVAL`
- `revisionRequested`: assigned JobCards in `REVISION_REQUESTED`
- `completedThisMonth`: assigned JobCards approved into `COMPLETED` during the current organization-local calendar month
- `overdue`: assigned JobCards whose `dueDate` is before the organization-local current date and whose status is neither `COMPLETED` nor `CANCELLED`

`CANCELLED` contributes to no counter. An overdue card may also contribute to a lifecycle counter. The backend calculates timezone boundaries; the frontend does not derive these values.

`PATCH /api/staff/:userId` requires `expectedVersion`, increments the profile `version` atomically, and returns `409 STAFF_PROFILE_VERSION_CONFLICT` when stale. A supplied manager must be an active Manager in the same organization.

## 7. Customers `/api/customers`

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/` | authenticated | list/search; staff read organization records |
| POST | `/` | admin, manager | create |
| GET | `/:customerId` | authenticated | detail and contact summary |
| PATCH | `/:customerId` | admin, manager | update |
| POST | `/:customerId/activate` | admin, manager | named activation command |
| POST | `/:customerId/deactivate` | admin, manager | named deactivation command |
| GET | `/:customerId/contacts` | authenticated | nested Contact list |
| POST | `/:customerId/contacts` | admin, manager | create nested Contact |
| GET | `/:customerId/contacts/:contactId` | authenticated | nested Contact detail |
| PATCH | `/:customerId/contacts/:contactId` | admin, manager | update nested Contact |
| POST | `/:customerId/contacts/:contactId/activate` | admin, manager | named activation command |
| POST | `/:customerId/contacts/:contactId/deactivate` | admin, manager | named deactivation command |
| POST | `/:customerId/contacts/:contactId/make-primary` | admin, manager | select the active primary Contact |

Filters:

```text
q
status
customerType
assignedStaffUserId
city
unassigned
limit
offset
```

`limit` defaults to 50 and must be between 1 and 200; `offset` defaults to 0 and must
be a non-negative integer. Unknown query parameters are rejected.

When `status` is omitted, the list includes `prospect` and `active` Customers and hides
`inactive` records. `status=inactive` exposes inactive records explicitly.

Customer lifecycle uses the `prospect`, `active`, and `inactive` state machine. Activation
is permitted only from `inactive`; deactivation is permitted from `prospect` or `active`.
The API does not expose a duplicate active flag. Lifecycle commands and
patches require a positive integer `expectedVersion`; successful mutations increment
`version`, while stale requests return `409 VERSION_CONFLICT` with `currentVersion`.
Customers with active JobCards cannot be deactivated. Customer mutation bodies use
an exact allowlist and never accept or return a `notes` field.

Customer detail includes at most five open and five completed JobCard summaries. Staff
receives only summaries for JobCards assigned to that Staff user; Manager and Admin
receive organization-scoped summaries. The CRM detail response does not expose an audit
timeline or Staff-confidential profile notes.

`assignedStaffUserId` accepts only `null` or a non-empty string. The referenced user
must be an active Staff user in the same organization; a missing, inactive,
cross-organization, or non-Staff user returns `409 CUSTOMER_ASSIGNEE_NOT_ELIGIBLE`.

## 8. Contacts `/api/customers/:customerId/contacts`

Contacts are always addressed beneath their parent Customer; there is no top-level
`/api/contacts` collection. `contactId` is valid only together with the path's
`customerId`. Reads are organization-scoped and cross-organization parents or records
are concealed with `404 CUSTOMER_NOT_FOUND` or `404 CONTACT_NOT_FOUND`.

List filters are `q`, `status=active|inactive|all`, `limit`, and `offset`; status defaults
to `active`, and the same pagination bounds as Customers apply. Contact active state is
changed only through the named `activate` and `deactivate` commands. A deactivated
Contact is never primary, cannot be made primary, and cannot be deactivated while an
active JobCard references it. Creating the first active Contact makes it primary;
reactivation does not. `make-primary` atomically clears the previous primary Contact.

Contact patches and all named commands require a positive integer `expectedVersion`.
Successful mutations increment `version`; stale requests return `409 VERSION_CONFLICT`.
Mutation bodies use exact allowlists and never accept or return a `notes` field. Staff
may read Customers and Contacts but every CRM mutation returns `403 FORBIDDEN`.

Customer assignment and Contact/JobCard eligibility mutations use the shared lock order
`users -> customers -> contacts -> job_cards`, with stable UUID order when more than one
row of the same type is locked. A JobCard Contact must be active, in the authenticated
organization, and belong to the selected Customer. Changing Customer without supplying
a compatible Contact clears `contactId`.

## 9. Products `/api/products`

Slice 06 implemented and verified this canonical contract.

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/` | authenticated | paginated catalog search; Staff read-only |
| POST | `/` | admin, manager | create active Product; no expected version |
| GET | `/:productId` | authenticated | organization-scoped detail |
| PATCH | `/:productId` | admin, manager | exact field allowlist; requires expected version |
| POST | `/:productId/activate` | admin, manager | named lifecycle command; requires expected version |
| POST | `/:productId/deactivate` | admin, manager | named lifecycle command; requires expected version |

Filters:

```text
q
status=active|inactive|all
limit
offset
```

Defaults are `status=active`, `limit=50`, and `offset=0`. `limit` is between 1 and
200, `offset` is non-negative, and unknown query parameters are rejected. Search covers
name, SKU, brand, category, and model. The response uses
`{ items, total, limit, offset }` so Product selectors do not silently truncate catalogs
above a fixed first page.

Only non-empty `name` is required. `sku`, `brand`, `category`, `model`, `unit`, and
`referencePrice` are nullable informational fields. Empty optional text maps to `null`.
SKU casing and punctuation are preserved, and duplicate SKU values are allowed.
`name` is limited to 255 characters; `sku`, `brand`, `category`, and `model` to 100;
and `unit` to 30. `referencePrice` is null or between `0` and `9999999999.99` and has
no currency, sales, invoice, accounting, or stock-valuation meaning. Field-level
validation failures return `VALIDATION_ERROR` with `details.fieldErrors`.

Create accepts only the Product fields and does not accept `expectedVersion`. Patch
accepts `expectedVersion` plus Product fields and rejects `isActive`, `status`, `version`,
`organizationId`, stock, cost, currency, and tracking-policy fields. There is no physical
delete or Product `DELETE` endpoint.

Patch and lifecycle commands compare `expectedVersion` atomically. Stale mutations return
`409 VERSION_CONFLICT`; repeated lifecycle commands return
`409 INVALID_PRODUCT_STATUS_TRANSITION`. Missing and cross-organization records return
the same `404 PRODUCT_NOT_FOUND`. Malformed Product UUID path values are concealed with
that same response before reaching PostgreSQL. Failed mutations create no partial write
or audit.

Deactivation prevents new delivery selection and Product replacement only. Existing
delivery rows and snapshots remain unchanged. Quantity or note may still be edited when
the existing delivery item's `productId` is not replaced. A supplied replacement Product
must be active and belong to the authenticated organization, the same rule as
initial selection (DELIVERY-QTY-001).

Web clients use this endpoint as the canonical Product catalog source. JobCard backend
transactions use a transaction-scoped Product read and never call the Product HTTP API.
The legacy `GET /api/reference/products` endpoint has been removed; Customer reference
loading remains separate.

Product audit events are `PRODUCT_CREATED`, `PRODUCT_FIELDS_UPDATED`,
`PRODUCT_ACTIVATED`, and `PRODUCT_DEACTIVATED`. Audit stores safe identifiers and changed
field names, not complete Product payloads or financial history.

There are no stock, warehouse, costing, price-history, currency, barcode, or
tracking-requirement endpoints in MVP.

## 10. JobCards `/api/job-cards`

### Visibility

| Resource | Staff | Manager and admin |
| --- | --- | --- |
| JobCard list | assigned to self | all organization records |
| JobCard detail | assigned to self | all organization records |
| Delivery items | visible JobCard | visible JobCard |
| Notes and activity | visible JobCard | visible JobCard |
| Approval commands | forbidden | allowed by transition rules |

Staff-provided `assignedTo` filters never broaden server-enforced self scope.

### ENG runtime modes

The [API startup contract](docs/operations/platform-db-access.md#eng-application-runtime)
keeps the standard preparation build off. Verified V5b V13 profile 3 runs
the dual reader and starts paused before first activation. Only the existing
installation operator can change writer admission through the versioned
`GET` and `PUT /api/operator/eng-rollout` control. Classic unclassified
submissions with or without a linked sale remain available during pause.
During a pause, neither routine start shape can create a job. New routine-start
resolution commands also fail with `ROUTINE_START_PAUSED`. Bring-forward discovery
omits the enablement header and fresh moves return 409 `VERSION_CONFLICT`.
Authorized exact replays still recover completed receipts. Use the dedicated
GET for saved preference receipts. Review and resolution of existing typed
submissions remain available to authorized users.

### ENG-B.1 controlled customer visit history

`GET /api/job-cards/customers/:customerId/visit-history` requires authentication
and an explicitly registered ledger reader. The default server leaves it unregistered.
Both this reader and follow-up discovery check active organization membership and
role in the same read-only snapshot as the page. Stale authority returns 403.
Managers and admins see the organization's visits for the customer. Staff see
only cards assigned to them. Missing and inaccessible customers both return
an empty page. Count and paginate after applying those restrictions.

The private, non-cacheable response contains `items`, `total`, `limit` (1–100,
default 25) and `offset` (default 0). Include all statuses of `SALES_MEETING`,
newest creation first, then ascending card UUID. Each row includes `id`, `version`,
`title`, `status`, `engagementKind`, `assignedTo`, `assigneeName`, `scheduledAt`,
`scheduledEndsAt`, `source` and `cycle`.

| Verified source | cycle |
| --- | --- |
| ACTIVE_MEMBER | { id, state: ACTIVE, current: true } |
| HISTORICAL_MEMBER | { id, state: ACTIVE or ENDED, current: false } |
| ROUTINE_ROOT, NON_ROUTINE or UNKNOWN_LEGACY | null |

Group visible members by the verified cycle ID. A page can omit a current card.
Only `ENDED` proves termination. A `NON_ROUTINE` card with purpose `FOLLOW_UP`
is a one-off. An unmarked legacy visit has no inferred membership. The reader
exposes no hidden predecessor or tip IDs, cycle counters or mutation targets.
Contradictory modern evidence fails the read with `MEETING_SOURCE_INTEGRITY_VIOLATION`.

The customer screen requests six visits per page and groups only the returned
cards. It links directly to visible cards, marks past members and offers no
cycle commands here. It clears links and totals while changing pages and on
access loss. An unregistered route hides this optional section. An integrity
failure offers a fresh read without inferring a routine from general job history.

### ENG-B.1 controlled follow-up discovery

`GET /api/job-cards/customers/:customerId/follow-up-plans` requires authentication
and explicit registration of the ledger reader. The default server leaves this
route unregistered. The controlled reader uses the candidate ENG-B.1 schema.

The customer UUID selects active `SALES_MEETING` cards with purpose `FOLLOW_UP`.
Apply the visibility rules above before counting and paging. An empty result
reveals no customer or inaccessible card counts. Order by scheduled start
ascending, unscheduled last, then card UUID ascending. No calendar or date filter
is required. Use `limit` (1–100, default 25) and `offset` (default 0).
The private, non-cacheable response contains `items`, `total`, `limit` and `offset`.
Each request uses one read-only snapshot. Separate pages can see later commits.

Each item carries `id`, `version`, `title`, `followUpInstructions`, `status`,
`assignedTo`, `assigneeName`, `scheduledAt`, `scheduledEndsAt`, `source`,
`visitCycle` (ID and version for a verified active tip, otherwise null) and
`nextStep`. Invalid continuity evidence fails the read. The caller must distinguish
a failed read from an empty list.

| Advisory next step | Meaning |
| --- | --- |
| `OPEN_JOB` | Continue through the existing job or review workflow. |
| `REVIEW_TIMING` | The plan lacks a valid future interval. |
| `REVIEW_ASSIGNMENT` | Resolve assignment, offer or pending change issues. |
| `CONTACT_MANAGEMENT` | Staff can ask management about a future plan when only discovery is enabled. |
| `REVIEW_EARLIER_TIME` | Management, or assigned Staff with the controlled command enabled, can review an earlier time. |

For unstarted `NEW` cards, the shared JOB-010 offer intervention rule takes
precedence over `REVIEW_TIMING`, including when both the response deadline and
the scheduled start have passed. Started and historical cards retain `OPEN_JOB`.

A successful page includes `X-Bring-Forward-Enabled: true` only when the
command is installed. Without this header, even a manager receiving
`REVIEW_EARLIER_TIME` can only inspect the plan. The client offers a move
only with both signals. The command rechecks eligibility under lock.
Discovery grants no new permissions and reserves no time. The current scheduled
interval carries no inference about customer confirmation or D03-6 preferences.

### ENG-B.1 controlled pending decision

D03-1 applies to a typed `HELD` meeting with outcome `DECISION_PENDING` on a
verified `ROUTINE_ROOT` or `ACTIVE_MEMBER`. The V2 draft uses the existing
effect confirmation and submission contract. If only the intent is missing,
the response includes a routine continuation preview while the draft stays
in cell `T`. To accept that preview, PATCH the saved version with both
`draft.followUpIntent = CONFIRM_ROUTINE_PLAN` and its `draft.confirmEffect`.
Confirmation alone cannot select an intent.

An explicit `REQUEST_FOLLOW_UP` or `CONFIRM_ROUTINE_PLAN` requires confirmation
of the current effect. A flexible G7 plan targets seven organization-local
calendar days under JOB-008. A fixed `customerConfirmedAt` is preserved.
Phone requests remain blocked. V1 cannot submit this declaration. The stored
legacy projection `NO_DECISION` alone creates no obligation.

SUBMIT records the proposed plan. A routine continuation approval creates
one successor and establishes or advances the cycle. Replays preserve the
original submission, resolution, cycle and child identities.

### ENG-B.1 controlled interest preview

For a verified `ROUTINE_ROOT` or `ACTIVE_MEMBER` with `HELD` and `INTERESTED`,
V2 PATCH and GET expose the same `draftReadiness.preview` when only
`followUpIntent` is missing. The flexible plan uses 14 local calendar days.
A valid `customerConfirmedAt` produces a fixed plan. The draft stays in `T`
with no intent, confirmation or outcome projection. A time proposal request
returns 409 `FOLLOW_UP_PROPOSAL_INVALID` and SUBMIT returns 400 `MEETING_NOT_READY`.

To accept the preview, PATCH the current version with
`draft.followUpIntent = CONFIRM_ROUTINE_PLAN` and the matching
`draft.confirmEffect`. Choosing a different intent requires its own preview.
PHONE and explicit opt-out or termination requests do not receive this preview.

### ENG-B.1 controlled independent routine start

`GET /api/job-cards/customers/:customerId/routine-start` requires MANAGER or
ADMIN in the customer's organization. With `independentRoutineEnabled` off
(default) neither route is registered. Both require the review-capable ledger.
The private, uncached response contains `hasLegacyHistory`, `plans` and
`reviewId`. Show the uncertainty and all open meeting plans, including card
identity, version, title, root purpose if recorded, status, current assignee,
interval, source class and any cycle reference. The review is bound to the
actor, organization, customer and plan state.

The 2026-12-27 D03-5 amendment separates a planning decision from a technical
attestation. The server advertises `routineStartVersion: 2` on this authorized
GET only when the controlled route option `routineStartV2Enabled` is true
(default false). The capability is not part of the plan snapshot. Legacy
clients can ignore it. A new client requires numeric 2 before starting a
visit and keeps other reviews read-only. Do not send fabricated legacy fields.

POST to the same path accepts exactly one of two shapes. Both require
`clientActionId`, `assignedTo`, `purpose`, `scheduledAt` and `reviewId` as below.

- V2 adds only `commandVersion: 2`. The planning action records the decision.
  No exception requiring an explanation is currently defined. Reject a reason,
  confirmation, mixed fields or unknown version with 400.
- The original unversioned shape still requires the two legacy fields shown
  below. Never infer V2 from an incomplete legacy request.

| Field | Requirement |
| --- | --- |
| clientActionId, assignedTo | Command UUID and eligible assignee UUID |
| purpose | 1–255 trimmed characters identifying the new scope |
| reason (legacy only) | 1–1000 trimmed characters explaining the separation |
| scheduledAt | Future ISO instant, standard meeting duration |
| reviewId | Value from the reviewed GET response |
| confirmIndependent (legacy only) | Literal true confirming no takeover or closure of previous work |

Both shapes use the same operation and idempotency namespace. V2 includes its
version in the normalized command, hash, creation activity and original receipt.
Keep the legacy hash field order and receipt unchanged. A cross-version reuse
of the same key returns 409 CLIENT_ACTION_REUSED. Repeat an uncertain request
with its original key and body only. Preserve the original assignee and time
through reassignments, reschedules, replay and restore.

Upgrade all review, write and restore readers before enabling V2. An old
binary cannot verify V2 evidence. Once V2 data exists, pause new V2 writes
on a dual-reader build instead of downgrading the reader. With the route
available and V2 off, a new V2 write rolls back with 409 VERSION_CONFLICT,
with `details.reason=ROUTINE_START_PAUSED`, while a completed V2 replay
remains readable. The paused response describes only that attempt. If a
previous response was lost, keep the original key and body for exact replay:
an enabled request can still commit after the paused retry rolls back.
A temporary plan row lock returns 409 `VERSION_CONFLICT` with
`details.reason=ROUTINE_PLAN_BUSY`. The same rule applies: on a previously
uncertain attempt keep the exact key and body for manual replay. A first
refusal with either reason requires a fresh plan review.
Never retry as legacy. Drain in-flight enabled requests before declaring
the writer fully paused.

After a lost reply, a later rejection (including a changed review or calendar
conflict) settles only that attempt. A review can return to its earlier value.
Keep the original command frozen. An explicit user choice to stop an unresolved
V2 request sends the identical body to POST `/api/job-cards/customers/:customerId/routine-start/resolve`.
This endpoint never creates or cancels a visit. It serializes on the same
actor, organization, operation, action ID and request hash as the original POST.

- If creation won, return its original 200 receipt.
- If resolution won, record a completed 200 receipt containing exactly the V2
  command, actorId, customerId and `source: ROUTINE_NOT_STARTED`, with no card
  or creation event. Later starts for that key return 409 `ROUTINE_START_CLOSED`.
  Only a verified negative receipt unlocks the retained draft for replanning.
- Retry a lost resolution only on the resolution endpoint. Changed payloads,
  legacy resolution and unauthorized callers are rejected. A writer pause
  blocks fresh resolutions but preserves completed receipt replay.

Deploy readers that validate both receipt forms before enabling any V2 writer.

For a fresh command the server locks the actor and assignee in UUID order.
An inactive actor or a role change since authentication returns 403 and
rolls back the claim. A completed replay keeps the original receipt.
The server rechecks open plans under lock and applies normal visit uniqueness,
assignment and Calendar rules. The purpose must fit the length limit before
and after NFC normalization. Comparison normalizes whitespace and Turkish
case. A missing structured purpose falls back to the plan title.
200 returns the creation receipt with jobCardId, customerId, actorId,
source ROUTINE_ROOT and normalized input. Replay with the same key and payload
returns that receipt even after approval. The first routine approval supplies
the cycle reference.

Invalid input returns 400, STAFF receives 403 and unknown customers return
404. A stale review, busy plan, duplicate purpose, unavailable review schema
or scheduling conflict returns 409. This includes a plain 088 database
without the pending ledger or a missing or disabled identity trigger.
Refresh the review before changing the request and use a new command UUID.
Corrupt creation, schedule or assignment evidence blocks the start.

General PATCH rejects a change of customer or engagement kind on an independent
root with 400 VALIDATION_ERROR, even before membership exists and when this
server runs without a ledger reader. Authorized scheduling and reassignment
remain available. A creation replay still returns the original appointment
and assignee.

### ENG-B.1 controlled manager review

For verified routine roots and active members, V2 accepts complete HELD and
NOT_HELD declarations with either intent below. REQUEST_ROUTINE_END requires
endRequestReason. An OTHER explanation is a separate required field. GY has
no time preview. SUBMIT takes no follow-up proposal, including for linked sales.
For open meetings that cannot be projected to V1, including GY and confirmed
OTHER or NOT_INTERESTED routine plans, GET follow-up-suggestion returns
409 MEETING_CONTRACT_UPGRADE_REQUIRED. Read draftReadiness via V2 instead.

APPROVE targets the immutable meetingSubmissionId, current card and applicable
sale versions, and the active member's expectedVisitCycle (id and version).
The first decision on a root omits the cycle reference.

| Staff intent | Manager decision | Effect |
| --- | --- | --- |
| NO_ADDITIONAL_FOLLOW_UP | ROUTINE_CONTINUE | One automatic visit, 14 local days for INTERESTED and seven otherwise |
| NO_ADDITIONAL_FOLLOW_UP | ROUTINE_CONTINUE_RESCHEDULED | One visit at the validated explicit followUp.scheduledAt |
| REQUEST_ROUTINE_END | ROUTINE_END_ACCEPTED | No followUp payload or successor. Only this cycle ends |
| REQUEST_ROUTINE_END | ROUTINE_END_REJECTED | One visit at a valid explicit time or the automatic seven-day target |

A reasoned V2 request-revision leaves membership unchanged. A missing or
incompatible decision, stale target or unavailable plan cannot close the
visit. Read the original declaration and resolution through V2 history.

### ENG-B.1 controlled draft follow-up time

`GET /api/job-cards/:id/meeting-details/follow-up-time?expectedVersion=N`
is a D03-6 preview for the active Staff assignee. The active ledger
runtime serves it. The sole parameter is the positive saved card
version. The existing follow-up suggestion endpoint is unchanged.

The server reads the saved typed declaration, validated routine root or active
member, current Staff and customer, organization timezone and occupancy in
one read-only repeatable-read snapshot. An IN_PROGRESS visit with a flexible
G7 or G14 draft can receive a time before effect confirmation. JOB-008 slot
selection is shared with automatic submission. The provisional legacy outcome
is not used to infer the interval. A phone request, fixed appointment,
unsupported draft or exhausted search cannot yield an automatic slot.

The private, non-cacheable response contains `jobCardId`, `jobCardVersion`,
`visitCycle` (null for a root without membership), `policyVersion`, `assignedTo`,
`type`, `timezone`, `targetDays`, `scheduledAt`, `scheduledEndsAt`, `evaluatedAt`
and `contextId`. The last field identifies the evaluated plan and source
context for equality checks. It confers no authority. Refresh after context
changes. The read does not reserve a slot, confirm intent, overwrite a
preference, persist a proposal or create a job.

Invalid query values return 400, non-Staff callers 403 and another assignee's
card 404. Reload on 409 `VERSION_CONFLICT`. A 409
`FOLLOW_UP_PROPOSAL_INVALID` supplies no automatic time.

#### Saving a draft preference

The active ledger runtime enables authenticated
`POST /api/job-cards/:id/meeting-details/follow-up-time`. Send
`clientActionId`, `expectedVersion`, the displayed GET's `contextId` and
`selectedAt` (an ISO instant). The assigned active Staff member must still
have an eligible draft. Under lock the server recomputes the plan, checks
version and context, minimum lead and occupancy. Refresh on 409. No slot
is reserved. Reuse the same action ID and payload to replay a saved choice.

A different instant requires `reason` from `CUSTOMER_REQUEST`,
`CUSTOMER_UNAVAILABLE`, `AWAITING_EVALUATION`, `STAFF_AVAILABILITY`,
`ROUTE_PLAN`, `EARLIER_ATTENTION` or `OTHER`. Only `OTHER` takes a required
`explanation` (1–240 trimmed code points). Omit both for the suggested time.
A preference never confirms an appointment, including `CUSTOMER_REQUEST`.

POST returns `jobCardId`, the incremented `jobCardVersion` and `preference`
with `savedVersion`, `selectedAt`, nullable reason and explanation, and
`suggestion` containing the original plan, version and context with server
revalidation time `verifiedAt`. GET with this feature enabled adds
`lastPreference` (this staff member's last saved choice or null). Treat it
as history even when the current slot is identical. Recalculation never
edits history.

#### Frozen D03-6 submission evidence

In the controlled ledger, single and sale-paired submission use the assigned
Staff member's latest choice since the previous submission for a confirmed
flexible G7/G14 effect. The displayed context must still match the effect and
cycle. A stale context requires a fresh choice. The server checks lead time
and occupancy again, including the source meeting. A conflict does not move
the chosen time. The submit request cannot supply its own snapshot.

Submission detail exposes optional `timePreference` to authorized management
and the original assignee with current read access. Version 1 contains
`savedVersion`, the saved `suggestion` (including its context and original
card version), `selectedAt`, `reason` and `explanation`. This evidence is
frozen with the submission. A later edit, withdrawal, reassignment or approval
does not replace it. The submitted proposal retains separate `aProposedAt`
and `aOrigin` fields (`SYSTEM` for the suggested time, `STAFF_ADJUSTED` for
a different choice). Neither sets `customerConfirmedAt`. Existing snapshots,
fixed appointments and submissions without a choice omit this extension.

The server configures the ledger schema independently of the HTTP route
flags. Clients cannot select it. The preview-only profile is the default
for a ledger repository. Both controlled runtime modes select `snapshot-v1`.

| Schema | Flexible submission behavior |
| --- | --- |
| `preview` (#809) | No preference table. Submit and replay using the original snapshot. |
| `draft-v1` (#810–812) | Submit without an extension when there is no applicable choice. A pending choice requires upgrade before submission. |
| `snapshot-v1` | Freeze the latest applicable choice and record its saved version and digest in a separate manifest in the same transaction. |

A profile/catalog mismatch or a draft-only profile with a pending choice
returns 503 `TIME_PREFERENCE_SCHEMA_REQUIRED`. The server checks before
reserving a new action and again at finalization. Restore validates the
configured stage. For snapshot v1, a missing extension or manifest entry,
a version mismatch, or a changed digest fails validation. A submission
without a choice has neither an extension nor a manifest entry.

The controlled snapshot catalog includes `submission_schema_retries`.
A schema error during finalization allows another attempt only after the
server confirms ROLLBACK and records a permit on the original 049 anchor.
The same actor and unchanged request can then retry against the matching
profile. The single or paired reservation retains its original 60-second
deadline. A failed preflight leaves the permit intact. An uncertain COMMIT
never grants a permit. The server replays a completed receipt when available
and otherwise keeps a live reservation in progress.

Withdrawal starts a new choice window. A resubmission without a new
choice omits the extension. A successor who can read the card cannot
read a predecessor's frozen preference or explanation.

### ENG-B.1 controlled bring-forward

`POST /api/job-cards/:id/bring-forward` requires authentication, the discovery
reader and explicit command registration. The active ledger runtime
enables moves. The default server leaves both routes unregistered.

| Required field | Contract |
| --- | --- |
| `clientActionId` | Nonblank operation ID, up to 255 characters |
| `expectedVersion` | Positive integer version of the selected card |
| `customerId` | UUID of its existing customer |
| `type`, `engagementKind` | Exactly `SALES_MEETING` and `FOLLOW_UP` |
| `scheduledAt` | ISO instant strictly after the server clock and before the existing start |
| `expectedVisitCycle` | Current member's cycle UUID and positive version as `{ id, version }`, otherwise explicit null |

No other body fields are accepted. A different purpose, delivery or sale needs
a separate job. The server returns 400 `INCOMPATIBLE_FOLLOW_UP_TYPE` for an
unsupported pair. The selected card, duration, assignee, source and membership
stay fixed. The move does not advance the cycle. Unmarked cards stay unmarked.

Management and the assigned Staff member may move an unstarted future
`NEW` or `ACCEPTED` follow-up. The transaction rechecks identity, live roles,
references, lifecycle evidence, cycle tip and versions, open requests, offer
eligibility, customer duplicates and occupancy. Out-of-scope cards return 404.
Stale plans and occupied times return 409. The command never starts the job.
The JOB-010 controlled exception governs renewal and acceptance.

The same transaction abandons pending and claimed Web Push deliveries for
the card's previous calendar reminders and clears their leases. The final
provider check requires the claimed lease under lock. A delivery completed
before the move remains in history, as do the original in-app events.

The 200 receipt contains `jobCardId`, `jobCardVersion`, `visitCycle`,
`previousScheduledAt`, `previousScheduledEndsAt`, `scheduledAt` and
`scheduledEndsAt`. Schedule revision, activity, offer and reminder effects and
the processed action commit together. Retry the original request with the same
key after response loss. Within organization, actor and `FOLLOW_UP_BRING_FORWARD`,
the same normalized request returns the original receipt subject to current
visibility. Reuse for another target or changed valid input returns 409
`CLIENT_ACTION_REUSED`. This command does not record customer confirmation.

### Returned delivery guidance

On a successful `GET /api/job-cards/:id` for a NEW product delivery with a
WITHDRAWN offer and no public close reason, `x-job-assignment-window` indicates
whether the window applies to this scheduled offer (1) or the offer is
historical (0). An absent header conveys no decision. This is a display hint
only. The authenticated actor's allowed commands still govern acceptance.
The JSON contract and internal close reason remain unchanged.

### CRUD and list

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/` | authenticated | scoped list with filters |
| POST | `/` | authenticated | idempotent JobCard creation |
| GET | `/:jobCardId` | visibility | detail with optional related sections |
| PATCH | `/:jobCardId` | edit policy | fields only; requires expected version |
| GET | `/board` | authenticated | read-only active-state projection plus closed counts |

List filters:

```text
status
type
assignedTo
customerId
priority
dueBefore
dueAfter
overdue
q
limit
offset
```

`type` accepts exactly `PRODUCT_DELIVERY`, `GENERAL_TASK`, or `SALES_MEETING`. Repeated scalar filters,
unknown values, and unknown query keys return `400 VALIDATION_ERROR`.

The list-only `status=openWork` covers NEW, ACCEPTED and IN_PROGRESS.
`status=completedThisMonth` covers COMPLETED productive work (excluding WEEKLY_REPORT)
with `manager_approved_at` in the organization-local calendar month of the request,
including the first midnight and excluding the next. Both support `assignedTo`
within the authenticated scope. Neither changes the five-state `active` filter.

`overdue=true` is a server-owned filter: the backend resolves the authoritative request
time through the organization timezone and applies `status IN (active statuses)` with
`due_date IS NOT NULL` and `due_date < (requestTime AT TIME ZONE organization.timezone)::date`.
Clients never compute the overdue boundary. `overdue=true` may be combined with an omitted
or `active` status only; any other status or a `dueBefore`/`dueAfter` combination returns
`400 VALIDATION_ERROR`. `overdue=false`, malformed values, and repeated parameters are
rejected. The board projection does not accept `overdue`.

The list response is canonical and paginated. Board cards reuse the same item shape,
group only `NEW`, `ACCEPTED`, `IN_PROGRESS`, `WAITING_APPROVAL`, and
`REVISION_REQUESTED`, and expose `COMPLETED`/`CANCELLED` as counts. Mobile clients use
the list route and do not request the board projection. Status filter values follow active
statuses plus `active` / `closed` / `all`; `PLANNED` is rejected as an unknown filter.

### POST `/api/job-cards`

The request body is one exact discriminated union:

```ts
type ProductDeliveryCreateInput = {
  clientActionId: string
  type: 'PRODUCT_DELIVERY'
  title: string
  description?: string | null
  customerId: string
  contactId?: string | null
  assignedTo: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  dueDate?: string | null
  scheduledAt: string
}

type GeneralTaskCreateInput = {
  clientActionId: string
  type: 'GENERAL_TASK'
  title: string
  assignedTo: string
  description?: string | null
  customerId?: string | null
  contactId?: string | null
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  dueDate?: string | null
  scheduledAt?: string | null
}

type SalesMeetingCreateInput = {
  clientActionId: string
  type: 'SALES_MEETING'
  title: string
  description?: string | null
  customerId: string
  contactId?: string | null
  assignedTo: string
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  dueDate: string
  scheduledAt: string
}

type JobCardCreateInput =
  | ProductDeliveryCreateInput
  | GeneralTaskCreateInput
  | SalesMeetingCreateInput
```

Unknown fields and delivery-item fields are rejected. Product Delivery requires a Customer
and a non-null `scheduledAt` (planned delivery instant). General Task permits nullable
Customer/Contact context and optional `scheduledAt`. Sales Meeting requires an active
Customer, organization-local planned calendar day in `dueDate`, and non-null
`scheduledAt` (planned meeting instant). Instants require an explicit offset or `Z`.
A non-null Contact requires an active same-organization Customer and must belong to it.

Create status:

| Actor and assignee | Initial status |
| --- | --- |
| Staff self-assigned | `ACCEPTED` with `acceptedAt` / `acceptedBy` set to the actor |
| Manager/Admin assigned to Staff | `NEW` without acceptance facts |

Web create forms pre-fill `scheduledAt` with a local default of now + 60 minutes rounded
up to the next 30-minute boundary. The default is applied only on initial form state;
retries and validation errors must not overwrite a user-edited value. Create never
populates delivery-item `deliveredAt` from that planned default.

Create and patch assignee resolution is shared by all three variants:

| Input and actor | Response |
| --- | --- |
| malformed `assignedTo` | `400 VALIDATION_ERROR` before lookup |
| Staff sends an ID other than their own | `403 FORBIDDEN` before lookup |
| missing or cross-organization assignee | `404 ASSIGNEE_NOT_FOUND` |
| inactive or non-Staff assignee | `403 FORBIDDEN` |

The Staff web form sends the authenticated Staff ID and renders no assignee selector.
Manager and Admin select an active same-organization Staff user.

At submit readiness, a persisted assignee that is no longer an active,
same-organization Staff user returns `400 ASSIGNEE_NOT_ELIGIBLE`. This existing Product
Delivery behavior is shared by all canonical JobCard types.

Response creates `JOB_CREATED` with the initial assignee in event metadata. Initial assignment does not create a second activity row.

### PATCH `/api/job-cards/:jobCardId`

Request:

```json
{
  "expectedVersion": 3,
  "title": "ABC Klinik ürün ve numune teslimi",
  "priority": "urgent",
  "dueDate": "2026-07-16",
  "scheduledAt": "2026-07-16T14:30:00+03:00"
}
```

Allowed only in `NEW`, `ACCEPTED`, `IN_PROGRESS`, and `REVISION_REQUESTED` according to
role and assignment. Status is not accepted as a free field. `WAITING_APPROVAL` rejects an
in-place patch; the UI first invokes the named withdrawal command and then patches the
resulting `IN_PROGRESS` card. `COMPLETED` and `CANCELLED` reject field patches.

`assignedTo` and `scheduledAt` may change only while status is `NEW` or `ACCEPTED`. After
`START`, both are rejected with `409 JOB_NOT_EDITABLE`.

Acceptance invalidation (same transaction as the field update):

- Management reassignment of an `ACCEPTED` job returns status to `NEW` and clears
  `acceptedAt` / `acceptedBy`.
- Management schedule change of an `ACCEPTED` job does the same.
- Staff schedule edit does not clear their own acceptance.
- Reassignment of a `NEW` job keeps status `NEW`.

When `assignedTo` changes, the successful patch appends `JOB_ASSIGNED`. Other meaningful
field changes append `JOB_FIELDS_UPDATED` with bounded old/new values. A patch that changes
assignment and other fields may append both canonical events in the same transaction
because they represent different business facts.

The patch samples its business instant **after** it holds the user locks and the JobCard
`FOR UPDATE` lock (OVR-5 §4.0), not before the transaction. That single instant drives
time validation, the appended schedule revision's `created_at`, the pre-mutation and
post-revision MUTATION producers, the deadline-extension boundary comparison and the
change-request `resolved_at`. A patch that waited behind another transaction is judged at
the moment it actually applies.

A management reassignment or reschedule that opens a new assignment offer may also record
RESCUE-005/C2 recovery evidence in that offer's activity metadata at the same instant; see
the note under the reoffer endpoint (JOB-017). The request and response are unchanged.

### PATCH for an accepted sales meeting

When the outcome review reports `resetCheck: true`, a manager changing the time
or assignee must confirm the meeting did not take place with `meetingNotHeld: true`.
This PATCH intent is never persisted as a JobCard field. Any other supplied value
returns 400. An open change request also requires a schedule change and
`changeRequestResolution: { changeRequestId, resolution: 'RESCHEDULED' }` for
that request in the same PATCH. Keeping the time and changing only the assignee
cannot satisfy this condition. These conflicts retain HTTP 409 and
`VERSION_CONFLICT`. Clients distinguish them using `details.reason`.

- `MEETING_EVIDENCE_EXISTS` takes precedence when a meeting time or outcome
  already exists. A negative answer cannot override the evidence. Keep other
  management decisions available.
- `MEETING_RESET_CONFIRMATION_REQUIRED` means the negative declaration is
  missing or the required schedule change and matching request resolution were
  not supplied together. Reload the job and review before retrying, even if
  the job version has not changed.

### Structured `VERSION_CONFLICT` reasons on outcome-protected JobCard writes

Other outcome-review and held-slot domain conflicts on JobCard writes also keep
HTTP 409 and `code: 'VERSION_CONFLICT'` for legacy-client compatibility and
identify the rule in `details.reason`:

- `OUTCOME_REVIEW_OPEN` — an open outcome review reserves the `NEW` card until
  the review is resolved or withdrawn.
- `OUTCOME_REVIEW_CONFLICT` — a database-level outcome-review guard rejected a
  conflicting write; reload the card before retrying.
- `OUTCOME_CORRECTION_NOT_ALLOWED` — changing an outcome-origin actual time
  (`meetingAt` or `deliveredAt`) is only allowed by the declarant during a
  revision and within the original evidence window.
- `HELD_SLOT_CHANGED`, `HELD_SLOT_ELAPSED`, `HELD_SLOT_EXPIRED_DECISION_REQUIRED`,
  `HELD_SLOT_REPLACEMENT_INVALID`, `HELD_SLOT_RELEASE_MATCHES_HELD_TIME`,
  `HELD_SLOT_MISMATCH` — `APPROVE` rejected because the reserved `FOLLOW_UP_HOLD`
  plan state, expiry or chosen follow-up slot does not match the approval intent.

### PATCH deadline extension and change-request resolution (OVR-5b)

Two optional request keys carry the OVR-5 write intent. They are request intent, never
JobCard columns:

```ts
type PatchDeadlineExtensionInput = {
  expectedVersion: number
  // ...ordinary editable fields
  /** Required when the change ends at least one open deadline obligation. */
  deadlineExtensionReason?: string
  /**
   * Resolves the job's OPEN change request atomically. RESCHEDULED accompanies
   * a schedule revision; CORRECTED is evidence-bound and requires an
   * attestation note.
   */
  changeRequestResolution?:
    | { changeRequestId: string; resolution: 'RESCHEDULED'; note?: string | null }
    | { changeRequestId: string; resolution: 'CORRECTED'; note: string }
}
```

- `deadlineExtensionReason` is validated whenever it is sent: a non-string or more than
  500 trimmed characters is `400 VALIDATION_ERROR` with
  `fieldErrors.deadlineExtensionReason`. A blank string means "no reason". A reason sent
  when nothing ends is ignored and never stored.
- **Staff may not move a late deadline.** A STAFF patch that changes `dueDate`,
  `scheduledAt` or `scheduledEndsAt` on a job with an open `LATE_START` or
  `LATE_SUBMISSION` incident returns `409 DEADLINE_CHANGE_REQUIRES_MANAGEMENT`
  ("Gecikmesi açık işin tarihini yalnızca yönetim değiştirebilir. Değişiklik talebi
  gönderin.") and writes nothing. The rule runs after the existing `SALE` /
  `WEEKLY_REPORT` / JOB-010 `CUSTOMER_TIME_MANAGEMENT_ONLY` / `JOB_NOT_EDITABLE` guards
  and after the pre-mutation incident materialization, so its precedence is exact and a
  breach the scanner has not ticked yet still rolls back. A STAFF patch that sends
  `changeRequestResolution` is `400 VALIDATION_ERROR` with
  `fieldErrors.changeRequestResolution`.
- **Removing a governing deadline is refused (management).** A MANAGER/ADMIN patch that
  would make the first-late boundary of an open obligation `NULL` (for example
  `dueDate: null` on a General Task whose deadline is its due date) returns
  `409 OPEN_LATENESS_DEADLINE_REQUIRED` ("Gecikmesi açık işin son tarihi kaldırılamaz;
  ileri bir tarih seçin.") and writes nothing. Removing a field that is not the open
  obligation's governing deadline is allowed and ends nothing.
- **An extension ends the obligation.** A MANAGER/ADMIN patch that appends a schedule
  revision ends every still-open row of an affected `(job, delayType, episodeNo)` in the
  same transaction when the new first-late boundary is after the patch instant: the
  current `LATE_SUBMISSION` episode (with its `correctionDueAt` included) and `LATE_START`
  episode 1, in any status including `NEW`. Those rows receive `endedAt`, `endedBy`,
  `endReason = 'DEADLINE_EXTENDED'`, `endNote` and the appended revision; evidence
  (`deadlineAt`, `breachedAt`, accountability, `scheduleRevisionNo`, `source`) never
  changes. A new deadline still at or before the patch instant ends nothing.
  `APPROVAL_WAIT` is never ended. When at least one obligation ends without a reason the
  patch returns `400 DEADLINE_EXTENSION_REASON_REQUIRED` with
  `fieldErrors.deadlineExtensionReason` ("Gecikmeyi sonlandıran tarih değişikliği için
  gerekçe yazın.") and nothing is written. One `JOB_OVERDUE_ENDED_BY_EXTENSION` activity
  is appended per patch that ended something, with the delay types, per-episode old/new
  boundary, reason and revision number.
- **Atomic change-request resolution.** `changeRequestResolution` is accepted only from
  MANAGER/ADMIN (`STAFF` receives `400 VALIDATION_ERROR` with
  `fieldErrors.changeRequestResolution`). `RESCHEDULED` is accepted only when the same
  patch appends a schedule revision (`scheduledAt`, `scheduledEndsAt`, or `dueDate`
  change). `CORRECTED` (RESCUE-003/B) is evidence-bound to the named request:
  - The request must be this job's `OPEN` request with `reason_code = 'OTHER'`;
    another job's or an unknown id is `404 CHANGE_REQUEST_NOT_FOUND`, an already
    resolved one is `409 CHANGE_REQUEST_NOT_OPEN`.
  - `note` is required, trimmed, 1–2000 code points and attests how the persisted
    correction addressed the request.
  - The same patch must persist at least one supported evidence change: a real
    `description` change, or a permitted `SALES_MEETING` `customerId` or
    `engagementKind` change. `title`, `priority`, `contactId`, schedule/`dueDate`,
    `assignedTo` and other edits are never evidence on their own.
  - `WRONG_PRODUCT` and every other reason are unsupported for this command:
    leave the request open or close it with `ACKNOWLEDGED_ONLY`. The legacy
    `POST` endpoint above stays backward-compatible as a separate fact, but it is
    not an alternative route around this evidence rule. Unsupported
    reason/evidence, no-ops, missing/blank or oversized notes return
    `400 VALIDATION_ERROR` with `fieldErrors.changeRequestResolution` and write
    nothing.

  The named request must be this job's OPEN request: another job's or an unknown id is
  `404 CHANGE_REQUEST_NOT_FOUND`, an already resolved one is
  `409 CHANGE_REQUEST_NOT_OPEN`, and nothing is written. Only `RESCHEDULED` and
  `CORRECTED` are accepted here; the `RESCHEDULED` note is optional and at most 2 000
  characters. The resolution commits inside the patch transaction (state, resolution,
  `resolved_by`, `resolved_at` = the patch instant, `JOB_CHANGE_REQUEST_RESOLVED`
  activity, Staff notification and realtime event), in the users → JobCard →
  change-request lock order. A failed `CORRECTED` validation runs before the field
  write, and any later failure still rolls back the field edit, closure, activity and
  notification together. The server never resolves a request the patch did not name.
  A replay of the same patch fails with the ordinary `409 VERSION_CONFLICT` and
  resolves nothing twice.

  This patch command accepts no `linkedJobCardId` or replacement relation. A same
  tenant/customer job, a generic follow-up or an operator-selected row is not
  replacement evidence; `LINKED_JOB_CREATED` remains a legacy `POST` decision and
  historical records stay valid. JOB-009 cancellation replacement and SALE-002/003
  delivery replacement keep their own contracts.

### Overdue incident history (OVR-2 / OVR-4 / OVR-5 readers)

`GET /api/job-cards/:jobCardId/overdue-incidents?limit&offset`

MANAGER/ADMIN only (`403 FORBIDDEN` for STAFF before any lookup), newest breach first
(`breached_at DESC, id DESC`). An incident is one immutable breach fact: `delayType`
(`LATE_START` / `LATE_SUBMISSION` / `APPROVAL_WAIT`), `episodeNo`, `scheduleRevisionNo`,
`deadlineAt`, `breachedAt`, accountability (`accountableRole`, `accountableSource`,
`accountableUser: { id, name } | null`), `source`, `recordedAt`. Identity and evidence
fields never change.

The one-way closing facts are reported next to it:

- `recoveredAt: string | null`, `recoveryActor: { id, name } | null` — the lifecycle action
  that resolved the obligation.
- `endedAt: string | null`, `endedBy: { id, name } | null`,
  `endReason: 'DEADLINE_EXTENDED' | 'CARD_INVALIDATED' | null`, `endNote: string | null`,
  `endedByScheduleRevisionNo: number | null` — `DEADLINE_EXTENDED`: OVR-5, an authorized
  deadline extension ended the obligation; `CARD_INVALIDATED`: OVR-2 (2026-11-20), an
  administrative `INVALIDATE` ended it with the card, without a schedule revision or a
  note. Recovery and ending are mutually exclusive; an ended incident is
  never reported as recovered, on time or successfully completed. These five fields (and
  `endedDurationSeconds` below) are null on a non-ended row.
- `totalDelaySeconds` — `recoveredAt - breachedAt` in whole seconds; `null` while open and
  `null` for an ended row.
- `endedDurationSeconds` — `endedAt - breachedAt` in whole seconds (same rounding);
  `null` for a non-ended row.
- `manualReminderSentAt`, `manualReminderCount` — OVR-4 manual manager reminders of that
  incident (LATE_SUBMISSION only) up to the closing instant (`recoveredAt` or `endedAt`);
  statistics stop at `endedAt`. `postReminderDelaySeconds` = `recoveredAt -
  manualReminderSentAt`, `null` for ended rows.

`GET /api/job-cards/:jobCardId/submission-lateness` reports the canonical open
`LATE_SUBMISSION` breach of the job and the automatic/manual reminder state. "Open" means
`recovered_at IS NULL AND ended_at IS NULL` in every current-state reader: the open-late
list, the per-job snapshot, the scanner and OVR-4 discovery, the manual reminder guard
(`409 SUBMISSION_NOT_LATE`) and recovery. OVR-4 delivery state is keyed on the canonical
open incident: a reminder/escalation kind is due for an episode only while no delivery of
that kind references a still-open incident of the same `(job, delayType, episodeNo)`.

### Sale origin and standalone creation (SALE-001 / SALE-002 S1)

`POST /api/job-cards/sales` creates a standalone `SALE` with no source visit
(authenticated; no legacy `includeSaleCapability` opt-in is required for this new
surface):

```ts
type SaleStandaloneCreateInput = {
  clientActionId: string
  title: string                        // 1–255 code points after trim
  description?: string | null         // ≤ 4000
  customerId: string                  // active, same organization
  assignedTo: string                  // STAFF: must equal the actor
  soldAt: string                      // ISO instant, not in the future
  saleContactId?: string | null       // active, belongs to customerId
  items: Array<{ productId: string; quantity: number }>  // 1–25 distinct active product lines
}
```

The body is a strict allowlist; `type`, `status`, `expectedSourceVersion`, source
fields and snapshots are rejected with `400 VALIDATION_ERROR`. STAFF create only
for themselves and receive `ACCEPTED`; MANAGER/ADMIN may name any active
same-organization STAFF user and receive `NEW`. `201` returns the existing
`{ jobCardId, version }` receipt. Idempotency is `SALE_STANDALONE_CREATE`
(discriminator `SALE_STANDALONE_CREATE:v1`, normalized body hash): replay returns
the original receipt and a changed payload is `409 CLIENT_ACTION_REUSED`. Errors
are the existing `CUSTOMER_NOT_FOUND`, `CUSTOMER_INACTIVE`,
`SALE_REFERENCE_NOT_ELIGIBLE`, `CONTACT_NOT_FOUND`, `CONTACT_NOT_IN_CUSTOMER`,
`CONTACT_INACTIVE`, `PRODUCT_NOT_FOUND`, `SALE_PRODUCT_DUPLICATE`,
`SALE_ITEM_LIMIT` and `SALE_TIME_INVALID`. Lock order is sorted users → customer
`FOR UPDATE` → sorted contacts `FOR SHARE` → sorted products `FOR SHARE` →
insert. The transaction writes the root, `job_card_sale_details` with every
source column NULL, items, `JOB_CREATED` plus one `SALE_ITEM_ADDED` per line,
realtime, and the receipt; it writes no delivery, follow-up or visit mutation.

`POST /api/job-cards/:visitId/sales` keeps its existing body and behavior; the
locked source visit may now be `IN_PROGRESS` **or** `COMPLETED` (a cancelled or
invalidated visit stays `409 SALE_FROM_VISIT_SOURCE_NOT_ELIGIBLE`). Customer,
assignee and origin snapshots are still derived from the visit, the one-active-sale
slot rule is unchanged, and the visit receives `SALE_FROM_VISIT_CREATED`.

`GET /api/job-cards/:saleId/sale-details` keeps the `sourceVisit` key. Its union
is now:

```ts
type SaleOrigin =
  | { kind: 'STANDALONE' }                                   // no source to conceal
  | { access: 'RESTRICTED'; kind: 'SALE_FROM_VISIT' }
  | { access: 'FULL'; kind: 'SALE_FROM_VISIT'; /* snapshots as before */ }
```

A standalone origin is exactly `{ kind: 'STANDALONE' }` and must not render the
restricted-source message. `job_cards.delivery_source_sale_id` exists from
migration `071_sale_standalone_and_delivery_link`; it is written only by the
sale approval delivery (SALE-002 S3, below).

### Coordinated visit+sale commands (SALE-002 §4, S2)

A `SALES_MEETING` visit plus its one active linked `SALE`
(`sale_source_visit_id`, status in `NEW/ACCEPTED/IN_PROGRESS/WAITING_APPROVAL/
REVISION_REQUESTED`) form a **pair**. Pair discovery is server-side: no route
accepts a card id of the other side, and the visit is the only submission and
approval surface.

While the source visit is live (`IN_PROGRESS`, `WAITING_APPROVAL`,
`REVISION_REQUESTED`) **and** both cards share one assignee, the five lifecycle
commands act on the pair. The five pair-capable handlers accept
`expectedSaleVersion` (`SUBMIT_FOR_APPROVAL`, `APPROVE`, `REQUEST_REVISION`,
`WITHDRAW_FROM_APPROVAL`, `RESUME`). `START`, accept/decline/release,
`CANCEL`/invalidate, the generic patch allowlists, `POST /:visitId/sales` and
the standalone sale create keep rejecting it with `400 VALIDATION_ERROR`.

| Command | Behavior |
| --- | --- |
| `SUBMIT_FOR_APPROVAL` (`:id` = visit) | Validates the visit first (`MEETING_NOT_READY`), then the linked sale (`400 SALE_NOT_READY` with `details: { readiness }`, nothing written; the same error and payload apply to a single-card sale submit), then moves both `→ WAITING_APPROVAL` in one transaction with one instant. A sale already `WAITING_APPROVAL` keeps its own submission facts (no second event). A sale in `NEW`/`REVISION_REQUESTED` is `409 SALE_PAIR_STATE_CONFLICT` with `allowedSaleCommand: ACCEPT_ASSIGNMENT` / `RESUME`. |
| `APPROVE` (`:id` = visit) | Completes the visit and completes the sale **only if** it is `WAITING_APPROVAL`. Both completed cards share `manager_approved_at/by/note`. The JOB-008 follow-up child is still created from the visit. A legacy sale in another state is left untouched and becomes independent. |
| `REQUEST_REVISION` | Moves the visit and, only when it is `WAITING_APPROVAL`, the sale; the same reason/instant/actor, one `JOB_REVISION_REQUESTED` per moved card. The OVR-5b correction deadline stays visit-only. |
| `WITHDRAW_FROM_APPROVAL` | Returns the visit to `IN_PROGRESS` and, only when it is `WAITING_APPROVAL`, the sale. Prior submission facts stay. |
| `RESUME` | Returns every pair card currently in `REVISION_REQUESTED` to `IN_PROGRESS`. |

`CANCEL`/`INVALIDATE` on the visit stay single-card and never cascade; after the
source is terminal the sale runs its own lifecycle. A pair whose assignees
diverge (pre-S2 data only) is **decoupled**: no redirects, no shared ids, each
card acts alone.

**Request identity.** `clientActionId` + operation key
(`JOB_SUBMIT_FOR_APPROVAL_PAIR:<visitId>`, `JOB_APPROVE_PAIR:<visitId>`,
`JOB_REQUEST_REVISION_PAIR:<visitId>`, `JOB_WITHDRAW_FROM_APPROVAL_PAIR:<visitId>`,
`JOB_RESUME_PAIR:<visitId>`) is the identity; the discriminator is
`<PAIR_OPERATION>:v1` and the hash covers
`{pairOperation, visitId, visitExpectedVersion, saleId, saleExpectedVersion,
note, revisionReason, followUpProposal, locationCapture}` (S3 adds normalized
`delivery`). As in the single-card lifecycle identity, the manager's approval follow-up
override (`approveFollowUp`, normalized the same way) and the OVR-5b `correctionDueAt`
(`REQUEST_REVISION`) are included **only when the client sent them** (present-only, so a
receipt recorded without them keeps replaying byte-identically). Replay returns the stored anchor (visit) detail and publishes
nothing; a changed `saleExpectedVersion`/note/proposal/location, or the same key
applied to a different linked sale, is `409 CLIENT_ACTION_REUSED`.

**Response.** The anchor detail gains `linkedSaleJobCardId` when the sale moved
in that command and `deliveryJobCardId` when the approval opened a delivery
(S3, below). Both are persisted in the stored receipt, so replays are
byte-identical.

**`expectedSaleVersion` rules.** Required iff a coordinated pair exists for the
command (`400 VALIDATION_ERROR` otherwise); supplied without one is
`409 SALE_PAIR_STATE_CONFLICT` with `details: { reason: 'NO_COORDINATED_PAIR' }`
(a race or a stale view, never a validation error). It is part of the request
hash in both cases.

**New error codes (all `409` unless noted).**

| Code | Raised when | `details` |
| --- | --- | --- |
| `SALE_SUBMIT_VIA_VISIT_REQUIRED` | single-card sale submit while the source visit is `IN_PROGRESS`/`REVISION_REQUESTED` | `{ visitId, saleId, saleStatus, allowedSaleCommand }` |
| `SALE_APPROVE_VIA_VISIT_REQUIRED` | single-card sale approve while the source is `WAITING_APPROVAL` | idem |
| `SALE_REVISION_VIA_VISIT_REQUIRED` | single-card sale revision request while the source is `WAITING_APPROVAL` | idem |
| `SALE_WITHDRAW_VIA_VISIT_REQUIRED` | single-card sale withdraw while the source is `WAITING_APPROVAL` | idem |
| `SALE_RESUME_VIA_VISIT_REQUIRED` | single-card sale resume while the source is `REVISION_REQUESTED` | idem |
| `SALE_PAIR_STATE_CONFLICT` | visit submit blocked by an unsubmittable linked sale; `expectedSaleVersion` missing/extra race. For a `NEW` linked sale (`allowedSaleCommand: ACCEPT_ASSIGNMENT`) the message is `Bağlı satış kaydı önce kabul edilmelidir.` | `{ visitId?, saleId?, saleStatus?, allowedSaleCommand? }` or `{ reason: 'NO_COORDINATED_PAIR' }` |
| `SALE_PAIR_ASSIGNEE_CONFLICT` | reassignment that would make a live pair diverge (either card) | `{ visitAssignee, requestedAssignee }` |
| `VALIDATION_ERROR` (`400`) | coordinated pair without `expectedSaleVersion` | `{ fieldErrors: { expectedSaleVersion } }` |

**Locking and atomicity (SALE-002 §4.6).** One transaction, two 049 intents and
two `job_cards` row locks, in the documented order:
`processed_actions claim → users (sorted) → customers → contacts → products →
job_cards (sorted by id) → intents`. The visit owns the anchor intent and the
receipt; the sale owns the participant intent `<anchor>:participant` with the
same `reserved_at`/`request_hash` and `expected_version = expectedSaleVersion`.
A definitive 4xx marks **both** intents `FAILED` with the same failure code, so
a corrected attempt needs a new `clientActionId` (049 §5.4). Expiry marks both
`LIFECYCLE_INTENT_EXPIRED`; there is no half-failed pair. The approve path takes
the customer lock **before** any `job_cards` row (single and pair), removing the
former `job_cards -> customers` inversion.

### Sale approval opens the delivery (SALE-002 §5, S3)

`POST /api/job-cards/:id/approve` accepts one optional `delivery` object next to
`clientActionId`, `expectedVersion`, `note`, `followUp` and `expectedSaleVersion`:

```ts
type SaleApprovalDelivery = {              // strict allowlist, every other key => 400
  assignedTo?: string                      // active same-org STAFF; omitted = the sale's assignee
  scheduledAt: string                      // ISO instant, required (JOB-006 §4)
  scheduledEndsAt?: string                 // must equal the canonical PRODUCT_DELIVERY end
  deliveryPurpose?: 'SALE' | 'SAMPLE' | 'CONSIGNMENT' | 'RETURN' | 'OTHER'   // default 'SALE'
  note?: string | null                     // trimmed, <= 4000; stored as the card description
  items: Array<{ productId: string; quantity: number }>   // 1-25 distinct, whole units 1..999999999
  pastStartAcknowledgement?: { code: 'CUSTOMER_CONFIRMED_LATER_TIME' | 'CUSTOMER_WAITING' | 'OTHER'; text: string }
}
```

`delivery: null` is invalid; absent means no delivery. `delivery` is accepted only
when the command **completes a `SALE`**: `:id` is an independent sale (standalone,
or its source visit is terminal), or `:id` is a visit whose coordinated sale is
`WAITING_APPROVAL` and is completed by the same pair approval. On any other
approval (a visit with no coordinated sale, a legacy visit whose sale is not
`WAITING_APPROVAL`, any other job type) the answer is `400 VALIDATION_ERROR` with
`details.fieldErrors.delivery`, and nothing is executed. Parser errors are field
errors rooted under `delivery.` (`delivery.scheduledAt`, `delivery.items`,
`delivery.items.quantity`, `delivery.note`, ...); the item batch, quantity,
purpose, past-start acknowledgement and canonical-end parsers are the ones the
plain Product Delivery create uses.

**One transaction.** The `PRODUCT_DELIVERY` card is created inside the same
finalization as the approval (single-sale approve and pair approve share one
helper): status `NEW`, `created_by` = the approving manager, `customer_id` = the
sale's customer, `delivery_source_sale_id` = the sale, `due_date` and
`source_job_card_id` NULL, title = the sale title (<= 255 code points), planned
items with `deliveredAt` NULL, the note as the card description (never a
`deliveryNote`), priority `normal`. Activities: `JOB_CREATED` and one
`DELIVERY_ITEM_ADDED` per line on the delivery, and `SALE_DELIVERY_CREATED` on the
sale with `{ deliveryJobCardId, assignedTo, scheduledAt, itemCount, items }`. The
JOB-010 assignment offer is opened as a direct producer with
`opened_reason = 'SALE_APPROVAL'`. Any failure rolls the approval back with it:
the sale (and visit) stay `WAITING_APPROVAL`, no card, item, offer or realtime
event exists, and both 049 intents are `FAILED`, so a corrected attempt needs a
new `clientActionId` (049 / SALE-002 §5.4).

**Response and replay.** The response is the existing anchor detail plus
`deliveryJobCardId` (and `followUpJobCardId` / `linkedSaleJobCardId` as before).
The id is persisted in the stored receipt; a replay returns it byte-identically,
creates nothing and publishes nothing. The normalized `delivery` is part of the
request hash for both the single approve (`JOB_CARD_LIFECYCLE`) and the pair
approve (`JOB_APPROVE_PAIR:v1`), present-only (item lines keep request order,
instants are canonical, the note is trimmed); the same key with a different
delivery is `409 CLIENT_ACTION_REUSED`.

| Code | Raised when | `details` |
| --- | --- | --- |
| `VALIDATION_ERROR` (`400`) | malformed/unknown `delivery` member; `delivery` on an approval that completes no sale | `{ fieldErrors: { 'delivery' \| 'delivery.<field>' } }` |
| `ASSIGNMENT_WINDOW_TOO_SHORT` (`409`) | the planned window ends within the JOB-010 minimum window | `{ fieldErrors: { 'delivery.scheduledAt' } }` |
| `PAST_START_ACKNOWLEDGEMENT_REQUIRED` (`409`) | the planned start already passed and no acknowledgement was sent | `{ fieldErrors: { 'delivery.scheduledAt' } }` |
| `CUSTOMER_INACTIVE` (`409`) | the sale's customer is inactive; blocks the whole approval | - |
| `PRODUCT_NOT_FOUND` (`404`) | unknown, inactive or cross-organization product | - |
| `FORBIDDEN` / `ASSIGNEE_NOT_FOUND` | assignee is not an active same-organization STAFF user | - |
| `SALE_DELIVERY_ALREADY_EXISTS` (`409`) | the sale already has a delivery (unique index `job_cards_one_delivery_per_sale_idx`) | - |

**Lock order (ARC-003).** `processed_actions claim -> users (sorted, now
including the delivery assignee) -> customer -> products (sorted, FOR SHARE) ->
job_cards (sorted) -> intents`. The customer and product locks of an approval
are taken by one shared pre-JobCard `lockReferences` phase for the single and
the pair path, so no `job_cards -> customers/products/users` inversion exists.

**Realtime.** After commit only: `job.created` (and the offer's `job.updated`)
for the delivery, whose audience is the delivery assignee, the sale's assignee
and management; no event of the delivery carries the sale's `job-detail` key.

**Read side.** The job detail of a delivery gains `deliverySourceSaleId`: the
source sale id when the viewer can read the sale (management, or the sale's own
assignee), otherwise `null`. The job detail of a sale gains
`linkedDelivery: { id, status } | null`: `null` when no delivery exists;
`{ id, status }` for management and for the delivery's assignee; `{ id: null, status }`
for the sale's owner when another staff member carries the delivery (its existence and
status are visible, its id is not). The web client accepts `id: null`. Both are keys of
the JobCard detail DTO on every card type (null where not applicable); the
`GET /:saleId/sale-details` projection is unchanged. The sale
activity timeline projects `SALE_DELIVERY_CREATED` as
`{ kind: 'SALE_DELIVERY', deliveryJobCardId, assignedTo, scheduledAt, itemCount, items }`
for sale-capable readers and as `{ kind: 'NONE' }` for every other reader.

### Delivery continuity read (SALE-003.1B)

From SALE-003.1B, `linkedDelivery` is the sale's **current** delivery attempt in chain order
(`delivery_predecessor_id`): a live attempt, else the completed one, else the last attempt.
Its shape and id-hiding are unchanged. Until slice C replaces 071's index a sale still has
at most one linked delivery. When the chain is invalid, or longer than the technical read
bound, the same priority is applied to creation order instead (newest live attempt, else
newest completed, else newest attempt). The field carries no attempt number, so it never
claims a chain position, and the job detail never fails because of the bound.

`GET /api/job-cards/:saleId/delivery-continuity` is a read-only, dedicated surface (no
`includeSaleCapability` opt-in). Access matches `sale-details`: management reads any sale of
its organization, STAFF only a sale assigned to them; anything else is `404
JOB_CARD_NOT_FOUND`. One SQL statement reads the sale and its linked attempts, so the
versions, chain and evidence class come from one view. The statement itself reads at most
21 attempts (the read bound plus one) and only their items.

```json
{
  "saleId": "uuid", "saleVersion": 7,
  "chainStatus": "VALID | INVALID",
  "current": null | { "attemptNumber": 1, "id": "uuid|null", "version": 3, "status": "COMPLETED", "scheduledAt": "iso|null" },
  "previous": [ { "attemptNumber": 1, "id": "uuid|null", "status": "CANCELLED", "scheduledAt": "iso|null", "reason": "text|null" } ],
  "evidenceClass": "NONE | STARTED | DECLARED | UNVERIFIABLE",
  "reconciliationRequired": false,
  "availableAction": "NONE",
  "blockedReason": "FEATURE_DISABLED | null",
  "confirmationRequired": false
}
```

- `previous` is in chain order (oldest first) and excludes `current`.
- STAFF see an attempt id and its cancel reason only for attempts assigned to them; only
  management receives `current.version`.
- `evidenceClass` is the highest class of the sale's attempts (SALE-003A).
  `reconciliationRequired` is computed on every read: the evidence class is `DECLARED` or
  `UNVERIFIABLE` and there is no live or completed attempt. It is a warning, not a lifecycle
  status.
- `chainStatus: "INVALID"` means the predecessor links do not form one trustworthy history
  (fork, cycle, another sale, a non-replaceable predecessor, more than one root). No order is
  invented: `current` is `null`, `previous` is `[]`, `evidenceClass` is `UNVERIFIABLE` and
  `reconciliationRequired` is `true` even when a live or completed attempt exists. The UI
  shows a data-integrity warning with the legacy `linkedDelivery` facts.
- The action is computed by the server, never by the client (SALE-003.1C). STAFF always get
  `availableAction: "NONE"`, `blockedReason: null`. For management, the first matching row
  wins:

  | Condition | `availableAction` | `blockedReason` |
  |---|---|---|
  | `SALE_DELIVERY_ATTEMPTS_ENABLED` is off | `NONE` | `FEATURE_DISABLED` |
  | Sale not `COMPLETED` or its customer is inactive | `NONE` | `SALE_NOT_ELIGIBLE` |
  | A live attempt exists | `NONE` | `LIVE_ATTEMPT` |
  | A completed attempt exists | `NONE` | `COMPLETED` |
  | `chainStatus` is `INVALID`, or `evidenceClass` is `DECLARED` / `UNVERIFIABLE` | `NONE` | `RECONCILIATION` |
  | No attempt | `OPEN_FIRST` | `null` |
  | Otherwise (class `NONE` or `STARTED`) | `OPEN_REPLACEMENT` | `null` |

  `confirmationRequired` is `true` only for `OPEN_REPLACEMENT` with `evidenceClass:
  "STARTED"`. `current.version` (management only) is the `expectedPreviousVersion` of a
  replacement. An `INVALIDATED` sale is not `COMPLETED`, so it is `SALE_NOT_ELIGIBLE`.
- More than 20 linked attempts returns `409 DELIVERY_CHAIN_LIMIT`, a technical read bound,
  not a product rule and not reconciliation. The delivery-attempt command refuses a new
  attempt when the sale already has 20, so it never creates a chain this read cannot read.
- Realtime: an event on a linked delivery card also invalidates `job-detail:<saleId>`. The
  link is resolved at replay against current access: management and the delivery assignee
  get the full event (management also the sale key); the current STAFF sale owner who does
  not carry the delivery gets a sale-only `job.updated` signal (sale id, that one key, no
  actor, no delivery identity) even when the stored audience names them (SALE-002 §5.5),
  unless they are a participant of that very delivery handover; a delivery assignee who does
  not own the sale gets no sale key. Every job-card event of a linked delivery, from any
  producer including staff offboarding, stores a never-delivered hint key at insert time, so
  the live stream wakes the sale owner through the existing current-access probe.
  Offboarding publishes its job-card events after commit like every other producer. The sale page re-reads this endpoint whenever it commits a
  canonical job detail (realtime, reconnect, reload).

### POST `/api/job-cards/:saleId/delivery-attempts` (SALE-003.1C)

Opens the first delivery of an approved sale that has none (late delivery, C-1) or a
replacement attempt after a cancelled or invalidated attempt (C-2). Behind
`SALE_DELIVERY_ATTEMPTS_ENABLED` (default `false`). Migration `079` replaces 071's
`job_cards_one_delivery_per_sale_idx` with `job_cards_one_open_or_completed_delivery_per_sale_idx`
(at most one live attempt and no new attempt after a completed one).

Authorization runs before the critical-action receipt lookup: the request actor's current
role must be MANAGER or ADMIN and the sale must be readable in their organization. A user who
lost the role or access gets the same error with or without a stored receipt, so a replay
never returns a receipt, sale id or delivery id to them. Operation key
`SALE_DELIVERY_ATTEMPT:<saleId>`. Unknown top-level or `delivery` keys are rejected.

```json
{
  "clientActionId": "uuid",
  "expectedVersion": 7,
  "previousDeliveryId": "uuid",
  "expectedPreviousVersion": 4,
  "reason": "Müşteri yerinde bulunamadı",
  "notDeliveredConfirmed": true,
  "delivery": {
    "assignedTo": "uuid",
    "scheduledAt": "iso",
    "scheduledEndsAt": "iso",
    "deliveryPurpose": "SALE",
    "note": "text|null",
    "items": [{ "productId": "uuid", "quantity": 20 }],
    "pastStartAcknowledgement": { "...": "same shape as the approval delivery" }
  }
}
```

- `expectedVersion` is the sale version. `previousDeliveryId` and `expectedPreviousVersion` are
  both required when the sale has attempts and both forbidden when it has none (one without
  the other is `400`). The previous attempt must be the chain tip.
- `reason` (the lifecycle note bound, not blank) is required for a replacement and optional for
  the first late delivery.
- `notDeliveredConfirmed` must be `true` when the attempts' evidence class is `STARTED`; `true`
  in any other class is `400 VALIDATION_ERROR` on `notDeliveredConfirmed`. `false` means the
  same as omitting it. The confirmation
  text is "Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum."
- `delivery` is parsed exactly like the approval `delivery` object (SALE-002 §5): same fields,
  same validation, field errors under `delivery.`, JOB-010 offer window and past-start
  acknowledgement unchanged. `assignedTo` omitted means the sale's assignee.

Steps, in one transaction after authorization and replay: lock order assignee user → customer →
products (`FOR SHARE`, sorted) → sale `FOR UPDATE` → the sale's attempts `FOR UPDATE` by id →
re-read the attempt set (a different set is `409 SALE_DELIVERY_ATTEMPTS_CHANGED`, retryable).
The sale is locked before its attempts on purpose: every writer of a sale-linked delivery locks
the sale first, so the set cannot grow after that lock. Then: sale checks; chain and live/completed
checks; the evidence class from the markers **and** a fresh re-read of every attempt's history
(`deriveDeliveryEvidenceFromHistory`; a marker/history mismatch blocks and is logged); the
delivery is created through the same internal path as the approval delivery with
`delivery_predecessor_id = previousDeliveryId`, status `NEW`, offer reason
`SALE_DELIVERY_ATTEMPT`; the sale version is bumped; `JOB_CREATED` on the new card and
`SALE_DELIVERY_CREATED` on the sale with `origin` (`LATE` | `REPLACEMENT`; the approval path now
writes `APPROVAL`, and a missing `origin` in older rows reads as `APPROVAL`), `predecessorId`,
`reason`, `evidenceClass` and `notDeliveredConfirmed`. Realtime is published after commit and
carries no name, contact or reason text.

`201` response (replay returns the original receipt):

```json
{ "saleId": "uuid", "saleVersion": 8, "deliveryId": "uuid", "deliveryVersion": 3, "attemptNumber": 2 }
```

`deliveryVersion` is the delivery's version after every item was added.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Shape, unknown keys, field rules above, `delivery.*` field errors |
| 403 | `FORBIDDEN` | Current role is STAFF |
| 404 | `JOB_CARD_NOT_FOUND` | Sale missing, not a sale, other organization, or no longer readable |
| 409 | `SALE_DELIVERY_ATTEMPTS_DISABLED` | Flag off |
| 409 | `VERSION_CONFLICT` | Sale or previous attempt version differs |
| 409 | `SALE_NOT_ELIGIBLE` | Sale not `COMPLETED` (incl. `INVALIDATED`) or its customer is inactive |
| 409 | `SALE_DELIVERY_OPEN_OR_COMPLETED` | A live or completed attempt exists (also the new partial index) |
| 409 | `SALE_DELIVERY_CHAIN_CONFLICT` | Previous attempt given without attempts, missing with attempts, not the tip, or the root/successor index |
| 409 | `SALE_DELIVERY_RECONCILIATION_REQUIRED` | Chain invalid, or class `DECLARED` / `UNVERIFIABLE` (markers or history) |
| 409 | `SALE_DELIVERY_CONFIRMATION_REQUIRED` | Class `STARTED` without `notDeliveredConfirmed: true` |
| 409 | `SALE_DELIVERY_ATTEMPTS_CHANGED` | Attempt set changed between lock and re-read |
| 409 | `DELIVERY_CHAIN_LIMIT` | The sale already has 20 attempts (the read bound); a technical bound, not a product rule |

Customer, calendar, product and offer-window errors keep their existing codes and the
`delivery.*` field. `23505` is mapped only by constraint name; any other integrity error is
raised unchanged. No stock, accounting or finance row is written.

### Database note: SALE without START (SALE-002 R9, migration `072`)

Accepted Q1 allows `SUBMIT_FOR_APPROVAL` from `ACCEPTED` for a `SALE`, so a sale
may reach `WAITING_APPROVAL`/`IN_PROGRESS`/`COMPLETED` without a START.
`006_job_cards_started_status_timestamp_check` required `started_at` for those
statuses; migration `072_sale_submit_without_start` exempts `type = 'SALE'`.
Nothing is fabricated: no `STARTED` accountability fact is written and
`started_at` stays NULL. `072` is additive (a weaker predicate; every existing
row still satisfies it), is deployed schema-first, and moves
`HEALTH_SCHEMA_VERSION` to `072_sale_submit_without_start`.


### POST `/api/job-cards/available-slots` (advisory preview)

Authenticated; role and assignee eligibility are unchanged. Request:
`{ type: 'SALES_MEETING' | 'PRODUCT_DELIVERY', customerId, assignedTo, scheduledAt,
scheduledEndsAt?, jobCardId?, expectedJobVersion? }`. The preview writes nothing (no offer,
activity, schedule revision, audit, notification or realtime event) and is advisory only; the
version-checked `PATCH` remains the atomic booking guard.

`expectedJobVersion` is an optional positive safe integer read precondition (the RESCUE-004/C
current-vs-alternate comparison transport). It requires a non-null `jobCardId`; a null or
non-safe-integer value, or supplying it without a non-null `jobCardId`, is `400
VALIDATION_ERROR`. When present, the JobCard read in the same transaction that supplies the
persisted duration must still be at this version. A stale precondition is `409
VERSION_CONFLICT`, returns no slots and writes nothing. Only a reachable, editable
same-organization job with an eligible assignee and customer reaches the comparison, so
unknown, cross-organization and unauthorized `jobCardId` values keep their `404
JOB_CARD_NOT_FOUND` concealment, and the existing `404 ASSIGNEE_NOT_FOUND` / `403 FORBIDDEN` /
`404 CUSTOMER_NOT_FOUND` responses keep their precedence.

A versioned request returns `{ slots, jobVersion }`, including when `slots` is empty;
`jobVersion` is the version from that same read, never the request value. A request without
`expectedJobVersion` keeps the legacy `{ slots }` response exactly.

## 11. Delivery Items

| Method | Path | Roles | Idempotency |
| --- | --- | --- | --- |
| GET | `/:jobCardId/delivery-items` | visibility | none |
| POST | `/:jobCardId/delivery-items` | edit policy | required |
| PATCH | `/:jobCardId/delivery-items/:itemId` | edit policy | not processed-cache by default |
| DELETE | `/:jobCardId/delivery-items/:itemId` | edit policy | not processed-cache by default |

Delivery-item POST and PATCH share a date-only `expiryDate` normalizer. Valid
`YYYY-MM-DD` and unpadded `YYYY-M-D` values normalize to `YYYY-MM-DD` before
hashing and persistence; null/undefined normalize to null when creating a record.
PATCH omission preserves the current field. Invalid calendar dates, year zero,
timestamps and ambiguous locale formats return `400 VALIDATION_ERROR`. For example,
`2026-9-1` and `2026-09-01` have the same request identity; `2026-02-29` is invalid.
No migration or historical backfill is performed.

### POST delivery item

```json
{
  "clientActionId": "uuid",
  "expectedVersion": 1,
  "productId": "uuid",
  "deliveryPurpose": "SAMPLE",
  "deliveredAt": "2026-07-10T11:30:00+03:00",
  "quantity": 2,
  "lotNo": "L-001",
  "serialNo": null,
  "expiryDate": "2028-06-30",
  "deliveryNote": "Doktor değerlendirmesi için bırakıldı"
}
```

Rules:

- Parent type must be `PRODUCT_DELIVERY`.
- Parent must be in an editable state.
- Product belongs to the authenticated organization and is active at creation.
- Quantity is a whole-unit product count in 1–999999999 (DELIVERY-QTY-001);
  fractions, zero, negatives and overflow are rejected without rounding.
- Purpose is one canonical delivery purpose.
- Delivered time (`deliveredAt`) is the actual delivery instant. It may be null while the
  job is still being planned or prepared; submission requires every item to have a valid
  actual time. Never copy `job.scheduledAt` into `deliveredAt`.
- Product name, SKU, model, and unit snapshots come from the catalog.
- Price and financial fields are rejected as unknown input.

Successful commands append `DELIVERY_ITEM_ADDED`, `DELIVERY_ITEM_UPDATED`, or `DELIVERY_ITEM_REMOVED` and increment JobCard version atomically.

## 12. Sales Meeting Details

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/:jobCardId/meeting-details` | visible Sales Meeting | canonical structured result |
| PATCH | `/:jobCardId/meeting-details` | edit policy | target-scoped idempotent update |
| GET | `/:jobCardId/meeting-submissions` | visible Sales Meeting | ENG-2a submission history page |
| GET | `/:jobCardId/meeting-submissions/:submissionId` | visible Sales Meeting | ENG-2a frozen submission and resolution |

Canonical response:

```ts
type MeetingOutcome =
  | 'POSITIVE'
  | 'FOLLOW_UP_REQUIRED'
  | 'NO_DECISION'
  | 'NOT_INTERESTED'

type MeetingDetails = {
  jobCardId: string
  meetingAt: string | null
  outcome: MeetingOutcome | null
  meetingSummary: string | null
  nextFollowUpAt: string | null
  jobCardVersion: number
}
```

PATCH accepts exactly `clientActionId`, `expectedVersion`, and at least one of
`meetingAt`, `outcome`, `meetingSummary`, or `nextFollowUpAt`. Instants require an explicit
offset or `Z`. Summary is trimmed, blank becomes null, and the maximum is 4000 Unicode
code points. A follow-up, when present, must be strictly later than `meetingAt`.

Parent concealment occurs before the Sales Meeting type guard and version/detail work.
Malformed `:jobCardId` returns `404 JOB_CARD_NOT_FOUND` before PostgreSQL; a visible
non-meeting parent returns `409 INVALID_JOB_TYPE`. `NEW`, `ACCEPTED`, `WAITING_APPROVAL`,
`COMPLETED`, and `CANCELLED` reuse exact `409 JOB_NOT_EDITABLE` with
`JobCard bu durumda düzenlenemez.` Stale version returns `409 VERSION_CONFLICT`.
A body without any result field returns `400 VALIDATION_ERROR`; a valid canonical no-op returns
`400 MEETING_DETAILS_UNCHANGED` with `Görüşme sonucunda kaydedilecek bir değişiklik yok.`
A successful transaction locks
JobCard then detail, updates the result, increments the parent version once, and appends
one `MEETING_DETAILS_UPDATED` event containing only ordered changed-field names.

### 12.1 Versioned meeting reader (ENG-2a)

The owning contract is
[ENG-2 başlangıç planı](docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md)
§3–4. Every request first applies the GET access rules above (concealment, Sales Meeting
type guard, meeting-result visibility); only then is the version or paging input checked.

- `GET /:jobCardId/meeting-details` without `meetingContractVersion`, or with `1`, keeps the
  V1 shape above and the 056 `includeMetContactCapability` gate. On a typed card
  (`detail_format = 1`) V1 answers only when the K3 projection is lossless; otherwise
  `409 MEETING_CONTRACT_UPGRADE_REQUIRED`. A stored legacy value that contradicts K3 returns
  `500 MEETING_HISTORY_INTEGRITY_VIOLATION`.
- `meetingContractVersion=2` returns `{ contractVersion: 2, jobCardId, jobCardVersion,
  detailFormat, legacy, declaration, effectConfirmation, classification, history }`.
  With the controlled ledger, the base row and optional decision evidence share one
  read-only repeatable-read snapshot. `classification` is one of `TYPED`, `NOT_ENTERED`, `LEGACY_HELD`,
  `LEGACY_NOT_HELD_2A`, `UNKNOWN_LEGACY`; `UNKNOWN_LEGACY` is a valid result, not an error.
  `history` is `{ openSubmissionId, writerCoverage: 'NONE' | 'PARTIAL' }`. Any other value
  returns `400 MEETING_CONTRACT_VERSION_UNSUPPORTED`.
- In the controlled ledger, a manager or admin reading a typed
  `WAITING_APPROVAL` visit also receives `managerReview`, including during a writer pause.
  The pause still suppresses draft readiness and new draft writes.
  The review’s `submission` is the open
  snapshot (A), with the original preference when present, excluding sale fields.
  `currentProposal` (B) and `proposalChanges` are checked against the stored change chain
  and current card. `source` identifies the visit class. `targetDays` is the automatic
  continuation target for a routine review without a proposed time. It reserves no slot.
  Only active members send the returned `visitCycle` as `expectedVisitCycle` on approval.
  Both typed approval and revision bind `meetingSubmissionId` and use query version 2.
  Revision sends neither a cycle nor a decision.
- On a completed typed ledger visit, authorized readers get `approvedPlan` from the latest
  submission's APPROVE resolution. It includes `decision`, `proposedAt`, `reviewedAt`,
  `scheduledAt`, `assignedTo`, `preapprovalOperationalChange`, `managerAdjusted` and
  `systemRescheduled`. The committed time and assignee (C) remain historical even when
  the child is later rescheduled. A no-visit resolution has null time and assignee.
  For `NON_ROUTINE_FOLLOW_UP` only, the V2 meeting-details request must include
  `includeOneOffPlan=true` to receive this optional projection. Earlier readers
  keep the original declaration and history without an unsupported decision.
  The writer switch does not change this read contract.
  This projection carries no staff preference explanation, sale, delivery or receipt IDs.
- `GET /:jobCardId/meeting-submissions?limit=&beforeVersion=` returns
  `{ items, nextBeforeVersion, writerCoverage }`, newest `submittedVersion` first. `limit` is
  1–50 (default 20); `beforeVersion` is a positive integer. A malformed, repeated or unknown
  query parameter returns `400 VALIDATION_ERROR`. A submission created between pages never
  repeats an earlier row.
- `GET /:jobCardId/meeting-submissions/:submissionId` returns the frozen snapshot and its
  resolution (`null` while open). An id outside the card, organization or UUID format returns
  `404 MEETING_SUBMISSION_NOT_FOUND`. Sale participant ids appear only with
  `includeSaleCapability=true` and when the caller can read that sale card; internal intent
  and receipt ids are never serialized, including inside `resolution.proposalChangeEvidence`,
  which is projected with an explicit field list (`activityId`, `previousActivityId`,
  `actorId`, `previousJobVersion`, `resultingJobVersion`, `source`, `before`, `after`).
- History evidence that does not match the physical rows returns
  `500 MEETING_HISTORY_INTEGRITY_VIOLATION` with a fixed generic message; no name, summary,
  customer statement or receipt body is placed in the error.

## 13. Notes and Activity

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/:jobCardId/notes` | visibility | paginated notes |
| POST | `/:jobCardId/notes` | note policy | append non-empty note |
| GET | `/:jobCardId/activity` | visibility | paginated immutable timeline |

Note request:

```json
{
  "clientActionId": "uuid",
  "note": "Teslim alan kişi bilgisi düzeltme notunda belirtildi."
}
```

Product Delivery and General Task retain note creation across lifecycle states. Sales
Meeting note creation is allowed in `NEW`, `ACCEPTED`, `IN_PROGRESS`, and
`REVISION_REQUESTED` so assigned Staff can communicate before start; review and terminal
states return exact `409 JOB_NOT_EDITABLE`. Note reads remain available for persisted
read-only history. Successful addition atomically appends `NOTE_ADDED`.
Notes are append-only through the application contract; no public or repository
update/delete operation exists.

## 14. Named JobCard Commands

There is no generic transition route. There is no public `/plan` route.

| Method | Path | From | To | Roles |
| --- | --- | --- | --- | --- |
| POST | `/:id/accept` | NEW | ACCEPTED | assigned staff only |
| POST | `/:id/start` | ACCEPTED | IN_PROGRESS | staff own, manager, admin |
| POST | `/:id/submit-for-approval` | IN_PROGRESS | WAITING_APPROVAL | staff own, manager, admin |
| POST | `/:id/approve` | WAITING_APPROVAL | COMPLETED | manager, admin |
| POST | `/:id/request-revision` | WAITING_APPROVAL | REVISION_REQUESTED | manager, admin |
| POST | `/:id/withdraw-from-approval` | WAITING_APPROVAL | IN_PROGRESS | assigned staff, manager, admin |
| POST | `/:id/resume` | REVISION_REQUESTED | IN_PROGRESS | staff own, manager, admin |
| POST | `/:id/cancel` | NEW, ACCEPTED, IN_PROGRESS, WAITING_APPROVAL, or REVISION_REQUESTED | CANCELLED | assigned staff own, manager, admin |

Base lifecycle command body:

```json
{
  "clientActionId": "uuid",
  "expectedVersion": 6,
  "note": "İşlem açıklaması"
}
```

`request-revision` requires `revisionReason`; `cancel` requires `cancelReason` according to cancellation policy.

### Revision correction deadline (OVR-5b)

`POST /api/job-cards/:id/request-revision` accepts one optional extra key:

```json
{
  "clientActionId": "uuid",
  "expectedVersion": 6,
  "revisionReason": "Fotoğraflar eksik.",
  "correctionDueAt": "2026-11-22T09:00:00.000Z"
}
```

- **Syntax first.** `correctionDueAt` must be a valid ISO instant string. A `null`,
  non-string or unparsable value returns `400 VALIDATION_ERROR` with
  `fieldErrors.correctionDueAt` ("Geçerli bir düzeltme son tarihi seçin.") before the
  lifecycle intent is claimed and before the request hash is computed.
- **Bound under the 049 clock.** `reserved_at + 1 hour ≤ correctionDueAt ≤ reserved_at +
  14 days`, checked in the reservation preflight and again in finalize against the same
  `reserved_at`. Outside the bound returns `400 VALIDATION_ERROR` with
  `fieldErrors.correctionDueAt` ("Düzeltme son tarihi en az 1 saat, en fazla 14 gün
  sonrası olmalı.") and nothing is armed or written.
- **Stored value.** The activation row of the armed episode records the supplied value,
  or `reserved_at + 24 hours` when omitted. `WITHDRAW_FROM_APPROVAL` never stores one.
  When the job has no original effective submission deadline (no `scheduledEndsAt`, no
  `scheduledAt` except for SALES_MEETING, and no `dueDate`) nothing is stored and a
  syntactically valid supplied value is ignored: a correction never creates lateness
  where none existed. The bound is skipped in that case.
- The armed episode's effective deadline is `max(original effective deadline,
  correctionDueAt)`; equality at the effective deadline is still on time. The
  `JOB_REVISION_REQUESTED` activity metadata records the stored `correctionDueAt` (or
  `null`); the notification text is unchanged.
- **Idempotency.** The request hash includes the normalized `correctionDueAt` only when
  the client sent the key, so a pre-OVR-5b receipt recorded without it keeps replaying
  byte-identically and the same `clientActionId` with a different value conflicts.

`ACCEPT_ASSIGNMENT` is not gated by `scheduledAt`; the acceptance deadline belongs to
JOB-010 release 2b. `START` for `PRODUCT_DELIVERY` and `SALES_MEETING` is allowed from
`scheduledAt − 30 minutes` (inclusive); earlier needs a reschedule or a valid management
early-start authorization. Every other type keeps `requestTime >= scheduledAt`. See
[assignment acceptance and SLA](docs/features/assignment-acceptance-sla.md) §1 and §1a.

### Early-start authorization (JOB-010 release 1)

`POST /api/job-cards/:id/early-start-authorization`

```json
{ "clientActionId": "uuid", "expectedVersion": 6 }
```

MANAGER/ADMIN only (STAFF is rejected with `403 FORBIDDEN` before any lookup; unknown and
cross-org jobs stay `404 JOB_CARD_NOT_FOUND`). The JobCard row is locked, the version is
checked, `job_cards.version` increments and a `JOB_EARLY_START_AUTHORIZED` activity plus
its realtime `job.updated` event commit in the same transaction. The job must be
`PRODUCT_DELIVERY` or `SALES_MEETING`, in `NEW` or `ACCEPTED`, with a `scheduledAt`; otherwise
`409 EARLY_START_NOT_APPLICABLE`. A still-valid authorization returns
`409 EARLY_START_ALREADY_AUTHORIZED`; a stale version returns `409 VERSION_CONFLICT`; a replay
of the same `clientActionId` returns the stored receipt.

Response `200`:

```json
{ "jobCardId": "uuid", "authorizationId": "uuid", "grantedAt": "2026-11-20T08:00:00.000Z" }
```

The row records the assignee, the current schedule revision number and the planned interval
it was granted for. It stays valid only while that assignee and planned interval are
unchanged; a management reassignment or reschedule (and the Staff offboarding transfer)
voids it one-way in the same transaction with `REASSIGNED`, `RESCHEDULED` or
`OFFBOARDING_TRANSFER`. A `dueDate`-only change keeps it. The job detail exposes the
currently valid grant as `earlyStartAuthorization: { grantedAt, grantedBy: { id, name } } | null`.

Cancelling a follow-up visit (`type = SALES_MEETING` with `engagementKind = FOLLOW_UP`) also
requires `followUpContinuity` ([JOB-009](DECISIONS.md)); every other JobCard must omit it:

```json
{ "clientActionId": "uuid", "expectedVersion": 6, "cancelReason": "Müşteri bu hafta uygun değil",
  "followUpContinuity": { "decision": "RESCHEDULE", "scheduledAt": "2026-11-24T07:30:00.000Z" } }
```

```json
{ "clientActionId": "uuid", "expectedVersion": 6, "cancelReason": "Rakip firmayla anlaşma yaptı",
  "followUpContinuity": { "decision": "END_CYCLE", "endReason": "WORKS_WITH_COMPETITOR" } }
```

- `RESCHEDULE` cancels the visit and creates its replacement follow-up visit in the same
  transaction. `scheduledAt` must be in the future; the replacement keeps customer, contact,
  assignee, title, priority, source link and instructions, and passes the normal calendar
  availability and customer frequency checks.
- `END_CYCLE` persists `endReason` (`NOT_INTERESTED`, `WORKS_WITH_COMPETITOR`,
  `CUSTOMER_INACTIVE`, `DUPLICATE_RECORD`, `OTHER`) on the cancelled JobCard, exposed as
  `followUpCycleEndReason` in the lifecycle facts.
- Each object accepts exactly the keys shown. A missing decision returns
  `400 FOLLOW_UP_CANCEL_DECISION_REQUIRED`, a decision on any other JobCard
  `400 FOLLOW_UP_CANCEL_DECISION_INVALID`, a past replacement time
  `400 FOLLOW_UP_RESCHEDULE_IN_PAST`, and a malformed object `400 VALIDATION_ERROR`
  (`field: followUpContinuity`).
- The decision is part of the idempotent request identity; a cancel without it keeps its
  previous request hash.

### ENG-B.1 controlled one-off visits

This contract requires the controlled ledger binding. Training and demo
declarations use `NO_ADDITIONAL_FOLLOW_UP` for G0. A manager approves the
current submission with `NON_ROUTINE_NO_FOLLOW_UP`. A held session with
`REQUEST_FOLLOW_UP`, `ON_SITE` and a confirmed G7/G14 plan uses
`NON_ROUTINE_FOLLOW_UP`. The approved visit appears as `followUpJobCardId`.
The initial schedule, approval and single child commit together. No cycle
reference is accepted. A noncommercial observation has no synthetic V1 outcome.

The authorized card detail includes `oneOffFollowUp: true` on a verified
one-off FOLLOW_UP, including before the meeting result can be read.
Cancel with `?meetingContractVersion=2`, the normal action ID, expected
version, cancellation reason and `followUpContinuity`. Use
`{ "decision": "CANCEL_ONCE" }` to close the job or `RESCHEDULE` with a
future `scheduledAt` to replace it. Include the open `meetingSubmissionId`
when cancelling a pending typed submission. Old clients and `END_CYCLE`
cannot cancel a verified one-off. The unmarked legacy contract is unchanged.

On response loss, repeat the original cancellation only on explicit request.
Keep the action ID, contract version, expected version, reason, continuity
decision and any submission or cycle target unchanged. A committed replay
returns the original replacement ID with the currently authorized card.
Management recovery checks the card and organization IDs against the original
request. A mismatch leaves the outcome unconfirmed. The organization ID stays
local to the client and is never added to the cancellation command.
The controlled reader checks current role and active membership in the same
snapshot as the follow-up. A new cancellation also checks authority before
reservation and with the actor locked at finalization. A refusal grants no
access to the receipt. Never infer a successful replay from card status alone.

### ENG-B.1 controlled routine cancellation

The controlled ledger uses the existing `POST /api/job-cards/:id/cancel` and
the two explicit JOB-009 choices above. JOB-010 permissions still apply.
With `?meetingContractVersion=2`, include `expectedVisitCycle: { id, version }`
for an active member. Omit it on the first effect of a marked FOLLOW_UP root.
A typed open submission also requires its exact `meetingSubmissionId`. A stale
or incompatible target returns 409 without advancing the cycle. A cycle
reference outside V2 fails input validation.

For a lossless older JOB-009 request, the server resolves the active membership
under lock using the expected card version. Only client-supplied targets enter
the request identity. An old writer without ledger support cannot cancel a
marked follow-up. Unmarked legacy requests keep their existing behavior.

The original receipt records the resulting cycle ID and version. Authorized
V2 responses expose them as `visitCycle`. RESCHEDULE also returns the visible
`followUpJobCardId`. END_CYCLE creates no child. Only the closure of an open
submission produces a `meetingResolutionId`. Cancellation leaves a linked
sale untouched. No new route or default writer activation is required.

### Past-meeting recovery (PM PR-1)

Behind `PAST_MEETING_RECOVERY_ENABLED` (default `false`). When disabled, `POST
/api/job-cards/:id/record-past-meeting` returns `409 PAST_MEETING_RECOVERY_DISABLED`
after syntax and `STAFF` role checks, and `pastMeetingRecordAvailable` is always `false`.

`POST /api/job-cards/:id/record-past-meeting`

```json
{
  "clientActionId": "uuid",
  "expectedVersion": 3,
  "meetingAt": "2026-12-01T10:15:00.000Z"
}
```

- **Authorization & eligibility.** Non-`STAFF` callers and `STAFF` callers who are not the
  current `assignedTo` receive `403 FORBIDDEN` (same actor guard semantics as `START`). Unknown
  or cross-org cards return `404 JOB_CARD_NOT_FOUND`. `RECORD_PAST_MEETING` never appears in
  `workflowContext.allowedCommands`. Eligibility is evaluated by one shared policy function
  (`evaluatePastMeetingRecordEligibility`): flag on; `SALES_MEETING` in `ACCEPTED` with
  `startedAt === null` and `retrospectiveRecordedAt === null`; assigned `STAFF` with the
  START offer rule holding (no open offer, or latest offer is this acceptance); late by the
  `LATE_START` rule (`scheduledEndsAt` present and `requestTime >= lateStartBreachAt`); and a
  current-cycle related change request (`job_status_at_request = 'ACCEPTED'`,
  `requested_by = assignedTo`, `requested_at >= accepted_at`, and `state = 'OPEN'` or
  `resolution = 'MEETING_HELD'`). Ineligible cards return
  `409 PAST_MEETING_RECORD_NOT_ELIGIBLE`.
- **Bounds & idempotency.** `meetingAt` is required (non-null ISO instant) and must satisfy
  `accepted_at <= meetingAt <= requestTime` (where `requestTime` is the 049 `reserved_at`
  instant); outside this window returns `400 VALIDATION_ERROR` on `meetingAt`. Runs through
  the 049 lifecycle runner (`operationKey: JOB_RECORD_PAST_MEETING`): stale `expectedVersion`
  returns `409 VERSION_CONFLICT`, exact replay returns the stored receipt, and reusing
  `clientActionId` with a different `meetingAt` returns `409 CLIENT_ACTION_REUSED`.
- **Effects (one transaction under the JobCard lock).** Transitions status to `IN_PROGRESS`,
  sets `retrospective_recorded_at = reserved_at` (first-wins), keeps `started_at = NULL`,
  writes no `STARTED` accountability fact and no location row, upserts
  `job_card_meeting_details.meeting_at = meetingAt`, materializes (if absent) and recovers
  `LATE_START` episode 1 at `reserved_at`, leaves any `OPEN` change request open, and appends
  `JOB_PAST_MEETING_RECORDED` (`metadata: { meetingAt }`) plus its `job.updated` realtime
  event.
- **Retrospective actual-time rule.** While `retrospectiveRecordedAt !== null`, both
  `PATCH /api/job-cards/:id/meeting-details` and submission readiness (`MEETING_TIME_VALID`
  / `MEETING_NOT_READY`) enforce `accepted_at <= meeting_at <= requestTime` (no +15 min future
  tolerance); normal cards keep `meeting_at <= now + 15 min`.
- **Detail and projection DTO facts.** `GET /api/job-cards/:id` and lifecycle receipts include
  `retrospectiveRecordedAt: string | null`, `pastMeetingRecordAvailable: boolean`
  (viewer-specific), `pastMeetingResultPending: boolean` (`retrospectiveRecordedAt !== null`
  and status in `IN_PROGRESS` | `REVISION_REQUESTED`), `meetingHeldDecisionAvailable: boolean`
  (viewer-specific: `PAST_MEETING_RECOVERY_ENABLED`, viewer satisfies the resolve
  authorization check in the organization, card is `SALES_MEETING` in `ACCEPTED`, and an
  `OPEN` current-cycle request exists), and `meetingHeldDeclaration: { changeRequestId,
  reportedMeetingAt, declaredBy: { id, name } | null, declaredAt, note } | null` (the latest closed
  `MEETING_HELD` decision on the card, preserved across all statuses). Job list
  (`GET /api/job-cards`), board (`GET /api/job-cards/board`), and follow-up
  (`GET /api/job-cards/:id/follow-ups`) items carry `pastMeetingResultPending: boolean`
  with the same definition.

### Change/termination request (JOB-010 release 2a, decision D1)

Staff never cancel a customer's JobCard (release 2c). From release 2a the assigned Staff
member raises a reasoned request instead; it never changes the JobCard row, status or
version and deletes nothing. At most one request per job is `OPEN`.

`POST /api/job-cards/:id/change-requests`

```json
{ "clientActionId": "uuid", "reasonCode": "CUSTOMER_POSTPONED", "reasonText": "Müşteri teslimi önümüzdeki haftaya aldı." }
```

- `reasonCode` is one of `CUSTOMER_CHANGED_MIND`, `CUSTOMER_POSTPONED`, `CUSTOMER_ABSENT`,
  `WRONG_PRODUCT`, `MISSING_STOCK_OR_EQUIPMENT`, `VISIT_NOT_POSSIBLE`, `OTHER`;
  `reasonText` is mandatory (trimmed, 1–2000 code points).
- Assigned STAFF only: any other role gets `403 FORBIDDEN` before any lookup, and a STAFF
  member who is not the current assignee (or a cross-org / unknown job) gets
  `404 JOB_CARD_NOT_FOUND`.
- A terminal job returns `409 JOB_NOT_ACTIVE`; a second open request returns
  `409 CHANGE_REQUEST_ALREADY_OPEN`; a replay of the same `clientActionId` returns the
  stored receipt.
- The `JOB_CHANGE_REQUESTED` activity, its realtime `job.updated` event and a
  `job.change_requested` in-app notification (plus web push when enabled) to every active
  MANAGER/ADMIN commit in the same transaction.

Response `201`:

```json
{ "jobCardId": "uuid", "changeRequestId": "uuid", "requestedAt": "2026-11-20T09:00:00.000Z" }
```

`POST /api/job-cards/:id/change-requests/:requestId/resolve`

```json
{ "clientActionId": "uuid", "resolution": "REJECTED", "note": "Müşteri teslimi bekliyor, iş devam ediyor." }
```

- MANAGER/ADMIN only: STAFF gets `403 FORBIDDEN` before any lookup; cross-org and unknown
  jobs or requests return `404`.
- `resolution` is `CORRECTED`, `RESCHEDULED`, `LINKED_JOB_CREATED`, `REJECTED`,
  `ACKNOWLEDGED_ONLY` (RESCUE-003/B), or `MEETING_HELD` (when `PAST_MEETING_RECOVERY_ENABLED`
  is on; when off, `MEETING_HELD` returns `400 VALIDATION_ERROR` on `resolution`). Both
  `REJECTED` and `ACKNOWLEDGED_ONLY` require `note` (trimmed, 1–2000 code points) and forbid
  `linkedJobCardId`; `LINKED_JOB_CREATED` requires a `linkedJobCardId` that belongs to the
  same organization and is not this job (and forbids `linkedJobCardId` on every other
  resolution). `reportedMeetingAt` (ISO instant) is required for `MEETING_HELD` and forbidden
  for every other resolution; `note` is optional on `MEETING_HELD`. `MEETING_HELD` is valid
  only for an `OPEN` current-cycle related request (`job_status_at_request = 'ACCEPTED'`,
  `requested_by = current assigned_to`, `requested_at >= current accepted_at`) on a
  `SALES_MEETING` in `ACCEPTED`, with `accepted_at <= reportedMeetingAt <= requestTime` (bounds
  violations return `400 VALIDATION_ERROR` on `reportedMeetingAt`, inapplicable card/cycle
  returns `400 VALIDATION_ERROR` on `resolution` and leaves the request `OPEN`). Violations
  return `400 VALIDATION_ERROR`.
- An already closed request returns `409 CHANGE_REQUEST_NOT_OPEN`.
- It records the decision only; correcting, rescheduling, creating the linked job and
  cancelling stay the existing commands. `ACKNOWLEDGED_ONLY` and `MEETING_HELD` leave the
  JobCard, assignee, planned interval, deadline, assignment offer, and overdue incidents and
  their attribution unchanged; `ACKNOWLEDGED_ONLY` clears `open.changeRequestOpenSince`, and
  allows eligible undelivered OVR-4/OVR-6 alerts to resume under their original due times and
  quiet hours while preserving already-delivered suppression. `MEETING_HELD` persists
  `reported_meeting_at` on the closed request and keeps `RECORD_PAST_MEETING` eligible for the
  assigned `STAFF` member (intervention history maps `MEETING_HELD` → `REQUEST_MEETING_HELD`
  as a management decision unit). The `JOB_CHANGE_REQUEST_RESOLVED` activity (projected as
  `details: { kind: 'CHANGE_REQUEST_RESOLVED', resolution }`, or `{ kind: 'NONE' }` when
  metadata is missing/invalid), its realtime `job.updated` event and a
  `job.change_request_resolved` notification to the requester (while still active) commit in
  the same transaction.

Response `200`:

```json
{ "jobCardId": "uuid", "changeRequestId": "uuid", "resolution": "LINKED_JOB_CREATED",
  "resolvedAt": "2026-11-20T11:00:00.000Z" }
```

(`reportedMeetingAt` is included on the resolve receipt only when `resolution` is
`MEETING_HELD`; every other resolution keeps the exact four-key receipt.)

An open request is closed by the command that ends the job's open question, inside that
command's transaction: `cancel` writes `CANCELLED` with the cancelling actor, `approve` and
the ADMIN `invalidate` write `SUPERSEDED`. The cancel reason stays the actor's own text.

`GET /api/job-cards/change-requests/open?limit&offset`

Management only (`403 FORBIDDEN` for STAFF), oldest first. Item:
`{ changeRequestId, jobCardId, jobTitle, jobType, jobStatus, reasonCode, reasonText,
requestedAt, requestedBy: { id, name }, customer: { id, name } | null, jobPath }`, plus
`total`, `limit`, `offset`.

The job detail exposes the currently open request as
`changeRequest: { id, reasonCode, reasonText, requestedAt, requestedBy: { id, name } } | null`
(with no PM-specific fields; `ResolveChangeRequestReceipt` includes `reportedMeetingAt?: string`
only when `resolution === 'MEETING_HELD'`),
and `workflowContext.allowedActions` gains `REQUEST_CHANGE` (assigned STAFF, active job, no
open request) and `RESOLVE_CHANGE_REQUEST` (MANAGER/ADMIN, open request).

While a request is open, the automatic OVR-4 submission reminders for that job pause
(incidents are kept and manual manager reminders stay allowed) and
`GET /:id/submission-lateness` reports `open.changeRequestOpenSince`.

### Assignment offers (JOB-010 release 2b)

Release 2b is inert until `JOB_ASSIGNMENT_WINDOW_ENABLED=true`: with the flag off no offer
is recorded, none of the commands below exists, Staff patch and `CANCEL` rules are unchanged
and no expiry worker runs. A job is "in the acceptance window" when it has at least one
offer row (`PRODUCT_DELIVERY` / `SALES_MEETING` with a `scheduledAt`, assigned by a non-self
actor).

Every offer row records the assignee, `openedAt`, `openedReason` (`CREATE`, `REASSIGN`,
`RESCHEDULE`, `FOLLOW_UP_CREATE`, `APPROVE_FOLLOW_UP`, `CANCEL_REPLACEMENT`,
`OFFBOARDING_TRANSFER`, `REOFFER`), the opening management actor, the acceptance deadline,
the urgency reason (`SHORT_NOTICE` / `START_PASSED` / none), an optional past-start
acknowledgement, and its state (`OPEN`, `ACCEPTED`, `DECLINED`, `RELEASED`, `EXPIRED`,
`WITHDRAWN`). At most one offer per job is `OPEN`; closed offers are append-only history.

`acceptanceDueAt = max(scheduledAt − 60 min, openedAt + 10 min)`. An answer reserved before
that instant is on time; at or after it the server rejects the answer with
`409 ACCEPTANCE_WINDOW_CLOSED` and writes nothing, whether or not the expiry worker ran.

Management producers that fail the minimum-window rule (`openedAt + 10 min >= scheduledEndsAt`)
return `409 ASSIGNMENT_WINDOW_TOO_SHORT`. A producer whose `openedAt >= scheduledAt` returns
`409 PAST_START_ACKNOWLEDGEMENT_REQUIRED` unless the request carries
`pastStartAcknowledgement: { code, text }` with `code` in `CUSTOMER_CONFIRMED_LATER_TIME`,
`CUSTOMER_WAITING`, `OTHER` and mandatory text (1–2000). The field is accepted (and ignored
when not needed) on create, product-delivery create, follow-up create, patch and re-offer,
and participates in the request hash. Compound producers (JOB-008 approval, JOB-009
replacement, offboarding transfer) record the offer without an acknowledgement and close it
`WITHDRAWN` / `PLANNED_WINDOW_PASSED` when the planned window no longer fits.

`POST /api/job-cards/:id/decline`

```json
{ "clientActionId": "uuid", "expectedVersion": 6, "reasonCode": "SCHEDULE_CONFLICT",
  "reasonText": "Aynı saatte başka bir teslimim var.",
  "proposedScheduledAt": "2026-11-25T09:00:00.000Z" }
```

Assigned STAFF only, `NEW` with an `OPEN` offer before the deadline. `reasonCode` is one of
`SCHEDULE_CONFLICT`, `ON_LEAVE`, `TOO_FAR`, `MISSING_STOCK_OR_EQUIPMENT`, `OTHER`, and
(JOB-013, only with a suggestion) `OUT_OF_TOWN`, `CUSTOMER_POSTPONED`, `WRONG_PRODUCT`;
`reasonText` is mandatory. `suggestedSolution` (JOB-013) is one of `RESCHEDULE_SELF`,
`REASSIGN`, `CORRECT_DETAILS`, `CANCEL_REQUEST`, `MANAGEMENT_DECIDES`; with it,
`proposedScheduledAt` is required for `RESCHEDULE_SELF` and forbidden otherwise, whatever
the reason. Without it the JOB-012 rules below apply unchanged. Full contract:
docs/features/assignment-time-proposal.md § JOB-013. The status stays `NEW` (`version` +1), the offer closes
`DECLINED`, the `JOB_ASSIGNMENT_DECLINED` activity commits with the reason, and every active
MANAGER/ADMIN receives `job.assignment_declined`. A missing/stale offer returns
`409 ASSIGNMENT_OFFER_NOT_OPEN`.

`proposedScheduledAt` (JOB-012) is the alternative time a `SCHEDULE_CONFLICT` answer proposes,
as a canonical ISO instant. It is **required** with `SCHEDULE_CONFLICT` (missing/null →
`400 VALIDATION_ERROR` with `fieldErrors.proposedScheduledAt`), **forbidden** with every other
reason (`400`, same field error), and must be strictly after the 049 reservation instant
(`400`, "Önerilen zaman gelecekte olmalı."; checked after the replay lookup, so a completed
answer replays even once its proposal has passed). The proposed interval
`[proposedScheduledAt, proposedScheduledAt + D)` — `D` = the persisted planned duration, else
the canonical 60 min (`SALES_MEETING`) / 30 min (`PRODUCT_DELIVERY`) — must not collide with
the answering Staff member's calendar (the same occupancy reader a reschedule uses, this job
excluded): `409 CALENDAR_CONFLICT` with the Staff-projected conflict shape. The value is part
of the request hash and is stored on the offer the answer closes. Nothing else about
decline/release changes; Staff only propose, management confirms.

`POST /api/job-cards/:id/release` — same body, from `ACCEPTED` while the latest offer is
`ACCEPTED` for the actor. In one transaction: the pre-release OVR-2 `LATE_START` obligation is
materialized, the job returns to `NEW` with `acceptedAt`/`acceptedBy` cleared, the offer
moves `ACCEPTED -> RELEASED`, the `JOB_ASSIGNMENT_RELEASED` activity commits and management
receives `job.assignment_declined`. A `SCHEDULE_CONFLICT` release carries the same
`proposedScheduledAt` under the same rules.

`POST /api/job-cards/:id/assignment-offers/reoffer`

```json
{ "clientActionId": "uuid", "expectedVersion": 6,
  "pastStartAcknowledgement": { "code": "CUSTOMER_WAITING", "text": "Müşteri teslimi bekliyor." } }
```

MANAGER/ADMIN only (`403 FORBIDDEN` before lookup), flag on (else
`409 ASSIGNMENT_WINDOW_DISABLED`), job `NEW`, `PRODUCT_DELIVERY` / `SALES_MEETING` with a
`scheduledAt`. A live, on-time `OPEN` offer (`requestTime < acceptanceDueAt`) returns
`409 ASSIGNMENT_OFFER_ALREADY_OPEN` **before** any occupancy check, even when stale/historical
rows overlap the interval. Otherwise, under the same users-first lock, the current assignee's
planned interval is re-checked with the shared occupancy reader (this job excluded); a conflict
is `409 CALENDAR_CONFLICT` and writes nothing. Only a free interval lets an overdue `OPEN` offer
be closed `EXPIRED` (no actor) and a new `REOFFER` offer be written to the current assignee
(`version` +1); the conflict rolls the overdue close back too. Idempotent through the request
hash. The new offer's `opened_at` is monotonic (see "Released Staff reservation").

RESCUE-005/C2 (JOB-017): when the job was in the active intervention queue at the lock-time
decision instant, this command and a management PATCH reassignment/reschedule add a
`recovery` evidence key to the new offer's `JOB_ASSIGNMENT_OFFER_OPENED` activity metadata in
the same transaction. Request bodies, responses, error codes and the timeline DTO are
unchanged; the key is never returned to clients (the OPENED presenter stays `NONE`).

Response `201`:

```json
{ "jobCardId": "uuid", "offerId": "uuid",
  "acceptanceDueAt": "2026-11-20T11:50:00.000Z", "urgentReason": "SHORT_NOTICE" }
```

#### Released Staff reservation (SCH-001 addendum, RESCUE-004/A)

A planned `PRODUCT_DELIVERY` / `SALES_MEETING` in `NEW` releases its Staff reservation when the
job's newest assignment offer (canonical `opened_at DESC, id DESC`, inspected before any
assignee/state filter) belongs to the job's current assignee and is `DECLINED` or `RELEASED`.
`OPEN` (including urgent), `ACCEPTED`, `EXPIRED`, `WITHDRAWN`, no offer, a different assignee's
answer, an older answer and every other status still occupy exactly as SCH-001 says. Only a
positive persisted interval can be released: a legacy START_ONLY row (`scheduled_ends_at` NULL)
is projected in the Calendar with a start and no end but never held a Staff interval, so it is
not reported as released and keeps its pre-existing ACCEPT/START lifecycle. Decline and
release never change the job status, assignee, customer plan, history, assignment/OVR-7 evidence
or notifications. The `409 CALENDAR_CONFLICT` envelope is unchanged.

All occupancy writers route through `server/src/modules/job-cards/occupancy.ts`: create,
product-delivery create, follow-up create, sale-approval delivery, management patch, JOB-012
proposal acceptance, available slots, follow-up auto-scheduler, offboarding transfer and manual
Calendar writes. Re-offer, reassign/reschedule, proposal acceptance and any other allowed path
that makes a released job occupy again take the users-first lock and re-check the interval with
this job excluded. With the assignment window off, a legacy `ACCEPT_ASSIGNMENT` / `START` of a
job whose newest offer is `DECLINED`/`RELEASED` performs the same lock and check, so a flag
toggle cannot blindly reclaim the slot. That legacy branch, like the release predicate and the
re-offer pre-write check, applies only to a positive persisted interval; a START_ONLY row has no
interval to acquire and keeps its old ACCEPT/START behavior.

Every producer that opens an answerable offer through `openAssignmentOffer` writes it at
`opened_at = max(requestTime, latest_opened_at + 1 ms)` and computes the opening policy
(acceptance deadline, urgency, past-start acknowledgement) from that effective instant. Equal
request timestamps or a request clock behind the latest writer therefore cannot leave a fresh
`OPEN` offer ranked below the `DECLINED`/`RELEASED` answer it re-acquires. Historical rows are
never updated; the bump is at most 1 ms beyond the latest persisted offer, so SLA behavior is
otherwise unchanged. A START_ONLY row has no interval to acquire.

`GET /api/calendar` (and any Calendar job projection) adds exactly one additive job field:

```json
{ "source": "JOB", "jobCardId": "uuid", "startsAt": "…", "endsAt": "…",
  "staffReservationReleased": true }
```

`staffReservationReleased` is server-computed from the same predicate and is `false` for every
other job. The event stays projected at the original interval, so the job, customer plan and
assignee are not erased by the freed Staff interval. A legacy payload without the field is
treated as `false`. Calendar remains optional; the field carries no new permission. Realtime
refresh reuses the existing `job.updated` event and `calendar` resource key; no notification is
added. No new flag or migration: the newest offer history already carries the fact.

Rollback: an older binary counts released rows as occupied again. Pause conflicting reservation
writers, enumerate the overlapping active Staff intervals and reconcile them through authorized
commands before reverting; never auto-edit customer appointments, the job, assignee or history.
Turning the optional Calendar or assignment window off does not erase the refusal or restore
ownership of the slot.

`GET /api/job-cards/:id/recovery-staff-candidates?limit=25&offset=0`
(RESCUE-004/B fixed-appointment candidate preview)

Authenticated, MANAGER/ADMIN only (`403 FORBIDDEN` before any JobCard lookup). Unknown and
cross-organization jobs stay `404 JOB_CARD_NOT_FOUND`. The job must be a pre-start planned
on-site card (`SALES_MEETING` / `PRODUCT_DELIVERY` in `NEW` or `ACCEPTED`) with a stored positive
interval (`scheduled_at`, `scheduled_ends_at`, `scheduled_ends_at > scheduled_at`); otherwise
`409 JOB_NOT_EDITABLE`. "Pre-start" is the lifecycle state, not a wall-clock check: a passed
stored start still lists candidates (the existing `PATCH` past-start acknowledgement applies
when a change is actually committed). The response lists active assignable same-organization
`STAFF` only — never the current assignee, management roles, inactive Staff or another
organization's Staff:

```json
{ "jobCardId": "uuid", "jobVersion": 7,
  "scheduledAt": "2026-11-30T11:00:00.000Z",
  "scheduledEndsAt": "2026-11-30T12:00:00.000Z",
  "items": [ { "id": "uuid", "name": "Ayşe Kaya", "availability": "AVAILABLE" },
             { "id": "uuid", "name": "Mehmet Demir", "availability": "CALENDAR_CONFLICT" } ],
  "limit": 25, "offset": 0, "hasMore": false }
```

`availability` is projected from the canonical SCH-001 occupancy reader at the stored
appointment: active on-site Jobs (including the RESCUE-004/A released reservation) and, only
while the Calendar module is enabled, `ACTIVE` manual entries. It is a boolean; the conflicting
record's id, title and path are never returned. Ordering is `AVAILABLE` first, then `name`, then
`id`; `limit` (1–100, default 25) and `offset` page over that single order. A page is
deterministic while the candidate set and that ordering are unchanged, so consecutive pages of
that unchanged set are disjoint. Offset paging is stateless and not snapshot-consistent across
requests: if availability, eligible membership or order changes between reads, appending pages
can duplicate or skip candidates. Clients use `id` as the key, append only unseen ids and do not
treat concatenated pages as a consistent snapshot; a refresh or conflict recovery restarts at
`offset=0`. `hasMore` comes from one extra row. Any non-negative safe-integer `offset` is
accepted; an offset beyond the result set — including one above `2147483647` — is an empty page
with `hasMore: false`, never a server error. Preview only: the read writes nothing (no
offer, activity, schedule revision, audit, notification or realtime event), `jobVersion` is the
current row version, and the existing version-checked `PATCH` remains authoritative: it re-checks
occupancy under its users-first lock and a `409 CALENDAR_CONFLICT` writes nothing. In the manager
recovery `REASSIGN_KEEP_TIME` lane, the manual **Adayları yenile** action and a
`409 CALENDAR_CONFLICT` from that `PATCH` restart the candidate read at `offset=0`; a manual
refresh preserves a selection only when the fresh page confirms it as `AVAILABLE`, while a
`409 CALENDAR_CONFLICT` clears the rejected selection before the fresh read. This is client
behavior and adds no request or response fields, flags, migrations or SQL changes. No risk score or
alternate-time suggestion is part of this slice (RESCUE-004/C/D).

`GET /api/job-cards/assignment-offers/needs-action?limit&offset`

Management only. Jobs still `NEW` whose latest offer is `DECLINED`, `RELEASED`, `EXPIRED`,
`WITHDRAWN`/`PLANNED_WINDOW_PASSED`, or `OPEN` with an `urgentReason` or a passed deadline
(evaluated at read time), oldest deadline first. Item:
`{ jobCardId, jobTitle, jobType, offerId, state, closeReason, closeText, acceptanceDueAt,
urgentReason, scheduledAt, proposedScheduledAt, assignee: { id, name }, customer: { id, name } |
null, jobPath }`, plus `total`, `limit`, `offset`. `proposedScheduledAt` (JOB-012) is the
pending Staff proposal of the latest offer, or `null`.

`POST /api/job-cards/:id/assignment-offers/accept-proposal` (JOB-012)

```json
{ "clientActionId": "uuid", "expectedVersion": 7, "offerId": "uuid" }
```

MANAGER/ADMIN only (`403 FORBIDDEN` before any lookup), flag on (else
`409 ASSIGNMENT_WINDOW_DISABLED`). Idempotent like re-offer: `clientActionId` plus the request
hash of `jobCardId, expectedVersion, offerId`, assignee-before-JobCard lock order. `offerId` is
the declined/released offer that carries the proposal.

Preconditions, else `409 ASSIGNMENT_PROPOSAL_NOT_AVAILABLE` and nothing written: job `NEW`,
`PRODUCT_DELIVERY`/`SALES_MEETING`; the job's latest offer has id `offerId`, state `DECLINED`
or `RELEASED`, a `proposedScheduledAt`, `proposalAcceptedAt IS NULL`; its
`assignee_user_id = job.assigned_to`; the assignee is an active STAFF user. A stale version is
`409 VERSION_CONFLICT`; `proposedScheduledAt <= requestTime` is `409
ASSIGNMENT_PROPOSAL_EXPIRED`; a calendar conflict for the derived interval is `409
CALENDAR_CONFLICT`.

One transaction, four effects: (1) the job moves to the derived interval exactly as a
management reschedule does — `version` +1, schedule revision `source = 'RESCHEDULE'`, early-start
authorization voided (`RESCHEDULED`), `JOB_FIELDS_UPDATED` activity with `scheduledAt` /
`scheduledEndsAt`, calendar realtime and the existing `calendar.rescheduled` notification;
(2) the answered offer records `proposalAcceptedAt = requestTime`, `proposalAcceptedBy = actor`;
(3) a new offer opens with `openedReason = 'PROPOSAL_ACCEPTED'`, `openedBy = actor`, addressed
to the assignee, created directly in state `ACCEPTED` with `closedAt = requestTime`,
`closedBy = assignee` (the proposer accepted by proposing) — no `JOB_ASSIGNMENT_OFFER_OPENED`
fact and no reminder/expiry is scheduled; (4) the job goes `NEW -> ACCEPTED` with
`acceptedAt = requestTime`, `acceptedBy = assignee` and a `JOB_ACCEPTED` activity (actor =
management, metadata `{ via: 'TIME_PROPOSAL', offerId: <new offer>, proposalOfferId,
proposerId }`). The OVR-2 acceptance basis is the new planned interval, so a future start
creates no `LATE_START`.

Response `200`:

```json
{ "jobCardId": "uuid", "offerId": "uuid",
  "scheduledAt": "2026-11-25T09:00:00.000Z", "scheduledEndsAt": "2026-11-25T09:30:00.000Z" }
```

`offerId` is the new `PROPOSAL_ACCEPTED` offer (the confirmed proposal offer is the request's
own `offerId`). A replay with the same `clientActionId` returns the same result; a different
body under the same key is `409 CLIENT_ACTION_REUSED`.

`GET /api/job-cards/pending-acceptance/past-start?limit&offset`

Management only (`403 FORBIDDEN` before any lookup). `NEW` jobs with an assignee whose
`scheduled_at` has passed and that JOB-010 does not own: no offer at all, a stale
`ACCEPTED` offer, or a `WITHDRAWN` offer whose reason is not `PLANNED_WINDOW_PASSED` (the
OVR-6 ownership matrix). A still answerable `OPEN` offer keeps the job in the offer flow
and on **neither** list, and every offer state the needs-action list claims is never
listed here, so a job has exactly one owner. Evaluated against the request clock, oldest
planned start first; a job with an open change request stays listed but receives no
notification. Item:
`{ jobCardId, title, type, jobPath, assignee: { id, name, active }, scheduledAt,
elapsedSeconds, hasOpenChangeRequest }`, plus `total`, `limit`, `offset`. This list is
never quiet-hours gated; only the automatic alert is.

With `LATENESS_ALERTS_ENABLED=true` the worker writes one activity per delivery
(`JOB_START_REMINDER_SENT`, `JOB_APPROVAL_WAIT_ALERT_SENT`,
`JOB_PENDING_ACCEPTANCE_ALERT_SENT`) and one in-app notification per recipient
(`job.start_reminder` → the assignee, `job.approval_wait_alert` and
`job.pending_acceptance_alert` → every active MANAGER/ADMIN at send time). All three are
sent only Monday–Saturday 08:00–21:00 organization time; outside that window they wait.

The job detail exposes the latest offer as
`assignmentOffer: { id, state, acceptanceDueAt, openedAt, urgentReason, assignee: { id, name },
closedAt, closeReason, closeText, proposedScheduledAt, proposedScheduledEndsAt,
proposalAcceptedAt, suggestedSolution } | null` (management and assignee). `closedAt` is the
persisted close instant (`null` while `OPEN`). `closeReason` is the persisted close reason
code — a decline/release code (`SCHEDULE_CONFLICT`, `ON_LEAVE`, `TOO_FAR`,
`MISSING_STOCK_OR_EQUIPMENT`, `OTHER`, and since JOB-013 `OUT_OF_TOWN`, `CUSTOMER_POSTPONED`,
`WRONG_PRODUCT`) for `DECLINED`/`RELEASED`, a withdraw code
(`REASSIGNED`, `RESCHEDULED`, `CANCELLED`, `INVALIDATED`, `OFFBOARDING_TRANSFER`,
`PLANNED_WINDOW_PASSED`) for `WITHDRAWN`, and `null` for `ACCEPTED` and for an `EXPIRED`
close without a reason; `closeText` is the Staff member's own text. An `OPEN` offer past
its deadline is presented with `state: EXPIRED` and all three close members `null`,
because that presentation is not a persisted close. JOB-012: `proposedScheduledAt` is the
Staff proposal stored on the closed answer (or `null`), `proposedScheduledEndsAt` is the
derived end of the proposed interval (server-computed from the planned duration, never
stored), and `proposalAcceptedAt` is set once when management confirmed it. With the flag on,
`allowedCommands` in the window are
`ACCEPT_ASSIGNMENT` + `DECLINE_ASSIGNMENT` in `NEW`, and `START` + `RELEASE_ASSIGNMENT` in
`ACCEPTED`; Staff never receive `CANCEL` for any JobCard type or status.

The same detail (and every detail-shaped response, including 049 receipt replays) adds one
top-level, additive `recoveryTiming` member, outside the strict `assignmentOffer` object:
`{ evaluatedAt, proposalStatus: 'NONE' | 'VALID' | 'EXPIRED', scheduledStartPassed,
scheduledEndPassed }`. `evaluatedAt` is the request instant the detail already used (the 049
reservation instant on a replay). `proposalStatus` is `VALID` strictly before a visible,
unconfirmed `proposedScheduledAt`, `EXPIRED` at or after it, and `NONE` when there is no
proposal, it was already accepted, or the viewer cannot see the answer.
`scheduledStartPassed` / `scheduledEndPassed` are inclusive (`evaluatedAt >= bound`) and
`null` when the bound is absent. These are time facts only; permissions, eligibility and the
confirmation command are unchanged.

RESCUE-004/D2 adds one additive `durations` child to the same `recoveryTiming` object:
`durations: { assignmentResponseDeadlineDeltaMs, scheduledStartDeltaMs,
scheduledEndDeltaMs }`. Each value is the persisted boundary instant minus the same
`evaluatedAt`, in signed integer milliseconds — positive remaining, negative elapsed, exactly
`0` at the boundary — or `null` when the bound is absent, inapplicable, malformed or outside
the safe integer range. `assignmentResponseDeadlineDeltaMs` counts the visible latest offer's
`acceptanceDueAt` only while that offer is `OPEN` or `EXPIRED` (including an `OPEN` offer the
read presents as expired); an answered (`DECLINED` / `RELEASED` / `ACCEPTED`) or `WITHDRAWN`
offer has no response deadline left and reports `null`. `scheduledStartDeltaMs` /
`scheduledEndDeltaMs` each follow the persisted planned start/end independently, so a
`START_ONLY` schedule reports the start and a `null` end, and neither side is guessed from a
missing bound. `durations` is a child of `recoveryTiming` only: `assignmentOffer` and
`workflowContext` keep their exact shapes. It is not a JOB-012 proposal delta (that remains
`recoveryTiming.proposalStatus`), adds no permission, eligibility, occupancy or command
precondition, and does not move the job lifecycle with the clock. The read still uses one
detail query and the one request instant; an earlier web bundle that omits or cannot parse
the child keeps the D1 facts and fails closed for D2.

JOB-015 adds an optional top-level `recoveryRisk` on detail-shaped responses for
MANAGER/ADMIN only (omitted for STAFF), alongside unchanged recoveryTiming. Shape:
`{ policyVersion: 1, evaluatedAt, nextEvaluationAt, overallLevel, reasons }`.
Levels: CRITICAL, HIGH, WATCH, UNKNOWN, NORMAL, NOT_APPLICABLE. Reasons contain
`{ code, level, source, sourceId, facts }`, with typed SCHEDULE, OFFER or CHANGE_REQUEST
facts, including a nullable relevant boundaryAt. The exact vocabulary, facts and
thresholds are in [assignment-recovery-risk.md](docs/features/assignment-recovery-risk.md).
The evaluation instant is exactly recoveryTiming.evaluatedAt, including receipt reads.
nextEvaluationAt is strictly future or null, and means the next clock-only reason
transition, not a client-side calculation or guarantee of freshness. No new permissions,
write, notification, list field, or queue ordering is introduced.

For a job in the window in `NEW`/`ACCEPTED`, a Staff patch that changes `scheduledAt`,
`scheduledEndsAt` or `dueDate` returns `403 CUSTOMER_TIME_MANAGEMENT_ONLY`.

When enabled, `createAssignmentOfferExpiryWorker` closes an overdue `OPEN` offer as
`EXPIRED` (once, with `job.acceptance_expired` to management) and sends one
`job.acceptance_reminder` to the assignee at the half-way point. A lifecycle reservation
reserved before the deadline and still in flight wins over expiry.

Every offer change appends an activity row in the same transaction:
`JOB_ASSIGNMENT_OFFER_OPENED`, `JOB_ASSIGNMENT_DECLINED`, `JOB_ASSIGNMENT_RELEASED`,
`JOB_ASSIGNMENT_OFFER_EXPIRED`, `JOB_ASSIGNMENT_OFFER_WITHDRAWN`, and
`JOB_ASSIGNMENT_REMINDER_SENT` for the automatic half-way reminder. The reminder is a
system-authored fact, not a lifecycle transition (`actor_id` is `null`), but every in-app
notification is transported by an activity-backed realtime event, so
`JOB_ASSIGNMENT_REMINDER_SENT` is the source of the `job.acceptance_reminder` notification.
A re-offer that supersedes an overdue `OPEN` offer writes the
`JOB_ASSIGNMENT_OFFER_EXPIRED` activity without the `job.acceptance_expired`
notifications, because the acting manager is already handling the recovery.

The `JOB_ASSIGNMENT_DECLINED` and `JOB_ASSIGNMENT_RELEASED` activity rows project
`details: { kind: 'ASSIGNMENT_DECISION', decision: 'DECLINED' | 'RELEASED', reasonCode,
reasonText, proposedScheduledAt, suggestedSolution }` (`suggestedSolution`, JOB-013, is
reader-scoped like `reasonCode` and `null` when none was given). `reasonCode` is read from
metadata and must be one of `SCHEDULE_CONFLICT`, `ON_LEAVE`, `TOO_FAR`,
`MISSING_STOCK_OR_EQUIPMENT`, `OTHER`, `OUT_OF_TOWN`, `CUSTOMER_POSTPONED`, `WRONG_PRODUCT`;
`reasonText` is the trimmed non-empty text. An unknown or missing code, and a blank
text, project as `null`; both answers write `reasonCode` / `reasonText` into the same
metadata as `offerId`, an answer with a suggestion writes `suggestedSolution`, and an answer
with a proposal (`SCHEDULE_CONFLICT` without a suggestion, or `RESCHEDULE_SELF`) also writes
`proposedScheduledAt`
(JOB-012) there as a canonical instant (a missing or unparseable value projects as `null`).
The reason and the proposal are reader-scoped: MANAGER/ADMIN and the Staff member
who answered see `reasonCode` / `reasonText` / `proposedScheduledAt`; any other Staff reader of
the card (for example a later assignee) receives all three as `null`. Every other offer
activity keeps `details: { kind: 'NONE' }`.

### Submit requirements

For `PRODUCT_DELIVERY`:

- customer exists in the same organization
- assignee exists in the same organization
- at least one delivery item
- every item has product, canonical purpose, delivered time, and positive quantity

For `GENERAL_TASK`:

- non-empty title
- eligible assignee

For `SALES_MEETING`, validation order is deterministic:

1. active same-organization Customer
2. eligible assignee
3. actual `meetingAt`, one canonical outcome, and normalized non-empty summary

`meetingAt` may be at most 15 minutes after the authoritative request time. It may be
empty only when `outcome` is `FOLLOW_UP_REQUIRED` and a structured `unsuccessfulReason` is
set — a visit that did not take place is submitted truthfully and never gets a fabricated
time (JOB-010 release 2a, decision D1). Every other outcome requires it.
A non-null follow-up must be later than the meeting; `FOLLOW_UP_REQUIRED` does not make follow-up
mandatory. Relation failures retain `CUSTOMER_NOT_FOUND`, `CUSTOMER_INACTIVE`, and
`ASSIGNEE_NOT_ELIGIBLE`; structured field failures return `400 MEETING_NOT_READY` with
safe `details.fieldErrors` keys only.

An exhaustive backend policy keyed by the canonical JobCard type selects these readiness
requirements. The lifecycle transaction, state transition, timestamps, versioning,
idempotency, and activity append remain shared.

Submit records staff completion identity/time, changes status, increments version, and appends `JOB_SUBMITTED_FOR_APPROVAL` in one transaction.

### Approval and revision review lock

While `WAITING_APPROVAL`:

- Staff cannot patch commercial fields or delivery items.
- Manager and admin cannot patch commercial fields or delivery items.
- Manager and admin can approve or request revision.
- Notes follow the documented note policy.

Approval appends `JOB_APPROVED`. Revision appends `JOB_REVISION_REQUESTED`. Resume appends
`JOB_RESUMED`. Cancel appends `JOB_CANCELLED`. Accept appends `JOB_ACCEPTED` and records
`accepted_at` / `accepted_by`. Start appends `JOB_STARTED`. Historical `JOB_PLANNED` rows
remain readable on the activity timeline; new code does not write them.

Accept body uses the base lifecycle command shape (`clientActionId`, `expectedVersion`,
optional note). Manager/Admin calling `/accept` receive `403 FORBIDDEN`.

### JOB-016 active intervention queue

`GET /api/job-cards/interventions?filter=ALL&limit=25&cursor=…`

ADMIN/MANAGER only. The authenticated organization scopes rows, counts, and
source references. STAFF receives `403 FORBIDDEN` before a repository read.
This read works with optional modules and the assignment worker disabled.
Responses use `Cache-Control: private, no-store` so refreshes are canonical reads.
`limit` defaults to 25 and may be 1–100. Valid filters are `ALL` (default),
`APPOINTMENT_RISK`, `CHANGE_REQUEST`, `ASSIGNMENT_OFFER` and
`UNACCEPTED_PAST_START`. There is one operational data universe: the retired
JOB-018 `dataScope` key is no longer accepted and is rejected with the ordinary
`400 VALIDATION_ERROR` (`DECISIONS.md` DATA-001 B-D2). Unknown or repeated query
fields are rejected.

The response is `{ evaluatedAt, nextRefreshAt, policyVersion: 1, items,
nextCursor, totals: { jobs, cases }, filterCounts }`. Totals and overlapping
filter counts cover the full active queue, independent of filter and page.
Each item contains `jobCardId, jobPath, title, type, status, priority,
customer, assignee, scheduledAt, scheduledEndsAt, proposal, recoveryRisk,
decisionSinceAt, cases`. Customer is nullable. Assignee includes `id`,
`name`, `active`. A pending proposal for the current assignee contains
`offerId`, `scheduledAt` and the derived `scheduledEndsAt`.

Each case contains `kind, sourceId, decisionSinceAt`. An assignment offer
also has `state, assigneeId, urgency, acceptanceDueAt, closeReason`. It uses
effective expiry even if the worker has not closed the row. A change
request includes `reasonCode`. An unaccepted past-start case uses the job
ID. Free-text reasons remain in the authorized detail endpoint. `proposal`
and unverified schedule or age fields may be null.

Continuation uses the first page's `evaluatedAt`. Intervention cursors are
version 2 and never reinterpreted. A cursor minted before the slice B release
fails the per-process signature check and returns `400 VALIDATION_ERROR` with a
`cursor` field error; a version 1 payload signed by the current process would
return `409 CURSOR_RESTART_REQUIRED`. Clients restart from the first page on
either answer (`DECISIONS.md` DATA-001 B-D3). A valid cursor expires 15 minutes
after that instant with
`409 CURSOR_RESTART_REQUIRED`. Invalid or mismatched cursors receive
`400 VALIDATION_ERROR`, including a cursor
signed by a previous server process after restart. In either case request
a new first page. `nextRefreshAt` is a server hint for the full queue,
including future membership. A cursor is not a snapshot of concurrent
writes. See the [JOB-016 contract](docs/features/intervention-center.md).

### RESCUE-005/C1 intervention history

`GET /api/job-cards/interventions/history?filter=ALL&fromDate=2026-11-25&toDate=2026-12-01&limit=25`

ADMIN/MANAGER only, scoped to the authenticated organization. Response
`{ evaluatedAt, range, filter, totalEpisodes, items, nextCursor }` uses
`Cache-Control: private, no-store`. The range is in organization-local calendar
days. It defaults to seven days and accepts up to 31. The full filtered cohort
count and source episode page come from one PostgreSQL snapshot per response.
The [C1 contract](docs/features/intervention-history.md) owns the inclusion
matrix, typed DTO, date boundary, redaction and continuation behavior.
Each episode's `currentContext` carries the tenant-scoped current job title,
customer summary, historical actor and offer-assignee identity summaries, and
linked-job availability. Context is resolved after the page limit in the same
snapshot. JOB-018 `dataScope` is retired (`DECISIONS.md` DATA-001 B-D2): the key
is rejected with `400 VALIDATION_ERROR` and the read covers one data universe.
Cursors are version 2. A cursor minted before the slice B release fails the
per-process signature check and returns `400 VALIDATION_ERROR` with a `cursor`
field error; a version 1 payload signed by the current process would return `409
CURSOR_RESTART_REQUIRED`. Clients restart from the first page on either answer
(`DECISIONS.md` DATA-001 B-D3).

### RESCUE-005/C3 intervention tracking

`GET /api/job-cards/interventions/tracking?limit=25` is a read-only
ADMIN/MANAGER endpoint scoped to the authenticated organization. STAFF
receives 403. Every response has `Cache-Control: private, no-store`. The
endpoint accepts scalar `limit` (1–100, default 25) and `cursor`. The retired
JOB-018 `dataScope` key is rejected with `400 VALIDATION_ERROR`
(`DECISIONS.md` DATA-001 B-D2). Cursors are version 2. A cursor minted before
the slice B release fails the per-process signature check and returns `400
VALIDATION_ERROR` with a `cursor` field error; a version 1 payload signed by the
current process would return `409 CURSOR_RESTART_REQUIRED`. Clients restart from
the first page on either answer (`DECISIONS.md` DATA-001 B-D3).

The response is `{ evaluatedAt, totalJobs, items, nextCursor, nextRefreshAt }`.
Each item includes the job ID, type, title, priority, current customer and
assignee summaries, schedule, offer ID/opening actor and acceptance deadline,
and the verified recovery sources and optional predecessor offer ID. See the
[membership and DTO contract](docs/backlog/2026-12-01-rescue-005c/04-c3-tracking-architecture.md).
The full cohort count, deadline, and page come from one database snapshot per
response. The earliest future deadline across the cohort is rounded up to a
millisecond for `nextRefreshAt`, which is null for an empty cohort.

Items sort by acceptance deadline, offer opening time, and job ID, ascending.
Continuation preserves the server evaluation instant and exact PostgreSQL
microseconds in the signed tenant-specific cursor. Invalid or mismatched
cursors receive 400. At 15 minutes a valid cursor receives
`409 CURSOR_RESTART_REQUIRED`. Each continuation reads current persisted data
again at the original logical evaluation instant.

### JOB-018 intervention operations report

`GET /api/job-cards/interventions/operations-report?fromDate=2026-11-26&toDate=2026-12-02`

ADMIN and MANAGER read the authenticated organization. STAFF receives 403.
All responses use `Cache-Control: private, no-store`.

| Query key | Values |
| --- | --- |
| `fromDate`, `toDate` | Paired inclusive organization-local dates, default today and the previous six days, maximum 31 days. |
| `metric` | Optional detail cohort, one of `REASONS`, `DECISIONS`, `ACCEPTANCE`, `REPEAT`, `WAITING`, `TRACKING`, `CONTINUITY`. |
| `limit`, `cursor` | Detail page size 1–100 (default 25) and optional signed continuation. |

The response is `{ evaluatedAt, range, summary, detail }`.
`range` includes `fromDate`, `toDate`, `timeZone`, `startAt` and
`endExclusiveAt`. Historical metric anchors and participation rules are in
the [report contract](docs/features/intervention-operations-report.md#5-metrics).
`summary` contains `reasons`, `decisions`, `acceptance`, `repeat`, `waiting`,
`tracking` and `continuity` for the full matching cohorts. Duration values
are seconds. Acceptance `rate` is between 0 and 1, or null for an empty
denominator. `unverifiedCandidates` counts PATCH/REOFFER candidates with
unknown recovery evidence, including routine changes. Those candidates
contribute to neither the verified offer count nor the rate.
`repeat.liveReenteredJobs` counts distinct JOB-016 active jobs whose current
active offer case is a verified C2 or JOB-012 successor with a C1 refusal,
release or expiry at evaluation. The report reads one data universe across all
dates. `REPEAT` detail lists successor offer events in the selected window.
Its `inLiveQueue` flag matches the same offer to the job's current active
offer case.

`detail` is null without a metric. Otherwise it is
`{ metric, total, items, nextCursor }`. Each item includes `metric`,
`sourceId`, `jobCardId`, `jobType`, `at` and the selected metric's facts.
`at` may be null for a live case with unknown timing. The report payload
contains no employee names, private text or raw audit rows. Summary, detail
total and page use a single PostgreSQL read snapshot. The version 2 cursor keeps
the evaluation instant, tenant, metric, local date bounds and a
fingerprint of the summary and full selected detail cohort. A cursor minted
before the slice B release fails the per-process signature check and returns
`400 VALIDATION_ERROR` with a `cursor` field error; a version 1 payload signed
by the current process would return `409 CURSOR_RESTART_REQUIRED`. Clients
restart from the first page on either answer (`DECISIONS.md` DATA-001 B-D3). A
continuation
returns `409 CURSOR_RESTART_REQUIRED` after 15 minutes, when resolved calendar
bounds change or when the report fingerprint changes. For example, an
acceptance followed by a release between pages may invalidate the cursor.
On 409, discard the summary and all accumulated detail rows and request page
one with the selected filters and no cursor. A malformed cursor or explicit
selection mismatch returns 400.

## 15. Board Read Projection

`GET /api/job-cards/board` may return grouped lists without becoming a second data source:

```json
{
  "columns": {
    "NEW": { "items": [], "count": 0 },
    "ACCEPTED": { "items": [], "count": 0 },
    "IN_PROGRESS": { "items": [], "count": 0 },
    "WAITING_APPROVAL": { "items": [], "count": 0 },
    "REVISION_REQUESTED": { "items": [], "count": 0 }
  },
  "closedCounts": {
    "COMPLETED": 0,
    "CANCELLED": 0
  }
}
```

Completed and cancelled records are represented only by filtered counts in the board projection. Their records remain available through the canonical paginated list. Mobile clients use the list route rather than rendering a squeezed board.

## 16. Reports `/api/reports`

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/dashboard` | admin, manager | organization operational counters |
| GET | `/business-trend` | admin, manager | daily approved visits, linked follow-up visits and sale agreements; equal observed-period comparison and explicit relationship counts |
| GET | `/staff/me` | staff | own operational summary |
| GET | `/staff/:userId` | admin, manager | organization Staff operational summary |
| GET | `/deliveries` | admin, manager | quantity by date, product, staff, and purpose |
| GET | `/approvals` | admin, manager | pending approval age and counts |

Dashboard and Staff endpoints accept paired inclusive `from=YYYY-MM-DD` and `to=YYYY-MM-DD` values. Omitting both selects the organization-local current month. Delivery reports use the same range contract and require `groupBy=day|purpose|product|staff`. The inclusive range contains at most 366 calendar dates. Frontend code does not construct UTC boundaries.

Reports query parameters are scalar. Repeating `from`, `to`, `groupBy`, `staffUserId`, `limit`, or `offset`, even with the same value, returns `400 VALIDATION_ERROR` before coercion or repository access. Unknown parameters and parameters outside the endpoint-specific allowlist also return `400 VALIDATION_ERROR`.

Delivery quantities include only manager-approved `COMPLETED` Product Delivery JobCards. They use persisted `deliveredAt`, purpose, exact decimal-string quantity, nullable unit, and historical Product snapshots. Different or unknown units are never summed together. Reports do not return revenue, margin, commission, invoice, payment, stock, or inventory-valuation metrics.

All Staff attribution uses `job_cards.assigned_to`. `staff_completed_by` is the approval-submission lifecycle actor; `created_by`, manager approver identity, and activity actors do not determine report ownership. This rule is identical for Staff summaries, `groupBy=staff`, and `staffUserId` delivery filters.

`GET /api/reports/staff/:userId` returns `404 STAFF_PROFILE_NOT_FOUND` for a missing, cross-organization, non-Staff, or malformed UUID. Malformed UUID input is rejected before PostgreSQL access.

For `GET /api/reports/deliveries`, omitting `staffUserId` means all organization Staff. Empty, repeated, or malformed `staffUserId` returns `400 VALIDATION_ERROR`; a malformed query UUID does not reach PostgreSQL. A valid missing, cross-organization, or non-Staff UUID returns `404 STAFF_PROFILE_NOT_FOUND`. An inactive same-organization Staff UUID is accepted. The query behavior is intentionally different from the concealed malformed-path response on `/api/reports/staff/:userId`.

For delivery pagination, `total` is the canonical grouped-row count after filters and before pagination, not the raw delivery-item count. The count query and item query use the same group keys. `items` is the deterministically ordered `limit`/`offset` page of those groups. Persisted unit values are not normalized: `null`, `kutu`, and `Kutu` remain distinct. Every quantity is a three-decimal-scale string such as `0.500`, `3.000`, or `12.500`; frontend code never uses `Number`, `parseFloat`, or JavaScript arithmetic to combine report quantities.

Delivery responses are discriminated by `groupBy` into exact day, purpose, Product, and Staff item arrays. Staff report `deliveriesByPurpose` uses the same purpose item DTO. Purpose groups sort by `SALE`, `SAMPLE`, `CONSIGNMENT`, `RETURN`, `OTHER`, then persisted unit ascending with null last.

Dashboard completion counts and the single daily completion trend use `managerApprovedAt`; cancellation counts use `cancelledAt`. Current active, overdue, waiting-approval, and revision-requested counters are point-in-time values. Approval age covers only `WAITING_APPROVAL`, begins at `staffCompletedAt`, and is calculated against one authoritative server request time.

Dashboard counters and trend, Staff JobCard counters, and approval queue metrics include every JobCard type. Delivery report quantities and Staff `deliveriesByPurpose` include only `PRODUCT_DELIVERY`. General Task and Sales Meeting therefore affect operational counters and approval metrics but never delivery quantities.

Staff responses also contain exactly four zero-filled `meetingsByOutcome` rows in
canonical order. They include only `COMPLETED SALES_MEETING` JobCards, attribute ownership
through `job_cards.assigned_to`, and apply the requested organization-local date range to
actual `meeting_at`, not `due_date`, submission, or approval time.

Approval elapsed time is clamped with `GREATEST(requestTime - staff_completed_at, interval '0 seconds')`. Summary values cover the complete filtered queue rather than the current item page. `pendingCount` equals `total` and the sum of the four mutually exclusive age buckets. A future `staffCompletedAt` contributes zero minutes to `under2Hours`.

Approval `items` use the canonical `JobCardListItem` projection plus a non-negative integer `waitingMinutes` containing completed whole minutes.

The complete Slice 08 DTO, timezone, grouping, bucket, sorting, and accessibility contract is defined in `docs/superpowers/specs/2026-07-14-operational-reports-design.md`.

### Business trend extension (2026-11-04)

`GET /business-trend` accepts the same paired `from`/`to` range (at most 366
calendar dates) and the existing scalar `includeSaleCapability=true` opt-in.
Without that opt-in, sale totals and sale relationships are zero. It never
accepts a client-selected organization or staff identity.

The response has `range`, `asOf`, nullable `observedThrough`, `partialDay`,
`totals: { visits, followUps, sales }`, daily `points` with those counts plus
`date`, nullable `comparison: { range, totals }`, and
`relationships: { visitsWithFollowUp, visitsWithSale, followUpsWithSale }`.
Counts are non-negative integers; `followUps` is a subset of `visits`.
All facts come from one read statement. Calendar bounds, partial-day comparison,
actual event timestamps and distinct relationship scope are specified in the
[overview UI/read contract](docs/features/reporting/reports-overview-ui.md).
This endpoint does not implement verified personal performer attribution.

### Lateness extension (2026-11-22)

Implements `DECISIONS.md` OVR-7 and
[docs/features/reporting/lateness-reports.md](docs/features/reporting/lateness-reports.md).
Read-only; no migration or write path.

| Method | Path | Roles | Behavior |
| --- | --- | --- | --- |
| GET | `/lateness` | admin, manager | organization lateness groups and management approval wait |
| GET | `/staff/:userId/lateness-incidents` | admin, manager | paged proven Staff lateness incidents |
| GET | `/staff/me/lateness-incidents` | staff | the authenticated Staff member's own incidents |

`GET /api/reports/staff/:userId` and `GET /api/reports/staff/me` now also return
`lateness: StaffLatenessSummary`. `/staff/me/lateness-incidents` is registered
before `/staff/:userId/lateness-incidents`; Staff calling the management paths
or `/lateness` receives `403`, and a malformed or non-Staff `userId` on the
management path receives the existing `404 STAFF_PROFILE_NOT_FOUND`.

The three reads accept the existing paired `from`/`to` range, the 366-day limit
and `includeSaleCapability=true` opt-in; the incident list additionally accepts
`limit` (integer 1–200, default 50) and `offset` (integer from 0, default 0).
An incident belongs to the organization-local period of its `breached_at`.
Incidents on `INVALIDATED` jobs and, without the capability opt-in, on `SALE`
jobs are excluded. Incidents are written from 2026-09-21 onward, so earlier
periods may be incomplete and responses carry `trackingStartedOn`.

Each cohort incident is exactly one accountability class (`STAFF_PROVEN`,
`STAFF_UNKNOWN`, `MANAGEMENT`) and one outcome (`RECOVERED`, `EXTENDED`,
`OPEN`). Staff groups show `LATE_START` and `LATE_SUBMISSION` in that fixed
order with per-outcome count, median and maximum integer seconds; a proven
Staff incident that overlaps the same Staff member's own change request that
management provably resolved is regrouped as operational (`byReason`) and is
never added to Staff responsibility. No response contains a summed duration,
rate, score or ranking. Durations use
`GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (end - breached_at))))::int`.

The management incident list is ordered `breached_at DESC, id DESC` and returns
`range`, `items`, `total`, `limit`, `offset`. For a Staff viewer, `job` is
present only while the JobCard is currently assigned to that Staff member,
otherwise it is `null`; reason text and the requesting user are never exposed.
The organization card returns `totalIncidentCount` plus the four incident
counts (`staffResponsibility`, `operational`, `unknownAccountability`,
`managementApprovalWait`), which reconcile to the cohort size.

## 17. Health `/api/health`

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| GET | `/` | public | readiness: `200 {"status":"ok"}` when the database is reachable and required schema is present; otherwise `503 {"status":"unavailable"}` |

Unauthenticated health responses do not expose environment, host, filesystem, database name, migration filenames/versions, exception text, or dependency versions.

Admin `GET /detailed` remains **deferred** (not implemented in Slice 11).

## 18. DTO Shape

Canonical JobCard detail response:

```ts
type JobCardDetail = {
  id: string
  organizationId: string
  type: 'PRODUCT_DELIVERY' | 'GENERAL_TASK' | 'SALES_MEETING'
  status: JobCardStatus
  version: number
  title: string
  description: string | null
  customerId: string | null
  contactId: string | null
  assignedTo: string
  createdBy: string
  priority: JobCardPriority
  dueDate: string | null
  assignee: { id: string; name: string }
  customer: { id: string; name: string } | null
  contact: { id: string; name: string } | null
  // JOB-010 §1a: the currently valid early-start authorization, or null.
  earlyStartAuthorization: {
    grantedAt: string
    grantedBy: { id: string; name: string | null }
  } | null
  // OVR-5b §5.3: an open (neither recovered nor ended) LATE_START or
  // LATE_SUBMISSION incident exists right now. The Staff deadline rule and the
  // management reason field read this server-computed fact.
  hasOpenOverdueIncident: boolean
  // OVR-5b §3.7: the effective submission deadline of the current submission
  // episode — max(original, stored correction) — when that episode was armed by
  // REQUEST_REVISION with a stored value and the job is REVISION_REQUESTED or
  // IN_PROGRESS; otherwise null.
  correctionDueAt: string | null
  // PM past-meeting recovery facts (contract §8).
  retrospectiveRecordedAt: string | null
  pastMeetingRecordAvailable: boolean
  pastMeetingResultPending: boolean
  meetingHeldDecisionAvailable: boolean
  meetingHeldDeclaration: {
    changeRequestId: string
    reportedMeetingAt: string
    declaredBy: { id: string; name: string | null } | null
    declaredAt: string
    note: string | null
  } | null
}
```

The organization-scoped JobCard repository produces these related identities in the same
canonical detail projection. Product Delivery loads its delivery-items subresource,
Sales Meeting loads its meeting-details subresource, and General Task loads neither.
Delivery list/add/patch/remove attempts for either non-delivery type return
`409 INVALID_JOB_TYPE` after parent visibility checks and before item, Product, or
version work. Meeting-details requests for either non-meeting type follow the same parent
concealment and type-guard order.

Conceptual delivery-item response:

```ts
type DeliveryItemDto = {
  id: string
  jobCardId: string
  productId: string
  deliveryPurpose: 'SALE' | 'SAMPLE' | 'CONSIGNMENT' | 'RETURN' | 'OTHER'
  deliveredAt: string
  quantity: string
  unit: string
  productNameSnapshot: string
  productSkuSnapshot: string | null
  productModelSnapshot: string | null
  lotNo: string | null
  serialNo: string | null
  expiryDate: string | null
  deliveryNote: string | null
}
```

## 19. Explicitly Absent API Areas

- stock and warehouse mutations
- invoices, payments, revenue, margins, and commissions
- attachment upload
- notification preferences without a notification system
- user-defined tables, fields, forms, or workflows
- generic JobCard transition endpoint
- public unauthenticated CRM endpoints
- restaurant tables, orders, payments, shifts, and printer routes
- WebSocket as an MVP requirement

## 20. Installation operator API (MOD-002)

Contract: [docs/features/operator-module-pilot.md](docs/features/operator-module-pilot.md)
§3, §6, §7 and §12. The installation operator is an installation-level identity
(migration 074, see [SERVORA_MED_SCHEMA_DRAFT.md](SERVORA_MED_SCHEMA_DRAFT.md) §8.1).
It is never a `users` row and has no customer role. Customer APIs and
`/api/health` expose nothing about operators.

### Session, transport and origin

- Prefix: `/api/operator`. The operator cookie authenticates only these routes.
  The customer session cookie is rejected here with `401 OPERATOR_UNAUTHENTICATED`;
  the operator cookie is not accepted by customer routes.
- Cookie `servora_operator_session`: `HttpOnly`, `SameSite=Strict`,
  `Path=/api/operator`, `Secure` in production, `Max-Age=7200`. Two hours
  absolute; sessions are never renewed. Logout clears the cookie with the same
  `Path`.
- Only the SHA-256 hash of the opaque token is stored (`operator_sessions.token_hash`).
  Login JSON does not return the token.
- Origin: every non-safe method under `/api/operator` (including `POST /login` and
  `POST /logout`) requires an `Origin` header equal to `CORS_ORIGIN`. A missing,
  `null` or different origin returns `403 INVALID_ORIGIN`. This applies in every
  environment, and the check runs before rate limiting and body parsing.
- Every operator response carries `Cache-Control: no-store`.
- Body limits: login 2,048 bytes; `PUT /modules/:key` 1,024 bytes. An oversized body
  returns `413 PAYLOAD_TOO_LARGE`; a malformed body returns `400 VALIDATION_ERROR`.
- Each authenticated request checks that the session is not expired, not revoked and
  that its account is active. Mutations re-check the session and the capability inside
  their transaction, under the account row lock.

### Rate limits and login

- Login is limited per client address (`request.ip`, proxy-aware) and per normalized
  email (SHA-256 of the trimmed, lower-cased address as the key). Both limits are
  evaluated before any password work and use the same configuration as the customer
  login limit (`LOGIN_RATE_LIMIT_MAX`, default 5, per `RATE_LIMIT_WINDOW_MS`, default
  60000) in counter groups separate from the customer login.
- Every login request counts, not only failed ones. An exceeded limit returns
  `429 RATE_LIMIT_EXCEEDED`.
- Unknown email, inactive account and wrong password perform the same fixed password
  work and return the same `401 INVALID_CREDENTIALS` body.
- Successful login locks the account row, re-checks the hash and `is_active`, then writes
  the session and the `OPERATOR_LOGIN_SUCCEEDED` audit event in one transaction. Failed
  logins are not audited.

### Endpoints

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| POST | `/login` | public | email/password; sets the operator cookie |
| POST | `/logout` | cookie (optional) | revokes the session when present, clears the cookie, `204` |
| GET | `/me` | operator session | current operator |
| GET | `/modules` | operator session + `MODULE_MANAGEMENT` | installation module state list |
| PUT | `/modules/:key` | operator session + `MODULE_MANAGEMENT` | sets `enabled` with an optimistic `expectedVersion` |

Check order for `PUT /modules/:key`: Origin, body limit, session, capability, key
lookup (`404` for an unknown key), body validation, then the transaction.

#### POST `/api/operator/login`

Request:

```json
{
  "email": "operator@example.com",
  "password": "operator-supplied-secret"
}
```

Response `200` (plus `Set-Cookie: servora_operator_session=...`):

```json
{
  "operator": {
    "id": "uuid",
    "name": "Kurulum Operatörü",
    "email": "operator@example.com",
    "capabilities": ["MODULE_MANAGEMENT"]
  }
}
```

Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS`, `403 INVALID_ORIGIN`,
`413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMIT_EXCEEDED`.

#### POST `/api/operator/logout`

No body. Response `204` with the cookie cleared. Errors: `403 INVALID_ORIGIN`.

#### GET `/api/operator/me`

Response `200`:

```json
{
  "operator": {
    "id": "uuid",
    "name": "Kurulum Operatörü",
    "email": "operator@example.com",
    "capabilities": ["MODULE_MANAGEMENT"]
  }
}
```

Errors: `401 OPERATOR_UNAUTHENTICATED`.

#### GET `/api/operator/modules`

Response `200`:

```json
{
  "modules": [
    {
      "key": "OVERVIEW",
      "label": "Genel Bakış",
      "description": "Dönem özeti, onay kuyruğu, yaklaşan ve tamamlanan işleri tek ekranda gösteren başlangıç sayfası.",
      "whenDisabled": ["Genel Bakış menüsü ve sayfası", "Genel Bakış'ın açılış sayfası olarak kullanılması"],
      "preserved": ["İşler, onaylar ve raporlar", "Geçmiş kayıtlar ve audit kayıtları"],
      "enabled": true,
      "version": 3,
      "source": "OPERATOR",
      "updatedAt": "2026-11-26T09:00:00.000Z"
    }
  ]
}
```

`source` is `ENV_TAKEOVER`, `OPERATOR` or `FRESH_INSTALL` (module without a legacy env
key, MOD-003). `description`, `whenDisabled` and `preserved` are Turkish operator copy
from the code registry; the `PUT` response carries the same fields. Errors: `401 OPERATOR_UNAUTHENTICATED`,
`403 FORBIDDEN` (no `MODULE_MANAGEMENT`), `503 MODULE_STATE_UNAVAILABLE`.

#### PUT `/api/operator/modules/:key`

Request:

```json
{
  "enabled": false,
  "expectedVersion": 3
}
```

Response `200`:

```json
{
  "module": {
    "key": "OVERVIEW",
    "label": "Genel Bakış",
    "enabled": false,
    "version": 4,
    "source": "OPERATOR",
    "updatedAt": "2026-11-26T09:05:00.000Z"
  }
}
```

Semantics, in one transaction:

- `expectedVersion` differs from the stored version → `409 MODULE_VERSION_CONFLICT`,
  also when the requested value equals the stored one.
- Current version and same value → `200` with the current row; no version bump and no
  audit event.
- Current version and different value → update, `version + 1`, and a
  `MODULE_STATE_CHANGED` audit event in the same transaction.

Errors: `400 VALIDATION_ERROR`, `401 OPERATOR_UNAUTHENTICATED`,
`403 FORBIDDEN` (no `MODULE_MANAGEMENT`) or `403 INVALID_ORIGIN`, `404 NOT_FOUND`
(unknown key), `409 MODULE_VERSION_CONFLICT`, `413 PAYLOAD_TOO_LARGE`,
`503 MODULE_STATE_UNAVAILABLE`.

The `413` code is returned by the operator routes but is not listed in
contract §12.

### Customer contract changes (MOD-002)

- `POST /api/auth/login` and `GET /api/auth/me` compute
  `user.capabilities.overviewDashboard` per request from the `OVERVIEW` row of
  `installation_module_state`. A read failure (or a missing row) returns `false` and logs
  the error. There is no environment fallback after takeover.
- `GET /api/overview`:
  - `enabled = false` → `404 NOT_FOUND` ("Sayfa bulunamadı.") as before.
  - Missing row or failed state read → `503 MODULE_STATE_UNAVAILABLE`.
  - A request that has already passed the gate may complete. The route stays registered.
