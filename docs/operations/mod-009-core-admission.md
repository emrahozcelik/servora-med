# MOD-009 · PM and V3 in the JobCard lifecycle

[Decision](../../DECISIONS.md#mod-009--lifetime-of-pm-and-v3-admission-controls)
· [PM operations](pm-runtime.md)
· [V3 operations](../backlog/2026-12-12-outcome-review-v3/runtime.md)

[MOD-011](mod-011-core-admission.md#core-runtime) supersedes the operator
switches and per-command module checks below. Preserve this matrix for
pre-bridge installations and recovery assessment.

## Pre-bridge behavior

Keep both controls during the transition. The installation operator can
restrict new work while existing jobs continue. No switch changes who can
act on a card or replaces evidence, submission or manager approval.

| Stored PM | Stored V3 | New work |
| --- | --- | --- |
| Off | Off | Neither retrospective entry nor outcome review |
| On | Off | Staff meeting record and manager held-meeting decision only, subject to JobCard rules |
| On | On | PM plus eligible V3 actions when assignment windows and lateness alerts are ready |
| Off | On | Inconsistent restore. Block new work on both paths. Compare the audit trail and reconcile with an authorized operator. |

PM shutdown waits for V3 to be off and refuses a live meeting reservation.
V3 changes refuse live report/apply reservations. Its version also protects
against an old finalizer after a close and reopen. Keep the shared lock
order and separate versions. Preserve exact receipt replay, review return
and withdrawal, held-slot resolution, result entry, approval and history.

## Retirement criteria

[MOD-011](mod-011-core-admission.md) tracks the application of these
criteria to the current writer, recovery cases and rollback target.

These criteria governed the transition from MOD-009, which retained both
operator actions and all stored decisions. The existing production
installation completed [MOD-011](mod-011-core-admission.md#production-closeout--2026-12-14)
on 2026-12-14. Keep the criteria for other supported pre-bridge installations
and recovery assessment; they do not authorize reopening retired controls.

1. Establish the Core defaults for new installations and the transition
   for restored ones. Inventory both decisions and the effective V3
   prerequisites. Respect each closed path until an authorized, audited
   decision reconciles it. Do not enable either path on restart.
2. Exercise each supported state against the previous writer and candidate
   in isolation. Resolve or expire outstanding reservations under existing
   rules. Exercise stale requests, receipt replay and downstream completion.
   Keep the controls while a supported rollback could reopen writes or
   interpret a decision differently.
3. Once compatible, retire operator mutations in the backend and their
   panel actions together. Prove that old clients cannot change a retired
   decision and that JobCard still enforces its own prerequisites. Retain
   registry recognition, version history and audit through rollback and
   restore. Never delete rows or alias the two keys.

## Rollback and restore

Use the [normal release policy](production-deployment.md#migration-rollback-and-backup-policy).
MOD-009 adds no key, migration, host change or new audit format. On a
suspect restore, keep writers offline and check for orphaned module
history **before** starting any release. Run this read-only query in
the isolated application database.

```sql
SELECT DISTINCT a.module_key
FROM operator_audit_events AS a
WHERE a.module_key IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM installation_module_state AS s
    WHERE s.module_key = a.module_key
  )
ORDER BY a.module_key;
```

Any result requires controlled recovery. Keep the installation out of
deployment, including automatic fallback to an older binary. Restore a
consistent state and audit pair from verified evidence. Never repair by
changing env or synthesizing a row. An empty result cannot prove overall
integrity or detect loss of both state and all history. Compare the
expected keys, versions, values and audit with the backup before reopening.
Unknown state keys still stop startup.

## Isolated compatibility rehearsal

Use PostgreSQL 17 at schema 083 with synthetic data, one API process at a
time. Build each revision with its own server and ops sources. Keep initial
PM on, V3 off and both prerequisites on. Compare all state and audit rows
across restarts, check health and use an authenticated operator session.

1. Start the PM runtime (`01c41cbe`). Enable V3. Start the candidate with
   PM at version 1 and V3 at version 2. Verify that PM shutdown is refused.
2. Close V3 then PM. Expect V3 version 3 and PM version 2. The PM bridge
   (`122d58e4`) must refuse startup without writes. The PM runtime must
   retain both closed decisions and refuse V3 activation until PM opens.
3. Reopen PM then V3 on the PM runtime. Restart the candidate and verify
   PM version 3, V3 version 4 and five operator changes in total.
4. Run `tests/pm-runtime-postgres.test.ts` and
   `tests/outcome-review-postgres.test.ts` via the
   [server test entrypoint](local-test-environment.md). The partial restore
   fixtures leave only a change event for the affected key. The candidate
   must reject startup without reseeding it. Keep this destructive fixture
   confined to disposable test schemas.

### Local result · 2026-12-13

The compiled API processes passed the sequence above on PostgreSQL 17.
The bridge also refused PM version 3 with its original boolean restored.
The candidate preserved all five changes and stopped before listening
on the damaged PM fixture. The query returned only the missing PM key.
On a disposable negative control, `01c41cbe` recreated PM at version 1
from env on that same damaged input. Use it only with intact records
within the tested compatibility scope. This exercise used synthetic data
and did not perform a production rollback or disaster recovery.
