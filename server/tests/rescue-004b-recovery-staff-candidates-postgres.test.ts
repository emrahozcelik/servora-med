import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import type { AppError } from '../src/errors/index.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type {
  JobCardActor,
  JobCardStatus,
  JobCardType,
  RecoveryStaffCandidatesResponse,
} from '../src/modules/job-cards/types.js';
import type { RealtimeEventPublisher } from '../src/modules/realtime/event-bus.js';
import type { RealtimeEventRecord } from '../src/modules/realtime/types.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, readDbBaseline } from './support/db-clock-baseline.js';

/**
 * RESCUE-004/B — fixed-appointment Staff candidate preview.
 *
 * `GET /api/job-cards/:id/recovery-staff-candidates` lets management see who
 * could take over the job's stored customer appointment. The preview is
 * read-only, reuses the canonical SCH-001 occupancy reader (including the
 * RESCUE-004/A released reservation and the optional Calendar contribution)
 * and never exposes the conflicting record text.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const CALENDAR_OFF = { enabled: false, reminderLeadMinutes: 30 } as const;
const CALENDAR_ON = { enabled: true, reminderLeadMinutes: 30 } as const;

async function withSchema(run: (pool: Pool) => Promise<void>): Promise<void> {
  const adminPool = new Pool({ connectionString: databaseUrl });
  const schema = `rescue004b_${randomUUID().replaceAll('-', '')}`;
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

type Seed = {
  organizationId: string;
  manager: JobCardActor;
  admin: JobCardActor;
  currentAssignee: JobCardActor;
  availableStaff: JobCardActor;
  conflictStaff: JobCardActor;
  inactiveStaff: JobCardActor;
  customerId: string;
  foreignOrganizationId: string;
  foreignManager: JobCardActor;
  foreignStaff: JobCardActor;
};

async function insertUser(
  pool: Pool,
  organizationId: string,
  role: 'ADMIN' | 'MANAGER' | 'STAFF',
  name: string,
  isActive = true,
): Promise<JobCardActor> {
  return {
    id: (await pool.query<{ id: string }>(
      `INSERT INTO users (organization_id, name, email, password_hash, role, is_active)
       VALUES ($1, $2, $3, 'test-hash', $4, $5) RETURNING id`,
      [organizationId, name, `${randomUUID()}@rescue004b.local`, role, isActive],
    )).rows[0]!.id,
    organizationId,
    role,
  };
}

async function seedOrganization(pool: Pool, label: string): Promise<Seed> {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [`RESCUE-004/B ${label}`],
  )).rows[0]!.id;
  const customerId = (await pool.query<{ id: string }>(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1, $2, 'clinic', 'active') RETURNING id`,
    [organizationId, `Klinik ${label}`],
  )).rows[0]!.id;
  const foreignOrganizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone)
     VALUES ($1, 'Europe/Istanbul') RETURNING id`,
    [`RESCUE-004/B foreign ${label}`],
  )).rows[0]!.id;
  return {
    organizationId,
    manager: await insertUser(pool, organizationId, 'MANAGER', `${label} Müdür`),
    admin: await insertUser(pool, organizationId, 'ADMIN', `${label} Yönetici`),
    currentAssignee: await insertUser(pool, organizationId, 'STAFF', `${label} Mevcut Personel`),
    availableStaff: await insertUser(pool, organizationId, 'STAFF', `${label} Boş Personel`),
    conflictStaff: await insertUser(pool, organizationId, 'STAFF', `${label} Dolu Personel`),
    inactiveStaff: await insertUser(pool, organizationId, 'STAFF', `${label} Pasif Personel`, false),
    customerId,
    foreignOrganizationId,
    foreignManager: await insertUser(pool, foreignOrganizationId, 'MANAGER', `${label} Yabancı Müdür`),
    foreignStaff: await insertUser(pool, foreignOrganizationId, 'STAFF', `${label} Yabancı Personel`),
  };
}

function buildService(
  pool: Pool,
  clock: { now: Date },
  options: {
    calendar?: typeof CALENDAR_OFF | typeof CALENDAR_ON;
  } = {},
) {
  const published: RealtimeEventRecord[] = [];
  const publisher: RealtimeEventPublisher = { publish: (event) => published.push(event) };
  const service = new JobCardService(
    new PostgresJobCardRepository(pool),
    () => clock.now,
    publisher,
    { enabled: false },
    { enabled: false },
    options.calendar ?? CALENDAR_OFF,
    {},
    { enabled: true },
  );
  return { service, published };
}

async function insertJob(pool: Pool, input: {
  organizationId: string;
  type: JobCardType;
  status: JobCardStatus;
  assignedTo: string;
  createdBy: string;
  title?: string;
  scheduledAt: string;
  scheduledEndsAt: string | null;
}) {
  const accepted = ['ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED',
    'COMPLETED', 'CANCELLED', 'INVALIDATED'].includes(input.status);
  const started = ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED']
    .includes(input.status);
  const completed = ['WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'].includes(input.status);
  const cancelled = input.status === 'CANCELLED';
  const invalidated = input.status === 'INVALIDATED';
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, status, title, assigned_to, created_by,
        accepted_at, accepted_by, started_at,
        staff_completed_at, staff_completed_by,
        manager_approved_at, manager_approved_by,
        cancelled_at, cancelled_by, cancel_reason,
        invalidated_at, invalidated_by, invalidation_reason_code,
        scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1, $2, $3, $4, $5, $6,
             $7::timestamptz, $8::uuid, $9::timestamptz,
             $10::timestamptz, $11::uuid,
             $12::timestamptz, $13::uuid,
             $14::timestamptz, $15::uuid, $16,
             $17::timestamptz, $18::uuid, $19,
             $20::timestamptz, $21::timestamptz, $22)
     RETURNING id`,
    [
      input.organizationId, input.type, input.status,
      input.title ?? `Fixture ${input.type} ${input.status}`,
      input.assignedTo, input.createdBy,
      accepted ? '2026-01-01T08:00:00.000Z' : null,
      accepted ? input.assignedTo : null,
      started ? '2026-01-01T09:00:00.000Z' : null,
      completed ? '2026-01-01T10:00:00.000Z' : null,
      completed ? input.assignedTo : null,
      input.status === 'COMPLETED' ? '2026-01-01T11:00:00.000Z' : null,
      input.status === 'COMPLETED' ? input.createdBy : null,
      cancelled ? '2026-01-01T11:00:00.000Z' : null,
      cancelled ? input.createdBy : null,
      cancelled ? 'Tedarikçi iptali' : null,
      invalidated ? '2026-01-01T11:00:00.000Z' : null,
      invalidated ? input.createdBy : null,
      invalidated ? 'OTHER' : null,
      input.scheduledAt, input.scheduledEndsAt,
      input.type === 'SALES_MEETING' ? 'SALES_MEETING' : null,
    ],
  )).rows[0]!;
}

async function insertOffer(pool: Pool, input: {
  organizationId: string;
  jobCardId: string;
  assigneeUserId: string;
  openedBy: string;
  openedAt: Date;
  state: 'OPEN' | 'DECLINED' | 'RELEASED';
}) {
  const closed = input.state !== 'OPEN';
  return (await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
        opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
     VALUES ($1, $2, $3, $4, 'CREATE', $5, $6, $7, $8::timestamptz, $9::uuid,
             $10, $11)
     RETURNING id`,
    [
      input.organizationId, input.jobCardId, input.assigneeUserId,
      input.openedAt, input.openedBy,
      new Date(input.openedAt.valueOf() + 10 * MINUTE_MS),
      input.state,
      closed ? input.openedAt : null,
      closed ? input.assigneeUserId : null,
      closed ? 'OTHER' : null,
      closed ? 'Neden açıklaması' : null,
    ],
  )).rows[0]!.id;
}

async function insertManualEvent(pool: Pool, input: {
  organizationId: string;
  assignedUserId: string;
  createdBy: string;
  title?: string;
  startsAt: string;
  endsAt: string;
}) {
  return (await pool.query<{ id: string }>(
    `INSERT INTO calendar_events
       (organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
        created_by, updated_by)
     VALUES ($1, $2, $3, $4, $5, 'Europe/Istanbul', $6, $6) RETURNING id`,
    [
      input.organizationId, input.assignedUserId,
      input.title ?? 'Manuel takvim kaydı', input.startsAt, input.endsAt,
      input.createdBy,
    ],
  )).rows[0]!.id;
}

function iso(base: Date, deltaMs: number): string {
  return new Date(base.valueOf() + deltaMs).toISOString();
}

async function rejectionOf(work: () => Promise<unknown>): Promise<AppError> {
  try {
    await work();
  } catch (caught) {
    return caught as AppError;
  }
  throw new Error('Expected promise to reject');
}

function candidateIds(response: RecoveryStaffCandidatesResponse) {
  return response.items.map((item) => item.id);
}

function candidateAvailability(
  response: RecoveryStaffCandidatesResponse,
  userId: string,
): string | undefined {
  return response.items.find((item) => item.id === userId)?.availability;
}

async function countRows(pool: Pool, sql: string, values: unknown[]): Promise<number> {
  return Number((await pool.query<{ n: string }>(sql, values)).rows[0]!.n);
}

describe.skipIf(!databaseUrl)('RESCUE-004/B recovery staff candidates', () => {
  it('authorizes management only, before any job lookup', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'auth');
      const { service } = buildService(pool, { now: new Date() });
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: '2027-01-05T08:00:00.000Z',
        scheduledEndsAt: '2027-01-05T09:00:00.000Z',
      });

      // STAFF is rejected with 403 before the JobCard is even resolved: an
      // unknown id must not turn into 404 for this role.
      for (const jobCardId of [job.id, randomUUID()]) {
        const error = await rejectionOf(() => service.listRecoveryStaffCandidates(
          seed.currentAssignee,
          jobCardId,
          { limit: 25, offset: 0 },
        ));
        expect(error).toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      }

      // Both management roles can read the preview.
      for (const actor of [seed.manager, seed.admin]) {
        const response = await service.listRecoveryStaffCandidates(actor, job.id, { limit: 25, offset: 0 });
        expect(response.jobCardId).toBe(job.id);
      }
    });
  });

  it('conceals cross-organization and unknown jobs', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'scope');
      const { service } = buildService(pool, { now: new Date() });
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: '2027-01-05T08:00:00.000Z',
        scheduledEndsAt: '2027-01-05T09:00:00.000Z',
      });

      for (const jobCardId of [randomUUID(), job.id]) {
        const error = await rejectionOf(() => service.listRecoveryStaffCandidates(
          seed.foreignManager,
          jobCardId,
          { limit: 25, offset: 0 },
        ));
        expect(error).toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
      }
    });
  });

  it('lists only active assignable same-org Staff, excluding the current assignee', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'roster');
      const { service } = buildService(pool, { now: new Date() });
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'PRODUCT_DELIVERY', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: '2027-01-05T08:00:00.000Z',
        scheduledEndsAt: '2027-01-05T08:30:00.000Z',
      });

      const response = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 25, offset: 0 },
      );

      expect(candidateIds(response)).toEqual(expect.arrayContaining([
        seed.availableStaff.id, seed.conflictStaff.id,
      ]));
      // Current assignee, inactive Staff, management roles and other-org Staff
      // are not candidates.
      for (const excluded of [
        seed.currentAssignee.id, seed.inactiveStaff.id,
        seed.manager.id, seed.admin.id, seed.foreignStaff.id,
      ]) {
        expect(candidateIds(response)).not.toContain(excluded);
      }
      expect(response).toMatchObject({
        jobCardId: job.id,
        jobVersion: 1,
        scheduledAt: '2027-01-05T08:00:00.000Z',
        scheduledEndsAt: '2027-01-05T08:30:00.000Z',
        limit: 25,
        offset: 0,
        hasMore: false,
      });
      expect(response.items.every((item) => item.availability === 'AVAILABLE')).toBe(true);
      expect(response.items.every((item) => Object.keys(item).sort().join(',')
        === 'availability,id,name')).toBe(true);
    });
  });

  it('accepts an ACCEPTED pre-start card and rejects missing, non-on-site, started and terminal intervals', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'eligibility');
      const { service } = buildService(pool, { now: new Date() });
      const base = {
        organizationId: seed.organizationId,
        assignedTo: seed.currentAssignee.id,
        createdBy: seed.manager.id,
        scheduledAt: '2027-01-05T08:00:00.000Z',
      };

      const accepted = await insertJob(pool, {
        ...base, type: 'SALES_MEETING', status: 'ACCEPTED',
        scheduledEndsAt: '2027-01-05T09:00:00.000Z',
      });
      const acceptedResponse = await service.listRecoveryStaffCandidates(
        seed.manager, accepted.id, { limit: 25, offset: 0 },
      );
      expect(acceptedResponse.scheduledEndsAt).toBe('2027-01-05T09:00:00.000Z');

      const missingEnd = await insertJob(pool, {
        ...base, type: 'SALES_MEETING', status: 'NEW', scheduledEndsAt: null,
      });
      const generalTask = await insertJob(pool, {
        ...base, type: 'GENERAL_TASK', status: 'NEW',
        scheduledEndsAt: '2027-01-05T09:00:00.000Z',
      });
      const started = await insertJob(pool, {
        ...base, type: 'PRODUCT_DELIVERY', status: 'IN_PROGRESS',
        scheduledEndsAt: '2027-01-05T08:30:00.000Z',
      });
      const cancelled = await insertJob(pool, {
        ...base, type: 'PRODUCT_DELIVERY', status: 'CANCELLED',
        scheduledEndsAt: '2027-01-05T08:30:00.000Z',
      });

      for (const jobCardId of [missingEnd.id, generalTask.id, started.id, cancelled.id]) {
        const error = await rejectionOf(() => service.listRecoveryStaffCandidates(
          seed.manager, jobCardId, { limit: 25, offset: 0 },
        ));
        expect(error).toMatchObject({ code: 'JOB_NOT_EDITABLE', statusCode: 409 });
      }
    });
  });

  it('projects canonical occupancy, the released reservation and half-open boundaries', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'occupancy');
      const clock = { now: new Date() };
      const { service } = buildService(pool, clock);
      const baseline = await readDbBaseline(pool);
      const appointmentStart = iso(baseline, 2 * DAY_MS + 2 * HOUR_MS);
      const appointmentEnd = iso(baseline, 2 * DAY_MS + 3 * HOUR_MS);
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
      });

      // Overlapping active job keeps the candidate busy; the stored conflict
      // title must never reach the preview payload.
      const secretTitle = 'Gizli çakışma başlığı 004b';
      await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.conflictStaff.id, createdBy: seed.manager.id,
        title: secretTitle,
        scheduledAt: iso(baseline, 2 * DAY_MS + 2 * HOUR_MS + 15 * MINUTE_MS),
        scheduledEndsAt: iso(baseline, 2 * DAY_MS + 2 * HOUR_MS + 45 * MINUTE_MS),
      });

      // Touching at the boundary is not an overlap (half-open intervals).
      const boundaryStaff = await insertUser(pool, seed.organizationId, 'STAFF', 'Sınır Personel');
      await insertJob(pool, {
        organizationId: seed.organizationId, type: 'PRODUCT_DELIVERY', status: 'IN_PROGRESS',
        assignedTo: boundaryStaff.id, createdBy: seed.manager.id,
        scheduledAt: iso(baseline, 2 * DAY_MS + HOUR_MS),
        scheduledEndsAt: appointmentStart,
      });

      // RESCUE-004/A: both refusal states release the Staff interval when the
      // newest offer belongs to the current assignee.
      const releasedStaffIds: string[] = [];
      for (const state of ['DECLINED', 'RELEASED'] as const) {
        const releasedStaff = await insertUser(
          pool, seed.organizationId, 'STAFF', `Serbest Personel ${state}`,
        );
        const releasedJob = await insertJob(pool, {
          organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
          assignedTo: releasedStaff.id, createdBy: seed.manager.id,
          scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
        });
        await insertOffer(pool, {
          organizationId: seed.organizationId, jobCardId: releasedJob.id,
          assigneeUserId: releasedStaff.id, openedBy: seed.manager.id,
          openedAt: new Date(Date.parse(appointmentStart) - HOUR_MS), state,
        });
        releasedStaffIds.push(releasedStaff.id);
      }

      // An urgent, still-answerable OPEN offer keeps the interval occupied.
      const openOfferStaff = await insertUser(pool, seed.organizationId, 'STAFF', 'Açık Teklif Personel');
      const openJob = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: openOfferStaff.id, createdBy: seed.manager.id,
        scheduledAt: iso(baseline, 2 * DAY_MS + 2 * HOUR_MS + 10 * MINUTE_MS),
        scheduledEndsAt: iso(baseline, 2 * DAY_MS + 2 * HOUR_MS + 40 * MINUTE_MS),
      });
      await insertOffer(pool, {
        organizationId: seed.organizationId, jobCardId: openJob.id,
        assigneeUserId: openOfferStaff.id, openedBy: seed.manager.id,
        openedAt: new Date(Date.parse(appointmentStart) - 2 * HOUR_MS), state: 'OPEN',
      });

      const response = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 100, offset: 0 },
      );

      expect(candidateAvailability(response, seed.availableStaff.id)).toBe('AVAILABLE');
      expect(candidateAvailability(response, seed.conflictStaff.id)).toBe('CALENDAR_CONFLICT');
      expect(candidateAvailability(response, boundaryStaff.id)).toBe('AVAILABLE');
      for (const releasedStaffId of releasedStaffIds) {
        expect(candidateAvailability(response, releasedStaffId)).toBe('AVAILABLE');
      }
      expect(candidateAvailability(response, openOfferStaff.id)).toBe('CALENDAR_CONFLICT');
      expect(JSON.stringify(response)).not.toContain(secretTitle);
      expect(JSON.stringify(response)).not.toContain('Gizli');
    });
  });

  it('adds manual Calendar occupancy only while the Calendar module is enabled', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'calendar');
      const baseline = await readDbBaseline(pool);
      const appointmentStart = iso(baseline, 3 * DAY_MS + 2 * HOUR_MS);
      const appointmentEnd = iso(baseline, 3 * DAY_MS + 3 * HOUR_MS);
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'PRODUCT_DELIVERY', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
      });
      await insertManualEvent(pool, {
        organizationId: seed.organizationId,
        assignedUserId: seed.availableStaff.id,
        createdBy: seed.manager.id,
        title: 'Özel takvim notu 004b',
        startsAt: appointmentStart,
        endsAt: appointmentEnd,
      });

      const off = await buildService(pool, { now: new Date() }, { calendar: CALENDAR_OFF })
        .service.listRecoveryStaffCandidates(seed.manager, job.id, { limit: 100, offset: 0 });
      expect(candidateAvailability(off, seed.availableStaff.id)).toBe('AVAILABLE');
      expect(JSON.stringify(off)).not.toContain('Özel takvim notu 004b');

      const on = await buildService(pool, { now: new Date() }, { calendar: CALENDAR_ON })
        .service.listRecoveryStaffCandidates(seed.manager, job.id, { limit: 100, offset: 0 });
      expect(candidateAvailability(on, seed.availableStaff.id)).toBe('CALENDAR_CONFLICT');
      expect(JSON.stringify(on)).not.toContain('Özel takvim notu 004b');
    });
  });

  it('pages deterministically with available candidates first', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'Paging');
      const { service } = buildService(pool, { now: new Date() });
      const baseline = await readDbBaseline(pool);
      const appointmentStart = iso(baseline, 4 * DAY_MS + 2 * HOUR_MS);
      const appointmentEnd = iso(baseline, 4 * DAY_MS + 3 * HOUR_MS);
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
      });

      // The seed already has one available Staff member. Give its other Staff
      // member an overlapping job and add two more of each, so name order and
      // availability order differ in both directions.
      await insertJob(pool, {
        organizationId: seed.organizationId, type: 'PRODUCT_DELIVERY', status: 'NEW',
        assignedTo: seed.conflictStaff.id, createdBy: seed.manager.id,
        scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
      });
      const names = [
        ['Paging Ada', 'AVAILABLE'],
        ['Paging Bora', 'CALENDAR_CONFLICT'],
        ['Paging Cem', 'AVAILABLE'],
        ['Paging Deniz', 'CALENDAR_CONFLICT'],
      ] as const;
      for (const [name, availability] of names) {
        const staff = await insertUser(pool, seed.organizationId, 'STAFF', name);
        if (availability === 'CALENDAR_CONFLICT') {
          await insertJob(pool, {
            organizationId: seed.organizationId, type: 'PRODUCT_DELIVERY', status: 'NEW',
            assignedTo: staff.id, createdBy: seed.manager.id,
            scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
          });
        }
      }

      const all = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 100, offset: 0 },
      );
      // 2 seeded + 2 added available + 2 added conflict candidates (current
      // assignee, inactive, management and cross-org Staff are excluded).
      expect(all.items).toHaveLength(6);
      expect(all.hasMore).toBe(false);
      const availabilityOrder = all.items.map((item) => item.availability);
      expect(availabilityOrder).toEqual([
        'AVAILABLE', 'AVAILABLE', 'AVAILABLE',
        'CALENDAR_CONFLICT', 'CALENDAR_CONFLICT', 'CALENDAR_CONFLICT',
      ]);
      const availableNames = all.items.slice(0, 3).map((item) => item.name);
      expect(availableNames).toEqual([...availableNames].sort());
      const conflictNames = all.items.slice(3).map((item) => item.name);
      expect(conflictNames).toEqual([...conflictNames].sort());

      const first = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 0 },
      );
      const second = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 2 },
      );
      const third = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 4 },
      );
      const beyond = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 6 },
      );

      expect([first.hasMore, second.hasMore, third.hasMore, beyond.hasMore])
        .toEqual([true, true, false, false]);
      expect(beyond.items).toEqual([]);
      // The shared page() accepts any safe integer, including offsets above
      // PostgreSQL's int32 range. A validated large offset must be an empty
      // page (OFFSET ::bigint), never SQLSTATE 22003.
      const largeOffset = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 2_147_483_648 },
      );
      expect(largeOffset).toEqual({
        jobCardId: job.id,
        jobVersion: 1,
        scheduledAt: appointmentStart,
        scheduledEndsAt: appointmentEnd,
        items: [],
        limit: 2,
        offset: 2_147_483_648,
        hasMore: false,
      });
      const pagedIds = [...first.items, ...second.items, ...third.items].map((item) => item.id);
      expect(pagedIds).toEqual(all.items.map((item) => item.id));
      expect(new Set(pagedIds).size).toBe(pagedIds.length);
      // Re-reading the same page is stable.
      const repeated = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 2, offset: 2 },
      );
      expect(repeated).toEqual(second);
    });
  });

  it('is preview-only: repeated reads never mutate the job, offers, activities or audit', async () => {
    await withSchema(async (pool) => {
      const seed = await seedOrganization(pool, 'readonly');
      const clock = { now: new Date() };
      const { service, published } = buildService(pool, clock);
      const baseline = await readDbBaseline(pool);
      const appointmentStart = iso(baseline, 5 * DAY_MS + 2 * HOUR_MS);
      const appointmentEnd = iso(baseline, 5 * DAY_MS + 3 * HOUR_MS);
      const job = await insertJob(pool, {
        organizationId: seed.organizationId, type: 'SALES_MEETING', status: 'NEW',
        assignedTo: seed.currentAssignee.id, createdBy: seed.manager.id,
        scheduledAt: appointmentStart, scheduledEndsAt: appointmentEnd,
      });

      const snapshot = async () => ({
        job: (await pool.query(
          `SELECT status, version, assigned_to, scheduled_at, scheduled_ends_at
             FROM job_cards WHERE id = $1`, [job.id],
        )).rows[0],
        offers: await countRows(pool,
          `SELECT COUNT(*)::text AS n FROM job_card_assignment_offers WHERE job_card_id = $1`,
          [job.id]),
        offersAll: await countRows(pool,
          `SELECT COUNT(*)::text AS n FROM job_card_assignment_offers WHERE organization_id = $1`,
          [seed.organizationId]),
        activities: await countRows(pool,
          `SELECT COUNT(*)::text AS n FROM job_card_activity_logs WHERE job_card_id = $1`,
          [job.id]),
        revisions: await countRows(pool,
          `SELECT COUNT(*)::text AS n FROM job_card_schedule_revisions WHERE job_card_id = $1`,
          [job.id]),
        audit: await countRows(pool,
          `SELECT COUNT(*)::text AS n FROM audit_events WHERE organization_id = $1`,
          [seed.organizationId]),
      });

      const before = await snapshot();
      const first = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 25, offset: 0 },
      );
      const second = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 25, offset: 0 },
      );
      const after = await snapshot();

      expect(second).toEqual(first);
      expect(after).toEqual(before);
      expect(first.jobVersion).toBe(1);
      expect(published).toEqual([]);

      // A committed version/interval change is reflected by the next read
      // without the preview writing anything, and an old version value is not
      // cached as authority.
      await pool.query(
        `UPDATE job_cards
            SET version = version + 1,
                scheduled_at = $2::timestamptz,
                scheduled_ends_at = $3::timestamptz
          WHERE id = $1`,
        [job.id, iso(baseline, 6 * DAY_MS + 2 * HOUR_MS), iso(baseline, 6 * DAY_MS + 3 * HOUR_MS)],
      );
      const refreshed = await service.listRecoveryStaffCandidates(
        seed.manager, job.id, { limit: 25, offset: 0 },
      );
      expect(refreshed.jobVersion).toBe(2);
      expect(refreshed.scheduledAt).toBe(iso(baseline, 6 * DAY_MS + 2 * HOUR_MS));
      expect(await countRows(pool,
        `SELECT COUNT(*)::text AS n FROM job_card_assignment_offers WHERE organization_id = $1`,
        [seed.organizationId])).toBe(before.offersAll);
    });
  });
});
