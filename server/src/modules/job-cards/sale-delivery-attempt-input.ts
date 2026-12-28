import { AppError } from '../../errors/index.js';
import {
  parseSaleApprovalDelivery,
  type SaleApprovalDeliveryInput,
} from './sale-approval-delivery-input.js';
import {
  boundedTrimmedString,
  requireActionId,
  uuidString,
  validation,
} from './validation.js';

/**
 * SALE-003.1C §4.1: the body of
 * `POST /api/job-cards/:saleId/delivery-attempts`.
 *
 * The `delivery` object is parsed by the SAME parser the sale approval uses
 * (SALE-002 §5), so every field, its bound and its `delivery.`-scoped error
 * path stay in one place. This file only fixes the top-level allowlist and the
 * attempt-specific field rules.
 */

export const SALE_DELIVERY_ATTEMPT_FIELDS = [
  'clientActionId',
  'expectedVersion',
  'previousDeliveryId',
  'expectedPreviousVersion',
  'reason',
  'notDeliveredConfirmed',
  'delivery',
] as const;

/** The lifecycle note bound, shared with the other note-bearing commands. */
export const SALE_DELIVERY_ATTEMPT_REASON_MAX = 2_000;

export type SaleDeliveryAttemptInput = {
  clientActionId: string;
  /** The sale version. */
  expectedVersion: number;
  /** Required with `expectedPreviousVersion`; both are forbidden with no attempts. */
  previousDeliveryId?: string;
  expectedPreviousVersion?: number;
  /** Mandatory (non-blank) for a replacement, optional for a first late delivery. */
  reason: string | null;
  /** Only `true` is accepted, and only when the attempts' class is `STARTED`. */
  notDeliveredConfirmed: boolean;
  delivery: SaleApprovalDeliveryInput;
};

function attemptVersion(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)
    || value < 1 || value > 2_147_483_647) {
    throw validation(field);
  }
  return value;
}

function notDeliveredConfirmed(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'boolean') throw validation('notDeliveredConfirmed');
  return value;
}

/**
 * `reason` follows the lifecycle note bound: a replacement requires a
 * non-blank value, a first late delivery may omit it. An explicitly sent blank
 * is rejected in both shapes rather than silently becoming "no reason".
 */
function attemptReason(value: unknown, required: boolean): string | null {
  if (value === undefined) {
    if (required) throw validation('reason');
    return null;
  }
  if (typeof value !== 'string') throw validation('reason');
  if (value.trim().length === 0) {
    if (required) throw validation('reason');
    return null;
  }
  return boundedTrimmedString(value, 'reason', 1, SALE_DELIVERY_ATTEMPT_REASON_MAX);
}

export function parseSaleDeliveryAttemptInput(value: unknown): SaleDeliveryAttemptInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(
    (key) => !(SALE_DELIVERY_ATTEMPT_FIELDS as readonly string[]).includes(key),
  )) {
    throw validation('body');
  }

  const clientActionId = requireActionId(record.clientActionId);
  const expectedVersion = attemptVersion(record.expectedVersion, 'expectedVersion');

  // §4.1: both previous-attempt members travel together or not at all.
  const hasPreviousId = record.previousDeliveryId !== undefined
    && record.previousDeliveryId !== null;
  const hasPreviousVersion = record.expectedPreviousVersion !== undefined
    && record.expectedPreviousVersion !== null;
  if (hasPreviousId !== hasPreviousVersion) {
    throw validation(hasPreviousId ? 'expectedPreviousVersion' : 'previousDeliveryId');
  }
  const previousDeliveryId = hasPreviousId
    ? uuidString(record.previousDeliveryId, 'previousDeliveryId').toLowerCase()
    : undefined;
  const expectedPreviousVersion = hasPreviousVersion
    ? attemptVersion(record.expectedPreviousVersion, 'expectedPreviousVersion')
    : undefined;

  return {
    clientActionId,
    expectedVersion,
    ...(previousDeliveryId === undefined ? {} : { previousDeliveryId }),
    ...(expectedPreviousVersion === undefined ? {} : { expectedPreviousVersion }),
    // A replacement (previous attempt named) always carries a reason.
    reason: attemptReason(record.reason, previousDeliveryId !== undefined),
    notDeliveredConfirmed: notDeliveredConfirmed(record.notDeliveredConfirmed),
    delivery: parseSaleApprovalDelivery(record.delivery),
  };
}

/** `400 VALIDATION_ERROR` on `notDeliveredConfirmed` (the retry rule does not require it). */
export function notDeliveredConfirmationNotAllowed(): AppError {
  return validation('notDeliveredConfirmed');
}
