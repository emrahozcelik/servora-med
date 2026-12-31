import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { saleFixture } from './support/sale-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const directory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

async function at057(run: (pool: Pool, store: PostgresMigrationStore) => Promise<void>) {
  const previous = await mkdtemp(path.join(tmpdir(), 'sale-qty-head057-'));
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `saleqty_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    for (const filename of (await readdir(directory)).filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= 57)) {
      await copyFile(path.join(directory, filename), path.join(previous, filename));
    }
    const store = new PostgresMigrationStore(pool);
    await runMigrations({ migrationsDirectory: previous, store });
    // The fixture drives today's JobCard service, whose detail projection reads
    // the 062 column and whose overdue recovery/breach readers read the 066
    // columns. Provide them only while the 057-era rows are created; each test
    // drops them again before the real 058+ upgrade re-adds them.
    await pool.query('ALTER TABLE job_cards ADD COLUMN follow_up_cycle_end_reason VARCHAR(40)');
    await pool.query(`ALTER TABLE job_card_overdue_incidents
      ADD COLUMN ended_at TIMESTAMPTZ,
      ADD COLUMN ended_by_user_id UUID,
      ADD COLUMN end_reason VARCHAR(30),
      ADD COLUMN end_note TEXT,
      ADD COLUMN ended_by_schedule_revision_no INTEGER`);
    await pool.query(
      'ALTER TABLE job_card_submission_episode_activations ADD COLUMN correction_due_at TIMESTAMPTZ',
    );
    // SALE-003.1B: the shared realtime insert reads the 071 delivery link to
    // decide the hidden sale-delivery hint.
    await pool.query('ALTER TABLE job_cards ADD COLUMN delivery_source_sale_id UUID');
    // PM PR-1: the shared JobCard row mapper reads the 082 retrospective
    // marker while creating the 057-era fixture row before upgrade.
    await pool.query('ALTER TABLE job_cards ADD COLUMN retrospective_recorded_at TIMESTAMPTZ');
    // V6 duplicate detection consults historical slot decisions while seeding.
    await pool.query('ALTER TABLE job_cards ADD COLUMN outcome_origin_id UUID');
    await pool.query(`CREATE TABLE job_outcome_plans(organization_id uuid,job_card_id uuid,
      review_id uuid,state text,generation integer)`);
    await run(pool, store);
  } finally {
    await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end(); await rm(previous, { recursive: true, force: true });
  }
}

async function dropFixtureOnlyColumns(pool: Pool) {
  await pool.query(`ALTER TABLE job_card_overdue_incidents
    DROP COLUMN ended_at,
    DROP COLUMN ended_by_user_id,
    DROP COLUMN end_reason,
    DROP COLUMN end_note,
    DROP COLUMN ended_by_schedule_revision_no`);
  await pool.query(
    'ALTER TABLE job_card_submission_episode_activations DROP COLUMN correction_due_at',
  );
  await pool.query('ALTER TABLE job_cards DROP COLUMN follow_up_cycle_end_reason');
  await pool.query('ALTER TABLE job_cards DROP COLUMN delivery_source_sale_id');
  await pool.query('ALTER TABLE job_cards DROP COLUMN retrospective_recorded_at');
  await pool.query('ALTER TABLE job_cards DROP COLUMN outcome_origin_id');
  await pool.query('DROP TABLE job_outcome_plans');
}

async function tableStorage(pool: Pool) {
  return (await pool.query(`SELECT pg_relation_filenode('job_card_sale_items'::regclass) AS heap,
    pg_relation_size('job_card_sale_items'::regclass)::text AS bytes,
    (SELECT atttypmod FROM pg_attribute WHERE attrelid='job_card_sale_items'::regclass AND attname='quantity') AS typmod,
    (SELECT jsonb_agg(jsonb_build_object('name',c.relname,'file',pg_relation_filenode(c.oid)) ORDER BY c.relname)
     FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE i.indrelid='job_card_sale_items'::regclass) AS indexes`)).rows[0];
}

describe.skipIf(!databaseUrl)('SALE-QTY-001 forward migration', () => {
  it('upgrades integer history from 057 without rewriting rows or prior receipts and rejects direct fractional writes', async () => {
    await at057(async (pool, store) => {
      const f = await saleFixture(pool);
      const sale = await f.service.createSaleFromVisit(f.staff, f.visitId, f.input);
      const before = (await pool.query('SELECT *,xmin::text FROM job_card_sale_items ORDER BY id')).rows;
      const receipts = (await pool.query('SELECT *,xmin::text FROM processed_actions ORDER BY id')).rows;
      const stripEngColumns = (rows: Array<Record<string, unknown>>) => rows.map((row) => {
        const copy = { ...row };
        delete copy.meeting_proposal_submission_id;
        delete copy.meeting_proposal_previous_activity_id;
        delete copy.meeting_proposal_receipt_id;
        return copy;
      });
      const audit = stripEngColumns((await pool.query('SELECT *,xmin::text FROM job_card_activity_logs ORDER BY id')).rows);
      const storageBefore = await tableStorage(pool);
      await dropFixtureOnlyColumns(pool);
      // Hold a real reader lock and observe the migration waiting, rather than inferring lock behavior.
      const blocker = await pool.connect();
      await blocker.query('BEGIN');
      await blocker.query('SELECT 1 FROM job_card_sale_items');
      const upgrade = runMigrations({ migrationsDirectory: directory, store });
      try {
        let waiting = false;
        const deadline = Date.now() + 5000;
        while (!waiting && Date.now() < deadline) {
          waiting = (await pool.query(`SELECT EXISTS(SELECT 1 FROM pg_locks
            WHERE relation='job_card_sale_items'::regclass AND mode='AccessExclusiveLock' AND NOT granted) AS waiting`)).rows[0].waiting;
          if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
      } finally {
        await blocker.query('ROLLBACK');
        blocker.release();
        await upgrade;
      }
      expect(await upgrade).toEqual({ appliedVersions: ['058_sale_integer_quantity', '059_crm_duplicate_read_indexes', '060_crm_duplicate_review_decisions', '061_weekly_report_removal', '062_follow_up_cycle_end_reason', '063_job_card_early_start_authorizations', '064_job_card_change_requests', '065_job_card_assignment_offers', '066_overdue_correction_deadline_and_extension', '067_overdue_delivery_identity_per_incident', '068_weekly_report_workweek', '069_lateness_alerts_and_quiet_hours', '070_overdue_incident_invalidation_closure', '071_sale_standalone_and_delivery_link', '072_sale_submit_without_start', '073_assignment_offer_time_proposal', '074_installation_operator_and_module_state', '075_installation_module_registry_widening', '076_assignment_offer_suggested_solution', '077_change_request_acknowledged_only', '078_sale_delivery_attempt_foundation', '079_sale_delivery_attempts_writer', '080_demo_data_retirement', '081_user_avatars', '082_past_meeting_recovery', '083_outcome_review', '084_outcome_review_continuity', '085_outcome_withdrawal_review', '086_outcome_followup_withdrawal', '087_eng_meeting_history', '088_eng_declaration_guard', '089_callback_source_evidence', '090_eng_visit_ledger'] });
      const storageAfter = await tableStorage(pool);
      expect(storageBefore.typmod).toBe(786439); // NUMERIC(12,3)
      expect(storageAfter.typmod).toBe(-1); // unrestricted NUMERIC
      expect(storageAfter.heap).toBe(storageBefore.heap);
      expect(storageAfter.bytes).toBe(storageBefore.bytes);
      expect(storageAfter.indexes).toEqual(storageBefore.indexes);
      console.info('SALE_QTY_MIGRATION_STORAGE', JSON.stringify({ before: storageBefore, after: storageAfter, accessExclusiveWaitObserved: true }));
      expect(stripEngColumns((await pool.query('SELECT *,xmin::text FROM job_card_activity_logs ORDER BY id')).rows)).toEqual(audit);
      expect((await pool.query('SELECT *,xmin::text FROM job_card_sale_items ORDER BY id')).rows).toEqual(before);
      expect((await pool.query('SELECT *,xmin::text FROM processed_actions ORDER BY id')).rows).toEqual(receipts.map(row => ({ ...row, writer_generation_id: null })));
      expect(await f.service.createSaleFromVisit(f.staff, f.visitId, f.input)).toEqual(sale);
      const product = (await pool.query("INSERT INTO products(organization_id,name) VALUES ($1,'New product') RETURNING id", [f.organizationId])).rows[0].id;
      for (const quantity of ['0', '-1', '0.001', '0.5', '1.5', '2.75', '999999999.999']) {
        await expect(pool.query('UPDATE job_card_sale_items SET quantity=$2 WHERE id=$1', [before[0].id, quantity]))
          .rejects.toMatchObject({ code: '23514', constraint: 'job_card_sale_items_integer_quantity_check' });
        await expect(pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
          VALUES ($1,$2,$3,$4,'New product',2)`, [f.organizationId, sale.jobCardId, product, quantity]))
          .rejects.toMatchObject({ code: '23514', constraint: 'job_card_sale_items_integer_quantity_check' });
      }
      for (const quantity of ['1', '2', '15', '100', '999999999']) {
        await pool.query('UPDATE job_card_sale_items SET quantity=$2 WHERE id=$1', [before[0].id, quantity]);
        expect((await pool.query('SELECT trim_scale(quantity)::text AS quantity FROM job_card_sale_items WHERE id=$1', [before[0].id])).rows[0].quantity).toBe(quantity);
      }
      expect(await runMigrations({ migrationsDirectory: directory, store })).toEqual({ appliedVersions: [] });
    });
  });
  it('fails closed on historical fractional rows without changing data or recording 058', async () => {
    await at057(async (pool, store) => {
      const f = await saleFixture(pool);
      const sale = await f.service.createSaleFromVisit(f.staff, f.visitId, f.input);
      await pool.query('UPDATE job_card_sale_items SET quantity=0.5 WHERE job_card_id=$1', [sale.jobCardId]);
      const before = (await pool.query('SELECT *,xmin::text FROM job_card_sale_items ORDER BY id')).rows;
      const history = (await pool.query('SELECT *,xmin::text FROM schema_migrations ORDER BY version')).rows;
      const storage = await tableStorage(pool);
      const receipts = (await pool.query('SELECT *,xmin::text FROM processed_actions ORDER BY id')).rows;
      const audit = (await pool.query('SELECT *,xmin::text FROM job_card_activity_logs ORDER BY id')).rows;
      await dropFixtureOnlyColumns(pool);
      await expect(runMigrations({ migrationsDirectory: directory, store }))
        .rejects.toMatchObject({ code: '23514', message: expect.stringContaining('SALE-QTY-001') });
      expect((await pool.query('SELECT *,xmin::text FROM job_card_sale_items ORDER BY id')).rows).toEqual(before);
      expect((await pool.query('SELECT *,xmin::text FROM schema_migrations ORDER BY version')).rows).toEqual(history);
      expect(await tableStorage(pool)).toEqual(storage);
      expect((await pool.query('SELECT *,xmin::text FROM processed_actions ORDER BY id')).rows).toEqual(receipts);
      expect((await pool.query('SELECT *,xmin::text FROM job_card_activity_logs ORDER BY id')).rows).toEqual(audit);
      expect((await pool.query("SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid='job_card_sale_items'::regclass AND conname='job_card_sale_items_integer_quantity_check'")).rows[0].n).toBe(0);
    });
  });
});
