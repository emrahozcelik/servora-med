import { ApiError, boolean, nullableString, number, object, request, string } from '../services/api';
import { JOB_CARD_STATUSES, type JobCardStatus } from './jobs-api';

/**
 * SALE-003.1B §5.2: the read-only delivery continuity view of one sale.
 *
 * The response is parsed strictly (unknown key → contract error), like the
 * `sale-details` parser, because every field drives a displayed fact. Slice B
 * never offers an action; the action vocabulary is declared now so the shape
 * does not change when slice C adds the command.
 */
export const DELIVERY_CONTINUITY_EVIDENCE_CLASSES = [
  'NONE', 'STARTED', 'DECLARED', 'UNVERIFIABLE',
] as const;
export const DELIVERY_CONTINUITY_ACTIONS = ['NONE', 'OPEN_FIRST', 'OPEN_REPLACEMENT'] as const;
export const DELIVERY_CONTINUITY_BLOCKED_REASONS = [
  'LIVE_ATTEMPT', 'COMPLETED', 'RECONCILIATION', 'SALE_NOT_ELIGIBLE', 'FEATURE_DISABLED',
] as const;
/**
 * P2-02: whether the stored predecessor links form one trustworthy history.
 * `INVALID` is not a reconciliation state; it says the history cannot be
 * numbered, so the response carries no current attempt and no previous list.
 */
export const DELIVERY_CHAIN_STATUSES = ['VALID', 'INVALID'] as const;

export type DeliveryChainStatus = (typeof DELIVERY_CHAIN_STATUSES)[number];
export type DeliveryContinuityEvidenceClass = (typeof DELIVERY_CONTINUITY_EVIDENCE_CLASSES)[number];
export type DeliveryContinuityAction = (typeof DELIVERY_CONTINUITY_ACTIONS)[number];
export type DeliveryContinuityBlockedReason = (typeof DELIVERY_CONTINUITY_BLOCKED_REASONS)[number];

export type DeliveryContinuityCurrentAttempt = {
  attemptNumber: number;
  id: string | null;
  version: number | null;
  status: JobCardStatus;
  scheduledAt: string | null;
};
export type DeliveryContinuityPreviousAttempt = {
  attemptNumber: number;
  id: string | null;
  status: JobCardStatus;
  scheduledAt: string | null;
  reason: string | null;
};
export type DeliveryContinuity = {
  saleId: string;
  saleVersion: number;
  /** Chain trust; `INVALID` never carries an attempt order. */
  chainStatus: DeliveryChainStatus;
  current: DeliveryContinuityCurrentAttempt | null;
  /** Chain order (oldest first); presentation reverses it. */
  previous: DeliveryContinuityPreviousAttempt[];
  evidenceClass: DeliveryContinuityEvidenceClass;
  reconciliationRequired: boolean;
  availableAction: DeliveryContinuityAction;
  blockedReason: DeliveryContinuityBlockedReason | null;
  confirmationRequired: boolean;
};

function invalid(): never {
  throw new ApiError(0, 'INVALID_RESPONSE', 'Teslimat sürekliliği yanıtı geçersiz.');
}
function exact(value: unknown, keys: readonly string[]): Record<string, unknown> {
  const row = object(value);
  if (Object.keys(row).some((key) => !keys.includes(key))) invalid();
  return row;
}
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) invalid();
  return value as T;
}
function status(value: unknown): JobCardStatus {
  return oneOf(value, JOB_CARD_STATUSES);
}
function attemptNumber(value: unknown): number {
  const n = number(value, 'attemptNumber');
  if (!Number.isSafeInteger(n) || n < 1) invalid();
  return n;
}
function positiveVersion(value: unknown): number {
  const n = number(value, 'version');
  if (!Number.isSafeInteger(n) || n < 1) invalid();
  return n;
}
function currentAttempt(value: unknown): DeliveryContinuityCurrentAttempt | null {
  if (value === null) return null;
  const row = exact(value, ['attemptNumber', 'id', 'version', 'status', 'scheduledAt']);
  return {
    attemptNumber: attemptNumber(row.attemptNumber),
    id: nullableString(row.id, 'current.id'),
    version: row.version === null ? null : positiveVersion(row.version),
    status: status(row.status),
    scheduledAt: nullableString(row.scheduledAt, 'current.scheduledAt'),
  };
}
function previousAttempt(value: unknown): DeliveryContinuityPreviousAttempt {
  const row = exact(value, ['attemptNumber', 'id', 'status', 'scheduledAt', 'reason']);
  return {
    attemptNumber: attemptNumber(row.attemptNumber),
    id: nullableString(row.id, 'previous.id'),
    status: status(row.status),
    scheduledAt: nullableString(row.scheduledAt, 'previous.scheduledAt'),
    reason: nullableString(row.reason, 'previous.reason'),
  };
}

export function parseDeliveryContinuity(value: unknown): DeliveryContinuity {
  const row = exact(value, [
    'saleId', 'saleVersion', 'chainStatus', 'current', 'previous', 'evidenceClass',
    'reconciliationRequired', 'availableAction', 'blockedReason', 'confirmationRequired',
  ]);
  if (!Array.isArray(row.previous)) invalid();
  return {
    saleId: string(row.saleId, 'saleId'),
    saleVersion: positiveVersion(row.saleVersion),
    chainStatus: oneOf(row.chainStatus, DELIVERY_CHAIN_STATUSES),
    current: currentAttempt(row.current),
    previous: row.previous.map(previousAttempt),
    evidenceClass: oneOf(row.evidenceClass, DELIVERY_CONTINUITY_EVIDENCE_CLASSES),
    reconciliationRequired: boolean(row.reconciliationRequired, 'reconciliationRequired'),
    availableAction: oneOf(row.availableAction, DELIVERY_CONTINUITY_ACTIONS),
    blockedReason: row.blockedReason === null
      ? null
      : oneOf(row.blockedReason, DELIVERY_CONTINUITY_BLOCKED_REASONS),
    confirmationRequired: boolean(row.confirmationRequired, 'confirmationRequired'),
  };
}

export async function fetchDeliveryContinuity(saleId: string): Promise<DeliveryContinuity> {
  return parseDeliveryContinuity(await request(
    '/api/job-cards/' + encodeURIComponent(saleId) + '/delivery-continuity',
  ));
}
