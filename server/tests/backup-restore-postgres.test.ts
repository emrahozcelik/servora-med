import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { runMigrations } from '../src/db/migrate-runner.js';
import { PostgresMigrationStore } from '../src/db/index.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI === 'true' && !databaseUrl) {
  throw new Error('CI PostgreSQL acceptance requires TEST_DATABASE_URL; refusing to skip database tests.');
}
const backupScript = fileURLToPath(
  new URL('../../ops/scripts/backup-postgres.sh', import.meta.url),
);
const restoreScript = fileURLToPath(
  new URL('../../ops/scripts/restore-rehearsal.sh', import.meta.url),
);
const migrationsDirectory = fileURLToPath(
  new URL('../src/db/migrations', import.meta.url),
);

describe.skipIf(!databaseUrl)('PostgreSQL backup and restore acceptance', () => {
  it('backs up a clean empty database before migrations', async () => {
    chmodSync(backupScript, 0o755);

    const work = mkdtempSync(path.join(tmpdir(), 'servora-empty-backup-'));
    const backupDir = path.join(work, 'backups');
    const opsLog = path.join(work, 'ops.log');
    const sourceDb = `servora_bak_empty_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = new Pool({ connectionString: databaseUrl });

    try {
      await admin.query(`CREATE DATABASE ${sourceDb}`);
      const parsed = new URL(databaseUrl!);
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        BACKUP_DIR: backupDir,
        OPS_LOG: opsLog,
        PGHOST: process.env.PGHOST || parsed.hostname || '127.0.0.1',
        PGPORT: parsed.port || '5432',
        PGUSER: parsed.username ? decodeURIComponent(parsed.username) : (process.env.USER ?? 'postgres'),
        PGDATABASE: sourceDb,
      };
      if (parsed.password) {
        const pgpass = path.join(work, 'pgpass');
        writeFileSync(
          pgpass,
          `${env.PGHOST}:${env.PGPORT}:*:${env.PGUSER}:${decodeURIComponent(parsed.password)}\n`,
          { mode: 0o600 },
        );
        env.PGPASSFILE = pgpass;
      }

      const sourcePool = new Pool({
        connectionString: (() => {
          const url = new URL(databaseUrl!);
          url.pathname = `/${sourceDb}`;
          return url.toString();
        })(),
      });
      try {
        const version = await sourcePool.query<{ server_version_num: string }>('SHOW server_version_num');
        expect(version.rows[0]?.server_version_num).toMatch(/^17/);
        const tables = await sourcePool.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM pg_catalog.pg_tables WHERE schemaname = 'public'",
        );
        expect(tables.rows[0]?.count).toBe('0');
        const migrationTable = await sourcePool.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM pg_catalog.pg_tables WHERE schemaname = 'public' AND tablename = 'schema_migrations'",
        );
        expect(migrationTable.rows[0]?.count).toBe('0');
      } finally {
        await sourcePool.end();
      }

      execFileSync('bash', [backupScript], { env, stdio: 'pipe' });

      const dumps = readdirSync(backupDir).filter((name) => name.endsWith('.dump'));
      expect(dumps).toHaveLength(1);
      const dumpPath = path.join(backupDir, dumps[0]!);
      expect(existsSync(`${dumpPath}.sha256`)).toBe(true);
      execFileSync(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--list', dumpPath], {
        env,
        stdio: 'pipe',
      });
      expect(readFileSync(opsLog, 'utf8')).toMatch(/result=success/);
    } finally {
      await admin.query(`DROP DATABASE IF EXISTS ${sourceDb}`);
      await admin.end();
    }
  }, 120_000);

  it('backs up, checksums, restores, and verifies fixture data', async () => {
    chmodSync(backupScript, 0o755);
    chmodSync(restoreScript, 0o755);

    const work = mkdtempSync(path.join(tmpdir(), 'servora-backup-'));
    const backupDir = path.join(work, 'backups');
    const opsLog = path.join(work, 'ops.log');
    const sourceDb = `servora_bak_src_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const targetDb = `servora_bak_dst_${randomUUID().replaceAll('-', '').slice(0, 12)}`;

    const admin = new Pool({ connectionString: databaseUrl });
    try {
      await admin.query(`CREATE DATABASE ${sourceDb}`);
      const sourceUrl = (() => {
        const url = new URL(databaseUrl!);
        url.pathname = `/${sourceDb}`;
        return url.toString();
      })();
      const sourcePool = new Pool({ connectionString: sourceUrl });
      try {
        await runMigrations({
          migrationsDirectory,
          store: new PostgresMigrationStore(sourcePool),
        });
        const org = (await sourcePool.query<{ id: string }>(
          `INSERT INTO organizations (name, timezone)
           VALUES ('Backup Fixture Org', 'Europe/Istanbul') RETURNING id`,
        )).rows[0]!;
        const fixtureUser = (await sourcePool.query<{ id: string }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, 'Backup Admin', $2, 'hash', 'ADMIN') RETURNING id`,
          [org.id, `${randomUUID()}@test.local`],
        )).rows[0]!;

        const avatarBytes = Buffer.from('backup-restore-avatar-fixture-bytes');
        const avatarSha256 = createHash('sha256').update(avatarBytes).digest('hex');
        await sourcePool.query(
          `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
           VALUES ($1, $2, 'image/webp', $3, $4, $5)`,
          [org.id, fixtureUser.id, avatarBytes, avatarBytes.length, avatarSha256],
        );

        // SALE-003.1A (078): the dump/restore must carry the four
        // delivery_evidence columns. Direct SQL is deliberate: the verification
        // job, not a live command, writes these values. The fixture stays valid
        // slice-A data: 071's unconditional one-delivery-per-sale index is still
        // in force, so there is one linked delivery per sale and no predecessor.
        // Multi-attempt chains and invalid-chain detection belong to slice C and
        // the verification-job test respectively.
        const customer = (await sourcePool.query<{ id: string }>(
          `INSERT INTO customers (organization_id, name, customer_type, status)
           VALUES ($1, 'Backup Klinik', 'clinic', 'active') RETURNING id`,
          [org.id],
        )).rows[0]!;
        const saleId = (await sourcePool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by, customer_id)
           VALUES ($1, 'SALE', 'NEW', 'Backup sale', $2, $2, $3) RETURNING id`,
          [org.id, fixtureUser.id, customer.id],
        )).rows[0]!.id;
        const evidenceDeliveryId = (await sourcePool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id, delivery_predecessor_id, started_at,
              delivery_evidence, delivery_evidence_source,
              delivery_evidence_occurred_at, delivery_evidence_recorded_at)
           VALUES ($1, 'PRODUCT_DELIVERY', 'IN_PROGRESS', 'Backup delivery',
                   $2, $2, $3, NULL, '2026-01-05T07:00:00.000Z',
                   'DECLARED', 'LEGACY_DERIVED',
                   '2026-01-05T08:00:00.000Z', '2026-01-06T08:00:00.000Z')
           RETURNING id`,
          [org.id, fixtureUser.id, saleId],
        )).rows[0]!.id;

        const env = {
          ...process.env,
          BACKUP_DIR: backupDir,
          OPS_LOG: opsLog,
          PGHOST: '127.0.0.1',
          PGPORT: '5432',
          PGUSER: process.env.USER ?? 'postgres',
          PGDATABASE: sourceDb,
        };

        // Prefer peer auth when possible: rewrite env from DATABASE_URL if needed
        const parsed = new URL(databaseUrl!);
        if (parsed.hostname && !process.env.PGHOST) env.PGHOST = parsed.hostname;
        if (parsed.port) env.PGPORT = parsed.port;
        if (parsed.username) env.PGUSER = decodeURIComponent(parsed.username);
        if (parsed.password) {
          const pgpass = path.join(work, 'pgpass');
          writeFileSync(
            pgpass,
            `${env.PGHOST}:${env.PGPORT}:*:${env.PGUSER}:${decodeURIComponent(parsed.password)}\n`,
            { mode: 0o600 },
          );
          env.PGPASSFILE = pgpass;
        }

        execFileSync('bash', [backupScript], { env, stdio: 'pipe' });

        const dumps = readdirSync(backupDir).filter((name) => name.endsWith('.dump'));
        expect(dumps).toHaveLength(1);
        const dumpPath = path.join(backupDir, dumps[0]!);
        const checksumPath = `${dumpPath}.sha256`;
        expect(existsSync(checksumPath)).toBe(true);
        const checksumBody = readFileSync(checksumPath, 'utf8').trim();
        expect(checksumBody).toMatch(/^[a-f0-9]{64} {2}servora-med-.*\.dump$/);
        expect(checksumBody).not.toContain(backupDir);

        execFileSync(
          'bash',
          [restoreScript, dumpPath, '--i-accept-destructive-restore', '--keep'],
          {
            env: {
              ...env,
              TARGET_PGDATABASE: targetDb,
              TARGET_PGUSER: env.PGUSER,
              TARGET_PGHOST: env.PGHOST,
              TARGET_PGPORT: env.PGPORT,
              PRODUCTION_PGDATABASE: 'servora_med',
              OPS_LOG: path.join(work, 'restore-ops.log'),
            },
            stdio: 'pipe',
          },
        );

        const targetUrl = (() => {
          const url = new URL(databaseUrl!);
          url.pathname = `/${targetDb}`;
          return url.toString();
        })();
        const targetPool = new Pool({ connectionString: targetUrl });
        try {
          const versions = await targetPool.query<{ version: string }>(
            'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
          );
          expect(versions.rows[0]?.version).toBe('086_outcome_followup_withdrawal');
          const users = await targetPool.query<{ count: string }>(
            'SELECT COUNT(*)::text AS count FROM users',
          );
          expect(Number(users.rows[0]?.count)).toBeGreaterThanOrEqual(1);
          const orgs = await targetPool.query<{ count: string }>(
            `SELECT COUNT(*)::text AS count FROM organizations WHERE name='Backup Fixture Org'`,
          );
          expect(Number(orgs.rows[0]?.count)).toBe(1);
          // SALE-003.1A (078): the restored row keeps the exact marker values
          // the dump carried, and a slice-A row still has no predecessor.
          const evidence = (await targetPool.query<{
            delivery_predecessor_id: string | null;
            delivery_evidence: string | null;
            delivery_evidence_source: string | null;
            delivery_evidence_occurred_at: Date | null;
            delivery_evidence_recorded_at: Date | null;
          }>(
            `SELECT delivery_predecessor_id, delivery_evidence, delivery_evidence_source,
                    delivery_evidence_occurred_at, delivery_evidence_recorded_at
               FROM job_cards WHERE id = $1`,
            [evidenceDeliveryId],
          )).rows[0]!;
          expect(evidence).toEqual({
            delivery_predecessor_id: null,
            delivery_evidence: 'DECLARED',
            delivery_evidence_source: 'LEGACY_DERIVED',
            delivery_evidence_occurred_at: new Date('2026-01-05T08:00:00.000Z'),
            delivery_evidence_recorded_at: new Date('2026-01-06T08:00:00.000Z'),
          });

          const restoredAvatar = (await targetPool.query<{
            sha256: string;
            byte_size: number;
            content_type: string;
            image: Buffer;
          }>(
            `SELECT sha256, byte_size, content_type, image
               FROM user_avatars
              WHERE organization_id = $1 AND user_id = $2`,
            [org.id, fixtureUser.id],
          )).rows[0]!;
          expect(restoredAvatar.sha256).toBe(avatarSha256);
          expect(restoredAvatar.byte_size).toBe(avatarBytes.length);
          expect(restoredAvatar.content_type).toBe('image/webp');
          expect(Buffer.compare(restoredAvatar.image, avatarBytes)).toBe(0);
        } finally {
          await targetPool.end();
        }

        const ops = readFileSync(opsLog, 'utf8');
        expect(ops).toMatch(/result=success/);
        expect(ops).not.toMatch(/password|postgresql:\/\/[^:]+:[^@]+@/i);
      } finally {
        await sourcePool.end();
        await admin.query(`DROP DATABASE IF EXISTS ${sourceDb}`);
        await admin.query(`DROP DATABASE IF EXISTS ${targetDb}`);
      }
    } finally {
      await admin.end();
    }
  }, 120_000);

  it('fails closed when offsite hook fails and does not claim success without dump', async () => {
    chmodSync(backupScript, 0o755);
    const work = mkdtempSync(path.join(tmpdir(), 'servora-offsite-'));
    const backupDir = path.join(work, 'backups');
    const opsLog = path.join(work, 'ops.log');
    const hook = path.join(work, 'fail-hook.sh');
    writeFileSync(hook, '#!/usr/bin/env bash\nexit 9\n', { mode: 0o755 });

    const sourceDb = `servora_bak_fail_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = new Pool({ connectionString: databaseUrl });
    try {
      await admin.query(`CREATE DATABASE ${sourceDb}`);
      const sourceUrl = (() => {
        const url = new URL(databaseUrl!);
        url.pathname = `/${sourceDb}`;
        return url.toString();
      })();
      const sourcePool = new Pool({ connectionString: sourceUrl });
      try {
        await runMigrations({
          migrationsDirectory,
          store: new PostgresMigrationStore(sourcePool),
        });
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          BACKUP_DIR: backupDir,
          OPS_LOG: opsLog,
          PGDATABASE: sourceDb,
          OFFSITE_COPY_HOOK: hook,
        };
        const parsed = new URL(databaseUrl!);
        env.PGHOST = process.env.PGHOST || parsed.hostname || '127.0.0.1';
        env.PGPORT = parsed.port || '5432';
        env.PGUSER = parsed.username
          ? decodeURIComponent(parsed.username)
          : (process.env.USER ?? 'postgres');
        if (parsed.password) {
          const pgpass = path.join(work, 'pgpass');
          writeFileSync(
            pgpass,
            `${env.PGHOST}:${env.PGPORT}:*:${env.PGUSER}:${decodeURIComponent(parsed.password)}\n`,
            { mode: 0o600 },
          );
          env.PGPASSFILE = pgpass;
        }

        try {
          execFileSync('bash', [backupScript], { env, stdio: 'pipe' });
          expect.unreachable('offsite hook failure must fail backup');
        } catch (error) {
          const err = error as { status?: number };
          expect(err.status).toBeGreaterThan(0);
        }
        const ops = existsSync(opsLog) ? readFileSync(opsLog, 'utf8') : '';
        expect(ops).toMatch(/result=failure/);
      } finally {
        await sourcePool.end();
        await admin.query(`DROP DATABASE IF EXISTS ${sourceDb}`);
      }
    } finally {
      await admin.end();
    }
  }, 120_000);
});
