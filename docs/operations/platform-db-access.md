# Platform database access for the 078 catalog

Platform access V1 separates the runtime login, the migration login and the
non-login schema owner. It is preparation for ENG-A2.1. The implementation is
limited to the existing 078 catalog and does not add a numbered migration.
Deploy, role activation and ENG-A2.1 still require separate authorization.

## Accounts and release contract

| Identity | Ownership and access |
| --- | --- |
| Runtime login | Existing API CRUD and sequence usage, read-only migration ledger, no schema or database ownership. No membership path to a privileged role. |
| Migration login | Separate database credential. Direct owner role membership with SET true, INHERIT false and ADMIN false. The runner checks the expected database, login and effective owner on the same backend that holds the advisory lock and executes the ledger and migrations. |
| Schema owner | NOLOGIN. Owns the database, public schema, application relations and pgcrypto extension. V1 has no automatic runtime grants on future tables. |
| Restore loader | Creates a new, fenced target and loads the archive using BR7. Owns the temporary target until its ACL is installed. |
| Platform access administrator | Separately authorized account that provisions roles, installs the explicit ACL, or seals a new BR7 target. It is not a runtime or migration account. |

The build emits `server/dist/db/platform-db-access.version`. BR7 checks this
file against the selected installed release content manifest, independently of
the migration head. An old release without a marker retains its legacy restore
path. A mismatch or an unknown marker fails closed. V1 checks the full
078 migration ledger and an explicit relation inventory before granting access.
Later history tables or guard functions require an updated release policy.

## Provisioning and verification

Use these commands in an independent PostgreSQL 17 instance for rehearsal.
PostgreSQL roles are shared by all databases in one cluster. Use unique,
synthetic credentials and a different cluster from any production database.

The operator CLI is `node server/dist/db/platform-access-cli.js <action>`.
Set `DB_SCHEMA_OWNER_ROLE`, `DB_MIGRATION_ROLE`, and `DB_RUNTIME_ROLE` to the
three intended distinct roles. Set `PLATFORM_DB_NAME` to the exact target
database for actions that use a database. Use `PLATFORM_DB_ADMIN_URL` as the
operator-only connection for provisioning, inspection and configuration. Supply
`PLATFORM_MIGRATOR_PASSWORD` and `PLATFORM_RUNTIME_PASSWORD` only for logins that
must be created. Existing passwords are left in place.

- **Clean bootstrap.** Run `bootstrap` to create the roles and a DB owned by the
  schema owner. Only the migrator is granted application database access at
  this stage. Run `migrate.js` with the separate migration env and
  `SERVORA_CONTROLLED_MIGRATION=1` and `MIGRATION_EXPECTED_IDENTITY` from the
  target's operator `inspect` output. Then run `configure` with
  `PLATFORM_PREVIOUS_OWNER` equal to the new owner. The runtime gains access
  only when the final ACL transaction commits.
- **Existing 078 transition.** Run `provision` to establish the role contract
  without creating a database. Capture the target's `inspect` output, exact
  ledger and verified backup. Stop writes under the established deployment
  fencing before `configure`, with `PLATFORM_PREVIOUS_OWNER` set to the
  observed legacy owner. The tool rejects unrelated objects in the ownership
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

The marked release uses a root-owned `0640` migration env file readable by
the separate, non-root `servora-med-migrate` OS user and inaccessible to the
`servora-med` API OS user. See the [migration env example](../../ops/examples/servora-med-migration.env.example).
The host helper runs migration with a cleared environment and obtains the
cluster/database identity independently from the verified runtime connection. The runtime env
holds `PLATFORM_DB_NAME` and the three nonsecret role names for verification.
It does not hold the migration credential. The existing pre-deploy backup,
exact/prefix ledger and explicit migration authorization gates remain in the
normal and R4 paths. The existing B1-02 and OPS-DEPLOY-002 host tool bytes and attestations stay
pinned to their historical versions. Generate the new reviewed host candidates
in a separate output directory before their independent host installation
review:

```sh
node ops/recovery-tools/stage-platform-db-access-host.mjs /path/to/new-staging-directory
(cd /path/to/new-staging-directory && sha256sum -c platform-host.sha256)
```

The staging tool checks the exact old inputs and resulting helper and R4
controller hashes. It writes candidate files only. Installing the candidates
and sealing the matching host profile requires its own authorization and
host runbook review before activating the marked release.

## BR7 and failure handling

For marked releases set the same three role names in the protected restore
environment and supply `RESTORE_PLATFORM_ACCESS_ADMIN_DATABASE_URL` separately
from `RESTORE_TARGET_DATABASE_URL`. Both must refer to the same explicit
PostgreSQL endpoint, with different logins. The target is initially fenced
from PUBLIC access. The admin finalizes ownership and ACL only after the
exact ledger/domain checks and operator reset, before `READY_FOR_CUTOVER`.
If the restore loader can no longer write the target journal after sealing,
the existing protected evidence file path records the result. The control
database and source database receive no ownership transition.

On failure, inspect both the exact migration ledger and effective ACL under a
fresh connection. A zero migration delta does not demonstrate that a role
transition did not commit. Compare the pre-transition inventory, require the
previous runtime compatibility evidence before returning traffic, and retain
fencing for unknown or incompatible outcomes. BR7 exact restore on an old
release and platform role transition on an isolated copy are separate
operations.

## Local acceptance

On a newly initialized loopback PostgreSQL 17 instance with synthetic
`platform_pg_admin` and no production connection, set
`PLATFORM_TEST_ADMIN_URL` to its password-bearing maintenance connection. Use
the PostgreSQL 17 client tools on PATH or set `PG_DUMP_BIN` and `PG_RESTORE_BIN`.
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
backup. The host command contract can be checked separately
with `node --test ops/tests/platform-db-access-deploy.test.mjs` from the repo
root. The latter uses a stubbed host shell and does not constitute real
systemd or R4 host acceptance.
