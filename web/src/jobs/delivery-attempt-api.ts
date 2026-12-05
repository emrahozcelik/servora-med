import { ApiError, json, number, object, request, string } from '../services/api';
import type { ApproveDeliveryInput } from './jobs-api';

/**
 * SALE-003.1C §4.1: the manager's delivery-attempt command.
 *
 * `POST /api/job-cards/:saleId/delivery-attempts` opens the first late
 * delivery of an approved sale or a replacement attempt after a cancelled or
 * invalidated one. The server owns every rule (eligibility, evidence class,
 * chain tip, idempotency); this module only builds the contract body and parses
 * the receipt strictly.
 */
export type SaleDeliveryAttemptAction = 'OPEN_FIRST' | 'OPEN_REPLACEMENT';

export type SaleDeliveryAttemptTarget =
  | { action: 'OPEN_FIRST' }
  | {
      action: 'OPEN_REPLACEMENT';
      previousDeliveryId: string;
      expectedPreviousVersion: number;
    };

export type SaleDeliveryAttemptRequest = {
  clientActionId: string;
  /** The sale version the continuity view was read at. */
  expectedVersion: number;
  /** Both members travel together, only for a replacement. */
  previousDeliveryId?: string;
  expectedPreviousVersion?: number;
  /** Required (non-blank) for a replacement; optional for the first late delivery. */
  reason?: string;
  /** Sent only when the attempts' evidence class is STARTED. */
  notDeliveredConfirmed?: boolean;
  delivery: ApproveDeliveryInput;
};

export type SaleDeliveryAttemptReceipt = {
  saleId: string;
  saleVersion: number;
  deliveryId: string;
  deliveryVersion: number;
  attemptNumber: number;
};

function invalid(): never {
  throw new ApiError(0, 'INVALID_RESPONSE', 'Teslim denemesi yanıtı geçersiz.');
}

function positiveInteger(value: unknown, field: string): number {
  const parsed = number(value, field);
  if (!Number.isSafeInteger(parsed) || parsed < 1) invalid();
  return parsed;
}

export function parseSaleDeliveryAttemptReceipt(value: unknown): SaleDeliveryAttemptReceipt {
  const row = object(value);
  const allowed = ['saleId', 'saleVersion', 'deliveryId', 'deliveryVersion', 'attemptNumber'];
  if (Object.keys(row).some((key) => !allowed.includes(key))) invalid();
  return {
    saleId: string(row.saleId, 'saleId'),
    saleVersion: positiveInteger(row.saleVersion, 'saleVersion'),
    deliveryId: string(row.deliveryId, 'deliveryId'),
    deliveryVersion: positiveInteger(row.deliveryVersion, 'deliveryVersion'),
    attemptNumber: positiveInteger(row.attemptNumber, 'attemptNumber'),
  };
}

/**
 * The request body the contract names. A replacement always carries the
 * previous attempt and its version; a first late delivery omits both. The
 * reason is trimmed and omitted when blank (the server rejects a blank
 * replacement reason on its own). The confirmation travels only when the
 * server's continuity answer required it.
 */
export function buildSaleDeliveryAttemptBody(input: {
  clientActionId: string;
  saleVersion: number;
  target: SaleDeliveryAttemptTarget;
  reason: string | null;
  confirmationRequired: boolean;
  notDeliveredConfirmed: boolean;
  delivery: ApproveDeliveryInput;
}): SaleDeliveryAttemptRequest {
  const reason = input.reason?.trim() ?? '';
  const body: SaleDeliveryAttemptRequest = {
    clientActionId: input.clientActionId,
    expectedVersion: input.saleVersion,
    delivery: input.delivery,
  };
  if (input.target.action === 'OPEN_REPLACEMENT') {
    body.previousDeliveryId = input.target.previousDeliveryId;
    body.expectedPreviousVersion = input.target.expectedPreviousVersion;
  }
  if (reason.length > 0) body.reason = reason;
  if (input.confirmationRequired) body.notDeliveredConfirmed = input.notDeliveredConfirmed;
  return body;
}

export async function postDeliveryAttempt(
  saleId: string,
  body: SaleDeliveryAttemptRequest,
): Promise<SaleDeliveryAttemptReceipt> {
  return parseSaleDeliveryAttemptReceipt(await request(
    '/api/job-cards/' + encodeURIComponent(saleId) + '/delivery-attempts',
    json('POST', body),
  ));
}
