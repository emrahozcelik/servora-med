import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import {
  BUSINESS_DATA_INVARIANTS_SQL,
  BUSINESS_INVARIANT_KEYS,
} from '../../ops/scripts/deployment-db-guard.mjs';

/**
 * DEMO-RETIRE slice B migration 080 acceptance.
 * Owning decision: DECISIONS.md DATA-001 and its "Addendum — slice B
 * decisions". Migration: server/src/db/migrations/080_demo_data_retirement.sql.
 *
 * Contract under test:
 * - fail-closed abort (message prefix DEMO_RETIREMENT_PRECONDITION_FAILED)
 *   unless zero demo roots, zero demo_datasets rows and zero purge receipts;
 * - success drops the six classification columns, their checks/FKs/indexes,
 *   customers_duplicate_source_idx and both demo tables, recreates
 *   job_cards_sale_fields_check without the class predicate and never touches
 *   a row.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const MIGRATION_079 = '079_sale_delivery_attempts_writer';
const MIGRATION_080 = '080_demo_data_retirement';

const PROTECTED_TABLES = [
  'users',
  'customers',
  'products',
  'job_cards',
  'conversations',
  'calendar_events',
] as const;

// Sorted to match information_schema.tables ORDER BY table_name.
const DEMO_TABLES = ['demo_dataset_purge_operations', 'demo_datasets'] as const;

const DEMO_CONSTRAINTS = PROTECTED_TABLES.flatMap((table) => [
  `${table}_data_class_check`,
  `${table}_demo_dataset_fk`,
]);

const DEMO_INDEXES = [
  ...PROTECTED_TABLES.map((table) => `${table}_demo_dataset_idx`),
  'customers_duplicate_source_idx',
];

// Every 057 predicate except the data_class one that 080 removes.
const SALE_PREDICATES = [
  'customer_id IS NOT NULL',
  'contact_id IS NULL',
  'engagement_kind IS NULL',
  'scheduled_at IS NULL',
  'scheduled_ends_at IS NULL',
  'due_date IS NULL',
  'source_job_card_id IS NULL',
  'follow_up_instructions IS NULL',
  'follow_up_proposed_at IS NULL',
  'follow_up_proposed_type IS NULL',
  'follow_up_proposed_assignee IS NULL',
  'follow_up_proposal_instructions IS NULL',
  'follow_up_proposal_origin IS NULL',
  'follow_up_proposed_by IS NULL',
] as const;

type RowSnapshot = { id: string; hash: string };

async function withSchema(run: (pool: Pool) => Promise<void>): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `demo080_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

async function migrationsUpTo(number: number): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'demo080-head-'));
  const filenames = (await readdir(migrationsDirectory))
    .filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= number);
  for (const filename of filenames) {
    await copyFile(path.join(migrationsDirectory, filename), path.join(directory, filename));
  }
  return directory;
}

/** Isolated schema migrated to 079, the last version before 080. */
async function withSchemaAt079(run: (pool: Pool) => Promise<void>): Promise<void> {
  const previousDirectory = await migrationsUpTo(79);
  try {
    await withSchema(async (pool) => {
      await runMigrations({
        migrationsDirectory: previousDirectory,
        store: new PostgresMigrationStore(pool),
      });
      await run(pool);
    });
  } finally {
    await rm(previousDirectory, { recursive: true, force: true });
  }
}

async function currentHead(pool: Pool): Promise<string | null> {
  const result = await pool.query<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
  );
  return result.rows[0]?.version ?? null;
}

async function rowCount(pool: Pool, table: string): Promise<number> {
  return (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
}

async function demoColumnsInSchema(pool: Pool): Promise<string[]> {
  const result = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name
       FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND column_name IN ('data_class', 'demo_dataset_id')
      ORDER BY table_name, column_name`,
  );
  return result.rows.map((row) => `${row.table_name}.${row.column_name}`);
}

async function demoTableNames(pool: Pool): Promise<string[]> {
  const result = await pool.query<{ table_name: string }>(
    `SELECT table_name
       FROM information_schema.tables
      WHERE table_schema = current_schema()
        AND table_name = ANY($1::text[])
      ORDER BY table_name`,
    [[...DEMO_TABLES]],
  );
  return result.rows.map((row) => row.table_name);
}

async function existingConstraints(pool: Pool, names: readonly string[]): Promise<string[]> {
  const result = await pool.query<{ conname: string }>(
    `SELECT conname
       FROM pg_constraint
      WHERE connamespace = current_schema()::regnamespace
        AND conname = ANY($1::text[])
      ORDER BY conname`,
    [[...names]],
  );
  return result.rows.map((row) => row.conname);
}

async function existingIndexes(pool: Pool, names: readonly string[]): Promise<string[]> {
  const result = await pool.query<{ indexname: string }>(
    `SELECT indexname
       FROM pg_indexes
      WHERE schemaname = current_schema()
        AND indexname = ANY($1::text[])
      ORDER BY indexname`,
    [[...names]],
  );
  return result.rows.map((row) => row.indexname);
}

/** Primary key plus an md5 of every column except data_class/demo_dataset_id. */
async function snapshotTable(pool: Pool, table: string): Promise<RowSnapshot[]> {
  const result = await pool.query<RowSnapshot>(
    `SELECT id, md5((to_jsonb(t) - 'data_class' - 'demo_dataset_id')::text) AS hash
       FROM ${table} t
      ORDER BY id`,
  );
  return result.rows;
}

async function snapshotTables(
  pool: Pool,
  tables: readonly string[],
): Promise<Record<string, RowSnapshot[]>> {
  const snapshot: Record<string, RowSnapshot[]> = {};
  for (const table of tables) {
    snapshot[table] = await snapshotTable(pool, table);
  }
  return snapshot;
}

async function insertUser(
  pool: Pool,
  organizationId: string,
  role: 'ADMIN' | 'MANAGER' | 'STAFF',
  name: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, $2, $3, 'test-hash', $4)
     RETURNING id`,
    [organizationId, name, `${randomUUID()}@demo080.test`, role],
  )).rows[0]!.id;
}

async function insertOrganizationWithAdmin(
  pool: Pool,
  name = 'DEMO-RETIRE fixture org',
): Promise<{ organizationId: string; adminId: string }> {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ($1, 'Europe/Istanbul')
     RETURNING id`,
    [name],
  )).rows[0]!.id;
  const adminId = await insertUser(pool, organizationId, 'ADMIN', 'Fixture Admin');
  return { organizationId, adminId };
}

async function insertDemoDataset(
  pool: Pool,
  organizationId: string,
  createdBy: string,
  keyPrefix: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO demo_datasets (organization_id, dataset_key, seed_version, created_by)
     VALUES ($1, $2, 'demo080-seed-v1', $3)
     RETURNING id`,
    [organizationId, `${keyPrefix}-${randomUUID()}`, createdBy],
  )).rows[0]!.id;
}

type BusinessGraph = {
  organizationId: string;
  adminId: string;
  managerId: string;
  staffId: string;
  customerId: string;
  contactId: string;
  productId: string;
  visitJobId: string;
  saleJobId: string;
  deliveryJobId: string;
  conversationId: string;
  calendarEventId: string;
};

/** Small but realistic BUSINESS graph: people, CRM, product and three jobs. */
async function insertBusinessGraph(pool: Pool): Promise<BusinessGraph> {
  const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
  const managerId = await insertUser(pool, organizationId, 'MANAGER', 'Fixture Manager');
  const staffId = await insertUser(pool, organizationId, 'STAFF', 'Fixture Staff');

  await pool.query(
    `INSERT INTO staff_profiles (organization_id, user_id, manager_user_id, title)
     VALUES ($1, $2, $3, 'Sales representative')`,
    [organizationId, staffId, managerId],
  );

  const customerId = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id)
     VALUES ($1, 'Fixture Klinik', 'clinic', 'active', $2)
     RETURNING id`,
    [organizationId, staffId],
  )).rows[0]!.id;

  const contactId = (await pool.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name, title, is_primary)
     VALUES ($1, $2, 'Dr. Fixture', 'Owner', TRUE)
     RETURNING id`,
    [organizationId, customerId],
  )).rows[0]!.id;

  const productId = (await pool.query<{ id: string }>(
    `INSERT INTO products (organization_id, name, sku, brand, unit)
     VALUES ($1, 'Fixture Implant', $2, 'Fixture', 'adet')
     RETURNING id`,
    [organizationId, `FIX-${randomUUID()}`],
  )).rows[0]!.id;

  const visitJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, contact_id,
        engagement_kind, scheduled_at, scheduled_ends_at, assigned_to, created_by)
     VALUES ($1, 'SALES_MEETING', 'NEW', 'Fixture clinic visit', $2, $3,
             'CUSTOMER_VISIT', NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day 1 hour',
             $4, $5)
     RETURNING id`,
    [organizationId, customerId, contactId, staffId, managerId],
  )).rows[0]!.id;

  const saleJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, sale_source_visit_id,
        assigned_to, created_by)
     VALUES ($1, 'SALE', 'NEW', 'Fixture sale', $2, $3, $4, $5)
     RETURNING id`,
    [organizationId, customerId, visitJobId, staffId, managerId],
  )).rows[0]!.id;

  const deliveryJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, delivery_source_sale_id,
        assigned_to, created_by)
     VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Fixture delivery', $2, $3, $4, $5)
     RETURNING id`,
    [organizationId, customerId, saleJobId, staffId, managerId],
  )).rows[0]!.id;

  const conversationId = (await pool.query<{ id: string }>(
    `INSERT INTO conversations (organization_id, direct_key, context_type, job_id)
     VALUES ($1, $2, 'JOB', $3)
     RETURNING id`,
    [organizationId, `demo080-${randomUUID()}`, deliveryJobId],
  )).rows[0]!.id;

  const calendarEventId = (await pool.query<{ id: string }>(
    `INSERT INTO calendar_events
       (organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
        created_by, updated_by)
     VALUES ($1, $2, 'Fixture visit reminder', NOW() + INTERVAL '1 day',
             NOW() + INTERVAL '1 day 1 hour', 'Europe/Istanbul', $3, $3)
     RETURNING id`,
    [organizationId, staffId, managerId],
  )).rows[0]!.id;

  return {
    organizationId,
    adminId,
    managerId,
    staffId,
    customerId,
    contactId,
    productId,
    visitJobId,
    saleJobId,
    deliveryJobId,
    conversationId,
    calendarEventId,
  };
}

/** Historical audit rows: they must survive 080 and must not block it. */
async function insertHistoricalDemoAuditRows(
  pool: Pool,
  organizationId: string,
  actorUserId: string,
): Promise<void> {
  const datasetId = randomUUID();
  const rows: Array<[string, Record<string, unknown>]> = [
    ['DEMO_DATASET_CREATED', { datasetId, datasetKey: 'legacy-pilot' }],
    ['DEMO_DATASET_PURGED', { datasetId, affectedCounts: { users: 1 } }],
  ];
  for (const [eventType, payload] of rows) {
    await pool.query(
      `INSERT INTO audit_events
         (organization_id, actor_user_id, subject_type, subject_id, event_type, new_value)
       VALUES ($1, $2, 'DEMO_DATASET', $3, $4, $5::jsonb)`,
      [organizationId, actorUserId, datasetId, eventType, JSON.stringify(payload)],
    );
  }
}

/**
 * Runs the full catalog (only 080 is pending), asserts the fail-closed abort,
 * the untouched 079 schema/rows and the precondition counters in the message.
 */
async function expectPreconditionAbort(
  pool: Pool,
  expected: { demoRoots: number; demoDatasets: number; purgeReceipts: number },
): Promise<void> {
  const before = await snapshotTables(pool, [...PROTECTED_TABLES, ...DEMO_TABLES]);
  const failure = await runMigrations({
    migrationsDirectory,
    store: new PostgresMigrationStore(pool),
  }).then(
    () => null,
    (error: unknown) => error,
  );

  expect(failure).toBeInstanceOf(Error);
  const message = (failure as Error).message;
  expect(message.startsWith('DEMO_RETIREMENT_PRECONDITION_FAILED')).toBe(true);
  expect(message).toContain(
    `demo_roots=${expected.demoRoots}, demo_datasets=${expected.demoDatasets}, purge_receipts=${expected.purgeReceipts}`,
  );

  expect(await currentHead(pool)).toBe(MIGRATION_079);
  expect(await demoColumnsInSchema(pool)).toHaveLength(12);
  expect(await demoTableNames(pool)).toEqual([...DEMO_TABLES]);
  expect(await snapshotTables(pool, [...PROTECTED_TABLES, ...DEMO_TABLES])).toEqual(before);
}

describe.skipIf(!databaseUrl)('DEMO-RETIRE slice B migration 080', () => {
  it('retires the demo schema on a populated BUSINESS database without changing any row', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.count).toBe(80);
    expect(catalog.head?.version).toBe(MIGRATION_080);

    await withSchemaAt079(async (pool) => {
      const graph = await insertBusinessGraph(pool);
      await insertHistoricalDemoAuditRows(pool, graph.organizationId, graph.adminId);

      expect(await currentHead(pool)).toBe(MIGRATION_079);
      expect(await demoColumnsInSchema(pool)).toHaveLength(12);
      expect(await demoTableNames(pool)).toEqual([...DEMO_TABLES]);

      const protectedBefore = await snapshotTables(pool, PROTECTED_TABLES);
      const auditBefore = await snapshotTable(pool, 'audit_events');

      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080] });

      expect(await snapshotTables(pool, PROTECTED_TABLES)).toEqual(protectedBefore);
      expect(await snapshotTable(pool, 'audit_events')).toEqual(auditBefore);
      expect((await pool.query<{ event_type: string }>(
        `SELECT event_type
           FROM audit_events
          WHERE subject_type = 'DEMO_DATASET'
          ORDER BY event_type`,
      )).rows.map((row) => row.event_type)).toEqual([
        'DEMO_DATASET_CREATED',
        'DEMO_DATASET_PURGED',
      ]);

      expect(await demoColumnsInSchema(pool)).toEqual([]);
      expect(await demoTableNames(pool)).toEqual([]);
      expect(await existingConstraints(pool, DEMO_CONSTRAINTS)).toEqual([]);
      expect(await existingIndexes(pool, DEMO_INDEXES)).toEqual([]);

      const saleCheck = (await pool.query<{ definition: string }>(
        `SELECT pg_get_constraintdef(oid) AS definition
           FROM pg_constraint
          WHERE conname = 'job_cards_sale_fields_check'
            AND connamespace = current_schema()::regnamespace`,
      )).rows;
      expect(saleCheck).toHaveLength(1);
      const definition = saleCheck[0]!.definition;
      expect(definition).not.toContain('data_class');
      expect(definition).toContain("'SALE'");
      for (const predicate of SALE_PREDICATES) {
        expect(definition, predicate).toContain(predicate);
      }

      expect(await currentHead(pool)).toBe(MIGRATION_080);
      expect(await rowCount(pool, 'schema_migrations')).toBe(80);
    });
  });

  it('keeps every non-classification SALE predicate after 080', async () => {
    await withSchemaAt079(async (pool) => {
      const graph = await insertBusinessGraph(pool);
      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080] });

      await expect(pool.query(
        `INSERT INTO job_cards
           (organization_id, type, status, title, customer_id, contact_id, assigned_to, created_by)
         VALUES ($1, 'SALE', 'NEW', 'Sale with contact', $2, $3, $4, $5)`,
        [graph.organizationId, graph.customerId, graph.contactId, graph.staffId, graph.managerId],
      )).rejects.toMatchObject({ code: '23514' });

      await expect(pool.query(
        `INSERT INTO job_cards
           (organization_id, type, status, title, customer_id, scheduled_at, assigned_to, created_by)
         VALUES ($1, 'SALE', 'NEW', 'Sale with schedule', $2, NOW() + INTERVAL '1 day', $3, $4)`,
        [graph.organizationId, graph.customerId, graph.staffId, graph.managerId],
      )).rejects.toMatchObject({ code: '23514' });

      const validSaleId = (await pool.query<{ id: string }>(
        `INSERT INTO job_cards
           (organization_id, type, status, title, customer_id, assigned_to, created_by)
         VALUES ($1, 'SALE', 'NEW', 'Valid standalone sale', $2, $3, $4)
         RETURNING id`,
        [graph.organizationId, graph.customerId, graph.staffId, graph.managerId],
      )).rows[0]!.id;
      expect(validSaleId).toBeTruthy();
    });
  });

  it('applies 080 to an empty database migrated to 079', async () => {
    await withSchemaAt079(async (pool) => {
      for (const table of [...PROTECTED_TABLES, ...DEMO_TABLES]) {
        expect(await rowCount(pool, table), table).toBe(0);
      }
      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080] });

      expect(await demoColumnsInSchema(pool)).toEqual([]);
      expect(await demoTableNames(pool)).toEqual([]);
      expect(await currentHead(pool)).toBe(MIGRATION_080);
    });
  });

  it('keeps the demo_data deployment invariant readable on both schema sides', async () => {
    await withSchemaAt079(async (pool) => {
      const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
      const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'invariant');
      const demoStaffId = (await pool.query<{ id: string }>(
        `INSERT INTO users
           (organization_id, name, email, password_hash, role, data_class, demo_dataset_id)
         VALUES ($1, 'Demo Staff', $2, 'test-hash', 'STAFF', 'DEMO', $3)
         RETURNING id`,
        [organizationId, `${randomUUID()}@demo080.test`, datasetId],
      )).rows[0]!.id;
      const demoCustomerId = (await pool.query<{ id: string }>(
        `INSERT INTO customers
           (organization_id, name, customer_type, status, data_class, demo_dataset_id)
         VALUES ($1, 'Demo Klinik', 'clinic', 'active', 'DEMO', $2)
         RETURNING id`,
        [organizationId, datasetId],
      )).rows[0]!.id;
      await pool.query(
        `INSERT INTO products (organization_id, name, sku, data_class, demo_dataset_id)
         VALUES ($1, 'Demo Product', $2, 'DEMO', $3)`,
        [organizationId, `DEMO-${randomUUID()}`, datasetId],
      );
      await pool.query(
        `INSERT INTO job_cards
           (organization_id, type, status, title, customer_id, assigned_to, created_by,
            data_class, demo_dataset_id)
         VALUES ($1, 'GENERAL_TASK', 'NEW', 'Demo job', $2, $3, $3, 'DEMO', $4)`,
        [organizationId, demoCustomerId, demoStaffId, datasetId],
      );

      const legacy = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(legacy.rows).toHaveLength(1);
      expect(Object.keys(legacy.rows[0]!).sort()).toEqual([...BUSINESS_INVARIANT_KEYS].sort());
      expect(legacy.rows[0]).toMatchObject({
        organizations: '1', admins: '1', staff: '0', customers: '1', products: '1', jobs: '1',
        // one ACTIVE dataset plus one DEMO user, customer, product and job
        demo_data: '5',
      });

      for (const table of ['job_cards', 'products', 'customers']) {
        await pool.query(`DELETE FROM ${table} WHERE organization_id = $1`, [organizationId]);
      }
      // users -> demo_datasets and demo_datasets -> users are both RESTRICT.
      await pool.query(
        "DELETE FROM users WHERE organization_id = $1 AND data_class = 'DEMO'",
        [organizationId],
      );
      await pool.query('DELETE FROM demo_datasets WHERE organization_id = $1', [organizationId]);
      const emptyLegacy = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(emptyLegacy.rows[0]).toMatchObject({ demo_data: '0' });

      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080] });
      expect(await demoTableNames(pool)).toEqual([]);
      const retired = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(retired.rows[0]).toMatchObject({
        organizations: '1', admins: '1', staff: '0', customers: '0', products: '0', jobs: '0',
        demo_data: '0',
      });
    });
  });

  describe('precondition aborts', () => {
    it('aborts when one DEMO user points at one demo dataset', async () => {
      await withSchemaAt079(async (pool) => {
        const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
        const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'case-a');
        await pool.query(
          `INSERT INTO users
             (organization_id, name, email, password_hash, role, data_class, demo_dataset_id)
           VALUES ($1, 'Demo Staff', $2, 'test-hash', 'STAFF', 'DEMO', $3)`,
          [organizationId, `${randomUUID()}@demo080.test`, datasetId],
        );
        await expectPreconditionAbort(pool, { demoRoots: 1, demoDatasets: 1, purgeReceipts: 0 });
      });
    });

    it('aborts when DEMO customer, product and job roots exist', async () => {
      await withSchemaAt079(async (pool) => {
        const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
        const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'case-b');
        const customerId = (await pool.query<{ id: string }>(
          `INSERT INTO customers
             (organization_id, name, customer_type, status, data_class, demo_dataset_id)
           VALUES ($1, 'Demo Klinik', 'clinic', 'active', 'DEMO', $2)
           RETURNING id`,
          [organizationId, datasetId],
        )).rows[0]!.id;
        await pool.query(
          `INSERT INTO products (organization_id, name, sku, data_class, demo_dataset_id)
           VALUES ($1, 'Demo Product', $2, 'DEMO', $3)`,
          [organizationId, `DEMO-${randomUUID()}`, datasetId],
        );
        await pool.query(
          `INSERT INTO job_cards
             (organization_id, type, status, title, customer_id, assigned_to, created_by,
              data_class, demo_dataset_id)
           VALUES ($1, 'GENERAL_TASK', 'NEW', 'Demo job', $2, $3, $3, 'DEMO', $4)`,
          [organizationId, customerId, adminId, datasetId],
        );
        await expectPreconditionAbort(pool, { demoRoots: 3, demoDatasets: 1, purgeReceipts: 0 });
      });
    });

    it('aborts when only a demo_datasets row exists', async () => {
      await withSchemaAt079(async (pool) => {
        const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
        await insertDemoDataset(pool, organizationId, adminId, 'case-c');
        await expectPreconditionAbort(pool, { demoRoots: 0, demoDatasets: 1, purgeReceipts: 0 });
      });
    });

    it('aborts when only a COMPLETED purge receipt exists', async () => {
      await withSchemaAt079(async (pool) => {
        const { organizationId } = await insertOrganizationWithAdmin(pool);
        await pool.query(
          `INSERT INTO demo_dataset_purge_operations
             (organization_id, dataset_id, client_action_id, plan_hash,
              requested_by_user_id_snapshot, dataset_key, seed_version, status,
              response_body, completed_at)
           VALUES ($1, $2, $3, $4, $5, 'legacy-pilot', 'seed-v1', 'COMPLETED',
                   '{"operationId":"legacy"}'::jsonb, NOW())`,
          [organizationId, randomUUID(), randomUUID(), 'a'.repeat(64), randomUUID()],
        );
        await expectPreconditionAbort(pool, { demoRoots: 0, demoDatasets: 0, purgeReceipts: 1 });
      });
    });

    // Case 4e uses a conversation: it needs no timestamp columns.
    it('aborts when a DEMO conversation exists', async () => {
      await withSchemaAt079(async (pool) => {
        const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
        const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'case-e');
        await pool.query(
          `INSERT INTO conversations
             (organization_id, direct_key, context_type, data_class, demo_dataset_id)
           VALUES ($1, $2, 'GENERAL', 'DEMO', $3)`,
          [organizationId, `demo080-${randomUUID()}`, datasetId],
        );
        await expectPreconditionAbort(pool, { demoRoots: 1, demoDatasets: 1, purgeReceipts: 0 });
      });
    });
  });
});
