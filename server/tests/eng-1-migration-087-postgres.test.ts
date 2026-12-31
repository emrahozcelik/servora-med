import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client, Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';

/**
 * ENG-1 physical history schema — migration `087_eng_meeting_history`.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-A2.1-fiziksel-sema-ve-restore.md
 * §2, §3, §4.1, §7.2, §9, §11 (PG01-PG04, proposal tip, evidence immutability,
 * V3 interplay). Guard failures are asserted by SQLSTATE + message prefix, never
 * by generated constraint names. V5b-only ACL/role cases are NOT RUN here.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));
const MIGRATION_086 = '086_outcome_followup_withdrawal';
const MIGRATION_087 = '087_eng_meeting_history';
const MIGRATION_089 = '089_callback_source_evidence';
const MIGRATION_090 = '090_eng_visit_ledger';
const MIGRATION_088 = '088_eng_declaration_guard';

const T = {
  accepted: '2026-12-01T08:30:00.000Z',
  started: '2026-12-01T09:00:00.000Z',
  meeting: '2026-12-01T09:15:00.000Z',
  declaration: '2026-12-01T09:20:00.000Z',
  submitted: '2026-12-01T10:00:00.000Z',
  intentReserved: '2026-12-01T09:59:00.000Z',
  intentExpires: '2026-12-01T10:04:00.000Z',
  intentCompleted: '2026-12-01T10:00:05.000Z',
  receiptCompleted: '2026-12-01T10:00:06.000Z',
  resolved: '2026-12-01T11:00:00.000Z',
} as const;

const DETAIL_NEW_COLUMNS = [
  'detail_format', 'occurrence', 'typed_outcome', 'not_held_reason', 'other_explanation',
  'follow_up_intent', 'requested_channel', 'end_request_reason', 'preferred_at',
  'customer_confirmed_at', 'declaration_actor_id', 'declaration_customer_id',
  'declaration_contact_id', 'declaration_engagement_kind', 'declaration_at',
  'confirmed_effect_version', 'confirmed_effect_policy_version', 'confirmed_effect_signature',
  'open_submission_id', 'current_proposal_activity_id',
] as const;

const ACTIVITY_NEW_COLUMNS = [
  'meeting_proposal_submission_id', 'meeting_proposal_previous_activity_id',
  'meeting_proposal_receipt_id',
] as const;

type Row = Record<string, unknown>;
type GuardName =
  | 'ENG_OPEN_SUBMISSION_CONFLICT'
  | 'ENG_RESOLUTION_TARGET_MISMATCH'
  | 'ENG_PROPOSAL_TIP_MISMATCH'
  | 'ENG_EVIDENCE_IMMUTABLE'
  | 'ENG_RESOLUTION_DELETE_REQUIRES_SUBMISSION'
  | 'ENG_SLOT_PAIR_INVALID';

async function withSchema(run: (pool: Pool, schema: string) => Promise<void>): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `eng1_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool, schema);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

/**
 * Isolated schema migrated to the repository head. Fixtures and guard routines
 * live in this schema and are dropped with it, so no row reaches the shared
 * public schema (other suites rely on it, e.g. the empty-users bootstrap test).
 */
async function withMigratedSchema(run: (pool: Pool, schema: string) => Promise<void>): Promise<void> {
  await withSchema(async (pool, schema) => {
    await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
    await run(pool, schema);
  });
}

async function copyMigrationPrefix(targetDir: string, through = 86): Promise<void> {
  for (const filename of (await readdir(migrationsDirectory)).filter(
    (name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= through,
  )) {
    await copyFile(path.join(migrationsDirectory, filename), path.join(targetDir, filename));
  }
}

function buildInsert(columns: Row): string {
  const names = Object.keys(columns);
  return `(${names.join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`;
}

async function insertRow(pool: Pick<Pool, 'query'>, table: string, columns: Row): Promise<string> {
  const result = await pool.query<{ id: string }>(
    `INSERT INTO ${table} ${buildInsert(columns)} RETURNING id`, Object.values(columns),
  );
  return result.rows[0]!.id;
}

function omit(row: Row, keys: readonly string[]): Row {
  const copy = { ...row };
  for (const key of keys) delete copy[key];
  return copy;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

async function expectCheck(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(() => null, (reason) => reason as { code?: string; message?: string });
  expect(error, 'expected a CHECK rejection').not.toBeNull();
  expect(error!.code).toBe('23514');
  expect(error!.message).toMatch(/violates check constraint/);
}

async function expectGuard(promise: Promise<unknown>, name: GuardName, code: '23514' | '23505' = '23514'): Promise<void> {
  const error = await promise.then(() => null, (reason) => reason as { code?: string; message?: string });
  expect(error, `expected ${name}`).not.toBeNull();
  expect(error!.code).toBe(code);
  expect(error!.message).toMatch(new RegExp(`^${name}`));
}

async function expectForeignKey(promise: Promise<unknown>): Promise<void> {
  const error = await promise.then(() => null, (reason) => reason as { code?: string; message?: string });
  expect(error, 'expected a foreign key rejection').not.toBeNull();
  expect(error!.code).toBe('23503');
  expect(error!.message).toMatch(/violates foreign key constraint/);
}

type Fixture = {
  org: string; manager: string; staff: string; admin: string;
  customer: string; contact: string; otherContact: string;
  otherOrg: string; otherUser: string; otherCustomer: string; otherContactOfOtherOrg: string;
  label: string;
};

async function createFixture(pool: Pool, label = 'ENG1'): Promise<Fixture> {
  const org = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'Europe/Istanbul') RETURNING id`, [`${label} Org`],
  )).rows[0]!.id;
  const user = async (organizationId: string, role: string) => (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, $2, $3, 'test-hash', $4) RETURNING id`,
    [organizationId, `${label} ${role}`, `${randomUUID()}@eng1.test`, role],
  )).rows[0]!.id;
  const manager = await user(org, 'MANAGER');
  const staff = await user(org, 'STAFF');
  const admin = await user(org, 'ADMIN');
  const customer = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`, [org, `${label} Klinik`],
  )).rows[0]!.id;
  const contact = (await pool.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name, title)
     VALUES ($1, $2, $3, 'Başhekim') RETURNING id`, [org, customer, `${label} Dr. A`],
  )).rows[0]!.id;
  const otherContact = (await pool.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name, title)
     VALUES ($1, $2, $3, 'Uzman') RETURNING id`, [org, customer, `${label} Dr. B`],
  )).rows[0]!.id;

  const otherOrg = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'UTC') RETURNING id`, [`${label} Other Org`],
  )).rows[0]!.id;
  const otherUser = await user(otherOrg, 'STAFF');
  const otherCustomer = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`, [otherOrg, `${label} Other Klinik`],
  )).rows[0]!.id;
  const otherContactOfOtherOrg = (await pool.query<{ id: string }>(
    `INSERT INTO contacts (organization_id, customer_id, name)
     VALUES ($1, $2, $3) RETURNING id`, [otherOrg, otherCustomer, `${label} Other Dr.`],
  )).rows[0]!.id;

  return {
    org, manager, staff, admin, customer, contact, otherContact,
    otherOrg, otherUser, otherCustomer, otherContactOfOtherOrg, label,
  };
}

async function createCard(
  pool: Pool, fixture: Fixture,
  input: { type?: 'SALES_MEETING' | 'GENERAL_TASK'; status?: string; startedAt?: string | null } = {},
): Promise<string> {
  const type = input.type ?? 'SALES_MEETING';
  const status = input.status ?? 'IN_PROGRESS';
  const accepted = status !== 'NEW';
  const startedAt = input.startedAt === undefined ? T.started : input.startedAt;
  return insertRow(pool, 'job_cards', {
    organization_id: fixture.org, type, status, title: `${fixture.label} ${type}`,
    assigned_to: fixture.staff, created_by: fixture.manager, customer_id: fixture.customer,
    contact_id: type === 'SALES_MEETING' ? fixture.contact : null,
    engagement_kind: type === 'SALES_MEETING' ? 'CUSTOMER_VISIT' : null,
    accepted_at: accepted ? T.accepted : null,
    accepted_by: accepted ? fixture.staff : null,
    started_at: startedAt,
  });
}

async function createDetail(pool: Pool, fixture: Fixture, cardId: string, overrides: Row = {}): Promise<void> {
  const columns: Row = { job_card_id: cardId, organization_id: fixture.org, ...overrides };
  const names = Object.keys(columns);
  const placeholders = names.map((_, index) => `$${index + 1}`).join(', ');
  await pool.query(`INSERT INTO job_card_meeting_details (${names.join(', ')}) VALUES (${placeholders})`,
    Object.values(columns));
}

async function createActivity(
  pool: Pool, fixture: Fixture, cardId: string, eventType = 'MEETING_DETAILS_UPDATED', overrides: Row = {},
): Promise<string> {
  return insertRow(pool, 'job_card_activity_logs', {
    organization_id: fixture.org, job_card_id: cardId, actor_id: fixture.staff,
    event_type: eventType, created_at: T.meeting, ...overrides,
  });
}

async function createIntent(pool: Pool, fixture: Fixture, cardId: string, overrides: Row = {}): Promise<string> {
  return insertRow(pool, 'job_card_lifecycle_intents', {
    organization_id: fixture.org, job_card_id: cardId, user_id: fixture.staff,
    client_action_id: randomUUID(), operation_key: 'SUBMIT_FOR_APPROVAL',
    command: 'SUBMIT_FOR_APPROVAL', expected_version: 1, state: 'COMPLETED',
    reserved_at: T.intentReserved, expires_at: T.intentExpires, completed_at: T.intentCompleted,
    ...overrides,
  });
}

async function createReceipt(pool: Pool, fixture: Fixture, overrides: Row = {}): Promise<string> {
  return insertRow(pool, 'processed_actions', {
    organization_id: fixture.org, user_id: fixture.staff, client_action_id: randomUUID(),
    operation_key: 'SUBMIT_FOR_APPROVAL', status: 'completed', status_code: 200,
    response_body: '{"ok":true}', completed_at: T.receiptCompleted, ...overrides,
  });
}

type SubmissionSource = {
  cardId: string; submitActivityId: string; submitIntentId: string; submitReceiptId: string;
};

/** A second, distinct submit source on an existing card (same card, new activity/intent/receipt). */
async function nextSubmissionSource(pool: Pool, fixture: Fixture, cardId: string): Promise<SubmissionSource> {
  const submitActivityId = await createActivity(pool, fixture, cardId, 'JOB_SUBMITTED_FOR_APPROVAL');
  const submitIntentId = await createIntent(pool, fixture, cardId);
  const submitReceiptId = await createReceipt(pool, fixture);
  return { cardId, submitActivityId, submitIntentId, submitReceiptId };
}

async function submissionSource(pool: Pool, fixture: Fixture, detailOverrides: Row = {}): Promise<SubmissionSource> {
  const cardId = await createCard(pool, fixture);
  await createDetail(pool, fixture, cardId, detailOverrides);
  const submitActivityId = await createActivity(pool, fixture, cardId, 'JOB_SUBMITTED_FOR_APPROVAL');
  const submitIntentId = await createIntent(pool, fixture, cardId);
  const submitReceiptId = await createReceipt(pool, fixture);
  return { cardId, submitActivityId, submitIntentId, submitReceiptId };
}

function typedHeldSubmission(fixture: Fixture, source: SubmissionSource, overrides: Row = {}): Row {
  return {
    organization_id: fixture.org, job_card_id: source.cardId, submitted_by: fixture.staff,
    assigned_to_at_submit: fixture.staff, previous_version: 1, submitted_version: 2,
    submitted_at: T.submitted, submit_actor_role: 'STAFF',
    submit_activity_id: source.submitActivityId, submit_intent_id: source.submitIntentId,
    submit_receipt_id: source.submitReceiptId, snapshot_version: 1, source: 'TYPED',
    validation_policy_version: 1, validation_branch: 'TYPED_HELD',
    customer_id: fixture.customer, engagement_kind: 'CUSTOMER_VISIT', planned_contact_id: fixture.contact,
    meeting_at: T.meeting, meeting_summary: 'Görüşme yapıldı ve ihtiyaçlar dinlendi.',
    met_contact_id: fixture.contact, met_contact_name: 'Dr. ENG1', met_contact_title: 'Başhekim',
    occurrence: 'HELD', typed_outcome: 'INTERESTED', follow_up_intent: 'NO_ADDITIONAL_FOLLOW_UP',
    declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
    declaration_contact_id: fixture.contact, declaration_engagement_kind: 'CUSTOMER_VISIT',
    declaration_at: T.declaration,
    ...overrides,
  };
}

function typedNotHeldSubmission(fixture: Fixture, source: SubmissionSource, overrides: Row = {}): Row {
  return typedHeldSubmission(fixture, source, {
    validation_branch: 'TYPED_NOT_HELD', occurrence: 'NOT_HELD', typed_outcome: null,
    not_held_reason: 'CONTACT_BUSY', meeting_at: null, met_contact_id: null,
    met_contact_name: null, met_contact_title: null, meeting_summary: 'Görüşme gerçekleşmedi.',
    ...overrides,
  });
}

function legacyWithTimeSubmission(fixture: Fixture, source: SubmissionSource, overrides: Row = {}): Row {
  return typedHeldSubmission(fixture, source, {
    source: 'LEGACY', validation_branch: 'LEGACY_WITH_TIME', legacy_outcome: 'POSITIVE',
    legacy_unsuccessful_reason_code: null, occurrence: null, typed_outcome: null, not_held_reason: null,
    other_explanation: null, follow_up_intent: null, requested_channel: null, end_request_reason: null,
    preferred_at: null, customer_confirmed_at: null, declaration_actor_id: null,
    declaration_customer_id: null, declaration_contact_id: null, declaration_engagement_kind: null,
    declaration_at: null,
    ...overrides,
  });
}

function legacyJob010Submission(fixture: Fixture, source: SubmissionSource, overrides: Row = {}): Row {
  return legacyWithTimeSubmission(fixture, source, {
    validation_branch: 'LEGACY_JOB010_2A', meeting_at: null, legacy_next_follow_up_at: null,
    legacy_outcome: 'FOLLOW_UP_REQUIRED', legacy_unsuccessful_reason_code: 'CONTACT_NOT_AVAILABLE',
    ...overrides,
  });
}

async function insertSubmission(pool: Pool, columns: Row): Promise<string> {
  return insertRow(pool, 'job_card_meeting_submissions', columns);
}

type ResolutionSource = SubmissionSource & {
  submissionId: string; submissionVersion: number; tipActivityId: string;
  resolutionActivityId: string; resolutionIntentId: string; resolutionReceiptId: string;
};

async function resolutionSource(pool: Pool, fixture: Fixture, detailOverrides: Row = {}): Promise<ResolutionSource> {
  const source = await submissionSource(pool, fixture, detailOverrides);
  const submissionId = await insertSubmission(pool, typedHeldSubmission(fixture, source));
  const resolutionActivityId = await createActivity(pool, fixture, source.cardId, 'JOB_APPROVED');
  const resolutionIntentId = await createIntent(pool, fixture, source.cardId);
  const resolutionReceiptId = await createReceipt(pool, fixture);
  return {
    ...source, submissionId, submissionVersion: 2, tipActivityId: source.submitActivityId,
    resolutionActivityId, resolutionIntentId, resolutionReceiptId,
  };
}

function resolutionColumns(
  fixture: Fixture, source: ResolutionSource, kind: string, overrides: Row = {},
): Row {
  const common: Row = {
    organization_id: fixture.org, job_card_id: source.cardId, submission_id: source.submissionId,
    resolved_by: fixture.manager, resolution_version: 1, resolution_kind: kind,
    resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: source.submissionVersion,
    resolved_version: source.submissionVersion + 1, proposal_tip_activity_id: source.tipActivityId,
    resolution_activity_id: source.resolutionActivityId,
    resolution_receipt_id: source.resolutionReceiptId,
    resolution_intent_id: source.resolutionIntentId,
  };
  if (kind === 'APPROVE') {
    return {
      ...common, decision_kind: 'LEGACY_APPROVAL', proposal_change_evidence: '[]',
      proposal_preserved: false, preapproval_operational_change: false,
      manager_adjusted: false, system_rescheduled: false, ...overrides,
    };
  }
  const base: Row = { ...common };
  if (kind === 'REQUEST_REVISION' || kind === 'CANCEL') base.reason = 'Komut gerekçesi';
  if (kind === 'INVALIDATE') {
    base.resolver_role = 'ADMIN';
    base.resolved_by = fixture.admin;
    base.resolution_intent_id = null;
    base.invalidation_reason_code = 'DUPLICATE';
  }
  return { ...base, ...overrides };
}

async function insertResolution(pool: Pool, columns: Row): Promise<string> {
  return insertRow(pool, 'job_card_meeting_submission_resolutions', columns);
}

async function session(options: string): Promise<Client> {
  const client = new Client({ connectionString: databaseUrl, options: `-c search_path=${options},public` });
  await client.connect();
  return client;
}

async function waitUntilBlocked(pool: Pool, pid: number): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const result = await pool.query<{ blocked: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type=\'Lock\') AS blocked', [pid],
    );
    if (result.rows[0]?.blocked) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('session never blocked');
}

async function walk(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full));
    else if (entry.isFile() && entry.name.endsWith('.ts')) files.push(full);
  }
  return files;
}

describe.skipIf(!databaseUrl)('ENG meeting history migration 087', () => {
  it('PG01 clean installs 087 with the exact ledger, nullable new columns and empty history tables', async () => {
    await withSchema(async (pool) => {
      const catalog = await loadMigrationCatalog(migrationsDirectory);
      const applied = await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
      const versions = catalog.entries.map(({ version }) => version);
      expect(applied.appliedVersions).toEqual(versions);
      expect(applied.appliedVersions.at(-1)).toBe(MIGRATION_090);
      const ledger = await pool.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version');
      expect(ledger.rows.map(({ version }) => version)).toEqual(versions);
      expect(await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) }))
        .toEqual({ appliedVersions: [] });

      const columns = await pool.query<{ table_name: string; column_name: string; is_nullable: string; column_default: string | null }>(`
        SELECT table_name, column_name, is_nullable, column_default
        FROM information_schema.columns
        WHERE table_schema=current_schema() AND (
          (table_name='job_card_meeting_details' AND column_name=ANY($1::text[]))
          OR (table_name='job_card_activity_logs' AND column_name=ANY($2::text[])))
        ORDER BY table_name, column_name
      `, [DETAIL_NEW_COLUMNS, ACTIVITY_NEW_COLUMNS]);
      expect(columns.rows).toHaveLength(DETAIL_NEW_COLUMNS.length + ACTIVITY_NEW_COLUMNS.length);
      for (const column of columns.rows) {
        expect(column).toMatchObject({ is_nullable: 'YES', column_default: null });
      }
      for (const table of ['job_card_meeting_submissions', 'job_card_meeting_submission_resolutions']) {
        const count = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
        expect(count.rows).toEqual([{ n: 0 }]);
      }

      // The legacy writer leaves 087 fields NULL. Only the 088 discriminator defaults.
      const fixture = await createFixture(pool, 'PG01');
      const source = await submissionSource(pool, fixture, {
        meeting_at: T.meeting, outcome: 'POSITIVE', meeting_summary: 'Legacy görüşme özeti',
      });
      const detail = await pool.query<Row>('SELECT * FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId]);
      for (const column of DETAIL_NEW_COLUMNS) expect(detail.rows[0]![column]).toBeNull();
      expect(detail.rows[0]!.required_card_type).toBe('SALES_MEETING');
      const activity = await pool.query<Row>('SELECT * FROM job_card_activity_logs WHERE id=$1', [source.submitActivityId]);
      for (const column of ACTIVITY_NEW_COLUMNS) expect(activity.rows[0]![column]).toBeNull();
    });
  }, 180_000);

  it('PG01 upgrades an applied 086 database without touching rows and keeps V3 and the 082 PM CHECK intact', async () => {
    const admin = new Pool({ connectionString: databaseUrl });
    const schema = `eng1_up_${randomUUID().replaceAll('-', '')}`;
    const legacyDir = await mkdtemp(path.join(tmpdir(), 'eng1-086-'));
    let pool: Pool | null = null;
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
      await copyMigrationPrefix(legacyDir);
      const store = new PostgresMigrationStore(pool);
      expect((await runMigrations({ migrationsDirectory: legacyDir, store })).appliedVersions.at(-1))
        .toBe(MIGRATION_086);

      const fixture = await createFixture(pool, 'PG01U');
      const source = await submissionSource(pool, fixture, {
        meeting_at: T.meeting, outcome: 'POSITIVE', meeting_summary: 'Yükseltme öncesi görüşme',
      });
      const beforeDetail = (await pool.query<Row>(
        'SELECT *, xmin::text AS xmin FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId],
      )).rows[0]!;
      const beforeActivity = (await pool.query<Row>(
        'SELECT *, xmin::text AS xmin FROM job_card_activity_logs WHERE id=$1', [source.submitActivityId],
      )).rows[0]!;

      expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: [MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });
      expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: [] });

      const afterDetail = (await pool.query<Row>(
        'SELECT *, xmin::text AS xmin FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId],
      )).rows[0]!;
      expect(omit(afterDetail, DETAIL_NEW_COLUMNS)).toEqual({ ...beforeDetail, required_card_type: 'SALES_MEETING' });
      for (const column of DETAIL_NEW_COLUMNS) expect(afterDetail[column]).toBeNull();
      const afterActivity = (await pool.query<Row>(
        'SELECT *, xmin::text AS xmin FROM job_card_activity_logs WHERE id=$1', [source.submitActivityId],
      )).rows[0]!;
      expect(omit(afterActivity, ACTIVITY_NEW_COLUMNS)).toEqual(beforeActivity);
      for (const column of ACTIVITY_NEW_COLUMNS) expect(afterActivity[column]).toBeNull();
      for (const table of ['job_card_meeting_submissions', 'job_card_meeting_submission_resolutions']) {
        expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows).toEqual([{ n: 0 }]);
      }

      // V3 regression: the deferred outcome-review commit guard still rejects
      // an unverified retrospective (PM) completion, and the 082 CHECK is unchanged.
      // A plain started completion needs no field verification under V3.
      await expect(pool.query(`
        INSERT INTO job_cards (organization_id, type, status, title, assigned_to, created_by, customer_id,
          engagement_kind, accepted_at, accepted_by, retrospective_recorded_at, staff_completed_at, staff_completed_by,
          manager_approved_at, manager_approved_by)
        VALUES ($1,'SALES_MEETING','COMPLETED',$2,$3,$4,$5,'CUSTOMER_VISIT',$6,$3,$7,$8,$3,$9,$4)
      `, [fixture.org, 'PG01 unverified', fixture.staff, fixture.manager, fixture.customer,
        T.accepted, T.started, T.submitted, T.resolved])).rejects.toThrow(/FIELD_VERIFICATION_REQUIRED/);

      const general = await createCard(pool, fixture, { type: 'GENERAL_TASK' });
      await expectCheck(pool.query(
        'UPDATE job_cards SET retrospective_recorded_at=$2 WHERE id=$1', [general, T.submitted],
      ));
    } finally {
      await pool?.end();
      await rm(legacyDir, { recursive: true, force: true });
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
  }, 180_000);

  it('PG02 accepts every valid submission validation branch and a complete A/sale/confirmation row', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02A');

      const held = await submissionSource(pool, fixture, { meeting_at: T.meeting, outcome: 'POSITIVE', meeting_summary: 'Tipli görüşme' });
      const heldId = await insertSubmission(pool, typedHeldSubmission(fixture, held));
      await expect(pool.query('SELECT open_submission_id, current_proposal_activity_id FROM job_card_meeting_details WHERE job_card_id=$1', [held.cardId]))
        .resolves.toMatchObject({ rows: [{ open_submission_id: heldId, current_proposal_activity_id: held.submitActivityId }] });

      const notHeld = await submissionSource(pool, fixture);
      await expect(insertSubmission(pool, typedNotHeldSubmission(fixture, notHeld))).resolves.toBeTruthy();

      const legacy = await submissionSource(pool, fixture);
      await expect(insertSubmission(pool, legacyWithTimeSubmission(fixture, legacy))).resolves.toBeTruthy();

      const job010 = await submissionSource(pool, fixture);
      await expect(insertSubmission(pool, legacyJob010Submission(fixture, job010))).resolves.toBeTruthy();

      const complete = await submissionSource(pool, fixture);
      const saleCard = await createCard(pool, fixture, { type: 'GENERAL_TASK' });
      const saleIntent = await createIntent(pool, fixture, saleCard);
      const canonical = 'confirmed-effect-canonical-v1';
      const completeId = await insertSubmission(pool, typedHeldSubmission(fixture, complete, {
        a_proposed_at: T.declaration, a_proposed_type: 'GENERAL_TASK',
        a_proposed_assignee_id: fixture.staff, a_instructions: 'Takip görevi oluştur.',
        a_origin: 'SYSTEM', a_proposed_by: fixture.manager,
        confirmed_effect_version: 3, confirmed_effect_policy_version: 1,
        confirmed_effect_signature: sha256(canonical), confirmed_effect_canonical_input: canonical,
        sale_job_card_id: saleCard, sale_previous_version: 1, sale_submitted_version: 2,
        sale_submit_intent_id: saleIntent,
      }));
      await expect(pool.query('SELECT id FROM job_card_meeting_submissions WHERE id=$1', [completeId]))
        .resolves.toMatchObject({ rowCount: 1 });
    });
  }, 180_000);

  it('PG02 rejects partial A groups, partial confirmation quartets and signature or version mismatch', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02B');
      const canonical = 'confirmed-effect-canonical-v2';
      const confirmed = {
        confirmed_effect_version: 1, confirmed_effect_policy_version: 1,
        confirmed_effect_signature: sha256(canonical), confirmed_effect_canonical_input: canonical,
      };
      const aGroup = {
        a_proposed_at: T.declaration, a_proposed_type: 'GENERAL_TASK',
        a_proposed_assignee_id: fixture.staff, a_instructions: 'A grubu talimatı',
        a_origin: 'SYSTEM', a_proposed_by: fixture.manager,
      };

      const aSource = await submissionSource(pool, fixture);
      for (const key of Object.keys(aGroup)) {
        await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, aSource, { ...aGroup, [key]: null })));
      }

      const confirmedSource = await submissionSource(pool, fixture);
      for (const key of Object.keys(confirmed)) {
        await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, confirmedSource, { ...confirmed, [key]: null })));
      }

      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, confirmedSource, {
        ...confirmed, confirmed_effect_signature: '0'.repeat(64),
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, confirmedSource, {
        ...confirmed, confirmed_effect_version: 0,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, confirmedSource, {
        ...confirmed, confirmed_effect_policy_version: 0,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, confirmedSource, {
        ...confirmed, confirmed_effect_signature: 'A'.repeat(64),
      })));

      const shapeSource = await submissionSource(pool, fixture);
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, { snapshot_version: 2 })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        previous_version: 2, submitted_version: 2,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        previous_version: 0, submitted_version: 1,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        validation_policy_version: 0,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        source: 'LEGACY', validation_branch: 'TYPED_HELD',
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        source: 'TYPED', validation_branch: 'LEGACY_WITH_TIME',
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, shapeSource, {
        submit_actor_role: 'SUPERUSER',
      })));
    });
  }, 180_000);

  it('PG02 rejects typed branch gaps, declaration gaps, OTHER and end-request coupling and NULL vocabulary', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02C');
      const held = await submissionSource(pool, fixture);
      const notHeld = await submissionSource(pool, fixture);

      for (const overrides of [
        { meeting_at: null }, { meeting_summary: null }, { meeting_summary: '   ' }, { typed_outcome: null },
        { occurrence: 'NOT_HELD' }, { not_held_reason: 'CONTACT_BUSY' }, { declaration_actor_id: null },
        { declaration_customer_id: null }, { declaration_engagement_kind: null }, { declaration_at: null },
        { other_explanation: 'Açıklama' },
        { typed_outcome: 'OTHER' },
        { follow_up_intent: 'REQUEST_ROUTINE_END' },
        { follow_up_intent: 'INVALID_INTENT' }, { requested_channel: 'INVALID_CHANNEL' },
        { engagement_kind: 'INVALID_ENGAGEMENT' }, { end_request_reason: 'Talep gerekçesi' },
      ] as Row[]) {
        await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, held, overrides)));
      }
      for (const overrides of [
        { meeting_at: T.meeting }, { not_held_reason: null }, { meeting_summary: null }, { met_contact_id: fixture.contact },
        { occurrence: 'HELD' }, { typed_outcome: 'INTERESTED' }, { not_held_reason: 'OTHER' },
        { not_held_reason: 'INVALID_REASON' }, { follow_up_intent: 'NOT_A_FOLLOW_UP' },
      ] as Row[]) {
        await expectCheck(insertSubmission(pool, typedNotHeldSubmission(fixture, notHeld, overrides)));
      }

      const legacy = await submissionSource(pool, fixture);
      for (const overrides of [
        { occurrence: 'HELD' },
        { legacy_outcome: 'FOLLOW_UP_REQUIRED', legacy_unsuccessful_reason_code: null },
        { legacy_next_follow_up_at: T.meeting },
        { declaration_actor_id: fixture.staff },
        { preferred_at: T.meeting }, { customer_confirmed_at: T.meeting }, { requested_channel: 'PHONE' },
        { legacy_outcome: 'UNKNOWN_OUTCOME' },
        { typed_outcome: 'INTERESTED' },
      ] as Row[]) {
        await expectCheck(insertSubmission(pool, legacyWithTimeSubmission(fixture, legacy, overrides)));
      }

      const job010 = await submissionSource(pool, fixture);
      for (const overrides of [
        { meeting_at: T.meeting }, { legacy_next_follow_up_at: T.meeting },
        { legacy_unsuccessful_reason_code: null }, { legacy_unsuccessful_reason_code: 'INVALID_REASON' },
        { meeting_summary: null }, { other_explanation: 'x' },
        { legacy_outcome: 'POSITIVE' },
      ] as Row[]) {
        await expectCheck(insertSubmission(pool, legacyJob010Submission(fixture, job010, overrides)));
      }

      const contact = await submissionSource(pool, fixture);
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, contact, {
        met_contact_id: null, met_contact_name: 'Dr. Kimsesiz',
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, contact, {
        met_contact_id: fixture.contact, met_contact_name: null,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, contact, {
        met_contact_id: fixture.contact, met_contact_name: '   ',
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, contact, {
        met_contact_id: null, met_contact_title: 'Başhekim',
      })));

      const sale = await submissionSource(pool, fixture);
      const saleCard = await createCard(pool, fixture, { type: 'GENERAL_TASK' });
      const saleIntent = await createIntent(pool, fixture, saleCard);
      const saleGroup = {
        sale_job_card_id: saleCard, sale_previous_version: 1, sale_submitted_version: 2,
        sale_submit_intent_id: saleIntent,
      };
      for (const key of Object.keys(saleGroup)) {
        await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, sale, { ...saleGroup, [key]: null })));
      }
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, sale, {
        ...saleGroup, sale_submitted_version: 3,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, sale, {
        ...saleGroup, sale_job_card_id: sale.cardId,
      })));
      await expectCheck(insertSubmission(pool, typedHeldSubmission(fixture, sale, {
        ...saleGroup, sale_previous_version: 0, sale_submitted_version: 1,
      })));
    });
  }, 180_000);

  it('PG02 accepts every resolution kind and a full B plus approved C plan', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02D');
      for (const kind of ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL', 'INVALIDATE']) {
        const source = await resolutionSource(pool, fixture);
        const id = await insertResolution(pool, resolutionColumns(fixture, source, kind));
        await expect(pool.query('SELECT open_submission_id, current_proposal_activity_id FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId]))
          .resolves.toMatchObject({ rows: [{ open_submission_id: null, current_proposal_activity_id: null }] });
        await expect(pool.query('SELECT id FROM job_card_meeting_submission_resolutions WHERE id=$1', [id]))
          .resolves.toMatchObject({ rowCount: 1 });
      }

      const planned = await resolutionSource(pool, fixture);
      const child = await createCard(pool, fixture, { type: 'GENERAL_TASK' });
      const id = await insertResolution(pool, resolutionColumns(fixture, planned, 'APPROVE', {
        decision_kind: 'ROUTINE_CONTINUE',
        b_proposed_at: T.declaration, b_proposed_type: 'GENERAL_TASK',
        b_proposed_assignee_id: fixture.staff, b_instructions: 'Onaylanan takip',
        b_origin: 'SYSTEM', b_proposed_by: fixture.manager,
        c_scheduled_at: T.resolved, c_scheduled_ends_at: null, c_type: 'GENERAL_TASK',
        c_assignee_id: fixture.staff, c_instructions: 'Takip görevi', c_priority: 'normal',
        c_due_date: '2026-12-05', follow_up_job_card_id: child,
      }));
      await expect(pool.query('SELECT decision_kind FROM job_card_meeting_submission_resolutions WHERE id=$1', [id]))
        .resolves.toMatchObject({ rows: [{ decision_kind: 'ROUTINE_CONTINUE' }] });
    });
  }, 180_000);

  it('PG02 rejects partial B and C groups, decision coupling and non-array evidence', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02E');
      const bGroup = {
        b_proposed_at: T.declaration, b_proposed_type: 'GENERAL_TASK',
        b_proposed_assignee_id: fixture.staff, b_instructions: 'B grubu talimatı',
        b_origin: 'SYSTEM', b_proposed_by: fixture.manager,
      };
      const bSource = await resolutionSource(pool, fixture);
      for (const key of Object.keys(bGroup)) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, bSource, 'APPROVE', {
          ...bGroup, [key]: null,
        })));
      }
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, bSource, 'APPROVE', {
        ...bGroup, b_proposed_type: 'UNKNOWN_TYPE',
      })));

      const child = await createCard(pool, fixture, { type: 'GENERAL_TASK' });
      const salesC = {
        c_scheduled_at: T.resolved, c_scheduled_ends_at: '2026-12-01T12:00:00.000Z',
        c_type: 'SALES_MEETING', c_assignee_id: fixture.staff, c_instructions: 'Satış görüşmesi',
        c_priority: 'normal', c_due_date: null, follow_up_job_card_id: child,
      };
      const cSource = await resolutionSource(pool, fixture);
      for (const key of ['c_scheduled_at', 'c_scheduled_ends_at', 'c_type', 'c_assignee_id',
        'c_instructions', 'c_priority', 'follow_up_job_card_id']) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, cSource, 'APPROVE', {
          decision_kind: 'ROUTINE_CONTINUE', ...salesC, [key]: null,
        })));
      }
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, cSource, 'APPROVE', {
        decision_kind: 'ROUTINE_CONTINUE', ...salesC, c_scheduled_ends_at: T.resolved,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, cSource, 'APPROVE', {
        decision_kind: 'ROUTINE_CONTINUE', ...salesC, c_due_date: '2026-12-05',
      })));

      const taskC = {
        c_scheduled_at: T.resolved, c_scheduled_ends_at: null, c_type: 'GENERAL_TASK',
        c_assignee_id: fixture.staff, c_instructions: 'Genel görev', c_priority: 'high',
        c_due_date: '2026-12-05', follow_up_job_card_id: child,
      };
      const taskSource = await resolutionSource(pool, fixture);
      for (const key of ['c_scheduled_at', 'c_type', 'c_assignee_id', 'c_instructions',
        'c_priority', 'follow_up_job_card_id']) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
          decision_kind: 'ROUTINE_CONTINUE', ...taskC, [key]: null,
        })));
      }
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
        decision_kind: 'ROUTINE_CONTINUE', ...taskC, c_scheduled_ends_at: '2026-12-01T12:00:00.000Z',
      })));

      for (const decision of ['ROUTINE_CONTINUE', 'ROUTINE_CONTINUE_RESCHEDULED', 'ROUTINE_END_REJECTED']) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
          decision_kind: decision,
        })));
      }
      for (const decision of ['NON_ROUTINE_NO_FOLLOW_UP', 'ROUTINE_END_ACCEPTED']) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
          decision_kind: decision, ...taskC,
        })));
      }

      for (const evidence of ['{}', 'null']) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
          proposal_change_evidence: evidence,
        })));
      }
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'APPROVE', {
        decision_kind: null,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, taskSource, 'CANCEL', {
        decision_kind: 'LEGACY_APPROVAL',
      })));
    });
  }, 180_000);

  it('PG02 rejects invalid resolution kinds, invalidate coupling, revision and sale group shapes', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02F');
      const source = await resolutionSource(pool, fixture);
      const child = await createCard(pool, fixture, { type: 'GENERAL_TASK' });

      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'INVALIDATE', {
        resolver_role: 'MANAGER',
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'INVALIDATE', {
        resolution_intent_id: source.resolutionIntentId,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'INVALIDATE', {
        invalidation_reason_code: 'OTHER',
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'INVALIDATE', {
        invalidation_reason_code: null,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        invalidation_reason_code: 'DUPLICATE',
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'REQUEST_REVISION', {
        reason: null,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        revision_correction_due_at: '2026-12-10T00:00:00.000Z',
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        resolution_version: 2,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        resolved_version: 4,
      })));

      const saleGroup = {
        sale_job_card_id: child, sale_previous_version: 1, sale_resolved_version: 2,
        sale_resolution_intent_id: source.resolutionIntentId,
      };
      for (const key of Object.keys(saleGroup)) {
        await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
          ...saleGroup, [key]: null,
        })));
      }
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        ...saleGroup, sale_resolved_version: 3,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        ...saleGroup, sale_job_card_id: source.cardId,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        sale_delivery_job_card_id: child,
      })));
      await expectCheck(insertResolution(pool, resolutionColumns(fixture, source, 'APPROVE', {
        decision_kind: 'ROUTINE_CONTINUE',
        ...saleGroup,
        c_scheduled_at: T.resolved, c_type: 'GENERAL_TASK', c_assignee_id: fixture.staff,
        c_instructions: 'Takip', c_priority: 'normal', follow_up_job_card_id: child,
        sale_delivery_job_card_id: child,
      })));
    });
  }, 180_000);

  it('PG02 accepts a typed detail row and rejects format, occurrence and confirmation trio violations', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG02G');
      const typed = await createCard(pool, fixture);
      await createDetail(pool, fixture, typed, {
        detail_format: 1, occurrence: 'HELD', typed_outcome: 'INTERESTED',
        meeting_at: T.meeting, meeting_summary: 'Tipli detay özeti',
        declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
        declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
      });
      const invalid: Row[] = [
        { detail_format: 2 },
        { occurrence: 'HELD' },
        {
          detail_format: 1, occurrence: 'HELD',
          declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'NOT_HELD', meeting_at: T.meeting,
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'NOT_HELD', met_contact_id: fixture.contact,
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'NOT_HELD', typed_outcome: 'INTERESTED',
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'NOT_HELD', next_follow_up_at: T.submitted,
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'HELD', not_held_reason: 'CONTACT_BUSY',
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
        {
          detail_format: 1, occurrence: 'HELD', typed_outcome: 'INTERESTED',
          other_explanation: 'Açıklama',
          declaration_actor_id: fixture.staff, declaration_customer_id: fixture.customer,
          declaration_engagement_kind: 'CUSTOMER_VISIT', declaration_at: T.declaration,
        },
      ];
      for (const overrides of invalid) {
        const card = await createCard(pool, fixture);
        await expectCheck(pool.query(
          `INSERT INTO job_card_meeting_details (job_card_id, organization_id, ${Object.keys(overrides).join(', ')})
           VALUES ($1, $2, ${Object.keys(overrides).map((_, index) => `$${index + 3}`).join(', ')})`,
          [card, fixture.org, ...Object.values(overrides)],
        ));
      }

      // Without detail_format every new typed column must stay NULL. Each value
      // below is otherwise valid, so only the format-null CHECK can reject it.
      const formatNullCases: Row[] = [
        { occurrence: 'HELD' }, { typed_outcome: 'INTERESTED' }, { not_held_reason: 'CONTACT_BUSY' },
        { typed_outcome: 'OTHER', other_explanation: 'Açıklama' },
        { follow_up_intent: 'NO_ADDITIONAL_FOLLOW_UP' }, { requested_channel: 'PHONE' },
        { end_request_reason: 'Döngü sonu gerekçesi' }, { preferred_at: T.submitted },
        { customer_confirmed_at: T.submitted }, { declaration_actor_id: fixture.staff },
        { declaration_customer_id: fixture.customer }, { declaration_contact_id: fixture.contact },
        { declaration_engagement_kind: 'CUSTOMER_VISIT' }, { declaration_at: T.declaration },
        { confirmed_effect_version: 1, confirmed_effect_policy_version: 1, confirmed_effect_signature: 'a'.repeat(64) },
      ];
      for (const overrides of formatNullCases) {
        const card = await createCard(pool, fixture);
        const error = await pool.query(
          `INSERT INTO job_card_meeting_details (job_card_id, organization_id, ${Object.keys(overrides).join(', ')})
           VALUES ($1, $2, ${Object.keys(overrides).map((_, index) => `$${index + 3}`).join(', ')})`,
          [card, fixture.org, ...Object.values(overrides)],
        ).then(() => null, (reason) => reason as { code?: string; constraint?: string });
        expect(error, Object.keys(overrides).join(',')).toMatchObject({
          code: '23514', constraint: 'job_card_meeting_details_eng_format_null_check',
        });
      }

      for (const [version, policy, signature] of [
        [1, null, null], [null, 1, null], [null, null, 'a'.repeat(64)],
      ] as const) {
        const card = await createCard(pool, fixture);
        await expectCheck(pool.query(`
          INSERT INTO job_card_meeting_details (job_card_id, organization_id, detail_format,
            declaration_actor_id, declaration_customer_id, declaration_engagement_kind, declaration_at,
            confirmed_effect_version, confirmed_effect_policy_version, confirmed_effect_signature)
          VALUES ($1,$2,1,$3,$4,'CUSTOMER_VISIT',$5,$6,$7,$8)
        `, [card, fixture.org, fixture.staff, fixture.customer, T.declaration, version, policy, signature]));
      }
      const badSignature = await createCard(pool, fixture);
      await expectCheck(pool.query(`
        INSERT INTO job_card_meeting_details (job_card_id, organization_id, detail_format,
          declaration_actor_id, declaration_customer_id, declaration_engagement_kind, declaration_at,
          confirmed_effect_version, confirmed_effect_policy_version, confirmed_effect_signature)
        VALUES ($1,$2,1,$3,$4,'CUSTOMER_VISIT',$5,1,1,$6)
      `, [badSignature, fixture.org, fixture.staff, fixture.customer, T.declaration, 'Z'.repeat(64)]));
    });
  }, 180_000);

  it('PG03 scope FKs reject cross-card, cross-org and wrong-triple references and allow one shared receipt', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'PG03');
      const other = await createFixture(pool, 'PG03B');
      const source = await submissionSource(pool, fixture);
      const otherCard = await createCard(pool, fixture);
      const otherActivity = await createActivity(pool, fixture, otherCard);

      await expectForeignKey(insertSubmission(pool, typedHeldSubmission(fixture, source, {
        submit_activity_id: otherActivity,
      })));
      await expectForeignKey(insertSubmission(pool, typedHeldSubmission(fixture, source, {
        submitted_by: fixture.otherUser,
      })));
      await expectForeignKey(insertSubmission(pool, typedHeldSubmission(fixture, source, {
        customer_id: fixture.otherCustomer,
      })));
      await expectForeignKey(insertSubmission(pool, typedHeldSubmission(fixture, source, {
        met_contact_id: fixture.otherContactOfOtherOrg, met_contact_name: 'Yabancı Kişi',
      })));
      const foreignCard = await createCard(pool, other);
      await createDetail(pool, other, foreignCard);
      await expectForeignKey(insertSubmission(pool, typedHeldSubmission(fixture, source, {
        job_card_id: foreignCard,
      })));

      const submitted = await insertSubmission(pool, typedHeldSubmission(fixture, source));
      const resolutionActivity = await createActivity(pool, fixture, source.cardId, 'JOB_APPROVED');
      const resolutionIntent = await createIntent(pool, fixture, source.cardId);
      const resolutionReceipt = await createReceipt(pool, fixture);
      await expectForeignKey(insertResolution(pool, {
        organization_id: fixture.otherOrg, job_card_id: source.cardId, submission_id: submitted,
        resolved_by: fixture.manager, resolution_version: 1, resolution_kind: 'REQUEST_REVISION',
        resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: 2, resolved_version: 3,
        proposal_tip_activity_id: source.submitActivityId, resolution_activity_id: resolutionActivity,
        resolution_receipt_id: resolutionReceipt, resolution_intent_id: resolutionIntent,
        reason: 'Kapsam denemesi',
      }));

      // Same organization and a valid (org, job) pair, but the submission belongs to
      // another card: only the composite submission FK can reject this row.
      const sameOrgCard = await submissionSource(pool, fixture);
      const otherSubmission = await insertSubmission(pool, typedHeldSubmission(fixture, sameOrgCard));
      const crossCard = await insertResolution(pool, {
        organization_id: fixture.org, job_card_id: source.cardId, submission_id: otherSubmission,
        resolved_by: fixture.manager, resolution_version: 1, resolution_kind: 'REQUEST_REVISION',
        resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: 2, resolved_version: 3,
        proposal_tip_activity_id: source.submitActivityId, resolution_activity_id: resolutionActivity,
        resolution_receipt_id: resolutionReceipt, resolution_intent_id: resolutionIntent,
        reason: 'Kapsam denemesi',
      }).then(() => null, (reason) => reason as { code?: string; constraint?: string });
      expect(crossCard).toMatchObject({
        code: '23503', constraint: 'job_card_meeting_submission_resolutions_submission_fk',
      });

      // A frozen tip from another card of the same organization is rejected.
      const foreignTip = await createActivity(pool, fixture, sameOrgCard.cardId, 'JOB_APPROVED');
      const crossTip = await insertResolution(pool, {
        organization_id: fixture.org, job_card_id: source.cardId, submission_id: submitted,
        resolved_by: fixture.manager, resolution_version: 1, resolution_kind: 'REQUEST_REVISION',
        resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: 2, resolved_version: 3,
        proposal_tip_activity_id: foreignTip, resolution_activity_id: resolutionActivity,
        resolution_receipt_id: resolutionReceipt, resolution_intent_id: resolutionIntent,
        reason: 'Kapsam denemesi',
      }).then(() => null, (reason) => reason as { code?: string; constraint?: string; message?: string });
      expect(crossTip).toMatchObject({ code: '23503', constraint: 'job_card_meeting_submission_resolutions_proposal_tip_fk' });

      // A declaration contact of another organization is rejected by its own FK.
      const crossContactSource = await submissionSource(pool, fixture);
      const crossContact = await insertSubmission(pool, typedHeldSubmission(fixture, crossContactSource, {
        declaration_contact_id: fixture.otherContactOfOtherOrg,
      })).then(() => null, (reason) => reason as { code?: string; constraint?: string });
      expect(crossContact).toMatchObject({
        code: '23503', constraint: 'job_card_meeting_submissions_declaration_contact_fk',
      });

      // One original offboarding receipt may be referenced by activities on two cards.
      const sources = [await submissionSource(pool, fixture), await submissionSource(pool, fixture)];
      const submissions: Array<{ source: SubmissionSource; submissionId: string }> = [];
      for (const item of sources) {
        submissions.push({ source: item, submissionId: await insertSubmission(pool, typedHeldSubmission(fixture, item)) });
      }
      const sharedReceipt = await createReceipt(pool, fixture);
      for (const item of submissions) {
        await expect(createActivity(pool, fixture, item.source.cardId, 'MEETING_DETAILS_UPDATED', {
          meeting_proposal_submission_id: item.submissionId,
          meeting_proposal_previous_activity_id: item.source.submitActivityId,
          meeting_proposal_receipt_id: sharedReceipt,
        })).resolves.toBeTruthy();
      }
    });
  }, 180_000);

  it('PG04a serializes one open submission per card in READ COMMITTED and recovers when the winner rolls back', async () => {
    await withMigratedSchema(async (pool, schema) => {
      const fixture = await createFixture(pool, 'PG04A');
      const prepare = async () => {
        const source = await submissionSource(pool, fixture);
        const next = await nextSubmissionSource(pool, fixture, source.cardId);
        return { source, next, columns: typedHeldSubmission(fixture, source) };
      };

      const cases = await Promise.all([prepare(), prepare(), prepare()]);
      const [same, different, rollback] = cases;

      const runPair = async (
        item: { source: SubmissionSource; columns: Row }, loserColumns: Row,
        winner: 'commit' | 'rollback', expected: 'guard' | 'unique' | 'none',
      ) => {
        const winnerClient = await session(schema);
        const loserClient = await session(schema);
        try {
          const winnerPid = (await winnerClient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
          const loserPid = (await loserClient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
          expect(winnerPid).not.toBe(loserPid);
          await winnerClient.query('BEGIN');
          const winnerId = await insertRow(winnerClient, 'job_card_meeting_submissions', item.columns);
          await loserClient.query('BEGIN');
          // The blocked session can reject before the winner's COMMIT response arrives.
          const loserInsert = Promise.allSettled([
            insertRow(loserClient, 'job_card_meeting_submissions', loserColumns),
          ]);
          await waitUntilBlocked(pool, loserPid);
          if (winner === 'commit') await winnerClient.query('COMMIT');
          else await winnerClient.query('ROLLBACK');
          const [result] = await loserInsert;
          if (winner === 'commit') {
            if (result.status !== 'rejected') throw new Error('loser must not create a second open submission');
            expect(result.reason.code).toBe('23505');
            if (expected === 'guard') expect(result.reason.message).toMatch(/^ENG_OPEN_SUBMISSION_CONFLICT/);
            else expect(result.reason.message).toMatch(/violates unique constraint|^ENG_OPEN_SUBMISSION_CONFLICT/);
            await loserClient.query('ROLLBACK');
            const state = await pool.query<{ n: number; open: string | null }>(
              `SELECT (SELECT count(*)::int FROM job_card_meeting_submissions WHERE job_card_id=$1) AS n,
                      (SELECT open_submission_id FROM job_card_meeting_details WHERE job_card_id=$1) AS open`,
              [item.source.cardId],
            );
            expect(state.rows).toEqual([{ n: 1, open: winnerId }]);
          } else {
            if (result.status === 'rejected') throw result.reason;
            const loserId = result.value;
            await loserClient.query('COMMIT');
            const state = await pool.query<{ n: number; open: string | null }>(
              `SELECT (SELECT count(*)::int FROM job_card_meeting_submissions WHERE job_card_id=$1) AS n,
                      (SELECT open_submission_id FROM job_card_meeting_details WHERE job_card_id=$1) AS open`,
              [item.source.cardId],
            );
            expect(state.rows).toEqual([{ n: 1, open: loserId }]);
          }
        } finally {
          await winnerClient.query('ROLLBACK').catch(() => undefined);
          await loserClient.query('ROLLBACK').catch(() => undefined);
          await winnerClient.end();
          await loserClient.end();
        }
      };

      // Equal submitted_version can collide on the reviewed UNIQUE key before
      // the slot guard; different versions must surface the guard message.
      // The loser uses its own activity/intent/receipt so only the version key
      // or the open-slot guard can reject it, never the source UNIQUE keys.
      await runPair(same, typedHeldSubmission(fixture, same.next), 'commit', 'unique');
      await runPair(different, typedHeldSubmission(fixture, different.next,
        { previous_version: 2, submitted_version: 3 }), 'commit', 'guard');
      await runPair(rollback, typedHeldSubmission(fixture, rollback.next), 'rollback', 'none');
    });
  }, 180_000);

  it('PG04b rejects the losing REPEATABLE READ writer with 40001 after both read an empty slot', async () => {
    await withMigratedSchema(async (pool, schema) => {
      const fixture = await createFixture(pool, 'PG04B');
      const source = await submissionSource(pool, fixture);
      // Create the loser's own source before either REPEATABLE READ snapshot is taken.
      const loserSource = await nextSubmissionSource(pool, fixture, source.cardId);
      const winnerClient = await session(schema);
      const loserClient = await session(schema);
      try {
        await winnerClient.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        await loserClient.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        for (const client of [winnerClient, loserClient]) {
          await expect(client.query('SELECT open_submission_id FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId]))
            .resolves.toMatchObject({ rows: [{ open_submission_id: null }] });
        }
        const loserPid = (await loserClient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        const winnerColumns = typedHeldSubmission(fixture, source);
        const loserColumns = typedHeldSubmission(fixture, loserSource, { previous_version: 2, submitted_version: 3 });
        await winnerClient.query(`INSERT INTO job_card_meeting_submissions ${buildInsert(winnerColumns)}`,
          Object.values(winnerColumns));
        // Observe rejection immediately, even if the winner's COMMIT reply is delayed.
        const loserError = loserClient.query(`INSERT INTO job_card_meeting_submissions ${buildInsert(loserColumns)}`,
          Object.values(loserColumns)).then(() => null, (reason) => reason as { code?: string });
        await waitUntilBlocked(pool, loserPid);
        await winnerClient.query('COMMIT');
        expect((await loserError)?.code).toBe('40001');
        await loserClient.query('ROLLBACK');
      } finally {
        await winnerClient.query('ROLLBACK').catch(() => undefined);
        await loserClient.query('ROLLBACK').catch(() => undefined);
        await winnerClient.end();
        await loserClient.end();
      }
    });
  }, 180_000);

  it('PG04c requires a resolution and its submission to be deleted together and validates the detail slot pair at commit', async () => {
    await withMigratedSchema(async (pool, schema) => {
      const fixture = await createFixture(pool, 'PG04C');
      const resolved = await resolutionSource(pool, fixture);
      const resolutionId = await insertResolution(pool, resolutionColumns(fixture, resolved, 'APPROVE'));
      const otherOpen = await submissionSource(pool, fixture);
      const otherSubmissionId = await insertSubmission(pool, typedHeldSubmission(fixture, otherOpen));

      const client = await session(schema);
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM job_card_meeting_submission_resolutions WHERE id=$1', [resolutionId]);
        await expectGuard(client.query('COMMIT'), 'ENG_RESOLUTION_DELETE_REQUIRES_SUBMISSION');

        await client.query('BEGIN');
        await client.query('DELETE FROM job_card_meeting_submission_resolutions WHERE id=$1', [resolutionId]);
        await client.query('DELETE FROM job_card_meeting_submissions WHERE id=$1', [resolved.submissionId]);
        await expect(client.query('COMMIT')).resolves.toBeTruthy();
        await expect(pool.query(
          'SELECT (SELECT count(*)::int FROM job_card_meeting_submission_resolutions WHERE id=$1) AS resolutions, (SELECT count(*)::int FROM job_card_meeting_submissions WHERE id=$2) AS submissions',
          [resolutionId, resolved.submissionId],
        )).resolves.toMatchObject({ rows: [{ resolutions: 0, submissions: 0 }] });
        const openState = await pool.query<{ open: string | null; tip: string | null }>(
          'SELECT open_submission_id AS open, current_proposal_activity_id AS tip FROM job_card_meeting_details WHERE job_card_id=$1',
          [otherOpen.cardId],
        );
        expect(openState.rows).toEqual([{ open: otherSubmissionId, tip: otherOpen.submitActivityId }]);

        const rolled = await resolutionSource(pool, fixture);
        const rolledResolution = await insertResolution(pool, resolutionColumns(fixture, rolled, 'APPROVE'));
        await client.query('BEGIN');
        await client.query('DELETE FROM job_card_meeting_submission_resolutions WHERE id=$1', [rolledResolution]);
        await client.query('DELETE FROM job_card_meeting_submissions WHERE id=$1', [rolled.submissionId]);
        await client.query('ROLLBACK');
        await expect(pool.query(
          'SELECT (SELECT count(*)::int FROM job_card_meeting_submission_resolutions WHERE id=$1) AS resolutions, (SELECT count(*)::int FROM job_card_meeting_submissions WHERE id=$2) AS submissions',
          [rolledResolution, rolled.submissionId],
        )).resolves.toMatchObject({ rows: [{ resolutions: 1, submissions: 1 }] });

        await client.query('BEGIN');
        await client.query('UPDATE job_card_meeting_details SET current_proposal_activity_id=NULL WHERE job_card_id=$1',
          [otherOpen.cardId]);
        await expectGuard(client.query('COMMIT'), 'ENG_SLOT_PAIR_INVALID');

        await client.query('BEGIN');
        await client.query('UPDATE job_card_meeting_details SET current_proposal_activity_id=NULL WHERE job_card_id=$1',
          [otherOpen.cardId]);
        await client.query('UPDATE job_card_meeting_details SET open_submission_id=NULL WHERE job_card_id=$1',
          [otherOpen.cardId]);
        await expect(client.query('COMMIT')).resolves.toBeTruthy();
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        await client.end();
      }
    });
  }, 180_000);

  it('advances the proposal tip only from the expected previous activity and rejects stale resolutions', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'TIP');
      const source = await submissionSource(pool, fixture);
      const submissionId = await insertSubmission(pool, typedHeldSubmission(fixture, source));
      const proposalReceipt = await createReceipt(pool, fixture);

      const proposalActivity = await createActivity(pool, fixture, source.cardId, 'MEETING_DETAILS_UPDATED', {
        meeting_proposal_submission_id: submissionId,
        meeting_proposal_previous_activity_id: source.submitActivityId,
        meeting_proposal_receipt_id: proposalReceipt,
      });
      await expect(pool.query(
        'SELECT current_proposal_activity_id AS tip FROM job_card_meeting_details WHERE job_card_id=$1', [source.cardId],
      )).resolves.toMatchObject({ rows: [{ tip: proposalActivity }] });

      await expectGuard(createActivity(pool, fixture, source.cardId, 'MEETING_DETAILS_UPDATED', {
        meeting_proposal_submission_id: submissionId,
        meeting_proposal_previous_activity_id: source.submitActivityId,
        meeting_proposal_receipt_id: proposalReceipt,
      }), 'ENG_PROPOSAL_TIP_MISMATCH');

      const resolutionActivity = await createActivity(pool, fixture, source.cardId, 'JOB_APPROVED');
      const resolutionIntent = await createIntent(pool, fixture, source.cardId);
      const resolutionReceipt = await createReceipt(pool, fixture);
      const resolution = {
        organization_id: fixture.org, job_card_id: source.cardId, submission_id: submissionId,
        resolved_by: fixture.manager, resolution_version: 1, resolution_kind: 'APPROVE',
        resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: 2, resolved_version: 3,
        proposal_tip_activity_id: source.submitActivityId, resolution_activity_id: resolutionActivity,
        resolution_receipt_id: resolutionReceipt, resolution_intent_id: resolutionIntent,
        decision_kind: 'LEGACY_APPROVAL', proposal_change_evidence: '[]',
        proposal_preserved: false, preapproval_operational_change: false,
        manager_adjusted: false, system_rescheduled: false,
      };
      await expectGuard(insertResolution(pool, resolution), 'ENG_RESOLUTION_TARGET_MISMATCH');
      await expect(insertResolution(pool, { ...resolution, proposal_tip_activity_id: proposalActivity }))
        .resolves.toBeTruthy();
    });
  }, 180_000);

  it('freezes referenced activities, completed intents and completed receipts while leaving PENDING and processing rows writable', async () => {
    await withMigratedSchema(async (pool) => {
      const fixture = await createFixture(pool, 'IMMUTABLE');
      const source = await submissionSource(pool, fixture);
      const submissionId = await insertSubmission(pool, typedHeldSubmission(fixture, source));
      const plainActivity = await createActivity(pool, fixture, source.cardId, 'NOTE_ADDED');
      const tipReceipt = await createReceipt(pool, fixture);
      const tipActivity = await createActivity(pool, fixture, source.cardId, 'MEETING_DETAILS_UPDATED', {
        meeting_proposal_submission_id: submissionId,
        meeting_proposal_previous_activity_id: source.submitActivityId,
        meeting_proposal_receipt_id: tipReceipt,
      });

      await expectGuard(pool.query(
        'UPDATE job_card_activity_logs SET metadata=$2 WHERE id=$1', [tipActivity, '{"changed":true}'],
      ), 'ENG_EVIDENCE_IMMUTABLE');
      await expectGuard(pool.query(
        'UPDATE job_card_activity_logs SET metadata=$2 WHERE id=$1', [source.submitActivityId, '{"changed":true}'],
      ), 'ENG_EVIDENCE_IMMUTABLE');
      await expectGuard(pool.query(
        `UPDATE job_card_activity_logs SET meeting_proposal_submission_id=$2 WHERE id=$1`,
        [plainActivity, submissionId],
      ), 'ENG_EVIDENCE_IMMUTABLE');
      await expectGuard(pool.query(
        `UPDATE job_card_lifecycle_intents SET request_hash=repeat('a',64) WHERE id=$1`, [source.submitIntentId],
      ), 'ENG_EVIDENCE_IMMUTABLE');
      await expectGuard(pool.query(
        `UPDATE processed_actions SET response_body='{"ok":false}' WHERE id=$1`, [source.submitReceiptId],
      ), 'ENG_EVIDENCE_IMMUTABLE');

      const pending = await createIntent(pool, fixture, source.cardId, {
        state: 'PENDING', completed_at: null, request_hash: null,
      });
      await expect(pool.query(
        `UPDATE job_card_lifecycle_intents SET request_hash=repeat('b',64) WHERE id=$1`, [pending],
      )).resolves.toMatchObject({ rowCount: 1 });
      const processing = await createReceipt(pool, fixture, {
        status: 'processing', status_code: null, response_body: null, completed_at: null,
      });
      await expect(pool.query(
        `UPDATE processed_actions SET response_body='{"processing":true}' WHERE id=$1`, [processing],
      )).resolves.toMatchObject({ rowCount: 1 });
    });
  }, 180_000);

  it('runs ENG slot writes on SALES_MEETING cards with and without legacy outcome data without OUTCOME guard errors', async () => {
    await withMigratedSchema(async (pool, schema) => {
      const fixture = await createFixture(pool, 'V3');
      for (const detail of [{ meeting_at: T.meeting, outcome: 'POSITIVE', meeting_summary: 'Legacy sonuç' }, {}]) {
        const source = await submissionSource(pool, fixture, detail);
        const client = await session(schema);
        try {
          await client.query('BEGIN');
          const submissionId = await insertRow(client, 'job_card_meeting_submissions', typedHeldSubmission(fixture, source));
          const resolutionActivity = await createActivity(client as unknown as Pool, fixture, source.cardId, 'JOB_APPROVED');
          const resolutionIntent = await createIntent(client as unknown as Pool, fixture, source.cardId);
          const resolutionReceipt = await createReceipt(client as unknown as Pool, fixture);
          await insertRow(client, 'job_card_meeting_submission_resolutions', {
            organization_id: fixture.org, job_card_id: source.cardId, submission_id: submissionId,
            resolved_by: fixture.manager, resolution_version: 1, resolution_kind: 'APPROVE',
            resolved_at: T.resolved, resolver_role: 'MANAGER', previous_version: 2, resolved_version: 3,
            proposal_tip_activity_id: source.submitActivityId,
            resolution_activity_id: resolutionActivity, resolution_receipt_id: resolutionReceipt,
            resolution_intent_id: resolutionIntent, decision_kind: 'LEGACY_APPROVAL',
            proposal_change_evidence: '[]', proposal_preserved: false,
            preapproval_operational_change: false, manager_adjusted: false, system_rescheduled: false,
          });
          await expect(client.query('COMMIT')).resolves.toBeTruthy();
        } finally {
          await client.query('ROLLBACK').catch(() => undefined);
          await client.end();
        }
      }
    });
  }, 180_000);

  it('rejects direct calls to the ENG trigger routines with 0A000', async () => {
    await withMigratedSchema(async (pool, schema) => {
      // In an isolated schema the migration installs the ENG routines in that schema.
      for (const routine of ['eng_history_write', 'eng_history_commit']) {
        const error = await pool.query(`SELECT ${schema}.${routine}()`)
          .then(() => null, (reason) => reason as { code?: string; message?: string });
        expect(error, `${routine} must not be callable directly`).not.toBeNull();
        expect(error!.code).toBe('0A000');
        expect(error!.message).toMatch(/trigger functions can only be called as triggers/);
      }
    });
  }, 180_000);

  it('restricts snapshot and resolution inserts to their owners and forbids direct slot or proposal updates', async () => {
    const files = (await walk(sourceRoot)).filter((file) => !file.includes(`${path.sep}db${path.sep}migrations${path.sep}`));
    const violations: string[] = [];
    const writers: string[] = [];
    const resolutions: string[] = [];
    for (const file of files) {
      const text = await readFile(file, 'utf8');
      for (const _ of text.matchAll(/\bINSERT\s+INTO\s+(?:public\.)?job_card_meeting_submissions?\b/gi)) {
        writers.push(path.relative(sourceRoot, file));
      }
      for (const _ of text.matchAll(/\bINSERT\s+INTO\s+(?:public\.)?job_card_meeting_submission_resolutions?\b/gi)) {
        resolutions.push(path.relative(sourceRoot, file));
      }
      if (/\bUPDATE\s+(?:public\.)?job_card_meeting_details\b[\s\S]{0,300}?\b(open_submission_id|current_proposal_activity_id)\b/i.test(text)
        || /\bUPDATE\s+(?:public\.)?job_card_activity_logs\b[\s\S]{0,300}?\bmeeting_proposal_(submission|previous_activity|receipt)_id\b/i.test(text)) {
        violations.push(path.relative(sourceRoot, file));
      }
    }
    expect(resolutions).toEqual([path.join('modules', 'job-cards', 'meeting-resolution.ts')]);
    expect(writers).toEqual([path.join('modules', 'job-cards', 'meeting-submission.ts')]);
    expect(violations).toEqual([]);
  });

});
