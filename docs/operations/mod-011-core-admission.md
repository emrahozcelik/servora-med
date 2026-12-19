# MOD-011 · PM and V3 transition to Core

[Decision](../../DECISIONS.md#mod-011--retiring-pm-and-v3-operator-controls)
· [MOD-009 criteria](mod-009-core-admission.md#retirement-criteria)
· [PM](pm-runtime.md) · [V3](../backlog/2026-12-12-outcome-review-v3/runtime.md)

**CLOSED · 2026-12-14 · Production PASS.** [#691](https://github.com/emrahozcelik/servora-med/pull/691)
merged at `d3b8b29a` after [PR CI](https://github.com/emrahozcelik/servora-med/actions/runs/49156112643).
Its [main CI](https://github.com/emrahozcelik/servora-med/actions/runs/49161663842) passed.
The Core runtime shipped in `a8e849bbcb9c57dc48bbeb010d95dd0a6c68902b`
after #694, with [exact-main CI and packaging](https://github.com/emrahozcelik/servora-med/actions/runs/49228142787)
(10/10) and [successful Production Deploy](https://github.com/emrahozcelik/servora-med/actions/runs/49232783484)
on 14 December. JobCard no longer reads PM/V3 module rows at command time.
Operator mutations remain retired; the startup integrity checks remain active.

The [#689 bridge](https://github.com/emrahozcelik/servora-med/pull/689)
merged at `5a4b015b`. The [accepted production deployment](https://github.com/emrahozcelik/servora-med/actions/runs/49161014493)
used **`4d93c075dce68d4c7c6a4f49525751f67abd6f85`** after #690.
Both revisions have identical Git trees for `server`, `ops` and
`web/src/operator`. The deployed release passed health, browser smoke,
backup and observation with zero migrations. PM v1 and V3 v2 stayed on.
Verify the running release and previous-release pointer against this
accepted build at cutover. Hold if the running build has changed until
its compatibility is verified. Never fall back to the mutable pre-bridge
[reference](https://github.com/emrahozcelik/servora-med/tree/abe7e48705de9a029c28561197b5061a43dc17a9)
after Core activation.

## Bridge scope

The bridge is **upgrade only**. Before dispatch, confirm all four
registry rows, both audited JobCard decisions on, both V3 prerequisites
and no live PM/V3 intents. Keep the previous process stopped during
startup. Never point an automatic fallback at incomplete restore data.
A failed bridge deployment can return to mutable controls on the intact
reference installation. Recheck state and history before retrying.

After schema verification and before listen, the
[startup check](../../server/src/modules/installation-modules/core-bridge.ts)
locks the module rows in key order, checks PM/V3 audit chains and checks
unexpired intents after the locks are acquired. It writes nothing. If a
reservation remains, wait for completion or normal expiry before retrying.
The same checks apply after restart. A missing row, unknown key or damaged
chain requires controlled recovery. Do not run legacy takeover on that data.

The bridge accepts existing, audited fresh records. It cannot provision
an empty database. Keep closed installations on their supported writer
until reconciled. No host or schema change.

Only Overview and Messaging appear in the operator list. The API rejects
both JobCard keys with HTTP 404 for an authenticated, capable operator,
including stale versions and no-ops. The panel also filters old responses.

## Core runtime

The Core candidate retains the bridge startup check and operator API/UI
restrictions. The repository also refuses both mutations before locking
an optional module. Historical keys, versions, receipts and audit rows
remain readable. Only Overview and Messaging remain switchable.

JobCard evaluates eligibility at display, reservation and finalization
without consulting either historical decision. V3 uses assignment windows
and lateness alerts for both policy and the accepted-meeting reset guard.
Writer generation, deadlines, proof, job and review versions, action hashes
and replay still protect completion. The accepted build of the bridge is the rollback target
after retirement. Do not overlap writers or fall back to `abe7e487`.

## Transition decisions

PM means `PAST_MEETING_RECOVERY`. V3 means `JOB_OUTCOME_REVIEW`.
The table assumes intact history and both V3 prerequisites. It describes
admission to new work. Every action still requires an eligible actor and card.

| Input | Reference writer | Required before Core admission |
| --- | --- | --- |
| Proven new installation | First takeover reads both legacy settings, each defaults off | Initialize both as Core during trusted provisioning. No operator activation. |
| Off / off | Both closed | Stay on the reference path. Only an authorized decision for each path may open PM then V3. |
| On / off | PM only | Preserve PM. Require an explicit V3 decision before transition. |
| On / on | Both available | Verify history, prerequisites and outstanding work. Preserve both versions and every event. |
| Off / on | Neither admits new work | Block transition. Investigate the inconsistency. Reconcile V3 off first under authorization before considering either activation. Opening PM alone could expose V3. |
| Restored installation | Stored values survive opposite env defaults if rows exist | Keep isolated. Match the backup and apply the same four rows above. A closed decision stays closed. |
| Unknown key, missing or conflicting evidence | See gaps below | Stop before serving traffic. Recover a consistent pair from verified evidence. Never infer consent from absence. |

For a closed path, keep the installation on its supported pre-transition
release unless its owner authorizes reconciliation. Use the existing
authenticated module action with the current version and atomic audit.
Do not use direct SQL or change the environment. After BR7, honor the
operator reset and session revocation. Re-establish authorized access under
the recovery procedure before any reconciliation. Never start an old
writer on a post-transition database to regain the action.

## New installations

Only during trusted provisioning of a new, empty application schema, run
`npm run migrate:prod -- --fresh-install` from the built Core server.
Use the normal migration identity and supply the intended Overview and
Messaging defaults. Before starting the API verify both V3 prerequisites
in the intended configuration. The production and staging examples ship
both off. Do not copy those defaults blindly, change protected settings
during a routine release or use this procedure on a restored database.

[Provisioning](../../server/src/db/fresh-install.ts) holds the migration
lock, rejects existing relations (including an empty migration ledger),
and verifies that this invocation applied the entire ordered catalog.
One statement then creates both Core rows enabled at v1 with
`FRESH_INSTALL` and `MODULE_STATE_INITIALIZED`, plus the two optional
rows and matching takeover events from their existing defaults. Legacy
PM/V3 settings cannot change these decisions.

Ordinary migrations, upgrades, restarts and restores never initialize
missing records. If provisioning stops after creating any relations,
isolate the incomplete target and provision a verified new one. Preserve
existing data for investigation. Never clear a ledger or use this option
to repair a backup.

## Pre-bridge consumers and what survives

Paths below are relative to [server modules](../../server/src/modules/)
and [web](../../web/src/).

| Surface | Pre-bridge behavior and retirement requirement |
| --- | --- |
| Startup | `config.ts` and `index.ts` under [server/src](../../server/src/) feed `installation-modules/{registry,takeover,state}.ts` after schema verification and before listen. Keep key recognition and historical reads. Separate initialization from restart. Legacy env values must never repair data. |
| Operator | `operator/{routes,service,repository}.ts` lists registry entries and accepts `PUT /api/operator/modules/:key`. The session, origin, MODULE_MANAGEMENT, version, dependency and busy checks protect changes. Restrict the actionable list and mutation path to Overview and Messaging together with `operator/{operator-api.ts,OperatorModulesPage.tsx}`. Reject stale PM/V3 PUTs including no-ops without any state or audit change. |
| PM | `job-cards/{types,policy,service,repository,outcome-admission}.ts` checks staff eligibility at display, reservation and finalization. Keep START eligibility, assignee, offer, acceptance cycle, computed late start, related request and actual meeting time. Preserve the separate manager MEETING_HELD decision and its scope checks. Remove only the module condition. |
| V3 | `job-cards/{outcome-policy,outcome-meeting,outcome-service}.ts` binds work to tenant, performer, independent manager, assignment, revision, offer, window, proof and versions. Preserve delivery lines, physical evidence, existing sale linkage and mandatory approval. Keep the accepted-meeting reset check in `service.ts` aligned with `resetCheck` when management changes schedule or assignee. |
| Discovery | Both registry capabilities are null. Preserve `pastMeetingRecordAvailable`, `meetingHeldDecisionAvailable` and `pastMeetingResultPending`. The `x-job-outcome-review: 1` header in `job-cards/routes.ts` advertises reader support only. Keep history and queue routes available. Use fresh server actions for writes. |
| Clients | `jobs/{jobs-api,intervention-queue-api}.ts`, `JobDetail.tsx`, `jobs/{ManagerRecoveryDrawer,OutcomeReview,OutcomeQueue}.tsx` consume these facts. Preserve PM precedence over direct reporting, conflict refresh and old payload shapes. Test the pinned d5ae4c7 web client separately from cached operator clients. |
| Continuity | Preserve RETURN, WITHDRAW, EXPIRE_HOLD, results, approval, field verification, offboarding and historical reads. Retain `JOB_OUTCOME_REVIEW` as a processed-action identity, including in `people/offboarding.ts` and schema 083 guards. Removing an operator key from a list must never rename receipts. |

### V3 prerequisites

[Application wiring](../../server/src/app.ts) requires both
`JOB_ASSIGNMENT_WINDOW_ENABLED` and `LATENESS_ALERTS_ENABLED` for new
V3 admission and the accepted-meeting reset guard. Either missing closes
V3 even with both stored decisions on. PM has its own eligibility.

- Assignment windows drive offer ownership, expiry and START eligibility.
  Outcome proof uses the offer and assignment history. Keep the expiry
  worker and existing rules.
- Lateness enables the worker and reminders. Meeting eligibility computes
  lateness from times, acceptance and revision. An incident row by itself
  supplies no proof. Keep the readiness condition pending independent
  evidence for changing it.

Check each dependency independently on and off. Never force either flag
or bypass the reset guard to make an installation ready. Keep the other
startup controls and all host contracts unchanged.

## Compatibility sequence

The [deployment policy](production-deployment.md#migration-rollback-and-backup-policy)
allows automatic application rollback with zero migrations. The reference
writer can still change either key through the operator API. It is suitable
for this inventory and intact pre-transition data only. The earlier PM
bridge rejects changed PM versions and earlier V3 releases lack the PM key.
Require the accepted bridge as the previous release before Core dispatch.

1. **Before transition**, check the expected keys against the backup.
   Require one matching initialization per key, a contiguous chain of
   operator changes ordered by version, matching old and new values and
   the same final value, version, source and actor as the stored row. Check
   in one consistent snapshot. For the two Core keys, stop on gaps,
   duplicates or conflicts. Retain the [orphan check](mod-009-core-admission.md#rollback-and-restore)
   for every module. Never run takeover to fix incomplete evidence.
2. **Stage a bridge** on reconciled installations. Keep existing admission
   and finalizer semantics. Freeze both operator mutations and their panel
   actions together. Verify readiness again under lock before listen, after
   the previous writer stops. The bridge must also read the proposed fresh
   records. No new Core semantics or persisted decisions during this release.
   Rehearse failure back to the reference writer only while still in the
   pre-retirement window. Treat fallback as an aborted transition with
   mutable controls and repeat reconciliation. Block release if that
   fallback is unsafe for any data the bridge can produce.
3. **After bridge acceptance**, pin its exact verified release as the
   previous binary. Prove candidate → bridge → candidate with identical
   history, old clients and new receipts. Only then remove module reads
   from normal JobCard admission. Keep the integrity check at startup.
   Never target the reference writer after retirement. If no safe fallback
   exists, hold deployment and use forward repair under the release policy.

### Reservation boundary

The reference writer locks V3 then PM in key order for operator changes.
The bridge still uses shared locks on the relevant rows. Keep PM_REQUIRED, PM_BUSY,
OUTCOME_BUSY and version checks while switching is possible. For each
writer change, stop new reservations, finish existing work or let it expire
under the existing deadline, then verify again with the old process stopped.
Check pending `RECORD_PAST_MEETING`, `APPLY_OUTCOME` (including direct
report) and `REPORT_OUTCOME`. Never extend, delete or transfer an intent.

The bridge retains the V3 reservation module version check. Core drops it
only after the mutable writer has stopped and reservations have drained.
Exercise a paused finalizer, operator race, restart, expired
intent and stale request. Preserve writer generation, hash, card/review
versions, proof and deadline checks. Exact replay must return the original
receipt without another effect. Reusing the action ID with changed
input must fail. A point-in-time count of zero cannot replace this test.

### Interrupted writer during fallback

Check the three pending commands before dispatch. The startup guard checks
again before listen. Coordinate a quiet cutover through smoke and observation.
If the candidate accepted work before a failure, both releases refuse
startup while an unexpired reservation remains. The host helper's
[health retries](../../ops/scripts/deploy-production-host.sh#L367)
can end before the default 60-second intent lifetime. A rollback can
report `ROLLBACK_HEALTH_FAILED` even with the expected symlink in place.

Preserve the failed attempt. Confirm the active and intended release,
inspect outstanding work read-only and wait for natural expiry. Verify
service health and the actual running SHA again. If the attempt is
unresolved, follow [the recovery runbook](r4-forward-recovery.md).
Never assume automatic recovery, force completion or replay a changed
request with an existing action ID.

## Evidence and release acceptance

- The independent post-merge review found no high-severity regression
  for the existing bridge upgrade. It flagged the fallback timing above
  and the need to separate provisioning from ordinary upgrades.
- On isolated PG17, five synthetic BR7 custom dumps were restored after
  removing each disposable source database. Both versions accepted intact
  on/on data. PM-only, both off, V3-only and missing PM history blocked
  startup. State and module audit matched the source after each check.
  All five restored operator sessions were revoked. The additional cases
  were local acceptance checks. The hosted BR7 case covers on/on.
- A local rehearsal used compiled `4d93c075` and `d3b8b29a` processes.
  A simulated finalization error left a real pending PM reservation and
  no receipt. Both binaries refused startup before expiry. After natural
  expiry the bridge started and rejected the stale request. A new action
  succeeded on Core. The bridge and Core replayed the PM and V3 responses
  with unchanged receipts and audit. This exercised binary startup and
  API behavior without invoking host rollback automation.
- Ten synthetic delivery and meeting cases completed with manager approval
  over HTTP while a pinned `d5ae4c7` browser tab read the same jobs.
  The operator panel showed only Overview and Messaging when fed an old
  four-key response at 320, 390 and 1440 pixels.

- In an isolated PG17 schema on 2026-12-13, the compiled Core migration
  command provisioned both fresh Core records with matching events.
  The CLI rejected an incomplete schema with an empty ledger and refused
  to reseed after loss of both state and history. Ordinary migration left
  those records untouched.
- The local API rehearsal started the compiled #689 bridge, then Core on
  the same fresh data. Core rejected PM without a related change request.
  With a current request, staff recorded the meeting. A manager requested
  V3 review for a separate delivery and staff applied it with evidence.
  Replaying both staff requests on #689 and then Core returned identical
  responses and left all processed actions unchanged. Both releases
  rejected operator writes and preserved state and audit history. Core
  refused each missing prerequisite and damaged PM history before listen.
  This exercise used synthetic data and local builds.

- Read-only production observation on 2026-12-13 at the reference SHA
  found PM on v1 and V3 on v2 with matching takeover and change history,
  both prerequisite settings true, no orphaned module audit keys and zero
  unexpired pending intents for the three commands. Repeat before cutover.
- The [PG17 matrix](../../server/tests/pm-runtime-postgres.test.ts)
  exercises all four stored combinations, reruns takeover with opposite
  defaults, compares complete state and audit snapshots, and verifies that only on/on passes
  the startup check. Separate runtime tests check that PM and V3 make
  no module queries and that the repository rejects both operator writes.
- In a disposable PG17 schema, initialize both off for each case, then
  damage one key and rerun takeover with both defaults on. Repeat for the
  other key. The reference implementation rejected a missing row with
  surviving history. It accepted a row missing its audit and a row whose
  value disagreed with its event. Losing both row and history let takeover
  recreate the key as on. The [bridge regressions](../../server/tests/installation-modules-takeover.test.ts)
  now reject all these cases without writes.
- In an isolated PG17 schema, start the compiled reference with PM on,
  enable V3 using the operator API and compare full state and audit across
  bridge → reference → bridge. The local rehearsal preserved PM v1 and V3
  v2. Each missing prerequisite independently stopped the bridge. The
  reference could still change decisions after fallback. The bridge refused
  closed states and damaged history before listen. The [finalizer test](../../server/tests/outcome-review-postgres.test.ts)
  paused an actual write, verified refusal during its reservation and
  exercised expiry, rejection of the late writer, new-key retry and replay.
- Preserve the MOD-008 host guard, product boundary and
  [MOD-010 BR7 gate](mod-010-acceptance.md). Require successful exact-main
  CI and packaging followed by separate release authorization. Deploy via
  Production Deploy. Capture health, smoke, verified backup, observation
  and eligible PM/V3 actions for the actual Core release.
  No host edits, reseal, recovery changes or new activation tools.

### Production closeout · 2026-12-14

The accepted bridge `4d93c075` was replaced by Core release `a8e849bb`
through the normal Production Deploy workflow, with zero migrations.
The workflow completed activation, browser smoke, backup and observation.
The [R4 operation record](https://chatgpt.com/space/page_14bcdbda5044819195c31b11972636ab)
reports healthy service, unchanged PM v1/V3 v2 history, both prerequisites
available and no outstanding reservations. Read-only inspection found five
DIRECT_REPORT and two REQUEST V3 options on seven cards. No PM option appeared
on the five accepted meetings inspected; the positive PM case was verified
in isolation. No live job was mutated. The additional BR7 scenarios remain
isolated evidence, not a live restore or full host rollback rehearsal.

This closes the existing installation transition, not the obligation to
verify the supported rollback target and prerequisites of future releases.
The reservation/health timing limitation above remains documented.

### Reproduce the baseline

Use the [isolated environment](local-test-environment.md) and a checkout
containing the pinned historical client. Run from the repository root.
The PG17, mixed-client, BR7, web and operations checks below passed locally
on 2026-12-13. Production acceptance was completed on 2026-12-14; these
commands reproduce isolated baseline checks, not a live deployment or restore.

```sh
(cd server && npm run build && BR7_DB_ACCEPTANCE=1 OUTCOME_MIXED_VERSION=1 \
  npm test -- --run --config vitest.ci.config.ts tests/pm-runtime-postgres.test.ts \
  tests/outcome-review-postgres.test.ts tests/backup-restore-dr-postgres.test.ts \
  tests/installation-modules-takeover.test.ts)
(cd web && npm run build && npm test -- --run tests/operator-area.test.tsx \
  tests/app-shell.test.tsx tests/outcome-review.test.tsx tests/operator-api.test.ts)
node --test --test-isolation=none ops/tests/product-switch-boundary.test.mjs \
  ops/tests/host-readiness.test.mjs ops/tests/server-vitest-shards.test.mjs \
  ops/tests/recovery-doc-contract.test.mjs
```
