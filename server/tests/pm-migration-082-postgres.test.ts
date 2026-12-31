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
import { getHealthSchemaVersionMismatchError } from '../src/db/schema-compatibility.js';

/**
 * PM past-meeting recovery (PR-1) — migration `082_past_meeting_recovery`.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §3, §9.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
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

async function withSchema(run: (pool: Pool) => Promise<void>): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `pm082_${randomUUID().replaceAll('-', '')}`;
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

async function copyMigrationPrefix(targetDir: string, through = 81): Promise<void> {
  for (const filename of (await readdir(migrationsDirectory)).filter(
    (name) => /^\d{3}_.+\.sql$/.test(name) && Number(name.slice(0, 3)) <= through,
  )) {
    await copyFile(path.join(migrationsDirectory, filename), path.join(targetDir, filename));
  }
}

async function insertOrg(pool: Pool): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ('PM 082 Org', 'Europe/Istanbul') RETURNING id`,
  )).rows[0]!.id;
}

async function insertUser(pool: Pool, organizationId: string, role: 'MANAGER' | 'STAFF'): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, $2, $3, 'test-hash', $4) RETURNING id`,
    [organizationId, `PM 082 ${role}`, `${randomUUID()}@pm082.test`, role],
  )).rows[0]!.id;
}

async function insertCustomer(pool: Pool, organizationId: string): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, 'PM 082 Klinik', 'clinic', 'active') RETURNING id`,
    [organizationId],
  )).rows[0]!.id;
}

async function insertJobCard(
  pool: Pool,
  input: {
    organizationId: string;
    assignedTo: string;
    createdBy: string;
    customerId: string;
    type: 'SALES_MEETING' | 'SALE' | 'PRODUCT_DELIVERY' | 'GENERAL_TASK';
    status: string;
    startedAt: string | null;
    retrospectiveRecordedAt?: string | null;
  },
): Promise<string> {
  const accepted = input.status === 'ACCEPTED';
  const submitted = input.status === 'WAITING_APPROVAL'
    || input.status === 'REVISION_REQUESTED'
    || input.status === 'COMPLETED';
  const approved = input.status === 'COMPLETED';
  const revision = input.status === 'REVISION_REQUESTED';
  const hasRetrospectiveColumn = input.retrospectiveRecordedAt !== undefined;
  const columns = [
    'organization_id', 'type', 'status', 'title', 'assigned_to', 'created_by',
    'customer_id', 'engagement_kind', 'accepted_at', 'accepted_by', 'started_at',
    'staff_completed_at', 'staff_completed_by',
    'manager_approved_at', 'manager_approved_by',
    'revision_requested_at', 'revision_requested_by', 'revision_reason',
    ...(hasRetrospectiveColumn ? ['retrospective_recorded_at'] : []),
  ];
  const values: unknown[] = [
    input.organizationId,
    input.type,
    input.status,
    `PM 082 ${input.type}`,
    input.assignedTo,
    input.createdBy,
    input.type === 'SALE' ? input.customerId : null,
    input.type === 'SALES_MEETING' ? 'CUSTOMER_VISIT' : null,
    accepted ? '2026-12-01T08:30:00.000Z' : null,
    accepted ? input.assignedTo : null,
    input.startedAt,
    submitted ? '2026-12-01T10:00:00.000Z' : null,
    submitted ? input.assignedTo : null,
    approved ? '2026-12-01T11:00:00.000Z' : null,
    approved ? input.createdBy : null,
    revision ? '2026-12-01T10:30:00.000Z' : null,
    revision ? input.createdBy : null,
    revision ? 'Eksik detay' : null,
    ...(hasRetrospectiveColumn ? [input.retrospectiveRecordedAt] : []),
  ];
  const placeholders = values.map((_, index) => `$${index + 1}`).join(', ');
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards (${columns.join(', ')}) VALUES (${placeholders}) RETURNING id`,
    values,
  )).rows[0]!.id;
}

describe.skipIf(!databaseUrl)('PM past-meeting recovery migration 082', () => {
  it('upgrades an applied 081 database without modifying existing rows and moves health schema to 086', async () => {
    const admin = new Pool({ connectionString: databaseUrl });
    const schema = `pm082_up_${randomUUID().replaceAll('-', '')}`;
    const legacyDir = await mkdtemp(path.join(tmpdir(), 'pm-082-head081-'));
    let pool: Pool | null = null;
    try {
      await admin.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({
        connectionString: databaseUrl,
        options: `-c search_path=${schema},public`,
      });
      await copyMigrationPrefix(legacyDir);
      const store = new PostgresMigrationStore(pool);
      const before = await runMigrations({ migrationsDirectory: legacyDir, store });
      expect(before.appliedVersions.at(-1)).toBe(MIGRATION_081);

      const orgId = await insertOrg(pool);
      const managerId = await insertUser(pool, orgId, 'MANAGER');
      const staffId = await insertUser(pool, orgId, 'STAFF');
      const customerId = await insertCustomer(pool, orgId);

      const startedMeetingId = await insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALES_MEETING', status: 'IN_PROGRESS', startedAt: '2026-12-01T09:00:00.000Z',
      });
      const acceptedMeetingId = await insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALES_MEETING', status: 'ACCEPTED', startedAt: null,
      });
      const saleId = await insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALE', status: 'WAITING_APPROVAL', startedAt: null,
      });

      const openReqId = (await pool.query<{ id: string }>(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'CUSTOMER_POSTPONED', 'Bekleyen talep', $4, 'OPEN')
         RETURNING id`,
        [orgId, acceptedMeetingId, staffId, randomUUID()],
      )).rows[0]!.id;
      const closedReqId = (await pool.query<{ id: string }>(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, resolution_note)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'IN_PROGRESS',
                 'OTHER', 'Bilgi notu', $4, 'CLOSED',
                 'ACKNOWLEDGED_ONLY', $5, '2026-12-01T10:00:00.000Z', 'Kayda alındı.')
         RETURNING id`,
        [orgId, startedMeetingId, staffId, randomUUID(), managerId],
      )).rows[0]!.id;

      const beforeJobs = (await pool.query(
        'SELECT *, xmin::text AS xmin FROM job_cards WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[startedMeetingId, acceptedMeetingId, saleId]],
      )).rows;
      const beforeReqs = (await pool.query(
        'SELECT *, xmin::text AS xmin FROM job_card_change_requests WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[openReqId, closedReqId]],
      )).rows;

      const upgrade = await runMigrations({ migrationsDirectory, store });
      expect(upgrade).toEqual({ appliedVersions: [MIGRATION_082, MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090] });
      expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: [] });

      const afterJobs = (await pool.query(
        'SELECT *, xmin::text AS xmin FROM job_cards WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[startedMeetingId, acceptedMeetingId, saleId]],
      )).rows;
      for (let i = 0; i < beforeJobs.length; i++) {
        const {
          retrospective_recorded_at: retro,
          outcome_origin_id: origin,
          legacy_field_approval: legacy,
          ...restAfter
        } = afterJobs[i] as Record<string, unknown>;
        expect(retro).toBeNull();
        expect(origin).toBeNull();
        expect(legacy).toBe(false);
        expect(restAfter).toEqual(beforeJobs[i]);
      }

      const afterReqs = (await pool.query(
        'SELECT *, xmin::text AS xmin FROM job_card_change_requests WHERE id = ANY($1::uuid[]) ORDER BY id',
        [[openReqId, closedReqId]],
      )).rows;
      for (let i = 0; i < beforeReqs.length; i++) {
        const { reported_meeting_at: reported, ...restAfter } = afterReqs[i] as Record<string, unknown>;
        expect(reported).toBeNull();
        expect(restAfter).toEqual(beforeReqs[i]);
      }

      const catalog = await loadMigrationCatalog(migrationsDirectory);
      expect(catalog.head?.version).toBe(MIGRATION_090);
      expect(getHealthSchemaVersionMismatchError(catalog, MIGRATION_090)).toBeNull();
      expect(getHealthSchemaVersionMismatchError(catalog, MIGRATION_081)).not.toBeNull();
    } finally {
      await pool?.end();
      await rm(legacyDir, { recursive: true, force: true });
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
  }, 120_000);

  it('enforces all positive and negative CHECK invariants introduced by 082', async () => {
    await withSchema(async (pool) => {
      await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
      const orgId = await insertOrg(pool);
      const managerId = await insertUser(pool, orgId, 'MANAGER');
      const staffId = await insertUser(pool, orgId, 'STAFF');
      const customerId = await insertCustomer(pool, orgId);

      // 1 & 2. job_cards_started_status_timestamp_check + job_cards_retrospective_record_check
      // Positive: retrospective SALES_MEETING without started_at across active post-start statuses
      for (const status of ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'] as const) {
        const retroId = await insertJobCard(pool, {
          organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
          type: 'SALES_MEETING', status, startedAt: null,
          retrospectiveRecordedAt: '2026-12-01T10:00:00.000Z',
        });
        expect(retroId).toBeTruthy();
      }
      // Under 083, a bare COMPLETED retrospective card without job_field_verifications is blocked by outcome_commit_guard.
      await expect(insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALES_MEETING', status: 'COMPLETED', startedAt: null,
        retrospectiveRecordedAt: '2026-12-01T10:00:00.000Z',
      })).rejects.toThrow('FIELD_VERIFICATION_REQUIRED');

      // Positive: SALE without started_at and without retrospective_recorded_at still allowed
      await expect(insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALE', status: 'WAITING_APPROVAL', startedAt: null, retrospectiveRecordedAt: null,
      })).resolves.toBeTruthy();

      // Negative: SALES_MEETING without started_at AND without retrospective_recorded_at rejected in post-start statuses
      for (const status of ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'] as const) {
        await expect(insertJobCard(pool, {
          organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
          type: 'SALES_MEETING', status, startedAt: null, retrospectiveRecordedAt: null,
        })).rejects.toMatchObject({
          code: '23514',
          constraint: 'job_cards_started_status_timestamp_check',
        });
      }

      // Negative: non-SALES_MEETING with retrospective_recorded_at rejected
      for (const type of ['SALE', 'PRODUCT_DELIVERY', 'GENERAL_TASK'] as const) {
        await expect(insertJobCard(pool, {
          organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
          type, status: 'ACCEPTED', startedAt: null,
          retrospectiveRecordedAt: '2026-12-01T10:00:00.000Z',
        })).rejects.toMatchObject({
          code: '23514',
          constraint: 'job_cards_retrospective_record_check',
        });
      }

      // Negative: SALES_MEETING with BOTH started_at AND retrospective_recorded_at rejected
      await expect(insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALES_MEETING', status: 'IN_PROGRESS',
        startedAt: '2026-12-01T09:00:00.000Z',
        retrospectiveRecordedAt: '2026-12-01T10:00:00.000Z',
      })).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_cards_retrospective_record_check',
      });

      // 3 & 4. job_card_change_requests_resolution_check + job_card_change_requests_meeting_held_check
      const meetingCardId = await insertJobCard(pool, {
        organizationId: orgId, assignedTo: staffId, createdBy: managerId, customerId,
        type: 'SALES_MEETING', status: 'ACCEPTED', startedAt: null, retrospectiveRecordedAt: null,
      });

      // Positive: MEETING_HELD with reported_meeting_at < resolved_at (note optional)
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Görüşme yapıldı', $4, 'CLOSED',
                 'MEETING_HELD', $5, '2026-12-01T10:00:00.000Z', '2026-12-01T09:45:00.000Z')
         RETURNING id`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).resolves.toMatchObject({ rowCount: 1 });

      // Positive: MEETING_HELD with reported_meeting_at = resolved_at and optional note
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, resolution_note, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Görüşme yapıldı', $4, 'CLOSED',
                 'MEETING_HELD', $5, '2026-12-01T10:00:00.000Z', 'Onaylandı.', '2026-12-01T10:00:00.000Z')
         RETURNING id`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).resolves.toMatchObject({ rowCount: 1 });

      // Negative: unknown resolution rejected
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Talep', $4, 'CLOSED',
                 'UNKNOWN_RES', $5, '2026-12-01T10:00:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_change_requests_resolution_check',
      });

      // Negative: MEETING_HELD without reported_meeting_at
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Talep', $4, 'CLOSED',
                 'MEETING_HELD', $5, '2026-12-01T10:00:00.000Z', NULL)`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_change_requests_meeting_held_check',
      });

      // Negative: MEETING_HELD with reported_meeting_at > resolved_at
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Talep', $4, 'CLOSED',
                 'MEETING_HELD', $5, '2026-12-01T10:00:00.000Z', '2026-12-01T10:01:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_change_requests_meeting_held_check',
      });

      // Negative: non-MEETING_HELD resolution with reported_meeting_at
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state,
            resolution, resolved_by, resolved_at, resolution_note, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Talep', $4, 'CLOSED',
                 'ACKNOWLEDGED_ONLY', $5, '2026-12-01T10:00:00.000Z', 'Not.', '2026-12-01T09:45:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID(), managerId],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_change_requests_meeting_held_check',
      });

      // Negative: OPEN request with reported_meeting_at
      await expect(pool.query(
        `INSERT INTO job_card_change_requests
           (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
            reason_code, reason_text, client_action_id, state, reported_meeting_at)
         VALUES ($1, $2, $3, '2026-12-01T09:30:00.000Z', 'ACCEPTED',
                 'OTHER', 'Talep', $4, 'OPEN', '2026-12-01T09:45:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID()],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_change_requests_meeting_held_check',
      });

      // 5. job_card_activity_logs_event_type_check
      await expect(pool.query(
        `INSERT INTO job_card_activity_logs
           (organization_id, job_card_id, actor_id, event_type, metadata, client_action_id)
         VALUES ($1, $2, $3, 'JOB_PAST_MEETING_RECORDED', '{"meetingAt":"2026-12-01T09:45:00.000Z"}'::jsonb, $4)`,
        [orgId, meetingCardId, staffId, randomUUID()],
      )).resolves.toMatchObject({ rowCount: 1 });

      await expect(pool.query(
        `INSERT INTO job_card_activity_logs
           (organization_id, job_card_id, actor_id, event_type, client_action_id)
         VALUES ($1, $2, $3, 'UNKNOWN_PM_EVENT', $4)`,
        [orgId, meetingCardId, staffId, randomUUID()],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_activity_logs_event_type_check',
      });

      // 6. job_card_lifecycle_intents_command_check
      await expect(pool.query(
        `INSERT INTO job_card_lifecycle_intents
           (organization_id, job_card_id, user_id, client_action_id, operation_key,
            command, expected_version, state, reserved_at, expires_at)
         VALUES ($1, $2, $3, $4, 'JOB_RECORD_PAST_MEETING',
                 'RECORD_PAST_MEETING', 1, 'PENDING',
                 '2026-12-01T10:00:00.000Z', '2026-12-01T10:01:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID()],
      )).resolves.toMatchObject({ rowCount: 1 });

      await expect(pool.query(
        `INSERT INTO job_card_lifecycle_intents
           (organization_id, job_card_id, user_id, client_action_id, operation_key,
            command, expected_version, state, reserved_at, expires_at)
         VALUES ($1, $2, $3, $4, 'JOB_UNKNOWN',
                 'UNKNOWN_PM_COMMAND', 1, 'PENDING',
                 '2026-12-01T10:00:00.000Z', '2026-12-01T10:01:00.000Z')`,
        [orgId, meetingCardId, staffId, randomUUID()],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'job_card_lifecycle_intents_command_check',
      });
    });
  }, 120_000);

  it('prior-definition guard fails closed and rolls back on any drifted constraint', async () => {
    const tamperedCases: Array<{
      table: string;
      constraint: string;
      replacementCheck: string;
      expectedErrorSubstring: string;
    }> = [
      {
        table: 'job_cards',
        constraint: 'job_cards_started_status_timestamp_check',
        replacementCheck: "CHECK (status <> 'COMPLETED' OR started_at IS NOT NULL)",
        expectedErrorSubstring: 'job_cards_started_status_timestamp_check must match the exact 072 definition',
      },
      {
        table: 'job_card_change_requests',
        constraint: 'job_card_change_requests_resolution_check',
        replacementCheck: "CHECK (resolution IS NULL OR resolution IN ('CANCELLED', 'REJECTED'))",
        expectedErrorSubstring: 'job_card_change_requests_resolution_check must match the exact 077 definition',
      },
      {
        table: 'job_card_change_requests',
        constraint: 'job_card_change_requests_closure_check',
        replacementCheck: "CHECK (state IN ('OPEN', 'CLOSED'))",
        expectedErrorSubstring: 'job_card_change_requests_closure_check must match the exact 077 definition',
      },
      {
        table: 'job_card_activity_logs',
        constraint: 'job_card_activity_logs_event_type_check',
        replacementCheck: "CHECK (event_type IN ('JOB_CREATED'))",
        expectedErrorSubstring: 'job_card_activity_logs_event_type_check must match the exact 071 definition',
      },
      {
        table: 'job_card_lifecycle_intents',
        constraint: 'job_card_lifecycle_intents_command_check',
        replacementCheck: "CHECK (command IN ('START'))",
        expectedErrorSubstring: 'job_card_lifecycle_intents_command_check must match the exact 065 definition',
      },
    ];

    const legacyDir = await mkdtemp(path.join(tmpdir(), 'pm-082-guard-'));
    try {
      await copyMigrationPrefix(legacyDir);
      for (const testCase of tamperedCases) {
        await withSchema(async (pool) => {
          const store = new PostgresMigrationStore(pool);
          const baseline = await runMigrations({ migrationsDirectory: legacyDir, store });
          expect(baseline.appliedVersions.at(-1)).toBe(MIGRATION_081);

          await pool.query(`ALTER TABLE ${testCase.table} DROP CONSTRAINT ${testCase.constraint}`);
          await pool.query(
            `ALTER TABLE ${testCase.table} ADD CONSTRAINT ${testCase.constraint} ${testCase.replacementCheck}`,
          );

          await expect(runMigrations({ migrationsDirectory, store })).rejects.toThrow(
            testCase.expectedErrorSubstring,
          );

          const applied = (await pool.query<{ version: string }>(
            'SELECT version FROM schema_migrations ORDER BY version ASC',
          )).rows.map((row) => row.version);
          expect(applied.at(-1)).toBe(MIGRATION_081);
          expect(applied).not.toContain(MIGRATION_082);

          const addedCols = (await pool.query<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns
              WHERE table_schema = current_schema()
                AND ((table_name = 'job_cards' AND column_name = 'retrospective_recorded_at')
                  OR (table_name = 'job_card_change_requests' AND column_name = 'reported_meeting_at'))`,
          )).rows;
          expect(addedCols).toEqual([]);
        });
      }
    } finally {
      await rm(legacyDir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe.skipIf(!databaseUrl)('Outcome continuity migrations 084 through 090', () => {
  it.each([
    [82, MIGRATION_082, [MIGRATION_083, MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090]],
    [83, MIGRATION_083, [MIGRATION_084, MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090]],
    [84, MIGRATION_084, [MIGRATION_085, MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090]],
    [85, MIGRATION_085, [MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090]],
  ] as const)('upgrades 0%i without rewriting the prefix or reapplying it', async (through, head, pending) => {
    const prefix = await mkdtemp(path.join(tmpdir(), 'outcome-prefix-'));
    try {
      await copyMigrationPrefix(prefix, through);
      await withSchema(async (pool) => {
        const store = new PostgresMigrationStore(pool);
        const initial = await runMigrations({ migrationsDirectory: prefix, store });
        expect(initial.appliedVersions.at(-1)).toBe(head);
        const history = async () => (await pool.query(
          'SELECT version, applied_at, xmin::text FROM schema_migrations WHERE version <= $1 ORDER BY version', [head],
        )).rows;
        const before = await history();
        expect(before).toHaveLength(through);
        expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: pending });
        expect(await runMigrations({ migrationsDirectory, store })).toEqual({ appliedVersions: [] });
        expect(await history()).toEqual(before);
      });
    } finally {
      await rm(prefix, { recursive: true, force: true });
    }
  });
});
