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

/**
 * SALE-003.1A §2.1 migration 078 acceptance.
 * Owning design: docs/backlog/2026-12-02-flow-c-sale-003/
 *   SALE-003.1-uygulama-mimarisi.md §2.1 (M1 SQL) and §9 (negative CHECKs).
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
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
const EVIDENCE_COLUMNS = [
  'delivery_predecessor_id',
  'delivery_evidence',
  'delivery_evidence_source',
  'delivery_evidence_occurred_at',
  'delivery_evidence_recorded_at',
] as const;

async function withSchema(
  run: (pool: Pool, schema: string) => Promise<void>,
  options: { migrate?: boolean } = {},
): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `sale003a_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    if (options.migrate !== false) {
      await runMigrations({
        migrationsDirectory, store: new PostgresMigrationStore(pool),
      });
    }
    await run(pool, schema);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

async function migrationsUpTo(number: number): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'sale003a-head-'));
  const filenames = (await readdir(migrationsDirectory))
    .filter((name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= number);
  for (const filename of filenames) {
    await copyFile(path.join(migrationsDirectory, filename), path.join(directory, filename));
  }
  return directory;
}

async function insertProduct(pool: Pool, organizationId: string): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO products (organization_id, name, sku) VALUES ($1, 'Legacy product', $2) RETURNING id`,
    [organizationId, `LEG-${randomUUID()}`],
  )).rows[0]!.id;
}

async function insertOrgAndUser(pool: Pool, name = 'SALE-003.1A org'): Promise<{ organizationId: string; userId: string }> {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [name],
  )).rows[0]!.id;
  const userId = (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, 'Fixture Staff', $2, 'test-hash', 'STAFF') RETURNING id`,
    [organizationId, `${randomUUID()}@test.local`],
  )).rows[0]!.id;
  const customerId = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, 'Fixture Klinik', 'clinic', 'active') RETURNING id`,
    [organizationId],
  )).rows[0]!.id;
  return { organizationId, userId, customerId };
}

async function insertJob(
  pool: Pool,
  organizationId: string,
  userId: string,
  input: {
    type?: 'SALE' | 'PRODUCT_DELIVERY' | 'GENERAL_TASK';
    status?: string;
    title?: string;
    customerId?: string | null;
    deliverySourceSaleId?: string | null;
  } = {},
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        customer_id, delivery_source_sale_id)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7) RETURNING id`,
    [
      organizationId,
      input.type ?? 'PRODUCT_DELIVERY',
      input.status ?? 'NEW',
      input.title ?? 'Fixture job',
      userId,
      input.customerId ?? null,
      input.deliverySourceSaleId ?? null,
    ],
  )).rows[0]!.id;
}

async function insertLinkedDelivery(
  pool: Pool,
  organizationId: string,
  userId: string,
  saleId: string,
  predecessorId: string | null = null,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        delivery_source_sale_id, delivery_predecessor_id)
     VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Linked delivery', $2, $2, $3, $4)
     RETURNING id`,
    [organizationId, userId, saleId, predecessorId],
  )).rows[0]!.id;
}

async function resetEvidence(pool: Pool, deliveryId: string): Promise<void> {
  await pool.query(
    `UPDATE job_cards
        SET delivery_evidence = NULL, delivery_evidence_source = NULL,
            delivery_evidence_occurred_at = NULL, delivery_evidence_recorded_at = NULL
      WHERE id = $1`,
    [deliveryId],
  );
}

async function readCheckValues(pool: Pool, constraintName: string): Promise<string[]> {
  const result = await pool.query<{ definition: string }>(
    `SELECT pg_get_constraintdef(oid) AS definition
       FROM pg_constraint
      WHERE conname = $1 AND connamespace = current_schema()::regnamespace`,
    [constraintName],
  );
  expect(result.rows).toHaveLength(1);
  return [...result.rows[0]!.definition.matchAll(/'([^']+)'/g)].map((match) => match[1]!);
}

describe.skipIf(!databaseUrl)('SALE-003.1A migration 078', () => {
  it('installs under the exact catalog head with nullable marker columns and the delivery indexes', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.count).toBe(90);
    expect(catalog.head?.version).toBe(MIGRATION_090);

    await withSchema(async (pool) => {
      const history = (await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      )).rows.map((row) => row.version);
      expect(history).toHaveLength(90);
      expect(history.at(-1)).toBe(MIGRATION_090);
      expect(await runMigrations({
        migrationsDirectory, store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [] });

      const columns = await pool.query<{ column_name: string; is_nullable: string }>(
        `SELECT column_name, is_nullable
           FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'job_cards'
            AND column_name = ANY($1::text[])
          ORDER BY column_name`,
        [EVIDENCE_COLUMNS],
      );
      expect(columns.rows).toEqual([
        { column_name: 'delivery_evidence', is_nullable: 'YES' },
        { column_name: 'delivery_evidence_occurred_at', is_nullable: 'YES' },
        { column_name: 'delivery_evidence_recorded_at', is_nullable: 'YES' },
        { column_name: 'delivery_evidence_source', is_nullable: 'YES' },
        { column_name: 'delivery_predecessor_id', is_nullable: 'YES' },
      ]);

      const indexes = await pool.query<{ indexname: string; indexdef: string }>(
        `SELECT indexname, indexdef FROM pg_indexes
          WHERE schemaname = current_schema()
            AND indexname IN (
              'job_cards_one_open_or_completed_delivery_per_sale_idx',
              'job_cards_one_successor_per_delivery_idx',
              'job_cards_one_root_delivery_per_sale_idx'
            )
          ORDER BY indexname`,
      );
      expect(indexes.rows.map((row) => row.indexname)).toEqual([
        'job_cards_one_open_or_completed_delivery_per_sale_idx',
        'job_cards_one_root_delivery_per_sale_idx',
        'job_cards_one_successor_per_delivery_idx',
      ]);
      const root = indexes.rows.find((row) => row.indexname === 'job_cards_one_root_delivery_per_sale_idx')!;
      expect(root.indexdef).toContain('delivery_source_sale_id IS NOT NULL');
      expect(root.indexdef).toContain('delivery_predecessor_id IS NULL');
      const successor = indexes.rows.find((row) => row.indexname === 'job_cards_one_successor_per_delivery_idx')!;
      expect(successor.indexdef).toContain('delivery_predecessor_id IS NOT NULL');

      const evidenceCheck = await readCheckValues(pool, 'job_cards_delivery_evidence_shape_check');
      expect(evidenceCheck).toEqual(expect.arrayContaining([
        'DECLARED', 'UNVERIFIABLE', 'ITEM_DELIVERED', 'SUBMITTED',
        'LEGACY_DERIVED', 'LEGACY_UNVERIFIABLE', 'PRODUCT_DELIVERY',
      ]));

      const reasonCheck = await readCheckValues(pool, 'job_card_assignment_offers_opened_reason_check');
      expect(reasonCheck.sort()).toEqual([
        'APPROVE_FOLLOW_UP', 'CANCEL_REPLACEMENT', 'CREATE', 'FOLLOW_UP_CREATE',
        'OFFBOARDING_TRANSFER', 'PROPOSAL_ACCEPTED', 'REASSIGN', 'REOFFER',
        'RESCHEDULE', 'SALE_APPROVAL', 'SALE_DELIVERY_ATTEMPT',
      ]);
    });
  });

  it('rejects every half marker, wrong source pairing and non-delivery row (23514)', async () => {
    await withSchema(async (pool) => {
      const { organizationId, userId, customerId } = await insertOrgAndUser(pool);
      const saleId = await insertJob(pool, organizationId, userId, { type: 'SALE', status: 'NEW', customerId });
      const deliveryId = await insertLinkedDelivery(pool, organizationId, userId, saleId);
      const generalTaskId = await insertJob(pool, organizationId, userId, { type: 'GENERAL_TASK' });

      const invalid: Array<{ label: string; id: string; sql: string; values: unknown[] }> = [
        {
          label: 'evidence without source/recorded',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'DECLARED' WHERE id = $1`,
          values: [],
        },
        {
          label: 'source without evidence',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence_source = 'SUBMITTED' WHERE id = $1`,
          values: [],
        },
        {
          label: 'occurred_at without evidence',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence_occurred_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'recorded_at without evidence',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'DECLARED ITEM_DELIVERED without occurred_at',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'DECLARED',
                   delivery_evidence_source = 'ITEM_DELIVERED',
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'DECLARED with UNVERIFIABLE source',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'DECLARED',
                   delivery_evidence_source = 'LEGACY_UNVERIFIABLE',
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'UNVERIFIABLE with DECLARED source',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'UNVERIFIABLE',
                   delivery_evidence_source = 'LEGACY_DERIVED',
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'UNVERIFIABLE with occurred_at',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'UNVERIFIABLE',
                   delivery_evidence_source = 'LEGACY_UNVERIFIABLE',
                   delivery_evidence_occurred_at = NOW(),
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'unknown evidence value',
          id: deliveryId,
          sql: `UPDATE job_cards SET delivery_evidence = 'MAYBE',
                   delivery_evidence_source = 'SUBMITTED',
                   delivery_evidence_occurred_at = NOW(),
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
        {
          label: 'marker on a non-delivery card',
          id: generalTaskId,
          sql: `UPDATE job_cards SET delivery_evidence = 'DECLARED',
                   delivery_evidence_source = 'LEGACY_DERIVED',
                   delivery_evidence_recorded_at = NOW() WHERE id = $1`,
          values: [],
        },
      ];

      for (const testCase of invalid) {
        await expect(
          pool.query(testCase.sql, [testCase.id, ...testCase.values]),
          testCase.label,
        ).rejects.toMatchObject({ code: '23514' });
        await resetEvidence(pool, testCase.id);
      }

      const valid = [
        { evidence: 'DECLARED', source: 'ITEM_DELIVERED', occurred: true, recorded: true },
        { evidence: 'DECLARED', source: 'SUBMITTED', occurred: true, recorded: true },
        { evidence: 'DECLARED', source: 'LEGACY_DERIVED', occurred: false, recorded: true },
        { evidence: 'DECLARED', source: 'LEGACY_DERIVED', occurred: true, recorded: true },
        { evidence: 'UNVERIFIABLE', source: 'LEGACY_UNVERIFIABLE', occurred: false, recorded: true },
      ];
      for (const row of valid) {
        await pool.query(
          `UPDATE job_cards
              SET delivery_evidence = $2, delivery_evidence_source = $3,
                  delivery_evidence_occurred_at = CASE WHEN $4::boolean THEN NOW() ELSE NULL END,
                  delivery_evidence_recorded_at = CASE WHEN $5::boolean THEN NOW() ELSE NULL END
            WHERE id = $1`,
          [deliveryId, row.evidence, row.source, row.occurred, row.recorded],
        );
        const stored = (await pool.query<{
          delivery_evidence: string; delivery_evidence_source: string;
        }>('SELECT delivery_evidence, delivery_evidence_source FROM job_cards WHERE id = $1', [deliveryId])).rows[0];
        expect(stored).toEqual({
          delivery_evidence: row.evidence,
          delivery_evidence_source: row.source,
        });
        await resetEvidence(pool, deliveryId);
      }
    });
  });

  it('enforces predecessor shape, self and same-organization FK rules', async () => {
    await withSchema(async (pool) => {
      const { organizationId, userId, customerId } = await insertOrgAndUser(pool);
      const { organizationId: otherOrgId, userId: otherUserId } = await insertOrgAndUser(pool, 'Other org');
      const saleId = await insertJob(pool, organizationId, userId, { type: 'SALE', status: 'NEW', customerId });
      const deliveryId = await insertLinkedDelivery(pool, organizationId, userId, saleId);
      const predecessorId = await insertJob(pool, organizationId, userId, {
        type: 'PRODUCT_DELIVERY', status: 'NEW', title: 'Legacy predecessor',
      });
      const generalTaskId = await insertJob(pool, organizationId, userId, { type: 'GENERAL_TASK' });
      const unlinkedDeliveryId = await insertJob(pool, organizationId, userId, {
        type: 'PRODUCT_DELIVERY', status: 'NEW',
      });
      const foreignDeliveryId = await insertJob(pool, otherOrgId, otherUserId, {
        type: 'PRODUCT_DELIVERY', status: 'NEW',
      });

      await expect(pool.query(
        'UPDATE job_cards SET delivery_predecessor_id = $2 WHERE id = $1',
        [generalTaskId, predecessorId],
      )).rejects.toMatchObject({ code: '23514' });

      await expect(pool.query(
        'UPDATE job_cards SET delivery_predecessor_id = $2 WHERE id = $1',
        [unlinkedDeliveryId, predecessorId],
      )).rejects.toMatchObject({ code: '23514' });

      await expect(pool.query(
        'UPDATE job_cards SET delivery_predecessor_id = id WHERE id = $1',
        [deliveryId],
      )).rejects.toMatchObject({ code: '23514' });

      await expect(pool.query(
        'UPDATE job_cards SET delivery_predecessor_id = $2 WHERE id = $1',
        [deliveryId, foreignDeliveryId],
      )).rejects.toMatchObject({ code: '23503' });

      await pool.query(
        'UPDATE job_cards SET delivery_predecessor_id = $2 WHERE id = $1',
        [deliveryId, predecessorId],
      );
      const linked = (await pool.query<{ delivery_predecessor_id: string }>(
        'SELECT delivery_predecessor_id FROM job_cards WHERE id = $1', [deliveryId],
      )).rows[0]!;
      expect(linked.delivery_predecessor_id).toBe(predecessorId);
    });
  });

  it('enforces one root per sale and one successor per delivery in the forward shape', async () => {
    await withSchema(async (pool) => {
      const { organizationId, userId, customerId } = await insertOrgAndUser(pool);
      const saleId = await insertJob(pool, organizationId, userId, { type: 'SALE', status: 'NEW', customerId });
      const otherSaleId = await insertJob(pool, organizationId, userId, { type: 'SALE', status: 'NEW', customerId });
      // 079's open-or-completed one-per-sale index is stricter than the 078
      // root/successor indexes; drop it here so the forward uniqueness rules
      // are observable in this isolated schema.
      await pool.query('DROP INDEX job_cards_one_open_or_completed_delivery_per_sale_idx');

      const root = await insertLinkedDelivery(pool, organizationId, userId, saleId);
      await expect(insertLinkedDelivery(pool, organizationId, userId, saleId))
        .rejects.toMatchObject({ code: '23505' });

      const child = await insertLinkedDelivery(pool, organizationId, userId, saleId, root);
      expect(child).toBeTruthy();
      await expect(insertLinkedDelivery(pool, organizationId, userId, saleId, root))
        .rejects.toMatchObject({ code: '23505' });

      const secondRootOtherSale = await insertLinkedDelivery(pool, organizationId, userId, otherSaleId);
      expect(secondRootOtherSale).toBeTruthy();
      expect(secondRootOtherSale).not.toBe(child);
    });
  });

  it('upgrades an applied 077 database without rewriting existing rows and without DML', async () => {
    const previousDirectory = await migrationsUpTo(77);
    try {
      await withSchema(async (pool) => {
        await runMigrations({
          migrationsDirectory: previousDirectory, store: new PostgresMigrationStore(pool),
        });
        const historyBefore = (await pool.query<{ version: string }>(
          'SELECT version FROM schema_migrations ORDER BY version',
        )).rows.map((row) => row.version);
        expect(historyBefore).toHaveLength(77);
        expect(historyBefore.at(-1)).toBe('077_change_request_acknowledged_only');

        const { organizationId, userId, customerId } = await insertOrgAndUser(pool);
        const productId = await insertProduct(pool, organizationId);
        const saleId = await insertJob(pool, organizationId, userId, {
          type: 'SALE', status: 'NEW', title: 'Legacy sale', customerId,
        });
        // Pre-078 shape: no delivery_predecessor_id / marker columns yet.
        const deliveryId = (await pool.query<{ id: string }>(
          `INSERT INTO job_cards
             (organization_id, type, status, title, assigned_to, created_by,
              delivery_source_sale_id)
           VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Legacy delivery', $2, $2, $3)
           RETURNING id`,
          [organizationId, userId, saleId],
        )).rows[0]!.id;
        await pool.query(
          `INSERT INTO job_card_delivery_items
             (organization_id, job_card_id, product_id, product_name_snapshot,
              product_sku_snapshot, product_model_snapshot, delivery_purpose,
              delivered_at, quantity, unit)
           VALUES ($1, $2, $3, 'Legacy product', 'LEG-1', NULL, 'SALE', NOW(), 1, 'adet')`,
          [organizationId, deliveryId, productId],
        );
        await pool.query(
          `INSERT INTO job_card_activity_logs
             (organization_id, job_card_id, event_type, new_value)
           VALUES ($1, $2, 'DELIVERY_ITEM_ADDED', '{"itemId":"legacy","deliveredAt":"2026-01-01T00:00:00.000Z"}'::jsonb)`,
          [organizationId, deliveryId],
        );

        const rowsBefore = (await pool.query<{ row: Record<string, unknown> }>(
          `SELECT (to_jsonb(j) - 'delivery_predecessor_id' - 'delivery_evidence'
                   - 'delivery_evidence_source' - 'delivery_evidence_occurred_at'
                   - 'delivery_evidence_recorded_at' - 'data_class' - 'demo_dataset_id') AS row
             FROM job_cards j ORDER BY j.id`,
        )).rows.map((row) => row.row);
        const itemsBefore = (await pool.query<{ row: Record<string, unknown> }>(
          'SELECT to_jsonb(i) AS row FROM job_card_delivery_items i ORDER BY i.id',
        )).rows.map((row) => row.row);
        const activitiesBefore = (await pool.query<{ row: Record<string, unknown> }>(
          `SELECT (to_jsonb(a) - 'meeting_proposal_submission_id'
                   - 'meeting_proposal_previous_activity_id' - 'meeting_proposal_receipt_id') AS row
             FROM job_card_activity_logs a ORDER BY a.id`,
        )).rows.map((row) => row.row);
        const countsBefore = {
          jobCards: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_cards')).rows[0]!.n,
          items: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_card_delivery_items')).rows[0]!.n,
          activities: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_card_activity_logs')).rows[0]!.n,
        };

        const upgrade = await runMigrations({
          migrationsDirectory, store: new PostgresMigrationStore(pool),
        });
        expect(upgrade).toEqual({ appliedVersions: [MIGRATION_078, MIGRATION_079, MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });

        const rowsAfter = (await pool.query<{ row: Record<string, unknown> }>(
          `SELECT (to_jsonb(j) - 'delivery_predecessor_id' - 'delivery_evidence'
                   - 'delivery_evidence_source' - 'delivery_evidence_occurred_at'
                   - 'delivery_evidence_recorded_at' - 'data_class' - 'demo_dataset_id'
                   - 'retrospective_recorded_at' - 'outcome_origin_id' - 'legacy_field_approval') AS row
             FROM job_cards j ORDER BY j.id`,
        )).rows.map((row) => row.row);
        expect(rowsAfter).toEqual(rowsBefore);
        expect((await pool.query<{ row: Record<string, unknown> }>(
          'SELECT to_jsonb(i) AS row FROM job_card_delivery_items i ORDER BY i.id',
        )).rows.map((row) => row.row)).toEqual(itemsBefore);
        expect((await pool.query<{ row: Record<string, unknown> }>(
          `SELECT (to_jsonb(a) - 'meeting_proposal_submission_id'
                   - 'meeting_proposal_previous_activity_id' - 'meeting_proposal_receipt_id') AS row
             FROM job_card_activity_logs a ORDER BY a.id`,
        )).rows.map((row) => row.row)).toEqual(activitiesBefore);
        expect({
          jobCards: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_cards')).rows[0]!.n,
          items: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_card_delivery_items')).rows[0]!.n,
          activities: (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM job_card_activity_logs')).rows[0]!.n,
        }).toEqual(countsBefore);

        const unmarked = (await pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM job_cards
            WHERE type = 'PRODUCT_DELIVERY' AND delivery_evidence IS NULL`,
        )).rows[0]!.n;
        expect(unmarked).toBe(1);

        expect(await runMigrations({
          migrationsDirectory, store: new PostgresMigrationStore(pool),
        })).toEqual({ appliedVersions: [] });
      }, { migrate: false });
    } finally {
      await rm(previousDirectory, { recursive: true, force: true });
    }
  });

  it('accepts SALE_DELIVERY_ATTEMPT while keeping every 073 reason', async () => {
    await withSchema(async (pool) => {
      const { organizationId, userId } = await insertOrgAndUser(pool);
      for (const reason of ['CREATE', 'PROPOSAL_ACCEPTED', 'SALE_DELIVERY_ATTEMPT']) {
        const jobId = await insertJob(pool, organizationId, userId, { type: 'PRODUCT_DELIVERY' });
        await pool.query(
          `INSERT INTO job_card_assignment_offers
             (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
              opened_by, acceptance_due_at, state)
           VALUES ($1, $2, $3, NOW(), $4, $3, NOW() + INTERVAL '1 day', 'OPEN')`,
          [organizationId, jobId, userId, reason],
        );
      }
      const unknownReasonJobId = await insertJob(pool, organizationId, userId, {
        type: 'PRODUCT_DELIVERY',
      });
      await expect(pool.query(
        `INSERT INTO job_card_assignment_offers
           (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
            opened_by, acceptance_due_at, state)
         VALUES ($1, $2, $3, NOW(), 'NOT_A_REASON', $3, NOW() + INTERVAL '1 day', 'OPEN')`,
        [organizationId, unknownReasonJobId, userId],
      )).rejects.toMatchObject({ code: '23514' });
    });
  });
});
