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

/**
 * A present `deliveredAt` that is non-null yet not a parseable instant. Such a
 * value is not positive evidence and it is not a clean plan either: the history
 * says "delivered at <something unreadable>", which cannot be verified.
 */
function hasUnparseableDeliveredAt(value: unknown): boolean {
  const record = asRecord(value);
  if (record === null || !Object.prototype.hasOwnProperty.call(record, 'deliveredAt')) return false;
  const raw = record['deliveredAt'];
  if (raw === null) return false;
  return deliveredAt(raw) === null;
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
 * With no declared evidence, a history the job cannot read is `UNVERIFIABLE`,
 * never `null` ("no evidence"): an unreadable delivery time, an update or a
 * removal without the matching add, an added line that neither exists nor was
 * removed, an update naming two different items, or a value missing the
 * `deliveredAt` key. `null` therefore means "evaluated and clean".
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
  const addedItemIds = new Set<string>();
  const removedItemIds = new Set<string>();
  for (const activity of input.activities) {
    if (activity.eventType === DELIVERY_ITEM_EVENT_ADDED) {
      const itemId = activityItemId(activity.newValue);
      if (itemId !== null) addedItemIds.add(itemId);
    } else if (activity.eventType === DELIVERY_ITEM_EVENT_REMOVED) {
      const itemId = activityItemId(activity.oldValue);
      if (itemId !== null) removedItemIds.add(itemId);
    }
  }
  const currentItemIds = new Set(input.items.map((item) => item.id));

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

  // No declared evidence at all. From here every gap is a history the job
  // cannot verify, and an unverifiable history is never "no evidence" (P2-02).

  // A `deliveredAt` that is present, non-null and unreadable. It is not
  // positive evidence, but it is not a clean plan either.
  for (const activity of input.activities) {
    if (activity.eventType === DELIVERY_ITEM_EVENT_ADDED
      && hasUnparseableDeliveredAt(activity.newValue)) {
      return { evidence: 'UNVERIFIABLE' };
    }
    if (activity.eventType === DELIVERY_ITEM_EVENT_UPDATED
      && (hasUnparseableDeliveredAt(activity.oldValue)
        || hasUnparseableDeliveredAt(activity.newValue))) {
      return { evidence: 'UNVERIFIABLE' };
    }
  }

  // An update must name one and the same item on both sides, and that item
  // must have been added. Otherwise the update cannot be tied to a line.
  for (const activity of input.activities) {
    if (activity.eventType !== DELIVERY_ITEM_EVENT_UPDATED) continue;
    const oldItemId = activityItemId(activity.oldValue);
    const newItemId = activityItemId(activity.newValue);
    if (oldItemId === null || newItemId === null || oldItemId !== newItemId) {
      return { evidence: 'UNVERIFIABLE' };
    }
    if (!addedItemIds.has(newItemId)) return { evidence: 'UNVERIFIABLE' };
  }

  // A current item row without its add activity.
  for (const item of input.items) {
    if (!addedItemIds.has(item.id)) return { evidence: 'UNVERIFIABLE' };
  }

  // An added item that neither exists now nor was ever removed.
  for (const itemId of addedItemIds) {
    if (!currentItemIds.has(itemId) && !removedItemIds.has(itemId)) {
      return { evidence: 'UNVERIFIABLE' };
    }
  }

  // A removal for an item that was never added.
  for (const activity of input.activities) {
    if (activity.eventType !== DELIVERY_ITEM_EVENT_REMOVED) continue;
    const itemId = activityItemId(activity.oldValue);
    if (itemId === null || !addedItemIds.has(itemId)) {
      return { evidence: 'UNVERIFIABLE' };
    }
  }

  // An item activity that does not carry the deliveredAt key at all.
  for (const activity of input.activities) {
    if (isImperfectItemActivity(activity)) return { evidence: 'UNVERIFIABLE' };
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

/** The higher of two classes in the §3 order. */
export function maxDeliveryEvidenceClass(
  left: DeliveryEvidenceClass,
  right: DeliveryEvidenceClass,
): DeliveryEvidenceClass {
  return DELIVERY_EVIDENCE_CLASSES.indexOf(right) > DELIVERY_EVIDENCE_CLASSES.indexOf(left)
    ? right
    : left;
}

export type DeliveryAttemptEvidenceAssessment = {
  /** `max(marker class, history class)`. */
  readonly evidenceClass: DeliveryEvidenceClass;
  /**
   * A stored `DECLARED` marker the card's own history does not support. It is
   * the verification job's conflict rule (SALE-003.1A §2.3): a declared marker
   * without supporting history is a blocking data-integrity fact, never a
   * downgrade to "no evidence".
   */
  readonly markerConflict: boolean;
};

export type DeliveryAttemptEvidenceHistory = DeliveryAttemptEvidenceInput & {
  /** `null` means "evaluated and clean", never "not evaluated". */
  readonly history: DeliveryEvidenceDerivation | null;
};

/**
 * SALE-003.1C §3: the command reads the class from the write-once marker AND
 * from a fresh re-read of the attempt's own history, and takes the higher.
 * A rollback window that wrote no marker therefore cannot turn a physical
 * delivery declaration into permission for a new attempt.
 */
export function assessDeliveryAttemptEvidence(
  attempt: DeliveryAttemptEvidenceHistory,
): DeliveryAttemptEvidenceAssessment {
  const markerClass = classifyDeliveryAttemptEvidence(attempt);
  const historyClass: DeliveryEvidenceClass = attempt.history === null
    ? 'NONE'
    : attempt.history.evidence;
  return {
    evidenceClass: maxDeliveryEvidenceClass(markerClass, historyClass),
    markerConflict: attempt.deliveryEvidence === 'DECLARED'
      && attempt.history?.evidence !== 'DECLARED',
  };
}

/** One sale's attempt set: the highest class plus any marker/history conflict. */
export function assessSaleDeliveryAttempts(
  attempts: readonly DeliveryAttemptEvidenceHistory[],
): DeliveryAttemptEvidenceAssessment {
  let evidenceClass: DeliveryEvidenceClass = 'NONE';
  let markerConflict = false;
  for (const attempt of attempts) {
    const assessment = assessDeliveryAttemptEvidence(attempt);
    evidenceClass = maxDeliveryEvidenceClass(evidenceClass, assessment.evidenceClass);
    markerConflict = markerConflict || assessment.markerConflict;
  }
  return { evidenceClass, markerConflict };
}

/**
 * SALE-003.1 chain rules (§4.2, §7). A predecessor may only be replaced while
 * it is cancelled or invalidated: a completed attempt already delivered, and a
 * live attempt is still owned by its staff.
 */
export const DELIVERY_CHAIN_ERROR_CODES = [
  'PREDECESSOR_NOT_FOUND',
  'PREDECESSOR_OTHER_SALE',
  'PREDECESSOR_NOT_TERMINAL',
  'PREDECESSOR_NOT_REPLACEABLE',
  'MULTIPLE_ROOTS',
  'FORK',
  'CYCLE',
] as const;
export type DeliveryChainErrorCode = (typeof DELIVERY_CHAIN_ERROR_CODES)[number];

/** The predecessor statuses a new attempt may replace. */
export const REPLACEABLE_PREDECESSOR_STATUSES: readonly JobCardStatus[] = [
  'CANCELLED',
  'INVALIDATED',
];

export type DeliveryChainCard = {
  readonly id: string;
  readonly organizationId: string;
  readonly deliverySourceSaleId: string;
  readonly status: JobCardStatus;
  readonly deliveryPredecessorId: string | null;
};

export type DeliveryChainError = {
  readonly code: DeliveryChainErrorCode;
  /** The sale the offending card belongs to. */
  readonly saleId: string;
  /** The delivery cards the error is about, in traversal order. */
  readonly deliveryIds: readonly string[];
};

function saleKey(organizationId: string, saleId: string): string {
  return `${organizationId}:${saleId}`;
}

/**
 * Pure §4.2 chain integrity check over the linked deliveries of every sale.
 * Slice A has no producer for `delivery_predecessor_id`, so this is reused by
 * slice C where attempts actually chain.
 *
 * Ordering is deterministic: per-card errors in input order, then the grouped
 * root/fork errors, then each distinct cycle once.
 */
export function validateDeliveryChains(
  cards: readonly DeliveryChainCard[],
): DeliveryChainError[] {
  const errors: DeliveryChainError[] = [];
  const byId = new Map(cards.map((card) => [card.id, card]));

  for (const card of cards) {
    const predecessorId = card.deliveryPredecessorId;
    if (predecessorId === null) continue;
    const predecessor = byId.get(predecessorId);
    if (predecessor === undefined) {
      errors.push({
        code: 'PREDECESSOR_NOT_FOUND',
        saleId: card.deliverySourceSaleId,
        deliveryIds: [card.id, predecessorId],
      });
      continue;
    }
    if (
      predecessor.organizationId !== card.organizationId
      || predecessor.deliverySourceSaleId !== card.deliverySourceSaleId
    ) {
      errors.push({
        code: 'PREDECESSOR_OTHER_SALE',
        saleId: card.deliverySourceSaleId,
        deliveryIds: [card.id, predecessor.id],
      });
      continue;
    }
    if (predecessor.status === 'COMPLETED') {
      errors.push({
        code: 'PREDECESSOR_NOT_REPLACEABLE',
        saleId: card.deliverySourceSaleId,
        deliveryIds: [card.id, predecessor.id],
      });
      continue;
    }
    if (!REPLACEABLE_PREDECESSOR_STATUSES.includes(predecessor.status)) {
      errors.push({
        code: 'PREDECESSOR_NOT_TERMINAL',
        saleId: card.deliverySourceSaleId,
        deliveryIds: [card.id, predecessor.id],
      });
    }
  }

  // Exactly one root per sale.
  const rootsBySale = new Map<string, { saleId: string; ids: string[] }>();
  for (const card of cards) {
    if (card.deliveryPredecessorId !== null) continue;
    const key = saleKey(card.organizationId, card.deliverySourceSaleId);
    const entry = rootsBySale.get(key) ?? { saleId: card.deliverySourceSaleId, ids: [] };
    entry.ids.push(card.id);
    rootsBySale.set(key, entry);
  }
  for (const entry of rootsBySale.values()) {
    if (entry.ids.length > 1) {
      errors.push({ code: 'MULTIPLE_ROOTS', saleId: entry.saleId, deliveryIds: entry.ids });
    }
  }

  // No fork: one predecessor, one successor.
  const childrenByPredecessor = new Map<string, DeliveryChainCard[]>();
  for (const card of cards) {
    const predecessorId = card.deliveryPredecessorId;
    if (predecessorId === null) continue;
    const children = childrenByPredecessor.get(predecessorId) ?? [];
    children.push(card);
    childrenByPredecessor.set(predecessorId, children);
  }
  for (const [predecessorId, children] of childrenByPredecessor) {
    if (children.length > 1) {
      errors.push({
        code: 'FORK',
        saleId: children[0]!.deliverySourceSaleId,
        deliveryIds: [predecessorId, ...children.map((child) => child.id)],
      });
    }
  }

  // Cycles: follow predecessors until a card repeats or the chain ends.
  const reportedCycles = new Set<string>();
  for (const card of cards) {
    const path: string[] = [];
    const seenAt = new Map<string, number>();
    let cursor: DeliveryChainCard | undefined = card;
    while (cursor !== undefined) {
      const seenIndex = seenAt.get(cursor.id);
      if (seenIndex !== undefined) {
        const cycle = path.slice(seenIndex);
        const key = [...cycle].sort().join(',');
        if (!reportedCycles.has(key)) {
          reportedCycles.add(key);
          errors.push({ code: 'CYCLE', saleId: cursor.deliverySourceSaleId, deliveryIds: cycle });
        }
        break;
      }
      seenAt.set(cursor.id, path.length);
      path.push(cursor.id);
      const nextId: string | null = cursor.deliveryPredecessorId;
      cursor = nextId === null ? undefined : byId.get(nextId);
    }
  }

  return errors;
}
