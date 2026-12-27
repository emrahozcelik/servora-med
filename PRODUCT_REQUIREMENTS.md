# Servora-Med Product Requirements

> Date: 2026-07-17
> Status: Approved Phase 0 product requirements; Job acceptance and scheduling applied
> Responsibility: Product scope and business behavior SSOT

Technical architecture belongs to `SERVORA_MED_ARCHITECTURE_PLAN.md`; data design belongs to `SERVORA_MED_SCHEMA_DRAFT.md`; API behavior belongs to `SERVORA_MED_API_DRAFT.md`; delivery order belongs to `SERVORA_MED_MVP_SLICES.md`; durable decisions belong to `DECISIONS.md`.

## Purpose

Servora-Med is a browser-based B2B operations platform for medical and dental product companies. It combines customer relationship management, product-delivery recording, staff work tracking, manager approval, and operational reporting around one central domain object: `JobCard`.

The product must provide the speed of a card-based workflow without sacrificing structured commercial data, role boundaries, auditability, or backend-owned business rules.

## Work across modules

Apply the [OPNEX product principles](PRODUCT.md#opnex-genel-uygulama-ilkeleri) to new and changed workflows, including handoffs between modules.

- Start with the authorized current record. Reuse known facts and identify a relevant existing task before offering another one. Rescheduling keeps the task's identity. Distinct purposes may justify separate work. A denied or failed lookup cannot establish that a record is absent.
- Require input only for a missing business fact, an authorized decision or a defined exception. Preserve independent evidence when two similar fields have different meanings. Never generate a human attestation, copy text into a separate declaration or silently make a decision to satisfy a validator.
- Keep planned work, reported facts, customer statements and approvals attributable to their sources. Use the permitted correction path when the real event and the recorded workflow diverge. Keep the original evidence. Reports consume operational records and do not repair them.
- Enforce scope, roles, concurrency, duplicate prevention and audit in the owning service. Protect drafts while access remains valid and prevent duplicate effects after an uncertain response. Preserve required approvals and recovery controls.

The [decision record](DECISIONS.md#opnex-decisions-and-user-effort) distinguishes intended behavior from deployed contracts. These requirements do not enable modules, create new commands or change stored evidence.

## Users and Roles

### Admin

- Manages users and roles.
- Has organization-wide operational visibility.
- Performs manager actions when authorized by the same domain rules.
- Cannot bypass immutable completed or cancelled records in MVP.

### Manager

- Views organization-wide JobCards and operational summaries.
- Assigns and reassigns work.
- Approves work submitted by staff or requests revision.
- Manages customers, contacts, and products.

### Staff

- Creates JobCards assigned to themselves.
- Views and works only on JobCards assigned to themselves.
- Records product deliveries and notes.
- Submits completed work for approval.
- Cannot directly mark a JobCard as `COMPLETED`.

All permissions are enforced by the backend. Hiding an action in the UI is not authorization.

### User and Staff lifecycle

- Permanent deletion is an Admin-only action for a pristine user:
  no meaningful business or operational history and no blocking active
  responsibilities.
- The server is authoritative for `canPermanentlyDelete` and
  `permanentDeleteBlockers`; the UI must not infer eligibility locally.
- A history-bearing user cannot be hard-deleted. A history-bearing Staff user
  is offboarded/deactivated instead: active responsibilities are explicitly
  resolved, sessions are revoked, no new assignments are allowed, and the
  historical attribution of jobs, messages, reports, and audit records remains.
- An offboarded (inactive) Staff user cannot be reactivated; the server rejects
  it with `OFFBOARDED_STAFF_REACTIVATION_FORBIDDEN`. Admin and Manager users can
  be deactivated and reactivated.
- Staff departure itself counts as operational history for permanent deletion,
  even if the person had no assignments or the original audit event is missing.
  Keep the inactive identity. Address release requires the separate PL-D5.3
  process and cannot be triggered by deleting the account.
- Managed demo data is retired (`DECISIONS.md` DATA-001). There is one data
  universe and no demo-only user deletion rule; permanent deletion depends only
  on the blockers below.
- Self-delete is forbidden, and the last active Admin cannot be deleted or
  deactivated. A Manager with responsibilities may also block permanent
  deletion. Technical login/session history alone is not a business-history
  blocker for an otherwise pristine user.

## Core Workflows

### Product delivery

```text
Staff signs in
  -> creates a PRODUCT_DELIVERY JobCard
  -> adds one or more delivery items
  -> records delivery purpose, quantity, and delivered time
  -> starts the JobCard
  -> submits it for approval
Manager reviews the immutable submission
  -> approves it
  -> or requests revision with a reason
```

### General task

```text
Staff or manager creates a GENERAL_TASK
  -> assignee starts the task
  -> assignee submits it for approval
Manager approves or requests revision
```

### Structured sales meeting

```text
Staff or manager plans a SALES_MEETING for an organization-local dueDate
  -> assignee records the actual meetingAt, canonical outcome, and summary afterward
  -> optional nextFollowUpAt may be added when a date is known
  -> assignee submits the structured result for approval
Manager approves or requests revision
```

The four outcomes are `POSITIVE`, `FOLLOW_UP_REQUIRED`, `NO_DECISION`, and
`NOT_INTERESTED`. `FOLLOW_UP_REQUIRED` strongly recommends a follow-up date in the UI but
does not require one. Approved Staff reporting groups completed meetings by these values
and actual `meetingAt`; free-text notes do not replace the structured result.

### Revision

When a manager requests revision, the reason is mandatory. The JobCard returns to the assignee, who resumes it, corrects the data, and submits it again. The previous attempt remains visible in the activity history.

## JobCard Types and Lifecycle

### Pilot core types

- `PRODUCT_DELIVERY`
- `GENERAL_TASK`
- `SALES_MEETING`

### Lifecycle

```text
NEW --ACCEPT_ASSIGNMENT-------------> ACCEPTED
ACCEPTED --START--------------------> IN_PROGRESS
IN_PROGRESS --SUBMIT_FOR_APPROVAL---> WAITING_APPROVAL
WAITING_APPROVAL --APPROVE----------> COMPLETED
WAITING_APPROVAL --REQUEST_REVISION-> REVISION_REQUESTED
WAITING_APPROVAL --WITHDRAW_FROM_APPROVAL-> IN_PROGRESS
REVISION_REQUESTED --RESUME---------> IN_PROGRESS
active state --CANCEL---------------> CANCELLED
```

Allowed transitions are explicit backend commands. Status is never free text and cannot be changed by a generic field update.

`PLANNED` is not an active lifecycle status. Historical rows and `JOB_PLANNED` activity may
exist as legacy history after migration; they are not written by new application code.

### Lifecycle invariants

- Staff can never transition directly to `COMPLETED`.
- Only the currently assigned Staff member may execute `ACCEPT_ASSIGNMENT`. Manager and
  Admin assign or reassign work but do not accept on behalf of Staff.
- Staff-created self-assigned JobCards are created as `ACCEPTED`; Manager/Admin-created
  assigned JobCards begin as `NEW`.
- `START` is allowed only from `ACCEPTED`. Direct `NEW -> IN_PROGRESS` is not allowed.
- Only manager or admin can approve a `WAITING_APPROVAL` JobCard.
- Revision requires a non-empty reason.
- Commercial fields are immutable while `WAITING_APPROVAL`; an authorized edit first uses the
  named withdrawal command so the review snapshot is never edited in place.
- Assigned Staff, Manager, or Admin may explicitly withdraw an authorized
  `WAITING_APPROVAL` JobCard to `IN_PROGRESS`, edit it, and submit it again.
  Manager/Admin withdrawal is intentional management intervention, not a policy gap.
- Assigned Staff may cancel their own non-WEEKLY_REPORT JobCard in any active state with a non-empty reason;
  Manager/Admin retain the same authority for organization-visible active JobCards.
- Sales Meeting result fields begin only after start; `NEW` and `ACCEPTED` meetings neither
  expose nor accept result writes. Assignment-stage notes are allowed in `NEW` and
  `ACCEPTED` so Staff can communicate schedule conflicts before starting.
- `scheduledAt` is the planned work instant. `meetingAt` and delivery-item `deliveredAt`
  are actual times and must not be fabricated from the planned default. Delivery lines may
  omit actual delivery time before submission; submission still requires a valid actual
  time on every item.
- Management reassignment or schedule change while status is `ACCEPTED` invalidates
  acceptance (returns to `NEW` and clears acceptance facts). Staff schedule edits do not.
- `COMPLETED` and `CANCELLED` JobCards are immutable in MVP.
- Admin override and lifecycle reversal are outside MVP.

### Weekly Report ownership amendment — SOF-2, 2026-10-22

A `WEEKLY_REPORT` belongs to its original reporting Staff. Ordinary assignment
changes, including management PATCH and offboarding transfer, must not separate
the root assignee from that owner. An unfinished report linked through either
identity blocks offboarding until explicit authorized resolution; legacy
ownership mismatches are surfaced, never silently repaired. Original draft,
submission/PDF content and historical personnel attribution are preserved.
Authorized same-organization management retains historical report reads for
inactive Staff through the existing history paths, without widening Staff or
tenant access.

SOF-2B implements manager-only cancellation for this report type: STAFF cannot
issue a new WEEKLY_REPORT CANCEL in any unfinished status. MANAGER/ADMIN retain
reasoned cancellation; other JobCard types keep their existing Staff permissions.
Draft replacement is serialized with current user, JobCard and report validation
in one transaction, editable only in ACCEPTED/IN_PROGRESS with the report's own
expectedVersion. A committed incompatible transition prevents a delayed draft
UPDATE. Exact successful historical receipts still replay without rewriting
history or authorizing a new command.

Independent replacement reports use the replacement Staff's own identity; new
manager instructions/questions may be supplied, but the former owner's content
and history are not copied. SOF-2C/closure verification remain separate and
OF-02 stays open. See the [accepted SOF-2 contract](docs/features/staff-offboarding-weekly-report-ownership.md).

### Assignment acceptance window amendment — JOB-010, 2026-11-20

Accepted product contract; implementation pending. Until each slice ships, the
invariants above describe runtime behavior.

- Assigned Staff may accept before the planned start. For `PRODUCT_DELIVERY`
  and `SALES_MEETING`, accepted Staff may `START` from 30 minutes before the
  planned start; earlier needs a management authorization or a reschedule.
  Early start never changes the planned times.
- A management-assigned `PRODUCT_DELIVERY` or `SALES_MEETING` with a planned
  time carries an assignment offer with a server-computed acceptance deadline
  that the server enforces on every request. Staff accept, decline (`NEW`) or
  release (`ACCEPTED`, before `START`) with a reason. For these jobs in `NEW`
  and `ACCEPTED`, Staff no longer cancel and no longer change `scheduledAt`,
  `scheduledEndsAt` or `dueDate`. Management keeps reasoned cancellation and
  recovers declined, released or expired offers by reassigning, re-offering,
  rescheduling or cancelling. The [controlled ENG-B.1 exception](DECISIONS.md#controlled-eng-b1-exception-to-staff-scheduling-limits)
  permits only an earlier time on the assigned Staff member's own unstarted
  follow-up through its dedicated command.
- An expired offer never cancels the JobCard and is not recorded as Staff
  fault. A visit or delivery that did not happen never gets a fabricated
  actual time.
- **D1:** STAFF never cancel any JobCard (this supersedes the Staff
  cancellation invariant above once release 2c is activated). Staff send a
  reasoned change/termination request instead; it never changes the status;
  management decides. A visit that did not happen is submitted with an empty
  `meetingAt`. Management-approved operational reasons are never Staff fault
  in performance metrics. See
  [DECISIONS.md JOB-010](DECISIONS.md) and the
  [assignment acceptance window contract](docs/features/assignment-acceptance-sla.md).

### Lifecycle visibility and responsibility

The product must make the current JobCard phase, expected actor, and transition consequence
visible without inventing a second state machine in the UI.

Required visibility:

- Current presentation phase derived from technical status (assignment, acceptance,
  execution, review, completion). Scheduling is independent data (`scheduledAt`), never a
  lifecycle status labeled “Planlandı.”
- Current responsibility: which role is expected to act next (assigned Staff versus
  Manager/Admin), separate from the full set of allowed intervention permissions.
- Consequence-led commands: every primary lifecycle control states what happens next
  (accept assignment, start work, review lock, return to execution, terminal completion,
  or terminal cancellation).
- Structured submission readiness from the same backend evaluator used by
  `SUBMIT_FOR_APPROVAL`, returned as stable requirement codes rather than free-text guesses.
- Latest revision reason when the JobCard is in the correction loop
  (`REVISION_REQUESTED` → resume → correct → resubmit).
- Cancellation as a terminal alternative outcome with actor, time, reason, and source phase,
  never presented as successful green completion.

Presentation rules:

- Detail shows the full ordered stepper, responsibility panel, readiness checklist or
  management review summary, and consequence-led primary/secondary commands.
- List and board show only a compact ordinal phase summary (for example `3 / 5 · Uygulanıyor`)
  plus shared status vocabulary; they do not reimplement permission or readiness policy.
- List/board cards open Job detail directly; expand-summary disclosure is not used.
- Frontend owns Turkish labels and layout only. Backend owns allowed commands, allowed
  actions, lifecycle facts, and readiness. The UI must not offer a command the backend did
  not allow and must not recompute whether a JobCard is ready to submit.

### Detail, list, and board acceptance criteria

- Staff can complete `NEW → ACCEPT → ACCEPTED → START → IN_PROGRESS → SUBMIT →
  WAITING_APPROVAL` from detail with consequence-led controls and visible readiness.
- Assigned Staff can withdraw from review, correct records, and resubmit; Manager/Admin may
  also withdraw as intentional intervention before editing.
- Manager can request revision with a mandatory reason or complete review and close the job.
- Cancelled and completed JobCards remain immutable; cancellation freezes the phase derived
  from the cancelled source status and shows a terminal banner.
- Unassigned Staff receive no lifecycle commands and no scoped detail access for another
  user's JobCard.
- List/board view mode and pagination are preserved across open/close of detail; compact
  summaries stay secondary to the technical status label.

## Product Delivery Requirements

Before a `PRODUCT_DELIVERY` JobCard can be submitted for approval, it must have:

- customer
- assigned staff user
- at least one delivery item
- active product reference for every item
- quantity greater than zero for every item
- `deliveryPurpose` for every item
- `deliveredAt` for every item

Allowed delivery purposes:

- `SALE`
- `SAMPLE`
- `CONSIGNMENT`
- `RETURN`
- `OTHER`

`CONSIGNMENT` and `RETURN` are operational classifications only. They do not create or alter stock movements in MVP.

MVP does not record unit price, discount, line total, revenue, margin, commission, invoice state, payment state, or accounting entries. Staff performance is measured through delivery purpose and product quantity, not financial amounts.

Lot number, serial number, and expiry date may be recorded when available. They are optional and are not controlled by product-level tracking flags in MVP.

## Approval and Revision Rules

- Staff submission moves the JobCard to `WAITING_APPROVAL` and records who submitted it and when.
- Submission validates type-specific requirements before changing state.
- Manager approval moves the JobCard from `WAITING_APPROVAL` to `COMPLETED` and records approver, time, and optional note.
- Manager revision request moves the JobCard to `REVISION_REQUESTED` and records manager, time, and mandatory reason.
- A manager cannot silently edit commercial fields while reviewing a submission.
- Every lifecycle command is transactional and idempotent where it creates an important business event.
- Conflicting concurrent JobCard updates are rejected rather than silently overwritten.

## Activity and Audit Requirements

The system stores both current state and append-only activity history.

Activity is required for:

- JobCard creation and assignment
- planning and starting
- approval submission
- manager approval
- revision request and resume
- cancellation
- commercial field updates
- delivery-item add, update, and removal
- note addition

Lifecycle activities include old and new status. A second generic status-change event is not created for the same command.

JobCard activity is not a general system audit log. Future organization-setting audit must use a separate design.

## Mobile and Desktop Experience

### Mobile

- Primary staff workflows are designed for approximately 390 CSS px and one-hand use.
- A seven-column desktop Kanban is not squeezed into the mobile viewport.
- Mobile uses status filters, lists, and clear primary actions.
- Drag and drop is never the only way to change status.
- Loading, success, error, empty, offline/retry, and version-conflict states are visible.

### Desktop

- Managers can scan the operation through a Kanban or structured list.
- Completed and cancelled work is limited, collapsed, or filtered by default so the board remains usable.
- Dense information is allowed when it improves oversight, but small-font ERP layouts are not.

UI strategy, brand personality, anti-references, and accessibility requirements are defined in `PRODUCT.md` and decision `UI-001` in `DECISIONS.md`.

## Reports and Staff Profiles

Staff profiles are part of MVP and can show, subject to permission rules:

- open JobCards
- waiting-approval JobCards
- revision-requested JobCards
- overdue JobCards
- completed JobCards
- product-delivery history
- delivery quantities grouped by purpose
- monthly operational summary

Managers can view organization staff profiles. Staff can view only their own profile unless explicitly authorized. Reports are derived from persisted backend data, never frontend state.

Financial performance, revenue, margin, accounting, and inventory valuation reports are outside MVP.

### Reporting amendment — REPORT-001, 2026-11-04

The [accepted reporting contract](docs/features/reporting/README.md) defines
completed customer visits, visits with a linked approved Sale, and independently
planned sales meetings with a linked approved Sale. New personal activity and
commercial-result metrics use the explicitly recorded performer verified within
the existing work approval. Normal Staff submissions fill that identity
automatically; unknown identity does not block otherwise valid operational work.
Current assignment, command actor and historical breach responsibility remain
separate. Existing delivery reports and future Warehouse boundaries are unchanged.

Lateness explanations and visible manager notes are optional, with no excuse
acceptance/rejection, response obligation or workflow gate. Distinct delayed-job
and incident counts remain separate; summed lateness duration is outside V1.
This is accepted product intent, not an implemented or verified feature. The
owning contract contains the full attribution, history and acceptance rules.

## Configurability Boundary

Servora-Med may support controlled user preferences and saved views. Configuration cannot modify:

- canonical domain fields
- JobCard lifecycle and transition rules
- manager approval requirement
- role permissions
- required product-delivery data
- organization ownership boundary
- idempotency and concurrency behavior
- activity and audit obligations
- completed and cancelled record immutability

User-defined physical database tables, custom fields, form builders, workflow builders, and unrestricted JSON configuration are outside MVP.

Company profile fields may be managed within admin scope. Small user preferences may be introduced with the Kanban UI when a verified need exists. Shared card layouts and configurable field ordering require post-pilot validation.

### Installation profiles

[MOD-012](DECISIONS.md#mod-012--installation-profiles-and-module-dependencies) establishes one subscription
without per-module pricing. A business selects applicable processes. Determine
new obligations from the installation, each product or service and the actual
transaction. Do not demand optional stock, maintenance or finance steps in
unrelated sales or deliveries. Retain the required identity, evidence and safe
completion of existing work. The [area matrix](docs/features/mod-012-installation-profiles.md)
is a planning target. It does not expand the pilot scope or waive the rules above.

## MVP Scope

- Secure authentication and admin bootstrap
- Admin, manager, and staff roles
- Users and staff profiles
- Customers and contacts
- Product catalog without stock quantity
- `PRODUCT_DELIVERY`, `GENERAL_TASK`, and structured `SALES_MEETING` JobCards
- Explicit backend state machine
- Product delivery purpose, quantity, and delivered time
- Sales Meeting planned day, actual time, canonical outcome, summary, and optional follow-up
- Manager approval and revision workflow
- Notes and append-only activity timeline
- Mobile staff workflow
- Desktop manager Kanban or list
- Staff and operational reports
- VPS deployment guidance
- Backup and restore procedure
- WCAG 2.2 Level AA as a completion criterion

The MVP Product catalog is informational rather than an inventory, accounting, or ERP
master. Only Product name is user-required. SKU, brand, category, model, unit, and
reference price are optional. SKU has no uniqueness, format, stock, or accounting meaning.
Reference price has no currency, sales-total, invoice, or valuation behavior and is never
copied into delivery items. Product deactivation prevents future selection without
rewriting historical delivery snapshots.

## Out of Scope

- Native mobile application
- Offline-first local database
- Warehouse and stock movements
- Accounting, invoices, payments, and e-invoice integration
- Revenue, margin, discount, and commission tracking
- Full quote, order, invoice, and collection chain
- Attachments and file upload in the pilot core (narrow exception: one profile photo per user, `DECISIONS.md` PEOPLE-001)
- SMS, WhatsApp, and notification system
- Native multi-tenant SaaS administration
- User-defined tables, custom fields, form builder, and workflow designer
- Mandatory drag and drop
- Mandatory WebSocket realtime
- Advanced BI dashboard
- Restaurant POS tables, orders, payments, shifts, printers, or roles

## Pilot Success Criteria

The pilot is ready when:

1. Authentication and all three roles enforce backend permissions.
2. Staff can complete the product-delivery workflow on a mobile browser.
3. A product delivery cannot reach approval without purpose, delivered time, product, and positive quantity.
4. Staff cannot approve; manager can approve or request revision.
5. Duplicate critical commands do not create duplicate business events.
6. Concurrent stale JobCard writes return a clear version conflict.
7. Every critical mutation creates the canonical activity event in the same transaction.
8. Organization ownership prevents cross-organization relationships and access.
9. Manager can inspect approval queues and staff operational summaries.
10. Critical flows meet WCAG 2.2 AA acceptance requirements.
11. Backend build/tests and web build pass.
12. Deployment, backup, and restore instructions are verified for the VPS target.
