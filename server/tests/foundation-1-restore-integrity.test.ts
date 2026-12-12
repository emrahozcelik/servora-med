import { bindFixture, restoreLogin } from './support/outcome-restore.js';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import type { RestoreManifestV1 } from '../src/modules/backup/restore/manifest.js';
import { validateRestoredDatabase } from '../src/modules/backup/restore/postgres.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const restoreSourceUrl = new URL('../src/modules/backup/restore/postgres.ts', import.meta.url);

describe('FOUNDATION-1 restore integrity contract', () => {
  it('CORE_RELATIONS includes both foundation history tables', async () => {
    const sql = await readFile(fileURLToPath(restoreSourceUrl), 'utf8');
    const block = sql.slice(sql.indexOf("const CORE_RELATIONS = ["), sql.indexOf('] as const;'));
    expect(block).toContain("'job_card_schedule_revisions'");
    expect(block).toContain("'job_card_assignment_history'");
  });

  it.skipIf(!databaseUrl)('passes with both foundation relations and fails closed when either is missing', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl, max: 1 });
    const schema = `f1rs_${randomUUID().replaceAll('-', '')}`;
    const loader=restoreLogin(databaseUrl!);
    await loader.create(adminPool);
    await adminPool.query(`CREATE DATABASE ${schema} OWNER ${loader.role}`);
    const targetUrl = new URL(loader.url);
    targetUrl.pathname='/'+schema;
    const pool = new Pool({ connectionString: targetUrl.toString(), max: 4 });
    try {
      await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
      const catalog = await loadMigrationCatalog(migrationsDirectory);
      const schemaVersion = catalog.head!.version;
      const binding=await bindFixture(pool,schema);
      const manifest = { database: { schemaVersion } } as unknown as RestoreManifestV1;

      const evidence = await validateRestoredDatabase(targetUrl.toString(), manifest, catalog, binding);
      expect(evidence.relations).toEqual(expect.arrayContaining([
        'job_card_schedule_revisions',
        'job_card_assignment_history',
      ]));

      await pool.query('ALTER TABLE job_card_schedule_revisions RENAME TO missing_schedule_revisions');
      await expect(validateRestoredDatabase(targetUrl.toString(), manifest, catalog, binding))
        .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
      await pool.query('ALTER TABLE missing_schedule_revisions RENAME TO job_card_schedule_revisions');

      await pool.query('ALTER TABLE job_card_assignment_history RENAME TO missing_assignment_history');
      await expect(validateRestoredDatabase(targetUrl.toString(), manifest, catalog, binding))
        .rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
    } finally {
      await pool.end();
      await adminPool.query(`DROP DATABASE IF EXISTS ${schema}`);
      await loader.end(adminPool);
      await adminPool.end();
    }
  }, 20_000);
});
