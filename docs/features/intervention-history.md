# RESCUE-005/C1 intervention history

The owner accepted this read-only cohort and API on 2026-12-01. It extends the
[Intervention Center](intervention-center.md#005c1-history-backend) with history.
An episode has a stable (sourceKind, sourceId) identity. A single transaction
can close an assignment offer and a change request, producing two episodes.
Past-start membership without a persisted source produces no history episode.

## Cohort

History considers all qualifying source rows, including older offers. The
first nine opened reasons (CREATE, REASSIGN, RESCHEDULE, FOLLOW_UP_CREATE,
APPROVE_FOLLOW_UP, CANCEL_REPLACEMENT, OFFBOARDING_TRANSFER, REOFFER,
SALE_APPROVAL) use the same rules. PROPOSAL_ACCEPTED is produced already
ACCEPTED. It enters history only if later RELEASED, with its own source ID.

| State and closure | Inclusion | Outcome | Event and source-case anchors |
| --- | --- | --- | --- |
| DECLINED / RELEASED, any accepted staff reason | Always | OFFER_DECLINED / OFFER_RELEASED | closed_at for both |
| Persisted EXPIRED | Deadline reached as of evaluation | OFFER_EXPIRED, PERSISTED | acceptance_due_at for both |
| OPEN with elapsed deadline | No live eligible answer reservation | OFFER_EXPIRED, EFFECTIVE | acceptance_due_at for both |
| WITHDRAWN, PLANNED_WINDOW_PASSED | Include | OFFER_PLANNED_WINDOW_PASSED | Deadline if reached at closure, otherwise closed_at |
| WITHDRAWN with other accepted cause, closed at or after deadline | Include | OFFER_WITHDRAWN_AFTER_DEADLINE | acceptance_due_at for both |
| WITHDRAWN with other accepted cause, closed before deadline, SHORT_NOTICE or START_PASSED | Include | OFFER_URGENT_WITHDRAWN | Event closed_at, source case opened_at |
| Routine pre-deadline WITHDRAWN, ACCEPTED, answerable or reserved OPEN | Exclude | — | — |

The other withdrawal causes are REASSIGNED, RESCHEDULED, CANCELLED, INVALIDATED
and OFFBOARDING_TRANSFER. The staff reasons are SCHEDULE_CONFLICT, ON_LEAVE,
TOO_FAR, MISSING_STOCK_OR_EQUIPMENT, OTHER, OUT_OF_TOWN, CUSTOMER_POSTPONED and
WRONG_PRODUCT. Unknown or incompatible state and reason shapes fail closed.
Events must be finite and at or before the evaluation instant.

A live 049 reservation is PENDING, belongs to the same organization and job,
uses ACCEPT_ASSIGNMENT or DECLINE_ASSIGNMENT, was reserved strictly before the
deadline and expires strictly after the evaluation. Only effective OPEN expiry
uses this guard. EXPIRED, worker-delayed closed_at, and post-deadline withdrawal
retain the deadline anchor and source ID. A valid finalized answer can remove
or move a formerly effective expiry on a new evaluation.

All valid CLOSED change requests participate. OPEN requests are excluded.
Source case time is requested_at. Event and physical closure use resolved_at.

| Request resolution | Outcome |
| --- | --- |
| CANCELLED | REQUEST_CLOSED_BY_CANCELLATION |
| CORRECTED | REQUEST_CORRECTION_RECORDED |
| RESCHEDULED | REQUEST_RESCHEDULE_RECORDED |
| LINKED_JOB_CREATED | REQUEST_LINK_RECORDED |
| REJECTED | REQUEST_REJECTED |
| SUPERSEDED | REQUEST_SUPERSEDED |
| ACKNOWLEDGED_ONLY | REQUEST_ACKNOWLEDGED |

A recorded resolution preserves its literal action. A historical linked job
record does not prove a replacement, and a lifecycle, system or neutral
closure does not assert a successful operational correction.

JOB-012 uses proposal_accepted_at/by from the source offer. A successor ID
requires a unique, valid JOB_ACCEPTED activity link with via TIME_PROPOSAL,
the exact proposalOfferId and offerId, actor and proposer agreement, and a
same-organization, same-job PROPOSAL_ACCEPTED successor. Its opening actor
and instant must match the source confirmation. A malformed or
ambiguous association leaves the successor ID null and preserves the source
confirmation. The successor may already have been released. ACCEPTED to
RELEASED updates the same offer ID and its physical closure.

## Read contract

GET /api/job-cards/interventions/history is authenticated. ADMIN and MANAGER
can read their organization. STAFF receives 403. Requests accept filter ALL,
ASSIGNMENT_OFFER or CHANGE_REQUEST, limit 1–100 (default 25), cursor, and paired
fromDate/toDate in YYYY-MM-DD. The retired JOB-018 `dataScope` key is rejected
with `400 VALIDATION_ERROR`; the read covers one data universe
(`DECISIONS.md` DATA-001 B-D2). Cursors are version 2. A cursor minted before
the slice B release fails the per-process signature check and returns `400
VALIDATION_ERROR` with a `cursor` field error; a version 1 payload signed by the
current process would return `409 CURSOR_RESTART_REQUIRED`. Clients restart from
the first page on either answer (`DECISIONS.md` DATA-001 B-D3).
The selected local dates are inclusive, with a
seven-day default through today and a 31-day maximum. Explicit dates are
bounded to 0001-01-02 through 9999-12-30 so the UTC bounds keep four-digit years. The UTC interval starts
at the first real instant of fromDate and ends before the first real instant of
the following local date after toDate. Overlaps use the earlier midnight, gaps
use the first representable instant, and entirely skipped dates have no
instants. A continuation across midnight retains its signed range.

The response exposes evaluatedAt, range (fromDate, toDate, timeZone, startAt,
endExclusiveAt), filter, totalEpisodes, items and nextCursor. Common fields are
sourceKind, sourceId, jobCardId, jobType, eventAt, sourceCaseAt, physicalClosedAt,
outcomeCode, closedByUserId and managerResolution. Offer fields are openedAt,
openedReason, acceptanceDueAt, persistedState, expirySource, urgentReason,
closeReason and openedByUserId. Request fields are status, reasonCode,
resolution and linkedJobCardId. Nullable decision facts preserve unknown
actors and links. managerResolution provides kind, at, actorUserId and
successorOfferId when a decision fact exists. Notes, descriptions, free-text
reasons, raw activity records and client action identities stay in their
owning surfaces.

C4-a adds the nullable enrichment fields under each episode's `currentContext`:
`jobTitle`, `customer` (`id`, `name`, `status`), `offerAssignee`,
`closedBy`, `resolutionActor` (people each have `id`,
`name`, `active`), and the boolean `linkedJobAvailable`. Job and customer
context come from the current authorized tenant record. Person IDs come from
the historical offer, closure or verified decision, then resolve within
that tenant. Inactive records remain labeled, and unavailable related records
yield null context or a hidden detail link. The same query resolves the
context only after selecting the bounded page, preserving membership, count
and cursor semantics.

The count and page use the same filtered cohort before the page limit, with
a single PostgreSQL snapshot per response. The keyset order is event_at DESC,
source kind (offers first) ASC, source UUID ASC. PostgreSQL event precision is
preserved in the signed sort tuple. The 15-minute cursor binds the authenticated
organization, normalized filter, dates, timezone, UTC bounds and evaluatedAt.
Timestamp, version or signature errors follow documented cursor restart rules.
Every page gets a new database snapshot, so writes may legitimately change
membership. Responses are private and no-store.
