import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  MINUTE_MS,
  buildPmService,
  callJobRoute,
  customerCallback,
  databaseUrl,
  readDbBaseline,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM PR-1 owner review P2 #2 — `pastMeetingResultPending` on list, board, and
 * follow-up projections (PostgreSQL 17).
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §8.2.
 */

describe.skipIf(!databaseUrl)('PM PR-1 — pastMeetingResultPending projections (PostgreSQL 17)', () => {
  it('projects pastMeetingResultPending across list, board, and follow-up items identically to detail', async () => {
    await withPmSchema('pm_proj_pending', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const sourceClock = new Date(baseline.getTime() - 240 * MINUTE_MS);
      clock.now = sourceClock;
      let sourceJob = await service.create(org.staff, {
        clientActionId: randomUUID(),
        type: 'GENERAL_TASK',
        title: 'Kaynak görev',
        description: null,
        customerId: org.customerId,
        contactId: org.plannedContactId,
        assignedTo: org.staff.id,
        priority: 'normal',
        dueDate: null,
        scheduledAt: null,
      });
      sourceJob = await service.start(org.staff, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
      });
      sourceJob = await service.submitForApproval(org.staff, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
        note: 'Kaynak tamamlandı.',
      });
      sourceJob = await service.approve(org.manager, sourceJob.id, {
        clientActionId: randomUUID(),
        expectedVersion: sourceJob.version,
        note: 'Onaylandı.',
      });

      // Create two SALES_MEETING follow-up cards under sourceJob:
      // 1) retroVisit: scheduled [-90m, -30m] relative to baseline, accepted at -120m (LATE_START breached at DB NOW()=baseline)
      // 2) normalVisit: scheduled [-20m, +40m] relative to baseline (started normally via START)
      const retroAcceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const retroScheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const retroScheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const retroSeeded = await seedVisitJob(pool, {
        organizationId: org.organizationId,
        assignedTo: org.staff.id,
        createdBy: org.manager.id,
        customerId: org.customerId,
        contactId: org.plannedContactId,
        acceptedAt: retroAcceptedAt,
        scheduledAt: retroScheduledAt,
        scheduledEndsAt: retroScheduledEndsAt,
        revisionCreatedAt: retroAcceptedAt,
      });
      await pool.query(
        `UPDATE job_cards
            SET title = 'Geriye dönük takip görüşmesi',
                source_job_card_id = $1,
                follow_up_instructions = 'Görüşme sonucunu kaydet.'
          WHERE id = $2`,
        [sourceJob.id, retroSeeded.id],
      );
      const retroId = retroSeeded.id;
      let retroVersion = retroSeeded.version;

      clock.now = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const normalScheduledAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const normalCreated = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${sourceJob.id}/follow-ups`,
          payload: {
            clientActionId: randomUUID(),
            type: 'SALES_MEETING',
            title: 'Normal takip görüşmesi',
            followUpInstructions: 'Normal akışta başlat.',
            assignedTo: org.staff.id,
            priority: 'normal',
            dueDate: null,
            scheduledAt: normalScheduledAt.toISOString(),
            contactId: org.plannedContactId,
            engagementKind: 'CUSTOMER_VISIT',
          },
        },
        service,
      );
      expect(normalCreated.statusCode).toBe(201);
      const normalId = normalCreated.json().id as string;
      let normalVersion = normalCreated.json().version as number;

      // Staff accepts normalVisit (retroVisit is already ACCEPTED at retroAcceptedAt).
      clock.now = new Date(baseline.getTime() - 50 * MINUTE_MS);
      const normalAccepted = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${normalId}/accept`,
          payload: { clientActionId: randomUUID(), expectedVersion: normalVersion },
        },
        service,
      );
      expect(normalAccepted.statusCode).toBe(200);
      normalVersion = normalAccepted.json().version as number;

      clock.now = baseline;

      // Helper to read pastMeetingResultPending from list, board, follow-ups, and detail.
      const readAllProjections = async (jobId: string, statusQuery = 'all') => {
        const listRes = await callJobRoute(
          org.manager,
          { method: 'GET', url: `/api/job-cards?status=${statusQuery}` },
          service,
        );
        expect(listRes.statusCode).toBe(200);
        const listItem = (listRes.json().items as Array<Record<string, unknown>>)
          .find((item) => item.id === jobId);

        const boardRes = await callJobRoute(
          org.manager,
          { method: 'GET', url: '/api/job-cards/board' },
          service,
        );
        expect(boardRes.statusCode).toBe(200);
        const boardColumns = boardRes.json().columns as Record<string, { items: Array<Record<string, unknown>> }>;
        const boardItem = Object.values(boardColumns)
          .flatMap((col) => col.items)
          .find((item) => item.id === jobId);

        const followUpsRes = await callJobRoute(
          org.manager,
          { method: 'GET', url: `/api/job-cards/${sourceJob.id}/follow-ups` },
          service,
        );
        expect(followUpsRes.statusCode).toBe(200);
        const followUpItem = (followUpsRes.json().items as Array<Record<string, unknown>>)
          .find((item) => item.id === jobId);

        const detailRes = await callJobRoute(
          org.manager,
          { method: 'GET', url: `/api/job-cards/${jobId}` },
          service,
        );
        expect(detailRes.statusCode).toBe(200);

        return { listItem, boardItem, followUpItem, detail: detailRes.json() as Record<string, unknown> };
      };

      // Before recording / starting (ACCEPTED): false everywhere and serialized.
      const retroBefore = await readAllProjections(retroId);
      expect(retroBefore.listItem).toMatchObject({ pastMeetingResultPending: false });
      expect(retroBefore.listItem).not.toHaveProperty('earlyStartAuthorized');
      expect(retroBefore.boardItem).toMatchObject({ pastMeetingResultPending: false });
      expect(retroBefore.boardItem).not.toHaveProperty('earlyStartAuthorized');
      expect(retroBefore.followUpItem).toMatchObject({ pastMeetingResultPending: false });
      expect(retroBefore.followUpItem).not.toHaveProperty('earlyStartAuthorized');
      expect(retroBefore.detail.pastMeetingResultPending).toBe(false);

      // Seed an OPEN current-cycle change request on retroVisit.
      await seedChangeRequest(pool, {
        organizationId: org.organizationId,
        jobCardId: retroId,
        requestedBy: org.staff.id,
        requestedAt: new Date(baseline.getTime() - 25 * MINUTE_MS),
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      // RECORD_PAST_MEETING -> IN_PROGRESS: retrospective card becomes true on list, board, follow-ups, detail.
      const retroMeetingAt = new Date(baseline.getTime() - 45 * MINUTE_MS).toISOString();
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/record-past-meeting`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: retroMeetingAt,
          },
        },
        service,
      );
      expect(recorded.statusCode).toBe(200);
      retroVersion = recorded.json().version as number;

      // Normal START on normalVisit -> IN_PROGRESS: stays false everywhere.
      const started = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${normalId}/start`,
          payload: { clientActionId: randomUUID(), expectedVersion: normalVersion },
        },
        service,
      );
      expect(started.statusCode).toBe(200);
      normalVersion = started.json().version as number;

      const retroInProgress = await readAllProjections(retroId);
      expect(retroInProgress.listItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: true });
      expect(retroInProgress.boardItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: true });
      expect(retroInProgress.followUpItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: true });
      expect(retroInProgress.detail.pastMeetingResultPending).toBe(true);

      const normalInProgress = await readAllProjections(normalId);
      expect(normalInProgress.listItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: false });
      expect(normalInProgress.boardItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: false });
      expect(normalInProgress.followUpItem).toMatchObject({ status: 'IN_PROGRESS', pastMeetingResultPending: false });
      expect(normalInProgress.detail.pastMeetingResultPending).toBe(false);

      // Edit meeting details & SUBMIT_FOR_APPROVAL -> WAITING_APPROVAL: false everywhere.
      clock.now = new Date(baseline.getTime() + 5 * MINUTE_MS);
      const editedRetro = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${retroId}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            meetingAt: retroMeetingAt,
            outcome: 'POSITIVE',
            meetingSummary: 'Görüşme özeti girildi.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(editedRetro.statusCode).toBe(200);
      retroVersion = editedRetro.json().jobCardVersion as number;

      const submittedRetro = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            note: 'Onaya gönderildi.',
          },
        },
        service,
      );
      expect(submittedRetro.statusCode).toBe(200);
      retroVersion = submittedRetro.json().version as number;

      const retroWaiting = await readAllProjections(retroId);
      expect(retroWaiting.listItem).toMatchObject({ status: 'WAITING_APPROVAL', pastMeetingResultPending: false });
      expect(retroWaiting.boardItem).toMatchObject({ status: 'WAITING_APPROVAL', pastMeetingResultPending: false });
      expect(retroWaiting.followUpItem).toMatchObject({ status: 'WAITING_APPROVAL', pastMeetingResultPending: false });
      expect(retroWaiting.detail.pastMeetingResultPending).toBe(false);

      // Also verify normal STARTed card through submit -> revision stays false.
      const editedNormal = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${normalId}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: normalVersion,
            meetingAt: normalScheduledAt.toISOString(),
            outcome: 'POSITIVE',
            meetingSummary: 'Normal görüşme özeti.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(editedNormal.statusCode).toBe(200);
      normalVersion = editedNormal.json().jobCardVersion as number;

      const submittedNormal = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${normalId}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: normalVersion,
            note: 'Normal onaya gönderildi.',
          },
        },
        service,
      );
      expect(submittedNormal.statusCode).toBe(200);
      normalVersion = submittedNormal.json().version as number;

      // REQUEST_REVISION -> REVISION_REQUESTED: retrospective card becomes true again; normal card stays false.
      clock.now = new Date(baseline.getTime() + 10 * MINUTE_MS);
      const revRetro = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/request-revision`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            revisionReason: 'Özet detaylandırılmalı.',
          },
        },
        service,
      );
      expect(revRetro.statusCode).toBe(200);
      retroVersion = revRetro.json().version as number;

      const revNormal = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${normalId}/request-revision`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: normalVersion,
            revisionReason: 'Normal revizyon.',
          },
        },
        service,
      );
      expect(revNormal.statusCode).toBe(200);

      const retroRevision = await readAllProjections(retroId);
      expect(retroRevision.listItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: true });
      expect(retroRevision.boardItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: true });
      expect(retroRevision.followUpItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: true });
      expect(retroRevision.detail.pastMeetingResultPending).toBe(true);

      const normalRevision = await readAllProjections(normalId);
      expect(normalRevision.listItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: false });
      expect(normalRevision.boardItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: false });
      expect(normalRevision.followUpItem).toMatchObject({ status: 'REVISION_REQUESTED', pastMeetingResultPending: false });
      expect(normalRevision.detail.pastMeetingResultPending).toBe(false);

      // RESUME -> SUBMIT_FOR_APPROVAL -> APPROVE -> COMPLETED: false everywhere.
      clock.now = new Date(baseline.getTime() + 12 * MINUTE_MS);
      const resumed = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/resume`,
          payload: { clientActionId: randomUUID(), expectedVersion: retroVersion },
        },
        service,
      );
      expect(resumed.statusCode).toBe(200);
      retroVersion = resumed.json().version as number;

      const resubmitted = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            note: 'Revizyon sonrası tekrar gönderildi.',
          },
        },
        service,
      );
      expect(resubmitted.statusCode).toBe(200);
      retroVersion = resubmitted.json().version as number;

      const approved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${retroId}/approve`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: retroVersion,
            note: 'Tamamlandı.',
            fieldVerification: await customerCallback(service, org.manager, retroId),
          },
        },
        service,
      );
      expect(approved.statusCode).toBe(200);

      const retroCompleted = await readAllProjections(retroId, 'closed');
      expect(retroCompleted.listItem).toMatchObject({ status: 'COMPLETED', pastMeetingResultPending: false });
      expect(retroCompleted.boardItem).toBeUndefined();
      expect(retroCompleted.followUpItem).toMatchObject({ status: 'COMPLETED', pastMeetingResultPending: false });
      expect(retroCompleted.detail.pastMeetingResultPending).toBe(false);
    });
  });
});
