import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { reofferAssignmentRequestHash } from '../src/modules/job-cards/critical-action-request-hash.js';
import { parseJobCardCreateInput } from '../src/modules/job-cards/create-input.js';
import { validRecoveryEvidenceSql } from '../src/modules/job-cards/intervention-recovery-evidence.js';
import { PostgresInterventionQueueReader } from '../src/modules/job-cards/intervention-queue-repository.js';
import { InterventionQueueService } from '../src/modules/job-cards/intervention-queue.js';
import { PostgresInterventionTrackingReader } from '../src/modules/job-cards/intervention-tracking-repository.js';
import { InterventionTrackingService } from '../src/modules/job-cards/intervention-tracking.js';
import {
  PostgresJobCardRepository,
  PostgresJobCardTransaction,
} from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor, JobCardType } from '../src/modules/job-cards/types.js';
import type { SafeUser } from '../src/modules/auth/types.js';
import { PostgresStaffOffboardingService } from '../src/modules/people/offboarding.js';
import type { RealtimeEventPublisher } from '../src/modules/realtime/event-bus.js';
import { MINUTE_MS, readDbBaseline } from './support/db-clock-baseline.js';

/**
 * RESCUE-005/C2 — PostgreSQL acceptance for the intervention recovery evidence.
 *
 * Contract (authoritative):
 * - `docs/backlog/2026-12-01-rescue-005c/02-c2-storage-architecture.md`
 *   §1 JSON shape, §2 field rules, §3 producers, §4 read validation (UNKNOWN).
 * - `docs/backlog/2026-12-01-rescue-005c/03-c2-transaction-contract.md`
 *   §3 rules 1–3, §3a CTX-1..CTX-5, §5, §6 acceptance list.
 *
 * Expectations are derived from the contract, not from the implementation: a
 * disagreement is a test failure, never a silently relaxed assertion.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

const WINDOW_ON = { enabled: true } as const;

async function withSchema(run: (pool: Pool) => Promise<void>): Promise<void> {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `c2evidence_${randomUUID().replaceAll('-', '')}`;
  let pool: Pool | null = null;
  try {
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({
      connectionString: databaseUrl,
      options: `-c search_path=${schema},public`,
    });
    await runMigrations({
      migrationsDirectory: MIGRATIONS_DIRECTORY,
      store: new PostgresMigrationStore(pool),
    });
    await run(pool);
  } finally {
    await pool?.end();
    await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await adminPool.end();
  }
}

async function insertOrg(pool: Pool, name = 'RESCUE-005/C2 Klinik'): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [name],
  )).rows[0]!.id;
}

async function insertUser(
  pool: Pool,
  organizationId: string,
  role: 'ADMIN' | 'MANAGER' | 'STAFF',
  name = `${role} User`,
  isActive = true,
): Promise<string> {
  const id = (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, 'test-hash', $4, $5) RETURNING id`,
    [organizationId, name, `${randomUUID()}@test.local`, role, isActive],
  )).rows[0]!.id;
  if (role === 'STAFF') {
    await pool.query(
      `INSERT INTO staff_profiles (organization_id, user_id, title)
       VALUES ($1, $2, 'Saha Personeli')`,
      [organizationId, id],
    );
  }
  return id;
}

async function insertCustomer(pool: Pool, organizationId: string, name = 'Özel Dent Klinik'): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`,
    [organizationId, name],
  )).rows[0]!.id;
}

type FixtureStatus =
  | 'NEW' | 'ACCEPTED' | 'IN_PROGRESS' | 'WAITING_APPROVAL' | 'REVISION_REQUESTED';

/**
 * Direct fixture insert: the commands under test are the unit here and the job
 * only has to satisfy the persisted lifecycle constraints.
 */
async function insertJob(pool: Pool, input: {
  organizationId: string;
  type: JobCardType;
  status: FixtureStatus;
  assignedTo: string;
  createdBy: string;
  title?: string;
  customerId?: string | null;
  scheduledAt?: string | null;
  scheduledEndsAt?: string | null;
  acceptedAt?: string | null;
}): Promise<{ id: string; version: number }> {
  const accepted = input.status !== 'NEW';
  const acceptedAt = input.acceptedAt ?? (accepted ? '2026-01-01T08:00:00.000Z' : null);
  const started = ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'].includes(input.status)
    ? '2026-01-01T09:00:00.000Z'
    : null;
  const staffCompleted = ['WAITING_APPROVAL', 'REVISION_REQUESTED'].includes(input.status)
    ? '2026-01-01T10:00:00.000Z'
    : null;
  const row = (await pool.query<{ id: string; version: number }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, customer_id, assigned_to, created_by,
        accepted_at, accepted_by, started_at, staff_completed_at, staff_completed_by,
        scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             $8::timestamptz, $9::uuid, $10::timestamptz, $11::timestamptz, $12::uuid,
             $13::timestamptz, $14::timestamptz, $15)
     RETURNING id, version`,
    [
      input.organizationId, input.type, input.status,
      input.title ?? 'RESCUE-005/C2 kanıt işi', input.customerId ?? null,
      input.assignedTo, input.createdBy,
      acceptedAt, acceptedAt === null ? null : input.assignedTo,
      started, staffCompleted, staffCompleted === null ? null : input.assignedTo,
      input.scheduledAt ?? null, input.scheduledEndsAt ?? null,
      input.type === 'SALES_MEETING' ? 'SALES_MEETING' : null,
    ],
  )).rows[0]!;
  if (input.scheduledAt) {
    await pool.query(
      `INSERT INTO job_card_schedule_revisions
         (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
          organization_timezone, source, created_by, created_at)
       VALUES ($1, $2, 1, $3, $4, 'Europe/Istanbul', 'CREATE', $5, $6)`,
      [
        input.organizationId, row.id, input.scheduledAt, input.scheduledEndsAt ?? null,
        input.createdBy, new Date(Date.parse(input.scheduledAt) - 60 * MINUTE_MS),
      ],
    );
  }
  return { id: row.id, version: Number(row.version) };
}

type OfferState = 'OPEN' | 'ACCEPTED' | 'DECLINED' | 'RELEASED' | 'EXPIRED' | 'WITHDRAWN';

async function insertOffer(pool: Pool, input: {
  organizationId: string;
  jobCardId: string;
  assigneeUserId: string;
  openedBy: string;
  openedAt: Date;
  acceptanceDueAt: Date;
  openedReason?: string;
  urgentReason?: 'SHORT_NOTICE' | 'START_PASSED' | null;
  state?: OfferState;
  closedAt?: Date | null;
  closedBy?: string | null;
  closeReason?: string | null;
  closeText?: string | null;
  proposedScheduledAt?: Date | null;
  id?: string;
}): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason, opened_by,
        acceptance_due_at, urgent_reason, state, closed_at, closed_by, close_reason, close_text,
        proposed_scheduled_at, id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
     RETURNING id`,
    [
      input.organizationId, input.jobCardId, input.assigneeUserId, input.openedAt,
      input.openedReason ?? 'CREATE', input.openedBy, input.acceptanceDueAt,
      input.urgentReason ?? null, input.state ?? 'OPEN', input.closedAt ?? null,
      input.closedBy ?? null, input.closeReason ?? null, input.closeText ?? null,
      input.proposedScheduledAt ?? null, input.id ?? randomUUID(),
    ],
  )).rows[0]!.id;
}

async function insertChangeRequest(pool: Pool, input: {
  organizationId: string;
  jobCardId: string;
  requestedBy: string;
  requestedAt: Date;
  state?: 'OPEN' | 'CLOSED';
  resolution?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: Date | null;
  reasonCode?: string;
}): Promise<string> {
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_change_requests
       (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
        reason_code, reason_text, client_action_id, state, resolution, resolved_by, resolved_at,
        resolution_note)
     VALUES ($1, $2, $3, $4, 'NEW', $5, 'Fixture talep metni', $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      input.organizationId, input.jobCardId, input.requestedBy, input.requestedAt,
      input.reasonCode ?? 'OTHER', randomUUID(), input.state ?? 'OPEN',
      input.resolution ?? null, input.resolvedBy ?? null, input.resolvedAt ?? null,
      input.state === 'CLOSED' ? 'Fixture çözüm notu' : null,
    ],
  )).rows[0]!.id;
}

async function insertOpenedActivity(pool: Pool, input: {
  organizationId: string;
  jobCardId: string;
  actorId: string;
  offerId: string;
  recovery?: unknown;
  createdAt?: Date;
}): Promise<string> {
  const metadata: Record<string, unknown> = {
    offerId: input.offerId,
    openedReason: 'REASSIGN',
    acceptanceDueAt: '2026-01-01T00:00:00.000Z',
    urgentReason: null,
  };
  if (input.recovery !== undefined) metadata.recovery = input.recovery;
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_activity_logs
       (organization_id, job_card_id, actor_id, event_type, metadata, created_at)
     VALUES ($1, $2, $3, 'JOB_ASSIGNMENT_OFFER_OPENED', $4::jsonb, $5)
     RETURNING id`,
    [
      input.organizationId, input.jobCardId, input.actorId,
      JSON.stringify(metadata), input.createdAt ?? new Date(),
    ],
  )).rows[0]!.id;
}

function buildService(pool: Pool, clock: { now: Date }): JobCardService {
  const publisher: RealtimeEventPublisher = { publish: () => undefined };
  return new JobCardService(
    new PostgresJobCardRepository(pool),
    () => clock.now,
    publisher,
    { enabled: false },
    { enabled: false },
    { enabled: false, reminderLeadMinutes: 30 },
    {},
    WINDOW_ON,
  );
}

function actor(id: string, organizationId: string, role: 'ADMIN' | 'MANAGER' | 'STAFF'): JobCardActor {
  return { id, organizationId, role };
}

function iso(baseline: Date, offsetMs: number): string {
  return new Date(baseline.getTime() + offsetMs).toISOString();
}

type Scope = {
  baseline: Date;
  clock: { now: Date };
  organizationId: string;
  adminId: string;
  managerId: string;
  staffId: string;
  customerId: string;
  service: JobCardService;
  admin: JobCardActor;
  manager: JobCardActor;
  staff: JobCardActor;
};

async function createScope(pool: Pool): Promise<Scope> {
  const baseline = await readDbBaseline(pool);
  const organizationId = await insertOrg(pool);
  const adminId = await insertUser(pool, organizationId, 'ADMIN', 'Yönetici');
  const managerId = await insertUser(pool, organizationId, 'MANAGER', 'Müdür');
  const staffId = await insertUser(pool, organizationId, 'STAFF', 'Saha Personeli');
  const customerId = await insertCustomer(pool, organizationId);
  const clock = { now: baseline };
  return {
    baseline, clock, organizationId, adminId, managerId, staffId, customerId,
    service: buildService(pool, clock),
    admin: actor(adminId, organizationId, 'ADMIN'),
    manager: actor(managerId, organizationId, 'MANAGER'),
    staff: actor(staffId, organizationId, 'STAFF'),
  };
}

/** A planned window four hours out: on time, not urgent, far from any boundary. */
function futureWindow(scope: Scope): { scheduledAt: string; scheduledEndsAt: string } {
  return {
    scheduledAt: iso(scope.baseline, 240 * MINUTE_MS),
    scheduledEndsAt: iso(scope.baseline, 300 * MINUTE_MS),
  };
}

type OpenedRow = { id: string; metadata: Record<string, unknown> | null };

async function openedActivities(pool: Pool, jobCardId: string): Promise<OpenedRow[]> {
  return (await pool.query<OpenedRow>(
    `SELECT id, metadata FROM job_card_activity_logs
      WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
      ORDER BY created_at ASC, id ASC`,
    [jobCardId],
  )).rows;
}

/** The single OPENED activity metadata of one offer (02 §4 uniqueness). */
async function openedMetadata(pool: Pool, jobCardId: string, offerId: string): Promise<Record<string, unknown>> {
  const matches = (await openedActivities(pool, jobCardId))
    .filter((row) => row.metadata?.offerId === offerId);
  if (matches.length !== 1) {
    throw new Error(`expected exactly one OPENED activity for offer ${offerId}, found ${matches.length}`);
  }
  return matches[0]!.metadata!;
}

async function recoveryOf(pool: Pool, jobCardId: string, offerId: string): Promise<unknown> {
  return (await openedMetadata(pool, jobCardId, offerId)).recovery;
}

/** `02 §4`: TRUE = valid evidence, FALSE = UNKNOWN. */
async function evidenceIsValid(pool: Pool, offerId: string): Promise<boolean> {
  const result = await pool.query<{ valid: boolean }>(
    `SELECT ${validRecoveryEvidenceSql({ offer: 'o' })} AS valid
       FROM job_card_assignment_offers o
      WHERE o.id = $1`,
    [offerId],
  );
  return result.rows[0]?.valid === true;
}

async function readInterventions(pool: Pool, scope: Scope) {
  const active = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => scope.clock.now);
  const tracking = new InterventionTrackingService(new PostgresInterventionTrackingReader(pool), () => scope.clock.now);
  return {
    active: await active.list(scope.manager, {}),
    tracking: await tracking.list(scope.manager, {}),
  };
}

async function latestOfferId(pool: Pool, jobCardId: string): Promise<string | null> {
  return (await pool.query<{ id: string }>(
    `SELECT id FROM job_card_assignment_offers
      WHERE job_card_id = $1 ORDER BY opened_at DESC, id DESC LIMIT 1`,
    [jobCardId],
  )).rows[0]?.id ?? null;
}

async function readJobVersion(pool: Pool, jobCardId: string): Promise<number> {
  return Number((await pool.query<{ version: number }>(
    'SELECT version FROM job_cards WHERE id = $1', [jobCardId],
  )).rows[0]!.version);
}

function expectNoRecovery(metadata: Record<string, unknown>): void {
  expect(Object.prototype.hasOwnProperty.call(metadata, 'recovery'), 'recovery key must be absent')
    .toBe(false);
}

/** True when the exact key appears anywhere in the serialized value. */
function hasKeyDeep(value: unknown, key: string): boolean {
  if (Array.isArray(value)) return value.some((item) => hasKeyDeep(item, key));
  if (value !== null && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .some(([entryKey, entryValue]) => entryKey === key || hasKeyDeep(entryValue, key));
  }
  return false;
}

describe.skipIf(!databaseUrl)('RESCUE-005/C2 PostgreSQL recovery evidence', () => {
  // ---------------------------------------------------------------------
  // 03 §6: positive OFFER sources (rule 1)
  // ---------------------------------------------------------------------
  it('rule 1: writes and validates every positive OFFER source state', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const baseline = scope.baseline;

      const cases: Array<{
        label: string;
        state: OfferState;
        urgentReason?: 'SHORT_NOTICE' | 'START_PASSED' | null;
        acceptanceDueAt: Date;
        closeReason?: string | null;
        closeText?: string | null;
        closedBy?: string | null;
        expected: string;
      }> = [
        {
          label: 'DECLINED', state: 'DECLINED', acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
          closeReason: 'SCHEDULE_CONFLICT', closeText: 'Aynı saatte başka bir klinik var.', expected: 'DECLINED',
        },
        {
          label: 'RELEASED', state: 'RELEASED', acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
          closeReason: 'ON_LEAVE', closeText: 'İzin günüme denk geldi.', expected: 'RELEASED',
        },
        {
          label: 'persisted EXPIRED', state: 'EXPIRED', acceptanceDueAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
          expected: 'EXPIRED',
        },
        {
          label: 'effective expiry', state: 'OPEN', acceptanceDueAt: new Date(baseline.getTime() - MINUTE_MS),
          expected: 'EXPIRED',
        },
        {
          label: 'overdue urgent OPEN', state: 'OPEN', urgentReason: 'START_PASSED',
          acceptanceDueAt: new Date(baseline.getTime() - MINUTE_MS), expected: 'EXPIRED',
        },
        {
          label: 'on-time urgent OPEN', state: 'OPEN', urgentReason: 'SHORT_NOTICE',
          acceptanceDueAt: new Date(baseline.getTime() + 5 * MINUTE_MS), expected: 'OPEN_URGENT',
        },
        {
          label: 'WITHDRAWN PLANNED_WINDOW_PASSED', state: 'WITHDRAWN',
          acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
          closeReason: 'PLANNED_WINDOW_PASSED', expected: 'WITHDRAWN_PLANNED_WINDOW_PASSED',
        },
      ];

      for (const entry of cases) {
        const ownerId = await insertUser(pool, scope.organizationId, 'STAFF', `${entry.label} sahibi`);
        const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', `${entry.label} yedek`);
        const job = await insertJob(pool, {
          organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
          assignedTo: ownerId, createdBy: scope.managerId, customerId: scope.customerId,
          scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        });
        const closed = entry.state !== 'OPEN';
        const predecessorId = await insertOffer(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: ownerId,
          openedBy: scope.managerId, openedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
          acceptanceDueAt: entry.acceptanceDueAt, state: entry.state,
          urgentReason: entry.urgentReason ?? null,
          closedAt: closed ? new Date(baseline.getTime() - 10 * MINUTE_MS) : null,
          closedBy: closed
            ? (entry.state === 'EXPIRED' ? null : entry.closedBy ?? ownerId)
            : null,
          closeReason: entry.closeReason ?? null,
          closeText: entry.closeText ?? null,
        });

        await scope.service.patch(scope.manager, job.id, {
          expectedVersion: job.version,
          assignedTo: replacementId,
        });

        const newOfferId = (await latestOfferId(pool, job.id))!;
        expect(newOfferId, entry.label).not.toBe(predecessorId);
        expect(await recoveryOf(pool, job.id, newOfferId), entry.label).toEqual({
          v: 1,
          observedAt: baseline.toISOString(),
          sources: [{
            kind: 'OFFER', role: 'INTERVENED', id: predecessorId, state: entry.expected,
          }],
        });
        expect(await evidenceIsValid(pool, newOfferId), `${entry.label} must read as valid`).toBe(true);
      }

      // REOFFER is the second rule-1 producer: an overdue OPEN offer closes as
      // EXPIRED in the same transaction that records the effective state.
      const reofferOwnerId = await insertUser(pool, scope.organizationId, 'STAFF', 'Reoffer sahibi');
      const reofferJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: reofferOwnerId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const overdueId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: reofferJob.id,
        assigneeUserId: reofferOwnerId, openedBy: scope.managerId,
        openedAt: new Date(baseline.getTime() - 80 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() - 10 * MINUTE_MS),
      });
      const receipt = await scope.service.reofferAssignment(scope.manager, reofferJob.id, {
        clientActionId: randomUUID(), expectedVersion: reofferJob.version,
      });
      expect(await recoveryOf(pool, reofferJob.id, receipt.offerId)).toEqual({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'OFFER', role: 'INTERVENED', id: overdueId, state: 'EXPIRED',
        }],
      });
      expect(await evidenceIsValid(pool, receipt.offerId)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // 03 §6: change-request sources and roles
  // ---------------------------------------------------------------------
  it('rule 1: a request resolved in the same PATCH is RESOLVED (RESCHEDULED)', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const predecessorId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
        changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [
          { kind: 'OFFER', role: 'INTERVENED', id: predecessorId, state: 'DECLINED' },
          {
            kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: requestId, resolution: 'RESCHEDULED',
          },
        ],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  it('rule 1: a request corrected in the same PATCH is RESOLVED (CORRECTED)', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const predecessorId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'RELEASED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'ON_LEAVE', closeText: 'İzin günü.',
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
        reasonCode: 'OTHER',
      });
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Düzeltme yedek');

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        assignedTo: replacementId,
        description: 'Düzeltilmiş iş açıklaması.',
        changeRequestResolution: {
          changeRequestId: requestId, resolution: 'CORRECTED', note: 'Açıklama düzeltildi.',
        },
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [
          { kind: 'OFFER', role: 'INTERVENED', id: predecessorId, state: 'RELEASED' },
          {
            kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: requestId, resolution: 'CORRECTED',
          },
        ],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  it('rule 1: an open request this command leaves open is CONTEXT', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const predecessorId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [
          { kind: 'OFFER', role: 'INTERVENED', id: predecessorId, state: 'DECLINED' },
          { kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: requestId, resolution: null },
        ],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  it('rule 1: an ACCEPTED job with a resolved request writes only RESOLVED', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'ACCEPTED',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        acceptedAt: iso(scope.baseline, -120 * MINUTE_MS),
      });
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 240 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        state: 'ACCEPTED', closedAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        closedBy: scope.staffId,
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
        changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: requestId, resolution: 'RESCHEDULED',
        }],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // CTX-1 (03 §3a)
  // ---------------------------------------------------------------------
  it('CTX-1: an ACCEPTED job with an unresolved request writes no recovery at all', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'ACCEPTED',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        acceptedAt: iso(scope.baseline, -120 * MINUTE_MS),
      });
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 240 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        state: 'ACCEPTED', closedAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        closedBy: scope.staffId,
      });
      await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expectNoRecovery(await openedMetadata(pool, job.id, newOfferId));
      expect(await evidenceIsValid(pool, newOfferId)).toBe(false);
    });
  });

  it('CTX-1: an on-time open offer plus an unresolved request writes no recovery', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'CTX-1 yedek');

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        assignedTo: replacementId,
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expectNoRecovery(await openedMetadata(pool, job.id, newOfferId));
      expect(await evidenceIsValid(pool, newOfferId)).toBe(false);
      const open = await readInterventions(pool, scope);
      expect(open.active.items).toMatchObject([{ jobCardId: job.id }]);
      expect(open.tracking.totalJobs).toBe(0);
      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.resolveChangeRequest(scope.manager, job.id, requestId, {
        clientActionId: randomUUID(), resolution: 'ACKNOWLEDGED_ONLY', note: 'Kayda alındı.',
      });
      const closed = await readInterventions(pool, scope);
      expect(closed.active.totals.jobs).toBe(0);
      expect(closed.tracking.totalJobs).toBe(0);
    });
  });

  // ---------------------------------------------------------------------
  // 03 §6 + CTX-4: REOFFER context survives a later neutral close
  // ---------------------------------------------------------------------
  it('REOFFER: an open request is CONTEXT and a later neutral close leaves the evidence unchanged', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const predecessorId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: scope.staffId, requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      const receipt = await scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId: randomUUID(), expectedVersion: job.version,
      });
      const expected = {
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [
          { kind: 'OFFER', role: 'INTERVENED', id: predecessorId, state: 'DECLINED' },
          { kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: requestId, resolution: null },
        ],
      };
      const stored = await recoveryOf(pool, job.id, receipt.offerId);
      expect(stored).toEqual(expected);
      expect(await evidenceIsValid(pool, receipt.offerId)).toBe(true);
      const before = JSON.stringify(stored);

      const open = await readInterventions(pool, scope);
      expect(open.active.items).toMatchObject([{ jobCardId: job.id }]);
      expect(open.tracking.totalJobs).toBe(0);

      scope.clock.now = new Date(scope.baseline.getTime() + 5 * MINUTE_MS);
      await scope.service.resolveChangeRequest(scope.manager, job.id, requestId, {
        clientActionId: randomUUID(),
        resolution: 'ACKNOWLEDGED_ONLY',
        note: 'Kayda alındı, plan değişmedi.',
      });

      const after = JSON.stringify(await recoveryOf(pool, job.id, receipt.offerId));
      expect(after).toBe(before);
      expect(await evidenceIsValid(pool, receipt.offerId)).toBe(true);
      const closed = await readInterventions(pool, scope);
      expect(closed.active.totals.jobs).toBe(0);
      expect(closed.tracking.items).toMatchObject([{
        jobCardId: job.id,
        customer: { id: scope.customerId },
        offer: { id: receipt.offerId, openedReason: 'REOFFER' },
        recovery: { sources: expected.sources, continuesOfferId: null },
      }]);
    });
  });

  // ---------------------------------------------------------------------
  // C3-S3 past start (03 §6)
  // ---------------------------------------------------------------------
  it('C3-S3: a past-start job without an offer records the locked pre-change facts', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, -60 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 0),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 240 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 300 * MINUTE_MS),
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START',
          role: 'INTERVENED',
          jobVersion: job.version,
          previousScheduledAt: iso(scope.baseline, -60 * MINUTE_MS),
        }],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  it('C3-S3: an answered (non-queue) earlier offer keeps the past-start case', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, -60 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 0),
      });
      // ACCEPTED is the one answered state the needs-action matrix does not
      // claim, so the job stays in the past-start list (`02 §4`, OVR-6 §6.1).
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 180 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        state: 'ACCEPTED', closedAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        closedBy: scope.staffId,
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        scheduledAt: iso(scope.baseline, 240 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 300 * MINUTE_MS),
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START',
          role: 'INTERVENED',
          jobVersion: job.version,
          previousScheduledAt: iso(scope.baseline, -60 * MINUTE_MS),
        }],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
    });
  });

  it('C3-S3: a reassignment keeping the past time writes the evidence and an urgent offer', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Geç başlangıç yedek');
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, -20 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 40 * MINUTE_MS),
      });

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        assignedTo: replacementId,
        pastStartAcknowledgement: {
          code: 'CUSTOMER_CONFIRMED_LATER_TIME',
          text: 'Müşteri birazdan burada olacağını teyit etti.',
        },
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START',
          role: 'INTERVENED',
          jobVersion: job.version,
          previousScheduledAt: iso(scope.baseline, -20 * MINUTE_MS),
        }],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
      const offer = (await pool.query<{ urgent_reason: string | null; assignee_user_id: string }>(
        'SELECT urgent_reason, assignee_user_id FROM job_card_assignment_offers WHERE id = $1',
        [newOfferId],
      )).rows[0]!;
      expect(offer).toEqual({ urgent_reason: 'START_PASSED', assignee_user_id: replacementId });
    });
  });

  // ---------------------------------------------------------------------
  // CTX-2 / CTX-5: the chain
  // ---------------------------------------------------------------------
  it('CTX-2: a tracked offer chains on the next patch with copied facts', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const sourceId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const secondId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir ikinci');
      const thirdId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir üçüncü');

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: secondId,
      });
      const trackedOfferId = (await latestOfferId(pool, job.id))!;
      const tracked = await recoveryOf(pool, job.id, trackedOfferId) as {
        observedAt: string; sources: unknown[];
      };
      expect(tracked).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: sourceId, state: 'DECLINED' }],
      });
      expect(await evidenceIsValid(pool, trackedOfferId)).toBe(true);

      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id), assignedTo: thirdId,
      });

      const chainedOfferId = (await latestOfferId(pool, job.id))!;
      expect(chainedOfferId).not.toBe(trackedOfferId);
      expect(await recoveryOf(pool, job.id, chainedOfferId)).toEqual({
        v: 1,
        continuesOfferId: trackedOfferId,
        observedAt: tracked.observedAt,
        sources: tracked.sources,
      });
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(true);
    });
  });

  it('CTX-2: an open request does not replace the chain', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const sourceId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const secondId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir ikinci');
      const thirdId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir üçüncü');

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: secondId,
      });
      const trackedOfferId = (await latestOfferId(pool, job.id))!;
      const tracked = await recoveryOf(pool, job.id, trackedOfferId) as {
        observedAt: string; sources: unknown[];
      };

      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: secondId, requestedAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
      });
      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id), assignedTo: thirdId,
      });

      const chainedOfferId = (await latestOfferId(pool, job.id))!;
      const chained = await recoveryOf(pool, job.id, chainedOfferId) as {
        continuesOfferId?: string; observedAt: string; sources: Array<{ kind: string; id: string }>;
      };
      expect(chained).toEqual({
        v: 1,
        continuesOfferId: trackedOfferId,
        observedAt: tracked.observedAt,
        sources: tracked.sources,
      });
      expect(chained.sources.some((source) => source.kind === 'CHANGE_REQUEST')).toBe(false);
      expect(chained.sources.map((source) => source.id)).toEqual([sourceId]);
      expect(requestId).not.toBe(sourceId);
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(true);
      const open = await readInterventions(pool, scope);
      expect(open.active.items).toMatchObject([{ jobCardId: job.id }]);
      expect(open.tracking.totalJobs).toBe(0);
      scope.clock.now = new Date(scope.baseline.getTime() + 2 * MINUTE_MS);
      await scope.service.resolveChangeRequest(scope.manager, job.id, requestId, {
        clientActionId: randomUUID(), resolution: 'ACKNOWLEDGED_ONLY', note: 'Kayda alındı.',
      });
      const closed = await readInterventions(pool, scope);
      expect(closed.active.totals.jobs).toBe(0);
      expect(closed.tracking.items).toMatchObject([{
        jobCardId: job.id, offer: { id: chainedOfferId },
        recovery: { continuesOfferId: trackedOfferId, sources: tracked.sources },
      }]);
    });
  });

  it('CTX-5: a request resolved in the same patch replaces the chain', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const sourceId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const secondId = await insertUser(pool, scope.organizationId, 'STAFF', 'CTX-5 ikinci');

      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: secondId,
      });
      const trackedOfferId = (await latestOfferId(pool, job.id))!;
      expect(await evidenceIsValid(pool, trackedOfferId)).toBe(true);

      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: secondId, requestedAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
      });
      scope.clock.now = new Date(scope.baseline.getTime() + 5 * MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id),
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
        changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
      });

      const newOfferId = (await latestOfferId(pool, job.id))!;
      const evidence = await recoveryOf(pool, job.id, newOfferId) as Record<string, unknown>;
      expect(evidence).toEqual({
        v: 1,
        observedAt: scope.clock.now.toISOString(),
        sources: [{
          kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: requestId, resolution: 'RESCHEDULED',
        }],
      });
      expect(Object.prototype.hasOwnProperty.call(evidence, 'continuesOfferId')).toBe(false);
      expect(sourceId).not.toBe(newOfferId);
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
      const page = await readInterventions(pool, scope);
      expect(page.active.totals.jobs).toBe(0);
      expect(page.tracking.items).toMatchObject([{
        jobCardId: job.id, offer: { id: newOfferId },
        recovery: { continuesOfferId: null, sources: evidence.sources },
      }]);
    });
  });

  // ---------------------------------------------------------------------
  // 03 §6 + 02 §4: the chain is refused at write time
  // ---------------------------------------------------------------------
  it('the chain is refused when the predecessor record is corrupt, duplicated or foreign', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const otherOrganizationId = await insertOrg(pool, 'Yabancı kurum');
      const otherStaffId = await insertUser(pool, otherOrganizationId, 'STAFF', 'Yabancı personel');
      const otherManagerId = await insertUser(pool, otherOrganizationId, 'MANAGER', 'Yabancı müdür');
      const foreignJob = await insertJob(pool, {
        organizationId: otherOrganizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: otherStaffId, createdBy: otherManagerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const foreignOfferId = await insertOffer(pool, {
        organizationId: otherOrganizationId, jobCardId: foreignJob.id,
        assigneeUserId: otherStaffId, openedBy: otherManagerId,
        openedAt: new Date(scope.baseline.getTime() - 600 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 540 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 540 * MINUTE_MS),
        closedBy: otherStaffId, closeReason: 'OTHER', closeText: 'Yabancı kayıt.',
      });

      const corruptions: Array<{ label: string; apply: (jobId: string, offerId: string) => Promise<void> }> = [
        {
          label: 'corrupt payload',
          apply: async (jobId, offerId) => {
            await pool.query(
              `UPDATE job_card_activity_logs
                  SET metadata = jsonb_set(metadata, '{recovery,v}', '2'::jsonb)
                WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
                  AND metadata ->> 'offerId' = $2`,
              [jobId, offerId],
            );
          },
        },
        {
          label: 'second OPENED activity',
          apply: async (jobId, offerId) => {
            await insertOpenedActivity(pool, {
              organizationId: scope.organizationId, jobCardId: jobId,
              actorId: scope.managerId, offerId,
              recovery: await recoveryOf(pool, jobId, offerId),
            });
          },
        },
        {
          label: 'foreign source offer',
          apply: async (jobId, offerId) => {
            await pool.query(
              `UPDATE job_card_activity_logs
                  SET metadata = jsonb_set(
                    metadata, '{recovery,sources,0,id}', to_jsonb($3::text))
                WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
                  AND metadata ->> 'offerId' = $2`,
              [jobId, offerId, foreignOfferId],
            );
          },
        },
      ];

      for (const [index, corruption] of corruptions.entries()) {
        const ownerId = await insertUser(pool, scope.organizationId, 'STAFF', `Zincir ${index} sahibi`);
        const nextId = await insertUser(pool, scope.organizationId, 'STAFF', `Zincir ${index} sonraki`);
        const afterId = await insertUser(pool, scope.organizationId, 'STAFF', `Zincir ${index} son`);
        const job = await insertJob(pool, {
          organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
          assignedTo: ownerId, createdBy: scope.managerId, customerId: scope.customerId,
          scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        });
        const sourceId = await insertOffer(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: ownerId,
          openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
          acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
          state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
          closedBy: ownerId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
        });
        await scope.service.patch(scope.manager, job.id, {
          expectedVersion: job.version, assignedTo: nextId,
        });
        const trackedOfferId = (await latestOfferId(pool, job.id))!;
        expect(await evidenceIsValid(pool, trackedOfferId), corruption.label).toBe(true);

        await corruption.apply(job.id, trackedOfferId);
        expect(await evidenceIsValid(pool, trackedOfferId), corruption.label).toBe(false);

        scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
        await scope.service.patch(scope.manager, job.id, {
          expectedVersion: await readJobVersion(pool, job.id), assignedTo: afterId,
        });
        const newOfferId = (await latestOfferId(pool, job.id))!;
        expectNoRecovery(await openedMetadata(pool, job.id, newOfferId));
        expect(await evidenceIsValid(pool, newOfferId), corruption.label).toBe(false);
        expect(sourceId).not.toBe(newOfferId);
      }
    });
  });

  // ---------------------------------------------------------------------
  // K-04: one-hop read
  // ---------------------------------------------------------------------
  it('K-04: a three-link chain reads one hop only', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const originId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      // A is the origin offer: a routine `CREATE` offer with no evidence of
      // its own, only its OPENED fact.
      await insertOpenedActivity(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        actorId: scope.managerId, offerId: originId,
        createdAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
      });
      const staffIds = [
        await insertUser(pool, scope.organizationId, 'STAFF', 'Halka A'),
        await insertUser(pool, scope.organizationId, 'STAFF', 'Halka B'),
      ];

      // A (origin) -> B (rule 1) -> C (chain, one hop)
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: staffIds[0]!,
      });
      const offerB = (await latestOfferId(pool, job.id))!;
      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id), assignedTo: staffIds[1]!,
      });
      const offerC = (await latestOfferId(pool, job.id))!;

      // B is the first causal link (rule 1 cites A as its OFFER source); C
      // continues the chain one hop at a time.
      expect(await evidenceIsValid(pool, offerB)).toBe(true);
      expect(await evidenceIsValid(pool, offerC)).toBe(true);
      expect(await recoveryOf(pool, job.id, offerB)).toMatchObject({
        v: 1,
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: originId, state: 'DECLINED' }],
      });
      expect(await recoveryOf(pool, job.id, offerC)).toMatchObject({ continuesOfferId: offerB });
      expect((await recoveryOf(pool, job.id, offerC) as { sources: Array<{ id: string }> })
        .sources.map((source) => source.id)).toEqual([originId]);

      // A later manual corruption of the oldest link (A) must not reach B or C:
      // the read validates only its own record, the copied source rows and the
      // immediate predecessor.
      await pool.query(
        `UPDATE job_card_activity_logs
            SET metadata = jsonb_set(
              metadata, '{recovery}', '{"v":2,"observedAt":"bogus","sources":[]}'::jsonb)
          WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
            AND metadata ->> 'offerId' = $2`,
        [job.id, originId],
      );
      expect(await evidenceIsValid(pool, originId)).toBe(false);
      expect(await evidenceIsValid(pool, offerB)).toBe(true);
      expect(await evidenceIsValid(pool, offerC)).toBe(true);

      // A fourth link D continues C, so B is two hops behind D.
      const staffD = await insertUser(pool, scope.organizationId, 'STAFF', 'Halka D');
      scope.clock.now = new Date(scope.baseline.getTime() + 2 * MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id), assignedTo: staffD,
      });
      const offerD = (await latestOfferId(pool, job.id))!;
      expect(await recoveryOf(pool, job.id, offerD)).toMatchObject({ continuesOfferId: offerC });
      expect(await evidenceIsValid(pool, offerD)).toBe(true);

      // Corrupting B after the fact is caught one hop ahead (C) but not two
      // hops ahead (D): the accepted K-04 boundary. D's displayed sources are
      // still verified directly against their own rows.
      await pool.query(
        `UPDATE job_card_activity_logs
            SET metadata = jsonb_set(metadata, '{recovery,v}', '2'::jsonb)
          WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
            AND metadata ->> 'offerId' = $2`,
        [job.id, offerB],
      );
      expect(await evidenceIsValid(pool, offerB)).toBe(false);
      expect(await evidenceIsValid(pool, offerC)).toBe(false);
      expect(await evidenceIsValid(pool, offerD)).toBe(true);
    });
  });

  it('read validation: continuesOfferId must be an earlier withdrawn offer with identical facts', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const originId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const secondId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir ikinci');
      const thirdId = await insertUser(pool, scope.organizationId, 'STAFF', 'Zincir üçüncü');
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: secondId,
      });
      const trackedOfferId = (await latestOfferId(pool, job.id))!;
      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id), assignedTo: thirdId,
      });
      const chainedOfferId = (await latestOfferId(pool, job.id))!;
      const stored = await recoveryOf(pool, job.id, chainedOfferId) as Record<string, unknown>;
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(true);

      const setRecovery = async (recovery: unknown) => {
        await pool.query(
          `UPDATE job_card_activity_logs
              SET metadata = jsonb_set(metadata, '{recovery}', $3::jsonb)
            WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
              AND metadata ->> 'offerId' = $2`,
          [job.id, chainedOfferId, JSON.stringify(recovery)],
        );
      };

      // A predecessor that does not go back in time is UNKNOWN.
      const laterOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: thirdId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() + 10 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 120 * MINUTE_MS),
        openedReason: 'REASSIGN', state: 'WITHDRAWN',
        closedAt: new Date(scope.baseline.getTime() + 10 * MINUTE_MS),
        closedBy: scope.managerId, closeReason: 'REASSIGNED',
      });
      await setRecovery({ ...stored, continuesOfferId: laterOfferId });
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(false);

      // The predecessor must be the offer it cites, not the new offer itself.
      await setRecovery({ ...stored, continuesOfferId: chainedOfferId });
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(false);

      // Changed chain sources no longer match the predecessor's stored copy.
      const sources = stored.sources as Array<Record<string, unknown>>;
      await setRecovery({
        ...stored,
        sources: [{ ...sources[0], state: 'RELEASED' }],
      });
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(false);

      // The untouched stored copy is still valid.
      await setRecovery(stored);
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(true);
      expect(trackedOfferId).not.toBe(chainedOfferId);
      expect(originId).not.toBe(chainedOfferId);
    });
  });

  // ---------------------------------------------------------------------
  // 02 §4: read-side UNKNOWN cases
  // ---------------------------------------------------------------------
  it('read validation: schema, shape and reference rules all fail closed', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const baseline = scope.baseline;
      const otherOrganizationId = await insertOrg(pool, 'Kanıt yabancı kurum');
      const otherStaffId = await insertUser(pool, otherOrganizationId, 'STAFF', 'Yabancı sahip');
      const otherManagerId = await insertUser(pool, otherOrganizationId, 'MANAGER', 'Yabancı müdür');
      const foreignJob = await insertJob(pool, {
        organizationId: otherOrganizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: otherStaffId, createdBy: otherManagerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const foreignOfferId = await insertOffer(pool, {
        organizationId: otherOrganizationId, jobCardId: foreignJob.id,
        assigneeUserId: otherStaffId, openedBy: otherManagerId,
        openedAt: new Date(baseline.getTime() - 600 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() - 540 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(baseline.getTime() - 540 * MINUTE_MS),
        closedBy: otherStaffId, closeReason: 'OTHER', closeText: 'Yabancı kayıt.',
      });

      type Seed = { jobId: string; offerId: string; sourceOfferId: string; requestId: string };

      const seed = async (
        recovery: (ids: { source: string; request: string }) => unknown,
        options: {
          openedAt?: Date;
          openedReason?: string;
          requestState?: 'OPEN' | 'CLOSED';
          requestResolution?: string | null;
          requestResolvedAt?: Date | null;
          requestResolvedBy?: string | null;
          jobVersion?: number;
          secondActivity?: boolean;
        } = {},
      ): Promise<Seed> => {
        const job = await insertJob(pool, {
          organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
          assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
          scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        });
        if (options.jobVersion !== undefined) {
          await pool.query('UPDATE job_cards SET version = $2 WHERE id = $1', [job.id, options.jobVersion]);
        }
        const sourceOfferId = await insertOffer(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
          openedBy: scope.managerId, openedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
          acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
          state: 'DECLINED', closedAt: new Date(baseline.getTime() - 20 * MINUTE_MS),
          closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
        });
        const requestId = await insertChangeRequest(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, requestedBy: scope.staffId,
          requestedAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
          state: options.requestState ?? 'OPEN',
          resolution: options.requestResolution ?? null,
          resolvedAt: options.requestResolvedAt ?? null,
          resolvedBy: options.requestResolvedBy ?? null,
        });
        const offerId = await insertOffer(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
          openedBy: scope.managerId, openedAt: options.openedAt ?? baseline,
          acceptanceDueAt: new Date(baseline.getTime() + 120 * MINUTE_MS),
          openedReason: options.openedReason ?? 'REASSIGN',
        });
        await insertOpenedActivity(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId,
          offerId, recovery: recovery({ source: sourceOfferId, request: requestId }),
        });
        if (options.secondActivity === true) {
          await insertOpenedActivity(pool, {
            organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId,
            offerId, recovery: recovery({ source: sourceOfferId, request: requestId }),
          });
        }
        return { jobId: job.id, offerId, sourceOfferId, requestId };
      };

      const offerSource = (source: string) => ({
        kind: 'OFFER', role: 'INTERVENED', id: source, state: 'DECLINED',
      });
      const contextSource = (request: string) => ({
        kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: request, resolution: null,
      });
      const resolvedSource = (request: string, resolution = 'RESCHEDULED') => ({
        kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: request, resolution,
      });

      const control = await seed((ids) => ({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [offerSource(ids.source), contextSource(ids.request)],
      }));
      expect(await evidenceIsValid(pool, control.offerId)).toBe(true);

      const cases: Array<{ label: string; run: () => Promise<Seed> }> = [
        {
          label: 'v as string "1"',
          run: () => seed((ids) => ({
            v: '1', observedAt: baseline.toISOString(), sources: [offerSource(ids.source)],
          })),
        },
        {
          label: 'v = 2',
          run: () => seed((ids) => ({
            v: 2, observedAt: baseline.toISOString(), sources: [offerSource(ids.source)],
          })),
        },
        {
          label: 'extra top-level key',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [offerSource(ids.source)], note: 'x',
          })),
        },
        {
          label: 'extra source key',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [{ ...offerSource(ids.source), reason: 'x' }],
          })),
        },
        {
          label: 'empty sources',
          run: () => seed(() => ({ v: 1, observedAt: baseline.toISOString(), sources: [] })),
        },
        {
          label: 'three sources',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [
              offerSource(ids.source),
              contextSource(ids.request),
              { kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 1,
                previousScheduledAt: iso(baseline, -30 * MINUTE_MS) },
            ],
          })),
        },
        {
          label: 'duplicate kind',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [offerSource(ids.source), offerSource(ids.source)],
          })),
        },
        {
          label: 'OFFER and UNACCEPTED_PAST_START together',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [
              offerSource(ids.source),
              { kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 1,
                previousScheduledAt: iso(baseline, -30 * MINUTE_MS) },
            ],
          })),
        },
        {
          label: 'only CONTEXT',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [contextSource(ids.request)],
          })),
        },
        {
          label: 'malformed UUID',
          run: () => seed(() => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [{ kind: 'OFFER', role: 'INTERVENED', id: 'not-a-uuid', state: 'DECLINED' }],
          })),
        },
        {
          label: 'malformed observedAt',
          run: () => seed((ids) => ({
            v: 1, observedAt: '2026-12-01 12:00:00', sources: [offerSource(ids.source)],
          })),
        },
        {
          label: 'observedAt after the offer opened_at',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: iso(baseline, 5 * MINUTE_MS),
            sources: [offerSource(ids.source)],
          })),
        },
        {
          label: 'source offer from another organization',
          run: () => seed(() => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [offerSource(foreignOfferId)],
          })),
        },
        {
          label: 'offer opened_reason CREATE',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [offerSource(ids.source)],
          }), { openedReason: 'CREATE' }),
        },
        {
          label: 'two OPENED activities for the same offer',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [offerSource(ids.source)],
          }), { secondActivity: true }),
        },
        {
          label: 'RESOLVED with the request row REJECTED',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [resolvedSource(ids.request)],
          }), {
            requestState: 'CLOSED', requestResolution: 'REJECTED',
            requestResolvedAt: baseline, requestResolvedBy: scope.managerId,
          }),
        },
        {
          label: 'RESOLVED with a different resolved_at',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [resolvedSource(ids.request)],
          }), {
            requestState: 'CLOSED', requestResolution: 'RESCHEDULED',
            requestResolvedAt: new Date(baseline.getTime() - 5 * MINUTE_MS),
            requestResolvedBy: scope.managerId,
          }),
        },
        {
          label: 'RESOLVED with the request still OPEN',
          run: () => seed((ids) => ({
            v: 1, observedAt: baseline.toISOString(), sources: [resolvedSource(ids.request)],
          })),
        },
        {
          label: 'RESOLVED (unchained) with a different resolved_by',
          run: async () => {
            const otherManagerId = await insertUser(
              pool, scope.organizationId, 'MANAGER', 'Başka müdür',
            );
            return seed((ids) => ({
              v: 1, observedAt: baseline.toISOString(), sources: [resolvedSource(ids.request)],
            }), {
              requestState: 'CLOSED', requestResolution: 'RESCHEDULED',
              requestResolvedAt: baseline, requestResolvedBy: otherManagerId,
            });
          },
        },
        {
          label: 'CONTEXT whose request was closed before observedAt',
          run: () => seed((ids) => ({
            v: 1,
            observedAt: baseline.toISOString(),
            sources: [offerSource(ids.source), contextSource(ids.request)],
          }), {
            requestState: 'CLOSED', requestResolution: 'REJECTED',
            requestResolvedAt: new Date(baseline.getTime() - 5 * MINUTE_MS),
            requestResolvedBy: scope.managerId,
          }),
        },
      ];

      for (const entry of cases) {
        const seeded = await entry.run();
        const valid = await evidenceIsValid(pool, seeded.offerId);
        expect(valid, `${entry.label} must be UNKNOWN`).toBe(false);
      }

      // The resolved baseline itself is valid: the mutations above are the only
      // reason the copies fail.
      const validResolved = await seed((ids) => ({
        v: 1, observedAt: baseline.toISOString(), sources: [resolvedSource(ids.request)],
      }), {
        requestState: 'CLOSED', requestResolution: 'RESCHEDULED',
        requestResolvedAt: baseline, requestResolvedBy: scope.managerId,
      });
      expect(await evidenceIsValid(pool, validResolved.offerId)).toBe(true);
    });
  });

  it('read validation: past-start facts fail closed', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const baseline = scope.baseline;

      const seedPastStart = async (recovery: () => unknown) => {
        const job = await insertJob(pool, {
          organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
          assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
          scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        });
        // The evidence must cite a version strictly older than the current one.
        await pool.query('UPDATE job_cards SET version = 3 WHERE id = $1', [job.id]);
        const offerId = await insertOffer(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
          openedBy: scope.managerId, openedAt: baseline,
          acceptanceDueAt: new Date(baseline.getTime() + 120 * MINUTE_MS),
          openedReason: 'REASSIGN',
        });
        await insertOpenedActivity(pool, {
          organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId,
          offerId, recovery: recovery(),
        });
        return offerId;
      };

      const valid = await seedPastStart(() => ({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 2,
          previousScheduledAt: iso(baseline, -30 * MINUTE_MS),
        }],
      }));
      expect(await evidenceIsValid(pool, valid)).toBe(true);

      const equalVersion = await seedPastStart(() => ({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 3,
          previousScheduledAt: iso(baseline, -30 * MINUTE_MS),
        }],
      }));
      expect(await evidenceIsValid(pool, equalVersion)).toBe(false);

      const previousAfterObserved = await seedPastStart(() => ({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 2,
          previousScheduledAt: iso(baseline, 5 * MINUTE_MS),
        }],
      }));
      expect(await evidenceIsValid(pool, previousAfterObserved)).toBe(false);
    });
  });

  // ---------------------------------------------------------------------
  // 03 §6: negative producers
  // ---------------------------------------------------------------------
  it('negative producers: routine edit, new job, offboarding and JOB-012 write no recovery', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);

      // 1. Routine edit: an ACCEPTED job with no queue membership, rescheduled.
      const routineJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'ACCEPTED',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        acceptedAt: iso(scope.baseline, -120 * MINUTE_MS),
      });
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: routineJob.id,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() - 240 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        state: 'ACCEPTED', closedAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        closedBy: scope.staffId,
      });
      await scope.service.patch(scope.manager, routineJob.id, {
        expectedVersion: routineJob.version,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
      });
      const routineOfferId = (await latestOfferId(pool, routineJob.id))!;
      expectNoRecovery(await openedMetadata(pool, routineJob.id, routineOfferId));

      // 2. New job creation (`CREATE` never carries evidence).
      const created = await scope.service.create(scope.manager, parseJobCardCreateInput({
        clientActionId: randomUUID(),
        type: 'SALES_MEETING',
        title: 'Yeni klinik ziyareti',
        customerId: scope.customerId,
        assignedTo: scope.staffId,
        priority: 'normal',
        scheduledAt: window.scheduledAt,
        scheduledEndsAt: window.scheduledEndsAt,
        engagementKind: 'SALES_MEETING',
      }));
      const createdOfferId = (await latestOfferId(pool, created.id))!;
      expectNoRecovery(await openedMetadata(pool, created.id, createdOfferId));

      // 3. Offboarding transfer (C3-S1: never a Central decision).
      const leavingId = await insertUser(pool, scope.organizationId, 'STAFF', 'Ayrılan personel');
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Devir alan personel');
      const leavingJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: leavingId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, 300 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 360 * MINUTE_MS),
      });
      const adminUser = (await pool.query<SafeUser>(
        `SELECT id, organization_id AS "organizationId", name, email, role,
                must_change_password AS "mustChangePassword", is_active AS "isActive", version
           FROM users WHERE id = $1`,
        [scope.adminId],
      )).rows[0]!;
      const offboarding = new PostgresStaffOffboardingService(
        pool, undefined, () => scope.clock.now, WINDOW_ON,
      );
      const plan = await offboarding.preview(adminUser, leavingId);
      await offboarding.execute(adminUser, leavingId, {
        clientActionId: randomUUID(),
        planHash: plan.planHash,
        reasonCode: 'ACCESS_ENDED',
        jobDecisions: [{ jobCardId: leavingJob.id, replacementUserId: replacementId }],
        calendarDecisions: [],
        followUpDecisions: [],
        customerDecisions: [],
        reminderDecisions: [],
      });
      const transferredOfferId = (await latestOfferId(pool, leavingJob.id))!;
      expectNoRecovery(await openedMetadata(pool, leavingJob.id, transferredOfferId));

      // 4. JOB-012 proposal acceptance writes no OPENED activity at all.
      const proposalJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, 420 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 480 * MINUTE_MS),
      });
      const proposalOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: proposalJob.id,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'SCHEDULE_CONFLICT',
        closeText: 'Aynı saatte başka bir klinik var.',
        proposedScheduledAt: new Date(scope.baseline.getTime() + 180 * MINUTE_MS),
      });
      const openedBefore = (await openedActivities(pool, proposalJob.id)).length;
      await scope.service.acceptAssignmentProposal(scope.manager, proposalJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: proposalJob.version,
        offerId: proposalOfferId,
      });
      // The confirmation opens its own already-accepted offer but writes no
      // OPENED fact at all (`02 §3`: PROPOSAL_ACCEPTED is not applicable).
      const acceptedOffer = (await pool.query<{ id: string; opened_reason: string; state: string }>(
        `SELECT id, opened_reason, state FROM job_card_assignment_offers
          WHERE job_card_id = $1 ORDER BY opened_at DESC, id DESC LIMIT 1`,
        [proposalJob.id],
      )).rows[0]!;
      expect(acceptedOffer).toMatchObject({ opened_reason: 'PROPOSAL_ACCEPTED', state: 'ACCEPTED' });
      const openedAfter = await openedActivities(pool, proposalJob.id);
      expect(openedAfter).toHaveLength(openedBefore);
      expect(openedAfter.some((activity) => activity.metadata?.offerId === acceptedOffer.id))
        .toBe(false);
      for (const activity of openedAfter) {
        expect(Object.prototype.hasOwnProperty.call(activity.metadata, 'recovery')).toBe(false);
      }
    });
  });

  it('a rejected PATCH never reads the recovery snapshot', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
      });
      const spy = vi.spyOn(PostgresJobCardTransaction.prototype, 'getRecoverySnapshot');
      try {
        // Control: a management reschedule of an offer-type job does read it.
        await scope.service.patch(scope.manager, job.id, {
          expectedVersion: job.version,
          scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
          scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
        });
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockClear();

        const currentVersion = await readJobVersion(pool, job.id);
        // CUSTOMER_TIME_MANAGEMENT_ONLY: rejected before the snapshot read.
        await expect(scope.service.patch(scope.staff, job.id, {
          expectedVersion: currentVersion,
          scheduledAt: iso(scope.baseline, 480 * MINUTE_MS),
          scheduledEndsAt: iso(scope.baseline, 540 * MINUTE_MS),
        })).rejects.toMatchObject({ code: 'CUSTOMER_TIME_MANAGEMENT_ONLY', statusCode: 403 });

        // VALIDATION_ERROR: the interval duration may not change.
        await expect(scope.service.patch(scope.manager, job.id, {
          expectedVersion: currentVersion,
          scheduledAt: iso(scope.baseline, 480 * MINUTE_MS),
          scheduledEndsAt: iso(scope.baseline, 550 * MINUTE_MS),
        })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });
  });

  // ---------------------------------------------------------------------
  // 03 §5: rollback and replay
  // ---------------------------------------------------------------------
  it('rollback: a REOFFER that fails after the snapshot writes nothing', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const overdueOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 80 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
      });
      // A live accepted commitment in the same interval forces the occupancy
      // check that runs after the snapshot to fail.
      await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'ACCEPTED',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
        acceptedAt: iso(scope.baseline, -180 * MINUTE_MS),
      });

      await expect(scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId: randomUUID(), expectedVersion: job.version,
      })).rejects.toMatchObject({ code: 'CALENDAR_CONFLICT', statusCode: 409 });

      const offers = (await pool.query<{ id: string; state: string }>(
        'SELECT id, state FROM job_card_assignment_offers WHERE job_card_id = $1',
        [job.id],
      )).rows;
      expect(offers).toEqual([{ id: overdueOfferId, state: 'OPEN' }]);
      expect(await openedActivities(pool, job.id)).toEqual([]);
      expect(await readJobVersion(pool, job.id)).toBe(job.version);
    });
  });

  it('replay: the same REOFFER clientActionId returns the stored receipt', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const overdueOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 80 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
      });
      const clientActionId = randomUUID();
      const first = await scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId, expectedVersion: job.version,
      });
      const replay = await scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId, expectedVersion: job.version,
      });
      expect(replay).toEqual(first);

      const opened = await openedActivities(pool, job.id);
      expect(opened).toHaveLength(1);
      expect(opened[0]!.metadata?.offerId).toBe(first.offerId);
      expect(await recoveryOf(pool, job.id, first.offerId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: overdueOfferId, state: 'EXPIRED' }],
      });
      expect(await evidenceIsValid(pool, first.offerId)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // 02 §5 + 03 §6: the presenter never exposes the evidence
  // ---------------------------------------------------------------------
  it('presenter: the client DTOs carry no recovery key or values', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const predecessorId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Sunum yedek');
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version, assignedTo: replacementId,
      });

      const detail = await scope.service.detail(scope.manager, job.id);
      expect(hasKeyDeep(detail, 'recovery')).toBe(false);
      expect(JSON.stringify(detail)).not.toContain(predecessorId);

      const activity = await scope.service.listActivity(scope.manager, job.id, { limit: 100, offset: 0 });
      expect(hasKeyDeep(activity, 'recovery')).toBe(false);
      expect(JSON.stringify(activity)).not.toContain(predecessorId);
      // The OPENED fact itself is still part of the timeline.
      expect(activity.items.some((item) => item.eventType === 'JOB_ASSIGNMENT_OFFER_OPENED'))
        .toBe(true);
    });
  });

  // =====================================================================
  // Independent-review gap closure (2026-12-02)
  //
  // Contract: 02 §4 (read validation), 03 §5 (concurrency) and 03 §6. Every
  // negative case must return FALSE, never raise a SQL error, and no positive
  // case may depend on implementation detail the contract does not state.
  // =====================================================================

  /** `02 §4`: FALSE is UNKNOWN; a SQL error is a contract violation. */
  async function expectUnknown(pool: Pool, offerId: string, label: string): Promise<void> {
    let valid: boolean;
    try {
      valid = await evidenceIsValid(pool, offerId);
    } catch (error) {
      throw new Error(
        `${label}: the validator raised instead of returning FALSE: ${(error as Error).message}`,
      );
    }
    expect(valid, `${label} must read as UNKNOWN`).toBe(false);
  }

  /** Test-only corruption of one stored `recovery` member. */
  async function setRecoveryMember(
    pool: Pool,
    jobCardId: string,
    offerId: string,
    path: string,
    json: string,
  ): Promise<void> {
    await pool.query(
      `UPDATE job_card_activity_logs
          SET metadata = jsonb_set(metadata, $4::text[], $3::jsonb)
        WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
          AND metadata ->> 'offerId' = $2`,
      [jobCardId, offerId, json, path],
    );
  }

  /** Test-only replacement of the whole stored `recovery` object. */
  async function replaceRecovery(
    pool: Pool,
    jobCardId: string,
    offerId: string,
    recovery: unknown,
  ): Promise<void> {
    await pool.query(
      `UPDATE job_card_activity_logs
          SET metadata = jsonb_set(metadata, '{recovery}', $3::jsonb)
        WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
          AND metadata ->> 'offerId' = $2`,
      [jobCardId, offerId, JSON.stringify(recovery)],
    );
  }

  /**
   * An otherwise valid rule-1 record (`02 §4`): the DECLINED offer that the new
   * offer replaced is cited as its INTERVENED source. Only the member a case
   * targets is changed afterwards, so FALSE isolates that one rule.
   */
  async function seedValidOfferEvidence(pool: Pool, scope: Scope): Promise<{
    jobId: string; offerId: string; sourceOfferId: string;
  }> {
    const window = futureWindow(scope);
    const baseline = scope.baseline;
    const job = await insertJob(pool, {
      organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
      assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
      scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
    });
    const sourceOfferId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
      acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
      state: 'DECLINED', closedAt: new Date(baseline.getTime() - 20 * MINUTE_MS),
      closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
    });
    const offerId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: baseline,
      acceptanceDueAt: new Date(baseline.getTime() + 120 * MINUTE_MS),
      openedReason: 'REASSIGN',
    });
    await insertOpenedActivity(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId, offerId,
      recovery: {
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: sourceOfferId, state: 'DECLINED' }],
      },
    });
    return { jobId: job.id, offerId, sourceOfferId };
  }

  /** An otherwise valid past-start record: `jobVersion` must be < the job's version. */
  async function seedValidPastStartEvidence(pool: Pool, scope: Scope): Promise<{
    jobId: string; offerId: string;
  }> {
    const window = futureWindow(scope);
    const baseline = scope.baseline;
    const job = await insertJob(pool, {
      organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
      assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
      scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
    });
    await pool.query('UPDATE job_cards SET version = 3 WHERE id = $1', [job.id]);
    const offerId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: baseline,
      acceptanceDueAt: new Date(baseline.getTime() + 120 * MINUTE_MS),
      openedReason: 'REASSIGN',
    });
    await insertOpenedActivity(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId, offerId,
      recovery: {
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion: 2,
          previousScheduledAt: iso(baseline, -30 * MINUTE_MS),
        }],
      },
    });
    return { jobId: job.id, offerId };
  }

  /**
   * An otherwise valid chained record (`02 §4`): the tracked offer is WITHDRAWN
   * by a reassignment, carries one valid v1 record, and the new offer copies it
   * one hop.
   */
  async function seedValidChainedEvidence(pool: Pool, scope: Scope): Promise<{
    jobId: string; sourceOfferId: string; trackedOfferId: string; chainedOfferId: string;
  }> {
    const window = futureWindow(scope);
    const baseline = scope.baseline;
    const job = await insertJob(pool, {
      organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
      assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
      scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
    });
    const sourceOfferId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
      acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
      state: 'DECLINED', closedAt: new Date(baseline.getTime() - 20 * MINUTE_MS),
      closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
    });
    const trackedOfferId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: baseline,
      acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
      openedReason: 'REASSIGN', state: 'WITHDRAWN',
      closedAt: new Date(baseline.getTime() + 30_000), closedBy: scope.managerId,
      closeReason: 'REASSIGNED',
    });
    const trackedRecovery = {
      v: 1,
      observedAt: baseline.toISOString(),
      sources: [{ kind: 'OFFER', role: 'INTERVENED', id: sourceOfferId, state: 'DECLINED' }],
    };
    await insertOpenedActivity(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId,
      offerId: trackedOfferId, recovery: trackedRecovery,
    });
    const chainedOfferId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: new Date(baseline.getTime() + MINUTE_MS),
      acceptanceDueAt: new Date(baseline.getTime() + 120 * MINUTE_MS),
      openedReason: 'REASSIGN',
    });
    await insertOpenedActivity(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId,
      offerId: chainedOfferId,
      recovery: { ...trackedRecovery, continuesOfferId: trackedOfferId },
    });
    return { jobId: job.id, sourceOfferId, trackedOfferId, chainedOfferId };
  }

  // ---------------------------------------------------------------------
  // A. Malformed instants and out-of-range past-start versions
  // ---------------------------------------------------------------------
  it('02 §4: impossible instants and out-of-range past-start versions are UNKNOWN, never a SQL error', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const baseline = scope.baseline;

      // Regression: the shape regex accepts an impossible calendar date, so the
      // `timestamptz` cast used to raise SQLSTATE 22008 instead of yielding
      // UNKNOWN. The record is otherwise valid.
      const offerRecord = await seedValidOfferEvidence(pool, scope);
      expect(await evidenceIsValid(pool, offerRecord.offerId)).toBe(true);
      const validObservedAt = JSON.stringify(baseline.toISOString());
      for (const impossible of ['2026-02-30T12:00:00.000Z', '2026-99-99T99:99:99.999Z']) {
        await setRecoveryMember(
          pool, offerRecord.jobId, offerRecord.offerId,
          '{recovery,observedAt}', JSON.stringify(impossible),
        );
        await expectUnknown(pool, offerRecord.offerId, `observedAt ${impossible}`);
        await setRecoveryMember(
          pool, offerRecord.jobId, offerRecord.offerId, '{recovery,observedAt}', validObservedAt,
        );
        expect(await evidenceIsValid(pool, offerRecord.offerId), 'restored observedAt control')
          .toBe(true);
      }

      // The same two shapes on the past-start instant, plus a value outside the
      // shape entirely.
      const pastStart = await seedValidPastStartEvidence(pool, scope);
      expect(await evidenceIsValid(pool, pastStart.offerId)).toBe(true);
      const validPrevious = JSON.stringify(iso(baseline, -30 * MINUTE_MS));
      for (const previous of ['2026-02-30T12:00:00.000Z', 'not-a-date']) {
        await setRecoveryMember(
          pool, pastStart.jobId, pastStart.offerId,
          '{recovery,sources,0,previousScheduledAt}', JSON.stringify(previous),
        );
        await expectUnknown(pool, pastStart.offerId, `previousScheduledAt ${previous}`);
        await setRecoveryMember(
          pool, pastStart.jobId, pastStart.offerId,
          '{recovery,sources,0,previousScheduledAt}', validPrevious,
        );
        expect(await evidenceIsValid(pool, pastStart.offerId), 'restored previousScheduledAt control')
          .toBe(true);
      }

      // `jobVersion` is a positive int strictly below the job's locked version.
      // Zero, negative, fractional, int-overflow-sized and string forms all fail
      // closed without an `int` cast error.
      const versionCases: Array<{ label: string; json: string }> = [
        { label: '0', json: '0' },
        { label: '-1', json: '-1' },
        { label: '7.5', json: '7.5' },
        { label: '9999999999 (int overflow)', json: '9999999999' },
        { label: '"7" (string)', json: '"7"' },
      ];
      for (const entry of versionCases) {
        await setRecoveryMember(
          pool, pastStart.jobId, pastStart.offerId,
          '{recovery,sources,0,jobVersion}', entry.json,
        );
        await expectUnknown(pool, pastStart.offerId, `past-start jobVersion ${entry.label}`);
        await setRecoveryMember(
          pool, pastStart.jobId, pastStart.offerId, '{recovery,sources,0,jobVersion}', '2',
        );
        expect(await evidenceIsValid(pool, pastStart.offerId), 'restored jobVersion control')
          .toBe(true);
      }
    });
  });

  // ---------------------------------------------------------------------
  // B. References: missing, cross-job and cross-organization
  // ---------------------------------------------------------------------
  it('02 §4: missing, cross-job and cross-organization source references are UNKNOWN', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const baseline = scope.baseline;
      const otherStaffId = await insertUser(pool, scope.organizationId, 'STAFF', 'Referans yedek');
      const otherOrganizationId = await insertOrg(pool, 'Referans yabancı kurum');
      const foreignStaffId = await insertUser(pool, otherOrganizationId, 'STAFF', 'Yabancı personel');
      const foreignManagerId = await insertUser(pool, otherOrganizationId, 'MANAGER', 'Yabancı müdür');

      // Same organization, different job: the cited offer and the cited request
      // are otherwise perfectly valid rows, so only the job reference rejects
      // the citation.
      const otherJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: otherStaffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const otherJobOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: otherJob.id, assigneeUserId: otherStaffId,
        openedBy: scope.managerId, openedAt: new Date(baseline.getTime() - 120 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
        state: 'WITHDRAWN', closedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
        closedBy: scope.managerId, closeReason: 'REASSIGNED',
      });
      const otherJobRequestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: otherJob.id, requestedBy: otherStaffId,
        requestedAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
        state: 'CLOSED', resolution: 'RESCHEDULED', resolvedBy: scope.managerId,
        resolvedAt: baseline,
      });

      // Another organization: the same shapes under a different tenant.
      const foreignJob = await insertJob(pool, {
        organizationId: otherOrganizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: foreignStaffId, createdBy: foreignManagerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const foreignOfferId = await insertOffer(pool, {
        organizationId: otherOrganizationId, jobCardId: foreignJob.id,
        assigneeUserId: foreignStaffId, openedBy: foreignManagerId,
        openedAt: new Date(baseline.getTime() - 120 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
        state: 'WITHDRAWN', closedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
        closedBy: foreignManagerId, closeReason: 'REASSIGNED',
      });
      const foreignRequestId = await insertChangeRequest(pool, {
        organizationId: otherOrganizationId, jobCardId: foreignJob.id,
        requestedBy: foreignStaffId, requestedAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
        state: 'CLOSED', resolution: 'RESCHEDULED', resolvedBy: foreignManagerId,
        resolvedAt: baseline,
      });

      const offerSource = (id: string) => ({
        kind: 'OFFER', role: 'INTERVENED', id, state: 'DECLINED',
      });
      const resolvedSource = (id: string) => ({
        kind: 'CHANGE_REQUEST', role: 'RESOLVED', id, resolution: 'RESCHEDULED',
      });

      const record = await seedValidOfferEvidence(pool, scope);
      const valid = await recoveryOf(pool, record.jobId, record.offerId);
      expect(await evidenceIsValid(pool, record.offerId)).toBe(true);

      const cases: Array<{ label: string; sources: unknown[] }> = [
        { label: 'OFFER source: no such offer', sources: [offerSource(randomUUID())] },
        {
          label: 'OFFER source: another job of the same organization',
          sources: [offerSource(otherJobOfferId)],
        },
        {
          label: 'CHANGE_REQUEST source: another job of the same organization',
          sources: [resolvedSource(otherJobRequestId)],
        },
        {
          label: 'CHANGE_REQUEST source: another organization',
          sources: [resolvedSource(foreignRequestId)],
        },
        {
          label: 'CHANGE_REQUEST source: no such request',
          sources: [resolvedSource(randomUUID())],
        },
      ];
      for (const entry of cases) {
        await replaceRecovery(pool, record.jobId, record.offerId, {
          v: 1, observedAt: baseline.toISOString(), sources: entry.sources,
        });
        await expectUnknown(pool, record.offerId, entry.label);
      }
      await replaceRecovery(pool, record.jobId, record.offerId, valid);
      expect(await evidenceIsValid(pool, record.offerId), 'restored reference control').toBe(true);

      // The same three references as a chain predecessor.
      const chained = await seedValidChainedEvidence(pool, scope);
      const validChain = await recoveryOf(pool, chained.jobId, chained.chainedOfferId) as
        Record<string, unknown>;
      expect(await evidenceIsValid(pool, chained.chainedOfferId)).toBe(true);
      const chainCases: Array<{ label: string; continuesOfferId: string }> = [
        { label: 'continuesOfferId: no such offer', continuesOfferId: randomUUID() },
        {
          label: 'continuesOfferId: another job of the same organization',
          continuesOfferId: otherJobOfferId,
        },
        {
          label: 'continuesOfferId: another organization',
          continuesOfferId: foreignOfferId,
        },
      ];
      for (const entry of chainCases) {
        await replaceRecovery(pool, chained.jobId, chained.chainedOfferId, {
          ...validChain, continuesOfferId: entry.continuesOfferId,
        });
        await expectUnknown(pool, chained.chainedOfferId, entry.label);
      }
      await replaceRecovery(pool, chained.jobId, chained.chainedOfferId, validChain);
      expect(await evidenceIsValid(pool, chained.chainedOfferId), 'restored chain control')
        .toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // C. continuesOfferId predecessor rules
  // ---------------------------------------------------------------------
  it('02 §4: a chained record fails closed when its predecessor changed or has two OPENED rows', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const chained = await seedValidChainedEvidence(pool, scope);
      expect(await evidenceIsValid(pool, chained.chainedOfferId)).toBe(true);

      const restorePredecessor = async () => {
        await pool.query(
          `UPDATE job_card_assignment_offers
              SET state = 'WITHDRAWN', close_reason = 'REASSIGNED', close_text = NULL,
                  closed_at = $2::timestamptz, closed_by = $3::uuid
            WHERE id = $1`,
          [chained.trackedOfferId, iso(scope.baseline, 30_000), scope.managerId],
        );
      };

      // A withdrawn predecessor for any reason other than a reassignment or a
      // reschedule is not a chain link.
      await pool.query(
        `UPDATE job_card_assignment_offers SET close_reason = 'CANCELLED' WHERE id = $1`,
        [chained.trackedOfferId],
      );
      await expectUnknown(pool, chained.chainedOfferId, 'predecessor close_reason CANCELLED');
      await restorePredecessor();
      expect(await evidenceIsValid(pool, chained.chainedOfferId), 'restored WITHDRAWN control')
        .toBe(true);

      // Neither is a predecessor that is no longer WITHDRAWN at all.
      await pool.query(
        `UPDATE job_card_assignment_offers
            SET state = 'DECLINED', close_reason = 'OTHER', close_text = 'Müşteri erteledi.',
                closed_at = $2::timestamptz, closed_by = $3::uuid
          WHERE id = $1`,
        [chained.trackedOfferId, iso(scope.baseline, 30_000), scope.staffId],
      );
      await expectUnknown(pool, chained.chainedOfferId, 'predecessor state DECLINED');
      await restorePredecessor();
      expect(await evidenceIsValid(pool, chained.chainedOfferId), 'restored WITHDRAWN control')
        .toBe(true);

      // Uniqueness is counted, never joined: a second OPENED row for the
      // predecessor makes the chain UNKNOWN at read time.
      await insertOpenedActivity(pool, {
        organizationId: scope.organizationId, jobCardId: chained.jobId,
        actorId: scope.managerId, offerId: chained.trackedOfferId,
        recovery: await recoveryOf(pool, chained.jobId, chained.trackedOfferId),
        createdAt: new Date(scope.baseline.getTime() + 10_000),
      });
      await expectUnknown(pool, chained.chainedOfferId, 'predecessor with two OPENED rows');
      expect((await openedActivities(pool, chained.jobId))
        .filter((row) => row.metadata?.offerId === chained.trackedOfferId)).toHaveLength(2);
    });
  });

  // ---------------------------------------------------------------------
  // D. A chained RESOLVED record with a different actor (03 §3a CTX-2)
  // ---------------------------------------------------------------------
  it('CTX-2: a chained RESOLVED record stays valid when a second manager reassigns', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const secondManagerId = await insertUser(pool, scope.organizationId, 'ADMIN', 'İkinci yönetici');
      const secondManager = actor(secondManagerId, scope.organizationId, 'ADMIN');
      const firstAssignee = await insertUser(pool, scope.organizationId, 'STAFF', 'İlk personel');
      const secondAssignee = await insertUser(pool, scope.organizationId, 'STAFF', 'İkinci personel');
      const thirdAssignee = await insertUser(pool, scope.organizationId, 'STAFF', 'Üçüncü personel');
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: firstAssignee, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      // An on-time, non-urgent OPEN offer keeps the job out of the OFFER queue,
      // so rule 1 can only cite the request this PATCH resolves.
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        assigneeUserId: firstAssignee, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
      });
      const requestId = await insertChangeRequest(pool, {
        organizationId: scope.organizationId, jobCardId: job.id,
        requestedBy: firstAssignee,
        requestedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
      });

      // M1 resolves the request and reassigns: rule 1 writes RESOLVED, and
      // `resolved_by` is M1 — the new offer's `opened_by`.
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        assignedTo: secondAssignee,
        scheduledAt: iso(scope.baseline, 360 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 420 * MINUTE_MS),
        changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
      });
      const trackedOfferId = (await latestOfferId(pool, job.id))!;
      const tracked = await recoveryOf(pool, job.id, trackedOfferId) as Record<string, unknown>;
      expect(tracked).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: requestId, resolution: 'RESCHEDULED',
        }],
      });
      expect(await evidenceIsValid(pool, trackedOfferId)).toBe(true);

      // M2 reassigns while that offer is still OPEN, on time and not urgent: the
      // new record continues the chain instead of re-deriving a source.
      scope.clock.now = new Date(scope.baseline.getTime() + MINUTE_MS);
      await scope.service.patch(secondManager, job.id, {
        expectedVersion: await readJobVersion(pool, job.id),
        assignedTo: thirdAssignee,
      });
      const chainedOfferId = (await latestOfferId(pool, job.id))!;
      expect(chainedOfferId).not.toBe(trackedOfferId);
      expect(await recoveryOf(pool, job.id, chainedOfferId)).toEqual({
        v: 1,
        continuesOfferId: trackedOfferId,
        observedAt: tracked.observedAt,
        sources: tracked.sources,
      });

      // The read-side RESOLVED rule would demand `resolved_by = opened_by` on an
      // unchained record. Here they differ by construction.
      const facts = (await pool.query<{ resolved_by: string; opened_by: string }>(
        `SELECT r.resolved_by, o.opened_by
           FROM job_card_change_requests r, job_card_assignment_offers o
          WHERE r.id = $1 AND o.id = $2`,
        [requestId, chainedOfferId],
      )).rows[0]!;
      expect(facts.resolved_by).toBe(scope.managerId);
      expect(facts.opened_by).toBe(secondManagerId);
      expect(facts.resolved_by).not.toBe(facts.opened_by);
      expect(await evidenceIsValid(pool, chainedOfferId)).toBe(true);

      // Dropping the chain turns it into an unchained RESOLVED record, which the
      // same read must reject because the resolver is not the new offer's opener.
      await pool.query(
        `UPDATE job_card_activity_logs
            SET metadata = metadata #- '{recovery,continuesOfferId}'
          WHERE job_card_id = $1 AND event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
            AND metadata ->> 'offerId' = $2`,
        [job.id, chainedOfferId],
      );
      expect(await recoveryOf(pool, job.id, chainedOfferId))
        .not.toHaveProperty('continuesOfferId');
      await expectUnknown(pool, chainedOfferId, 'unchained RESOLVED with a different resolver');
    });
  });

  // ---------------------------------------------------------------------
  // E1. Two managers reassign one queued job with the same expectedVersion
  // ---------------------------------------------------------------------
  it('03 §5: two managers reassigning one queued job: exactly one wins, one VERSION_CONFLICT', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const secondManagerId = await insertUser(pool, scope.organizationId, 'ADMIN', 'İkinci yönetici');
      const secondManager = actor(secondManagerId, scope.organizationId, 'ADMIN');
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      // A DECLINED latest offer is the active intervention queue membership that
      // makes the winner's new offer carry rule-1 evidence.
      const declinedOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        state: 'DECLINED', closedAt: new Date(scope.baseline.getTime() - 20 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER', closeText: 'Müşteri erteledi.',
      });
      const targetA = await insertUser(pool, scope.organizationId, 'STAFF', 'Hedef A');
      const targetB = await insertUser(pool, scope.organizationId, 'STAFF', 'Hedef B');

      const outcomes = await Promise.allSettled([
        scope.service.patch(scope.manager, job.id, {
          expectedVersion: job.version, assignedTo: targetA,
        }),
        scope.service.patch(secondManager, job.id, {
          expectedVersion: job.version, assignedTo: targetB,
        }),
      ]);
      const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
      const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason)
        .toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });

      // Exactly one new offer and exactly one OPENED activity, carrying valid
      // evidence for the state the locked snapshot saw.
      const offers = (await pool.query<{ id: string }>(
        'SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1',
        [job.id],
      )).rows;
      expect(offers).toHaveLength(2);
      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(newOfferId).not.toBe(declinedOfferId);
      const opened = await openedActivities(pool, job.id);
      expect(opened).toHaveLength(1);
      expect(opened[0]!.metadata?.offerId).toBe(newOfferId);
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'OFFER', role: 'INTERVENED', id: declinedOfferId, state: 'DECLINED',
        }],
      });
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);

      const persisted = (await pool.query<{ version: number; assigned_to: string }>(
        'SELECT version, assigned_to FROM job_cards WHERE id = $1', [job.id],
      )).rows[0]!;
      expect(Number(persisted.version)).toBe(job.version + 1);
      expect([targetA, targetB]).toContain(persisted.assigned_to);
    });
  });

  // ---------------------------------------------------------------------
  // E2. REOFFER while the identical request is still in flight
  // ---------------------------------------------------------------------
  it('03 §5: a live REOFFER claim returns ACTION_IN_PROGRESS and writes nothing', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const overdueOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 80 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() - 10 * MINUTE_MS),
      });
      const clientActionId = randomUUID();
      // The committed in-flight claim `runCriticalAction` reads as `processing`.
      await pool.query(
        `INSERT INTO processed_actions
           (organization_id, user_id, client_action_id, operation_key, request_hash, status)
         VALUES ($1, $2, $3, $4, $5, 'processing')`,
        [
          scope.organizationId, scope.managerId, clientActionId,
          `JOB_ASSIGNMENT_REOFFER:${job.id}`,
          reofferAssignmentRequestHash(job.id, job.version, null),
        ],
      );
      await expect(scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId, expectedVersion: job.version,
      })).rejects.toMatchObject({ code: 'ACTION_IN_PROGRESS', statusCode: 409 });

      // The rejected request wrote no offer, no OPENED fact and no version bump.
      expect((await pool.query('SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1',
        [job.id])).rows).toHaveLength(1);
      expect(await openedActivities(pool, job.id)).toEqual([]);
      expect(await readJobVersion(pool, job.id)).toBe(job.version);

      // The in-flight attempt released its claim (a rolled-back attempt leaves
      // no row); the identical request then commits exactly one evidence record.
      await pool.query(
        `DELETE FROM processed_actions
          WHERE organization_id = $1 AND user_id = $2 AND client_action_id = $3`,
        [scope.organizationId, scope.managerId, clientActionId],
      );
      const receipt = await scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId, expectedVersion: job.version,
      });
      const replay = await scope.service.reofferAssignment(scope.manager, job.id, {
        clientActionId, expectedVersion: job.version,
      });
      expect(replay).toEqual(receipt);

      const opened = await openedActivities(pool, job.id);
      expect(opened).toHaveLength(1);
      expect(opened[0]!.metadata?.offerId).toBe(receipt.offerId);
      expect(await recoveryOf(pool, job.id, receipt.offerId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: overdueOfferId, state: 'EXPIRED' }],
      });
      expect(await evidenceIsValid(pool, receipt.offerId)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // E3. A staff decline and a management PATCH on the same job
  // ---------------------------------------------------------------------
  it('03 §5: a staff decline and a stale management PATCH never both commit', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Devir yedek');
      const job = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const declinedOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: new Date(scope.baseline.getTime() - 60 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
      });

      // 1. Staff answers first: the lifecycle command commits version+1.
      const declined = await scope.service.declineAssignment(scope.staff, job.id, {
        clientActionId: randomUUID(),
        expectedVersion: job.version,
        reasonCode: 'OTHER',
        reasonText: 'Aynı saatte başka bir klinik ziyareti var.',
      });
      expect(declined).toMatchObject({ status: 'NEW', version: job.version + 1 });
      expect(await readJobVersion(pool, job.id)).toBe(job.version + 1);

      // 2. The stale management request loses the version fence and writes
      //    nothing at all: no offer, no OPENED fact, no evidence.
      await expect(scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version,
        assignedTo: replacementId,
      })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
      expect(await openedActivities(pool, job.id)).toEqual([]);
      expect((await pool.query('SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1',
        [job.id])).rows).toHaveLength(1);
      expect(await readJobVersion(pool, job.id)).toBe(job.version + 1);

      // 3. A current management request reads the committed DECLINED answer
      //    under the lock and records exactly that state as its source.
      await scope.service.patch(scope.manager, job.id, {
        expectedVersion: job.version + 1,
        assignedTo: replacementId,
      });
      const newOfferId = (await latestOfferId(pool, job.id))!;
      expect(newOfferId).not.toBe(declinedOfferId);
      expect(await recoveryOf(pool, job.id, newOfferId)).toEqual({
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{
          kind: 'OFFER', role: 'INTERVENED', id: declinedOfferId, state: 'DECLINED',
        }],
      });
      const opened = await openedActivities(pool, job.id);
      expect(opened).toHaveLength(1);
      expect(opened[0]!.metadata?.offerId).toBe(newOfferId);
      expect(await evidenceIsValid(pool, newOfferId)).toBe(true);
      // Never two OPENED facts for one offer, whatever the interleaving.
      const perOffer = new Map<string, number>();
      for (const row of opened) {
        const offerId = String(row.metadata?.offerId);
        perOffer.set(offerId, (perOffer.get(offerId) ?? 0) + 1);
      }
      expect([...perOffer.values()]).toEqual([1]);

      // 4. The same two commands started together: the version fence still
      //    admits exactly one, and the loser is the same 409.
      const racedJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: iso(scope.baseline, 300 * MINUTE_MS),
        scheduledEndsAt: iso(scope.baseline, 360 * MINUTE_MS),
      });
      // One shared pre-state both commands may legally act on: the offer is
      // OPEN and answerable (so the Staff decline passes its state guard) and
      // on-time urgent (so the management PATCH is a rule-1 intervention).
      const racedOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: racedJob.id,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() - 30 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 30 * MINUTE_MS),
        urgentReason: 'SHORT_NOTICE',
      });
      const race = await Promise.allSettled([
        scope.service.declineAssignment(scope.staff, racedJob.id, {
          clientActionId: randomUUID(),
          expectedVersion: racedJob.version,
          reasonCode: 'OTHER',
          reasonText: 'Aynı saatte başka bir klinik ziyareti var.',
        }),
        scope.service.patch(scope.manager, racedJob.id, {
          expectedVersion: racedJob.version,
          assignedTo: replacementId,
        }),
      ]);
      expect(race.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const loser = race.find((outcome) => outcome.status === 'rejected') as PromiseRejectedResult;
      expect(loser.reason).toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
      expect(await readJobVersion(pool, racedJob.id)).toBe(racedJob.version + 1);
      const racedOffers = (await pool.query<{ id: string }>(
        'SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1',
        [racedJob.id],
      )).rows;
      const racedOpened = await openedActivities(pool, racedJob.id);
      if (race[1]!.status === 'fulfilled') {
        // The manager won: one replacement offer carrying valid evidence that
        // names the urgent offer it withdrew.
        expect(racedOffers).toHaveLength(2);
        expect(racedOpened).toHaveLength(1);
        const racedNewOfferId = (await latestOfferId(pool, racedJob.id))!;
        expect(racedOpened[0]!.metadata?.offerId).toBe(racedNewOfferId);
        expect(await recoveryOf(pool, racedJob.id, racedNewOfferId)).toEqual({
          v: 1,
          observedAt: scope.baseline.toISOString(),
          sources: [{
            kind: 'OFFER', role: 'INTERVENED', id: racedOfferId, state: 'OPEN_URGENT',
          }],
        });
        expect(await evidenceIsValid(pool, racedNewOfferId)).toBe(true);
      } else {
        // Staff won: the answer closed the only offer and opened nothing.
        expect(racedOffers).toHaveLength(1);
        expect(racedOffers[0]!.id).toBe(racedOfferId);
        expect(racedOpened).toEqual([]);
      }
    });
  });

  // =====================================================================
  // RESCUE-005/C 11 §1 (P2-01) and §2 (P2-02)
  //
  // 11 §1: the OFFER source is checked against its own row (state) and against
  // the canonical `(opened_at, id)` order (immediate predecessor). 11 §2: the
  // effective state and the "still answerable" fact are snapshot facts the
  // snapshot SQL computes with the same microsecond comparison as
  // `assignmentOfferNeedsActionSql`. Every negative below is otherwise a fully
  // valid record naming a real UUID, so only the named rule can make it
  // UNKNOWN.
  // =====================================================================

  type RuleOneSource = {
    openedAt: Date;
    acceptanceDueAt: Date;
    state: OfferState;
    urgentReason?: 'SHORT_NOTICE' | 'START_PASSED' | null;
    closedAt?: Date | null;
    closedBy?: string | null;
    closeReason?: string | null;
  };

  type RuleOneCase = {
    label: string;
    source: RuleOneSource;
    metadataState: string;
    /** An extra offer that sorts after the source and before the new offer. */
    between?: { openedAt: Date; state: 'DECLINED' | 'RELEASED' } | null;
    /** The new offer's `opened_at`; defaults to 10 minutes after `observedAt`. */
    newOfferOpenedAt?: Date;
    observedAt: Date;
  };

  /** One job: the cited source offer, an optional intervening offer, the new offer. */
  async function seedRuleOneCase(pool: Pool, scope: Scope, input: RuleOneCase): Promise<{
    jobId: string; sourceOfferId: string; offerId: string;
  }> {
    const window = futureWindow(scope);
    const job = await insertJob(pool, {
      organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
      assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
      scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
    });
    const sourceOfferId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId, openedAt: input.source.openedAt,
      acceptanceDueAt: input.source.acceptanceDueAt,
      state: input.source.state,
      urgentReason: input.source.urgentReason ?? null,
      closedAt: input.source.closedAt ?? null,
      // 065 closure CHECK: EXPIRED is the clock-only system close and owns no
      // closing actor; every other closed state names one.
      closedBy: input.source.closedBy !== undefined
        ? input.source.closedBy
        : input.source.state === 'EXPIRED' ? null : scope.staffId,
      closeReason: input.source.closeReason ?? null,
      // DECLINED/RELEASED own a mandatory text; ACCEPTED/EXPIRED/WITHDRAWN
      // must state none.
      closeText: input.source.state === 'DECLINED' || input.source.state === 'RELEASED'
        ? 'Fixture cevabı.'
        : null,
    });
    if (input.between) {
      await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
        openedBy: scope.managerId, openedAt: input.between.openedAt,
        acceptanceDueAt: new Date(input.between.openedAt.getTime() + 60 * MINUTE_MS),
        state: input.between.state, openedReason: 'REASSIGN',
        closedAt: new Date(input.between.openedAt.getTime() + MINUTE_MS),
        closedBy: scope.managerId, closeReason: 'OTHER',
        closeText: 'Ara teklif cevabı.',
      });
    }
    const offerId = await insertOffer(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, assigneeUserId: scope.staffId,
      openedBy: scope.managerId,
      openedAt: input.newOfferOpenedAt ?? new Date(input.observedAt.getTime() + 10 * MINUTE_MS),
      acceptanceDueAt: new Date(input.observedAt.getTime() + 70 * MINUTE_MS),
      openedReason: 'REASSIGN',
    });
    await insertOpenedActivity(pool, {
      organizationId: scope.organizationId, jobCardId: job.id, actorId: scope.managerId, offerId,
      recovery: {
        v: 1,
        observedAt: input.observedAt.toISOString(),
        sources: [{
          kind: 'OFFER', role: 'INTERVENED', id: sourceOfferId, state: input.metadataState,
        }],
      },
    });
    return { jobId: job.id, sourceOfferId, offerId };
  }

  it('11 §1 (P2-01): the OFFER source must match its own row and the canonical predecessor', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const baseline = scope.baseline;
      const observedAt = baseline;
      const earlier = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const answeredAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const betweenAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const futureDue = new Date(baseline.getTime() + 60 * MINUTE_MS);
      const pastDue = new Date(baseline.getTime() - MINUTE_MS);
      // A regressed clock (03 §2 PRE-1) legitimately leaves the cited source
      // opened after `observedAt`; 11 §1 explicitly does not require
      // `opened_at <= observedAt`.
      const regressedOpened = new Date(baseline.getTime() + 10 * MINUTE_MS);

      const declined: RuleOneSource = {
        openedAt: earlier, acceptanceDueAt: futureDue, state: 'DECLINED',
        closedAt: answeredAt, closeReason: 'OTHER',
      };
      const released: RuleOneSource = {
        openedAt: earlier, acceptanceDueAt: futureDue, state: 'RELEASED',
        closedAt: answeredAt, closeReason: 'ON_LEAVE',
      };
      const withdrawnReassigned = (
        overrides: Partial<RuleOneSource> = {},
      ): RuleOneSource => ({
        openedAt: earlier, acceptanceDueAt: futureDue, state: 'WITHDRAWN',
        urgentReason: 'SHORT_NOTICE', closedAt: observedAt, closeReason: 'REASSIGNED',
        ...overrides,
      });

      const validCases: RuleOneCase[] = [
        { label: 'DECLINED', source: declined, metadataState: 'DECLINED', observedAt },
        { label: 'RELEASED', source: released, metadataState: 'RELEASED', observedAt },
        {
          label: 'persistent EXPIRED',
          source: {
            openedAt: earlier, acceptanceDueAt: pastDue, state: 'EXPIRED', closedAt: answeredAt,
          },
          metadataState: 'EXPIRED', observedAt,
        },
        {
          label: 'effective expiry withdrawn by this PATCH',
          source: withdrawnReassigned({ acceptanceDueAt: pastDue, closeReason: 'RESCHEDULED' }),
          metadataState: 'EXPIRED', observedAt,
        },
        { label: 'OPEN_URGENT', source: withdrawnReassigned(), metadataState: 'OPEN_URGENT', observedAt },
        {
          label: 'WITHDRAWN_PLANNED_WINDOW_PASSED',
          source: {
            openedAt: earlier, acceptanceDueAt: futureDue, state: 'WITHDRAWN',
            closedAt: answeredAt, closeReason: 'PLANNED_WINDOW_PASSED',
          },
          metadataState: 'WITHDRAWN_PLANNED_WINDOW_PASSED', observedAt,
        },
        {
          label: 'regressed clock: the DECLINED source opened after observedAt',
          source: { ...declined, openedAt: regressedOpened, acceptanceDueAt: futureDue },
          metadataState: 'DECLINED', observedAt,
          newOfferOpenedAt: new Date(regressedOpened.getTime() + MINUTE_MS),
        },
        {
          label: 'regressed clock: the withdrawn OPEN_URGENT source closed at observedAt',
          source: withdrawnReassigned({ openedAt: regressedOpened }),
          metadataState: 'OPEN_URGENT', observedAt,
          newOfferOpenedAt: new Date(regressedOpened.getTime() + MINUTE_MS),
        },
      ];

      const invalidCases: RuleOneCase[] = [
        {
          label: 'DECLINED metadata for a real ACCEPTED source',
          source: {
            openedAt: earlier, acceptanceDueAt: futureDue, state: 'ACCEPTED', closedAt: answeredAt,
          },
          metadataState: 'DECLINED', observedAt,
        },
        {
          label: 'DECLINED metadata for a real RELEASED source',
          source: released, metadataState: 'DECLINED', observedAt,
        },
        {
          label: 'EXPIRED metadata for a real ACCEPTED source',
          source: {
            openedAt: earlier, acceptanceDueAt: pastDue, state: 'ACCEPTED', closedAt: answeredAt,
          },
          metadataState: 'EXPIRED', observedAt,
        },
        {
          label: 'PLANNED_WINDOW_PASSED metadata for a reassignment withdrawal',
          source: {
            openedAt: earlier, acceptanceDueAt: futureDue, state: 'WITHDRAWN',
            closedAt: answeredAt, closeReason: 'REASSIGNED',
          },
          metadataState: 'WITHDRAWN_PLANNED_WINDOW_PASSED', observedAt,
        },
        {
          label: 'another offer between the source and the new offer',
          source: declined, metadataState: 'DECLINED', observedAt,
          between: { openedAt: betweenAt, state: 'DECLINED' },
        },
        {
          label: 'OPEN_URGENT with closed_at before observedAt',
          source: withdrawnReassigned({ closedAt: new Date(baseline.getTime() - MINUTE_MS) }),
          metadataState: 'OPEN_URGENT', observedAt,
        },
        {
          label: 'OPEN_URGENT with a NULL urgent_reason',
          source: withdrawnReassigned({ urgentReason: null }),
          metadataState: 'OPEN_URGENT', observedAt,
        },
        {
          label: 'OPEN_URGENT whose deadline is not after observedAt',
          source: withdrawnReassigned({ acceptanceDueAt: observedAt }),
          metadataState: 'OPEN_URGENT', observedAt,
        },
        {
          label: 'EXPIRED withdrawn while its deadline is still in the future',
          source: withdrawnReassigned({ acceptanceDueAt: futureDue }),
          metadataState: 'EXPIRED', observedAt,
        },
        {
          label: 'EXPIRED metadata for a cancelled withdrawal',
          source: withdrawnReassigned({
            acceptanceDueAt: pastDue, closeReason: 'CANCELLED',
          }),
          metadataState: 'EXPIRED', observedAt,
        },
      ];

      for (const entry of validCases) {
        const seeded = await seedRuleOneCase(pool, scope, entry);
        expect(await evidenceIsValid(pool, seeded.offerId), `${entry.label} must read as valid`)
          .toBe(true);
      }
      for (const entry of invalidCases) {
        const seeded = await seedRuleOneCase(pool, scope, entry);
        await expectUnknown(pool, seeded.offerId, entry.label);
      }
    });
  });

  it('11 §1 (P2-01): a chained record must cite the immediate canonical predecessor', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const chained = await seedValidChainedEvidence(pool, scope);
      expect(await evidenceIsValid(pool, chained.chainedOfferId)).toBe(true);

      // The chain's predecessor opened at the baseline; the new offer at
      // baseline + 1 minute. An offer that sorts strictly between them breaks
      // the "immediate predecessor" guarantee of the cited link.
      const betweenId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: chained.jobId,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() + 30_000),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 90_000),
        openedReason: 'REASSIGN', state: 'WITHDRAWN',
        closedAt: new Date(scope.baseline.getTime() + 45_000),
        closedBy: scope.managerId, closeReason: 'REASSIGNED',
      });
      await expectUnknown(
        pool, chained.chainedOfferId, 'another offer between predecessor and new offer',
      );
      await pool.query('DELETE FROM job_card_assignment_offers WHERE id = $1', [betweenId]);
      expect(await evidenceIsValid(pool, chained.chainedOfferId), 'restored chain control')
        .toBe(true);

      // An unchained record whose cited source is not the immediate
      // predecessor is equally UNKNOWN: the DECLINED row itself is valid and
      // strictly earlier, only its canonical position is wrong.
      const source = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: chained.jobId,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(scope.baseline.getTime() - 120 * MINUTE_MS),
        acceptanceDueAt: new Date(scope.baseline.getTime() + 60 * MINUTE_MS),
        openedReason: 'CREATE', state: 'DECLINED',
        closedAt: new Date(scope.baseline.getTime() - 90 * MINUTE_MS),
        closedBy: scope.staffId, closeReason: 'OTHER',
        closeText: 'Kaynak teklif cevaplandı.',
      });
      const lastOfferId = (await latestOfferId(pool, chained.jobId))!;
      await replaceRecovery(pool, chained.jobId, lastOfferId, {
        v: 1,
        observedAt: scope.baseline.toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: source, state: 'DECLINED' }],
      });
      await expectUnknown(pool, lastOfferId, 'unchained source that is not the immediate predecessor');
    });
  });

  it('11 §2 (P2-02): sub-millisecond deadlines use the snapshot SQL comparison', async () => {
    await withSchema(async (pool) => {
      const scope = await createScope(pool);
      const window = futureWindow(scope);
      const baseline = scope.baseline;
      // PostgreSQL stores microseconds; a JS `Date` cannot. `due` is 500 µs
      // after `requestTime`, so the queue predicate (microseconds) still sees an
      // answerable OPEN offer while the JS comparison (milliseconds) sees a tie.
      const dueText = baseline.toISOString().replace(/Z$/, '500Z');
      const truncatedDue = new Date(dueText);
      expect(truncatedDue.getTime(), 'the JS Date truncates the microseconds')
        .toBe(baseline.getTime());

      // 1. An urgent OPEN offer past the JS-visible millisecond tie is still
      //    OPEN_URGENT at the decision instant: the PATCH writes that fact and
      //    the record validates against the withdrawn row.
      const replacementId = await insertUser(pool, scope.organizationId, 'STAFF', 'Alt ms yedek');
      const urgentJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const urgentOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: urgentJob.id,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
        urgentReason: 'SHORT_NOTICE',
      });
      await pool.query(
        `UPDATE job_card_assignment_offers SET acceptance_due_at = $2::timestamptz
          WHERE id = $1`,
        [urgentOfferId, dueText],
      );

      await scope.service.patch(scope.manager, urgentJob.id, {
        expectedVersion: urgentJob.version, assignedTo: replacementId,
      });
      const urgentNewOfferId = (await latestOfferId(pool, urgentJob.id))!;
      expect(await recoveryOf(pool, urgentJob.id, urgentNewOfferId)).toEqual({
        v: 1,
        observedAt: baseline.toISOString(),
        sources: [{
          kind: 'OFFER', role: 'INTERVENED', id: urgentOfferId, state: 'OPEN_URGENT',
        }],
      });
      expect(await evidenceIsValid(pool, urgentNewOfferId)).toBe(true);

      // 2. A normal OPEN offer in the same sub-millisecond situation is still
      //    answerable: REOFFER returns its established 409 and writes nothing.
      const normalJob = await insertJob(pool, {
        organizationId: scope.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: scope.staffId, createdBy: scope.managerId, customerId: scope.customerId,
        scheduledAt: window.scheduledAt, scheduledEndsAt: window.scheduledEndsAt,
      });
      const normalOfferId = await insertOffer(pool, {
        organizationId: scope.organizationId, jobCardId: normalJob.id,
        assigneeUserId: scope.staffId, openedBy: scope.managerId,
        openedAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
        acceptanceDueAt: new Date(baseline.getTime() + 60 * MINUTE_MS),
      });
      await pool.query(
        `UPDATE job_card_assignment_offers SET acceptance_due_at = $2::timestamptz
          WHERE id = $1`,
        [normalOfferId, dueText],
      );
      const offersBefore = (await pool.query(
        'SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1', [normalJob.id],
      )).rows.length;
      const activityBefore = (await pool.query(
        'SELECT id FROM job_card_activity_logs WHERE job_card_id = $1', [normalJob.id],
      )).rows.length;

      await expect(scope.service.reofferAssignment(scope.manager, normalJob.id, {
        clientActionId: randomUUID(), expectedVersion: normalJob.version,
      })).rejects.toMatchObject({
        code: 'ASSIGNMENT_OFFER_ALREADY_OPEN', statusCode: 409,
      });

      expect(await latestOfferId(pool, normalJob.id)).toBe(normalOfferId);
      expect((await pool.query(
        'SELECT id FROM job_card_assignment_offers WHERE job_card_id = $1', [normalJob.id],
      )).rows.length).toBe(offersBefore);
      expect((await pool.query(
        'SELECT id FROM job_card_activity_logs WHERE job_card_id = $1', [normalJob.id],
      )).rows.length).toBe(activityBefore);
      expect(await readJobVersion(pool, normalJob.id)).toBe(normalJob.version);
      const untouched = (await pool.query<{
        state: string; has_sub_ms: boolean; unchanged: boolean;
      }>(
        `SELECT state,
                acceptance_due_at > date_trunc('millisecond', acceptance_due_at)
                  AS has_sub_ms,
                acceptance_due_at = $2::timestamptz AS unchanged
           FROM job_card_assignment_offers WHERE id = $1`,
        [normalOfferId, dueText],
      )).rows[0]!;
      expect(untouched.state).toBe('OPEN');
      // The stored microsecond precision survived the rejected command.
      expect(untouched.has_sub_ms).toBe(true);
      expect(untouched.unchanged).toBe(true);
    });
  });
});
