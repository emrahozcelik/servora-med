import { randomUUID } from 'node:crypto';

import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor, JobCardStatus, JobCardType } from '../src/modules/job-cards/types.js';

/**
 * RESCUE-004/C audit regression: can the existing advisory
 * `POST /api/job-cards/available-slots` safely compare the current assignee and
 * a selected eligible alternate Staff member on the same schedule anchor?
 *
 * The facts this pins, against the real SCH-001 occupancy reader:
 * - both calls use the same persisted duration of the reviewed job (a custom
 *   90-minute interval, not the canonical 60-minute SALES_MEETING duration);
 * - the reviewed job is self-excluded for the current assignee while remaining
 *   a blocker for every other caller (`excludeJobCardId` is job-scoped);
 * - the RESCUE-004/A released reservation is free for the alternate too;
 * - the server request clock bounds both lists (no slot at or before now);
 * - the Calendar module-off install still counts job occupancy and keeps
 *   ignoring manual calendar events;
 * - the preview writes nothing.
 *
 * Assignment eligibility, tenant/job concealment and the authoritative atomic
 * `PATCH`/`409 CALENDAR_CONFLICT` are not re-implemented here; existing
 * `available-slots-service` and `core-staff-occupancy` suites own them.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const organizationId = randomUUID();
const otherOrganizationId = randomUUID();
const managerId = randomUUID();
const currentStaffId = randomUUID();
const alternateStaffId = randomUUID();
const inactiveStaffId = randomUUID();
const otherOrganizationStaffId = randomUUID();
const customerId = randomUUID();
const otherOrganizationCustomerId = randomUUID();

const fixedNow = () => new Date('2026-08-16T00:00:00.000Z');
// Monday 2026-08-24 10:00 America/New_York (EDT).
const requestedStartsAt = '2026-08-24T14:00:00.000Z';
const persistedEndsAt = '2026-08-24T15:30:00.000Z';
const PERSISTED_DURATION_MS = 90 * 60_000;
const NEXT_DAY_SLOT = {
  startsAt: '2026-08-25T14:00:00.000Z',
  endsAt: '2026-08-25T15:30:00.000Z',
};

describe.skipIf(!databaseUrl)('available slots current vs alternate Staff comparison', () => {
  const pool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;
  const repository = pool ? new PostgresJobCardRepository(pool) : null;
  const manager: JobCardActor = { id: managerId, organizationId, role: 'MANAGER' };
  const currentStaff: JobCardActor = { id: currentStaffId, organizationId, role: 'STAFF' };

  const currentJobId = randomUUID();
  const alternateHeldJobId = randomUUID();
  const alternateReleasedJobId = randomUUID();
  const otherOrganizationJobId = randomUUID();

  const service = (calendarEnabled: boolean, now = fixedNow) => new JobCardService(
    repository!,
    now,
    undefined,
    undefined,
    undefined,
    { enabled: calendarEnabled, reminderLeadMinutes: 30 },
  );

  const comparisonInput = (assignedTo: string) => ({
    type: 'SALES_MEETING' as const,
    customerId,
    assignedTo,
    scheduledAt: requestedStartsAt,
    jobCardId: currentJobId,
  });

  beforeAll(async () => {
    await pool!.query(
      `INSERT INTO organizations (id, name, timezone)
       VALUES ($1, 'RESCUE-004/C Comparison', 'America/New_York'),
              ($2, 'RESCUE-004/C Foreign Organization', 'America/New_York')`,
      [organizationId, otherOrganizationId],
    );
    await pool!.query(
      `INSERT INTO users
        (id, organization_id, name, email, password_hash, role, is_active)
       VALUES
        ($1, $5, 'Comparison Manager', $6, 'test-hash', 'MANAGER', true),
        ($2, $5, 'Comparison Current Staff', $7, 'test-hash', 'STAFF', true),
        ($3, $5, 'Comparison Alternate Staff', $8, 'test-hash', 'STAFF', true),
        ($4, $5, 'Comparison Inactive Staff', $9, 'test-hash', 'STAFF', false),
        ($10, $11, 'Comparison Foreign Staff', $12, 'test-hash', 'STAFF', true)`,
      [
        managerId,
        currentStaffId,
        alternateStaffId,
        inactiveStaffId,
        organizationId,
        `${managerId}@rescue004c.test`,
        `${currentStaffId}@rescue004c.test`,
        `${alternateStaffId}@rescue004c.test`,
        `${inactiveStaffId}@rescue004c.test`,
        otherOrganizationStaffId,
        otherOrganizationId,
        `${otherOrganizationStaffId}@rescue004c.test`,
      ],
    );
    await pool!.query(
      `INSERT INTO customers (id, organization_id, name, customer_type, status)
       VALUES ($1, $3, 'Comparison Customer', 'clinic', 'active'),
              ($2, $4, 'Comparison Foreign Customer', 'clinic', 'active')`,
      [customerId, otherOrganizationCustomerId, organizationId, otherOrganizationId],
    );

    // The reviewed card: ACCEPTED pre-start on-site work with a custom
    // 90-minute persisted interval (canonical SALES_MEETING is 60).
    await insertJob({
      id: currentJobId,
      organizationId,
      type: 'SALES_MEETING',
      status: 'ACCEPTED',
      title: 'Reviewed appointment',
      customerId,
      assignedTo: currentStaffId,
      startsAt: requestedStartsAt,
      endsAt: persistedEndsAt,
      acceptedAt: '2026-08-16T00:00:00.000Z',
      acceptedBy: managerId,
    });
    // Alternate Staff is genuinely busy at the anchor's next candidate.
    await insertJob({
      id: alternateHeldJobId,
      organizationId,
      type: 'SALES_MEETING',
      status: 'NEW',
      title: 'Alternate held appointment',
      customerId,
      assignedTo: alternateStaffId,
      startsAt: '2026-08-24T14:30:00.000Z',
      endsAt: '2026-08-24T16:00:00.000Z',
    });
    // RESCUE-004/A: the newest offer is the alternate's own refusal, so this
    // interval must not block the alternate's 16:00 candidate.
    await insertJob({
      id: alternateReleasedJobId,
      organizationId,
      type: 'PRODUCT_DELIVERY',
      status: 'NEW',
      title: 'Alternate released delivery',
      customerId,
      assignedTo: alternateStaffId,
      startsAt: '2026-08-24T16:00:00.000Z',
      endsAt: '2026-08-24T17:30:00.000Z',
    });
    await insertDeclinedOffer({
      organizationId,
      jobCardId: alternateReleasedJobId,
      assigneeUserId: alternateStaffId,
      openedBy: managerId,
      openedAt: '2026-08-23T09:00:00.000Z',
    });
    await insertJob({
      id: otherOrganizationJobId,
      organizationId: otherOrganizationId,
      type: 'SALES_MEETING',
      status: 'NEW',
      title: 'Foreign appointment',
      customerId: otherOrganizationCustomerId,
      assignedTo: otherOrganizationStaffId,
      startsAt: requestedStartsAt,
      endsAt: persistedEndsAt,
      createdBy: otherOrganizationStaffId,
    });
  });

  afterAll(async () => {
    if (!pool) return;
    // `pg` needs one bind value here: the UUID array itself.
    const organizations = [[organizationId, otherOrganizationId]];
    await pool.query('DELETE FROM job_card_assignment_offers WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM job_card_schedule_revisions WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM job_card_assignment_history WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM job_card_activity_logs WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM calendar_events WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM job_cards WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM customers WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM users WHERE organization_id = ANY($1::uuid[])', organizations);
    await pool.query('DELETE FROM organizations WHERE id = ANY($1::uuid[])', organizations);
    await pool.end();
  });

  async function insertJob(input: {
    id: string;
    organizationId: string;
    type: JobCardType;
    status: JobCardStatus;
    title: string;
    customerId: string;
    assignedTo: string;
    startsAt: string;
    endsAt: string;
    acceptedAt?: string;
    acceptedBy?: string;
    createdBy?: string;
  }) {
    await pool!.query(
      `INSERT INTO job_cards
        (id, organization_id, type, status, title, customer_id, assigned_to, created_by,
         scheduled_at, scheduled_ends_at, engagement_kind, accepted_at, accepted_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::timestamptz, $13::uuid)`,
      [
        input.id,
        input.organizationId,
        input.type,
        input.status,
        input.title,
        input.customerId,
        input.assignedTo,
        input.createdBy ?? managerId,
        input.startsAt,
        input.endsAt,
        input.type === 'SALES_MEETING' ? 'SALES_MEETING' : null,
        input.acceptedAt ?? null,
        input.acceptedBy ?? null,
      ],
    );
  }

  async function insertDeclinedOffer(input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    openedBy: string;
    openedAt: string;
  }) {
    await pool!.query(
      `INSERT INTO job_card_assignment_offers
        (id, organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
         opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
       VALUES ($1, $2, $3, $4, $5::timestamptz, 'CREATE', $6, $7::timestamptz, 'DECLINED',
               $8::timestamptz, $4, 'ON_LEAVE', 'İzinliyim.')`,
      [
        randomUUID(),
        input.organizationId,
        input.jobCardId,
        input.assigneeUserId,
        input.openedAt,
        input.openedBy,
        '2026-08-23T10:00:00.000Z',
        '2026-08-23T11:00:00.000Z',
      ],
    );
  }

  async function insertManualEvent(startsAt: string, endsAt: string) {
    await pool!.query(
      `INSERT INTO calendar_events
        (id, organization_id, assigned_user_id, title, starts_at, ends_at, timezone,
         created_by, updated_by)
       VALUES ($1, $2, $3, 'Alternate manual blocker', $4, $5, 'America/New_York', $6, $6)`,
      [randomUUID(), organizationId, alternateStaffId, startsAt, endsAt, managerId],
    );
  }

  async function previewSideEffects() {
    const counts = await pool!.query<{ offers: string; activities: string; revisions: string; history: string }>(
      `SELECT
         (SELECT count(*) FROM job_card_assignment_offers WHERE organization_id = $1) AS offers,
         (SELECT count(*) FROM job_card_activity_logs WHERE organization_id = $1) AS activities,
         (SELECT count(*) FROM job_card_schedule_revisions WHERE organization_id = $1) AS revisions,
         (SELECT count(*) FROM job_card_assignment_history WHERE organization_id = $1) AS history`,
      [organizationId],
    );
    const job = await pool!.query<{
      version: number;
      status: string;
      assigned_to: string;
      scheduled_at: Date;
      scheduled_ends_at: Date;
    }>(
      `SELECT version, status, assigned_to, scheduled_at, scheduled_ends_at
       FROM job_cards WHERE id = $1`,
      [currentJobId],
    );
    return { ...counts.rows[0]!, job: job.rows[0]! };
  }

  it('compares current and alternate Staff on the same persisted 90-minute anchor without writes', async () => {
    const before = await previewSideEffects();
    const slots = service(true);

    const current = await slots.availableSlots(manager, comparisonInput(currentStaffId));
    const alternate = await slots.availableSlots(manager, comparisonInput(alternateStaffId));

    // The current assignee's own reviewed card is excluded: the next
    // 30-minute grid point is free, not blocked by their own 14:00–15:30 job.
    expect(current.slots[0]).toEqual({
      startsAt: '2026-08-24T14:30:00.000Z',
      endsAt: '2026-08-24T16:00:00.000Z',
    });
    // The alternate's held 14:30–16:00 job blocks until its half-open end; the
    // released 16:00–17:30 reservation does not block the 16:00 candidate.
    expect(alternate.slots[0]).toEqual({
      startsAt: '2026-08-24T16:00:00.000Z',
      endsAt: '2026-08-24T17:30:00.000Z',
    });

    // Both calls derive the next-day wall clock and duration from the same
    // persisted interval, so a 90-minute end (not canonical 60) is returned.
    expect(current.slots).toContainEqual(NEXT_DAY_SLOT);
    expect(alternate.slots).toContainEqual(NEXT_DAY_SLOT);
    for (const slot of [...current.slots, ...alternate.slots]) {
      expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(PERSISTED_DURATION_MS);
    }

    const after = await previewSideEffects();
    expect(after).toEqual(before);
  });

  it('bounds both comparisons by the one server clock', async () => {
    const late = service(true, () => new Date('2026-08-24T15:00:00.000Z'));

    const current = await late.availableSlots(manager, comparisonInput(currentStaffId));
    const alternate = await late.availableSlots(manager, comparisonInput(alternateStaffId));

    expect(current.slots[0]).toEqual({
      startsAt: '2026-08-24T15:30:00.000Z',
      endsAt: '2026-08-24T17:00:00.000Z',
    });
    expect(alternate.slots[0]).toEqual({
      startsAt: '2026-08-24T16:00:00.000Z',
      endsAt: '2026-08-24T17:30:00.000Z',
    });
    for (const slot of [...current.slots, ...alternate.slots]) {
      expect(Date.parse(slot.startsAt)).toBeGreaterThan(Date.parse('2026-08-24T15:00:00.000Z'));
    }
  });

  it('keeps job occupancy core with the Calendar module off and manual events module-bound', async () => {
    await insertManualEvent('2026-08-24T16:00:00.000Z', '2026-08-24T17:30:00.000Z');

    const calendarOff = service(false);
    const calendarOn = service(true);

    const offAlternate = await calendarOff.availableSlots(manager, comparisonInput(alternateStaffId));
    const onAlternate = await calendarOn.availableSlots(manager, comparisonInput(alternateStaffId));
    const offCurrent = await calendarOff.availableSlots(manager, comparisonInput(currentStaffId));

    // Off: the alternate's held job still occupies (core), the manual event
    // does not, so the released 16:00 interval is the earliest free slot.
    expect(offAlternate.slots[0]).toEqual({
      startsAt: '2026-08-24T16:00:00.000Z',
      endsAt: '2026-08-24T17:30:00.000Z',
    });
    // On: the same manual event hides 16:00–17:30, so the next grid point wins.
    expect(onAlternate.slots[0]).toEqual({
      startsAt: '2026-08-24T17:30:00.000Z',
      endsAt: '2026-08-24T19:00:00.000Z',
    });
    // The current assignee is not affected by the alternate's manual entry.
    expect(offCurrent.slots[0]).toEqual({
      startsAt: '2026-08-24T14:30:00.000Z',
      endsAt: '2026-08-24T16:00:00.000Z',
    });
  });

  it('admits only an active same-organization Staff assignee and conceals unreachable jobs', async () => {
    const slots = service(true);

    await expect(slots.availableSlots(manager, comparisonInput(otherOrganizationStaffId)))
      .rejects.toMatchObject({ code: 'ASSIGNEE_NOT_FOUND', statusCode: 404 });
    await expect(slots.availableSlots(manager, comparisonInput(inactiveStaffId)))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    await expect(slots.availableSlots(manager, comparisonInput(managerId)))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    await expect(slots.availableSlots(currentStaff, comparisonInput(alternateStaffId)))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    await expect(slots.availableSlots(manager, {
      ...comparisonInput(alternateStaffId),
      jobCardId: otherOrganizationJobId,
    })).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    // Staff cannot borrow a colleague's editable-looking card as the anchor.
    await expect(slots.availableSlots(currentStaff, {
      ...comparisonInput(currentStaffId),
      jobCardId: alternateHeldJobId,
    })).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });

    // The current assignee may preview their own reviewed card.
    const self = await slots.availableSlots(currentStaff, comparisonInput(currentStaffId));
    expect(self.slots[0]).toEqual({
      startsAt: '2026-08-24T14:30:00.000Z',
      endsAt: '2026-08-24T16:00:00.000Z',
    });
  });

  it('gates the shared comparison on one server-verified job version and duration', async () => {
    const initial = await pool!.query<{ version: number }>(
      'SELECT version FROM job_cards WHERE id = $1',
      [currentJobId],
    );
    const initialVersion = initial.rows[0]!.version;
    const slots = service(true);

    const firstParticipant = await slots.availableSlots(manager, {
      ...comparisonInput(currentStaffId),
      expectedJobVersion: initialVersion,
    });
    const secondParticipant = await slots.availableSlots(manager, {
      ...comparisonInput(alternateStaffId),
      expectedJobVersion: initialVersion,
    });

    // Both participants receive the same server-verified version and the same
    // persisted 90-minute interval; the preview itself writes nothing.
    expect(firstParticipant.jobVersion).toBe(initialVersion);
    expect(secondParticipant.jobVersion).toBe(initialVersion);
    expect(firstParticipant.slots).toContainEqual(NEXT_DAY_SLOT);
    expect(secondParticipant.slots).toContainEqual(NEXT_DAY_SLOT);

    // Another committed writer changes the reviewed card's duration and
    // version after the shared anchor was read.
    await pool!.query(
      `UPDATE job_cards SET scheduled_ends_at = $2::timestamptz, version = version + 1
        WHERE id = $1`,
      [currentJobId, '2026-08-24T16:00:00.000Z'],
    );
    const committedDurationMs = 120 * 60_000;
    const freshVersion = initialVersion + 1;
    const afterCommit = await previewSideEffects();

    // The old anchor is rejected for either participant: no slots, no write.
    await expect(slots.availableSlots(manager, {
      ...comparisonInput(currentStaffId),
      expectedJobVersion: initialVersion,
    })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
    await expect(slots.availableSlots(manager, {
      ...comparisonInput(alternateStaffId),
      expectedJobVersion: initialVersion,
    })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });

    // A fresh version is accepted and both participants use the newly
    // committed duration from their own same-transaction read.
    const freshCurrent = await slots.availableSlots(manager, {
      ...comparisonInput(currentStaffId),
      expectedJobVersion: freshVersion,
    });
    const freshAlternate = await slots.availableSlots(manager, {
      ...comparisonInput(alternateStaffId),
      expectedJobVersion: freshVersion,
    });
    const freshNextDaySlot = {
      startsAt: '2026-08-25T14:00:00.000Z',
      endsAt: '2026-08-25T16:00:00.000Z',
    };
    expect(freshCurrent.jobVersion).toBe(freshVersion);
    expect(freshAlternate.jobVersion).toBe(freshVersion);
    expect(freshCurrent.slots).toContainEqual(freshNextDaySlot);
    expect(freshAlternate.slots).toContainEqual(freshNextDaySlot);
    for (const slot of [...freshCurrent.slots, ...freshAlternate.slots]) {
      expect(Date.parse(slot.endsAt) - Date.parse(slot.startsAt)).toBe(committedDurationMs);
    }

    // Neither rejected nor accepted previews mutate the reviewed card.
    expect(await previewSideEffects()).toEqual(afterCommit);
  });
});
