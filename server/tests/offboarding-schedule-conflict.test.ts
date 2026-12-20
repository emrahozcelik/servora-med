import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { PostgresCalendarRepository } from '../src/modules/calendar/repository.js';
import { CalendarService } from '../src/modules/calendar/service.js';
import { canonicalScheduledEnd } from '../src/modules/job-cards/job-card-duration.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { suggestedFollowUpInstant } from '../src/modules/job-cards/follow-up-policy.js';
import { readReservedAt } from './support/db-clock-baseline.js';
import { PostgresStaffOffboardingService } from '../src/modules/people/offboarding.js';
import type { CalendarActor } from '../src/modules/calendar/types.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

type Deferred<T> = Readonly<{
  promise: Promise<T>;
  resolve: (value: T) => void;
}>;

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

type QueryContext = Readonly<{
  text: string;
  values: readonly unknown[];
  processId: number;
}>;

type SettledOutcome<T> = Readonly<{
  kind: 'fulfilled';
  value: T;
} | {
  kind: 'rejected';
  reason: unknown;
}>;

type QueryObserver = Readonly<{
  before?: (query: QueryContext) => void;
  after?: (query: QueryContext, result?: unknown) => Promise<void> | void;
}>;

function observePoolQueries(pool: Pool, observer: QueryObserver) {
  const originalConnect = pool.connect.bind(pool) as (...args: any[]) => any;
  (pool as any).connect = (...args: any[]) => {
    const last = args[args.length - 1];
    if (typeof last === 'function') {
      const callback = args.pop() as (
        error: Error | null,
        client?: any,
        release?: () => void,
      ) => void;
      originalConnect(...args, (error: Error | null, client?: any, release?: () => void) => {
        if (error || !client) return callback(error, client, release);
        callback(null, wrapClient(client), release);
      });
      return;
    }
    return originalConnect(...args).then((client: any) => wrapClient(client));
  };

  function wrapClient(client: any) {
    const originalQuery = client.query.bind(client);
    client.query = (...queryArgs: any[]) => {
      const first = queryArgs[0];
      const text = typeof first === 'string' ? first : first?.text ?? '';
      const values = typeof first === 'string'
        ? (Array.isArray(queryArgs[1]) ? queryArgs[1] : [])
        : (first?.values ?? []);
      const query = { text, values, processId: client.processID } satisfies QueryContext;
      observer.before?.(query);
      const result = originalQuery(...queryArgs);
      if (result && typeof result.then === 'function' && observer.after) {
        return Promise.resolve(result).then(async (value) => {
          await observer.after!(query, value);
          return value;
        });
      }
      observer.after?.(query, result);
      return result;
    };
    return client;
  }
}

function queryIncludesUserId(values: readonly unknown[], userId: string) {
  return values.some((value) => value === userId
    || (Array.isArray(value) && value.includes(userId)));
}

/**
 * Assignee row-lock matcher. getAssigneeForUpdate takes FOR NO KEY UPDATE
 * (deadlock-free against critical-action KEY SHARE checks) instead of
 * FOR UPDATE; both modes still conflict with offboarding's FOR UPDATE, so
 * the serialization proofs below hold for either strength.
 */
function isUserRowLockQuery(text: string) {
  return text.includes('FOR NO KEY UPDATE') || text.includes('FOR UPDATE');
}

async function waitForBlockingPid(pool: Pool, waitingPid: number, blockingPid: number) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const result = await pool.query<{ blocking_pids: number[]; state: string; wait_event_type: string | null }>(
      `SELECT pg_blocking_pids($1)::int[] AS blocking_pids,
              state, wait_event_type
         FROM pg_stat_activity
        WHERE pid = $1`,
      [waitingPid],
    );
    const row = result.rows[0];
    if (row?.blocking_pids?.map(Number).includes(blockingPid)) return row;
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  throw new Error(`Expected PostgreSQL pid ${waitingPid} to be blocked by ${blockingPid}.`);
}

async function bounded<T>(promise: Promise<T>) {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Lock-order race timed out')), 2_500);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function insertUser(pool: Pool, organizationId: string, role: string, name: string) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO users (id, organization_id, email, name, role, is_active, version, password_hash)
     VALUES ($1, $2, $3, $4, $5, TRUE, 1, 'x')`,
    [id, organizationId, `${id}@test.local`, name, role],
  );
  if (role === 'STAFF') {
    await pool.query(
      `INSERT INTO staff_profiles (organization_id, user_id, title) VALUES ($1, $2, 'Field Staff') ON CONFLICT DO NOTHING`,
      [organizationId, id],
    );
  }
  return { id, organizationId, role, name };
}

const at = new Date('2026-08-25T09:00:00.000Z');

async function insertJob(
  pool: Pool,
  input: { id?: string; organizationId: string; assignedTo: string; createdBy: string; scheduledAt?: Date | null; scheduledEndsAt?: Date | null; status?: string; customerId?: string | null; type?: 'GENERAL_TASK' | 'SALES_MEETING' | 'PRODUCT_DELIVERY'; engagementKind?: 'SALES_MEETING' | 'CUSTOMER_VISIT' | 'PRODUCT_DEMO' | 'TRAINING' | 'FOLLOW_UP' | 'OTHER' },
) {
  const id = input.id ?? randomUUID();
  const status = input.status ?? 'ACCEPTED';
  // SCH-001: only on-site jobs (SALES_MEETING / PRODUCT_DELIVERY) carry a
  // planned end and occupy Staff; the application never gives a GENERAL_TASK
  // an end. A fixture with an interval therefore defaults to an on-site type.
  const type = input.type ?? (input.scheduledEndsAt ? 'SALES_MEETING' : 'GENERAL_TASK');
  const engagementKind = input.engagementKind
    ?? (type === 'SALES_MEETING' ? 'CUSTOMER_VISIT' : null);
  const fields = {
    startedAt: ['IN_PROGRESS', 'WAITING_APPROVAL', 'COMPLETED'].includes(status) ? at : null,
    acceptedAt: status === 'ACCEPTED' ? at : null,
    acceptedBy: status === 'ACCEPTED' ? input.assignedTo : null,
    staffCompletedAt: ['WAITING_APPROVAL', 'COMPLETED'].includes(status) ? at : null,
    staffCompletedBy: ['WAITING_APPROVAL', 'COMPLETED'].includes(status) ? input.assignedTo : null,
    managerApprovedAt: status === 'COMPLETED' ? at : null,
    managerApprovedBy: status === 'COMPLETED' ? input.createdBy : null,
    cancelledAt: status === 'CANCELLED' ? at : null,
    cancelledBy: status === 'CANCELLED' ? input.createdBy : null,
    cancelReason: status === 'CANCELLED' ? 'test' : null,
    invalidatedAt: status === 'INVALIDATED' ? at : null,
    invalidatedBy: status === 'INVALIDATED' ? input.createdBy : null,
    invalidationReasonCode: status === 'INVALIDATED' ? 'DUPLICATE' : null,
    revisionRequestedAt: null,
    revisionRequestedBy: null,
    revisionReason: null,
    followUpAt: null,
    followUpType: null,
    followUpOrigin: null,
    followUpBy: null,
    followUpInstructions: null,
  };
  await pool.query(
    `INSERT INTO job_cards (
       id, organization_id, type, status, title, customer_id, assigned_to, created_by,
       scheduled_at, scheduled_ends_at, started_at, accepted_at, accepted_by,
       staff_completed_at, staff_completed_by, manager_approved_at, manager_approved_by,
       cancelled_at, cancelled_by, cancel_reason, invalidated_at, invalidated_by,
       invalidation_reason_code, revision_requested_at, revision_requested_by, revision_reason,
       follow_up_proposed_at, follow_up_proposed_type, follow_up_proposed_assignee,
       follow_up_proposal_instructions, follow_up_proposal_origin, follow_up_proposed_by,
       engagement_kind
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8,
       $9, $10, $11, $12, $13, $14, $15, $16, $17,
       $18, $19, $20, $21, $22, $23, $24, $25, $26,
       $27, $28, $29, $30, $31, $32, $33
     )`,
    [id, input.organizationId, type, status, 'Test Job', input.customerId ?? null,
      input.assignedTo, input.createdBy, input.scheduledAt ?? null, input.scheduledEndsAt ?? null,
      fields.startedAt, fields.acceptedAt, fields.acceptedBy, fields.staffCompletedAt,
      fields.staffCompletedBy, fields.managerApprovedAt, fields.managerApprovedBy,
      fields.cancelledAt, fields.cancelledBy, fields.cancelReason, fields.invalidatedAt,
      fields.invalidatedBy, fields.invalidationReasonCode, fields.revisionRequestedAt,
      fields.revisionRequestedBy, fields.revisionReason, fields.followUpAt, fields.followUpType,
      null, fields.followUpInstructions, fields.followUpOrigin,
      fields.followUpBy, engagementKind],
  );
  // Raw legacy fixtures need the same authoritative baseline snapshots as
  // migration 043; never invent ownership or schedule history before baseline.
  await pool.query(`INSERT INTO job_card_schedule_revisions
    (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,due_date,organization_timezone,source)
    SELECT organization_id,id,1,scheduled_at,scheduled_ends_at,due_date,'Europe/Istanbul','BASELINE'
    FROM job_cards WHERE id=$1`, [id]);
  await pool.query(`INSERT INTO job_card_assignment_history
    (organization_id,job_card_id,to_user_id,source,changed_at)
    SELECT organization_id,id,assigned_to,'BASELINE',NOW() FROM job_cards WHERE id=$1`, [id]);
  return id;
}

async function addFollowUpProposal(
  pool: Pool,
  input: { organizationId: string; jobCardId: string; proposedAssignee: string; proposedBy: string; proposedAt: Date },
) {
  await pool.query(
    `UPDATE job_cards SET
       follow_up_proposed_at = $4,
       follow_up_proposed_type = 'GENERAL_TASK',
       follow_up_proposed_assignee = $3,
       follow_up_proposal_instructions = 'Cross-offboarding lock-order regression',
       follow_up_proposal_origin = 'SYSTEM',
       follow_up_proposed_by = $5,
       updated_at = $4
     WHERE organization_id = $1 AND id = $2`,
    [input.organizationId, input.jobCardId, input.proposedAssignee, input.proposedAt, input.proposedBy],
  );
}

function isJobCardLockQuery(query: QueryContext) {
  return query.text.includes('FROM job_cards')
    && query.text.includes('FOR UPDATE')
    && query.text.includes('ORDER BY id');
}

// The unlocked discovery now unions both responsibilities. Check the actual
// IDs sent to the ordered lock, not just the text of its filter.
function isUnifiedJobCardLockQuery(query: QueryContext, jobA: string, jobB: string) {
  const ids = query.values[1];
  return query.text.includes('id=ANY($2::uuid[])') && Array.isArray(ids)
    && ids.length === 2 && ids.includes(jobA) && ids.includes(jobB);
}

function isFollowUpLockQuery(query: QueryContext, targetUserId: string) {
  return query.text.includes('id AS job_card_id')
    && query.text.includes('follow_up_proposed_assignee = $2')
    && query.text.includes('FOR UPDATE')
    && query.values[1] === targetUserId;
}

function resultRowIds(result: unknown) {
  if (!result || typeof result !== 'object' || !('rows' in result)) return [];
  const rows = (result as { rows?: Array<{ id?: string }> }).rows ?? [];
  return rows.flatMap((row) => row.id ? [row.id] : []);
}

async function insertCalendar(pool: Pool, organizationId: string, assignedUserId: string, createdBy: string, startsAt: string, endsAt: string) {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO calendar_events (id, organization_id, assigned_user_id, title, starts_at, ends_at, timezone, created_by, updated_by)
     VALUES ($1, $2, $3, 'Manual', $4, $5, 'Europe/Istanbul', $6, $6)`,
    [id, organizationId, assignedUserId, startsAt, endsAt, createdBy],
  );
  return id;
}

async function withFixture(run: (ctx: { pool: Pool; createPool: () => Pool; organizationId: string; admin: any; target: any; replacement: any; customerId: string }) => Promise<void>) {
  if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `off_sched_${randomUUID().replaceAll('-', '')}`;
  let pool: Pool | null = null;
  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
    const createPool = () => new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
    const organizationId = (await pool.query<{ id: string }>(`INSERT INTO organizations (name, timezone) VALUES ('Test Org','Europe/Istanbul') RETURNING id`)).rows[0]!.id;
    const admin = await insertUser(pool, organizationId, 'ADMIN', 'Admin');
    const target = await insertUser(pool, organizationId, 'STAFF', 'Target');
    const replacement = await insertUser(pool, organizationId, 'STAFF', 'Replacement');
    const customerId = (await pool.query<{ id: string }>(`INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id) VALUES ($1, 'Clinic', 'clinic', 'active', $2) RETURNING id`, [organizationId, target.id])).rows[0]!.id;
    await run({ pool, createPool, organizationId, admin, target, replacement, customerId });
  } finally {
    if (pool) await pool.end().catch(() => {});
    await adminPool.query(`DROP SCHEMA ${schema} CASCADE`).catch(() => {});
    await adminPool.end().catch(() => {});
  }
}

describe.skipIf(!databaseUrl)('offboarding schedule conflict', () => {
  it('rejects replacement with existing interval JobCard', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      // Replacement has 10:00-11:00
      await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      // Target has overlapping 10:30-11:30 to be transferred
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const decisionInput = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      await expect(service.execute(adminUser, target.id, decisionInput)).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
      // Verify no partial mutation
      const after = await pool.query<{ assigned_to: string }>(`SELECT assigned_to FROM job_cards WHERE id = $1`, [jobToTransfer]);
      expect(after.rows[0]!.assigned_to).toBe(target.id);
      const targetRow = await pool.query<{ is_active: boolean }>(`SELECT is_active FROM users WHERE id = $1`, [target.id]);
      expect(targetRow.rows[0]!.is_active).toBe(true);
    });
  });

  it('rejects replacement with existing manual calendar event', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      await insertCalendar(pool, organizationId, replacement.id, admin.id, '2026-09-10T10:00:00Z', '2026-09-10T11:00:00Z');
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      // SCH-001: manual events occupy only while the calendar module is on.
      const service = new PostgresStaffOffboardingService(
        pool, undefined, undefined, { enabled: false }, { enabled: true },
      );
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const input = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      await expect(service.execute(adminUser, target.id, input)).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
    });
  });

  it('manual calendar transfer uses shared SCH-001 occupancy while preserving manual-to-manual checks when Calendar UI is off', async () => {
    await withFixture(async ({ pool, createPool, organizationId, admin, target, replacement, customerId }) => {
      const testNow = new Date('2026-09-10T09:00:00.000Z');
      const observedPool = createPool();
      let observedOccupancy: QueryContext | null = null;
      try {
        observePoolQueries(observedPool, {
          before: (query) => {
            if (!observedOccupancy
              && query.text.includes("SELECT 'MANUAL'::text AS source")
              && query.text.includes('FROM calendar_events e')
              && query.text.includes('FROM job_cards j')) {
              observedOccupancy = query;
            }
          },
        });

        // SCH-001: non-on-site GENERAL_TASK does not occupy Staff even if dates are set.
        await insertJob(pool, {
          organizationId,
          assignedTo: replacement.id,
          createdBy: admin.id,
          type: 'GENERAL_TASK',
          scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
          scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
        });
        const event1 = await insertCalendar(
          pool,
          organizationId,
          target.id,
          admin.id,
          '2026-09-10T10:00:00.000Z',
          '2026-09-10T11:00:00.000Z',
        );

        const service = new PostgresStaffOffboardingService(
          observedPool,
          undefined,
          () => testNow,
          { enabled: false },
          { enabled: false },
        );
        const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
        const plan1 = await service.preview(adminUser, target.id);
        const res1 = await service.execute(adminUser, target.id, {
          clientActionId: randomUUID(),
          planHash: plan1.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: [],
          calendarDecisions: [{ calendarEventId: event1, replacementUserId: replacement.id }],
          followUpDecisions: [],
          customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
          reminderDecisions: [],
        });
        expect(res1.status).toBe('OFFBOARDED');
        expect(observedOccupancy).not.toBeNull();
        expect(observedOccupancy!.values[5]).toBe(1);
        expect(observedOccupancy!.values[6]).toBe(event1);
        expect(observedOccupancy!.values[7]).toBe(true);

        // Explicit manual-event transfer still rejects manual-to-manual overlap
        // against replacement's newly transferred event even with Calendar UI off.
        const target2 = await insertUser(pool, organizationId, 'STAFF', 'Target 2');
        const event2 = await insertCalendar(
          pool,
          organizationId,
          target2.id,
          admin.id,
          '2026-09-10T10:30:00.000Z',
          '2026-09-10T11:30:00.000Z',
        );
        const plan2 = await service.preview(adminUser, target2.id);
        await expect(service.execute(adminUser, target2.id, {
          clientActionId: randomUUID(),
          planHash: plan2.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: [],
          calendarDecisions: [{ calendarEventId: event2, replacementUserId: replacement.id }],
          followUpDecisions: [],
          customerDecisions: [],
          reminderDecisions: [],
        })).rejects.toMatchObject({
          code: 'CALENDAR_CONFLICT',
          statusCode: 409,
          message: 'Seçilen replacement Staff için çakışan bir takvim sorumluluğu bulunuyor.',
        });

        const after = await pool.query<{ assigned_user_id: string }>(
          `SELECT assigned_user_id FROM calendar_events WHERE id = $1`,
          [event2],
        );
        expect(after.rows[0]!.assigned_user_id).toBe(target2.id);
        const target2Row = await pool.query<{ is_active: boolean }>(
          `SELECT is_active FROM users WHERE id = $1`,
          [target2.id],
        );
        expect(target2Row.rows[0]!.is_active).toBe(true);
      } finally {
        await observedPool.end();
      }
    });
  });

  it('allows back-to-back transfer', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T11:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T12:00:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const input = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      const res = await service.execute(adminUser, target.id, input);
      expect(res.status).toBe('OFFBOARDED');
    });
  });

  it('allows non-conflicting transfer', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const input = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      const res = await service.execute(adminUser, target.id, input);
      expect(res.status).toBe('OFFBOARDED');
    });
  });

  it('JOB-007: replacement job submitted early no longer blocks the rest of its planned interval', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      const submitted = await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        status: 'WAITING_APPROVAL',
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      await pool.query(
        `UPDATE job_cards SET started_at = $2, staff_completed_at = $3 WHERE id = $1`,
        [submitted, '2026-09-10T10:00:00.000Z', '2026-09-10T10:20:00.000Z'],
      );
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const res = await service.execute(adminUser, target.id, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      });
      expect(res.status).toBe('OFFBOARDED');
    });
  });

  it('JOB-007: replacement job submitted early still blocks the part that happened', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      const submitted = await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        status: 'WAITING_APPROVAL',
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      await pool.query(
        `UPDATE job_cards SET started_at = $2, staff_completed_at = $3 WHERE id = $1`,
        [submitted, '2026-09-10T10:00:00.000Z', '2026-09-10T10:40:00.000Z'],
      );
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      await expect(service.execute(adminUser, target.id, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      })).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
    });
  });

  it('JOB-007: transfers a WAITING_APPROVAL job when only the realised interval is occupied', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      // The replacement is booked 10:30-11:30.
      await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      // The job being transferred is itself WAITING_APPROVAL: planned
      // 10:00-11:00, submitted at 10:05, so it occupies only [10:00, 10:05).
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        status: 'WAITING_APPROVAL',
        customerId,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      await pool.query(
        `UPDATE job_cards SET started_at = $2, staff_completed_at = $3, staff_completed_by = $4 WHERE id = $1`,
        [jobToTransfer, '2026-09-10T10:00:00.000Z', '2026-09-10T10:05:00.000Z', target.id],
      );
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const res = await service.execute(adminUser, target.id, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      });
      expect(res.status).toBe('OFFBOARDED');
      const moved = await pool.query<{
        assigned_to: string; status: string; scheduled_at: Date; scheduled_ends_at: Date;
        staff_completed_at: Date;
      }>(
        `SELECT assigned_to, status, scheduled_at, scheduled_ends_at, staff_completed_at
           FROM job_cards WHERE id = $1`,
        [jobToTransfer],
      );
      expect(moved.rows[0]!.assigned_to).toBe(replacement.id);
      // Only ownership moves; the approval state, the submission instant and
      // the planned interval are historical facts and stay unchanged.
      expect(moved.rows[0]!.status).toBe('WAITING_APPROVAL');
      expect(moved.rows[0]!.staff_completed_at.toISOString()).toBe('2026-09-10T10:05:00.000Z');
      expect(moved.rows[0]!.scheduled_at.toISOString()).toBe('2026-09-10T10:00:00.000Z');
      expect(moved.rows[0]!.scheduled_ends_at.toISOString()).toBe('2026-09-10T11:00:00.000Z');
    });
  });

  it('JOB-007: rejects a WAITING_APPROVAL transfer when the realised interval still overlaps', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      // Planned 10:00-11:00, submitted only at 10:40: the visit really ran
      // until 10:40, so it still overlaps the replacement's 10:30 work.
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        status: 'WAITING_APPROVAL',
        customerId,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      await pool.query(
        `UPDATE job_cards SET started_at = $2, staff_completed_at = $3, staff_completed_by = $4 WHERE id = $1`,
        [jobToTransfer, '2026-09-10T10:00:00.000Z', '2026-09-10T10:40:00.000Z', target.id],
      );
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      await expect(service.execute(adminUser, target.id, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      })).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
      const after = await pool.query<{ assigned_to: string; status: string }>(
        `SELECT assigned_to, status FROM job_cards WHERE id = $1`,
        [jobToTransfer],
      );
      expect(after.rows[0]).toMatchObject({ assigned_to: target.id, status: 'WAITING_APPROVAL' });
      const targetRow = await pool.query<{ is_active: boolean }>(
        `SELECT is_active FROM users WHERE id = $1`, [target.id],
      );
      expect(targetRow.rows[0]!.is_active).toBe(true);
    });
  });

  it('rejects multi-job batch internal overlap', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      const j1 = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      const j2 = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:30:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const input = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [
          { jobCardId: j1, replacementUserId: replacement.id },
          { jobCardId: j2, replacementUserId: replacement.id },
        ],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      await expect(service.execute(adminUser, target.id, input)).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
      // Ensure no partial
      const rows = await pool.query<{ assigned_to: string }>(`SELECT id, assigned_to FROM job_cards WHERE id IN ($1,$2) ORDER BY id`, [j1, j2]);
      for (const r of rows.rows) expect(r.assigned_to).toBe(target.id);
    });
  });

  it('precommitted blocker rejects offboarding transfer without mutation', async () => {
    await withFixture(async ({ pool, organizationId, admin, target, replacement, customerId }) => {
      const jobToTransfer = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:00:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      const service = new PostgresStaffOffboardingService(pool);
      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const plan = await service.preview(adminUser, target.id);
      const input = {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: [{ jobCardId: jobToTransfer, replacementUserId: replacement.id }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [{ customerId, action: 'REASSIGN' as const, replacementUserId: replacement.id }],
        reminderDecisions: [],
      };
      // The blocker is committed before offboarding starts; this is conflict regression coverage, not a race proof.
      await insertJob(pool, {
        organizationId,
        assignedTo: replacement.id,
        createdBy: admin.id,
        scheduledAt: new Date('2026-09-10T10:30:00.000Z'),
        scheduledEndsAt: new Date('2026-09-10T11:00:00.000Z'),
      });
      await expect(service.execute(adminUser, target.id, input)).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
      const after = await pool.query<{ count: string }>(`SELECT COUNT(*) FROM job_cards WHERE assigned_to = $1 AND status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED') AND scheduled_at IS NOT NULL`, [replacement.id]);
      expect(Number(after.rows[0]!.count)).toBe(1);
    });
  });

  it('forces a real Calendar writer and offboarding writer lock-order race', async () => {
    await withFixture(async ({
      pool, createPool, organizationId, admin, target, replacement, customerId,
    }) => {
      const raceNow = new Date('2026-09-10T09:00:00.000Z');
      const calendarPool = createPool();
      const offboardingPool = createPool();
      const calendarUserLockAcquired = deferred<number>();
      const releaseCalendarUserLock = deferred<void>();
      const offboardingReplacementLockAttempted = deferred<number>();
      let calendarUserLockObserved = false;
      let offboardingReplacementLockObserved = false;
      let calendarPromise: Promise<unknown> | undefined;
      let offboardingPromise: Promise<unknown> | undefined;

      try {
        const adminActor: CalendarActor = {
          id: admin.id,
          organizationId,
          role: 'ADMIN',
        };
        const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
        const eventId = await insertCalendar(
          pool,
          organizationId,
          target.id,
          admin.id,
          '2026-09-10T10:00:00.000Z',
          '2026-09-10T11:00:00.000Z',
        );
        const calendarService = new CalendarService(
          true,
          new PostgresCalendarRepository(calendarPool, 30, false),
          () => raceNow,
        );
        const offboardingService = new PostgresStaffOffboardingService(
          offboardingPool,
          undefined,
          () => raceNow,
        );
        const plan = await offboardingService.preview(adminUser, target.id);
        const input = {
          clientActionId: randomUUID(),
          planHash: plan.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: [],
          calendarDecisions: plan.calendar.map((item) => ({
            calendarEventId: item.id,
            replacementUserId: replacement.id,
          })),
          followUpDecisions: [],
          customerDecisions: plan.customers.map((item) => ({
            customerId: item.id,
            action: 'UNASSIGN' as const,
          })),
          reminderDecisions: [],
        };
        expect(input.calendarDecisions).toEqual([
          { calendarEventId: eventId, replacementUserId: replacement.id },
        ]);
        expect(input.customerDecisions).toEqual([{ customerId, action: 'UNASSIGN' }]);

        observePoolQueries(calendarPool, {
          after: async (query) => {
            if (!calendarUserLockObserved
              && query.text.includes('SELECT id, organization_id, role, is_active')
              && query.text.includes('FROM users')
              && query.text.includes('FOR UPDATE')
              && query.values[1] === replacement.id) {
              calendarUserLockObserved = true;
              calendarUserLockAcquired.resolve(query.processId);
              await releaseCalendarUserLock.promise;
            }
          },
        });
        observePoolQueries(offboardingPool, {
          before: (query) => {
            if (!offboardingReplacementLockObserved
              && query.text.includes('FROM users')
              && query.text.includes('id = ANY')
              && query.text.includes('FOR UPDATE')
              && queryIncludesUserId(query.values, replacement.id)) {
              offboardingReplacementLockObserved = true;
              offboardingReplacementLockAttempted.resolve(query.processId);
            }
          },
        });

        calendarPromise = calendarService.patch(adminActor, eventId, {
          clientActionId: randomUUID(),
          expectedVersion: 1,
          assignedUserId: replacement.id,
        });
        const calendarProcessId = await bounded(calendarUserLockAcquired.promise);
        expect(calendarUserLockObserved).toBe(true);

        offboardingPromise = offboardingService.execute(adminUser, target.id, input);
        const offboardingProcessId = await bounded(offboardingReplacementLockAttempted.promise);
        expect(offboardingReplacementLockObserved).toBe(true);
        expect(offboardingProcessId).not.toBe(calendarProcessId);

        const blockingState = await bounded(
          waitForBlockingPid(pool, offboardingProcessId, calendarProcessId),
        );
        expect(blockingState.wait_event_type).toBe('Lock');

        releaseCalendarUserLock.resolve(undefined);
        const outcomes = await bounded(Promise.allSettled([
          calendarPromise,
          offboardingPromise,
        ]));
        const rejectedCodes = outcomes
          .filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
          .map((outcome) => (outcome.reason as { code?: string }).code);
        expect(rejectedCodes).not.toContain('40P01');
        expect(outcomes.some((outcome) => outcome.status === 'fulfilled')).toBe(true);

        const finalState = await pool.query<{
          assigned_user_id: string;
          version: number;
          target_active: boolean;
        }>(
          `SELECT e.assigned_user_id, e.version, u.is_active AS target_active
             FROM calendar_events e
             JOIN users u ON u.organization_id = e.organization_id AND u.id = $2
            WHERE e.organization_id = $1 AND e.id = $3`,
          [organizationId, target.id, eventId],
        );
        expect(finalState.rows[0]).toMatchObject({
          assigned_user_id: replacement.id,
        });
        expect(finalState.rows[0]!.version).toBeGreaterThanOrEqual(1);
      } finally {
        releaseCalendarUserLock.resolve(undefined);
        const pending = [calendarPromise, offboardingPromise]
          .filter((promise): promise is Promise<unknown> => promise !== undefined);
        await Promise.allSettled(pending);
        await Promise.all([calendarPool.end(), offboardingPool.end()]);
      }
    });
  });

  it('proves a same-Customer JobCard writer serializes with offboarding', async () => {
    await withFixture(async ({
      pool, createPool, organizationId, admin, target, replacement, customerId,
    }) => {
      const raceNow = new Date('2026-09-10T09:00:00.000Z');
      const targetJob = await insertJob(pool, {
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
        customerId,
        type: 'GENERAL_TASK',
      });
      const jobPool = createPool();
      const offboardingPool = createPool();
      const jobUserLockAcquired = deferred<number>();
      const jobCustomerLockAcquired = deferred<void>();
      const releaseJobUserLock = deferred<void>();
      const offboardingReplacementLockAttempted = deferred<number>();
      let jobUserLockObserved = false;
      let offboardingReplacementLockObserved = false;
      let jobPromise: Promise<unknown> | undefined;
      let offboardingPromise: Promise<unknown> | undefined;

      try {
        const adminActor: JobCardActor = {
          id: admin.id,
          organizationId,
          role: 'ADMIN',
        };
        const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
        const jobService = new JobCardService(
          new PostgresJobCardRepository(jobPool),
          () => raceNow,
          undefined,
          undefined,
          undefined,
          { enabled: true, reminderLeadMinutes: 30 },
        );
        const offboardingService = new PostgresStaffOffboardingService(
          offboardingPool,
          undefined,
          () => raceNow,
        );
        const plan = await offboardingService.preview(adminUser, target.id);
        const input = {
          clientActionId: randomUUID(),
          planHash: plan.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: plan.jobs.map((item) => ({
            jobCardId: item.id,
            replacementUserId: replacement.id,
          })),
          calendarDecisions: [],
          followUpDecisions: [],
          customerDecisions: plan.customers.map((item) => ({
            customerId: item.id,
            action: 'REASSIGN' as const,
            replacementUserId: replacement.id,
          })),
          reminderDecisions: [],
        };

        observePoolQueries(jobPool, {
          after: async (query) => {
            if (!jobUserLockObserved
              && query.text.includes('SELECT id, organization_id, role, is_active')
              && query.text.includes('FROM users')
              && isUserRowLockQuery(query.text)
              && query.values[1] === replacement.id) {
              jobUserLockObserved = true;
              jobUserLockAcquired.resolve(query.processId);
              await releaseJobUserLock.promise;
            }
          },
        });
        observePoolQueries(jobPool, {
          after: (query) => {
            if (query.text.includes('FROM customers')
              && query.text.includes('FOR UPDATE')
              && query.values[1] === customerId) {
              jobCustomerLockAcquired.resolve(undefined);
            }
          },
        });
        observePoolQueries(offboardingPool, {
          before: (query) => {
            if (!offboardingReplacementLockObserved
              && query.text.includes('FROM users')
              && query.text.includes('id = ANY')
              && query.text.includes('FOR UPDATE')
              && queryIncludesUserId(query.values, replacement.id)) {
              offboardingReplacementLockObserved = true;
              offboardingReplacementLockAttempted.resolve(query.processId);
            }
          },
        });

        jobPromise = jobService.create(adminActor, {
          clientActionId: randomUUID(),
          type: 'GENERAL_TASK',
          title: 'Customer writer lock race',
          description: null,
          customerId,
          contactId: null,
          assignedTo: replacement.id,
          priority: 'normal',
          dueDate: null,
          scheduledAt: null,
        } as never);
        const jobProcessId = await bounded(jobUserLockAcquired.promise);
        expect(jobUserLockObserved).toBe(true);

        offboardingPromise = offboardingService.execute(adminUser, target.id, input);
        const offboardingProcessId = await bounded(offboardingReplacementLockAttempted.promise);
        expect(offboardingReplacementLockObserved).toBe(true);
        expect(offboardingProcessId).not.toBe(jobProcessId);
        const blockingState = await bounded(
          waitForBlockingPid(pool, offboardingProcessId, jobProcessId),
        );
        expect(blockingState.wait_event_type).toBe('Lock');

        releaseJobUserLock.resolve(undefined);
        await bounded(jobCustomerLockAcquired.promise);
        const outcomes = await bounded(Promise.allSettled([
          jobPromise,
          offboardingPromise,
        ]));
        expect(outcomes.every((outcome) => outcome.status === 'fulfilled')).toBe(true);
        const rejectedCodes = outcomes
          .filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
          .map((outcome) => (outcome.reason as { code?: string }).code);
        expect(rejectedCodes).not.toContain('40P01');

        const finalState = await pool.query<{
          target_active: boolean;
          target_job_assignee: string;
          created_job_assignee: string;
          customer_assignee: string;
        }>(
          `SELECT
             (SELECT is_active FROM users WHERE organization_id = $1 AND id = $2) AS target_active,
             (SELECT assigned_to FROM job_cards WHERE organization_id = $1 AND id = $3) AS target_job_assignee,
             (SELECT assigned_to FROM job_cards WHERE organization_id = $1 AND title = 'Customer writer lock race') AS created_job_assignee,
             (SELECT assigned_staff_user_id FROM customers WHERE organization_id = $1 AND id = $4) AS customer_assignee`,
          [organizationId, target.id, targetJob, customerId],
        );
        expect(finalState.rows[0]).toEqual({
          target_active: false,
          target_job_assignee: replacement.id,
          created_job_assignee: replacement.id,
          customer_assignee: replacement.id,
        });
      } finally {
        releaseJobUserLock.resolve(undefined);
        const pending = [jobPromise, offboardingPromise]
          .filter((promise): promise is Promise<unknown> => promise !== undefined);
        await Promise.allSettled(pending);
        await Promise.all([jobPool.end(), offboardingPool.end()]);
      }
    });
  });

  it('proves AUTO approval and offboarding serialize on the replacement Staff lock', async () => {
    await withFixture(async ({
      pool, createPool, organizationId, admin, target, replacement, customerId,
    }) => {
      const raceNow = new Date('2026-09-10T09:00:00.000Z');
      const sourceCustomerId = (await pool.query<{ id: string }>(
        `INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id)
         VALUES ($1, 'AUTO source clinic', 'clinic', 'active', $2) RETURNING id`,
        [organizationId, replacement.id],
      )).rows[0]!.id;
      const approvalPool = createPool();
      const offboardingPool = createPool();
      const approvalLockAcquired = deferred<number>();
      const releaseApprovalLock = deferred<void>();
      const offboardingLockAttempted = deferred<number>();
      let approvalLockObserved = false;
      let offboardingLockObserved = false;
      let approvalPromise: Promise<unknown> | undefined;
      let offboardingPromise: Promise<unknown> | undefined;
      let offboardingOutcomePromise: Promise<SettledOutcome<unknown>> | undefined;
      let offboardingSettled = false;

      try {
        const replacementActor: JobCardActor = {
          id: replacement.id,
          organizationId,
          role: 'STAFF',
        };
        const managerActor: JobCardActor = {
          id: admin.id,
          organizationId,
          role: 'ADMIN',
        };
        const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
        const approvalService = new JobCardService(
          new PostgresJobCardRepository(approvalPool),
          () => raceNow,
          undefined,
          undefined,
          undefined,
          { enabled: true, reminderLeadMinutes: 30 },
        );

        const source = await approvalService.create(replacementActor, {
          clientActionId: randomUUID(),
          type: 'SALES_MEETING',
          title: 'AUTO approval source',
          description: null,
          customerId: sourceCustomerId,
          contactId: null,
          assignedTo: replacement.id,
          priority: 'normal',
          dueDate: null,
          scheduledAt: '2026-09-09T08:00:00.000Z',
          scheduledEndsAt: canonicalScheduledEnd('SALES_MEETING', '2026-09-09T08:00:00.000Z'),
          engagementKind: 'CUSTOMER_VISIT',
        } as never);
        const started = await approvalService.start(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: source.version,
        });
        const meeting = await approvalService.patchMeetingDetails(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: started.version,
          meetingAt: '2026-09-09T08:30:00.000Z',
          outcome: 'FOLLOW_UP_REQUIRED',
          unsuccessfulReason: 'REQUESTED_LATER',
          meetingSummary: 'AUTO approval race fixture.',
        });
        const submitted = await approvalService.submitForApproval(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: meeting.jobCardVersion,
          note: 'AUTO proposal for concurrency proof.',
        });
        const proposal = submitted.followUpProposal;
        if (!proposal) throw new Error('Expected an AUTO follow-up proposal.');
        expect(proposal.scheduledAt).toBe(suggestedFollowUpInstant({
          evaluatedAt: await readReservedAt(pool, source.id, 'SUBMIT_FOR_APPROVAL'),
          sourceScheduledAt: new Date('2026-09-09T08:00:00.000Z'),
          timezone: 'Europe/Istanbul', durationMs: 60 * 60_000,
        }).toISOString());

        const jobToTransfer = await insertJob(pool, {
          organizationId,
          assignedTo: target.id,
          createdBy: admin.id,
          customerId,
          type: 'SALES_MEETING',
          engagementKind: 'CUSTOMER_VISIT',
          scheduledAt: new Date(proposal.scheduledAt),
          scheduledEndsAt: new Date(canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt)),
        });
        const offboardingService = new PostgresStaffOffboardingService(
          offboardingPool,
          undefined,
          () => raceNow,
        );
        const plan = await offboardingService.preview(adminUser, target.id);
        expect(plan.jobs.map((item) => item.id)).toContain(jobToTransfer);
        const offboardingInput = {
          clientActionId: randomUUID(),
          planHash: plan.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: plan.jobs.map((item) => ({
            jobCardId: item.id,
            replacementUserId: replacement.id,
          })),
          calendarDecisions: [],
          followUpDecisions: [],
          customerDecisions: plan.customers.map((item) => ({
            customerId: item.id,
            action: 'REASSIGN' as const,
            replacementUserId: replacement.id,
          })),
          reminderDecisions: [],
        };

        observePoolQueries(approvalPool, {
          after: async (query) => {
            if (!approvalLockObserved
              && query.text.includes('FROM users')
              && isUserRowLockQuery(query.text)
              && queryIncludesUserId(query.values, replacement.id)) {
              approvalLockObserved = true;
              approvalLockAcquired.resolve(query.processId);
              await releaseApprovalLock.promise;
            }
          },
        });
        observePoolQueries(offboardingPool, {
          before: (query) => {
            if (!offboardingLockObserved
              && query.text.includes('FROM users')
              && query.text.includes('id = ANY')
              && query.text.includes('FOR UPDATE')
              && queryIncludesUserId(query.values, replacement.id)) {
              offboardingLockObserved = true;
              offboardingLockAttempted.resolve(query.processId);
            }
          },
        });

        approvalPromise = approvalService.approve(managerActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: submitted.version,
        });
        const approvalProcessId = await approvalLockAcquired.promise;
        expect(approvalLockObserved).toBe(true);

        offboardingPromise = offboardingService.execute(adminUser, target.id, offboardingInput)
          .finally(() => { offboardingSettled = true; });
        offboardingOutcomePromise = offboardingPromise.then(
          (value) => ({ kind: 'fulfilled' as const, value }),
          (reason) => ({ kind: 'rejected' as const, reason }),
        );
        const offboardingProcessId = await offboardingLockAttempted.promise;
        expect(offboardingLockObserved).toBe(true);
        expect(offboardingProcessId).not.toBe(approvalProcessId);
        expect(offboardingSettled).toBe(false);

        const blockingState = await waitForBlockingPid(pool, offboardingProcessId, approvalProcessId);
        expect(blockingState.wait_event_type).toBe('Lock');

        releaseApprovalLock.resolve(undefined);
        const approved = await approvalPromise as { followUpJobCardId?: string };
        expect(approved.followUpJobCardId).toEqual(expect.any(String));

        const committedChild = await pool.query<{
          id: string;
          status: string;
          assigned_to: string;
          scheduled_at: Date;
          scheduled_ends_at: Date;
        }>(
          `SELECT id, status, assigned_to, scheduled_at, scheduled_ends_at
             FROM job_cards
            WHERE organization_id = $1 AND source_job_card_id = $2`,
          [organizationId, source.id],
        );
        expect(committedChild.rows).toHaveLength(1);
        expect(committedChild.rows[0]).toMatchObject({
          id: approved.followUpJobCardId,
          status: 'ACCEPTED',
          assigned_to: replacement.id,
        });
        expect(committedChild.rows[0]!.scheduled_at.toISOString()).toBe(proposal.scheduledAt);
        expect(committedChild.rows[0]!.scheduled_ends_at.toISOString()).toBe(
          canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt),
        );

        const offboardingOutcome = await offboardingOutcomePromise!;

        const childRows = await pool.query<{
          id: string;
          source_job_card_id: string;
          assigned_to: string;
          scheduled_at: Date;
          scheduled_ends_at: Date;
        }>(
          `SELECT id, source_job_card_id, assigned_to, scheduled_at, scheduled_ends_at
             FROM job_cards
            WHERE organization_id = $1 AND source_job_card_id = $2`,
          [organizationId, source.id],
        );
        expect(childRows.rows).toHaveLength(1);
        expect(childRows.rows[0]!.id).toBe(approved.followUpJobCardId);
        expect(childRows.rows[0]!.source_job_card_id).toBe(source.id);
        expect(childRows.rows[0]!.assigned_to).toBe(replacement.id);
        expect(childRows.rows[0]!.scheduled_at.toISOString()).toBe(proposal.scheduledAt);
        expect(childRows.rows[0]!.scheduled_ends_at.toISOString()).toBe(
          canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt),
        );

        const rollbackState = await pool.query<{
          target_active: boolean;
          transferred_assignee: string;
          customer_assignee: string;
          offboarded_audits: string;
          transferred_calendar_events: string;
        }>(
          `SELECT
             (SELECT is_active FROM users WHERE organization_id = $1 AND id = $2) AS target_active,
             (SELECT assigned_to FROM job_cards WHERE organization_id = $1 AND id = $3) AS transferred_assignee,
             (SELECT assigned_staff_user_id FROM customers WHERE organization_id = $1 AND id = $4) AS customer_assignee,
             (SELECT COUNT(*)::text FROM audit_events
               WHERE organization_id = $1 AND subject_id = $2 AND event_type = 'USER_OFFBOARDED') AS offboarded_audits,
             (SELECT COUNT(*)::text FROM calendar_events
               WHERE organization_id = $1 AND assigned_user_id = $5
                 AND starts_at < $7 AND $6 < ends_at) AS transferred_calendar_events`,
          [organizationId, target.id, jobToTransfer, customerId, replacement.id,
            proposal.scheduledAt, canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt)],
        );
        const overlapRows = await pool.query(
          `WITH intervals AS (
             SELECT 'JOB'::text AS source, j.id::text AS id, j.scheduled_at AS starts_at,
                    j.scheduled_ends_at AS ends_at
               FROM job_cards j
              WHERE j.organization_id = $1 AND j.assigned_to = $2
                AND j.status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED')
                AND j.scheduled_at IS NOT NULL AND j.scheduled_ends_at IS NOT NULL
             UNION ALL
             SELECT 'MANUAL'::text, e.id::text, e.starts_at, e.ends_at
               FROM calendar_events e
              WHERE e.organization_id = $1 AND e.assigned_user_id = $2 AND e.status = 'ACTIVE'
           ), numbered AS (
             SELECT ROW_NUMBER() OVER (ORDER BY source, id) AS row_no, * FROM intervals
           )
           SELECT a.source AS source_a, a.id AS id_a, b.source AS source_b, b.id AS id_b
             FROM numbered a
             JOIN numbered b ON a.row_no < b.row_no
                              AND a.starts_at < b.ends_at
                              AND b.starts_at < a.ends_at`,
          [organizationId, replacement.id],
        );

        if (offboardingOutcome.kind === 'fulfilled') {
          throw new Error(
            `REAL_RACE_EXPOSED_SOURCE_DEFECT: offboarding committed after approval child; `
            + `overlapping interval pairs=${overlapRows.rows.length}`,
          );
        }
        expect(offboardingOutcome.reason).toMatchObject({
          code: 'CALENDAR_CONFLICT',
          statusCode: 409,
        });
        expect(rollbackState.rows[0]).toMatchObject({
          target_active: true,
          transferred_assignee: target.id,
          customer_assignee: target.id,
          offboarded_audits: '0',
          transferred_calendar_events: '0',
        });
        expect(overlapRows.rows).toHaveLength(0);
      } finally {
        releaseApprovalLock.resolve(undefined);
        const pending = [approvalPromise, offboardingPromise]
          .filter((promise): promise is Promise<unknown> => promise !== undefined);
        await Promise.allSettled(pending);
        await Promise.all([approvalPool.end(), offboardingPool.end()]);
      }
    });
  });

  it('reselects AUTO approval after offboarding wins the replacement Staff lock', async () => {
    await withFixture(async ({
      pool, createPool, organizationId, admin, target, replacement, customerId,
    }) => {
      const raceNow = new Date('2026-09-10T09:00:00.000Z');
      const sourceCustomerId = (await pool.query<{ id: string }>(
        `INSERT INTO customers (organization_id, name, customer_type, status, assigned_staff_user_id)
         VALUES ($1, 'Reverse AUTO source clinic', 'clinic', 'active', $2) RETURNING id`,
        [organizationId, replacement.id],
      )).rows[0]!.id;
      const approvalPool = createPool();
      const offboardingPool = createPool();
      const offboardingLockAcquired = deferred<number>();
      const releaseOffboardingLock = deferred<void>();
      const approvalLockAttempted = deferred<number>();
      const approvalSawCommittedBlocker = deferred<number>();
      let approvalLockObserved = false;
      let offboardingLockObserved = false;
      let approvalPromise: Promise<unknown> | undefined;
      let offboardingPromise: Promise<unknown> | undefined;
      let approvalOutcomePromise: Promise<SettledOutcome<unknown>> | undefined;
      let offboardingOutcomePromise: Promise<SettledOutcome<unknown>> | undefined;
      let offboardingSettled = false;

      try {
        const replacementActor: JobCardActor = {
          id: replacement.id,
          organizationId,
          role: 'STAFF',
        };
        const managerActor: JobCardActor = {
          id: admin.id,
          organizationId,
          role: 'ADMIN',
        };
        const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
        const approvalService = new JobCardService(
          new PostgresJobCardRepository(approvalPool),
          () => raceNow,
          undefined,
          undefined,
          undefined,
          { enabled: true, reminderLeadMinutes: 30 },
        );

        const source = await approvalService.create(replacementActor, {
          clientActionId: randomUUID(),
          type: 'SALES_MEETING',
          title: 'Reverse AUTO approval source',
          description: null,
          customerId: sourceCustomerId,
          contactId: null,
          assignedTo: replacement.id,
          priority: 'normal',
          dueDate: null,
          scheduledAt: '2026-09-09T08:00:00.000Z',
          scheduledEndsAt: canonicalScheduledEnd('SALES_MEETING', '2026-09-09T08:00:00.000Z'),
          engagementKind: 'CUSTOMER_VISIT',
        } as never);
        const started = await approvalService.start(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: source.version,
        });
        const meeting = await approvalService.patchMeetingDetails(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: started.version,
          meetingAt: '2026-09-09T08:30:00.000Z',
          outcome: 'FOLLOW_UP_REQUIRED',
          unsuccessfulReason: 'REQUESTED_LATER',
          meetingSummary: 'Reverse AUTO approval race fixture.',
        });
        const submitted = await approvalService.submitForApproval(replacementActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: meeting.jobCardVersion,
          note: 'Reverse AUTO proposal for concurrency proof.',
        });
        const proposal = submitted.followUpProposal;
        if (!proposal) throw new Error('Expected a reverse AUTO follow-up proposal.');
        expect(proposal.scheduledAt).toBe(suggestedFollowUpInstant({
          evaluatedAt: await readReservedAt(pool, source.id, 'SUBMIT_FOR_APPROVAL'),
          sourceScheduledAt: new Date('2026-09-09T08:00:00.000Z'),
          timezone: 'Europe/Istanbul', durationMs: 60 * 60_000,
        }).toISOString());

        const jobToTransfer = await insertJob(pool, {
          organizationId,
          assignedTo: target.id,
          createdBy: admin.id,
          customerId,
          type: 'SALES_MEETING',
          engagementKind: 'CUSTOMER_VISIT',
          scheduledAt: new Date(proposal.scheduledAt),
          scheduledEndsAt: new Date(canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt)),
        });
        const offboardingService = new PostgresStaffOffboardingService(
          offboardingPool,
          undefined,
          () => raceNow,
        );
        const plan = await offboardingService.preview(adminUser, target.id);
        const offboardingInput = {
          clientActionId: randomUUID(),
          planHash: plan.planHash,
          reasonCode: 'OTHER_ADMINISTRATIVE' as const,
          jobDecisions: plan.jobs.map((item) => ({
            jobCardId: item.id,
            replacementUserId: replacement.id,
          })),
          calendarDecisions: [],
          followUpDecisions: [],
          customerDecisions: plan.customers.map((item) => ({
            customerId: item.id,
            action: 'REASSIGN' as const,
            replacementUserId: replacement.id,
          })),
          reminderDecisions: [],
        };

        observePoolQueries(offboardingPool, {
          after: async (query) => {
            if (!offboardingLockObserved
              && query.text.includes('FROM users')
              && query.text.includes('id = ANY')
              && query.text.includes('FOR UPDATE')
              && queryIncludesUserId(query.values, replacement.id)) {
              offboardingLockObserved = true;
              offboardingLockAcquired.resolve(query.processId);
              await releaseOffboardingLock.promise;
            }
          },
        });
        observePoolQueries(approvalPool, {
          before: (query) => {
            if (!approvalLockObserved
              && query.text.includes('FROM users')
              && isUserRowLockQuery(query.text)
              && queryIncludesUserId(query.values, replacement.id)) {
              approvalLockObserved = true;
              approvalLockAttempted.resolve(query.processId);
            }
          },
          after: (query, result) => {
            // SCH-001: the shared occupancy reader (occupancy.ts) replaced the
            // slot-search query's own SQL text. Match the shared statement in
            // its interval-listing form only (its ORDER BY), not the conflict
            // check that uses the same statement text.
            if (!query.text.includes("SELECT 'MANUAL'::text AS source, e.id, e.title, e.starts_at, e.ends_at")
              || !query.text.includes('ORDER BY starts_at ASC, ends_at ASC')
              || !query.text.includes('FROM calendar_events e')
              || !query.text.includes('FROM job_cards j')
              || !queryIncludesUserId(query.values, replacement.id)) return;
            const rows = (result as {
              rows?: Array<{ starts_at?: Date; ends_at?: Date }>;
            } | undefined)?.rows ?? [];
            const sawCommittedBlocker = rows.some((row) =>
              row.starts_at?.toISOString() === proposal.scheduledAt
              && row.ends_at?.toISOString() === canonicalScheduledEnd('SALES_MEETING', proposal.scheduledAt));
            approvalSawCommittedBlocker.resolve(sawCommittedBlocker ? 1 : 0);
          },
        });

        offboardingPromise = offboardingService.execute(adminUser, target.id, offboardingInput)
          .finally(() => { offboardingSettled = true; });
        offboardingOutcomePromise = offboardingPromise.then(
          (value) => ({ kind: 'fulfilled' as const, value }),
          (reason) => ({ kind: 'rejected' as const, reason }),
        );
        const offboardingProcessId = await offboardingLockAcquired.promise;
        expect(offboardingLockObserved).toBe(true);
        expect(offboardingSettled).toBe(false);

        approvalPromise = approvalService.approve(managerActor, source.id, {
          clientActionId: randomUUID(),
          expectedVersion: submitted.version,
        });
        approvalOutcomePromise = approvalPromise.then(
          (value) => ({ kind: 'fulfilled' as const, value }),
          (reason) => ({ kind: 'rejected' as const, reason }),
        );
        const approvalProcessId = await approvalLockAttempted.promise;
        expect(approvalLockObserved).toBe(true);
        expect(approvalProcessId).not.toBe(offboardingProcessId);

        const blockingState = await waitForBlockingPid(pool, approvalProcessId, offboardingProcessId);
        expect(blockingState.wait_event_type).toBe('Lock');

        releaseOffboardingLock.resolve(undefined);
        const offboardingOutcome = await offboardingOutcomePromise!;
        expect(offboardingOutcome.kind).toBe('fulfilled');
        const transferred = await pool.query<{ assigned_to: string }>(
          `SELECT assigned_to FROM job_cards WHERE organization_id = $1 AND id = $2`,
          [organizationId, jobToTransfer],
        );
        expect(transferred.rows[0]!.assigned_to).toBe(replacement.id);

        const approvalOutcome = await approvalOutcomePromise!;
        expect(approvalOutcome.kind).toBe('fulfilled');
        if (approvalOutcome.kind !== 'fulfilled') throw approvalOutcome.reason;
        const approved = approvalOutcome.value as { followUpJobCardId?: string };
        expect(approved.followUpJobCardId).toEqual(expect.any(String));
        const blockerSeen = await approvalSawCommittedBlocker.promise;
        expect(blockerSeen).toBe(1);
        const children = await pool.query<{
          id: string;
          assigned_to: string;
          scheduled_at: Date;
          scheduled_ends_at: Date;
        }>(
          `SELECT id, assigned_to, scheduled_at, scheduled_ends_at
             FROM job_cards
            WHERE organization_id = $1 AND source_job_card_id = $2`,
          [organizationId, source.id],
        );
        expect(children.rows).toHaveLength(1);
        expect(children.rows[0]).toMatchObject({
          id: approved.followUpJobCardId,
          assigned_to: replacement.id,
        });
        expect(children.rows[0]!.scheduled_at.toISOString()).not.toBe(proposal.scheduledAt);
        expect(children.rows[0]!.scheduled_ends_at.getTime())
          .toBeGreaterThan(children.rows[0]!.scheduled_at.getTime());

        const overlapRows = await pool.query(
          `WITH intervals AS (
             SELECT 'JOB'::text AS source, j.id::text AS id, j.scheduled_at AS starts_at,
                    j.scheduled_ends_at AS ends_at
               FROM job_cards j
              WHERE j.organization_id = $1 AND j.assigned_to = $2
                AND j.status IN ('NEW','ACCEPTED','IN_PROGRESS','WAITING_APPROVAL','REVISION_REQUESTED')
                AND j.scheduled_at IS NOT NULL AND j.scheduled_ends_at IS NOT NULL
             UNION ALL
             SELECT 'MANUAL'::text, e.id::text, e.starts_at, e.ends_at
               FROM calendar_events e
              WHERE e.organization_id = $1 AND e.assigned_user_id = $2 AND e.status = 'ACTIVE'
           ), numbered AS (
             SELECT ROW_NUMBER() OVER (ORDER BY source, id) AS row_no, * FROM intervals
           )
           SELECT a.source AS source_a, a.id AS id_a, b.source AS source_b, b.id AS id_b
             FROM numbered a
             JOIN numbered b ON a.row_no < b.row_no
                              AND a.starts_at < b.ends_at
                              AND b.starts_at < a.ends_at`,
          [organizationId, replacement.id],
        );
        expect(overlapRows.rows).toHaveLength(0);
      } finally {
        releaseOffboardingLock.resolve(undefined);
        const pending = [approvalPromise, offboardingPromise]
          .filter((promise): promise is Promise<unknown> => promise !== undefined);
        await Promise.allSettled(pending);
        await Promise.all([approvalPool.end(), offboardingPool.end()]);
      }
    });
  });

  it.each([
    {
      scenario: 'low-first',
      jobAId: '00000000-0000-4000-8000-000000000001',
      jobBId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
    },
    {
      scenario: 'high-first',
      jobAId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
      jobBId: '00000000-0000-4000-8000-000000000002',
    },
  ])('serializes cross-linked JobCard sets in one globally ordered lock query ($scenario)', async ({
    jobAId, jobBId,
  }) => {
    await withFixture(async ({
      pool, createPool, organizationId, admin, target, replacement, customerId,
    }) => {
      const raceNow = new Date('2026-09-10T09:00:00.000Z');
      const targetB = await insertUser(pool, organizationId, 'STAFF', 'Cross-linked Target');
      const replacementB = await insertUser(pool, organizationId, 'STAFF', 'Cross-linked Replacement');
      const jobA = await insertJob(pool, {
        id: jobAId,
        organizationId,
        assignedTo: target.id,
        createdBy: admin.id,
      });
      const jobB = await insertJob(pool, {
        id: jobBId,
        organizationId,
        assignedTo: targetB.id,
        createdBy: admin.id,
      });
      await addFollowUpProposal(pool, {
        organizationId,
        jobCardId: jobA,
        proposedAssignee: targetB.id,
        proposedBy: admin.id,
        proposedAt: new Date('2026-09-15T09:00:00.000Z'),
      });
      await addFollowUpProposal(pool, {
        organizationId,
        jobCardId: jobB,
        proposedAssignee: target.id,
        proposedBy: admin.id,
        proposedAt: new Date('2026-09-15T09:00:00.000Z'),
      });

      const adminUser = { id: admin.id, organizationId, role: 'ADMIN' } as any;
      const serviceA = new PostgresStaffOffboardingService(pool, undefined, () => raceNow);
      const planA = await serviceA.preview(adminUser, target.id);
      const planB = await serviceA.preview(adminUser, targetB.id);
      const inputA = {
        clientActionId: randomUUID(),
        planHash: planA.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: planA.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: replacement.id })),
        calendarDecisions: planA.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: replacement.id })),
        followUpDecisions: planA.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: replacement.id })),
        customerDecisions: planA.customers.map((item) => ({
          customerId: item.id, action: 'REASSIGN' as const, replacementUserId: replacement.id,
        })),
        reminderDecisions: planA.reminders.map((item) => ({
          reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: replacement.id,
        })),
      };
      const inputB = {
        clientActionId: randomUUID(),
        planHash: planB.planHash,
        reasonCode: 'OTHER_ADMINISTRATIVE' as const,
        jobDecisions: planB.jobs.map((item) => ({ jobCardId: item.id, replacementUserId: replacementB.id })),
        calendarDecisions: planB.calendar.map((item) => ({ calendarEventId: item.id, replacementUserId: replacementB.id })),
        followUpDecisions: planB.followUps.map((item) => ({ jobCardId: item.jobCardId, replacementUserId: replacementB.id })),
        customerDecisions: planB.customers.map((item) => ({
          customerId: item.id, action: 'REASSIGN' as const, replacementUserId: replacementB.id,
        })),
        reminderDecisions: planB.reminders.map((item) => ({
          reminderId: item.id, action: 'TRANSFER' as const, replacementUserId: replacementB.id,
        })),
      };

      const poolA = createPool();
      const poolB = createPool();
      const releaseA = deferred<void>();
      const releaseB = deferred<void>();
      const firstLockA = deferred<{ processId: number; unified: boolean; ids: string[]; text: string }>();
      const firstLockBAttemptedSignal = deferred<{ processId: number; unified: boolean; text: string }>();
      const firstLockBAcquired = deferred<{ processId: number; unified: boolean; ids: string[]; text: string }>();
      const followUpAttemptA = deferred<void>();
      const followUpAttemptB = deferred<void>();
      let firstLockASeen = false;
      let firstLockBAttempted = false;
      let firstLockBReturned = false;
      let operationA: Promise<unknown> | undefined;
      let operationB: Promise<unknown> | undefined;

      try {
        observePoolQueries(poolA, {
          before: (query) => {
            if (isFollowUpLockQuery(query, target.id)) followUpAttemptA.resolve(undefined);
          },
          after: async (query, result) => {
            if (!firstLockASeen && isJobCardLockQuery(query)) {
              firstLockASeen = true;
              firstLockA.resolve({
                processId: query.processId,
                unified: isUnifiedJobCardLockQuery(query, jobA, jobB),
                ids: resultRowIds(result),
                text: query.text,
              });
              await releaseA.promise;
            }
          },
        });
        observePoolQueries(poolB, {
          before: (query) => {
            if (!firstLockBAttempted && isJobCardLockQuery(query)) {
              firstLockBAttempted = true;
              firstLockBAttemptedSignal.resolve({
                processId: query.processId,
                unified: isUnifiedJobCardLockQuery(query, jobA, jobB),
                text: query.text,
              });
            }
            if (isFollowUpLockQuery(query, targetB.id)) followUpAttemptB.resolve(undefined);
          },
          after: async (query, result) => {
            if (!firstLockBReturned && isJobCardLockQuery(query)) {
              firstLockBReturned = true;
              const observation = {
                processId: query.processId,
                unified: isUnifiedJobCardLockQuery(query, jobA, jobB),
                ids: resultRowIds(result),
                text: query.text,
              };
              firstLockBAcquired.resolve(observation);
              if (!observation.unified) await releaseB.promise;
            }
          },
        });

        const firstOperation = new PostgresStaffOffboardingService(poolA, undefined, () => raceNow);
        const secondOperation = new PostgresStaffOffboardingService(poolB, undefined, () => raceNow);
        operationA = firstOperation.execute(adminUser, target.id, inputA);
        const lockA = await bounded(firstLockA.promise);

        operationB = secondOperation.execute(adminUser, targetB.id, inputB);
        const lockBAttempt = await bounded(firstLockBAttemptedSignal.promise);
        expect(lockBAttempt.processId).not.toBe(lockA.processId);

        if (lockBAttempt.unified) {
          const blockingState = await bounded(
            waitForBlockingPid(pool, lockBAttempt.processId, lockA.processId),
          );
          expect(blockingState.blocking_pids.map(Number)).toContain(lockA.processId);
          releaseA.resolve(undefined);
        } else {
          const lockB = await bounded(firstLockBAcquired.promise);
          expect(lockB.processId).toBe(lockBAttempt.processId);
          releaseA.resolve(undefined);
          releaseB.resolve(undefined);
        }

        if (!lockA.unified) {
          await bounded(Promise.all([followUpAttemptA.promise, followUpAttemptB.promise]));
        }

        const outcomes = await bounded(Promise.allSettled([operationA, operationB]));
        const rejectedCodes = outcomes
          .filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
          .map((outcome) => (outcome.reason as { code?: string }).code);
        expect(rejectedCodes).not.toContain('40P01');
        expect(lockA.unified).toBe(true);
        expect(lockBAttempt.unified).toBe(true);
        const lockB = await bounded(firstLockBAcquired.promise);
        const expectedOrder = [jobA, jobB].sort((a, b) => a.localeCompare(b));
        expect(lockA.ids).toEqual(expectedOrder);
        if (lockB.ids.length > 0) expect(lockB.ids).toEqual(expectedOrder);
        expect(lockA.text).toContain('ORDER BY id');
        expect(lockBAttempt.text).toContain('ORDER BY id');
        expect(lockA.text).toContain('FOR UPDATE');
        expect(lockBAttempt.text).toContain('FOR UPDATE');

        const successful = outcomes.filter(
          (outcome): outcome is PromiseFulfilledResult<unknown> => outcome.status === 'fulfilled',
        );
        expect(successful).toHaveLength(1);
        const winnerTargetId = (successful[0]!.value as { targetUserId: string }).targetUserId;
        const userStates = await pool.query<{ id: string; is_active: boolean }>(
          `SELECT id, is_active FROM users WHERE organization_id = $1 AND id IN ($2, $3) ORDER BY id`,
          [organizationId, target.id, targetB.id],
        );
        expect(userStates.rows).toHaveLength(2);
        expect(userStates.rows.find((row) => row.id === winnerTargetId)?.is_active).toBe(false);
        expect(userStates.rows.find((row) => row.id !== winnerTargetId)?.is_active).toBe(true);

        const jobRows = await pool.query<{
          id: string;
          assigned_to: string;
          follow_up_proposed_assignee: string;
        }>(
          `SELECT id, assigned_to, follow_up_proposed_assignee
             FROM job_cards WHERE organization_id = $1 AND id IN ($2, $3) ORDER BY id`,
          [organizationId, jobA, jobB],
        );
        expect(jobRows.rows).toHaveLength(2);
        const expectedJobRows = winnerTargetId === target.id
          ? [
            { id: jobA, assigned_to: replacement.id, follow_up_proposed_assignee: targetB.id },
            { id: jobB, assigned_to: targetB.id, follow_up_proposed_assignee: replacement.id },
          ]
          : [
            { id: jobA, assigned_to: target.id, follow_up_proposed_assignee: replacementB.id },
            { id: jobB, assigned_to: replacementB.id, follow_up_proposed_assignee: target.id },
          ];
        expectedJobRows.sort((a, b) => a.id.localeCompare(b.id));
        expect(jobRows.rows).toEqual(expectedJobRows);
        if (winnerTargetId === target.id) {
          const customer = await pool.query<{ assigned_staff_user_id: string }>(
            `SELECT assigned_staff_user_id FROM customers WHERE organization_id = $1 AND id = $2`,
            [organizationId, customerId],
          );
          expect(customer.rows[0]!.assigned_staff_user_id).toBe(replacement.id);
        } else {
          const customer = await pool.query<{ assigned_staff_user_id: string }>(
            `SELECT assigned_staff_user_id FROM customers WHERE organization_id = $1 AND id = $2`,
            [organizationId, customerId],
          );
          expect(customer.rows[0]!.assigned_staff_user_id).toBe(target.id);
        }
      } finally {
        releaseA.resolve(undefined);
        releaseB.resolve(undefined);
        const pending = [operationA, operationB]
          .filter((promise): promise is Promise<unknown> => promise !== undefined);
        await Promise.allSettled(pending);
        await Promise.all([poolA.end(), poolB.end()]);
      }
    });
  });
});
