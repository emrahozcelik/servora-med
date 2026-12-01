import { describe, expect, it } from 'vitest';

import {
  buildRecoveryEvidence,
  type RecoveryEvidenceV1,
  type RecoverySnapshot,
} from '../src/modules/job-cards/intervention-recovery-evidence.js';
import type { JobAssignmentOfferState } from '../src/modules/job-cards/types.js';

/**
 * RESCUE-005/C2 — pure write-time computation.
 *
 * Contract: `docs/backlog/2026-12-01-rescue-005c/03-c2-transaction-contract.md`
 * §3 (rules 1–3) and §3a (CTX-1, CTX-2, CTX-5). The snapshot is what the
 * repository read produces under the JobCard lock at the command's
 * `requestTime`; this suite proves the derivation, not the SQL.
 */

const REQUEST_TIME = new Date('2026-12-01T12:00:00.000Z');
const OBSERVED_AT = '2026-12-01T12:00:00.000Z';
const OFFER_ID = '11111111-1111-4111-8111-111111111111';
const REQUEST_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_REQUEST_ID = '33333333-3333-4333-8333-333333333333';
const PREVIOUS_SCHEDULED_AT = '2026-12-01T11:30:00.000Z';

const predecessorEvidence: RecoveryEvidenceV1 = {
  v: 1,
  observedAt: '2026-12-01T10:30:00.000Z',
  sources: [{
    kind: 'OFFER', role: 'INTERVENED', id: OFFER_ID, state: 'DECLINED',
  }],
};

function snapshot(overrides: Partial<RecoverySnapshot> = {}): RecoverySnapshot {
  return {
    requestTime: REQUEST_TIME,
    latestOffer: null,
    offerCase: false,
    pastStartCase: false,
    jobVersion: 7,
    previousScheduledAt: null,
    openRequestId: null,
    predecessorRecovery: null,
    ...overrides,
  };
}

function offer(
  state: JobAssignmentOfferState,
  overrides: Partial<NonNullable<RecoverySnapshot['latestOffer']>> = {},
): NonNullable<RecoverySnapshot['latestOffer']> {
  return {
    id: OFFER_ID,
    state,
    closeReason: null,
    urgentReason: null,
    acceptanceDueAt: new Date('2026-12-01T13:00:00.000Z'),
    ...overrides,
  };
}

describe('buildRecoveryEvidence — rule 1: every effective OFFER state', () => {
  it.each([
    ['DECLINED', offer('DECLINED', { closeReason: 'SCHEDULE_CONFLICT' })],
    ['RELEASED', offer('RELEASED', { closeReason: 'ON_LEAVE' })],
    ['EXPIRED', offer('EXPIRED')],
    ['WITHDRAWN_PLANNED_WINDOW_PASSED', offer('WITHDRAWN', { closeReason: 'PLANNED_WINDOW_PASSED' })],
    ['OPEN_URGENT', offer('OPEN', { urgentReason: 'SHORT_NOTICE' })],
  ] as const)('writes %s as an INTERVENED offer source', (state, latestOffer) => {
    const result = buildRecoveryEvidence(
      snapshot({ offerCase: true, latestOffer }),
      null,
    );
    expect(result).toEqual({
      v: 1,
      observedAt: OBSERVED_AT,
      sources: [{ kind: 'OFFER', role: 'INTERVENED', id: OFFER_ID, state }],
    });
  });

  it('effective expiry wins over urgency for an overdue OPEN offer', () => {
    const result = buildRecoveryEvidence(snapshot({
      offerCase: true,
      latestOffer: offer('OPEN', {
        urgentReason: 'START_PASSED',
        acceptanceDueAt: new Date('2026-12-01T11:59:59.999Z'),
      }),
    }), null);
    expect(result?.sources).toEqual([{
      kind: 'OFFER', role: 'INTERVENED', id: OFFER_ID, state: 'EXPIRED',
    }]);
  });

  it('treats the exact acceptance deadline as expired', () => {
    const result = buildRecoveryEvidence(snapshot({
      offerCase: true,
      latestOffer: offer('OPEN', { acceptanceDueAt: REQUEST_TIME }),
    }), null);
    expect(result?.sources[0]).toMatchObject({ state: 'EXPIRED' });
  });

  it('fails closed for an offer state the queue predicate cannot present', () => {
    const result = buildRecoveryEvidence(snapshot({
      offerCase: true,
      latestOffer: offer('OPEN'),
    }), null);
    expect(result).toBeNull();
  });

  it('fails closed when an offer case has no latest offer', () => {
    expect(buildRecoveryEvidence(snapshot({ offerCase: true }), null)).toBeNull();
  });
});

describe('buildRecoveryEvidence — rule 1: past-start and change requests', () => {
  it('writes an UNACCEPTED_PAST_START source from the locked pre-mutation facts', () => {
    const result = buildRecoveryEvidence(snapshot({
      pastStartCase: true,
      jobVersion: 7,
      previousScheduledAt: PREVIOUS_SCHEDULED_AT,
    }), null);
    expect(result).toEqual({
      v: 1,
      observedAt: OBSERVED_AT,
      sources: [{
        kind: 'UNACCEPTED_PAST_START',
        role: 'INTERVENED',
        jobVersion: 7,
        previousScheduledAt: PREVIOUS_SCHEDULED_AT,
      }],
    });
  });

  it('fails closed when past-start evidence has no persisted start', () => {
    expect(buildRecoveryEvidence(snapshot({ pastStartCase: true }), null)).toBeNull();
  });

  it('records a request this transaction resolves as RESOLVED', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      offerCase: true,
      latestOffer: offer('DECLINED'),
    }), { id: REQUEST_ID, resolution: 'RESCHEDULED' });
    expect(result?.sources).toEqual([
      { kind: 'OFFER', role: 'INTERVENED', id: OFFER_ID, state: 'DECLINED' },
      {
        kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: REQUEST_ID, resolution: 'RESCHEDULED',
      },
    ]);
  });

  it('records a CORRECTED resolution as RESOLVED', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      offerCase: true,
      latestOffer: offer('RELEASED'),
    }), { id: REQUEST_ID, resolution: 'CORRECTED' });
    expect(result?.sources[1]).toEqual({
      kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: REQUEST_ID, resolution: 'CORRECTED',
    });
  });

  it('keeps an unresolved request as CONTEXT', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      offerCase: true,
      latestOffer: offer('DECLINED'),
    }), null);
    expect(result?.sources[1]).toEqual({
      kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: REQUEST_ID, resolution: null,
    });
  });

  it('never marks a different request resolved', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      offerCase: true,
      latestOffer: offer('DECLINED'),
    }), { id: OTHER_REQUEST_ID, resolution: 'RESCHEDULED' });
    expect(result?.sources[1]).toEqual({
      kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: REQUEST_ID, resolution: null,
    });
  });

  it('keeps the OFFER source first and the request second', () => {
    const result = buildRecoveryEvidence(snapshot({
      offerCase: true,
      latestOffer: offer('DECLINED'),
      openRequestId: REQUEST_ID,
    }), { id: REQUEST_ID, resolution: 'RESCHEDULED' });
    expect(result?.sources.map((source) => source.kind))
      .toEqual(['OFFER', 'CHANGE_REQUEST']);
  });

  it('CTX-1: only CONTEXT and no predecessor writes nothing', () => {
    expect(buildRecoveryEvidence(snapshot({ openRequestId: REQUEST_ID }), null)).toBeNull();
  });
});

describe('buildRecoveryEvidence — rule 2: the chain', () => {
  it('CTX-2: only CONTEXT plus a valid predecessor copies observedAt and sources', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      latestOffer: offer('OPEN'),
      predecessorRecovery: predecessorEvidence,
    }), null);
    expect(result).toEqual({
      v: 1,
      continuesOfferId: OFFER_ID,
      observedAt: predecessorEvidence.observedAt,
      sources: predecessorEvidence.sources,
    });
    expect(result?.sources.some((source) => source.kind === 'CHANGE_REQUEST')).toBe(false);
  });

  it('chains a routine edit while the latest offer is still answerable', () => {
    const result = buildRecoveryEvidence(snapshot({
      latestOffer: offer('OPEN'),
      predecessorRecovery: predecessorEvidence,
    }), null);
    expect(result?.continuesOfferId).toBe(OFFER_ID);
    expect(result?.observedAt).toBe('2026-12-01T10:30:00.000Z');
  });

  it('CTX-5: a resolved request produces new causal evidence, never a chain', () => {
    const result = buildRecoveryEvidence(snapshot({
      openRequestId: REQUEST_ID,
      latestOffer: offer('OPEN'),
      predecessorRecovery: predecessorEvidence,
    }), { id: REQUEST_ID, resolution: 'RESCHEDULED' });
    expect(result).toEqual({
      v: 1,
      observedAt: OBSERVED_AT,
      sources: [{
        kind: 'CHANGE_REQUEST', role: 'RESOLVED', id: REQUEST_ID, resolution: 'RESCHEDULED',
      }],
    });
    expect(result).not.toHaveProperty('continuesOfferId');
  });

  it('fails closed when a predecessor exists without an answerable offer', () => {
    expect(buildRecoveryEvidence(
      snapshot({ predecessorRecovery: predecessorEvidence }),
      null,
    )).toBeNull();
  });
});

describe('buildRecoveryEvidence — rule 3: routine edits', () => {
  it('writes nothing when the job was not in the active queue', () => {
    expect(buildRecoveryEvidence(snapshot(), null)).toBeNull();
  });

  it('writes nothing for an accepted latest offer', () => {
    expect(buildRecoveryEvidence(snapshot({
      latestOffer: offer('ACCEPTED'),
    }), null)).toBeNull();
  });
});
