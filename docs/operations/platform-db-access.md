# Platform database access through the 090 catalog

The platform access policy separates the runtime login, the migration login and the
non-login schema owner. It is preparation for ENG-A2.1. The platform access
implementation binds the reviewed 078–090 catalogs (platform access itself adds
no separate numbered migration).
Sale delivery uses the existing 079 index and DEMO-RETIRE uses the existing 080 migration.
PEOPLE-001 uses the existing 081 avatar migration.
PM past-meeting recovery uses the existing 082 migration.
Outcome review uses 083–086. ENG-A2.1 history storage (ENG-1) uses 087.
Deploy, role activation, the V5b profile and the ENG history writer still
require separate authorization.

## ENG-B.1 visit ledger

V13 binds `090_eng_visit_ledger` to `servora-platform-db-access-v13`.
Migration 090 requires the 089 prefix. It creates five tables, two invoker
views, six invoker routines and seven triggers. It extends the submission
snapshot and resolution checks without assigning cycles to historical rows.
An installation with pending ENG-B.1 objects must stop before migration.
Never mark a pending installation as applied by editing the ledger.

The V5a runtime can read the five tables and two views and execute
`valid_visit_cancellation(uuid,uuid,uuid,uuid)`. Trigger functions have
no direct runtime grant. The runtime cannot write to the new relations.
The existing meeting detail column restrictions still apply. During restore,
check the complete source or restored PG17 inventory and validate visit chains
and preference evidence after COPY. Keep runtime access fenced.

### V5b profile 3 on V13

V13 accepts only profile 3 for V5b. The definition must contain the exact
active and fenced PG17 digests in `server/src/db/eng-acl-digest.ts`. Bind
the marker `servora-platform-db-access-v13` with one trailing LF and
`platform-db-access-profile.json` to the same immutable release manifest
as all 90 migrations. The default build strips both files. Neither a
migration nor a profile enables the ENG product writer.

An active V5b runtime retains the V12 meeting grants. In addition to the
ledger reads above, it can insert into the five ledger tables, update only
`current_id`, `version`, `state` and `end_activity_id` on `visit_cycles`,
and delete only from `submission_schema_retries` among the new tables.
The two views remain read-only. A fenced restore gets no runtime grants.

For an isolated transition from an active V12/profile 2 installation,
verify the backup, database identity and exact 089 ledger before the handoff.

1. The staged coordinator stops writers, checks the old release and records
   a pending profile 3 with the 089 prefix digest. Ordinary deployment stops
   at `PENDING_WRITTEN` with `V5B_V13_ADMIN_HANDOFF_REQUIRED`. Keep the same
   invocation, physical target and stopped units throughout the handoff.
2. A separate administrator calls `transferEngGuardOwnership` with
   `prepare` and the old profile. The isolated migration account applies
   090 with the pending invocation. The administrator then calls
   `upgrade-v3` with explicit `profileVersion: 3` and the full 090 catalog.
   This checks the 089 grants and the ungranted ledger before installing
   the narrow grants, returning routine ownership and verifying the digest
   in one transaction. Ordinary `finish` cannot add these permissions.
3. Resume the same invocation. Verification requires the full live ledger,
   the target identity and the effective active ACL. After advancement use
   forward recovery only. A pending record can reference 089 or 090. An
   active record must reference 090. A same-catalog rebind needs no upgrade.

Restore prior archives with their matching release. The PG17 suite exercises
profiles 1–3 after restore and ownership reassignment, plus populated V13
archives with both V5a and V5b. Host installation and production activation
remain separate approval steps.

## JOB-019 callback evidence

V12 binds 089 (`089_callback_source_evidence`). It replaces the pinned
`outcome_commit_guard` for new approvals and restore verification. The table,
column, index and grant inventories match V11. V5b retains profile v2.
The marker, catalog, ledger and function digest must match the same head.
Restore 087 and 088 archives against their original releases before upgrading.

From 087, include the 088 isolation and grant transition below. From 088,
apply 089 with the existing profile. Keep runtime isolated until verification
of the target catalog and approved host helpers. Plan a maintenance window
and a verified backup. After 089, use forward recovery. An older verifier
cannot validate new evidence. Release the callback form together with the API.

### JOB-019 R4 recovery check

R4 uses the existing 089 JSON evidence and the two completed approval records.
The catalog, role grants and archive format are unchanged. Keep the R4 writer
and restore verifier together. Before enabling the writer, check an authorized
isolated copy for source declarations from earlier 089 writers.

```sql
SELECT count(*) AS unbound_callback_sources
FROM public.job_field_verifications
WHERE evidence ? 'callbackSource' AND NOT (evidence ? 'callbackBaseHash');
```

A nonzero count means the R4 verifier cannot certify all approvals. Keep
cutover on hold, preserve the original archive and matching release, and
escalate for independent reconciliation. Do not fill missing values from
the same archive or remove declarations. A zero count is only a precheck.
Run the bound restore validation to compare the saved source with the
approval intent and receipt. A mismatch stops recovery with
`RESTORE_INTEGRITY_FAILED`. Keep contact information and source text out
of support logs. Source-free historical approvals need no backfill.

## ENG-A2.2-A declaration protection

V10/087 pairs with V5b profile v1. V11/088 pairs with profile v2.
The archive format stays at 2 for both active profiles. Restore against
the exact source contract, verify the fenced ACL digest and identity, and
treat a subsequent upgrade as a separate operation. A marked release without
a profile remains V5a. The default artifact remains unmarked.

On V11 through V13, active V5a permits SELECT on meeting details, INSERT of the two
keys and UPDATE of the seven legacy columns only. Runtime cannot DELETE
details or write the 18 typed columns or either slot. A fenced restore
grants no runtime writes. The verifier checks table and column privileges
separately, including grants that would bypass the column restrictions.

When upgrading V10 V5a, isolate runtime connections before migration and
keep them isolated through access configuration. Migration 088 installs
the guards. It does not replace the existing table grants. Run
`configurePlatformAccess` for the V11 catalog before resuming runtime.
V11 admission rejects the old table grants. Verify with the runtime login
before reopening access.

Migration 088 installs invoker triggers on the detail and its parent.
The composite foreign key binds the declaration to the card's organization,
ID, customer and type even when a concurrent transaction cannot see the first
detail row. The database fixes `required_card_type` to `SALES_MEETING` using
a non-null default and a CHECK. Neither runtime profile can write it.
MATCH SIMPLE leaves legacy rows with a null declaration customer unaffected.
V11 through V13 startup and restore check the fixed type, unique key, validated foreign
key and enabled internal triggers. Allow for the unique index build and foreign
key validation during the maintenance window. Recreate disposable databases
that ran a previous draft of 088 before repeating acceptance tests.

A typed declaration cannot revert to legacy, change its recorded actor or
context, or move to another customer. V2 adds only the 18 typed UPDATE
columns to the seven legacy columns after guard verification. Runtime INSERT
still takes only the two keys. DELETE and both slot updates remain forbidden.

For an isolated active v1 upgrade, stop writers and verify the old profile
before privileged guard transfer (`prepare`). Apply 088 under the migration
identity. The administrator calls `transferEngGuardOwnership` with
`upgrade-v2` to validate the new guards and old grants, transfer ownership,
grant the additional columns and verify the active digest in one transaction.
Rebind does not perform administrator work. Keep the target pending until
verification succeeds. After ledger advancement recover forward only.
No writer or deployment is enabled by this change.

## ENG-3a isolated V5b verification

The read-only CLI action `verify-v5b-roles` checks the maintenance database
identity and the approved scope `database:owner:migrator:runtime:guard`.
Supply the fourth role as `DB_GUARD_ROLE`. It must be distinct, NOLOGIN,
NOINHERIT, with no memberships in either direction. This check creates no roles.

The isolated 087 fixture passes an explicit V5b profile to configuration and
verification. A superuser transfers only the two ENG trigger routines inside
the configuration transaction. The outcome routines remain with the schema
owner. Runtime can insert the meeting detail keys and update seven legacy
columns. Only the guard can update the two slots. The restore fence retains
the guard grants and removes runtime and migrator connections. The default
path remains V5a. The default build ships without a marker or writer.

### Ownership during a guard migration

A change of guard ownership or a controlled profile upgrade uses the
`transferEngGuardOwnership` database helper. The host coordinator must first
stop writers and record a matching pending operation. This helper does not
read or activate a host record. It has no deploy or runtime entry point.

1. With the current ordered ledger and physical database identity, the admin
   calls `prepare`. The helper verifies the active V5b grants, transfers the
   two ENG routines to the schema owner and checks the intermediate state.
2. The isolated migration login runs the reviewed migration as schema owner.
   Normal active verification must fail while the schema owner holds the routines.
3. With the target ledger, the admin calls `finish`. It checks the intermediate
   state, revokes public and runtime execution, restores guard ownership and
   verifies the active grants before commit. Each phase holds the migration
   advisory lock in its own transaction. A failed phase rolls back only that
   phase. Keep writers stopped and the operation pending until rebind succeeds.

The isolated test exercises owner-only DDL on the existing 087 functions.
No new migration is installed. The 087 write guards protect linked activity
and terminal intent and receipt evidence. Their predicates exclude pending
intents and processing receipts. ENG-A2.2 must prevent committing a history
link to either unfinished state.

## ENG-3b effective ACL verification

The explicit V5b verifier compares the PostgreSQL 17 catalog with the selected profile’s
two fixed SHA-256 values in `server/src/db/eng-acl-digest.ts`. The active and
restore-fenced profiles share the same guard grants. Only the active profile
permits runtime and migration connections. The schema-owner handoff between
migration phases is temporary and cannot pass normal active verification.

The digest uses sorted, newline-separated JSON tuples of object identity,
owner, grantor, grantee, privilege and grant option. Database and role names
map to stable slots. Only extension members proven by `pg_depend` qualify
for the pgcrypto owner slot. Global default ACLs and column ACLs participate.
Unexpected grants, empty non-NULL column ACLs and digest drift stop verification.

PG14b compares a migrated catalog with a real no-owner/no-ACL dump restored
under a separate loader and reassigned to the schema owner in both modes.
Review any changed digest against the grant policy in both fixtures before
updating the reference. Never derive the expected digest from a live target.
This check alone does not enable a release profile, host activation or writer.

## Accounts and release contract

| Identity | Ownership and access |
| --- | --- |
| Runtime login | Existing API CRUD and sequence usage, read-only migration ledger, no schema or database ownership. No membership path to a privileged role. |
| Migration login | Separate database credential. Direct owner role membership with SET true, INHERIT false and ADMIN false. The runner checks the expected database, login and effective owner on the same backend that holds the advisory lock and executes the ledger and migrations. |
| Schema owner | NOLOGIN. Owns the database, public schema, application relations and pgcrypto extension. V1 has no automatic runtime grants on future tables. |
| Restore loader | Creates a new, fenced target and loads the archive using BR7. Owns the temporary target until its ACL is installed. |
| Platform access administrator | Separately authorized account that verifies pre-provisioned roles, installs the explicit ACL, or seals a new BR7 target. |

The default preparation build removes stale `platform-db-access.version` and
`platform-db-access-profile.json` files from `server/dist/db`.
Normal deploy and zero-delta hotfix keep
the legacy database login and existing helper. R4 uses the same legacy role
contract with the appropriate installed database guard.

BR7 checks a marked release against the selected installed release content
manifest. An unmarked release retains its legacy restore path at its own exact
ledger. V1 binds 078. V2 binds 079 and the SALE-003.1C partial index.
V3 binds 080, preserves that index, and omits both retired demo tables, the
two demo columns on each of the six affected tables and the retired indexes.
V4 binds 081. It preserves the 080 inventory and adds `user_avatars`. The
NOLOGIN schema owner owns the table. The active runtime receives only SELECT,
INSERT, UPDATE and DELETE. The migrator uses its existing SET-only membership
for ownership operations. Avatar audit writes use the existing access to
`audit_events`. Sealing a V4 restore withholds CONNECT and avatar table access
from both logins until separate cutover.
V5 binds 082 (`082_past_meeting_recovery`). It preserves the V4/081 application
table inventory (no new tables) and keeps the 079 index and 080 retired-demo
invariants while adding only nullable columns and widened CHECK constraints on
`job_cards`, `job_card_change_requests`, `job_card_activity_logs` and
`job_card_lifecycle_intents`.
V6 binds 083 (`083_outcome_review`). It adds the `servora_guard` schema with the
reviewed `outcome_write_guard` and `outcome_commit_guard` routines, their
trigger inventory and the outcome history tables.
V7 binds 084 (`084_outcome_review_continuity`). It adds no table, column or
index: it widens two CHECK vocabularies (`in_app_notifications.kind` and
`job_outcome_events.action`) and replaces the reviewed `outcome_commit_guard`
with the same body plus the explicit negative-answer pairing. The pinned
`sha256` of both guard sources is recorded per head in
`server/src/db/outcome-access.ts`; V6 keeps the 083 pair and V7 the 084 pair.
V8 binds 085 (`085_outcome_withdrawal_review`). It accepts a pending WITHDRAW
only after the same performer's negative answer in the same review. Tables,
grants and the write guard are unchanged. Runtime and restore select the
pinned commit guard by exact head. Later migrations must check the catalog
and marker sequence again before allocating a number.
V9 binds 086 (`086_outcome_followup_withdrawal`). The commit guard checks
the same review and actor even after a delivery follow-up. New withdrawals
cannot close a negative review. Historical closures, grants, ACLs and the
write guard remain unchanged. Runtime and restore pin the V9 body separately.
V10 binds 087 (`087_eng_meeting_history`). It adds the two ENG history tables
(`job_card_meeting_submissions`, `job_card_meeting_submission_resolutions`),
nullable declaration and open-slot columns on `job_card_meeting_details`, three
evidence columns on `job_card_activity_logs`, and two `SECURITY DEFINER` trigger
routines (`eng_history_write`, `eng_history_commit`) with a fixed
`search_path` in the existing `servora_guard` schema, bound by nine triggers.
The V3 routines and triggers are unchanged. `server/src/db/eng-access.ts`
pins both routine sources, the exact trigger definitions and a normalized
digest of the ENG column definitions, constraints and indexes (one migrated and
one `pg_restore` deparse). The digest does not depend on the caller's
`search_path`.
In split-role mode the runtime receives only SELECT and INSERT on the two
history tables. Column ACLs and the guard role belong to the separate V5b
profile. A bound restore reapplies the PUBLIC revokes, verifies the ENG
routines, triggers and digest, and cross-checks every open submission slot
before READY. ENG-2b then re-reads the history semantics that the 087
triggers enforce only at write time, because pg_restore loads rows before the
triggers exist: submit and resolution evidence with their 049 operation
identity (intent, receipt, actor, command, key, version), markers without rows,
the proposal-change chain set, A/B/C, the frozen confirmation input and digest,
the waiting current cycle, sale participant intents and the causal version
order. A violation fails the
restore with `RESTORE_INTEGRITY_FAILED` and only its category
(`restored meeting history is inconsistent: <CATEGORY>`); no row content is
logged. The rules are in the
[ENG-2 plan §5](../backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md#5-eng-2b-sözleşmesi).
The history writer stays closed.
On V10 V5a, the runtime keeps its existing UPDATE grant on
`job_card_meeting_details`, so it can still write the open-slot columns
directly. The deferred commit guard only checks that the slot pair is
symmetric. V10 is therefore not the closed slot boundary; do not enable the
ENG writer before V5b. A split-role V10 database is not a legacy rollback
target: `verify-legacy-rollback` requires full DML on every application table,
including the two history tables, and rejects it.
The existing 080 zero-demo precondition, historical audit rows and forward-only
compatibility rules apply. A mismatched head or unknown marker fails closed.
Each marked contract verifies runtime and role membership, object
ownership, effective grants, the approved pgcrypto routines, and the absence
of unexpected schemas, routines, triggers and column grants. The only role
membership edge touching the three platform roles is the migrator's direct
SET membership in the owner role, with INHERIT and ADMIN disabled. Any other
incoming or outgoing edge is rejected. This also cuts off transitive paths.
Trusted administrative or superuser capabilities are outside that contract.
The 078 and 079 unique delivery index checks include the exact key order and
predicate. Later history tables or guard functions require a reviewed policy
revision. Each later schema change requires a reviewed policy delta and
acceptance against the exact release.

**Adding a numbered migration.** The same PR adds the next explicit contract
to `server/src/db/platform-access.ts`: a new marker, its head and the reviewed
relation, column and index delta. It also extends the platform acceptance
suite for the new head. `server/tests/platform-access-catalog.test.ts` fails
fast in the ordinary server test run when the catalog head has no reviewed
contract, before the separate PostgreSQL platform job runs.

## Provisioning and verification

Use these commands in an independent PostgreSQL 17 instance for rehearsal.
PostgreSQL roles are shared by all databases in one cluster. Use unique,
synthetic credentials and a different cluster from any production database.

The operator CLI is `node server/dist/db/platform-access-cli.js <action>`.
Set `DB_SCHEMA_OWNER_ROLE`, `DB_MIGRATION_ROLE`, and `DB_RUNTIME_ROLE` to the
three intended distinct roles. Set `PLATFORM_DB_NAME` to the exact target
database for actions that use a database. Use `PLATFORM_DB_ADMIN_URL` as the
operator-only connection for role verification, inspection and configuration.
Use a separately authorized database administration channel to create the two
logins, NOLOGIN owner and exact SET-only migrator membership. All three roles
must be created with `NOINHERIT`. PostgreSQL's `CREATE ROLE` default is
`INHERIT`, and the verifier rejects it with
`PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID`. An existing role keeps its
attribute until `ALTER ROLE ... NOINHERIT` runs. None of the three may have
`SUPERUSER`, `CREATEDB`, `CREATEROLE`, `REPLICATION` or `BYPASSRLS`. Only the
owner is `NOLOGIN`:

```sql
CREATE ROLE servora_owner NOLOGIN NOINHERIT;
CREATE ROLE servora_migrator LOGIN NOINHERIT;
CREATE ROLE servora_runtime LOGIN NOINHERIT;
GRANT servora_owner TO servora_migrator WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
```

Replace the names with the approved role names. Set each login's
password through PostgreSQL 17 `psql`'s interactive `\password` with SCRAM
selected in the same session. It encrypts on the client before sending the
change. Keep credentials and verifiers out of command arguments and exported
logs. The platform CLI rejects the old login-password variables. Independently confirm
the maintenance identity via `inspect-cluster` and a target identity via
`inspect`. Supply the approved `system_identifier:database_oid` as
`PLATFORM_EXPECTED_DB_IDENTITY` for each mutating action. Provision and
bootstrap expect the maintenance database identity. Configure expects the
actual target database identity. In the protected operator input, specify
`PLATFORM_APPROVED_ROLE_SCOPE` as `database:owner:migrator:runtime` for each
of those actions. A refused identity or scope is an operator stop.

- **Clean bootstrap.** Run `bootstrap` after independent role provisioning.
  It verifies the roles and creates a DB owned by the schema owner.
  Only the migrator is granted application database access at
  this stage. Run `migrate.js` with the separate migration env and
  `SERVORA_CONTROLLED_MIGRATION=1` and `MIGRATION_EXPECTED_IDENTITY` from the
  target's operator `inspect` output. Then run `configure` with
  `PLATFORM_PREVIOUS_OWNER` equal to the new owner. The runtime gains access
  only when the final ACL transaction commits.
- **Existing database transition.** Run `provision` to verify the pre-existing role
  contract without changing roles or creating a database. Capture the target's `inspect` output, exact
  ledger and verified backup. Stop writes under the established deployment
  fencing before `configure`, with `PLATFORM_PREVIOUS_OWNER` set to the
  observed legacy owner. `configure` binds the contract to the target's exact
  ledger head. When that head equals the release catalog head, leave
  `PLATFORM_EXPECTED_CONTRACT` unset. When the target is behind the release
  catalog, set it to the marker of the target head: `servora-platform-db-access-v1`
  for 078, `-v2` for 079, `-v3` for 080, `-v4` for 081 or `-v5` for 082. The separate
  controlled migration then applies the remaining versions with the normal
  explicit migration gate. A head without a reviewed contract is refused with
  `PLATFORM_ACCESS_CATALOG_UNSUPPORTED`. The tool rejects unrelated objects in the ownership
  transfer scope, including another database or tablespace owned by that
  role, and verifies the new ACL before committing. It does not change the
  privileges of roles in other databases or automatically rewrite membership
  drift.
- **Evidence.** `inspect` is catalog-only and prints object ownership, ACL,
  default ACL, trigger status and membership edges. `verify` takes the
  actual runtime `DATABASE_URL` and checks runtime identity, relation owners,
  effective rights and forbidden owner/DDL paths. Neither prints credentials.
  Keep both initial and resulting ACL inventories with the exact release and
  ledger evidence.

## ENG-3b host record and process admission

The host coordinator must serialize transitions under its host lock. Only root
may call `writeHostRecord`. Provision `/var/lib/servora-med-platform` as
root-owned 0755 with an `evidence` subdirectory on the same filesystem (0700).
The writer checks the root-only artifact and content manifests, including the
exact V10, V11, V12 or V13 marker and both reviewed ACL digests in the profile definition.
Keep the two release files readable by both isolated accounts (0644).
The coordinator supplies the protected database and role scope and ledger.
No runtime process reads the 0600 manifests or writes a host record.

The only live file is `profile.json` (root:root 0644). Its fixed fields are
`profileName`, `profileVersion`, `releaseSha`, `artifactSha256`,
`databaseIdentity` (system identifier and database OID separated by a colon),
`ledgerHead`, `ledgerDigest`, `hostProfileDigest`, `activeAclDigest`, `status`,
`invocationId` (UUID), `createdAt` and `updatedAt` (UTC with milliseconds).
Digest inputs are UTF-8 and outputs are lowercase SHA-256 hex. Hash the compact
JSON array of ordered migration versions and the protected role scope
`database:owner:migrator:runtime:guard` respectively, without a trailing newline.
Never pass credentials. Each replacement archives the previous inode, syncs
the evidence directory, syncs a temporary file, renames it and syncs its parent.

| Installed release | API, enabled worker and schema check | Migration |
| --- | --- | --- |
| Unmarked, no profile, no record | Legacy checks and format 1 | Legacy URL or complete controlled identity |
| V10, V11, V12 or V13 only, no record | Verify V5a roles and ledger, format 1 | Isolated controlled migration |
| V10 with v1, V11/V12 with v2 or V13 with v3 | Matching active record, physical DB, ledger, role scope and effective ACL. An enabled worker produces a format 2 archive bound to that release | Isolated controlled migration with matching pending record and invocation |

Other combinations fail closed. A disabled worker claims no work. Marked
migration runs as `servora-med-migrate` with no runtime URL, with
`SERVORA_CONTROLLED_MIGRATION=1`, `MIGRATION_DATABASE_URL`,
`MIGRATION_EXPECTED_DATABASE`, `MIGRATION_EXPECTED_LOGIN`, `MIGRATION_OWNER_ROLE`
and `MIGRATION_EXPECTED_IDENTITY`. V5b alone requires
`MIGRATION_EXPECTED_INVOCATION_ID` and binds `SERVORA_RELEASE_SHA` to both
the host record and the installed directory under `/opt/servora-med/releases`.
The runner rechecks admission after acquiring the advisory lock. Controlled
history must be an ordered prefix. Platform activation alone leaves the application writer disabled.
For V5b backups, BR7 restores only to the same verified release and keeps
the target fenced. The pending record is restore evidence, not host activation.
See the [BR7 restore contract](backup-recovery/br7-restore-cli.md#verified-release-catalog-r1r3).

The disposable PG14b installation test first verifies that the existing
`root:servora-med` release permissions block the migration account. It then
uses a separate read-only `servora-release` group for the installed tree.
Each account can read only its own credential file. The built migration CLI
runs as `servora-med-migrate` on a fresh V5a database. Separate disposable
containers exercise 087 to 089 and 089 to 090 with the corresponding
pending V5b records. The runtime account
checks the pending rebind and the subsequent active profile. This fixture does not
change the production helper. Before activation, host provisioning must
provide equivalent read access while keeping the two credential groups separate.

## Separate activation design

A future activation release requires independent approval. The immutable marker
and manifest must bind the artifact digest, the protected host profile, physical
cluster identity plus database OID, exact ledger and reviewed effective ACL.
A durable state outside API control must record activation as pending or active,
including the invocation and release identity. Missing or incompatible evidence
keeps ingress and database access fenced. Automated rollback stays disabled
for an ambiguous or incompatible transition. Only an authorized resume bound to
the same physical target and invocation can advance pending activation.

Host admission must reject old binaries and remove obsolete login access at the
database. Test both controls against old and unmarked release identities and
interrupted activation. Removing a marker or changing a launch flag must not
clear pending or active state. Only the reviewed V10, V11, V12 and V13 combinations above pass startup admission. Marked BR7 READY retains its runtime
and migrator fence pending separately authorized cutover.

The proposed marked release uses a root-owned `0640` migration env file readable by
the separate, non-root `servora-med-migrate` OS user and inaccessible to the
`servora-med` API OS user. See the [migration env example](../../ops/examples/servora-med-migration.env.example).
The host helper runs migration with a cleared environment and obtains the
cluster/database identity independently from the verified runtime connection. The runtime env
holds `PLATFORM_DB_NAME` and the three nonsecret role names for verification.
It does not hold the migration credential. The existing pre-deploy backup,
exact/prefix ledger and explicit migration authorization gates remain in the
normal and R4 paths. The activation design requires an approved host gate before
schema check and controlled migration and a platform ACL check before serving.
Before a previous release can restart, the helper checks the
old pointer, release catalog, and actual runtime login. An unmarked previous
release also needs a preapproved `PLATFORM_LEGACY_RUNTIME_ROLE` and its
observed legacy database ownership and DML rights. If it uses a changed ACL
or if identity is uncertain, keep the service fenced. The existing B1-02
and OPS-DEPLOY-002 host tool bytes and attestations stay pinned to their historical versions. Generate the new reviewed host candidates
in a separate output directory for isolated tests:

```sh
node ops/recovery-tools/stage-platform-db-access-host.mjs /path/to/new-staging-directory
(cd /path/to/new-staging-directory && sha256sum -c platform-host.sha256)
```

The staging tool checks the exact inputs and output hashes of the helper,
R4 controller and bootstrap fence. The candidate retains the V1/V2 checks
and recognizes V10, V11, V12 and V13. The staged fence treats `v5b-rebind-resume` and
`v5b-rebind-rollback` as normal operations and rejects attempt IDs for them.
This admission check alone cannot authorize a transition.

### ENG application runtime

ENG is Core. During rollout the existing installation operator can pause
new ENG writes across one installation (MOD-006/007). This temporary
control has no customer module, legacy environment takeover, host action
or separate R4 step. Retire it only through a reviewed change preserving
the audit and reader. The API rejects `ENG_RUNTIME_MODE` overrides.

The [runtime composition](../../server/src/eng-runtime.ts) requires normal
startup verification. Only an active V5b V13/090 profile 3 binds ledger
and snapshot-v1 readers and the operator control. The unmarked preparation
package has neither. All API processes must be upgraded and pre-rollout
binaries drained before first activation. Older binaries lack the lock.

- No rollout state or audit means paused before first use. Startup rejects
  incomplete rollout history and an unmarked server rejects a rollout row.
  Never remove state to reverse a change.
- With the existing operator session and MODULE_MANAGEMENT, read
  `GET /api/operator/eng-rollout`. After separate product authorization,
  send `PUT` to that path with the exact Origin and JSON fields `enabled`
  (boolean) and `expectedVersion` (integer from GET). Read both instances
  again. Stale requests return 409. A no-op preserves the version.
- Each change atomically records the next version of `ENG_WRITER_ROLLOUT`
  and its operator audit event. A transaction taking the exclusive advisory
  lock waits for admitted mutations. Writers recheck the request version
  under a shared lock. A changed version requires refreshing the request.
- Set `enabled` to false to pause. Preserve the readers, existing typed
  decisions, required successors and authorized receipts. Classic unmarked
  submissions and paired sales continue. New training, demo and manual
  follow-ups carry no new ENG origin. New classified submissions, typed
  declarations, preferences, previews, routine starts and moves are blocked.

Production installation, activation artifact, ENG-ACCEPT, baseline, recovery
rehearsal and separate deployment and product approvals remain outstanding.

### ENG-3c rebind and recovery (isolated candidate only)

The staging manifest includes the rebind coordinator and the shell wrapper
pinned to the candidate bootstrap fence. The release package excludes these
recovery tools. The installed helper, service units and production manifest
are unchanged. Never replace the installed helper or bypass its source hash
check to exercise this candidate.

Under OPS-DEPLOY-002 normal deployment remains a single operation. It uses
the shared shell function `retain_release_artifact` and the backup sealer in
`host-evidence.mjs` directly. Neither requires an R4 attempt ID or recovery
grant. The bootstrap fence, trusted clock, protected storage and pending
owner checks still apply. Only authorized recovery invokes the R4 controller.

For an already bound V5b host the candidate holds the host lock, retains the
predeploy backup and checks migration authorization. It stops the backup
and People archive timers, both oneshots, the backup worker and the API.
An absent optional unit is allowed. An unreadable unit, a lingering backend,
a prepared transaction or a service that fails to stop blocks the operation.
People archive keeps its own credentials. Release probes run as the API user,
and only the isolated migration user reads the migration environment.

During R4 admission the controller checks the exact systemd drop-in list and
the protected files on disk. It accepts `91-servora-rebind.conf` alongside
`90-servora-recovery.conf` only with a matching journal, approval, owner and
activation barrier. A standalone rebind policy may be inspected for matching
forward takeover. The guarded database check still has to prove the advanced
target. A pending reload of the rebind policy is allowed only while installing
during PREPARING or removing after verified health at COMPLETED. The controller
does not reload systemd during this read-only check.

The root-owned, mode 0600 journal is
`/var/lib/servora-med/deploy/v5b-rebind-transaction.json`. The coordinator
writes a temporary file, syncs it, replaces the journal and syncs its parent.
It preserves the original public profile, service inventory, business counts,
target identity and ordered history across restarts. A checksum rejects torn
or modified content. Trust comes from root ownership and protected paths.
The coordinator archives the previous profile before replacing it.

| Durable stage | Evidence required to advance |
| --- | --- |
| PREPARING | Original profile, release identities and initial restart list synced before rebind changes systemd policy or stops units |
| STARTED | Existing active profile, old pointer and environment, stopped units and measured pre-migration ledger |
| PENDING_WRITTEN | Candidate profile bound to the invocation and physical DB |
| MIGRATED | Exact ordered target ledger, measured delta and unchanged business counts |
| REBIND_VERIFIED | Pending invocation, role scope, active ACL digest and physical identity verified |
| PROFILE_ACTIVATED | Active profile visible, then environment alignment and normal schema check |
| SCHEMA_CHECK_PASSED | State persisted and current link switched atomically |
| POINTER_SWITCHED | API start, health, release identity and previously active worker and timers |
| COMPLETED | Remove temporary policy, reload systemd and only then archive the transaction |

A normal same-SHA rerun takes a fresh predeploy backup and creates a new
invocation for the byte-identical release. The artifact and ledger must
match the active profile. The recorded migration delta must be zero.
After a failed browser smoke check the original release is already current,
so the rollback check verifies its schema and reports ROLLBACK=NOT_REQUIRED.

An open journal blocks ordinary deploy, postdeploy and rollback. Do not
delete it, clear the profile or restart a writer to resolve a failure. The
following recovery forms are for the separately approved candidate only.

- `--phase v5b-rebind-resume --invocation-id <UUID> --sha <candidate>`
  remeasures the profile, environment, link, ledger, DB and inactive units.
  The active profile may already have been written while the pointer is still
  old. The normal schema check runs again before activation.
  If the API started before COMPLETED was recorded, retry the same direction
  at POINTER_SWITCHED. The coordinator checks schema, health, release identity
  and stable PID before restoring missing workers or timers. A failed check
  leaves the journal open. A switch to rollback after a recorded migration
  is rejected before stopping the live API.
  During ordinary recovery at POINTER_SWITCHED, the API may already have
  committed business data. After a reboot, resume verifies the physical DB,
  ordered ledger and recorded migration delta without requiring the original
  row counts. For zero-delta rollback the coordinator stops writers and
  saves fresh counts alongside the original counts. These fresh counts must
  stay unchanged throughout rollback, including retries before activation.
  Migration and R4 checks still require their original counts.
- `--phase v5b-rebind-rollback --invocation-id <UUID> --sha <old>`
  requires the exact original ledger and the original reviewed V5b release.
  It rebinds that profile through pending and active. A later browser-smoke
  rollback also requires a recorded zero delta and matching live evidence.
- During PREPARING, recovery checks the original inventory and repeats the
  stop and idle checks before recording counts. It preserves the initial
  restart list even when some services have already stopped.
- For an admitted R4 attempt, use `--phase pre-migration-abort --attempt-id <UUID>`
  only with abort authorization and an exact OLD ledger. The controller
  verifies the attempt, artifact, old release, database and ledger before
  rebinding OLD. V5b uses the OLD release's own schema and profile checks.
  With an open V5b journal, an interrupted ABORT_INTENT can reuse the
  reservation while `abortStart` is `reserved`. The controller persists
  `issued` before granting the sole start permit. After that point it can
  only adopt a healthy OLD process with a stable PID. If no such process
  can be proven, keep the barrier in place and escalate for operator review.
- The rebind drop-in requires a volatile API permit in addition to the
  existing R4 conditions. Workers and timers have a separate permit issued
  after API health. If an auxiliary start fails after R4 health acceptance,
  retry the same recovery direction. The controller rechecks the API and
  retries the missing units without stopping the healthy process.
- At COMPLETED, retry the same recovery direction. Ordinary recovery checks
  the service inventory and schema again. If the API is down after reboot,
  it stops writers, verifies the physical database and committed ledger,
  starts the recorded release and restores previously active units. It
  checks health, release identity, stable PID and unit state before archival.
  A live healthy API is preserved. R4 retains its own start budget.
- If R4 records HEALTH_LOST before cleanup and enters START_FAILED, retry
  with the same approved attempt only while a start remains under maxStarts.
  Under the activation barrier, `r4-rearm` checks ownership and binding,
  stops auxiliary writers and restores the rebind drop-in if removed.
  An archived journal can reopen only for the matching active invocation.
  Repeat `r4-verify` and the schema check before a new START_INTENT.
  An exhausted budget keeps the operation blocked.
- An advanced ledger forbids return to OLD. R4 forward recovery retains its
  own admission, exact target, advisory lock, start budget and health gates.
  Before a normal V5b upgrade, retain the candidate archive and seal the
  verified predeploy dump under the rebind invocation ID. Both approved
  release archives or the applicable approved OLD evidence must be available.
  For an interrupted ordinary migration, use the separately approved
  `--phase forward-recovery --attempt-id <UUID>` with a fresh R4 grant
  covering the same releases, database, artifact and catalogs. No attempt ID
  is added to the normal workflow. The controller checks the exact advanced
  target, idle units, original counts and sealed backup before admitting the
  owner. It imports that backup and baseline into the checkpoint chain and
  establishes the barrier. Retry the same attempt after interruption.
  Missing evidence, partial history or a different active owner blocks
  takeover. Never supply a new dump as the pre-migration receipt.
  The R4 verification path never runs SQL migrations. Its second connection must hold the migration advisory lock
  and pass the guard's independent quiescence check. An attempt ID cannot
  substitute for a normal rebind invocation.

The isolated tests interrupt the coordinator in separate processes, including
after profile activation and after the schema check, and use PG17 to exercise
the idle-session and lock checks. The systemd and pointer ports are simulated.
Production installation, manifest rotation, service policy rehearsal and
any future migration touching guard ownership require separate review.

V3, V4 and V5 activation each require a reviewed helper, host
rehearsal and authorization. The existing 079/080 R4 guard requirement is a
separate release precondition. See the [production deployment policy](production-deployment.md#migration-rollback-and-backup-policy).

## BR7 and failure handling

For marked releases set the same three role names in the protected restore
environment and supply `RESTORE_PLATFORM_ACCESS_ADMIN_DATABASE_URL` separately
from `RESTORE_TARGET_DATABASE_URL`. Both must refer to the same explicit
PostgreSQL endpoint, with different logins. BR7 also compares the physical
cluster identity before creation. It binds the new database OID and an
invocation marker, and verifies them in the same session as archive loading,
validation, operator reset and ACL finalization. Loading streams the dump
through PostgreSQL 17 `psql` with one checked transaction and no expanded SQL
file. See [BR7 capacity and interruption](backup-recovery/br7-restore-cli.md#restore-capacity-and-interruption).
The target is initially fenced from PUBLIC access. Before
opening the target to the loader, BR7 checks the platform role contract
and verifies that the loader and access administrator use separate logins
outside that contract.

Sealing a marked target withholds CONNECT and grants on its application
objects from the platform logins. `READY_FOR_CUTOVER` records validation with
`runtimeAccess: FENCED`. It grants no traffic access. A marked disaster
recovery writes a protected readiness file, and a rehearsal journals in its
separate control database. Failed, cancelled and uncertain marked targets
retain the fence and require operator reconciliation. Direct role
configuration refuses a marked target. Releasing the fence requires a
separately approved cutover mechanism.

Marked targets are retained without an automatic DROP. For an unmarked legacy
target, cleanup verifies the cluster, OID and invocation before the
name-based DROP. PostgreSQL cannot make that identity check and DROP atomic.
Do not recreate or reassign the same legacy target name while its invocation
or cleanup remains active. Use a dedicated restore loader and resolve any
retained target before reusing it. The control database and source database
receive no ownership transition.

On failure, inspect both the exact migration ledger and effective ACL under a
fresh connection. A zero migration delta does not demonstrate that a role
transition did not commit. Compare the pre-transition inventory, require the
previous runtime compatibility evidence before returning traffic, and retain
fencing for unknown or incompatible outcomes. BR7 exact restore on an old
release and platform role transition on an isolated copy are separate
operations.

## Local acceptance

Use two separately initialized loopback PostgreSQL 17 instances with synthetic
`platform_pg_admin` accounts. Set `PLATFORM_TEST_ADMIN_URL` and
`PLATFORM_TEST_PEER_ADMIN_URL` to their maintenance connections, and set
`PLATFORM_TEST_REQUIRED=1` to require both fixtures. Use the PostgreSQL 17
client tools on PATH or set `PG_DUMP_BIN`, `PG_RESTORE_BIN` and `PSQL_BIN`.
Build the server first, then run the repo's focused platform acceptance:

```sh
cd server
npm run build
./node_modules/.bin/vitest run tests/platform-db-access-postgres.test.ts
```

The suite creates fixture-specific roles and databases. It exercises controlled
clean bootstrap, two concurrent runners, wrong target rejection, runtime
permissions, legacy 078 ownership transfer, blocked cross-database scope,
transaction rollback on ACL failure, both local backup producers under the
restricted runtime login and real BR7 sealing using a PostgreSQL custom-format
backup. It also covers unmarked and V1-marked 078 restore, the 078 to 079
transition, V2/079 and V3/080 restores, and V4/081 and V5/082 marked BR7 restores with exact avatar bytes.
The split-role fixture exercises avatar upsert, removal, offboarding, cascade and
audit writes and denies runtime DDL and TRUNCATE. The suite covers privilege
and index drift, physical target replacement,
and journal, evidence, cancellation and connection failures after sealing. GitHub Actions runs
this suite as a required server check using two disposable clusters. The
host command contract can be checked separately
with `node --test ops/tests/platform-db-access-deploy.test.mjs` from the repo
root. The latter uses a stubbed host shell and does not constitute real
systemd or R4 host acceptance.
