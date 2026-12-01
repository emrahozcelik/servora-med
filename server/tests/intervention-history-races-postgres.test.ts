import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresAssignmentOfferExpiryRepository } from '../src/modules/job-cards/assignment-offer-expiry-worker.js';
import { PostgresInterventionHistoryReader } from '../src/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../src/modules/job-cards/intervention-history.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import {
  gatePoolStatements,
  insertProofOrg,
  insertProofUser,
  readDbClock,
  waitFor,
  withIntentSchema,
} from './support/lifecycle-intent-harness.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const minute = 60_000;
const offset = (date: Date, ms: number) => new Date(date.valueOf() + ms);
const precise = (date: Date) => date.toISOString().replace(/Z$/, '000Z');

async function tenant(pool: Pool) {
  const organizationId = await insertProofOrg(pool, 'C1 transaction races');
  await pool.query("UPDATE organizations SET timezone = 'UTC' WHERE id = $1", [organizationId]);
  const managerId = await insertProofUser(pool, organizationId, 'MANAGER');
  const staffId = await insertProofUser(pool, organizationId, 'STAFF');
  return {
    organizationId,
    manager: { organizationId, id: managerId, role: 'MANAGER' as const },
    staff: { organizationId, id: staffId, role: 'STAFF' as const },
  };
}

type Tenant = Awaited<ReturnType<typeof tenant>>;

async function offer(pool: Pool, scope: Tenant, due: Date) {
  const scheduledAt = offset(due, 120 * minute);
  const scheduledEndsAt = offset(scheduledAt, 60 * minute);
  const openedAt = offset(due, -60 * minute);
  const { rows: [job] } = await pool.query<{ id: string; version: number }>(
    `INSERT INTO job_cards
       (organization_id, type, title, status, assigned_to, created_by,
        scheduled_at, scheduled_ends_at, engagement_kind)
     VALUES ($1, 'SALES_MEETING', 'Synthetic C1 job', 'NEW', $2, $3, $4, $5, 'SALES_MEETING')
     RETURNING id, version`,
    [scope.organizationId, scope.staff.id, scope.manager.id, scheduledAt, scheduledEndsAt],
  );
  await pool.query(
    `INSERT INTO job_card_schedule_revisions
       (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
        organization_timezone, source, created_by, created_at)
     VALUES ($1, $2, 1, $3, $4, 'UTC', 'CREATE', $5, $6)`,
    [scope.organizationId, job!.id, scheduledAt, scheduledEndsAt, scope.manager.id, openedAt],
  );
  const { rows: [source] } = await pool.query<{ id: string }>(
    `INSERT INTO job_card_assignment_offers
       (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
        opened_by, acceptance_due_at, state)
     VALUES ($1, $2, $3, $4, 'CREATE', $5, $6, 'OPEN') RETURNING id`,
    [scope.organizationId, job!.id, scope.staff.id, openedAt, scope.manager.id, due],
  );
  return { jobId: job!.id, version: job!.version, sourceId: source!.id };
}

function commands(pool: Pool) {
  return new JobCardService(
    new PostgresJobCardRepository(pool),
    () => new Date(),
    { publish: () => undefined },
    { enabled: false },
    { enabled: false },
    { enabled: false, reminderLeadMinutes: 30 },
    {},
    { enabled: true },
  );
}

function expire(pool: Pool, scope: Tenant, jobCardId: string, scanTime: Date) {
  return new PostgresAssignmentOfferExpiryRepository(new PostgresJobCardRepository(pool))
    .processCandidate({ candidate: { organizationId: scope.organizationId, jobCardId }, scanTime });
}

async function waitForStatement(arrived: Promise<void>, command: Promise<unknown>) {
  await Promise.race([
    arrived,
    command.then(() => { throw new Error('Command completed before reaching the statement gate'); }),
  ]);
}

describe.skipIf(!databaseUrl)('RESCUE-005/C1 PostgreSQL history across real transactions', () => {
  it('keeps the same cursor order and local deadline cohort when the worker closes episodes after midnight', async () => {
    await withIntentSchema(databaseUrl, async pool => {
      const scope = await tenant(pool);
      const deadline = new Date('2026-11-30T23:55:00Z');
      const sources = await Promise.all([
        offer(pool, scope, offset(deadline, minute)),
        offer(pool, scope, deadline),
        offer(pool, scope, offset(deadline, -minute)),
      ]);
      let evaluation = new Date('2026-11-30T23:59:59Z');
      const history = new InterventionHistoryService(new PostgresInterventionHistoryReader(pool), () => evaluation);
      const first = await history.list(scope.manager, { limit: '1' });
      expect(first.totalEpisodes).toBe(3);
      expect(first.items).toMatchObject([{
        sourceId: sources[0]!.sourceId, eventAt: precise(offset(deadline, minute)),
        physicalClosedAt: null, offer: { persistedState: 'OPEN', expirySource: 'EFFECTIVE' },
      }]);
      expect(first.nextCursor).toEqual(expect.any(String));

      evaluation = new Date('2026-12-01T00:00:20Z');
      const { outcome } = await expire(pool, scope, sources[1]!.jobId, evaluation);
      expect(outcome.kind).toBe('expired');
      const next = await history.list(scope.manager, { limit: '2', cursor: first.nextCursor! });
      expect(next.evaluatedAt).toBe(first.evaluatedAt);
      expect(next.range).toEqual(first.range);
      expect(next.totalEpisodes).toBe(3);
      expect(next.items).toMatchObject([
        { sourceId: sources[1]!.sourceId, eventAt: precise(deadline), physicalClosedAt: precise(evaluation),
          offer: { persistedState: 'EXPIRED', expirySource: 'PERSISTED' } },
        { sourceId: sources[2]!.sourceId, eventAt: precise(offset(deadline, -minute)), physicalClosedAt: null },
      ]);
      expect(next.nextCursor).toBeNull();
      const tomorrow = await history.list(scope.manager, { fromDate: '2026-12-01', toDate: '2026-12-01' });
      expect(tomorrow.totalEpisodes).toBe(0);
    });
  });

  it.each(['ACCEPT_ASSIGNMENT', 'DECLINE_ASSIGNMENT'] as const)(
    'sees effective expiry, the committed predeadline %s reservation, and its finalized outcome',
    async (command) => {
      await withIntentSchema(databaseUrl, async pool => {
        const scope = await tenant(pool);
        const deadline = offset(await readDbClock(pool), 4_000);
        const target = await offer(pool, scope, deadline);
        const history = new InterventionHistoryService(
          new PostgresInterventionHistoryReader(pool), () => offset(deadline, 1),
        );

        const reserveCommit = gatePoolStatements(pool, 'COMMIT', { exact: true });
        const finalizeMutation = gatePoolStatements(reserveCommit.pool, 'UPDATE job_cards');
        const service = commands(finalizeMutation.pool);
        const input = { clientActionId: randomUUID(), expectedVersion: target.version };
        const answer = command === 'ACCEPT_ASSIGNMENT'
          ? service.acceptAssignment(scope.staff, target.jobId, input)
          : service.declineAssignment(scope.staff, target.jobId, {
              ...input, reasonCode: 'OTHER', reasonText: 'Synthetic staff answer',
            });
        let reservedAt: Date;
        try {
          await waitForStatement(reserveCommit.arrived, answer);
          const invisible = await history.list(scope.manager, {});
          expect(invisible.totalEpisodes).toBe(1);
          expect(invisible.items).toMatchObject([{
            sourceId: target.sourceId, eventAt: precise(deadline),
            offer: { persistedState: 'OPEN', expirySource: 'EFFECTIVE' },
          }]);
          reserveCommit.release();

          await waitForStatement(finalizeMutation.arrived, answer);
          const { rows: [reservation] } = await pool.query<{ reserved_at: Date; expires_at: Date; state: string }>(
            `SELECT reserved_at, expires_at, state FROM job_card_lifecycle_intents
             WHERE job_card_id = $1 AND client_action_id = $2`,
            [target.jobId, input.clientActionId],
          );
          expect(reservation?.state).toBe('PENDING');
          reservedAt = reservation!.reserved_at;
          expect(reservedAt.valueOf()).toBeLessThan(deadline.valueOf());
          expect(reservation!.expires_at.valueOf()).toBeGreaterThan(deadline.valueOf() + 1);
          // Leave finalization blocked until the real arbitration clock crosses
          // the offer deadline. Its original predeadline reservation must win.
          await waitFor(
            async () => (await readDbClock(pool)).valueOf() > deadline.valueOf(),
            7_000,
            'database clock crossing the assignment deadline',
          );
          const pending = await history.list(scope.manager, {});
          expect(pending.totalEpisodes).toBe(0);
          expect(pending.items).toEqual([]);
        } finally {
          reserveCommit.release();
          finalizeMutation.release();
          await answer.catch(() => undefined);
        }
        await answer;

        const finalized = await history.list(scope.manager, {});
        if (command === 'ACCEPT_ASSIGNMENT') {
          expect(finalized.totalEpisodes).toBe(0);
          expect(finalized.items).toEqual([]);
        } else {
          expect(finalized.totalEpisodes).toBe(1);
          expect(finalized.items).toMatchObject([{
            sourceId: target.sourceId, eventAt: precise(reservedAt), physicalClosedAt: precise(reservedAt),
            closedByUserId: scope.staff.id, outcomeCode: 'OFFER_DECLINED',
            offer: { persistedState: 'DECLINED', expirySource: null },
          }]);
        }
      });
    },
    15_000,
  );

  it.each([
    ['reschedule', 'RESCHEDULED'],
    ['invalidate', 'INVALIDATED'],
  ] as const)(
    'keeps the original deadline episode when %s withdraws an elapsed OPEN offer before the worker',
    async (command, closeReason) => {
      await withIntentSchema(databaseUrl, async pool => {
        const scope = await tenant(pool);
        const deadline = offset(await readDbClock(pool), -30 * minute);
        const target = await offer(pool, scope, deadline);
        const history = new InterventionHistoryService(new PostgresInterventionHistoryReader(pool));
        const before = await history.list(scope.manager, {});
        expect(before.totalEpisodes).toBe(1);
        expect(before.items).toMatchObject([{
          sourceId: target.sourceId, eventAt: precise(deadline), physicalClosedAt: null,
          offer: { persistedState: 'OPEN', expirySource: 'EFFECTIVE' },
        }]);

        const service = commands(pool);
        if (command === 'reschedule') {
          await service.patch(scope.manager, target.jobId, {
            expectedVersion: target.version,
            scheduledAt: offset(await readDbClock(pool), 180 * minute).toISOString(),
          });
          const { rows } = await pool.query(
            `SELECT state, opened_reason, urgent_reason, acceptance_due_at
               FROM job_card_assignment_offers WHERE job_card_id = $1 AND id <> $2`,
            [target.jobId, target.sourceId],
          );
          expect(rows).toMatchObject([{
            state: 'OPEN', opened_reason: 'RESCHEDULE', urgent_reason: null,
          }]);
          expect(rows[0]!.acceptance_due_at.valueOf()).toBeGreaterThan((await readDbClock(pool)).valueOf());
        } else {
          const adminId = await insertProofUser(pool, scope.organizationId, 'MANAGER');
          await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = $1", [adminId]);
          const admin = { organizationId: scope.organizationId, id: adminId, role: 'ADMIN' as const };
          await service.invalidate(admin, target.jobId, {
            clientActionId: randomUUID(), expectedVersion: target.version, reasonCode: 'DUPLICATE', note: null,
          });
        }

        const after = await history.list(scope.manager, {});
        expect(after.totalEpisodes).toBe(1);
        expect(after.items).toMatchObject([{
          sourceId: target.sourceId, eventAt: precise(deadline), physicalClosedAt: expect.any(String),
          outcomeCode: 'OFFER_WITHDRAWN_AFTER_DEADLINE',
          offer: { persistedState: 'WITHDRAWN', expirySource: null, closeReason },
        }]);
      });
    },
  );

  it.each(['manager', 'worker'] as const)(
    'retains one deadline episode when %s wins the cancellation/expiry ordering',
    async (first) => {
      await withIntentSchema(databaseUrl, async pool => {
        const scope = await tenant(pool);
        const deadline = offset(await readDbClock(pool), -30 * minute);
        const target = await offer(pool, scope, deadline);
        const history = new InterventionHistoryService(new PostgresInterventionHistoryReader(pool));
        expect((await history.list(scope.manager, {})).items).toMatchObject([{
          sourceId: target.sourceId, eventAt: precise(deadline), offer: { expirySource: 'EFFECTIVE' },
        }]);

        const cancel = () => commands(pool).cancel(scope.manager, target.jobId, {
          clientActionId: randomUUID(), expectedVersion: target.version, cancelReason: 'Synthetic cancellation',
        });
        if (first === 'worker') {
          expect((await expire(pool, scope, target.jobId, await readDbClock(pool))).outcome.kind).toBe('expired');
          await cancel();
        } else {
          await cancel();
          expect((await expire(pool, scope, target.jobId, await readDbClock(pool))).outcome.kind).toBe('skipped-state-changed');
        }

        const final = await history.list(scope.manager, {});
        expect(final.totalEpisodes).toBe(1);
        expect(final.items).toMatchObject([{
          sourceId: target.sourceId,
          eventAt: precise(deadline),
          physicalClosedAt: expect.any(String),
          outcomeCode: first === 'worker' ? 'OFFER_EXPIRED' : 'OFFER_WITHDRAWN_AFTER_DEADLINE',
          offer: first === 'worker'
            ? { persistedState: 'EXPIRED', expirySource: 'PERSISTED' }
            : { persistedState: 'WITHDRAWN', expirySource: null, closeReason: 'CANCELLED' },
        }]);
      });
    },
  );
});
