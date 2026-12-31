import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Pool, type PoolClient } from 'pg';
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
 * - the abort is serialized against concurrent writers by its LOCK TABLE, so a
 *   DEMO row committed while the migration waits is counted;
 * - success drops the six classification columns, their checks/FKs/indexes,
 *   customers_duplicate_source_idx and both demo tables, recreates
 *   job_cards_sale_fields_check without the class predicate and never touches
 *   a row.
 *
 * Every assertion compares complete row content (not just counts): the abort
 * path must leave all eight locked tables, audit_events and the dependent
 * business children byte-identical, including data_class/demo_dataset_id.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const MIGRATION_075 = '075_installation_module_registry_widening';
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
const MIGRATION_APPLICATION_NAME = 'demo080-migration';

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

/**
 * Business children of the six roots. They carry no classification columns, so
 * 080 must leave them byte-identical in both the abort and the success path.
 *
 * `calendar_reminders` is seeded instead of `calendar_event_activity_logs`: one
 * INSERT satisfies every check (source = calendar_event_id XOR job_card_id,
 * PENDING with no lease fields) where the activity log needs an action enum,
 * a non-empty changed_fields array and a client_action_id.
 */
const DEPENDENT_TABLES = [
  'staff_profiles',
  'contacts',
  'job_card_activity_logs',
  'job_card_notes',
  'job_card_delivery_items',
  'job_card_meeting_details',
  'job_card_assignment_history',
  'conversation_participants',
  'messages',
  'conversation_user_states',
  'calendar_reminders',
] as const;

const AUDIT_EVENTS_TABLE = 'audit_events';

/** Every table 080 reads or drops, plus the business children of its roots. */
const ROW_TABLES = [
  ...PROTECTED_TABLES,
  ...DEMO_TABLES,
  AUDIT_EVENTS_TABLE,
  ...DEPENDENT_TABLES,
] as const;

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

/** Primary-key tuple (as JSON text) plus an md5 of the row content. */
type RowSnapshot = { key: string; hash: string };

type SchemaHelpers = {
  schema: string;
  createPool: (config?: {
    applicationName?: string;
    settings?: Record<string, string>;
  }) => Pool;
};

type Queryable = Pick<Pool, 'query'>;

async function withSchema(
  run: (pool: Pool, helpers: SchemaHelpers) => Promise<void>,
): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `demo080_${randomUUID().replaceAll('-', '')}`;
  const extraPools: Pool[] = [];
  const poolOptions = (settings: Record<string, string> = {}): string =>
    [
      `-c search_path=${schema},public`,
      ...Object.entries(settings).map(([name, value]) => `-c ${name}=${value}`),
    ].join(' ');
  const pool = new Pool({ connectionString: databaseUrl, options: poolOptions() });
  const helpers: SchemaHelpers = {
    schema,
    createPool: (config = {}) => {
      const created = new Pool({
        connectionString: databaseUrl,
        options: poolOptions(config.settings),
        application_name: config.applicationName,
        max: 4,
      });
      extraPools.push(created);
      return created;
    },
  };
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool, helpers);
  } finally {
    for (const extra of extraPools) {
      await extra.end();
    }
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

/** Isolated schema migrated to `number`; the guard tests use 075, the
 * production head when the installed guard bytes were reviewed. */
async function withSchemaAt(
  number: number,
  run: (pool: Pool, helpers: SchemaHelpers) => Promise<void>,
): Promise<void> {
  const previousDirectory = await migrationsUpTo(number);
  try {
    await withSchema(async (pool, helpers) => {
      await runMigrations({
        migrationsDirectory: previousDirectory,
        store: new PostgresMigrationStore(pool),
      });
      await run(pool, helpers);
    });
  } finally {
    await rm(previousDirectory, { recursive: true, force: true });
  }
}

/** Isolated schema migrated to 079, the last version before 080. */
async function withSchemaAt079(
  run: (pool: Pool, helpers: SchemaHelpers) => Promise<void>,
): Promise<void> {
  await withSchemaAt(79, run);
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

const primaryKeys = new Map<string, readonly string[]>();

/** Primary-key columns in key order; composite-key tables have no `id`. */
async function primaryKeyColumns(pool: Pool, table: string): Promise<readonly string[]> {
  const cached = primaryKeys.get(table);
  if (cached) {
    return cached;
  }
  const result = await pool.query<{ column_name: string }>(
    `SELECT a.attname AS column_name
       FROM pg_index i
      CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
      WHERE i.indrelid = $1::regclass
        AND i.indisprimary
      ORDER BY k.ord`,
    [table],
  );
  const columns = result.rows.map((row) => row.column_name);
  if (columns.length === 0) {
    throw new Error(`${table} has no primary key to key the snapshot on`);
  }
  primaryKeys.set(table, columns);
  return columns;
}

/**
 * Deterministic content snapshot: the primary-key tuple plus an md5 of the
 * whole row. `excludeDemoColumns` drops only data_class and demo_dataset_id
 * (a no-op for tables that never had them), so the same snapshot stays
 * comparable across 080.
 */
const ENG_ADDED_COLUMN_SUBTRACTIONS = [
  'detail_format', 'occurrence', 'typed_outcome', 'not_held_reason', 'other_explanation',
  'follow_up_intent', 'requested_channel', 'end_request_reason', 'preferred_at',
  'customer_confirmed_at', 'declaration_actor_id', 'declaration_customer_id',
  'declaration_contact_id', 'declaration_engagement_kind', 'declaration_at',
  'confirmed_effect_version', 'confirmed_effect_policy_version', 'confirmed_effect_signature',
  'open_submission_id', 'current_proposal_activity_id', 'required_card_type',
  'meeting_proposal_submission_id', 'meeting_proposal_previous_activity_id',
  'meeting_proposal_receipt_id',
].map((column) => ` - '${column}'`).join('');

async function snapshotRows(
  pool: Pool,
  tables: readonly string[],
  options: { excludeDemoColumns?: boolean } = {},
): Promise<Record<string, RowSnapshot[]>> {
  const snapshot: Record<string, RowSnapshot[]> = {};
  for (const table of tables) {
    const keyColumns = await primaryKeyColumns(pool, table);
    const key =
      keyColumns.length === 1
        ? `to_jsonb(t."${keyColumns[0]}")::text`
        : `jsonb_build_array(${keyColumns.map((column) => `t."${column}"`).join(', ')})::text`;
    const content = options.excludeDemoColumns
      ? `(to_jsonb(t) - 'data_class' - 'demo_dataset_id' - 'retrospective_recorded_at' - 'outcome_origin_id' - 'legacy_field_approval'${ENG_ADDED_COLUMN_SUBTRACTIONS})`
      : `(to_jsonb(t)${ENG_ADDED_COLUMN_SUBTRACTIONS})`;
    const result = await pool.query<RowSnapshot>(
      `SELECT ${key} AS key, md5((${content})::text) AS hash
         FROM ${table} t
        ORDER BY ${keyColumns.map((column) => `t."${column}"`).join(', ')}`,
    );
    snapshot[table] = result.rows;
  }
  return snapshot;
}

/** Complete row content, including data_class/demo_dataset_id. */
async function abortSnapshot(pool: Pool): Promise<Record<string, RowSnapshot[]>> {
  return snapshotRows(pool, ROW_TABLES);
}

/**
 * Success-path snapshot: the six roots without their two classification
 * columns (080 drops them, nothing else may change) and the full content of
 * every dependent table, including historical audit actor snapshots.
 */
async function successSnapshot(pool: Pool): Promise<Record<string, RowSnapshot[]>> {
  return {
    ...(await snapshotRows(pool, PROTECTED_TABLES, { excludeDemoColumns: true })),
    ...(await snapshotRows(pool, [...DEPENDENT_TABLES, AUDIT_EVENTS_TABLE])),
  };
}

type SnapshotDiff = { added: string[]; changed: string[]; missing: string[] };

function diffSnapshots(
  before: readonly RowSnapshot[],
  after: readonly RowSnapshot[],
): SnapshotDiff {
  const beforeHashes = new Map(before.map((row) => [row.key, row.hash]));
  const afterHashes = new Map(after.map((row) => [row.key, row.hash]));
  const added: string[] = [];
  const changed: string[] = [];
  const missing: string[] = [];
  for (const [key, hash] of afterHashes) {
    if (!beforeHashes.has(key)) {
      added.push(key);
    } else if (beforeHashes.get(key) !== hash) {
      changed.push(key);
    }
  }
  for (const key of beforeHashes.keys()) {
    if (!afterHashes.has(key)) {
      missing.push(key);
    }
  }
  return { added, changed, missing };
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
  pool: Queryable,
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

async function insertDemoUser(
  pool: Queryable,
  organizationId: string,
  datasetId: string,
  name: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO users
       (organization_id, name, email, password_hash, role, data_class, demo_dataset_id)
     VALUES ($1, $2, $3, 'test-hash', 'STAFF', 'DEMO', $4)
     RETURNING id`,
    [organizationId, name, `${randomUUID()}@demo080.test`, datasetId],
  )).rows[0]!.id;
}

async function insertDemoCustomer(
  pool: Pool,
  organizationId: string,
  datasetId: string,
  name: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO customers
       (organization_id, name, customer_type, status, data_class, demo_dataset_id)
     VALUES ($1, $2, 'clinic', 'active', 'DEMO', $3)
     RETURNING id`,
    [organizationId, name, datasetId],
  )).rows[0]!.id;
}

async function insertDemoProduct(
  pool: Pool,
  organizationId: string,
  datasetId: string,
  name: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO products (organization_id, name, sku, data_class, demo_dataset_id)
     VALUES ($1, $2, $3, 'DEMO', $4)
     RETURNING id`,
    [organizationId, name, `DEMO-${randomUUID()}`, datasetId],
  )).rows[0]!.id;
}

async function insertDemoJobCard(
  pool: Pool,
  organizationId: string,
  datasetId: string,
  customerId: string,
  userId: string,
  title: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, assigned_to, created_by,
        data_class, demo_dataset_id)
     VALUES ($1, 'GENERAL_TASK', 'NEW', $2, $3, $4, $4, 'DEMO', $5)
     RETURNING id`,
    [organizationId, title, customerId, userId, datasetId],
  )).rows[0]!.id;
}

async function insertDemoConversation(
  pool: Pool,
  organizationId: string,
  datasetId: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO conversations
       (organization_id, direct_key, context_type, data_class, demo_dataset_id)
     VALUES ($1, $2, 'GENERAL', 'DEMO', $3)
     RETURNING id`,
    [organizationId, `demo080-${randomUUID()}`, datasetId],
  )).rows[0]!.id;
}

async function insertDemoCalendarEvent(
  pool: Pool,
  organizationId: string,
  datasetId: string,
  userId: string,
): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO calendar_events
       (organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
        created_by, updated_by, data_class, demo_dataset_id)
     VALUES ($1, $2, 'Demo visit reminder', NOW() + INTERVAL '1 day',
             NOW() + INTERVAL '1 day 1 hour', 'Europe/Istanbul', $2, $2, 'DEMO', $3)
     RETURNING id`,
    [organizationId, userId, datasetId],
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
  cancelledDeliveryJobId: string;
  deliveryJobId: string;
  followUpJobId: string;
  conversationId: string;
  messageId: string;
  calendarEventId: string;
  reminderId: string;
};

/**
 * Small but realistic BUSINESS graph: people, CRM, a product, a visit -> sale
 * -> delivery-attempt chain, a follow-up child, messaging, calendar and the
 * append-only history rows. Every dependent table of 080's six roots is seeded
 * through the real 079 FKs and CHECKs so "unchanged" is never vacuous.
 */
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

  // First delivery attempt: cancelled, so it keeps the sale's root slot and
  // 079's live-attempt index does not count it.
  const cancelledDeliveryJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, delivery_source_sale_id,
        assigned_to, created_by, cancelled_at, cancelled_by, cancel_reason)
     VALUES ($1, 'PRODUCT_DELIVERY', 'CANCELLED', 'Fixture delivery attempt 1', $2, $3,
             $4, $5, NOW(), $5, 'Superseded by a second attempt')
     RETURNING id`,
    [organizationId, customerId, saleJobId, staffId, managerId],
  )).rows[0]!.id;

  // Second attempt: the live delivery, linked to the cancelled predecessor.
  const deliveryJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, delivery_source_sale_id,
        delivery_predecessor_id, assigned_to, created_by)
     VALUES ($1, 'PRODUCT_DELIVERY', 'NEW', 'Fixture delivery attempt 2', $2, $3, $4, $5, $6)
     RETURNING id`,
    [organizationId, customerId, saleJobId, cancelledDeliveryJobId, staffId, managerId],
  )).rows[0]!.id;

  const followUpJobId = (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, contact_id, engagement_kind,
        source_job_card_id, follow_up_instructions, assigned_to, created_by)
     VALUES ($1, 'SALES_MEETING', 'NEW', 'Fixture follow-up visit', $2, $3, 'FOLLOW_UP',
             $4, 'Call back after the implant fitting', $5, $6)
     RETURNING id`,
    [organizationId, customerId, contactId, visitJobId, staffId, managerId],
  )).rows[0]!.id;

  const conversationId = (await pool.query<{ id: string }>(
    `INSERT INTO conversations (organization_id, direct_key, context_type, job_id)
     VALUES ($1, $2, 'JOB', $3)
     RETURNING id`,
    [organizationId, `demo080-${randomUUID()}`, deliveryJobId],
  )).rows[0]!.id;

  const messageId = (await pool.query<{ id: string }>(
    `INSERT INTO messages (conversation_id, organization_id, sender_user_id, client_action_id, body)
     VALUES ($1, $2, $3, $4, 'Delivery confirmed for Tuesday')
     RETURNING id`,
    [conversationId, organizationId, staffId, `demo080-${randomUUID()}`],
  )).rows[0]!.id;

  for (const userId of [staffId, managerId]) {
    await pool.query(
      `INSERT INTO conversation_participants
         (conversation_id, user_id, organization_id, last_read_message_id)
       VALUES ($1, $2, $3, $4)`,
      [conversationId, userId, organizationId, messageId],
    );
  }

  await pool.query(
    `INSERT INTO conversation_user_states (organization_id, conversation_id, user_id)
     VALUES ($1, $2, $3)`,
    [organizationId, conversationId, staffId],
  );

  const calendarEventId = (await pool.query<{ id: string }>(
    `INSERT INTO calendar_events
       (organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
        created_by, updated_by)
     VALUES ($1, $2, 'Fixture visit reminder', NOW() + INTERVAL '1 day',
             NOW() + INTERVAL '1 day 1 hour', 'Europe/Istanbul', $3, $3)
     RETURNING id`,
    [organizationId, staffId, managerId],
  )).rows[0]!.id;

  const reminderId = (await pool.query<{ id: string }>(
    `INSERT INTO calendar_reminders
       (organization_id, calendar_event_id, recipient_user_id, remind_at, dedupe_key,
        next_attempt_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', $4, NOW() + INTERVAL '1 day')
     RETURNING id`,
    [organizationId, calendarEventId, staffId, `demo080-reminder-${randomUUID()}`],
  )).rows[0]!.id;

  const visitActivityId = (await pool.query<{ id: string }>(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type, new_value, client_action_id)
     VALUES ($1, $2, $3, 'JOB_CREATED', '{"status":"NEW"}'::jsonb, $4)
     RETURNING id`,
    [organizationId, visitJobId, staffId, `demo080-${randomUUID()}`],
  )).rows[0]!.id;

  const followUpActivityId = (await pool.query<{ id: string }>(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type, new_value, client_action_id)
     VALUES ($1, $2, $3, 'JOB_CREATED', '{"status":"NEW"}'::jsonb, $4)
     RETURNING id`,
    [organizationId, followUpJobId, managerId, `demo080-${randomUUID()}`],
  )).rows[0]!.id;

  await pool.query(
    `INSERT INTO job_card_notes
       (organization_id, job_card_id, author_id, note, record_version,
        author_name_snapshot, author_role_snapshot, workflow_stage, context, related_activity_id)
     VALUES ($1, $2, $3, 'Visit notes: fitting scheduled', 1,
             'Fixture Manager', 'MANAGER', 'NEW', 'GENERAL', $4)`,
    [organizationId, visitJobId, managerId, visitActivityId],
  );

  await pool.query(
    `INSERT INTO job_card_meeting_details
       (job_card_id, organization_id, meeting_at, outcome, meeting_summary, met_contact_id)
     VALUES ($1, $2, NOW() - INTERVAL '1 hour', 'POSITIVE',
             'Klinik agreed to a follow-up fitting visit', $3)`,
    [visitJobId, organizationId, contactId],
  );

  await pool.query(
    `INSERT INTO job_card_delivery_items
       (organization_id, job_card_id, product_id, delivery_purpose, delivered_at, quantity,
        unit, product_name_snapshot, product_sku_snapshot, sort_order)
     VALUES ($1, $2, $3, 'SALE', NOW(), 2, 'adet', 'Fixture Implant', 'FIX-001', 0)`,
    [organizationId, deliveryJobId, productId],
  );

  await pool.query(
    `INSERT INTO job_card_assignment_history
       (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source,
        changed_at, activity_id)
     VALUES ($1, $2, NULL, $3, $4, 'FOLLOW_UP_CREATE', NOW(), $5)`,
    [organizationId, followUpJobId, staffId, managerId, followUpActivityId],
  );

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
    cancelledDeliveryJobId,
    deliveryJobId,
    followUpJobId,
    conversationId,
    messageId,
    calendarEventId,
    reminderId,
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
 * A historical audit row whose actor user no longer exists: the live FK column
 * is NULL and only the snapshot keeps the attribution. 080 must keep both
 * attribution shapes untouched.
 */
async function insertHistoricalActorSnapshotAuditRow(
  pool: Pool,
  organizationId: string,
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_events
       (organization_id, actor_user_id, actor_user_id_snapshot, subject_type, subject_id,
        event_type, new_value)
     VALUES ($1, NULL, $2, 'USER', $3, 'USER_DELETED', '{"reason":"offboarded"}'::jsonb)`,
    [organizationId, randomUUID(), randomUUID()],
  );
}

async function actorSnapshotAuditRows(pool: Pool): Promise<number> {
  return (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM audit_events
      WHERE actor_user_id IS NULL AND actor_user_id_snapshot IS NOT NULL`,
  )).rows[0]!.n;
}

/**
 * Every compared table must actually carry rows before the migration runs,
 * otherwise "unchanged" would be satisfied by two empty snapshots.
 */
async function expectFixturePopulated(pool: Pool): Promise<void> {
  for (const table of [...PROTECTED_TABLES, ...DEPENDENT_TABLES, AUDIT_EVENTS_TABLE]) {
    expect(await rowCount(pool, table), table).toBeGreaterThan(0);
  }
  expect(await actorSnapshotAuditRows(pool)).toBe(1);
}

type MigrationRun = { applied: string[] } | { error: Error };

async function runCatalog(pool: Pool): Promise<MigrationRun> {
  return runMigrations({
    migrationsDirectory,
    store: new PostgresMigrationStore(pool),
  }).then(
    (result) => ({ applied: result.appliedVersions }),
    (error: unknown) => ({ error: error as Error }),
  );
}

function expectPreconditionFailure(
  run: MigrationRun,
  expected: { demoRoots: number; demoDatasets: number; purgeReceipts: number },
): void {
  if (!('error' in run)) {
    throw new Error('expected 080 to abort, but it applied');
  }
  expect(run.error).toBeInstanceOf(Error);
  const message = run.error.message;
  expect(message.startsWith('DEMO_RETIREMENT_PRECONDITION_FAILED')).toBe(true);
  expect(message).toContain(
    `demo_roots=${expected.demoRoots}, demo_datasets=${expected.demoDatasets}, purge_receipts=${expected.purgeReceipts}`,
  );
}

/** The failed migration leaves the 079 schema exactly in place. */
async function expectUntouched079Schema(pool: Pool): Promise<void> {
  expect(await currentHead(pool)).toBe(MIGRATION_079);
  expect(await rowCount(pool, 'schema_migrations')).toBe(79);
  expect(await demoColumnsInSchema(pool)).toHaveLength(12);
  expect(await demoTableNames(pool)).toEqual([...DEMO_TABLES]);
  expect(await existingConstraints(pool, DEMO_CONSTRAINTS)).toHaveLength(12);
  expect(await existingIndexes(pool, DEMO_INDEXES)).toHaveLength(DEMO_INDEXES.length);
}

/**
 * Runs the full catalog (only 080 is pending), asserts the fail-closed abort,
 * the untouched 079 schema and that every row of every table 080 reads is
 * byte-identical, classification columns included.
 */
async function expectPreconditionAbort(
  pool: Pool,
  expected: { demoRoots: number; demoDatasets: number; purgeReceipts: number },
): Promise<void> {
  const before = await abortSnapshot(pool);
  const run = await runCatalog(pool);
  expectPreconditionFailure(run, expected);
  await expectUntouched079Schema(pool);
  expect(await abortSnapshot(pool)).toEqual(before);
}

/**
 * Business graph and historical audit rows first, then the DEMO rows of one
 * abort case. Every compared table is populated before the migration runs.
 */
async function abortCase(
  expected: { demoRoots: number; demoDatasets: number; purgeReceipts: number },
  seed: (pool: Pool, graph: BusinessGraph) => Promise<void>,
): Promise<void> {
  await withSchemaAt079(async (pool) => {
    const graph = await insertBusinessGraph(pool);
    await insertHistoricalDemoAuditRows(pool, graph.organizationId, graph.adminId);
    await insertHistoricalActorSnapshotAuditRow(pool, graph.organizationId);
    await expectFixturePopulated(pool);
    await seed(pool, graph);
    await expectPreconditionAbort(pool, expected);
  });
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Waits until the migration's LOCK TABLE is provably blocked on `table`, so the
 * test can commit the writer only after the lock request is queued.
 */
async function waitForBlockedMigration(
  observer: Pool,
  schema: string,
  table: string,
  applicationName = MIGRATION_APPLICATION_NAME,
): Promise<void> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const result = await observer.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM pg_locks l
         JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE NOT l.granted
          AND a.application_name = $1
          AND l.locktype = 'relation'
          AND l.relation = $2::regclass`,
      [applicationName, `${schema}.${table}`],
    );
    if (result.rows[0]!.n > 0) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`080 never queued an ACCESS EXCLUSIVE lock on ${table}`);
    }
    await delay(50);
  }
}

describe.skipIf(!databaseUrl)('DEMO-RETIRE slice B migration 080', () => {
  it('retires the demo schema on a populated BUSINESS database without changing any row', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.count).toBe(90);
    expect(catalog.head?.version).toBe(MIGRATION_090);

    await withSchemaAt079(async (pool) => {
      const graph = await insertBusinessGraph(pool);
      await insertHistoricalDemoAuditRows(pool, graph.organizationId, graph.adminId);
      await insertHistoricalActorSnapshotAuditRow(pool, graph.organizationId);

      expect(await currentHead(pool)).toBe(MIGRATION_079);
      expect(await demoColumnsInSchema(pool)).toHaveLength(12);
      expect(await demoTableNames(pool)).toEqual([...DEMO_TABLES]);

      // The fixture must populate every compared table, otherwise "unchanged"
      // would be vacuous.
      await expectFixturePopulated(pool);
      expect(await rowCount(pool, 'users')).toBe(3);
      expect(await rowCount(pool, 'customers')).toBe(1);
      expect(await rowCount(pool, 'products')).toBe(1);
      expect(await rowCount(pool, 'job_cards')).toBe(5);
      expect(await rowCount(pool, 'conversations')).toBe(1);
      expect(await rowCount(pool, 'calendar_events')).toBe(1);
      expect(await rowCount(pool, 'demo_datasets')).toBe(0);
      expect(await rowCount(pool, 'demo_dataset_purge_operations')).toBe(0);

      const before = await successSnapshot(pool);

      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });

      // PK sets and content hashes without data_class/demo_dataset_id for the
      // six roots, full content for every dependent table and audit history.
      expect(await successSnapshot(pool)).toEqual(before);
      // The 088 discriminator has no 079 counterpart. Check it separately from the original row.
      expect((await pool.query('SELECT required_card_type FROM job_card_meeting_details')).rows)
        .toEqual([{ required_card_type: 'SALES_MEETING' }]);
      expect((await pool.query('SELECT 1 FROM job_cards WHERE outcome_origin_id IS NOT NULL')).rowCount).toBe(0);
      expect((await pool.query<{ event_type: string }>(
        `SELECT event_type
           FROM audit_events
          WHERE subject_type = 'DEMO_DATASET'
          ORDER BY event_type`,
      )).rows.map((row) => row.event_type)).toEqual([
        'DEMO_DATASET_CREATED',
        'DEMO_DATASET_PURGED',
      ]);
      expect(await actorSnapshotAuditRows(pool)).toBe(1);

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

      expect(await currentHead(pool)).toBe(MIGRATION_090);
      expect(await rowCount(pool, 'schema_migrations')).toBe(90);
    });
  });

  it('keeps every non-classification SALE predicate after 080', async () => {
    await withSchemaAt079(async (pool) => {
      const graph = await insertBusinessGraph(pool);
      expect(await runMigrations({
        migrationsDirectory,
        store: new PostgresMigrationStore(pool),
      })).toEqual({ appliedVersions: [MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });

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
      })).toEqual({ appliedVersions: [MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });

      expect(await demoColumnsInSchema(pool)).toEqual([]);
      expect(await demoTableNames(pool)).toEqual([]);
      expect(await currentHead(pool)).toBe(MIGRATION_090);
    });
  });

  it('keeps the demo_data deployment invariant readable on both schema sides', async () => {
    await withSchemaAt079(async (pool) => {
      const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
      const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'invariant');
      const demoStaffId = await insertDemoUser(pool, organizationId, datasetId, 'Demo Staff');
      const demoCustomerId = await insertDemoCustomer(
        pool,
        organizationId,
        datasetId,
        'Demo Klinik',
      );
      await insertDemoProduct(pool, organizationId, datasetId, 'Demo Product');
      await insertDemoJobCard(
        pool,
        organizationId,
        datasetId,
        demoCustomerId,
        demoStaffId,
        'Demo job',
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
      })).toEqual({ appliedVersions: [MIGRATION_080, MIGRATION_081, MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });
      expect(await demoTableNames(pool)).toEqual([]);
      const retired = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(retired.rows[0]).toMatchObject({
        organizations: '1', admins: '1', staff: '0', customers: '0', products: '0', jobs: '0',
        demo_data: '0',
      });
    });
  });

  /**
   * The R1 host transition pins the current deployment-db-guard.mjs bytes and
   * is only acceptable if its invariant SQL runs on the 075 production head.
   * This proves the legacy demo_data branch counts real 075 DEMO rows through
   * the columns 080 later drops, and returns 0 without them.
   */
  it('runs the deployment guard invariant SQL on the 075 production head schema', async () => {
    await withSchemaAt(75, async (pool) => {
      expect(await currentHead(pool)).toBe(MIGRATION_075);
      expect(await demoColumnsInSchema(pool)).toHaveLength(12);

      const empty = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(empty.rows).toHaveLength(1);
      expect(Object.keys(empty.rows[0]!).sort()).toEqual([...BUSINESS_INVARIANT_KEYS].sort());
      expect(empty.rows[0]).toMatchObject({
        organizations: '0', admins: '0', staff: '0', customers: '0', products: '0', jobs: '0',
        demo_data: '0',
      });

      const { organizationId, adminId } = await insertOrganizationWithAdmin(pool);
      const datasetId = await insertDemoDataset(pool, organizationId, adminId, 'guard-075');
      const demoStaffId = await insertDemoUser(pool, organizationId, datasetId, 'Demo Staff');
      const demoCustomerId = await insertDemoCustomer(
        pool,
        organizationId,
        datasetId,
        'Demo Klinik',
      );
      await insertDemoProduct(pool, organizationId, datasetId, 'Demo Product');
      await insertDemoJobCard(
        pool,
        organizationId,
        datasetId,
        demoCustomerId,
        demoStaffId,
        'Demo job',
      );

      const legacy = await pool.query(BUSINESS_DATA_INVARIANTS_SQL);
      expect(legacy.rows).toHaveLength(1);
      expect(Object.keys(legacy.rows[0]!).sort()).toEqual([...BUSINESS_INVARIANT_KEYS].sort());
      // one ACTIVE dataset plus one DEMO user, customer, product and job
      expect(legacy.rows[0]).toMatchObject({
        organizations: '1', admins: '1', staff: '0', customers: '1', products: '1', jobs: '1',
        demo_data: '5',
      });
    });
  });

  describe('precondition aborts', () => {
    it('aborts when one DEMO user points at one demo dataset', async () => {
      await abortCase({ demoRoots: 1, demoDatasets: 1, purgeReceipts: 0 }, async (pool, graph) => {
        const datasetId = await insertDemoDataset(
          pool,
          graph.organizationId,
          graph.adminId,
          'case-a',
        );
        await insertDemoUser(pool, graph.organizationId, datasetId, 'Demo Staff');
      });
    });

    it('aborts when DEMO customer, product and job roots exist', async () => {
      await abortCase({ demoRoots: 3, demoDatasets: 1, purgeReceipts: 0 }, async (pool, graph) => {
        const datasetId = await insertDemoDataset(
          pool,
          graph.organizationId,
          graph.adminId,
          'case-b',
        );
        const customerId = await insertDemoCustomer(
          pool,
          graph.organizationId,
          datasetId,
          'Demo Klinik',
        );
        await insertDemoProduct(pool, graph.organizationId, datasetId, 'Demo Product');
        await insertDemoJobCard(
          pool,
          graph.organizationId,
          datasetId,
          customerId,
          graph.staffId,
          'Demo job',
        );
      });
    });

    it('aborts when only a demo_datasets row exists', async () => {
      await abortCase({ demoRoots: 0, demoDatasets: 1, purgeReceipts: 0 }, async (pool, graph) => {
        await insertDemoDataset(pool, graph.organizationId, graph.adminId, 'case-c');
      });
    });

    it('aborts when only a COMPLETED purge receipt exists', async () => {
      await abortCase({ demoRoots: 0, demoDatasets: 0, purgeReceipts: 1 }, async (pool, graph) => {
        await pool.query(
          `INSERT INTO demo_dataset_purge_operations
             (organization_id, dataset_id, client_action_id, plan_hash,
              requested_by_user_id_snapshot, dataset_key, seed_version, status,
              response_body, completed_at)
           VALUES ($1, $2, $3, $4, $5, 'legacy-pilot', 'seed-v1', 'COMPLETED',
                   '{"operationId":"legacy"}'::jsonb, NOW())`,
          [graph.organizationId, randomUUID(), randomUUID(), 'a'.repeat(64), randomUUID()],
        );
      });
    });

    // 035's completion check requires a PROCESSING receipt to carry neither
    // response_body nor completed_at; 040 dropped the dataset FK, so no
    // demo_datasets row is needed.
    it('aborts when only a PROCESSING purge receipt exists', async () => {
      await abortCase({ demoRoots: 0, demoDatasets: 0, purgeReceipts: 1 }, async (pool, graph) => {
        await pool.query(
          `INSERT INTO demo_dataset_purge_operations
             (organization_id, dataset_id, client_action_id, plan_hash,
              requested_by_user_id_snapshot, dataset_key, seed_version)
           VALUES ($1, $2, $3, $4, $5, 'legacy-pilot', 'seed-v1')`,
          [graph.organizationId, randomUUID(), randomUUID(), 'b'.repeat(64), randomUUID()],
        );
      });
    });

    // Case 4e uses a conversation: it needs no timestamp columns.
    it('aborts when a DEMO conversation exists', async () => {
      await abortCase({ demoRoots: 1, demoDatasets: 1, purgeReceipts: 0 }, async (pool, graph) => {
        const datasetId = await insertDemoDataset(
          pool,
          graph.organizationId,
          graph.adminId,
          'case-e',
        );
        await insertDemoConversation(pool, graph.organizationId, datasetId);
      });
    });

    it('aborts when a DEMO calendar event exists', async () => {
      await abortCase({ demoRoots: 1, demoDatasets: 1, purgeReceipts: 0 }, async (pool, graph) => {
        const datasetId = await insertDemoDataset(
          pool,
          graph.organizationId,
          graph.adminId,
          'case-f',
        );
        await insertDemoCalendarEvent(pool, graph.organizationId, datasetId, graph.staffId);
      });
    });
  });

  /**
   * LOCK TABLE ... ACCESS EXCLUSIVE is the serialization point: a DEMO row
   * committed by a concurrent writer while the migration waits is counted by
   * the zero-check, so the migration aborts instead of retiring a schema that
   * just became demo-bearing. Lock/statement timeouts keep the test bounded.
   */
  it('waits for a concurrent DEMO writer and counts the row it commits', async () => {
    await withSchemaAt079(async (pool, helpers) => {
      const graph = await insertBusinessGraph(pool);
      await insertHistoricalDemoAuditRows(pool, graph.organizationId, graph.adminId);
      await insertHistoricalActorSnapshotAuditRow(pool, graph.organizationId);
      await expectFixturePopulated(pool);
      const before = await abortSnapshot(pool);

      const migrationPool = helpers.createPool({
        applicationName: MIGRATION_APPLICATION_NAME,
        settings: { lock_timeout: '20s', statement_timeout: '60s' },
      });

      const writer: PoolClient = await pool.connect();
      let writerCommitted = false;
      try {
        await writer.query('BEGIN');
        // Uncommitted DEMO registry row plus its DEMO root: until COMMIT the
        // database holds no demo data at all.
        const datasetId = await insertDemoDataset(
          writer,
          graph.organizationId,
          graph.adminId,
          'case-lock',
        );
        const demoUserId = await insertDemoUser(
          writer,
          graph.organizationId,
          datasetId,
          'Concurrent Demo Staff',
        );

        const migration = runCatalog(migrationPool);
        await waitForBlockedMigration(pool, helpers.schema, 'users');
        // Still waiting on the writer's row lock: nothing is applied yet.
        expect(await currentHead(pool)).toBe(MIGRATION_079);
        expect(await demoColumnsInSchema(pool)).toHaveLength(12);

        await writer.query('COMMIT');
        writerCommitted = true;

        const run = await migration;
        expectPreconditionFailure(run, {
          demoRoots: 1,
          demoDatasets: 1,
          purgeReceipts: 0,
        });

        await expectUntouched079Schema(pool);

        const after = await abortSnapshot(pool);
        for (const table of ROW_TABLES) {
          const diff = diffSnapshots(before[table]!, after[table]!);
          expect(diff.missing, `${table} lost rows`).toEqual([]);
          expect(diff.changed, `${table} changed rows`).toEqual([]);
          // The only new rows are the writer's committed DEMO dataset and user.
          const expectedAdded = table === 'users' || table === 'demo_datasets' ? 1 : 0;
          expect(diff.added, `${table} added rows`).toHaveLength(expectedAdded);
        }

        const committed = await pool.query<{
          id: string;
          data_class: string;
          demo_dataset_id: string;
        }>(
          'SELECT id, data_class, demo_dataset_id FROM users WHERE id = $1',
          [demoUserId],
        );
        expect(committed.rows).toEqual([
          { id: demoUserId, data_class: 'DEMO', demo_dataset_id: datasetId },
        ]);
        expect(await rowCount(pool, 'users')).toBe(4);
        expect(await rowCount(pool, 'demo_datasets')).toBe(1);
      } finally {
        if (!writerCommitted) {
          await writer.query('ROLLBACK').catch(() => undefined);
        }
        writer.release();
      }
    });
  });
});
