import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { PostgresInterventionOperationsReportReader } from '../src/modules/job-cards/intervention-operations-report-repository.js';
import { InterventionOperationsReportService } from '../src/modules/job-cards/intervention-operations-report.js';
import { AppError } from '../src/errors/index.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { PostgresInterventionHistoryReader } from '../src/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../src/modules/job-cards/intervention-history.js';
import { PostgresInterventionTrackingReader } from '../src/modules/job-cards/intervention-tracking-repository.js';
import { InterventionTrackingService } from '../src/modules/job-cards/intervention-tracking.js';
import { PostgresInterventionQueueReader } from '../src/modules/job-cards/intervention-queue-repository.js';
import { InterventionQueueService } from '../src/modules/job-cards/intervention-queue.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const now = new Date('2026-12-02T12:00:00Z');
const privateText = 'Private RESCUE-006 fixture reason';

async function tenant(pool: Pool, name: string) {
  const organizationId = await insertProofOrg(pool, name);
  await pool.query("UPDATE organizations SET timezone = 'UTC' WHERE id = $1", [organizationId]);
  const managerId = await insertProofUser(pool, organizationId, 'MANAGER');
  const staffId = await insertProofUser(pool, organizationId, 'STAFF');
  return { organizationId, staffId, manager: { id: managerId, role: 'MANAGER' as const, organizationId } };
}

type Tenant = Awaited<ReturnType<typeof tenant>>;

async function insertJob(pool: Pool, t: Tenant) {
  const { rows: [job] } = await pool.query<{ id: string }>(
    `INSERT INTO job_cards (organization_id, type, status, title, assigned_to, created_by,
                           scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1,'SALES_MEETING','NEW','Operations fixture',$2,$3,'2026-12-02T14:00Z',
             '2026-12-02T15:00Z','SALES_MEETING')
     RETURNING id`, [t.organizationId, t.staffId, t.manager.id],
  );
  return job!.id;
}

async function insertOpenRequest(pool: Pool, t: Tenant, jobId: string) {
  const { rows: [request] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_change_requests (organization_id, job_card_id, requested_by, requested_at,
        job_status_at_request, reason_code, reason_text, client_action_id, state)
     VALUES ($1,$2,$3,'2026-12-02T10:00Z','NEW','OTHER',$4,$5,'OPEN') RETURNING id`,
    [t.organizationId, jobId, t.staffId, privateText, randomUUID()],
  );
  return request!.id;
}

function createReport(pool: Pool, clock: () => Date = () => now) {
  return new InterventionOperationsReportService(new PostgresInterventionOperationsReportReader(pool), clock);
}

function onTime(time: string) {
  return `2026-12-02T${time}:00Z`;
}

type OfferState = 'OPEN' | 'DECLINED' | 'ACCEPTED' | 'RELEASED' | 'EXPIRED' | 'WITHDRAWN';

async function insertOffer(pool: Pool, t: Tenant, jobId: string, options: {
  state: OfferState;
  opened: string;
  due?: string;
  closed?: string;
  openedReason?: string;
  closeReason?: string;
  urgency?: string;
  proposalAcceptedAt?: string;
}) {
  const answered = options.state === 'DECLINED' || options.state === 'RELEASED';
  const closedBy = options.state === 'OPEN' || options.state === 'EXPIRED' ? null
    : options.state === 'WITHDRAWN' ? t.manager.id : t.staffId;
  const reason = options.closeReason ?? (answered ? 'OTHER' : null);
  const { rows: [offer] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers (
        organization_id, job_card_id, assignee_user_id, opened_at, opened_reason, opened_by,
        acceptance_due_at, state, closed_at, closed_by, close_reason, close_text, urgent_reason,
        proposed_scheduled_at, proposal_accepted_at, proposal_accepted_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [t.organizationId, jobId, t.staffId, options.opened, options.openedReason ?? 'CREATE', t.manager.id,
      options.due ?? onTime('13:30'), options.state, options.closed ?? null, closedBy,
      reason, answered ? privateText : null, options.urgency ?? null,
      reason === 'SCHEDULE_CONFLICT' ? onTime('16:00') : null, options.proposalAcceptedAt ?? null,
      options.proposalAcceptedAt ? t.manager.id : null],
  );
  return offer!.id;
}

async function addActivity(pool: Pool, t: Tenant, jobId: string, event: string, metadata: Record<string, unknown>, {
  actor = t.manager.id,
  clientActionId = null,
  newValue = null,
}: { actor?: string; clientActionId?: string | null; newValue?: object | null } = {}) {
  await pool.query(
    `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type,
                                         metadata, client_action_id, new_value)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [t.organizationId, jobId, actor, event, metadata, clientActionId, newValue],
  );
}

async function recordRecovery(pool: Pool, t: Tenant, job: string, offerId: string, sourceId: string,
  time = onTime('10:00')) {
  await addActivity(pool, t, job, 'JOB_ASSIGNMENT_OFFER_OPENED', {
    offerId,
    recovery: { v: 1, observedAt: new Date(time).toISOString(),
      sources: [{ kind: 'OFFER', role: 'INTERVENED', id: sourceId, state: 'DECLINED' }] },
  });
}

describe.skipIf(!databaseUrl)('RESCUE-006/A intervention operations report (PostgreSQL)', () => {
  it('reads one data universe for queue rows, totals and continuation', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Operations scope');
      const foreign = await tenant(pool, 'Other scope');
      const ownIds = [
        await insertJob(pool, own), await insertJob(pool, own), await insertJob(pool, own),
      ];
      for (const id of ownIds) await insertOpenRequest(pool, own, id);
      await insertOpenRequest(pool, foreign, await insertJob(pool, foreign));
      const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);

      const all = await queue.list(own.manager, {});
      expect(all.items).toHaveLength(3);
      expect(new Set(all.items.map(item => item.jobCardId))).toEqual(new Set(ownIds));
      const first = await queue.list(own.manager, { limit: '1' });
      expect(first).toMatchObject({ totals: { jobs: 3, cases: 3 } });
      const next = await queue.list(own.manager, { cursor: first.nextCursor });
      expect(next.totals).toEqual(first.totals);
      expect(new Set([first.items[0]?.jobCardId, next.items[0]?.jobCardId]).size).toBe(2);
    });
  });

  it('serves the read-only report with private caching, scoped roles and a defined empty rate', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Report route');
      const report = createReport(pool);
      const app = Fastify();
      await app.register(jobCardRoutes, {
        prefix: '/api/job-cards',
        service: {} as JobCardService,
        interventionOperationsReport: report,
        authenticate: async request => {
          const authorization = request.headers.authorization;
          if (!authorization) throw new AppError('UNAUTHORIZED', 401, 'Test auth required');
          request.currentUser = {
            ...own.manager,
            role: authorization === 'staff' ? 'STAFF' : authorization === 'admin' ? 'ADMIN' : own.manager.role,
          } as typeof request.currentUser;
        },
      });
      try {
        const url = '/api/job-cards/interventions/operations-report';
        for (const [authorization, statusCode] of [['manager', 200], ['admin', 200], ['staff', 403], ['', 401]] as const) {
          const response = await app.inject({ url, headers: { authorization } });
          expect(response.statusCode).toBe(statusCode);
          expect(response.headers['cache-control']).toBe('private, no-store');
          if (statusCode === 200) {
            expect(response.json()).toMatchObject({
              range: { fromDate: '2026-11-26', toDate: '2026-12-02', timeZone: 'UTC' },
              summary: {
                reasons: { totalCases: 0, totalJobs: 0 },
                acceptance: { numerator: 0, denominator: 0, rate: null },
                waiting: { totalJobs: 0, totalCases: 0 },
              },
              detail: null,
            });
          }
        }
        expect((await app.inject({ method: 'POST', url, headers: { authorization: 'manager' } })).statusCode)
          .toBe(404);
      } finally {
        await app.close();
      }
    });
  });


  it('counts offer and request as two cases of one decision and preserves a proven prior acceptance', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Decision attribution');
      const job = await insertJob(pool, own);
      const oldOffer = await insertOffer(pool, own, job, {
        state: 'DECLINED', opened: onTime('09:00'), closed: onTime('09:45'),
      });
      const request = await insertOpenRequest(pool, own, job);
      await pool.query(
        `UPDATE job_card_change_requests SET state = 'CLOSED', resolution = 'RESCHEDULED',
           resolved_at = $2, resolved_by = $3 WHERE id = $1`,
        [request, onTime('11:00'), own.manager.id],
      );
      const newOffer = await insertOffer(pool, own, job, {
        state: 'RELEASED', openedReason: 'REASSIGN', opened: onTime('11:00'), closed: onTime('11:50'),
      });
      await addActivity(pool, own, job, 'JOB_ASSIGNMENT_OFFER_OPENED', { offerId: newOffer, recovery: {
        v: 1, observedAt: new Date(onTime('11:00')).toISOString(), sources: [
          { kind: 'OFFER', role: 'INTERVENED', id: oldOffer, state: 'DECLINED' },
          { kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: request, resolution: 'RESCHEDULED' },
        ],
      }, note: privateText });
      await addActivity(pool, own, job, 'JOB_ACCEPTED', { offerId: newOffer }, { actor: own.staffId });
      const report = createReport(pool);
      const selection = { fromDate: '2026-12-02', toDate: '2026-12-02' };
      const first = await report.list(own.manager, { ...selection, metric: 'DECISIONS', limit: '1' });
      expect(first.summary).toMatchObject({
        reasons: { totalCases: 3, totalJobs: 1 },
        decisions: { totalCases: 3, measurableCases: 2, totalDecisions: 1, medianSeconds: 4_050,
          meanSeconds: 4_050, notMeasurable: { noVerifiedDecision: 1, inconsistentTime: 0 } },
        acceptance: { totalOffers: 1, numerator: 1, denominator: 1, rate: 1, released: 1 },
        waiting: { totalJobs: 1, totalCases: 1, jobs: { longestSeconds: 600 } },
        repeat: { totalOffers: 1, released: 1, liveReenteredJobs: 1 },
        continuity: { actions: [{ action: 'STAFF_CHANGED', count: 1 }], heldVisits: 0 },
      });
      expect(first.detail).toMatchObject({ total: 3, items: [{ sourceId: newOffer, notMeasurable: 'NO_VERIFIED_DECISION' }] });
      expect(JSON.stringify(first)).not.toContain(privateText);
      const next = await report.list(own.manager, { cursor: first.detail?.nextCursor });
      expect(next.summary).toEqual(first.summary);
      expect(next.detail?.items).toMatchObject([
        { sourceId: request, decisionAction: 'REASSIGN', seconds: 3_600 },
        { sourceId: oldOffer, decisionAction: 'REASSIGN', seconds: 4_500 },
      ]);
      await expect(report.list(own.manager, { cursor: first.detail?.nextCursor, metric: 'REASONS' }))
        .rejects.toMatchObject({ statusCode: 400 });

      await pool.query("UPDATE job_cards SET status = 'INVALIDATED', invalidated_at = now(), invalidated_by = $2, invalidation_reason_code = 'OTHER' WHERE id = $1",
        [job, own.manager.id]);
      const invalidated = await report.list(own.manager, { ...selection, metric: 'REASONS' });
      expect(invalidated.summary).toMatchObject({
        reasons: { totalCases: 3, invalidatedCases: 3 },
        decisions: { totalCases: 0 }, acceptance: { denominator: 0 },
        repeat: { totalOffers: 0 }, continuity: { actions: [] },
      });
      expect(invalidated.detail?.items).toHaveLength(3);
      expect(invalidated.detail?.items.every(item => item.metric === 'REASONS' && item.invalidated)).toBe(true);
    });
  });


  it('requires a fresh report when an accepted offer is released between pages', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Release between report pages');
      const accepted = [];
      const acceptedAt = onTime('11:45');
      for (const opening of ['11:00', '11:30']) {
        const job = await insertJob(pool, own);
        const source = await insertOffer(pool, own, job, {
          state: 'DECLINED', opened: onTime('09:00'), closed: onTime('09:45'),
        });
        const offer = await insertOffer(pool, own, job, {
          state: 'ACCEPTED', openedReason: 'REOFFER', opened: onTime(opening), closed: acceptedAt,
        });
        await recordRecovery(pool, own, job, offer, source, onTime(opening));
        await addActivity(pool, own, job, 'JOB_ACCEPTED', { offerId: offer }, { actor: own.staffId });
        await pool.query(
          "UPDATE job_cards SET status = 'ACCEPTED', accepted_at = $2, accepted_by = $3 WHERE id = $1",
          [job, acceptedAt, own.staffId],
        );
        accepted.push({ job, offer });
      }
      const [older, newer] = accepted;
      let clock = now;
      const report = createReport(pool, () => clock);
      const first = await report.list(own.manager, { metric: 'ACCEPTANCE', limit: '1' });
      expect(first.summary.acceptance).toMatchObject({ numerator: 2, denominator: 2, released: 0 });
      expect(first.detail?.items).toMatchObject([{ sourceId: newer.offer, outcome: 'ACCEPTED', released: false }]);
      const cursor = first.detail?.nextCursor;
      expect(cursor).toBeTypeOf('string');

      clock = new Date('2026-12-02T12:00:30Z');
      const unchanged = await report.list(own.manager, { cursor });
      expect(unchanged.evaluatedAt).toBe(first.evaluatedAt);
      expect(unchanged.summary).toEqual(first.summary);
      expect(unchanged.detail?.items).toMatchObject([{ sourceId: older.offer, outcome: 'ACCEPTED', released: false }]);

      await pool.query(
        `WITH returned_job AS (
           UPDATE job_cards SET status = 'NEW', accepted_at = NULL, accepted_by = NULL WHERE id = $1
         )
         UPDATE job_card_assignment_offers SET state = 'RELEASED', closed_at = $3,
           close_reason = 'OTHER', close_text = $4 WHERE id = $2`,
        [older.job, older.offer, onTime('12:01'), privateText],
      );
      clock = new Date(onTime('12:02'));
      await expect(report.list(own.manager, { cursor }))
        .rejects.toMatchObject({ statusCode: 409, code: 'CURSOR_RESTART_REQUIRED' });

      const refreshed = await report.list(own.manager, { metric: 'ACCEPTANCE' });
      expect(refreshed.evaluatedAt).toBe(clock.toISOString());
      expect(refreshed.summary.acceptance).toMatchObject({ numerator: 2, denominator: 2, released: 1 });
      expect(refreshed.detail?.items).toMatchObject([
        { sourceId: newer.offer, outcome: 'ACCEPTED', released: false },
        { sourceId: older.offer, outcome: 'ACCEPTED', released: true },
      ]);
      const earlierWindow = await report.list(own.manager, {
        metric: 'REPEAT', fromDate: '2026-12-01', toDate: '2026-12-01',
      });
      expect(earlierWindow.summary.repeat).toMatchObject({ totalOffers: 0, liveReenteredJobs: 1 });
      expect(earlierWindow.detail).toMatchObject({ total: 0, items: [] });
    });
  });

  it('requires a fresh page when the selected detail changes with the same aggregate totals', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Detail drift with unchanged totals');
      const oldOffer = await insertOffer(pool, own, await insertJob(pool, own), {
        state: 'DECLINED', opened: onTime('09:00'), closed: onTime('09:45'), closeReason: 'OTHER',
      });
      const newOffer = await insertOffer(pool, own, await insertJob(pool, own), {
        state: 'DECLINED', opened: onTime('09:00'), closed: onTime('10:00'), closeReason: 'TOO_FAR',
      });
      const report = createReport(pool);
      const first = await report.list(own.manager, { metric: 'REASONS', limit: '1' });
      expect(first.detail?.items).toMatchObject([{ sourceId: newOffer, reasonCode: 'TOO_FAR' }]);
      expect(first.detail?.nextCursor).toBeTypeOf('string');

      await pool.query(
        `UPDATE job_card_assignment_offers
            SET close_reason = CASE WHEN id = $1 THEN 'TOO_FAR' ELSE 'OTHER' END
          WHERE id IN ($1, $2)`,
        [oldOffer, newOffer],
      );
      const refreshed = await report.list(own.manager, { metric: 'REASONS', limit: '1' });
      expect(refreshed.summary).toEqual(first.summary);
      expect(refreshed.detail?.items).toMatchObject([{ sourceId: newOffer, reasonCode: 'OTHER' }]);
      await expect(report.list(own.manager, { cursor: first.detail?.nextCursor }))
        .rejects.toMatchObject({ statusCode: 409, code: 'CURSOR_RESTART_REQUIRED' });
    });
  });

  it('keeps the C2 decision when a regressed clock puts the offer opening after the report cutoff', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Regressed recovery clock');
      const job = await insertJob(pool, own);
      const source = await insertOffer(pool, own, job, {
        state: 'DECLINED', opened: onTime('12:00'), closed: onTime('11:59'),
      });
      const offer = await insertOffer(pool, own, job, {
        state: 'OPEN', openedReason: 'REOFFER', opened: '2026-12-02T12:00:00.001Z',
      });
      const observedAt = '2026-12-02T11:59:59.997Z';
      await recordRecovery(pool, own, job, offer, source, observedAt);

      let clock = new Date('2026-12-02T11:59:59.996Z');
      const report = createReport(pool, () => clock);
      const beforeDecision = await report.list(own.manager, { metric: 'DECISIONS' });
      expect(beforeDecision.summary.decisions).toMatchObject({
        totalCases: 1, totalDecisions: 0, measurableCases: 0,
      });

      clock = now;
      const beforeLogicalOpening = await report.list(own.manager, { metric: 'DECISIONS' });
      expect(beforeLogicalOpening.summary.decisions).toMatchObject({
        totalCases: 1, totalDecisions: 1, measurableCases: 1, meanSeconds: 59.997,
      });
      expect(beforeLogicalOpening.detail?.items).toMatchObject([{
        sourceId: source, decisionAt: '2026-12-02T11:59:59.997000Z', decisionAction: 'REOFFER',
      }]);
      expect(beforeLogicalOpening.summary.acceptance.totalOffers).toBe(0);
      expect(beforeLogicalOpening.summary.continuity.actions).toEqual([]);

      clock = new Date('2026-12-02T12:00:00.002Z');
      const afterLogicalOpening = await report.list(own.manager, { metric: 'ACCEPTANCE' });
      expect(afterLogicalOpening.summary.decisions.totalDecisions).toBe(1);
      expect(afterLogicalOpening.summary.acceptance).toMatchObject({ totalOffers: 1, open: 1 });
      expect(afterLogicalOpening.detail?.items).toMatchObject([{ sourceId: offer, outcome: 'OPEN' }]);
    });
  });

  it('keeps C1 event and source dates distinct and never counts a continued offer as a second decision', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Different cohort anchors');
      const job = await insertJob(pool, own);
      const oldOffer = await insertOffer(pool, own, job, {
        state: 'WITHDRAWN', opened: '2026-12-01T23:50:00Z', closed: onTime('11:00'),
        urgency: 'SHORT_NOTICE', closeReason: 'RESCHEDULED',
      });
      const root = await insertOffer(pool, own, job, {
        state: 'WITHDRAWN', openedReason: 'RESCHEDULE', opened: onTime('11:00'), closed: onTime('11:30'),
        closeReason: 'REASSIGNED',
      });
      const next = await insertOffer(pool, own, job, { state: 'OPEN', openedReason: 'REASSIGN', opened: onTime('11:30') });
      const evidence = { v: 1, observedAt: new Date(onTime('11:00')).toISOString(),
        sources: [{ kind: 'OFFER', role: 'INTERVENED', id: oldOffer, state: 'OPEN_URGENT' }] };
      await addActivity(pool, own, job, 'JOB_ASSIGNMENT_OFFER_OPENED', { offerId: root, recovery: evidence });
      await addActivity(pool, own, job, 'JOB_ASSIGNMENT_OFFER_OPENED', {
        offerId: next, recovery: { ...evidence, continuesOfferId: root },
      });

      const routine = await insertJob(pool, own);
      const routineOffer = await insertOffer(pool, own, routine, {
        state: 'ACCEPTED', openedReason: 'REASSIGN', opened: onTime('10:00'), closed: onTime('10:20'),
      });
      await addActivity(pool, own, routine, 'JOB_ASSIGNMENT_OFFER_OPENED', {
        offerId: routineOffer,
        recovery: { ...evidence, sources: [{ kind: 'CHANGE_REQUEST', role: 'CONTEXT', resolution: null, id: randomUUID() }] },
      });
      const c1 = new InterventionHistoryService(new PostgresInterventionHistoryReader(pool), () => now);
      expect(await c1.list(own.manager, {})).toMatchObject({ totalEpisodes: 1 });
      const c3 = new InterventionTrackingService(new PostgresInterventionTrackingReader(pool), () => now);
      expect(await c3.list(own.manager, {})).toMatchObject({ totalJobs: 1, items: [{ offer: { id: next } }] });

      const report = createReport(pool);
      const firstDay = await report.list(own.manager, {
        fromDate: '2026-12-01', toDate: '2026-12-01', metric: 'DECISIONS',
      });
      expect(firstDay.summary).toMatchObject({
        reasons: { totalCases: 0 }, decisions: { totalCases: 1, totalDecisions: 1, medianSeconds: 40_200 },
        acceptance: { totalOffers: 0 }, tracking: { totalOffers: 1, longestSeconds: 1_800 },
      });
      expect(firstDay.detail).toMatchObject({ total: 1, items: [{ sourceId: oldOffer, decisionAction: 'RESCHEDULE' }] });
      const secondDay = await report.list(own.manager, {
        fromDate: '2026-12-02', toDate: '2026-12-02', metric: 'ACCEPTANCE',
      });
      expect(secondDay.summary).toMatchObject({
        reasons: { totalCases: 1 }, decisions: { totalCases: 0 },
        acceptance: { totalOffers: 2, open: 1, withdrawn: 1, denominator: 0, unverifiedCandidates: 1 },
        continuity: { actions: [{ action: 'RESCHEDULED_SAME_STAFF', count: 1 }, { action: 'STAFF_CHANGED', count: 1 }] },
      });
      expect(secondDay.detail?.items).toMatchObject([
        { sourceId: next, outcome: 'OPEN' }, { sourceId: root, outcome: 'WITHDRAWN' },
        { sourceId: routineOffer, outcome: 'UNVERIFIED' },
      ]);
    });
  });


  it('reclassifies a reserved answer and uses a worker-delayed deadline and local DST boundaries', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Effective expiry');
      const job = await insertJob(pool, own);
      const source = await insertOffer(pool, own, job, {
        state: 'DECLINED', opened: onTime('09:00'), closed: onTime('09:45'),
      });
      const offer = await insertOffer(pool, own, job, {
        state: 'OPEN', openedReason: 'REOFFER', opened: onTime('10:00'), due: onTime('12:00'),
      });
      await recordRecovery(pool, own, job, offer, source);
      const workerJob = await insertJob(pool, own);
      const workerSource = await insertOffer(pool, own, workerJob, {
        state: 'DECLINED', opened: onTime('09:00'), closed: onTime('10:15'),
      });
      const workerOffer = await insertOffer(pool, own, workerJob, {
        state: 'EXPIRED', openedReason: 'REOFFER', opened: onTime('10:20'), due: onTime('11:15'), closed: onTime('11:50'),
      });
      await recordRecovery(pool, own, workerJob, workerOffer, workerSource);
      let clock = new Date('2026-12-02T12:00:15Z');
      const report = createReport(pool, () => clock);
      const selection = { fromDate: '2026-12-02', toDate: '2026-12-02', metric: 'REPEAT' };
      const before = await report.list(own.manager, selection);
      expect(before.summary).toMatchObject({
        acceptance: { expired: 2, denominator: 2, rate: 0 },
        repeat: { expired: 2 },
        decisions: { measurableCases: 1, notMeasurable: { inconsistentTime: 1 } },
      });
      expect(before.detail?.items).toMatchObject([
        { sourceId: offer, at: '2026-12-02T12:00:00.000000Z' },
        { sourceId: workerOffer, at: '2026-12-02T11:15:00.000000Z' },
      ]);
      await pool.query(
        `INSERT INTO job_card_lifecycle_intents (
           organization_id, job_card_id, user_id, client_action_id, operation_key, command,
           expected_version, state, reserved_at, expires_at)
         VALUES ($1,$2,$3,$4,'JOB_ACCEPT_ASSIGNMENT','ACCEPT_ASSIGNMENT',1,'PENDING',
                '2026-12-02T11:59:40Z','2026-12-02T12:00:40Z')`,
        [own.organizationId, job, own.staffId, randomUUID()],
      );
      const reserved = await report.list(own.manager, selection);
      expect(reserved.summary.acceptance).toMatchObject({ expired: 1, denominator: 1, open: 1 });
      await pool.query(
        "UPDATE job_card_assignment_offers SET state = 'ACCEPTED', closed_at = '2026-12-02T11:59:40Z', closed_by = $2 WHERE id = $1",
        [offer, own.staffId],
      );
      clock = new Date('2026-12-02T12:00:30Z');
      const accepted = await report.list(own.manager, selection);
      expect(accepted.summary.acceptance).toMatchObject({ numerator: 1, denominator: 2, expired: 1, rate: 0.5 });

      await pool.query("UPDATE organizations SET timezone = 'Europe/Berlin' WHERE id = $1", [own.organizationId]);
      expect((await report.list(own.manager, { fromDate: '2026-03-29', toDate: '2026-03-29' })).range)
        .toMatchObject({ startAt: '2026-03-28T23:00:00.000000Z', endExclusiveAt: '2026-03-29T22:00:00.000000Z' });
    });
  });


  it('classifies continuity only from canonical proposal, cancellation and replacement evidence', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Continuity proof');
      const proposalJob = await insertJob(pool, own);
      const proposalAt = onTime('10:30');
      const oldOffer = await insertOffer(pool, own, proposalJob, {
        state: 'DECLINED', opened: onTime('08:00'), closed: onTime('09:00'),
        proposalAcceptedAt: proposalAt, closeReason: 'SCHEDULE_CONFLICT',
      });
      const successor = await insertOffer(pool, own, proposalJob, {
        state: 'RELEASED', openedReason: 'PROPOSAL_ACCEPTED', opened: proposalAt, closed: onTime('11:00'),
      });
      await addActivity(pool, own, proposalJob, 'JOB_ACCEPTED', {
        via: 'TIME_PROPOSAL', proposalOfferId: oldOffer, offerId: successor, proposerId: own.staffId,
      });
      const unverifiedProposalJob = await insertJob(pool, own);
      const unverified = await insertOffer(pool, own, unverifiedProposalJob, {
        state: 'DECLINED', opened: onTime('08:00'), closed: onTime('09:00'),
        proposalAcceptedAt: proposalAt, closeReason: 'SCHEDULE_CONFLICT',
      });
      const forgedSuccessor = await insertOffer(pool, own, unverifiedProposalJob, {
        state: 'ACCEPTED', openedReason: 'PROPOSAL_ACCEPTED', opened: proposalAt, closed: proposalAt,
      });
      await addActivity(pool, own, unverifiedProposalJob, 'JOB_ACCEPTED', {
        via: 'TIME_PROPOSAL', proposalOfferId: unverified, offerId: forgedSuccessor, proposerId: randomUUID(),
      });

      const original = await insertJob(pool, own);
      const replacement = await insertJob(pool, own);
      const ended = await insertJob(pool, own);
      const sameSourceUnrelated = await insertJob(pool, own);
      const notHeldReplacement = await insertJob(pool, own);
      const priorCompletedVisit = await insertJob(pool, own);
      await pool.query(
        `UPDATE job_cards SET status = 'COMPLETED', started_at = $1::timestamptz - interval '15 minutes',
            staff_completed_at = $1, staff_completed_by = $3,
            manager_approved_at = $1, manager_approved_by = $4 WHERE id = ANY($2::uuid[])`,
        [onTime('11:45'), [priorCompletedVisit, replacement, notHeldReplacement], own.staffId, own.manager.id],
      );
      await pool.query(
        `UPDATE job_cards SET engagement_kind = 'FOLLOW_UP', source_job_card_id = $1, follow_up_instructions = 'Fixture'
          WHERE id = ANY($2::uuid[])`,
        [priorCompletedVisit, [original, replacement, ended, sameSourceUnrelated, notHeldReplacement]],
      );

      const cancelledAt = onTime('11:20');
      const cancelAction = randomUUID();
      for (const [jobId, decision, reason] of [[original, 'RESCHEDULE', null], [ended, 'END_CYCLE', 'OTHER']] as const) {
        const req = await insertOpenRequest(pool, own, jobId);
        await pool.query(
          `UPDATE job_cards SET status='CANCELLED', cancelled_at=$2, cancelled_by=$4, cancel_reason='Fixture', follow_up_cycle_end_reason=$3
            WHERE id=$1`,
          [jobId, cancelledAt, reason, own.manager.id],
        );
        await pool.query(
          `UPDATE job_card_change_requests SET state='CLOSED', resolution='CANCELLED', resolved_at=$2, resolved_by=$3
            WHERE id=$1`,
          [req, cancelledAt, own.manager.id],
        );
        await addActivity(pool, own, jobId, 'JOB_CANCELLED', {
          followUpContinuity: decision === 'RESCHEDULE' ? { decision, scheduledAt: onTime('14:00') }
            : { decision, endReason: reason },
        }, { clientActionId: decision === 'RESCHEDULE' ? cancelAction : randomUUID(), newValue: { status: 'CANCELLED' } });
      }
      for (const [jobId, actionId] of [[replacement, cancelAction], [sameSourceUnrelated, randomUUID()]]) {
        await addActivity(pool, own, jobId, 'JOB_CREATED', {
          replacesJobCardId: original, sourceJobCardId: priorCompletedVisit,
        }, { clientActionId: actionId });
      }
      await pool.query(
        `INSERT INTO job_card_meeting_details (organization_id, job_card_id, meeting_at, outcome, unsuccessful_reason_code)
         VALUES ($1,$2,$3,'POSITIVE',NULL),($1,$4,NULL,'FOLLOW_UP_REQUIRED','OTHER')`,
        [own.organizationId, replacement, onTime('11:40'), notHeldReplacement],
      );

      const report = createReport(pool);
      const page = await report.list(own.manager, { metric: 'CONTINUITY' });
      expect(page.summary).toMatchObject({
        decisions: { totalDecisions: 1, actions: [{ action: 'PROPOSAL_ACCEPTED', count: 1 }] },
        acceptance: { proposalAccepted: 1, denominator: 0 },
        repeat: { totalOffers: 1, released: 1 },
        continuity: { heldVisits: 1, actions: [
          { action: 'FOLLOW_UP_CYCLE_ENDED', count: 1 },
          { action: 'JOB_CANCELLED', count: 2 },
          { action: 'PROPOSAL_ACCEPTED', count: 1 },
          { action: 'REPLACEMENT_VISIT_CREATED', count: 1 },
        ] },
      });
      expect(page.detail?.items).toContainEqual(expect.objectContaining({
        action: 'REPLACEMENT_VISIT_CREATED', jobCardId: original, visitJobId: replacement, visitHeld: true,
      }));
      await pool.query(
        `UPDATE job_card_meeting_details SET meeting_at=NULL, outcome='FOLLOW_UP_REQUIRED',
           unsuccessful_reason_code='OTHER' WHERE job_card_id=$1`, [replacement],
      );
      const notHeld = await report.list(own.manager, { metric: 'CONTINUITY' });
      expect(notHeld.summary.continuity.heldVisits).toBe(0);
      expect(notHeld.detail?.items?.find(item => item.metric === 'CONTINUITY'
        && item.action === 'REPLACEMENT_VISIT_CREATED')).toMatchObject({ visitHeld: false });

      const conflictingSource = await insertOffer(pool, own, proposalJob, {
        state: 'DECLINED', opened: onTime('07:30'), closed: onTime('08:00'),
        proposalAcceptedAt: proposalAt, closeReason: 'SCHEDULE_CONFLICT',
      });
      await addActivity(pool, own, proposalJob, 'JOB_ACCEPTED', {
        via: 'TIME_PROPOSAL', proposalOfferId: conflictingSource, offerId: successor, proposerId: own.staffId,
      });
      const conflict = await report.list(own.manager, {});
      expect(conflict.summary.acceptance.proposalAccepted).toBe(0);
      expect(conflict.summary.repeat.totalOffers).toBe(0);
    });
  });


  it('matches a RESCHEDULE replacement only on the exact source relation', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const own = await tenant(pool, 'Replacement source relation');
      const { rows: [customerA, customerB] } = await pool.query<{ id: string }>(
        `INSERT INTO customers (organization_id, name, customer_type)
         VALUES ($1,'Clinic A','clinic'),($1,'Clinic B','clinic') RETURNING id`,
        [own.organizationId],
      );
      const visit = await insertJob(pool, own);
      const otherVisit = await insertJob(pool, own);

      async function cancelledOriginal(customerId: string) {
        const job = await insertJob(pool, own);
        await pool.query(
          `UPDATE job_cards SET engagement_kind = 'FOLLOW_UP', source_job_card_id = $2,
             follow_up_instructions = 'Fixture', customer_id = $3 WHERE id = $1`,
          [job, visit, customerId],
        );
        const request = await insertOpenRequest(pool, own, job);
        const cancelledAt = onTime('11:20');
        const clientActionId = randomUUID();
        await pool.query(
          `UPDATE job_cards SET status='CANCELLED', cancelled_at=$2, cancelled_by=$3,
             cancel_reason='Fixture' WHERE id=$1`,
          [job, cancelledAt, own.manager.id],
        );
        await pool.query(
          `UPDATE job_card_change_requests SET state='CLOSED', resolution='CANCELLED',
             resolved_at=$2, resolved_by=$3 WHERE id=$1`,
          [request, cancelledAt, own.manager.id],
        );
        await addActivity(pool, own, job, 'JOB_CANCELLED', {
          followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: onTime('14:00') },
        }, { clientActionId, newValue: { status: 'CANCELLED' } });
        return { job, clientActionId };
      }

      async function replacementFor(original: { job: string; clientActionId: string }, overrides: {
        customerId?: string;
        engagementKind?: string;
        jobSourceJobCardId?: string;
        metadataSourceJobCardId?: string;
        actor?: string;
        clientActionId?: string;
      } = {}) {
        const job = await insertJob(pool, own);
        await pool.query(
          `UPDATE job_cards SET engagement_kind = $2, source_job_card_id = $3,
             follow_up_instructions = 'Fixture', customer_id = $4
            WHERE id = $1`,
          [job, overrides.engagementKind ?? 'FOLLOW_UP', overrides.jobSourceJobCardId ?? visit,
            overrides.customerId ?? customerA!.id],
        );
        await addActivity(pool, own, job, 'JOB_CREATED', {
          replacesJobCardId: original.job,
          sourceJobCardId: overrides.metadataSourceJobCardId ?? visit,
        }, {
          actor: overrides.actor ?? own.manager.id,
          clientActionId: overrides.clientActionId ?? original.clientActionId,
        });
        return job;
      }

      const exactOriginal = await cancelledOriginal(customerA!.id);
      const exact = await replacementFor(exactOriginal);
      const wrongAction = await cancelledOriginal(customerA!.id);
      await replacementFor(wrongAction, { clientActionId: randomUUID() });
      const wrongCustomer = await cancelledOriginal(customerA!.id);
      await replacementFor(wrongCustomer, { customerId: customerB!.id });
      const wrongEngagement = await cancelledOriginal(customerA!.id);
      await replacementFor(wrongEngagement, { engagementKind: 'SALES_MEETING' });
      const wrongSource = await cancelledOriginal(customerA!.id);
      await replacementFor(wrongSource, { jobSourceJobCardId: otherVisit });
      const wrongActor = await cancelledOriginal(customerA!.id);
      await replacementFor(wrongActor, { actor: own.staffId });

      const report = createReport(pool);
      const page = await report.list(own.manager, { metric: 'CONTINUITY' });
      expect(page.summary.continuity).toMatchObject({
        heldVisits: 0,
        actions: [
          { action: 'JOB_CANCELLED', count: 6 },
          { action: 'REPLACEMENT_VISIT_CREATED', count: 1 },
        ],
      });
      const replacements = page.detail?.items?.filter(item => item.metric === 'CONTINUITY'
        && item.action === 'REPLACEMENT_VISIT_CREATED') ?? [];
      expect(replacements).toMatchObject([{ jobCardId: exactOriginal.job, visitJobId: exact, visitHeld: false }]);
    });
  });


  it('uses one bounded read and profiles a dense 31-day tenant on PostgreSQL', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      for (const size of [310, 3_100]) {
        const own = await tenant(pool, `Operations profile ${size}`);
        await pool.query(
          `WITH generated AS MATERIALIZED (
             SELECT gen_random_uuid() AS job_id, gen_random_uuid() AS source_id, gen_random_uuid() AS offer_id,
                    g, '2026-11-02T08:00Z'::timestamptz + (g % 31) * interval '1 day' AS anchor
               FROM generate_series(1,$4::int) g
           ), jobs AS (
             INSERT INTO job_cards (id, organization_id, type, status, title, assigned_to, created_by,
                                    scheduled_at, scheduled_ends_at, engagement_kind, accepted_at, accepted_by)
             SELECT job_id, $1, 'SALES_MEETING', CASE WHEN g % 10 < 2 THEN 'NEW' ELSE 'ACCEPTED' END,
                    'Synthetic operation', $2::uuid, $3, '2026-12-02T14:00Z', '2026-12-02T15:00Z', 'SALES_MEETING',
                    CASE WHEN g % 10 >= 2 THEN anchor + interval '45 minutes' END,
                    CASE WHEN g % 10 >= 2 THEN $2::uuid END
               FROM generated
           ), sources AS (
             INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id,
               opened_at, opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
             SELECT source_id, $1, job_id, $2::uuid, anchor, 'CREATE', $3, anchor + interval '1 hour',
                    'DECLINED', anchor + interval '15 minutes', $2::uuid, 'OTHER', 'Synthetic decline' FROM generated
           ), successors AS (
             INSERT INTO job_card_assignment_offers (id, organization_id, job_card_id, assignee_user_id,
               opened_at, opened_reason, opened_by, acceptance_due_at, state, closed_at, closed_by, close_reason, close_text)
             SELECT offer_id, $1, job_id, $2::uuid, anchor + interval '30 minutes', 'REOFFER', $3,
                    CASE WHEN g % 10 = 0 THEN '2026-12-02T12:30Z' ELSE anchor + interval '90 minutes' END,
                    CASE WHEN g % 10 = 0 THEN 'OPEN' WHEN g % 10 = 1 THEN 'DECLINED' ELSE 'ACCEPTED' END,
                    CASE WHEN g % 10 <> 0 THEN anchor + interval '45 minutes' END,
                    CASE WHEN g % 10 <> 0 THEN $2::uuid END,
                    CASE WHEN g % 10 = 1 THEN 'OTHER' END,
                    CASE WHEN g % 10 = 1 THEN 'Synthetic repeat' END FROM generated
           )
           INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata)
           SELECT $1, job_id, $3, 'JOB_ASSIGNMENT_OFFER_OPENED', jsonb_build_object('offerId', offer_id,
                    'recovery', jsonb_build_object('v', 1, 'observedAt',
                      to_char((anchor + interval '30 minutes') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                      'sources', jsonb_build_array(jsonb_build_object(
                        'kind','OFFER','role','INTERVENED','id',source_id,'state','DECLINED'))))
             FROM generated`, [own.organizationId, own.staffId, own.manager.id, size],
        );
        await pool.query('ANALYZE job_cards, job_card_assignment_offers, job_card_activity_logs, job_card_change_requests');
        const report = createReport(pool);
        const queries = vi.spyOn(pool, 'query');
        let first;
        let captured;
        try {
          first = await report.list(own.manager, {
            fromDate: '2026-11-02', toDate: '2026-12-02', metric: 'REASONS',
          });
          expect(queries).toHaveBeenCalledTimes(1);
          captured = queries.mock.calls[0]!;
        } finally {
          queries.mockRestore();
        }
        expect(first.summary).toMatchObject({
          reasons: { totalJobs: size, totalCases: size + size / 10 },
          acceptance: { totalOffers: size, numerator: size * 0.8, denominator: size * 0.9, open: size * 0.1 },
          waiting: { totalJobs: size * 0.1 },
          tracking: { totalOffers: size * 0.1 },
        });
        expect(first.detail?.items).toHaveLength(25);
        const second = await report.list(own.manager, { cursor: first.detail?.nextCursor });
        expect(second.detail?.total).toBe(first.detail?.total);
        const ids = [...first.detail!.items, ...second.detail!.items].map(item => item.sourceId);
        expect(new Set(ids).size).toBe(50);
        const bytes = Buffer.byteLength(JSON.stringify(first));
        expect(bytes).toBeLessThan(25_000);

        const [query, values] = captured;
        type Plan = { 'Actual Rows': number; 'Shared Hit Blocks': number; 'Temp Written Blocks': number;
          'Index Name'?: string; Plans?: Plan[] };
        const { rows } = await pool.query<{ 'QUERY PLAN': Array<{
          Plan: Plan; 'Planning Time': number; 'Execution Time': number; JIT?: { Timing?: { Total: number } };
        }> }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${String(query)}`, values);
        const profile = rows[0]['QUERY PLAN'][0];
        const indexes = new Set<string>();
        function readPlan(plan: Plan) {
          if (plan['Index Name']) indexes.add(plan['Index Name']);
          for (const child of plan.Plans ?? []) readPlan(child);
        }
        readPlan(profile.Plan);
        expect(profile.Plan['Actual Rows']).toBe(1);
        console.info('JOB-018 profile', JSON.stringify({
          size, bytes, planningMs: profile['Planning Time'], executionMs: profile['Execution Time'],
          sharedHits: profile.Plan['Shared Hit Blocks'], temporaryWrites: profile.Plan['Temp Written Blocks'],
          jitMs: profile.JIT?.Timing?.Total ?? 0,
          indexes: [...indexes].sort(),
        }));
      }
    });
  }, 120_000);

});
