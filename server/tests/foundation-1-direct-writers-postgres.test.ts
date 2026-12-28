import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { PostgresSetupRepository, seedDevelopment } from '../src/modules/auth/setup.js';
import { assertDemoDestructiveTestDatabaseSafe } from './support/demo-destructive-guard.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (databaseUrl) assertDemoDestructiveTestDatabaseSafe(databaseUrl);
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

async function createSchemaPool(): Promise<{ pool: Pool; cleanup: () => Promise<void> }> {
  const admin = new Pool({ connectionString: databaseUrl, max: 1 });
  const schema = `f1w_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: databaseUrl, max: 4, options: `-c search_path=${schema},public` });
  await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
  const cleanup = async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  };
  return { pool, cleanup };
}

describe.skipIf(!databaseUrl)('FOUNDATION-1 direct writers', () => {
  it('auth/setup seedDevelopment-created JobCards carry revision #1 + assignment history', async () => {
    const fixture = await createSchemaPool();
    try {
      await seedDevelopment(new PostgresSetupRepository(fixture.pool), {
        organizationName: `F1 Setup ${randomUUID()}`,
        password: 'Development-1!',
      }, 'test');
      const jobs = await fixture.pool.query<{ id: string }>(
        `SELECT id FROM job_cards`,
      );
      expect(jobs.rows.length).toBeGreaterThan(0);
      for (const job of jobs.rows) {
        const revs = await fixture.pool.query<{ revision_no: number; source: string }>(
          `SELECT revision_no, source FROM job_card_schedule_revisions WHERE job_card_id = $1`,
          [job.id],
        );
        expect(revs.rows).toEqual([{ revision_no: 1, source: 'CREATE' }]);
        const assigns = await fixture.pool.query<{ from_user_id: string | null; to_user_id: string; source: string }>(
          `SELECT from_user_id, to_user_id, source FROM job_card_assignment_history WHERE job_card_id = $1`,
          [job.id],
        );
        expect(assigns.rows).toHaveLength(1);
        expect(assigns.rows[0]!).toMatchObject({ from_user_id: null, source: 'CREATE' });
      }
    } finally {
      await fixture.cleanup();
    }
  });

  it('auth/setup seedDevelopment-created delivery carries a canonical complete interval matching revision #1', async () => {
    const fixture = await createSchemaPool();
    try {
      await seedDevelopment(new PostgresSetupRepository(fixture.pool), {
        organizationName: `F1 Setup Interval ${randomUUID()}`,
        password: 'Development-1!',
      }, 'test');
      const job = await fixture.pool.query<{
        id: string; type: string; scheduled_at: Date | null; scheduled_ends_at: Date | null;
      }>(
        `SELECT id, type, scheduled_at, scheduled_ends_at FROM job_cards WHERE type = 'PRODUCT_DELIVERY'`,
      );
      expect(job.rows).toHaveLength(1);
      expect(job.rows[0]!.scheduled_at).not.toBeNull();
      expect(job.rows[0]!.scheduled_ends_at).not.toBeNull();
      const elapsedMinutes = (job.rows[0]!.scheduled_ends_at!.getTime()
        - job.rows[0]!.scheduled_at!.getTime()) / 60_000;
      expect(elapsedMinutes).toBe(30);
      expect(job.rows[0]!.scheduled_at!.getTime()).toBeGreaterThan(Date.now());
      const revision = await fixture.pool.query<{
        scheduled_at: Date | null; scheduled_ends_at: Date | null;
      }>(
        `SELECT scheduled_at, scheduled_ends_at FROM job_card_schedule_revisions WHERE job_card_id = $1`,
        [job.rows[0]!.id],
      );
      expect(revision.rows[0]!.scheduled_at?.toISOString()).toEqual(job.rows[0]!.scheduled_at!.toISOString());
      expect(revision.rows[0]!.scheduled_ends_at?.toISOString()).toEqual(job.rows[0]!.scheduled_ends_at!.toISOString());
    } finally {
      await fixture.cleanup();
    }
  });
});
