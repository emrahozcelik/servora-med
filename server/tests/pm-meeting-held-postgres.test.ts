import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { currentWeeklyReportPeriod } from '../src/modules/weekly-reports/reference.js';
import { weekInstants } from '../src/modules/weekly-reports/source-work.js';
import { readReservedAt } from './support/db-clock-baseline.js';
import {
  MINUTE_MS,
  buildPmService,
  callJobRoute,
  customerCallback,
  databaseUrl,
  readDbBaseline,
  seedAssignmentOffer,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM PR-1 RED tests — `MEETING_HELD` change-request decision on
 * `POST /api/job-cards/:id/change-requests/:requestId/resolve` and its
 * projection onto DTOs, `RECORD_PAST_MEETING`, intervention history, and
 * intervention operations report.
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §2, §5, §7, §8, §9.
 */

describe.skipIf(!databaseUrl)('PM PR-1 — MEETING_HELD change-request decision (PostgreSQL 17)', () => {
  async function resetFixture(pool: Parameters<typeof seedPmOrg>[0], withRequest = true) {
    const now = await readDbBaseline(pool);
    const org = await seedPmOrg(pool);
    const at = (minutes: number) => new Date(now.getTime() + minutes * MINUTE_MS);
    const job = await seedVisitJob(pool, {
      organizationId: org.organizationId, assignedTo: org.staff.id, createdBy: org.manager.id,
      customerId: org.customerId, acceptedAt: at(-120), scheduledAt: at(-90), scheduledEndsAt: at(-30),
    });
    const requestId = withRequest ? await seedChangeRequest(pool, {
      organizationId: org.organizationId, jobCardId: job.id, requestedBy: org.staff.id, requestedAt: at(-100),
    }) : null;
    const { service } = buildPmService(pool, { now }, { outcomePrerequisitesReady: true });
    const patch = (fields: Record<string, unknown>) => callJobRoute(org.manager, {
      method: 'PATCH', url: `/api/job-cards/${job.id}`,
      payload: { expectedVersion: job.version, ...fields },
    }, service);
    const snapshot = async () => (await pool.query(
      `SELECT j.status, j.version, j.description, j.accepted_at, j.assigned_to, j.scheduled_at, r.state, r.resolution
       FROM job_cards j LEFT JOIN job_card_change_requests r ON r.job_card_id = j.id WHERE j.id = $1`,
      [job.id],
    )).rows[0];
    const initial = await snapshot();
    expect(initial).toMatchObject({
      status: 'ACCEPTED', accepted_at: at(-120), scheduled_at: at(-90), assigned_to: org.staff.id,
      state: withRequest ? 'OPEN' : null, resolution: null,
    });
    const conflict = async (fields: Record<string, unknown>, reason = 'MEETING_RESET_CONFIRMATION_REQUIRED') => {
      const response = await patch(fields);
      expect(response.statusCode, response.body).toBe(409);
      expect(response.json()).toMatchObject({ code: 'VERSION_CONFLICT', details: { reason } });
      expect(await snapshot()).toEqual(initial);
    };
    const move = { scheduledAt: at(180).toISOString() };
    const confirmed = {
      ...move, meetingNotHeld: true, changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
    };
    const reschedule = { ...confirmed, deadlineExtensionReason: 'Müşteri yeni tarih istedi.' };
    return { job, org, at, patch, conflict, snapshot, move, confirmed, reschedule };
  }

  it('reschedules an accepted visit and closes its open request through the PATCH route', async () => {
    await withPmSchema('pm_reset_route', async (pool) => {
      const { org, patch, conflict, snapshot, move, confirmed, reschedule, at } = await resetFixture(pool);
      await conflict({ ...move, changeRequestResolution: confirmed.changeRequestResolution });
      expect((await patch({ ...confirmed, extra: true })).statusCode).toBe(400);
      expect((await patch({ ...confirmed, meetingNotHeld: false })).statusCode).toBe(400);
      await conflict({ ...move, meetingNotHeld: true });
      await conflict({ ...confirmed, changeRequestResolution: { changeRequestId: randomUUID(), resolution: 'RESCHEDULED' } });
      await conflict({
        ...confirmed, description: 'Güncellenen görüşme kapsamı',
        changeRequestResolution: { ...confirmed.changeRequestResolution, resolution: 'CORRECTED', note: 'Kapsam düzeltildi.' },
      });
      expect((await patch(confirmed)).json().code).toBe('DEADLINE_EXTENSION_REASON_REQUIRED');
      const response = await patch(reschedule);
      expect(response.statusCode, response.body).toBe(200);
      expect(await snapshot()).toMatchObject({
        status: 'NEW', accepted_at: null, assigned_to: org.staff.id, scheduled_at: at(180),
        state: 'CLOSED', resolution: 'RESCHEDULED',
      });
    });
  });

  it('transfers and reschedules an accepted visit in one PATCH', async () => {
    await withPmSchema('pm_reset_transfer', async (pool) => {
      const { org, patch, snapshot, reschedule, at } = await resetFixture(pool);
      const response = await patch({ ...reschedule, assignedTo: org.otherStaff.id });
      expect(response.statusCode, response.body).toBe(200);
      expect(await snapshot()).toMatchObject({
        status: 'NEW', accepted_at: null, assigned_to: org.otherStaff.id, scheduled_at: at(180),
        state: 'CLOSED', resolution: 'RESCHEDULED',
      });
    });
  });

  it.each([true, false])('checks same-time reassignment after planned start (open request %s)', async (open) => {
    await withPmSchema('pm_reset_keep', async (pool) => {
      const { org, patch, conflict, snapshot, at } = await resetFixture(pool, open);
      const transfer = { assignedTo: org.otherStaff.id };
      await conflict(transfer);
      if (open) {
        await conflict({ ...transfer, meetingNotHeld: true });
        return;
      }
      const response = await patch({ ...transfer, meetingNotHeld: true });
      expect(response.statusCode, response.body).toBe(200);
      expect(await snapshot()).toMatchObject({
        status: 'NEW', accepted_at: null, assigned_to: org.otherStaff.id, scheduled_at: at(-90), state: null,
      });
    });
  });

  it.each(['time', 'outcome'])('preserves acceptance and request when meeting %s exists', async (evidence) => {
    await withPmSchema('pm_reset_evidence', async (pool) => {
      const { job, conflict, reschedule, at } = await resetFixture(pool);
      const result = await pool.query(
        'UPDATE job_card_meeting_details SET meeting_at = $2, outcome = $3 WHERE job_card_id = $1',
        [job.id, evidence === 'time' ? at(-60) : null, evidence === 'outcome' ? 'POSITIVE' : null],
      );
      expect(result.rowCount).toBe(1);
      await conflict(reschedule, 'MEETING_EVIDENCE_EXISTS');
      await conflict({ scheduledAt: reschedule.scheduledAt }, 'MEETING_EVIDENCE_EXISTS');
    });
  });

  it('Core rejects a future MEETING_HELD time and leaves the request OPEN', async () => {
    await withPmSchema('pm_mh_future', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() + 15 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock);
      const res = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );

      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      const row = (await pool.query<{
        state: string;
        resolution: string | null;
        reported_meeting_at: Date | null;
      }>(
        `SELECT state, resolution, reported_meeting_at FROM job_card_change_requests WHERE id = $1`,
        [requestId],
      )).rows[0]!;
      expect(row).toEqual({ state: 'OPEN', resolution: null, reported_meeting_at: null });
    });
  });

  it('happy path: closes request with MEETING_HELD and reportedMeetingAt, leaves JobCard/offer/incidents/schedule untouched, emits activity, and replays identically', async () => {
    await withPmSchema('pm_mh_happy', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const offerId = await seedAssignmentOffer(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        assigneeUserId: org.staff.id,
        openedBy: org.manager.id,
        openedAt: new Date(acceptedAt.getTime() - 10 * MINUTE_MS),
        acceptanceDueAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        state: 'ACCEPTED',
        closedAt: acceptedAt,
        closedBy: org.staff.id,
      });
      // Pre-existing open LATE_START incident must stay open/untouched.
      await pool.query(
        `INSERT INTO job_card_overdue_incidents
           (organization_id, job_card_id, delay_type, episode_no, schedule_revision_no,
            deadline_at, breached_at, accountable_user_id, accountable_role,
            accountable_source, source)
         VALUES ($1, $2, 'LATE_START', 1, 1, $3, $3, $4, 'STAFF', 'ASSIGNMENT_AT_BREACH', 'SCANNER')`,
        [org.organizationId, job.id, scheduledEndsAt, org.staff.id],
      );

      const { service } = buildPmService(pool, clock, {
        assignmentWindowEnabled: true,
      });
      const actionId = randomUUID();
      const payload = {
        clientActionId: actionId,
        resolution: 'MEETING_HELD',
        reportedMeetingAt,
      };

      const res = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload,
        },
        service,
      );

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        jobCardId: job.id,
        changeRequestId: requestId,
        resolution: 'MEETING_HELD',
        resolvedAt: clock.now.toISOString(),
        reportedMeetingAt,
      });

      // Idempotent replay.
      const replay = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload,
        },
        service,
      );
      expect(replay.statusCode).toBe(200);
      expect(replay.json()).toEqual(res.json());

      // Change request persisted fields.
      const cr = (await pool.query<{
        state: string;
        resolution: string | null;
        resolved_by: string | null;
        resolved_at: Date | null;
        reported_meeting_at: Date | null;
        resolution_note: string | null;
      }>(
        `SELECT state, resolution, resolved_by, resolved_at, reported_meeting_at, resolution_note
           FROM job_card_change_requests WHERE id = $1`,
        [requestId],
      )).rows[0]!;
      expect(cr.state).toBe('CLOSED');
      expect(cr.resolution).toBe('MEETING_HELD');
      expect(cr.resolved_by).toBe(org.manager.id);
      expect(cr.resolved_at?.toISOString()).toBe(clock.now.toISOString());
      expect(cr.reported_meeting_at?.toISOString()).toBe(reportedMeetingAt);
      expect(cr.resolution_note).toBeNull();

      // Card, meeting details, offer, incidents, and schedule are untouched.
      const card = (await pool.query<{
        status: string;
        version: number;
        started_at: Date | null;
        retrospective_recorded_at: Date | null;
        scheduled_at: Date | null;
        scheduled_ends_at: Date | null;
      }>(
        `SELECT status, version, started_at, retrospective_recorded_at, scheduled_at, scheduled_ends_at
           FROM job_cards WHERE id = $1`,
        [job.id],
      )).rows[0]!;
      expect(card).toMatchObject({
        status: 'ACCEPTED',
        version: job.version,
        started_at: null,
        retrospective_recorded_at: null,
      });
      expect(card.scheduled_at?.getTime()).toBe(scheduledAt.getTime());
      expect(card.scheduled_ends_at?.getTime()).toBe(scheduledEndsAt.getTime());

      const meetingRows = (await pool.query<{ meeting_at: Date | null }>(
        `SELECT meeting_at FROM job_card_meeting_details WHERE job_card_id = $1`,
        [job.id],
      )).rows;
      expect(meetingRows).toHaveLength(1);
      expect(meetingRows[0]!.meeting_at).toBeNull();

      const offer = (await pool.query<{ state: string }>(
        `SELECT state FROM job_card_assignment_offers WHERE id = $1`,
        [offerId],
      )).rows[0]!;
      expect(offer.state).toBe('ACCEPTED');

      const incident = (await pool.query<{ recovered_at: Date | null }>(
        `SELECT recovered_at FROM job_card_overdue_incidents WHERE job_card_id = $1`,
        [job.id],
      )).rows[0]!;
      expect(incident.recovered_at).toBeNull();

      const revCount = (await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM job_card_schedule_revisions WHERE job_card_id = $1`,
        [job.id],
      )).rows[0]!.n;
      expect(revCount).toBe(1);

      const activity = (await pool.query<{ metadata: Record<string, unknown> }>(
        `SELECT metadata FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_CHANGE_REQUEST_RESOLVED'`,
        [job.id],
      )).rows;
      expect(activity).toHaveLength(1);
      expect(activity[0]!.metadata).toMatchObject({
        requestId,
        resolution: 'MEETING_HELD',
      });
    });
  });

  it('reportedMeetingAt required for MEETING_HELD and forbidden for other resolutions', async () => {
    await withPmSchema('pm_mh_req_forbid', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock);

      const invalidPayloads: Array<Record<string, unknown>> = [
        // Missing reportedMeetingAt for MEETING_HELD.
        { clientActionId: randomUUID(), resolution: 'MEETING_HELD' },
        // Explicit null reportedMeetingAt for MEETING_HELD.
        { clientActionId: randomUUID(), resolution: 'MEETING_HELD', reportedMeetingAt: null },
        // Forbidden reportedMeetingAt on non-MEETING_HELD decisions.
        {
          clientActionId: randomUUID(),
          resolution: 'ACKNOWLEDGED_ONLY',
          note: 'Bilgilendirme.',
          reportedMeetingAt,
        },
        {
          clientActionId: randomUUID(),
          resolution: 'REJECTED',
          note: 'Reddedildi.',
          reportedMeetingAt,
        },
      ];

      for (const payload of invalidPayloads) {
        const res = await callJobRoute(
          org.manager,
          {
            method: 'POST',
            url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
            payload,
          },
          service,
        );
        expect(res.statusCode).toBe(400);
        expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      }

      // Resolving with ACKNOWLEDGED_ONLY without reportedMeetingAt succeeds and omits reportedMeetingAt.
      const ackRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'ACKNOWLEDGED_ONLY',
            note: 'Görüşme yok olarak kapatıldı.',
          },
        },
        service,
      );
      expect(ackRes.statusCode).toBe(200);
      expect(ackRes.json()).toEqual({
        jobCardId: job.id,
        changeRequestId: requestId,
        resolution: 'ACKNOWLEDGED_ONLY',
        resolvedAt: expect.any(String),
      });
      expect(ackRes.json()).not.toHaveProperty('reportedMeetingAt');
    });
  });

  it('reportedMeetingAt bounds: rejects < accepted_at and > requestTime with 400 VALIDATION_ERROR and accepts inclusive boundaries', async () => {
    await withPmSchema('pm_mh_bounds', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const { service } = buildPmService(pool, clock);

      const newOpenJob = async () => {
        const j = await seedVisitJob(pool, {
          organizationId: org.organizationId,
          assignedTo: org.staff.id,
          createdBy: org.manager.id,
          customerId: org.customerId,
          acceptedAt,
          scheduledAt,
          scheduledEndsAt,
          revisionCreatedAt: acceptedAt,
        });
        const rId = await seedChangeRequest(pool, {
          organizationId: org.organizationId,
          jobCardId: j.id,
          requestedBy: org.staff.id,
          requestedAt,
          jobStatusAtRequest: 'ACCEPTED',
          state: 'OPEN',
        });
        return { jobId: j.id, requestId: rId };
      };

      const target = await newOpenJob();
      for (const badTime of [
        new Date(acceptedAt.getTime() - 1_000).toISOString(),
        new Date(clock.now.getTime() + 1_000).toISOString(),
      ]) {
        const res = await callJobRoute(
          org.manager,
          {
            method: 'POST',
            url: `/api/job-cards/${target.jobId}/change-requests/${target.requestId}/resolve`,
            payload: {
              clientActionId: randomUUID(),
              resolution: 'MEETING_HELD',
              reportedMeetingAt: badTime,
            },
          },
          service,
        );
        expect(res.statusCode).toBe(400);
        expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      }

      // Inclusive lower bound = accepted_at.
      const lowerRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${target.jobId}/change-requests/${target.requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt: acceptedAt.toISOString(),
            note: 'Yönetici notu.',
          },
        },
        service,
      );
      expect(lowerRes.statusCode).toBe(200);
      expect(lowerRes.json().reportedMeetingAt).toBe(acceptedAt.toISOString());

      // Inclusive upper bound = requestTime.
      const targetUpper = await newOpenJob();
      const upperRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${targetUpper.jobId}/change-requests/${targetUpper.requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt: clock.now.toISOString(),
          },
        },
        service,
      );
      expect(upperRes.statusCode).toBe(200);
      expect(upperRes.json().reportedMeetingAt).toBe(clock.now.toISOString());
    });
  });

  it('wrong card type, wrong status, wrong cycle, and STAFF role: rejects MEETING_HELD and leaves request OPEN', async () => {
    await withPmSchema('pm_mh_guards', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock);

      const wrongType = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        type: 'PRODUCT_DELIVERY',
        status: 'ACCEPTED',
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const wrongTypeReq = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: wrongType.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
      });

      const wrongStatus = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'IN_PROGRESS',
        acceptedAt,
        startedAt: new Date(acceptedAt.getTime() + 30 * MINUTE_MS),
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const wrongStatusReq = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: wrongStatus.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() + 40 * MINUTE_MS),
        jobStatusAtRequest: 'IN_PROGRESS',
      });

      const newStatusCycle = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'ACCEPTED',
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const newStatusReq = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: newStatusCycle.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'NEW',
      });

      const priorCycle = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'ACCEPTED',
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const priorCycleReq = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: priorCycle.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() - 5 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
      });

      const otherRequester = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'ACCEPTED',
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const otherRequesterReq = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: otherRequester.id,
        requestedBy: org.otherStaff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
      });

      for (const [jobId, reqId] of [
        [wrongType.id, wrongTypeReq],
        [wrongStatus.id, wrongStatusReq],
        [newStatusCycle.id, newStatusReq],
        [priorCycle.id, priorCycleReq],
        [otherRequester.id, otherRequesterReq],
      ] as const) {
        const res = await callJobRoute(
          org.manager,
          {
            method: 'POST',
            url: `/api/job-cards/${jobId}/change-requests/${reqId}/resolve`,
            payload: {
              clientActionId: randomUUID(),
              resolution: 'MEETING_HELD',
              reportedMeetingAt,
            },
          },
          service,
        );
        expect(res.statusCode).toBeGreaterThanOrEqual(400);
        expect(res.statusCode).toBeLessThan(500);

        const row = (await pool.query<{ state: string; reported_meeting_at: Date | null }>(
          `SELECT state, reported_meeting_at FROM job_card_change_requests WHERE id = $1`,
          [reqId],
        )).rows[0]!;
        expect(row).toEqual({ state: 'OPEN', reported_meeting_at: null });
      }

      // STAFF caller is rejected with 403 FORBIDDEN.
      const staffRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${priorCycle.id}/change-requests/${priorCycleReq}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(staffRes.statusCode).toBe(403);
      expect(staffRes.json()).toMatchObject({ code: 'FORBIDDEN' });
    });
  });

  it('manager-first then staff record: MEETING_HELD preserves pastMeetingRecordAvailable=true and allows RECORD_PAST_MEETING afterwards', async () => {
    await withPmSchema('pm_mh_then_staff', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 25 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 20 * MINUTE_MS).toISOString();
      const staffMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock);

      const resolved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(resolved.statusCode).toBe(200);

      const staffDetailBefore = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(staffDetailBefore.statusCode).toBe(200);
      expect(staffDetailBefore.json()).toMatchObject({
        status: 'ACCEPTED',
        pastMeetingRecordAvailable: true,
        pastMeetingResultPending: false,
        retrospectiveRecordedAt: null,
        changeRequest: null,
      });

      const recordActionId = randomUUID();
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: recordActionId,
            expectedVersion: job.version,
            meetingAt: staffMeetingAt,
          },
        },
        service,
      );
      expect(recorded.statusCode).toBe(200);
      const reservedAt = await readReservedAt(pool, job.id, 'RECORD_PAST_MEETING', recordActionId);
      expect(recorded.json()).toMatchObject({
        status: 'IN_PROGRESS',
        retrospectiveRecordedAt: reservedAt.toISOString(),
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: true,
        workflowContext: { lifecycle: { startedAt: null } },
      });

      // Manager's reported_meeting_at on the change request stays preserved.
      const cr = (await pool.query<{ resolution: string; reported_meeting_at: Date | null }>(
        `SELECT resolution, reported_meeting_at FROM job_card_change_requests WHERE id = $1`,
        [requestId],
      )).rows[0]!;
      expect(cr.resolution).toBe('MEETING_HELD');
      expect(cr.reported_meeting_at?.toISOString()).toBe(reportedMeetingAt);
    });
  });

  it('WR02: recorded meeting evidence only enters Weekly Report after canonical staff submission', async () => {
    await withPmSchema('wr02_pm_inclusion', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const at = (minutes: number) => new Date(baseline.getTime() + minutes * MINUTE_MS);
      const meetingAt = at(-12).toISOString();
      const reference = ['Europe/Istanbul', 'UTC', 'Etc/GMT+12', 'Pacific/Kiritimati']
        .map((timezone) => {
          const period = currentWeeklyReportPeriod(baseline, timezone);
          return { ...period, ...weekInstants(period.periodStart, period.periodEnd, timezone) };
        })
        .find(({ weekStart, weekEnd }) => weekStart <= at(-20) && weekEnd > at(1));
      if (!reference) throw new Error('No working week contains both fixture instants');
      const org = await seedPmOrg(pool, 'WR02 PM inclusion', reference.timezone);
      const visit = await seedVisitJob(pool, {
        organizationId: org.organizationId, assignedTo: org.staff.id, createdBy: org.manager.id,
        customerId: org.customerId, contactId: org.plannedContactId, acceptedAt: at(-120),
        scheduledAt: at(-90), scheduledEndsAt: at(-30), revisionCreatedAt: at(-120),
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId, jobCardId: visit.id, requestedBy: org.staff.id,
        requestedAt: at(-25), jobStatusAtRequest: 'ACCEPTED', state: 'OPEN',
      });
      const { service } = buildPmService(pool, { now: baseline });
      const route = (actor: typeof org.staff, method: 'GET' | 'POST' | 'PATCH', path: string,
        payload?: Record<string, unknown>) =>
        callJobRoute(actor, { method, url: '/api/job-cards/' + path, payload }, service);

      const resolved = await route(org.manager, 'POST', visit.id + '/change-requests/' + requestId + '/resolve', {
        clientActionId: randomUUID(), resolution: 'MEETING_HELD', reportedMeetingAt: at(-20).toISOString(),
        note: 'Klinik müdürü görüşmeyi teyit etti.',
      });
      expect(resolved.statusCode, resolved.body).toBe(200);
      const recorded = await route(org.staff, 'POST', visit.id + '/record-past-meeting', {
        clientActionId: randomUUID(), expectedVersion: visit.version, meetingAt,
      });
      expect(recorded.statusCode, recorded.body).toBe(200);
      expect(recorded.json()).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: true });
      const edited = await route(org.staff, 'PATCH', visit.id + '/meeting-details?includeMetContactCapability=true', {
        clientActionId: randomUUID(), expectedVersion: recorded.json().version, meetingAt,
        outcome: 'POSITIVE', meetingSummary: 'Teklif talebi alındı.', metContactId: org.metContactId,
      });
      expect(edited.statusCode, edited.body).toBe(200);

      const opened = await route(org.staff, 'POST', 'weekly-reports', {
        clientActionId: randomUUID(), periodStart: reference.periodStart,
      });
      expect(opened.statusCode, opened.body).toBe(201);
      const { jobCardId: reportJobId, reportId } = opened.json() as { jobCardId: string; reportId: string };
      const started = await route(org.staff, 'POST', reportJobId + '/start', {
        clientActionId: randomUUID(), expectedVersion: 1,
      });
      expect(started.statusCode, started.body).toBe(200);
      const draft = await route(org.staff, 'PATCH', reportJobId + '/weekly-report', {
        expectedVersion: 1, draft: { summary: 'Haftanın özeti.', nextWeekPlan: 'Gelecek hafta planı.' }, answers: [],
      });
      expect(draft.statusCode, draft.body).toBe(200);

      const savedEvidence = async () => (await pool.query<{
        status: string; started_at: Date | null; staff_completed_at: Date | null;
        staff_completed_by: string | null; meeting_at: Date;
      }>(
        'SELECT j.status, j.started_at, j.staff_completed_at, j.staff_completed_by, d.meeting_at ' +
        'FROM job_cards j JOIN job_card_meeting_details d ON d.organization_id=j.organization_id AND d.job_card_id=j.id ' +
        'WHERE j.organization_id=$1 AND j.id=$2', [org.organizationId, visit.id],
      )).rows[0]!;
      const submissionFacts = async () => (await pool.query<{ occurred_at: Date; event_type: string }>(
        'SELECT f.occurred_at, a.event_type FROM job_card_accountability_facts f ' +
        'JOIN job_card_activity_logs a ON a.organization_id=f.organization_id AND a.id=f.source_activity_id ' +
        "WHERE f.organization_id=$1 AND f.job_card_id=$2 AND f.fact_type='SUBMITTED'",
        [org.organizationId, visit.id],
      )).rows;
      const live = () => route(org.staff, 'GET', reportJobId + '/weekly-report');

      const pending = await savedEvidence();
      expect(pending).toMatchObject({ status: 'IN_PROGRESS', started_at: null, staff_completed_at: null,
        staff_completed_by: null, meeting_at: new Date(meetingAt) });
      expect(await submissionFacts()).toEqual([]);
      const premature = await live();
      expect(premature.statusCode, premature.body).toBe(200);
      expect(premature.json().liveSourceWork).toEqual([]);

      const sourceSubmitId = randomUUID();
      const submitted = await route(org.staff, 'POST', visit.id + '/submit-for-approval', {
        clientActionId: sourceSubmitId, expectedVersion: edited.json().jobCardVersion, note: 'Görüşme sonucu girildi.',
      });
      expect(submitted.statusCode, submitted.body).toBe(200);
      const canonical = await readReservedAt(pool, visit.id, 'SUBMIT_FOR_APPROVAL', sourceSubmitId);
      expect(canonical.getTime()).toBeGreaterThanOrEqual(reference.weekStart.getTime());
      expect(canonical.getTime()).toBeLessThan(reference.weekEnd.getTime());
      expect(canonical.toISOString()).not.toBe(meetingAt);
      expect(await savedEvidence()).toMatchObject({ status: 'WAITING_APPROVAL', started_at: null,
        staff_completed_at: canonical, staff_completed_by: org.staff.id, meeting_at: new Date(meetingAt) });
      expect(await submissionFacts()).toEqual([{ occurred_at: canonical, event_type: 'JOB_SUBMITTED_FOR_APPROVAL' }]);

      const eligible = await live();
      expect(eligible.statusCode, eligible.body).toBe(200);
      const sourceWork = eligible.json().liveSourceWork;
      expect(sourceWork).toEqual([expect.objectContaining({
        jobCardId: visit.id, type: 'SALES_MEETING', staffCompletedAt: canonical.toISOString(),
        statusAtSnapshot: 'WAITING_APPROVAL',
      })]);

      const frozen = await route(org.staff, 'POST', reportJobId + '/submit-for-approval', {
        clientActionId: randomUUID(), expectedVersion: started.json().version, note: 'Haftalık rapor gönderildi.',
      });
      expect(frozen.statusCode, frozen.body).toBe(200);
      const getSubmissions = () => route(org.staff, 'GET', reportJobId + '/weekly-report/submissions');
      const snapshot = await getSubmissions();
      expect(snapshot.statusCode, snapshot.body).toBe(200);
      expect(snapshot.json()).toEqual([expect.objectContaining({ seqNo: 1, sourceWork })]);
      expect((await pool.query(
        'SELECT seq_no, frozen_source_work FROM weekly_report_submissions ' +
        'WHERE organization_id=$1 AND weekly_report_id=$2 AND job_card_id=$3',
        [org.organizationId, reportId, reportJobId],
      )).rows).toEqual([{ seq_no: 1, frozen_source_work: sourceWork }]);

      const approved = await route(org.manager, 'POST', visit.id + '/approve', {
        clientActionId: randomUUID(), expectedVersion: submitted.json().version, note: 'Görüşme onaylandı.',
        fieldVerification: await customerCallback(service, org.manager, visit.id),
      });
      expect(approved.statusCode, approved.body).toBe(200);
      expect(await savedEvidence()).toMatchObject({ status: 'COMPLETED', staff_completed_at: canonical });
      const unchanged = await getSubmissions();
      expect(unchanged.statusCode, unchanged.body).toBe(200);
      expect(unchanged.json()).toEqual(snapshot.json());
    });
  });

  it('intervention history and operations report: MEETING_HELD maps to REQUEST_MEETING_HELD and counts as a management decision unit', async () => {
    await withPmSchema('pm_mh_history', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool, 'PM Müdahale Rapor Org', 'UTC');
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock);

      const resolved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
        { pool, clock },
      );
      expect(resolved.statusCode).toBe(200);

      const historyRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/interventions/history?filter=CHANGE_REQUEST' },
        service,
        { pool, clock },
      );
      expect(historyRes.statusCode).toBe(200);
      const historyBody = historyRes.json();
      expect(historyBody.items).toHaveLength(1);
      expect(historyBody.items[0]).toMatchObject({
        sourceKind: 'CHANGE_REQUEST',
        sourceId: requestId,
        jobCardId: job.id,
        outcomeCode: 'REQUEST_MEETING_HELD',
        closedByUserId: org.manager.id,
        managerResolution: {
          kind: 'MEETING_HELD',
          actorUserId: org.manager.id,
          successorOfferId: null,
        },
        request: {
          status: 'CLOSED',
          resolution: 'MEETING_HELD',
          linkedJobCardId: null,
        },
      });

      const reportRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: '/api/job-cards/interventions/operations-report' },
        service,
        { pool, clock },
      );
      expect(reportRes.statusCode).toBe(200);
      const reportBody = reportRes.json();
      expect(reportBody.summary.reasons.groups).toContainEqual(expect.objectContaining({
        sourceKind: 'CHANGE_REQUEST',
        outcomeCode: 'REQUEST_MEETING_HELD',
        count: 1,
      }));
      expect(reportBody.summary.decisions.totalDecisions).toBe(1);
      expect(reportBody.summary.decisions.actions).toContainEqual({
        action: 'MEETING_HELD',
        count: 1,
      });
    });
  });

  it('meetingHeldDeclaration: null without MEETING_HELD, persists across RECORD_PAST_MEETING/SUBMIT/APPROVE for manager and staff separately from meetingDetails.meetingAt, and prefers the latest MEETING_HELD', async () => {
    await withPmSchema('pm_mh_decl', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 25 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 20 * MINUTE_MS).toISOString();
      const staffMeetingAt = new Date(baseline.getTime() - 12 * MINUTE_MS).toISOString();

      const job = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        contactId: org.plannedContactId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const generalTask = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        type: 'GENERAL_TASK',
        status: 'ACCEPTED',
        acceptedAt,
      });
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock);

      // Null for cards without MEETING_HELD.
      const beforeRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(beforeRes.statusCode).toBe(200);
      expect(beforeRes.json().meetingHeldDeclaration).toBeNull();
      const taskRes = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${generalTask.id}` },
        service,
      );
      expect(taskRes.statusCode).toBe(200);
      expect(taskRes.json().meetingHeldDeclaration).toBeNull();

      // Manager resolves with MEETING_HELD -> open changeRequest becomes null, declaration persists.
      const resolveClock = new Date(baseline.getTime());
      clock.now = resolveClock;
      const resolved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/change-requests/${requestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
            note: 'Klinik müdürü görüşmeyi teyit etti.',
          },
        },
        service,
      );
      expect(resolved.statusCode).toBe(200);
      const expectedDeclaration = {
        changeRequestId: requestId,
        reportedMeetingAt,
        declaredBy: { id: org.manager.id, name: 'PM Müdür' },
        declaredAt: resolveClock.toISOString(),
        note: 'Klinik müdürü görüşmeyi teyit etti.',
      };

      const afterResolve = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(afterResolve.statusCode).toBe(200);
      expect(afterResolve.json().changeRequest).toBeNull();
      expect(afterResolve.json().meetingHeldDeclaration).toEqual(expectedDeclaration);

      // Staff records past meeting with a different staffMeetingAt, edits result, submits, and manager approves.
      clock.now = new Date(baseline.getTime() + 5 * MINUTE_MS);
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: job.version,
            meetingAt: staffMeetingAt,
          },
        },
        service,
      );
      expect(recorded.statusCode).toBe(200);
      expect(recorded.json().meetingHeldDeclaration).toEqual(expectedDeclaration);

      let version = recorded.json().version as number;
      clock.now = new Date(baseline.getTime() + 6 * MINUTE_MS);
      const edited = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${job.id}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: version,
            meetingAt: staffMeetingAt,
            outcome: 'POSITIVE',
            meetingSummary: 'Teklif talebi alındı.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(edited.statusCode).toBe(200);
      version = edited.json().jobCardVersion as number;

      clock.now = new Date(baseline.getTime() + 7 * MINUTE_MS);
      const submitted = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: version,
            note: 'Görüşme sonucu girildi.',
          },
        },
        service,
      );
      expect(submitted.statusCode).toBe(200);
      expect(submitted.json().status).toBe('WAITING_APPROVAL');
      expect(submitted.json().meetingHeldDeclaration).toEqual(expectedDeclaration);
      version = submitted.json().version as number;

      clock.now = new Date(baseline.getTime() + 8 * MINUTE_MS);
      const approved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/approve`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: version,
            note: 'Onaylandı.',
            fieldVerification: await customerCallback(service, org.manager, job.id),
          },
        },
        service,
      );
      expect(approved.statusCode).toBe(200);
      expect(approved.json().status).toBe('COMPLETED');

      // Both manager and assigned staff read detail & meeting-details separately with different times.
      for (const viewer of [org.manager, org.staff]) {
        const detailRes = await callJobRoute(
          viewer,
          { method: 'GET', url: `/api/job-cards/${job.id}` },
          service,
        );
        expect(detailRes.statusCode).toBe(200);
        expect(detailRes.json().changeRequest).toBeNull();
        expect(detailRes.json().meetingHeldDeclaration).toEqual(expectedDeclaration);

        const meetingDetailsRes = await callJobRoute(
          viewer,
          { method: 'GET', url: `/api/job-cards/${job.id}/meeting-details` },
          service,
        );
        expect(meetingDetailsRes.statusCode).toBe(200);
        expect(meetingDetailsRes.json().meetingAt).toBe(staffMeetingAt);
        expect(detailRes.json().meetingHeldDeclaration.reportedMeetingAt).not.toBe(
          meetingDetailsRes.json().meetingAt,
        );
      }

      // A later MEETING_HELD is the one shown.
      const multiJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const earlierReportedAt = new Date(baseline.getTime() - 40 * MINUTE_MS);
      const earlierResolvedAt = new Date(baseline.getTime() - 35 * MINUTE_MS);
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: multiJob.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(baseline.getTime() - 45 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'CLOSED',
        resolution: 'MEETING_HELD',
        resolvedBy: org.manager.id,
        resolvedAt: earlierResolvedAt,
        resolutionNote: 'İlk beyan',
        reportedMeetingAt: earlierReportedAt,
      });
      const laterRequestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: multiJob.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(baseline.getTime() - 18 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const laterReportedAt = new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString();
      const laterResolvedAt = new Date(baseline.getTime() + 10 * MINUTE_MS);
      clock.now = laterResolvedAt;
      const laterResolved = await callJobRoute(
        org.admin,
        {
          method: 'POST',
          url: `/api/job-cards/${multiJob.id}/change-requests/${laterRequestId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt: laterReportedAt,
            note: 'Güncel ikinci beyan',
          },
        },
        service,
      );
      expect(laterResolved.statusCode).toBe(200);

      const multiDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${multiJob.id}` },
        service,
      );
      expect(multiDetail.statusCode).toBe(200);
      expect(multiDetail.json().meetingHeldDeclaration).toEqual({
        changeRequestId: laterRequestId,
        reportedMeetingAt: laterReportedAt,
        declaredBy: { id: org.admin.id, name: 'PM Admin' },
        declaredAt: laterResolvedAt.toISOString(),
        note: 'Güncel ikinci beyan',
      });

      // Nullable resolved_by must not drop the declaration (LEFT JOIN users).
      await pool.query(
        `UPDATE job_card_change_requests SET resolved_by = NULL WHERE id = $1`,
        [laterRequestId],
      );
      const nullDeclarerDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${multiJob.id}` },
        service,
      );
      expect(nullDeclarerDetail.statusCode).toBe(200);
      expect(nullDeclarerDetail.json().meetingHeldDeclaration).toEqual({
        changeRequestId: laterRequestId,
        reportedMeetingAt: laterReportedAt,
        declaredBy: null,
        declaredAt: laterResolvedAt.toISOString(),
        note: 'Güncel ikinci beyan',
      });
    });
  });

  it('meetingHeldDecisionAvailable: agrees with resolve endpoint across eligible, staff, non-ACCEPTED, wrong-assignee, prior-cycle, and no-open-request cases', async () => {
    await withPmSchema('pm_mh_decision_avail', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const reportedMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      // 1. Eligible card: true for manager/admin; false + 403 for assigned staff.
      const eligibleJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const eligibleReqId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: eligibleJob.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock);

      const managerEligible = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${eligibleJob.id}` },
        service,
      );
      expect(managerEligible.statusCode).toBe(200);
      expect(managerEligible.json().meetingHeldDecisionAvailable).toBe(true);

      const staffDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${eligibleJob.id}` },
        service,
      );
      expect(staffDetail.statusCode).toBe(200);
      expect(staffDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const staffResolve = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${eligibleJob.id}/change-requests/${eligibleReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(staffResolve.statusCode).toBe(403);

      // 2. Non-ACCEPTED card (IN_PROGRESS).
      const inProgressJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'IN_PROGRESS',
        acceptedAt,
        startedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const inProgressReqId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: inProgressJob.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'IN_PROGRESS',
        state: 'OPEN',
      });
      const inProgressDetail = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${inProgressJob.id}` },
        service,
      );
      expect(inProgressDetail.statusCode).toBe(200);
      expect(inProgressDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const inProgressResolve = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${inProgressJob.id}/change-requests/${inProgressReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(inProgressResolve.statusCode).toBe(400);
      expect(inProgressResolve.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      // 3. Open request from an earlier assignee.
      const earlierAssigneeJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const earlierAssigneeReqId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: earlierAssigneeJob.id,
        requestedBy: org.otherStaff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const earlierAssigneeDetail = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${earlierAssigneeJob.id}` },
        service,
      );
      expect(earlierAssigneeDetail.statusCode).toBe(200);
      expect(earlierAssigneeDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const earlierAssigneeResolve = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${earlierAssigneeJob.id}/change-requests/${earlierAssigneeReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(earlierAssigneeResolve.statusCode).toBe(400);
      expect(earlierAssigneeResolve.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      // 4. Open request from an earlier acceptance cycle (requestedAt < acceptedAt).
      const earlierCycleJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const earlierCycleReqId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: earlierCycleJob.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() - 5 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const earlierCycleDetail = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${earlierCycleJob.id}` },
        service,
      );
      expect(earlierCycleDetail.statusCode).toBe(200);
      expect(earlierCycleDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const earlierCycleResolve = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${earlierCycleJob.id}/change-requests/${earlierCycleReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(earlierCycleResolve.statusCode).toBe(400);
      expect(earlierCycleResolve.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      // 5. No open request (no request at all, and after closing the eligible request).
      const noRequestJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const noRequestDetail = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${noRequestJob.id}` },
        service,
      );
      expect(noRequestDetail.statusCode).toBe(200);
      expect(noRequestDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const noRequestResolve = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${noRequestJob.id}/change-requests/${randomUUID()}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(noRequestResolve.statusCode).toBe(404);

      // Resolving the eligible card closes the open request; afterwards decision becomes false and re-resolve rejects 409.
      const resolvedEligible = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${eligibleJob.id}/change-requests/${eligibleReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(resolvedEligible.statusCode).toBe(200);
      const afterClosedDetail = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${eligibleJob.id}` },
        service,
      );
      expect(afterClosedDetail.statusCode).toBe(200);
      expect(afterClosedDetail.json().meetingHeldDecisionAvailable).toBe(false);
      const afterClosedResolve = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${eligibleJob.id}/change-requests/${eligibleReqId}/resolve`,
          payload: {
            clientActionId: randomUUID(),
            resolution: 'MEETING_HELD',
            reportedMeetingAt,
          },
        },
        service,
      );
      expect(afterClosedResolve.statusCode).toBe(409);
      expect(afterClosedResolve.json()).toMatchObject({ code: 'CHANGE_REQUEST_NOT_OPEN' });
    });
  });
});
