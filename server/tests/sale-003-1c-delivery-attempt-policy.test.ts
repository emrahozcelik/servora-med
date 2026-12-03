import { describe, expect, it } from 'vitest';

import {
  assessDeliveryAttemptEvidence,
  assessSaleDeliveryAttempts,
  deriveDeliveryEvidenceFromHistory,
  maxDeliveryEvidenceClass,
  type DeliveryAttemptEvidenceHistory,
  type DeliveryEvidenceClass,
} from '../src/modules/job-cards/delivery-evidence.js';
import {
  buildDeliveryContinuity,
  decideDeliveryContinuityAction,
  type DeliveryContinuityActionInput,
  type DeliveryContinuityActor,
  type DeliveryContinuityAttempt,
  type DeliveryContinuitySale,
} from '../src/modules/job-cards/delivery-continuity.js';

/**
 * SALE-003.1C policy tests (pure, no database).
 *
 * Contract sources:
 * - SERVORA_MED_API_DRAFT.md: "Delivery continuity read (SALE-003.1B)" action
 *   table and "POST /api/job-cards/:saleId/delivery-attempts (SALE-003.1C)"
 * - DECISIONS.md: "SALE-003 — Late delivery and delivery attempts for an
 *   approved sale" (decision 4: evidence classes)
 * - docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md §3
 */

const SALE_ID = '11111111-1111-4111-8111-111111111111';
const ORG_ID = '22222222-2222-4222-8222-222222222222';
const SCHEDULED_AT = new Date('2026-12-10T09:00:00.000Z');

const manager: DeliveryContinuityActor = { id: 'manager-1', role: 'MANAGER' };
const admin: DeliveryContinuityActor = { id: 'admin-1', role: 'ADMIN' };
const staff: DeliveryContinuityActor = { id: 'staff-1', role: 'STAFF' };

const sale: DeliveryContinuitySale = {
  id: SALE_ID, organizationId: ORG_ID, status: 'COMPLETED', version: 7,
  dataClass: 'BUSINESS', customerActive: true,
};

function attempt(
  id: string,
  overrides: Partial<Omit<DeliveryContinuityAttempt, 'id'>> = {},
): DeliveryContinuityAttempt {
  return {
    id,
    organizationId: ORG_ID,
    deliverySourceSaleId: SALE_ID,
    deliveryPredecessorId: null,
    status: 'CANCELLED',
    version: 1,
    assignedTo: 'staff-1',
    scheduledAt: SCHEDULED_AT,
    cancelReason: null,
    startedAt: null,
    deliveryEvidence: null,
    items: [],
    ...overrides,
  };
}

function decide(overrides: Partial<DeliveryContinuityActionInput> = {}) {
  return decideDeliveryContinuityAction({
    actorRole: 'MANAGER',
    attemptsEnabled: true,
    saleStatus: 'COMPLETED',
    saleDataClass: 'BUSINESS',
    customerActive: true,
    chainInvalid: false,
    evidenceClass: 'NONE',
    hasAttempt: false,
    hasLiveAttempt: false,
    hasCompletedAttempt: false,
    ...overrides,
  });
}

describe('SALE-003.1C continuity action table (§5.2, first matching row wins)', () => {
  it('offers OPEN_FIRST when a completed BUSINESS sale has no attempt', () => {
    expect(decide()).toEqual({
      availableAction: 'OPEN_FIRST', blockedReason: null, confirmationRequired: false,
    });
    expect(decide({ actorRole: 'ADMIN' }).availableAction).toBe('OPEN_FIRST');
  });

  it('offers OPEN_REPLACEMENT without confirmation for a class-NONE attempt', () => {
    expect(decide({ hasAttempt: true, evidenceClass: 'NONE' })).toEqual({
      availableAction: 'OPEN_REPLACEMENT', blockedReason: null, confirmationRequired: false,
    });
  });

  it('requires confirmation only for OPEN_REPLACEMENT with class STARTED', () => {
    expect(decide({ hasAttempt: true, evidenceClass: 'STARTED' })).toEqual({
      availableAction: 'OPEN_REPLACEMENT', blockedReason: null, confirmationRequired: true,
    });
  });

  it('blocks with FEATURE_DISABLED before every other row when the flag is off', () => {
    expect(decide({ attemptsEnabled: false })).toEqual({
      availableAction: 'NONE', blockedReason: 'FEATURE_DISABLED', confirmationRequired: false,
    });
    expect(decide({
      attemptsEnabled: false, saleStatus: 'NEW', hasLiveAttempt: true, chainInvalid: true,
    }).blockedReason).toBe('FEATURE_DISABLED');
  });

  it('blocks with SALE_NOT_ELIGIBLE for a non-COMPLETED, DEMO or inactive-customer sale', () => {
    for (const input of [
      { saleStatus: 'WAITING_APPROVAL' as const },
      { saleStatus: 'INVALIDATED' as const },
      { saleDataClass: 'DEMO' as const },
      { customerActive: false },
    ]) {
      expect(decide({ hasAttempt: true, ...input })).toEqual({
        availableAction: 'NONE', blockedReason: 'SALE_NOT_ELIGIBLE', confirmationRequired: false,
      });
    }
  });

  it('blocks a live attempt before a completed one and before reconciliation', () => {
    expect(decide({ hasAttempt: true, hasLiveAttempt: true }).blockedReason).toBe('LIVE_ATTEMPT');
    expect(decide({
      hasAttempt: true, hasLiveAttempt: true, hasCompletedAttempt: true, chainInvalid: true,
    }).blockedReason).toBe('LIVE_ATTEMPT');
    expect(decide({ hasAttempt: true, hasCompletedAttempt: true, chainInvalid: true }).blockedReason)
      .toBe('COMPLETED');
  });

  it('blocks with RECONCILIATION for an invalid chain or a DECLARED/UNVERIFIABLE class', () => {
    expect(decide({ hasAttempt: true, chainInvalid: true }).blockedReason).toBe('RECONCILIATION');
    expect(decide({ hasAttempt: true, evidenceClass: 'DECLARED' }).blockedReason)
      .toBe('RECONCILIATION');
    expect(decide({ hasAttempt: true, evidenceClass: 'UNVERIFIABLE' }).blockedReason)
      .toBe('RECONCILIATION');
    // A completed attempt wins over reconciliation (row order).
    expect(decide({
      hasAttempt: true, hasCompletedAttempt: true, evidenceClass: 'DECLARED',
    }).blockedReason).toBe('COMPLETED');
  });

  it('never offers an action or a management-only blocker to STAFF', () => {
    for (const input of [
      {},
      { attemptsEnabled: false },
      { saleStatus: 'NEW' as const },
      { hasAttempt: true, hasLiveAttempt: true },
      { hasAttempt: true, evidenceClass: 'STARTED' as const },
    ]) {
      expect(decide({ actorRole: 'STAFF', ...input })).toEqual({
        availableAction: 'NONE', blockedReason: null, confirmationRequired: false,
      });
    }
  });
});

describe('SALE-003.1C continuity response with the flag on', () => {
  it('keeps slice-B values when the flag is off', () => {
    const view = buildDeliveryContinuity({
      sale, attempts: [], actor: manager, attemptsEnabled: false,
    });
    expect(view).toMatchObject({
      availableAction: 'NONE', blockedReason: 'FEATURE_DISABLED', confirmationRequired: false,
    });
    expect(buildDeliveryContinuity({ sale, attempts: [], actor: staff, attemptsEnabled: false }))
      .toMatchObject({ availableAction: 'NONE', blockedReason: null });
  });

  it('offers OPEN_FIRST for an eligible sale with no attempt', () => {
    expect(buildDeliveryContinuity({ sale, attempts: [], actor: manager, attemptsEnabled: true }))
      .toMatchObject({ availableAction: 'OPEN_FIRST', blockedReason: null });
  });

  it('offers a confirmed replacement for a cancelled started attempt', () => {
    const view = buildDeliveryContinuity({
      sale,
      attempts: [attempt('a', { startedAt: new Date('2026-12-01T08:00:00.000Z') })],
      actor: manager,
      attemptsEnabled: true,
    });
    expect(view).toMatchObject({
      chainStatus: 'VALID',
      evidenceClass: 'STARTED',
      availableAction: 'OPEN_REPLACEMENT',
      blockedReason: null,
      confirmationRequired: true,
    });
  });

  it('blocks a replacement when the sale is not COMPLETED', () => {
    const view = buildDeliveryContinuity({
      sale: { ...sale, status: 'INVALIDATED' },
      attempts: [attempt('a')],
      actor: manager,
      attemptsEnabled: true,
    });
    expect(view).toMatchObject({ availableAction: 'NONE', blockedReason: 'SALE_NOT_ELIGIBLE' });
  });
});

describe('SALE-003.1C evidence combination (§3, markers and fresh history)', () => {
  function history(
    overrides: Partial<DeliveryAttemptEvidenceHistory> = {},
  ): DeliveryAttemptEvidenceHistory {
    return {
      deliveryEvidence: null,
      status: 'CANCELLED',
      startedAt: null,
      items: [],
      history: null,
      ...overrides,
    };
  }

  it('orders classes so the maximum wins', () => {
    expect(maxDeliveryEvidenceClass('NONE', 'STARTED')).toBe('STARTED');
    expect(maxDeliveryEvidenceClass('STARTED', 'NONE')).toBe('STARTED');
    expect(maxDeliveryEvidenceClass('DECLARED', 'UNVERIFIABLE')).toBe('UNVERIFIABLE');
  });

  it('reads a clean, unstarted attempt as NONE', () => {
    expect(assessDeliveryAttemptEvidence(history())).toEqual({
      evidenceClass: 'NONE', markerConflict: false,
    });
  });

  it('reads a started attempt without declaration as STARTED', () => {
    expect(assessDeliveryAttemptEvidence(history({
      startedAt: new Date('2026-12-01T08:00:00.000Z'),
    }))).toEqual({ evidenceClass: 'STARTED', markerConflict: false });
  });

  it('takes DECLARED from the history when the marker was never written (rollback window)', () => {
    expect(assessDeliveryAttemptEvidence(history({
      history: { evidence: 'DECLARED', occurredAt: SCHEDULED_AT },
    }))).toEqual({ evidenceClass: 'DECLARED', markerConflict: false });
  });

  it('treats a stored DECLARED marker without supporting history as a blocking conflict', () => {
    expect(assessDeliveryAttemptEvidence(history({ deliveryEvidence: 'DECLARED' }))).toEqual({
      evidenceClass: 'DECLARED', markerConflict: true,
    });
  });

  it('does not treat a strengthened UNVERIFIABLE marker as a conflict', () => {
    // Both classes block a new attempt; the §3 order keeps the higher class,
    // and a marker the history only strengthens is never a data-integrity
    // conflict (the verification job reports it as `strengthened`).
    expect(assessDeliveryAttemptEvidence(history({
      deliveryEvidence: 'UNVERIFIABLE',
      history: { evidence: 'DECLARED', occurredAt: SCHEDULED_AT },
    }))).toEqual({ evidenceClass: 'UNVERIFIABLE', markerConflict: false });
  });

  it('reads an unreadable history as UNVERIFIABLE even without a marker', () => {
    expect(assessDeliveryAttemptEvidence(history({
      history: { evidence: 'UNVERIFIABLE' },
    }))).toEqual({ evidenceClass: 'UNVERIFIABLE', markerConflict: false });
  });

  it('reads the sale as its highest attempt class and reports any conflict', () => {
    const attempts = [
      history(),
      history({ startedAt: new Date('2026-12-01T08:00:00.000Z') }),
      history({ history: { evidence: 'DECLARED', occurredAt: SCHEDULED_AT } }),
    ];
    expect(assessSaleDeliveryAttempts(attempts)).toEqual({
      evidenceClass: 'DECLARED', markerConflict: false,
    });
    expect(assessSaleDeliveryAttempts([...attempts, history({ deliveryEvidence: 'DECLARED' })]))
      .toEqual({ evidenceClass: 'DECLARED', markerConflict: true });
    expect(assessSaleDeliveryAttempts([])).toEqual({
      evidenceClass: 'NONE' as DeliveryEvidenceClass, markerConflict: false,
    });
  });

  it('derives DECLARED from an item added with a delivered time, never from a bare row', () => {
    const itemId = 'item-1';
    expect(deriveDeliveryEvidenceFromHistory({
      status: 'CANCELLED',
      staffCompletedAt: null,
      items: [{ id: itemId, deliveredAt: SCHEDULED_AT }],
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: SCHEDULED_AT,
        oldValue: null, newValue: { itemId, deliveredAt: SCHEDULED_AT.toISOString() },
      }],
    })).toEqual({ evidence: 'DECLARED', occurredAt: SCHEDULED_AT });

    // A current item row without its add activity is unverifiable history.
    expect(deriveDeliveryEvidenceFromHistory({
      status: 'CANCELLED',
      staffCompletedAt: null,
      items: [{ id: itemId, deliveredAt: null }],
      activities: [],
    })).toEqual({ evidence: 'UNVERIFIABLE' });
  });
});
