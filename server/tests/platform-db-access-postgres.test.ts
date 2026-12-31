import { verifyPendingInventory } from '../pending/eng-b1-access.mjs';
import { exerciseE1 } from './support/eng-e1.js';
import { createFollowUpPlanReader, createVisitHistoryReader } from '../src/modules/job-cards/follow-up-plans.js';
import { exerciseCardReads, legacyCardReader } from './helpers/eng-card-reads.js';
import { assertRoutineStartEvidence } from '../src/modules/job-cards/routine-start-command.js';
import { assertRestoredVisitCycles, supportsCancellation } from '../src/modules/job-cards/visit-cycle.js';
import { startFixtureCycle } from './helpers/eng-cycle-fixture.js';
import * as liveDuration from '../src/modules/job-cards/job-card-duration.js';
import * as liveDraft from '../src/modules/job-cards/meeting-draft.js';
import { oneOffCases, cancellationCases, exerciseAcceptance, type LedgerScenario } from './helpers/eng-acceptance.js';
import { exerciseMeetingSubmissions } from './helpers/eng-submit.js';
import type { MeetingSource } from '../src/modules/job-cards/meeting-submission.js';
import { evaluateSubmission, validateSubmission } from '../src/modules/job-cards/submission-policy.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import * as engHost from '../src/db/eng-host.js';
import { resolveRelease, type Release, hostProfileDigest, migrationIdentity, sha256, verifyRebind, verifyStartup, type HostRecord } from '../src/db/eng-gates.js';
import { peopleCheckpointFixture } from './helpers/people-checkpoint.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';

import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { MIGRATION_ADVISORY_LOCK_KEY, PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { loadInstalledRecoveryCatalog } from '../src/db/recovery-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { transferEngGuardOwnership, assertLegacyPlatformRollback, configurePlatformAccess, PLATFORM_ACCESS_V1_HEAD, PLATFORM_ACCESS_V2_HEAD, PLATFORM_ACCESS_V3_HEAD, PLATFORM_ACCESS_V4_HEAD, PLATFORM_ACCESS_V13_HEAD, PLATFORM_ACCESS_V12, PLATFORM_ACCESS_V11_HEAD, PLATFORM_ACCESS_V12_HEAD, platformContractHead, platformContractMarker, platformDatabaseIdentity, verifyPlatformAccess } from '../src/db/platform-access.js';
import { checkDatabaseSchemaCompatibility } from '../src/db/schema-compatibility.js';
import { LocalBackupEngine } from '../src/modules/backup/engine.js';
import { PostgresBackupRepository, presentRun } from '../src/modules/backup/repository.js';
import { BackupService, type BackupServiceTransitionPrimitives } from '../src/modules/backup/service.js';
import { LeaseBoundBackupService } from '../src/modules/backup/worker.js';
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
import { verifyEngGuards, verifyEngInventory, verifyEngRestoreSlots } from '../src/db/eng-access.js';
import { engAclDigest, engProfileV1, engProfileV2, engProfileV3 } from '../src/db/eng-acl-digest.js';
import { outcomeGuardHashesFor, resealRestoredGuards, verifyOutcomeGuards } from '../src/db/outcome-access.js';

import { assertRestoredMeetingHistory } from '../src/modules/job-cards/meeting-history-restore.js';
const adminUrl = process.env.PLATFORM_TEST_ADMIN_URL;
const peerUrl = process.env.PLATFORM_TEST_PEER_ADMIN_URL;
if (process.env.PLATFORM_TEST_REQUIRED === '1' && (!adminUrl || !peerUrl)) {
  throw new Error('Both isolated platform PostgreSQL fixtures are required');
}
const exec = promisify(execFile);
const latestMigrations = fileURLToPath(new URL('../src/db/migrations/', import.meta.url));
const dist = fileURLToPath(new URL('../dist/db/', import.meta.url));
const suffix = randomUUID().replaceAll('-', '').slice(0, 9);
const roles = { owner: `plat_owner_${suffix}`, migrator: `plat_migrator_${suffix}`, runtime: `plat_runtime_${suffix}` };
const guardRole = `plat_guard_${suffix}`;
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
const engLoader = `plat_eng_loader_${suffix}`;
const engRehearsal = `plat_eng_rehearsal_${suffix}`;
const engRoundtrip = `plat_eng_roundtrip_${suffix}`;
const engFenced = `plat_eng_fenced_${suffix}`;
const engV1 = `plat_eng_v1_${suffix}`;
const engUpgrade = `plat_eng_upgrade_${suffix}`;
const engArchive089 = `plat_eng_archive_089_${suffix}`;
const engMarked = `plat_eng_marked_${suffix}`;
const engUnmarked = `plat_eng_unmarked_${suffix}`;
const engExtraRoutine = `plat_eng_extra_${suffix}`;
const engModifiedBody = `plat_eng_body_${suffix}`;
const engDroppedTrigger = `plat_eng_trigger_${suffix}`;
const engChangedConstraint = `plat_eng_constraint_${suffix}`;
const engSlotMismatch = `plat_eng_slot_${suffix}`;
const engChangedColumn = `plat_eng_column_${suffix}`;
const engHistorySemantics = `plat_eng_semantics_${suffix}`;
const engSuperuserLoader = `plat_eng_super_${suffix}`;

function url(database: string, login?: string, host = adminUrl!) {
  const value = new URL(host);
  value.pathname = `/${database}`;
  if (login) {
    value.username = login;
    value.password = password;
  }
  return value.toString();
}

async function onDatabase<T>(database: string, login: string | undefined, work: (client: Client) => Promise<T>, host = adminUrl!): Promise<T> {
  const client = new Client({ connectionString: url(database, login, host) });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

/**
 * Run the 087 reseal guard checks on a restored target inside a rolled-back
 * transaction (after the same PUBLIC REVOKEs the reseal applies) and return
 * the first failure, so each tamper case proves which ENG check detects it.
 */
async function engDetection(client: Client, owner: string): Promise<string> {
  await client.query('BEGIN');
  try {
    await client.query('REVOKE ALL ON SCHEMA servora_guard FROM PUBLIC');
    await client.query('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA servora_guard FROM PUBLIC');
    await verifyOutcomeGuards(client, owner, outcomeGuardHashesFor(PLATFORM_ACCESS_V12_HEAD), PLATFORM_ACCESS_V12_HEAD);
    await verifyEngGuards(client, owner);
    await verifyEngInventory(client, PLATFORM_ACCESS_V12_HEAD);
    await verifyEngRestoreSlots(client);
    await assertRestoredMeetingHistory(client);
    return 'NONE';
  } catch (error) {
    return (error as Error).message;
  } finally {
    await client.query('ROLLBACK');
  }
}

async function createScramFixtureLogin(role: string, attributes: 'NOINHERIT' | 'CREATEDB', host = adminUrl!) {
  const admin = new URL(host);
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
  const checkpoints = new Map<string, Awaited<ReturnType<typeof peopleCheckpointFixture>>>();
  let markedArchive: string;
  let migrations: string;
  let latestVersions: string[];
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
    const catalog = await loadMigrationCatalog(latestMigrations);
    migrations = await mkdtemp(path.join(root, 'migrations-089-'));
    for (const entry of catalog.entries.slice(0, 89)) await copyFile(entry.path, path.join(migrations, entry.filename));
    latestVersions = catalog.entries.map(({ version }) => version);
    expectedVersions = latestVersions.slice(0, 89);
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
          incompleteProducerTarget, failedConsumerTarget, abortedStreamTarget, killedStreamTarget,
          engV1, engArchive089, engUpgrade + '_090', engUpgrade, engFenced, engRoundtrip, engRehearsal, engMarked, engUnmarked, engExtraRoutine, engModifiedBody, engDroppedTrigger,
          engChangedConstraint, engSlotMismatch, engChangedColumn, engHistorySemantics, engSuperuserLoader]) {
          await cluster.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
        }
        await cluster.query(`DROP ROLE IF EXISTS ${engLoader}, ${guardRole}, ${outsider}, ${intermediate}, ${restoreRole}, ${streamRestoreRole}, ${roles.runtime}, ${roles.migrator}, ${roles.owner}`);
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

  it('verifies a distinct non-login V5b guard without memberships in either direction', async () => {
    const check = (guard = guardRole, scope = [clean, roles.owner, roles.migrator, roles.runtime, guard]) =>
      exec(process.execPath, [path.join(dist, 'platform-access-cli.js'), 'verify-v5b-roles'], { env: {
        ...process.env, ...roleEnv, PLATFORM_DB_ADMIN_URL: adminUrl, PLATFORM_DB_NAME: clean,
        PLATFORM_EXPECTED_DB_IDENTITY: identity, DB_GUARD_ROLE: guard, PLATFORM_APPROVED_ROLE_SCOPE: scope.join(':'),
      } });
    await expect(check('')).rejects.toThrow('PLATFORM_ACCESS_IDENTIFIER_INVALID');
    await expect(check(roles.runtime)).rejects.toThrow('PLATFORM_ACCESS_ROLE_COLLISION');
    await expect(check(guardRole, [clean, roles.owner, roles.migrator, roles.runtime]))
      .rejects.toThrow('PLATFORM_ACCESS_ROLE_SCOPE_MISMATCH');
    await expect(check()).rejects.toThrow('PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID');
    await cluster.query(`CREATE ROLE ${guardRole} LOGIN NOINHERIT`);
    await expect(check()).rejects.toThrow('PLATFORM_ACCESS_ROLE_ATTRIBUTES_INVALID');
    await cluster.query(`ALTER ROLE ${guardRole} NOLOGIN`);
    for (const [parent, member] of [[guardRole, roles.runtime], [roles.owner, guardRole]]) {
      await cluster.query(`GRANT ${parent} TO ${member}`);
      await expect(check()).rejects.toThrow('PLATFORM_ACCESS_ROLE_MEMBERSHIP_INVALID');
      await cluster.query(`REVOKE ${parent} FROM ${member}`);
    }
    await expect(check()).resolves.toMatchObject({ stdout: 'PLATFORM_DB_ACCESS=VERIFY-V5B-ROLES_PASS\n' });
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
    expect(results.flatMap(({ stdout }) => stdout.match(/Migration applied:/g) ?? [])).toHaveLength(latestVersions.length);
    await onDatabase(clean, undefined, async (client) => {
      await configurePlatformAccess(client, { database: clean, previousOwner: roles.owner, roles, expectedVersions: latestVersions });
      await client.query('GRANT SELECT ON public.organizations TO PUBLIC');
      await expect(verifyPlatformAccess(client, clean, roles)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await client.query('REVOKE SELECT ON public.organizations FROM PUBLIC');
    });
    const check = await exec(process.execPath, [path.join(dist, 'schema-check.js')], { env: {
      ...process.env, ...roleEnv, PLATFORM_DB_NAME: clean, DATABASE_URL: url(clean, roles.runtime),
      SERVORA_REQUIRE_PLATFORM_ACCESS: '1', HEALTH_SCHEMA_VERSION: latestVersions.at(-1),
    } });
    expect(check.stdout).toContain('Platform DB access: VERIFIED');
    await onDatabase(clean, roles.runtime, async (client) => {
      await verifyPlatformAccess(client, clean, roles);
      await client.query("INSERT INTO organizations (name, timezone) VALUES ('Platform fixture', 'UTC')");
      await expect(client.query('SELECT count(*)::int AS n FROM schema_migrations'))
        .resolves.toMatchObject({ rows: [{ n: latestVersions.length }] });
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
      const credentials = { resetTemporaryPassword: async () => { throw new Error('Unexpected reset'); },
        validateNewPassword: () => undefined, hashPassword: async () => 'synthetic-hash' };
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
          await expect(configurePlatformAccess(admin, { database: clean, previousOwner: roles.owner, roles, expectedVersions: latestVersions }))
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

  async function makePackage(source: URL, releaseSha: string | null, release?: Release, scheduled = false) {
    const runtime = new Pool({ connectionString: source.toString() });
    try {
      const repository = new PostgresBackupRepository(runtime);
      const backup = new BackupService(repository);
      let service: BackupServiceTransitionPrimitives = backup;
      let runId: string;
      if (scheduled) {
        const now = new Date();
        const localDate = now.toISOString().slice(0, 10);
        const request = await repository.enqueueScheduledRun({
          id: randomUUID(), scope: 'DATABASE', retentionClass: 'DAILY', createdAt: now,
          slotKey: `fixture:${localDate}`, localDate, scheduledFor: now,
        });
        if (request.kind !== 'created') throw new Error(`Scheduled fixture backup was ${request.kind}`);
        expect(request.run.formatVersion).toBe(1);
        runId = request.run.id;
        const token = randomUUID();
        const claim = await repository.claimNextRun(now, token, new Date(now.getTime() + 60_000));
        expect(claim?.run.id).toBe(runId);
        service = new LeaseBoundBackupService(backup, token);
      } else {
        const organization = (await runtime.query<{ id: string }>('SELECT id FROM organizations ORDER BY created_at LIMIT 1')).rows[0]!;
        const user = (await runtime.query<{ id: string }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, 'Platform Admin', $2, 'synthetic-hash', 'ADMIN') RETURNING id`,
          [organization.id, `${randomUUID()}@platform.invalid`],
        )).rows[0]!;
        const request = await backup.requestManualBackup({
          id: user.id, organizationId: organization.id, name: 'Platform Admin', email: 'platform@fixture.invalid',
          role: 'ADMIN', mustChangePassword: false, isActive: true, version: 1,
        }, { clientActionId: randomUUID(), scope: 'DATABASE' });
        expect(request.formatVersion).toBe(1);
        runId = request.id;
      }
      const packaged = await new LocalBackupEngine({
        repository, service, pool: runtime, databaseUrl: source.toString(),
        tempRoot: path.join(root, 'packages'), filesRoot: null,
        release, application: { applicationVersion: 'platform-test', gitCommit: releaseSha },
      }).buildLocalBackup(runId);
      if (packaged.outcome !== 'packaged') throw new Error(`Fixture backup failed: ${packaged.failureCode}`);
      const stored = await repository.findRunById(runId);
      expect(stored).toMatchObject({ origin: scheduled ? 'SCHEDULED' : 'MANUAL',
        phase: 'PACKAGE', formatVersion: packaged.manifest.formatVersion });
      expect(presentRun(stored!).formatVersion).toBe(packaged.manifest.formatVersion);
      await service.markFailed(runId, 'R2_UPLOAD_FAILED', 'Synthetic local restore fixture ends before remote upload');
      checkpoints.set(packaged.packagePath, await peopleCheckpointFixture(runtime, root));
      return packaged.packagePath;
    } finally {
      await runtime.end();
    }
  }

  it('seals a real V13/090 BR7 restore before READY and rejects a missing or broken ACL contract', async () => {
    const catalog = await loadMigrationCatalog(latestMigrations);
    const releaseSha = 'f'.repeat(40);
    const releases = path.join(root, 'releases');
    const installedCatalog = createRecoveryReleaseFixture(releases, releaseSha, catalog.entries, true);
    expect(await readFile(path.join(installedCatalog, '..', 'platform-db-access.version'), 'utf8'))
      .toBe('servora-platform-db-access-v13\n');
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
      ...checkpoints.get(archiveOrId),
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
        schemaVersion: PLATFORM_ACCESS_V13_HEAD, platformAccess: 'VERIFIED', runtimeAccess: 'FENCED',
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
        database: restored, previousOwner: roles.owner, roles, expectedVersions: latestVersions,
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
      ...checkpoints.get(markedArchive),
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
        ...checkpoints.get(markedArchive),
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
      ...checkpoints.get(markedArchive),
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
        ...checkpoints.get(archiveOrId),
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
        ...checkpoints.get(archiveOrId),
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

  it('keeps the zero-demo gate and exact 080/081 restores before upgrading unmarked legacy to 090', async () => {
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
      const env = { ...process.env, DATABASE_URL: source.toString(), HEALTH_SCHEMA_VERSION: PLATFORM_ACCESS_V13_HEAD };
      const migrate = () => exec(process.execPath, [path.join(dist, 'migrate.js')], { env });
      await expect(migrate()).rejects.toThrow('DEMO_RETIREMENT_PRECONDITION_FAILED');
      const before = await pool.query('SELECT count(*)::int AS n FROM schema_migrations');
      expect(before.rows).toEqual([{ n: 79 }]);
      await pool.query("DELETE FROM demo_datasets WHERE dataset_key='platform-fixture'");

      const catalog = await loadMigrationCatalog(latestMigrations);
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
          ...checkpoints.get(archiveOrId),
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
        ...checkpoints.get(archive081),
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

      await expect(migrate()).resolves.toMatchObject({ stdout: expect.stringContaining(PLATFORM_ACCESS_V13_HEAD) });
      expect((await migrate()).stdout).not.toContain('Migration applied:');
      await expect(exec(process.execPath, [path.join(dist, 'schema-check.js')], { env }))
        .resolves.toMatchObject({ stdout: expect.stringContaining('Schema check: COMPATIBLE') });
      await onDatabase(legacy080, roles.runtime, (client) => assertLegacyPlatformRollback(client, legacy080, roles.runtime));
    } finally {
      await pool.end();
    }
  }, 120_000);

  async function insertFixture(client: Client, table: string, columns: Record<string, unknown>): Promise<string> {
    const names = Object.keys(columns);
    const values = Object.values(columns);
    const placeholders = names.map((_, index) => `$${index + 1}`).join(', ');
    const result = await client.query<{ id: string }>(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${placeholders}) RETURNING id`, values,
    );
    return result.rows[0]!.id;
  }

  /** Minimal valid ENG graph at 087: one open TYPED_HELD submission. */
  async function seedEngOpenSubmission(client: Client) {
    const org = (await client.query<{ id: string }>('SELECT id FROM organizations ORDER BY created_at LIMIT 1')).rows[0]!.id;
    const user = await insertFixture(client, 'users', {
      organization_id: org, name: 'ENG restore actor', email: `${randomUUID()}@eng-restore.invalid`,
      password_hash: 'synthetic-hash', role: 'MANAGER',
    });
    const customer = await insertFixture(client, 'customers', {
      organization_id: org, name: `ENG restore customer ${suffix}`, customer_type: 'clinic', status: 'active',
    });
    const contact = await insertFixture(client, 'contacts', {
      organization_id: org, customer_id: customer, name: 'Dr. ENG restore', title: 'Başhekim',
    });
    const card = await insertFixture(client, 'job_cards', {
      organization_id: org, type: 'SALES_MEETING', status: 'IN_PROGRESS', title: 'ENG restore card',
      assigned_to: user, created_by: user, customer_id: customer, contact_id: contact,
      engagement_kind: 'CUSTOMER_VISIT', accepted_at: '2026-12-01T08:30:00.000Z', accepted_by: user,
      started_at: '2026-12-01T09:00:00.000Z',
    });
    // The meeting detail PK is job_card_id; there is no surrogate id column.
    await client.query('INSERT INTO job_card_meeting_details (job_card_id, organization_id) VALUES ($1, $2)', [card, org]);
    // ENG-2b: the submit activity carries the V1 history marker of its snapshot
    // and, like the 049 writer, the operation's client action id.
    const submissionId = randomUUID();
    const clientActionId = randomUUID();
    const activity = await insertFixture(client, 'job_card_activity_logs', {
      organization_id: org, job_card_id: card, actor_id: user, event_type: 'JOB_SUBMITTED_FOR_APPROVAL',
      created_at: '2026-12-01T10:00:00.000Z', client_action_id: clientActionId,
      metadata: JSON.stringify({ engHistory: {
        evidenceVersion: 1, kind: 'SUBMIT', submissionId, previousJobVersion: 1, resultingJobVersion: 2,
        effectConfirmationUsed: false,
      } }),
    });
    // ENG-2b: intent and receipt share one 049 identity in the single namespace.
    const operationKey = `JOB_SUBMIT_FOR_APPROVAL:${card}`;
    const intent = await insertFixture(client, 'job_card_lifecycle_intents', {
      organization_id: org, job_card_id: card, user_id: user, client_action_id: clientActionId,
      operation_key: operationKey, command: 'SUBMIT_FOR_APPROVAL', expected_version: 1,
      state: 'COMPLETED', reserved_at: '2026-12-01T09:59:00.000Z', expires_at: '2026-12-01T10:04:00.000Z',
      completed_at: '2026-12-01T10:00:05.000Z',
    });
    const receipt = await insertFixture(client, 'processed_actions', {
      organization_id: org, user_id: user, client_action_id: clientActionId,
      operation_key: operationKey, status: 'completed', status_code: 200,
      response_body: '{"ok":true}', completed_at: '2026-12-01T10:00:06.000Z',
    });
    const submission = await insertFixture(client, 'job_card_meeting_submissions', {
      id: submissionId, organization_id: org, job_card_id: card, submitted_by: user, assigned_to_at_submit: user,
      previous_version: 1, submitted_version: 2, submitted_at: '2026-12-01T10:00:00.000Z',
      submit_actor_role: 'MANAGER', submit_activity_id: activity, submit_intent_id: intent,
      submit_receipt_id: receipt, snapshot_version: 1, source: 'TYPED', validation_policy_version: 1,
      validation_branch: 'TYPED_HELD', customer_id: customer, engagement_kind: 'CUSTOMER_VISIT',
      planned_contact_id: contact, meeting_at: '2026-12-01T09:15:00.000Z',
      meeting_summary: 'ENG restore görüşmesi', occurrence: 'HELD', typed_outcome: 'INTERESTED',
      follow_up_intent: 'NO_ADDITIONAL_FOLLOW_UP', declaration_actor_id: user,
      declaration_customer_id: customer, declaration_engagement_kind: 'CUSTOMER_VISIT',
      declaration_at: '2026-12-01T09:20:00.000Z',
    });
    return { card, submission, activity, intent, receipt };
  }

  // Keep the exact 089 template for prior releases and controlled ENG-B.1 fixtures.
  it('publishes V12/089 and upgrades an applied 087 split-role database in place', async () => {
    expect(PLATFORM_ACCESS_V12).toBe('servora-platform-db-access-v12');
    expect(PLATFORM_ACCESS_V12_HEAD).toBe('089_callback_source_evidence');
    expect(platformContractHead(PLATFORM_ACCESS_V12)).toBe(PLATFORM_ACCESS_V12_HEAD);
    expect(platformContractMarker(PLATFORM_ACCESS_V12_HEAD)).toBe(PLATFORM_ACCESS_V12);
    // The suite runs against two separately initialized PG17 clusters.
    expect((await platformDatabaseIdentity(peer)).split(':')[0]).not.toBe(identity.split(':')[0]);

    const catalog = await loadMigrationCatalog(migrations);
    expect(catalog.entries.at(-1)?.version).toBe(PLATFORM_ACCESS_V12_HEAD);
    const prefix = await mkdtemp(path.join(root, 'eng-upgrade-087-'));
    for (const entry of catalog.entries.slice(0, 87)) await copyFile(entry.path, path.join(prefix, entry.filename));

    await cluster.query(`CREATE DATABASE ${engUpgrade} OWNER ${roles.owner}`);
    // The migration login keeps the ownership contract: DDL runs as the
    // NOLOGIN owner through its granted SET privilege, never as runtime.
    const pool = new Pool({ connectionString: url(engUpgrade, roles.migrator), options: `-c role=${roles.owner}` });
    try {
      await expect(cluster.query(
        'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1', [engUpgrade],
      )).resolves.toMatchObject({ rows: [{ owner: roles.owner }] });
      await runMigrations({ migrationsDirectory: prefix, store: new PostgresMigrationStore(pool) });
      await expect(pool.query('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1'))
        .resolves.toMatchObject({ rows: [{ version: '087_eng_meeting_history' }] });
      await onDatabase(engUpgrade, undefined, c => configurePlatformAccess(c, {
        database: engUpgrade, previousOwner: roles.owner, roles, expectedVersions: expectedVersions.slice(0, 87),
      }));
      await expect(runMigrations({ migrationsDirectory: migrations, store: new PostgresMigrationStore(pool) }))
        .resolves.toEqual({ appliedVersions: [PLATFORM_ACCESS_V11_HEAD, PLATFORM_ACCESS_V12_HEAD] });
      // The old V10 table grants cannot pass V12 admission before reconfiguration.
      await expect(onDatabase(engUpgrade, roles.runtime, c => verifyPlatformAccess(c, engUpgrade, roles)))
        .rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await expect(runMigrations({ migrationsDirectory: migrations, store: new PostgresMigrationStore(pool) }))
        .resolves.toEqual({ appliedVersions: [] });
    } finally { await pool.end(); }

    await onDatabase(engUpgrade, undefined, (client) => configurePlatformAccess(client, {
      database: engUpgrade, previousOwner: roles.owner, roles, expectedVersions,
    }));
    await onDatabase(engUpgrade, roles.runtime, async (client) => {
      await verifyPlatformAccess(client, engUpgrade, roles);
      const privileges = await client.query<Record<string, boolean>>(`
        SELECT
          has_table_privilege(current_user,'public.job_card_meeting_submissions','SELECT') AS submissions_select,
          has_table_privilege(current_user,'public.job_card_meeting_submissions','INSERT') AS submissions_insert,
          has_table_privilege(current_user,'public.job_card_meeting_submissions','UPDATE') AS submissions_update,
          has_table_privilege(current_user,'public.job_card_meeting_submissions','DELETE') AS submissions_delete,
          has_table_privilege(current_user,'public.job_card_meeting_submission_resolutions','SELECT') AS resolutions_select,
          has_table_privilege(current_user,'public.job_card_meeting_submission_resolutions','INSERT') AS resolutions_insert,
          has_table_privilege(current_user,'public.job_card_meeting_submission_resolutions','UPDATE') AS resolutions_update,
          has_table_privilege(current_user,'public.job_card_meeting_submission_resolutions','DELETE') AS resolutions_delete
      `);
      expect(privileges.rows).toEqual([{
        submissions_select: true, submissions_insert: true, submissions_update: false, submissions_delete: false,
        resolutions_select: true, resolutions_insert: true, resolutions_update: false, resolutions_delete: false,
      }]);
    });
    // Preserve the released V5a template before the V5b tests change its ACL.
    await cluster.query(`CREATE DATABASE ${engArchive089} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    await onDatabase(engArchive089, undefined, c => configurePlatformAccess(c, {
      database: engArchive089, previousOwner: roles.owner, roles, expectedVersions,
    }));
    await onDatabase(engArchive089, roles.runtime, async c => {
      await c.query("INSERT INTO organizations (name, timezone) VALUES ('089 archive', 'UTC')");
    });
  }, 180_000);

  it('ENG V13 upgrades 089 once, rejects drift and keeps the ledger read-only under V5a', async () => {
    const database = engUpgrade + '_090';
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const pool = new Pool({ connectionString: url(database, roles.migrator), options: `-c role=${roles.owner}` });
    try {
      const script = await readFile(path.join(latestMigrations, '090_eng_visit_ledger.sql'), 'utf8');
      // Check the SQL itself even if the caller does not require an ordered prefix.
      const probe = await pool.connect();
      try {
        for (const drift of [
          "UPDATE schema_migrations SET version='001_alternate' WHERE version='001_auth_foundation'",
          'CREATE TABLE visit_cycles(id uuid)',
        ]) {
          await probe.query('BEGIN');
          try {
            await probe.query(drift);
            await expect(probe.query(script)).rejects.toThrow('Unexpected pre-ledger catalog');
          } finally { await probe.query('ROLLBACK'); }
        }
      } finally { probe.release(); }
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      const migration = { migrationsDirectory: latestMigrations, store: new PostgresMigrationStore(pool), requireOrderedPrefix: true };
      await expect(runMigrations(migration)).resolves.toEqual({ appliedVersions: ['090_eng_visit_ledger'] });
      await expect(runMigrations(migration)).resolves.toEqual({ appliedVersions: [] });
      await onDatabase(database, undefined, async admin => {
        const input = { database, previousOwner: roles.owner, roles, expectedVersions: latestVersions };
        await expect(verifyPlatformAccess(admin, database, roles)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
        await expect(configurePlatformAccess(admin, { ...input, expectedVersions })).rejects.toThrow();
        await expect(configurePlatformAccess(admin, { ...input, expectedIdentity: await platformDatabaseIdentity(admin),
          profile: { kind: 'v5b', guard: guardRole } })).rejects.toThrow('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
        await configurePlatformAccess(admin, input);
        await onDatabase(database, roles.runtime, async runtime => {
          await verifyPlatformAccess(runtime, database, roles);
          expect((await runtime.query('SELECT * FROM visit_cycle_evidence')).rows).toEqual([]);
          expect((await runtime.query('SELECT detail_format FROM job_card_meeting_details')).rows)
            .toEqual([{ detail_format: null }]);
          await checkDetailColumns(runtime, false);
          expect((await runtime.query('UPDATE job_card_meeting_details SET meeting_at=now()')).rowCount).toBe(1);
          await expect(runtime.query('DELETE FROM submission_schema_retries WHERE false')).rejects.toMatchObject({ code: '42501' });
          await expect(runtime.query("UPDATE visit_cycles SET state=state WHERE false")).rejects.toMatchObject({ code: '42501' });
        });
        for (const sql of [
          `DO $$ DECLARE fk name; BEGIN
            SELECT tgname INTO STRICT fk FROM pg_trigger
              WHERE tgrelid='visit_cycle_members'::regclass AND tgisinternal ORDER BY oid LIMIT 1;
            EXECUTE format('ALTER TABLE visit_cycle_members DISABLE TRIGGER %I', fk);
          END $$`,
          'ALTER TABLE visit_cycles DROP CONSTRAINT visit_cycles_pkey CASCADE',
          'ALTER VIEW visit_origin_evidence RESET (security_invoker)',
          'ALTER TABLE job_cards DISABLE TRIGGER visit_tip_commit',
          'ALTER FUNCTION check_visit_cycle() SECURITY DEFINER',
          'ALTER TABLE submission_preference_manifest ADD extra text',
          'DROP INDEX visit_cycles_customer',
          'GRANT EXECUTE ON FUNCTION check_visit_cycle() TO PUBLIC',
          `GRANT INSERT ON draft_time_preferences TO ${roles.runtime}`,
        ]) {
          await admin.query('BEGIN');
          try {
            await admin.query(sql);
            await expect(verifyPlatformAccess(admin, database, roles), sql).rejects.toThrow(/PLATFORM_ACCESS_(OBJECT_INVENTORY|ACL)_MISMATCH/);
          } finally { await admin.query('ROLLBACK'); }
        }
      });
    } finally { await pool.end(); }
  }, 90_000);

  it('V13 profile upgrades V12 without widening V5a, binds startup and fences format 2 restore', async () => {
    const database = engUpgrade + '_v3';
    const restored = database + '_restored';
    const releaseSha = 'f3'.repeat(20);
    const v2 = { kind: 'v5b', guard: guardRole } as const;
    const profile = { ...v2, profileVersion: 3 } as const;
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    const env = { ...roleEnv, PLATFORM_DB_NAME: database, DB_GUARD_ROLE: guardRole };
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    try {
      await onDatabase(database, undefined, async admin => {
        const prior = { database, previousOwner: roles.owner, roles, expectedVersions, profile: v2,
          expectedIdentity: await platformDatabaseIdentity(admin) };
        await configurePlatformAccess(admin, prior);
        await transferEngGuardOwnership(admin, prior, 'prepare');
        const migrator = new Pool({ connectionString: url(database, roles.migrator), options: `-c role=${roles.owner}` });
        try {
          await runMigrations({ migrationsDirectory: latestMigrations, store: new PostgresMigrationStore(migrator),
            requireOrderedPrefix: true });
        } finally { await migrator.end(); }
        const target = { ...prior, expectedVersions: latestVersions, profile };
        await expect(transferEngGuardOwnership(admin, target, 'finish')).rejects.toThrow();
        await admin.query(`GRANT DELETE ON visit_cycles TO ${roles.runtime}`);
        await expect(transferEngGuardOwnership(admin, target, 'upgrade-v3')).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
        await admin.query(`REVOKE DELETE ON visit_cycles FROM ${roles.runtime}`);
        await transferEngGuardOwnership(admin, target, 'upgrade-v3');
        await verifyPlatformAccess(admin, database, roles, 'active', profile);
        expect(await engAclDigest(admin, roles, guardRole)).toBe(engProfileV3.activeAclDigest);
        for (const sql of [
          `GRANT UPDATE(root_id) ON visit_cycles TO ${roles.runtime}`,
          `REVOKE UPDATE(state) ON visit_cycles FROM ${roles.runtime}`,
          `GRANT DELETE ON submission_preference_manifest TO ${roles.runtime}`,
          `REVOKE DELETE ON submission_schema_retries FROM ${roles.runtime}`,
          'GRANT EXECUTE ON FUNCTION check_visit_cycle() TO PUBLIC',
        ]) {
          await admin.query('BEGIN');
          try {
            await admin.query(sql);
            await expect(verifyPlatformAccess(admin, database, roles, 'active', profile), sql)
              .rejects.toThrow(/PLATFORM_ACCESS_.*MISMATCH/);
          } finally { await admin.query('ROLLBACK'); }
        }
      });
      await onDatabase(database, roles.runtime, async c => {
        await seedLegacyMeeting(c);
        await checkDetailColumns(c, true);
        await c.query('UPDATE visit_cycles SET current_id=current_id,version=version,state=state,end_activity_id=end_activity_id WHERE false');
        await c.query('DELETE FROM submission_schema_retries WHERE false');
        await expect(c.query('UPDATE visit_cycles SET root_id=root_id WHERE false')).rejects.toMatchObject({ code: '42501' });
        await expect(c.query('DELETE FROM visit_cycle_members WHERE false')).rejects.toMatchObject({ code: '42501' });
      });
      await exec(process.env.PG_DUMP_BIN ?? 'pg_dump',
        ['-Fc', '--no-owner', '--no-acl', '--file', path.join(root, 'v5b-v3.dump')],
        { env: postgresConnectionEnv(url(database)) });
      const { definition } = await installEngRelease(releaseSha, engProfileV3);
      const files = { releaseSha, installedSha: releaseSha, definition, marker: 'servora-platform-db-access-v13\n' };
      const now = new Date().toISOString();
      const record = { profileName: engProfileV3.profileName, profileVersion: 3,
        activeAclDigest: engProfileV3.activeAclDigest, databaseIdentity: await platformDatabaseIdentity(runtime),
        hostProfileDigest: hostProfileDigest(env), releaseSha, artifactSha256: 'e'.repeat(64),
        invocationId: randomUUID(), createdAt: now, updatedAt: now };
      const pending = resolveRelease({ ...files, host: JSON.stringify({ ...record, status: 'pending',
        ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(expectedVersions)) }) }, 'migration');
      await expect(verifyRebind(pending, runtime, env, latestVersions, record.invocationId))
        .resolves.toMatchObject({ migrationsApplied: 1, ledgerHead: PLATFORM_ACCESS_V13_HEAD });
      const release = resolveRelease({ ...files, host: JSON.stringify({ ...record, status: 'active',
        ledgerHead: PLATFORM_ACCESS_V13_HEAD, ledgerDigest: sha256(JSON.stringify(latestVersions)) }) });
      await verifyStartup(release, runtime, env, latestVersions);
      const source = new URL(url(database, roles.runtime));
      const archiveOrId = await makePackage(source, releaseSha, release);
      vi.stubEnv('DB_GUARD_ROLE', guardRole);
      const result = await new RestoreService({ ...checkpoints.get(archiveOrId), releaseSha,
        targetAdminDatabaseUrl: url('postgres', restoreRole), platformAccessAdminDatabaseUrl: adminUrl,
        productionDatabaseUrl: source.toString(), workspaceRoot: path.join(root, 'workspace'),
        evidenceDirectory: path.join(root, 'v3-evidence'),
      }).restore({ archiveOrId, targetDatabase: restored, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
      expect(result.evidence).toMatchObject({ schemaVersion: PLATFORM_ACCESS_V13_HEAD, runtimeAccess: 'FENCED',
        pendingProfile: { status: 'pending', fencedAclDigest: engProfileV3.fencedAclDigest,
          sourceProfile: { profileVersion: 3, activeAclDigest: engProfileV3.activeAclDigest } } });
      await expectSealedFence(restored);
      await onDatabase(restored, undefined, async c => {
        await verifyPlatformAccess(c, restored, roles, 'restore-fenced', profile);
        expect(await engAclDigest(c, roles, guardRole)).toBe(engProfileV3.fencedAclDigest);
      });
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE IF EXISTS ${restored}`);
      await cluster.query(`DROP DATABASE IF EXISTS ${database}`);
    }
  }, 120_000);

  it('upgrades an active v1 ACL only after 089 is verified and leaves v1 unchanged on rejection', async () => {
    const prefix = await mkdtemp(path.join(root, 'v1-'));
    for (const entry of (await loadMigrationCatalog(migrations)).entries.slice(0, 87)) {
      await copyFile(entry.path, path.join(prefix, entry.filename));
    }
    await cluster.query(`CREATE DATABASE ${engV1} OWNER ${roles.owner}`);
    const pool = new Pool({ connectionString: url(engV1, roles.migrator), options: `-c role=${roles.owner}` });
    const store = new PostgresMigrationStore(pool);
    try {
      await runMigrations({ migrationsDirectory: prefix, store });
      await onDatabase(engV1, undefined, async c => {
        const prior = { database: engV1, roles, previousOwner: roles.owner, expectedIdentity: await platformDatabaseIdentity(c),
          expectedVersions: expectedVersions.slice(0, 87), profile: { kind: 'v5b', guard: guardRole } as const };
        await configurePlatformAccess(c, prior);
        await expect(transferEngGuardOwnership(c, prior, 'upgrade-v2')).rejects.toThrow('PLATFORM_ACCESS_CATALOG_UNSUPPORTED');
        await onDatabase(engV1, roles.runtime, async runtime => {
          await expect(runtime.query('UPDATE job_card_meeting_details SET detail_format=1 WHERE false'))
            .rejects.toMatchObject({ code: '42501' });
        });
        await exec(process.env.PG_DUMP_BIN ?? 'pg_dump',
          ['-Fc', '--no-owner', '--no-acl', '--file', path.join(root, 'v5b-v1.dump')],
          { env: postgresConnectionEnv(url(engV1)) });
        await transferEngGuardOwnership(c, prior, 'prepare');
        await runMigrations({ migrationsDirectory: migrations, store, requireOrderedPrefix: true });
        const target = { ...prior, expectedVersions };
        await c.query('ALTER TABLE job_cards DISABLE TRIGGER eng_parent');
        await expect(transferEngGuardOwnership(c, target, 'upgrade-v2')).rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
        await c.query('ALTER TABLE job_cards ENABLE TRIGGER eng_parent');
        await transferEngGuardOwnership(c, target, 'upgrade-v2');
        await verifyPlatformAccess(c, engV1, roles, 'active', prior.profile);
      });
    } finally { await pool.end(); }
  }, 60_000);

  it('PG14b checks V5a runtime and the isolated migrator before guard transfer', async () => {
    const runtime = new Pool({ connectionString: url(engUpgrade, roles.runtime) });
    const migrator = new Pool({ connectionString: url(engUpgrade, roles.migrator) });
    try {
      await verifyStartup({ kind: 'v5a', head: PLATFORM_ACCESS_V12_HEAD }, runtime, {
        PLATFORM_DB_NAME: engUpgrade, DB_SCHEMA_OWNER_ROLE: roles.owner,
        DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime,
      }, expectedVersions);
      const credentials = migrationIdentity({ kind: 'v5a', head: PLATFORM_ACCESS_V12_HEAD }, {
        SERVORA_CONTROLLED_MIGRATION: '1', MIGRATION_DATABASE_URL: url(engUpgrade, roles.migrator),
        MIGRATION_EXPECTED_DATABASE: engUpgrade, MIGRATION_EXPECTED_LOGIN: roles.migrator,
        MIGRATION_OWNER_ROLE: roles.owner, MIGRATION_EXPECTED_IDENTITY: await platformDatabaseIdentity(runtime),
      }, 'servora-med-migrate');
      const store = new PostgresMigrationStore(migrator, credentials);
      await expect(runMigrations({ migrationsDirectory: migrations, store, requireOrderedPrefix: true }))
        .resolves.toEqual({ appliedVersions: [] });
    } finally { await Promise.all([runtime.end(), migrator.end()]); }
  });

  async function seedMeetingCard(c: Client) {
    await c.query(`
      INSERT INTO organizations(name,timezone) VALUES ('ENG fixture','UTC');
      INSERT INTO users(organization_id,name,email,password_hash,role)
        SELECT id,'Staff',id::text || '@eng.invalid','synthetic','STAFF' FROM organizations;
      INSERT INTO customers(organization_id,name,customer_type,status)
        SELECT id,'Customer','clinic','active' FROM organizations;
      INSERT INTO contacts(organization_id,customer_id,name,is_primary)
        SELECT organization_id,id,'Contact',true FROM customers;
      INSERT INTO job_cards(organization_id,type,title,customer_id,contact_id,assigned_to,created_by,engagement_kind)
        SELECT c.organization_id,'SALES_MEETING','Meeting',c.id,ct.id,u.id,u.id,'SALES_MEETING'
        FROM customers c JOIN contacts ct ON ct.customer_id=c.id JOIN users u ON u.organization_id=c.organization_id
    `);
  }

  // Install after verifying the exact release profile. Remove before
  // rechecking the profile or taking an archive. Only this test DB is used.
  async function withCycleFixture(database: string, run: () => Promise<void>) {
    await onDatabase(database, undefined, async client => {
      await client.query(`CREATE TABLE eng_fixture_cycles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
        root_id uuid NOT NULL UNIQUE, child_id uuid NOT NULL UNIQUE, resolution_id uuid NOT NULL UNIQUE);
        GRANT SELECT, INSERT ON eng_fixture_cycles TO ${roles.runtime}`);
      try { await run(); }
      finally { await client.query('DROP TABLE eng_fixture_cycles'); }
    });
  }

  async function seedLegacyMeeting(c: Client) {
    await seedMeetingCard(c);
    const table = 'public.job_card_meeting_details';
    // Committing the insert also fires the deferred ENG trigger without runtime schema USAGE.
    expect((await c.query(`INSERT INTO ${table}(organization_id,job_card_id)
      SELECT organization_id,id FROM job_cards`)).rowCount).toBe(1);
    expect((await c.query(`SELECT * FROM ${table} FOR UPDATE`)).rowCount).toBe(1);
    expect((await c.query(`UPDATE ${table} SET meeting_at=now(), updated_at=now()`)).rowCount).toBe(1);
  }

  const declare = `UPDATE public.job_card_meeting_details d SET detail_format=1, declaration_actor_id=j.created_by,
        declaration_customer_id=j.customer_id, declaration_engagement_kind=j.engagement_kind,
        declaration_at=now() FROM job_cards j WHERE j.id=d.job_card_id`;

  async function checkDetailColumns(c: Client, typed: boolean) {
    const table = 'public.job_card_meeting_details';
    const denied = (sql: string) => expect(c.query(sql)).rejects.toMatchObject({ code: '42501' });
    const legacy = ['meeting_at', 'outcome', 'unsuccessful_reason_code', 'meeting_summary',
      'next_follow_up_at', 'met_contact_id', 'updated_at'];
    const writable = typed ? [...legacy, 'detail_format', 'occurrence', 'typed_outcome',
      'not_held_reason', 'other_explanation', 'follow_up_intent', 'requested_channel', 'end_request_reason',
      'preferred_at', 'customer_confirmed_at', 'declaration_actor_id', 'declaration_customer_id',
      'declaration_contact_id', 'declaration_engagement_kind', 'declaration_at', 'confirmed_effect_version',
      'confirmed_effect_policy_version', 'confirmed_effect_signature'] : legacy;
    const columns = await c.query("SELECT attname FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped", [table]);
    expect(columns.rows).toHaveLength(31);
    for (const { attname } of columns.rows) {
      const sql = `UPDATE ${table} SET ${attname}=DEFAULT WHERE false`;
      if (writable.includes(attname)) await c.query(sql);
      else await denied(sql);
      if (!['organization_id', 'job_card_id'].includes(attname)) {
        await denied(`INSERT INTO ${table}(${attname}) SELECT ${attname} FROM ${table} WHERE false`);
      }
    }
  }

  it('PG14b restricts V12 V5a to legacy detail writes until V5b v2', async () => {
    const database = engUpgrade + '_prep';
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    try {
      await onDatabase(database, undefined, c => configurePlatformAccess(c, {
        database, previousOwner: roles.owner, roles, expectedVersions,
      }));
      await onDatabase(database, roles.runtime, async c => {
        await verifyPlatformAccess(c, database, roles);
        await seedLegacyMeeting(c);
        await expect(c.query(declare)).rejects.toMatchObject({ code: '42501' });
        await expect(c.query('DELETE FROM job_card_meeting_details')).rejects.toMatchObject({ code: '42501' });
        await checkDetailColumns(c, false);
      });
      await onDatabase(database, roles.runtime, async c => {
        expect((await c.query('SELECT detail_format, meeting_at IS NOT NULL AS saved FROM job_card_meeting_details')).rows)
          .toEqual([{ detail_format: null, saved: true }]);
      });
      await onDatabase(database, undefined, async c => {
        for (const privilege of ['UPDATE(detail_format)', 'INSERT', 'UPDATE', 'DELETE']) {
          await c.query('BEGIN');
          try {
            await c.query(`GRANT ${privilege} ON job_card_meeting_details TO ${roles.runtime}`);
            await expect(verifyPlatformAccess(c, database, roles)).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
          } finally { await c.query('ROLLBACK'); }
        }
      });
    } finally { await cluster.query(`DROP DATABASE ${database}`); }
  }, 60_000);

  it('PG14b rejects drift in the card identity FK and its fixed type', async () => {
    await onDatabase(engUpgrade, undefined, async c => {
      const { rows } = await c.query(`
        SELECT quote_ident(tgname) AS name FROM pg_trigger
        WHERE tgconstraint=(SELECT oid FROM pg_constraint WHERE conname='meeting_details_card_identity_fk'
          AND conrelid='job_card_meeting_details'::regclass)
          AND tgrelid='job_cards'::regclass AND tgtype & 16 <> 0`);
      expect(rows).toHaveLength(1);
      for (const sql of [
        'ALTER TABLE job_card_meeting_details DROP CONSTRAINT meeting_details_card_identity_fk',
        'ALTER TABLE job_card_meeting_details DROP CONSTRAINT meeting_details_required_type_check',
        'ALTER TABLE job_card_meeting_details ALTER COLUMN required_card_type DROP NOT NULL',
        "ALTER TABLE job_card_meeting_details ALTER COLUMN required_card_type SET DEFAULT 'GENERAL_TASK'",
        `ALTER TABLE job_cards DISABLE TRIGGER ${rows[0].name}`,
      ]) {
        await c.query('BEGIN');
        try {
          await c.query(sql);
          await expect(verifyPlatformAccess(c, engUpgrade, roles))
            .rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
        } finally { await c.query('ROLLBACK'); }
      }
    });
  });

  it.each([
    ['card ID', 'UPDATE job_cards SET id=gen_random_uuid()'],
    ['organization', `UPDATE job_cards SET organization_id=u.organization_id, assigned_to=u.id, created_by=u.id,
      customer_id=ct.customer_id, contact_id=ct.id FROM users u JOIN contacts ct USING (organization_id)
      WHERE u.name='Other staff'`],
    ['customer', `UPDATE job_cards SET customer_id=ct.customer_id, contact_id=ct.id
      FROM contacts ct WHERE ct.name='Second contact'`],
    ['type', "UPDATE job_cards SET type='GENERAL_TASK', engagement_kind=NULL"],
  ] as const)('PG11a protects the %s during and after the first declaration', async (field, edit) => {
    const database = engUpgrade + '_race';
    const profile = { kind: 'v5b', guard: guardRole } as const;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    try {
      await onDatabase(database, undefined, async c => configurePlatformAccess(c, {
        database, previousOwner: roles.owner, roles, expectedVersions, profile,
        expectedIdentity: await platformDatabaseIdentity(c),
      }));
      await onDatabase(database, roles.runtime, async editor => {
        await verifyPlatformAccess(editor, database, roles, 'active', profile);
        await seedMeetingCard(editor);
        await editor.query(`
          INSERT INTO customers(organization_id,name,customer_type,status)
            SELECT id,'Second','clinic','active' FROM organizations;
          INSERT INTO contacts(organization_id,customer_id,name,is_primary)
            SELECT organization_id,id,'Second contact',true FROM customers WHERE name='Second';
          INSERT INTO organizations(name,timezone) VALUES ('Other org','UTC');
          INSERT INTO users(organization_id,name,email,password_hash,role)
            SELECT id,'Other staff',id::text || '@eng.invalid','synthetic','STAFF' FROM organizations WHERE name='Other org';
          INSERT INTO customers(organization_id,name,customer_type,status)
            SELECT id,'Other customer','clinic','active' FROM organizations WHERE name='Other org';
          INSERT INTO contacts(organization_id,customer_id,name,is_primary)
            SELECT organization_id,id,'Other contact',true FROM customers WHERE name='Other customer'
        `);
        // Prove each edit is valid before a declaration exists, including all tenant-scoped FKs.
        await editor.query('BEGIN');
        try { expect((await editor.query(edit)).rowCount, field).toBe(1); }
        finally { await editor.query('ROLLBACK'); }
        await editor.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        try {
          // No detail exists yet, so the parent trigger cannot lock it in this snapshot.
          expect((await editor.query('SELECT * FROM job_card_meeting_details')).rowCount).toBe(0);
          await onDatabase(database, roles.runtime, async writer => {
            await writer.query('BEGIN');
            await writer.query(`INSERT INTO job_card_meeting_details(organization_id,job_card_id)
              SELECT organization_id,id FROM job_cards`);
            expect((await writer.query(declare)).rowCount).toBe(1);
            await writer.query('COMMIT');
          });
          await expect(editor.query(edit))
            .rejects.toMatchObject({ code: expect.stringMatching(/^(40001|23503)$/) });
        } finally { await editor.query('ROLLBACK'); }
      });
      await onDatabase(database, roles.runtime, async reader => {
        await expect(reader.query(edit)).rejects.toMatchObject({ code: '23514', message: 'ENG_DECLARATION_PARENT' });
        const saved = await reader.query(`SELECT j.type, d.declaration_customer_id=j.customer_id AS matches
          FROM job_card_meeting_details d JOIN job_cards j ON j.id=d.job_card_id AND j.organization_id=d.organization_id
          WHERE d.detail_format=1`);
        expect(saved.rows).toEqual([{ type: 'SALES_MEETING', matches: true }]);
      });
    } finally { await cluster.query(`DROP DATABASE ${database}`); }
  }, 60_000);

  it('PG08/09 saves and confirms a draft only on the isolated active V5b v2 runtime', async () => {
    const database = engUpgrade + '_draft';
    const profile = { kind: 'v5b', guard: guardRole } as const;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    const env = { PLATFORM_DB_NAME: database, DB_SCHEMA_OWNER_ROLE: roles.owner,
      DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime, DB_GUARD_ROLE: guardRole };
    try {
      await onDatabase(database, undefined, async c => configurePlatformAccess(c, {
        database, previousOwner: roles.owner, roles, expectedVersions, profile,
        expectedIdentity: await platformDatabaseIdentity(c),
      }));
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      const record: HostRecord = {
        profileName: engProfileV2.profileName, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
        status: 'active', databaseIdentity: await platformDatabaseIdentity(runtime), releaseSha: 'a'.repeat(40),
        invocationId: randomUUID(), artifactSha256: 'b'.repeat(64), hostProfileDigest: hostProfileDigest(env),
        ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(expectedVersions)),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      // Only this isolated fixture can supply the writer. No activation switch in the package.
      const open = async (release: Release) => {
        if (release.kind !== 'v5b' || release.record.profileVersion !== 2
          || release.record.profileName !== engProfileV2.profileName
          || release.record.activeAclDigest !== engProfileV2.activeAclDigest) throw new Error('ENG_PROFILE_REQUIRED');
        await verifyStartup(release, runtime, env, expectedVersions);
        return async (source?: MeetingSource, pool = runtime) => new class extends PostgresJobCardRepository {
          readonly draftWritesEnabled = true;
          readonly meetingSource = source;
        }(pool, undefined, startFixtureCycle);
      };
      await expect(open({ kind: 'legacy' })).rejects.toThrow('ENG_PROFILE_REQUIRED');
      await expect(open({ kind: 'v5a', head: PLATFORM_ACCESS_V12_HEAD })).rejects.toThrow('ENG_PROFILE_REQUIRED');
      await expect(open({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...record, profileVersion: 1 } })).rejects.toThrow('ENG_PROFILE_REQUIRED');
      await expect(open({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...record, status: 'pending' } })).rejects.toThrow();
      const createRepo = await open({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record });
      const repo = await createRepo();
      const service = new JobCardService(repo);
      const { rows: [job] } = await runtime.query(`UPDATE job_cards SET status='IN_PROGRESS',
        engagement_kind='CUSTOMER_VISIT', started_at=now(), accepted_at=now(), accepted_by=assigned_to
        RETURNING id, organization_id, assigned_to, version`);
      const actor = { organizationId: job.organization_id, id: job.assigned_to, role: 'STAFF' as const };
      const first = { clientActionId: randomUUID(), expectedVersion: job.version, meetingAt: null,
        draft: { occurrence: 'NOT_HELD', followUpIntent: 'CONFIRM_ROUTINE_PLAN' } };
      const paused = new JobCardService(new PostgresJobCardRepository(runtime));
      await expect(paused.patchMeetingDetails(actor, job.id, first)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      const patch = (input: Parameters<JobCardService['patchMeetingDetails']>[2]) =>
        service.patchMeetingDetails(actor, job.id, input);
      const saved = await patch(first);
      expect(saved).toMatchObject({ jobCardVersion: job.version + 1, draftReadiness: { cell: 'T', ready: false } });
      expect(await patch(first)).toEqual(saved);
      await expect(patch({ ...first, meetingSummary: 'changed' })).rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED' });
      await expect(patch({ ...first, clientActionId: randomUUID() })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
      const complete = { clientActionId: randomUUID(), expectedVersion: saved.jobCardVersion,
        meetingSummary: 'busy', draft: { notHeldReason: 'CONTACT_BUSY' } };
      await expect(patch({ ...complete, meetingAt: new Date().toISOString() })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      const preview = await patch(complete);
      expect(preview).toMatchObject({ draftReadiness: { cell: 'G7', confirmed: false } });
      const get = () => service.getMeetingDetails(actor, job.id, { meetingContractVersion: '2' });
      const read = await get();
      if (!('draftReadiness' in read)) throw new Error('Missing V2 preview');
      const confirmEffect = read.draftReadiness!.preview!.confirmation;
      const confirm = { clientActionId: randomUUID(), expectedVersion: preview.jobCardVersion, draft: { confirmEffect } };
      await expect(patch({ ...confirm, draft: { confirmEffect: { ...confirmEffect, signature: '0'.repeat(64) } } }))
        .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      const confirmed = await patch(confirm);
      expect(confirmed).toMatchObject({ draftReadiness: { confirmed: true, ready: false } });
      await expect(paused.patchMeetingDetails(actor, job.id, first)).resolves.toEqual(saved);
      await expect(paused.patchMeetingDetails(actor, job.id, confirm)).resolves.toEqual(confirmed);
      expect(await get()).toMatchObject({ draftReadiness: { confirmed: true, version: job.version + 3 } });
      await expect(patch({ ...confirm, expectedVersion: confirmed.jobCardVersion, clientActionId: randomUUID(),
        draft: { notHeldReason: 'CONTACT_BUSY' } })).rejects.toMatchObject({ code: 'MEETING_DETAILS_UNCHANGED' });
      const card = (await repo.findJobCard(actor.organizationId, job.id))!;
      const evaluation = await evaluateSubmission(repo, actor, card, new Date());
      expect(evaluation.readiness).toMatchObject({ ready: false, draftReadiness: {
        confirmed: true, blocker: 'TYPED_SUBMISSION_DISABLED', version: card.version,
      } });
      await expect(validateSubmission(repo, actor, card, new Date())).rejects.toMatchObject({ code: 'MEETING_NOT_READY' });
      await expect(patch({ clientActionId: randomUUID(), expectedVersion: card.version, outcome: null }))
        .rejects.toMatchObject({ code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' });
      const counts = await runtime.query(`SELECT (SELECT count(*)::int FROM processed_actions) AS receipts,
        (SELECT count(*)::int FROM job_card_activity_logs WHERE event_type='MEETING_DETAILS_UPDATED') AS logs,
        (SELECT count(*)::int FROM job_card_lifecycle_intents) AS intents,
        (SELECT count(*)::int FROM job_card_meeting_submissions) AS snapshots,
        (SELECT count(*)::int FROM job_cards) AS cards`);
      expect(counts.rows[0]).toEqual({ receipts: 3, logs: 3, intents: 0, snapshots: 0, cards: 1 });
      const edited = await patch({ expectedVersion: card.version, clientActionId: randomUUID(),
        meetingSummary: 'new description', draft: {} });
      expect(edited).toMatchObject({ draftReadiness: { confirmed: true } });
      const changed = await patch({ expectedVersion: edited.jobCardVersion, clientActionId: randomUUID(),
        draft: { requestedChannel: 'PHONE' } });
      expect(changed).toMatchObject({ draftReadiness: { cell: 'T', confirmed: false } });
      expect(await get()).toMatchObject({ effectConfirmation: null });
      async function createLegacyVisit(sourceId: string) {
        const { rows: [visit] } = await runtime.query(`
          INSERT INTO job_cards (organization_id, type, title, customer_id, assigned_to,
            created_by, engagement_kind, status, started_at, accepted_at, accepted_by)
          SELECT organization_id, type, 'Legacy visit', customer_id, assigned_to,
            created_by, engagement_kind, status, started_at, accepted_at, accepted_by
          FROM job_cards WHERE id=$1 RETURNING id, version`, [sourceId]);
        await runtime.query(`INSERT INTO job_card_meeting_details (organization_id, job_card_id)
          VALUES ($1, $2)`, [actor.organizationId, visit.id]);
        await runtime.query(`UPDATE job_card_meeting_details SET outcome='FOLLOW_UP_REQUIRED',
          unsuccessful_reason_code='CONTACT_BUSY', meeting_summary='Busy'
          WHERE organization_id=$1 AND job_card_id=$2`, [actor.organizationId, visit.id]);
        return visit;
      }

      // A separate legacy visit exercises an occurrence-only first PATCH.
      const legacy = await createLegacyVisit(job.id);
      const transition = { clientActionId: randomUUID(), expectedVersion: legacy.version,
        draft: { occurrence: 'NOT_HELD' } };
      const migrated = await service.patchMeetingDetails(actor, legacy.id, transition);
      expect(migrated).toMatchObject({ draft: { notHeldReason: 'CONTACT_BUSY' },
        draftReadiness: { cell: 'T' }, outcome: null, unsuccessfulReason: null });
      expect(await service.patchMeetingDetails(actor, legacy.id, transition)).toEqual(migrated);
      expect(await service.getMeetingDetails(actor, legacy.id, { meetingContractVersion: '2' }))
        .toMatchObject({ jobCardVersion: legacy.version + 1,
          declaration: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY' } });
      const cleared = await service.patchMeetingDetails(actor, legacy.id, {
        clientActionId: randomUUID(), expectedVersion: migrated.jobCardVersion, draft: { notHeldReason: null },
      });
      expect(cleared).toMatchObject({ draft: { notHeldReason: null } });

      // G0 under the current purpose does not make the original routine declaration V1-safe.
      await service.patch(actor, legacy.id, { expectedVersion: cleared.jobCardVersion, engagementKind: 'TRAINING' });
      const typed = await service.patchMeetingDetails(actor, legacy.id, {
        clientActionId: randomUUID(), expectedVersion: cleared.jobCardVersion + 1,
        draft: { notHeldReason: 'CONTACT_BUSY', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
      });
      expect(typed).toMatchObject({ draftReadiness: { cell: 'G0' } });
      const upgrade = { code: 'MEETING_CONTRACT_UPGRADE_REQUIRED', statusCode: 409 };
      await expect(service.getMeetingDetails(actor, legacy.id)).rejects.toMatchObject(upgrade);
      await expect(service.patchMeetingDetails(actor, legacy.id, {
        clientActionId: randomUUID(), expectedVersion: typed.jobCardVersion, meetingSummary: 'Legacy edit',
      })).rejects.toMatchObject(upgrade);
      expect(await service.getMeetingDetails(actor, legacy.id, { meetingContractVersion: '2' }))
        .toMatchObject({ jobCardVersion: typed.jobCardVersion, legacy: { meetingSummary: 'Busy' },
          declaration: { declarationEngagementKind: 'CUSTOMER_VISIT' } });

      // With TRAINING as the original purpose, the same declaration is lossless in V1.
      const training = await createLegacyVisit(legacy.id);
      const lossless = await service.patchMeetingDetails(actor, training.id, {
        clientActionId: randomUUID(), expectedVersion: training.version,
        draft: { occurrence: 'NOT_HELD', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
      });
      expect(await service.getMeetingDetails(actor, training.id)).toMatchObject({ meetingSummary: 'Busy' });
      await service.patchMeetingDetails(actor, training.id, {
        clientActionId: randomUUID(), expectedVersion: lossless.jobCardVersion, meetingSummary: 'Updated',
      });
      expect(await service.getMeetingDetails(actor, training.id, { meetingContractVersion: '2' }))
        .toMatchObject({ jobCardVersion: lossless.jobCardVersion + 1, legacy: { meetingSummary: 'Updated' },
          declaration: { declarationEngagementKind: 'TRAINING', notHeldReason: 'CONTACT_BUSY' } });

      await withCycleFixture(database, () => exerciseMeetingSubmissions(runtime, actor, createRepo));
      await verifyStartup({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record }, runtime, env, expectedVersions);

      await runtime.query(`WITH replacement AS (
        INSERT INTO users(organization_id,name,email,password_hash,role)
          SELECT id,'Other','other@eng.invalid','synthetic','STAFF' FROM organizations RETURNING id
      ) UPDATE job_cards SET assigned_to=(SELECT id FROM replacement)`);
      await expect(patch(first)).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 60_000);

  async function installEngRelease(releaseSha: string, contract: typeof engProfileV2 | typeof engProfileV3 = engProfileV2) {
    const releases = path.join(root, 'releases');
    vi.stubEnv('TEST_DATABASE_URL', url(clean, roles.runtime));
    vi.stubEnv('RECOVERY_RELEASES_ROOT', releases);
    const catalog = await loadMigrationCatalog(contract.profileVersion === 3 ? latestMigrations : migrations);
    const directory = createRecoveryReleaseFixture(releases, releaseSha, catalog.entries, true);
    const definition = JSON.stringify(contract);
    const content = path.join(releases, releaseSha, '.servora-release-content.sha256');
    const profile = path.join(directory, '..', 'platform-db-access-profile.json');
    await writeFile(profile, definition, { mode: 0o644 });
    await chmod(profile, 0o644);
    await writeFile(content, (await readFile(content, 'utf8'))
      + `f ./server/dist/db/platform-db-access-profile.json ${sha256(definition)}\n`);
    expect((await loadInstalledRecoveryCatalog(releaseSha)).profile).toEqual(contract);
    return { definition, releases, catalog, profile };
  }

  async function restoreAcceptance(source: URL, releaseSha: string, archiveOrId: string, runtime: Pool) {
    const target = engUpgrade + '_peer';
    const bad = target + '_bad';
    const evidence = path.join(root, 'eng-restore-evidence', 'acceptance');
    const restore = (targetDatabase: string) => new RestoreService({
      ...checkpoints.get(archiveOrId), releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole, peerUrl!),
      platformAccessAdminDatabaseUrl: peerUrl!, productionDatabaseUrl: source.toString(),
      workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(evidence, targetDatabase),
    }).restore({ archiveOrId, targetDatabase, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
    async function history(client: Client | Pool) {
      await assertRestoredMeetingHistory(client);
      return (await client.query(`SELECT s.id,s.confirmed_effect_signature,
        jsonb_array_length(s.confirmed_effect_canonical_input::jsonb) AS positions,
        (s.confirmed_effect_canonical_input::jsonb->>18)::int AS minutes,
        r.id AS resolution,r.resolution_kind,r.resolution_intent_id,r.resolution_receipt_id,
        r.follow_up_job_card_id,r.c_scheduled_at,r.c_scheduled_ends_at,
        j.scheduled_at <> r.c_scheduled_at AS moved,
        p.response_body->>'meetingSubmissionId' AS original,
        q.response_body->>'meetingSubmissionId' AS closing_submission,
        q.response_body->>'meetingResolutionId' AS closed,
        (SELECT array_agg(a.id ORDER BY a.id) FROM job_card_activity_logs a
          WHERE a.job_card_id=s.job_card_id AND a.meeting_proposal_receipt_id IS NOT NULL) AS changes
        FROM job_card_meeting_submissions s JOIN processed_actions p ON p.id=s.submit_receipt_id
        LEFT JOIN job_card_meeting_submission_resolutions r ON r.submission_id=s.id
        LEFT JOIN processed_actions q ON q.id=r.resolution_receipt_id
        LEFT JOIN job_cards j ON j.id=r.follow_up_job_card_id ORDER BY s.id`)).rows;
    }
    const expected = await history(runtime);
    expect(expected.some(row => row.moved && row.resolution_intent_id)).toBe(true);
    expect(expected.some(row => row.changes?.length)).toBe(true);
    expect(expected.some(row => row.resolution_kind === 'INVALIDATE' && !row.resolution_intent_id)).toBe(true);
    for (const row of expected) {
      expect(row.positions).toBe(19);
      expect(row.minutes).toBe(60);
      expect(row.original).toBe(row.id);
      expect(row.closing_submission).toBe(row.resolution ? row.id : null);
      expect(row.closed).toBe(row.resolution);
    }
    await peer.query(`CREATE ROLE ${roles.owner} NOLOGIN NOINHERIT; CREATE ROLE ${guardRole} NOLOGIN NOINHERIT`);
    try {
      for (const role of [roles.runtime, roles.migrator, restoreRole]) {
        expect(await createScramFixtureLogin(role, role === restoreRole ? 'CREATEDB' : 'NOINHERIT', peerUrl!)).toBe(0);
      }
      await peer.query(`GRANT ${roles.owner} TO ${roles.migrator} WITH SET TRUE, INHERIT FALSE, ADMIN FALSE`);
      const result = await restore(target);
      expect(result.evidence).toMatchObject({ runtimeAccess: 'FENCED', pendingProfile: { status: 'pending' } });
      await onDatabase(target, undefined, async client => {
        await verifyPlatformAccess(client, target, roles, 'restore-fenced', { kind: 'v5b', guard: guardRole });
        expect(await history(client)).toEqual(expected);
      }, peerUrl!);

      const validate = restorePostgres.validateRestoredDatabase;
      const fault = vi.spyOn(restorePostgres, 'validateRestoredDatabase').mockImplementation(async (...args) => {
        expect(new URL(args[0]).pathname).toBe('/' + bad);
        await onDatabase(bad, undefined, async client => {
          // V2 receipts must point to this submission as well as this
          // resolution. Roll each mutation back before the broken-tip check.
          for (const kind of ['APPROVE', 'INVALIDATE']) {
            await client.query('BEGIN');
            try {
              expect((await client.query(`UPDATE processed_actions SET response_body=
                jsonb_set(response_body::jsonb, '{meetingSubmissionId}', to_jsonb(gen_random_uuid()))
                WHERE id=(SELECT resolution_receipt_id FROM job_card_meeting_submission_resolutions
                  WHERE resolution_kind=$1 LIMIT 1)`, [kind])).rowCount).toBe(1);
              await expect(assertRestoredMeetingHistory(client)).rejects.toThrow('ENG_RESTORE_SEMANTICS:RESOLUTION_EVIDENCE');
            } finally { await client.query('ROLLBACK'); }
          }
          await client.query('ALTER TABLE job_card_meeting_details DISABLE TRIGGER USER');
          expect((await client.query(`UPDATE job_card_meeting_details SET current_proposal_activity_id=NULL
            WHERE open_submission_id IS NOT NULL AND current_proposal_activity_id IS NOT NULL`)).rowCount).toBeGreaterThan(0);
          await client.query('ALTER TABLE job_card_meeting_details ENABLE TRIGGER USER');
        }, peerUrl!);
        return validate(...args);
      });
      try {
        await expect(restore(bad)).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
        expect(fault).toHaveBeenCalledOnce();
        expect((await readdir(path.join(evidence, bad)).catch(() => [] as string[]))
          .filter(file => file.endsWith('.json'))).toEqual([]);
      } finally { fault.mockRestore(); }
    } finally {
      for (const name of [target, bad]) await peer.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      for (const name of [roles.migrator, roles.runtime, restoreRole, guardRole, roles.owner]) {
        await peer.query(`DROP ROLE IF EXISTS ${name}`);
      }
    }
  }

  async function installVisitLedger(database: string, previous = false) {
    await onDatabase(database, undefined, async c => {
      await configurePlatformAccess(c, { database, previousOwner: roles.owner, roles, expectedVersions,
        profile: { kind: 'v5b', guard: guardRole }, expectedIdentity: await platformDatabaseIdentity(c) });
      const script = previous ? './fixtures/eng-b1-836.sql' : '../pending/eng-b1.sql';
      if (!previous) await c.query(`SET ROLE ${roles.owner}`);
      await c.query(await readFile(new URL(script, import.meta.url), 'utf8'));
      if (!previous) {
        const signature = 'valid_visit_cancellation(uuid,uuid,uuid,uuid)';
        await c.query(`GRANT EXECUTE ON FUNCTION ${signature} TO ${roles.runtime}`);
        const acl = await c.query(`SELECT pg_get_userbyid(proowner) AS owner,
          has_function_privilege($1,oid,'EXECUTE') AS runtime,
          has_function_privilege('public',oid,'EXECUTE') AS public FROM pg_proc WHERE oid=$2::regprocedure`,
        [roles.runtime, signature]);
        expect(acl.rows).toEqual([{ owner: roles.owner, runtime: true, public: false }]);
      }
      await c.query(`GRANT SELECT, INSERT ON visit_cycles,visit_cycle_members,draft_time_preferences,submission_preference_manifest TO ${roles.runtime};
        GRANT SELECT, INSERT, DELETE ON submission_schema_retries TO ${roles.runtime};
        GRANT UPDATE(current_id,version${previous ? '' : ',state,end_activity_id'}) ON visit_cycles TO ${roles.runtime};
        GRANT SELECT ON visit_cycle_evidence,visit_origin_evidence TO ${roles.runtime}`);
    });
  }

  it.each(['index', 'fault'] as const)('ENG V5b rejects pending %s drift', async kind => {
    const database = engUpgrade + '_pending_' + kind;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    try {
      await installVisitLedger(database);
      const verify = (faultId?: string) => onDatabase(database, roles.runtime, c =>
        verifyPendingInventory(c, database, roles, guardRole, 'source', faultId));
      await verify();
      if (kind === 'index') {
        // Preserve the name and column set but change the lookup order.
        await onDatabase(database, undefined, async c => {
          await c.query(`SET ROLE ${roles.owner}; DROP INDEX visit_cycles_customer;
            CREATE INDEX visit_cycles_customer ON visit_cycles(customer_id,organization_id,state)`);
        });
        await expect(verify()).rejects.toThrow('ENG_PENDING_INDEXES');
        return;
      }

      const id = randomUUID();
      await expect(verify(id)).rejects.toThrow('ENG_PENDING_FAULT');
      await onDatabase(database, undefined, async c => {
        await c.query(`ALTER TABLE processed_actions ADD CONSTRAINT eng_accept_fault
          CHECK (status <> 'completed' OR client_action_id <> '${id}')`);
      });
      await verify(id);
      await expect(verify(randomUUID())).rejects.toThrow('ENG_PENDING_FAULT');
      await expect(verify()).rejects.toThrow('ENG_PENDING_CONSTRAINTS');
      await onDatabase(database, undefined, async c => {
        await c.query(`ALTER TABLE processed_actions DROP CONSTRAINT eng_accept_fault,
          ADD CONSTRAINT eng_accept_fault CHECK (client_action_id <> '${id}')`);
      });
      await expect(verify(id)).rejects.toThrow('ENG_PENDING_FAULT');
    } finally {
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 30_000);

  it('ENG V5b checks the pending 089 inventory and the effective ACL after restore', async () => {
    const source = engUpgrade + '_pending';
    const restored = source + '_restore';
    const dump = path.join(root, 'eng-pending.dump');
    const profile = { kind: 'v5b', guard: guardRole } as const;
    await cluster.query(`CREATE DATABASE ${source} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    try {
      await installVisitLedger(source);
      const check = async (database: string, stage: 'source' | 'restored') => {
        await onDatabase(database, roles.runtime, async c => {
          await expect(verifyPlatformAccess(c, database, roles, 'active', profile))
            .rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
          await verifyPendingInventory(c, database, roles, guardRole, stage);
        });
      };
      await check(source, 'source');
      await exec(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--file', dump, source],
        { env: postgresConnectionEnv(url(source)) });
      await cluster.query(`CREATE DATABASE ${restored} OWNER ${roles.owner}`);
      await exec(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--exit-on-error', '--dbname', restored, dump],
        { env: postgresConnectionEnv(url(restored)) });
      // Restoring into an existing database leaves its own default PUBLIC grants intact.
      await expect(check(restored, 'restored')).rejects.toThrow('ENG_PENDING_DATABASE_ACL');
      await cluster.query(`REVOKE ALL ON DATABASE ${restored} FROM PUBLIC;
        GRANT CONNECT ON DATABASE ${restored} TO ${roles.runtime}, ${roles.migrator}`);
      await check(restored, 'restored');
      // Compare the restored ACL with a separate clean 089 fenced fixture
      // plus the owner-only pending DDL. This transaction never opens a fence.
      await onDatabase(restored, undefined, async c => {
        await c.query('BEGIN');
        try {
          await c.query(`SET LOCAL ROLE ${roles.owner};
            REVOKE CONNECT ON DATABASE ${restored} FROM ${roles.runtime}, ${roles.migrator};
            REVOKE USAGE ON SCHEMA public FROM ${roles.runtime};
            REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${roles.runtime};
            REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${roles.runtime};
            REVOKE EXECUTE ON FUNCTION valid_visit_cancellation(uuid,uuid,uuid,uuid) FROM ${roles.runtime}`);
          await verifyPendingInventory(c, restored, roles, guardRole, 'restore-fenced');
          await c.query(`GRANT SELECT ON visit_cycles TO ${roles.runtime}`);
          await expect(verifyPendingInventory(c, restored, roles, guardRole, 'restore-fenced'))
            .rejects.toThrow('ENG_PENDING_ACL');
        } finally { await c.query('ROLLBACK'); }
      });
      for (const [sql, reason] of [
        [`GRANT UPDATE(root_id) ON visit_cycles TO ${roles.runtime}`, 'ENG_PENDING_ACL'],
        ['GRANT EXECUTE ON FUNCTION protect_visit_origin() TO PUBLIC', 'ENG_PENDING_ACL'],
        [`ALTER DEFAULT PRIVILEGES FOR ROLE ${roles.owner} GRANT SELECT ON TABLES TO ${roles.runtime}`, 'ENG_PENDING_ACL'],
        [`CREATE ROLE eng_unmapped_${suffix} NOLOGIN; GRANT SELECT ON visit_cycles TO eng_unmapped_${suffix}`, 'PLATFORM_ACCESS_ACL_DIGEST_MISMATCH'],
        ['ALTER TABLE visit_cycles ADD COLUMN unexpected boolean', 'ENG_PENDING_COLUMNS'],
        ['ALTER TABLE visit_cycles ADD CHECK (version > 0)', 'ENG_PENDING_CONSTRAINTS'],
        ["DELETE FROM schema_migrations WHERE version='087_eng_meeting_history'", 'ENG_PENDING_LEDGER'],
        ['ALTER TABLE job_cards DISABLE TRIGGER visit_tip_commit', 'ENG_PENDING_TRIGGERS'],
        ['ALTER VIEW visit_cycle_evidence RESET (security_invoker)', 'ENG_PENDING_RELATIONS'],
        ['ALTER FUNCTION check_visit_cycle() SECURITY DEFINER', 'ENG_PENDING_ROUTINES'],
      ]) {
        await onDatabase(restored, undefined, async c => {
          await c.query('BEGIN');
          try {
            await c.query(sql);
            await c.query(`SET LOCAL ROLE ${roles.runtime}`);
            await expect(verifyPendingInventory(c, restored, roles, guardRole, 'restored'), sql)
              .rejects.toThrow(reason);
          } finally { await c.query('ROLLBACK'); }
        });
      }
      await check(restored, 'restored');
    } finally {
      await cluster.query(`DROP DATABASE IF EXISTS ${restored}`);
      await cluster.query(`DROP DATABASE ${source}`);
    }
  }, 60_000);

  it('ENG-B.1 preserves sale opt-in and delivery reads across 086, 087, 088, 089 and ledger installation', async () => {
    const database = engUpgrade + '_legacy_reads';
    const prefix = await mkdtemp(path.join(root, 'legacy-reads-'));
    const catalog = await loadMigrationCatalog(migrations);
    await cluster.query(`CREATE DATABASE ${database} OWNER ${roles.owner}`);
    const migrator = new Pool({ connectionString: url(database, roles.migrator), options: `-c role=${roles.owner}` });
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    try {
      async function upgrade(head: number) {
        for (const entry of catalog.entries.slice(head === 86 ? 0 : head - 1, head)) {
          await copyFile(entry.path, path.join(prefix, entry.filename));
        }
        await runMigrations({ migrationsDirectory: prefix, store: new PostgresMigrationStore(migrator) });
        await onDatabase(database, undefined, c => configurePlatformAccess(c, {
          database, previousOwner: roles.owner, roles, expectedVersions: expectedVersions.slice(0, head),
        }));
        expect((await runtime.query(`SELECT max(version) AS head, to_regclass('public.visit_cycles') AS cycles,
          to_regclass('public.visit_cycle_members') AS members FROM schema_migrations`)).rows)
          .toEqual([{ head: expectedVersions[head - 1], cycles: null, members: null }]);
      }
      await upgrade(86);
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      const read = await legacyCardReader(runtime);
      const original = await read();
      for (const head of [87, 88, 89]) {
        await upgrade(head);
        expect(await read(), 'schema ' + head).toEqual(original);
      }
      await exerciseAcceptance(runtime, undefined, undefined, undefined, 'missing');
      await installVisitLedger(database);
      expect(await read()).toEqual(original);
      expect(await read(true)).toEqual(original);
    } finally {
      await Promise.all([runtime.end(), migrator.end()]);
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 120_000);

  it('ENG-B.1 compares sale and delivery DTOs and readiness across concurrent item edits', async () => {
    const database = engUpgrade + '_reads';
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    try {
      await installVisitLedger(database);
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      await exerciseCardReads(runtime);
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 60_000);

  it.each([
    ['preview', 7], ['preview', 14], ['draft-v1', 7], ['draft-v1', 14],
  ] as const)('ENG-B.1 submits on the %s ledger and retries G%i across snapshot v1 promotion', async (schema, days) => {
    const database = engUpgrade + (schema === 'preview' ? '_preview' : '_draft') + days;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    try {
      await installVisitLedger(database);
      await onDatabase(database, undefined, async owner => {
        await owner.query(`DROP TABLE submission_preference_manifest, submission_schema_retries;
          ALTER TABLE job_card_meeting_submissions DROP COLUMN preference_saved_version, DROP COLUMN time_preference`);
        if (schema === 'preview') await owner.query('DROP TABLE draft_time_preferences');
      });
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      await exerciseAcceptance(runtime, undefined, schema, {
        days,
        promote: async () => {
          await assertRestoredVisitCycles(runtime, schema);
          await expect(assertRestoredVisitCycles(runtime, 'snapshot-v1'))
            .rejects.toMatchObject({ code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' });
          // Apply only the missing stages on an independent connection after
          // all 049 reservations commit, before the finalizers start.
          const sql = await readFile(new URL('../pending/eng-b1.sql', import.meta.url), 'utf8');
          const offset = sql.indexOf(schema === 'preview' ? 'CREATE TABLE draft_time_preferences'
            : 'ALTER TABLE job_card_meeting_submissions');
          expect(offset).toBeGreaterThan(0);
          await onDatabase(database, undefined, async owner => {
            await owner.query(sql.slice(offset) + `
              GRANT SELECT,INSERT ON draft_time_preferences,submission_preference_manifest TO ${roles.runtime};
              GRANT SELECT,INSERT,DELETE ON submission_schema_retries TO ${roles.runtime}`);
          });
        },
        damage: async check => {
          await onDatabase(database, undefined, async owner => {
            for (const [table, column] of [
              ['draft_time_preferences', 'explanation'],
              ['submission_preference_manifest', 'snapshot_digest'],
              ['job_card_meeting_submissions', 'preference_saved_version'],
            ]) {
              await owner.query(`ALTER TABLE ${table} RENAME COLUMN ${column} TO missing_field`);
              try {
                await check();
                await expect(assertRestoredVisitCycles(runtime, 'snapshot-v1'))
                  .rejects.toMatchObject({ code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' });
              } finally {
                await owner.query(`ALTER TABLE ${table} RENAME COLUMN missing_field TO ${column}`);
              }
            }
          });
        },
      });
      await assertRestoredVisitCycles(runtime, 'snapshot-v1');
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 120_000); // Includes a real 60-second 049 expiry.

  // A real approval requires the public preference schema. Give each
  // conflict timing its own database and use the restricted runtime role.
  it.each((['current', '836'] as const).flatMap(profile =>
    (['known', 'late'] as const).map(scenario => ({ profile, scenario })),
  ))('ENG E1 active child $profile $scenario', async ({ profile, scenario }) => {
    const database = engUpgrade + '_e1_' + profile + '_' + scenario;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    try {
      await installVisitLedger(database, profile === '836');
      await exerciseE1(runtime, profile, scenario,
        () => exerciseAcceptance(runtime, undefined, undefined, undefined, 'approval-child'));
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 30_000);

  it('ENG rejects duplicate root purpose after two approvals and restore',
    () => checkLedgerRestore('descendants'), 120_000);
  it('ENG-B.1 restores the pre-review ledger without enabling GY', () => checkLedgerRestore('previous'), 120_000);
  it('ENG-B.1 commits durable membership and replays after pg_restore', () => checkLedgerRestore('current'), 240_000);

  it.each(['v5a', 'v5b'] as const)('ENG V13 restores a populated numbered ledger and rejects damaged tips and preference evidence (%s)', async kind => {
    const source = engUpgrade + '_populated_' + kind;
    const target = source + '_restored';
    const releaseSha = (kind === 'v5b' ? '93' : '90').repeat(20);
    const profile = kind === 'v5b' ? { kind, guard: guardRole, profileVersion: 3 } as const : undefined;
    const releases = path.join(root, 'releases');
    const catalog = await loadMigrationCatalog(latestMigrations);
    if (!profile) createRecoveryReleaseFixture(releases, releaseSha, catalog.entries, true);
    await cluster.query(`CREATE DATABASE ${source} OWNER ${roles.owner}`);
    const pool = new Pool({ connectionString: url(source, roles.migrator), options: `-c role=${roles.owner}` });
    try {
      // Only synthetic application rows come from the replay fixture. DDL, ACL,
      // ledger, release and archive all originate in this new 090 installation.
      await runMigrations({ migrationsDirectory: latestMigrations, store: new PostgresMigrationStore(pool) });
      await exec(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--exit-on-error', '--single-transaction',
        '--data-only', '--disable-triggers', '--no-owner', '--no-acl', '--dbname', source, path.join(root, 'visit-rows.dump')],
      { env: postgresConnectionEnv(url(source)) });
      const evidence = `SELECT
        (SELECT count(*)::int FROM visit_cycles WHERE current_id<>root_id) AS advanced,
        (SELECT count(*)::int FROM visit_cycle_members) AS members,
        (SELECT count(*)::int FROM submission_preference_manifest) AS preferences`;
      const original = (await pool.query(evidence)).rows[0];
      for (const value of Object.values(original)) expect(value).toBeGreaterThan(0);
      await assertRestoredVisitCycles(pool, 'snapshot-v1');
      await onDatabase(source, undefined, async c => configurePlatformAccess(c, {
        database: source, previousOwner: roles.owner, roles, expectedVersions: latestVersions,
        profile, expectedIdentity: await platformDatabaseIdentity(c),
      }));
      const runtime = new URL(url(source, roles.runtime));
      const files = { marker: platformContractMarker(PLATFORM_ACCESS_V13_HEAD) + '\n', installedSha: releaseSha, releaseSha };
      let release: Release;
      if (profile) {
        vi.stubEnv('DB_GUARD_ROLE', guardRole);
        const { definition } = await installEngRelease(releaseSha, engProfileV3);
        const env = { ...roleEnv, PLATFORM_DB_NAME: source, DB_GUARD_ROLE: guardRole };
        const now = new Date().toISOString();
        const host = JSON.stringify({ profileName: engProfileV3.profileName, profileVersion: profile.profileVersion,
          activeAclDigest: engProfileV3.activeAclDigest, databaseIdentity: await platformDatabaseIdentity(pool),
          hostProfileDigest: hostProfileDigest(env), releaseSha, artifactSha256: 'e'.repeat(64),
          invocationId: randomUUID(), createdAt: now, updatedAt: now, status: 'active',
          ledgerHead: PLATFORM_ACCESS_V13_HEAD, ledgerDigest: sha256(JSON.stringify(latestVersions)) });
        release = resolveRelease({ ...files, definition, host });
        const runtimePool = new Pool({ connectionString: runtime.toString() });
        try { await verifyStartup(release, runtimePool, env, latestVersions); } finally { await runtimePool.end(); }
      } else release = resolveRelease(files);
      const archiveOrId = await makePackage(runtime, releaseSha, release);
      const evidenceDirectory = path.join(root, 'v13-populated-' + kind);
      const restore = () => new RestoreService({
        ...checkpoints.get(archiveOrId), releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: runtime.toString(),
        workspaceRoot: path.join(root, 'workspace'), evidenceDirectory,
      }).restore({ archiveOrId, targetDatabase: target, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });

      const result = await restore();
      expect(result).toMatchObject({ outcome: 'READY_FOR_CUTOVER', evidence: {
        schemaVersion: PLATFORM_ACCESS_V13_HEAD, platformAccess: 'VERIFIED', runtimeAccess: 'FENCED',
      } });
      if (profile) expect(result.evidence.pendingProfile).toMatchObject({
        status: 'pending', fencedAclDigest: engProfileV3.fencedAclDigest,
        sourceProfile: { profileVersion: 3, activeAclDigest: engProfileV3.activeAclDigest },
      });
      await expectSealedFence(target);
      await onDatabase(target, undefined, async c => {
        if (profile) await verifyPlatformAccess(c, target, roles, 'restore-fenced', profile);
        expect((await c.query(evidence)).rows).toEqual([original]);
        await assertRestoredVisitCycles(c, 'snapshot-v1');
      });
      await cluster.query(`DROP DATABASE ${target}`);
      const records = await readdir(evidenceDirectory);
      for (const mutation of [
        "UPDATE submission_preference_manifest SET snapshot_digest=sha256('altered'::bytea)",
        'UPDATE visit_cycles SET current_id=root_id WHERE current_id<>root_id',
      ]) {
        const validate = restorePostgres.validateRestoredDatabase;
        let damaged = false;
        const injected = vi.spyOn(restorePostgres, 'validateRestoredDatabase').mockImplementation(async (...args) => {
          await onDatabase(target, undefined, async c => {
            await c.query('ALTER TABLE visit_cycles DISABLE TRIGGER USER');
            expect((await c.query(mutation)).rowCount).toBeGreaterThan(0);
            await c.query('ALTER TABLE visit_cycles ENABLE TRIGGER USER');
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
              .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
            damaged = true;
          });
          return validate(...args);
        });
        try {
          await expect(restore()).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
          expect(damaged).toBe(true);
          expect(await readdir(evidenceDirectory)).toEqual(records);
        } finally {
          injected.mockRestore();
          await cluster.query(`DROP DATABASE IF EXISTS ${target}`);
        }
      }
    } finally {
      await pool.end();
      await cluster.query(`DROP DATABASE IF EXISTS ${target}`);
      await cluster.query(`DROP DATABASE IF EXISTS ${source}`);
    }
  }, 120_000);

  it('ENG-B.1 visit history scopes active, ended and independent visits across transfer and restore',
    () => checkLedgerRestore('history'), 120_000);
  it.each(oneOffCases)('ENG-B.1 D03-5 %s one-off HTTP and restore',
    scenario => checkLedgerRestore(scenario), 120_000);
  it.each(cancellationCases)('ENG-B.1 JOB-009 %s cancellation and restored evidence',
    scenario => checkLedgerRestore(scenario), 120_000);
  it('ENG-B.1 starts independent routines through management HTTP and restores both chains',
    () => checkLedgerRestore('independent'), 120_000);

  // Simulate COPY before triggers. Change exactly one piece of evidence per
  // savepoint, in the source and in the actual pg_restore database.
  async function checkIndependentStartIntegrity(c: Client) {
    await assertRestoredVisitCycles(c, 'snapshot-v1');
    const roots = await c.query(`SELECT a.id, a.organization_id, j.customer_id, j.id AS card, p.id AS receipt,
        j.assigned_to, a.metadata#>>'{independentRoutine,assignedTo}' AS initial_assignee,
        j.scheduled_at, a.metadata#>>'{independentRoutine,scheduledAt}' AS initial
      FROM job_card_activity_logs a JOIN job_cards j ON j.id=a.job_card_id
      JOIN processed_actions p ON p.organization_id=a.organization_id AND p.user_id=a.actor_id
        AND p.client_action_id=a.client_action_id AND p.operation_key='INDEPENDENT_ROUTINE_START'
      WHERE a.metadata#>>'{independentRoutine,purpose}'='İmplant örneği'`);
    expect(roots.rowCount).toBe(1);
    const root = roots.rows[0];
    const versioned = await c.query(`SELECT a.id, p.id AS receipt
      FROM job_card_activity_logs a JOIN processed_actions p ON p.organization_id=a.organization_id
        AND p.user_id=a.actor_id AND p.client_action_id=a.client_action_id
      WHERE a.organization_id=$1 AND a.metadata#>>'{independentRoutine,commandVersion}'='2'
        AND p.operation_key='INDEPENDENT_ROUTINE_START' AND p.response_body->>'customerId'=$2`,
    [root.organization_id, root.customer_id]);
    expect(versioned.rowCount).toBe(1);
    const v2 = versioned.rows[0];
    const closed = await c.query(`SELECT id FROM processed_actions WHERE operation_key='INDEPENDENT_ROUTINE_START'
      AND response_body->>'source'='ROUTINE_NOT_STARTED' AND response_body->>'customerId'=$1`, [root.customer_id]);
    expect(closed.rowCount).toBe(1);
    expect(root.scheduled_at.toISOString()).not.toBe(root.initial);
    expect(root.assigned_to).not.toBe(root.initial_assignee);
    const scope = { organizationId: root.organization_id, customerId: root.customer_id };
    await assertRoutineStartEvidence(c, scope);
    await c.query('BEGIN');
    try {
      await c.query('ALTER TABLE job_card_activity_logs DISABLE TRIGGER USER');
      await c.query('ALTER TABLE processed_actions DISABLE TRIGGER USER');
      const schedule = 'job_card_schedule_revisions';
      const assignment = 'job_card_assignment_history';
      const currentAssignee = '(SELECT assigned_to FROM job_cards WHERE id=$1)';
      const mutations = [
        [`UPDATE processed_actions SET response_body=response_body || '{"jobCardId":"unexpected"}' WHERE id=$1`, closed.rows[0].id],
        [`UPDATE processed_actions SET response_body=response_body - 'commandVersion' WHERE id=$1`, closed.rows[0].id],
        [`UPDATE processed_actions SET response_body=(response_body - 'jobCardId') || '{"source":"ROUTINE_NOT_STARTED"}' WHERE id=$1`, v2.receipt],
        // Each mutation preserves the structural FKs and interval constraints.
        // The live plan differs from CREATE, including the assigned user.
        ...[
          "scheduled_at=scheduled_at+interval '5 minutes', scheduled_ends_at=scheduled_ends_at+interval '5 minutes'",
          "scheduled_at=scheduled_at+interval '1 microsecond'",
          "scheduled_ends_at=scheduled_ends_at+interval '1 microsecond'",
          'scheduled_ends_at=NULL',
          'created_by=' + currentAssignee,
          'created_by=NULL',
          "source='BASELINE'",
          'revision_no=99',
        ].map(set => [`UPDATE ${schedule} SET ${set} WHERE job_card_id=$1 AND revision_no=1`, root.card]),
        [`UPDATE ${schedule} SET source='CREATE' WHERE job_card_id=$1 AND revision_no=2`, root.card],
        [`DELETE FROM ${schedule} WHERE job_card_id=$1 AND revision_no=1`, root.card],
        ...[
          'from_user_id=' + currentAssignee,
          'to_user_id=' + currentAssignee,
          'changed_by=' + currentAssignee,
          'changed_by=NULL',
          "source='BASELINE'",
        ].map(set => [`UPDATE ${assignment} SET ${set} WHERE job_card_id=$1 AND source='CREATE'`, root.card]),
        [`DELETE FROM ${assignment} WHERE job_card_id=$1 AND source='CREATE'`, root.card],
        [`INSERT INTO ${assignment}(organization_id,job_card_id,from_user_id,to_user_id,changed_by,source,changed_at)
          SELECT organization_id,job_card_id,from_user_id,to_user_id,changed_by,source,changed_at
          FROM ${assignment} WHERE job_card_id=$1 AND source='CREATE'`, root.card],
        ...[
          `metadata=jsonb_set(metadata,'{independentRoutine,purpose}','"Prosthetics"')`,
          "metadata=metadata #- '{independentRoutine,reason}'",
          "metadata=metadata - 'independentRoutine'",
          "metadata=metadata - 'engSource'",
          "new_value=new_value - 'assignedTo'",
          "client_action_id=gen_random_uuid()::text",
        ].map(set => [`UPDATE job_card_activity_logs SET ${set} WHERE id=$1`, root.id]),
        ...[
          `response_body=jsonb_set(response_body,'{purpose}','"Prosthetics"')`,
          "response_body=response_body - 'reason'",
          "response_body=jsonb_set(response_body,'{jobCardId}',to_jsonb(gen_random_uuid()))",
          "response_body=jsonb_set(response_body,'{customerId}',to_jsonb(gen_random_uuid()))",
          "response_body=jsonb_set(response_body,'{actorId}',to_jsonb(gen_random_uuid()))",
          "request_hash=repeat('0',64)",
          "operation_key='JOB_CREATE'",
        ].map(set => [`UPDATE processed_actions SET ${set} WHERE id=$1`, root.receipt]),
        ['DELETE FROM processed_actions WHERE id=$1', root.receipt],
        [`UPDATE job_card_activity_logs SET metadata=metadata #- '{independentRoutine,commandVersion}' WHERE id=$1`, v2.id],
        [`UPDATE processed_actions SET response_body=response_body - 'commandVersion' WHERE id=$1`, v2.receipt],
        [`UPDATE processed_actions SET response_body=response_body || '{"confirmIndependent":true}' WHERE id=$1`, v2.receipt],
        // A matching but rewritten pair must still fail the original request hash.
        [`WITH rewritten AS (
          UPDATE job_card_activity_logs SET metadata=jsonb_set(metadata,'{independentRoutine,purpose}','"Other"')
          WHERE id=$1 RETURNING organization_id, actor_id, client_action_id
        ) UPDATE processed_actions p SET response_body=jsonb_set(response_body,'{purpose}','"Other"')
        FROM rewritten a WHERE p.organization_id=a.organization_id AND p.user_id=a.actor_id
          AND p.client_action_id=a.client_action_id AND p.operation_key='INDEPENDENT_ROUTINE_START'`, root.id],
      ];
      for (const [sql, id] of mutations) {
        await c.query('SAVEPOINT damage');
        expect((await c.query(sql, [id])).rowCount, sql).toBe(1);
        const error = { code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' };
        await expect(assertRestoredVisitCycles(c, 'snapshot-v1'), sql).rejects.toMatchObject(error);
        await expect(assertRoutineStartEvidence(c, scope), sql).rejects.toMatchObject(error);
        await c.query('ROLLBACK TO SAVEPOINT damage');
        await c.query('RELEASE SAVEPOINT damage');
      }
    } finally { await c.query('ROLLBACK'); }
    await assertRestoredVisitCycles(c, 'snapshot-v1');
  }

  async function checkLedgerRestore(scenario: LedgerScenario) {
    const database = engUpgrade + '_cycles_' + scenario;
    const restored = database + '_copy';
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    const copy = new Pool({ connectionString: url(restored, roles.runtime) });
    const copies = new Map([[restored, copy]]);
    try {
      await installVisitLedger(database, scenario === 'previous');
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      if (scenario === 'independent') {
        await onDatabase(database, undefined, async c => {
          await c.query('ALTER TABLE job_cards DISABLE TRIGGER independent_routine_identity');
          try { await exerciseAcceptance(runtime, undefined, undefined, undefined, 'unguarded'); }
          finally { await c.query('ALTER TABLE job_cards ENABLE TRIGGER independent_routine_identity'); }
        });
      }
      await exerciseAcceptance(runtime, async stage => {
        const target = database + '_' + stage;
        const dump = path.join(root, target + '.dump');
        await exec(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc','--file',dump],
          { env: postgresConnectionEnv(url(database)) });
        await cluster.query(`CREATE DATABASE ${target} OWNER ${roles.owner}`);
        const pool = copies.get(target) ?? new Pool({ connectionString: url(target, roles.runtime) });
        copies.set(target, pool);
        await exec(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--exit-on-error','--dbname',target,dump],
          { env: postgresConnectionEnv(url(target)) });
        return pool;
      }, undefined, undefined, scenario);
      if (scenario === 'independent') {
        for (const target of [database, database + '_approved']) {
          await onDatabase(target, undefined, checkIndependentStartIntegrity);
        }
      }
      if (scenario === 'positive' || scenario === 'demo') {
        const manual = scenario === 'positive';
        const damage = manual ? [
          "UPDATE job_card_activity_logs SET metadata=metadata-'engSource' WHERE metadata ? 'manualFollowUp'",
          "UPDATE processed_actions SET response_body=jsonb_build_object('jobCardId',gen_random_uuid()) WHERE operation_key LIKE 'JOB_FOLLOW_UP_CREATE:%'",
          "DELETE FROM processed_actions WHERE operation_key LIKE 'JOB_FOLLOW_UP_CREATE:%'",
          "UPDATE processed_actions SET client_action_id=gen_random_uuid() WHERE operation_key LIKE 'JOB_FOLLOW_UP_CREATE:%'",
        ] : [
          "UPDATE job_card_lifecycle_intents SET request_hash=repeat('a',64) WHERE command='CANCEL' AND state='COMPLETED'",
          "UPDATE job_card_notes SET note='Changed' WHERE related_activity_id IN (SELECT id FROM job_card_activity_logs WHERE metadata ? 'engOneOff')",
          "UPDATE job_card_schedule_revisions SET scheduled_at=scheduled_at+interval '1 minute' WHERE revision_no=1 AND job_card_id IN (SELECT job_card_id FROM job_card_activity_logs WHERE metadata ? 'replacesJobCardId')",
        ];
        await onDatabase(restored, undefined, async c => {
          for (const sql of damage) {
            await c.query('BEGIN');
            try {
              await c.query('CREATE TEMP TABLE visit_origin_evidence AS SELECT * FROM public.visit_origin_evidence');
              await c.query('SET LOCAL session_replication_role=replica');
              expect((await c.query(sql)).rowCount).toBeGreaterThan(0);
              const invalid = await c.query('SELECT id FROM public.visit_origin_evidence WHERE NOT valid');
              expect(invalid.rowCount, sql).toBeGreaterThan(0);
              await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
                .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
            } finally { await c.query('ROLLBACK'); }
          }
        });
      }
      if (scenario === 'demo') {
        await onDatabase(restored, undefined, async c => {
          // Restored views may be stale. Change one marker on a single cancellation
          // and demand independent rejection even with both views frozen as valid.
          for (const mutation of ["jsonb_set(metadata,'{engOneOff}','false')", "jsonb_set(metadata,'{engCycle}','null')"]) {
            await c.query('BEGIN');
            try {
              await c.query('CREATE TEMP TABLE visit_origin_evidence AS SELECT * FROM public.visit_origin_evidence');
              await c.query('CREATE TEMP TABLE visit_cycle_evidence AS SELECT * FROM public.visit_cycle_evidence');
              await assertRestoredVisitCycles(c, 'snapshot-v1');
              await c.query('SET LOCAL session_replication_role=replica');
              expect((await c.query(`UPDATE job_card_activity_logs SET metadata=${mutation}
                WHERE event_type='JOB_CANCELLED' AND metadata ? 'engOneOff'
                  AND metadata#>>'{followUpContinuity,decision}'='RESCHEDULE'`)).rowCount).toBe(1);
              await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
                .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
            } finally { await c.query('ROLLBACK'); }
          }
          await c.query('BEGIN');
          try {
            await c.query('CREATE TEMP TABLE visit_origin_evidence AS SELECT * FROM public.visit_origin_evidence');
            await c.query('ALTER TABLE processed_actions DISABLE TRIGGER USER');
            const changed = await c.query(`UPDATE processed_actions SET response_body=response_body-'followUpJobCardId'
              WHERE operation_key LIKE 'JOB_CANCEL:%' AND response_body ? 'followUpJobCardId'`);
            expect(changed.rowCount).toBe(1);
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
              .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
          } finally { await c.query('ROLLBACK'); }
        });
      }
      if (scenario === 'pending' || scenario === 'ending') {
        const facts = ["cancel_reason=cancel_reason||'!'", "cancelled_at=cancelled_at+interval '1 second'",
          'cancelled_by=assigned_to', "follow_up_cycle_end_reason='OTHER'"];
        const validator = await copy.connect();
        try {
          expect(await supportsCancellation(validator)).toBe(true);
          await onDatabase(restored, undefined, async owner => {
            const fn = 'valid_visit_cancellation(uuid,uuid,uuid,uuid)';
            await owner.query(`REVOKE EXECUTE ON FUNCTION ${fn} FROM ${roles.runtime}`);
            try { expect(await supportsCancellation(validator)).toBe(false); }
            finally { await owner.query(`GRANT EXECUTE ON FUNCTION ${fn} TO ${roles.runtime}`); }
          });
          await assertRestoredVisitCycles(validator, 'snapshot-v1');
        } finally { validator.release(); }
        for (const set of facts) {
          const client = await copy.connect();
          try {
            await client.query('BEGIN');
            await expect(client.query(`UPDATE job_cards SET ${set} WHERE id IN
              (SELECT job_card_id FROM job_card_activity_logs WHERE event_type='JOB_CANCELLED' AND metadata ? 'engCycle')`))
              .rejects.toMatchObject({ code: '23514', constraint: 'visit_cancellation_immutable' });
          } finally { await client.query('ROLLBACK'); client.release(); }
        }
        // pg_restore loads rows before deferred triggers. Keep the FKs
        // intact and break only the proof for this precise cancellation.
        await onDatabase(restored, undefined, async c => {
          await c.query('BEGIN');
          try {
            await c.query('CREATE TEMP TABLE visit_cycle_evidence AS SELECT * FROM public.visit_cycle_evidence');
            await c.query('CREATE TEMP TABLE visit_origin_evidence AS SELECT * FROM public.visit_origin_evidence');
            await assertRestoredVisitCycles(c, 'snapshot-v1');
            await c.query('SAVEPOINT damaged');
            await c.query('SET LOCAL session_replication_role=replica');
            if (scenario === 'pending') {
              expect((await c.query(`UPDATE job_card_notes SET note='Altered' WHERE related_activity_id IN
                (SELECT id FROM job_card_activity_logs WHERE event_type='JOB_CANCELLED' AND metadata ? 'engCycle')`)).rowCount).toBe(1);
              expect((await c.query('SELECT FROM public.visit_cycle_evidence WHERE NOT valid')).rowCount).toBeGreaterThan(0);
            } else {
              expect((await c.query('DELETE FROM visit_cycle_members')).rowCount).toBeGreaterThan(0);
              expect((await c.query('DELETE FROM visit_cycles')).rowCount).toBeGreaterThan(0);
            }
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
              .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
            await c.query('ROLLBACK TO SAVEPOINT damaged');
            await c.query('ALTER TABLE processed_actions DISABLE TRIGGER USER');
            const changed = await c.query(`UPDATE processed_actions SET response_body=response_body-'visitCycle'
              WHERE operation_key LIKE 'JOB_CANCEL:%' AND response_body ? 'visitCycle'`);
            expect(changed.rowCount).toBe(1);
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects
              .toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
          } finally { await c.query('ROLLBACK'); }
          await assertRestoredVisitCycles(c, 'snapshot-v1');
        });
      }
      if (scenario !== 'current') return;
      // A real activity FK alone cannot prove a terminal decision.
      await onDatabase(database + '_approved', undefined, async c => {
        await assertRestoredVisitCycles(c, 'snapshot-v1');
        // The public origin view follows the public cycle view for APPROVAL_CHILD.
        // Freeze both so only the independent restore checks can reject the mutation.
        await c.query('BEGIN');
        try {
          await c.query('CREATE TEMP TABLE visit_cycle_evidence AS SELECT * FROM public.visit_cycle_evidence');
          await c.query('CREATE TEMP TABLE visit_origin_evidence AS SELECT * FROM public.visit_origin_evidence');
          await assertRestoredVisitCycles(c, 'snapshot-v1');
          await c.query('ALTER TABLE job_card_meeting_submission_resolutions DISABLE TRIGGER USER');
          for (const [decision, entry] of [
            ['ROUTINE_END_ACCEPTED', 'ROUTINE_START'],
            ['ROUTINE_END_ACCEPTED', 'APPROVAL_CHILD'],
            ['ROUTINE_END_REJECTED', 'APPROVAL_CHILD'],
            ['ROUTINE_CONTINUE', 'APPROVAL_CHILD'],
            ['ROUTINE_CONTINUE_RESCHEDULED', 'APPROVAL_CHILD'],
          ] as const) {
            const terminal = decision === 'ROUTINE_END_ACCEPTED';
            const target = await c.query(`SELECT r.id, e.job_card_id FROM job_card_meeting_submission_resolutions r
              JOIN job_card_meeting_submissions s ON s.id=r.submission_id
              JOIN visit_cycle_evidence e ON e.organization_id=r.organization_id AND e.entry_kind=$2
                AND CASE WHEN r.decision_kind='ROUTINE_END_ACCEPTED'
                  THEN e.job_card_id=r.job_card_id AND e.end_activity_id=r.resolution_activity_id
                  ELSE e.job_card_id=r.follow_up_job_card_id AND e.resolution_id=r.id END
              WHERE r.decision_kind=$1 AND r.b_proposed_at IS NULL AND s.time_preference IS NULL
                AND s.follow_up_intent IN ('NO_ADDITIONAL_FOLLOW_UP','REQUEST_ROUTINE_END')
              ORDER BY r.id LIMIT 1`, [decision, entry]);
            expect(target.rowCount, `${decision} ${entry}`).toBe(1);
            const { id, job_card_id } = target.rows[0];
            const mutations = ['proposal_preserved=NOT proposal_preserved', 'system_rescheduled=NOT system_rescheduled',
              'preapproval_operational_change=NOT preapproval_operational_change'];
            // Rejected end requests allow both automatic and manager-supplied times.
            if (decision !== 'ROUTINE_END_REJECTED') mutations.push('manager_adjusted=NOT manager_adjusted');
            if (!terminal) mutations.push("c_scheduled_at=c_scheduled_at+interval '1 minute'",
              "c_scheduled_ends_at=c_scheduled_ends_at+interval '1 minute'");
            for (const mutation of mutations) {
              const label = `${decision} ${entry} ${mutation}`;
              await c.query('SAVEPOINT damage');
              const changed = await c.query(`UPDATE job_card_meeting_submission_resolutions SET ${mutation} WHERE id=$1`, [id]);
              expect(changed.rowCount, label).toBe(1);
              const evidence = await c.query(`SELECT e.valid AS frozen_cycle, o.valid AS frozen_origin,
                  live.valid AS live_cycle, origin.valid AS live_origin
                FROM visit_cycle_evidence e JOIN visit_origin_evidence o ON o.id=e.creation_activity_id
                JOIN public.visit_cycle_evidence live ON live.job_card_id=e.job_card_id
                JOIN public.visit_origin_evidence origin ON origin.id=o.id WHERE e.job_card_id=$1`, [job_card_id]);
              expect(evidence.rows, label).toEqual([{ frozen_cycle: true, frozen_origin: true,
                live_cycle: false, live_origin: entry === 'ROUTINE_START' }]);
              await expect(assertRestoredVisitCycles(c, 'snapshot-v1'), label)
                .rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
              await c.query('ROLLBACK TO SAVEPOINT damage');
              await c.query('RELEASE SAVEPOINT damage');
            }
          }
        } finally { await c.query('ROLLBACK'); }
        await assertRestoredVisitCycles(c, 'snapshot-v1');
        await c.query('BEGIN');
        try {
          await c.query('ALTER TABLE visit_cycles DISABLE TRIGGER USER');
          const changed = await c.query(`UPDATE visit_cycles SET end_activity_id=founding_activity_id
            WHERE id=(SELECT id FROM visit_cycles WHERE state='ENDED' AND version>1 LIMIT 1)`);
          expect(changed.rowCount).toBe(1);
          await expect(assertRestoredVisitCycles(c, 'snapshot-v1'))
            .rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
        } finally { await c.query('ROLLBACK'); }
      });
      // 030 and 033 seed singleton configuration rows on a fresh installation.
      // Keep those and the numbered ledger local to the 090 source. Its actual
      // backup below uses the normal, unfiltered backup engine.
      await exec(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--data-only', '--exclude-table=public.schema_migrations',
        '--exclude-table=public.backup_policy', '--exclude-table=public.backup_storage',
        '--exclude-table=public.backup_worker_state',
        '--file', path.join(root, 'visit-rows.dump')], { env: postgresConnectionEnv(url(restored)) });
      // A data-only load can satisfy both FKs and still select the wrong tip.
      await onDatabase(restored, undefined, async c => {
        // Damage only the human decision. Even coordinated flags cannot
        // turn an explicitly changed staff time into an automatic shift.
        for (const damage of [
          "c_scheduled_ends_at=c_scheduled_ends_at+interval '1 minute'",
          `c_scheduled_at=c_scheduled_at+interval '1 minute',
            c_scheduled_ends_at=c_scheduled_ends_at+interval '1 minute'`,
          'system_rescheduled=true',
          'manager_adjusted=false',
          'proposal_preserved=true',
          'preapproval_operational_change=true',
          `decision_kind='ROUTINE_CONTINUE', system_rescheduled=true,
            manager_adjusted=(b_proposed_type<>c_type OR b_proposed_assignee_id<>c_assignee_id
              OR b_instructions<>c_instructions)`,
        ]) {
          await c.query('BEGIN');
          try {
            await c.query('ALTER TABLE job_card_meeting_submission_resolutions DISABLE TRIGGER USER');
            const changed = await c.query(`UPDATE job_card_meeting_submission_resolutions r SET ${damage}
              WHERE r.b_origin='STAFF_ADJUSTED' AND r.decision_kind='ROUTINE_CONTINUE_RESCHEDULED'
                AND EXISTS (SELECT 1 FROM job_card_meeting_submissions s
                  WHERE s.id=r.submission_id AND s.time_preference IS NOT NULL)`);
            expect(changed.rowCount).toBe(1);
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1'))
              .rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
          } finally { await c.query('ROLLBACK'); }
        }
        // A later revision cannot replace the original creation evidence.
        for (const damage of [
          'DELETE FROM job_card_schedule_revisions',
          "UPDATE job_card_schedule_revisions SET source='CREATE'",
        ]) {
          await c.query('BEGIN');
          try {
            const changed = await c.query(`${damage}
              WHERE revision_no=1 AND job_card_id IN (
                SELECT r.follow_up_job_card_id FROM job_card_meeting_submission_resolutions r
                JOIN job_card_meeting_submissions s ON s.id=r.submission_id
                WHERE s.time_preference IS NOT NULL AND r.system_rescheduled)`);
            expect(changed.rowCount).toBe(1);
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1'))
              .rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
          } finally { await c.query('ROLLBACK'); }
        }
        // Loss of the entire extension also nulls the generated FK. The
        // independently restored manifest still identifies the submission.
        for (const damage of [
          'UPDATE job_card_meeting_submissions SET time_preference=NULL WHERE time_preference IS NOT NULL',
          'DELETE FROM submission_preference_manifest',
          "UPDATE submission_preference_manifest SET snapshot_digest=sha256('bad'::bytea)",
        ]) {
          await c.query('BEGIN');
          try {
            expect((await c.query(damage)).rowCount).toBeGreaterThan(0);
            await expect(assertRestoredVisitCycles(c, 'snapshot-v1'))
              .rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
          } finally { await c.query('ROLLBACK'); }
        }
        // A valid FK alone cannot prove the restored reason and explanation.
        await c.query('BEGIN');
        try {
          const changed = await c.query(`UPDATE draft_time_preferences p SET explanation='Changed'
            FROM job_card_meeting_submissions s WHERE s.organization_id=p.organization_id
              AND s.job_card_id=p.job_card_id AND s.preference_saved_version=p.saved_version AND p.reason='OTHER'
              AND p.activity_id=(SELECT activity_id FROM draft_time_preferences WHERE reason='OTHER'
                AND explanation='Clinic hours' ORDER BY activity_id LIMIT 1)`);
          expect(changed.rowCount).toBe(1);
          await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
        } finally { await c.query('ROLLBACK'); }
        // Corrupt one restored marker per transaction, leaving every other
        // record intact. Unmarked legacy creation must remain readable.
        for (const kind of ['ROUTINE_START', 'NON_ROUTINE']) {
          for (const patch of [{ version: 2 }, { customerId: randomUUID() }, { engagementKind: 'OTHER' }]) {
            await c.query('BEGIN');
            try {
              await c.query('ALTER TABLE job_card_activity_logs DISABLE TRIGGER visit_origin_guard');
              const changed = await c.query(`UPDATE job_card_activity_logs a
                SET metadata=jsonb_set(metadata,'{engSource}',(metadata->'engSource') || $2::jsonb)
                WHERE a.id=(SELECT x.id FROM job_card_activity_logs x
                  WHERE x.metadata#>>'{engSource,kind}'=$1 AND NOT EXISTS (
                    SELECT 1 FROM visit_cycle_members m WHERE m.job_card_id=x.job_card_id)
                  ORDER BY x.id LIMIT 1)`, [kind, patch]);
              expect(changed.rowCount).toBe(1);
              await expect(assertRestoredVisitCycles(c, 'snapshot-v1')).rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
            } finally { await c.query('ROLLBACK'); }
          }
        }
        await assertRestoredVisitCycles(c, 'snapshot-v1');
        await c.query('ALTER TABLE visit_cycles DISABLE TRIGGER USER');
        await c.query('UPDATE visit_cycles SET current_id=root_id');
        await c.query('ALTER TABLE visit_cycles ENABLE TRIGGER USER');
      });
      await expect(assertRestoredVisitCycles(copy, 'snapshot-v1')).rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
      const { rows: [scope] } = await copy.query(`SELECT u.id, u.organization_id, c.customer_id
        FROM visit_cycles c JOIN users u ON u.organization_id=c.organization_id
        WHERE u.role='ADMIN' AND u.is_active LIMIT 1`);
      for (const reader of [createFollowUpPlanReader(copy), createVisitHistoryReader(copy)]) {
        await expect(reader({ id: scope.id, organizationId: scope.organization_id, role: 'ADMIN' },
          scope.customer_id, { limit: 100, offset: 0 },
        )).rejects.toMatchObject({ code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' });
      }
    } finally {
      await runtime.end();
      for (const [target, pool] of copies) {
        await pool.end();
        await cluster.query(`DROP DATABASE IF EXISTS ${target}`);
      }
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }

  it('ENG-A2.2-E verifies HTTP commands and restores history across clusters', async () => {
    const database = engUpgrade + '_accept';
    const profile = { kind: 'v5b', guard: guardRole } as const;
    await cluster.query(`CREATE DATABASE ${database} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    const runtime = new Pool({ connectionString: url(database, roles.runtime) });
    const env = { PLATFORM_DB_NAME: database, DB_SCHEMA_OWNER_ROLE: roles.owner,
      DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime, DB_GUARD_ROLE: guardRole };
    try {
      await onDatabase(database, undefined, async c => configurePlatformAccess(c, {
        database, previousOwner: roles.owner, roles, expectedVersions, profile,
        expectedIdentity: await platformDatabaseIdentity(c),
      }));
      await onDatabase(database, roles.runtime, seedLegacyMeeting);
      const releaseSha = 'e7'.repeat(20);
      const { definition } = await installEngRelease(releaseSha);
      for (const [key, value] of Object.entries({ ...roleEnv, DB_GUARD_ROLE: guardRole })) vi.stubEnv(key, value);
      const record: HostRecord = {
        profileName: engProfileV2.profileName, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
        status: 'active', databaseIdentity: await platformDatabaseIdentity(runtime), releaseSha,
        invocationId: randomUUID(), artifactSha256: 'b'.repeat(64), hostProfileDigest: hostProfileDigest(env),
        ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(expectedVersions)),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      const release = resolveRelease({ definition, marker: PLATFORM_ACCESS_V12 + '\n',
        releaseSha, installedSha: releaseSha, host: JSON.stringify(record) });
      await verifyStartup(release, runtime, env, expectedVersions);
      await withCycleFixture(database, () => exerciseAcceptance(runtime));
      await verifyStartup(release, runtime, env, expectedVersions);
      const catalog = await loadMigrationCatalog(migrations);
      const old = createRecoveryReleaseFixture(path.join(root, 'releases'), 'e6'.repeat(20), catalog.entries.slice(0, 87));
      await expect(checkDatabaseSchemaCompatibility({ pool: runtime, catalog: await loadMigrationCatalog(old) }))
        .resolves.toMatchObject({ status: 'AHEAD' });
      const source = new URL(url(database, roles.runtime));
      const archive = await makePackage(source, null, release);
      // A newer live planner cannot reinterpret historical V1 confirmations.
      const duration = vi.spyOn(liveDuration, 'canonicalScheduledDurationMs').mockReturnValue(90 * 60_000);
      const planner = vi.spyOn(liveDraft, 'routineEffect').mockImplementation(() => {
        throw new Error('Restore must not run the live planner');
      });
      try {
        await restoreAcceptance(source, releaseSha, archive, runtime);
        expect(planner).not.toHaveBeenCalled();
        expect(duration).not.toHaveBeenCalled();
      } finally {
        duration.mockRestore();
        planner.mockRestore();
      }
    } finally {
      await runtime.end();
      await cluster.query(`DROP DATABASE ${database}`);
    }
  }, 120_000);

  it('PG11a and PG14b enforce V5b column grants and guard ownership in both modes', async () => {
    const profile = { kind: 'v5b', guard: guardRole } as const;
    const input = { previousOwner: roles.owner, roles, expectedVersions, profile };
    await cluster.query(`CREATE DATABASE ${engFenced} TEMPLATE ${engUpgrade} OWNER ${roles.owner}`);
    await onDatabase(engUpgrade, undefined, async (c) => {
      const active = { ...input, database: engUpgrade, expectedIdentity: await platformDatabaseIdentity(c) };
      await expect(configurePlatformAccess(c, { ...active, expectedIdentity: undefined }))
        .rejects.toThrow('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
      await expect(configurePlatformAccess(c, { ...active, expectedIdentity: identity }))
        .rejects.toThrow('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
      // A late ACL failure must roll back both the function transfer and the runtime grants.
      await c.query(`GRANT DELETE ON job_card_activity_logs TO ${guardRole}`);
      await expect(configurePlatformAccess(c, active))
        .rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await c.query(`REVOKE DELETE ON job_card_activity_logs FROM ${guardRole}`);
      await verifyPlatformAccess(c, engUpgrade, roles);
      await configurePlatformAccess(c, active);
    });
    await onDatabase(engUpgrade, roles.runtime, async (c) => {
      const table = 'public.job_card_meeting_details';
      const denied = (sql: string) => expect(c.query(sql)).rejects.toMatchObject({ code: '42501' });
      await denied(`DELETE FROM ${table} WHERE false`);
      await verifyPlatformAccess(c, engUpgrade, roles, 'active', profile);
      await seedLegacyMeeting(c);
      await expect(c.query(declare.replace('=j.customer_id', '=gen_random_uuid()')))
        .rejects.toThrow('ENG_DECLARATION_CONTEXT');
      expect((await c.query(declare)).rowCount).toBe(1);
      await expect(c.query(`UPDATE ${table} SET detail_format=NULL, declaration_actor_id=NULL,
        declaration_customer_id=NULL, declaration_engagement_kind=NULL, declaration_at=NULL`))
        .rejects.toThrow('ENG_DECLARATION_IMMUTABLE');
      await expect(c.query(`UPDATE ${table} SET declaration_actor_id=gen_random_uuid()`))
        .rejects.toThrow('ENG_DECLARATION_IMMUTABLE');
      await expect(c.query('UPDATE job_cards SET customer_id=gen_random_uuid()'))
        .rejects.toThrow('ENG_DECLARATION_PARENT');
      await denied('SELECT servora_guard.eng_declaration_guard()');
      await checkDetailColumns(c, true);
      await denied(`SET ROLE ${guardRole}`);
      await denied('SELECT servora_guard.eng_history_write()');
      await denied('SELECT servora_guard.eng_history_commit()');
      await denied(`SET ROLE ${roles.owner}`);
      await denied(`TRUNCATE ${table}`);
      await denied(`MERGE INTO ${table} d USING job_cards j ON d.job_card_id=j.id
        WHEN MATCHED THEN UPDATE SET open_submission_id=NULL`);
      const seeded = await seedEngOpenSubmission(c);
      expect((await c.query(`SELECT open_submission_id,current_proposal_activity_id FROM ${table}
        WHERE job_card_id=$1`, [seeded.card])).rows).toEqual([{
        open_submission_id: seeded.submission, current_proposal_activity_id: seeded.activity,
      }]);
      for (const [sql, id] of [
        ["UPDATE job_card_activity_logs SET metadata='{}' WHERE id=$1", seeded.activity],
        ["UPDATE job_card_lifecycle_intents SET completed_at=now() WHERE id=$1", seeded.intent],
        ["UPDATE processed_actions SET response_body='{}' WHERE id=$1", seeded.receipt],
      ]) {
        await expect(c.query(sql, [id])).rejects.toMatchObject({ code: '23514', message: 'ENG_EVIDENCE_IMMUTABLE' });
      }
      for (const history of ['job_card_meeting_submissions', 'job_card_meeting_submission_resolutions']) {
        for (const lock of ['UPDATE', 'NO KEY UPDATE', 'SHARE', 'KEY SHARE']) {
          await denied(`SELECT * FROM ${history} FOR ${lock}`);
        }
        await denied(`DELETE FROM ${history} WHERE false`);
        await denied(`UPDATE ${history} SET id=id WHERE false`);
        await denied(`TRUNCATE ${history}`);
      }
    });
    await onDatabase(engUpgrade, undefined, async (c) => {
      const expectedIdentity = await platformDatabaseIdentity(c);
      const target = { database: engUpgrade, roles, profile, expectedIdentity, expectedVersions };
      const transfer = (phase: 'prepare' | 'finish') => transferEngGuardOwnership(c, target, phase);
      await expect(transferEngGuardOwnership(c, { ...target, expectedIdentity: identity }, 'prepare'))
        .rejects.toThrow('PLATFORM_ACCESS_TARGET_IDENTITY_MISMATCH');
      await expect(transfer('finish')).rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
      await c.query(`REVOKE EXECUTE ON FUNCTION servora_guard.eng_history_write() FROM ${guardRole}`);
      await expect(transfer('prepare')).rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
      await c.query(`GRANT EXECUTE ON FUNCTION servora_guard.eng_history_write() TO ${guardRole}`);
      await transfer('prepare');
      await expect(verifyPlatformAccess(c, engUpgrade, roles, 'active', profile))
        .rejects.toThrow('PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH');
      await onDatabase(engUpgrade, roles.migrator, async (m) => {
        await m.query(`SET ROLE ${roles.owner}`);
        await m.query('BEGIN');
        await m.query('CREATE TRIGGER eng_probe BEFORE INSERT ON job_card_meeting_submissions '
          + 'FOR EACH ROW EXECUTE FUNCTION servora_guard.eng_history_write()');
        await m.query('ROLLBACK');
        await expect(transferEngGuardOwnership(m, target, 'finish')).rejects.toThrow('PLATFORM_ACCESS_ADMIN_REQUIRED');
      });
      await c.query(`GRANT UPDATE(open_submission_id) ON job_card_meeting_details TO ${roles.runtime}`);
      await expect(transfer('finish')).rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      await c.query(`REVOKE UPDATE(open_submission_id) ON job_card_meeting_details FROM ${roles.runtime}`);
      await transfer('finish');
      await verifyPlatformAccess(c, engUpgrade, roles, 'active', profile);
      for (const statement of [
        `REVOKE DELETE ON job_cards FROM ${roles.owner}`,
        // defaclnamespace=0 must survive the namespace join.
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${roles.owner} REVOKE UPDATE ON TABLES FROM ${roles.owner}`,
      ]) {
        await c.query('BEGIN');
        try {
          await c.query(statement);
          await expect(verifyPlatformAccess(c, engUpgrade, roles, 'active', profile))
            .rejects.toThrow('PLATFORM_ACCESS_ACL_DIGEST_MISMATCH');
        } finally { await c.query('ROLLBACK'); }
      }
      // Simulate an empty non-NULL ACL only in this rolled-back PG17 fixture.
      await c.query('BEGIN');
      try {
        const changed = await c.query(`UPDATE pg_catalog.pg_attribute SET attacl='{}'::aclitem[]
          WHERE attrelid='public.job_card_meeting_details'::regclass AND attname='detail_format'`);
        expect(changed.rowCount).toBe(1);
        await expect(verifyPlatformAccess(c, engUpgrade, roles, 'active', profile))
          .rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
      } finally { await c.query('ROLLBACK'); }
    });
    await onDatabase(engFenced, undefined, async (c) => {
      const invocation = 'servora-br7-fenced:' + randomUUID();
      await c.query(`COMMENT ON DATABASE ${engFenced} IS '${invocation}'`);
      await configurePlatformAccess(c, { ...input, database: engFenced, expectedRestoreInvocation: invocation,
        expectedIdentity: await platformDatabaseIdentity(c) });
      await verifyPlatformAccess(c, engFenced, roles, 'restore-fenced', profile);
      await c.query(`GRANT UPDATE(open_submission_id) ON job_card_meeting_details TO ${roles.runtime}`);
      await expect(verifyPlatformAccess(c, engFenced, roles, 'restore-fenced', profile))
        .rejects.toThrow('PLATFORM_ACCESS_ACL_MISMATCH');
    });
  }, 60_000);

  it('PG14b binds V5b active runtime and pending migration to the same physical target', async () => {
    const runtime = new Pool({ connectionString: url(engUpgrade, roles.runtime) });
    const migrator = new Pool({ connectionString: url(engUpgrade, roles.migrator) });
    const env = { PLATFORM_DB_NAME: engUpgrade, DB_SCHEMA_OWNER_ROLE: roles.owner,
      DB_MIGRATION_ROLE: roles.migrator, DB_RUNTIME_ROLE: roles.runtime, DB_GUARD_ROLE: guardRole };
    try {
      const record: HostRecord = {
        profileName: engProfileV2.profileName, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
        status: 'active', databaseIdentity: await platformDatabaseIdentity(runtime), releaseSha: 'a'.repeat(40),
        invocationId: randomUUID(), artifactSha256: 'b'.repeat(64), hostProfileDigest: hostProfileDigest(env),
        ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(expectedVersions)),
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      await verifyStartup({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record }, runtime, env, expectedVersions);
      const active = { kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record } as const;
      const pending = { kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...record, status: 'pending' } } as const;
      await verifyRebind(active, runtime, env, expectedVersions);
      await expect(verifyRebind(pending, runtime, env, expectedVersions, randomUUID()))
        .rejects.toThrow('PLATFORM_ACCESS_REBIND_MISMATCH');
      await expect(verifyRebind(active, runtime, env, expectedVersions, record.invocationId))
        .rejects.toThrow('PLATFORM_ACCESS_REBIND_MISMATCH');
      const worker = await runtime.connect();
      try {
        await expect(verifyRebind(active, runtime, env, expectedVersions))
          .rejects.toThrow('PLATFORM_ACCESS_SESSIONS_PRESENT');
      } finally { worker.release(true); }
      const snapshot = (held: boolean) => exec(process.execPath, [path.join(dist, 'platform-access-cli.js'), 'rebind-snapshot'], {
        env: { ...env, DATABASE_URL: url(engUpgrade, roles.runtime), SERVORA_REBIND_HELD_GUARD: held ? '1' : '0' },
      });
      const measured = JSON.parse((await snapshot(false)).stdout);
      expect(measured).toEqual({ databaseIdentity: record.databaseIdentity, versions: expectedVersions });
      const child = fileURLToPath(new URL('../../ops/tests/v5b-rebind-fixture.mjs', import.meta.url));
      const restartDir = await mkdtemp(path.join(root, 'pg14b-restart-'));
      await writeFile(path.join(restartDir, 'old.json'), JSON.stringify({ ...record, artifactSha256: '1'.repeat(64) }));
      const runChild = (...args: string[]) => exec(process.execPath, [child, restartDir, ...args], {
        env: { ...env, DATABASE_URL: url(engUpgrade, roles.runtime), PG14B_SNAPSHOT: '1' },
      });
      await expect(runChild('begin', 'PROFILE_ACTIVATED')).rejects.toMatchObject({ signal: 'SIGKILL' });
      const guard = new Client({ connectionString: url(engUpgrade, roles.runtime),
        application_name: 'servora-med-recovery-guard' });
      await guard.connect();
      try {
        await expect(runChild('recover')).rejects.toThrow('PLATFORM_ACCESS_SESSIONS_PRESENT');
        await expect(snapshot(true)).rejects.toThrow('PLATFORM_ACCESS_SESSIONS_PRESENT');
        await guard.query('SELECT pg_advisory_lock($1)', [MIGRATION_ADVISORY_LOCK_KEY]);
        await expect(snapshot(false)).rejects.toThrow('PLATFORM_ACCESS_SESSIONS_PRESENT');
        expect(JSON.parse((await snapshot(true)).stdout)).toEqual(measured);
        await verifyRebind(pending, runtime, env, expectedVersions, record.invocationId, true);
      } finally { await guard.end(); }
      await runChild('recover');
      const recovered = JSON.parse(await readFile(path.join(restartDir, 'observations.json'), 'utf8'));
      expect(recovered).toMatchObject({ running: true, calls: 1, link: 'b'.repeat(40),
        profile: { status: 'active', databaseIdentity: record.databaseIdentity, ledgerDigest: record.ledgerDigest } });
      // Lose volatile service state after the final fsync. A fresh process
      // must measure the live PG17 ledger again before restarting the API.
      await expect(runChild('begin', 'COMPLETED')).rejects.toMatchObject({ signal: 'SIGKILL' });
      const observations = path.join(restartDir, 'observations.json');
      const stopped = JSON.parse(await readFile(observations, 'utf8'));
      await writeFile(observations, JSON.stringify({ ...stopped, running: false, restored: false }));
      await runChild('recover');
      expect(JSON.parse(await readFile(observations, 'utf8'))).toMatchObject({
        running: true, calls: 1, link: 'b'.repeat(40),
        profile: { invocationId: stopped.profile.invocationId, databaseIdentity: record.databaseIdentity },
      });
      const prefix = expectedVersions.slice(0, 87);
      const previous = { ...pending.record, ledgerHead: prefix.at(-1)!, ledgerDigest: sha256(JSON.stringify(prefix)) };
      await expect(verifyRebind({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: previous }, runtime, env, expectedVersions, record.invocationId))
        .resolves.toMatchObject({ migrationsApplied: 2, ledgerHead: record.ledgerHead, ledgerDigest: record.ledgerDigest });
      await expect(verifyRebind({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...previous, ledgerDigest: record.ledgerDigest } },
        runtime, env, expectedVersions, record.invocationId)).rejects.toThrow('PLATFORM_ACCESS_REBIND_MISMATCH');
      await expect(verifyRebind(pending, runtime, env, expectedVersions, record.invocationId))
        .resolves.toMatchObject({ migrationsApplied: 0, databaseIdentity: record.databaseIdentity });
      for (const changes of [{ databaseIdentity: identity }, { ledgerDigest: '0'.repeat(64) },
        { hostProfileDigest: '0'.repeat(64) }, { ledgerHead: '086_wrong' }]) {
        await expect(verifyStartup({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...record, ...changes } }, runtime, env, expectedVersions))
          .rejects.toThrow('MISMATCH');
      }
      const credentials = migrationIdentity({ kind: 'v5b', head: PLATFORM_ACCESS_V12_HEAD, record: { ...record, status: 'pending' } }, {
        SERVORA_CONTROLLED_MIGRATION: '1', MIGRATION_DATABASE_URL: url(engUpgrade, roles.migrator),
        MIGRATION_EXPECTED_DATABASE: engUpgrade, MIGRATION_EXPECTED_LOGIN: roles.migrator,
        MIGRATION_OWNER_ROLE: roles.owner, MIGRATION_EXPECTED_IDENTITY: record.databaseIdentity,
        MIGRATION_EXPECTED_INVOCATION_ID: record.invocationId,
      }, 'servora-med-migrate');
      const store = new PostgresMigrationStore(migrator, credentials);
      await expect(runMigrations({ migrationsDirectory: migrations, store, requireOrderedPrefix: true }))
        .resolves.toEqual({ appliedVersions: [] });
      const stale = new PostgresMigrationStore(migrator, credentials, () => { throw new Error('PROFILE_CHANGED'); });
      await expect(runMigrations({ migrationsDirectory: migrations, store: stale, requireOrderedPrefix: true }))
        .rejects.toThrow('PROFILE_CHANGED');
    } finally { await Promise.all([runtime.end(), migrator.end()]); }
  }, 60_000);

  it('PG14b canonical V5b grants match fresh migration after pg_restore and REASSIGN OWNED', async () => {
    const dump = path.join(root, 'v5b.dump');
    await exec(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--no-owner', '--no-acl', '--file', dump], {
      env: postgresConnectionEnv(url(engUpgrade)),
    });
    await cluster.query(`CREATE ROLE ${engLoader} NOLOGIN NOINHERIT`);
    for (const [archive, versions, definition] of [
      [path.join(root, 'v5b-v1.dump'), expectedVersions.slice(0, 87), engProfileV1],
      [dump, expectedVersions, engProfileV2],
      [path.join(root, 'v5b-v3.dump'), latestVersions, engProfileV3],
    ] as const) {
      const profile = { kind: 'v5b', guard: guardRole, profileVersion: definition.profileVersion } as const;
      for (const mode of ['active', 'restore-fenced'] as const) {
        await cluster.query(`CREATE DATABASE ${engRoundtrip} OWNER ${engLoader}`);
        const target = url(engRoundtrip);
        await exec(process.env.PG_RESTORE_BIN ?? 'pg_restore', [
          '--exit-on-error', '--no-owner', '--no-acl', '--role', engLoader, '--dbname', engRoundtrip, archive,
        ], { env: postgresConnectionEnv(target) });
        await onDatabase(engRoundtrip, undefined, async (c) => {
          await c.query(`SET ROLE ${engLoader}`);
          try { await resealRestoredGuards(c); } finally { await c.query('RESET ROLE'); }
          const invocation = mode === 'restore-fenced' ? 'servora-br7-fenced:' + randomUUID() : undefined;
          if (invocation) await c.query(`COMMENT ON DATABASE ${engRoundtrip} IS '${invocation}'`);
          await configurePlatformAccess(c, {
            database: engRoundtrip, previousOwner: engLoader, roles, profile, expectedVersions: versions,
            expectedIdentity: await platformDatabaseIdentity(c), expectedRestoreInvocation: invocation,
          });
          await verifyPlatformAccess(c, engRoundtrip, roles, mode, profile);
          const expected = mode === 'active' ? definition.activeAclDigest : definition.fencedAclDigest;
          expect(await engAclDigest(c, roles, guardRole)).toBe(expected);
        });
        await cluster.query(`DROP DATABASE ${engRoundtrip}`);
      }
    }
  }, 60_000);

  it('PG12a produces V5b format 2 and seals the exact restore without activating the target', async () => {
    const source = new URL(url(engUpgrade, roles.runtime));
    const releaseSha = 'e5'.repeat(20);
    const { definition, releases, catalog, profile } = await installEngRelease(releaseSha);
    vi.stubEnv('DB_GUARD_ROLE', guardRole);
    const env = { ...roleEnv, DB_GUARD_ROLE: guardRole, PLATFORM_DB_NAME: engUpgrade };
    const pool = new Pool({ connectionString: source.toString() });
    let release: Release;
    try {
      const now = new Date().toISOString();
      const host = JSON.stringify({
        profileName: engProfileV2.profileName, profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest,
        status: 'active', databaseIdentity: await platformDatabaseIdentity(pool), releaseSha,
        invocationId: randomUUID(), artifactSha256: 'b'.repeat(64), hostProfileDigest: hostProfileDigest(env),
        ledgerHead: PLATFORM_ACCESS_V12_HEAD, ledgerDigest: sha256(JSON.stringify(expectedVersions)),
        createdAt: now, updatedAt: now,
      });
      release = resolveRelease({ definition, marker: PLATFORM_ACCESS_V12 + '\n', releaseSha, installedSha: releaseSha, host });
      await verifyStartup(release, pool, env, expectedVersions);
    } finally { await pool.end(); }
    const archiveOrId = await makePackage(source, null, release);
    const manifest = JSON.parse((await exec('tar', ['-xOf', archiveOrId, 'manifest.json'])).stdout);
    expect(manifest).toMatchObject({ formatVersion: 2, application: { gitCommit: releaseSha },
      platformProfile: { profileVersion: 2, activeAclDigest: engProfileV2.activeAclDigest } });
    const scheduledArchive = await makePackage(source, null, release, true);
    expect(JSON.parse((await exec('tar', ['-xOf', scheduledArchive, 'manifest.json'])).stdout))
      .toMatchObject({ origin: 'SCHEDULED', formatVersion: 2, application: { gitCommit: releaseSha } });
    const evidenceDirectory = path.join(root, 'eng-restore-evidence', 'v5b');
    const options = {
      ...checkpoints.get(archiveOrId), releaseSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
      platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: source.toString(),
      workspaceRoot: path.join(root, 'workspace'), evidenceDirectory,
    };
    const input = { archiveOrId, targetDatabase: engRoundtrip, mode: 'DISASTER_RECOVERY' as const,
      acknowledgeDestructiveRestore: true };
    // Change one property at a time and recompute the sidecar except for the
    // checksum case. A metadata failure must leave the target name unused.
    const unpack = await mkdtemp(path.join(root, 'v5b-repack-'));
    await exec('tar', ['-xf', archiveOrId, '-C', unpack]);
    const sidecar = await readFile(path.join(unpack, 'checksums.sha256'), 'utf8');
    const components = sidecar.replace(/^[a-f0-9]{64}  manifest\.json\n/m, '');
    const rewrites = [
      ['missing profile', { platformProfile: undefined }, 'RESTORE_INTEGRITY_FAILED'],
      ['wrong commit', { application: { ...manifest.application, gitCommit: 'c'.repeat(40) } }, 'RESTORE_INTEGRITY_FAILED'],
      ['downgrade', { formatVersion: 1, platformProfile: undefined }, 'RESTORE_FORMAT_UNSUPPORTED'],
      ['checksum', { application: { ...manifest.application, applicationVersion: 'mutated' } }, 'RESTORE_CHECKSUM_FAILED'],
    ] as const;
    for (const [label, change, code] of rewrites) {
      const bytes = JSON.stringify({ ...manifest, ...change });
      await writeFile(path.join(unpack, 'manifest.json'), bytes);
      await writeFile(path.join(unpack, 'checksums.sha256'), label === 'checksum' ? sidecar
        : label === 'downgrade' ? components : components + sha256(bytes) + '  manifest.json\n');
      const altered = path.join(root, randomUUID() + '.sbk.tar');
      await exec('tar', ['-cf', altered, '-C', unpack, 'manifest.json', 'database.dump', 'checksums.sha256']);
      await expect(new RestoreService(options).restore({ ...input, archiveOrId: altered }), label)
        .rejects.toMatchObject({ code });
    }
    for (const marked of [false, true]) {
      const other = (marked ? 'd2' : 'd3').repeat(20);
      createRecoveryReleaseFixture(releases, other, catalog.entries, marked);
      await expect(new RestoreService({ ...options, releaseSha: other }).restore(input))
        .rejects.toMatchObject({ code: 'RESTORE_FORMAT_UNSUPPORTED' });
    }
    await writeFile(profile, definition + ' ');
    await expect(new RestoreService(options).restore(input)).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
    await writeFile(profile, definition);
    expect((await cluster.query('SELECT 1 FROM pg_database WHERE datname=$1', [engRoundtrip])).rowCount).toBe(0);
    const writeLive = vi.spyOn(engHost, 'writeHostRecord').mockImplementation(() => { throw Error('live write'); });
    const readLive = vi.spyOn(engHost, 'installedRelease').mockImplementation(() => { throw Error('live read'); });
    try {
      const rehearsal = await new RestoreService({ ...options, controlDatabaseUrl: url(clean, roles.runtime) })
        .restore({ ...input, targetDatabase: engRehearsal, mode: 'REHEARSAL' });
      await expectSealedFence(engRehearsal);
      await onDatabase(clean, roles.runtime, async client => {
        const journal = await client.query('SELECT verification_result FROM restore_runs WHERE id=$1',
          [rehearsal.restoreRunId]);
        expect(journal.rows[0].verification_result.pendingProfile).toEqual(rehearsal.evidence.pendingProfile);
        expect(rehearsal.evidence.pendingProfile?.databaseIdentity).toBe(rehearsal.evidence.targetIdentity);
      });
      const result = await new RestoreService(options).restore(input);
      expect(result.evidence).toMatchObject({ runtimeAccess: 'FENCED', pendingProfile: {
        status: 'pending', invocationId: result.restoreRunId, databaseIdentity: result.evidence.targetIdentity,
        fencedAclDigest: engProfileV2.fencedAclDigest, rolsuper: true, sourceProfile: manifest.platformProfile,
      } });
      await expectSealedFence(engRoundtrip);
      await onDatabase(engRoundtrip, undefined, async (client) => {
        await verifyPlatformAccess(client, engRoundtrip, roles, 'restore-fenced', { kind: 'v5b', guard: guardRole });
        expect(await platformDatabaseIdentity(client)).toBe(result.evidence.targetIdentity);
      });
      expect(JSON.parse(await readFile(path.join(evidenceDirectory, result.restoreRunId + '.json'), 'utf8')).evidence)
        .toEqual(result.evidence);
      expect(writeLive).not.toHaveBeenCalled();
      expect(readLive).not.toHaveBeenCalled();
    } finally {
      writeLive.mockRestore();
      readLive.mockRestore();
    }
  }, 60_000);

  it('restores exact unmarked and V12-marked BR7 releases and reseals ENG guards and slots', async () => {
    const catalog = await loadMigrationCatalog(migrations);
    expect(catalog.entries.at(-1)?.version).toBe(PLATFORM_ACCESS_V12_HEAD);
    const source = new URL(url(engArchive089, roles.runtime));
    const seeded = await onDatabase(engArchive089, undefined, seedEngOpenSubmission);
    const releases = path.join(root, 'releases');
    const unmarkedSha = 'a1'.repeat(20);
    const markedSha = 'b2'.repeat(20);
    createRecoveryReleaseFixture(releases, unmarkedSha, catalog.entries);
    createRecoveryReleaseFixture(releases, markedSha, catalog.entries, true);

    async function formatOnePackage(release: Release, releaseSha: string) {
      const file = await makePackage(source, releaseSha, release);
      const manifest = JSON.parse((await exec('tar', ['-xOf', file, 'manifest.json'])).stdout);
      expect(manifest).toMatchObject({ formatVersion: 1, application: { gitCommit: releaseSha } });
      expect(manifest).not.toHaveProperty('platformProfile');
      return file;
    }
    // Each installation produces its own archive; unlike the older compatibility
    // fixtures, both packages are bound to the exact release used to restore them.
    const unmarkedArchive = await formatOnePackage(resolveRelease({}), unmarkedSha);
    const unmarkedResult = await new RestoreService({
      ...checkpoints.get(unmarkedArchive),
      releaseSha: unmarkedSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
      productionDatabaseUrl: source.toString(), workspaceRoot: path.join(root, 'workspace'),
      evidenceDirectory: path.join(root, 'eng-restore-evidence', 'unmarked'),
    }).restore({ archiveOrId: unmarkedArchive, targetDatabase: engUnmarked, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
    expect(unmarkedResult.evidence.schemaVersion).toBe(PLATFORM_ACCESS_V12_HEAD);
    expect(unmarkedResult.evidence.platformAccess).toBeUndefined();
    await onDatabase(engUnmarked, undefined, async (client) => {
      await expect(client.query(
        'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()',
      )).resolves.toMatchObject({ rows: [{ owner: restoreRole }] });
      await expect(client.query('SELECT count(*)::int AS n FROM job_card_meeting_submissions WHERE id=$1', [seeded.submission]))
        .resolves.toMatchObject({ rows: [{ n: 1 }] });
    });
    // The legacy target still belongs to the loader. Keep the marked ownership
    // transfer isolated from this finished fixture (078–081 precedent).
    await cluster.query(`DROP DATABASE ${engUnmarked}`);

    const markedArchive = await formatOnePackage(resolveRelease({
      marker: PLATFORM_ACCESS_V12 + '\n', installedSha: markedSha, releaseSha: markedSha,
    }), markedSha);
    const markedResult = await new RestoreService({
      ...checkpoints.get(markedArchive),
      releaseSha: markedSha, targetAdminDatabaseUrl: url('postgres', restoreRole),
      platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: source.toString(),
      workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: path.join(root, 'eng-restore-evidence', 'marked'),
    }).restore({ archiveOrId: markedArchive, targetDatabase: engMarked, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true });
    expect(markedResult).toMatchObject({ outcome: 'READY_FOR_CUTOVER', evidence: {
      schemaVersion: PLATFORM_ACCESS_V12_HEAD, platformAccess: 'VERIFIED', runtimeAccess: 'FENCED',
    } });
    await expectSealedFence(engMarked);
    await onDatabase(engMarked, undefined, async (client) => {
      await verifyPlatformAccess(client, engMarked, roles, 'restore-fenced');
      await expect(client.query(`
        SELECT d.open_submission_id, d.current_proposal_activity_id
        FROM public.job_card_meeting_details d
        JOIN public.job_card_meeting_submissions s
          ON s.organization_id=d.organization_id AND s.job_card_id=d.job_card_id AND s.id=d.open_submission_id
        WHERE d.job_card_id=$1
      `, [seeded.card])).resolves.toMatchObject({ rows: [{
        open_submission_id: seeded.submission, current_proposal_activity_id: seeded.activity,
      }] });
      // The restore seal removes PUBLIC USAGE on schemas and PUBLIC EXECUTE on guard routines.
      await expect(client.query(`
        SELECT
          (SELECT count(*)::int FROM pg_namespace n CROSS JOIN LATERAL aclexplode(n.nspacl) a
            WHERE n.nspname IN ('public','servora_guard') AND a.grantee=0) AS schema_public,
          (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
            CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
            WHERE n.nspname='servora_guard' AND a.grantee=0) AS guard_function_public
      `)).resolves.toMatchObject({ rows: [{ schema_public: 0, guard_function_public: 0 }] });
    });
  }, 240_000);

  it('rejects tampered V12 restores without READY evidence', async () => {
    const catalog = await loadMigrationCatalog(migrations);
    expect(catalog.entries.at(-1)?.version).toBe(PLATFORM_ACCESS_V12_HEAD);
    const source = new URL(url(engArchive089, roles.runtime));
    await onDatabase(engArchive089, undefined, seedEngOpenSubmission);
    const archiveOrId = await makePackage(source, 'c3'.repeat(20));
    const releases = path.join(root, 'releases');
    createRecoveryReleaseFixture(releases, 'c3'.repeat(20), catalog.entries, true);

    const mutations: Array<[string, (client: Client) => Promise<void>, string]> = [
      ['extra SECURITY DEFINER routine', (client) => client.query(
        "CREATE FUNCTION servora_guard.eng_extra() RETURNS integer LANGUAGE sql SECURITY DEFINER "
        + "SET search_path = pg_catalog, pg_temp AS $fn$SELECT 1$fn$",
      ).then(() => undefined), 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH'],
      ['modified ENG routine body', (client) => client.query(
        "CREATE OR REPLACE FUNCTION servora_guard.eng_history_write() RETURNS trigger LANGUAGE plpgsql "
        + "SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $fn$BEGIN RETURN NEW; END$fn$",
      ).then(() => undefined), 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH'],
      ['dropped ENG trigger', (client) => client.query(
        'DROP TRIGGER eng_write_after ON public.job_card_meeting_submissions',
      ).then(() => undefined), 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH'],
      ['changed ENG constraint', (client) => client.query(`
        DO $fn$
        DECLARE name text;
        BEGIN
          SELECT conname INTO name FROM pg_constraint
          WHERE conrelid='public.job_card_meeting_submissions'::regclass AND contype='c'
          ORDER BY conname LIMIT 1;
          EXECUTE format('ALTER TABLE public.job_card_meeting_submissions DROP CONSTRAINT %I', name);
          EXECUTE format('ALTER TABLE public.job_card_meeting_submissions ADD CONSTRAINT %I CHECK (true)', name);
        END $fn$
      `).then(() => undefined), 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH'],
      ['inconsistent restored slot', async (client) => {
        await client.query('ALTER TABLE public.job_card_meeting_details DISABLE TRIGGER USER');
        await client.query(
          'UPDATE public.job_card_meeting_details SET current_proposal_activity_id=NULL WHERE open_submission_id IS NOT NULL',
        );
        await client.query('ALTER TABLE public.job_card_meeting_details ENABLE TRIGGER USER');
      }, 'ENG_RESTORE_INCONSISTENT'],
      ['changed ENG column type', (client) => client.query(
        'ALTER TABLE public.job_card_meeting_submissions ALTER COLUMN meeting_summary TYPE varchar(4000)',
      ).then(() => undefined), 'PLATFORM_ACCESS_OBJECT_INVENTORY_MISMATCH'],
      // ENG-2b: rows that pass every catalog and slot check but break the history semantics.
      ['submit marker that contradicts its snapshot', async (client) => {
        await client.query('ALTER TABLE public.job_card_activity_logs DISABLE TRIGGER USER');
        await client.query(`
          UPDATE public.job_card_activity_logs a
             SET metadata = jsonb_set(a.metadata, '{engHistory,resultingJobVersion}', '9')
            FROM public.job_card_meeting_submissions s
           WHERE s.submit_activity_id = a.id`);
        await client.query('ALTER TABLE public.job_card_activity_logs ENABLE TRIGGER USER');
      }, 'ENG_RESTORE_SEMANTICS:SUBMIT_EVIDENCE'],
    ];
    const targets = [
      engExtraRoutine, engModifiedBody, engDroppedTrigger, engChangedConstraint, engSlotMismatch, engChangedColumn,
      engHistorySemantics,
    ];
    for (const [index, [label, mutate, detectedBy]] of mutations.entries()) {
      const target = targets[index]!;
      const evidence = path.join(root, 'eng-restore-evidence', target);
      const validation = restorePostgres.validateRestoredDatabase;
      let checkedMutation = false;
      const injected = vi.spyOn(restorePostgres, 'validateRestoredDatabase').mockImplementation(
        async (databaseUrl, manifest, releaseCatalog, binding) => {
          const targetDatabase = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''));
          expect(targetDatabase).toBe(target);
          // The untouched restore passes every ENG check; the mutation alone is detected.
          expect(await onDatabase(targetDatabase, undefined, (client) => engDetection(client, restoreRole)),
            `${label} baseline`).toBe('NONE');
          await onDatabase(targetDatabase, undefined, mutate);
          expect(await onDatabase(targetDatabase, undefined, (client) => engDetection(client, restoreRole)),
            `${label} detection`).toBe(detectedBy);
          checkedMutation = true;
          return validation(databaseUrl, manifest, releaseCatalog, binding);
        },
      );
      try {
        await expect(new RestoreService({
          ...checkpoints.get(archiveOrId),
          releaseSha: 'c3'.repeat(20), targetAdminDatabaseUrl: url('postgres', restoreRole),
          platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: source.toString(),
          workspaceRoot: path.join(root, 'workspace'), evidenceDirectory: evidence,
        }).restore({ archiveOrId, targetDatabase: target, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true }))
          .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
        expect(checkedMutation, label).toBe(true);
        const files = await readdir(evidence).catch(() => [] as string[]);
        expect(files.filter((name) => name.endsWith('.json')), `${label} must not produce READY evidence`).toEqual([]);
      } finally { injected.mockRestore(); }
    }

    await cluster.query(`ALTER ROLE ${restoreRole} SUPERUSER`);
    try {
      await expect(new RestoreService({
        ...checkpoints.get(archiveOrId),
        releaseSha: 'c3'.repeat(20), targetAdminDatabaseUrl: url('postgres', restoreRole),
        platformAccessAdminDatabaseUrl: adminUrl, productionDatabaseUrl: source.toString(),
        workspaceRoot: path.join(root, 'workspace'),
        evidenceDirectory: path.join(root, 'eng-restore-evidence', engSuperuserLoader),
      }).restore({ archiveOrId, targetDatabase: engSuperuserLoader, mode: 'DISASTER_RECOVERY', acknowledgeDestructiveRestore: true }))
        .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
    } finally { await cluster.query(`ALTER ROLE ${restoreRole} NOSUPERUSER`); }
  }, 300_000);
});
