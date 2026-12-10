import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  PostgresOverdueBreachScannerRepository,
} from '../src/modules/job-cards/overdue-breach-scanner.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { gatePoolStatements } from './support/lifecycle-intent-harness.js';
import { readReservedAt } from './support/db-clock-baseline.js';
import {
  MINUTE_MS,
  buildPmScanner,
  buildPmService,
  callJobRoute,
  databaseUrl,
  readDbBaseline,
  seedAssignmentOffer,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM PR-1 RED tests — `POST /api/job-cards/:id/record-past-meeting` (`RECORD_PAST_MEETING`),
 * DTO facts (§8), eligibility matrix (§5), 049 replay/concurrency, LATE_START recovery +
 * scanner convergence, and §6 actual-time validation on PATCH /:id/meeting-details + submit readiness.
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §2, §5, §6, §8, §9.
 */

describe.skipIf(!databaseUrl)('PM PR-1 — RECORD_PAST_MEETING (PostgreSQL 17)', () => {
  it('happy path: records past meeting, sets retrospective_recorded_at = reserved_at, leaves started_at NULL, writes no STARTED fact or location, keeps OPEN request open, and never puts RECORD_PAST_MEETING in allowedCommands', async () => {
    await withPmSchema('pm_rpm_happy', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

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
      const requestId = await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const staffBefore = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(staffBefore.statusCode).toBe(200);
      expect(staffBefore.json()).toMatchObject({
        id: job.id,
        status: 'ACCEPTED',
        retrospectiveRecordedAt: null,
        pastMeetingRecordAvailable: true,
        pastMeetingResultPending: false,
        changeRequest: {
          id: requestId,
        },
      });
      expect(staffBefore.json().changeRequest).not.toHaveProperty('reportedMeetingAt');
      expect(staffBefore.json().workflowContext.allowedCommands).not.toContain('RECORD_PAST_MEETING');

      // Viewer-specific: manager sees pastMeetingRecordAvailable: false.
      const managerBefore = await callJobRoute(
        org.manager,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(managerBefore.statusCode).toBe(200);
      expect(managerBefore.json().pastMeetingRecordAvailable).toBe(false);

      const clientActionId = randomUUID();
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId,
            expectedVersion: job.version,
            meetingAt,
          },
        },
        service,
      );

      expect(recorded.statusCode).toBe(200);
      const reservedAt = await readReservedAt(pool, job.id, 'RECORD_PAST_MEETING', clientActionId);
      const body = recorded.json();
      expect(body).toMatchObject({
        id: job.id,
        status: 'IN_PROGRESS',
        version: job.version + 1,
        retrospectiveRecordedAt: reservedAt.toISOString(),
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: true,
        workflowContext: {
          lifecycle: {
            startedAt: null,
          },
        },
      });
      expect(body.workflowContext.allowedCommands).not.toContain('RECORD_PAST_MEETING');

      // List & board never expose RECORD_PAST_MEETING in allowedCommands.
      const listRes = await callJobRoute(org.staff, { method: 'GET', url: '/api/job-cards' }, service);
      expect(listRes.statusCode).toBe(200);
      for (const item of listRes.json().items) {
        expect(item.allowedCommands).not.toContain('RECORD_PAST_MEETING');
      }
      const boardRes = await callJobRoute(org.staff, { method: 'GET', url: '/api/job-cards/board' }, service);
      expect(boardRes.statusCode).toBe(200);
      for (const item of boardRes.json().columns.IN_PROGRESS.items) {
        expect(item.allowedCommands).not.toContain('RECORD_PAST_MEETING');
      }

      // Direct DB facts.
      const cardRow = (await pool.query<{
        status: string;
        started_at: Date | null;
        retrospective_recorded_at: Date | null;
      }>(
        `SELECT status, started_at, retrospective_recorded_at FROM job_cards WHERE id = $1`,
        [job.id],
      )).rows[0]!;
      expect(cardRow.status).toBe('IN_PROGRESS');
      expect(cardRow.started_at).toBeNull();
      expect(cardRow.retrospective_recorded_at?.getTime()).toBe(reservedAt.getTime());

      const meetingRow = (await pool.query<{ meeting_at: Date | null }>(
        `SELECT meeting_at FROM job_card_meeting_details WHERE job_card_id = $1`,
        [job.id],
      )).rows[0];
      expect(meetingRow?.meeting_at?.toISOString()).toBe(meetingAt);

      const startedFacts = (await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM job_card_accountability_facts
          WHERE job_card_id = $1 AND fact_type = 'STARTED'`,
        [job.id],
      )).rows[0]!.n;
      expect(startedFacts).toBe(0);

      const startLocations = (await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM job_action_locations WHERE job_card_id = $1`,
        [job.id],
      )).rows[0]!.n;
      expect(startLocations).toBe(0);

      const activities = (await pool.query<{ event_type: string; metadata: Record<string, unknown> }>(
        `SELECT event_type, metadata FROM job_card_activity_logs
          WHERE job_card_id = $1 ORDER BY created_at, id`,
        [job.id],
      )).rows;
      expect(activities.some((a) => a.event_type === 'JOB_STARTED')).toBe(false);
      const recordedActivity = activities.filter((a) => a.event_type === 'JOB_PAST_MEETING_RECORDED');
      expect(recordedActivity).toHaveLength(1);
      expect(recordedActivity[0]!.metadata).toMatchObject({ meetingAt });

      // OPEN change request stays OPEN until later APPROVE/resolve.
      const cr = (await pool.query<{ state: string; resolution: string | null }>(
        `SELECT state, resolution FROM job_card_change_requests WHERE id = $1`,
        [requestId],
      )).rows[0]!;
      expect(cr).toEqual({ state: 'OPEN', resolution: null });
    });
  });

  it('rule 1 (flag off): returns 409 PAST_MEETING_RECOVERY_DISABLED, pastMeetingRecordAvailable=false, and writes nothing', async () => {
    await withPmSchema('pm_rpm_flagoff', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(baseline.getTime() - 20 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: false });

      const detail = await callJobRoute(org.staff, { method: 'GET', url: `/api/job-cards/${job.id}` }, service);
      expect(detail.statusCode).toBe(200);
      expect(detail.json()).toMatchObject({
        retrospectiveRecordedAt: null,
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: false,
      });

      const res = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: job.version,
            meetingAt: new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString(),
          },
        },
        service,
      );
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ code: 'PAST_MEETING_RECOVERY_DISABLED' });

      const cardRow = (await pool.query<{ status: string; retrospective_recorded_at: Date | null }>(
        `SELECT status, retrospective_recorded_at FROM job_cards WHERE id = $1`,
        [job.id],
      )).rows[0]!;
      expect(cardRow).toEqual({ status: 'ACCEPTED', retrospective_recorded_at: null });
    });
  });

  it('rule 2 failing alone: rejects wrong type, non-ACCEPTED status, already started, or already retrospective-recorded with 409 PAST_MEETING_RECORD_NOT_ELIGIBLE', async () => {
    await withPmSchema('pm_rpm_rule2', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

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
      const notAccepted = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'NEW',
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const alreadyStarted = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'IN_PROGRESS',
        acceptedAt,
        startedAt: new Date(baseline.getTime() - 60 * MINUTE_MS),
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const alreadyRetrospective = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        status: 'IN_PROGRESS',
        acceptedAt,
        startedAt: null,
        retrospectiveRecordedAt: new Date(baseline.getTime() - 5 * MINUTE_MS),
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });

      for (const candidate of [wrongType, notAccepted, alreadyStarted, alreadyRetrospective]) {
        await seedChangeRequest(pool, {
          organizationId: org.organizationId,
          jobCardId: candidate.id,
          requestedBy: org.staff.id,
          requestedAt,
          jobStatusAtRequest: 'ACCEPTED',
          state: 'OPEN',
        });

        const detail = await callJobRoute(
          org.staff,
          { method: 'GET', url: `/api/job-cards/${candidate.id}` },
          service,
        );
        expect(detail.statusCode).toBe(200);
        expect(detail.json().pastMeetingRecordAvailable).toBe(false);

        const res = await callJobRoute(
          org.staff,
          {
            method: 'POST',
            url: `/api/job-cards/${candidate.id}/record-past-meeting`,
            payload: { clientActionId: randomUUID(), expectedVersion: candidate.version, meetingAt },
          },
          service,
        );
        expect(res.statusCode).toBe(409);
        expect(res.json()).toEqual({
          error: expect.any(String),
          code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE',
        });
      }
    });
  });

  it('rule 3 failing alone: rejects non-STAFF actor (manager), other assignee, and card with OPEN assignment offer with 409 PAST_MEETING_RECORD_NOT_ELIGIBLE', async () => {
    await withPmSchema('pm_rpm_rule3', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString();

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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, {
        pastMeetingRecoveryEnabled: true,
        assignmentWindowEnabled: true,
      });

      // Manager is not STAFF.
      const managerRes = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId: randomUUID(), expectedVersion: job.version, meetingAt },
        },
        service,
      );
      expect(managerRes.statusCode).toBe(403);
      expect(managerRes.json()).toMatchObject({ code: 'FORBIDDEN' });

      // Other STAFF is not assigned_to.
      const otherStaffRes = await callJobRoute(
        org.otherStaff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId: randomUUID(), expectedVersion: job.version, meetingAt },
        },
        service,
      );
      expect(otherStaffRes.statusCode).toBe(403);
      expect(otherStaffRes.json()).toMatchObject({ code: 'FORBIDDEN' });

      // Card with an OPEN offer fails the START offer rule.
      const openOfferJob = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: openOfferJob.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      await seedAssignmentOffer(pool, {
        organizationId: org.organizationId,
        jobCardId: openOfferJob.id,
        assigneeUserId: org.staff.id,
        openedBy: org.manager.id,
        openedAt: acceptedAt,
        acceptanceDueAt: new Date(baseline.getTime() - 100 * MINUTE_MS),
        state: 'OPEN',
      });

      const offerDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${openOfferJob.id}` },
        service,
      );
      expect(offerDetail.statusCode).toBe(200);
      expect(offerDetail.json().pastMeetingRecordAvailable).toBe(false);

      const openOfferRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${openOfferJob.id}/record-past-meeting`,
          payload: { clientActionId: randomUUID(), expectedVersion: openOfferJob.version, meetingAt },
        },
        service,
      );
      expect(openOfferRes.statusCode).toBe(409);
      expect(openOfferRes.json()).toMatchObject({ code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE' });
    });
  });

  it('rule 4 failing alone: rejects when planned end has not passed or scheduled_ends_at is null with 409 PAST_MEETING_RECORD_NOT_ELIGIBLE', async () => {
    await withPmSchema('pm_rpm_rule4', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const futureEndsAt = new Date(baseline.getTime() + 60 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 10 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 5 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const notYetLate = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt: futureEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      const noScheduledEnd = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt: null,
        revisionCreatedAt: acceptedAt,
      });

      for (const candidate of [notYetLate, noScheduledEnd]) {
        await seedChangeRequest(pool, {
          organizationId: org.organizationId,
          jobCardId: candidate.id,
          requestedBy: org.staff.id,
          requestedAt,
          jobStatusAtRequest: 'ACCEPTED',
          state: 'OPEN',
        });

        const detail = await callJobRoute(
          org.staff,
          { method: 'GET', url: `/api/job-cards/${candidate.id}` },
          service,
        );
        expect(detail.statusCode).toBe(200);
        expect(detail.json().pastMeetingRecordAvailable).toBe(false);

        const res = await callJobRoute(
          org.staff,
          {
            method: 'POST',
            url: `/api/job-cards/${candidate.id}/record-past-meeting`,
            payload: { clientActionId: randomUUID(), expectedVersion: candidate.version, meetingAt },
          },
          service,
        );
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE' });
      }
    });
  });

  it('governing revision source: pastMeetingRecordAvailable and RECORD_PAST_MEETING agree after a later governing revision moves breach instant past requestTime', async () => {
    await withPmSchema('pm_rpm_rev_sync', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // Under revision 1 (createdAt = acceptedAt), card is already late -> available.
      const beforeReschedule = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(beforeReschedule.statusCode).toBe(200);
      expect(beforeReschedule.json().pastMeetingRecordAvailable).toBe(true);

      // A later governing revision (revision 2) whose created_at is after clock.now
      // moves lateStartBreachAt past requestTime, so DTO and command must both reject.
      const laterRevisionEffectiveAt = new Date(baseline.getTime() + 10 * MINUTE_MS);
      await pool.query(
        `INSERT INTO job_card_schedule_revisions
           (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
            organization_timezone, source, created_by, created_at)
         VALUES ($1, $2, 2, $3, $4, 'Europe/Istanbul', 'RESCHEDULE', $5, $6)`,
        [
          org.organizationId,
          job.id,
          scheduledAt,
          scheduledEndsAt,
          org.manager.id,
          laterRevisionEffectiveAt,
        ],
      );

      const afterReschedule = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(afterReschedule.statusCode).toBe(200);
      expect(afterReschedule.json().pastMeetingRecordAvailable).toBe(false);

      const cmdRes = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: job.version,
            meetingAt,
          },
        },
        service,
      );
      expect(cmdRes.statusCode).toBe(409);
      expect(cmdRes.json()).toMatchObject({ code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE' });

      // Once clock.now reaches the governing revision's effective time, both agree again.
      clock.now = laterRevisionEffectiveAt;
      const onceBreached = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${job.id}` },
        service,
      );
      expect(onceBreached.statusCode).toBe(200);
      expect(onceBreached.json().pastMeetingRecordAvailable).toBe(true);
    });
  });

  it('rule 5 failing alone: rejects absent request, NEW-status request, old-cycle request, earlier-assignee request, and non-MEETING_HELD closed request', async () => {
    await withPmSchema('pm_rpm_rule5', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const createLateCard = () => seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });

      const noRequest = await createLateCard();

      const newStatusRequest = await createLateCard();
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: newStatusRequest.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'NEW',
        state: 'OPEN',
      });

      // Old acceptance cycle: request predates current accepted_at.
      const oldCycleRequest = await createLateCard();
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: oldCycleRequest.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() - 5 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      // Earlier assignee: request was filed by otherStaff before reassignment to staff.
      const earlierAssigneeRequest = await createLateCard();
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: earlierAssigneeRequest.id,
        requestedBy: org.otherStaff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const ackClosedRequest = await createLateCard();
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: ackClosedRequest.id,
        requestedBy: org.staff.id,
        requestedAt: new Date(acceptedAt.getTime() + 10 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'CLOSED',
        resolution: 'ACKNOWLEDGED_ONLY',
        resolvedBy: org.manager.id,
        resolvedAt: new Date(acceptedAt.getTime() + 15 * MINUTE_MS),
        resolutionNote: 'Yalnızca bilgilendirme.',
      });

      for (const candidate of [
        noRequest,
        newStatusRequest,
        oldCycleRequest,
        earlierAssigneeRequest,
        ackClosedRequest,
      ]) {
        const detail = await callJobRoute(
          org.staff,
          { method: 'GET', url: `/api/job-cards/${candidate.id}` },
          service,
        );
        expect(detail.statusCode).toBe(200);
        expect(detail.json().pastMeetingRecordAvailable).toBe(false);

        const res = await callJobRoute(
          org.staff,
          {
            method: 'POST',
            url: `/api/job-cards/${candidate.id}/record-past-meeting`,
            payload: { clientActionId: randomUUID(), expectedVersion: candidate.version, meetingAt },
          },
          service,
        );
        expect(res.statusCode).toBe(409);
        expect(res.json()).toMatchObject({ code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE' });
      }
    });
  });

  it('meetingAt bounds: rejects < accepted_at, > requestTime, null, or missing with 400 VALIDATION_ERROR and accepts inclusive accepted_at', async () => {
    await withPmSchema('pm_rpm_bounds', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);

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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const invalidPayloads: Array<Record<string, unknown>> = [
        {
          clientActionId: randomUUID(),
          expectedVersion: job.version,
          meetingAt: new Date(acceptedAt.getTime() - 1_000).toISOString(),
        },
        {
          clientActionId: randomUUID(),
          expectedVersion: job.version,
          meetingAt: new Date(baseline.getTime() + 60 * MINUTE_MS).toISOString(),
        },
        {
          clientActionId: randomUUID(),
          expectedVersion: job.version,
          meetingAt: null,
        },
        {
          clientActionId: randomUUID(),
          expectedVersion: job.version,
        },
      ];

      for (const payload of invalidPayloads) {
        const res = await callJobRoute(
          org.staff,
          { method: 'POST', url: `/api/job-cards/${job.id}/record-past-meeting`, payload },
          service,
        );
        expect(res.statusCode).toBe(400);
        expect(res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      }

      // Inclusive lower bound meetingAt === accepted_at succeeds.
      const exactLower = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: job.version,
            meetingAt: acceptedAt.toISOString(),
          },
        },
        service,
      );
      expect(exactLower.statusCode).toBe(200);
      expect(exactLower.json().status).toBe('IN_PROGRESS');
    });
  });

  it('049 idempotent replay, payload mismatch conflict, and stale expectedVersion', async () => {
    await withPmSchema('pm_rpm_049', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: job.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // Stale version rejected before transition.
      const stale = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId: randomUUID(), expectedVersion: job.version + 99, meetingAt },
        },
        service,
      );
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ code: 'VERSION_CONFLICT' });

      const actionId = randomUUID();
      const first = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId: actionId, expectedVersion: job.version, meetingAt },
        },
        service,
      );
      expect(first.statusCode).toBe(200);

      // Exact replay with same clientActionId returns same durable result.
      const replay = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId: actionId, expectedVersion: job.version, meetingAt },
        },
        service,
      );
      expect(replay.statusCode).toBe(200);
      expect(replay.json()).toMatchObject({
        id: job.id,
        status: 'IN_PROGRESS',
        version: job.version + 1,
        retrospectiveRecordedAt: first.json().retrospectiveRecordedAt,
      });

      // Same clientActionId with different meetingAt rejects as reuse conflict.
      const mismatch = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: {
            clientActionId: actionId,
            expectedVersion: job.version,
            meetingAt: new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString(),
          },
        },
        service,
      );
      expect(mismatch.statusCode).toBe(409);
      expect(mismatch.json()).toMatchObject({ code: 'CLIENT_ACTION_REUSED' });

      const activities = (await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM job_card_activity_logs
          WHERE job_card_id = $1 AND event_type = 'JOB_PAST_MEETING_RECORDED'`,
        [job.id],
      )).rows[0]!.n;
      expect(activities).toBe(1);
    });
  });

  it('LATE_START incident: materializes episode 1 when absent and recovers existing or materialized incident at reserved_at by staff actor', async () => {
    await withPmSchema('pm_rpm_incident', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // Card A: no incident exists yet -> command materializes & recovers it.
      const cardA = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: cardA.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const actionA = randomUUID();
      const resA = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${cardA.id}/record-past-meeting`,
          payload: { clientActionId: actionA, expectedVersion: cardA.version, meetingAt },
        },
        service,
      );
      expect(resA.statusCode).toBe(200);
      const reservedA = await readReservedAt(pool, cardA.id, 'RECORD_PAST_MEETING', actionA);

      const incidentsA = (await pool.query<{
        delay_type: string;
        episode_no: number;
        deadline_at: Date;
        breached_at: Date;
        recovered_at: Date | null;
        recovery_actor_user_id: string | null;
      }>(
        `SELECT delay_type, episode_no, deadline_at, breached_at, recovered_at, recovery_actor_user_id
           FROM job_card_overdue_incidents WHERE job_card_id = $1`,
        [cardA.id],
      )).rows;
      expect(incidentsA).toHaveLength(1);
      expect(incidentsA[0]).toMatchObject({
        delay_type: 'LATE_START',
        episode_no: 1,
        recovery_actor_user_id: org.staff.id,
      });
      expect(incidentsA[0]!.deadline_at.getTime()).toBe(scheduledEndsAt.getTime());
      expect(incidentsA[0]!.breached_at.getTime()).toBe(scheduledEndsAt.getTime());
      expect(incidentsA[0]!.recovered_at?.getTime()).toBe(reservedA.getTime());

      // Card B: scanner already materialized episode 1 -> command recovers the same row.
      const cardB = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: cardB.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      await buildPmScanner(pool).runOnce(baseline);

      const actionB = randomUUID();
      const resB = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${cardB.id}/record-past-meeting`,
          payload: { clientActionId: actionB, expectedVersion: cardB.version, meetingAt },
        },
        service,
      );
      expect(resB.statusCode).toBe(200);
      const reservedB = await readReservedAt(pool, cardB.id, 'RECORD_PAST_MEETING', actionB);

      const incidentsB = (await pool.query<{
        delay_type: string;
        episode_no: number;
        source: string;
        recovered_at: Date | null;
        recovery_actor_user_id: string | null;
      }>(
        `SELECT delay_type, episode_no, source, recovered_at, recovery_actor_user_id
           FROM job_card_overdue_incidents WHERE job_card_id = $1`,
        [cardB.id],
      )).rows;
      expect(incidentsB).toHaveLength(1);
      expect(incidentsB[0]).toMatchObject({
        delay_type: 'LATE_START',
        episode_no: 1,
        source: 'SCANNER',
        recovery_actor_user_id: org.staff.id,
      });
      expect(incidentsB[0]!.recovered_at?.getTime()).toBe(reservedB.getTime());
    });
  });

  it('scanner/command race: concurrent overdue scanner and RECORD_PAST_MEETING converge on one recovered LATE_START incident', async () => {
    await withPmSchema('pm_rpm_race', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      // Case A: scanner holds a stale candidate from before RECORD_PAST_MEETING committed.
      const cardA = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: cardA.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const scannerRepo = new PostgresOverdueBreachScannerRepository(new PostgresJobCardRepository(pool));
      const candidates = await scannerRepo.listCandidates({
        delayType: 'LATE_START',
        scanTime: baseline,
        limit: 50,
      });
      expect(candidates.some((c) => c.jobCardId === cardA.id)).toBe(true);

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });
      const actionA = randomUUID();
      const recordedA = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${cardA.id}/record-past-meeting`,
          payload: { clientActionId: actionA, expectedVersion: cardA.version, meetingAt },
        },
        service,
      );
      expect(recordedA.statusCode).toBe(200);

      const staleOutcome = await scannerRepo.scanCandidate({
        delayType: 'LATE_START',
        candidate: candidates.find((c) => c.jobCardId === cardA.id)!,
        scanTime: baseline,
      });
      expect(staleOutcome).toEqual({ kind: 'skipped-state-changed' });
      const rowsA = (await pool.query(
        `SELECT id, recovered_at, recovery_actor_user_id
           FROM job_card_overdue_incidents WHERE job_card_id = $1`,
        [cardA.id],
      )).rows;
      expect(rowsA).toHaveLength(1);

      // Case B: scanner inserts LATE_START while RECORD_PAST_MEETING races concurrently.
      const cardB = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        acceptedAt,
        scheduledAt,
        scheduledEndsAt,
        revisionCreatedAt: acceptedAt,
      });
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: cardB.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const gate = gatePoolStatements(pool, 'INSERT INTO job_card_overdue_incidents');
      const gatedScanner = buildPmScanner(gate.pool);
      const scanPromise = gatedScanner.runOnce(baseline);
      const actionB = randomUUID();
      let recordPromise: ReturnType<typeof callJobRoute> | null = null;
      try {
        await gate.arrived;
        recordPromise = callJobRoute(
          org.staff,
          {
            method: 'POST',
            url: `/api/job-cards/${cardB.id}/record-past-meeting`,
            payload: { clientActionId: actionB, expectedVersion: cardB.version, meetingAt },
          },
          service,
        );
      } finally {
        gate.release();
      }

      const [scanReport, recordRes] = await Promise.all([scanPromise, recordPromise!]);
      expect(scanReport.failed).toBe(0);
      expect(recordRes.statusCode).toBe(200);

      const reservedB = await readReservedAt(pool, cardB.id, 'RECORD_PAST_MEETING', actionB);
      const rowsB = (await pool.query<{
        delay_type: string;
        episode_no: number;
        recovered_at: Date | null;
        recovery_actor_user_id: string | null;
      }>(
        `SELECT delay_type, episode_no, recovered_at, recovery_actor_user_id
           FROM job_card_overdue_incidents WHERE job_card_id = $1`,
        [cardB.id],
      )).rows;
      expect(rowsB).toHaveLength(1);
      expect(rowsB[0]).toMatchObject({
        delay_type: 'LATE_START',
        episode_no: 1,
        recovery_actor_user_id: org.staff.id,
      });
      expect(rowsB[0]!.recovered_at?.getTime()).toBe(reservedB.getTime());
    });
  });

  it('section 6 actual-time rule: PATCH /:id/meeting-details and submit readiness enforce accepted_at <= meeting_at <= requestTime on retrospective cards only', async () => {
    await withPmSchema('pm_rpm_sec6', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const initialMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // 1. Retrospective card.
      const retro = await seedVisitJob(pool, {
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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: retro.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const rec = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retro.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retro.version,
            meetingAt: initialMeetingAt,
          },
        },
        service,
      );
      expect(rec.statusCode).toBe(200);
      let retroVersion = rec.json().version as number;

      // PATCH with meetingAt < accepted_at -> 400 VALIDATION_ERROR.
      const tooEarlyPatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retro.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: new Date(acceptedAt.getTime() - 1_000).toISOString(),
          },
        },
        service,
      );
      expect(tooEarlyPatch.statusCode).toBe(400);
      expect(tooEarlyPatch.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      // PATCH with meetingAt = now + 5m (inside normal 15-min tolerance, > requestTime) -> 400 VALIDATION_ERROR.
      const tooLatePatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retro.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: new Date(clock.now.getTime() + 5 * MINUTE_MS).toISOString(),
          },
        },
        service,
      );
      expect(tooLatePatch.statusCode).toBe(400);
      expect(tooLatePatch.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

      // Valid PATCH inside [accepted_at, requestTime] succeeds.
      const validPatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retro.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: new Date(baseline.getTime() - 10 * MINUTE_MS).toISOString(),
            outcome: 'NO_DECISION',
            meetingSummary: 'Geçmiş görüşme özeti.',
          },
        },
        service,
      );
      expect(validPatch.statusCode).toBe(200);
      retroVersion = validPatch.json().jobCardVersion as number;

      // Submit readiness + submit reject out-of-bounds persisted meeting_at on retrospective card.
      await pool.query(
        `UPDATE job_card_meeting_details SET meeting_at = $2 WHERE job_card_id = $1`,
        [retro.id, new Date(clock.now.getTime() + 5 * MINUTE_MS)],
      );
      const futureDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${retro.id}` },
        service,
      );
      expect(futureDetail.statusCode).toBe(200);
      expect(futureDetail.json().workflowContext.submissionReadiness.ready).toBe(false);
      expect(futureDetail.json().workflowContext.submissionReadiness.items).toContainEqual({
        code: 'MEETING_TIME_VALID',
        state: 'invalid',
        field: 'meetingAt',
      });
      const futureSubmit = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retro.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            note: 'Onaya gönderim.',
          },
        },
        service,
      );
      expect(futureSubmit.statusCode).toBe(400);
      expect(futureSubmit.json()).toMatchObject({ code: 'MEETING_NOT_READY' });

      // 2. Normal card (started via START) keeps <= now + 15 min tolerance.
      const normal = await seedVisitJob(pool, {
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
      const started = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${normal.id}/start`,
          payload: { clientActionId: randomUUID(), expectedVersion: normal.version },
        },
        service,
      );
      expect(started.statusCode).toBe(200);

      const normalMeetingAt = new Date(clock.now.getTime() + 5 * MINUTE_MS).toISOString();
      const normalPatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${normal.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: started.json().version,
            meetingAt: normalMeetingAt,
            outcome: 'NO_DECISION',
            meetingSummary: 'Normal görüşme özeti.',
          },
        },
        service,
      );
      expect(normalPatch.statusCode).toBe(200);

      const normalDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${normal.id}` },
        service,
      );
      expect(normalDetail.statusCode).toBe(200);
      expect(normalDetail.json().workflowContext.submissionReadiness.ready).toBe(true);
    });
  });

  it('section 6 not-held-visit rule: rejects PATCH meetingAt null and denies the not-held-visit readiness exception on retrospective cards', async () => {
    await withPmSchema('pm_rpm_sec6_null', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const initialMeetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const retro = await seedVisitJob(pool, {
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
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: retro.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const rec = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retro.id}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retro.version,
            meetingAt: initialMeetingAt,
          },
        },
        service,
      );
      expect(rec.statusCode).toBe(200);
      let retroVersion = rec.json().version as number;

      // PATCH meetingAt: null -> 400 VALIDATION_ERROR on meetingAt.
      const clearPatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retro.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: null,
          },
        },
        service,
      );
      expect(clearPatch.statusCode).toBe(400);
      expect(clearPatch.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: { fieldErrors: { meetingAt: expect.any(String) } },
      });

      // Retrospective card with FOLLOW_UP_REQUIRED + unsuccessfulReason + valid meeting_at is ready.
      const validFollowUpPatch = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retro.id}/meeting-details`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            outcome: 'FOLLOW_UP_REQUIRED',
            unsuccessfulReason: 'CONTACT_BUSY',
            meetingSummary: 'Yetkili meşguldü, takip gerekli.',
          },
        },
        service,
      );
      expect(validFollowUpPatch.statusCode).toBe(200);
      retroVersion = validFollowUpPatch.json().jobCardVersion as number;

      const readyDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${retro.id}` },
        service,
      );
      expect(readyDetail.statusCode).toBe(200);
      expect(readyDetail.json().workflowContext.submissionReadiness.ready).toBe(true);
      expect(readyDetail.json().workflowContext.submissionReadiness.items).toContainEqual({
        code: 'MEETING_TIME_VALID',
        state: 'met',
        field: 'meetingAt',
      });

      // With meeting_at forced NULL by SQL, not-held-visit exception must NOT apply.
      await pool.query(
        `UPDATE job_card_meeting_details SET meeting_at = NULL WHERE job_card_id = $1`,
        [retro.id],
      );
      const nullDetail = await callJobRoute(
        org.staff,
        { method: 'GET', url: `/api/job-cards/${retro.id}` },
        service,
      );
      expect(nullDetail.statusCode).toBe(200);
      expect(nullDetail.json().workflowContext.submissionReadiness.ready).toBe(false);
      expect(nullDetail.json().workflowContext.submissionReadiness.items).toContainEqual({
        code: 'MEETING_TIME_VALID',
        state: 'missing',
        field: 'meetingAt',
      });
      const nullSubmit = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retro.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            note: 'Onaya gönderim.',
          },
        },
        service,
      );
      expect(nullSubmit.statusCode).toBe(400);
      expect(nullSubmit.json()).toMatchObject({
        code: 'MEETING_NOT_READY',
        details: { fieldErrors: { meetingAt: expect.any(String) } },
      });
    });
  });
});
