import { createJobCardRuntime } from '../src/eng-runtime.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { assertCoreBridgeReady } from '../src/modules/installation-modules/core-bridge.js';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { legacyModuleValues, takeOverInstallationModules } from '../src/modules/installation-modules/takeover.js';
import { PostgresOperatorRepository } from '../src/modules/operator/repository.js';
import { seedCoreChange } from './support/core-history.js';
import { gatePoolStatements } from './support/lifecycle-intent-harness.js';
import {
  buildPmService, databaseUrl, readDbBaseline, seedChangeRequest, seedPmOrg, seedVisitJob, withPmSchema,
} from './support/pm-harness.js';

async function login(repo: PostgresOperatorRepository, letter: string, now: Date) {
  const grant = await repo.grantOperator({
    email: letter + '@example.test', name: 'Operator', passwordHash: 'test', now,
  });
  if (grant.kind !== 'CREATED') throw new Error('Missing operator');
  const operatorId = grant.operatorId;
  const sessionTokenHash = letter.repeat(64);
  await repo.createLoginSession({
    operatorId, expectedPasswordHash: 'test', tokenHash: sessionTokenHash,
    expiresAt: new Date(now.getTime() + 60000), now,
  });
  return { operatorId, sessionTokenHash, expectedVersion: 1, now };
}

describe.skipIf(!databaseUrl)('MOD-011 pre-cutover admission with V3 prerequisites ready', () => {
  it.each([
    { pm: false, v3: false, review: false },
    { pm: true, v3: false, review: false },
    { pm: true, v3: true, review: true },
    { pm: false, v3: true, review: false },
  ])('preserves stored PM=$pm and V3=$v3 across opposite startup defaults', async ({ pm, v3, review }) => {
    await withPmSchema('core_restart', async pool => {
      const legacy = (meeting: boolean, outcome: boolean) => legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: meeting },
        outcomeReview: { enabled: outcome },
      });
      const snapshot = async () => ({
        state: (await pool.query('SELECT * FROM installation_module_state ORDER BY module_key')).rows,
        audit: (await pool.query('SELECT * FROM operator_audit_events ORDER BY id')).rows,
      });
      await takeOverInstallationModules(pool, legacy(pm, v3));
      const before = await snapshot();
      await takeOverInstallationModules(pool, legacy(!pm, !v3));
      const start = assertCoreBridgeReady(pool, true);
      if (review) await expect(start).resolves.toBeUndefined();
      else await expect(start).rejects.toThrow(/closed/);
      expect(await snapshot()).toEqual(before);
    });
  }, 30000);
});

describe.skipIf(!databaseUrl)('MOD-011 pre-listen checks', () => {
  it('fences a running unmarked PATCH after first activation without fencing background reads', async () => {
    await withPmSchema('eng_patch', async pool => {
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: true }, outcomeReview: { enabled: true },
      }));
      const { manager } = await seedPmOrg(pool);
      const { jobCards } = await createJobCardRuntime({ kind: 'legacy' }, pool, {}, []);
      const service = new JobCardService(jobCards);
      const missing = randomUUID();
      const patch = () => service.patch(manager, missing, { expectedVersion: 1, title: 'Kontrol' });
      // Before activation the normal card lookup is reachable.
      await expect(patch()).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
      const operator = new PostgresOperatorRepository(pool);
      const session = await login(operator, 'a', new Date());
      for (const [expectedVersion, enabled] of [true, false].entries()) {
        await operator.setEngRollout({ ...session, expectedVersion, enabled });
        await expect(patch()).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
        await expect(jobCards.executeTransaction(tx => tx.getJob(manager.organizationId, missing))).resolves.toBeNull();
      }
    });
  }, 30000);

  it('checks every link in a reopened decision even if the last value and version match', async () => {
    await withPmSchema('core_history', async pool => {
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: true },
      }));
      const operator = new PostgresOperatorRepository(pool);
      const session = await login(operator, 'b', new Date());
      for (const enabled of [true, false, true]) {
        await seedCoreChange(pool, session.operatorId, 'JOB_OUTCOME_REVIEW', enabled);
      }
      await assertCoreBridgeReady(pool, true);
      await pool.query(`UPDATE operator_audit_events SET old_value='{"enabled":false,"version":2}'
        WHERE module_key='JOB_OUTCOME_REVIEW' AND new_value->>'version'='3'`);
      await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/controlled recovery/);
    });
  }, 30000);

  it('blocks each live reservation and leaves expired intents untouched', async () => {
    await withPmSchema('core_pending', async pool => {
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: true }, outcomeReview: { enabled: true },
      }));
      const { staff, manager, organizationId, customerId } = await seedPmOrg(pool);
      const job = await seedVisitJob(pool, {
        organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
      });
      for (const command of ['RECORD_PAST_MEETING', 'REPORT_OUTCOME', 'APPLY_OUTCOME']) {
        const operation = command === 'RECORD_PAST_MEETING' ? 'JOB_RECORD_PAST_MEETING' : 'JOB_OUTCOME_REVIEW';
        const { rows: [intent] } = await pool.query(`INSERT INTO job_card_lifecycle_intents
          (organization_id, job_card_id, user_id, client_action_id, operation_key, command,
           expected_version, state, reserved_at, expires_at)
          VALUES ($1,$2,$3,$4,$5,$6,1,'PENDING',now(),now()+interval '1 minute') RETURNING id`,
        [organizationId, job.id, staff.id, randomUUID(), operation, command]);
        await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/reservation/);
        await pool.query(`UPDATE job_card_lifecycle_intents SET reserved_at=now()-interval '2 minutes',
          expires_at=now()-interval '1 minute' WHERE id=$1`, [intent.id]);
      }
      const intents = async () => (await pool.query('SELECT * FROM job_card_lifecycle_intents ORDER BY id')).rows;
      const before = await intents();
      await assertCoreBridgeReady(pool, true);
      expect(await intents()).toEqual(before);
    });
  }, 30000);
});

describe.skipIf(!databaseUrl)('MOD-009 Core admission after partial restore', () => {
  it.each(['PAST_MEETING_RECOVERY', 'JOB_OUTCOME_REVIEW'] as const)(
    'refuses to reseed %s when only the operator change survives',
    async key => {
      await withPmSchema('core_restore', async pool => {
        const legacy = legacyModuleValues(undefined, { pastMeetingRecovery: { enabled: true } });
        await takeOverInstallationModules(pool, legacy);
        const repo = new PostgresOperatorRepository(pool);
        const session = await login(repo, 'd', new Date());
        const enabled = !legacy[key];
        await seedCoreChange(pool, session.operatorId, key, enabled);

        // Simulate a partial restore in this disposable schema only.
        await pool.query('DELETE FROM installation_module_state WHERE module_key = $1', [key]);
        await pool.query(`DELETE FROM operator_audit_events
          WHERE module_key = $1 AND event_type = 'MODULE_STATE_TAKEN_OVER'`, [key]);
        await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/controlled recovery/);
        expect((await pool.query('SELECT 1 FROM installation_module_state WHERE module_key = $1', [key])).rowCount)
          .toBe(0);
        expect((await pool.query('SELECT event_type, new_value FROM operator_audit_events WHERE module_key = $1', [key])).rows)
          .toEqual([{ event_type: 'MODULE_STATE_CHANGED', new_value: { enabled, version: 2 } }]);
      });
    }, 30000,
  );
});

describe.skipIf(!databaseUrl)('MOD-011 Core meeting admission', () => {
  it('handles both roles without module queries and preserves receipts across restart', async () => {
    await withPmSchema('pm_live', async pool => {
      const now = await readDbBaseline(pool);
      const ago = (minutes: number) => new Date(now.getTime() - minutes * 60000);
      const { staff, manager, organizationId, customerId } = await seedPmOrg(pool);
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: true }, outcomeReview: { enabled: true },
      }));
      await assertCoreBridgeReady(pool, true);
      const queries = gatePoolStatements(pool, 'installation_module_state');
      queries.release();
      const job = await seedVisitJob(pool, { organizationId, customerId, assignedTo: staff.id,
        createdBy: manager.id, status: 'ACCEPTED', acceptedAt: ago(120), scheduledAt: ago(90), scheduledEndsAt: ago(30) });
      const requestId = await seedChangeRequest(pool, { organizationId, jobCardId: job.id, requestedBy: staff.id,
        requestedAt: ago(20), jobStatusAtRequest: 'ACCEPTED', state: 'OPEN' });
      const { service } = buildPmService(queries.pool, { now });
      const meetingAt = ago(15).toISOString();
      const decision = { resolution: 'MEETING_HELD' as const, reportedMeetingAt: meetingAt, clientActionId: randomUUID() };
      const record = { expectedVersion: job.version, clientActionId: randomUUID(), meetingAt };
      const resolve = () => service.resolveChangeRequest(manager, job.id, requestId, decision);
      const submit = () => service.recordPastMeeting(staff, job.id, record);
      expect((await service.detail(staff, job.id)).pastMeetingRecordAvailable).toBe(true);
      expect((await service.detail(manager, job.id)).meetingHeldDecisionAvailable).toBe(true);
      const resolved = await resolve();
      // Pause the finalizer after the real reservation has committed.
      const gate = gatePoolStatements(queries.pool, 'INSERT INTO processed_actions');
      const gated = buildPmService(gate.pool, { now }).service;
      const writing = gated.recordPastMeeting(staff, job.id, record);
      try {
        await Promise.race([gate.arrived, writing.then(() => { throw new Error('Reservation was not observed'); })]);
        await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/reservation/);
      } finally {
        gate.release();
      }
      const receipt = await writing;
      await assertCoreBridgeReady(pool, true);
      expect(await resolve()).toEqual(resolved);
      expect(await submit()).toEqual(receipt);
      expect((await service.detail(staff, job.id)).pastMeetingResultPending).toBe(true);
      expect(queries.arrivalCount()).toBe(0);
    });
  }, 30000);

  it('refuses concurrent direct repository writes for both retired keys', async () => {
    await withPmSchema('pm_race', async pool => {
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, { pastMeetingRecovery: { enabled: true } }));
      const repo = new PostgresOperatorRepository(pool);
      const now = new Date();
      const first = await login(repo, 'a', now);
      const second = await login(repo, 'b', now);
      const changes = await Promise.all([
        repo.updateModuleEnabled({ ...first, key: 'PAST_MEETING_RECOVERY', enabled: false }),
        repo.updateModuleEnabled({ ...second, key: 'JOB_OUTCOME_REVIEW', enabled: true }),
      ]);
      expect(changes).toEqual([{ kind: 'FORBIDDEN' }, { kind: 'FORBIDDEN' }]);
      const result = await pool.query(`SELECT module_key, enabled, version FROM installation_module_state
        WHERE module_key IN ('JOB_OUTCOME_REVIEW', 'PAST_MEETING_RECOVERY') ORDER BY module_key`);
      expect(result.rows).toEqual([
        { module_key: 'JOB_OUTCOME_REVIEW', enabled: false, version: 1 },
        { module_key: 'PAST_MEETING_RECOVERY', enabled: true, version: 1 },
      ]);
      expect((await pool.query("SELECT 1 FROM operator_audit_events WHERE event_type='MODULE_STATE_CHANGED'")).rowCount).toBe(0);
    });
  }, 30000);

  it('blocks new V3 work on an inconsistent restore and refuses to recreate lost audited PM state', async () => {
    await withPmSchema('pm_restore', async pool => {
      const initial = legacyModuleValues(undefined, { outcomeReview: { enabled: true } });
      await takeOverInstallationModules(pool, initial);
      await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/closed/);
      await pool.query("DELETE FROM installation_module_state WHERE module_key='PAST_MEETING_RECOVERY'");
      await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/controlled recovery/);
    });
  }, 30000);
});
