# MOD-010 · Release, compatibility and recovery evidence

Use the [normal release procedure](production-deployment.md#select-the-procedure)
for application changes on an accepted host. Keep its exact-main CI,
package, backup, migration, service, health and smoke gates. No PM/V3
activation tool or host reseal belongs in that path.

## What the checks prove

| Scenario | Expected result and evidence |
| --- | --- |
| Normal release | [Workflow tests](../../ops/tests/deploy-workflow-runner.test.mjs) check exact SHA, artifact and optional migration permission without an attempt input. [Deployment automation](../../server/tests/production-deploy-automation.test.ts) exercises phase ordering and failure paths with local fixtures. |
| Operator decision | [Operator tests](../../server/tests/operator-pilot-postgres.test.ts) force an audit write failure and verify transaction rollback. [Boundary tests](../../ops/tests/product-switch-boundary.test.mjs) check host references, identity changes and baseline sensitivity to legacy settings. |
| Restart and restore | [BR7 database acceptance](../../server/tests/backup-restore-dr-postgres.test.ts) compares all module rows and module audit events before backup, after restore and after startup takeover with the legacy defaults off. Both decisions survive. Restored operator access is revoked. |
| Actual host drift | [Linux preflight](../../ops/tests/host-readiness-linux.test.mjs) runs the installed helper in isolation. Drift stops both kinds of normal release before staging. [Contract tests](../../ops/tests/host-readiness.test.mjs) cover all nine files and the independent recovery gates. |
| Older binary | [MOD-009 rehearsal](mod-009-core-admission.md#isolated-compatibility-rehearsal) records the compatible PM runtime, rejected bridge and partial-restore failure. Repeat against the intended rollback target when keys, defaults or data semantics change. |
| In-flight work | [PM](../../server/tests/pm-runtime-postgres.test.ts) and [V3](../../server/tests/outcome-review-postgres.test.ts) exercise reservations, competing changes, replay, existing decisions and completion. |
| Calendar off | [Core occupancy tests](../../server/tests/core-staff-occupancy-postgres.test.ts) still reject overlapping staff jobs and distinguish optional manual events. |
| Recovery | [R4 recovery](../../ops/tests/forward-host-recovery.test.mjs) and [continuity tests](../../ops/tests/forward-continuity.test.mjs) validate recovery authority and evidence. BR7 exercises a separate new-target database restore. |

## Observed results

- On 2026-12-13 the PM runtime at `01c41cbe` completed
  [Production Deploy](https://github.com/emrahozcelik/servora-med/actions/runs/49097202755)
  including activation, smoke and backup. This run predates MOD-008.
- Later that day the [MOD-008 transition](mod-008-host-readiness.md#one-time-infrastructure-transition)
  from `0f20b0df` reached position 7 of 7. The read-only probe reported
  `RELEASED` and `fileContracts=PASS`. The profile, environment, helper,
  service process and running application release were unchanged.
- The MOD-010 Linux rehearsal ran in a disposable network-isolated root.
  With healthy files the helper reached argument validation after both
  guard reads. Changed files produced the named contract errors. No live
  release, migration or host rollback was performed in this rehearsal.
- The PostgreSQL 17 test restored a synthetic schema 083 dump after dropping
  its disposable source. The restricted target owner reached
  `READY_FOR_CUTOVER`. PM and V3 both retained version 2 and their operator
  history. The former session was revoked and the operator deactivated.

For a later production release, record its own main SHA, workflow run,
health, smoke and backup outcomes. Prior release evidence does not cover
the new artifact.

## Reproduce the database check

Use the [isolated test environment](local-test-environment.md) with
PostgreSQL 17 clients. The test creates and drops its own databases and
temporary loader role. Run from `server/` with no concurrent test suite
on that database.

```sh
npm run build
BR7_DB_ACCEPTANCE=1 npm test -- --run --config vitest.ci.config.ts tests/backup-restore-dr-postgres.test.ts
```

The [hosted server shards](../../.github/workflows/ci.yml) enable this test.
The [coverage verifier](../../ops/ci/server-vitest-shards.mjs) rejects a
missing suite or a skipped restore, including on a partial rerun. This
database-only check does not cover a marked platform cutover, real R2,
full file recovery or production credentials. Use the separate
[BR7 procedure](backup-recovery/br7-restore-cli.md) for those scopes.
