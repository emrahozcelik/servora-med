# JOB-016 — Core intervention center (proposed decision)

Date: 2026-11-30. Owner approved preparation of design PR, not runtime implementation or deployment. This draft is intentionally outside DECISIONS.md until 005/A implementing PR and owner acceptance. Verify number remains available. Owning [feature contract](../../features/intervention-center.md) and [agent execution plan](agent-execution-plan.md).

## Context

JOB-015 supplies deterministic management-only risk but no queue ownership change. Existing JOB-010, JOB-014 and OVR-6 lists and compact panel do not provide a single complete, optional-module-independent decision surface. Preserve existing endpoints and source predicates.

## Proposed decision

1. Add a core management read-only intervention queue, one row per job, source cases keyed independently; membership is the union of existing actionable offers, open change requests and unaccepted past-start jobs. Risk alone is not membership. No OVR ownership transfer or new alert.
2. Reuse JOB-015; queue-specific NORMAL/NOT_APPLICABLE rank tie admits legitimate non-risk cases without changing risk output. Order risk, verified boundary, recorded priority, oldest applicable decision age, stable ID. Past-start case age begins at planned start. Separate distinct job/case/filter counts.
3. New paginated management endpoint with a fixed evaluation instant, complete keyset cursor, validated scope, consistent per-response counts and nextRefreshAt for potential membership/ordering changes. No immutable cross-page snapshot claim. Stateless stale/refresh contract, no silent mixed generations or mutation retries.
4. Core Jobs route works without Overview/Calendar/Messaging; use current detail and one accepted recovery form. Active queue first, tracking and history in C only after evidence audit. Keep existing endpoint ordering and compact preview/disclosure; supersede only overflow destination to core route in B. Preserve current UI/UX gate and receipt semantics.
5. Tracking requires persisted causal evidence of intervention-to-offer, not reason code/time proximity; active decision wins when overlapping. History is bounded, actor/action/outcome truthful; automatic expiry is not manager action, acknowledgement is not correction. No invented relations or new storage by default.
6. No new workflow engine, risk motor, command, lifecycle status, table, migration, worker, reminders or incident producer. Production remains HOLD. A/B/C independently accepted with normal CI, relevant PostgreSQL and real AppShell evidence.

## Consequences / precise amendments

A: update DECISIONS.md and JOB-015 preparation clause for this queue-only exception, API contract and server tests. B: update SLA Jobs panel overflow clause and UI/feature links with code/tests; old list ordering and OVR ownership stay. C: accept only evidence-backed history/tracking semantics and API with tests. No accepted runtime rules change in this docs-only PR. Proposed defaults requiring confirmation before respective slice: 15-minute cursor life, risk filter WATCH/HIGH/CRITICAL, history default seven local calendar days and max 31-day range. All gates in the feature contract must close before implementation; no whole #522 merge.
