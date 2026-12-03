import { describe, expect, it } from 'vitest';

import {
  DELIVERY_EVIDENCE_CLASSES,
  DELIVERY_EVIDENCE_SOURCES,
  DELIVERY_EVIDENCE_VALUES,
  classifyDeliveryAttemptEvidence,
  classifySaleDeliveryEvidence,
  deriveDeliveryEvidenceFromHistory,
  validateDeliveryChains,
  type DeliveryChainCard,
  type DeliveryEvidenceHistoryActivity,
  type DeliveryEvidenceHistoryInput,
} from '../src/modules/job-cards/delivery-evidence.js';
import type { JobCardStatus } from '../src/modules/job-cards/types.js';

/**
 * SALE-003.1A §2.3 / §3 pure evidence rules.
 * Owning design: docs/backlog/2026-12-02-flow-c-sale-003/
 *   SALE-003.1-uygulama-mimarisi.md §2.3 (legacy derivation) and §3 (classes).
 */

const T0 = new Date('2026-11-01T08:00:00.000Z');
const T1 = new Date('2026-11-01T09:00:00.000Z');
const T2 = new Date('2026-11-01T10:00:00.000Z');

function input(overrides: Partial<DeliveryEvidenceHistoryInput> = {}): DeliveryEvidenceHistoryInput {
  return {
    status: 'IN_PROGRESS',
    staffCompletedAt: null,
    items: [],
    activities: [],
    ...overrides,
  };
}

function added(itemId: string, deliveredAt: string | null, createdAt = T1): DeliveryEvidenceHistoryActivity {
  return {
    eventType: 'DELIVERY_ITEM_ADDED',
    createdAt,
    oldValue: null,
    newValue: { itemId, deliveredAt },
  };
}

function updated(
  itemId: string,
  oldDeliveredAt: string | null,
  newDeliveredAt: string | null,
  createdAt = T2,
): DeliveryEvidenceHistoryActivity {
  return {
    eventType: 'DELIVERY_ITEM_UPDATED',
    createdAt,
    oldValue: { itemId, deliveredAt: oldDeliveredAt },
    newValue: { itemId, deliveredAt: newDeliveredAt },
  };
}

function removed(itemId: string, createdAt = T2): DeliveryEvidenceHistoryActivity {
  return {
    eventType: 'DELIVERY_ITEM_REMOVED',
    createdAt,
    oldValue: { itemId },
    newValue: null,
  };
}

describe('SALE-003.1A marker vocabulary', () => {
  it('keeps the stored values and sources stable', () => {
    expect(DELIVERY_EVIDENCE_VALUES).toEqual(['DECLARED', 'UNVERIFIABLE']);
    expect(DELIVERY_EVIDENCE_SOURCES).toEqual([
      'ITEM_DELIVERED', 'SUBMITTED', 'LEGACY_DERIVED', 'LEGACY_UNVERIFIABLE',
    ]);
    expect(DELIVERY_EVIDENCE_CLASSES).toEqual(['NONE', 'STARTED', 'DECLARED', 'UNVERIFIABLE']);
  });
});

describe('SALE-003.1A legacy derivation §2.3', () => {
  it.each([
    ['WAITING_APPROVAL', 'WAITING_APPROVAL'],
    ['REVISION_REQUESTED', 'REVISION_REQUESTED'],
    ['COMPLETED', 'COMPLETED'],
  ] as const)('declares status %s with no source event time', (_label, status) => {
    expect(deriveDeliveryEvidenceFromHistory(input({ status }))).toEqual({
      evidence: 'DECLARED', occurredAt: null,
    });
  });

  it('declares a current delivered item but keeps occurred_at null without a source event time', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: T0 }],
      activities: [added('item-1', null)],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: null });
  });

  it('declares a filled new_value.deliveredAt on DELIVERY_ITEM_ADDED and uses the activity time', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [added('item-1', '2026-11-01T08:30:00.000Z', T1)],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: T1 });
  });

  it('declares a filled new_value.deliveredAt on DELIVERY_ITEM_UPDATED', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: T0 }],
      activities: [added('item-1', null), updated('item-1', null, '2026-11-01T08:30:00.000Z', T2)],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: T2 });
  });

  it('declares a filled old_value.deliveredAt that was later cleared', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [added('item-1', null), updated('item-1', '2026-11-01T08:30:00.000Z', null, T2)],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: T2 });
  });

  it('declares a JOB_SUBMITTED_FOR_APPROVAL activity', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [{
        eventType: 'JOB_SUBMITTED_FOR_APPROVAL', createdAt: T1, oldValue: null, newValue: null,
      }],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: T1 });
  });

  it('declares staff_completed_at and uses it as the source event time', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({ staffCompletedAt: T2 })))
      .toEqual({ evidence: 'DECLARED', occurredAt: T2 });
  });

  it('uses the earliest known source event time', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      staffCompletedAt: T2,
      activities: [{
        eventType: 'JOB_SUBMITTED_FOR_APPROVAL', createdAt: T1, oldValue: null, newValue: null,
      }],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: T1 });
  });

  it('lets declared evidence win over an inconsistent history', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: T0 }],
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: T1, oldValue: null,
        newValue: { itemId: 'item-1' },
      }],
    }))).toEqual({ evidence: 'DECLARED', occurredAt: null });
  });

  it('keeps an evidence-free INVALIDATED card untouched (K8)', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      status: 'INVALIDATED',
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [added('item-1', null)],
    }))).toBeNull();
  });

  it('keeps an evidence-free CANCELLED card untouched', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      status: 'CANCELLED',
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [added('item-1', null)],
    }))).toBeNull();
  });

  it('marks an item row without its add activity UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks a removal for an item without an add activity UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [removed('item-1')],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an item activity missing the deliveredAt key UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: T1, oldValue: null,
        newValue: { itemId: 'item-1' },
      }],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an UPDATED activity missing the deliveredAt key in either value UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [
        added('item-1', null),
        {
          eventType: 'DELIVERY_ITEM_UPDATED', createdAt: T2,
          oldValue: { itemId: 'item-1' }, newValue: { itemId: 'item-1', deliveredAt: null },
        },
      ],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('accepts a removed item whose add activity exists', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [added('item-1', null), removed('item-1')],
    }))).toBeNull();
  });

  it('accepts clean planned items and never invents a delivery time', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [added('item-1', null)],
    }))).toBeNull();
  });
});

/**
 * P2-02: a history the job cannot read is never "no evidence". Every branch
 * below used to fall through to `null` and would have left the marker unfilled.
 */
describe('SALE-003.1A unverifiable history (P2-02)', () => {
  it('marks a non-string deliveredAt on DELIVERY_ITEM_ADDED UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: T1, oldValue: null,
        newValue: { itemId: 'item-1', deliveredAt: 42 },
      }],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an unparseable deliveredAt string UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: T1, oldValue: null,
        newValue: { itemId: 'item-1', deliveredAt: 'not-an-instant' },
      }],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('does not count an invalid deliveredAt as positive DECLARED evidence', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [{
        eventType: 'DELIVERY_ITEM_ADDED', createdAt: T1, oldValue: null,
        newValue: { itemId: 'item-1', deliveredAt: 'not-an-instant' },
      }],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an unparseable deliveredAt on either side of DELIVERY_ITEM_UPDATED UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [
        added('item-1', null),
        {
          eventType: 'DELIVERY_ITEM_UPDATED', createdAt: T2,
          oldValue: { itemId: 'item-1', deliveredAt: 'nope' },
          newValue: { itemId: 'item-1', deliveredAt: null },
        },
      ],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an UPDATED activity for an item that was never added UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [added('item-1', null), updated('item-2', null, null)],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an added item that has neither a current row nor a removal UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      activities: [added('item-1', null)],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an UPDATED activity whose itemIds differ UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [
        added('item-1', null),
        {
          eventType: 'DELIVERY_ITEM_UPDATED', createdAt: T2,
          oldValue: { itemId: 'item-1', deliveredAt: null },
          newValue: { itemId: 'item-2', deliveredAt: null },
        },
      ],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });

  it('marks an UPDATED activity with a missing itemId UNVERIFIABLE', () => {
    expect(deriveDeliveryEvidenceFromHistory(input({
      items: [{ id: 'item-1', deliveredAt: null }],
      activities: [
        added('item-1', null),
        {
          eventType: 'DELIVERY_ITEM_UPDATED', createdAt: T2,
          oldValue: { itemId: 'item-1', deliveredAt: null },
          newValue: { deliveredAt: null },
        },
      ],
    }))).toEqual({ evidence: 'UNVERIFIABLE' });
  });
});

describe('SALE-003.1A chain integrity (P2-03)', () => {
  const ORG = 'org-1';
  const SALE = 'sale-1';

  function card(overrides: Partial<DeliveryChainCard> & { id: string }): DeliveryChainCard {
    return {
      organizationId: ORG,
      deliverySourceSaleId: SALE,
      status: 'IN_PROGRESS',
      deliveryPredecessorId: null,
      ...overrides,
    };
  }

  it('accepts a single root and a valid replaced chain', () => {
    expect(validateDeliveryChains([card({ id: 'd1', status: 'CANCELLED' })])).toEqual([]);
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'CANCELLED' }),
      card({ id: 'd2', status: 'CANCELLED', deliveryPredecessorId: 'd1' }),
      card({ id: 'd3', deliveryPredecessorId: 'd2' }),
    ])).toEqual([]);
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'INVALIDATED' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
    ])).toEqual([]);
  });

  it('reports PREDECESSOR_NOT_FOUND for an unloaded predecessor', () => {
    expect(validateDeliveryChains([
      card({ id: 'd2', deliveryPredecessorId: 'missing' }),
    ])).toEqual([
      { code: 'PREDECESSOR_NOT_FOUND', saleId: SALE, deliveryIds: ['d2', 'missing'] },
    ]);
  });

  it('reports PREDECESSOR_OTHER_SALE for a different sale or organization', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1', deliverySourceSaleId: 'sale-2', status: 'CANCELLED' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'PREDECESSOR_OTHER_SALE', saleId: SALE, deliveryIds: ['d2', 'd1'] },
    ]);
    expect(validateDeliveryChains([
      card({ id: 'd1', organizationId: 'org-2', status: 'CANCELLED' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'PREDECESSOR_OTHER_SALE', saleId: SALE, deliveryIds: ['d2', 'd1'] },
    ]);
  });

  it('reports PREDECESSOR_NOT_TERMINAL for a live predecessor', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'WAITING_APPROVAL' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'PREDECESSOR_NOT_TERMINAL', saleId: SALE, deliveryIds: ['d2', 'd1'] },
    ]);
  });

  it('reports PREDECESSOR_NOT_REPLACEABLE for a completed predecessor', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'COMPLETED' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'PREDECESSOR_NOT_REPLACEABLE', saleId: SALE, deliveryIds: ['d2', 'd1'] },
    ]);
  });

  it('reports MULTIPLE_ROOTS for two root cards in one sale', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1' }),
      card({ id: 'd2' }),
    ])).toEqual([
      { code: 'MULTIPLE_ROOTS', saleId: SALE, deliveryIds: ['d1', 'd2'] },
    ]);
  });

  it('reports FORK for two successors of one predecessor', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'CANCELLED' }),
      card({ id: 'd2', deliveryPredecessorId: 'd1' }),
      card({ id: 'd3', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'FORK', saleId: SALE, deliveryIds: ['d1', 'd2', 'd3'] },
    ]);
  });

  it('reports CYCLE once for a looping chain', () => {
    expect(validateDeliveryChains([
      card({ id: 'd1', status: 'CANCELLED', deliveryPredecessorId: 'd2' }),
      card({ id: 'd2', status: 'CANCELLED', deliveryPredecessorId: 'd1' }),
    ])).toEqual([
      { code: 'CYCLE', saleId: SALE, deliveryIds: ['d1', 'd2'] },
    ]);
  });
});

describe('SALE-003.1A evidence classes §3', () => {
  it('reads the stored marker first', () => {
    expect(classifyDeliveryAttemptEvidence({
      deliveryEvidence: 'UNVERIFIABLE', status: 'COMPLETED', startedAt: T0,
      items: [{ deliveredAt: T1 }],
    })).toBe('UNVERIFIABLE');
    expect(classifyDeliveryAttemptEvidence({
      deliveryEvidence: 'DECLARED', status: 'IN_PROGRESS', startedAt: null, items: [],
    })).toBe('DECLARED');
  });

  it('treats a submitted or delivered but unmarked attempt as a defensive contradiction', () => {
    for (const status of ['WAITING_APPROVAL', 'REVISION_REQUESTED', 'COMPLETED'] as const) {
      expect(classifyDeliveryAttemptEvidence({
        deliveryEvidence: null, status, startedAt: T0, items: [],
      })).toBe('UNVERIFIABLE');
    }
    expect(classifyDeliveryAttemptEvidence({
      deliveryEvidence: null, status: 'IN_PROGRESS', startedAt: null,
      items: [{ deliveredAt: T1 }],
    })).toBe('UNVERIFIABLE');
  });

  it('classifies a started attempt and an empty attempt', () => {
    expect(classifyDeliveryAttemptEvidence({
      deliveryEvidence: null, status: 'IN_PROGRESS', startedAt: T0, items: [{ deliveredAt: null }],
    })).toBe('STARTED');
    expect(classifyDeliveryAttemptEvidence({
      deliveryEvidence: null, status: 'INVALIDATED', startedAt: null, items: [{ deliveredAt: null }],
    })).toBe('NONE');
  });

  it('reads a sale as its highest attempt class', () => {
    const attempt = (overrides: {
      deliveryEvidence: 'DECLARED' | 'UNVERIFIABLE' | null;
      status?: JobCardStatus;
      startedAt?: Date | null;
      items?: { deliveredAt: Date | null }[];
    }) => ({
      deliveryEvidence: overrides.deliveryEvidence,
      status: overrides.status ?? 'IN_PROGRESS' as const,
      startedAt: overrides.startedAt ?? null,
      items: overrides.items ?? [],
    });
    const saleClass = (attempts: Parameters<typeof classifySaleDeliveryEvidence>[0]) =>
      classifySaleDeliveryEvidence(attempts);

    expect(saleClass([])).toBe('NONE');
    expect(saleClass([attempt({ deliveryEvidence: null })])).toBe('NONE');
    expect(saleClass([
      attempt({ deliveryEvidence: null, startedAt: T0 }),
    ])).toBe('STARTED');
    expect(saleClass([
      attempt({ deliveryEvidence: null, startedAt: T0 }),
      attempt({ deliveryEvidence: 'DECLARED' }),
    ])).toBe('DECLARED');
    expect(saleClass([
      attempt({ deliveryEvidence: 'DECLARED' }),
      attempt({ deliveryEvidence: 'UNVERIFIABLE' }),
      attempt({ deliveryEvidence: null, startedAt: T0 }),
    ])).toBe('UNVERIFIABLE');
  });
});
