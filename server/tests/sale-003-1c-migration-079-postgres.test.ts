import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';

/**
 * SALE-003.1C §2.2 (M2) migration 079 acceptance.
 *
 * Contract sources:
 * - DECISIONS.md: "SALE-003 — Late delivery and delivery attempts for an approved sale"
 * - docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §2.2
 * - docs/backlog/2026-12-02-flow-c-sale-003/FLOW-C-SALE-003-arastirma.md §6 (ex.11)
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const distSchemaCheck = fileURLToPath(new URL('../dist/db/schema-check.js', import.meta.url));
const MIGRATION_078 = '078_sale_delivery_attempt_foundation';
const MIGRATION_079 = '079_sale_delivery_attempts_writer';
const MIGRATION_080 = '080_demo_data_retirement';
const MIGRATION_081 = '081_user_avatars';
const MIGRATION_082 = '082_past_meeting_recovery';
const MIGRATION_083 = '083_outcome_review';
const MIGRATION_084 = '084_outcome_review_continuity';
const MIGRATION_085 = '085_outcome_withdrawal_review';
const MIGRATION_086 = '086_outcome_followup_withdrawal';
const MIGRATION_087 = '087_eng_meeting_history';
const MIGRATION_088 = '088_eng_declaration_guard';
const MIGRATION_089 = '089_callback_source_evidence';
const MIGRATION_090 = '090_eng_visit_ledger';

async function withSchema(
  run: (pool: Pool, schema: string) => Promise<void>,
): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `sale003c_m079_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool, schema);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

async function migrationsUpTo(number: number): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'sale003c-m078-'));
  const filenames = (await readdir(migrationsDirectory))
    .filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= number);
  for (const filename of filenames) {
    await copyFile(path.join(migrationsDirectory, filename), path.join(directory, filename));
  }
  return directory;
}

function runDistSchemaCheck(databaseUrlForSchema: string, healthVersion: string) {
  const { HEALTH_SCHEMA_VERSION: _ignored, ...rest } = process.env;
  void _ignored;
  const env: NodeJS.ProcessEnv = {
    ...rest,
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrlForSchema,
    HEALTH_SCHEMA_VERSION: healthVersion,
  };
  try {
    const stdout = execFileSync(process.execPath, [distSchemaCheck], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
    });
    return { exitCode: 0, output: stdout };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string; message?: string };
    return {
      exitCode: failure.status ?? 1,
      output: `${failure.stdout ?? ''}${failure.stderr ?? String(failure.message ?? '')}`,
    };
  }
}

describe.skipIf(!databaseUrl)('SALE-003.1C migration 079', () => {
  it('(ex.11) upgrades 078 with a linked delivery to 079, replaces the 071 index, passes schema-check, and enforces one open/completed delivery per sale', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.count).toBeGreaterThanOrEqual(79);
    expect(catalog.head?.version).toBe(MIGRATION_090);

    const prevDir = await migrationsUpTo(78);
    try {
      await withSchema(async (pool, schema) => {
        const store = new PostgresMigrationStore(pool);
        const baseline = await runMigrations({ migrationsDirectory: prevDir, store });
        expect(baseline.appliedVersions).toHaveLength(78);
        expect(baseline.appliedVersions.at(-1)).toBe(MIGRATION_078);

        // Seed 078 data: org, user, customer, COMPLETED sale, one linked NEW delivery
        const orgId = (await pool.query<{ id: string }>(
          `INSERT INTO organizations (name, timezone) VALUES ('Diş Deposu M079', 'Europe/Istanbul') RETURNING id`,
        )).rows[0]!.id;
        const userId = (await pool.query<{ id: string }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, 'M079 Personel', $2, 'test-hash', 'STAFF') RETURNING id`,
          [orgId, `${randomUUID()}@test.local`],
        )).rows[0]!.id;
        const customerId = (await pool.query<{ id: string }>(
          `INSERT INTO customers (organization_id, name, customer_type, status)
           VALUES ($1, 'M079 Diş Kliniği', 'clinic', 'active') RETURNING id`,
          [orgId],
        )).rows[0]!.id;
        const saleId = (await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by, customer_id,
              staff_completed_at, staff_completed_by, manager_approved_at, manager_approved_by)
           VALUES ($1, 'SALE', 'COMPLETED', 'M079 Satış', $2, $2, $3, NOW(), $2, NOW(), $2) RETURNING id`,
          [orgId, userId, customerId],
        )).rows[0]!.id;
        const firstDeliveryId = (await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              customer_id, delivery_source_sale_id, delivery_predecessor_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'M079 İlk Teslim', $2, $2, $3, $4, NULL)
           RETURNING id`,
          [orgId, userId, customerId, saleId],
        )).rows[0]!.id;

        // Upgrade 078 -> 079
        const upgraded = await runMigrations({ migrationsDirectory, store });
        expect(upgraded.appliedVersions).toEqual([MIGRATION_079, MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090]);

        // Idempotent re-run
        expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: [] });

        // 071 index gone, 079 partial unique index present with WHERE clause
        const indexes = await pool.query<{ indexname: string; indexdef: string }>(
          `SELECT indexname, indexdef FROM pg_indexes
            WHERE schemaname = current_schema()
              AND indexname IN (
                'job_cards_one_delivery_per_sale_idx',
                'job_cards_one_open_or_completed_delivery_per_sale_idx'
              )
            ORDER BY indexname`,
        );
        expect(indexes.rows.map((r) => r.indexname)).toEqual([
          'job_cards_one_open_or_completed_delivery_per_sale_idx',
        ]);
        const newIdx = indexes.rows[0]!.indexdef;
        expect(newIdx).toMatch(/CREATE UNIQUE INDEX/i);
        expect(newIdx).toContain('delivery_source_sale_id IS NOT NULL');
        expect(newIdx).toContain('CANCELLED');
        expect(newIdx).toContain('INVALIDATED');

        // HEALTH_SCHEMA_VERSION / schema-check accepts 079 and rejects 078
        if (existsSync(distSchemaCheck)) {
          const url = new URL(databaseUrl as string);
          url.searchParams.set('options', `-c search_path=${schema},public`);
          const ok = runDistSchemaCheck(url.toString(), MIGRATION_090);
          expect(ok.exitCode).toBe(0);
          expect(ok.output).toMatch(/COMPATIBLE/);

          const stale = runDistSchemaCheck(url.toString(), MIGRATION_078);
          expect(stale.exitCode).not.toBe(0);
          expect(stale.output).toMatch(/HEALTH_SCHEMA_VERSION mismatch/);
        }

        // Second NEW delivery for the same sale is rejected by the new partial unique index
        await expect(pool.query(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              customer_id, delivery_source_sale_id, delivery_predecessor_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'M079 İkinci Canlı Teslim', $2, $2, $3, $4, $5)`,
          [orgId, userId, customerId, saleId, firstDeliveryId],
        )).rejects.toMatchObject({
          code: '23505',
          constraint: 'job_cards_one_open_or_completed_delivery_per_sale_idx',
        });

        // After cancelling the first delivery, inserting a second NEW delivery with predecessor link succeeds
        await pool.query(
          `UPDATE job_cards SET status = 'CANCELLED', cancel_reason = 'İptal', cancelled_at = NOW(), cancelled_by = $2
            WHERE id = $1`,
          [firstDeliveryId, userId],
        );
        const second = await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              customer_id, delivery_source_sale_id, delivery_predecessor_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'M079 İkinci Teslim', $2, $2, $3, $4, $5)
           RETURNING id`,
          [orgId, userId, customerId, saleId, firstDeliveryId],
        );
        expect(second.rows).toHaveLength(1);
      });
    } finally {
      await rm(prevDir, { recursive: true, force: true });
    }
  });
});
