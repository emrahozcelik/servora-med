import { inactiveStaffImpact } from '../scripts/inactive-staff-impact.js';
import { importPersonnel } from '../src/modules/people/personnel-onboarding-import.js';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capturePeopleLedger, checkpoint, reconcilePeople } from '../src/modules/backup/restore/people.js';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../src/app.js';
import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { createSessionToken } from '../src/modules/auth/crypto.js';
import type { SafeUser } from '../src/modules/auth/types.js';
import { PostgresAuthRepository } from '../src/modules/auth/repository.js';
import { PostgresCalendarReminderWorkerRepository } from '../src/modules/calendar/reminder-worker.js';
import { InMemoryRealtimeEventBus } from '../src/modules/realtime/event-bus.js';
import { PostgresRealtimeEventRepository } from '../src/modules/realtime/repository.js';
import { RealtimeService } from '../src/modules/realtime/service.js';
import { parseJobCardCreateInput } from '../src/modules/job-cards/create-input.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { gatePoolStatements, waitFor } from './support/lifecycle-intent-harness.js';
import { AuthCredentialAdministration, PostgresSessionRevocationPort } from '../src/modules/auth/admin-ports.js';
import { PostgresPeopleRepository } from '../src/modules/people/repository.js';
import { PostgresWebPushRepository, PostgresWebPushTransaction } from '../src/modules/web-push/repository.js';
import { PostgresReportsRepository } from '../src/modules/reports/repository.js';
import { PostgresReportReadSnapshot } from '../src/modules/reports/read-snapshot.js';
import { PeopleService } from '../src/modules/people/service.js';
import { jpegAvatarBytes } from './avatar-fixtures.js';
import {
  computeStaffOffboardingRequestHash,
  PostgresStaffOffboardingService,
  type OffboardingDecisionInput,
  type StaffOffboardingPlan,
} from '../src/modules/people/offboarding.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const at = new Date('2026-08-25T09:00:00.000Z');

const sseConfig = {
  nodeEnv: 'test' as const,
  host: '127.0.0.1',
  port: 0,
  databaseUrl: databaseUrl ?? 'postgresql://unused-r4a-sse',
  logLevel: 'silent',
  corsOrigin: 'http://127.0.0.1:5173',
  sessionTtlSeconds: 28_800,
  loginRateLimitMax: 5,
  rateLimitWindowMs: 60_000,
  trustedProxy: 'loopback' as const,
  healthSchemaVersion: null,
  releaseSha: 'dev',
  actionScopedGeolocationEnabled: false,
  reverseGeocoderProvider: null,
  googleGeocodingApiKey: null,
  reverseGeocoderTimeoutMs: 2_000,
  geocodingUserDailyLimit: 15,
  geocodingOrganizationDailyLimit: 250,
  geocodingGlobalMonthlyLimit: 8_000,
  webPush: { enabled: false, vapidSubject: null, vapidPublicKey: null, vapidPrivateKey: null },
};

type SseClient = Readonly<{
  firstFrame: Promise<string>;
  ended: Promise<void>;
  abort: () => Promise<void>;
}>;

function timeout<T>(promise: Promise<T>, label: string, milliseconds = 2_000) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), milliseconds);
    }),
  ]).finally(() => { if (timer) clearTimeout(timer); });
}

async function openSse(url: string, token: string): Promise<SseClient> {
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: { cookie: `servora_session=${token}` },
    signal: controller.signal,
  });
  if (response.status !== 200 || !response.body) {
    controller.abort();
    throw new Error(`Expected SSE 200, received ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let resolveFirst!: (frame: string) => void;
  const firstFrame = new Promise<string>((resolve) => { resolveFirst = resolve; });
  let resolveEnded!: () => void;
  const ended = new Promise<void>((resolve) => { resolveEnded = resolve; });
  void (async () => {
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        while (true) {
          const separator = buffer.indexOf('\n\n');
          if (separator < 0) break;
          resolveFirst(buffer.slice(0, separator));
          resolveFirst = () => undefined;
          buffer = buffer.slice(separator + 2);
        }
      }
    } catch {
      // Aborting a test stream is expected.
    } finally {
      resolveEnded();
    }
  })();
  return {
    firstFrame,
    ended,
    async abort() { controller.abort(); await ended; },
  };
}

type Fixture = Readonly<{
  pool: Pool;
  organizationId: string;
  otherOrganizationId: string;
  admin: SafeUser;
  manager: SafeUser;
  target: SafeUser;
  replacementB: SafeUser;
  replacementC: SafeUser;
  otherAdmin: SafeUser;
  service: PostgresStaffOffboardingService;
  disconnectUser: ReturnType<typeof vi.fn>;
  ids: Readonly<{
    activeJob: string;
    acceptedJob: string;
    waitingJob: string;
    completedJob: string;
    cancelledJob: string;
    invalidatedJob: string;
    customer: string;
    futureCalendar: string;
    pastCalendar: string;
    pendingReminder: string;
    claimedReminder: string;
    claimedLease: string;
    jobConversation: string;
    directConversation: string;
  }>;
}>;

async function insertUser(pool: Pool, organizationId: string, role: SafeUser['role'], name: string,
  isActive = true, id: string = randomUUID()) {
  const row = (await pool.query<SafeUser>(
    `INSERT INTO users (organization_id, name, email, password_hash, role, is_active, id)
     VALUES ($1, $2, $3, 'r4a-test-hash', $4, $5, $6)
     RETURNING id, organization_id AS "organizationId", name, email, role,
       must_change_password AS "mustChangePassword", is_active AS "isActive", version`,
    [organizationId, name, `${randomUUID()}@r4a.test`, role, isActive, id],
  )).rows[0]!;
  if (role === 'STAFF') {
    await pool.query(
      `INSERT INTO staff_profiles (organization_id, user_id, title) VALUES ($1, $2, 'Field Staff')`,
      [organizationId, row.id],
    );
  }
  return row;
}

async function insertSession(pool: Pool, userId: string) {
  const token = createSessionToken();
  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, created_at)
     VALUES ($1, $2, '2099-01-01T00:00:00Z', '2026-08-25T08:00:00Z')`,
    [userId, token.tokenHash],
  );
  return token.rawToken;
}

async function insertJob(
  pool: Pool,
  input: Readonly<{
    organizationId: string;
    assignedTo: string;
    createdBy: string;
    status: string;
    customerId?: string;
    scheduledAt?: Date;
    scheduledEndsAt?: Date;
    followUpAssignee?: string;
  }>,
) {
  const id = randomUUID();
  const fields = {
    startedAt: ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'].includes(input.status) ? at : null,
    acceptedAt: input.status === 'ACCEPTED' ? at : null,
    acceptedBy: input.status === 'ACCEPTED' ? input.assignedTo : null,
    staffCompletedAt: ['WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'].includes(input.status) ? at : null,
    staffCompletedBy: ['WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'].includes(input.status) ? input.assignedTo : null,
    managerApprovedAt: input.status === 'COMPLETED' ? at : null,
    managerApprovedBy: input.status === 'COMPLETED' ? input.createdBy : null,
    cancelledAt: input.status === 'CANCELLED' ? at : null,
    cancelledBy: input.status === 'CANCELLED' ? input.createdBy : null,
    cancelReason: input.status === 'CANCELLED' ? 'R4A test cancellation' : null,
    invalidatedAt: input.status === 'INVALIDATED' ? at : null,
    invalidatedBy: input.status === 'INVALIDATED' ? input.createdBy : null,
    invalidationReasonCode: input.status === 'INVALIDATED' ? 'DUPLICATE' : null,
    revisionRequestedAt: input.status === 'REVISION_REQUESTED' ? at : null,
    revisionRequestedBy: input.status === 'REVISION_REQUESTED' ? input.createdBy : null,
    revisionReason: input.status === 'REVISION_REQUESTED' ? 'Clarify clinic outcome' : null,
    followUpAt: input.followUpAssignee ? new Date('2026-08-26T09:00:00.000Z') : null,
    followUpType: input.followUpAssignee ? 'GENERAL_TASK' : null,
    followUpOrigin: input.followUpAssignee ? 'SYSTEM' : null,
    followUpBy: input.followUpAssignee ? input.createdBy : null,
    followUpInstructions: input.followUpAssignee ? 'R4A follow-up responsibility' : null,
  };
  await pool.query(
    `INSERT INTO job_cards (
       id, organization_id, type, status, title, customer_id, assigned_to, created_by,
       scheduled_at, scheduled_ends_at, started_at, accepted_at, accepted_by,
       staff_completed_at, staff_completed_by, manager_approved_at, manager_approved_by,
       cancelled_at, cancelled_by, cancel_reason, invalidated_at, invalidated_by,
       invalidation_reason_code, revision_requested_at, revision_requested_by, revision_reason,
       follow_up_proposed_at, follow_up_proposed_type, follow_up_proposed_assignee,
       follow_up_proposal_instructions, follow_up_proposal_origin, follow_up_proposed_by
     ) VALUES (
       $1, $2, 'GENERAL_TASK', $3, $4, $5, $6, $7,
       $8, $9, $10, $11, $12, $13, $14, $15, $16,
       $17, $18, $19, $20, $21, $22, $23, $24, $25,
       $26, $27, $28, $29, $30, $31
     )`,
    [id, input.organizationId, input.status, `R4A ${input.status}`, input.customerId ?? null,
      input.assignedTo, input.createdBy, input.scheduledAt ?? null, input.scheduledEndsAt ?? null,
      fields.startedAt, fields.acceptedAt, fields.acceptedBy, fields.staffCompletedAt,
      fields.staffCompletedBy, fields.managerApprovedAt, fields.managerApprovedBy,
      fields.cancelledAt, fields.cancelledBy, fields.cancelReason, fields.invalidatedAt,
      fields.invalidatedBy, fields.invalidationReasonCode, fields.revisionRequestedAt,
      fields.revisionRequestedBy, fields.revisionReason, fields.followUpAt, fields.followUpType,
      input.followUpAssignee ?? null, fields.followUpInstructions, fields.followUpOrigin,
      fields.followUpBy],
  );
  return id;
}

async function withFixture(run: (fixture: Fixture) => Promise<void>) {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `r4a_offboarding_${randomUUID().replaceAll('-', '')}`;
  let pool: Pool | null = null;
  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
    await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });

    const organizationId = (await pool.query<{ id: string }>(
      `INSERT INTO organizations (name, timezone) VALUES ('R4A Organization', 'Europe/Istanbul') RETURNING id`,
    )).rows[0]!.id;
    const otherOrganizationId = (await pool.query<{ id: string }>(
      `INSERT INTO organizations (name, timezone) VALUES ('R4A Other', 'Europe/Istanbul') RETURNING id`,
    )).rows[0]!.id;
    const admin = await insertUser(pool, organizationId, 'ADMIN', 'R4A Admin');
    const manager = await insertUser(pool, organizationId, 'MANAGER', 'R4A Manager');
    const target = await insertUser(pool, organizationId, 'STAFF', 'R4A Target');
    const replacementB = await insertUser(pool, organizationId, 'STAFF', 'R4A Replacement B');
    const replacementC = await insertUser(pool, organizationId, 'STAFF', 'R4A Replacement C');
    const otherAdmin = await insertUser(pool, otherOrganizationId, 'ADMIN', 'Other Admin');

    const customer = (await pool.query<{ id: string }>(
      `INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id)
       VALUES ($1, 'R4A Clinic', 'clinic', 'active', $2) RETURNING id`,
      [organizationId, target.id],
    )).rows[0]!.id;
    const activeJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'IN_PROGRESS', customerId: customer,
      scheduledAt: new Date('2026-08-26T11:00:00.000Z'), scheduledEndsAt: new Date('2026-08-26T12:00:00.000Z'),
      followUpAssignee: target.id,
    });
    const acceptedJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'ACCEPTED', customerId: customer,
    });
    const waitingJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'WAITING_APPROVAL',
    });
    const completedJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'COMPLETED',
    });
    const cancelledJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'CANCELLED',
    });
    const invalidatedJob = await insertJob(pool, {
      organizationId, assignedTo: target.id, createdBy: admin.id, status: 'INVALIDATED',
    });

    const futureCalendar = (await pool.query<{ id: string }>(
      `INSERT INTO calendar_events
        (organization_id, assigned_user_id, title, starts_at, ends_at, timezone, created_by, updated_by)
       VALUES ($1, $2, 'Future event', '2026-08-27T10:00:00Z', '2026-08-27T11:00:00Z', 'Europe/Istanbul', $3, $3)
       RETURNING id`,
      [organizationId, target.id, admin.id],
    )).rows[0]!.id;
    const pastCalendar = (await pool.query<{ id: string }>(
      `INSERT INTO calendar_events
        (organization_id, assigned_user_id, title, starts_at, ends_at, timezone, created_by, updated_by)
       VALUES ($1, $2, 'Past event', '2026-08-24T10:00:00Z', '2026-08-24T11:00:00Z', 'Europe/Istanbul', $3, $3)
       RETURNING id`,
      [organizationId, target.id, admin.id],
    )).rows[0]!.id;
    const pendingReminder = (await pool.query<{ id: string }>(
      `INSERT INTO calendar_reminders
        (organization_id, calendar_event_id, recipient_user_id, remind_at, next_attempt_at, dedupe_key)
       VALUES ($1, $2, $3, '2026-08-27T09:30:00Z', '2026-08-27T09:30:00Z', $4)
       RETURNING id`,
      [organizationId, futureCalendar, target.id, `R4A:PENDING:${randomUUID()}`],
    )).rows[0]!.id;
    const claimedLease = randomUUID();
    const claimedReminder = (await pool.query<{ id: string }>(
      `INSERT INTO calendar_reminders
        (organization_id, job_card_id, recipient_user_id, remind_at, next_attempt_at,
         state, lease_token, lease_until, dedupe_key)
       VALUES ($1, $2, $3, '2026-08-26T10:30:00Z', '2026-08-26T10:30:00Z',
         'CLAIMED', $4, '2026-08-26T10:45:00Z', $5)
       RETURNING id`,
      [organizationId, activeJob, target.id, claimedLease, `R4A:CLAIMED:${randomUUID()}`],
    )).rows[0]!.id;

    const jobConversation = randomUUID();
    await pool.query(
      `INSERT INTO conversations (id, organization_id, direct_key, context_type, job_id)
       VALUES ($1, $2, $3, 'JOB', $4)`,
      [jobConversation, organizationId, `R4A:JOB:${activeJob}`, activeJob],
    );
    await pool.query(
      `INSERT INTO conversation_participants (organization_id, conversation_id, user_id)
       VALUES ($1, $2, $3)`,
      [organizationId, jobConversation, target.id],
    );
    const directConversation = randomUUID();
    await pool.query(
      `INSERT INTO conversations (id, organization_id, direct_key, context_type)
       VALUES ($1, $2, $3, 'GENERAL')`,
      [directConversation, organizationId, `R4A:GENERAL:${randomUUID()}`],
    );
    await pool.query(
      `INSERT INTO conversation_participants (organization_id, conversation_id, user_id)
       VALUES ($1, $2, $3)`,
      [organizationId, directConversation, target.id],
    );
    await pool.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, '2099-01-01T00:00:00Z', '2026-08-25T08:00:00Z')`,
      [target.id, randomUUID().replaceAll('-', '').padEnd(64, '0')],
    );

    const disconnectUser = vi.fn();
    const service = new PostgresStaffOffboardingService(pool, { disconnectUser }, () => new Date(at));
    await run({
      pool, organizationId, otherOrganizationId, admin, manager, target, replacementB, replacementC,
      otherAdmin, service, disconnectUser,
      ids: {
        activeJob, acceptedJob, waitingJob, completedJob, cancelledJob, invalidatedJob,
        customer, futureCalendar, pastCalendar, pendingReminder, claimedReminder,
        jobConversation, directConversation,
        claimedLease,
      },
    });
  } finally {
    await pool?.end();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  }
}

function decisions(plan: StaffOffboardingPlan, input: Partial<OffboardingDecisionInput> = {}): OffboardingDecisionInput {
  return {
    clientActionId: 'r4a-happy-path',
    planHash: plan.planHash,
    reasonCode: 'ACCESS_ENDED',
    jobDecisions: plan.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: 'replacement-b' })),
    calendarDecisions: plan.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: 'replacement-c' })),
    followUpDecisions: plan.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: 'replacement-b' })),
    customerDecisions: plan.customers.map((item) => ({ customerId: item.id, action: 'REASSIGN' as const, replacementUserId: 'replacement-b' })),
    reminderDecisions: plan.reminders.map((item) => ({ reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: 'replacement-c' })),
    ...input,
  };
}

function actualDecisions(fixture: Fixture, plan: StaffOffboardingPlan, clientActionId: string): OffboardingDecisionInput {
  return decisions(plan, {
    clientActionId,
    jobDecisions: plan.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: fixture.replacementB.id })),
    calendarDecisions: plan.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: fixture.replacementC.id })),
    followUpDecisions: plan.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: fixture.replacementB.id })),
    customerDecisions: plan.customers.map((item) => ({ customerId: item.id, action: 'REASSIGN' as const, replacementUserId: fixture.replacementB.id })),
    reminderDecisions: plan.reminders.map((item) => ({ reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: fixture.replacementC.id })),
  });
}

describe.skipIf(!databaseUrl)('R4A Staff offboarding on real PostgreSQL', () => {
  it('previews and atomically transfers only active responsibilities, preserves history, and replays exactly', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      expect(plan.jobs.map((item) => item.id)).toEqual(expect.arrayContaining([
        fixture.ids.activeJob, fixture.ids.acceptedJob, fixture.ids.waitingJob,
      ]));
      expect(plan.jobs.map((item) => item.id)).not.toEqual(expect.arrayContaining([
        fixture.ids.completedJob, fixture.ids.cancelledJob, fixture.ids.invalidatedJob,
      ]));
      expect(plan.customers.map((item) => item.id)).toContain(fixture.ids.customer);
      expect(plan.calendar.map((item) => item.id)).toEqual([fixture.ids.futureCalendar]);
      expect(plan.reminders.map((item) => item.id)).toEqual(expect.arrayContaining([
        fixture.ids.pendingReminder, fixture.ids.claimedReminder,
      ]));

      const input = decisions(plan, {
        jobDecisions: plan.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: fixture.replacementB.id })),
        calendarDecisions: plan.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: fixture.replacementC.id })),
        followUpDecisions: plan.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: fixture.replacementB.id })),
        customerDecisions: plan.customers.map((item) => ({ customerId: item.id, action: 'REASSIGN' as const, replacementUserId: fixture.replacementB.id })),
        reminderDecisions: plan.reminders.map((item) => ({ reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: fixture.replacementC.id })),
      });
      // JOB-010 §1a: an early-start authorization held by the offboarded Staff
      // member is voided one-way by the transfer, in the same transaction.
      // The active job already carries its planned interval; the authorization
      // was granted before START and survives it.
      await fixture.pool.query(
        `INSERT INTO job_card_early_start_authorizations
           (organization_id, job_card_id, assignee_user_id, schedule_revision_no,
            scheduled_at, scheduled_ends_at, granted_by, granted_at, client_action_id)
         SELECT j.organization_id, j.id, j.assigned_to, 1, j.scheduled_at,
                j.scheduled_ends_at, $2, $3, $4
           FROM job_cards j
          WHERE j.id = $1 AND j.scheduled_at IS NOT NULL`,
        [fixture.ids.activeJob, fixture.admin.id, '2026-08-25T08:00:00.000Z', randomUUID()],
      );
      const response = await fixture.service.execute(fixture.admin, fixture.target.id, input);
      expect(response.status).toBe('OFFBOARDED');
      expect(fixture.disconnectUser).toHaveBeenCalledWith(fixture.organizationId, fixture.target.id);
      const state = await fixture.pool.query<{
        target_active: boolean; active_job_assignee: string; accepted_status: string;
        accepted_at: Date | null; accepted_by: string | null;
        completed_assignee: string; cancelled_assignee: string; invalidated_assignee: string;
        customer_assignee: string; calendar_assignee: string; past_calendar_assignee: string;
        follow_up_assignee: string; pending_recipient: string; claimed_recipient: string;
        revoked_sessions: string; audit_count: string; completed_receipts: string;
      }>(
        `SELECT
          (SELECT is_active FROM users WHERE id = $1) AS target_active,
          (SELECT assigned_to FROM job_cards WHERE id = $2) AS active_job_assignee,
          (SELECT status FROM job_cards WHERE id = $3) AS accepted_status,
          (SELECT accepted_at FROM job_cards WHERE id = $3) AS accepted_at,
          (SELECT accepted_by FROM job_cards WHERE id = $3) AS accepted_by,
          (SELECT assigned_to FROM job_cards WHERE id = $4) AS completed_assignee,
          (SELECT assigned_to FROM job_cards WHERE id = $5) AS cancelled_assignee,
          (SELECT assigned_to FROM job_cards WHERE id = $6) AS invalidated_assignee,
          (SELECT assigned_staff_user_id FROM customers WHERE id = $7) AS customer_assignee,
          (SELECT assigned_user_id FROM calendar_events WHERE id = $8) AS calendar_assignee,
          (SELECT assigned_user_id FROM calendar_events WHERE id = $9) AS past_calendar_assignee,
          (SELECT follow_up_proposed_assignee FROM job_cards WHERE id = $2) AS follow_up_assignee,
          (SELECT recipient_user_id FROM calendar_reminders WHERE id = $10) AS pending_recipient,
          (SELECT recipient_user_id FROM calendar_reminders WHERE id = $11) AS claimed_recipient,
          (SELECT count(*)::text FROM sessions WHERE user_id = $1 AND revoked_at IS NOT NULL) AS revoked_sessions,
          (SELECT count(*)::text FROM audit_events WHERE subject_id = $1 AND event_type = 'USER_OFFBOARDED') AS audit_count,
          (SELECT count(*)::text FROM processed_actions WHERE operation_key = $12 AND status = 'completed') AS completed_receipts`,
        [fixture.target.id, fixture.ids.activeJob, fixture.ids.acceptedJob, fixture.ids.completedJob,
          fixture.ids.cancelledJob, fixture.ids.invalidatedJob, fixture.ids.customer,
          fixture.ids.futureCalendar, fixture.ids.pastCalendar, fixture.ids.pendingReminder,
          fixture.ids.claimedReminder, `USER_OFFBOARDING:${fixture.target.id}`],
      );
      expect(state.rows[0]).toMatchObject({
        target_active: false,
        active_job_assignee: fixture.replacementB.id,
        accepted_status: 'NEW', accepted_at: null, accepted_by: null,
        completed_assignee: fixture.target.id, cancelled_assignee: fixture.target.id,
        invalidated_assignee: fixture.target.id,
        customer_assignee: fixture.replacementB.id,
        calendar_assignee: fixture.replacementC.id, past_calendar_assignee: fixture.target.id,
        follow_up_assignee: fixture.replacementB.id,
        pending_recipient: fixture.replacementC.id, claimed_recipient: fixture.replacementC.id,
        revoked_sessions: '1', audit_count: '1', completed_receipts: '1',
      });

      // FOUNDATION-1: every assigned_to change through offboarding writes an
      // OFFBOARDING assignment-history row atomically with the mutation.
      const offboardingHistory = await fixture.pool.query<{
        job_card_id: string; from_user_id: string; to_user_id: string;
        changed_by: string; source: string; activity_id: string | null;
      }>(
        `SELECT job_card_id, from_user_id, to_user_id, changed_by, source, activity_id
           FROM job_card_assignment_history
          WHERE source = 'OFFBOARDING'
          ORDER BY job_card_id`,
      );
      expect(offboardingHistory.rows).toHaveLength(plan.jobs.length);
      for (const row of offboardingHistory.rows) {
        expect(row).toMatchObject({
          from_user_id: fixture.target.id,
          to_user_id: fixture.replacementB.id,
          changed_by: fixture.admin.id,
          source: 'OFFBOARDING',
        });
        expect(row.activity_id).not.toBeNull();
      }
      const earlyStart = await fixture.pool.query<{
        voided_at: Date | null; void_reason: string | null;
      }>(
        `SELECT voided_at, void_reason FROM job_card_early_start_authorizations
          WHERE job_card_id = $1 AND assignee_user_id = $2`,
        [fixture.ids.activeJob, fixture.target.id],
      );
      expect(earlyStart.rows).toEqual([
        expect.objectContaining({ voided_at: expect.any(Date), void_reason: 'OFFBOARDING_TRANSFER' }),
      ]);
      // JOB-010 release 2b flag off: the transfer keeps the release 2a
      // notification surface exactly — no in-app notification row is written
      // for the replacement.
      const offboardingNotifications = await fixture.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM in_app_notifications WHERE organization_id = $1`,
        [fixture.organizationId],
      );
      expect(offboardingNotifications.rows[0]!.count).toBe('0');
      const completedHistory = await fixture.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM job_card_assignment_history
          WHERE job_card_id = ANY($1::uuid[])`,
        [[fixture.ids.completedJob, fixture.ids.cancelledJob, fixture.ids.invalidatedJob]],
      );
      expect(completedHistory.rows[0]!.count).toBe('0');

      const participants = await fixture.pool.query<{ user_id: string }>(
        `SELECT user_id FROM conversation_participants WHERE conversation_id = $1 ORDER BY user_id`,
        [fixture.ids.jobConversation],
      );
      expect(participants.rows.map((row) => row.user_id)).toEqual([fixture.replacementB.id]);
      const directParticipants = await fixture.pool.query<{ user_id: string }>(
        `SELECT user_id FROM conversation_participants WHERE conversation_id = $1`,
        [fixture.ids.directConversation],
      );
      expect(directParticipants.rows.map((row) => row.user_id)).toEqual([fixture.target.id]);

      const replay = await fixture.service.execute(fixture.admin, fixture.target.id, input);
      expect(replay).toEqual(response);
      expect(fixture.disconnectUser).toHaveBeenCalledTimes(1);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, {
        ...input, reasonCode: 'ROLE_CHANGED',
      })).rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED', statusCode: 409 });
      await fixture.pool.query(`UPDATE users SET role = 'MANAGER' WHERE id = $1`, [fixture.admin.id]);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, input))
        .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      expect((await fixture.pool.query(
        `SELECT count(*)::text AS count FROM audit_events WHERE subject_id = $1 AND event_type = 'USER_OFFBOARDED'`,
        [fixture.target.id],
      )).rows[0]!.count).toBe('1');
    });
  });

  it('resets current acceptance while preserving prior events and requiring the replacement to accept before start', async () => {
    await withFixture(async (f) => {
      const jobs = new JobCardService(new PostgresJobCardRepository(f.pool), () => new Date(at));
      const created = await jobs.create(f.manager, parseJobCardCreateInput({
        clientActionId: randomUUID(), type: 'GENERAL_TASK', title: 'Dental clinic coordination', assignedTo: f.target.id,
      }));
      const accepted = await jobs.acceptAssignment(f.target, created.id, {
        clientActionId: randomUUID(), expectedVersion: created.version,
      });
      const historyBefore = await snapshotJobHistory(f.pool, created.id);
      const plan = await f.service.preview(f.admin, f.target.id);
      const request = actualDecisions(f, plan, randomUUID());
      const response = await f.service.execute(f.admin, f.target.id, request);
      const transferred = await jobs.detail(f.replacementB, created.id);
      expect(transferred).toMatchObject({ status: 'NEW', version: accepted.version + 1,
        workflowContext: { lifecycle: { acceptedAt: null, acceptedBy: null } } });
      expect(transferred.workflowContext.allowedCommands).toContain('ACCEPT_ASSIGNMENT');
      expect(transferred.workflowContext.allowedCommands).not.toContain('START');
      await expect(jobs.start(f.replacementB, created.id, {
        clientActionId: randomUUID(), expectedVersion: transferred.version,
      })).rejects.toMatchObject({ code: 'INVALID_TRANSITION', statusCode: 409 });
      await expect(jobs.acceptAssignment(f.target, created.id, {
        clientActionId: randomUUID(), expectedVersion: transferred.version,
      })).rejects.toMatchObject({ statusCode: 403 });
      const priorActivities = await f.pool.query(
        `SELECT to_jsonb(t) AS row FROM job_card_activity_logs t
          WHERE job_card_id = $1 AND event_type <> 'JOB_ASSIGNED' ORDER BY to_jsonb(t)::text`, [created.id],
      );
      expect(priorActivities.rows).toEqual(historyBefore.job_card_activity_logs);
      const assignment = (await f.pool.query(
        `SELECT old_value, new_value FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNED'`, [created.id],
      )).rows;
      expect(assignment).toEqual([{
        old_value: { assignedTo: f.target.id, status: 'ACCEPTED' },
        new_value: { assignedTo: f.replacementB.id, status: 'NEW' },
      }]);
      const acceptInput = { clientActionId: randomUUID(), expectedVersion: transferred.version };
      const reaccepted = await jobs.acceptAssignment(f.replacementB, created.id, acceptInput);
      expect(reaccepted).toMatchObject({ status: 'ACCEPTED', workflowContext: { lifecycle: { acceptedBy: { id: f.replacementB.id } } } });
      expect(await jobs.acceptAssignment(f.replacementB, created.id, acceptInput)).toMatchObject({ version: reaccepted.version });
      const started = await jobs.start(f.replacementB, created.id, {
        clientActionId: randomUUID(), expectedVersion: reaccepted.version,
      });
      expect(started.status).toBe('IN_PROGRESS');
      const after = await snapshotOffboardingState(f.pool);
      expect(await f.service.execute(f.admin, f.target.id, request)).toEqual(response);
      expect(await snapshotOffboardingState(f.pool)).toEqual(after);
      expect((await f.pool.query(
        `SELECT actor_id FROM job_card_activity_logs WHERE job_card_id = $1 AND event_type = 'JOB_ACCEPTED'
          ORDER BY created_at, id`, [created.id],
      )).rows.map((row) => row.actor_id)).toEqual([f.target.id, f.replacementB.id]);
    });
  });

  it('preserves a breached late-start commitment before clearing the old acceptance', async () => {
    await withFixture(async (f) => {
      const baseline = (await f.pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
      const jobs = new JobCardService(new PostgresJobCardRepository(f.pool), () => new Date(baseline.getTime() - 7_200_000));
      const created = await jobs.create(f.target, parseJobCardCreateInput({
        clientActionId: randomUUID(), type: 'PRODUCT_DELIVERY', title: 'Accepted clinic delivery', assignedTo: f.target.id,
        customerId: f.ids.customer, scheduledAt: new Date(baseline.getTime() - 3_600_000).toISOString(),
      }));
      expect(created.status).toBe('ACCEPTED');
      const offboarding = new PostgresStaffOffboardingService(f.pool, undefined, () => baseline);
      const plan = await offboarding.preview(f.admin, f.target.id);
      const input = actualDecisions(f, plan, randomUUID());
      const before = await snapshotOffboardingState(f.pool);
      await f.pool.query(`CREATE FUNCTION of01_fail_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'OF01 late rollback'; END $$;
        CREATE TRIGGER of01_fail_deactivation BEFORE UPDATE OF is_active ON users
        FOR EACH ROW WHEN (NOT NEW.is_active) EXECUTE FUNCTION of01_fail_deactivation()`);
      await expect(offboarding.execute(f.admin, f.target.id, input)).rejects.toThrow('OF01 late rollback');
      expect(await snapshotOffboardingState(f.pool)).toEqual(before);
      await f.pool.query('DROP TRIGGER of01_fail_deactivation ON users');
      await offboarding.execute(f.admin, f.target.id, input);
      const incidents = await f.pool.query(`SELECT delay_type, accountable_user_id, accountable_source, recovered_at
        FROM job_card_overdue_incidents WHERE job_card_id=$1`, [created.id]);
      expect(incidents.rows).toEqual([{ delay_type: 'LATE_START', accountable_user_id: f.target.id,
        accountable_source: 'ASSIGNMENT_AT_BREACH', recovered_at: null }]);
      await offboarding.execute(f.admin, f.target.id, input);
      expect((await f.pool.query('SELECT count(*)::int AS n FROM job_card_overdue_incidents WHERE job_card_id=$1',
        [created.id])).rows[0]!.n).toBe(1);
    });
  });

  it('fails atomically if a breached acceptance has no provable governing schedule revision', async () => {
    await withFixture(async (f) => {
      await f.pool.query(`UPDATE job_cards SET type='PRODUCT_DELIVERY', customer_id=$2,
        scheduled_at='2026-08-25T07:00:00Z', scheduled_ends_at='2026-08-25T07:30:00Z' WHERE id=$1`,
      [f.ids.acceptedJob, f.ids.customer]);
      const plan = await f.service.preview(f.admin, f.target.id);
      const before = await snapshotOffboardingState(f.pool);
      await expect(f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID())))
        .rejects.toMatchObject({ code: 'OVERDUE_INCIDENT_REVISION_MISSING', statusCode: 500 });
      expect(await snapshotOffboardingState(f.pool)).toEqual(before);
    });
  });

  it('rejects stale plans, invalid replacements, wrong roles, and cross-organization targets without mutation', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const invalidReplacementInput = decisions(plan, {
        jobDecisions: plan.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: fixture.replacementB.id })),
        calendarDecisions: plan.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: fixture.replacementC.id })),
        followUpDecisions: plan.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: fixture.replacementB.id })),
        customerDecisions: plan.customers.map((item) => ({ customerId: item.id, action: 'REASSIGN' as const, replacementUserId: fixture.replacementB.id })),
        reminderDecisions: plan.reminders.map((item) => ({ reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: fixture.replacementC.id })),
      });
      await fixture.pool.query(`UPDATE users SET is_active = FALSE WHERE id = $1`, [fixture.replacementB.id]);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, invalidReplacementInput))
        .rejects.toMatchObject({ code: 'INVALID_REPLACEMENT_STAFF', statusCode: 409 });
      expect((await fixture.pool.query(`SELECT is_active FROM users WHERE id = $1`, [fixture.target.id])).rows[0]!.is_active).toBe(true);
      expect((await fixture.pool.query(`SELECT count(*)::text AS count FROM audit_events WHERE subject_id = $1`, [fixture.target.id])).rows[0]!.count).toBe('0');

      await expect(fixture.service.preview(fixture.manager, fixture.target.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(fixture.service.preview(fixture.admin, fixture.otherAdmin.id)).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
      await expect(fixture.service.preview(fixture.admin, fixture.manager.id)).rejects.toMatchObject({ code: 'OFFBOARDING_TARGET_NOT_STAFF' });

      await fixture.pool.query(`UPDATE users SET is_active = TRUE WHERE id = $1`, [fixture.replacementB.id]);
      const stalePlan = await fixture.service.preview(fixture.admin, fixture.target.id);
      await fixture.pool.query(`UPDATE customers SET name = 'Changed customer', version = version + 1 WHERE id = $1`, [fixture.ids.customer]);
      const staleInput = decisions(stalePlan, {
        jobDecisions: stalePlan.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: fixture.replacementB.id })),
        calendarDecisions: stalePlan.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: fixture.replacementC.id })),
        followUpDecisions: stalePlan.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: fixture.replacementB.id })),
        customerDecisions: stalePlan.customers.map((item) => ({ customerId: item.id, action: 'REASSIGN' as const, replacementUserId: fixture.replacementB.id })),
        reminderDecisions: stalePlan.reminders.map((item) => ({ reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: fixture.replacementC.id })),
      });
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, staleInput))
        .rejects.toMatchObject({ code: 'STALE_PLAN', statusCode: 409 });
      expect((await fixture.pool.query(`SELECT is_active FROM users WHERE id = $1`, [fixture.target.id])).rows[0]!.is_active).toBe(true);
      expect((await fixture.pool.query(`SELECT count(*)::text AS count FROM processed_actions WHERE status = 'completed'`, [])).rows[0]!.count).toBe('0');
    });
  });

  it.each(['ACCEPT_ASSIGNMENT', 'START'] as const)('rejects a stale %s waiting behind an offboarding reset', async (command) => {
    await withFixture(async (f) => {
      const gate = gatePoolStatements(f.pool, 'UPDATE users SET is_active = FALSE');
      const offboarding = new PostgresStaffOffboardingService(gate.pool, undefined, () => new Date(at));
      const plan = await offboarding.preview(f.admin, f.target.id);
      const execution = offboarding.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      const jobs = new JobCardService(new PostgresJobCardRepository(f.pool));
      let mutation: Promise<unknown> | undefined;
      try {
        await timeout(gate.arrived, 'offboarding holds the job row before commit');
        const input = { clientActionId: randomUUID(), expectedVersion: plan.jobs.find((j) => j.id === f.ids.acceptedJob)!.version };
        mutation = (command === 'START' ? jobs.start(f.target, f.ids.acceptedJob, input)
          : jobs.acceptAssignment(f.replacementB, f.ids.acceptedJob, input)).catch((error: unknown) => error);
        await waitFor(async () => (await f.pool.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%job_cards%') AS blocked`)).rows[0]!.blocked,
        2_000, 'lifecycle request waiting on the offboarding row lock');
        gate.release();
        await execution;
        expect(await mutation).toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
        const detail = await jobs.detail(f.replacementB, f.ids.acceptedJob);
        expect(detail).toMatchObject({ status: 'NEW', workflowContext: { lifecycle: { acceptedAt: null, acceptedBy: null } } });
        expect((await f.pool.query(`SELECT count(*)::int AS n FROM job_card_activity_logs
          WHERE job_card_id=$1 AND event_type IN ('JOB_STARTED','JOB_ACCEPTED')`, [f.ids.acceptedJob])).rows[0]!.n).toBe(0);
      } finally { gate.release(); await execution; await mutation; }
    });
  });

  it.each(['ACCEPT_ASSIGNMENT', 'START', 'REASSIGN'] as const)('rejects the stale offboarding plan when concurrent %s commits first', async (command) => {
    await withFixture(async (f) => {
      const jobs = new JobCardService(new PostgresJobCardRepository(f.pool));
      const created = await jobs.create(f.manager, parseJobCardCreateInput({ clientActionId: randomUUID(),
        type: 'GENERAL_TASK', title: 'Concurrent clinic task', assignedTo: f.target.id }));
      const current = command === 'ACCEPT_ASSIGNMENT' ? created : await jobs.acceptAssignment(f.target, created.id,
        { clientActionId: randomUUID(), expectedVersion: created.version });
      const plan = await f.service.preview(f.admin, f.target.id);
      const gate = gatePoolStatements(f.pool, command === 'REASSIGN' ? 'UPDATE job_cards SET' : 'SET status = $4::varchar(30)');
      const concurrentJobs = new JobCardService(new PostgresJobCardRepository(gate.pool));
      const input = { clientActionId: randomUUID(), expectedVersion: current.version };
      const mutation = command === 'ACCEPT_ASSIGNMENT' ? concurrentJobs.acceptAssignment(f.target, created.id, input)
        : command === 'START' ? concurrentJobs.start(f.target, created.id, input)
          : concurrentJobs.patch(f.manager, created.id, { expectedVersion: current.version, assignedTo: f.replacementC.id });
      let execution: Promise<unknown> | undefined;
      try {
        await timeout(gate.arrived, 'concurrent job mutation holds its locks');
        execution = f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID())).catch((error: unknown) => error);
        await waitFor(async () => (await f.pool.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0 AND (query LIKE '%users%' OR query LIKE '%job_cards%')) AS blocked`)).rows[0]!.blocked,
        2_000, 'offboarding waiting on concurrent mutation');
        gate.release();
        const result = await mutation;
        expect(await execution).toMatchObject({ code: 'STALE_PLAN', statusCode: 409 });
        expect((await f.pool.query('SELECT is_active FROM users WHERE id=$1', [f.target.id])).rows[0]!.is_active).toBe(true);
        const owner = command === 'REASSIGN' ? f.replacementC : f.target;
        const detail = await jobs.detail(owner, created.id);
        expect(detail.version).toBe(result.version);
        expect(detail.status).toBe(command === 'START' ? 'IN_PROGRESS' : command === 'REASSIGN' ? 'NEW' : 'ACCEPTED');
        expect((await f.pool.query(`SELECT count(*)::int AS n FROM audit_events
          WHERE event_type='USER_OFFBOARDED' AND subject_id=$1`, [f.target.id])).rows[0]!.n).toBe(0);
      } finally { gate.release(); await mutation; await execution; }
    });
  });

  it.each(['GENERAL_TASK', 'PRODUCT_DELIVERY', 'SALES_MEETING', 'SALE'])('resets accepted %s ownership without rewriting historical acceptance', async (type) => {
    await withFixture(async (f) => {
      if (type === 'SALE') await f.pool.query(`UPDATE job_cards SET type='SALES_MEETING',
        engagement_kind='CUSTOMER_VISIT', customer_id=$2 WHERE id=$1`, [f.ids.completedJob, f.ids.customer]);
      await f.pool.query(`UPDATE job_cards SET type=$2::varchar(30), customer_id=$3,
        engagement_kind=CASE WHEN $2::varchar(30)='SALES_MEETING' THEN 'CUSTOMER_VISIT' ELSE NULL END,
        sale_source_visit_id=CASE WHEN $2::varchar(30)='SALE' THEN $4::uuid ELSE NULL END WHERE id=$1`,
      [f.ids.acceptedJob, type, f.ids.customer, f.ids.completedJob]);
      const plan = await f.service.preview(f.admin, f.target.id);
      await f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      expect((await f.pool.query('SELECT status, accepted_at, accepted_by FROM job_cards WHERE id=$1',
        [f.ids.acceptedJob])).rows).toEqual([{ status: 'NEW', accepted_at: null, accepted_by: null }]);
    });
  });

  it.each(['NEW', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'])('preserves %s lifecycle facts during the existing active-work transfer exception', async (status) => {
    await withFixture(async (f) => {
      const id = await insertJob(f.pool, { organizationId: f.organizationId, assignedTo: f.target.id, createdBy: f.admin.id, status });
      if (status !== 'NEW') await f.pool.query('UPDATE job_cards SET accepted_at=$2, accepted_by=$3 WHERE id=$1', [id, at, f.target.id]);
      const facts = async () => (await f.pool.query(`SELECT status, accepted_at, accepted_by, started_at,
        staff_completed_at, staff_completed_by, revision_requested_at, revision_requested_by FROM job_cards WHERE id=$1`, [id])).rows;
      const before = await facts();
      const plan = await f.service.preview(f.admin, f.target.id);
      await f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      expect(await facts()).toEqual(before);
    });
  });

  it('leaves another active assignee acceptance intact when only their follow-up proposal is transferred', async () => {
    await withFixture(async (f) => {
      const id = await insertJob(f.pool, { organizationId: f.organizationId, assignedTo: f.replacementC.id,
        createdBy: f.admin.id, status: 'ACCEPTED', followUpAssignee: f.target.id });
      const plan = await f.service.preview(f.admin, f.target.id);
      expect(plan.jobs.map((j) => j.id)).not.toContain(id);
      await f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      expect((await f.pool.query('SELECT status, accepted_at, accepted_by, assigned_to FROM job_cards WHERE id=$1', [id])).rows)
        .toEqual([{ status: 'ACCEPTED', accepted_at: at, accepted_by: f.replacementC.id, assigned_to: f.replacementC.id }]);
    });
  });

  it('orders mixed-case UUID locks by value and serializes equivalent retries', async () => {
    await withFixture(async ({ pool, organizationId, service, disconnectUser }) => {
      const admin = await insertUser(pool, organizationId, 'ADMIN', 'Middle', true, 'b0000000-0000-4000-8000-000000000000');
      const target = await insertUser(pool, organizationId, 'STAFF', 'After', true, 'c0000000-0000-4000-8000-000000000000');
      const replacement = await insertUser(pool, organizationId, 'STAFF', 'Before', true, 'a0000000-0000-4000-8000-000000000000');
      const jobCardId = await insertJob(pool, { organizationId, assignedTo: target.id, createdBy: admin.id,
        status: 'IN_PROGRESS', followUpAssignee: target.id });
      const plan = await service.preview(admin, target.id.toUpperCase());
      const move = { jobCardId, replacementUserId: replacement.id };
      const input = decisions(plan, { clientActionId: 'Case-Sensitive-ID', jobDecisions: [move], followUpDecisions: [move] });
      const mixed = { ...input, jobDecisions: [{ jobCardId: jobCardId.toUpperCase(),
        replacementUserId: replacement.id.toUpperCase() }] };
      const blocker = await pool.connect();
      let outcomes;
      try {
        await blocker.query('BEGIN');
        const { rows: [{ pid }] } = await blocker.query('SELECT pg_backend_pid() AS pid FROM users WHERE id=$1 FOR UPDATE', [admin.id]);
        const first = service.execute(admin, target.id.toUpperCase(), mixed);
        const settled = Promise.allSettled([first]);
        await waitFor(async () => (await pool.query(`SELECT FROM pg_stat_activity
          WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid)) AND query LIKE '%FROM users%FOR SHARE%'`,
        [pid])).rowCount === 1, 3000, 'mixed-case writer waiting at the admin');
        // a < b < c. The raw uppercase C would have been locked before b.
        await expect(pool.query('SELECT id FROM users WHERE id=$1 FOR UPDATE NOWAIT', [replacement.id]))
          .rejects.toMatchObject({ code: '55P03' });
        expect((await pool.query('SELECT id FROM users WHERE id=$1 FOR UPDATE NOWAIT', [target.id])).rowCount).toBe(1);
        const second = service.execute(admin, target.id, input);
        outcomes = Promise.all([settled, Promise.allSettled([second])]);
        await waitFor(async () => (await pool.query(`SELECT FROM pg_stat_activity
          WHERE datname=current_database() AND cardinality(pg_blocking_pids(pid))>0
            AND query LIKE '%FROM users%ORDER BY id FOR UPDATE%'`)).rowCount === 1, 3000, 'canonical retry waiting on staff');
      } finally {
        await blocker.query('ROLLBACK');
        blocker.release();
      }
      const [[first], [second]] = await outcomes;
      expect(first).toMatchObject({ status: 'fulfilled', value: { targetUserId: target.id } });
      expect(second).toEqual(first);
      expect(disconnectUser).toHaveBeenCalledTimes(1);
      expect((await pool.query(`SELECT operation_key, request_hash FROM processed_actions
        WHERE user_id=$1 AND client_action_id=$2`, [admin.id, input.clientActionId])).rows).toEqual([{
        operation_key: `USER_OFFBOARDING:${target.id}`,
        request_hash: computeStaffOffboardingRequestHash({ ...input, targetUserId: target.id }),
      }]);
      expect((await pool.query('SELECT assigned_to, follow_up_proposed_assignee FROM job_cards WHERE id=$1',
        [jobCardId])).rows).toEqual([{ assigned_to: replacement.id, follow_up_proposed_assignee: replacement.id }]);
    });
  }, 20000);

  it('replays the original mixed-case legacy digest without accepting changed decisions', async () => {
    await withFixture(async f => {
      const { pool, admin, target, service } = f;
      const plan = await service.preview(admin, target.id);
      const input = actualDecisions(f, plan, randomUUID());
      const original = { ...input, jobDecisions: input.jobDecisions.map(item =>
        ({ ...item, replacementUserId: item.replacementUserId.toUpperCase() })) };
      await expect(service.execute(admin, target.id, { ...input, jobDecisions: input.jobDecisions.map(item =>
        ({ ...item, replacementUserId: 'not-a-uuid' })) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
      const result = await service.execute(admin, target.id, input);
      const upper = (id?: string) => id?.toUpperCase();
      expect(await service.execute(admin, target.id.toUpperCase(), {
        ...original,
        calendarDecisions: input.calendarDecisions.map(item => ({
          calendarEventId: item.calendarEventId.toUpperCase(), replacementUserId: item.replacementUserId.toUpperCase(),
        })),
        customerDecisions: input.customerDecisions.map(item => ({
          ...item, customerId: item.customerId.toUpperCase(), replacementUserId: upper(item.replacementUserId),
        })),
        reminderDecisions: input.reminderDecisions.map(item => ({
          ...item, reminderId: item.reminderId.toUpperCase(), replacementUserId: upper(item.replacementUserId),
        })),
        followUpDecisions: input.followUpDecisions.map(item => ({
          jobCardId: item.jobCardId.toUpperCase(), replacementUserId: item.replacementUserId.toUpperCase(),
        })),
      })).toEqual(result);
      // Reproduce the pre-normalization digest on this unmarked fixture only.
      const legacyHash = computeStaffOffboardingRequestHash({ ...original, targetUserId: target.id });
      const key = [admin.id, input.clientActionId, `USER_OFFBOARDING:${target.id}`];
      await pool.query(`UPDATE processed_actions SET request_hash=$4
        WHERE user_id=$1 AND client_action_id=$2 AND operation_key=$3`, [...key, legacyHash]);
      expect(await service.execute(admin, target.id, original)).toEqual(result);
      await expect(service.execute(admin, target.id, { ...original, reasonCode: 'ROLE_CHANGED' }))
        .rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED' });
      expect((await pool.query(`SELECT request_hash FROM processed_actions
        WHERE user_id=$1 AND client_action_id=$2 AND operation_key=$3`, key)).rows).toEqual([{ request_hash: legacyHash }]);
      expect(f.disconnectUser).toHaveBeenCalledTimes(1);
    });
  }, 20000);

  it('PL-D6 S4 replays a lost offboarding response once across concurrent retries and the 24h boundary', async () => {
    await withFixture(async f => {
      const { pool, admin, target, service, disconnectUser } = f;
      const input = actualDecisions(f, await service.preview(admin, target.id), randomUUID());
      const gate = gatePoolStatements(pool, "UPDATE processed_actions SET status = 'completed'");
      const writer = new PostgresStaffOffboardingService(gate.pool, { disconnectUser }, () => new Date(at));
      // The original caller loses the result. A retry waits for the same ordered users before reading the receipt.
      const first = writer.execute(admin, target.id, input).then(() => undefined);
      const retry = () => service.execute(admin, target.id, input);
      let waiting: ReturnType<typeof retry> | undefined;
      try {
        await timeout(gate.arrived, 'departure awaiting receipt completion');
        waiting = retry();
        await waitFor(async () => (await pool.query(`
          SELECT 1 FROM pg_stat_activity a JOIN pg_locks l ON l.pid=a.pid
           WHERE a.datname=current_database() AND l.relation='users'::regclass
             AND a.query LIKE '%FROM users%ORDER BY id FOR UPDATE%'
             AND cardinality(pg_blocking_pids(a.pid)) > 0`)).rows.length > 0,
        3_000, 'retry blocked on the ordered users of the original writer');
      } finally {
        gate.release();
        await Promise.allSettled([first, waiting]);
      }
      await first;
      const receipt = await waiting;
      expect(receipt).toMatchObject({ status: 'OFFBOARDED', targetUserId: target.id });
      // Only age the synthetic timestamps. The durable key, hash and result must survive.
      const aged = await pool.query(`
        UPDATE processed_actions SET created_at=$4::timestamptz-interval '24 hours 1 second',
          completed_at=$4::timestamptz-interval '24 hours'
        WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3
        RETURNING status, response_body`, [f.organizationId, admin.id, input.clientActionId, at]);
      expect(aged.rows).toEqual([{ status: 'completed', response_body: receipt }]);
      const changed = { ...input, planHash: '0'.repeat(64) };
      await Promise.all([
        expect(retry()).resolves.toEqual(receipt),
        expect(retry()).resolves.toEqual(receipt),
        expect(service.execute(admin, target.id, changed)).rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED' }),
      ]);
      expect(disconnectUser).toHaveBeenCalledTimes(1);
      expect((await pool.query(`SELECT count(*)::int AS exits FROM audit_events
        WHERE organization_id=$1 AND subject_id=$2 AND event_type='USER_OFFBOARDED'`,
      [f.organizationId, target.id])).rows).toEqual([{ exits: 1 }]);
    });
  }, 20_000);

  it('serializes same-action and different-action concurrency to one durable completion', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const sameAction = actualDecisions(fixture, plan, 'r4a-concurrent-same');
      const sameResults = await Promise.all([
        fixture.service.execute(fixture.admin, fixture.target.id, sameAction).then((response) => ({ ok: true as const, response })).catch((error: unknown) => ({ ok: false as const, error })),
        fixture.service.execute(fixture.admin, fixture.target.id, sameAction).then((response) => ({ ok: true as const, response })).catch((error: unknown) => ({ ok: false as const, error })),
      ]);
      expect(sameResults.filter((item) => item.ok)).toHaveLength(2);
      expect(sameResults.filter((item) => item.ok).map((item) => item.response)).toHaveLength(2);

      const secondTarget = await insertUser(fixture.pool, fixture.organizationId, 'STAFF', 'R4A Second Target');
      const secondPlan = await fixture.service.preview(fixture.admin, secondTarget.id);
      const differentResults = await Promise.all([
        fixture.service.execute(fixture.admin, secondTarget.id, actualDecisions(fixture, secondPlan, 'r4a-concurrent-a')).then(() => ({ ok: true as const })).catch((error: unknown) => ({ ok: false as const, error })),
        fixture.service.execute(fixture.admin, secondTarget.id, actualDecisions(fixture, secondPlan, 'r4a-concurrent-b')).then(() => ({ ok: true as const })).catch((error: unknown) => ({ ok: false as const, error })),
      ]);
      expect(differentResults.filter((item) => item.ok)).toHaveLength(1);
      expect(differentResults.find((item) => !item.ok)).toBeDefined();
      expect((await fixture.pool.query(
        `SELECT count(*)::text AS count FROM audit_events WHERE subject_id = $1 AND event_type = 'USER_OFFBOARDED'`,
        [secondTarget.id],
      )).rows[0]!.count).toBe('1');
    });
  });

  it('rolls back the complete graph, sessions, audit, and receipt when the final deactivation fails', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const before = await snapshotOffboardingState(fixture.pool);
      await fixture.pool.query(`
        CREATE FUNCTION fail_r4a_offboarding() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF OLD.is_active = TRUE AND NEW.is_active = FALSE THEN
            RAISE EXCEPTION 'injected R4A rollback failure';
          END IF;
          RETURN NEW;
        END
        $$;
      `);
      await fixture.pool.query(`
        CREATE TRIGGER fail_r4a_offboarding
        BEFORE UPDATE OF is_active ON users
        FOR EACH ROW EXECUTE FUNCTION fail_r4a_offboarding()
      `);

      await expect(fixture.service.execute(
        fixture.admin,
        fixture.target.id,
        actualDecisions(fixture, plan, 'r4a-rollback'),
      )).rejects.toThrow('injected R4A rollback failure');
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);

      const state = await fixture.pool.query<{
        target_active: boolean; job_assignee: string; customer_assignee: string;
        calendar_assignee: string; reminder_recipient: string; revoked_sessions: string;
        audit_count: string; receipt_count: string;
      }>(
        `SELECT
          (SELECT is_active FROM users WHERE id = $1) AS target_active,
          (SELECT assigned_to FROM job_cards WHERE id = $2) AS job_assignee,
          (SELECT assigned_staff_user_id FROM customers WHERE id = $3) AS customer_assignee,
          (SELECT assigned_user_id FROM calendar_events WHERE id = $4) AS calendar_assignee,
          (SELECT recipient_user_id FROM calendar_reminders WHERE id = $5) AS reminder_recipient,
          (SELECT count(*)::text FROM sessions WHERE user_id = $1 AND revoked_at IS NOT NULL) AS revoked_sessions,
          (SELECT count(*)::text FROM audit_events WHERE subject_id = $1 AND event_type = 'USER_OFFBOARDED') AS audit_count,
          (SELECT count(*)::text FROM processed_actions WHERE client_action_id = 'r4a-rollback') AS receipt_count`,
        [fixture.target.id, fixture.ids.activeJob, fixture.ids.customer, fixture.ids.futureCalendar, fixture.ids.pendingReminder],
      );
      expect(state.rows[0]).toMatchObject({
        target_active: true,
        job_assignee: fixture.target.id,
        customer_assignee: fixture.target.id,
        calendar_assignee: fixture.target.id,
        reminder_recipient: fixture.target.id,
        revoked_sessions: '0', audit_count: '0', receipt_count: '0',
      });
      expect(fixture.disconnectUser).not.toHaveBeenCalled();
    });
  });

  it('uses the real reminder worker boundary so worker projection becomes stale and offboarding wins suppress delivery', async () => {
    await withFixture(async (fixture) => {
      const worker = new PostgresCalendarReminderWorkerRepository(fixture.pool);
      const claim = {
        id: fixture.ids.claimedReminder,
        organizationId: fixture.organizationId,
        recipientUserId: fixture.target.id,
        jobCardId: fixture.ids.activeJob,
        calendarEventId: null,
        attemptCount: 1,
        leaseToken: fixture.ids.claimedLease,
      };
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const projected = await worker.project(claim, at, false);
      expect(projected).not.toBeNull();
      await expect(fixture.service.execute(
        fixture.admin,
        fixture.target.id,
        actualDecisions(fixture, plan, 'r4a-worker-wins'),
      )).rejects.toMatchObject({ code: 'STALE_PLAN', statusCode: 409 });
      expect((await fixture.pool.query(`SELECT is_active FROM users WHERE id = $1`, [fixture.target.id])).rows[0]!.is_active).toBe(true);
    });

    await withFixture(async (fixture) => {
      const worker = new PostgresCalendarReminderWorkerRepository(fixture.pool);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const input = actualDecisions(fixture, plan, 'r4a-offboarding-wins-reminder');
      const cancelInput = {
        ...input,
        reminderDecisions: plan.reminders.map((item) => ({ reminderId: item.id, action: 'CANCEL' as const })),
      };
      await fixture.service.execute(fixture.admin, fixture.target.id, cancelInput);
      const suppressed = await worker.project({
        id: fixture.ids.claimedReminder,
        organizationId: fixture.organizationId,
        recipientUserId: fixture.target.id,
        jobCardId: fixture.ids.activeJob,
        calendarEventId: null,
        attemptCount: 1,
        leaseToken: fixture.ids.claimedLease,
      }, at, false);
      expect(suppressed).toBeNull();
      expect((await fixture.pool.query(`SELECT state FROM calendar_reminders WHERE id = $1`, [fixture.ids.claimedReminder])).rows[0]!.state).toBe('CANCELLED');
    });
  });

  it('closes only the target user network SSE streams after commit and rejects target reconnects', async () => {
    await withFixture(async (fixture) => {
      const bus = new InMemoryRealtimeEventBus();
      const realtime = new RealtimeService(new PostgresRealtimeEventRepository(fixture.pool), bus);
      const app = await buildApp(sseConfig, {
        authRepository: new PostgresAuthRepository(fixture.pool),
        realtimeService: realtime,
      });
      const targetTokenA = await insertSession(fixture.pool, fixture.target.id);
      const targetTokenB = await insertSession(fixture.pool, fixture.target.id);
      const unrelatedToken = await insertSession(fixture.pool, fixture.replacementB.id);
      await app.listen({ host: '127.0.0.1', port: 0 });
      const address = app.server.address();
      if (!address || typeof address === 'string') throw new Error('SSE acceptance server did not expose a TCP address');
      const url = `http://127.0.0.1:${address.port}/api/realtime/events`;
      const targetA = await openSse(url, targetTokenA);
      const targetB = await openSse(url, targetTokenB);
      const unrelated = await openSse(url, unrelatedToken);
      try {
        expect(await timeout(targetA.firstFrame, 'target A initial frame')).toContain('sync.required');
        expect(await timeout(targetB.firstFrame, 'target B initial frame')).toContain('sync.required');
        expect(await timeout(unrelated.firstFrame, 'unrelated initial frame')).toContain('sync.required');

        const service = new PostgresStaffOffboardingService(
          fixture.pool,
          { disconnectUser: realtime.disconnectUser.bind(realtime) },
          () => new Date(at),
        );
        const plan = await service.preview(fixture.admin, fixture.target.id);
        await service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, 'r4a-real-sse'));

        await timeout(targetA.ended, 'target A network EOF');
        await timeout(targetB.ended, 'target B network EOF');
        const unrelatedStillOpen = await Promise.race([
          unrelated.ended.then(() => false),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 100)),
        ]);
        expect(unrelatedStillOpen).toBe(true);
        expect(realtime.disconnectUser(fixture.organizationId, fixture.replacementB.id)).toBe(1);
        await timeout(unrelated.ended, 'unrelated network EOF');

        const reconnect = await fetch(url, { headers: { cookie: `servora_session=${targetTokenA}` } });
        expect(reconnect.status).toBe(401);
        await reconnect.body?.cancel();
      } finally {
        await Promise.all([targetA.abort(), targetB.abort(), unrelated.abort()]);
        await app.close();
      }
    });
  });
});

async function snapshotJobHistory(pool: Pick<Pool, 'query'>, jobId: string) {
  const job = (await pool.query('SELECT * FROM job_cards WHERE id = $1', [jobId])).rows[0];
  const related: Record<string, unknown> = {};
  for (const table of ['job_card_activity_logs', 'job_card_assignment_history', 'job_card_accountability_facts']) {
    related[table] = (await pool.query(
      `SELECT to_jsonb(t) AS row FROM ${table} t WHERE job_card_id = $1 ORDER BY to_jsonb(t)::text`, [jobId],
    )).rows;
  }
  return { job, ...related };
}

async function snapshotOffboardingState(pool: Pool) {
  const state: Record<string, unknown> = {};
  for (const table of ['users', 'sessions', 'job_cards', 'job_card_activity_logs', 'job_card_assignment_history',
    'job_card_accountability_facts', 'job_card_overdue_incidents', 'audit_events', 'processed_actions',
    'customers', 'calendar_events', 'calendar_reminders', 'conversation_participants', 'messaging_activity_logs',
    'realtime_events']) {
    state[table] = (await pool.query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`)).rows;
  }
  return state;
}

const terminalVariants = ['COMPLETED', 'CANCELLED', 'INVALIDATED'].flatMap((status) => (
  [true, false].map((sameAssignee) => ({ status, sameAssignee }))
));

describe.skipIf(!databaseUrl)('SOF-1 terminal offboarding history integrity', () => {
  it.each(terminalVariants)('blocks unresolved future proposal without changing $status history (same assignee=$sameAssignee)', async ({ status, sameAssignee }) => {
    await withFixture(async (fixture) => {
      const jobId = await insertJob(fixture.pool, {
        organizationId: fixture.organizationId,
        assignedTo: sameAssignee ? fixture.target.id : fixture.replacementC.id,
        createdBy: fixture.admin.id, status, followUpAssignee: fixture.target.id,
      });
      const before = await snapshotJobHistory(fixture.pool, jobId);
      const allBefore = await snapshotOffboardingState(fixture.pool);
      let failure: unknown;
      try {
        const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
        await fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID()));
      } catch (error) { failure = error; }
      expect(await snapshotJobHistory(fixture.pool, jobId)).toEqual(before);
      expect(failure).toMatchObject({ code: 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW', statusCode: 409 });
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(allBefore);
      expect(fixture.disconnectUser).not.toHaveBeenCalled();
    });
  });
  it.each(terminalVariants)('preserves $status without a future proposal while transferring active work and replaying (same assignee=$sameAssignee)', async ({ status, sameAssignee }) => {
    await withFixture(async (fixture) => {
      const jobId = await insertJob(fixture.pool, {
        organizationId: fixture.organizationId, assignedTo: sameAssignee ? fixture.target.id : fixture.replacementC.id,
        createdBy: fixture.admin.id, status,
      });
      const before = await snapshotJobHistory(fixture.pool, jobId);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      expect(plan.jobs.some((job) => job.id === jobId)).toBe(false);
      expect(plan.followUps.some((job) => job.jobCardId === jobId)).toBe(false);
      const request = actualDecisions(fixture, plan, randomUUID());
      const result = await fixture.service.execute(fixture.admin, fixture.target.id, request);
      expect(await snapshotJobHistory(fixture.pool, jobId)).toEqual(before);
      expect((await snapshotJobHistory(fixture.pool, fixture.ids.activeJob)).job).toMatchObject({
        assigned_to: fixture.replacementB.id, follow_up_proposed_assignee: fixture.replacementB.id,
      });
      const after = await snapshotOffboardingState(fixture.pool);
      expect(await fixture.service.execute(fixture.admin, fixture.target.id, request)).toEqual(result);
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(after);
    });
  });

  it.each(['COMPLETED', 'CANCELLED', 'INVALIDATED'])('preserves historical past proposals on %s', async (status) => {
    await withFixture(async (fixture) => {
      const jobId = await insertJob(fixture.pool, { organizationId: fixture.organizationId, assignedTo: fixture.target.id,
        createdBy: fixture.admin.id, status, followUpAssignee: fixture.target.id });
      await fixture.pool.query('UPDATE job_cards SET follow_up_proposed_at=$2 WHERE id=$1', [jobId, at]);
      const before = await snapshotJobHistory(fixture.pool, jobId);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      await fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID()));
      expect(await snapshotJobHistory(fixture.pool, jobId)).toEqual(before);
    });
  });

  it('preserves a future terminal proposal owned by another active staff member', async () => {
    await withFixture(async (fixture) => {
      const jobId = await insertJob(fixture.pool, { organizationId: fixture.organizationId, assignedTo: fixture.target.id,
        createdBy: fixture.admin.id, status: 'COMPLETED', followUpAssignee: fixture.replacementC.id });
      const before = await snapshotJobHistory(fixture.pool, jobId);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      await fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID()));
      expect(await snapshotJobHistory(fixture.pool, jobId)).toEqual(before);
    });
  });

  it('rechecks a terminal proposal at execute and rolls back the claim without partially offboarding', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const jobId = await insertJob(fixture.pool, { organizationId: fixture.organizationId, assignedTo: fixture.target.id,
        createdBy: fixture.admin.id, status: 'COMPLETED', followUpAssignee: fixture.target.id });
      // A child link alone is not a proposal-consumption witness.
      await fixture.pool.query('UPDATE job_cards SET source_job_card_id=$2,follow_up_instructions=$3 WHERE id=$1',
        [fixture.ids.activeJob, jobId, 'Live child remains independently assigned']);
      const before = await snapshotOffboardingState(fixture.pool);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID())))
        .rejects.toMatchObject({ code: 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW', statusCode: 409 });
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);
      expect(fixture.disconnectUser).not.toHaveBeenCalled();
    });
  });

  it('keeps stale-plan rejection atomic alongside preserved terminal history', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      await fixture.pool.query('UPDATE job_cards SET version=version+1 WHERE id=$1', [fixture.ids.activeJob]);
      const before = await snapshotOffboardingState(fixture.pool);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID())))
        .rejects.toMatchObject({ code: 'STALE_PLAN', statusCode: 409 });
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);
    });
  });

  it('rechecks status after a concurrent terminal transition wins the job row lock', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const before = await snapshotOffboardingState(fixture.pool);
      delete before.job_cards; // The competing writer owns its explicit transition below.
      const writer = await fixture.pool.connect();
      let execution: Promise<unknown> | undefined;
      try {
        await writer.query('BEGIN');
        const writerPid = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        await writer.query('SELECT id FROM job_cards WHERE id=$1 FOR UPDATE', [fixture.ids.activeJob]);
        execution = fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID()))
          .then((result) => result, (error: unknown) => error);
        await timeout((async () => {
          const deadline = Date.now() + 1_500;
          while (Date.now() < deadline) {
            const waiting = await fixture.pool.query(`SELECT EXISTS(SELECT 1 FROM pg_stat_activity
              WHERE $1=ANY(pg_blocking_pids(pid)) AND query LIKE '%job_cards%') AS blocked`, [writerPid]);
            if (waiting.rows[0]!.blocked) return;
            await new Promise((resolve) => setTimeout(resolve, 10));
          }
          throw new Error('Offboarding did not reach the competing job row lock');
        })(), 'offboarding waiting on the concurrent job row');
        await writer.query(`UPDATE job_cards SET status='CANCELLED',cancelled_at=$2,cancelled_by=$3,
          cancel_reason='Concurrent cancellation',version=version+1 WHERE id=$1`,
          [fixture.ids.activeJob, at, fixture.admin.id]);
        const terminal = await snapshotJobHistory(writer, fixture.ids.activeJob);
        await writer.query('COMMIT');
        expect(await execution).toMatchObject({ code: 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW', statusCode: 409 });
        expect(await snapshotJobHistory(fixture.pool, fixture.ids.activeJob)).toEqual(terminal);
        const after = await snapshotOffboardingState(fixture.pool);
        delete after.job_cards;
        expect(after).toEqual(before);
        expect(fixture.disconnectUser).not.toHaveBeenCalled();
      } finally {
        await writer.query('ROLLBACK');
        writer.release();
        await execution;
      }
    });
  });

  it('rolls back all successful responsibility writes when the final deactivation fails', async () => {
    await withFixture(async (fixture) => {
      await fixture.pool.query(`CREATE FUNCTION sof1_fail_deactivation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'SOF1 injected late failure'; END $$`);
      await fixture.pool.query(`CREATE TRIGGER sof1_fail_deactivation BEFORE UPDATE OF is_active ON users
        FOR EACH ROW WHEN (NOT NEW.is_active) EXECUTE FUNCTION sof1_fail_deactivation()`);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const before = await snapshotOffboardingState(fixture.pool);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID())))
        .rejects.toThrow('SOF1 injected late failure');
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);
      expect(fixture.disconnectUser).not.toHaveBeenCalled();
    });
  });

  it('does not expose a terminal blocker across role or organization boundaries', async () => {
    await withFixture(async (fixture) => {
      const otherTarget = await insertUser(fixture.pool, fixture.otherOrganizationId, 'STAFF', 'Other target');
      const otherJob = await insertJob(fixture.pool, { organizationId: fixture.otherOrganizationId, assignedTo: otherTarget.id,
        createdBy: fixture.otherAdmin.id, status: 'COMPLETED', followUpAssignee: otherTarget.id });
      const before = await snapshotOffboardingState(fixture.pool);
      await expect(fixture.service.preview(fixture.manager, otherTarget.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(fixture.service.preview(fixture.admin, otherTarget.id)).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      await expect(fixture.service.execute(fixture.otherAdmin, fixture.target.id, actualDecisions(fixture, plan, randomUUID())))
        .rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);
      const original = await snapshotJobHistory(fixture.pool, otherJob);
      await fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID()));
      expect(await snapshotJobHistory(fixture.pool, otherJob)).toEqual(original);
    });
  });

  it('preserves populated terminal activity, assignment and accountability facts when blocked', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const jobId = await insertJob(fixture.pool, { organizationId: fixture.organizationId, assignedTo: fixture.target.id,
        createdBy: fixture.admin.id, status: 'COMPLETED', followUpAssignee: fixture.target.id });
      await fixture.pool.query(`INSERT INTO job_card_schedule_revisions
        (organization_id,job_card_id,revision_no,organization_timezone,source,created_by,created_at)
        VALUES($1,$2,1,'Europe/Istanbul','CREATE',$3,$4)`, [fixture.organizationId, jobId, fixture.admin.id, at]);
      const activityId = (await fixture.pool.query(`INSERT INTO job_card_activity_logs
        (organization_id,job_card_id,actor_id,event_type) VALUES($1,$2,$3,'JOB_STARTED') RETURNING id`,
        [fixture.organizationId, jobId, fixture.target.id])).rows[0]!.id;
      await fixture.pool.query(`INSERT INTO job_card_assignment_history
        (organization_id,job_card_id,to_user_id,changed_by,source,changed_at)
        VALUES($1,$2,$3,$4,'CREATE',$5)`, [fixture.organizationId, jobId, fixture.target.id, fixture.admin.id, at]);
      await fixture.pool.query(`INSERT INTO job_card_accountability_facts
        (organization_id,job_card_id,fact_type,seq_no,occurred_at,schedule_revision_no,responsible_user_id,actor_user_id,source_activity_id)
        VALUES($1,$2,'STARTED',1,$3,1,$4,$4,$5)`, [fixture.organizationId, jobId, at, fixture.target.id, activityId]);
      const before = await snapshotOffboardingState(fixture.pool);
      await expect(fixture.service.execute(fixture.admin, fixture.target.id, actualDecisions(fixture, plan, randomUUID())))
        .rejects.toMatchObject({ code: 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW' });
      expect(await snapshotOffboardingState(fixture.pool)).toEqual(before);
    });
  });

  it('P3: inserts replacement STAFF with last_read_message_id set to latest message (unread 0)', async () => {
    await withFixture(async (fixture) => {
      const msg1 = (await fixture.pool.query<{ id: string }>(
        `INSERT INTO messages (organization_id, conversation_id, sender_user_id, client_action_id, body, created_at)
         VALUES ($1, $2, $3, $4, 'İlk mesaj', '2026-08-25T08:00:00.000Z')
         RETURNING id`,
        [fixture.organizationId, fixture.ids.jobConversation, fixture.admin.id, randomUUID()],
      )).rows[0]!.id;
      const msg2 = (await fixture.pool.query<{ id: string }>(
        `INSERT INTO messages (organization_id, conversation_id, sender_user_id, client_action_id, body, created_at)
         VALUES ($1, $2, $3, $4, 'Son mesaj', '2026-08-25T08:05:00.000Z')
         RETURNING id`,
        [fixture.organizationId, fixture.ids.jobConversation, fixture.admin.id, randomUUID()],
      )).rows[0]!.id;
      expect(msg2).not.toBe(msg1);

      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const response = await fixture.service.execute(
        fixture.admin,
        fixture.target.id,
        actualDecisions(fixture, plan, randomUUID()),
      );
      expect(response.status).toBe('OFFBOARDED');

      const row = (await fixture.pool.query<{ user_id: string; last_read_message_id: string | null }>(
        `SELECT user_id, last_read_message_id
           FROM conversation_participants
          WHERE conversation_id = $1`,
        [fixture.ids.jobConversation],
      )).rows;
      expect(row).toEqual([{ user_id: fixture.replacementB.id, last_read_message_id: msg2 }]);
    });
  });

});

describe.skipIf(!databaseUrl)('PEOPLE offboarding cleanup', () => {
  async function insertAvatarRow(pool: Pool, organizationId: string, userId: string) {
    const bytes = Buffer.from('offboarding-avatar-fixture-bytes');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    await pool.query(
      `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
       VALUES ($1, $2, 'image/webp', $3, $4, $5)`,
      [organizationId, userId, bytes, bytes.length, sha256],
    );
    return { bytes, byteSize: bytes.length, sha256, contentType: 'image/webp' };
  }

  it('removes user_avatars and writes one USER_AVATAR_REMOVED audit in the same commit as USER_OFFBOARDED, and replay does not re-audit', async () => {
    await withFixture(async (fixture) => {
      const avatar = await insertAvatarRow(fixture.pool, fixture.organizationId, fixture.target.id);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const clientActionId = randomUUID();
      const input = actualDecisions(fixture, plan, clientActionId);

      const response = await fixture.service.execute(fixture.admin, fixture.target.id, input);
      expect(response.status).toBe('OFFBOARDED');

      const remaining = await fixture.pool.query(
        'SELECT 1 FROM user_avatars WHERE organization_id = $1 AND user_id = $2',
        [fixture.organizationId, fixture.target.id],
      );
      expect(remaining.rows).toHaveLength(0);

      const audits = await fixture.pool.query<{
        event_type: string;
        actor_user_id: string | null;
        subject_type: string;
        subject_id: string | null;
        old_value: unknown;
        new_value: unknown;
        metadata: unknown;
      }>(
        `SELECT event_type, actor_user_id, subject_type, subject_id, old_value, new_value, metadata
           FROM audit_events
          WHERE organization_id = $1 AND subject_id = $2 AND event_type IN ('USER_AVATAR_REMOVED', 'USER_OFFBOARDED')
          ORDER BY event_type ASC`,
        [fixture.organizationId, fixture.target.id],
      );
      expect(audits.rows).toEqual([
        {
          event_type: 'USER_AVATAR_REMOVED',
          actor_user_id: fixture.admin.id,
          subject_type: 'USER',
          subject_id: fixture.target.id,
          old_value: { sha256: avatar.sha256, contentType: avatar.contentType, byteSize: avatar.byteSize },
          new_value: null,
          metadata: { reason: 'OFFBOARDING' },
        },
        expect.objectContaining({
          event_type: 'USER_OFFBOARDED',
          actor_user_id: fixture.admin.id,
          subject_type: 'USER',
          subject_id: fixture.target.id,
        }),
      ]);

      // Idempotent replay with the same clientActionId must return the stored
      // response without writing a second USER_AVATAR_REMOVED audit.
      const replayed = await fixture.service.execute(fixture.admin, fixture.target.id, input);
      expect(replayed).toEqual(response);

      const avatarAuditCount = await fixture.pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
           FROM audit_events
          WHERE organization_id = $1 AND subject_id = $2 AND event_type = 'USER_AVATAR_REMOVED'`,
        [fixture.organizationId, fixture.target.id],
      );
      expect(Number(avatarAuditCount.rows[0]?.count)).toBe(1);
    });
  });

  it('writes no USER_AVATAR_REMOVED audit when the offboarded STAFF has no photo', async () => {
    await withFixture(async (fixture) => {
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const response = await fixture.service.execute(
        fixture.admin,
        fixture.target.id,
        actualDecisions(fixture, plan, randomUUID()),
      );
      expect(response.status).toBe('OFFBOARDED');

      const avatarAudits = await fixture.pool.query(
        `SELECT 1 FROM audit_events
          WHERE organization_id = $1 AND subject_id = $2 AND event_type = 'USER_AVATAR_REMOVED'`,
        [fixture.organizationId, fixture.target.id],
      );
      expect(avatarAudits.rows).toHaveLength(0);
    });
  });

  async function pushFixture(f: Fixture) {
    const { pool, organizationId, target, admin } = f;
    const push = new PostgresWebPushRepository(pool);
    const sessionId = (await pool.query('SELECT id FROM sessions WHERE user_id = $1', [target.id])).rows[0].id;
    const binding = {
      organizationId, userId: target.id, sessionId, endpoint: 'https://example.invalid/test',
      auth: 'test-auth', p256dh: 'test-key', expirationTime: null,
      vapidPublicKeyFingerprint: 'a'.repeat(64), now: new Date(at),
    };
    const notification = await pool.query<{ id: string }>(
      `WITH activity AS (
         INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type)
         VALUES ($1, $2, $3, 'JOB_ASSIGNED') RETURNING id
       ), event AS (
         INSERT INTO realtime_events (organization_id, source_activity_id, event_type, entity_type,
           entity_id, actor_user_id, audience_roles, audience_user_ids, resource_keys)
         SELECT $1, id, 'job.cancelled', 'job-card', $2, $3, ARRAY[]::varchar[], ARRAY[$4]::uuid[],
           ARRAY['notifications'] FROM activity RETURNING id
       )
       INSERT INTO in_app_notifications (organization_id, recipient_user_id, source_realtime_event_id,
         kind, entity_type, entity_id)
       SELECT $1, $4, id, 'job.assigned', 'job-card', $2 FROM event RETURNING id`,
      [organizationId, f.ids.activeJob, admin.id, target.id],
    );
    const enqueue = () => new PostgresWebPushTransaction(pool).appendDeliveries({
      organizationId, notificationIds: [notification.rows[0]!.id], at: new Date(at),
    });
    return { push, binding, enqueue };
  }

  it.each([true, false])('PL-D5 serializes departing staff push writes (existing subscription: %s)', async existing => {
    await withFixture(async f => {
      const { pool, target, admin } = f;
      const { push, binding, enqueue } = await pushFixture(f);
      if (existing) await push.upsert(binding);
      const gate = gatePoolStatements(pool, 'UPDATE users SET is_active = FALSE');
      const service = new PostgresStaffOffboardingService(gate.pool, undefined, () => new Date(at));
      const plan = await service.preview(admin, target.id);
      const execution = service.execute(admin, target.id, actualDecisions(f, plan, randomUUID()));
      let writes: Promise<unknown[]> | undefined;
      try {
        await timeout(gate.arrived, 'departure holds the user and any subscription locks');
        writes = Promise.all([
          push.upsert(binding).catch((e: unknown) => e),
          push.rebindExisting(binding).catch((e: unknown) => e),
          enqueue().catch((e: unknown) => e),
        ]);
        await waitFor(async () => {
          const result = await pool.query(
            `SELECT count(*) FILTER (WHERE query LIKE '%FROM users%is_active FOR SHARE%') AS recipients,
                    count(*) FILTER (WHERE query LIKE 'INSERT INTO web_push_deliveries%') AS queue
               FROM pg_stat_activity WHERE datname = current_database()
                AND cardinality(pg_blocking_pids(pid)) > 0`,
          );
          return Number(result.rows[0].recipients) >= 2 && (!existing || Number(result.rows[0].queue) >= 1);
        }, 2_000, 'push writers waiting for departure');
        gate.release();
        expect((await execution).status).toBe('OFFBOARDED');
        expect(await writes).toEqual([
          expect.objectContaining({ code: 'UNAUTHENTICATED' }),
          expect.objectContaining({ code: 'UNAUTHENTICATED' }),
          [],
        ]);
        const live = await pool.query(
          `SELECT s.id FROM web_push_subscriptions s LEFT JOIN web_push_deliveries d ON d.subscription_id = s.id
            WHERE s.recipient_user_id = $1 AND (s.disabled_at IS NULL OR d.state IN ('PENDING', 'CLAIMED'))`,
          [target.id],
        );
        expect(live.rows).toEqual([]);
      } finally {
        gate.release();
        await execution.catch(() => undefined);
        await writes;
      }
    });
  });

  it.each(['PENDING', 'CLAIMED'])('PL-D5 rolls back and retries cleanup with a %s delivery', async state => {
    await withFixture(async f => {
      const { pool, target, admin } = f;
      await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [target.id]);
      await pool.query("UPDATE staff_profiles SET phone = '123', region = 'Test' WHERE user_id = $1", [target.id]);
      const { push, binding, enqueue } = await pushFixture(f);
      const sub = await push.upsert(binding);
      expect(await enqueue()).toHaveLength(1);
      const read = async () => (await pool.query(
        `SELECT u.name, u.email, u.password_hash, u.last_login_at, u.version, p.title, p.phone, p.region,
                p.manager_user_id, p.version AS profile_version, s.endpoint, s.endpoint_hash, s.auth,
                s.p256dh, s.disabled_at, d.state, d.lease_token, d.lease_until
           FROM users u JOIN staff_profiles p ON p.user_id = u.id
           JOIN web_push_subscriptions s ON s.recipient_user_id = u.id
           JOIN web_push_deliveries d ON d.subscription_id = s.id WHERE u.id = $1`, [target.id],
      )).rows[0];
      const before = await read();
      expect(before.state).toBe('PENDING');
      const plan = await f.service.preview(admin, target.id);
      const input = actualDecisions(f, plan, randomUUID());
      await pool.query(`CREATE FUNCTION fail_exit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'late exit failure'; END $$;
        CREATE TRIGGER fail_exit BEFORE UPDATE OF is_active ON users
        FOR EACH ROW WHEN (NOT NEW.is_active) EXECUTE FUNCTION fail_exit()`);
      await expect(f.service.execute(admin, target.id, input)).rejects.toThrow('late exit failure');
      expect(await read()).toEqual(before);
      await pool.query('DROP TRIGGER fail_exit ON users');
      if (state === 'CLAIMED') {
        await pool.query(`UPDATE web_push_deliveries SET state = 'CLAIMED', lease_token = gen_random_uuid(),
                          lease_until = NOW() + interval '1 minute' WHERE subscription_id = $1`, [sub.id]);
      }
      await f.service.execute(admin, target.id, input);
      const after = await read();
      expect(after).toMatchObject({
        name: expect.stringMatching(/^Ayrılan personel · [0-9a-f]{12}$/), email: expect.stringMatching(/^retired-.*@staff\.invalid$/),
        password_hash: '!offboarded', last_login_at: null, title: null, phone: null, region: null,
        manager_user_id: null, profile_version: before.profile_version + 1,
        endpoint: 'removed:' + sub.id, p256dh: 'removed', auth: 'removed', disabled_at: expect.any(Date),
        state: 'ABANDONED', lease_token: null, lease_until: null,
      });
      expect(after.endpoint_hash).not.toBe(before.endpoint_hash);
      await f.service.execute(admin, target.id, input);
      expect(await read()).toEqual(after);
      await expect(push.upsert(binding)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
      await expect(push.rebindExisting(binding)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
      const people = peopleService(pool);
      await expect(people.updateUser(admin, target.id, { expectedVersion: after.version, name: target.name }))
        .rejects.toMatchObject({ code: 'USER_INACTIVE' });
      await expect(people.updateStaffProfile(admin, target.id, { expectedVersion: after.profile_version, phone: '123', title: null, region: null, managerUserId: null }))
        .rejects.toMatchObject({ code: 'USER_INACTIVE' });
      await expect(people.resetPassword(admin, target.id, { expectedVersion: after.version, temporaryPassword: 'unused' }))
        .rejects.toMatchObject({ code: 'USER_INACTIVE' });
      expect(await read()).toEqual(after);
    });
  });

  it.each(['demotion', 'deactivation'])('PL-D5.6 rechecks the initiating ADMIN after a concurrent %s', async change => {
    await withFixture(async f => {
      const actor = await insertUser(f.pool, f.organizationId, 'ADMIN', 'Outgoing admin');
      const plan = await f.service.preview(actor, f.target.id);
      const input = actualDecisions(f, plan, randomUUID());
      const writer = await f.pool.connect();
      let execution: Promise<unknown> | undefined;
      let committed = false;
      try {
        await writer.query('BEGIN');
        const { pid } = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0];
        await writer.query(change === 'demotion'
          ? "UPDATE users SET role='MANAGER' WHERE id=$1"
          : 'UPDATE users SET is_active=false WHERE id=$1', [actor.id]);
        execution = f.service.execute(actor, f.target.id, input).catch((error: unknown) => error);
        // Poll outside the writer transaction so each read sees new backends.
        await waitFor(async () => (await f.pool.query(
          `SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname=current_database()
             AND $1::int=ANY(pg_blocking_pids(pid))) AS blocked`, [pid],
        )).rows[0].blocked, 3_000, 'departure waiting for the initiating ADMIN');
        await writer.query('COMMIT');
        committed = true;
        expect(await execution).toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      } finally {
        if (!committed) await writer.query('ROLLBACK');
        writer.release();
        await execution;
      }
      expect((await f.service.preview(f.admin, f.target.id)).planHash).toBe(plan.planHash);
      expect((await f.pool.query(
        `SELECT is_active, email,
           EXISTS (SELECT FROM processed_actions WHERE user_id=$2 AND client_action_id=$3) AS receipt,
           EXISTS (SELECT FROM audit_events WHERE subject_id=$1 AND event_type='USER_OFFBOARDED') AS departed
           FROM users WHERE id=$1`, [f.target.id, actor.id, input.clientActionId],
      )).rows).toEqual([{ is_active: true, email: f.target.email, receipt: false, departed: false }]);
    });
  });

  it('PL-D5.6 limits exit to the current ADMIN and shows only the departure code in staff and report reads', async () => {
    await withFixture(async ({ pool, admin, manager, otherAdmin, organizationId, replacementB }) => {
      const staff = await peopleService(pool).createUser(admin, {
        name: 'Private former name', email: 'private-former@example.invalid', temporaryPassword: 'temporary',
        role: 'STAFF', staffProfile: { title: 'Private title', phone: '+90 555 010 90 10', region: 'Private region', managerUserId: manager.id },
      });
      await insertJob(pool, { organizationId, assignedTo: staff.id, createdBy: admin.id, status: 'COMPLETED' });
      const credentials = new AuthCredentialAdministration();
      const app = await buildApp(sseConfig, {
        pool, authRepository: new PostgresAuthRepository(pool),
        peopleRepository: new PostgresPeopleRepository(pool, credentials, new PostgresSessionRevocationPort()),
        reportsRepository: new PostgresReportsRepository(pool),
        reportReadSnapshot: new PostgresReportReadSnapshot(pool, new PostgresJobCardRepository(pool)),
      });
      try {
        const session = async (id: string) => ({ cookie: `servora_session=${await insertSession(pool, id)}` });
        const owner = await session(admin.id);
        const supervisor = await session(manager.id);
        const foreign = await session(otherAdmin.id);
        const worker = await session(replacementB.id);
        const base = `/api/users/${staff.id}/offboarding`;
        const reportUrl = `/api/reports/staff/${staff.id}?from=2026-08-01&to=2026-08-31`;
        const get = (headers: { cookie: string }, url: string) => app.inject({ method: 'GET', headers, url });
        const before = await get(supervisor, reportUrl);
        expect(before.statusCode).toBe(200);
        expect(before.json().performance.completedJobs).toBe(1);
        const preview = await app.inject({ method: 'POST', headers: owner, url: base + '/preview', payload: {} });
        expect(preview.statusCode).toBe(200);
        const payload = decisions(preview.json(), { clientActionId: randomUUID() });
        const execute = (headers: { cookie: string }) =>
          app.inject({ method: 'POST', headers, url: base + '/execute', payload });
        for (const headers of [supervisor, worker]) {
          expect((await execute(headers)).statusCode).toBe(403);
        }
        expect((await execute(foreign)).statusCode).toBe(404);
        const result = await app.inject({ method: 'POST', headers: owner,
          url: `/api/users/${staff.id.toUpperCase()}/offboarding/execute`, payload });
        expect(result.statusCode).toBe(200);
        expect((await execute(owner)).json()).toEqual(result.json());
        expect(result.json().status).toBe('OFFBOARDED');
        const detail = await get(owner, `/api/users/${staff.id}`);
        expect(detail.statusCode).toBe(200);
        const code = detail.json().name;
        expect(code).toMatch(/^Ayrılan personel · [0-9a-f]{12}$/);
        const assertPrivate = (body: string) => {
          for (const value of [staff.name, staff.email, 'Private title', 'Private region', '+90 555 010 90 10']) {
            expect(body).not.toContain(value);
          }
        };
        assertPrivate(detail.body);
        for (const headers of [owner, supervisor]) {
          const profile = await get(headers, `/api/staff/${staff.id}`);
          expect(profile.statusCode).toBe(200);
          expect(profile.json()).toMatchObject({ user: { id: staff.id, name: code, isActive: false },
            title: null, phone: null, region: null, managerUserId: null });
          assertPrivate(profile.body);
          const report = await get(headers, reportUrl);
          expect(report.statusCode).toBe(200);
          expect(report.json().staff.name).toBe(code);
          expect(report.json().performance).toEqual(before.json().performance);
          assertPrivate(report.body);
          const active = await get(headers, '/api/staff?status=active');
          expect(active.statusCode).toBe(200);
          expect(active.body).not.toContain(staff.id);
        }
        expect((await get(foreign, `/api/staff/${staff.id}`)).statusCode).toBe(404);
        expect((await get(supervisor, `/api/users/${staff.id}`)).statusCode).toBe(403);
        const audit = await pool.query(`SELECT actor_user_id, created_at, metadata->>'reasonCode' AS reason
          FROM audit_events WHERE subject_id=$1 AND event_type='USER_OFFBOARDED'`, [staff.id]);
        expect(audit.rows).toEqual([{ actor_user_id: admin.id, created_at: expect.any(Date), reason: 'ACCESS_ENDED' }]);
      } finally {
        await app.close();
      }
    });
  });

  it('PL-D5.5 projects legacy-only impact without writes or identifying output', async () => {
    await withFixture(async f => {
      const { pool, admin, organizationId, target } = f;
      expect(await inactiveStaffImpact(pool)).toMatchObject({ inactiveStaff: 0, legacyStaff: 0 });
      const plan = await f.service.preview(admin, target.id);
      await f.service.execute(admin, target.id, actualDecisions(f, plan, randomUUID()));
      const people = peopleService(pool);
      await people.createUser(admin, allocation(target));
      const old = await insertUser(pool, organizationId, 'STAFF', 'Sensitive fixture', false);
      await insertUser(pool, f.otherAdmin.organizationId, 'MANAGER', 'Inactive manager', false);
      await insertSession(pool, old.id);
      await insertAvatarRow(pool, organizationId, old.id);
      const job = await insertJob(pool, { organizationId, assignedTo: old.id, createdBy: admin.id, status: 'COMPLETED' });
      await pool.query('UPDATE job_cards SET staff_completed_by=$1 WHERE id=$2', [admin.id, job]);
      await pool.query("UPDATE staff_profiles SET phone='sensitive-phone' WHERE user_id=$1", [old.id]);
      await pool.query(`INSERT INTO audit_events (organization_id, actor_user_id, subject_type, subject_id, event_type, new_value)
        VALUES ($1,$2,'USER',$3,'USER_CREATED',jsonb_build_object('email',$4::text))`,
      [organizationId, admin.id, old.id, old.email]);
      const result = await inactiveStaffImpact(pool);
      expect(result).toMatchObject({
        inactiveStaff: 2, legacyStaff: 1, identityChanges: 0, expectedWorkTotalDelta: 0,
        completedBefore: 1, completedProjected: 1,
        residual: { name: 1, email: 1, title: 1, phone: 1, credential: 1, avatars: 1,
          unrevokedSessions: 1, creationPayloads: 1 },
        exceptions: { missingExit: 1, unexpectedClaim: 0, openJobs: 0, unverifiedReservation: 0 },
        linked: { jobs: 1, completedJobs: 1 }, reservations: { retained: 1, previouslyAllocated: 1 },
        releasedByCleanup: 0,
      });
      function countsOnly(value: unknown): boolean {
        if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0;
        return !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(countsOnly);
      }
      expect(countsOnly(result)).toBe(true);
      expect(await inactiveStaffImpact(pool)).toEqual(result);
      await expect(people.createUser(f.otherAdmin, { ...allocation(old), email: old.email.toUpperCase(),
        reassignEmailFromUserId: undefined })).rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
      await expect(people.createUser(admin, allocation(old))).rejects.toMatchObject({ code: 'EMAIL_REALLOCATION_UNAVAILABLE' });
      expect((await pool.query('SELECT email, name, is_active FROM users WHERE id=$1', [old.id])).rows)
        .toEqual([{ email: old.email, name: old.name, is_active: false }]);
      await pool.query(`INSERT INTO audit_events (organization_id,actor_user_id,subject_type,subject_id,event_type,metadata)
        VALUES ($1,$2,'USER',$3,'USER_CREATED',jsonb_build_object('reassignEmailFromUserId',$4::text))`,
        [organizationId, admin.id, f.replacementB.id, old.id]);
      expect(await inactiveStaffImpact(pool)).toMatchObject({
        exceptions: { unexpectedClaim: 1 }, reservations: { retained: 0, heldForReview: 1 },
        releasedByCleanup: 0, completedBefore: 1, completedProjected: 1,
      });
      await pool.query("UPDATE audit_events SET metadata='{}' WHERE subject_id=$1 AND event_type='USER_OFFBOARDED'", [target.id]);
      expect(await inactiveStaffImpact(pool)).toMatchObject({ legacyStaff: 1, exceptions: { unverifiedReservation: 1 } });
    });
  });

  it('PL-D5 replays a real pre-exit dump against independent exit and allocation checkpoints', async () => {
    await withFixture(async f => {
      const { pool, organizationId, admin } = f;
      const people = peopleService(pool);
      // #739 already invalidated credentials but kept email and had no marker.
      const legacy = await insertUser(pool, organizationId, 'STAFF', 'Legacy', false);
      await pool.query("UPDATE users SET password_hash='!offboarded' WHERE id=$1", [legacy.id]);
      await pool.query(`INSERT INTO audit_events (organization_id, actor_user_id, subject_type, subject_id, event_type)
        VALUES ($1,$2,'USER',$3,'USER_OFFBOARDED')`, [organizationId, admin.id, legacy.id]);
      const email = 'former@example.test';
      const staff = await people.createUser(admin, {
        name: 'Former employee', email, temporaryPassword: 'temporary', role: 'STAFF',
        staffProfile: { title: 'Former', phone: '123', region: 'Test', managerUserId: null },
      });
      const job = await insertJob(pool, { organizationId, assignedTo: staff.id, createdBy: admin.id, status: 'COMPLETED' });
      await insertSession(pool, staff.id);
      await insertAvatarRow(pool, organizationId, staff.id);
      const session = (await pool.query('SELECT id FROM sessions WHERE user_id=$1', [staff.id])).rows[0].id;
      await new PostgresWebPushRepository(pool).upsert({
        organizationId, userId: staff.id, sessionId: session, endpoint: 'https://example.invalid/retired',
        p256dh: 'old-key', auth: 'old-secret', expirationTime: null, vapidPublicKeyFingerprint: 'a'.repeat(64), now: at,
      });
      const schema = (await pool.query('SELECT current_schema() AS name')).rows[0].name;
      if (!/^r4a_offboarding_[a-f0-9]{32}$/.test(schema)) throw new Error('isolated fixture schema required');
      const root = await mkdtemp(join(tmpdir(), 'staff-restore-'));
      const file = join(root, 'ledger.json');
      const dump = join(root, 'before.dump');
      const url = new URL(databaseUrl!);
      const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432', PGDATABASE: url.pathname.slice(1),
        PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password) };
      const client = await pool.connect();
      try {
        execFileSync(process.env.PG_DUMP_BIN ?? 'pg_dump', ['-Fc', '--no-owner', '--no-acl', '-n', schema, '-f', dump], { env });
        const before = await capturePeopleLedger(client);
        const plan = await f.service.preview(admin, staff.id);
        await f.service.execute(admin, staff.id, decisions(plan, { clientActionId: randomUUID() }));
        const exit = await capturePeopleLedger(client);
        expect(exit).not.toContain(email);
        expect(exit).not.toContain(staff.name);
        const holder = await people.createUser(admin, allocation(staff));
        const allocated = await capturePeopleLedger(client);
        const expected = checkpoint(await capturePeopleLedger(client));
        // Fresh schema with the original name, while the later synthetic state
        // stays separate as the source of verified point-in-time rows.
        await client.query(`ALTER SCHEMA ${schema} RENAME TO ${schema}_later`);
        execFileSync(process.env.PG_RESTORE_BIN ?? 'pg_restore', ['--exit-on-error', '--no-owner', '--no-acl',
          '--dbname', env.PGDATABASE, dump], { env });
        await client.query(`SET search_path TO ${schema}, public`);
        const blocked = { code: 'RESTORE_INTEGRITY_FAILED' };
        await expect(reconcilePeople(client)).rejects.toMatchObject(blocked);
        // Simulate each commit surviving a crash before the next ledger publication.
        await writeFile(file, before);
        await expect(reconcilePeople(client, file, checkpoint(exit))).rejects.toMatchObject(blocked);
        await writeFile(file, exit);
        await expect(reconcilePeople(client, file, expected)).rejects.toMatchObject(blocked);
        await writeFile(file, allocated);
        await expect(reconcilePeople(client, file, expected)).rejects.toMatchObject(blocked);
        expect((await client.query('SELECT is_active FROM users WHERE id=$1', [staff.id])).rows[0].is_active).toBe(true);
        await writeFile(file, exit);
        const archived = async () => ({ data: exit, expected: checkpoint(exit) });
        await expect(reconcilePeople(client, file, checkpoint(exit), archived)).rejects.toMatchObject(blocked);
        await expect(reconcilePeople(client, undefined, undefined, async () => {
          throw new Error('Missing witness');
        })).rejects.toMatchObject(blocked);
        await reconcilePeople(client, undefined, undefined, archived);
        expect(await capturePeopleLedger(client)).toBe(exit);
        expect((await client.query('SELECT email, is_active FROM users WHERE id=$1', [legacy.id])).rows)
          .toEqual([{ email: legacy.email, is_active: false }]);
        await expect(people.createUser(admin, allocation(legacy))).rejects.toMatchObject({ code: 'EMAIL_REALLOCATION_UNAVAILABLE' });
        await client.query("UPDATE audit_events SET metadata='{}' WHERE subject_id=$1 AND event_type='USER_OFFBOARDED'", [staff.id]);
        await expect(capturePeopleLedger(client)).rejects.toMatchObject(blocked);
        await client.query(`UPDATE audit_events e SET metadata=a.metadata FROM ${schema}_later.audit_events a
          WHERE e.id=a.id AND e.subject_id=$1 AND e.event_type='USER_OFFBOARDED'`, [staff.id]);
        // A stale copy must not reinstate a readable name or creation payload.
        await client.query("UPDATE users SET name='Former employee' WHERE id=$1", [staff.id]);
        await client.query(`UPDATE audit_events SET new_value=jsonb_build_object('email', $2::text)
          WHERE subject_id=$1 AND event_type='USER_CREATED'`, [staff.id, email]);
        // Roll forward the authenticated new account and its actual creation
        // event. The recovery code must never manufacture these from an email.
        await client.query(`INSERT INTO users SELECT * FROM ${schema}_later.users WHERE id=$1`, [holder.id]);
        await client.query(`INSERT INTO staff_profiles SELECT * FROM ${schema}_later.staff_profiles WHERE user_id=$1`, [holder.id]);
        await client.query(`INSERT INTO audit_events SELECT * FROM ${schema}_later.audit_events WHERE subject_id=$1`, [holder.id]);
        await writeFile(file, allocated);
        await reconcilePeople(client, file, expected);
        await reconcilePeople(client, file, expected);
        expect((await client.query(
          `SELECT u.is_active, u.email, u.password_hash, p.phone,
             EXISTS (SELECT FROM sessions WHERE user_id=u.id AND revoked_at IS NULL) AS sessions,
             EXISTS (SELECT FROM user_avatars WHERE user_id=u.id) AS avatar,
             EXISTS (SELECT FROM web_push_subscriptions WHERE recipient_user_id=u.id
                       AND (disabled_at IS NULL OR auth='old-secret')) AS device,
             EXISTS (SELECT FROM audit_events WHERE subject_id=u.id AND (new_value ? 'email' OR new_value ? 'name')) AS readable,
             (SELECT count(*)::int FROM job_cards WHERE staff_completed_by=u.id AND status='COMPLETED') AS total,
             (SELECT assigned_to FROM job_cards WHERE id=$2) AS owner,
             (SELECT id FROM users WHERE email=$3 AND is_active) AS holder
           FROM users u JOIN staff_profiles p ON p.user_id=u.id WHERE u.id=$1`,
          [staff.id, job, email],
        )).rows[0]).toEqual({
          is_active: false, email: expect.stringMatching(/@staff\.invalid$/), password_hash: '!offboarded', phone: null,
          sessions: false, avatar: false, device: false, readable: false, total: 1, owner: staff.id, holder: holder.id,
        });
        await client.query("UPDATE job_cards SET title = 'Drift' WHERE id=$1", [job]);
        await expect(reconcilePeople(client, file, expected)).rejects.toMatchObject(blocked);
      } finally {
        client.release(true);
        await pool.query(`DROP SCHEMA IF EXISTS ${schema}_later CASCADE`);
        await rm(root, { recursive: true, force: true });
      }
    });
  }, 60_000);

  function allocation(target: SafeUser) {
    return {
      reassignEmailFromUserId: target.id, email: target.email, name: 'New staff',
      role: 'STAFF' as const, temporaryPassword: 'new-password',
      staffProfile: { phone: null, title: null, region: null, managerUserId: null },
    };
  }

  it('PL-D5.3 requires a committed, marked exit and a current same-organization ADMIN', async () => {
    await withFixture(async f => {
      const people = peopleService(f.pool);
      const input = allocation(f.target);
      const unavailable = { code: 'EMAIL_REALLOCATION_UNAVAILABLE', statusCode: 409 };
      await expect(people.createUser(f.admin, input)).rejects.toMatchObject(unavailable);
      const earlier = await insertUser(f.pool, f.organizationId, 'STAFF', 'Legacy', false);
      await f.pool.query(
        `INSERT INTO audit_events (organization_id, actor_user_id, subject_type, subject_id, event_type)
         VALUES ($1, $2, 'USER', $3, 'USER_OFFBOARDED')`, [f.organizationId, f.admin.id, earlier.id],
      );
      await expect(people.createUser(f.admin, allocation(earlier))).rejects.toMatchObject(unavailable);
      const plan = await f.service.preview(f.admin, f.target.id);
      await f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      await expect(people.createUser(f.otherAdmin, input)).rejects.toMatchObject(unavailable);
      await expect(people.createUser(f.manager, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(people.createUser({ ...f.manager, role: 'ADMIN' }, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(people.createUser(f.admin, { ...input, email: 'different@example.org' })).rejects.toMatchObject(unavailable);
      await expect(people.createUser(f.admin, { ...input, reassignEmailFromUserId: undefined }))
        .rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });

      const batch = {
        organizationId: f.organizationId, actorUserId: f.admin.id,
        manifest: {
          version: 1 as const, sourceOrganizationId: randomUUID(), sourceOrganizationName: 'Synthetic',
          personnel: [{ sourceUserId: randomUUID(), name: 'Other', email: input.email,
            role: 'MANAGER' as const, staffProfile: null }],
        },
      };
      expect((await importPersonnel(f.pool, { ...batch, apply: false })).result).toMatchObject({ create: 0, conflict: 1 });
      await expect(importPersonnel(f.pool, { ...batch, apply: true, credentials: [] }))
        .rejects.toMatchObject({ code: 'PERSONNEL_IMPORT_BLOCKED' });
      await expect(people.createUser(f.otherAdmin, { ...input, reassignEmailFromUserId: undefined }))
        .rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });

      await f.pool.query(`CREATE FUNCTION fail_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'allocation audit failure'; END $$;
        CREATE TRIGGER fail_allocation BEFORE INSERT ON audit_events
        FOR EACH ROW WHEN (NEW.event_type = 'USER_CREATED') EXECUTE FUNCTION fail_allocation()`);
      await expect(people.createUser(f.admin, input)).rejects.toThrow('allocation audit failure');
      const owners = await f.pool.query('SELECT id, is_active FROM users WHERE lower(email) = $1', [input.email]);
      expect(owners.rows).toEqual([]);
      await expect(people.createUser(f.admin, { ...input, reassignEmailFromUserId: undefined }))
        .rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
      await f.pool.query('DROP TRIGGER fail_allocation ON audit_events');
      await expect(people.createUser(f.admin, input)).resolves.toMatchObject({ email: input.email });
    });
  });

  it('PL-D5.3 assigns an address once to a fresh identity without transferring history or credentials', async () => {
    await withFixture(async f => {
      const { pool, admin, target, organizationId } = f;
      const other = await insertUser(pool, organizationId, 'ADMIN', 'Second admin');
      const plan = await f.service.preview(admin, target.id);
      const exit = actualDecisions(f, plan, randomUUID());
      await f.service.execute(admin, target.id, exit);
      const people = peopleService(pool);
      const input = allocation(target);
      const gate = gatePoolStatements(pool, 'INSERT INTO users');
      const first = peopleService(gate.pool).createUser(admin, input);
      let second: Promise<unknown> | undefined;
      try {
        await timeout(gate.arrived, 'allocation before replacement insert');
        second = people.createUser(other, { ...input, email: ' ' + input.email.toUpperCase() + ' ' })
          .catch((e: unknown) => e);
        await waitFor(async () => (await pool.query(
          `SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database()
             AND cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE 'UPDATE users u%addressDigest%') AS blocked`,
        )).rows[0].blocked, 2_000, 'second ADMIN waiting for the reserved address');
        // Other transactions see no unreserved gap between UPDATE and INSERT.
        await expect(people.createUser(other, { ...input, reassignEmailFromUserId: undefined }))
          .rejects.toMatchObject({ code: 'EMAIL_ALREADY_EXISTS' });
        gate.release();
        await expect(first).resolves.toMatchObject({ email: target.email });
        expect(await second).toMatchObject({ code: 'EMAIL_REALLOCATION_UNAVAILABLE' });
      } finally {
        gate.release();
        await first.catch(() => undefined);
        await second;
      }
      const holder = (await pool.query(
        `SELECT id, role, must_change_password, is_active, password_hash FROM users WHERE lower(email) = $1`,
        [input.email],
      )).rows[0];
      expect(holder).toMatchObject({ role: 'STAFF', is_active: true, must_change_password: true, password_hash: 'unused' });
      expect(holder.id).not.toBe(target.id);
      const previous = await people.getUser(admin, target.id);
      expect(previous).toMatchObject({ isActive: false, email: expect.stringMatching(/^retired-.*@staff\.invalid$/) });
      await expect(people.createUser(admin, { ...input, email: previous.email }))
        .rejects.toMatchObject({ code: 'EMAIL_REALLOCATION_UNAVAILABLE' });
      await expect(people.deleteUser(admin, holder.id)).rejects.toMatchObject({ code: 'USER_PERMANENT_DELETE_BLOCKED' });
      await expect(f.service.execute(admin, target.id, exit)).resolves.toMatchObject({ status: 'OFFBOARDED' });
      const audit = await pool.query(
        `SELECT actor_user_id, subject_id FROM audit_events WHERE organization_id = $1 AND event_type = 'USER_CREATED'
           AND metadata->>'reassignEmailFromUserId' = $2`, [organizationId, target.id],
      );
      expect(audit.rows).toEqual([{ actor_user_id: admin.id, subject_id: holder.id }]);
      expect((await pool.query(
        `SELECT (SELECT assigned_to FROM job_cards WHERE id = $1) AS historical_owner,
                EXISTS (SELECT FROM sessions WHERE user_id = $2) AS sessions,
                EXISTS (SELECT FROM conversation_participants WHERE user_id = $2) AS conversations,
                EXISTS (SELECT FROM web_push_subscriptions WHERE recipient_user_id = $2) AS devices`,
        [f.ids.completedJob, holder.id],
      )).rows[0]).toEqual({ historical_owner: target.id, sessions: false, conversations: false, devices: false });
    });
  });

  function peopleService(pool: Pool) {
    const passwords = { validateNewPassword() {}, hashPassword: async () => 'unused' };
    return new PeopleService(
      new PostgresPeopleRepository(pool, passwords, new PostgresSessionRevocationPort()),
      passwords,
      {} as never,
      () => new Date(at),
    );
  }

  async function avatarState(pool: Pool, organizationId: string, userId: string) {
    const rows = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM user_avatars WHERE organization_id = $1 AND user_id = $2',
      [organizationId, userId],
    );
    const audits = await pool.query<{ event_type: string; metadata: unknown }>(
      `SELECT event_type, metadata FROM audit_events
        WHERE organization_id = $1 AND subject_id = $2
          AND event_type IN ('USER_AVATAR_SET', 'USER_AVATAR_REMOVED')
        ORDER BY created_at, event_type`,
      [organizationId, userId],
    );
    return { photos: rows.rows[0]!.n, audits: audits.rows };
  }

  it.each(['target', 'admin'] as const)('P2-1: rejects a %s avatar PUT that waited behind a committing offboarding and never recreates the photo', async (actor) => {
    await withFixture(async (f) => {
      const gate = gatePoolStatements(f.pool, 'UPDATE users SET is_active = FALSE');
      const offboarding = new PostgresStaffOffboardingService(gate.pool, undefined, () => new Date(at));
      const plan = await offboarding.preview(f.admin, f.target.id);
      const execution = offboarding.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
      let upload: Promise<unknown> | undefined;
      try {
        await timeout(gate.arrived, 'offboarding holds the target user row');
        upload = peopleService(f.pool)
          .putUserAvatar(f[actor], f.target.id, { contentType: 'image/jpeg', bytes: jpegAvatarBytes(7) })
          .catch((error: unknown) => error);
        await waitFor(async () => (await f.pool.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%FROM users%FOR UPDATE%') AS blocked`)).rows[0]!.blocked,
        2_000, 'avatar PUT waiting on the offboarding user lock');
        gate.release();
        expect((await execution).status).toBe('OFFBOARDED');
        expect(await upload).toMatchObject({ code: 'USER_INACTIVE', statusCode: 409 });
        expect(await avatarState(f.pool, f.organizationId, f.target.id)).toEqual({ photos: 0, audits: [] });
      } finally { gate.release(); await execution.catch(() => undefined); await upload; }
    });
  });

  it.each(['target', 'admin'] as const)('P2-1: deletes a photo whose %s PUT committed first, inside the offboarding that waited for it', async (actor) => {
    await withFixture(async (f) => {
      const plan = await f.service.preview(f.admin, f.target.id);
      const gate = gatePoolStatements(f.pool, 'INSERT INTO user_avatars');
      const upload = peopleService(gate.pool)
        .putUserAvatar(f[actor], f.target.id, { contentType: 'image/jpeg', bytes: jpegAvatarBytes(8) });
      let execution: Promise<unknown> | undefined;
      try {
        await timeout(gate.arrived, 'avatar PUT holds the target user row');
        execution = f.service.execute(f.admin, f.target.id, actualDecisions(f, plan, randomUUID()));
        await waitFor(async () => (await f.pool.query(`SELECT EXISTS (SELECT 1 FROM pg_stat_activity
          WHERE cardinality(pg_blocking_pids(pid)) > 0 AND query LIKE '%FROM users%FOR UPDATE%') AS blocked`)).rows[0]!.blocked,
        2_000, 'offboarding waiting on the avatar PUT user lock');
        gate.release();
        await upload;
        expect(await execution).toMatchObject({ status: 'OFFBOARDED' });
        const state = await avatarState(f.pool, f.organizationId, f.target.id);
        expect(state.photos).toBe(0);
        expect(state.audits).toEqual([
          { event_type: 'USER_AVATAR_SET', metadata: {} },
          { event_type: 'USER_AVATAR_REMOVED', metadata: { reason: 'OFFBOARDING' } },
        ]);
        await expect(peopleService(f.pool)
          .putUserAvatar(f[actor], f.target.id, { contentType: 'image/jpeg', bytes: jpegAvatarBytes(9) }))
          .rejects.toMatchObject({ code: 'USER_INACTIVE', statusCode: 409 });
      } finally { gate.release(); await upload.catch(() => undefined); await execution?.catch(() => undefined); }
    });
  });

  it('leaves user_avatars intact and writes no audit when offboarding fails with STALE_PLAN', async () => {
    await withFixture(async (fixture) => {
      const avatar = await insertAvatarRow(fixture.pool, fixture.organizationId, fixture.target.id);
      const plan = await fixture.service.preview(fixture.admin, fixture.target.id);
      const staleInput: OffboardingDecisionInput = {
        ...actualDecisions(fixture, plan, randomUUID()),
        planHash: '0'.repeat(64),
      };

      await expect(fixture.service.execute(fixture.admin, fixture.target.id, staleInput))
        .rejects.toMatchObject({ code: 'STALE_PLAN' });

      const stored = await fixture.pool.query<{ sha256: string; byte_size: number; content_type: string }>(
        `SELECT sha256, byte_size, content_type
           FROM user_avatars
          WHERE organization_id = $1 AND user_id = $2`,
        [fixture.organizationId, fixture.target.id],
      );
      expect(stored.rows).toEqual([
        { sha256: avatar.sha256, byte_size: avatar.byteSize, content_type: avatar.contentType },
      ]);

      const avatarAudits = await fixture.pool.query(
        `SELECT 1 FROM audit_events
          WHERE organization_id = $1 AND subject_id = $2 AND event_type = 'USER_AVATAR_REMOVED'`,
        [fixture.organizationId, fixture.target.id],
      );
      expect(avatarAudits.rows).toHaveLength(0);
    });
  });
});
