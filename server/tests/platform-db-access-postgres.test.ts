import { randomBytes, randomUUID } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';

import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { configurePlatformAccess, platformDatabaseIdentity, provisionPlatformRoles, verifyPlatformAccess } from '../src/db/platform-access.js';
import { LocalBackupEngine } from '../src/modules/backup/engine.js';
import { PostgresBackupRepository } from '../src/modules/backup/repository.js';
import { BackupService } from '../src/modules/backup/service.js';
import { RestoreService } from '../src/modules/backup/restore/service.js';
import { createRecoveryReleaseFixture } from './helpers/recovery-release-fixture.js';

const adminUrl = process.env.PLATFORM_TEST_ADMIN_URL;
const exec = promisify(execFile);
const migrations = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/db/', import.meta.url));
const suffix = randomUUID().replaceAll('-', '').slice(0, 9);
const roles = { owner: `plat_owner_${suffix}`, migrator: `plat_migrator_${suffix}`, runtime: `plat_runtime_${suffix}` };
const restoreRole = `plat_restore_${suffix}`;
const password = randomBytes(24).toString('hex');
const clean = `servora_med_test_platform_${suffix}`;
const legacy = `plat_legacy_${suffix}`;
const sibling = `plat_sibling_${suffix}`;
const restored = `plat_restored_${suffix}`;
const rejected = `plat_rejected_${suffix}`;
const interrupted = `plat_interrupted_${suffix}`;

function url(database: string, login?: string) {
  const value = new URL(adminUrl!);
  value.pathname = `/${database}`;
  if (login) {
    value.username = login;
    value.password = password;
  }
  return value.toString();
}

async function onDatabase<T>(database: string, login: string | undefined, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url(database, login) });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

describe.skipIf(!adminUrl)('platform access on an independent PostgreSQL 17 instance', () => {
  let root: string;
  let cluster: Client;
  let expectedVersions: string[];
  const roleEnv = {
    DB_SCHEMA_OWNER_ROLE: roles.owner, DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime,
  };

  beforeAll(async () => {
    const parsed = new URL(adminUrl!);
    if (parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/postgres'
      || parsed.username !== 'platform_pg_admin' || !parsed.port || !parsed.password) {
      throw new Error('Use the separately initialized platform PostgreSQL 17 fixture');
    }
    root = await mkdtemp(path.join(os.tmpdir(), 'platform-db-test-'));
    cluster = new Client({ connectionString: adminUrl });
    await cluster.connect();
    const version = await cluster.query<{ server_version_num: string }>('SHOW server_version_num');
    expect(version.rows[0]?.server_version_num).toMatch(/^17/);
    const catalog = await loadMigrationCatalog(migrations);
    expectedVersions = catalog.entries.map(({ version }) => version);
  });

  afterAll(async () => {
    if (cluster) {
      try {
        for (const database of [clean, legacy, sibling, restored, rejected, interrupted]) {
          await cluster.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
        }
        await cluster.query(`DROP ROLE IF EXISTS ${restoreRole}, ${roles.runtime}, ${roles.migrator}, ${roles.owner}`);
      } finally {
        await cluster.end();
      }
    }
    if (root) await rm(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }, 60_000);

  it('bootstraps and serializes controlled migration sessions, preserving runtime DML without ownership', async () => {
    await exec(process.execPath, [path.join(dist, 'platform-access-cli.js'), 'bootstrap'], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: clean,
      PLATFORM_MIGRATOR_PASSWORD: password, PLATFORM_RUNTIME_PASSWORD: password,
    } });
    const controlled = {
      ...process.env, MIGRATION_DATABASE_URL: url(clean, roles.migrator), MIGRATION_EXPECTED_DATABASE: clean,
      MIGRATION_EXPECTED_LOGIN: roles.migrator, MIGRATION_OWNER_ROLE: roles.owner,
      SERVORA_CONTROLLED_MIGRATION: '1',
      MIGRATION_EXPECTED_IDENTITY: await onDatabase(clean, undefined, platformDatabaseIdentity),
    };
    await expect(exec(process.execPath, [path.join(dist, 'migrate.js')], {
      env: { ...controlled, MIGRATION_EXPECTED_DATABASE: sibling },
    })).rejects.toThrow('MIGRATION_IDENTITY_MISMATCH');
    await expect(exec(process.execPath, [path.join(dist, 'migrate.js')], {
      env: { ...controlled, MIGRATION_EXPECTED_IDENTITY: '0:0' },
    })).rejects.toThrow('MIGRATION_IDENTITY_MISMATCH');
    await onDatabase(clean, undefined, async (client) => {
      await expect(client.query("SELECT to_regclass('public.schema_migrations') AS ledger"))
        .resolves.toMatchObject({ rows: [{ ledger: null }] });
    });
    const results = await Promise.all([1, 2].map(() =>
      exec(process.execPath, [path.join(dist, 'migrate.js')], { env: controlled }),
    ));
    expect(results.flatMap(({ stdout }) => stdout.match(/Migration applied:/g) ?? [])).toHaveLength(78);
    await onDatabase(clean, undefined, async (client) => {
      await configurePlatformAccess(client, { database: clean, previousOwner: roles.owner, roles, expectedVersions });
      await client.query('GRANT SELECT ON public.organizations TO PUBLIC');
      await expect(verifyPlatformAccess(client, clean, roles)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await client.query('REVOKE SELECT ON public.organizations FROM PUBLIC');
    });
    const check = await exec(process.execPath, [path.join(dist, 'schema-check.js')], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_NAME: clean, DATABASE_URL: url(clean, roles.runtime),
      SERVORA_REQUIRE_PLATFORM_ACCESS: '1', HEALTH_SCHEMA_VERSION: expectedVersions.at(-1),
    } });
    expect(check.stdout).toContain('Platform DB access: VERIFIED');
    await onDatabase(clean, roles.runtime, async (client) => {
      await verifyPlatformAccess(client, clean, roles);
      await client.query("INSERT INTO organizations (name, timezone) VALUES ('Platform fixture', 'UTC')");
      await expect(client.query('SELECT count(*)::int AS n FROM schema_migrations'))
        .resolves.toMatchObject({ rows: [{ n: 78 }] });
      for (const sql of [
        `SET ROLE ${roles.owner}`, 'CREATE TABLE forbidden(id int)',
        'ALTER TABLE organizations DISABLE TRIGGER ALL', 'TRUNCATE organizations',
        "UPDATE schema_migrations SET applied_at=NOW()", "SET session_replication_role = replica",
      ]) await expect(client.query(sql)).rejects.toMatchObject({ code: '42501' });
    });
  }, 60_000);

  it('transfers a legacy 078 database atomically and rejects a shared ownership scope', async () => {
    await provisionPlatformRoles(cluster, roles, {});
    await cluster.query(`CREATE DATABASE ${legacy} OWNER ${roles.runtime}`);
    await cluster.query(`CREATE DATABASE ${sibling} OWNER ${roles.runtime}`);
    const source = new Pool({ connectionString: url(legacy, roles.runtime) });
    try {
      await runMigrations({ migrationsDirectory: migrations, store: new PostgresMigrationStore(source) });
      await source.query("INSERT INTO organizations (name, timezone) VALUES ('Legacy 078', 'UTC')");
    } finally { await source.end(); }
    await onDatabase(legacy, undefined, async (client) => {
      const contract = { database: legacy, previousOwner: roles.runtime, roles, expectedVersions };
      await expect(configurePlatformAccess(client, contract)).rejects.toThrow('PLATFORM_ACCESS_REASSIGN_SCOPE_UNSAFE');
      await expect(client.query("SELECT pg_get_userbyid(relowner) AS owner FROM pg_class WHERE oid='public.organizations'::regclass"))
        .resolves.toMatchObject({ rows: [{ owner: roles.runtime }] });
      await cluster.query(`ALTER DATABASE ${sibling} OWNER TO platform_pg_admin`);
      await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${roles.owner} GRANT INSERT ON TABLES TO ${roles.runtime}`);
      await expect(configurePlatformAccess(client, contract)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await expect(client.query("SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()"))
        .resolves.toMatchObject({ rows: [{ owner: roles.runtime }] });
      await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE ${roles.owner} REVOKE INSERT ON TABLES FROM ${roles.runtime}`);
      await configurePlatformAccess(client, contract);
      await expect(client.query("SELECT name FROM organizations")).resolves.toMatchObject({ rows: [{ name: 'Legacy 078' }] });
    });
    await onDatabase(legacy, roles.runtime, (client) => verifyPlatformAccess(client, legacy, roles));
  }, 60_000);

  it('rolls back and releases the migration lock when the pinned backend disconnects', async () => {
    await cluster.query(`CREATE DATABASE ${interrupted} OWNER ${roles.owner}`);
    const catalogDirectory = await mkdtemp(path.join(root, 'interruption-'));
    const migration = path.join(catalogDirectory, '001_interrupt.sql');
    await writeFile(migration, 'CREATE TABLE interruption_probe(id integer); SELECT pg_sleep(20);');
    const pool = new Pool({ connectionString: url(interrupted, roles.migrator), application_name: interrupted, max: 1 });
    const store = new PostgresMigrationStore(pool, {
      database: interrupted, login: roles.migrator, owner: roles.owner,
      target: await onDatabase(interrupted, undefined, platformDatabaseIdentity),
    });
    try {
      const attempt = runMigrations({ migrationsDirectory: catalogDirectory, store, requireOrderedPrefix: true })
        .then(() => 'applied', () => 'disconnected');
      let pid: number | undefined;
      for (let retry = 0; retry < 60 && pid === undefined; retry++) {
        const active = await cluster.query<{ pid: number }>(
          "SELECT pid FROM pg_stat_activity WHERE datname=$1 AND application_name=$1 AND wait_event='PgSleep'", [interrupted],
        );
        pid = active.rows[0]?.pid;
        if (pid === undefined) await pause(100);
      }
      expect(pid).toBeDefined();
      await cluster.query('SELECT pg_terminate_backend($1)', [pid]);
      await expect(attempt).resolves.toBe('disconnected');
      await onDatabase(interrupted, undefined, async (client) => {
        await expect(client.query("SELECT to_regclass('interruption_probe') AS probe, (SELECT count(*)::int FROM schema_migrations) AS ledger"))
          .resolves.toMatchObject({ rows: [{ probe: null, ledger: 0 }] });
      });
      await writeFile(migration, 'CREATE TABLE interruption_probe(id integer);');
      await expect(runMigrations({ migrationsDirectory: catalogDirectory, store, requireOrderedPrefix: true }))
        .resolves.toEqual({ appliedVersions: ['001_interrupt'] });
    } finally {
      await pool.end();
    }
  }, 35_000);

  it('seals a real BR7 restore before READY and rejects a missing or broken ACL contract', async () => {
    const catalog = await loadMigrationCatalog(migrations);
    const releaseSha = 'f'.repeat(40);
    const releases = path.join(root, 'releases');
    createRecoveryReleaseFixture(releases, releaseSha, catalog.entries, true);
    vi.stubEnv('TEST_DATABASE_URL', url(clean, roles.runtime));
    vi.stubEnv('RECOVERY_RELEASES_ROOT', releases);
    for (const [key, value] of Object.entries(roleEnv)) vi.stubEnv(key, value);
    const statement = await cluster.query<{ ddl: string }>(
      "SELECT format('CREATE ROLE %I LOGIN CREATEDB PASSWORD %L', $1::text, $2::text) AS ddl",
      [restoreRole, password],
    );
    await cluster.query(statement.rows[0]!.ddl);

    const source = new URL(url(clean, roles.runtime));
    const pgpass = path.join(root, 'pgpass');
    await writeFile(pgpass, `${source.hostname}:${source.port}:${clean}:${roles.runtime}:${password}\n`, { mode: 0o600 });
    const legacyBackupDir = path.join(root, 'legacy-backup');
    execFileSync('bash', [fileURLToPath(new URL('../../ops/scripts/backup-postgres.sh', import.meta.url))], { env: {
      PATH: process.env.PATH, PG_DUMP_BIN: process.env.PG_DUMP_BIN,
      BACKUP_DIR: legacyBackupDir, OPS_LOG: path.join(root, 'legacy-backup.log'),
      PGPASSFILE: pgpass, PGHOST: source.hostname, PGPORT: source.port, PGUSER: roles.runtime, PGDATABASE: clean,
    } });
    expect((await readdir(legacyBackupDir)).filter((name) => name.endsWith('.dump'))).toHaveLength(1);

    const runtime = new Pool({ connectionString: source.toString() });
    let archiveOrId: string;
    try {
      const organization = (await runtime.query<{ id: string }>('SELECT id FROM organizations')).rows[0]!;
      const user = (await runtime.query<{ id: string }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Platform Admin', 'platform@fixture.invalid', 'synthetic-hash', 'ADMIN') RETURNING id`,
        [organization.id],
      )).rows[0]!;
      const repository = new PostgresBackupRepository(runtime);
      const backup = new BackupService(repository);
      const request = await backup.requestManualBackup({
        id: user.id, organizationId: organization.id, name: 'Platform Admin', email: 'platform@fixture.invalid',
        role: 'ADMIN', mustChangePassword: false, isActive: true, version: 1,
      }, { clientActionId: randomUUID(), scope: 'DATABASE' });
      const packaged = await new LocalBackupEngine({
        repository, service: backup, pool: runtime, databaseUrl: source.toString(),
        tempRoot: path.join(root, 'packages'), filesRoot: null,
        application: { applicationVersion: 'platform-test', gitCommit: releaseSha },
      }).buildLocalBackup(request.id);
      if (packaged.outcome !== 'packaged') throw new Error(`Fixture backup failed: ${packaged.failureCode}`);
      archiveOrId = packaged.packagePath;
    } finally {
      await runtime.end();
    }
    const common = {
      releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole), workspaceRoot: path.join(root, 'workspace'),
      evidenceDirectory: path.join(root, 'evidence'), productionDatabaseUrl: source.toString(),
    };
    const request = { archiveOrId, mode: 'DISASTER_RECOVERY' as const, acknowledgeDestructiveRestore: true };
    await expect(new RestoreService(common).restore({ ...request, targetDatabase: rejected }))
      .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });

    const service = new RestoreService({ ...common, platformAccessAdminDatabaseUrl: adminUrl });
    const result = await service.restore({ ...request, targetDatabase: restored });
    expect(result).toMatchObject({ outcome: 'READY_FOR_CUTOVER', evidence: { platformAccess: 'VERIFIED' } });
    await onDatabase(restored, roles.runtime, async (client) => {
      await verifyPlatformAccess(client, restored, roles);
      await expect(client.query("SELECT name FROM organizations WHERE name='Platform fixture'"))
        .resolves.toMatchObject({ rows: [{ name: 'Platform fixture' }] });
    });

    // A cluster-wide ACL surprise must not produce a ready target.
    await cluster.query(`GRANT ${roles.owner} TO ${roles.runtime}`);
    try {
      await expect(service.restore({ ...request, targetDatabase: rejected })).rejects.toMatchObject({
        code: 'RESTORE_INTEGRITY_FAILED',
      });
      await expect(cluster.query('SELECT 1 FROM pg_database WHERE datname=$1', [rejected]))
        .resolves.toMatchObject({ rows: [] });
    } finally {
      await cluster.query(`REVOKE ${roles.owner} FROM ${roles.runtime}`);
    }
  }, 120_000);
});
