import { assertCoreBridgeReady } from '../src/modules/installation-modules/core-bridge.js';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { RestoreService } from '../src/modules/backup/restore/service.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { resealRestoredGuards } from '../src/db/outcome-access.js';
import { legacyModuleValues, takeOverInstallationModules } from '../src/modules/installation-modules/takeover.js';
import { readOutcomeAdmission } from '../src/modules/job-cards/outcome-admission.js';
import { PostgresOperatorRepository } from '../src/modules/operator/repository.js';
import { restoreLogin } from './support/outcome-restore.js';
import { createRecoveryReleaseFixture } from './helpers/recovery-release-fixture.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

async function moduleSnapshot(pool: Pool) {
  return {
    state: (await pool.query('SELECT * FROM installation_module_state ORDER BY module_key')).rows,
    history: (await pool.query('SELECT * FROM operator_audit_events WHERE module_key IS NOT NULL ORDER BY id')).rows,
  };
}

async function enableCoreAdmission(pool: Pool) {
  await takeOverInstallationModules(pool, legacyModuleValues(undefined));
  const operator = new PostgresOperatorRepository(pool, true);
  const now = new Date();
  const passwordHash = 'synthetic-hash';
  const grant = await operator.grantOperator({ email: 'operator@br7.invalid', name: 'Operator', passwordHash, now });
  if (grant.kind !== 'CREATED') throw new Error('Expected a fresh operator');
  const { operatorId } = grant;
  const sessionTokenHash = createHash('sha256').update(randomUUID()).digest('hex');
  await operator.createLoginSession({
    operatorId, expectedPasswordHash: passwordHash, tokenHash: sessionTokenHash, now,
    expiresAt: new Date(now.getTime() + 3_600_000),
  });
  for (const key of ['PAST_MEETING_RECOVERY', 'JOB_OUTCOME_REVIEW'] as const) {
    expect(await operator.updateModuleEnabled({
      operatorId, sessionTokenHash, key, enabled: true, expectedVersion: 1, now: new Date(),
    })).toMatchObject({ kind: 'OK', changed: true, row: { version: 2, source: 'OPERATOR' } });
  }
  const snapshot = await moduleSnapshot(pool);
  expect(snapshot.history.filter(row => row.event_type === 'MODULE_STATE_CHANGED')).toHaveLength(2);
  return { operatorId, sessionTokenHash, snapshot };
}

describe.skipIf(!databaseUrl || process.env.BR7_DB_ACCEPTANCE !== '1')('BR7 DR PostgreSQL acceptance', () => {
  it('restores a real custom dump into a new target without the source metadata database', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'br7-dr-'));
    const admin = new Pool({ connectionString: databaseUrl! });
    const loader = restoreLogin(databaseUrl!);
    let createdLoader = false;
    const sourceDb = `br7_src_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const targetDb = `br7_dst_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    let source: Pool | undefined;
    try {
      const catalog = await loadMigrationCatalog(migrationsDirectory);
      const releaseSha = 'a'.repeat(40);
      const releasesRoot = path.join(root, 'releases');
      createRecoveryReleaseFixture(releasesRoot, releaseSha, catalog.entries);
      vi.stubEnv('RECOVERY_RELEASES_ROOT', releasesRoot);
      await admin.query(`CREATE DATABASE ${sourceDb}`);
      const sourceUrl = new URL(databaseUrl!);
      sourceUrl.pathname = `/${sourceDb}`;
      source = new Pool({ connectionString: sourceUrl.toString() });
      const serverVersion = (await source.query<{ version: string }>("SELECT current_setting('server_version') AS version")).rows[0]!.version;
      await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(source) });
      // Exercise the negative path only on this disposable database, never the runner's database.
      const privileged = (await source.query('SELECT rolsuper FROM pg_roles WHERE rolname=current_user')).rows[0].rolsuper;
      if (privileged) {
        const client = await source.connect();
        try {
          await client.query('BEGIN READ ONLY');
          await expect(resealRestoredGuards(client)).rejects.toThrow('OUTCOME_RESTORE_OWNER_INVALID');
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
      }
      const org = (await source.query<{ id: string }>(
        `INSERT INTO organizations (name, timezone) VALUES ('BR7 Synthetic Org', 'Europe/Istanbul') RETURNING id`,
      )).rows[0]!;
      await source.query(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'BR7 Synthetic Admin', $2, 'synthetic-hash', 'ADMIN')`,
        [org.id, `${randomUUID()}@br7.invalid`],
      );
      const before = await enableCoreAdmission(source);
      const dumpPath = path.join(root, 'database.dump');
      const env: NodeJS.ProcessEnv = { ...process.env };
      const parsed = new URL(databaseUrl!);
      env.PGHOST = parsed.hostname;
      env.PGPORT = parsed.port || '5432';
      env.PGUSER = decodeURIComponent(parsed.username);
      env.PGDATABASE = sourceDb;
      if (parsed.password) env.PGPASSWORD = decodeURIComponent(parsed.password);
      execFileSync(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--no-owner', '--no-acl', '--file', dumpPath], { env });
      const dump = await readFile(dumpPath);
      const digest = createHash('sha256').update(dump).digest('hex');
      const listing = execFileSync(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['-l', dumpPath], { encoding: 'utf8' });
      const dumpVersion = /Dump Version:\s*(\S+)/.exec(listing)?.[1] ?? '1.15';
      const dumpToolVersion = /Dumped by pg_dump version:\s*(.+)/.exec(listing)?.[1]?.trim() ?? '16.13';
      const backupId = randomUUID();
      const manifest = {
        format: 'servora-backup', formatVersion: 1, backupId,
        createdAt: new Date().toISOString(),
        application: { applicationVersion: 'br7-test', gitCommit: null },
        backupScope: 'DATABASE', origin: 'MANUAL', retentionClass: 'MANUAL',
        database: { engine: 'postgresql', serverVersion, dumpVersion, dumpToolVersion, schemaVersion: catalog.head!.version },
        contents: { database: { file: 'database.dump', bytes: dump.byteLength, sha256: digest }, files: null },
        checksums: { file: 'checksums.sha256' },
      };
      await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
      await writeFile(path.join(root, 'checksums.sha256'), `${digest}  database.dump\n`);
      const packagePath = path.join(root, 'package.sbk.tar');
      execFileSync('tar', ['-cf', packagePath, '-C', root, 'manifest.json', 'database.dump', 'checksums.sha256']);
      await source.end();
      source = undefined;
      await admin.query(`DROP DATABASE ${sourceDb}`);

      // A privileged fixture runner can prepare the source. V6 refuses to
      // validate a target owned by a superuser, even for a legacy archive.
      if (privileged) {
        await loader.create(admin);
        createdLoader = true;
      }
      const targetConnection = createdLoader ? loader.url : databaseUrl!;
      const result = await new RestoreService({
        releaseSha,
        targetAdminDatabaseUrl: targetConnection,
        productionDatabaseUrl: sourceUrl.toString(),
        workspaceRoot: path.join(root, 'workspace'),
      }).restore({
        archiveOrId: packagePath,
        mode: 'DISASTER_RECOVERY',
        targetDatabase: targetDb,
        acknowledgeDestructiveRestore: true,
      });
      expect(result.outcome).toBe('READY_FOR_CUTOVER');
      const targetUrl = new URL(targetConnection);
      targetUrl.pathname = `/${targetDb}`;
      const target = new Pool({ connectionString: targetUrl.toString() });
      try {
        const owner = await target.query(`SELECT r.rolsuper, r.rolreplication, r.rolbypassrls
          FROM pg_database d JOIN pg_roles r ON d.datdba=r.oid
          WHERE d.datname=current_database() AND r.rolname=current_user`);
        expect(owner.rows).toEqual([{rolsuper:false, rolreplication:false, rolbypassrls:false}]);
        await expect(target.query(`SELECT name FROM organizations WHERE name = 'BR7 Synthetic Org'`)).resolves.toMatchObject({ rows: [{ name: 'BR7 Synthetic Org' }] });
        await expect(target.query('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1'))
          .resolves.toMatchObject({ rows: [{ version: manifest.database.schemaVersion }] });
        await expect(target.query(`SELECT status FROM restore_runs WHERE id = $1`, [result.restoreRunId])).resolves.toMatchObject({ rows: [{ status: 'READY_FOR_CUTOVER' }] });

        // BR7 resets operator access. The first API startup must still honor
        // both recorded decisions even though the legacy defaults are off.
        expect(await moduleSnapshot(target)).toEqual(before.snapshot);
        await assertCoreBridgeReady(target, true);
        await takeOverInstallationModules(target, legacyModuleValues(undefined)); // pre-cutover fallback
        await assertCoreBridgeReady(target, true);
        expect(await moduleSnapshot(target)).toEqual(before.snapshot);
        const client = await target.connect();
        try {
          expect(await readOutcomeAdmission(client, false)).toEqual({ enabled: true, version: 2 });
        } finally {
          client.release();
        }
        const operator = new PostgresOperatorRepository(target, true);
        expect(await operator.findSession(before.sessionTokenHash)).toMatchObject({
          revokedAt: expect.any(Date), account: { id: before.operatorId, isActive: false },
        });
        expect((await target.query(`SELECT new_value FROM operator_audit_events
          WHERE event_type = 'OPERATOR_ACCESS_RESET_BY_RESTORE' AND target_operator_id = $1`,
        [before.operatorId])).rows).toEqual([{ new_value: { revokedSessions: 1 } }]);
      } finally {
        await target.end();
      }
    } finally {
      vi.unstubAllEnvs();
      await source?.end();
      await admin.query(`DROP DATABASE IF EXISTS ${targetDb}`).catch(() => undefined);
      await admin.query(`DROP DATABASE IF EXISTS ${sourceDb}`).catch(() => undefined);
      try {
        if (createdLoader) await loader.end(admin);
      } finally {
        await admin.end();
      }
      await rm(root, { recursive: true, force: true });
    }
  }, 180_000);
});
