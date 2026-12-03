import type { JobCardStatus } from './types.js';

/**
 * SALE-003.1A §2.3 / §3: the write-once delivery evidence marker and the
 * evidence class a sale's attempt set is read as.
 *
 * Pure: no database access and no clock. Slice A writes the marker from the
 * commands that already own a successful mutation and derives legacy markers in
 * the verification job; slice C reads the same rules back, so they must live in
 * exactly one place.
 *
 * Accepted design: docs/backlog/2026-12-02-flow-c-sale-003/
 * SALE-003.1-uygulama-mimarisi.md §2.3 and §3.
 */

/** The two stored marker values; `NULL` means "not evaluated". */
export const DELIVERY_EVIDENCE_VALUES = ['DECLARED', 'UNVERIFIABLE'] as const;
export type DeliveryEvidence = (typeof DELIVERY_EVIDENCE_VALUES)[number];

/**
 * Where a stored marker came from. `ITEM_DELIVERED` / `SUBMITTED` are written
 * by the live commands; `LEGACY_*` only by the verification job.
 */
export const DELIVERY_EVIDENCE_SOURCES = [
  'ITEM_DELIVERED',
  'SUBMITTED',
  'LEGACY_DERIVED',
  'LEGACY_UNVERIFIABLE',
] as const;
export type DeliveryEvidenceSource = (typeof DELIVERY_EVIDENCE_SOURCES)[number];

/**
 * §3 evidence classes, ordered: a sale is read as its highest attempt class.
 */
export const DELIVERY_EVIDENCE_CLASSES = [
  'NONE',
  'STARTED',
  'DECLARED',
  'UNVERIFIABLE',
] as const;
export type DeliveryEvidenceClass = (typeof DELIVERY_EVIDENCE_CLASSES)[number];

/** Statuses that can only be reached after a successful submission. */
export const DELIVERY_EVIDENCE_DECLARING_STATUSES: readonly JobCardStatus[] = [
  'WAITING_APPROVAL',
  'REVISION_REQUESTED',
  'COMPLETED',
];

/** The canonical delivery-item activity events the derivation reads. */
export const DELIVERY_ITEM_EVENT_ADDED = 'DELIVERY_ITEM_ADDED' as const;
export const DELIVERY_ITEM_EVENT_UPDATED = 'DELIVERY_ITEM_UPDATED' as const;
export const DELIVERY_ITEM_EVENT_REMOVED = 'DELIVERY_ITEM_REMOVED' as const;
export const JOB_SUBMITTED_EVENT = 'JOB_SUBMITTED_FOR_APPROVAL' as const;

export type DeliveryEvidenceHistoryItem = {
  /** The delivery item row id; also the `itemId` its activities carry. */
  readonly id: string;
  readonly deliveredAt: Date | null;
};

export type DeliveryEvidenceHistoryActivity = {
  readonly eventType: string;
  readonly createdAt: Date;
  readonly oldValue: unknown;
  readonly newValue: unknown;
};

export type DeliveryEvidenceHistoryInput = {
  readonly status: JobCardStatus;
  readonly staffCompletedAt: Date | null;
  readonly items: readonly DeliveryEvidenceHistoryItem[];
  readonly activities: readonly DeliveryEvidenceHistoryActivity[];
};

export type DeliveryEvidenceDerivation =
  | { readonly evidence: 'DECLARED'; readonly occurredAt: Date | null }
  | { readonly evidence: 'UNVERIFIABLE' };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** The `itemId` an activity row names, or null when it names none. */
function activityItemId(value: unknown): string | null {
  const record = asRecord(value);
  const itemId = record?.['itemId'];
  return typeof itemId === 'string' && itemId.length > 0 ? itemId : null;
}

/** Whether a value object actually carries the `deliveredAt` key. */
function hasDeliveredAtKey(value: unknown): boolean {
  const record = asRecord(value);
  return record !== null && Object.prototype.hasOwnProperty.call(record, 'deliveredAt');
}

/** A delivered time is a parseable, non-null instant. */
function deliveredAt(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed;
}

function hasDeliveredInstant(value: unknown): boolean {
  return deliveredAt(value) !== null;
}

function isImperfectItemActivity(activity: DeliveryEvidenceHistoryActivity): boolean {
  if (activity.eventType === DELIVERY_ITEM_EVENT_ADDED) {
    return !hasDeliveredAtKey(activity.newValue);
  }
  if (activity.eventType === DELIVERY_ITEM_EVENT_UPDATED) {
    return !hasDeliveredAtKey(activity.oldValue) || !hasDeliveredAtKey(activity.newValue);
  }
  return false;
}

/**
 * §2.3 legacy derivation. `DECLARED` wins over `UNVERIFIABLE`: an inconsistent
 * history that still proves a physical delivery is evidence, never a doubt.
 *
 * `occurredAt` is the earliest *source event time* that is actually known. A
 * delivery item's own `delivered_at` is the promised/actual delivery instant,
 * not the time the fact was recorded, so it is never used here; only activity
 * timestamps and `staff_completed_at` are. Unknown stays `null`, never the
 * verification job's run time.
 */
export function deriveDeliveryEvidenceFromHistory(
  input: DeliveryEvidenceHistoryInput,
): DeliveryEvidenceDerivation | null {
  const itemIdsWithAddedActivity = new Set<string>();
  for (const activity of input.activities) {
    if (activity.eventType !== DELIVERY_ITEM_EVENT_ADDED) continue;
    const itemId = activityItemId(activity.newValue);
    if (itemId !== null) itemIdsWithAddedActivity.add(itemId);
  }

  const candidates: Date[] = [];

  // A current item with a delivered time is physical delivery evidence.
  let declared = input.items.some((item) => item.deliveredAt !== null);
  if (input.staffCompletedAt !== null) {
    declared = true;
    candidates.push(input.staffCompletedAt);
  }
  if (DELIVERY_EVIDENCE_DECLARING_STATUSES.includes(input.status)) declared = true;

  for (const activity of input.activities) {
    switch (activity.eventType) {
      case DELIVERY_ITEM_EVENT_ADDED:
        if (hasDeliveredInstant(asRecord(activity.newValue)?.['deliveredAt'])) {
          declared = true;
          candidates.push(activity.createdAt);
        }
        break;
      case DELIVERY_ITEM_EVENT_UPDATED:
        if (
          hasDeliveredInstant(asRecord(activity.newValue)?.['deliveredAt'])
          || hasDeliveredInstant(asRecord(activity.oldValue)?.['deliveredAt'])
        ) {
          declared = true;
          candidates.push(activity.createdAt);
        }
        break;
      case JOB_SUBMITTED_EVENT:
        declared = true;
        candidates.push(activity.createdAt);
        break;
      default:
        break;
    }
  }

  if (declared) {
    const occurredAt = candidates.length === 0
      ? null
      : new Date(Math.min(...candidates.map((candidate) => candidate.valueOf())));
    return { evidence: 'DECLARED', occurredAt };
  }

  // No declared evidence at all: an inconsistent history cannot be verified.
  for (const item of input.items) {
    if (!itemIdsWithAddedActivity.has(item.id)) return { evidence: 'UNVERIFIABLE' };
  }
  for (const activity of input.activities) {
    if (isImperfectItemActivity(activity)) return { evidence: 'UNVERIFIABLE' };
    if (activity.eventType !== DELIVERY_ITEM_EVENT_REMOVED) continue;
    const itemId = activityItemId(activity.oldValue);
    if (itemId === null || !itemIdsWithAddedActivity.has(itemId)) {
      return { evidence: 'UNVERIFIABLE' };
    }
  }

  return null;
}

export type DeliveryAttemptEvidenceInput = {
  readonly deliveryEvidence: DeliveryEvidence | null;
  readonly status: JobCardStatus;
  readonly startedAt: Date | null;
  readonly items: readonly { readonly deliveredAt: Date | null }[];
};

/**
 * §3 row order, exactly: the stored marker first, then the defensive
 * "submitted or delivered but never marked" contradiction, then a started
 * attempt, else no evidence.
 */
export function classifyDeliveryAttemptEvidence(
  attempt: DeliveryAttemptEvidenceInput,
): DeliveryEvidenceClass {
  if (attempt.deliveryEvidence === 'UNVERIFIABLE') return 'UNVERIFIABLE';
  if (attempt.deliveryEvidence === 'DECLARED') return 'DECLARED';
  if (
    DELIVERY_EVIDENCE_DECLARING_STATUSES.includes(attempt.status)
    || attempt.items.some((item) => item.deliveredAt !== null)
  ) {
    return 'UNVERIFIABLE';
  }
  if (attempt.startedAt !== null) return 'STARTED';
  return 'NONE';
}

/** A sale is read as its highest attempt class; no attempts means `NONE`. */
export function classifySaleDeliveryEvidence(
  attempts: readonly DeliveryAttemptEvidenceInput[],
): DeliveryEvidenceClass {
  let highest: DeliveryEvidenceClass = 'NONE';
  for (const attempt of attempts) {
    const current = classifyDeliveryAttemptEvidence(attempt);
    if (DELIVERY_EVIDENCE_CLASSES.indexOf(current) > DELIVERY_EVIDENCE_CLASSES.indexOf(highest)) {
      highest = current;
    }
  }
  return highest;
}
