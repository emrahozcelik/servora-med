# Production deployment — Servora-Med (Ubuntu VPS reference)

**Ubuntu 24.04 VPS** reference topology (Slice 11). For the **initial macOS pilot** with Cloudflare Tunnel (no inbound app ports), use [local-macos-cloudflare-tunnel.md](./local-macos-cloudflare-tunnel.md) instead.

## Select the procedure

Follow [MOD-007](../../DECISIONS.md#mod-007--jobcard-ownership-and-r4-boundaries).
Use the [MOD-010 evidence map](mod-010-acceptance.md) to distinguish
release checks, application compatibility and isolated recovery tests.

- For application code on a provisioned host, use [Production Deploy](#controlled-production-automation-r1r2).
  Review [migration and rollback compatibility](#migration-rollback-and-backup-policy)
  before dispatch. The normal service restart is part of deployment.
- For an existing [PM](pm-runtime.md) or [V3](../backlog/2026-12-12-outcome-review-v3/runtime.md)
  control before MOD-011, use the installation operator. Follow the
  [bridge prerequisites](mod-011-core-admission.md#bridge-scope) before
  dispatch. The bridge freezes both actions and cannot bootstrap an empty
  database. Verify the [accepted bridge build](mod-011-core-admission.md) before deploying Core.
  Use it as the sole rollback target for that transition. Leave the host,
  environment and retired tools unchanged.
- For a real [host contract change](#host-package-updates-and-the-sealed-host-profile),
  identify the affected files and profile entries before maintenance.
  Resolve an outstanding [R4 attempt](r4-forward-recovery.md) through its
  owning recovery procedure before a new deployment.

## B1-01 bootstrap restriction

The [persistent management fence](./b1-01-persistent-bootstrap-fence.md) is an
additional source-level prerequisite for the updated host tools. On an installed
host, the legacy `deploy-release.sh` deployment and in-place legacy restore
remain disabled after RELEASED. Since OPS-DEPLOY-002 the helper's ordinary
`deploy`/`postdeploy`/`rollback` phases run without an attempt UUID once the
one-time host transition below is applied. Existing recipes below do not authorize
those paths or first activation. This source change does not install the guard,
change production delegation or open a deployment window. First activation
on a new host remains blocked until separate bootstrap, effective-authority
and release acceptance are complete.

## Topology

```text
Internet → Caddy :443 (TLS)
            ├── static: /opt/servora-med/current/web/dist
            └── /api/* → 127.0.0.1:3000 Fastify
                            └── PostgreSQL 127.0.0.1:5432
```

- Public firewall: 80/443 (+ restricted SSH). **Not** 3000 or 5432.
- Session cookies remain host-only (no `Domain=`).
- CORS origin: single `https://<FQDN>`.

## Directory layout

| Path | Purpose |
|------|---------|
| `/opt/servora-med/releases/<sha>` | Immutable release; `<sha>` is exactly 40 lowercase hex characters |
| `/opt/servora-med/current` | Symlink to active release |
| `/etc/servora-med/servora-med.env` | App environment (root:servora-med, mode 0640) |
| `/etc/servora-med/servora-med-backup.env` | Backup identity (required by backup unit) |
| `/var/backups/servora-med` | Local backups (0700) |
| `/var/backups/servora-med/br-workspaces` | BR5 worker temporary workspaces (0700) |
| `/var/log/servora-med` | Backup/restore ops logs |

## Environment

See `ops/examples/servora-med.env.example`.

Required production highlights:

- `NODE_ENV=production`
- `HOST=127.0.0.1`
- `CORS_ORIGIN=https://<FQDN>`
- `TRUSTED_PROXY=loopback`
- `HEALTH_SCHEMA_VERSION` must equal the exact latest canonical migration identifier included in the deployed release. Obtain that value from the exact release's `MigrationCatalog` or `server/dist/db/migrations`; this runbook intentionally does not pin a current migration version.

### HEALTH_SCHEMA_VERSION verification

`HEALTH_SCHEMA_VERSION` must equal the exact latest canonical migration
identifier included in the deployed release. The immutable release contains no
Git checkout and no `server/src`; migration SQL lives under
`server/dist/db/migrations` (copied there by the build). Verify against that
directory (no database credentials, no application secrets):

```bash
MIGRATION_DIR="$RELEASE_DIR/server/dist/db/migrations"

test -d "$MIGRATION_DIR"

LATEST_MIGRATION="$(
  find "$MIGRATION_DIR" \
    -maxdepth 1 \
    -type f \
    -name '[0-9][0-9][0-9]_*.sql' \
    -exec basename {} .sql \; |
  LC_ALL=C sort |
  tail -n 1
)"

test -n "$LATEST_MIGRATION"
printf '%s\n' "$LATEST_MIGRATION"
```

A builder-checkout may be verified separately with
`git ls-files server/src/db/migrations`; a builder checkout is **not** an
installed release and the two must never be mixed.

The release `MigrationCatalog` is the authoritative expected migration history.
`HEALTH_SCHEMA_VERSION` is only a configuration assertion against that catalog
head; it is not an independent migration authority.

Failure behavior — an incorrect or stale `HEALTH_SCHEMA_VERSION` means:

```text
incorrect or stale HEALTH_SCHEMA_VERSION
→ /api/health returns 503
→ deployment must be treated as not ready
```
- `DATABASE_URL` PostgreSQL only (prefer peer/`PGPASSFILE`, never log the URL)

## Build release (immutable dependencies)

On a clean builder with Node 22:

```bash
cd server
npm ci
npm run build
# Production runtime deps only — lockfile-pinned, no devDependencies
npm ci --omit=dev

cd ../web
npm ci
npm run build
```

Copy into `/opt/servora-med/releases/<git-sha>/`:

```text
server/dist/
server/package.json
server/package-lock.json
server/node_modules/          # from npm ci --omit=dev
web/dist/
ops/
```

The release directory is provenance-bound to the approved commit. The
production deploy helper accepts only the literal
`/opt/servora-med/releases/<sha>` path, rejects alternate roots, `..` aliases,
and symlinked release entries, and derives migration/schema/activation paths
from that validated directory. Do not stage the same content under a second
path or replace a release entry with a symlink.

`node dist/index.js` must resolve `fastify`, `pg`, and other runtime packages from
`server/node_modules` in that release directory. Do **not** omit `package-lock.json`
or run an open-ended `npm install` on the VPS.

Smoke after copy (on builder or staging):

```bash
cd /opt/servora-med/releases/<sha>/server
node -e "require('fs').accessSync('node_modules/fastify'); require('fs').accessSync('dist/index.js')"
# ESM package: also
node --input-type=module -e "import 'fastify'; import 'pg'; console.log('deps-ok')"
```

## Host prerequisite: age >= 1.3 (BR3 backup encryption)

The current MVP backup stack does **not** require `age`. It becomes a host
prerequisite only when the BR5 backup worker is enabled (BR3 encryption
runs the official `age` CLI with a native post-quantum hybrid recipient —
decision `OPS-003`). Install the official upstream release, pinned and
checksum-verified (values from the age release page; adjust when bumping):

```bash
AGE_VERSION="v1.3.1"
AGE_SHA256="bdc69c09cbdd6cf8b1f333d372a1f58247b3a33146406333e30c0f26e8f51377"
curl -fsSL -o /tmp/age.tar.gz \
  "https://github.com/FiloSottile/age/releases/download/${AGE_VERSION}/age-${AGE_VERSION}-linux-amd64.tar.gz"
echo "${AGE_SHA256}  /tmp/age.tar.gz" | sha256sum --check --strict -
tar -xzf /tmp/age.tar.gz -C /tmp
sudo install -m 0755 /tmp/age/age /usr/local/bin/age
rm -rf /tmp/age /tmp/age.tar.gz
age --version   # must report >= 1.3.0; older/major-different binaries fail closed
```

Only `age` is needed at runtime (the worker encrypts; it never decrypts).
`age-keygen` runs on the **operator's** machine for offline key
generation — never install or use the private identity on the VPS
(`docs/operations/backup-recovery/architecture.md` §10).

## Cloudflare R2 boundary (BR4 + BR5; production execution is gated)

BR4 supplies the private Cloudflare R2 adapter and remote verification
engine. BR5 supplies the separate opt-in worker, but does not authorize
production cutover or removal of the MVP timer/script stack.

Operator-managed application env fields:

```text
BACKUP_INSTANCE_ID
BACKUP_R2_ACCOUNT_ID
BACKUP_R2_ACCESS_KEY_ID
BACKUP_R2_SECRET_ACCESS_KEY
BACKUP_R2_BUCKET
BACKUP_R2_BUCKET_ALIAS        # optional safe display label
```

- Use a private, operator-created R2 bucket and an `Object Read & Write`
  token scoped to that bucket. Do not give the runtime Cloudflare account,
  Bucket Lock, lifecycle, public-domain, or bucket-administration authority.
- `BACKUP_INSTANCE_ID` must be a stable opaque identifier that survives DB
  loss; never derive it from an organization, customer, hostname containing
  a customer name, database name, email, or username.
- The endpoint is derived from the validated account ID and uses
  `region=auto`; no operator-provided endpoint is accepted.
- Completed backup objects use streaming `PutObject` with
  `If-None-Match: *`. BR4 deliberately fails closed with
  `R2_OBJECT_TOO_LARGE` above R2's effective 5 GiB − 5 MiB
  (5,363,466,240-byte) single-PUT ceiling because R2 does
  not document an equivalent atomic no-overwrite condition for multipart
  finalization. Do not treat multipart backup upload as enabled.
- Configure Bucket Lock and lifecycle manually according to the retention
  contract. Bucket Lock takes precedence over lifecycle and the application
  neither configures nor claims to observe it.
- `POST /api/admin/backup-storage/test` performs a 15-second-bounded list + multipart
  create/abort capability probe, completes no object, and persists only the
  safe timestamp/outcome. Missing R2 configuration records a `CONFIG`
  failure; no credential or raw SDK diagnostic is returned.

Worker activation requires a separate deployment gate:

- `BACKUP_WORKER_ENABLED=false` remains the safe default; the API never
  claims backup rows.
- Before enabling it, execute the disposable-bucket FULL_DATA DR gate in
  [`real-r2-dr-acceptance.md`](./backup-recovery/real-r2-dr-acceptance.md).
  A BR4 connection probe alone is insufficient. Without dedicated acceptance
  credentials, `REAL_R2_DR_ACCEPTANCE` remains **NOT EXECUTED**.
- Verify `GET /api/health` includes an aggregate `backup` object with the
  latest verified timestamp, `latestScheduledVerifiedAt`, and
  worker/scheduler heartbeat. In verified-runs monitoring mode, scheduled
  freshness comes from the scheduled field; a manual verified run does not
  satisfy it. Keep the single operator-alerting monitor in legacy mode until
  the gate approves `SERVORA_ALERT_BACKUP_SOURCE=verified-runs`.

## Controlled production automation (R1/R2)

The repository now contains a reusable, fail-closed production deployment
entrypoint at `ops/deploy-production.sh` and the manually dispatched
`.github/workflows/deploy-production.yml` workflow. A merge to `main` runs the
normal CI workflow only; it never deploys production by itself.

`ops/deploy-production.sh`, invoked by the manually dispatched workflow, is the
canonical production deployment path. The legacy host helper is not an
alternative current workflow.

The operator flow (OPS-DEPLOY-002) is:

```text
merge PR to main
→ exact main CI push is green, including `release-package`
→ Actions → Production Deploy → Run workflow on `main`
  (tick `allow_migrations` only when the release ships pending migrations)
→ production environment required-reviewer approval (one click)
→ workflow binds GITHUB_SHA, resolves that SHA's green push CI run,
  downloads `servora-med-release-<sha>` and its `.sha256` sidecar
→ preflight → predeploy backup → migration gate
→ atomic current switch → servora-med restart → health
→ public Playwright browser smoke
→ one postdeploy backup → ~2 minute health/release observation → summary
```

Nothing is typed by hand: no `deploy_sha`, `attempt_id`, `ci_run_id`, root
approval or hash. The workflow must be dispatched from `main`; it requires
`GITHUB_REF=refs/heads/main` and a lowercase 40-character `GITHUB_SHA`, checks
that commit out and verifies HEAD again. `ops/deploy-production.sh` then
re-verifies the current remote main SHA, a clean exact source, the successful
exact-main `push` CI run **including `server`, `web` and `release-package`**
(`--require-package` whenever a prebuilt artifact is used), and the archive's
SHA-256 sidecar before any SSH. The workflow has `contents: read` and
`actions: read` permissions, uses the `production-deploy` concurrency group,
does not cancel an in-flight deployment and has a 60-minute timeout. Playwright
browsers are cached between runs. Before `--with-deps` installs system packages,
`ops/ci/use-azure-apt-mirror.sh` makes `azure.archive.ubuntu.com` the first
Ubuntu apt source (the runner's existing Ubuntu mirrors remain as fallbacks, since
a slow mirror never triggers a fallback) and sets bounded apt retries/timeouts, and the install step has a 15-minute timeout; the CI `web`
and `release-package` jobs use the same guard. All three install steps also run
`ops/ci/prefetch-playwright-apt-deps.sh` first: it downloads (never installs)
the packages in at most two 4-minute attempts, moves Azure to the end of the
runner's mirror list before the retry, and fails with
`PLAYWRIGHT_APT_PREFETCH_FAILED` instead of letting a slow-but-alive mirror
connection use the whole step timeout.

Without `allow_migrations`, a release whose catalog has pending migrations stops
at the host gate with `PENDING_MIGRATIONS_REQUIRE_EXPLICIT_AUTHORIZATION`
after the predeploy backup and before any service stop; nothing is applied.
Review the pending set and confirm [host recovery readiness](#host-package-updates-and-the-sealed-host-profile)
before retrying with explicit migration permission. Normal preflight does
not currently remeasure Node, the service unit or Chrony.

### One-time host transition (OPS-DEPLOY-002)

The original B1-01 fence required an attempt UUID. On a host still using
that version, root applies the bounded, pinned transition once before
the first one-action deployment. Keep it outside release artifacts and sudoers.

```bash
# on the operator Mac, from the exact merged main checkout
ssh root@<host> 'install -d -m 0700 /root/ops-deploy-002/staging'
scp ops/recovery-tools/normal-deploy-transition ops/recovery-tools/normal-deploy-transition.mjs root@<host>:/root/ops-deploy-002/
scp ops/scripts/deploy-production-host.sh root@<host>:/root/ops-deploy-002/staging/deploy-production-host
scp ops/scripts/bootstrap-fence.sh root@<host>:/root/ops-deploy-002/staging/bootstrap-fence
scp ops/scripts/bootstrap-fence.mjs root@<host>:/root/ops-deploy-002/staging/bootstrap-fence.mjs
# on the host, as root
chmod 0750 /root/ops-deploy-002/normal-deploy-transition; chmod 0644 /root/ops-deploy-002/*.mjs
/root/ops-deploy-002/normal-deploy-transition --check /root/ops-deploy-002/staging   # read-only rehearsal
/root/ops-deploy-002/normal-deploy-transition /root/ops-deploy-002/staging           # apply once
```

The tool holds the host lock, refuses any pending attempt, verifies the current
fence is RELEASED and that the three staged files match its pinned hashes,
archives the superseded records/profile/tools under
`/var/lib/servora-med/deploy/transitions/ops-deploy-002/`, installs the new
bytes, re-seals manifest → closed → verification → authorization → released
plus the profile `helperSha256`, and then proves with the installed fence that
`deploy`/`postdeploy`/`rollback` pass without an attempt while
`forward-recovery` still requires one and `legacy-deploy` stays disabled. An
interrupted run is resumed by rerunning the same command; it never deletes
history. Historical R4 approvals keep the pre-transition profile hash and are
not re-validated afterwards.

Before the deployment gates proceed, the root host helper idempotently runs
`systemctl enable servora-med.service`. This persists normal-boot startup but
does not start the process; runtime start/restart remains after backup,
migration, schema, and release-activation gates pass.

### Host package updates and the sealed host profile

[MOD-008](mod-008-host-readiness.md) was installed on the production host
on 2026-12-13. Both normal deploy checkpoints compare the nine files
before service interruption, even without migrations. On
`BOOTSTRAP_FENCE_CONTRACT_DRIFT_<key>`, stop the release and have the
infrastructure owner review that contract. Keep the maintenance checks
below. Rollback and recovery retain their own prerequisites.

After maintenance, while idle, run the read-only
`/usr/local/libexec/servora-med/bootstrap-fence deploy`. Require exit 0,
`state=RELEASED` and `fileContracts=PASS`. A missing second field indicates
the earlier guard. For an unconverted host review the
[one-time transition](mod-008-host-readiness.md#one-time-infrastructure-transition).
A normal release neither installs this guard nor requires a manual probe.

`/var/lib/servora-med/deploy/profile.json` seals nine host contracts.
`deployment-controller.mjs` `verifyHostProfile()` checks all nine on every
attempt-bound host route: attempt preflight, attempt-bound deploy and
postdeploy, `forward-recovery`, `pre-migration-abort` and emergency handoff.
`forward-host.mjs` checks eight of them; it skips `timeConfigSha256`. The
sealed sources are:

- the management files `deploy-production-host`, `deployment-attempt.mjs`,
  `deployment-db-guard.mjs`, `migration-reconciliation.mjs`,
  `deployment-controller.mjs` and `trusted-time.mjs`;
- `realpath /usr/bin/node`;
- `/etc/systemd/system/servora-med.service`;
- `/etc/chrony/chrony.conf`.

Before MOD-008 installation, normal deploy does not re-measure Node, the unit or Chrony.
A host package update that replaces one of them therefore leaves the profile
stale without any visible failure. The next attempt-bound route, including R4
recovery, then stops with `RECOVERY_HOST_CONTRACT_MISMATCH`. This happened after the 2026-11-23 Node.js
security update (22.23.2 → 22.23.5). The stale `nodeSha256` was found only by
the R1 `db-guard-transition --check` and is re-sealed by that transition.

Rules for host maintenance:

- Treat an update of `nodejs`, the `servora-med.service` unit, `chrony.conf` or
  any management file as a profile change. The maintenance is not complete
  until the profile is re-sealed through a reviewed, hash-pinned transition.
  Never edit `profile.json` by hand: the bootstrap fence binds its hash.
- Know whether the package can change by itself. If unattended upgrades
  cover the nodesource origin, Node can drift with no maintenance at all.
  Check the unattended-upgrades origins and the apt history. Then either hold
  the package around a release (`apt-mark hold nodejs`, an owner-approved
  package-state change) or run the read-only check after every automatic update.
- Record the probe result in the maintenance record. On hosts still using
  the pre-MOD-008 guard, use the following read-only comparison as root.
  The snippet compares hashes only. `verifyHostProfile`
  also requires root ownership, `nlink` 1, the exact mode and parent
  directories that are not group- or world-writable, so check those too when a
  package may have changed them:

  ```bash
  /usr/bin/node -e 'const fs=require("fs"),c=require("crypto"),L="/usr/local/libexec/servora-med";
  const p=JSON.parse(fs.readFileSync("/var/lib/servora-med/deploy/profile.json","utf8")).contracts;
  const s={helperSha256:L+"/deploy-production-host",nodeSha256:fs.realpathSync("/usr/bin/node"),
  unitSha256:"/etc/systemd/system/servora-med.service",attemptModuleSha256:L+"/deployment-attempt.mjs",
  dbGuardModuleSha256:L+"/deployment-db-guard.mjs",reconciliationModuleSha256:L+"/migration-reconciliation.mjs",
  controllerModuleSha256:L+"/deployment-controller.mjs",timeModuleSha256:L+"/trusted-time.mjs",
  timeConfigSha256:"/etc/chrony/chrony.conf"};
  for(const[k,f]of Object.entries(s)){const h=c.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  console.log((h===p[k]?"OK ":"DRIFT ")+k)}'
  ```

- For a package-managed binary, verify the new bytes against the signed
  package before pinning them in a transition. Compare the apt index `SHA256`
  with the cached `.deb`, extract the binary from the `.deb` and compare it with
  the live file, and run `dpkg -V <package>`.
- Stop every normal release while any contract shows `DRIFT`. Resolve the
  infrastructure mismatch before retrying, even with no migration pending.

### GitHub Environment configuration

Repository settings must create an environment named `production` and configure
the required reviewers before the workflow is considered production-ready.
Configure the following names only; values remain in the protected GitHub
Environment and are never committed:

```text
Secrets:
SERVORA_PROD_HOST
SERVORA_PROD_SSH_USER
SERVORA_PROD_SSH_KEY
SERVORA_PROD_KNOWN_HOSTS

Variables:
SERVORA_PROD_FQDN
```

`SERVORA_PROD_SSH_KEY` is the `servora-deploy` private key, not a root key.

### Attempt-bound route (recovery and special releases only)

Since OPS-DEPLOY-002 the workflow no longer uses this route. It remains
available to an operator running `ops/deploy-production.sh --attempt-id` locally
for R4 forward recovery or a release that deliberately needs a root grant.
The rest of this section describes that route.

For this special route, obtain a separate root-owned approval and a
prebuilt Linux/amd64 archive for the exact release. The steps below use
GitHub CI evidence for current main. Local evidence is a separately
attested alternative when hosted runners are unavailable. Never reuse an
older SHA's CI or package.

The `server` check requires `server-checks`, six balanced Vitest shards and
`platform-postgres-acceptance`. On hosted runners, `ops/ci/start-hosted-postgres.sh`
pulls the same pinned PostgreSQL 17 Alpine digest from ECR or Docker Hub after
checkout (two rounds, 60 seconds per pull). To refresh it, verify that both
registries serve the same digest for `postgres:17-alpine` before updating the
script. Both platform databases share the image and have separate volumes.
Failed pulls or health checks block the job.
Each shard runs serially against its own PostgreSQL 17 service. The gate verifies
all shard results against independently discovered files for the exact commit.
Reports are bound to the workflow run, and partial reruns use the latest report
for each shard in that run. The timing weights in `ops/ci/server-vitest-weights.json`
are the median per-file Vitest durations from the shard logs of 10 successful
hosted CI runs (CI-OPT-001, 2026-12-14). Newly discovered files are included
with a default weight. Before each `apt-get update` (shellcheck, systemd, the
PostgreSQL 17 client and every Playwright `--with-deps` install, including the
production deploy's), `ops/ci/apt-ubuntu-sources-only.sh`
moves runner-image sources that are neither the Ubuntu archive nor PGDG aside
and sets bounded apt retries, so an unused third-party repository (for example
a 403 from `packages.microsoft.com`) cannot fail the job.

For mirror diagnostics, `PLAYWRIGHT_APT_DOWNLOAD` records elapsed seconds,
exit status and whether Azure was demoted on each prefetch attempt.
`REMOTE_MAIN_MISMATCH` identifies a package blocked because main moved.
Check the newer main run. The superseded run still fails and publishes no package.

After the three mandatory GitHub CI jobs succeed on `push/main`, the
`release-package` job builds and verifies the exact-SHA Linux release archive,
then publishes the immutable-name Actions artifact
`servora-med-release-<sha>` containing
`servora-med-<sha>.tar.gz` and its `.sha256` sidecar. That job is
**not** a production deployment and does not contact the VPS. A successful
previous run without `release-package` (for example, the original 061 merge
CI) cannot authorize an attempt-bound GitHub artifact.

The release approver independently obtains the exact successful CI run ID,
downloads the release artifact, verifies the sidecar and its SHA-256, and
calculates the deterministic CI evidence digest using the *same checked out
release SHA*. The receipt binds the run ID, attempt number, commit SHA,
push/main identity and every completed successful job, including the package job:

```bash
SHA=<exact-40-character-main-SHA>
CI_RUN_ID=<exact-green-push-main-CI-run-id>
gh run download "$CI_RUN_ID" --name "servora-med-release-$SHA" --dir "$REVIEW_DIR"
gh run view "$CI_RUN_ID" \
  --json databaseId,attempt,headSha,headBranch,event,status,conclusion,workflowName,jobs \
  | node ops/scripts/github-ci-evidence.mjs --sha "$SHA" --run-id "$CI_RUN_ID" --require-package
```

The resulting 64-character digest is the **real GitHub CI manifest SHA-256**
supplied as `ciManifestSha256` to the separately reviewed
`issueRootApproval(fields, ttlMs)` administrator operation. It is a canonical
hash of verified GitHub run metadata, **not a local-CI bundle**, forged receipt,
cryptographic GitHub signature, or permission to self-issue approval. The
administrator must also independently validate artifact, predecessor release,
target catalog, host profile, scopes, live host state, and Trusted Time before
issuing the sealed approval. Nothing in the workflow creates, renews or
relaxes the host approval or bypasses Chrony/NTS/TT-A bootstrap.

Only *after* a genuine root approval exists, run `ops/deploy-production.sh
--sha <sha> --ci-mode github --ci-run-id <run> --artifact <archive>
--attempt-id <uuid> (--allow-migrations | --forward-recovery)` from a clean exact
main checkout (Node 22, `GITHUB_TOKEN` from `gh auth token`, the
`servora-deploy` key file and pinned known_hosts). The approval is issued
separately for that exact SHA/catalog/CI/artifact and is never created or
extended by the runner, which enforces:

- current canonical SHA and clean source, exact green `push/main` CI;
- pinned CI run ID and `release-package` job; deterministic CI digest equal
  to the root approval projection;
- package SHA-256/sidecar and source SHA equal to the same approval;
- actual root-owned approval and attempt preflight **before** artifact transfer;
- existing host time/profile, migration catalog, predeploy/postdeploy backup,
  health and browser checks.

Stop this attempt if any condition fails. Never substitute fabricated
evidence or fall back to normal deployment to bypass an outstanding attempt.

For an attempt-bound deploy the host requires `--allow-migrations` even
when the catalogs match. The root approval limits the exact catalog and
an identical catalog applies zero SQL. TT-A, admission windows and start
budgets still apply. For [forward recovery](r4-forward-recovery.md) use
`--forward-recovery` without `--allow-migrations`. On the normal workflow
the migration checkbox never selects this special route.

The separate `67d3318` installed-OLD cutover attestation
([B1-03](./b1-03-cutover-attestation.md)) is a one-time identity/plan record
for the missing-original-artifact case only. It is not a workflow input, not a
substitute for the genuine root approval, and this workflow change added no
second deployment mode for it.

**Historical migration 061.** The run for `3287ded4...` lacked the release
artifact. Its B1 Trusted Time and B3 privileged-module issues belonged to
that transition. Use the exact candidate's evidence and actual host state
for current releases.

### Local-first operation (when GitHub-hosted runners are unavailable)

GitHub remains the source repository and PR/review platform, but GitHub
Actions is no longer a mandatory dependency for verified development or
production deployment. The same mandatory check coverage is executed locally. Local results use
an explicit operator-trust policy; their authenticity assurance differs
from GitHub-hosted CI.

Local CI:

```bash
ops/local-ci/run.sh --sha <40-character-sha>
```

reproduces the `.github/workflows/ci.yml` contract in Colima Docker (Ubuntu
`node:22` containers + `postgres:17` service) and writes a hash-bound evidence
bundle to `~/.local/share/servora-med/evidence/<sha>/` containing
`manifest.json`, `report.md` and per-check logs. Verify any bundle with:

```bash
ops/local-ci/verify-evidence.sh --evidence-root <root> --sha <sha> [--tree <tree>]
```

Local evidence acceptance requires manifest schema 2: all existing 27 checks
PASS **and** independent `cleanup.result=PASS`. The EXIT trap finalizes
`manifest.cleanup` under the CI lock with the mode and SHA-256 hashes of
`logs/aux/cleanup.log` and `logs/aux/cleanup.status`. Missing, invalid, changed
or failed cleanup evidence is refused, even if the runner retained test exit
zero. Intentional `--keep-containers` is accepted as mode `keep-containers`;
it records deliberate retention rather than claiming removal. A daemon
identity mismatch blocks evidence acceptance in either mode. The original
test result and gate count remain unchanged. Both explicit and default local-evidence
selection use this verifier; neither can bypass cleanup acceptance.

Schema-1 bundles are preserved for historical review but refused by the new
verifier; rerun the exact authorized source for schema-2 evidence. Do not
retrofit a cleanup PASS into old packages. See the
[resource recovery runbook](./local-ci-resource-recovery.md).

The server container grants its non-root node group log-directory access
while retaining the host owner for cleanup. A cross-UID acceptance test covers
UID 501 and root. The browser container uses a bounded 65536 descriptor budget
to avoid inheriting Colima's 1024 soft limit.

Unexecuted checks are recorded `ABSENT`/`NOT_RUN` and fail verification; they
are never reported as passed. Exception policy A applies: there are no
production exceptions — every mandatory check must PASS, and no reason string
can mark a failed check acceptable. Do not represent local validation as
GitHub Actions success.

Trust model (explicit, no PKI): the verifier establishes evidence file
integrity (recomputed log hashes) and exact Git source identity (SHA/tree
binding, re-resolved from the live repository and origin/main at deploy
time). It does not establish execution provenance: a self-consistent bundle
proves internal consistency only and is always described as
`local-operator-attested`, never as independently authenticated (any other
provenance claim is refused). Reproducibility is the backstop — anyone can
re-run `run.sh` on the same SHA and must obtain the same per-check outcomes.
Local evidence is accepted only under the single-operator trust policy,
with separate human PR review and exact-SHA verification or rerun when
needed. Hashes cannot prove that tests actually executed. Deployment
authorization is independent of the bundle: possession of the production
SSH key plus the pinned known_hosts identity.

Local production deploy keeps the same safety chain with an explicitly
selected CI mode:

```bash
eval "$(ops/local-ci/load-prod-env.sh)"   # 0600 ~/.config/servora-med/prod.env
ops/deploy-production.sh --sha <main-sha> --ci-mode local --evidence <bundle-or-manifest>
```

Local mode re-verifies the evidence bundle fail-closed (SHA/tree binding, log
hashes, required checks, Linux compatibility incl. a real linux/amd64
production install+import) instead of consulting GitHub CI.
`--ci-mode github` (default) preserves the previous behavior for restoration.
An explicitly selected missing, empty or symlinked evidence path is refused;
only an omitted `--evidence` option selects the default evidence root.
There is no `--skip-ci`, `--force` or `--unsafe` bypass. `mkdir` plus an
exclusive (`O_EXCL`, bash noclobber) creation of the `pid` claim acquires the
local deployment lock; mkdir's exit status alone is not trusted, because
uutils coreutils mkdir (Ubuntu 26.04 default) can report success for a
directory a concurrent racer created. Any pre-existing lock path, including an
empty claim-less directory, is checked before mkdir. Every existing lock is rejected,
including stale or malformed claims; there is no automatic rename/remove
recovery. Normal release requires an exact owner claim. Remote serialization
remains host-helper owned. Local mode requires neither `gh` nor `jq`;
GitHub CI mode retains those requirements when consulting hosted results.

Supervised stale-lock recovery (never run while a deployment may be active):

1. Suspend every local/automated deployment launcher and prevent new starts
   for the entire inspection and recovery interval. A dead PID alone is not
   sufficient: an interrupted local controller may have a remote phase in flight.
2. Inspect the lock path and its `pid` claim. Verify with `ps`/`pgrep` that no
   `ops/deploy-production.sh`, associated SSH/SCP controller, or local-CI
   process is active. Separately have the authorized host operator confirm
   no host deployment helper, backup/migration/activation phase or remote
   deployment lock is active. Do not recover when that state is unknown.
3. With launchers still suspended, remove only the inspected `pid` file and
   use `rmdir` on the lock directory. Inspect unexpected contents; do not use
   recursive deletion. The paths are the fixed machine-wide
   `/tmp/servora-med-production-deploy.lock` and, for CI only,
   `${TMPDIR:-/tmp}/servora-med-local-ci.lock`.
4. Resume launchers only after the directory is gone. Keep an operator
   record of the inspected claim, process checks and recovery.

Local CI arms owner-verified cleanup immediately after acquisition. Each run
creates uniquely named Docker resources and a temporary source export;
cleanup removes only successfully created resources belonging to that run.
Unknown lock ownership preserves resources for inspection. Evidence logs are
retained. Server/web chain exit codes are captured; failed and unexecuted
checks are recorded as `FAIL`/`ABSENT`, and manifest generation still runs
with an overall `FAIL` and nonzero runner exit. Repository identity contains
only the non-secret host/owner/repo, never the raw origin URL.

`ops/local-ci/required-checks.txt` is the authoritative mandatory-check list.
Assembler, verifier, runner helpers and test fixtures consume it; tests require
an executable dispatch producer for every mandatory ID. Unknown, duplicated,
missing, failed or skipped mandatory checks cannot authorize deployment.

Credential provisioning (owner action, once): create
`~/.config/servora-med/prod.env` (`chmod 600`, never committed) with
`KEY=value` lines for `SERVORA_PROD_HOST`, `SERVORA_PROD_SSH_KEY_FILE`
(absolute path to an operator-owned 0600/0400 OpenSSH key file — a multiline
private key must never be embedded in this file), `SERVORA_PROD_FQDN`, and
either `SERVORA_PROD_KNOWN_HOSTS` (pinned entry) or
`SERVORA_PROD_KNOWN_HOSTS_FILE`; confirm with
`ops/local-ci/load-prod-env.sh --check`. File-backed known_hosts must be a
regular non-symlink file owned by the current operator or root, with no
group/other write bits and valid pinned entries. These checks run both during
loading and immediately before SSH/SCP use. Evaluating loader output first
unsets credential alternatives, then exports only validated selected values.
Private keys are never printed,
committed, or logged. If GitHub Actions capacity returns, prefer
restoring hosted runs; local evidence remains valid for its exact SHA.
`SERVORA_PROD_KNOWN_HOSTS` is an independently verified pinned entry; the
workflow refuses `StrictHostKeyChecking=no` and never runs a blind runtime
`ssh-keyscan`. Temporary key files are mode `0600` and removed on exit; the
`servora-deploy` account is the only accepted SSH user (root is refused).

### Host bootstrap boundary

The source gate does not mutate the VPS. Before the first unattended run, an
operator must install the reviewed host helper as a root-owned fixed-purpose
program and grant `servora-deploy` only that helper. This is the explicit
`HOST_BOOTSTRAP_REQUIRED=YES` boundary; it is not a broad shell or
`systemctl` permission:

```bash
sudo install -d -o root -g root -m 0755 /usr/local/libexec/servora-med
sudo install -o root -g root -m 0755 \
  ops/scripts/deploy-production-host.sh \
  /usr/local/libexec/servora-med/deploy-production-host
```

OPS-004 also changes the root-owned backup trigger-provenance contract. Before
the first deployment containing host observation publishing, the same reviewed
checkout must be used to install every load-bearing file; mixing versions is
not supported:

```bash
sudo install -o root -g root -m 0755 \
  ops/scripts/predeploy-backup-launcher.sh \
  /usr/local/libexec/servora-med/predeploy-backup-launcher

sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-backup.service \
  /etc/systemd/system/servora-med-backup.service
sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-backup.timer \
  /etc/systemd/system/servora-med-backup.timer
sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-predeploy-backup@.service \
  /etc/systemd/system/servora-med-predeploy-backup@.service
sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-postdeploy-backup.service \
  /etc/systemd/system/servora-med-postdeploy-backup.service
sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-backup-manual.service \
  /etc/systemd/system/servora-med-backup-manual.service

sudo systemctl daemon-reload
sudo systemctl enable --now servora-med-backup.timer
```

The protected `/etc/servora-med/servora-med-backup.env` must contain exactly
one normalized writer path before this bootstrap is considered complete:

```text
BACKUP_OBSERVATION_PATH=/var/lib/servora-med-backup/observation-v1.json
```

The deploy preflight rejects a symlink, ownership/mode drift, or any byte-level
content drift in the scheduled service, timer, predeploy template/launcher,
postdeploy service, or manual service. In particular, the installed call sites
must preserve `--trigger=scheduled`, `--trigger=predeploy`,
`--trigger=postdeploy`, and `--trigger=manual`; the pre-OPS-004 scheduled unit
with an argument-less `ExecStart` is not compatible. `sync` is also a required
host command because an observation is not reported as successfully written
unless its file and rename durability boundaries complete.

The writer flushes the complete temporary file before rename, then flushes the
state directory after rename. A directory-flush error necessarily occurs after
the atomic rename, so the complete new JSON may already be visible in the live
filesystem even though crash durability is unproven. That operation still exits
non-zero and fails the backup; operators must not interpret the visible file as
a successful durable write solely from that failed invocation.

This host bootstrap only enables backup observation **publishing**, which is a
deployment prerequisite. Public-health provider activation is a later,
separately authorized application configuration change. Do not make that
cutover as part of this bootstrap. When the separate gate is approved, set the
application environment (not the backup environment) to:

```text
BACKUP_PROVIDER=host-observation
BACKUP_OBSERVATION_PATH=/var/lib/servora-med-backup/observation-v1.json
```

Until that approval, keep the existing `BACKUP_PROVIDER` selection unchanged;
merely configuring the writer path does not activate the public-health reader.

The helper's sudoers entry must be reviewed on the host and limited to
`/usr/local/libexec/servora-med/deploy-production-host` (with validated
arguments). Do not grant `NOPASSWD: ALL`, arbitrary `systemctl`, arbitrary
shell, or wildcard destructive filesystem access. Verify the installed
reviewed backup files before enabling the new rule; any byte-level drift stops
deployment at the corresponding host-contract preflight.

The helper stages `/opt/servora-med/releases/<sha>` without overwriting an
existing SHA directory, verifies the transferred archive checksum and every
release boundary, applies only the targeted Caddy read ACL for `web/dist`, and
keeps `/opt/servora-med/current` as the sole live pointer. It never performs a
`git pull` on the VPS and never packages `.git`, `host.md`, environment files,
credential/password artifacts, business-data manifests, database dumps, or
temporary metadata.

The artifact checksum sidecar is a single canonical text record:

```text
<64 lowercase hexadecimal digest>  <exact artifact basename>
```

The runner and root helper parse this record before verification. Absolute or
slash-containing paths, traversal, multiple records, extra tokens, malformed
digests, and device/FIFO targets are rejected with
`ARTIFACT_CHECKSUM_SIDECAR_INVALID`; the sidecar cannot select a different
verification target. Temporary-password, credential, onboarding-manifest, and
production-mapping artifacts are excluded by explicit data-file/name rules;
legitimate source files such as `credentials.ts` are not excluded by a generic
glob.

The manual runner also requires an exact source tree before any build starts:
tracked/index cleanliness is checked globally, and untracked files under the
server/web build inputs or packaged `ops/` tree fail with
`SOURCE_TREE_NOT_EXACT`. Unrelated root notes and generated `.codebase-memory/`
state remain preserved because they are outside those inputs. The runner never
deletes, cleans, stashes, or resets a worktree.

### Migration, rollback, and backup policy

The platform preparation build is unmarked and uses the existing database
account and helper for normal deployment, hotfix and R4. The 079/080 R4
database guard prerequisite below still applies. The separate
[platform activation design](platform-db-access.md#separate-activation-design)
has its own approval and host qualification.

Normal Production Deploy passes `--allow-migrations` only when the operator
selects `allow_migrations`. After the predeploy backup, the helper compares
production `schema_migrations` with the candidate's ordered catalog.

- `EXACT` applies zero SQL.
- `PREFIX_WITH_PENDING` permits only the remaining candidate migrations
  through `dist/db/migrate.js`. Without explicit permission the normal route
  stops with `PENDING_MIGRATIONS_REQUIRE_EXPLICIT_AUTHORIZATION` before
  service stop. A separately selected [attempt-bound deploy](#attempt-bound-route-recovery-and-special-releases-only)
  requires both explicit scope and the approved catalog.

`DIVERGENT`, `DATABASE_AHEAD`, `DUPLICATE_HISTORY`, and `INVALID_CATALOG` states always stop,
even when migrations are explicitly allowed. The helper records aggregate organization,
admin, staff, customer, product, job, and demo-data counts before and after the
runner and fails if they move unexpectedly. No arbitrary SQL or automatic
database restore is available.

The `demo_data` invariant key is kept for compatibility with recorded attempts
and the three key lists (`DECISIONS.md` DATA-001 B-D1). Its query works on both
schema sides: it counts legacy demo rows only while `demo_datasets` exists and
returns 0 otherwise, so once migration `080_demo_data_retirement` has dropped the
demo schema the before/after value is 0 and cannot move.

The normal route loads the guard from the candidate release. The R4
`forward-recovery` and `pre-migration-abort` phases instead run the root-installed
`/usr/local/libexec/servora-med/deployment-db-guard.mjs`. A guard older than
DATA-001 slice B reads `demo_datasets` and, after 080, stops fail-closed with
`RECOVERY_DATABASE_PROBE_FAILED` at its invariant read. Before releasing slice B,
the root-installed guard must therefore be replaced with the slice B guard through
the separately authorized root bundle installation and host profile re-seal
(`dbGuardModuleSha256`). Evidence: `docs/evidence/demo-retire-b/operations/r4-host/`.
The bounded tool for that step is the one-time
[`db-guard-transition`](../../ops/recovery-tools/README.md#r1-db-guard-transition):
copy the wrapper, its module and the staged guard to a root-only directory, run
`--check` (read-only), then apply once. The read-only rehearsal and the apply each
need their own owner authorization.

This runbook does not assert the current live production schema. The
deploy-time read-only comparison is authoritative, and derives the pending
set from the candidate release's `MigrationCatalog`. No fixed current target
is embedded here, and operators must not copy a concrete migration version
from this runbook. Conceptually:

- an exact ordered prefix → the remaining ordered `MigrationCatalog` set is pending
- an exact catalog match → no pending migration
- a non-prefix, ahead, duplicate, or otherwise divergent history → deployment stops

**Before dispatching a change to persisted state or its meaning**, verify
the previous release can read the candidate's
persisted data and start with its module and audit rows. A startup takeover
can write new keys even when zero migrations run. Rehearse the transition
with representative state in isolation. If the previous binary cannot
safely resume work, stage a compatible release first. Never delete rows,
downgrade the schema or restore env authority to make rollback succeed.

On the normal route, a confirmed zero migration count allows an automatic
application switch back on startup, health, release identity or browser
smoke failure. The deployment still fails. Applied migrations preclude
automatic rollback. Treat an unknown count as unresolved. For an
attempt-bound smoke failure preserve the attempt and follow R4 recovery
(`MANUAL_REQUIRED_ATTEMPT_FENCED`). No route automatically restores the DB.
A healthy release with a failed postdeploy backup reports
`LIVE_BUT_POSTDEPLOY_BACKUP_FAILED` and stays live.

For a release containing the SCH-001 addendum's released-reservation predicate
(RESCUE-004/A), that automatic switch happens after candidate ingress, so it is
not the SCH-001 §7 rollback path. Decide the manual pre-dispatch gate in
[rescue-004a-rollback-reconciliation.md](./rescue-004a-rollback-reconciliation.md):
independently verified write quiescence (blocked ingress + drained in-flight
write paths/workers retained across activation, smoke, and any old-service
restart) with pre-rollback read-only inventory and operator-only reconciliation
to zero, or a separately authorized attempt-bound R4 route
(`MANUAL_REQUIRED_ATTEMPT_FENCED` on smoke failure) when writers cannot be
fenced; otherwise keep the candidate on production HOLD. The deploy code is
unchanged; this is an operational gate.

#### Recovering from `LIVE_BUT_OBSERVATION_STATE_FAILED`

The run fails with `reason=LIVE_BUT_OBSERVATION_STATE_FAILED` (host line
`OBSERVATION_STATE_FILE_CONTRACT_INVALID`, runner line
`POSTDEPLOY_OBSERVATION_HINT=…`) when the release is live and healthy and the
postdeploy dump was written and verified, but the observation state does not
carry the postdeploy freshness proof the host helper requires. Nothing is
rolled back. `/var/lib/servora-med/deploy/<sha>.state` stays at
`postdeploy=not_run`. Public backup health evaluates local freshness and the
established scheduled baseline independently. A later backup can restore local
freshness, and an established scheduled baseline from an earlier boot requires
a fresh, verified scheduled run.

Root cause observed on 2026-11-24 (runs 45367120236 and 45370383361, SHA
505fa20, read-only host inspection): the socket-activated collector
`servora-med-time-evidence@.service` runs about nine `systemctl`/`chronyc`
subprocesses inside a fixed 2000 ms budget (`RuntimeMaxSec=3`). Under deploy
load (release extract, service restart, pg_dump) it exceeded that budget and
exited `status=1` on every call for about two minutes. Outside the deploy
windows the same socket succeeded every time. The writer's single before-dump
sample therefore returned `TRUSTED_TIME_UNKNOWN`, which left `latestAttemptTime`
and `latestVerifiedProof` null. The NTS quorum was not the cause: two of three
sources still allow a sample.

The backup writer now backs off on an unknown sample (waits of 5, 15, 30, 60 and
90 s, six attempts, about 200 s) so that it samples after the load settles.
With the fix, this failure means trusted time stayed unknown for that whole
window, or that another contract field did not match. The proof requirements,
the collector budget and the `nts-quorum-v1` source policy are unchanged.

1. Diagnose read-only, as root on the host:

   ```bash
   journalctl -u servora-med-postdeploy-backup.service --since -2h | grep backup-observation
   journalctl -u 'servora-med-time-evidence@*' --since -2h | grep -E 'status=|Deactivated|Failed'
   chronyc -N sources
   chronyc -N authdata
   ```

   `backup-observation: TRUSTED_TIME_UNKNOWN sample=<before|after> attempts=<n>`
   confirms the trusted-time cause. Collector exits with `status=1` only during
   the deploy window point to load. Collector failures that persist while the
   host is idle, or fewer than two reachable `NTS` sources (`time.cloudflare.com`,
   `bevtime1.metrologie.at`, `1.ntp.ubuntu.com`), are a time-infrastructure
   incident: stop and investigate. If no `TRUSTED_TIME_UNKNOWN` line is
   present, stop and investigate the contract mismatch before rerunning.
2. Never edit `observation-v1.json` or `<sha>.state` by hand. Never copy or
   synthesize a time proof, and never relax the chrony configuration, the
   collector budget or the installed units to pass the gate.

##### Normal Production Deploy recovery

Use this path for a normal deployment once the host is idle and R4 attempt
ownership and activation barriers are clear. If `main` still points to the live
release and that release contains the writer backoff, rerun the failed Production
Deploy workflow or dispatch it again on `main`. A rerun of a release without the
backoff reproduced the failure on 2026-11-24 (run 45370383361). If the live
release lacks the backoff or `main` has moved on, use the normal deployment
procedure for the newer `main` containing the fix. The runner rejects a stale
SHA with `REMOTE_MAIN_MISMATCH`.

A same-SHA rerun re-verifies the already-staged bytes
(`RELEASE_STAGE=EXISTING_BYTE_IDENTICAL`), takes a new predeploy backup, checks
the migration catalog, and reactivates the same release with a brief restart.
It then runs health and browser smoke checks and takes one new postdeploy
backup. Use the normal migration authorization rules if the catalog reports
pending migrations. A passing rerun ends with `postdeploy_backup=PASS` and
writes `postdeploy=success`. The rerun records the current release as
`old_release`, so that same release is its automatic rollback target.

##### Attempt-bound (R4) recovery

If the failed deploy used an attempt ID or the host has a pending R4 attempt or
activation barrier, preserve the owning attempt and its evidence. The normal
deploy path rejects pending R4 ownership with `RECOVERY_ATTEMPT_PENDING`. A
failure after `POSTDEPLOY_BACKUP_INTENT` can leave the dump without a sealed
postdeploy receipt. The controller reports
`POSTDEPLOY_BACKUP_AMBIGUOUS_OPERATOR_REVIEW_REQUIRED` on re-entry at that
checkpoint. Follow [R4 smoke, backup and observation](r4-forward-recovery.md#smoke-backup-and-observation)
for operator review and recovery on the owning attempt before any further
backup, deploy, or rollback action.

A larger collector budget would remove the load sensitivity itself. It is not
part of this change, because the collector runs from the hash-pinned
forward-tools copy (`/usr/local/libexec/servora-med-forward-tools/<manifest>/trusted-time.mjs`
through the `90-servora-forward-time.conf` drop-in), and the reader unit hash is
pinned in `trusted-time.mjs`. Changing either needs a separately approved
forward-tools install on the host.

The deployment path contains no personnel/customer importer, seed, demo-data,
or admin-bootstrap invocation. No business-data import occurs during
deployment; onboarding remains a separate, operator-authorized workflow.

The R2 remediation changes the reviewed root helper source. `HOST_BOOTSTRAP_REQUIRED=YES`
therefore remains in force: the installed root-owned helper must be updated by
a separate, one-time host bootstrap before the first automated run of this
contract. The deployment detects a mismatch between the installed helper and
the staged candidate and fails closed; it never self-updates the privileged
helper.

For a local contract-only check (no network, SSH, or production contact):

```bash
bash ops/deploy-production.sh --check
```

The deployment safety suite executes isolated checksum, migration, source
purity, artifact, backup-order, activation/rollback, and postdeploy-failure
fixtures without contacting production:

```bash
cd server
npx vitest run tests/production-deploy-automation.test.ts
```

An authorized operator may run the normal entrypoint manually from a clean
`main` checkout after exporting the protected names above:

```bash
bash ops/deploy-production.sh --sha <40-character-main-sha>
# only when explicitly approved:
bash ops/deploy-production.sh --sha <40-character-main-sha> --allow-migrations
```

### MOD-005 outcome review transition

For [MOD-011 Core](mod-011-core-admission.md#compatibility-sequence),
require the accepted bridge build as the previous release even with zero
migrations. Check [reservation expiry during fallback](mod-011-core-admission.md#interrupted-writer-during-fallback) before dispatch. The original takeover guidance below is historical.

The [V3](../backlog/2026-12-12-outcome-review-v3/runtime.md) and
[PM](pm-runtime.md) bridge sequences apply to their respective first
takeovers. Once both rows exist, evaluate **both** against the rollback
target. The original V3 runtime predates PM registry support. After an
operator change, the corresponding bridge rejects the changed version
even if the original boolean is restored. Verify state and audit after
deployment or restore. Leave legacy env values intact.

Follow the [MOD-009 compatibility check](mod-009-core-admission.md#rollback-and-restore)
for partial restores. A runtime that accepts intact PM and V3 records
can still reseed a missing row if only operator changes survive. Keep
such data out of normal deployment and automatic rollback.

### MOD-002 operator first grant

Migration 074 creates the installation operator and module-state tables
(see [SERVORA_MED_SCHEMA_DRAFT.md](../../SERVORA_MED_SCHEMA_DRAFT.md) §8.1).
If 074 is pending, select `allow_migrations` under the migration policy above.
Once applied, 074 alone requires no further migration permission.

The original 074 release initialized Overview from
`OVERVIEW_DASHBOARD_ENABLED` on first start. From the MOD-011 bridge
onward, startup requires existing module rows. For a new database only,
follow [Core provisioning](mod-011-core-admission.md#new-installations).
Overview and Messaging retain their one-time environment defaults and
operator controls. Never use provisioning to fill gaps after restore.

After the deployment is healthy, the owner grants the first operator over the root
channel. Each run needs explicit owner approval. The CLI reads only `DATABASE_URL`
and does not load the application configuration. Run it from the release's `server`
directory; `npm run operator:prod -- <command>` is the same entrypoint.

```bash
cd /opt/servora-med/current/server
DATABASE_URL="<production database URL from the protected host source>" \
  node dist/db/operator-cli-main.js grant --email <operator-email> --name "<operator name>"
```

- The password is never accepted in argv or from the environment. On an interactive
  root terminal, omit `--password-stdin`: the CLI asks twice without echo. An empty
  answer generates a password, printed once on that terminal.
- Non-interactive runs use `--password-stdin` and supply the password on stdin from a
  protected source.
- `grant` on an active account fails with `OPERATOR_ALREADY_ACTIVE`. A revoked or
  restore-reset account is reactivated and always receives a new password.
- Check the result with `node dist/db/operator-cli-main.js list` (read-only). Each
  `grant`, `reset-password` and `revoke` writes an `operator_audit_events` row with
  actor `HOST_CLI`, in the same transaction as the change.

## Legacy `deploy-release.sh` reference (historical)

This section is retained only for historical/compatibility context for older
host installations. It is not the current production deployment path and must
not be used as the preferred deployment command. Current deployments use
`ops/deploy-production.sh` through the manually approved `Production Deploy`
workflow described above.

**Do not execute the command block in this historical section for current
deployments.**

Migration **must** run from the **new release directory**, never from the still-active
`current` symlink. The older helper invocation is retained below only as a
legacy reference:

```bash
sudo SHA=<git-sha> SERVORA_FQDN=app.example.com \
  ENV_FILE=/etc/servora-med/servora-med.env \
  /opt/servora-med/releases/<git-sha>/ops/scripts/deploy-release.sh
```

Use the exact 40-character lowercase SHA in both `SHA` and the executable
path. The helper starts `servora-med-predeploy-backup@<sha>.service`; that
unit invokes a root-installed, fixed-path launcher which independently
validates the systemd instance and then executes only
`/opt/servora-med/releases/<sha>/ops/scripts/backup-postgres.sh` as
`servora-med`. Install the launcher and unit before the first deployment:

```bash
sudo install -d -o root -g root -m 0755 /usr/local/libexec/servora-med
sudo install -o root -g root -m 0755 \
  ops/scripts/predeploy-backup-launcher.sh \
  /usr/local/libexec/servora-med/predeploy-backup-launcher
sudo install -o root -g root -m 0644 \
  ops/systemd/servora-med-predeploy-backup@.service \
  /etc/systemd/system/servora-med-predeploy-backup@.service
```

The historical operator invocation is intentionally narrow: use the exact command above
with `sudo env`/`sudo SHA=...`; never add `ALL=(ALL) NOPASSWD: ALL` or an
operator-controlled arbitrary release-root override to sudoers. If a host
sudoers rule is required, it must point to a separately reviewed, root-owned
fixed wrapper and constrain the allowed environment/arguments. This repository
does not mutate sudoers.

`SERVORA_FQDN` is **required** — deployment `health` (`https://${SERVORA_FQDN}/api/health → 200`) is mandatory and the script fails preflight **before** stopping the service or migrating if `SERVORA_FQDN` is empty. The script stores `SERVORA_FQDN` in its internal `FQDN` shell variable; do not set `FQDN` directly. No `migrate → schema-check → activate → restart → success` without verified health.

### Pre-deploy backup contract

The scheduled/operator backup unit (`servora-med-backup.service`) intentionally
follows the active `current` release. Deployment cannot use that unit before the
first activation because `current` is absent on a first deploy. The deployment
helper therefore starts the SHA-scoped template unit instead:

```text
servora-med-predeploy-backup@<sha>.service
→ /usr/local/libexec/servora-med/predeploy-backup-launcher <sha>
→ /opt/servora-med/releases/<sha>/ops/scripts/backup-postgres.sh
```

The template runs as `servora-med:servora-med`, uses the protected
`/etc/servora-med/servora-med-backup.env`, and never creates or depends on a
temporary `current` symlink. The backup remains mandatory for both first and
update deployments; a failure stops the sequence before service stop or
migration. Install `ops/systemd/servora-med-predeploy-backup@.service` before
using the deployment helper.

Equivalent expanded sequence (`set -Eeuo pipefail` semantics):

```bash
set -Eeuo pipefail
SHA="<git-sha>"
RELEASE_ROOT="/opt/servora-med/releases"
EXPECTED_RELEASE="${RELEASE_ROOT}/${SHA}"
NEW_RELEASE="${EXPECTED_RELEASE}"
ENV_FILE="/etc/servora-med/servora-med.env"
DEPLOY_SAFE_PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PATH="$DEPLOY_SAFE_PATH"

# 1) Pre-deploy backup — failure aborts (no further deploy steps)
systemctl start "servora-med-predeploy-backup@${SHA}.service"

# 2) Stop accepting traffic
systemctl stop servora-med

# 3) Keep deployment control state in the parent shell. The application env is
#    loaded only inside each release-node subprocess below.
run_release_node() (
  local entrypoint="$1"
  local app_env_file="$ENV_FILE"
  readonly entrypoint app_env_file
  set -a
  source "$app_env_file"
  set +a
  export PATH="$DEPLOY_SAFE_PATH"
  exec /usr/bin/node "$entrypoint"
)

# 4) Migrate using the NEW release binary only; subprocess loads application env
#    On failure: do NOT change symlink; restart previous service
if ! run_release_node "${EXPECTED_RELEASE}/server/dist/db/migrate.js"; then
  echo "Migration failed; current symlink unchanged" >&2
  systemctl start servora-med || true
  exit 1
fi

# 5) Verify schema compatibility from NEW release (read-only, no auto-migrate)
#    Must succeed before activation — proves pending=0, detects AHEAD/DIVERGED, catalog/config mismatch
if ! run_release_node "${EXPECTED_RELEASE}/server/dist/db/schema-check.js"; then
  echo "Schema check failed; current symlink unchanged" >&2
  systemctl start servora-med || true
  exit 1
fi

# 6) Switch release pointer only after successful migration AND schema check
ln -sfn "$EXPECTED_RELEASE" /opt/servora-med/current

# 7) Start application
systemctl start servora-med

# 8) Readiness + smoke
curl -fsS "https://${SERVORA_FQDN}/api/health"
# Expect: {"status":"ok"}
```

### Schema check (`npm run schema:check`)

```bash
# Development (tsx)
npm run schema:check        # tsx src/db/schema-check.ts (uses .env)

# Production (built artifact, NEW release)
node dist/db/schema-check.js
# or via script
npm run schema:check:prod
```

- **Read-only**: never migrates, never creates `schema_migrations`, never acquires migration lock.
- **Exit 0** only for `COMPATIBLE`; all other states (`BEHIND`/`EMPTY`/`AHEAD`/`DIVERGED`/missing table/`HEALTH_SCHEMA_VERSION` mismatch/catalog invalid/DB unavailable) → nonzero.
- **Operator messages** distinguish: `BEHIND`/`EMPTY` → `Run npm run migrate`, `AHEAD` → newer DB than release, `DIVERGED` → incompatible history, `missing schema_migrations` → explicit migration required.
- **Privacy**: never prints `DATABASE_URL`, credentials, or full config.

Do **not**:

- run migrate or schema check from `/opt/servora-med/current/...` before `ln -sfn` (must use NEW release artifacts)
- continue deploy after backup, migration, or schema-check failure
- put passwords on the command line
- run migrations on every process start (`start:prod` never migrates; deployment is explicit)

Deployment gates are complementary, not duplicated:

- **Deployment**: actively migrates (`migrate` → `schema:check`) then activates
- **Startup guard**: never migrates; refuses incompatible DB (`BEHIND`/`EMPTY`/`AHEAD`/`DIVERGED`/missing)
- **Readiness**: continuously reports incompatible DB as `503 unavailable`

Migration failure reality: runner is transaction-per-migration. If `030` and `031` succeed and `032` fails, the earlier migrations remain committed. Deployment must still stop and **not** activate the new release. No automatic rollback/down migrations are added.

### Rollback

These notes describe the retired legacy helper only. For current releases
follow the [migration and rollback policy](#migration-rollback-and-backup-policy),
including application data compatibility.

- Application: repoint `current` to previous release **only if** schema is still compatible with that release.
- Database: forward-only; no automated destructive rollback.
- If post-activation health fails, report failure per operations policy — automatic application/database rollback is a separate design decision.

## systemd

```bash
sudo install -o root -g root -m 0644 ops/systemd/servora-med.service /etc/systemd/system/
sudo install -o root -g root -m 0644 ops/systemd/servora-med-backup.service /etc/systemd/system/
sudo install -o root -g root -m 0644 ops/systemd/servora-med-backup.timer /etc/systemd/system/
sudo install -o root -g root -m 0644 ops/systemd/servora-med-backup-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable servora-med.service
sudo systemctl enable --now servora-med-backup.timer
# Do not enable servora-med-backup-worker until the BR5 production gate above is approved.
```

`EnvironmentFile=` paths are **required** (no optional `-` prefix). Missing env files fail the unit.

The pre-deploy template and its launcher are installed separately as shown in
the deploy section. The template runs as `servora-med:servora-med`; the
launcher is root-owned and is not writable by that service user.

### BR5 worker cutover checklist (documentation only)

This repository does not perform host activation. Follow the separately gated
G0–G10 sequence in
[`production-cutover-runbook.md`](./backup-recovery/production-cutover-runbook.md).
Real-R2 DR PASS, read-only host preflight, worker authorization, first verified
manual and scheduled backups, monitoring observation, and legacy retirement
are separate gates. Keep `BACKUP_WORKER_ENABLED=false`, the legacy timer,
`OFFSITE_COPY_HOOK`, and legacy monitoring unchanged until their respective
authorization points.

## Caddy

Example: `ops/caddy/Caddyfile.example`.
API responses use `Cache-Control: no-store`. Hashed Vite assets under `/assets/*` are immutable; SPA app-shell routes use `no-cache`.

### Static-file access ACL (Ubuntu VPS)

The reference release tree is intentionally `root:servora-med` with no broad
world-read permission. Caddy therefore needs a targeted POSIX ACL to traverse
the release parents and read only `web/dist`; do not add Caddy to the
`servora-med` group and do not use `chmod -R 755`.

One-time host prerequisite (official Ubuntu package):

```bash
sudo apt-get update
sudo apt-get install -y acl
command -v setfacl
command -v getfacl
dpkg-query -W -f='${Version}\n' acl
```

For every new release, after copying the immutable tree and before switching
`current`, apply only these explicit ACLs. There is deliberately no default
ACL on the releases root; this staging step must be repeated for each SHA:

```bash
SHA=<40-lowercase-hex-sha>
RELEASE_DIR="/opt/servora-med/releases/${SHA}"
test -d "$RELEASE_DIR/web/dist"
test ! -L "$RELEASE_DIR"

sudo setfacl -m u:caddy:--x /opt/servora-med
sudo setfacl -m u:caddy:--x /opt/servora-med/releases
sudo setfacl -m u:caddy:--x "$RELEASE_DIR"
sudo setfacl -m u:caddy:--x "$RELEASE_DIR/web"
sudo find "$RELEASE_DIR/web/dist" -type d -exec setfacl -m u:caddy:r-x {} +
sudo find "$RELEASE_DIR/web/dist" -type f -exec setfacl -m u:caddy:r-- {} +
```

Validate the positive static read and the negative secret/write boundaries as
the Caddy identity without printing file contents:

```bash
ASSET="$RELEASE_DIR/web/dist/index.html"
sudo -u caddy test -x /opt/servora-med
sudo -u caddy test -x /opt/servora-med/releases
sudo -u caddy test -r "$ASSET"
sudo -u caddy test ! -r /etc/servora-med/servora-med.env
sudo -u caddy test ! -w "$ASSET"
getfacl -p /opt/servora-med /opt/servora-med/releases "$RELEASE_DIR" \
  "$RELEASE_DIR/web" "$RELEASE_DIR/web/dist" "$ASSET"
```

This ACL gate changes neither Caddy routing/TLS nor application state. It does
not grant Caddy access to `server`, `node_modules`, `ops`, the application
environment, or any write path.

## Health

```http
GET /api/health
200 {"status":"ok"}           # plus safe backup evidence when worker health is wired
503 {"status":"unavailable"}  # otherwise — no infrastructure details
```

### Backup aggregate vs deployment backup gate

`/api/health` may report the backup aggregate as `status: unavailable` while
the BR5 worker remains intentionally disabled (`BACKUP_WORKER_ENABLED=false`).
This is an expected state under the current policy:

`/api/health` backup aggregate semantics, and how they relate to the
mandatory deployment backup gates:

- The aggregate reports `ok` only when at least one verified successful
  `backup_run` exists and worker/scheduler health pass; otherwise (or if its
  health query fails) it reports `unavailable`.
- When `BACKUP_WORKER_ENABLED=false`, missing worker/scheduler heartbeats do
  not by themselves make the backup aggregate `unavailable`: worker/scheduler
  health is treated as automatically healthy while the worker is disabled.
  The aggregate still requires the verified successful `backup_run`.
- Mandatory deployment backup success is separately proven by the deployment
  workflow itself (predeploy backup gate and the postdeploy backup summary,
  e.g. `postdeploy_backup=PASS`), and must be evaluated independently from
  this aggregate.
- Never infer "backup failed" solely from an aggregate `unavailable` when the
  worker is intentionally disabled. The BR5 worker activation gates in this
  runbook are unchanged.

## Verification status (repository vs operator)

| Claim | Status |
|-------|--------|
| Implementation verification (unit/integration/CI) | canonical main implementation and exact-head CI are verified; live host configuration and cutover remain operator gates |
| Disposable PostgreSQL backup/restore acceptance | covered by automated tests when `TEST_DATABASE_URL` is set |
| Disposable real-R2 FULL_DATA DR acceptance | **NOT EXECUTED** — dedicated acceptance credentials unavailable; never falls back to production credentials |
| Live host restore rehearsal record | **pending** operator |
| Offsite copy execution | **pending** operator hook |
| TLS/VPS cutover | **pending** operator |

## Non-goals

Docker/K8s, multi-region, HA, auto-deploy from CI, web-based production restore
or database cutover UI, and automatic database rollback.

### Attempt-bound migration and forward-recovery

Use [the normal migration policy](#migration-rollback-and-backup-policy)
when no attempt is pending and the change is a normal release. Only the
[special route](#attempt-bound-route-recovery-and-special-releases-only)
requires an attempt UUID and sealed approval. Follow [R4 forward recovery](r4-forward-recovery.md)
for the existing sealed candidate. Do not transfer or migrate it again.

## Issue #369 TT-A — proposed infrastructure/approval bootstrap boundary

The original TT-A proposal granted no production approval. It does not authorize installation, NTP configuration
changes, grant issuance, service restart, migration or deployment on production.
OPS-TT-001 and the R4 format-2 contract require separately reviewed administrator
provisioning of `trusted-time.mjs` alongside the existing fixed modules and an
updated profile binding its hash plus `/etc/chrony/chrony.conf`. Legacy profile,
grant and journal format 1 is refused; active legacy state must be reviewed and
preserved, never converted by rewriting timestamps.

The isolated configuration example is `ops/chrony/servora-med.conf.example`.
Chrony owns continuous synchronization; systemd-timesyncd must be inactive. UME
is public unauthenticated NTP, cross-checked with independent Cloudflare NTS. Both
sources must remain selectable (`*`, `+` or chrony's selectable-but-uncombined
`-`), with exactly one selected source. Loss, disagreement, stale reference,
excessive root distance/correction or unreadable local status denies new approval
authority. NTS certificate checks are never disabled. Two disagreeing sources
cannot identify the correct one: fail closed.

The runtime makes only bounded local monitoring queries and fixed kernel reads;
it never changes clock configuration or adds a periodic clock worker. Sync health
is not elapsed-time proof, and reboot cannot validate an old unconsumed grant.
TT-A left A3 backup freshness unresolved. See the TT-B transition below.

The deploy identity must not receive issuer/Node/shell/systemctl authority. The
root administrator's `issueRootApproval(fields, ttlMs)` API takes independently
reviewed identity/catalog/artifact/CI fields, captures actual target-host time and
seals a new UUID exactly once. It accepts no supplied issue/expiry/boot clock.
See `r4-forward-recovery.md` for publication confirmation and interruption rules.


## Issue #369 TT-B — observation v2 compatibility gate

OPS-TT-002 fixes the host backup freshness evaluator in source; it does not
activate production. Follow [observation v2 migration/release ordering](backup-recovery/host-backup-observability.md#9-tt-b-observation-v2-supersedes-v1-implementation-details-in-8).
V1 OLD writers cannot satisfy new fixed-root v2 seal binding, and OLD v1 readers
cannot read a canonical v2 observation. A normal release switch alone is therefore
insufficient for this first transition. Preserve state, exact v1 archive and
original root evidence; review coordinated provisioning/release order and rollback
compatibility before production approval. Never downgrade state or synthesize
BOOTTIME merely to pass health. Rebooted proofs yield UNKNOWN until genuine new
local and, once established, scheduled events prove freshness.
