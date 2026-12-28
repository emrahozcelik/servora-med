import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';

import { PostgresInterventionQueueReader } from '../src/modules/job-cards/intervention-queue-repository.js';
import { InterventionQueueService } from '../src/modules/job-cards/intervention-queue.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import type { JobCardPriority } from '../src/modules/job-cards/types.js';
import { insertProofJob, insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

const now = new Date('2026-11-30T14:00:00.000Z');
const at = (minutes: number) => new Date(now.valueOf() + minutes * 60_000);

async function org(pool: Pool, label: string) {
  const organizationId = await insertProofOrg(pool, label);
  const staffId = await insertProofUser(pool, organizationId, 'STAFF');
  const managerId = await insertProofUser(pool, organizationId, 'MANAGER');
  const { rows: [customer] } = await pool.query<{ id: string }>(`
    INSERT INTO customers (organization_id, name, customer_type, status)
    VALUES ($1,$2,'clinic','active') RETURNING id
  `, [organizationId, label]);
  return { organizationId, staffId, managerId, customerId: customer.id,
    manager: { organizationId, id: managerId, role: 'MANAGER' as const } };
}

type Tenant = Awaited<ReturnType<typeof org>>;

type QueuePlanNode = {
  'Node Type': string;
  'Index Name'?: string;
  'Actual Rows': number;
  'Shared Hit Blocks': number;
  'Temp Written Blocks': number;
  Plans?: QueuePlanNode[];
};

function describePlan(node: QueuePlanNode): string[] {
  const label = node['Index Name'] ?? node['Node Type'];
  return [label, ...(node.Plans ?? []).flatMap(describePlan)];
}

async function openRequest(pool: Pool, tenant: Tenant, job: string, status = 'IN_PROGRESS') {
  return (await pool.query<{ id: string }>(`
    INSERT INTO job_card_change_requests
      (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
       reason_code, reason_text, client_action_id, state)
    VALUES ($1,$2,$3,$4,$5,'OTHER','Synthetic private reason',$6,'OPEN')
    RETURNING id
  `, [tenant.organizationId, job, tenant.staffId, at(-20), status, randomUUID()])).rows[0]!.id;
}

async function visit(pool: Pool, tenant: Tenant, start: Date | null, {
  status = 'NEW', priority = 'normal', id = randomUUID(),
}: { status?: 'NEW' | 'ACCEPTED'; priority?: JobCardPriority; id?: string } = {}) {
  const end = start === null ? null : new Date(start.valueOf() + 60 * 60_000);
  const accepted = status === 'ACCEPTED';
  return (await pool.query<{ id: string }>(`
    INSERT INTO job_cards
      (organization_id,type,title,status,priority,assigned_to,created_by,
       customer_id,engagement_kind,scheduled_at,scheduled_ends_at,accepted_at,accepted_by,id)
    VALUES ($1,'SALES_MEETING','Queue visit',$2,$3,$4,$5,$6,'CUSTOMER_VISIT',$7,$8,$9,$10,$11)
    RETURNING id
  `, [tenant.organizationId, status, priority, tenant.staffId, tenant.managerId,
    tenant.customerId, start, end, accepted ? at(-120) : null, accepted ? tenant.staffId : null, id])).rows[0]!.id;
}

async function offer(pool: Pool, tenant: Tenant, job: string, state: 'DECLINED' | 'OPEN', due: Date, {
  assignee = tenant.staffId, urgency, openedAt = at(-120),
}: { assignee?: string; urgency?: 'SHORT_NOTICE'; openedAt?: Date } = {}) {
  return (await pool.query<{ id: string }>(`
    INSERT INTO job_card_assignment_offers
      (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
       opened_by, acceptance_due_at, urgent_reason, state,
       closed_at, closed_by, close_reason, close_text, proposed_scheduled_at)
    VALUES ($1,$2,$3,$4,'CREATE',$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id
  `, [tenant.organizationId, job, assignee, openedAt, tenant.managerId, due, urgency ?? null, state,
    ...(state === 'DECLINED' ? [at(-70), assignee, 'SCHEDULE_CONFLICT', 'Synthetic offer reason', at(180)]
      : [null, null, null, null, null])])).rows[0]!.id;
}

describe.skipIf(!process.env.TEST_DATABASE_URL)('JOB-016 PostgreSQL active intervention queue', () => {
  it('retains authorized open-request jobs outside JOB-015 and keeps tenant totals private', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const own = await org(pool, '005A own');
      const other = await org(pool, '005A other');
      const ownJob = await insertProofJob(pool, own.organizationId, own.staffId);
      await pool.query("UPDATE job_cards SET status = 'IN_PROGRESS', started_at = $2 WHERE id = $1", [ownJob, at(-30)]);
      const request = await openRequest(pool, own, ownJob);
      const otherJob = await insertProofJob(pool, other.organizationId, other.staffId);
      await pool.query("UPDATE job_cards SET status = 'IN_PROGRESS', started_at = $2 WHERE id = $1", [otherJob, at(-30)]);
      await openRequest(pool, other, otherJob);
      const service = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);

      const result = await service.list(own.manager, {});
      expect(result.totals).toEqual({ jobs: 1, cases: 1 });
      expect(result.filterCounts).toMatchObject({ ALL: 1, CHANGE_REQUEST: 1, APPOINTMENT_RISK: 0 });
      expect(result.items).toMatchObject([{ jobCardId: ownJob, jobPath: `/jobs/${ownJob}`,
        recoveryRisk: { overallLevel: 'NOT_APPLICABLE', reasons: [] },
        cases: [{ sourceId: request, kind: 'CHANGE_REQUEST', reasonCode: 'OTHER' }] }]);
      expect(JSON.stringify(result)).not.toContain('Synthetic private reason');
      expect(JSON.stringify(result)).not.toContain(otherJob);
    });
  });

  it('keeps all case identities and existing ownership while ranking and filtering the unique jobs', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A combined');
      const refused = await visit(pool, tenant, at(140));
      const refusal = await offer(pool, tenant, refused, 'DECLINED', at(-50));
      const request = await openRequest(pool, tenant, refused, 'NEW');
      const expired = await visit(pool, tenant, at(150));
      const expiry = await offer(pool, tenant, expired, 'OPEN', now);
      const past = await visit(pool, tenant, at(-10));
      const mismatched = await visit(pool, tenant, at(240));
      const former = await insertProofUser(pool, tenant.organizationId, 'STAFF');
      await offer(pool, tenant, mismatched, 'DECLINED', at(-45), { assignee: former });
      await visit(pool, tenant, at(-90), { status: 'ACCEPTED' });
      const reader = new PostgresInterventionQueueReader(pool);
      const queue = new InterventionQueueService(reader, () => now);
      const lists = new PostgresJobCardRepository(pool);
      const scope = { organizationId: tenant.organizationId, requestTime: now, limit: 25, offset: 0 };
      const [all, offers, pastStarts, requests] = await Promise.all([
        queue.list(tenant.manager, {}),
        lists.listAssignmentOffersNeedingAction(scope),
        lists.listUnacceptedPastStart(scope),
        lists.listOpenChangeRequests(scope),
      ]);
      expect(all.items.map(item => item.jobCardId)).toEqual([past, expired, refused, mismatched]);
      expect(all.items.map(item => item.recoveryRisk.overallLevel)).toEqual(['CRITICAL', 'HIGH', 'WATCH', 'UNKNOWN']);
      const sources = all.items.flatMap(item => item.cases);
      expect(sources.filter(c => c.kind === 'ASSIGNMENT_OFFER').map(c => c.sourceId).sort())
        .toEqual(offers.items.map(c => c.offerId).sort());
      expect(sources.filter(c => c.kind === 'UNACCEPTED_PAST_START').map(c => c.sourceId))
        .toEqual(pastStarts.items.map(c => c.jobCardId));
      expect(sources.filter(c => c.kind === 'CHANGE_REQUEST').map(c => c.sourceId))
        .toEqual(requests.items.map(c => c.changeRequestId));
      expect(all.totals).toEqual({ jobs: 4, cases: 5 });
      expect(all.filterCounts).toEqual({
        ALL: 4, APPOINTMENT_RISK: 3, CHANGE_REQUEST: 1, ASSIGNMENT_OFFER: 3, UNACCEPTED_PAST_START: 1,
      });
      expect(all.items[1].cases).toMatchObject([{ sourceId: expiry, state: 'EXPIRED',
        decisionSinceAt: now.toISOString() }]);
      expect(all.items[2]).toMatchObject({
        proposal: { offerId: refusal, scheduledAt: at(180).toISOString(), scheduledEndsAt: at(240).toISOString() },
        cases: [{ sourceId: refusal }, { sourceId: request }],
      });
      expect(all.items[3]).toMatchObject({
        proposal: null, recoveryRisk: { reasons: [{ code: 'MISSING_OFFER', sourceId: null }] },
      });
      expect(JSON.stringify(all)).not.toContain('Synthetic offer reason');
      const filtered = await queue.list(tenant.manager, { filter: 'APPOINTMENT_RISK' });
      expect(filtered.items.map(item => item.jobCardId)).toEqual([past, expired, refused]);
      expect(filtered.totals).toEqual(all.totals);
    });
  });

  it('keeps an open request in WAITING_APPROVAL and uses only the latest offer for membership', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A approval and offer history');
      const waiting = await insertProofJob(pool, tenant.organizationId, tenant.staffId);
      await pool.query(`
        UPDATE job_cards
           SET status = 'WAITING_APPROVAL', accepted_at = $2, accepted_by = $3,
               started_at = $4, staff_completed_at = $5, staff_completed_by = $3
         WHERE id = $1
      `, [waiting, at(-100), tenant.staffId, at(-90), at(-30)]);
      const request = await openRequest(pool, tenant, waiting, 'WAITING_APPROVAL');

      const former = await insertProofUser(pool, tenant.organizationId, 'STAFF');
      const urgent = await visit(pool, tenant, at(240));
      const latest = await offer(pool, tenant, urgent, 'OPEN', at(10), {
        assignee: former, urgency: 'SHORT_NOTICE', openedAt: at(-60),
      });
      await offer(pool, tenant, urgent, 'DECLINED', at(-50));
      const answerable = await visit(pool, tenant, at(240));
      await offer(pool, tenant, answerable, 'DECLINED', at(-50));
      await offer(pool, tenant, answerable, 'OPEN', at(30), { openedAt: at(-60) });

      const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);
      const result = await queue.list(tenant.manager, {});
      expect(result.totals).toEqual({ jobs: 2, cases: 2 });
      expect(result.filterCounts).toEqual({
        ALL: 2, APPOINTMENT_RISK: 0, CHANGE_REQUEST: 1, ASSIGNMENT_OFFER: 1, UNACCEPTED_PAST_START: 0,
      });
      expect(result.items).toMatchObject([
        {
          jobCardId: urgent, proposal: null,
          recoveryRisk: { overallLevel: 'UNKNOWN', reasons: [{ code: 'MISSING_OFFER', sourceId: null }] },
          cases: [{ kind: 'ASSIGNMENT_OFFER', sourceId: latest, state: 'OPEN', assigneeId: former }],
        },
        {
          jobCardId: waiting, status: 'WAITING_APPROVAL',
          recoveryRisk: { overallLevel: 'NOT_APPLICABLE', reasons: [] },
          cases: [{ kind: 'CHANGE_REQUEST', sourceId: request }],
        },
      ]);
    });
  });

  it('returns future entry boundaries even for an empty queue and rounds raw membership to the next millisecond', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A future');
      const pending = await visit(pool, tenant, at(140));
      await offer(pool, tenant, pending, 'OPEN', at(2));
      const approaching = await visit(pool, tenant, at(1));
      await pool.query(`UPDATE job_cards SET scheduled_at = $2::timestamptz + interval '500 microseconds'
                         WHERE id = $1`, [approaching, now]);
      await visit(pool, tenant, at(-60), { status: 'ACCEPTED' });
      const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);
      const empty = await queue.list(tenant.manager, {});
      expect(empty.items).toEqual([]);
      const after = new Date(now.valueOf() + 1);
      expect(empty.nextRefreshAt).toBe(after.toISOString());
      const entered = await new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => after)
        .list(tenant.manager, {});
      expect(entered.items.map(item => item.jobCardId)).toEqual([approaching]);
      expect(entered.nextRefreshAt).toBe(at(2).toISOString());
    });
  });

  it('advances SQL ranking and canonical risk together at an unseen job boundary', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A risk threshold');
      const visible = await visit(pool, tenant, at(30));
      await offer(pool, tenant, visible, 'DECLINED', at(-50));
      const upcoming = await visit(pool, tenant, at(60), { priority: 'urgent' });
      await offer(pool, tenant, upcoming, 'DECLINED', at(-50));
      const reader = new PostgresInterventionQueueReader(pool);
      let clock = new Date(now.valueOf() - 1);
      const queue = new InterventionQueueService(reader, () => clock);

      const before = await queue.list(tenant.manager, { limit: '1' });
      expect(before.items).toMatchObject([{ jobCardId: visible, recoveryRisk: { overallLevel: 'HIGH' } }]);
      expect(before.filterCounts.APPOINTMENT_RISK).toBe(2);
      expect(before.nextRefreshAt).toBe(now.toISOString());
      const beforeTail = await queue.list(tenant.manager, { limit: '1', cursor: before.nextCursor! });
      expect(beforeTail.items).toMatchObject([{ jobCardId: upcoming, recoveryRisk: { overallLevel: 'WATCH' } }]);

      for (const delta of [0, 1]) {
        clock = new Date(now.valueOf() + delta);
        const refreshed = await queue.list(tenant.manager, { limit: '2' });
        expect(refreshed.items).toMatchObject([
          { jobCardId: visible, recoveryRisk: { overallLevel: 'HIGH' } },
          { jobCardId: upcoming, recoveryRisk: { overallLevel: 'HIGH', reasons: [
            { code: 'APPOINTMENT_APPROACHING_UNRESOLVED' }, { code: 'OFFER_DECLINED' },
          ] } },
        ]);
        expect(refreshed.nextRefreshAt).toBe(at(30).toISOString());
      }
    });
  });

  it('stabilizes the evaluation clock between pages and rejects altered, expired and cross-tenant cursors', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A cursor');
      const other = await org(pool, '005A cursor out of scope');
      const jobs = await Promise.all([at(-10), at(-8), at(-7)].map(time => visit(pool, tenant, time)));
      let clock = now;
      const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => clock);
      const admin = { ...tenant.manager, role: 'ADMIN' as const };
      const first = await queue.list(admin, { limit: '1' });
      expect(first.items[0]?.jobCardId).toBe(jobs[0]);
      const cursor = first.nextCursor!;
      expect(cursor).toBeTypeOf('string');
      clock = at(14);
      const next = await queue.list(admin, { limit: '2', cursor });
      expect(next.evaluatedAt).toBe(first.evaluatedAt);
      expect(next.items.map(item => item.jobCardId)).toEqual(jobs.slice(1));
      expect(next.nextCursor).toBeNull();
      await expect(queue.list(other.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      await expect(queue.list(admin, { cursor, filter: 'ASSIGNMENT_OFFER' })).rejects.toMatchObject({ statusCode: 400 });
      const alteredCursor = (cursor.startsWith('A') ? 'B' : 'A') + cursor.slice(1);
      await expect(queue.list(admin, { cursor: alteredCursor })).rejects.toMatchObject({ statusCode: 400 });
      clock = at(15);
      await expect(queue.list(admin, { cursor })).rejects.toMatchObject({
        statusCode: 409, code: 'CURSOR_RESTART_REQUIRED',
      });
    });
  });

  it('pages null risk boundaries last within a rank and breaks full sort ties by job ID', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      const tenant = await org(pool, '005A cursor null boundary');
      const former = await insertProofUser(pool, tenant.organizationId, 'STAFF');
      const [firstNullId, lastNullId] = [randomUUID(), randomUUID()].sort();
      const lastNull = await visit(pool, tenant, null, { id: lastNullId });
      const firstNull = await visit(pool, tenant, null, { id: firstNullId });
      const scheduled = at(240);
      const bounded = await visit(pool, tenant, scheduled, { priority: 'low' });
      for (const job of [lastNull, firstNull, bounded]) {
        await offer(pool, tenant, job, 'DECLINED', at(-45), { assignee: former });
      }
      const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);

      let cursor: string | null = null;
      for (const [jobCardId, boundaryAt] of [
        [bounded, scheduled.toISOString()], [firstNull, null], [lastNull, null],
      ] as const) {
        const page = await queue.list(tenant.manager, cursor === null ? { limit: '1' } : { limit: '1', cursor });
        expect(page.totals).toEqual({ jobs: 3, cases: 3 });
        expect(page.items).toMatchObject([{
          jobCardId, decisionSinceAt: at(-70).toISOString(),
          recoveryRisk: { overallLevel: 'UNKNOWN', reasons: expect.arrayContaining([
            expect.objectContaining({ code: 'MISSING_OFFER', facts: expect.objectContaining({ boundaryAt }) }),
          ]) },
        }]);
        cursor = page.nextCursor;
        if (jobCardId !== lastNull) expect(cursor).toBeTypeOf('string');
      }
      expect(cursor).toBeNull();
    });
  });

  it('counts high-overlap tenants in one read and bounds the page after ranking', async () => {
    await withIntentSchema(process.env.TEST_DATABASE_URL, async pool => {
      for (const size of [300, 3_000]) {
        const tenant = await org(pool, `005A profile ${size}`);
        await pool.query(`
          WITH seeded AS (
            INSERT INTO job_cards
              (organization_id,type,title,assigned_to,created_by,customer_id,engagement_kind,
               scheduled_at,scheduled_ends_at,priority)
            SELECT $1,'SALES_MEETING','Synthetic visit ' || g,$2,$3,$4,'CUSTOMER_VISIT',$5,$6,
                   CASE WHEN g = $7::integer THEN 'urgent' ELSE 'normal' END
              FROM generate_series(1,$7::integer) AS series(g)
            RETURNING id, title
          ), offers AS (
            INSERT INTO job_card_assignment_offers
              (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,
               opened_by,acceptance_due_at,state)
            SELECT $1,id,$2,$9,'CREATE',$3,$10,'OPEN'
              FROM seeded
             WHERE right(title,1) IN ('0','2','4','6','8')
          )
          INSERT INTO job_card_change_requests
            (organization_id,job_card_id,requested_by,requested_at,job_status_at_request,
             reason_code,reason_text,client_action_id,state)
          SELECT $1,id,$2,$8,'NEW','OTHER','Synthetic overlap',gen_random_uuid(),'OPEN'
            FROM seeded
        `, [
          tenant.organizationId, tenant.staffId, tenant.managerId, tenant.customerId,
          at(-15), at(45), size, at(-20), at(-120), at(-40),
        ]);
        await pool.query('ANALYZE job_cards, job_card_change_requests, job_card_assignment_offers');
        const queue = new InterventionQueueService(new PostgresInterventionQueueReader(pool), () => now);
        const queries = vi.spyOn(pool, 'query');
        const first = await queue.list(tenant.manager, {});
        expect(queries).toHaveBeenCalledTimes(1);
        const [sql, parameters] = queries.mock.calls[0]!;
        queries.mockRestore();
        expect(first.totals).toEqual({ jobs: size, cases: size * 2 });
        expect(first.filterCounts).toEqual({
          ALL: size, APPOINTMENT_RISK: size, CHANGE_REQUEST: size,
          ASSIGNMENT_OFFER: size / 2, UNACCEPTED_PAST_START: size / 2,
        });
        expect(first.items).toHaveLength(25);
        expect(first.items[0]).toMatchObject({ title: `Synthetic visit ${size}`, priority: 'urgent' });
        expect(first.nextCursor).toBeTypeOf('string');
        const second = await queue.list(tenant.manager, { cursor: first.nextCursor! });
        const pagedIds = [...first.items, ...second.items].map(item => item.jobCardId);
        expect(new Set(pagedIds).size).toBe(50);
        const bytes = Buffer.byteLength(JSON.stringify(first));
        expect(bytes).toBeLessThan(60_000);
        const { rows } = await pool.query<{ 'QUERY PLAN': Array<{
          'Plan': QueuePlanNode; 'Planning Time': number; 'Execution Time': number;
        }> }>(
          `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${String(sql)}`, parameters,
        );
        const profile = rows[0]['QUERY PLAN'][0];
        expect(profile.Plan['Actual Rows']).toBe(1);
        console.info('JOB-016 profile', JSON.stringify({
          size, bytes, planningMs: profile['Planning Time'], executionMs: profile['Execution Time'],
          sharedHits: profile.Plan['Shared Hit Blocks'], temporaryWrites: profile.Plan['Temp Written Blocks'],
          plan: [...new Set(describePlan(profile.Plan))],
        }));
      }
    });
  }, 20_000);
});
