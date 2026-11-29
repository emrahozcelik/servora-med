import { describe, expect, it } from 'vitest';

import { parseAvailableSlotsInput } from '../src/modules/job-cards/create-input.js';

describe('parseAvailableSlotsInput', () => {
  it('normalizes the bounded joint-slot request', () => {
    expect(parseAvailableSlotsInput({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: '2026-08-16T11:00:00.000Z',
      jobCardId: null,
    })).toEqual({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: '2026-08-16T11:00:00.000Z',
      jobCardId: null,
    });
  });

  it('rejects General Task and unsupported request fields', () => {
    const base = {
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: '2026-08-16T11:00:00.000Z',
    };
    expect(() => parseAvailableSlotsInput({ ...base, type: 'GENERAL_TASK' })).toThrow();
    expect(() => parseAvailableSlotsInput({ ...base, type: 'SALES_MEETING', extra: true })).toThrow();
    expect(() => parseAvailableSlotsInput({
      ...base,
      type: 'PRODUCT_DELIVERY',
      scheduledEndsAt: '2026-08-16T09:00:00.000Z',
    })).toThrow();
  });

  it('allows the server to derive the duration when the end is omitted', () => {
    expect(parseAvailableSlotsInput({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: null,
    })).toMatchObject({
      type: 'PRODUCT_DELIVERY',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: undefined,
    });
  });

  it('keeps the legacy no-precondition request free of the additive field', () => {
    const parsed = parseAvailableSlotsInput({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    });

    expect(parsed).toEqual({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: undefined,
      jobCardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    });
    expect(parsed).not.toHaveProperty('expectedJobVersion');
  });

  it('normalizes an optional positive safe-integer expectedJobVersion with a job anchor', () => {
    expect(parseAvailableSlotsInput({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      expectedJobVersion: 7,
    })).toEqual({
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: undefined,
      jobCardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      expectedJobVersion: 7,
    });
  });

  it('requires a non-null jobCardId when expectedJobVersion is present', () => {
    const base = {
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      expectedJobVersion: 7,
    };
    expect(() => parseAvailableSlotsInput(base)).toThrow();
    expect(() => parseAvailableSlotsInput({ ...base, jobCardId: null })).toThrow();
    expect(() => parseAvailableSlotsInput({
      ...base,
      jobCardId: 'not-a-uuid',
    })).toThrow();
  });

  it('rejects every non-positive-safe-integer expectedJobVersion', () => {
    const base = {
      type: 'PRODUCT_DELIVERY',
      customerId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      assignedTo: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    };
    for (const expectedJobVersion of [
      0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1, '7', null, true,
    ]) {
      expect(
        () => parseAvailableSlotsInput({ ...base, expectedJobVersion }),
        String(expectedJobVersion),
      ).toThrow();
    }
    expect(parseAvailableSlotsInput({
      ...base,
      expectedJobVersion: Number.MAX_SAFE_INTEGER,
    })).toMatchObject({ expectedJobVersion: Number.MAX_SAFE_INTEGER });
  });
});
