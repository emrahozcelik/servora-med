# JOB-016 — Core intervention center (proposed decision)

Date: 2026-11-30. Design GO, final #553 acceptance pending. Implementation and production remain HOLD. JOB-016 was available on main `035f39a9e0a4253b86db657cbb0a5f081fa7e61a` and stays outside DECISIONS.md until 005/A and owner acceptance. Verify the number again at implementation start. See the [feature contract](../../features/intervention-center.md), [agent execution plan](agent-execution-plan.md) and [mandatory UI/UX gate](../../features/connected-workflows-ui-acceptance.md).

## Context

JOB-015 supplies deterministic management-only risk but no queue ownership change. Existing JOB-010, JOB-014 and OVR-6 lists and compact panel do not provide a single complete, optional-module-independent decision surface. Preserve existing endpoints and source predicates.

## Proposed decision

1. Add a core management read-only intervention queue, one row per job, source cases keyed independently; membership is the union of existing actionable offers, open change requests and unaccepted past-start jobs. Risk alone is not membership. No OVR ownership transfer or new alert.
2. Reuse JOB-015; queue-specific NORMAL/NOT_APPLICABLE rank tie admits legitimate non-risk cases without changing risk output. Order risk, verified boundary, recorded priority, oldest applicable decision age, stable ID. Past-start case age begins at planned start. Separate distinct job/case/filter counts.
3. New paginated management endpoint with a fixed evaluation instant, complete keyset cursor with a 15-minute lifetime from first evaluation, validated scope, consistent per-response counts and nextRefreshAt for potential membership or ordering changes. A received relevant event invalidates pending continuation and requires refresh. Changes can move rows when an event is missed. A first-page refresh replaces the list.
4. Core Jobs route works without Overview/Calendar/Messaging; use current detail and one accepted recovery form. Active queue first, tracking and history in C only after evidence audit. Keep existing endpoint ordering and compact preview/disclosure; supersede only overflow destination to core route in B. Preserve current UI/UX gate and receipt semantics.
5. Tracking requires persisted causal evidence of intervention-to-offer, not reason code/time proximity; active decision wins when overlapping. History is bounded, actor/action/outcome truthful; automatic expiry is not manager action, acknowledgement is not correction. No invented relations or new storage by default.
6. No new workflow engine, risk motor, command, lifecycle status, table, migration, worker, reminders or incident producer. Production remains HOLD. A/B/C independently accepted with normal CI, relevant PostgreSQL and real AppShell evidence.

## Consequences / precise amendments

A: update DECISIONS.md and JOB-015 preparation clause for this queue-only exception, API contract and server tests. B: update SLA Jobs panel overflow clause and UI/feature links with code and tests. Preserve existing list ordering and OVR ownership. C: accept only evidence-backed history/tracking semantics and API with tests. The Randevu riski filter admits `WATCH`, `HIGH` and `CRITICAL` among eligible queue jobs. History defaults to seven organization-local calendar days and accepts at most 31. The owner must accept #553 and release 005/A before implementation. The [pinned #522 mapping](https://github.com/emrahozcelik/servora-med/blob/56b27c9b918daca97c438a6622296bb9290169f3/docs/backlog/2026-11-26-connected-workflows/09-current-main-disposition.md) keeps historical proposals with their owning decisions.
