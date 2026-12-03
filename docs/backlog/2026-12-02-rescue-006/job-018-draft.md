# JOB-018 — Intervention operations report (proposed decision)

Date: 2026-12-02. Status: proposed with the RESCUE-006/0 contract; it enters
DECISIONS.md with the 006/A implementation PR, after the owner releases 006/A.
Verify the number is still free at implementation start. Contract:
[Intervention operations report](../../features/intervention-operations-report.md).

## Context

JOB-017 stores C2 recovery evidence in the `recovery` object of
`JOB_ASSIGNMENT_OFFER_OPENED` and says a wider relationship query, for example
RESCUE-006, needs its own decision. The Intervention Center (JOB-016), C1
history and C3 tracking read no data class today, so demo jobs appear with
business jobs.

## Proposed decision

1. A core, read-only ADMIN/MANAGER report aggregates C1 episodes, verified C2
   evidence, verified JOB-012 associations, change-request resolutions and the
   live JOB-016/C3 reads into the metrics of the contract. It is
   organization-level process measurement: no staff score, ranking or blame.
2. The report reuses the JOB-017 SQL validator for C2 evidence. It adds no
   second validator, no new relationship store, no migration and no worker.
   `CONTEXT` alone and any unverified relation stay Unknown.
3. The JOB-016 queue, C1 history, C3 tracking and this report accept one shared
   data scope (`ALL` default, `BUSINESS`, `DEMO`). The default keeps current
   behavior. The scope grants no access. Other reports keep their scope.
4. Continuity counts only actions current evidence proves. Kept appointment
   time, hours saved and avoided appointment loss are deferred until a
   revision-linked evidence decision exists.
5. Invalidated jobs are marked in historical volume and excluded from ratios
   and durations. V1 has no historical priority filter.
6. The canonical report belongs to Reports and is linked from the
   Intervention Center.

## Consequences

- 006/A amends the JOB-016 and C1/C3 read contracts with the scope parameter
  and its tests, and records this decision.
- REPORT-002, OVR-6/7, JOB-015 risk and existing list ordering are unchanged.
- Production remains HOLD until a separate release decision.
