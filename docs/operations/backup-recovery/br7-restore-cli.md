# BR7 operator restore CLI

BR7 is an operator-controlled, new-target restore path. It is deliberately
not an HTTP endpoint or a Backup & Recovery UI action.

## Required Staff checkpoint for restore

Freeze writes and independently verify the last committed position on a
trusted source or recovery replica. Maintain protected, current recovery
copies outside the backup failure domain. Stop if coverage is unknown.
Even a dump with no Staff can predate hiring and departure.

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

`inspect` and `verify` also accept a local plaintext `.sbk.tar`. A local
encrypted `.sbk.age` requires `--expected-sha256`; a self-computed local hash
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
