import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../src/services/api';
import {
  buildSaleDeliveryAttemptBody,
  parseSaleDeliveryAttemptReceipt,
  postDeliveryAttempt,
} from '../src/jobs/delivery-attempt-api';
import type { ApproveDeliveryInput } from '../src/jobs/jobs-api';

const receipt = {
  saleId: '11111111-1111-4111-8111-111111111111',
  saleVersion: 8,
  deliveryId: '22222222-2222-4222-8222-222222222222',
  deliveryVersion: 3,
  attemptNumber: 2,
};

const delivery: ApproveDeliveryInput = {
  assignedTo: '33333333-3333-4333-8333-333333333333',
  scheduledAt: '2026-12-18T09:00:00.000Z',
  deliveryPurpose: 'SALE',
  items: [{ productId: '44444444-4444-4444-8444-444444444444', quantity: 20 }],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseSaleDeliveryAttemptReceipt', () => {
  it('accepts the exact contract receipt', () => {
    expect(parseSaleDeliveryAttemptReceipt(receipt)).toEqual(receipt);
  });

  it('rejects an unknown top-level key as a contract error', () => {
    expect(() => parseSaleDeliveryAttemptReceipt({ ...receipt, extra: true }))
      .toThrowError(ApiError);
    try {
      parseSaleDeliveryAttemptReceipt({ ...receipt, extra: true });
    } catch (error) {
      expect((error as ApiError).code).toBe('INVALID_RESPONSE');
    }
  });

  it('rejects a non-positive or non-integer version', () => {
    expect(() => parseSaleDeliveryAttemptReceipt({ ...receipt, saleVersion: 0 }))
      .toThrowError(ApiError);
    expect(() => parseSaleDeliveryAttemptReceipt({ ...receipt, deliveryVersion: 1.5 }))
      .toThrowError(ApiError);
    expect(() => parseSaleDeliveryAttemptReceipt({ ...receipt, attemptNumber: '2' }))
      .toThrowError(ApiError);
  });

  it('rejects a missing required member', () => {
    const { deliveryId: _omitted, ...missing } = receipt;
    expect(() => parseSaleDeliveryAttemptReceipt(missing)).toThrowError(ApiError);
  });
});

describe('buildSaleDeliveryAttemptBody', () => {
  it('builds the first late delivery without previous-attempt fields', () => {
    const body = buildSaleDeliveryAttemptBody({
      clientActionId: 'action-1',
      saleVersion: 7,
      target: { action: 'OPEN_FIRST' },
      reason: '   ',
      confirmationRequired: false,
      notDeliveredConfirmed: false,
      delivery,
    });
    expect(body).toEqual({
      clientActionId: 'action-1',
      expectedVersion: 7,
      delivery,
    });
    expect(body).not.toHaveProperty('previousDeliveryId');
    expect(body).not.toHaveProperty('expectedPreviousVersion');
    expect(body).not.toHaveProperty('reason');
    expect(body).not.toHaveProperty('notDeliveredConfirmed');
  });

  it('builds a replacement with the tip, its version and a trimmed reason', () => {
    const body = buildSaleDeliveryAttemptBody({
      clientActionId: 'action-2',
      saleVersion: 7,
      target: {
        action: 'OPEN_REPLACEMENT',
        previousDeliveryId: 'delivery-1',
        expectedPreviousVersion: 4,
      },
      reason: '  Müşteri yerinde bulunamadı  ',
      confirmationRequired: false,
      notDeliveredConfirmed: false,
      delivery,
    });
    expect(body).toEqual({
      clientActionId: 'action-2',
      expectedVersion: 7,
      previousDeliveryId: 'delivery-1',
      expectedPreviousVersion: 4,
      reason: 'Müşteri yerinde bulunamadı',
      delivery,
    });
    expect(body).not.toHaveProperty('notDeliveredConfirmed');
  });

  it('sends notDeliveredConfirmed only when the class requires it', () => {
    const body = buildSaleDeliveryAttemptBody({
      clientActionId: 'action-3',
      saleVersion: 7,
      target: {
        action: 'OPEN_REPLACEMENT',
        previousDeliveryId: 'delivery-1',
        expectedPreviousVersion: 4,
      },
      reason: 'Yeniden teslimat',
      confirmationRequired: true,
      notDeliveredConfirmed: true,
      delivery,
    });
    expect(body.notDeliveredConfirmed).toBe(true);
  });
});

describe('postDeliveryAttempt', () => {
  it('posts to the sale delivery-attempts endpoint and parses the receipt', async () => {
    const fetch = vi.fn(async () => Response.json(receipt, { status: 201 }));
    vi.stubGlobal('fetch', fetch);
    const body = buildSaleDeliveryAttemptBody({
      clientActionId: 'action-4',
      saleVersion: 7,
      target: { action: 'OPEN_FIRST' },
      reason: null,
      confirmationRequired: false,
      notDeliveredConfirmed: false,
      delivery,
    });

    const result = await postDeliveryAttempt(receipt.saleId, body);
    expect(result).toEqual(receipt);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [path, init] = fetch.mock.calls[0]!;
    expect(path).toBe('/api/job-cards/' + receipt.saleId + '/delivery-attempts');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(body);
  });

  it('surfaces a contract error for a malformed success body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...receipt, surprise: 1 }, { status: 201 })));
    await expect(postDeliveryAttempt(receipt.saleId, {
      clientActionId: 'action-5',
      expectedVersion: 7,
      delivery,
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
