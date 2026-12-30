import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import { PostgresInterventionHistoryReader } from '../src/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../src/modules/job-cards/intervention-history.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import {
  JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES,
  JOB_ASSIGNMENT_OFFER_OPENED_REASONS,
  JOB_ASSIGNMENT_OFFER_WITHDRAW_REASON_CODES,
  type JobAssignmentOfferOpenedReason,
  type JobAssignmentOfferState,
  type JobAssignmentOfferUrgentReason,
  type JobChangeRequestResolution,
} from '../src/modules/job-cards/types.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from './support/lifecycle-intent-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const evaluation = new Date('2026-12-01T12:00:00Z');
const opened = '2026-12-01T09:00:00.000000Z';
const requested = '2026-12-01T09:15:00.000000Z';
const deadline = '2026-12-01T10:00:00.000000Z';
const before = '2026-12-01T09:30:00.000000Z';
const closed = '2026-12-01T10:30:00.000000Z';
const jobTitle = 'İmplant seti teslimatı';
const privateText = 'C1 fixture text must stay in job detail';

async function fixture(pool: Pool, name = 'C1 organization') {
  const organizationId = await insertProofOrg(pool, name);
  await pool.query("UPDATE organizations SET timezone = 'UTC' WHERE id = $1", [organizationId]);
  return {
    organizationId,
    manager: { organizationId, id: await insertProofUser(pool, organizationId, 'MANAGER'), role: 'MANAGER' as const },
    staff: { organizationId, id: await insertProofUser(pool, organizationId, 'STAFF'), role: 'STAFF' as const },
  };
}

type Scope = Awaited<ReturnType<typeof fixture>>;

function history(pool: Pool, clock: () => Date = () => evaluation, key?: Buffer) {
  return new InterventionHistoryService(new PostgresInterventionHistoryReader(pool), clock, key);
}

async function addJob(pool: Pool, scope: Scope, scheduledAt = '2026-12-01T14:00:00Z') {
  const { rows: [job] } = await pool.query<{ id: string }>(
    `INSERT INTO job_cards
       (organization_id, type, title, description, status, assigned_to, created_by,
        scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1, 'SALES_MEETING', $2, $3, 'NEW', $4, $5,
             $6::timestamptz, $6::timestamptz + interval '1 hour', 'SALES_MEETING')
     RETURNING id`,
    [scope.organizationId, jobTitle, privateText, scope.staff.id, scope.manager.id, scheduledAt],
  );
  return job!.id;
}

async function addOffer(pool: Pool, scope: Scope, jobId: string, input: {
  state: JobAssignmentOfferState;
  id?: string;
  reason?: string;
  openedReason?: JobAssignmentOfferOpenedReason;
  openedBy?: string;
  openedAt?: string;
  closedAt?: string;
  dueAt?: string;
  urgent?: JobAssignmentOfferUrgentReason;
  approval?: { at: string; by: string };
}) {
  const answered = input.state === 'DECLINED' || input.state === 'RELEASED';
  const reason = input.reason ?? (answered ? 'OTHER' : null);
  const closedBy = input.state === 'OPEN' || input.state === 'EXPIRED' ? null
    : input.state === 'WITHDRAWN' ? scope.manager.id : scope.staff.id;
  const { rows: [offer] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason, opened_by,
        acceptance_due_at, urgent_reason, state, closed_at, closed_by, close_reason, close_text,
        proposed_scheduled_at, proposal_accepted_at, proposal_accepted_by, id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
    [
      scope.organizationId, jobId, scope.staff.id, input.openedAt ?? opened,
      input.openedReason ?? 'CREATE', input.openedBy ?? scope.manager.id, input.dueAt ?? deadline,
      input.urgent ?? null, input.state, input.state === 'OPEN' ? null : input.closedAt ?? closed,
      closedBy, reason, answered ? privateText : null,
      reason === 'SCHEDULE_CONFLICT' ? '2026-12-01T16:00:00Z' : null,
      input.approval?.at ?? null, input.approval?.by ?? null, input.id ?? randomUUID(),
    ],
  );
  return offer!.id;
}

async function addRequest(pool: Pool, scope: Scope, jobId: string, resolution: JobChangeRequestResolution | null, {
  id = randomUUID(), resolvedAt = closed, linkedJobId = null, reportedMeetingAt,
}: { id?: string; resolvedAt?: string; linkedJobId?: string | null; reportedMeetingAt?: string | null } = {}) {
  const effectiveReportedMeetingAt = resolution === 'MEETING_HELD'
    ? (reportedMeetingAt ?? resolvedAt)
    : null;
  await pool.query(
    `INSERT INTO job_card_change_requests
       (organization_id, job_card_id, requested_by, requested_at, job_status_at_request,
        reason_code, reason_text, client_action_id, state, resolution, resolved_by, resolved_at,
        resolution_note, linked_job_card_id, reported_meeting_at, id)
     VALUES ($1,$2,$3,$4,'NEW','OTHER',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [
      scope.organizationId, jobId, scope.staff.id, requested, privateText, randomUUID(),
      resolution === null ? 'OPEN' : 'CLOSED', resolution,
      resolution === null || resolution === 'SUPERSEDED' ? null : scope.manager.id,
      resolution === null ? null : resolvedAt, resolution === null ? null : privateText, linkedJobId,
      effectiveReportedMeetingAt, id,
    ],
  );
  return id;
}

describe.skipIf(!databaseUrl)('RESCUE-005/C1 PostgreSQL intervention history', () => {
  it('includes the positive offer matrix and excludes routine, on-time open and past-start-only cases', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const job = await addJob(pool, scope);
      const expected = new Map<string, string>();
      for (const [index, openedReason] of JOB_ASSIGNMENT_OFFER_OPENED_REASONS.entries()) {
        const reason = JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES[index % JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES.length]!;
        const state = openedReason === 'PROPOSAL_ACCEPTED' ? 'RELEASED' : 'DECLINED';
        expected.set(await addOffer(pool, scope, job, { state, openedReason, reason }),
          state === 'RELEASED' ? 'OFFER_RELEASED' : 'OFFER_DECLINED');
      }
      for (const reason of JOB_ASSIGNMENT_OFFER_WITHDRAW_REASON_CODES) {
        const planned = reason === 'PLANNED_WINDOW_PASSED';
        expected.set(await addOffer(pool, scope, job, { state: 'WITHDRAWN', reason, closedAt: planned ? before : closed }),
          planned ? 'OFFER_PLANNED_WINDOW_PASSED' : 'OFFER_WITHDRAWN_AFTER_DEADLINE');
        if (!planned) await addOffer(pool, scope, job, { state: 'WITHDRAWN', reason, closedAt: before });
      }
      for (const urgent of ['SHORT_NOTICE', 'START_PASSED'] as const) {
        const urgentOffer = await addOffer(pool, scope, job, { state: 'WITHDRAWN', reason: 'CANCELLED', closedAt: before, urgent });
        expected.set(urgentOffer, 'OFFER_URGENT_WITHDRAWN');
      }
      const persisted = await addOffer(pool, scope, job, { state: 'EXPIRED' });
      const effective = await addOffer(pool, scope, job, { state: 'OPEN' });
      expected.set(persisted, 'OFFER_EXPIRED');
      expected.set(effective, 'OFFER_EXPIRED');
      await addOffer(pool, scope, job, { state: 'ACCEPTED' });
      await addOffer(pool, scope, job, { state: 'ACCEPTED', openedReason: 'PROPOSAL_ACCEPTED' });
      await addOffer(pool, scope, await addJob(pool, scope), { state: 'OPEN', dueAt: '2026-12-01T13:00:00Z' });
      await addJob(pool, scope, '2026-12-01T08:00:00Z');

      const page = await history(pool).list(scope.manager, { filter: 'ASSIGNMENT_OFFER' });
      expect(page.totalEpisodes).toBe(expected.size);
      expect(new Map(page.items.map(item => [item.sourceId, item.outcomeCode]))).toEqual(expected);
      expect(page.items.find(item => item.sourceId === persisted)).toMatchObject({
        eventAt: deadline, physicalClosedAt: closed, closedByUserId: null, managerResolution: null, offer: { expirySource: 'PERSISTED' },
      });
      expect(page.items.find(item => item.sourceId === effective)).toMatchObject({
        eventAt: deadline, sourceCaseAt: deadline, physicalClosedAt: null, offer: { expirySource: 'EFFECTIVE' },
      });
      expect(page.items.find(item => item.outcomeCode === 'OFFER_URGENT_WITHDRAWN')).toMatchObject({
        eventAt: before, sourceCaseAt: opened, managerResolution: null,
      });
      expect(page.items.find(item => item.outcomeCode === 'OFFER_PLANNED_WINDOW_PASSED')).toMatchObject({
        eventAt: before, sourceCaseAt: before,
      });
      expect(JSON.stringify(page)).not.toContain(privateText);
    });
  });

  it('uses strict predeadline reservation and expiry boundaries for the effective OPEN cohort', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const due = new Date(deadline);
      let clock = new Date(due.valueOf() - 1);
      const service = history(pool, () => clock);
      async function reserved(command: string, leadMs: number, ttlOffsetMs: number) {
        const jobId = await addJob(pool, scope);
        const sourceId = await addOffer(pool, scope, jobId, { state: 'OPEN' });
        const action = randomUUID();
        await pool.query(
          `INSERT INTO job_card_lifecycle_intents
             (organization_id, job_card_id, user_id, client_action_id, operation_key, command,
              expected_version, state, reserved_at, expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,1,'PENDING',$7,$8)`,
          [
            scope.organizationId, jobId, scope.staff.id, action, 'TEST:' + command, command,
            new Date(due.valueOf() + leadMs), new Date(due.valueOf() + ttlOffsetMs),
          ],
        );
        return sourceId;
      }
      await reserved('ACCEPT_ASSIGNMENT', -1, 1_000);
      await reserved('DECLINE_ASSIGNMENT', -1, 1_000);
      const short = await reserved('ACCEPT_ASSIGNMENT', -1, 1);
      const onDeadline = await reserved('DECLINE_ASSIGNMENT', 0, 1_000);
      const late = await reserved('ACCEPT_ASSIGNMENT', 1, 1_000);
      const unrelated = await reserved('RELEASE_ASSIGNMENT', -1, 1_000);
      const get = () => service.list(scope.manager, { filter: 'ASSIGNMENT_OFFER' });
      expect((await get()).totalEpisodes).toBe(0);
      clock = due;
      const equal = await get();
      expect(equal.totalEpisodes).toBe(3);
      expect(equal.items.map(item => item.sourceId).sort()).toEqual([onDeadline, late, unrelated].sort());
      clock = new Date(due.valueOf() + 1);
      const after = await get();
      expect(after.totalEpisodes).toBe(4);
      expect(after.items.map(item => item.sourceId).sort()).toEqual([short, onDeadline, late, unrelated].sort());
    });
  });

  it('counts each CLOSED request and uses its requested time rather than the recorded resolution time', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const job = await addJob(pool, scope);
      const linkedJobId = await addJob(pool, scope);
      const outcomes = {
        CANCELLED: 'REQUEST_CLOSED_BY_CANCELLATION',
        CORRECTED: 'REQUEST_CORRECTION_RECORDED',
        RESCHEDULED: 'REQUEST_RESCHEDULE_RECORDED',
        LINKED_JOB_CREATED: 'REQUEST_LINK_RECORDED',
        REJECTED: 'REQUEST_REJECTED',
        SUPERSEDED: 'REQUEST_SUPERSEDED',
        ACKNOWLEDGED_ONLY: 'REQUEST_ACKNOWLEDGED',
        MEETING_HELD: 'REQUEST_MEETING_HELD',
      } satisfies Record<JobChangeRequestResolution, string>;
      for (const resolution of Object.keys(outcomes) as JobChangeRequestResolution[]) {
        await addRequest(pool, scope, job, resolution, { linkedJobId: resolution === 'LINKED_JOB_CREATED' ? linkedJobId : null });
      }
      await addRequest(pool, scope, job, null);
      await addOffer(pool, scope, job, { state: 'DECLINED' });
      const page = await history(pool).list(scope.manager, {});
      expect(page.totalEpisodes).toBe(9);
      const requests = page.items.filter(item => item.sourceKind === 'CHANGE_REQUEST');
      expect(Object.fromEntries(requests.map(item => [item.request!.resolution, item.outcomeCode]))).toEqual(outcomes);
      for (const item of requests) {
        expect(item).toMatchObject({ eventAt: closed, sourceCaseAt: requested, physicalClosedAt: closed });
      }
      expect(requests.find(item => item.request?.resolution === 'SUPERSEDED')).toMatchObject({
        closedByUserId: null, managerResolution: null,
        currentContext: { customer: null, closedBy: null, resolutionActor: null, linkedJobAvailable: false },
      });
      expect(requests.find(item => item.request?.resolution === 'LINKED_JOB_CREATED')).toMatchObject({
        request: { linkedJobCardId: linkedJobId }, managerResolution: { kind: 'LINKED_JOB_CREATED', at: closed, successorOfferId: null },
      });
      expect(requests.find(item => item.request?.resolution === 'ACKNOWLEDGED_ONLY')).toMatchObject({
        managerResolution: { kind: 'ACKNOWLEDGED_ONLY', at: closed, actorUserId: scope.manager.id },
      });
      expect(requests.find(item => item.request?.resolution === 'MEETING_HELD')).toMatchObject({
        managerResolution: { kind: 'MEETING_HELD', at: closed, actorUserId: scope.manager.id },
      });
      expect(JSON.stringify(page)).not.toContain(privateText);
      expect((await history(pool).list(scope.manager, { filter: 'CHANGE_REQUEST' })).totalEpisodes).toBe(8);
    });
  });

  it('projects only organization-visible current context for the page without changing historical actors or count', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const other = await fixture(pool, 'Other organization');
      const jobId = await addJob(pool, scope);
      const linkedJobId = await addJob(pool, scope);
      const offerId = await addOffer(pool, scope, jobId, { state: 'DECLINED' });
      const requestId = await addRequest(pool, scope, jobId, 'LINKED_JOB_CREATED', {
        linkedJobId, resolvedAt: '2026-12-01T11:00:00Z',
      });
      await addOffer(pool, other, await addJob(pool, other), { state: 'DECLINED' });

      const { rows: [customer] } = await pool.query<{ id: string }>(
        `INSERT INTO customers (organization_id, name, customer_type, status, address)
         VALUES ($1, 'Örnek Klinik', 'clinic', 'inactive', $2) RETURNING id`,
        [scope.organizationId, privateText],
      );
      const newAssignee = await insertProofUser(pool, scope.organizationId, 'STAFF');
      await pool.query('UPDATE users SET name = $2, is_active = false WHERE id = $1', [scope.staff.id, 'Ayşe Yılmaz']);
      await pool.query('UPDATE users SET name = $2 WHERE id = $1', [scope.manager.id, 'Murat Yönetici']);
      await pool.query('UPDATE job_cards SET assigned_to = $1, customer_id = $2 WHERE id = $3',
        [newAssignee, customer!.id, jobId]);

      const service = history(pool);
      const first = await service.list(scope.manager, { limit: '1' });
      expect(first.totalEpisodes).toBe(2);
      expect(first.items).toMatchObject([{
        sourceId: requestId,
        currentContext: {
          jobTitle, customer: { id: customer!.id, name: 'Örnek Klinik', status: 'inactive' },
          offerAssignee: null, linkedJobAvailable: true,
          closedBy: { id: scope.manager.id, name: 'Murat Yönetici', active: true },
          resolutionActor: { id: scope.manager.id, name: 'Murat Yönetici', active: true },
        },
      }]);
      expect(first.nextCursor).not.toBeNull();
      const next = await service.list(scope.manager, { cursor: first.nextCursor, limit: '1' });
      expect(next.totalEpisodes).toBe(first.totalEpisodes);
      expect(next.nextCursor).toBeNull();
      expect(next.items).toMatchObject([{
        sourceId: offerId,
        currentContext: {
          jobTitle, linkedJobAvailable: false,
          offerAssignee: { id: scope.staff.id, name: 'Ayşe Yılmaz', active: false },
          closedBy: { id: scope.staff.id, name: 'Ayşe Yılmaz', active: false },
          resolutionActor: null,
        },
      }]);
      expect(JSON.stringify([first, next])).not.toContain(privateText);
      expect(JSON.stringify(next)).not.toContain(newAssignee);
    });
  });

  it('pages across microseconds, equal event times and stable source kind and UUID ties', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const job = await addJob(pool, scope);
      const sameTime = '2026-12-01T10:30:00.123456Z';
      const exactLater = '2026-12-01T10:30:00.123457Z';
      const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
      await addRequest(pool, scope, job, 'CORRECTED', { resolvedAt: sameTime, id: id(1) });
      await addOffer(pool, scope, job, { state: 'RELEASED', closedAt: sameTime, id: id(3) });
      await addOffer(pool, scope, job, { state: 'DECLINED', closedAt: sameTime, id: id(2) });
      await addRequest(pool, scope, job, 'RESCHEDULED', { resolvedAt: exactLater, id: id(4) });
      const service = history(pool);
      const observed: Array<{ sourceId: string; eventAt: string }> = [];
      let cursor: string | null = null;
      for (let i = 0; i < 4; i++) {
        const page = await service.list(scope.manager, { limit: '1', ...(cursor === null ? {} : { cursor }) });
        expect(page.totalEpisodes).toBe(4);
        observed.push(...page.items.map(({ sourceId, eventAt }) => ({ sourceId, eventAt })));
        cursor = page.nextCursor;
      }
      expect(cursor).toBeNull();
      expect(observed).toEqual([
        { sourceId: id(4), eventAt: exactLater },
        { sourceId: id(2), eventAt: sameTime }, { sourceId: id(3), eventAt: sameTime }, { sourceId: id(1), eventAt: sameTime },
      ]);
    });
  });

  it('resolves local calendar bounds at Havana folds, Toronto gaps, historical Nassau and the skipped Apia date', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const service = history(pool);
      // Havana repeated midnight on this recorded fall-back day.
      const havanaFold = '2025-11-02';
      // Some tzdata builds use Toronto's pre-1970 rules for Nassau, others
      // retain local history. Identify the installed offset away from the
      // boundary. Always exercise the exact half-hour gap in Toronto itself.
      const { rows: [nassau] } = await pool.query(`
        SELECT extract(hour FROM timestamptz '1919-03-31 12:00Z' AT TIME ZONE 'America/Nassau')::int AS hour
      `);
      expect([7, 8]).toContain(nassau.hour);
      for (const [zone, day, startAt, endExclusiveAt] of [
        ['America/Havana', havanaFold, '2025-11-02T04:00:00.000000Z', '2025-11-03T05:00:00.000000Z'],
        ['America/Havana', '2026-03-08', '2026-03-08T05:00:00.000000Z', '2026-03-09T04:00:00.000000Z'],
        ['America/Toronto', '1919-03-31', '1919-03-31T04:30:00.000000Z', '1919-04-01T04:00:00.000000Z'],
        ['America/Nassau', '1919-03-31',
          nassau.hour === 8 ? '1919-03-31T04:30:00.000000Z' : '1919-03-31T05:00:00.000000Z',
          nassau.hour === 8 ? '1919-04-01T04:00:00.000000Z' : '1919-04-01T05:00:00.000000Z'],
        ['Pacific/Apia', '2011-12-30', '2011-12-30T10:00:00.000000Z', '2011-12-30T10:00:00.000000Z'],
      ] as const) {
        await pool.query('UPDATE organizations SET timezone = $2 WHERE id = $1', [scope.organizationId, zone]);
        const page = await service.list(scope.manager, { fromDate: day, toDate: day });
        expect(page.range).toEqual({ fromDate: day, toDate: day, timeZone: zone, startAt, endExclusiveAt });
      }
      const job = await addJob(pool, scope);
      await pool.query("UPDATE organizations SET timezone = 'America/Havana' WHERE id = $1", [scope.organizationId]);
      const boundary = await addOffer(pool, scope, job, {
        state: 'DECLINED', openedAt: '2025-11-02T03:00:00Z', dueAt: '2025-11-02T04:30:00Z',
        closedAt: '2025-11-02T04:00:00Z',
      });
      await addOffer(pool, scope, job, {
        state: 'DECLINED', openedAt: '2025-11-03T04:00:00Z', dueAt: '2025-11-03T05:30:00Z',
        closedAt: '2025-11-03T05:00:00Z',
      });
      const day = await service.list(scope.manager, { fromDate: havanaFold, toDate: havanaFold });
      expect(day.totalEpisodes).toBe(1);
      expect(day.items.map(item => item.sourceId)).toEqual([boundary]);
      expect((await service.list(scope.manager, { fromDate: '2025-11-01', toDate: '2025-11-01' })).totalEpisodes).toBe(0);
      expect((await service.list(scope.manager, {})).range).toMatchObject({ fromDate: '2026-11-25', toDate: '2026-12-01' });
      expect((await service.list(scope.manager, { fromDate: '2026-11-01', toDate: '2026-12-01' })).range.toDate).toBe('2026-12-01');
      for (const invalid of [
        { fromDate: '2026-10-31', toDate: '2026-12-01' },
        { fromDate: '0000-01-01', toDate: '0000-01-01' },
        { fromDate: '9999-12-31', toDate: '9999-12-31' },
        { fromDate: '2026-12-01' },
      ]) {
        await expect(service.list(scope.manager, invalid)).rejects.toMatchObject({ statusCode: 400 });
      }
    });
  });

  it('fails closed on JOB-012 association evidence and keeps the source approval through a successor release', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const foreign = await fixture(pool, 'C1 other organization');
      const job = await addJob(pool, scope);
      const otherJob = await addJob(pool, scope);
      const foreignJob = await addJob(pool, foreign);
      const approvedAt = '2026-12-01T11:00:00.000000Z';
      const approver = await insertProofUser(pool, scope.organizationId, 'MANAGER');
      const source = await addOffer(pool, scope, job, {
        state: 'DECLINED', reason: 'SCHEDULE_CONFLICT', approval: { at: approvedAt, by: approver },
      });
      const successorInput = { state: 'ACCEPTED', openedReason: 'PROPOSAL_ACCEPTED', openedAt: approvedAt, closedAt: approvedAt } as const;
      const successor = await addOffer(pool, scope, job, { ...successorInput, openedBy: approver });
      const wrongOpener = await addOffer(pool, scope, job, successorInput);
      const later = await addOffer(pool, scope, job, { ...successorInput, openedBy: approver, openedAt: '2026-12-01T11:01:00Z' });
      const wrongJob = await addOffer(pool, scope, otherJob, { ...successorInput, openedBy: approver });
      const wrongTenant = await addOffer(pool, foreign, foreignJob, successorInput);
      async function activity(offerId: string, { actor = approver, proposer = scope.staff.id } = {}) {
        await pool.query(
          `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata)
           VALUES ($1,$2,$3,'JOB_ACCEPTED',$4)`,
          [scope.organizationId, job, actor, JSON.stringify({
            via: 'TIME_PROPOSAL', proposalOfferId: source, offerId, proposerId: proposer, hidden: privateText,
          })],
        );
      }
      await activity(successor, { actor: scope.manager.id });
      await activity(successor, { proposer: scope.manager.id });
      for (const invalid of [wrongOpener, wrongJob, wrongTenant, later, 'not-a-uuid']) await activity(invalid);
      const service = history(pool);
      const get = () => service.list(scope.manager, {});
      const approval = { kind: 'PROPOSAL_ACCEPTED', at: approvedAt, actorUserId: approver };
      expect((await get()).items).toMatchObject([{
        sourceId: source, eventAt: closed,
        managerResolution: { ...approval, successorOfferId: null },
        offer: { openedByUserId: scope.manager.id },
      }]);
      await activity(successor);
      await activity(successor);
      expect((await get()).items).toMatchObject([{
        managerResolution: { ...approval, successorOfferId: successor },
        currentContext: { closedBy: { id: scope.staff.id }, resolutionActor: { id: approver } },
      }]);
      const releasedAt = '2026-12-01T11:30:00.000000Z';
      await pool.query(
        `UPDATE job_card_assignment_offers SET state='RELEASED', closed_at=$2, close_reason='OTHER', close_text=$3 WHERE id=$1`,
        [successor, releasedAt, privateText],
      );
      const released = await get();
      expect(released.totalEpisodes).toBe(2);
      expect(released.items).toMatchObject([
        { sourceId: successor, eventAt: releasedAt, physicalClosedAt: releasedAt, outcomeCode: 'OFFER_RELEASED' },
        { sourceId: source, eventAt: closed, managerResolution: { ...approval, successorOfferId: successor } },
      ]);
      expect(JSON.stringify(released)).not.toContain(privateText);
      const conflicting = await addOffer(pool, scope, job, { ...successorInput, openedBy: approver });
      await activity(conflicting);
      expect((await get()).items.find(item => item.sourceId === source)?.managerResolution).toEqual({
        ...approval, successorOfferId: null,
      });
      const selfLink = await addOffer(pool, scope, job, {
        ...successorInput, state: 'RELEASED', reason: 'SCHEDULE_CONFLICT', openedBy: approver,
        closedAt: releasedAt, approval: { at: approvedAt, by: approver },
      });
      await pool.query(
        `INSERT INTO job_card_activity_logs (organization_id, job_card_id, actor_id, event_type, metadata)
         VALUES ($1,$2,$3,'JOB_ACCEPTED',$4)`,
        [scope.organizationId, job, approver, JSON.stringify({
          via: 'TIME_PROPOSAL', proposalOfferId: selfLink, offerId: selfLink, proposerId: scope.staff.id,
        })],
      );
      expect((await get()).items.find(item => item.sourceId === selfLink)?.managerResolution).toEqual({
        ...approval, successorOfferId: null,
      });
    });
  });

  it('binds cursor continuation to tenant, filter, range, time zone, signature and evaluation TTL', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const other = await fixture(pool, 'C1 outside tenant');
      const job = await addJob(pool, scope);
      await addOffer(pool, scope, job, { state: 'DECLINED' });
      await addOffer(pool, scope, job, { state: 'RELEASED' });
      await addRequest(pool, scope, job, 'REJECTED');
      const otherJob = await addJob(pool, other);
      const otherOffer = await addOffer(pool, other, otherJob, { state: 'DECLINED' });
      await addRequest(pool, other, otherJob, 'CANCELLED');
      let clock = evaluation;
      const service = history(pool, () => clock);
      const first = await service.list({ ...scope.manager, role: 'ADMIN' }, { limit: '1', filter: 'ASSIGNMENT_OFFER' });
      const cursor = first.nextCursor!;
      expect(first.totalEpisodes).toBe(2);
      expect(JSON.stringify(first)).not.toContain(otherOffer);
      expect((await service.list(scope.manager, { cursor })).filter).toBe('ASSIGNMENT_OFFER');
      expect((await service.list(other.manager, { filter: 'ASSIGNMENT_OFFER' })).items).toMatchObject([{ sourceId: otherOffer }]);
      await expect(service.list(scope.staff, { cursor })).rejects.toMatchObject({ statusCode: 403 });
      await expect(service.list(other.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      await expect(service.list(scope.manager, { cursor, filter: 'CHANGE_REQUEST' })).rejects.toMatchObject({ statusCode: 400 });
      await expect(service.list(scope.manager, { cursor, fromDate: '2026-12-01', toDate: '2026-12-01' }))
        .rejects.toMatchObject({ statusCode: 400 });
      const changed = (cursor.startsWith('A') ? 'B' : 'A') + cursor.slice(1);
      await expect(service.list(scope.manager, { cursor: changed })).rejects.toMatchObject({ statusCode: 400 });
      await expect(history(pool).list(scope.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      await pool.query("UPDATE organizations SET timezone = 'Europe/Istanbul' WHERE id = $1", [scope.organizationId]);
      await expect(service.list(scope.manager, { cursor })).rejects.toMatchObject({ statusCode: 400 });
      clock = new Date(evaluation.valueOf() + 15 * 60_000);
      await expect(service.list(scope.manager, { cursor })).rejects.toMatchObject({ statusCode: 409, code: 'CURSOR_RESTART_REQUIRED' });
    });
  });

  it('dispatches the real PostgreSQL read from the authenticated manager route with private no-store', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await fixture(pool);
      const job = await addJob(pool, scope);
      const sourceId = await addOffer(pool, scope, job, { state: 'DECLINED' });
      const app = Fastify();
      try {
        await app.register(jobCardRoutes, {
          prefix: '/api/job-cards',
          service: {} as JobCardService,
          interventionHistory: history(pool),
          authenticate: async (request) => {
            if (request.headers.authorization === 'test-manager') request.currentUser = scope.manager as never;
            else if (request.headers.authorization === 'test-staff') request.currentUser = scope.staff as never;
            else throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
          },
        });
        const url = '/api/job-cards/interventions/history?limit=7';
        for (const [authorization, expectedStatus] of [['test-manager', 200], ['test-staff', 403], ['', 401]] as const) {
          const response = await app.inject({ url, headers: authorization ? { authorization } : {} });
          expect(response.statusCode).toBe(expectedStatus);
          expect(response.headers['cache-control']).toBe('private, no-store');
          if (expectedStatus === 200) expect(response.json()).toMatchObject({ totalEpisodes: 1, items: [{ sourceId }] });
        }
      } finally {
        await app.close();
      }
    });
  });
});
