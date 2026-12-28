# JOB-015 — Assignment recovery risk (RESCUE-004/D3A)

Accepted owner direction, 2026-11-29. This contract applies to main independently
of the unmerged #522 roadmap. It does not supersede existing queue ownership.

## Domain

Only NEW and ACCEPTED PRODUCT_DELIVERY and SALES_MEETING. Other types/states
return NOT_APPLICABLE with no reasons or next evaluation. Risk is an advisory
management read model, not a lifecycle state, staff fault, OVR incident, or
priority. No persistence, schema change, worker, new notification, availability
query or new command. The latest offer is chosen before matching its assignee;
a former assignee's offer cannot establish current assignment risk.

Use one injected request instant for effective offer state, recoveryTiming and
recoveryRisk. Reuse JOB-010 lead (60 minutes), minimum window (10 minutes),
inclusive expiry and OVR-2 lateStartDeadlineAt / isInstantBreached. No 24-hour
threshold. OVR-6 quiet hours have no effect. No due_date or synthetic planned
duration fallback. A missing boundary is independent; an equal, reversed or
malformed pair suppresses both schedule boundaries. For ACCEPTED, absence of
an offer is not an unknown acceptance. For NEW, a missing current offer is
unknown; a stale ACCEPTED or other WITHDRAWN offer is not actionable.

## Exact rules

All applicable reasons are retained. Severity order CRITICAL, HIGH, WATCH,
UNKNOWN, NORMAL, NOT_APPLICABLE. UNKNOWN never masks verified risk. Empty
applicable reasons mean NORMAL. An open request of any reason code is an
unresolved obstacle; code does not alter severity.

| Code | Level | Condition | Intervention boundary |
| --- | --- | --- | --- |
| APPOINTMENT_END_REACHED_UNACCEPTED | CRITICAL | NEW, known end reached | end |
| LATE_START_BOUNDARY_REACHED | CRITICAL | ACCEPTED, known end reached | end |
| APPOINTMENT_START_REACHED_UNACCEPTED | CRITICAL | NEW, start reached, end not known reached | start |
| OFFER_START_PASSED | CRITICAL | NEW, effective OPEN, START_PASSED | start |
| APPOINTMENT_START_REACHED_REQUEST_OPEN | HIGH | ACCEPTED, open request, start reached, end not known reached | start |
| APPOINTMENT_APPROACHING_UNRESOLVED | HIGH | NEW or open request, 0 < start-now <= 60min, end not reached | start |
| OFFER_SHORT_NOTICE | HIGH | NEW, effective OPEN, SHORT_NOTICE | response deadline |
| OFFER_EXPIRED | HIGH | NEW, effective EXPIRED | response deadline |
| OFFER_PLANNED_WINDOW_PASSED | HIGH | NEW, WITHDRAWN / PLANNED_WINDOW_PASSED | end |
| ACCEPTED_START_NOT_RECORDED | WATCH | ACCEPTED, no open request, start reached, end not known reached | end |
| OFFER_RESPONSE_DUE_SOON | WATCH | NEW, effective OPEN, no urgency, 0 < deadline-now <= 10min | response deadline |
| OFFER_DECLINED | WATCH | NEW, current DECLINED | start |
| OFFER_RELEASED | WATCH | NEW, current RELEASED | start |
| OPEN_CHANGE_REQUEST | WATCH | open change request | start |
| MISSING_PLANNED_START | UNKNOWN | start absent | none |
| MISSING_PLANNED_END | UNKNOWN | end absent | none |
| INVALID_PLANNED_INTERVAL | UNKNOWN | malformed or nonpositive interval | none |
| MISSING_OFFER | UNKNOWN | NEW, no current-assignee offer | start |
| OFFER_NOT_ACTIONABLE | UNKNOWN | NEW, current ACCEPTED or other WITHDRAWN | start |

A reached end in NEW is an appointment risk, never Staff LATE_START. A reached
end in ACCEPTED is a boundary fact, not evidence of a materialized incident.
Start reached alone is not lateness. Effective expiry uses the response
deadline even if the worker has not closed the row. Persisted expiry and
read-time expiry give identical risk facts.

## API

Management-only additive detail member recoveryRisk:
policyVersion=1, evaluatedAt (UTC ISO), nextEvaluationAt (UTC ISO or null),
overallLevel, reasons. Staff has no key. No list/board member in this slice.
Reasons are stable catalogue order, with code, level, source, sourceId, facts.
SCHEDULE uses job ID and scheduledAt/scheduledEndsAt/boundaryAt (validated).
OFFER uses current offer ID or null, state, urgentReason, acceptanceDueAt,
decisionSinceAt, boundaryAt. Expiry age begins at acceptanceDueAt, refusal age
at closedAt, urgent open age at openedAt. CHANGE_REQUEST uses request ID,
requestedAt, boundaryAt. No private reason text is copied.
nextEvaluationAt is the first strictly future boundary changing the reason set
even when overall severity stays the same; evaluate candidate boundaries
start-60min, start, end, deadline-10min, deadline. Null if none.
Receipt replays preserve the existing evaluation instant; D3B must perform a
canonical refresh and must not treat a historical receipt as fresh risk.
Clients never compute severity; D3B owns refresh, stale state and recommendation
presentation. Availability is optional advisory evidence, not a risk input.

## RESCUE-005 preparation

The policy catalogue and predicate definitions produce TS reasons and SQL
level/rank/boundary expressions. SQL refs are trusted repository expressions
and bound parameters, not request strings. Use a canonical latest-offer join
and current open-request join. PostgreSQL equivalence tests use the same
evaluation instant and inputs. The precision contract is the detail reader's
JavaScript Date millisecond precision: truncate (never round) all four SQL
temporal inputs (start, end, offer deadline and evaluatedAt) before interval
validation, effective expiry, comparisons and sort-boundary calculation.
A positive stored interval that collapses to equal projected instants is
invalid for risk in both representations. Null remains null. This read-only
normalization does not change stored timestamps or other domain policies.
For queue ordering use risk rank ASC, earliest
verified intervention boundary among the highest-severity reasons ASC NULLS
LAST (past clamped to evaluatedAt), recorded priority urgent/high/normal/low,
oldest management decision age, stable job ID. Decision age is the oldest
applicable open issue, not worker closure time for expiry. [JOB-016](intervention-center.md)
allows `NOT_APPLICABLE` only in the new intervention queue when an existing
source admits the job. Its queue rank ties `NORMAL` and its returned level
remains `NOT_APPLICABLE`. The detail policy and other callers keep the shared
rank. The queue retains one evaluation instant across pages and uses the
documented 15-minute keyset cursor and refresh behavior. No candidate
truncation before risk ordering. No queue change in D3A.

## Verification

Boundary +/- 1ms, effective expiry parity, all offer and job states, request
identity and reason independence, unknown masking, next transition, role
omission and single-clock detail projection, PostgreSQL equivalence.
Existing OVR-6/7, REPORT-002, SCH-001, D1/D2 and queue tests remain mandatory.
