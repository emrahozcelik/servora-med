import { describe, expect, it } from 'vitest';
import { withIntentSchema } from './support/lifecycle-intent-harness.js';
import { withSaleFixture } from './support/sale-harness.js';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('Sale PostgreSQL schema', () => {
  it('upgrades the real 056 catalog without changing an existing job and never reapplies 057/058/059', async () => {
    const directory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
    const previous = await mkdtemp(path.join(tmpdir(), 'sale-head056-'));
    const admin = new Pool({ connectionString: databaseUrl });
    const schema = `saleupgrade_${randomUUID().replaceAll('-', '')}`;
    const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      for (const filename of (await readdir(directory)).filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= 56)) {
        await copyFile(path.join(directory, filename), path.join(previous, filename));
      }
      expect((await loadMigrationCatalog(previous)).head!.version).toBe('056_meeting_met_contact');
      const store = new PostgresMigrationStore(pool);
      await runMigrations({ migrationsDirectory: previous, store });
      const org = (await pool.query("INSERT INTO organizations(name) VALUES ('Existing organization') RETURNING id")).rows[0].id;
      const user = (await pool.query("INSERT INTO users(organization_id,name,email,password_hash,role) VALUES ($1,'Existing staff','existing@test.local','test-hash','STAFF') RETURNING id", [org])).rows[0].id;
      const job = (await pool.query("INSERT INTO job_cards(organization_id,type,status,title,assigned_to,created_by) VALUES ($1,'GENERAL_TASK','NEW','Existing task',$2,$2) RETURNING *", [org, user])).rows[0];
      const upgraded = await runMigrations({ migrationsDirectory: directory, store });
      expect(upgraded.appliedVersions).toEqual(['057_sale_from_visit', '058_sale_integer_quantity', '059_crm_duplicate_read_indexes', '060_crm_duplicate_review_decisions', '061_weekly_report_removal', '062_follow_up_cycle_end_reason', '063_job_card_early_start_authorizations', '064_job_card_change_requests', '065_job_card_assignment_offers', '066_overdue_correction_deadline_and_extension', '067_overdue_delivery_identity_per_incident', '068_weekly_report_workweek', '069_lateness_alerts_and_quiet_hours', '070_overdue_incident_invalidation_closure', '071_sale_standalone_and_delivery_link', '072_sale_submit_without_start', '073_assignment_offer_time_proposal', '074_installation_operator_and_module_state', '075_installation_module_registry_widening', '076_assignment_offer_suggested_solution', '077_change_request_acknowledged_only', '078_sale_delivery_attempt_foundation', '079_sale_delivery_attempts_writer', '080_demo_data_retirement', '081_user_avatars', '082_past_meeting_recovery', '083_outcome_review', '084_outcome_review_continuity', '085_outcome_withdrawal_review', '086_outcome_followup_withdrawal', '087_eng_meeting_history', '088_eng_declaration_guard', '089_callback_source_evidence', '090_eng_visit_ledger']);
      const after = (await pool.query('SELECT * FROM job_cards WHERE id=$1', [job.id])).rows[0];
      const {
        sale_source_visit_id, follow_up_cycle_end_reason, delivery_source_sale_id,
        delivery_predecessor_id, delivery_evidence, delivery_evidence_source,
        delivery_evidence_occurred_at, delivery_evidence_recorded_at,
        retrospective_recorded_at, outcome_origin_id, legacy_field_approval,
        data_class: _jobClass, demo_dataset_id: _jobDataset, ...oldColumns
      } = after;
      // 080 retired the demo classification columns; the pre-080 row still has them.
      const { data_class: _legacyClass, demo_dataset_id: _legacyDataset, ...legacyJob } = job;
      expect(sale_source_visit_id).toBeNull();
      expect(follow_up_cycle_end_reason).toBeNull();
      expect(delivery_source_sale_id).toBeNull();
      expect(retrospective_recorded_at).toBeNull();
      expect(outcome_origin_id).toBeNull();
      expect(legacy_field_approval).toBe(false);
      // SALE-003.1A (078): additive, nullable, no backfill.
      expect([delivery_predecessor_id, delivery_evidence, delivery_evidence_source,
        delivery_evidence_occurred_at, delivery_evidence_recorded_at]).toEqual([null, null, null, null, null]);
      expect(oldColumns).toEqual(legacyJob);
      const history = (await pool.query('SELECT version,applied_at,xmin::text FROM schema_migrations ORDER BY version')).rows;
      expect(await runMigrations({ migrationsDirectory: directory, store })).toEqual({ appliedVersions: [] });
      expect((await pool.query('SELECT version,applied_at,xmin::text FROM schema_migrations ORDER BY version')).rows).toEqual(history);
      expect(history).toHaveLength(90);
    } finally { await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); await rm(previous, { recursive: true, force: true }); }
  });
  it('enforces same-org foreign keys, duplicate products and numeric bounds in PostgreSQL', async () => {
    await withSaleFixture(async (f) => {
      const sale = await f.service.createSaleFromVisit(f.staff, f.visitId, f.input);
      const item = (await f.pool.query('SELECT id FROM job_card_sale_items WHERE job_card_id=$1', [sale.jobCardId])).rows[0].id;
      for (const quantity of ['0', '-1', '0.001', '0.5', '1.5', '2.75', '999999999.999', 'NaN', 'Infinity', '1000000000']) {
        await expect(f.pool.query('UPDATE job_card_sale_items SET quantity=$2 WHERE id=$1', [item, quantity]))
          .rejects.toMatchObject({ code: '23514' });
      }
      await expect(f.pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
        VALUES ($1,$2,$3,1,'Duplicate',3)`, [f.organizationId, sale.jobCardId, f.products[0]])).rejects.toMatchObject({ code: '23505' });
      const org = (await f.pool.query("INSERT INTO organizations(name) VALUES ('Foreign FK') RETURNING id")).rows[0].id;
      const product = (await f.pool.query("INSERT INTO products(organization_id,name) VALUES ($1,'Foreign product') RETURNING id", [org])).rows[0].id;
      await expect(f.pool.query('UPDATE job_card_sale_items SET product_id=$2 WHERE id=$1', [item, product])).rejects.toMatchObject({ code: '23503' });
      const user = await f.user('STAFF', org);
      const source = (await f.pool.query("INSERT INTO job_cards(organization_id,type,status,title,assigned_to,created_by) VALUES ($1,'GENERAL_TASK','NEW','Foreign source',$2,$2) RETURNING id", [org, user.id])).rows[0].id;
      await expect(f.pool.query('UPDATE job_cards SET sale_source_visit_id=$2 WHERE id=$1', [sale.jobCardId, source])).rejects.toMatchObject({ code: '23503' });
      await expect(f.pool.query('UPDATE job_cards SET sale_source_visit_id=id WHERE id=$1', [sale.jobCardId])).rejects.toMatchObject({ code: '23514' });
      await expect(f.pool.query('DELETE FROM products WHERE id=$1', [f.products[0]])).rejects.toMatchObject({ code: '23503' });
      expect((await f.pool.query('SELECT quantity::text FROM job_card_sale_items WHERE id=$1', [item])).rows[0].quantity).toMatch(/^(1\.000|15\.000)$/);
    });
  });
  it('installs separate sale details/items with unrestricted numeric and an exact integer CHECK', async () => {
    await withIntentSchema(databaseUrl, async (pool, schema) => {
      const quantity = await pool.query(
        `SELECT numeric_precision, numeric_scale FROM information_schema.columns
         WHERE table_schema=$1 AND table_name='job_card_sale_items' AND column_name='quantity'`,
        [schema],
      );
      expect(quantity.rows).toEqual([{ numeric_precision: null, numeric_scale: null }]);
      const tables = await pool.query(
        `SELECT table_name FROM information_schema.tables
         WHERE table_schema=$1 AND table_name IN ('job_card_sale_details','job_card_sale_items')
         ORDER BY table_name`, [schema],
      );
      expect(tables.rows.map((row) => row.table_name)).toEqual(['job_card_sale_details', 'job_card_sale_items']);
    });
  });
});
