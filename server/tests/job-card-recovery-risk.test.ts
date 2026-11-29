import { describe, expect, it } from 'vitest';
import {
  deriveRecoveryRisk, recoveryRiskSortBoundaryAt, RECOVERY_RISK_ORDER,
  recoveryRiskSql, type RecoveryRiskInput, type RecoveryRiskLevel,
} from '../src/modules/job-cards/recovery-risk-policy.js';
import {
  computeAcceptanceDueAt, resolveAssignmentUrgentReason,
} from '../src/modules/job-cards/assignment-offer-policy.js';
import { Pool } from 'pg';

const start = new Date('2026-11-29T15:00:00.000Z');
const end = new Date('2026-11-29T16:00:00.000Z');
const at = (ms: number) => new Date(start.valueOf() + ms);
const minute = 60_000;
function offer(openedAt = at(-120 * minute),
  overrides: Partial<NonNullable<RecoveryRiskInput['assignmentOffer']>> = {}) {
  const acceptanceDueAt = computeAcceptanceDueAt(openedAt, start);
  return {
    id: 'offer-1', assigneeUserId: 'staff-1', state: 'OPEN' as const,
    openedAt, acceptanceDueAt,
    urgentReason: resolveAssignmentUrgentReason(openedAt, start, acceptanceDueAt),
    closedAt: null, closeReason: null, ...overrides,
  };
}
function job(overrides: Partial<RecoveryRiskInput> = {}): RecoveryRiskInput {
  return {
    id: 'job-1', type: 'PRODUCT_DELIVERY', status: 'NEW',
    assignedTo: 'staff-1', scheduledAt: start.toISOString(),
    scheduledEndsAt: end.toISOString(), assignmentOffer: offer(),
    changeRequest: null, ...overrides,
  };
}

describe('JOB-015 recovery risk', () => {
  it.each([
    [-70 * minute - 1, 'NORMAL', -70 * minute],
    [-70 * minute, 'WATCH', -60 * minute],
    [-60 * minute - 1, 'WATCH', -60 * minute],
    [-60 * minute, 'HIGH', 0],
    [-60 * minute + 1, 'HIGH', 0],
    [-1, 'HIGH', 0],
    [0, 'CRITICAL', 60 * minute],
    [1, 'CRITICAL', 60 * minute],
    [60 * minute - 1, 'CRITICAL', 60 * minute],
    [60 * minute, 'CRITICAL', null],
  ] as const)('normal offer at offset %s: %s', (offset, level, next) => {
    const risk = deriveRecoveryRisk(job(), at(offset));
    expect(risk.overallLevel).toBe(level);
    expect(risk.nextEvaluationAt).toBe(next === null ? null : at(next).toISOString());
  });

  it('uses canonical effective expiry, independent of the worker close time', () => {
    const now = at(-45 * minute);
    const before = deriveRecoveryRisk(job(), now);
    const after = deriveRecoveryRisk(job({ assignmentOffer: offer(at(-120 * minute), {
      state: 'EXPIRED', closedAt: at(-50 * minute),
    }) }), now);
    expect(before).toEqual(after);
    expect(before.reasons.find(r => r.code === 'OFFER_EXPIRED')?.facts)
      .toMatchObject({ state: 'EXPIRED', decisionSinceAt: at(-60 * minute).toISOString() });
  });

  it('uses recorded urgency for a still-answerable short-notice or past-start offer', () => {
    expect(deriveRecoveryRisk(job({ assignmentOffer: offer(at(-45 * minute)) }), at(-44 * minute)).overallLevel).toBe('HIGH');
    expect(deriveRecoveryRisk(job({ assignmentOffer: offer(at(0)) }), at(1)).overallLevel).toBe('CRITICAL');
  });

  it.each([
    [-1, 'NORMAL'], [0, 'WATCH'], [1, 'WATCH'],
    [60 * minute - 1, 'WATCH'], [60 * minute, 'CRITICAL'], [60 * minute + 1, 'CRITICAL'],
  ] as const)('accepted job at offset %s: %s', (offset, expected) => {
    const risk = deriveRecoveryRisk(job({ status: 'ACCEPTED', assignmentOffer: null }), at(offset));
    expect(risk.overallLevel).toBe(expected);
    expect(risk.reasons.some(r => r.code === 'LATE_START_BOUNDARY_REACHED')).toBe(offset >= 60 * minute);
  });

  it('retains open request identity and does not confuse request closure with assignment', () => {
    const changeRequest = { id: 'request-1', requestedAt: at(-120 * minute).toISOString() };
    const input = job({ status: 'ACCEPTED', assignmentOffer: null, changeRequest });
    expect(deriveRecoveryRisk(input, at(-61 * minute)).overallLevel).toBe('WATCH');
    const risk = deriveRecoveryRisk(input, at(-60 * minute));
    expect(risk.overallLevel).toBe('HIGH');
    expect(risk.reasons).toContainEqual(expect.objectContaining({
      code: 'OPEN_CHANGE_REQUEST', source: 'CHANGE_REQUEST', sourceId: 'request-1',
    }));
    expect(deriveRecoveryRisk(input, at(0)).overallLevel).toBe('HIGH');
    expect(deriveRecoveryRisk(input, end).overallLevel).toBe('CRITICAL');
  });

  it.each(['DECLINED', 'RELEASED'] as const)('retains %s and does not mask it with missing end', state => {
    const risk = deriveRecoveryRisk(job({ scheduledEndsAt: null, assignmentOffer: offer(at(-120 * minute), {
      state, closedAt: at(-100 * minute),
    }) }), at(-90 * minute));
    expect(risk.overallLevel).toBe('WATCH');
    expect(risk.reasons.map(r => r.code)).toContain('MISSING_PLANNED_END');
    expect(risk.reasons.map(r => r.code)).toContain('OFFER_' + state);
  });

  it('handles legacy, stale assignee and invalid intervals without inventing bounds', () => {
    const now = at(-90 * minute);
    const missing = deriveRecoveryRisk(job({ assignmentOffer: null }), now);
    expect(missing.overallLevel).toBe('UNKNOWN');
    expect(missing.reasons[0]).toMatchObject({ code: 'MISSING_OFFER', sourceId: null });
    expect(deriveRecoveryRisk(job({ assignmentOffer: offer(at(-120 * minute), {
      assigneeUserId: 'former-staff', state: 'DECLINED',
    }) }), now)).toEqual(missing);
    const invalid = deriveRecoveryRisk(job({
      status: 'ACCEPTED', scheduledEndsAt: start.toISOString(), assignmentOffer: null,
    }), end);
    expect(invalid.overallLevel).toBe('UNKNOWN');
    expect(invalid.nextEvaluationAt).toBeNull();
    expect(invalid.reasons.map(r => r.code)).toEqual(['INVALID_PLANNED_INTERVAL']);
    expect(deriveRecoveryRisk(job({
      status: 'ACCEPTED', scheduledAt: null, assignmentOffer: null,
    }), end).overallLevel).toBe('CRITICAL');
  });

  it('handles all withdrawn cases without changing queue ownership', () => {
    const now = at(-90 * minute);
    expect(deriveRecoveryRisk(job({ assignmentOffer: offer(at(-120 * minute), {
      state: 'WITHDRAWN', closeReason: 'PLANNED_WINDOW_PASSED',
    }) }), now).overallLevel).toBe('HIGH');
    expect(deriveRecoveryRisk(job({ assignmentOffer: offer(at(-120 * minute), {
      state: 'WITHDRAWN', closeReason: 'REASSIGNED',
    }) }), now).overallLevel).toBe('UNKNOWN');
  });

  it.each(['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED',
    'COMPLETED', 'CANCELLED', 'INVALIDATED'] as const)('excludes %s', status => {
    expect(deriveRecoveryRisk(job({ status }), end)).toMatchObject({
      overallLevel: 'NOT_APPLICABLE', reasons: [], nextEvaluationAt: null,
    });
  });
  it.each(['GENERAL_TASK', 'SALE', 'WEEKLY_REPORT'] as const)('excludes %s', type => {
    expect(deriveRecoveryRisk(job({ type }), end).overallLevel).toBe('NOT_APPLICABLE');
  });

  it('uses elapsed real time, not quiet hours or notification policy', () => {
    // The fixture date is Sunday, an OVR-6 quiet day.
    expect(deriveRecoveryRisk(job(), at(-60 * minute)).overallLevel).toBe('HIGH');
  });

  it('sorts reached intervention boundaries at the evaluation instant', () => {
    const now = at(-45 * minute);
    const risk = deriveRecoveryRisk(job(), now);
    expect(recoveryRiskSortBoundaryAt(risk)).toBe(now.toISOString());
  });
});

const databaseUrl = process.env.TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)('JOB-015 PostgreSQL risk parity', () => {
  it('matches TS levels, ranks and intervention boundaries across the matrix', async () => {
    const pool = new Pool({ connectionString: databaseUrl });
    const sql = recoveryRiskSql({
      jobType: 'f.job_type', jobStatus: 'f.job_status', assignedTo: 'f.assigned_to',
      scheduledAt: 'f.start_at', scheduledEndsAt: 'f.end_at',
      offerId: 'f.offer_id', offerAssigneeUserId: 'f.offer_assignee',
      offerState: 'f.offer_state', offerUrgentReason: 'f.urgent_reason',
      offerAcceptanceDueAt: 'f.due_at', offerCloseReason: 'f.close_reason',
      changeRequestId: 'f.request_id', evaluatedAt: 'f.evaluated_at',
    });
    const cases: {
      input: RecoveryRiskInput;
      now: Date;
      rawDueAt?: string;
      rawEvaluatedAt?: string;
      expectedLevel?: RecoveryRiskLevel;
      label?: string;
    }[] = [];
    const states = ['OPEN', 'ACCEPTED', 'DECLINED', 'RELEASED', 'EXPIRED', 'WITHDRAWN'] as const;
    for (const status of ['NEW', 'ACCEPTED', 'IN_PROGRESS'] as const) {
      for (const state of states) {
        for (const offset of [-70 * minute - 1, -70 * minute, -60 * minute, -1, 0, 60 * minute]) {
          cases.push({ input: job({ status, assignmentOffer: offer(at(-120 * minute), {
            state, closeReason: state === 'WITHDRAWN' ? 'PLANNED_WINDOW_PASSED' : null,
          }) }), now: at(offset) });
        }
      }
    }
    for (const overrides of [
      { assignmentOffer: null },
      { assignmentOffer: offer(at(-45 * minute)) },
      { assignmentOffer: offer(start) },
      { assignmentOffer: offer(at(-120 * minute), { assigneeUserId: 'old' }) },
      { scheduledAt: null },
      { scheduledEndsAt: null },
      { scheduledEndsAt: start.toISOString() },
      { status: 'ACCEPTED' as const, assignmentOffer: null, changeRequest: {
        id: 'request-1', requestedAt: at(-120 * minute).toISOString(),
      } },
      { type: 'SALE' as const },
    ]) {
      for (const offset of [-90 * minute, -45 * minute, 0, 60 * minute]) {
        cases.push({ input: job(overrides), now: at(offset) });
      }
    }
    // PostgreSQL retains microseconds that the node-postgres Date projection
    // drops. Send the raw six-digit timestamps to PostgreSQL, then derive TS
    // risk from the actual driver-decoded columns (as the detail reader does).
    // Explicit expectations ensure both paths cannot agree on a wrong level.
    const microStart = '2026-11-29T15:00:00.000500Z';
    const microEnd = '2026-11-29T16:00:00.000500Z';
    const microDue = '2026-11-29T14:00:00.000500Z';
    for (const [offset, expectedLevel] of [
      [-60 * minute - 1, 'UNKNOWN'],
      [-60 * minute, 'HIGH'],
      [-1, 'HIGH'],
      [0, 'CRITICAL'],
      [1, 'CRITICAL'],
    ] as const) {
      cases.push({
        label: 'NEW microsecond start / 60-minute lead',
        input: job({ scheduledAt: microStart, assignmentOffer: null }),
        now: at(offset), expectedLevel,
      });
    }
    for (const [offset, expectedLevel] of [
      [60 * minute - 1, 'WATCH'],
      [60 * minute, 'CRITICAL'],
      [60 * minute + 1, 'CRITICAL'],
    ] as const) {
      cases.push({
        label: 'ACCEPTED microsecond end / LATE_START boundary',
        input: job({ status: 'ACCEPTED', scheduledEndsAt: microEnd, assignmentOffer: null }),
        now: at(offset), expectedLevel,
      });
    }
    for (const [offset, expectedLevel] of [
      [-70 * minute - 1, 'NORMAL'],
      [-70 * minute, 'WATCH'],
      [-70 * minute + 1, 'WATCH'],
      [-60 * minute - 1, 'WATCH'],
      [-60 * minute, 'HIGH'],
      [-60 * minute + 1, 'HIGH'],
    ] as const) {
      cases.push({
        label: 'OPEN microsecond offer deadline / 10-minute lead and expiry',
        input: job({ scheduledAt: microStart }),
        now: at(offset), rawDueAt: microDue, expectedLevel,
      });
    }
    cases.push(
      {
        label: 'SQL-positive interval collapses to equal Date instants',
        input: job({ status: 'ACCEPTED', assignmentOffer: null,
          scheduledAt: '2026-11-29T15:00:00.000100Z',
          scheduledEndsAt: '2026-11-29T15:00:00.000900Z' }),
        now: start, expectedLevel: 'UNKNOWN',
      },
      {
        label: 'truncate, never round, a projected one-millisecond interval',
        input: job({ status: 'ACCEPTED', assignmentOffer: null,
          scheduledAt: '2026-11-29T15:00:00.000999Z',
          scheduledEndsAt: '2026-11-29T15:00:00.001000Z' }),
        now: start, expectedLevel: 'WATCH',
      },
      {
        label: 'evaluation instant is projected before clamping a reached boundary',
        input: job({ scheduledAt: microStart, assignmentOffer: null }),
        now: start, rawEvaluatedAt: '2026-11-29T15:00:00.000999Z',
        expectedLevel: 'CRITICAL',
      },
    );
    const fixtures = cases.map(({ input: j, now, rawDueAt, rawEvaluatedAt }, i) => ({
      i, job_type: j.type, job_status: j.status, assigned_to: j.assignedTo,
      start_at: j.scheduledAt, end_at: j.scheduledEndsAt,
      offer_id: j.assignmentOffer?.id ?? null,
      offer_assignee: j.assignmentOffer?.assigneeUserId ?? null,
      offer_state: j.assignmentOffer?.state ?? null,
      urgent_reason: j.assignmentOffer?.urgentReason ?? null,
      due_at: rawDueAt ?? j.assignmentOffer?.acceptanceDueAt.toISOString() ?? null,
      close_reason: j.assignmentOffer?.closeReason ?? null,
      request_id: j.changeRequest?.id ?? null, evaluated_at: rawEvaluatedAt ?? now.toISOString(),
    }));
    try {
      const result = await pool.query<{
        i: number; level: string; rank: number; boundary: Date | null;
        start_at: Date | null; end_at: Date | null; due_at: Date | null;
        evaluated_at: Date; boundary_ms_aligned: boolean;
      }>(
        // Check the raw SQL sort key too; comparing just its driver-decoded
        // Date would hide a remaining sub-millisecond ordering discrepancy.
        "SELECT q.*, (q.boundary IS NULL OR q.boundary = date_trunc('milliseconds', q.boundary)) AS boundary_ms_aligned FROM ("
        + 'SELECT f.i, f.start_at, f.end_at, f.due_at, f.evaluated_at, '
        + sql.level + ' AS level, ' + sql.rank + ' AS rank, '
        + sql.boundaryAt + ' AS boundary FROM jsonb_to_recordset($1::jsonb) AS f('
        + 'i int, job_type text, job_status text, assigned_to text, start_at timestamptz, end_at timestamptz, '
        + 'offer_id text, offer_assignee text, offer_state text, urgent_reason text, due_at timestamptz, '
        + 'close_reason text, request_id text, evaluated_at timestamptz)) q ORDER BY q.i',
        [JSON.stringify(fixtures)],
      );
      expect(result.rows).toHaveLength(cases.length);
      for (const row of result.rows) {
        const { input, expectedLevel, label } = cases[row.i]!;
        const projected: RecoveryRiskInput = {
          ...input,
          scheduledAt: row.start_at?.toISOString() ?? null,
          scheduledEndsAt: row.end_at?.toISOString() ?? null,
          assignmentOffer: input.assignmentOffer === null ? null : {
            ...input.assignmentOffer, acceptanceDueAt: row.due_at!,
          },
        };
        const risk = deriveRecoveryRisk(projected, row.evaluated_at);
        const context = label + ': ' + JSON.stringify(fixtures[row.i]);
        if (expectedLevel !== undefined) expect(risk.overallLevel, context).toBe(expectedLevel);
        expect(row.level, context).toBe(risk.overallLevel);
        expect(row.rank, context).toBe(RECOVERY_RISK_ORDER.indexOf(risk.overallLevel));
        expect(row.boundary?.toISOString() ?? null, context).toBe(recoveryRiskSortBoundaryAt(risk));
        expect(row.boundary_ms_aligned, context).toBe(true);
      }
    } finally { await pool.end(); }
  });
});
