# Backup and restore — Servora-Med

> The legacy script does not reconcile Staff exits or address allocations.
> Keep its target isolated. Use the [BR7 checkpoint procedure](./backup-recovery/br7-restore-cli.md)
> before reopening a system with PL-D5 data.

> Backup freshness alerting: the operator alerting monitor checks the age and
> checksum validity of the latest canonical backup pair without modifying it —
> see [operator-alerting.md](./operator-alerting.md). Host backup, restore, and
> cutover operations remain operator-controlled.

> BR1–BR7 Backup & Recovery implementation and contracts live in
> [backup-recovery/](./backup-recovery/). This page remains the operating
> contract for the legacy local script/timer stack and its deployment safety
> boundary; production worker enablement and cutover remain separately gated.

> BR7 operator restore: the new-target CLI and its DR boundary are documented
> in [br7-restore-cli.md](./backup-recovery/br7-restore-cli.md). The legacy
> rehearsal script below remains preserved until a separately authorized
> production operational transition.

## Current-state boundary

Servora has three distinct backup/recovery surfaces:

- **Admin Backup & Recovery application surface** — `Settings → Data Management → Backup & Recovery` and the related admin API are implemented, but are visible/usable only for an authorized `ADMIN` capability (`BACKUP_ENABLED`). The surface provides backup status, history, schedule, storage status, and a manual backup request; it does not provide restore or production cutover.
- **Deployment backups** — the canonical `ops/deploy-production.sh` flow requires a SHA-scoped predeploy backup before migration/release switch and a postdeploy backup after health/browser smoke. These artifacts prove deployment safety only; they do not prove offsite retention or a live restore rehearsal.
- **Operator restore/rehearsal/cutover** — the BR7 CLI and legacy rehearsal path remain operator-controlled. Restore targets are isolated/new targets; web-based production restore, tenant reset, database replacement, and one-click rollback are not provided.

## Backup

The following section documents the legacy local `pg_dump`/sidecar stack. It
remains available until a separately authorized production worker/cutover
transition retires it.

Script: `ops/scripts/backup-postgres.sh`

### Properties

- `set -Eeuo pipefail`, `umask 077`
- Required env: `BACKUP_DIR`, `OPS_LOG`, `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` (no silent defaults)
- Explicit trigger provenance: `--trigger=scheduled|predeploy|postdeploy|manual`
  (default `manual`). The calling unit states it; it is never inferred from the
  clock, deploy artifacts, process ancestry or the backup filename.
- Optional `BACKUP_OBSERVATION_PATH`: publishes the failure-atomic observation
  state described below. Empty means "publish nothing" and the backup command
  behaves exactly as before.
- `pg_dump -Fc --no-owner --no-acl`
- Write `*.partial` then checksum `*.sha256.partial` (portable: `<hash>  <basename>`)
- Verify partial, then atomic rename dump + checksum
- `flock` single concurrent backup
- Local retention ~7 days (mtime)
- Ops log without passwords/URLs
- Optional executable `OFFSITE_COPY_HOOK` receiving dump path and checksum path (no `eval`)
- Dumps include the MOD-002 operator tables, so they contain operator password hashes
  and session token hashes. The existing dump encryption, temporary-file and offsite-access
  coverage applies to them. See [Operator access after restore](#operator-access-after-restore-mod-002).

### systemd

- Units: `ops/systemd/servora-med-backup.service` (timer-driven),
  `ops/systemd/servora-med-predeploy-backup@.service` (template, invoked through
  `ops/scripts/predeploy-backup-launcher.sh`),
  `ops/systemd/servora-med-postdeploy-backup.service` (deploy postdeploy phase),
  `ops/systemd/servora-med-backup-manual.service` (operator on-demand).
  All four carry a **required**
  `EnvironmentFile=/etc/servora-med/servora-med-backup.env`.
- Each unit passes its own explicit `--trigger` class. The post-deploy and manual
  classes deliberately do **not** reuse the timer's unit: a deploy or an operator
  run must never be recorded as `scheduled`, because that would let a busy deploy
  hide a broken daily timer.
- These units follow `/opt/servora-med/current` after a release is active.
  Production deployment uses the separate pre-deploy template so the mandatory
  first-deploy backup runs from the exact SHA release before `current` exists.
  The template invokes the root-installed
  `ops/scripts/predeploy-backup-launcher.sh`, which validates the 40-character
  instance and rejects symlink/path escapes before executing the release
  backup script as `servora-med`.
- Example: `ops/examples/servora-med-backup.env.example`
- Timer: daily **02:30 UTC**
- Always take a **pre-deploy** backup before migrate/release switch

### Observation state

The accepted host-side observability contract is
[backup-recovery/host-backup-observability.md](./backup-recovery/host-backup-observability.md)
(`DECISIONS.md` → OPS-004). Its implemented shape:

| Element | Value |
|---|---|
| SSOT | `/var/lib/servora-med-backup/observation-v1.json` |
| Writer | `ops/scripts/backup-observation.sh`, invoked only by `backup-postgres.sh` |
| Schema | `schemaVersion: 1`, flat single-scalar document |
| Directory | `servora-med:servora-med`, mode `0700` (systemd `StateDirectory=servora-med-backup`) |
| State file | `servora-med:servora-med`, mode `0600` |
| Reader | the application's `host-observation` backup health provider |

Publishing is failure-atomic: a restrictive temp file is written in the **same
directory**, flushed, closed and then renamed over the canonical state, so a
partial document is never readable as canonical state. A state-write failure
fails the backup command visibly and leaves the previous state intact. A failed
or interrupted attempt never erases the previous verified restore point.

Trigger classes and the two independent dimensions:

| Trigger | Counts for local recoverability | Counts for schedule heartbeat |
|---|---:|---:|
| `scheduled` | yes | yes |
| `predeploy` | yes | no |
| `postdeploy` | yes | no |
| `manual` | yes | no |

Local recoverability freshness is a verified success age of **26 hours or less**
(the single canonical threshold; it is not redefined anywhere else). The
schedule heartbeat is separate: after the first natural scheduled slot has been
accepted, the latest scheduled attempt must have succeeded *and* its verified
artifact must be within 26 hours. `predeploy`, `postdeploy` and `manual` can
never satisfy it.

The backup command publishes `success` as soon as the artifact and its checksum
sidecar are finalized and verified — before any offsite hook runs — so a failing
offsite hook cannot downgrade an already-published local success.

Health projection is additive: `GET /api/health` and `GET /api/health/backup`
keep their existing `status: ok | unavailable` contract, and the richer accepted
vocabulary (`healthy | stale | failed | unavailable | disabled`) plus provider
detail travels in additive fields. The active provider is chosen explicitly with
`BACKUP_PROVIDER` (`none | host-observation | br5-r2`); an unset value preserves
the pre-existing application-side projection, so deploying the observability
slice activates nothing by itself. See
`ops/examples/servora-med.env.example`.


### Targets

| Target | Value |
|--------|--------|
| Local retention | 7 days |
| Offsite retention | ≥ 30 days (operator hook) |
| RPO | 24 hours |
| RTO | 4 hours |

Do **not** claim offsite success unless the hook exits 0.

## Restore rehearsal

Script: `ops/scripts/restore-rehearsal.sh`

```bash
./ops/scripts/restore-rehearsal.sh /var/backups/servora-med/servora-med-….dump \
  --i-accept-destructive-restore
```

### Guards and fail-closed restore

- Requires `--i-accept-destructive-restore`
- Validates `TARGET_PGDATABASE` / `TARGET_PGUSER` as `^[A-Za-z_][A-Za-z0-9_]*$`
- Refuses production database name / production host+db pair
- Requires portable checksum file; mismatch exits non-zero
- `pg_restore --exit-on-error --single-transaction --no-owner --no-acl`
- Any non-zero path: ops failure log, no success message, ERR trap cleanup
- Drops disposable DB unless explicit `--keep`

### Rehearsal cadence

1. **Required** once before first production pilot traffic (host-recorded)
2. Monthly thereafter (ops policy)

### Repository vs host claims

| Claim | Status |
|-------|--------|
| Disposable CI/local PG backup→restore acceptance | automated tests with `TEST_DATABASE_URL` |
| Live host restore rehearsal markdown under `restore-rehearsals/` | **pending** until performed |
| Real offsite copy | **pending** until destination + credentials + successful hook |
| Cloudflare Tunnel moves backups off-host | **no** — tunnel is app ingress only |

### macOS pilot scheduling

On the macOS pilot host, use `ops/launchd/com.servora-med.backup.plist.example` (LaunchDaemon + wrapper sourcing private env). See [local-macos-cloudflare-tunnel.md](./local-macos-cloudflare-tunnel.md).

## Product boundary

No web-based restore or production database cutover UI is provided. The Admin
Backup & Recovery UI/API is capability-gated and does not replace the
operator-controlled restore, rehearsal, or cutover workflow.

## Recovery safety remediation R1–R3

The legacy `production-recovery.sh` supports only target, backup and verified
installed release catalogs that are exactly the same. It no longer supports
in-place schema downgrade after a partial or completed migration. In particular,
055 backup → 056 target is refused before target mutation, and no health-schema
transition is made. Missing release markers/catalogs also fail closed.

Before target restore, the helper verifies full canonical target history and reads
the dump ledger with read-only pg_restore output. Unsupported ledger/COPY layouts
and incompatible histories stop before database creation. It then restores the
actual dump to a newly created scratch database, verifies its full history
and critical relations, rechecks the target and checksum, then restores with
`--clean --if-exists --single-transaction --exit-on-error`. Full history is checked
again before and after the existing atomic health-schema file transition. Scratch
cleanup only drops this invocation's new target. CREATEDB permission, capacity
for the temporary validation database and the built reviewed recovery probe are
required; standalone copies without the probe are refused.

Run recovery only in a separately authorized maintenance window with writers,
workers, backup/deployment invocations and schema changes quiescent. These checks
do not provide an independent proof of historical SQL execution or arbitrary
manual schema drift. Restoring a backup deliberately rewinds business data to
that restore point; transaction atomicity is not a promise of zero data loss.
Backup observation/checksums do not replace actual restore acceptance.

New-target BR7 restore uses an explicit verified installed release catalog and
full-history validation before `READY_FOR_CUTOVER`; it never mutates the live DB
or automatically switches configuration. See [BR7 CLI](./backup-recovery/br7-restore-cli.md).
Migration 056 deployment still requires the separate R4 host forward-recovery
acceptance. An old 055 application continues to reject a 056 database as AHEAD.
No production action is authorized by this remediation.

## Operator access after restore (MOD-002)

Restoring a database never carries installation operator access over. Both restore
paths revoke every operator session and deactivate every operator account before
the restored database is used for traffic. Contract:
[docs/features/operator-module-pilot.md](../features/operator-module-pilot.md) §9.

- **BR7 new-target restore** (`server/src/modules/backup/restore/service.ts`): after
  the restored target is validated and before the restore is recorded as
  `READY_FOR_CUTOVER`, `resetOperatorAccessInRestoredDatabase` runs on that target.
- **Host recovery helper** (`ops/scripts/production-recovery.sh`): after the post-restore
  catalog verification and before the helper reports success, it runs
  `dist/db/operator-cli-main.js reset-after-restore`. A missing CLI fails with
  `OPERATOR_RESET_CLI_MISSING`; a failed reset fails with `OPERATOR_RESET_FAILED`
  (both exit 8).

Both paths run one reset in a single transaction and write an
`OPERATOR_ACCESS_RESET_BY_RESTORE` audit event (actor `SYSTEM`) per affected account. A
backup older than migration 074 has no operator tables, so the reset is skipped there.

Effects after a restore:

- Old operator cookies and old operator passwords are rejected.
- Operator accounts stay inactive until the host operator re-grants them with a new
  password (`grant`, see [production-deployment.md](production-deployment.md#mod-002-operator-first-grant)).
- `installation_module_state` (Overview switch) and the operator audit trail return to the
  backup instant. A restore therefore also rewinds any Overview change made after that
  backup, so check the Overview state after re-granting.
