import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import { PostgresInterventionHistoryReader } from '../src/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../src/modules/job-cards/intervention-history.js';
import { PostgresInterventionQueueReader } from '../src/modules/job-cards/intervention-queue-repository.js';
import { InterventionQueueService } from '../src/modules/job-cards/intervention-queue.js';
import type { RecoverySource } from '../src/modules/job-cards/intervention-recovery-evidence.js';
import { PostgresInterventionTrackingReader } from '../src/modules/job-cards/intervention-tracking-repository.js';
import { InterventionTrackingService } from '../src/modules/job-cards/intervention-tracking.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const now = new Date('2026-12-02T12:00:00.000Z');
const observed = '2026-12-02T11:00:00.000Z';
const originOpened = '2026-12-02T10:00:00.000Z';
const due = '2026-12-02T12:30:00.000Z';
const privateText = 'Private fixture note';

async function tenant(pool: Pool, name: string) {
  const organizationId = await insertProofOrg(pool, name);
  const [managerId, staffId, otherStaffId] = await Promise.all([
    insertProofUser(pool, organizationId, 'MANAGER'),
    insertProofUser(pool, organizationId, 'STAFF'),
    insertProofUser(pool, organizationId, 'STAFF'),
  ]);
  return { organizationId, managerId, staffId, otherStaffId,
    manager: { id: managerId, organizationId, role: 'MANAGER' as const } };
}

type Tenant = Awaited<ReturnType<typeof tenant>>;

async function job(pool: Pool, t: Tenant, type = 'PRODUCT_DELIVERY', id = randomUUID()) {
  await pool.query(
    `INSERT INTO job_cards (id, organization_id, type, status, title, assigned_to, created_by,
                            version, scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1,$2,$3::varchar,'NEW','Tracking fixture',$4,$5,2,'2026-12-02T14:00Z','2026-12-02T15:00Z',
             CASE WHEN $3::varchar = 'SALES_MEETING' THEN 'SALES_MEETING' END)`,
    [id, t.organizationId, type, t.staffId, t.managerId],
  );
  return id;
}

async function offer(pool: Pool, t: Tenant, jobId: string, {
  openedAt = observed, dueAt = due, assignee = t.staffId,
  state = 'OPEN', reason = 'REASSIGN', urgency = null,
}: {
  openedAt?: string; dueAt?: string; assignee?: string; state?: string;
  reason?: string; urgency?: 'SHORT_NOTICE' | null;
} = {}) {
  const { rows: [row] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason, opened_by,
        acceptance_due_at, urgent_reason, state, closed_at, closed_by, close_reason, close_text)
     VALUES ($1,$2,$3::uuid,$4,$5,$6,$7,$8,$9::varchar,
       CASE WHEN $9::varchar <> 'OPEN' THEN $10::timestamptz END,
       CASE WHEN $9::varchar NOT IN ('OPEN','EXPIRED') THEN $3::uuid END,
       CASE WHEN $9::varchar IN ('DECLINED','RELEASED') THEN 'OTHER'
            WHEN $9::varchar = 'WITHDRAWN' THEN 'REASSIGNED' END,
       CASE WHEN $9::varchar IN ('DECLINED','RELEASED') THEN $11 END) RETURNING id`,
    [t.organizationId, jobId, assignee, openedAt, reason, t.managerId,
      dueAt, urgency, state, observed, privateText],
  );
  return row.id;
}

async function evidence(pool: Pool, t: Tenant, jobId: string, offerId: string, recovery?: unknown) {
  await pool.query(
    `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata)
     VALUES ($1,$2,$3,'JOB_ASSIGNMENT_OFFER_OPENED',$4::jsonb)`,
    [t.organizationId, jobId, t.managerId, JSON.stringify({ offerId, recovery, unrelated: privateText })],
  );
}

const causal = (id: string): RecoverySource => ({ kind: 'OFFER', role: 'INTERVENED', id, state: 'DECLINED' });
const context = (id: string): RecoverySource => ({ kind: 'CHANGE_REQUEST', role: 'CONTEXT', id, resolution: null });
const resolved = (id: string): RecoverySource => ({ kind: 'CHANGE_REQUEST', role: 'RESOLVED', id, resolution: 'RESCHEDULED' });
const proof = (sources: RecoverySource[], continuesOfferId?: string) => ({
  v: 1, observedAt: observed, sources, continuesOfferId,
});

async function tracked(pool: Pool, t: Tenant, jobId: string, options?: Parameters<typeof offer>[3]) {
  const sourceId = await offer(pool, t, jobId, { state: 'DECLINED', reason: 'CREATE', openedAt: originOpened });
  const offerId = await offer(pool, t, jobId, options);
  await evidence(pool, t, jobId, offerId, proof([causal(sourceId)]));
  return { sourceId, offerId };
}

async function request(pool: Pool, t: Tenant, jobId: string) {
  const { rows: [row] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_change_requests
       (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
        reason_code, reason_text, client_action_id, state)
     VALUES ($1,$2,$3,$4,'NEW','OTHER',$5,$6,'OPEN') RETURNING id`,
    [t.organizationId, jobId, t.staffId, originOpened, privateText, randomUUID()],
  );
  return row.id;
}

async function close(pool: Pool, t: Tenant, requestId: string, resolution: string, at = observed, actor = t.managerId) {
  await pool.query(
    `UPDATE job_card_change_requests SET state = 'CLOSED', resolution = $2, resolved_at = $3,
       resolved_by = $4, resolution_note = $5 WHERE id = $1`,
    [requestId, resolution, at, actor, privateText],
  );
}

const tracking = (pool: Pool, clock = () => now, key?: Buffer) =>
  new InterventionTrackingService(new PostgresInterventionTrackingReader(pool), clock, key);
const active = (pool: Pool, clock = () => now, key?: Buffer) =>
  new InterventionQueueService(new PostgresInterventionQueueReader(pool), clock, key);
const ids = (page: { items: Array<{ jobCardId: string }> }) => page.items.map(item => item.jobCardId);

describe.skipIf(!databaseUrl)('RESCUE-005/C3 PostgreSQL tracking', () => {
  it('projects one verified member with a tenant-safe DTO and uses only the canonical latest offer', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Tracking own');
      const foreign = await tenant(pool, 'Tracking foreign');
      const otherJob = await job(pool, foreign);
      const visible = await job(pool, t, 'SALES_MEETING');
      const { sourceId, offerId } = await tracked(pool, t, visible);
      await tracked(pool, foreign, otherJob);
      await tracked(pool, t, await job(pool, t, 'GENERAL_TASK'));
      const unknown = await job(pool, t);
      await evidence(pool, t, unknown, await offer(pool, t, unknown));
      const notCanonical = await job(pool, t);
      await tracked(pool, t, notCanonical);
      await offer(pool, t, notCanonical, { state: 'ACCEPTED', openedAt: '2026-12-02T11:01Z' });
      const result = await tracking(pool).list(t.manager, {});
      expect(result).toMatchObject({
        evaluatedAt: now.toISOString(), nextRefreshAt: due, nextCursor: null, totalJobs: 1,
        items: [{
          jobCardId: visible, jobType: 'SALES_MEETING', customer: null,
          assignee: { id: t.staffId, active: true },
          offer: { id: offerId, openedAt: '2026-12-02T11:00:00.000000Z', openedReason: 'REASSIGN',
            openedByUserId: t.managerId, acceptanceDueAt: '2026-12-02T12:30:00.000000Z' },
          recovery: { sources: [causal(sourceId)], continuesOfferId: null },
        }],
      });
      const response = JSON.stringify(result);
      for (const privateValue of [privateText, otherJob, 'observedAt', 'unrelated']) {
        expect(response).not.toContain(privateValue);
      }
      expect(ids(await active(pool).list(t.manager, {}))).not.toContain(visible);
      expect(ids(await tracking(pool).list(foreign.manager, {}))).toEqual([otherJob]);
    });
  });

  const excludedOffers: Array<{
    scenario: string;
    options: NonNullable<Parameters<typeof offer>[3]>;
    needsAction: boolean;
  }> = [
    { scenario: 'routine opening', options: { reason: 'CREATE' }, needsAction: false },
    { scenario: 'offboarding transfer', options: { reason: 'OFFBOARDING_TRANSFER' }, needsAction: false },
    { scenario: 'proposal accepted at opening', options: { state: 'ACCEPTED', reason: 'RESCHEDULE' }, needsAction: false },
    { scenario: 'withdrawal', options: { state: 'WITHDRAWN' }, needsAction: false },
    { scenario: 'decline', options: { state: 'DECLINED' }, needsAction: true },
    { scenario: 'release', options: { state: 'RELEASED' }, needsAction: true },
    { scenario: 'persisted expiry', options: { state: 'EXPIRED' }, needsAction: true },
    { scenario: 'urgent successor', options: { urgency: 'SHORT_NOTICE' }, needsAction: true },
    { scenario: 'unmaterialized expiry', options: { dueAt: now.toISOString() }, needsAction: true },
    { scenario: 'nonfinite deadline', options: { dueAt: 'infinity' }, needsAction: false },
  ];

  it.each(excludedOffers)('excludes $scenario from tracking', async ({ scenario, options, needsAction }) => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, scenario);
      const jobId = await job(pool, t);
      await tracked(pool, t, jobId, options);
      expect(await tracking(pool).list(t.manager, {})).toMatchObject({ totalJobs: 0, items: [], nextRefreshAt: null });
      expect(ids(await active(pool).list(t.manager, {}))).toEqual(needsAction ? [jobId] : []);
    });
  });

  it('excludes an offer made to a former assignee', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Former assignee');
      await tracked(pool, t, await job(pool, t), { assignee: t.otherStaffId });
      expect(await tracking(pool).list(t.manager, {})).toMatchObject({ totalJobs: 0, items: [], nextRefreshAt: null });
    });
  });

  it.each(['CANCELLED', 'INVALIDATED'])('excludes a %s job even if its latest offer is still answerable', async status => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, status);
      const jobId = await job(pool, t);
      await tracked(pool, t, jobId);
      const read = () => tracking(pool).list(t.manager, {});
      expect(ids(await read())).toEqual([jobId]);
      await pool.query(
        `UPDATE job_cards SET status = $2::varchar,
           cancelled_at = CASE WHEN $2::varchar = 'CANCELLED' THEN $3::timestamptz END,
           cancelled_by = CASE WHEN $2::varchar = 'CANCELLED' THEN $4::uuid END,
           cancel_reason = CASE WHEN $2::varchar = 'CANCELLED' THEN 'Synthetic cancellation' END,
           invalidated_at = CASE WHEN $2::varchar = 'INVALIDATED' THEN $3::timestamptz END,
           invalidated_by = CASE WHEN $2::varchar = 'INVALIDATED' THEN $4::uuid END,
           invalidation_reason_code = CASE WHEN $2::varchar = 'INVALIDATED' THEN 'DUPLICATE' END
         WHERE id = $1`, [jobId, status, now, t.managerId],
      );
      expect(await read()).toMatchObject({ totalJobs: 0, items: [], nextRefreshAt: null });
      expect(ids(await active(pool).list(t.manager, {}))).toEqual([]);
    });
  });

  it('excludes malformed evidence, duplicate OPENED rows and missing, cross-job or cross-tenant sources', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Unknown own');
      const foreign = await tenant(pool, 'Unknown foreign');
      const { sourceId: otherSource } = await tracked(pool, foreign, await job(pool, foreign));
      const { offerId: sameTenantOther } = await tracked(pool, t, await job(pool, t));
      const good = await job(pool, t);
      await tracked(pool, t, good);
      const duplicate = await job(pool, t);
      const duplicateProof = await tracked(pool, t, duplicate, { dueAt: '2026-12-02T12:00:00.000001Z' });
      await evidence(pool, t, duplicate, duplicateProof.offerId.toUpperCase());
      const variants = [
        proof([causal(randomUUID())]), proof([causal(otherSource)]), proof([causal(sameTenantOther)]),
        { ...proof([causal(otherSource)]), v: 2 },
        { ...proof([]), observedAt: '2026-02-30T11:00:00.000Z' },
        { ...proof([]), sources: [{ kind: 'OFFER', role: 'INTERVENED', id: {}, state: 'DECLINED' }] },
      ];
      for (const variant of variants) {
        const id = await job(pool, t);
        await evidence(pool, t, id, await offer(pool, t, id), variant);
      }
      const result = await tracking(pool).list(t.manager, {});
      expect(result.totalJobs).toBe(2);
      expect(result.nextRefreshAt).toBe(due);
      expect(result.items.map(item => item.offer.id)).toContain(sameTenantOther);
      expect(ids(result)).toContain(good);
    });
  });

  it('projects CTX-1, CTX-2, CTX-3, CTX-4 and CTX-5 across tracking and the active read', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Context transitions');
      const trackingRead = () => tracking(pool).list(t.manager, {});
      const activeRead = () => active(pool).list(t.manager, {});
      const contextOnly = await job(pool, t);
      const onlyRequest = await request(pool, t, contextOnly);
      await evidence(pool, t, contextOnly, await offer(pool, t, contextOnly));
      const chain = await job(pool, t);
      const chainRequest = await request(pool, t, chain);
      const { sourceId, offerId: predecessor } = await tracked(pool, t, chain, { state: 'WITHDRAWN' });
      const successor = await offer(pool, t, chain, { openedAt: '2026-12-02T11:01Z' });
      await evidence(pool, t, chain, successor, proof([causal(sourceId)], predecessor));
      expect(new Set(ids(await activeRead()))).toEqual(new Set([contextOnly, chain]));
      expect(ids(await trackingRead())).toEqual([]);
      await close(pool, t, onlyRequest, 'REJECTED', '2026-12-02T11:10Z');
      await close(pool, t, chainRequest, 'REJECTED', '2026-12-02T11:10Z');
      expect(ids(await activeRead())).toEqual([]);
      expect((await trackingRead()).items).toMatchObject([{
        jobCardId: chain, offer: { id: successor },
        recovery: { continuesOfferId: predecessor, sources: [causal(sourceId)] },
      }]);
      const newJob = await job(pool, t);
      const newRequest = await request(pool, t, newJob);
      await close(pool, t, newRequest, 'RESCHEDULED');
      await evidence(pool, t, newJob, await offer(pool, t, newJob), proof([resolved(newRequest)]));
      expect((await trackingRead()).items.find(item => item.jobCardId === newJob)?.recovery)
        .toEqual({ continuesOfferId: null, sources: [resolved(newRequest)] });
      expect(ids(await activeRead())).toEqual([]);
    });
  });

  it('requires resolved row facts and preserves causal evidence with a later-closed context request', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Request facts');
      for (const closeArgs of [
        ['REJECTED', observed, t.managerId],
        ['RESCHEDULED', '2026-12-02T11:01Z', t.managerId],
        ['RESCHEDULED', observed, t.otherStaffId],
        null,
      ] as const) {
        const jobId = await job(pool, t);
        const requestId = await request(pool, t, jobId);
        if (closeArgs) await close(pool, t, requestId, ...closeArgs);
        await evidence(pool, t, jobId, await offer(pool, t, jobId), proof([resolved(requestId)]));
      }
      const laterContext = await job(pool, t);
      for (const [jobId, closesAt, includesCausal] of [
        [laterContext, '2026-12-02T11:01Z', true],
        [await job(pool, t), '2026-12-02T10:59Z', true],
        [await job(pool, t), '2026-12-02T11:01Z', false],
      ] as const) {
        const requestId = await request(pool, t, jobId);
        await close(pool, t, requestId, 'REJECTED', closesAt);
        const source = await offer(pool, t, jobId, { state: 'DECLINED', openedAt: originOpened });
        await evidence(pool, t, jobId, await offer(pool, t, jobId),
          proof(includesCausal ? [context(requestId), causal(source)] : [context(requestId)]));
      }
      const past = await job(pool, t);
      for (const [jobId, jobVersion, previousScheduledAt] of [
        [past, 1, '2026-12-02T10:30:00.000Z'],
        [await job(pool, t), 2, '2026-12-02T10:30:00.000Z'],
        [await job(pool, t), 1, '2026-12-02T11:30:00.000Z'],
      ] as const) {
        await evidence(pool, t, jobId, await offer(pool, t, jobId), proof([
          { kind: 'UNACCEPTED_PAST_START', role: 'INTERVENED', jobVersion, previousScheduledAt },
        ]));
      }
      expect(new Set(ids(await tracking(pool).list(t.manager, {})))).toEqual(new Set([laterContext, past]));
    });
  });

  it('verifies the immediate predecessor without walking through an older ancestor', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'One hop');
      const jobId = await job(pool, t);
      const { sourceId, offerId: origin } = await tracked(pool, t, jobId, { state: 'WITHDRAWN' });
      const intermediate = await offer(pool, t, jobId, { state: 'WITHDRAWN', openedAt: '2026-12-02T11:01Z' });
      await evidence(pool, t, jobId, intermediate, proof([causal(sourceId)], origin));
      const tip = await offer(pool, t, jobId, { openedAt: '2026-12-02T11:02Z' });
      await evidence(pool, t, jobId, tip, proof([causal(sourceId)], intermediate));
      await evidence(pool, t, jobId, origin);
      const read = () => tracking(pool).list(t.manager, {});
      expect((await read()).items[0]?.recovery).toEqual({
        continuesOfferId: intermediate, sources: [causal(sourceId)],
      });
      await pool.query(
        `UPDATE job_card_activity_logs SET metadata = jsonb_set(metadata, '{recovery,sources}', '[]')
         WHERE metadata ->> 'offerId' = $1`, [intermediate],
      );
      expect(await read()).toMatchObject({ totalJobs: 0, nextRefreshAt: null, items: [] });
    });
  });

  it('keeps a live 049 reservation in tracking before deadline and in active at deadline, without a history expiry', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Live reservation');
      const jobId = await job(pool, t);
      const { offerId } = await tracked(pool, t, jobId, { dueAt: now.toISOString() });
      await pool.query(
        `INSERT INTO job_card_lifecycle_intents
           (organization_id, job_card_id, user_id, client_action_id, operation_key, command,
            expected_version, state, reserved_at, expires_at)
         VALUES ($1,$2,$3,$4,'FIXTURE','ACCEPT_ASSIGNMENT',2,'PENDING',$5,$6)`,
        [t.organizationId, jobId, t.staffId, randomUUID(), new Date(now.valueOf() - 1), new Date(now.valueOf() + 1_000)],
      );
      expect(ids(await tracking(pool, () => new Date(now.valueOf() - 1)).list(t.manager, {}))).toEqual([jobId]);
      expect(await tracking(pool).list(t.manager, {})).toMatchObject({ totalJobs: 0, nextRefreshAt: null });
      expect(ids(await active(pool).list(t.manager, {}))).toEqual([jobId]);
      const history = new InterventionHistoryService(new PostgresInterventionHistoryReader(pool), () => now);
      const page = await history.list(t.manager, { filter: 'ASSIGNMENT_OFFER' });
      expect(page.items.some(item => item.sourceId === offerId)).toBe(false);
    });
  });

  it('walks all three keyset fields exactly and ceilings the earliest fractional deadline', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Tracking cursor');
      const other = await tenant(pool, 'Tracking cursor foreign');
      const keys = [
        ['F', '12:01:00.000001Z', '11:00:00.000001Z'],
        ['2', '12:01:00.000001Z', '11:00:00.000002Z'],
        ['3', '12:01:00.000001Z', '11:00:00.000002Z'],
        ['1', '12:01:00.000002Z', '11:00:00.000001Z'],
      ];
      const expected: string[] = [];
      for (const [suffix, deadline, openedAt] of [...keys].reverse()) {
        const id = `00000000-0000-4000-8000-00000000000${suffix.toLowerCase()}`;
        expected.unshift(await job(pool, t, 'PRODUCT_DELIVERY', id));
        await tracked(pool, t, id, { dueAt: `2026-12-02T${deadline}`, openedAt: `2026-12-02T${openedAt}` });
      }
      let clock = now;
      const key = Buffer.alloc(32, 3);
      const service = tracking(pool, () => clock, key);
      const first = await service.list(t.manager, { limit: '1' });
      expect(first.nextRefreshAt).toBe('2026-12-02T12:01:00.001Z');
      expect(first.nextCursor).toBeTruthy();
      const cursor = first.nextCursor!;
      await expect(service.list(other.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      const tampered = (cursor.startsWith('A') ? 'B' : 'A') + cursor.slice(1);
      await expect(service.list(t.manager, { cursor: tampered })).rejects.toMatchObject({ statusCode: 400 });
      await expect(active(pool, () => clock, key).list(t.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      clock = new Date(first.nextRefreshAt!);
      expect(await service.list(t.manager, {})).toMatchObject({ totalJobs: 0, nextRefreshAt: null });
      const seen = ids(first);
      let page = first;
      while (page.nextCursor && seen.length <= expected.length) {
        page = await service.list(t.manager, { cursor: page.nextCursor, limit: '1' });
        expect(page).toMatchObject({ totalJobs: expected.length, evaluatedAt: now.toISOString(), nextRefreshAt: first.nextRefreshAt });
        seen.push(...ids(page));
      }
      expect(seen).toEqual(expected);
      expect(page.nextCursor).toBeNull();
      clock = new Date(now.valueOf() + 15 * 60_000);
      await expect(service.list(t.manager, { cursor })).rejects.toMatchObject({
        statusCode: 409, code: 'CURSOR_RESTART_REQUIRED',
      });
    });
  });

  it('dispatches only authorized scoped reads through the real route and disables caching on every response', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const t = await tenant(pool, 'Tracking route');
      const foreign = await tenant(pool, 'Tracking route foreign');
      const visible = await job(pool, t);
      await tracked(pool, t, visible);
      const foreignJob = await job(pool, foreign);
      await tracked(pool, foreign, foreignJob);
      const app = Fastify();
      try {
        await app.register(jobCardRoutes, {
          prefix: '/api/job-cards', service: {} as JobCardService,
          interventionTracking: tracking(pool),
          authenticate: async request => {
            const authorization = request.headers.authorization;
            if (authorization === 'manager') request.currentUser = t.manager as never;
            else if (authorization === 'admin') request.currentUser = { ...t.manager, role: 'ADMIN' } as never;
            else if (authorization === 'staff') request.currentUser = { ...t.manager, role: 'STAFF' } as never;
            else throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
          },
        });
        const url = '/api/job-cards/interventions/tracking';
        for (const [authorization, statusCode] of [['manager', 200], ['admin', 200], ['staff', 403], ['', 401]] as const) {
          const response = await app.inject({ url, headers: { authorization } });
          expect(response.statusCode).toBe(statusCode);
          expect(response.headers['cache-control']).toBe('private, no-store');
          if (statusCode === 200) expect(response.json()).toMatchObject({ totalJobs: 1, items: [{ jobCardId: visible }] });
        }
        for (const queryString of ['limit=0', 'limit=101', 'limit=1&limit=2', 'filter=ALL', 'cursor=']) {
          const response = await app.inject({ url: `${url}?${queryString}`, headers: { authorization: 'manager' } });
          expect(response.statusCode).toBe(400);
          expect(response.headers['cache-control']).toBe('private, no-store');
        }
      } finally {
        await app.close();
      }
    });
  });
});
