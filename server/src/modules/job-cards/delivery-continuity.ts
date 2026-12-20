import type { UserRole } from '../auth/types.js';
import type { JobCardStatus } from './types.js';
import {
  classifySaleDeliveryEvidence,
  validateDeliveryChains,
  type DeliveryChainCard,
  type DeliveryChainError,
  type DeliveryEvidence,
  type DeliveryEvidenceClass,
} from './delivery-evidence.js';

/**
 * SALE-003.1B read side (§5.1 and §5.2 of the accepted design
 * docs/backlog/2026-12-02-flow-c-sale-003/SALE-003.1-uygulama-mimarisi.md).
 *
 * Pure: no database access and no clock. Slice B ships while 071 still allows
 * one linked delivery per sale, so the multi-attempt rules are exercised only
 * by synthetic arrays here; the PostgreSQL tests cover the single-attempt and
 * no-attempt paths of the same functions.
 */

/**
 * Technical read bound for one sale's attempt chain (§3 P3-01). It is NOT a
 * product rule: exceeding it is a `DELIVERY_CHAIN_LIMIT` technical error, not
 * an evidence class and not a reconciliation state.
 */
export const DELIVERY_CHAIN_READ_LIMIT = 20;

/** Statuses that are neither live nor completed: the attempt is finished. */
export const FINISHED_DELIVERY_ATTEMPT_STATUSES: readonly JobCardStatus[] = [
  'COMPLETED',
  'CANCELLED',
  'INVALIDATED',
];

/** A live attempt still owns its slot and blocks a new one. */
export function isLiveDeliveryAttempt(status: JobCardStatus): boolean {
  return !FINISHED_DELIVERY_ATTEMPT_STATUSES.includes(status);
}

// A V3 report affects retry permission, not the physical evidence class.
export type DeliveryRetryRisk = 'PARTIAL' | 'UNKNOWN' | null;
export function deliveryRetryRule(
  evidence: DeliveryEvidenceClass,
  attempts: readonly { readonly retryRisk?: DeliveryRetryRisk }[],
) {
  if (evidence === 'DECLARED' || evidence === 'UNVERIFIABLE'
    || attempts.some(a => a.retryRisk === 'PARTIAL')) return 'BLOCK';
  if (evidence === 'STARTED' || attempts.some(a => a.retryRisk === 'UNKNOWN')) return 'CONFIRM';
  return 'NORMAL';
}

/** The delivery attempt as the continuity reader sees it. */
export type DeliveryContinuityAttempt = DeliveryChainCard & {
  readonly retryRisk?: DeliveryRetryRisk;
  readonly version: number;
  readonly assignedTo: string;
  readonly scheduledAt: Date | null;
  readonly cancelReason: string | null;
  readonly startedAt: Date | null;
  readonly deliveryEvidence: DeliveryEvidence | null;
  readonly items: readonly { readonly deliveredAt: Date | null }[];
};

export type DeliveryContinuitySale = {
  readonly id: string;
  readonly organizationId: string;
  readonly status: JobCardStatus;
  readonly version: number;
  /**
   * SALE-003.1C §5.2: the customer's active state, read by the same
   * statement. Optional so a slice-B-shaped snapshot (a pure test fixture)
   * keeps compiling; an absent value is not "inactive".
   */
  readonly customerActive?: boolean | null;
};

export type DeliveryContinuityActor = {
  readonly id: string;
  readonly role: UserRole;
};

/** One statement's worth of continuity data, or `null` when unreadable. */
export type SaleDeliveryContinuitySnapshot = {
  readonly sale: DeliveryContinuitySale;
  /** Created order; the chain order is derived, never trusted from the query. */
  readonly attempts: readonly DeliveryContinuityAttempt[];
};

/**
 * `availableAction` vocabulary (§5.2). Slice B always produces `NONE`; the
 * open-first / open-replacement values belong to slice C and are declared here
 * so the response shape does not change between slices.
 */
export const DELIVERY_CONTINUITY_ACTIONS = ['OPEN_FIRST', 'OPEN_REPLACEMENT', 'NONE'] as const;
export type DeliveryContinuityAction = (typeof DELIVERY_CONTINUITY_ACTIONS)[number];

/** `blockedReason` vocabulary (§5.2). Slice B produces only the two last. */
export const DELIVERY_CONTINUITY_BLOCKED_REASONS = [
  'LIVE_ATTEMPT',
  'COMPLETED',
  'RECONCILIATION',
  'SALE_NOT_ELIGIBLE',
  'FEATURE_DISABLED',
] as const;
export type DeliveryContinuityBlockedReason = (typeof DELIVERY_CONTINUITY_BLOCKED_REASONS)[number];

export type DeliveryContinuityCurrentAttempt = {
  readonly attemptNumber: number;
  readonly id: string | null;
  readonly version: number | null;
  readonly status: JobCardStatus;
  readonly scheduledAt: string | null;
};

export type DeliveryContinuityPreviousAttempt = {
  readonly attemptNumber: number;
  readonly id: string | null;
  readonly status: JobCardStatus;
  readonly scheduledAt: string | null;
  readonly reason: string | null;
};

/**
 * P2-02: whether the stored predecessor links form one trustworthy history.
 * `INVALID` is not a reconciliation state by itself; it is the statement that
 * the history cannot be numbered or read, so no attempt order is exposed.
 */
export const DELIVERY_CHAIN_STATUSES = ['VALID', 'INVALID'] as const;
export type DeliveryChainStatus = (typeof DELIVERY_CHAIN_STATUSES)[number];

export type DeliveryContinuityResponse = {
  readonly saleId: string;
  readonly saleVersion: number;
  readonly chainStatus: DeliveryChainStatus;
  readonly current: DeliveryContinuityCurrentAttempt | null;
  readonly previous: readonly DeliveryContinuityPreviousAttempt[];
  readonly evidenceClass: DeliveryEvidenceClass;
  readonly reconciliationRequired: boolean;
  readonly availableAction: DeliveryContinuityAction;
  readonly blockedReason: DeliveryContinuityBlockedReason | null;
  readonly confirmationRequired: boolean;
};

export type DeliveryContinuityOrder<T extends DeliveryChainCard = DeliveryContinuityAttempt> = {
  /** Chain order (root first). Input order when the chain is invalid. */
  readonly ordered: readonly T[];
  readonly chainErrors: readonly DeliveryChainError[];
  /** True when `chainErrors` is non-empty and `ordered` is only input order. */
  readonly invalid: boolean;
};

/**
 * §5.1: the current attempt is chosen by chain order, never by `rows[0]`.
 *
 * A clean chain has at most one live attempt and at most one completed attempt,
 * and both can only be the tip, so scanning from the end is deterministic.
 */
export function orderDeliveryChain<T extends DeliveryChainCard>(
  attempts: readonly T[],
): DeliveryContinuityOrder<T> {
  const chainErrors = validateDeliveryChains(attempts);
  if (chainErrors.length > 0) {
    return { ordered: [...attempts], chainErrors, invalid: true };
  }
  const successorByPredecessor = new Map<string, T>();
  let root: T | null = null;
  for (const attempt of attempts) {
    const predecessorId = attempt.deliveryPredecessorId;
    if (predecessorId === null) root = attempt;
    else successorByPredecessor.set(predecessorId, attempt);
  }
  const ordered: T[] = [];
  let cursor = root;
  while (cursor !== null) {
    ordered.push(cursor);
    cursor = successorByPredecessor.get(cursor.id) ?? null;
  }
  return { ordered, chainErrors, invalid: false };
}

/**
 * §5.1 selection: a live attempt if any, else the completed one, else the last
 * link of the chain, else `null`. A live attempt is one that is not
 * `COMPLETED` / `CANCELLED` / `INVALIDATED`.
 */
export function selectCurrentAttempt<T extends { readonly status: JobCardStatus }>(
  ordered: readonly T[],
): T | null {
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const attempt = ordered[index]!;
    if (!FINISHED_DELIVERY_ATTEMPT_STATUSES.includes(attempt.status)) return attempt;
  }
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    const attempt = ordered[index]!;
    if (attempt.status === 'COMPLETED') return attempt;
  }
  return ordered.length === 0 ? null : ordered[ordered.length - 1]!;
}

/**
 * P2-02: the legacy job-detail `linkedDelivery` selection, defined for both
 * chain shapes so an invalid chain cannot hide the delivery panel.
 *
 * - A valid chain keeps today's rule: the current attempt by chain order.
 * - An invalid chain is never ordered or numbered. The same priority is applied
 *   to creation order instead (newest live attempt, else newest `COMPLETED`,
 *   else newest attempt), which is the order the reader supplies.
 *
 * The caller exposes only `{ id, status, assignedTo }`, so this selection makes
 * no claim about attempt numbers or chain position; the panel stays usable
 * without inventing a history.
 */
export function selectLegacyLinkedDelivery<T extends DeliveryChainCard>(
  attemptsInCreationOrder: readonly T[],
): T | null {
  const order = orderDeliveryChain(attemptsInCreationOrder);
  return selectCurrentAttempt(order.invalid ? attemptsInCreationOrder : order.ordered);
}

export type BuildDeliveryContinuityInput = {
  readonly sale: DeliveryContinuitySale;
  readonly attempts: readonly DeliveryContinuityAttempt[];
  readonly actor: DeliveryContinuityActor;
  /** Slice C reads `SALE_DELIVERY_ATTEMPTS_ENABLED`; slice B passed `false`. */
  readonly attemptsEnabled: boolean;
};

/** §5.2 action table input: everything the first matching row needs. */
export type DeliveryContinuityActionInput = {
  readonly attempts?: readonly DeliveryContinuityAttempt[];
  readonly actorRole: UserRole;
  readonly attemptsEnabled: boolean;
  readonly saleStatus: JobCardStatus;
  readonly customerActive?: boolean | null;
  readonly chainInvalid: boolean;
  readonly evidenceClass: DeliveryEvidenceClass;
  readonly hasAttempt: boolean;
  readonly hasLiveAttempt: boolean;
  readonly hasCompletedAttempt: boolean;
};

export type DeliveryContinuityActionDecision = {
  readonly availableAction: DeliveryContinuityAction;
  readonly blockedReason: DeliveryContinuityBlockedReason | null;
  readonly confirmationRequired: boolean;
};

/**
 * SALE-003.1C §5.2: the server computes the next action; the client never
 * does. STAFF always receive `NONE` and no management-only blocker. For
 * management the FIRST matching row of the accepted table wins.
 */
export function decideDeliveryContinuityAction(
  input: DeliveryContinuityActionInput,
): DeliveryContinuityActionDecision {
  if (input.actorRole === 'STAFF') {
    return { availableAction: 'NONE', blockedReason: null, confirmationRequired: false };
  }
  if (!input.attemptsEnabled) {
    return { availableAction: 'NONE', blockedReason: 'FEATURE_DISABLED', confirmationRequired: false };
  }
  if (
    input.saleStatus !== 'COMPLETED'
    || input.customerActive === false
  ) {
    return { availableAction: 'NONE', blockedReason: 'SALE_NOT_ELIGIBLE', confirmationRequired: false };
  }
  if (input.hasLiveAttempt) {
    return { availableAction: 'NONE', blockedReason: 'LIVE_ATTEMPT', confirmationRequired: false };
  }
  if (input.hasCompletedAttempt) {
    return { availableAction: 'NONE', blockedReason: 'COMPLETED', confirmationRequired: false };
  }
  const rule = deliveryRetryRule(input.evidenceClass, input.attempts ?? []);
  if (input.chainInvalid || rule === 'BLOCK') {
    return { availableAction: 'NONE', blockedReason: 'RECONCILIATION', confirmationRequired: false };
  }
  if (!input.hasAttempt) {
    return { availableAction: 'OPEN_FIRST', blockedReason: null, confirmationRequired: false };
  }
  return {
    availableAction: 'OPEN_REPLACEMENT',
    blockedReason: null,
    confirmationRequired: rule === 'CONFIRM',
  };
}

function isoInstant(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/** STAFF see an attempt id only for the attempt assigned to them. */
function visibleAttemptId(actor: DeliveryContinuityActor, attempt: DeliveryContinuityAttempt): string | null {
  return actor.role !== 'STAFF' || attempt.assignedTo === actor.id ? attempt.id : null;
}

/**
 * The cancel reason is readable only by a viewer who can read that attempt:
 * management always, STAFF only for their own attempt.
 */
function visibleReason(actor: DeliveryContinuityActor, attempt: DeliveryContinuityAttempt): string | null {
  return actor.role !== 'STAFF' || attempt.assignedTo === actor.id ? attempt.cancelReason : null;
}

/**
 * §5.2 response assembly. `reconciliationRequired` is derived on every read and
 * never stored: a sale whose attempts are all finished while its evidence class
 * is `DECLARED` or `UNVERIFIABLE` needs a new attempt that the feature cannot
 * offer yet.
 *
 * P2-02: an invalid chain has no trustworthy history, so the response never
 * numbers attempts, never claims a current attempt and always asks for
 * reconciliation — even when a live or completed attempt exists — because the
 * order those facts belong to cannot be established.
 */
export function buildDeliveryContinuity(input: BuildDeliveryContinuityInput): DeliveryContinuityResponse {
  const { sale, actor } = input;
  const order = orderDeliveryChain(input.attempts);
  const invalid = order.invalid;
  const current = invalid ? null : selectCurrentAttempt(order.ordered);
  const evidenceClass: DeliveryEvidenceClass = invalid
    ? 'UNVERIFIABLE'
    : classifySaleDeliveryEvidence(input.attempts);

  const hasLiveAttempt = input.attempts.some(
    (attempt) => !FINISHED_DELIVERY_ATTEMPT_STATUSES.includes(attempt.status),
  );
  const hasCompletedAttempt = input.attempts.some((attempt) => attempt.status === 'COMPLETED');
  const reconciliationRequired = invalid
    || (deliveryRetryRule(evidenceClass, input.attempts) === 'BLOCK'
      && !hasLiveAttempt
      && !hasCompletedAttempt);

  const previous: DeliveryContinuityPreviousAttempt[] = [];
  let currentNumber: number | null = null;
  if (!invalid) {
    order.ordered.forEach((attempt, index) => {
      const attemptNumber = index + 1;
      if (attempt === current) {
        currentNumber = attemptNumber;
        return;
      }
      previous.push({
        attemptNumber,
        id: visibleAttemptId(actor, attempt),
        status: attempt.status,
        scheduledAt: isoInstant(attempt.scheduledAt),
        reason: visibleReason(actor, attempt),
      });
    });
  }

  // Slice C: the action is computed by the server from the same snapshot.
  // STAFF never receive a management-only blocker (slice B behaviour kept).
  const decision = decideDeliveryContinuityAction({
    actorRole: actor.role,
    attemptsEnabled: input.attemptsEnabled,
    saleStatus: sale.status,
    customerActive: sale.customerActive,
    chainInvalid: invalid,
    attempts: input.attempts,
    evidenceClass,
    hasAttempt: input.attempts.length > 0,
    hasLiveAttempt,
    hasCompletedAttempt,
  });

  return {
    saleId: sale.id,
    saleVersion: sale.version,
    chainStatus: invalid ? 'INVALID' : 'VALID',
    current: current === null ? null : {
      attemptNumber: currentNumber!,
      id: visibleAttemptId(actor, current),
      // §5.2: the version feeds the command's expectedPreviousVersion, so only
      // a role that can run the command receives it.
      version: actor.role !== 'STAFF' ? current.version : null,
      status: current.status,
      scheduledAt: isoInstant(current.scheduledAt),
    },
    previous,
    evidenceClass,
    reconciliationRequired,
    availableAction: decision.availableAction,
    blockedReason: decision.blockedReason,
    confirmationRequired: decision.confirmationRequired,
  };
}
