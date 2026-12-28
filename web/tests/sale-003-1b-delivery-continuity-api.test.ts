import { describe, expect, it } from 'vitest';

import {
  parseDeliveryContinuity,
  type DeliveryContinuity,
} from '../src/jobs/delivery-continuity-api';

const full: DeliveryContinuity = {
  saleId: 'sale-1',
  saleVersion: 7,
  chainStatus: 'VALID',
  current: {
    attemptNumber: 3,
    id: 'delivery-3',
    version: 5,
    status: 'COMPLETED',
    scheduledAt: '2026-12-12T09:00:00.000Z',
  },
  previous: [
    {
      attemptNumber: 1,
      id: 'delivery-1',
      status: 'CANCELLED',
      scheduledAt: '2026-12-08T09:00:00.000Z',
      reason: 'Araç arızası',
    },
    {
      attemptNumber: 2,
      id: null,
      status: 'CANCELLED',
      scheduledAt: '2026-12-10T09:00:00.000Z',
      reason: null,
    },
  ],
  evidenceClass: 'DECLARED',
  reconciliationRequired: false,
  availableAction: 'NONE',
  blockedReason: 'FEATURE_DISABLED',
  confirmationRequired: false,
};

const noAttempt: DeliveryContinuity = {
  saleId: 'sale-1',
  saleVersion: 3,
  chainStatus: 'VALID',
  current: null,
  previous: [],
  evidenceClass: 'NONE',
  reconciliationRequired: false,
  availableAction: 'NONE',
  blockedReason: null,
  confirmationRequired: false,
};

/** P2-02: an invalid chain never carries an attempt order. */
const invalidChain: DeliveryContinuity = {
  saleId: 'sale-1',
  saleVersion: 9,
  chainStatus: 'INVALID',
  current: null,
  previous: [],
  evidenceClass: 'UNVERIFIABLE',
  reconciliationRequired: true,
  availableAction: 'NONE',
  blockedReason: 'RECONCILIATION',
  confirmationRequired: false,
};

describe('parseDeliveryContinuity', () => {
  it('accepts the full response shape', () => {
    expect(parseDeliveryContinuity(structuredClone(full))).toEqual(full);
  });

  it('accepts the no-attempt shape with null current, empty previous and null blocker', () => {
    expect(parseDeliveryContinuity(structuredClone(noAttempt))).toEqual(noAttempt);
  });

  it('accepts an INVALID chain with no attempt order', () => {
    expect(parseDeliveryContinuity(structuredClone(invalidChain))).toEqual(invalidChain);
  });

  it('rejects an unknown chain status', () => {
    const bad = { ...structuredClone(full), chainStatus: 'BROKEN' };
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a response without chainStatus', () => {
    const { chainStatus: _omitted, ...missing } = structuredClone(full);
    expect(() => parseDeliveryContinuity(missing)).toThrowError(/geçersiz/);
  });

  it('accepts a null attempt id and a null version (non-management viewer)', () => {
    const staffView = structuredClone(full);
    staffView.current = { ...staffView.current!, id: null, version: null };
    expect(parseDeliveryContinuity(staffView).current).toEqual({
      attemptNumber: 3, id: null, version: null, status: 'COMPLETED',
      scheduledAt: '2026-12-12T09:00:00.000Z',
    });
  });

  it('rejects an unknown top-level key', () => {
    const extra = { ...structuredClone(full), unexpected: true };
    expect(() => parseDeliveryContinuity(extra)).toThrowError(/geçersiz/);
  });

  it('rejects an unknown key inside the current attempt', () => {
    const extra = structuredClone(full);
    (extra.current as unknown as Record<string, unknown>).attemptId = 'x';
    expect(() => parseDeliveryContinuity(extra)).toThrowError(/geçersiz/);
  });

  it('rejects a missing field', () => {
    const { blockedReason: _omitted, ...missing } = structuredClone(full);
    expect(() => parseDeliveryContinuity(missing)).toThrowError(/geçersiz/);
  });

  it('rejects a bad status enum', () => {
    const bad = structuredClone(full);
    (bad.current as unknown as Record<string, unknown>).status = 'PLANNED';
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a bad evidence class', () => {
    const bad = { ...structuredClone(full), evidenceClass: 'GUESSED' };
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a bad available action', () => {
    const bad = { ...structuredClone(full), availableAction: 'OPEN' };
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a bad blocked reason', () => {
    const bad = { ...structuredClone(full), blockedReason: 'WAITING' };
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a non-integer attempt number', () => {
    const bad = structuredClone(full);
    (bad.current as unknown as Record<string, unknown>).attemptNumber = 1.5;
    expect(() => parseDeliveryContinuity(bad)).toThrowError(/geçersiz/);
  });

  it('rejects a non-array previous collection', () => {
    const bad = { ...structuredClone(full), previous: null };
    expect(() => parseDeliveryContinuity(bad)).toThrowError();
  });
});
