import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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
import { assertLegacyPlatformRollback, configurePlatformAccess, PLATFORM_ACCESS_V1_HEAD, PLATFORM_ACCESS_V2_HEAD, PLATFORM_ACCESS_V3_HEAD, PLATFORM_ACCESS_V4_HEAD, PLATFORM_ACCESS_V6_HEAD, platformDatabaseIdentity, verifyPlatformAccess } from '../src/db/platform-access.js';
import { checkDatabaseSchemaCompatibility } from '../src/db/schema-compatibility.js';
import { LocalBackupEngine } from '../src/modules/backup/engine.js';
import { PostgresBackupRepository } from '../src/modules/backup/repository.js';
import { BackupService } from '../src/modules/backup/service.js';
import * as restorePostgres from '../src/modules/backup/restore/postgres.js';
import { cleanFailedRestoreTarget, postgresConnectionEnv, restoreDumpIntoNewDatabase, withBoundRestoreTarget } from '../src/modules/backup/restore/postgres.js';
import { RestoreService } from '../src/modules/backup/restore/service.js';
import type { SafeUser } from '../src/modules/auth/types.js';
import { PostgresStaffOffboardingService } from '../src/modules/people/offboarding.js';
import { PostgresPeopleRepository } from '../src/modules/people/repository.js';
import { PeopleService } from '../src/modules/people/service.js';
import { PostgresReportsRepository } from '../src/modules/reports/repository.js';
import { jpegAvatarBytes } from './avatar-fixtures.js';
import { createRecoveryReleaseFixture } from './helpers/recovery-release-fixture.js';

const adminUrl = process.env.PLATFORM_TEST_ADMIN_URL;
const peerUrl = process.env.PLATFORM_TEST_PEER_ADMIN_URL;
if (process.env.PLATFORM_TEST_REQUIRED === '1' && (!adminUrl || !peerUrl)) {
  throw new Error('Both isolated platform PostgreSQL fixtures are required');
}
const exec = promisify(execFile);
const migrations = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/db/', import.meta.url));
const suffix = randomUUID().replaceAll('-', '').slice(0, 9);
const roles = { owner: `plat_owner_${suffix}`, migrator: `plat_migrator_${suffix}`, runtime: `plat_runtime_${suffix}` };
const outsider = `plat_outsider_${suffix}`;
const intermediate = `plat_intermediate_${suffix}`;
const restoreRole = `plat_restore_${suffix}`;
const streamRestoreRole = `plat_stream_restore_${suffix}`;
const password = randomBytes(24).toString('hex');
const clean = `servora_med_test_platform_${suffix}`;
const legacy = `plat_legacy_${suffix}`;
const sibling = `plat_sibling_${suffix}`;
const restored = `plat_restored_${suffix}`;
const rejected = `plat_rejected_${suffix}`;
const oldRestored = `plat_old_restore_${suffix}`;
const markedOldRestored = `plat_marked_old_${suffix}`;
const v2Restored = `plat_v2_restore_${suffix}`;
const unmarked079 = `plat_unmarked_079_${suffix}`;
const unmarked080 = `plat_unmarked_080_${suffix}`;
const v3Restored = `plat_v3_restore_${suffix}`;
const v4Restored = `plat_v4_restore_${suffix}`;
const legacy080 = `plat_legacy_080_${suffix}`;
const retainedAvatar = { email: 'admin@platform-avatar.invalid', image: jpegAvatarBytes(3) };
const evidenceFailure = `plat_evidence_${suffix}`;
const journalFailure = `plat_journal_${suffix}`;
const cancelledTarget = `plat_cancelled_${suffix}`;
const connectionLoss = `plat_connection_${suffix}`;
const physical = `plat_physical_${suffix}`;
const absent = `plat_absent_${suffix}`;
const interrupted = `plat_interrupted_${suffix}`;
const incompleteProducerTarget = `plat_producer_failure_${suffix}`;
const failedConsumerTarget = `plat_consumer_failure_${suffix}`;
const abortedStreamTarget = `plat_stream_abort_${suffix}`;
const killedStreamTarget = `plat_stream_kill_${suffix}`;

function url(database: string, login?: string, host = adminUrl!) {
  const value = new URL(host);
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

async function createScramFixtureLogin(role: string, attributes: 'NOINHERIT' | 'CREATEDB') {
  const admin = new URL(adminUrl!);
  const child = spawn(process.env.PSQL_BIN ?? 'psql', [
    '-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction',
    '-c', "SET password_encryption='scram-sha-256'",
    '-c', `CREATE ROLE ${role} LOGIN ${attributes}`, '-c', `\\password ${role}`,
  ], { env: {
    PATH: process.env.PATH, PGHOST: admin.hostname, PGPORT: admin.port, PGDATABASE: 'postgres',
    PGUSER: admin.username, PGPASSWORD: decodeURIComponent(admin.password),
  } });
  const status = new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });
  child.stdin.on('error', () => undefined);
  child.stdin.end(`${password}\n${password}\n`);
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => { output += chunk; });
  const result = await status;
  expect(output.includes(password)).toBe(false);
  return result;
}

describe.skipIf(!adminUrl)('platform access on an independent PostgreSQL 17 instance', () => {
  let root: string;
  let cluster: Client;
  let peer: Client;
  let identity: string;
  let prefixDirectory: string;
  let catalog079Directory: string;
  let markedArchive: string;
  let expectedVersions: string[];
  const roleEnv = {
    DB_SCHEMA_OWNER_ROLE: roles.owner, DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime,
  };

  beforeAll(async () => {
    const fixtures = [adminUrl!, peerUrl!].map((value) => new URL(value));
    if (!peerUrl || fixtures.some((parsed) => parsed.hostname !== '127.0.0.1' || parsed.pathname !== '/postgres'
      || parsed.username !== 'platform_pg_admin' || !parsed.port || !parsed.password || parsed.search)
      || fixtures[0]!.port === fixtures[1]!.port) {
      throw new Error('Use two separately initialized loopback PostgreSQL 17 fixtures');
    }
    root = await mkdtemp(path.join(os.tmpdir(), 'platform-db-test-'));
    cluster = new Client({ connectionString: adminUrl });
    peer = new Client({ connectionString: peerUrl });
    await cluster.connect();
    await peer.connect();
    identity = await platformDatabaseIdentity(cluster);
    const peerIdentity = await platformDatabaseIdentity(peer);
    expect(peerIdentity.split(':')[0]).not.toBe(identity.split(':')[0]);
    for (const [index, client] of [cluster, peer].entries()) {
      const version = await client.query<{ server_version_num: string }>('SHOW server_version_num');
      expect(version.rows[0]?.server_version_num).toMatch(/^17/);
      console.info('Isolated platform fixture', fixtures[index]!.port, version.rows[0]!.server_version_num,
        index === 0 ? identity : peerIdentity);
    }
    const catalog = await loadMigrationCatalog(migrations);
    expectedVersions = catalog.entries.map(({ version }) => version);
    prefixDirectory = path.join(root, 'migrations-078');
    catalog079Directory = path.join(root, 'migrations-079');
    await mkdir(prefixDirectory);
    await mkdir(catalog079Directory);
    for (const entry of catalog.entries.slice(0, 78)) await copyFile(entry.path, path.join(prefixDirectory, entry.filename));
    for (const entry of catalog.entries.slice(0, 79)) await copyFile(entry.path, path.join(catalog079Directory, entry.filename));
  });

  afterAll(async () => {
    if (cluster) {
      try {
        for (const database of [clean, legacy, sibling, restored, rejected, interrupted, oldRestored, markedOldRestored,
          v2Restored, unmarked079, unmarked080, v3Restored, v4Restored, legacy080, physical, absent, evidenceFailure, journalFailure, cancelledTarget, connectionLoss,
          incompleteProducerTarget, failedConsumerTarget, abortedStreamTarget, killedStreamTarget]) {
          await cluster.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
        }
        await cluster.query(`DROP ROLE IF EXISTS ${outsider}, ${intermediate}, ${restoreRole}, ${streamRestoreRole}, ${roles.runtime}, ${roles.migrator}, ${roles.owner}`);
      } finally {
        await cluster.end();
      }
    }
    if (peer) {
      try { await peer.query(`DROP DATABASE IF EXISTS ${physical} WITH (FORCE)`); }
      finally { await peer.end(); }
    }
    if (root) await rm(root, { recursive: true, force: true });
    vi.unstubAllEnvs();
  }, 60_000);

  it('requires pre-provisioned SCRAM logins and rejects plaintext, drift and a concurrent duplicate', async () => {
    const cli = path.join(dist, 'platform-access-cli.js');
    const env = {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: clean,
      PLATFORM_EXPECTED_DB_IDENTITY: identity,
      PLATFORM_APPROVED_ROLE_SCOPE: [clean, roles.owner, roles.migrator, roles.runtime].join(':'),
    };
    await expect(exec(process.execPath, [cli, 'bootstrap'], { env })).rejects.toThrow('PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID');
    await expect(exec(process.execPath, [cli, 'provision'], { env: { ...env, PLATFORM_RUNTIME_PASSWORD: password } }))
      .rejects.toThrow('PLATFORM_ACCESS_LOGIN_PASSWORD_NOT_ACCEPTED');
    await expect(cluster.query('SELECT 1 FROM pg_database WHERE datname=$1', [clean])).resolves.toMatchObject({ rows: [] });

    await cluster.query(`CREATE ROLE ${roles.owner} NOLOGIN NOINHERIT`);
    expect(await createScramFixtureLogin(roles.migrator, 'NOINHERIT')).toBe(0);
    const results = await Promise.all([createScramFixtureLogin(roles.runtime, 'NOINHERIT'),
      createScramFixtureLogin(roles.runtime, 'NOINHERIT')]);
    expect(results.filter((code) => code === 0)).toHaveLength(1);
    expect(results.some((code) => code !== null && code > 0)).toBe(true);
    await expect(cluster.query(
      "SELECT count(*)::int AS n FROM pg_authid WHERE rolname=ANY($1::name[]) AND rolpassword LIKE 'SCRAM-SHA-256$%'",
      [[roles.runtime, roles.migrator]],
    )).resolves.toMatchObject({ rows: [{ n: 2 }] });
    await onDatabase('postgres', roles.runtime, async (client) => {
      await expect(client.query('SELECT current_user AS login')).resolves.toMatchObject({ rows: [{ login: roles.runtime }] });
    });
    await expect(exec(process.execPath, [cli, 'provision'], { env })).rejects.toThrow('PLATFORM_ACCESS_ROLE_MEMBERSHIP_INVALID');
    await cluster.query(`GRANT ${roles.owner} TO ${roles.migrator} WITH SET TRUE, INHERIT FALSE, ADMIN FALSE`);
    await cluster.query(`ALTER ROLE ${roles.runtime} INHERIT`);
    await expect(exec(process.execPath, [cli, 'provision'], { env })).rejects.toThrow('PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID');
    await cluster.query(`ALTER ROLE ${roles.runtime} NOINHERIT`);
    await expect(exec(process.execPath, [cli, 'provision'], { env })).resolves.toMatchObject({ stdout: 'PLATFORM_DB_ACCESS=PROVISION_PASS\n' });
  });

  it('bootstraps and serializes controlled migration sessions, preserving runtime DML without ownership', async () => {
    await exec(process.execPath, [path.join(dist, 'platform-access-cli.js'), 'bootstrap'], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: clean,
      PLATFORM_EXPECTED_DB_IDENTITY: identity,
      PLATFORM_APPROVED_ROLE_SCOPE: [clean, roles.owner, roles.migrator, roles.runtime].join(':'),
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
    expect(results.flatMap(({ stdout }) => stdout.match(/Migration applied:/g) ?? [])).toHaveLength(expectedVersions.length);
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
        .resolves.toMatchObject({ rows: [{ n: expectedVersions.length }] });
      for (const sql of [
        `SET ROLE ${roles.owner}`, 'CREATE TABLE forbidden(id int)',
        'ALTER TABLE organizations DISABLE TRIGGER ALL', 'TRUNCATE organizations',
        "UPDATE schema_migrations SET applied_at=NOW()", "SET session_replication_role = replica",
      ]) await expect(client.query(sql)).rejects.toMatchObject({ code: '42501' });
    });
  }, 60_000);

  it('transfers a legacy 078 database atomically and rejects a shared ownership scope', async () => {
    await cluster.query(`CREATE DATABASE ${legacy} OWNER ${roles.runtime}`);
    await cluster.query(`CREATE DATABASE ${sibling} OWNER ${roles.runtime}`);
    const source = new Pool({ connectionString: url(legacy, roles.runtime) });
    try {
      await runMigrations({ migrationsDirectory: prefixDirectory, store: new PostgresMigrationStore(source) });
      await source.query("INSERT INTO organizations (name, timezone) VALUES ('Legacy 078', 'UTC')");
    } finally { await source.end(); }
    await onDatabase(legacy, roles.runtime, (client) => assertLegacyPlatformRollback(client, legacy, roles.runtime));
    await onDatabase(legacy, undefined, async (client) => {
      const contract = { database: legacy, previousOwner: roles.runtime, roles, expectedVersions: expectedVersions.slice(0, 78) };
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
    await onDatabase(legacy, roles.runtime, async (client) => {
      await verifyPlatformAccess(client, legacy, roles);
      await expect(assertLegacyPlatformRollback(client, legacy, roles.runtime))
        .rejects.toThrow('PLATFORM_ACCESS_LEGACY_ROLLBACK_UNVERIFIED');
    });
  }, 60_000);

  it('supports 081 avatar writes, offboarding and permanent deletion under the split runtime ACL', async () => {
    const runtime = new Pool({ connectionString: url(clean, roles.runtime) });
    try {
      const organization = await runtime.query<{ id: string }>(
        "INSERT INTO organizations (name, timezone) VALUES ('Split-role avatar fixture', 'UTC') RETURNING id",
      );
      const organizationId = organization.rows[0]!.id;
      async function createUser(name: string, email: string, role: SafeUser['role']): Promise<SafeUser> {
        const { rows } = await runtime.query<{ id: string; version: number }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, $2, $3, 'synthetic-hash', $4) RETURNING id, version`,
          [organizationId, name, email, role],
        );
        return { ...rows[0]!, organizationId, name, email, role, mustChangePassword: false, isActive: true };
      }
      const admin = await createUser('Avatar admin', retainedAvatar.email, 'ADMIN');
      const staff = await createUser('Avatar staff', 'staff@platform-avatar.invalid', 'STAFF');
      const disposable = await createUser('Avatar deletion target', 'delete@platform-avatar.invalid', 'STAFF');
      const credentials = { validateNewPassword: () => undefined, hashPassword: async () => 'synthetic-hash' };
      const repository = new PostgresPeopleRepository(runtime, credentials, { revokeAllSessions: async () => undefined });
      const people = new PeopleService(repository, credentials, new PostgresReportsRepository(runtime));
      const initial = { contentType: 'image/jpeg', bytes: jpegAvatarBytes(1) };
      const replacement = { contentType: 'image/jpeg', bytes: jpegAvatarBytes(2) };

      await people.putUserAvatar(staff, staff.id, initial);
      await people.putUserAvatar(staff, staff.id, replacement);
      await expect(people.getUserAvatar(admin, staff.id)).resolves.toMatchObject({ image: replacement.bytes });
      await people.deleteUserAvatar(admin, staff.id);
      await expect(runtime.query('SELECT 1 FROM user_avatars WHERE user_id=$1', [staff.id]))
        .resolves.toMatchObject({ rowCount: 0 });

      await people.putUserAvatar(staff, staff.id, initial);
      const offboarding = new PostgresStaffOffboardingService(runtime);
      const plan = await offboarding.preview(admin, staff.id);
      await expect(offboarding.execute(admin, staff.id, {
        clientActionId: randomUUID(), planHash: plan.planHash, reasonCode: 'ACCESS_ENDED',
        jobDecisions: [], calendarDecisions: [], followUpDecisions: [], customerDecisions: [], reminderDecisions: [],
      })).resolves.toMatchObject({ status: 'OFFBOARDED' });
      await expect(runtime.query('SELECT is_active FROM users WHERE id=$1', [staff.id]))
        .resolves.toMatchObject({ rows: [{ is_active: false }] });
      await expect(runtime.query('SELECT 1 FROM user_avatars WHERE user_id=$1', [staff.id]))
        .resolves.toMatchObject({ rowCount: 0 });
      await expect(runtime.query(`
        SELECT event_type, metadata->>'reason' AS reason FROM audit_events
        WHERE subject_id=$1 AND event_type IN ('USER_AVATAR_SET', 'USER_AVATAR_REMOVED')
        ORDER BY event_type, reason NULLS FIRST
      `, [staff.id])).resolves.toMatchObject({ rows: [
        { event_type: 'USER_AVATAR_REMOVED', reason: null },
        { event_type: 'USER_AVATAR_REMOVED', reason: 'OFFBOARDING' },
        { event_type: 'USER_AVATAR_SET', reason: null },
        { event_type: 'USER_AVATAR_SET', reason: null },
        { event_type: 'USER_AVATAR_SET', reason: null },
      ] });

      await people.putUserAvatar(disposable, disposable.id, initial);
      await people.deleteUser(admin, disposable.id, disposable.version);
      await expect(runtime.query('SELECT 1 FROM user_avatars WHERE user_id=$1', [disposable.id]))
        .resolves.toMatchObject({ rowCount: 0 });
      await people.putUserAvatar(admin, admin.id, { contentType: 'image/jpeg', bytes: retainedAvatar.image });

      await expect(runtime.query('TRUNCATE user_avatars')).rejects.toMatchObject({ code: '42501' });
      await expect(runtime.query('ALTER TABLE user_avatars ADD COLUMN forbidden integer'))
        .rejects.toMatchObject({ code: '42501' });
    } finally { await runtime.end(); }
    await onDatabase(clean, undefined, async (client) => {
      await client.query(`GRANT TRUNCATE ON public.user_avatars TO ${roles.runtime}`);
      try {
        await expect(verifyPlatformAccess(client, clean, roles)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      } finally {
        await client.query(`REVOKE TRUNCATE ON public.user_avatars FROM ${roles.runtime}`);
      }
    });
  }, 60_000);

  it('rejects drift in routines, triggers, schemas, column and third-party grants', async () => {
    const mutations = [
      ['CREATE FUNCTION public.fixture_probe() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$SELECT 1$$',
        'DROP FUNCTION public.fixture_probe()', 'OBJECT_INVENTORY'],
      ['CREATE TRIGGER fixture_trigger AFTER INSERT ON public.organizations FOR EACH ROW EXECUTE FUNCTION pg_catalog.suppress_redundant_updates_trigger()',
        'DROP TRIGGER fixture_trigger ON public.organizations', 'OBJECT_INVENTORY'],
      ['CREATE SCHEMA unexpected_fixture', 'DROP SCHEMA unexpected_fixture', 'OBJECT_INVENTORY'],
      [`GRANT UPDATE(name) ON public.organizations TO ${roles.runtime}`,
        `REVOKE UPDATE(name) ON public.organizations FROM ${roles.runtime}`, 'OBJECT_INVENTORY'],
      [`GRANT SELECT ON public.organizations TO ${roles.migrator}`,
        `REVOKE SELECT ON public.organizations FROM ${roles.migrator}`, 'ACL'],
    ];
    await onDatabase(clean, undefined, async (admin) => {
      for (const [grant, revoke, error] of mutations) {
        await admin.query(grant!);
        try {
          await expect(onDatabase(clean, roles.runtime, (client) => verifyPlatformAccess(client, clean, roles)))
            .rejects.toThrow(`PLATFORM_ACCESS_${error}_MISMATCH`);
          await expect(configurePlatformAccess(admin, { database: clean, previousOwner: roles.owner, roles, expectedVersions }))
            .rejects.toThrow(`PLATFORM_ACCESS_${error}_MISMATCH`);
        } finally { await admin.query(revoke!); }
      }
    });
    await onDatabase(clean, roles.runtime, async (client) => {
      await expect(client.query('SELECT count(*) FROM public.organizations')).resolves.toBeDefined();
      await expect(client.query('SELECT public.digest($1, $2) AS digest', ['fixture', 'sha256'])).resolves.toBeDefined();
      await expect(client.query('SELECT public.fixture_probe()')).rejects.toMatchObject({ code: '42883' });
    });
  }, 60_000);

  it('rejects incoming direct and transitive role memberships, including ADMIN-only', async () => {
    const login = await cluster.query<{ ddl: string }>(
      "SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS ddl", [outsider, password],
    );
    await cluster.query(login.rows[0]!.ddl);
    await cluster.query(`CREATE ROLE ${intermediate} NOLOGIN`);
    await cluster.query(`GRANT ${intermediate} TO ${outsider} WITH INHERIT TRUE, SET TRUE, ADMIN FALSE`);
    const cases = [
      [roles.owner, outsider, 'SET TRUE, INHERIT FALSE, ADMIN FALSE', 'SET'],
      [roles.migrator, intermediate, 'SET TRUE, INHERIT TRUE, ADMIN FALSE', 'SET'],
      [roles.runtime, intermediate, 'SET FALSE, INHERIT TRUE, ADMIN FALSE', 'USAGE'],
      [roles.owner, outsider, 'SET FALSE, INHERIT FALSE, ADMIN TRUE', 'MEMBER'],
    ];
    for (const [role, member, options, privilege] of cases) {
      await cluster.query(`GRANT ${role} TO ${member} WITH ${options}`);
      try {
        await onDatabase('postgres', outsider, async (client) => {
          await expect(client.query('SELECT pg_has_role(current_user,$1,$2) AS can_access', [role, privilege]))
            .resolves.toMatchObject({ rows: [{ can_access: true }] });
        });
        await expect(onDatabase(clean, roles.runtime, (client) => verifyPlatformAccess(client, clean, roles)))
          .rejects.toThrow('PLATFORM_ACCESS_ROLE_MEMBERSHIP_INVALID');
      } finally {
        await cluster.query(`REVOKE ${role} FROM ${member}`);
      }
    }
    await onDatabase('postgres', outsider, async (client) => {
      await expect(client.query(`SET ROLE ${roles.owner}`)).rejects.toMatchObject({ code: '42501' });
      await expect(client.query(`SET ROLE ${roles.migrator}`)).rejects.toMatchObject({ code: '42501' });
    });
    await expect(onDatabase(clean, outsider, async () => undefined)).rejects.toMatchObject({ code: '42501' });
    await onDatabase(clean, roles.runtime, (client) => verifyPlatformAccess(client, clean, roles));
  }, 60_000);

  it('rejects the 079 index when its keys or predicate drift under the same name', async () => {
    const name = 'job_cards_one_open_or_completed_delivery_per_sale_idx';
    const definitions = [
      "(delivery_source_sale_id, organization_id) WHERE delivery_source_sale_id IS NOT NULL AND status NOT IN ('CANCELLED', 'INVALIDATED')",
      '(organization_id, delivery_source_sale_id) WHERE delivery_source_sale_id IS NOT NULL',
    ];
    await onDatabase(clean, undefined, async (client) => {
      for (const definition of definitions) {
        await client.query('BEGIN');
        try {
          await client.query(`DROP INDEX public.${name}`);
          await client.query(`CREATE UNIQUE INDEX ${name} ON public.job_cards ${definition}`);
          await expect(verifyPlatformAccess(client, clean, roles))
            .rejects.toThrow('PLATFORM_ACCESS_INDEX_CONTRACT_MISMATCH');
        } finally {
          await client.query('ROLLBACK');
        }
      }
    });
    await onDatabase(clean, roles.runtime, (client) => verifyPlatformAccess(client, clean, roles));
  }, 60_000);

  it('binds CLI and restore activity to one cluster and database incarnation', async () => {
    const cli = path.join(dist, 'platform-access-cli.js');
    const approved = [absent, roles.owner, roles.migrator, roles.runtime].join(':');
    await expect(exec(process.execPath, [cli, 'bootstrap'], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: absent,
      PLATFORM_EXPECTED_DB_IDENTITY: identity,
    } })).rejects.toThrow('PLATFORM_ACCESS_ROLE_SCOPE_MISMATCH');
    await expect(exec(process.execPath, [cli, 'bootstrap'], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: peerUrl, PLATFORM_DB_NAME: absent,
      PLATFORM_EXPECTED_DB_IDENTITY: identity, PLATFORM_APPROVED_ROLE_SCOPE: approved,
    } })).rejects.toThrow('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
    await expect(peer.query('SELECT 1 FROM pg_database WHERE datname=$1', [absent])).resolves.toMatchObject({ rows: [] });
    await expect(restoreDumpIntoNewDatabase({
      adminDatabaseUrl: adminUrl!, accessAdminDatabaseUrl: peerUrl!, targetDatabase: absent,
      dumpPath: path.join(root, 'unused'), sourceServerVersion: '17.0',
    })).rejects.toThrow('restore connections disagree on cluster identity');
    await cluster.query(`CREATE DATABASE ${physical}`);
    await peer.query(`CREATE DATABASE ${physical}`);
    const invocation = `servora-br7:${randomUUID()}`;
    await cluster.query(`COMMENT ON DATABASE ${physical} IS '${invocation}'`);
    await peer.query(`COMMENT ON DATABASE ${physical} IS '${invocation}'`);
    const binding = {
      database: physical, invocation, retainedOnFailure: false,
      identity: await onDatabase(physical, undefined, platformDatabaseIdentity),
    };
    await cleanFailedRestoreTarget(peerUrl!, binding);
    await expect(withBoundRestoreTarget(url(physical, undefined, peerUrl!), binding, async () => true))
      .rejects.toThrow('restore target identity mismatch');
    await expect(peer.query('SELECT 1 FROM pg_database WHERE datname=$1', [physical]))
      .resolves.toMatchObject({ rowCount: 1 });
    await cluster.query(`DROP DATABASE ${physical}`);
    await cluster.query(`CREATE DATABASE ${physical}`);
    await cluster.query(`COMMENT ON DATABASE ${physical} IS '${invocation}'`);
    await cleanFailedRestoreTarget(adminUrl!, binding);
    await expect(withBoundRestoreTarget(url(physical), binding, async () => true))
      .rejects.toThrow('restore target identity mismatch');
    await expect(cluster.query('SELECT 1 FROM pg_database WHERE datname=$1', [physical]))
      .resolves.toMatchObject({ rowCount: 1 });
    await expect(exec(process.execPath, [cli, 'configure'], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: physical,
      PLATFORM_PREVIOUS_OWNER: 'platform_pg_admin', PLATFORM_EXPECTED_DB_IDENTITY: binding.identity,
      PLATFORM_APPROVED_ROLE_SCOPE: [physical, roles.owner, roles.migrator, roles.runtime].join(':'),
    } })).rejects.toThrow('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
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

  async function makePackage(source: URL, releaseSha: string | null) {
    const runtime = new Pool({ connectionString: source.toString() });
    try {
      const organization = (await runtime.query<{ id: string }>('SELECT id FROM organizations ORDER BY created_at LIMIT 1')).rows[0]!;
      const user = (await runtime.query<{ id: string }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Platform Admin', $2, 'synthetic-hash', 'ADMIN') RETURNING id`,
        [organization.id, `${randomUUID()}@platform.invalid`],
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
      await backup.markFailed(request.id, 'R2_UPLOAD_FAILED', 'Synthetic local restore fixture ends before remote upload');
      return packaged.packagePath;
    } finally {
      await runtime.end();
    }
  }

  it('seals a real V6/083 BR7 restore before READY and rejects a missing or broken ACL contract', async () => {
    const catalog = await loadMigrationCatalog(migrations);
    const releaseSha = 'f'.repeat(40);
    const releases = path.join(root, 'releases');
    const installedCatalog = createRecoveryReleaseFixture(releases, releaseSha, catalog.entries, true);
    expect(await readFile(path.join(installedCatalog, '..', 'platform-db-access.version'), 'utf8'))
      .toBe('servora-platform-db-access-v6\n');
    vi.stubEnv('TEST_DATABASE_URL', url(clean, roles.runtime));
    vi.stubEnv('RECOVERY_RELEASES_ROOT', releases);
    for (const [key, value] of Object.entries(roleEnv)) vi.stubEnv(key, value);
    expect(await createScramFixtureLogin(restoreRole, 'CREATEDB')).toBe(0);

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

    const archiveOrId = markedArchive = await makePackage(source, releaseSha);
    const common = {
      releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole), workspaceRoot: path.join(root, 'workspace'),
      evidenceDirectory: path.join(root, 'evidence'), productionDatabaseUrl: source.toString(),
    };
    const request = { archiveOrId, mode: 'DISASTER_RECOVERY' as const, acknowledgeDestructiveRestore: true };
    await expect(new RestoreService(common).restore({ ...request, targetDatabase: rejected }))
      .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });

    const service = new RestoreService({ ...common, platformAccessAdminDatabaseUrl: adminUrl });
    const result = await service.restore({ ...request, targetDatabase: restored });
    expect(result).toMatchObject({
      outcome: 'READY_FOR_CUTOVER', evidence: {
        schemaVersion: PLATFORM_ACCESS_V6_HEAD, platformAccess: 'VERIFIED', runtimeAccess: 'FENCED',
      },
    });
    const record = JSON.parse(await readFile(path.join(common.evidenceDirectory, `${result.restoreRunId}.json`), 'utf8'));
    expect(record).toMatchObject({
      restoreRunId: result.restoreRunId, status: 'READY_FOR_CUTOVER', targetDatabase: restored, evidence: result.evidence,
    });
    await expectSealedFence(restored);
    await onDatabase(restored, undefined, async (client) => {
      await verifyPlatformAccess(client, restored, roles, 'restore-fenced');
      await expect(client.query("SELECT name FROM organizations WHERE name='Platform fixture'"))
        .resolves.toMatchObject({ rows: [{ name: 'Platform fixture' }] });
      await expect(client.query(`
        SELECT a.image FROM user_avatars a
        JOIN users u ON (u.organization_id, u.id) = (a.organization_id, a.user_id)
        WHERE u.email=$1
      `, [retainedAvatar.email])).resolves.toMatchObject({ rows: [{ image: retainedAvatar.image }] });
      await expect(configurePlatformAccess(client, {
        database: restored, previousOwner: roles.owner, roles, expectedVersions,
        expectedIdentity: result.evidence.targetIdentity,
      })).rejects.toThrow('PLATFORM_ACCESS_RESTORE_FENCE_REQUIRED');
    });
    await expectSealedFence(restored);

    // A cluster-wide ACL surprise must not produce a ready target.
    await cluster.query(`GRANT ${roles.owner} TO ${roles.runtime}`);
    try {
      await expect(service.restore({ ...request, targetDatabase: rejected })).rejects.toMatchObject({
        code: 'RESTORE_INTEGRITY_FAILED',
      });
      await expect(cluster.query('SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1', [rejected]))
        .resolves.toMatchObject({ rows: [] });
    } finally {
      await cluster.query(`REVOKE ${roles.owner} FROM ${roles.runtime}`);
      await cluster.query(`DROP DATABASE IF EXISTS ${rejected}`);
    }
  }, 120_000);

  async function expectSealedFence(database: string) {
    await onDatabase(database, undefined, async (client) => {
      await expect(client.query(
        'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()',
      )).resolves.toMatchObject({ rows: [{ owner: roles.owner }] });
    });
    for (const login of [roles.runtime, roles.migrator, restoreRole]) {
      await expect(onDatabase(database, login, async () => undefined)).rejects.toMatchObject({ code: '42501' });
    }
  }

  async function streamFixture(name: string, scriptedSql: string, finish: string) {
    const directory = await mkdtemp(path.join(root, `${name}-`));
    const dumpPath = path.join(directory, 'fixture.dump');
    const script = path.join(directory, 'pg_restore');
    const realPgRestore = (process.env.PG_RESTORE_BIN ?? 'pg_restore').replaceAll("'", `'"'"`);
    await exec(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--table=schema_migrations', '--file', dumpPath], {
      env: postgresConnectionEnv(url(clean, roles.runtime)),
    });
    await writeFile(script, `#!/bin/sh
set -eu
case " $* " in
  *" --file=- "*)
    cat <<'SQL'
CREATE TABLE public.restore_stream_probe (fixture integer);
${scriptedSql}
SQL
    ${finish}
    ;;
  *) exec '${realPgRestore}' "$@" ;;
esac
`, { mode: 0o700 });
    return { directory, script, restore: {
      adminDatabaseUrl: url('postgres', streamRestoreRole), accessAdminDatabaseUrl: adminUrl,
      pgRestoreBin: script, dumpPath, sourceServerVersion: '17.12', platformRoles: roles,
    } };
  }

  async function assertStreamRolledBack(database: string) {
    await onDatabase(database, undefined, async (client) => {
      await expect(client.query("SELECT to_regclass('public.restore_stream_probe')::text AS probe"))
        .resolves.toMatchObject({ rows: [{ probe: null }] });
      await expect(client.query(
        "SELECT shobj_description(oid, 'pg_database') AS invocation FROM pg_database WHERE datname=current_database()",
      )).resolves.toMatchObject({ rows: [{ invocation: expect.stringMatching(/^servora-br7-fenced:/) }] });
    });
    for (const login of [roles.runtime, roles.migrator]) {
      await expect(onDatabase(database, login, async () => undefined)).rejects.toMatchObject({ code: '42501' });
    }
  }

  async function awaitStreamedDdl(database: string) {
    await expect.poll(async () => {
      const check = await cluster.query(
        "SELECT 1 FROM pg_stat_activity WHERE datname=$1 AND state='idle in transaction' AND query LIKE 'CREATE TABLE public.restore_stream_probe%'", [database],
      );
      return check.rowCount;
    }, { timeout: 10_000 }).toBe(1);
  }

  it('rolls back a valid SQL prefix if pg_restore fails or psql rejects a later statement', async () => {
    // Fault fixtures retain their targets. A separate loader keeps that
    // ownership outside the successful seal fixtures' REASSIGN OWNED scope.
    expect(await createScramFixtureLogin(streamRestoreRole, 'CREATEDB')).toBe(0);
    const producer = await streamFixture(incompleteProducerTarget, '',
      'while [ ! -f "$0.release" ]; do sleep 0.05; done; exit 42');
    const failed = expect(restoreDumpIntoNewDatabase({
      ...producer.restore, targetDatabase: incompleteProducerTarget,
    })).rejects.toMatchObject({ code: 'RESTORE_PG_RESTORE_FAILED' });
    try {
      await awaitStreamedDdl(incompleteProducerTarget);
    } finally {
      await writeFile(`${producer.script}.release`, '');
      await failed;
    }
    await assertStreamRolledBack(incompleteProducerTarget);

    const consumer = await streamFixture(failedConsumerTarget, 'SELECT missing_column;', 'exec sleep 30');
    await expect(restoreDumpIntoNewDatabase({ ...consumer.restore, targetDatabase: failedConsumerTarget }))
      .rejects.toMatchObject({ code: 'RESTORE_PG_RESTORE_FAILED' });
    await assertStreamRolledBack(failedConsumerTarget);
  }, 20_000);

  it('cancels both stream processes and preserves the fenced target', async () => {
    const { directory, restore } = await streamFixture(abortedStreamTarget, '', 'exec sleep 30');
    const previousTmp = process.env.TMPDIR;
    vi.stubEnv('TMPDIR', directory);
    const controller = new AbortController();
    const stopped = expect(restoreDumpIntoNewDatabase({
      ...restore, targetDatabase: abortedStreamTarget, signal: controller.signal,
    })).rejects.toMatchObject({ code: 'RESTORE_PG_RESTORE_FAILED' });
    try {
      await awaitStreamedDdl(abortedStreamTarget);
    } finally {
      controller.abort();
      try { await stopped; } finally { vi.stubEnv('TMPDIR', previousTmp); }
    }
    await assertStreamRolledBack(abortedStreamTarget);
    expect((await readdir(directory)).sort()).toEqual(['fixture.dump', 'pg_restore']);
  }, 20_000);

  it('rolls back on loader SIGKILL without leaving a plaintext spool', async () => {
    const { directory, restore } = await streamFixture(killedStreamTarget, '',
      "while printf '%s\\n' '-- fixture progress'; do sleep 0.05; done");
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
      const { restoreDumpIntoNewDatabase } = await import(process.env.RESTORE_FIXTURE_MODULE);
      await restoreDumpIntoNewDatabase(JSON.parse(process.env.RESTORE_FIXTURE_INPUT));
    `], { stdio: 'ignore', env: { ...process.env, TMPDIR: directory,
      RESTORE_FIXTURE_MODULE: new URL('../dist/modules/backup/restore/postgres.js', import.meta.url).href,
      RESTORE_FIXTURE_INPUT: JSON.stringify({ ...restore, targetDatabase: killedStreamTarget }),
    } });
    const stopped = once(child, 'exit');
    try {
      await awaitStreamedDdl(killedStreamTarget);
    } finally {
      child.kill('SIGKILL');
      await expect(stopped).resolves.toEqual([null, 'SIGKILL']);
    }
    await expect.poll(async () => {
      const check = await cluster.query('SELECT 1 FROM pg_stat_activity WHERE datname=$1', [killedStreamTarget]);
      return check.rowCount;
    }, { timeout: 5_000 }).toBe(0);
    await assertStreamRolledBack(killedStreamTarget);
    expect((await readdir(directory)).sort()).toEqual(['fixture.dump', 'pg_restore']);
  }, 20_000);

  it('keeps the bound target intact and inaccessible when protected READY evidence cannot be written', async () => {
    const file = path.join(root, 'not-an-evidence-directory');
    await writeFile(file, 'fixture');
    await expect(new RestoreService({
      releaseSha: 'f'.repeat(40), targetAdminDatabaseUrl: url('postgres', restoreRole),
      platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: url(clean, roles.runtime),
      workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: file,
    }).restore({
      archiveOrId: markedArchive, targetDatabase: evidenceFailure,
      mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true,
    })).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
    await expectSealedFence(evidenceFailure);
  }, 60_000);

  it('records a journal failure and leaves the retained rehearsal target inaccessible', async () => {
    const journal = PostgresBackupRepository.prototype.updateRestoreRun;
    const inject = vi.spyOn(PostgresBackupRepository.prototype, 'updateRestoreRun').mockImplementation(function (
      this: PostgresBackupRepository, id, input,
    ) {
      if (input.status === 'READY_FOR_CUTOVER') return Promise.reject(new Error('fixture journal unavailable'));
      return journal.call(this, id, input);
    });
    try {
      await expect(new RestoreService({
        releaseSha: 'f'.repeat(40), targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: url(clean, roles.runtime),
        controlDatabaseUrl: url(clean, roles.runtime), workspaceRoot: path.join(root, 'workspace'),
      }).restore({
        archiveOrId: markedArchive, targetDatabase: journalFailure, mode: 'REHEARSAL',
        acknowledgeDestructiveRestore: true,
      })).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
      await expectSealedFence(journalFailure);
      await onDatabase(clean, roles.runtime, async (client) => {
        await expect(client.query('SELECT status FROM restore_runs WHERE target_database=$1', [journalFailure]))
          .resolves.toMatchObject({ rows: [{ status: 'FAILED' }] });
      });
    } finally { inject.mockRestore(); }
  }, 60_000);

  it('keeps sealed targets inaccessible if cancelled or the final bound session is lost', async () => {
    const seal = restorePostgres.sealRestoredPlatformAccess;
    const bound = restorePostgres.withBoundRestoreTarget;
    const controller = new AbortController();
    const common = {
      releaseSha: 'f'.repeat(40), targetAdminDatabaseUrl: url('postgres', restoreRole),
      platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: url(clean, roles.runtime),
      workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(root, 'interrupt-evidence'),
    };
    const request = { archiveOrId: markedArchive, mode: 'DISASTER_RECOVERY' as const, acknowledgeDestructiveRestore: true };
    const cancel = vi.spyOn(restorePostgres, 'sealRestoredPlatformAccess').mockImplementationOnce(async (...args) => {
      await seal(...args);
      controller.abort();
    });
    try {
      await expect(new RestoreService({ ...common, signal: controller.signal }).restore({
        ...request, targetDatabase: cancelledTarget,
      })).rejects.toThrow('restore cancelled');
      await expectSealedFence(cancelledTarget);
    } finally { cancel.mockRestore(); }

    const disconnect = vi.spyOn(restorePostgres, 'withBoundRestoreTarget');
    const inject = vi.spyOn(restorePostgres, 'sealRestoredPlatformAccess').mockImplementationOnce(async (...args) => {
      await seal(...args);
      disconnect.mockImplementationOnce((databaseUrl, binding, work) => bound(databaseUrl, binding, async (client) => {
        await client.query('SELECT pg_terminate_backend(pg_backend_pid())');
        return work(client);
      }));
    });
    try {
      await expect(new RestoreService(common).restore({ ...request, targetDatabase: connectionLoss }))
        .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
      await expectSealedFence(connectionLoss);
      expect(disconnect).toHaveBeenCalled();
      await expect(readdir(common.evidenceDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      inject.mockRestore();
      disconnect.mockRestore();
    }
  }, 60_000);

  it('restores exact unmarked and V1-marked 078 releases, then upgrades 078 to 079', async () => {
    const catalog = await loadMigrationCatalog(prefixDirectory);
    const releases = path.join(root, 'releases');
    const oldSha = 'a'.repeat(40);
    const markedOldSha = 'b'.repeat(40);
    createRecoveryReleaseFixture(releases, oldSha, catalog.entries);
    createRecoveryReleaseFixture(releases, markedOldSha, catalog.entries, true);
    vi.stubEnv('TEST_DATABASE_URL', url(clean, roles.runtime));
    vi.stubEnv('RECOVERY_RELEASES_ROOT', releases);
    const source = new URL(url(legacy, roles.runtime));
    const archiveOrId = await makePackage(source, null);
    for (const [releaseSha, targetDatabase, marked] of [[oldSha, oldRestored, false],
      [markedOldSha, markedOldRestored, true]] as const) {
      const result = await new RestoreService({
        releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: marked ? adminUrl : undefined,
        productionDatabaseUrl: source.toString(),
        workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(root, 'evidence'),
      }).restore({ archiveOrId, targetDatabase, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
      expect(result.evidence.schemaVersion).toBe(PLATFORM_ACCESS_V1_HEAD);
      expect(result.evidence.platformAccess).toBe(marked ? 'VERIFIED' : undefined);
      expect(result.evidence.runtimeAccess).toBe(marked ? 'FENCED' : undefined);
      if (marked) await expectSealedFence(targetDatabase);
      // The 078 legacy target still belongs to the loader. Keep the next
      // ownership transfer isolated from this finished fixture.
      if (!marked) await cluster.query(`DROP DATABASE ${targetDatabase}`);
    }
    const migrator = new Pool({ connectionString: url(legacy, roles.migrator) });
    try {
      await expect(runMigrations({
        migrationsDirectory: catalog079Directory, requireOrderedPrefix: true,
        store: new PostgresMigrationStore(migrator, { database: legacy, login: roles.migrator, owner: roles.owner,
          target: await onDatabase(legacy, undefined, platformDatabaseIdentity) }),
      })).resolves.toEqual({ appliedVersions: ['079_sale_delivery_attempts_writer'] });
    } finally { await migrator.end(); }
    await onDatabase(legacy, roles.runtime, (client) => verifyPlatformAccess(client, legacy, roles));
  }, 120_000);

  it('restores exact unmarked and V2/079 releases and rejects retired demo columns at 081', async () => {
    const catalog = await loadMigrationCatalog(catalog079Directory);
    const source = new URL(url(legacy, roles.runtime));
    const archiveOrId = await makePackage(source, null);
    for (const [releaseSha, targetDatabase, marked] of [['c'.repeat(40), v2Restored, true],
      ['e'.repeat(40), unmarked079, false]] as const) {
      createRecoveryReleaseFixture(path.join(root, 'releases'), releaseSha, catalog.entries, marked);
      const result = await new RestoreService({
        releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: marked ? adminUrl : undefined, productionDatabaseUrl: source.toString(),
        workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(root, 'evidence'),
      }).restore({ archiveOrId, targetDatabase, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
      expect(result.evidence.schemaVersion).toBe(PLATFORM_ACCESS_V2_HEAD);
      expect(result.evidence.platformAccess).toBe(marked ? 'VERIFIED' : undefined);
      expect(result.evidence.runtimeAccess).toBe(marked ? 'FENCED' : undefined);
    }
    await expectSealedFence(v2Restored);
    // The legacy target belongs to the loader, so retire this fixture before
    // the next marked restore checks the loader's shared ownership scope.
    await cluster.query(`DROP DATABASE ${unmarked079}`);
    await onDatabase(clean, undefined, async (client) => {
      await client.query('BEGIN');
      try {
        await client.query('ALTER TABLE public.users ADD COLUMN demo_dataset_id uuid');
        await expect(verifyPlatformAccess(client, clean, roles)).rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
      } finally {
        await client.query('ROLLBACK');
      }
      await verifyPlatformAccess(client, clean, roles);
    });
  }, 120_000);

  it('keeps the zero-demo gate and exact 080/081 restores before upgrading unmarked legacy to 083', async () => {
    await cluster.query(`CREATE DATABASE ${legacy080} OWNER ${roles.runtime}`);
    const source = new URL(url(legacy080, roles.runtime));
    const pool = new Pool({ connectionString: source.toString() });
    try {
      await runMigrations({
        migrationsDirectory: catalog079Directory, store: new PostgresMigrationStore(pool),
        logger: { info() {}, error() {} },
      });
      const org = await pool.query<{ id: string }>("INSERT INTO organizations (name, timezone) VALUES ('Legacy 080', 'UTC') RETURNING id");
      const operator = await pool.query<{ id: string }>(`
        INSERT INTO users (organization_id, name, email, password_hash, role)
        VALUES ($1, 'Platform Admin', 'legacy080@fixture.invalid', 'synthetic-hash', 'ADMIN') RETURNING id
      `, [org.rows[0]!.id]);
      await pool.query(`
        INSERT INTO demo_datasets (organization_id, dataset_key, seed_version, created_by)
        VALUES ($1, 'platform-fixture', 'v1', $2)
      `, [org.rows[0]!.id, operator.rows[0]!.id]);
      const env = { ...process.env, DATABASE_URL: source.toString(), HEALTH_SCHEMA_VERSION: PLATFORM_ACCESS_V6_HEAD };
      const migrate = () => exec(process.execPath, [path.join(dist, 'migrate.js')], { env });
      await expect(migrate()).rejects.toThrow('DEMO_RETIREMENT_PRECONDITION_FAILED');
      const before = await pool.query('SELECT count(*)::int AS n FROM schema_migrations');
      expect(before.rows).toEqual([{ n: 79 }]);
      await pool.query("DELETE FROM demo_datasets WHERE dataset_key='platform-fixture'");

      const catalog = await loadMigrationCatalog(migrations);
      const releases = path.join(root, 'releases');
      const entries080 = catalog.entries.slice(0, 80);
      const unmarkedSha = 'd'.repeat(40);
      const catalog080Directory = createRecoveryReleaseFixture(releases, unmarkedSha, entries080);
      const catalog080 = await loadMigrationCatalog(catalog080Directory);
      const migrate080 = () => runMigrations({
        migrationsDirectory: catalog080Directory, store: new PostgresMigrationStore(pool),
        logger: { info() {}, error() {} },
      });
      await expect(migrate080()).resolves.toEqual({ appliedVersions: [PLATFORM_ACCESS_V3_HEAD] });
      await expect(migrate080()).resolves.toEqual({ appliedVersions: [] });
      await expect(checkDatabaseSchemaCompatibility({ pool, catalog: catalog080 }))
        .resolves.toMatchObject({ status: 'COMPATIBLE' });
      const archiveOrId = await makePackage(source, null);
      const markedSha = '1'.repeat(40);
      createRecoveryReleaseFixture(releases, markedSha, entries080, true);
      for (const [releaseSha, targetDatabase, marked] of [[markedSha, v3Restored, true],
        [unmarkedSha, unmarked080, false]] as const) {
        const result = await new RestoreService({
          releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
          platformAccessAdminDatabaseUrl: marked ? adminUrl : undefined,
          productionDatabaseUrl: source.toString(), workspaceRoot: path.join(root, 'workspace'),
          evidenceDirectory: path.join(root, 'evidence'),
        }).restore({ archiveOrId, targetDatabase, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
        expect(result.evidence.schemaVersion).toBe(PLATFORM_ACCESS_V3_HEAD);
        expect(result.evidence.platformAccess).toBe(marked ? 'VERIFIED' : undefined);
        expect(result.evidence.runtimeAccess).toBe(marked ? 'FENCED' : undefined);
      }
      await expectSealedFence(v3Restored);
      // Retire the unmarked 080 target owned by the restore loader before the
      // marked V4/081 restore checks the loader's ownership transfer scope.
      await cluster.query(`DROP DATABASE ${unmarked080}`);

      const entries081 = catalog.entries.slice(0, 81);
      const unmarked081Sha = '2'.repeat(40);
      const catalog081Directory = createRecoveryReleaseFixture(releases, unmarked081Sha, entries081);
      await expect(runMigrations({
        migrationsDirectory: catalog081Directory, store: new PostgresMigrationStore(pool),
        logger: { info() {}, error() {} },
      })).resolves.toEqual({ appliedVersions: [PLATFORM_ACCESS_V4_HEAD] });
      const v4AvatarBytes = jpegAvatarBytes(4);
      const v4AvatarHash = createHash('sha256').update(v4AvatarBytes).digest('hex');
      await pool.query(`
        INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
        VALUES ($1, $2, 'image/jpeg', $3, $4, $5)
      `, [org.rows[0]!.id, operator.rows[0]!.id, v4AvatarBytes, v4AvatarBytes.length, v4AvatarHash]);
      const archive081 = await makePackage(source, null);
      const marked081Sha = '3'.repeat(40);
      createRecoveryReleaseFixture(releases, marked081Sha, entries081, true);
      const v4Result = await new RestoreService({
        releaseSha: marked081Sha, targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: source.toString(),
        workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(root, 'evidence'),
      }).restore({
        archiveOrId: archive081, targetDatabase: v4Restored,
        mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true,
      });
      expect(v4Result).toMatchObject({
        outcome: 'READY_FOR_CUTOVER', evidence: {
          schemaVersion: PLATFORM_ACCESS_V4_HEAD, platformAccess: 'VERIFIED', runtimeAccess: 'FENCED',
        },
      });
      await expectSealedFence(v4Restored);
      await onDatabase(v4Restored, undefined, async (client) => {
        await verifyPlatformAccess(client, v4Restored, roles, 'restore-fenced');
        await expect(client.query(`
          SELECT a.image FROM user_avatars a
          JOIN users u ON (u.organization_id, u.id) = (a.organization_id, a.user_id)
          WHERE u.email='legacy080@fixture.invalid'
        `)).resolves.toMatchObject({ rows: [{ image: v4AvatarBytes }] });
      });

      await expect(migrate()).resolves.toMatchObject({ stdout: expect.stringContaining(PLATFORM_ACCESS_V6_HEAD) });
      expect((await migrate()).stdout).not.toContain('Migration applied:');
      await expect(exec(process.execPath, [path.join(dist, 'schema-check.js')], { env }))
        .resolves.toMatchObject({ stdout: expect.stringContaining('Schema check: COMPATIBLE') });
      await onDatabase(legacy080, roles.runtime, (client) => assertLegacyPlatformRollback(client, legacy080, roles.runtime));
    } finally {
      await pool.end();
    }
  }, 120_000);
});
