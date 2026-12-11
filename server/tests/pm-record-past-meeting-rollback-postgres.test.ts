import { randomUUID } from 'node:crypto';

import type { Pool, PoolClient } from 'pg';
import { describe, expect, it } from 'vitest';

import { sabotageDispatchedStatements } from './support/lifecycle-intent-harness.js';
import {
  MINUTE_MS,
  buildPmScanner,
  buildPmService,
  callJobRoute,
  databaseUrl,
  readDbBaseline,
  seedChangeRequest,
  seedPmOrg,
  seedVisitJob,
  withPmSchema,
} from './support/pm-harness.js';

/**
 * PM-ACCEPT S7f — RECORD_PAST_MEETING transaction rollback (PostgreSQL 17).
 *
 * A test-only pool proxy lets one statement of the finalize transaction run on
 * the real backend and then raises a synthetic error. No product hook is
 * involved. Two points are covered:
 *   - mid-transaction: the JOB_PAST_MEETING_RECORDED activity insert, after the
 *     LATE_START materialization, the status transition and the meeting-details
 *     update;
 *   - last statement: the processed_actions receipt completion, after the
 *     LATE_START recovery and the intent COMPLETED update.
 * In both, every effect rolls back together and the 049 contract holds: the
 * intent stays PENDING (never a blind FAILED or COMPLETED), no receipt exists,
 * and an exact retry with the same clientActionId does not execute a second
 * time while the original reservation is live.
 *
 * Contract: docs/backlog/2026-12-01-flow-001a-eng-a/PM-past-meeting-recovery-contract.md §2, §9;
 * 049 lifecycle intents (tests/job-card-lifecycle-intent-proofs-postgres.test.ts).
 */

type CardSnapshot = {
  status: string;
  version: number;
  started_at: Date | null;
  retrospective_recorded_at: Date | null;
};

async function readCard(pool: Pool, jobCardId: string): Promise<CardSnapshot> {
  return (await pool.query<CardSnapshot>(
    `SELECT status, version, started_at, retrospective_recorded_at FROM job_cards WHERE id = $1`,
    [jobCardId],
  )).rows[0]!;
}

async function readMeetingAt(pool: Pool, jobCardId: string): Promise<Date | null> {
  return (await pool.query<{ meeting_at: Date | null }>(
    `SELECT meeting_at FROM job_card_meeting_details WHERE job_card_id = $1`,
    [jobCardId],
  )).rows[0]?.meeting_at ?? null;
}

async function readIncidents(pool: Pool, jobCardId: string) {
  return (await pool.query<{
    delay_type: string;
    episode_no: number;
    source: string;
    recovered_at: Date | null;
    recovery_actor_user_id: string | null;
  }>(
    `SELECT delay_type, episode_no, source, recovered_at, recovery_actor_user_id
       FROM job_card_overdue_incidents WHERE job_card_id = $1 ORDER BY episode_no`,
    [jobCardId],
  )).rows;
}

async function countActivities(pool: Pool, jobCardId: string, eventType: string): Promise<number> {
  return (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM job_card_activity_logs WHERE job_card_id = $1 AND event_type = $2`,
    [jobCardId, eventType],
  )).rows[0]!.n;
}

async function readIntents(pool: Pool, jobCardId: string, clientActionId: string) {
  return (await pool.query<{ state: string; failure_code: string | null }>(
    `SELECT state, failure_code FROM job_card_lifecycle_intents
      WHERE job_card_id = $1 AND command = 'RECORD_PAST_MEETING' AND client_action_id = $2`,
    [jobCardId, clientActionId],
  )).rows;
}

async function countReceipts(pool: Pool, clientActionId: string): Promise<number> {
  return (await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM processed_actions
      WHERE client_action_id = $1 AND operation_key = 'JOB_RECORD_PAST_MEETING'`,
    [clientActionId],
  )).rows[0]!.n;
}

async function readRequest(pool: Pool, requestId: string) {
  return (await pool.query<{ state: string; resolution: string | null }>(
    `SELECT state, resolution FROM job_card_change_requests WHERE id = $1`,
    [requestId],
  )).rows[0]!;
}

async function seedEligibleCard(pool: Pool, baseline: Date) {
  const org = await seedPmOrg(pool);
  const acceptedAt = new Date(baseline.getTime() - 120 * MINUTE_MS);
  const job = await seedVisitJob(pool, {
    organizationId: org.organizationId,
    assignedTo: org.staff.id,
    createdBy: org.manager.id,
    customerId: org.customerId,
    contactId: org.plannedContactId,
    acceptedAt,
    scheduledAt: new Date(baseline.getTime() - 90 * MINUTE_MS),
    scheduledEndsAt: new Date(baseline.getTime() - 30 * MINUTE_MS),
    revisionCreatedAt: acceptedAt,
  });
  const requestId = await seedChangeRequest(pool, {
    organizationId: org.organizationId,
    jobCardId: job.id,
    requestedBy: org.staff.id,
    requestedAt: new Date(baseline.getTime() - 20 * MINUTE_MS),
    jobStatusAtRequest: 'ACCEPTED',
    state: 'OPEN',
  });
  return { org, job, requestId };
}

const SYNTHETIC_CODE = 'TEST_PM_RECORD_ROLLBACK';

/**
 * Test-only statement recorder (same proxy shape as the lifecycle-intent
 * harness). It proves where the injected failure happened: inside the finalize
 * transaction, after the named writes were dispatched.
 */
function recordStatements(source: Pool): { pool: Pool; statements: string[] } {
  const statements: string[] = [];
  const wrapClient = (client: PoolClient): PoolClient => new Proxy(client, {
    get(target, property, receiver) {
      if (property === 'query') {
        return (...args: unknown[]) => {
          const first = args[0];
          const text = typeof first === 'string' ? first : (first as { text?: unknown } | null)?.text;
          if (typeof text === 'string') statements.push(text.replace(/\s+/g, ' ').trim());
          return Reflect.apply(target.query as unknown as (...a: unknown[]) => unknown, target, args);
        };
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as PoolClient;
  const originalConnect = source.connect.bind(source);
  const pool = new Proxy(source, {
    get(target, property, receiver) {
      if (property === 'connect') return async () => wrapClient(await originalConnect());
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    },
  }) as Pool;
  return { pool, statements };
}

/** Statements of the finalize transaction: from its BEGIN to the end of the log. */
function finalizeStatements(statements: string[]): string[] {
  const begin = statements.lastIndexOf('BEGIN ISOLATION LEVEL READ COMMITTED');
  expect(begin).toBeGreaterThanOrEqual(0);
  return statements.slice(begin);
}

function indexOfStatement(statements: string[], fragment: string): number {
  return statements.findIndex((text) => text.includes(fragment));
}

describe.skipIf(!databaseUrl)('PM-ACCEPT S7f — RECORD_PAST_MEETING rollback (PostgreSQL 17)', () => {
  it('mid-transaction failure after the transition rolls back status, meeting time, LATE_START, activity, intent and receipt together', async () => {
    await withPmSchema('pm_rpm_rollback_mid', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const { org, job, requestId } = await seedEligibleCard(pool, baseline);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      const cardBefore = await readCard(pool, job.id);
      const meetingBefore = await readMeetingAt(pool, job.id);
      expect(await readIncidents(pool, job.id)).toEqual([]);

      // The activity insert runs after the LATE_START materialization, the
      // status transition and the meeting-details update of this transaction.
      const recorder = recordStatements(pool);
      const sabotage = sabotageDispatchedStatements(recorder.pool, 'INSERT INTO job_card_activity_logs', {
        makeError: () => Object.assign(new Error('test-only failure after the activity insert'), {
          code: SYNTHETIC_CODE,
        }),
      });
      const { service: failingService } = buildPmService(sabotage.pool, clock, { pastMeetingRecoveryEnabled: true });
      const clientActionId = randomUUID();
      const payload = { clientActionId, expectedVersion: job.version, meetingAt };
      const failed = await callJobRoute(
        org.staff,
        { method: 'POST', url: `/api/job-cards/${job.id}/record-past-meeting`, payload },
        failingService,
      );
      expect(sabotage.arrivalCount()).toBe(1);
      expect(failed.statusCode).toBe(500);
      // The failure happened inside the finalize transaction, after the
      // transition and the meeting-details write, and nothing ran after it.
      const finalize1 = finalizeStatements(recorder.statements);
      const failedAt = indexOfStatement(finalize1, 'INSERT INTO job_card_activity_logs');
      expect(indexOfStatement(finalize1, 'INSERT INTO processed_actions')).toBeGreaterThan(0);
      expect(indexOfStatement(finalize1, 'UPDATE job_cards')).toBeGreaterThan(0);
      expect(indexOfStatement(finalize1, 'UPDATE job_cards')).toBeLessThan(failedAt);
      expect(indexOfStatement(finalize1, 'job_card_meeting_details')).toBeLessThan(failedAt);
      expect(indexOfStatement(finalize1, 'job_card_meeting_details')).toBeGreaterThan(0);
      expect(finalize1.slice(failedAt + 1)).toEqual(['ROLLBACK']);

      // Every effect of the transaction rolled back together.
      expect(await readCard(pool, job.id)).toEqual(cardBefore);
      expect(cardBefore).toMatchObject({ status: 'ACCEPTED', started_at: null, retrospective_recorded_at: null });
      expect(await readMeetingAt(pool, job.id)).toEqual(meetingBefore);
      expect(await readIncidents(pool, job.id)).toEqual([]);
      expect(await countActivities(pool, job.id, 'JOB_PAST_MEETING_RECORDED')).toBe(0);
      expect(await countActivities(pool, job.id, 'JOB_STARTED')).toBe(0);
      expect(await countReceipts(pool, clientActionId)).toBe(0);
      expect(await readRequest(pool, requestId)).toEqual({ state: 'OPEN', resolution: null });
      // 049: an unexpected failure never marks the reservation FAILED or COMPLETED.
      expect(await readIntents(pool, job.id, clientActionId)).toEqual([{ state: 'PENDING', failure_code: null }]);

      // 049: an exact retry while the reservation is live does not execute again.
      const { service } = buildPmService(pool, clock, { pastMeetingRecoveryEnabled: true });
      const retry = await callJobRoute(
        org.staff,
        { method: 'POST', url: `/api/job-cards/${job.id}/record-past-meeting`, payload },
        service,
      );
      expect(retry.statusCode).toBe(409);
      expect(retry.json()).toMatchObject({ code: 'ACTION_IN_PROGRESS' });
      expect(await readCard(pool, job.id)).toEqual(cardBefore);
      expect(await countActivities(pool, job.id, 'JOB_PAST_MEETING_RECORDED')).toBe(0);
      expect(await readIntents(pool, job.id, clientActionId)).toEqual([{ state: 'PENDING', failure_code: null }]);
    });
  });

  it('failure on the last statement before COMMIT rolls back the LATE_START recovery and the COMPLETED intent too', async () => {
    await withPmSchema('pm_rpm_rollback_last', async (pool) => {
      const baseline = await readDbBaseline(pool);
      const clock = { now: baseline };
      const { org, job, requestId } = await seedEligibleCard(pool, baseline);
      const meetingAt = new Date(baseline.getTime() - 15 * MINUTE_MS).toISOString();
      // The scanner has already materialized LATE_START episode 1.
      await buildPmScanner(pool).runOnce(baseline);
      const incidentsBefore = await readIncidents(pool, job.id);
      expect(incidentsBefore).toHaveLength(1);
      expect(incidentsBefore[0]).toMatchObject({
        delay_type: 'LATE_START', episode_no: 1, source: 'SCANNER', recovered_at: null,
      });
      const cardBefore = await readCard(pool, job.id);
      const meetingBefore = await readMeetingAt(pool, job.id);

      // The receipt completion is the last statement of the finalize
      // transaction: it runs after the LATE_START recovery and after the
      // intent is set COMPLETED.
      const recorder = recordStatements(pool);
      const sabotage = sabotageDispatchedStatements(recorder.pool, `UPDATE processed_actions SET status='completed'`, {
        makeError: () => Object.assign(new Error('test-only failure after the receipt update'), {
          code: SYNTHETIC_CODE,
        }),
      });
      const { service: failingService } = buildPmService(sabotage.pool, clock, { pastMeetingRecoveryEnabled: true });
      const clientActionId = randomUUID();
      const failed = await callJobRoute(
        org.staff,
        {
          method: 'POST',
          url: `/api/job-cards/${job.id}/record-past-meeting`,
          payload: { clientActionId, expectedVersion: job.version, meetingAt },
        },
        failingService,
      );
      expect(sabotage.arrivalCount()).toBe(1);
      expect(failed.statusCode).toBe(500);
      // Inside the finalize transaction: transition, meeting details, activity,
      // LATE_START recovery and the intent COMPLETED update all ran first.
      const finalize2 = finalizeStatements(recorder.statements);
      const failedAt = indexOfStatement(finalize2, `UPDATE processed_actions SET status='completed'`);
      for (const fragment of [
        'UPDATE job_cards',
        'job_card_meeting_details',
        'INSERT INTO job_card_activity_logs',
        'job_card_overdue_incidents',
        "UPDATE job_card_lifecycle_intents SET state='COMPLETED'",
      ]) {
        const at = indexOfStatement(finalize2, fragment);
        expect(at, fragment).toBeGreaterThan(0);
        expect(at, fragment).toBeLessThan(failedAt);
      }
      expect(finalize2.slice(failedAt + 1)).toEqual(['ROLLBACK']);

      expect(await readCard(pool, job.id)).toEqual(cardBefore);
      expect(await readMeetingAt(pool, job.id)).toEqual(meetingBefore);
      expect(await readIncidents(pool, job.id)).toEqual(incidentsBefore);
      expect(await countActivities(pool, job.id, 'JOB_PAST_MEETING_RECORDED')).toBe(0);
      expect(await countReceipts(pool, clientActionId)).toBe(0);
      expect(await readRequest(pool, requestId)).toEqual({ state: 'OPEN', resolution: null });
      expect(await readIntents(pool, job.id, clientActionId)).toEqual([{ state: 'PENDING', failure_code: null }]);
    });
  });
});
