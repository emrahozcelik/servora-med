import { randomUUID } from 'node:crypto';

import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { readReservedAt } from './support/db-clock-baseline.js';
import {
  MINUTE_MS,
  buildPmService,
  callJobRoute, customerCallback,
  databaseUrl,
  readDbBaseline,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM PR-1 RED tests — End-to-end retrospective SALES_MEETING + SALE-002 linked sale
 * pair lifecycle: record -> edit result -> create linked sale -> pair submit ->
 * approve; withdraw, request revision, resume; no duplicate sale; normal START path
 * unchanged.
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §5, §6, §8, §9.
 */

async function readVisitDbFacts(pool: Pool, visitId: string) {
  const card = (await pool.query<{
    status: string;
    version: number;
    started_at: Date | null;
    retrospective_recorded_at: Date | null;
  }>(
    `SELECT status, version, started_at, retrospective_recorded_at
       FROM job_cards WHERE id = $1`,
    [visitId],
  )).rows[0]!;

  const startedFacts = (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_card_accountability_facts
      WHERE job_card_id = $1 AND fact_type = 'STARTED'`,
    [visitId],
  )).rows[0]!.n;

  const startLocations = (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_action_locations
      WHERE job_card_id = $1 AND action = 'JOB_STARTED'`,
    [visitId],
  )).rows[0]!.n;

  const lateSubmissionEp1 = (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_card_overdue_incidents
      WHERE job_card_id = $1 AND delay_type = 'LATE_SUBMISSION' AND episode_no = 1`,
    [visitId],
  )).rows[0]!.n;

  const lateStartIncidents = (await pool.query<{
    episode_no: number;
    recovered_at: Date | null;
    recovery_actor_user_id: string | null;
  }>(
    `SELECT episode_no, recovered_at, recovery_actor_user_id
       FROM job_card_overdue_incidents
      WHERE job_card_id = $1 AND delay_type = 'LATE_START'
      ORDER BY episode_no`,
    [visitId],
  )).rows;

  const linkedSalesCount = (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_cards
      WHERE sale_source_visit_id = $1 AND type = 'SALE'`,
    [visitId],
  )).rows[0]!.n;

  return {
    card,
    startedFacts,
    startLocations,
    lateSubmissionEp1,
    lateStartIncidents,
    linkedSalesCount,
  };
}

describe.skipIf(!databaseUrl)('PM PR-1 — Retrospective visit + SALE-002 pair lifecycle (PostgreSQL 17)', () => {
  it('record -> edit result -> create linked sale -> pair submit -> approve preserves retrospective invariants end to end', async () => {
    await withPmSchema('pm_pair_approve', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 180 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 150 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 45 * MINUTE_MS).toISOString();

      const visit = await seedVisitJob(pool, {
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
        jobCardId: visit.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      // 1. Record past meeting.
      const recordActionId = randomUUID();
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/record-past-meeting`,
          payload: {
            clientActionId: recordActionId,
            expectedVersion: visit.version,
            meetingAt,
          },
        },
        service,
      );
      expect(recorded.statusCode).toBe(200);
      const recordInstant = await readReservedAt(pool, visit.id, 'RECORD_PAST_MEETING', recordActionId);
      expect(recorded.json()).toMatchObject({
        status: 'IN_PROGRESS',
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: true,
      });
      let visitVersion = recorded.json().version as number;

      // 2. Edit meeting details.
      const patched = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${visit.id}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            outcome: 'NO_DECISION',
            meetingSummary: 'Klinik ekibiyle ürün sunumu ve fiyat görüşmesi yapıldı.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(patched.statusCode).toBe(200);
      visitVersion = patched.json().jobCardVersion as number;

      let facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.card.started_at).toBeNull();
      expect(facts.card.retrospective_recorded_at?.getTime()).toBe(recordInstant.getTime());

      // 3. Create linked sale from the retrospective IN_PROGRESS visit.
      const saleCreated = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/sales?includeSaleCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedSourceVersion: visitVersion,
            title: 'Ziyaret sonrası ürün satışı',
            soldAt: meetingAt,
            saleContactId: org.metContactId,
            items: [
              { productId: org.products[0]!, quantity: 2 },
              { productId: org.products[1]!, quantity: 5 },
            ],
          },
        },
        service,
      );
      expect(saleCreated.statusCode).toBe(201);
      const saleId = saleCreated.json().jobCardId as string;
      let saleVersion = saleCreated.json().version as number;

      // 4. Pair submit (visit + linked sale).
      const submitted = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'Geçmiş görüşme ve bağlı satış onaya gönderildi.',
          },
        },
        service,
      );
      expect(submitted.statusCode).toBe(200);
      expect(submitted.json()).toMatchObject({
        id: visit.id,
        status: 'WAITING_APPROVAL',
        linkedSaleJobCardId: saleId,
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: false,
      });
      visitVersion = submitted.json().version as number;
      saleVersion = (await pool.query<{ version: number }>(
        `SELECT version FROM job_cards WHERE id = $1`,
        [saleId],
      )).rows[0]!.version;

      facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.card.started_at).toBeNull();
      expect(facts.card.retrospective_recorded_at?.getTime()).toBe(recordInstant.getTime());
      expect(facts.startedFacts).toBe(0);
      expect(facts.startLocations).toBe(0);
      expect(facts.lateSubmissionEp1).toBe(0);

      // 5. Manager pair approve.
      const approved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/approve`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'Onaylandı.',
            fieldVerification: await customerCallback(service, org.manager, visit.id),
          },
        },
        service,
      );
      expect(approved.statusCode).toBe(200);
      expect(approved.json()).toMatchObject({
        id: visit.id,
        status: 'COMPLETED',
        linkedSaleJobCardId: saleId,
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: false,
      });

      facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.card.status).toBe('COMPLETED');
      expect(facts.card.started_at).toBeNull();
      expect(facts.card.retrospective_recorded_at?.getTime()).toBe(recordInstant.getTime());
      expect(facts.startedFacts).toBe(0);
      expect(facts.startLocations).toBe(0);
      expect(facts.lateSubmissionEp1).toBe(0);
      expect(facts.linkedSalesCount).toBe(1);
      expect(facts.lateStartIncidents).toHaveLength(1);
      expect(facts.lateStartIncidents[0]!.recovered_at?.getTime()).toBe(recordInstant.getTime());
      expect(facts.lateStartIncidents[0]!.recovery_actor_user_id).toBe(org.staff.id);

      const saleRow = (await pool.query<{ status: string; started_at: Date | null }>(
        `SELECT status, started_at FROM job_cards WHERE id = $1`,
        [saleId],
      )).rows[0]!;
      expect(saleRow).toEqual({ status: 'COMPLETED', started_at: null });

      const saleStartedFacts = (await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM job_card_accountability_facts
          WHERE job_card_id = $1 AND fact_type = 'STARTED'`,
        [saleId],
      )).rows[0]!.n;
      expect(saleStartedFacts).toBe(0);

      // APPROVE supersedes the remaining OPEN change request.
      const cr = (await pool.query<{ state: string; resolution: string | null }>(
        `SELECT state, resolution FROM job_card_change_requests WHERE id = $1`,
        [requestId],
      )).rows[0]!;
      expect(cr).toEqual({ state: 'CLOSED', resolution: 'SUPERSEDED' });
    });
  });

  it('pair withdraw, revision, and resume preserve retrospective_recorded_at, started_at=NULL, and pastMeetingResultPending', async () => {
    await withPmSchema('pm_pair_rev_wd_res', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 180 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 150 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 45 * MINUTE_MS).toISOString();

      const visit = await seedVisitJob(pool, {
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
        jobCardId: visit.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });

      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const recordActionId = randomUUID();
      const recorded = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/record-past-meeting`,
          payload: { clientActionId: recordActionId, expectedVersion: visit.version, meetingAt },
        },
        service,
      );
      expect(recorded.statusCode).toBe(200);
      const recordInstant = await readReservedAt(pool, visit.id, 'RECORD_PAST_MEETING', recordActionId);

      const patched = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${visit.id}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: recorded.json().version,
            outcome: 'NO_DECISION',
            meetingSummary: 'İlk görüşme özeti.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(patched.statusCode).toBe(200);
      let visitVersion = patched.json().jobCardVersion as number;

      const saleCreated = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/sales?includeSaleCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedSourceVersion: visitVersion,
            title: 'Revizyon döngüsü satışı',
            soldAt: meetingAt,
            saleContactId: org.metContactId,
            items: [{ productId: org.products[0]!, quantity: 1 }],
          },
        },
        service,
      );
      expect(saleCreated.statusCode).toBe(201);
      const saleId = saleCreated.json().jobCardId as string;
      let saleVersion = saleCreated.json().version as number;

      const readSaleVersion = async () => (await pool.query<{ version: number }>(
        `SELECT version FROM job_cards WHERE id = $1`,
        [saleId],
      )).rows[0]!.version;

      // Submit 1 -> WAITING_APPROVAL.
      const sub1 = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'İlk gönderim.',
          },
        },
        service,
      );
      expect(sub1.statusCode).toBe(200);
      visitVersion = sub1.json().version as number;
      saleVersion = await readSaleVersion();

      // Withdraw -> IN_PROGRESS.
      const withdrawn = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/withdraw-from-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
          },
        },
        service,
      );
      expect(withdrawn.statusCode).toBe(200);
      expect(withdrawn.json()).toMatchObject({
        status: 'IN_PROGRESS',
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: true,
      });
      visitVersion = withdrawn.json().version as number;
      saleVersion = await readSaleVersion();

      // Submit 2 -> WAITING_APPROVAL.
      const sub2 = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'İkinci gönderim.',
          },
        },
        service,
      );
      expect(sub2.statusCode).toBe(200);
      visitVersion = sub2.json().version as number;
      saleVersion = await readSaleVersion();

      // Request revision -> REVISION_REQUESTED.
      const revised = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/request-revision`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            revisionReason: 'Ürün adedi netleştirilmeli.',
          },
        },
        service,
      );
      expect(revised.statusCode).toBe(200);
      expect(revised.json()).toMatchObject({
        status: 'REVISION_REQUESTED',
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: true,
      });
      visitVersion = revised.json().version as number;
      saleVersion = await readSaleVersion();

      // Resume -> IN_PROGRESS.
      const resumed = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/resume`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
          },
        },
        service,
      );
      expect(resumed.statusCode).toBe(200);
      expect(resumed.json()).toMatchObject({
        status: 'IN_PROGRESS',
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: true,
      });
      visitVersion = resumed.json().version as number;
      saleVersion = await readSaleVersion();

      // Submit 3 + Approve -> COMPLETED.
      const sub3 = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'Son gönderim.',
          },
        },
        service,
      );
      expect(sub3.statusCode).toBe(200);
      visitVersion = sub3.json().version as number;
      saleVersion = await readSaleVersion();

      const approved = await callJobRoute(
        org.manager,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/approve`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: visitVersion,
            expectedSaleVersion: saleVersion,
            note: 'Son onay.',
            fieldVerification: await customerCallback(service, org.manager, visit.id),
          },
        },
        service,
      );
      expect(approved.statusCode).toBe(200);
      expect(approved.json()).toMatchObject({
        status: 'COMPLETED',
        retrospectiveRecordedAt: recordInstant.toISOString(),
        pastMeetingResultPending: false,
      });

      const facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.card.started_at).toBeNull();
      expect(facts.card.retrospective_recorded_at?.getTime()).toBe(recordInstant.getTime());
      expect(facts.startedFacts).toBe(0);
      expect(facts.startLocations).toBe(0);
      expect(facts.lateSubmissionEp1).toBe(0);
      expect(facts.linkedSalesCount).toBe(1);
      expect(facts.lateStartIncidents).toHaveLength(1);
      expect(facts.lateStartIncidents[0]!.recovered_at?.getTime()).toBe(recordInstant.getTime());
    });
  });

  it('no duplicate sale: rejects a second linked sale on a retrospective visit with 409 SALE_FROM_VISIT_ACTIVE_EXISTS', async () => {
    await withPmSchema('pm_pair_nosale_dup', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 90 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() - 30 * MINUTE_MS);
      const requestedAt = new Date(baseline.getTime() - 20 * MINUTE_MS);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();

      const visit = await seedVisitJob(pool, {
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
        jobCardId: visit.id,
        requestedBy: org.staff.id,
        requestedAt,
        jobStatusAtRequest: 'ACCEPTED',
        state: 'OPEN',
      });
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });

      const rec = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/record-past-meeting`,
          payload: { clientActionId: randomUUID(), expectedVersion: visit.version, meetingAt },
        },
        service,
      );
      expect(rec.statusCode).toBe(200);

      const firstSale = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/sales?includeSaleCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedSourceVersion: rec.json().version,
            title: 'İlk satış',
            soldAt: meetingAt,
            saleContactId: org.metContactId,
            items: [{ productId: org.products[0]!, quantity: 1 }],
          },
        },
        service,
      );
      expect(firstSale.statusCode).toBe(201);

      const dupSale = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/sales?includeSaleCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedSourceVersion: rec.json().version,
            title: 'İkinci mükerrer satış',
            soldAt: meetingAt,
            saleContactId: org.metContactId,
            items: [{ productId: org.products[1]!, quantity: 3 }],
          },
        },
        service,
      );
      expect(dupSale.statusCode).toBe(409);
      expect(dupSale.json()).toMatchObject({ code: 'SALE_FROM_VISIT_ACTIVE_EXISTS' });

      const facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.linkedSalesCount).toBe(1);
    });
  });

  it('normal START path unchanged: sets started_at, keeps retrospective_recorded_at NULL, writes STARTED fact and location, and completes pair flow', async () => {
    await withPmSchema('pm_pair_normal_start', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const org = await seedPmOrg(pool);
      const acceptedAt = new Date(baseline.getTime() - 60 * MINUTE_MS);
      const scheduledAt = new Date(baseline.getTime() - 10 * MINUTE_MS);
      const scheduledEndsAt = new Date(baseline.getTime() + 50 * MINUTE_MS);

      const visit = await seedVisitJob(pool, {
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

      const { service } = buildPmService(pool, clock, {
        pastMeetingRecoveryEnabled: true,
        reverseGeocoder: {
          reverse: async () => ({
            neighborhood: 'Merkez',
            district: 'Çankaya',
            city: 'Ankara',
            approximateLabel: 'Merkez, Çankaya',
          }),
        },
      });

      const startActionId = randomUUID();
      const started = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/start`,
          payload: {
            clientActionId: startActionId,
            expectedVersion: visit.version,
            locationCapture: {
              outcome: 'captured',
              latitude: 39.92077,
              longitude: 32.85411,
              accuracyMeters: 12,
              capturedAt: baseline.toISOString(),
            },
          },
        },
        service,
      );
      expect(started.statusCode).toBe(200);
      const startInstant = await readReservedAt(pool, visit.id, 'START', startActionId);
      expect(started.json()).toMatchObject({
        status: 'IN_PROGRESS',
        retrospectiveRecordedAt: null,
        pastMeetingRecordAvailable: false,
        pastMeetingResultPending: false,
        workflowContext: {
          lifecycle: { startedAt: startInstant.toISOString() },
        },
      });

      // Normal START keeps +15 min future tolerance on meetingAt.
      const futureWithinTolerance = new Date(clock.now.getTime() + 5 * MINUTE_MS).toISOString();
      const patched = await callJobRoute(
        org.staff,
        {
          method: 'PATCH',
          url: `/api/job-cards/${visit.id}/meeting-details?includeMetContactCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: started.json().version,
            meetingAt: futureWithinTolerance,
            outcome: 'NO_DECISION',
            meetingSummary: 'Normal akış görüşmesi.',
            metContactId: org.metContactId,
          },
        },
        service,
      );
      expect(patched.statusCode).toBe(200);

      const sale = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/sales?includeSaleCapability=true`,
          payload: {
            clientActionId: randomUUID(),
            expectedSourceVersion: patched.json().jobCardVersion,
            title: 'Normal akış satışı',
            soldAt: futureWithinTolerance,
            saleContactId: org.metContactId,
            items: [{ productId: org.products[0]!, quantity: 1 }],
          },
        },
        service,
      );
      expect(sale.statusCode).toBe(201);

      const submitted = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${visit.id}/submit-for-approval`,
          payload: {
            clientActionId: randomUUID(),
            expectedVersion: patched.json().jobCardVersion,
            expectedSaleVersion: sale.json().version,
            note: 'Normal akış gönderimi.',
          },
        },
        service,
      );
      expect(submitted.statusCode).toBe(200);

      const facts = await readVisitDbFacts(pool, visit.id);
      expect(facts.card.started_at?.getTime()).toBe(startInstant.getTime());
      expect(facts.card.retrospective_recorded_at).toBeNull();
      expect(facts.startedFacts).toBe(1);
      expect(facts.startLocations).toBe(1);
      expect(facts.linkedSalesCount).toBe(1);
    });
  });
});
