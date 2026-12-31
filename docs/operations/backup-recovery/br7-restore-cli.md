# BR7 operator restore CLI

BR7 is an operator-controlled, new-target restore path. It is deliberately
not an HTTP endpoint or a Backup & Recovery UI action.

## Required Staff checkpoint for restore

Freeze writes and independently verify the last committed position on a
trusted source or recovery replica. Maintain protected, current recovery
copies outside the backup failure domain. Stop if coverage is unknown.
Even a dump with no Staff can predate hiring and departure.

### Continuous witness and encrypted archive

The witness is a dedicated PostgreSQL 17 physical standby. The exit and
allocation transactions already write their audit records in the same commit.
Use a single named synchronous standby with `application_name=people_witness`,
`synchronous_standby_names=people_witness`, `synchronous_commit=remote_apply`
and durable storage with `fsync=on` on both sides. Enforce these settings for
all application writers. The archive service checks its own session and the
replication status. It cannot police other sessions or prove a past outage
never happened. Fence writers on loss of coverage. A failed or cancelled
commit wait can have an uncertain outcome. Resolve it before reopening.

Use an isolated replication account and authenticated, encrypted transport
outside loopback. A physical replica contains the whole cluster. Keep its
encrypted storage outside the primary and backup failure domains. Restrict
access to the named replication client. The archive database roles need
read-only access to the recovery tables, replication status and the
`pg_control_system()` and `pg_control_checkpoint()` functions. Never use
application credentials. The disposable test uses synthetic data only.

Run `node dist/cli/people-recovery.js archive` from the server directory.
The optional units in `ops/systemd/servora-med-people-archive.{service,timer}`
run it every five minutes. They require a dedicated service account, a
private environment file and pre-provisioned writable mounts. Supply these
values to the writer through the secret store.

| Variable | Purpose |
| --- | --- |
| `PEOPLE_RECOVERY_SOURCE_URL` | Primary database connection |
| `PEOPLE_RECOVERY_WITNESS_URL` | Matching read-only standby database |
| `PEOPLE_ARCHIVE_DIR` | Encrypted objects and receipts under `/var/lib/servora-people-archive` |
| `PEOPLE_PIN_DIR` | Independent checkpoint store under `/var/lib/servora-people-pins` |
| `PEOPLE_ARCHIVE_RECIPIENT` | Dedicated public hybrid age recipient, generated with age 1.3.1 |

Use absolute canonical paths, owner-only directories (0700) and private
files (0600). Use different protected volumes with independent immutable
copies and approved retention. The writer creates files without replacing
published names. This alone cannot prevent deletion by a privileged user.
Keep the private key off the writer. On key rotation use a new archive root
and retain the prior keys for the corresponding retention window.

Each run compares the primary digest to a standby snapshot after replay
reaches the primary flush position. It publishes encrypted bytes, a receipt
and finally a separate pin containing cluster ID, database OID, timeline,
WAL position and digest. Only complete sets are usable. Unchanged snapshots
reuse ciphertext. No automatic pruning occurs. Monitor free space, failed
runs and elapsed time since the last successful service execution. Alert on
two missed intervals. Concurrent writes can cause snapshot disagreement.
Retry after replication catches up. Investigate persistent disagreement,
a changed timeline, failed checksums or snapshots approaching 64 MiB.
Retain the last good set while investigating. Periodically test decryption
with the offline key. The writer cannot verify the private key.

### Restore from the continuous archive

1. Fence writes. Run one final `archive` and independently obtain the pin
   with `node dist/cli/people-recovery.js pin`. If the primary is lost,
   use the separately retained pin only after validating final commit
   coverage independently. Never choose a pin by filename ordering. If a
   crash left only a newer witness, recover a trusted primary and republish
   before proceeding. Missing coverage blocks reopening.
2. Copy the encrypted object and its receipt into a fresh, private directory
   owned by the isolated recovery account. Transfer the pin through the
   independent channel. Provision the offline key separately. The recovery
   account must own the directory (0700), both copied files and the key
   (0600). Use regular files without symlinks. Keep the original writer
   store and its permissions intact.
3. Provide the frozen witness URL, the copy as `PEOPLE_ARCHIVE_DIR`, `PEOPLE_ARCHIVE_PIN`
   (the pin value) and `PEOPLE_ARCHIVE_IDENTITY` (private key file outside
   the archive) to the isolated recovery account. Leave the legacy
   `RESTORE_PEOPLE_*` variables unset. Run
   `node dist/cli/people-recovery.js verify`. The standby must still be in
   recovery, on the pinned cluster, database and timeline, with replay
   unpaused and at or beyond the pin.
4. Invoke BR7 `restore` with the same environment. It repeats verification
   and reconciles decrypted data in memory. Conflicting manual inputs,
   stale pairs, missing objects or an unavailable witness block the operation.
   Keep the witness frozen through cutover. Do not promote it beforehand.

Run `bash ops/tests/people-archive.sh` after the server build on a disposable
host with PostgreSQL 17 tools (including `pg_basebackup` and `pg_verifybackup`)
and age 1.3.1 on PATH. It uses loopback ports 57247 and 57248, and a
private Unix socket numbered 57249 for the physical restore. It removes
all three test clusters on exit. The drill stops
the primary immediately after the application commits a Staff departure
and again after the ADMIN allocates the address to a new identity. Before
publication it checks each event on the standby and rejects the previous
pin and archive. It also tests replay pause, mismatched database, permissions,
repeated publication, primary loss and corruption. It reconciles a restored
database with the encrypted archive. A separate pre-exit base backup starts
without streaming. The drill rejects a missing checkpoint, replays the exit
twice, checks session revocation and the inactive account, then rejects the
later allocation when the new account is absent. The logical restore still
covers successful reconciliation with both identities present.
With `strace` installed, it also checks
that retries sync both directories in order. No production service is installed.

### Manual drill for installations without archive configuration

This compatibility path has no live witness check. Never clear archive
configuration to work around a failed verification.

From the installed server directory, set `PEOPLE_RECOVERY_SOURCE_URL` through
the operator secret store to the frozen source with read-only access. Export
to a new file in a private directory outside the restore workspace.

```bash
node dist/cli/people-recovery.js export /secure/recovery/people.json
```

Independently run `node dist/cli/people-recovery.js checkpoint` on the
verified authoritative state. Protect the resulting SHA-256 separately.
Never calculate the expected value from the export or the restore target.
An old export paired with its old digest cannot reveal later commits.
The export contains linkable IDs and address digests. Encrypt it in storage
and transit. Do not attach it to logs or evidence.

Before invoking `restore`, set `RESTORE_PEOPLE_LEDGER_PATH` to that protected
file and `RESTORE_PEOPLE_CHECKPOINT_SHA256` to the independent value. BR7
replays cleanup on the isolated target by organization and immutable ID.
It checks the resulting identities, exit and allocation events, audit
attribution and ordered history fingerprints before reporting success.
A missing holder or changed business history requires a verified roll-forward
and a new recovery attempt. Never create replacement credentials from the
ledger. Discard failed targets according to the recovery procedure.
Keep traffic fenced until all other cutover checks pass.

The local PostgreSQL drill restores a pre-exit dump, rejects stale exports
after both commits, rejects missing holders, checks repeated cleanup after
roll-forward and detects changed work history. It does not test production
replication or provision continuous external publication.

## Commands

On a host, run the CLI of an installed release from that release's `server`
directory. The release package contains `server/dist/cli/servora-backup.js`;
it does not contain the repository wrapper `server/bin/servora-backup.js`.
Restore refuses a workspace under the current directory, so do not run it
from `/` or from the workspace root.

```bash
cd /opt/servora-med/releases/<full-verified-installed-release-sha>/server
node dist/cli/servora-backup.js list --remote
node dist/cli/servora-backup.js inspect <backup-uuid>
node dist/cli/servora-backup.js verify <backup-uuid>
node dist/cli/servora-backup.js restore <backup-uuid> \
  --target-db servora_dr_20260823 \
  --release <full-verified-installed-release-sha> \
  --mode disaster-recovery \
  --identity /secure/operator/servora-age-identity.txt \
  --i-accept-destructive-restore
```

In a repository checkout, `cd server && npm run build`, then use the same
commands with `node bin/servora-backup.js`.

`inspect`, `verify` and `restore` treat a bare backup UUID as remote. Use
`--remote` for a canonical remote object key. Use a path such as `./<uuid>`
for a local file named like a UUID. For remote inputs, an optional
`--expected-sha256` pins the ciphertext independently of object metadata.
Both checks must pass before decryption when a pin is supplied. A full key
must exactly match the producer's canonical spelling, including installation
ID case, retention segment, lowercase UUID and suffix. Only a bare UUID
can be supplied with uppercase hex digits.

A rehearsal starts with an unbound journal row. After package verification,
the terminal update records the verified remote backup ID in the evidence,
including on subsequent failure or cancellation. It links the control database
row only when ID, object key, SHA-256 and byte count all match. A rejected
prefix or pin never identifies a verified source.

`inspect` and `verify` also accept a local plaintext `.sbk.tar`. A local
encrypted `.sbk.age` requires `--expected-sha256`. The reported size, hash and
decryption all use the same private workspace copy. A self-computed local hash
is never presented as remote verification.

`list` proves discovery only. `inspect` proves a verified/decrypted package
before showing safe manifest fields. `verify` additionally runs `pg_restore -l`.
`restore` reports `READY_FOR_CUTOVER` only after the new target, schema, domain,
and (when present) files-root checks pass. It never reports production
cutover or `COMPLETED`.

## Verified release catalog (R1–R3)

Restore requires `--release <40-hex>` selecting an existing immutable release
under `/opt/servora-med/releases`. Its root-owned mode-0600 artifact/content
markers and every catalog SQL hash must validate; directories and SQL files
must be root-owned, non-symlink and group/other non-writable. The migrations
directory may hold only manifest-bound canonical SQL files. Releases packaged
before the migration inventory fix also carry `migrations/.gitkeep`; the
catalog accepts that one file only with its exact one-newline bytes and its
own manifest line, and rejects any other non-SQL entry. This uses the
reviewed host installation contract; it does not invent authenticity from a
SHA-shaped value. Operator access to the protected markers is required.

The entire restored history is read with `version ASC` and reconciled through
`MigrationCatalog`/`compareMigrationState`. Only non-empty EXACT compatibility
is accepted. The actual dump ledger is also extracted read-only before target
creation; only the reviewed producer's public schema_migrations COPY layout is
supported. Alternate INSERT/ledger layouts fail closed. No guessed prefix or
head/count shortcut is used. The manifest
head must match the verified catalog; a non-null manifest gitCommit must match
the selected release. A null gitCommit is not a release authentication claim.
Safe restore evidence records the selected release and installed artifact hash.
Releases with the platform access marker require the target ownership and ACL
gate for their exact contract, V1/078, V2/079, V3/080 or V4/081. The V4 gate
includes `user_avatars` in the fenced ownership and ACL inventory. An unmarked
preparation release keeps the legacy restore path at its exact catalog.
For ENG, legacy and V5a preparation archives remain format 1. V5b binds
V10/087 to profile 1, V11/088 and V12/089 to profile 2, and V13/090 to
profile 3. A V13 archive requires the matching 090 ledger, verified visit
chains, preference evidence and the profile 3 fenced ACL digest.
An active V5b source writes format 2. BR7 requires the matching installed
profile and exact release commit; it never treats a format 1 archive as a
V5b backup. After verifying the target's fenced privileges, BR7 records its
identity and pending profile in the rehearsal journal or recovery evidence.
It does not write the live host record, activate the target, or cut over.

See [platform access and BR7](../platform-db-access.md#br7-and-failure-handling).

`inspect`/`verify` remain package/checksum inspections and accept historical
backups; neither proves schema compatibility or authorizes cutover. Fresh-host
DR without a verified installed catalog now stops. Provisioning that trusted
release on a fresh host is a separate operator acceptance task, not an automatic
repair or an override. No source metadata database is needed to read the catalog.

Canonical version order proves inventory compatibility, not independent
historical execution/commit order or cryptographic backup authenticity.

## Environment contract

Remote commands need:

```text
BACKUP_R2_ACCOUNT_ID
BACKUP_R2_ACCESS_KEY_ID
BACKUP_R2_SECRET_ACCESS_KEY
BACKUP_R2_BUCKET
BACKUP_INSTANCE_ID
```

Restore needs an explicit administrative connection for a maintenance
database, separate from the application source `DATABASE_URL`:

```text
RESTORE_TARGET_DATABASE_URL=postgresql://operator:password@host:5432/postgres
```

Normal rehearsal additionally needs `RESTORE_CONTROL_DATABASE_URL` so the
BR5 shared backup/restore advisory lock and `restore_runs` can be held on the
live control installation. `PRODUCTION_DATABASE_URL` (or
`RESTORE_PRODUCTION_DATABASE_URL`) supplies the known production host/name
guard when available. Passwords are read only by libpq child environments;
they never appear in argv or evidence.

Optional controls are `RESTORE_WORKSPACE_ROOT`, `RESTORE_EVIDENCE_DIR`,
`BACKUP_FILES_ROOT`, `AGE_BIN`, `PG_RESTORE_BIN`, `PSQL_BIN`, `TAR_BIN`, and `ZSTD_BIN`.
The private age identity is operator-held, must be supplied by `--identity`
or `SERVORA_BACKUP_AGE_IDENTITY`/`AGE_IDENTITY_FILE`, and is never copied into
the repository, database, R2, or generated evidence. Official age >= 1.3.0
(target 1.3.1) and the BR3 native hybrid identity are required.

## Safety and DR semantics

- Remote keys are restricted to `production/<instance-id>/v1/{daily,weekly,monthly,manual,pre-restore}` and UUID resolution fails closed on duplicates.
- HEAD metadata (`servora-backup-id`, `servora-format=1`, `servora-sha256`), streamed bytes, and SHA-256 must agree before age runs. ETag is not a checksum.
- Outer package entries are allowlisted before extraction. Manifest/component sizes and both checksum layers are checked before target creation.
- The target name must be a strict PostgreSQL identifier, must not already exist, and must not be the known production name/host pair. There is no force/overwrite/production escape hatch.
- New-target restore streams custom-format `pg_restore --file=- --no-owner --no-acl`
  to PostgreSQL 17 `psql` with `ON_ERROR_STOP`. The same target session opens a
  transaction and checks the physical cluster, database OID and invocation before
  reading archive SQL. Only successful completion of the producer can send the
  final binding check and `COMMIT`. The loader waits for psql to confirm the
  commit. A broken stream or process exit before commit leaves PostgreSQL to
  roll back. There is no expanded SQL spool, `--clean`,
  `--create`, or auto-migration.
- `DISASTER_RECOVERY` is explicit. It does not query `backup_runs`, `backup_storage`, `backup_policy`, or source `restore_runs`. A target-side advisory lock prevents concurrent restore invocations; source-lock acquisition is truthfully reported as unavailable.
- A restored runtime snapshot is observed, not rewritten: stale backup/worker rows are included in safe evidence and remain subject to BR5 orphan recovery if a future cutover enables the worker. BR7 never fabricates SUCCESS or erases history.

`READY_FOR_CUTOVER` means “this isolated target passed validation.” It does
not authorize changing `DATABASE_URL`, restarting production, changing DNS,
enabling `BACKUP_WORKER_ENABLED`, disabling the legacy timer or
`OFFSITE_COPY_HOOK`, or switching monitoring.

### Restore capacity and interruption

Keep the restore workspace on storage accessible only to the restore operator.
Before a rehearsal, check free blocks and inodes on the workspace, target
PostgreSQL data and WAL volumes, and the target files volume for FULL_DATA.
Budget for the downloaded package and verified extracted components as well
as restored tables, indexes, WAL and file extraction. A compressed dump's size
alone cannot size target storage. The stream removes an additional copy of the
expanded SQL. The existing backup freshness and recovery time objectives
still require separate whole-workflow and production-volume evidence.

On disk exhaustion, client failure, interruption or an unknown result, keep the
target out of service. Wait for its backend to exit, verify the physical target
and invocation in the operator record, inspect the state and available space,
and retry into a new authorized target. A marked target stays fenced and is
retained for review. The ACL seal refuses ownership transfer while the loader
owns other databases, including a retained failed target. Use a separately
authorized dedicated loader or resolve the failed target's ownership under a
separate operator decision before retrying. A loss after commit can leave data present without READY.
Verify the exact ledger and receipt before any subsequent cutover decision.

Normal failure and cancellation unwind the current workspace in-process.
After SIGKILL or host loss, an operator may still find verified archives and
extracted plaintext components, or an expanded SQL file from an older build.
First confirm that no restore process or session owns the directory. Bind the
absolute path and filesystem owner to the recorded failed invocation, and verify
the path is under the approved private workspace or recorded older temporary
root. Stop on symlinks, unexpected owners or ambiguous provenance. Preserve the
required evidence and remove only the approved directory for that invocation.
Avoid broad temporary-directory cleanup. A separate target disposition applies
to any retained database.

## FULL_DATA

When `manifest.contents.files` is present, restore requires:

```text
--target-files-root /new/empty/restore-files
```

The root must be absent, outside the repository/source/web/production files
roots, and is never overwritten. The compressed archive is inspected before
extraction; traversal, absolute paths, links, hardlinks, devices, FIFOs and
duplicates fail closed.

The producer contract is symmetric: BR2 validates the configured files root
with `lstat` before `FILES_ARCHIVE`; any symlink, hardlink, device, FIFO or
socket makes the run `FAILED` with `FILES_ARCHIVE_FAILED`, before PACKAGE,
ENCRYPT, UPLOAD, REMOTE_VERIFY or SUCCESS.

## Evidence and acceptance

Normal mode persists `RUNNING` then `READY_FOR_CUTOVER`/`FAILED`/`CANCELLED`
through the existing `restore_runs` schema. In true DR, an unmarked legacy
target can record its READY row locally. If the legacy journal is unavailable,
BR7 writes a 0600 evidence JSON under `RESTORE_EVIDENCE_DIR`. A marked target
always uses this evidence file for DR and reports `runtimeAccess: FENCED`.
Runtime and migration access require separate cutover approval even after
READY. BR7 retains failed marked targets with the fence in place.

Before reopening application access, follow the
[module state and audit check](../mod-009-core-admission.md#rollback-and-restore).
Compare recorded PM and V3 decisions and their history with the backup.
Confirm that restored operator sessions are revoked, accounts are inactive
and each affected account has an `OPERATOR_ACCESS_RESET_BY_RESTORE` event.
Re-grant required operator access through the existing administration
procedure. Do not toggle product decisions to recover operator access.
The [MOD-010 database test](../mod-010-acceptance.md) covers this reset on
an isolated, unmarked target. It grants no cutover authority.

The deterministic acceptance harness uses disposable PostgreSQL, official age,
and an injected R2-semantic transport. The authoritative real Cloudflare R2
path is a separate opt-in FULL_DATA DR acceptance. It accepts only dedicated
acceptance credentials, a disposable bucket, synthetic data, an internally
generated opaque instance ID, and an ephemeral identity. Never use production
credentials or customer data. Without dedicated credentials the status is:

```text
REAL_R2_DR_ACCEPTANCE = NOT EXECUTED
```

The deterministic entrypoint is `ops/scripts/restore-dr-acceptance.sh`. The
intentional real-R2 entrypoint is:

```bash
npm --prefix server run backup:real-r2-acceptance
```

It requires the separate `SERVORA_ACCEPTANCE_R2_*` contract and never falls
back to normal production R2 variables. Full prerequisites, evidence fields,
the exact external-operation sequence, and cleanup semantics are in
[`real-r2-dr-acceptance.md`](./real-r2-dr-acceptance.md). Cleanup may target
only the current run's exact object key; Bucket Lock is never changed.

V1 integrity verification is not producer authentication: R2 metadata, SHA,
and Bucket Lock do not prove that a trusted Servora producer created the
object. The operator documentation must not make that stronger claim.
