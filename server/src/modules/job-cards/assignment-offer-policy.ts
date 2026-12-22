/**
 * JOB-010 release 2b: assignment acceptance window rules.
 *
 * One server-owned truth for "who may be asked to take this job, by when, and
 * whether the planned window can still fit an on-time answer". Both the
 * JobCardService producers and the Staff offboarding transfer call these pure
 * functions, so the direct (management request) and compound (system producer)
 * paths cannot drift apart.
 *
 * Clock discipline: every instant is either a persisted fact (`scheduledAt`,
 * `scheduledEndsAt`) or the caller's injected request clock. No `new Date()`.
 *
 * All of this stays inert while `JOB_ASSIGNMENT_WINDOW_ENABLED` is false: the
 * callers never invoke these functions in that case.
 */

import type {
  JobAssignmentOfferState,
  JobAssignmentOfferUrgentReason,
  JobAssignmentOfferView,
  JobCard,
  JobRecoveryTiming,
  PastStartAcknowledgementInput,
} from './types.js';
import {
  canonicalScheduledDurationMs,
  persistedScheduledDurationMs,
} from './job-card-duration.js';

/** Q1: the minimum response window every producer can guarantee. */
export const ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS = 10 * 60 * 1000;

/** JOB-010 §4: acceptance is asked for this long before the planned start. */
export const ASSIGNMENT_ACCEPTANCE_LEAD_MS = 60 * 60 * 1000;

/** The JobCard types an offer can exist for (Q8: GENERAL_TASK is excluded). */
export function isAssignmentOfferJobType(type: JobCard['type']): boolean {
  return type === 'PRODUCT_DELIVERY' || type === 'SALES_MEETING';
}

/**
 * A job may be offered only when it is `NEW`, has a planned start, and the
 * actor opening the offer is not the assignee (a self-assignment never needs
 * an acceptance question). ENG-B.1 may renew a verified live offer for
 * the same assignee without creating a new assignment.
 */
export function isAssignmentOfferEligible(
  job: Pick<JobCard, 'type' | 'status' | 'scheduledAt' | 'assignedTo'>,
  actorId: string,
  renewOwnOffer = false,
): boolean {
  return isAssignmentOfferJobType(job.type)
    && job.status === 'NEW'
    && job.scheduledAt !== null
    && (job.assignedTo !== actorId || renewOwnOffer);
}

/**
 * JOB-010 §4: `acceptance_due_at = max(scheduledAt − 60 min, opened_at + 10 min)`.
 * The minimum window keeps every deadline answerable, including system
 * producers that cannot ask anyone for a value and late re-offers.
 */
export function computeAcceptanceDueAt(openedAt: Date, scheduledAt: Date): Date {
  const leadBoundary = scheduledAt.valueOf() - ASSIGNMENT_ACCEPTANCE_LEAD_MS;
  const minimumBoundary = openedAt.valueOf() + ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS;
  return new Date(Math.max(leadBoundary, minimumBoundary));
}

/**
 * JOB-010 §4: why the offer is urgent. `START_PASSED` when the planned start
 * has already passed at open; `SHORT_NOTICE` when the deadline is later than
 * the planned start − 60 min (the minimum window displaced it); else null.
 */
export function resolveAssignmentUrgentReason(
  openedAt: Date,
  scheduledAt: Date,
  acceptanceDueAt: Date,
): JobAssignmentOfferUrgentReason | null {
  if (openedAt.valueOf() >= scheduledAt.valueOf()) return 'START_PASSED';
  if (acceptanceDueAt.valueOf() > scheduledAt.valueOf() - ASSIGNMENT_ACCEPTANCE_LEAD_MS) {
    return 'SHORT_NOTICE';
  }
  return null;
}

/**
 * JOB-010 §3: a producer may open an offer only when
 * `opened_at + minimum window < scheduled_ends_at`, so every on-time
 * acceptance lands before the OVR-2 `LATE_START` boundary.
 */
export function isPlannedWindowTooShort(
  openedAt: Date,
  scheduledEndsAt: Date | null,
): boolean {
  if (scheduledEndsAt === null) return true;
  return openedAt.valueOf() + ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS >= scheduledEndsAt.valueOf();
}

/**
 * JOB-010 §4 boundary: `reserved_at < acceptance_due_at` is on time. The same
 * equality rule as `LATE_START`.
 */
export function isAcceptanceOnTime(requestTime: Date, acceptanceDueAt: Date): boolean {
  return requestTime.valueOf() < acceptanceDueAt.valueOf();
}

/** JOB-010 read-time expiry, shared by the detail and recovery risk. */
export function effectiveAssignmentOfferState(
  state: JobAssignmentOfferState,
  acceptanceDueAt: Date,
  evaluatedAt: Date,
): JobAssignmentOfferState {
  return state === 'OPEN' && !isAcceptanceOnTime(evaluatedAt, acceptanceDueAt)
    ? 'EXPIRED' : state;
}

/**
 * JOB-012 boundary: the proposal is expired at or after its proposed start
 * (`<=`), the same equality rule the management confirmation applies. Shared
 * by the command and the read projection so they can never disagree.
 */
export function isAssignmentProposalExpired(
  proposedScheduledAt: string,
  evaluatedAt: Date,
): boolean {
  return Date.parse(proposedScheduledAt) <= evaluatedAt.valueOf();
}

/**
 * RESCUE-004/A ordering guard: the instant a newly inserted offer must record
 * so canonical latest (`opened_at DESC, id DESC`) cannot rank a prior answer
 * above it. Equal request timestamps (a fixed clock, or two writers in the
 * same millisecond) or a request clock behind the last writer would otherwise
 * let the fresh offer lose to the older row on the random UUID tie-break, and
 * the release predicate would keep reading the old DECLINED/RELEASED answer
 * after a slot was successfully re-acquired.
 *
 * The effect is bounded to at most 1 ms beyond the canonical latest offer:
 * `max(requestTime, latestOpenedAt + 1 ms)`. The opening policy (deadline,
 * urgency, past-start acknowledgement) is computed from this effective
 * instant, so `acceptance_due_at` and the offer's own `opened_at` agree. No
 * existing row is updated.
 */
export function nextAssignmentOfferOpenedAt(
  requestTime: Date,
  latestOpenedAt: Date | null,
): Date {
  if (latestOpenedAt === null || requestTime.valueOf() > latestOpenedAt.valueOf()) {
    return requestTime;
  }
  return new Date(latestOpenedAt.valueOf() + 1);
}

/** A direct producer needs an explicit acknowledgement once the start passed. */
export function requiresPastStartAcknowledgement(
  urgentReason: JobAssignmentOfferUrgentReason | null,
): boolean {
  return urgentReason === 'START_PASSED';
}

/**
 * RESCUE-002: when an answer must carry a proposed time, and when it must not.
 * A typed suggestion ties the time to `RESCHEDULE_SELF` independent of the
 * reason; a legacy answer (no suggestion) keeps the JOB-012 rule that only a
 * schedule conflict may propose one.
 */
export function assignmentProposalRequirement(input: {
  reasonCode: string;
  suggestedSolution: string | null;
}): 'REQUIRED' | 'FORBIDDEN' {
  if (input.suggestedSolution !== null) {
    return input.suggestedSolution === 'RESCHEDULE_SELF' ? 'REQUIRED' : 'FORBIDDEN';
  }
  return input.reasonCode === 'SCHEDULE_CONFLICT' ? 'REQUIRED' : 'FORBIDDEN';
}

/**
 * JOB-012: the proposed interval `[proposed, proposed + D)`, derived and never
 * stored. `D` is the job's persisted planned duration (`scheduledEndsAt -
 * scheduledAt`), or the canonical duration of the type (60 min SALES_MEETING,
 * 30 min PRODUCT_DELIVERY) when either bound is null. Returns null for a job
 * type that has no canonical duration and no persisted one — the same jobs no
 * offer can exist for.
 */
export function assignmentProposedInterval(
  job: Pick<JobCard, 'type' | 'scheduledAt' | 'scheduledEndsAt'>,
  proposedScheduledAt: string,
): { startsAt: Date; endsAt: Date } | null {
  const startMs = Date.parse(proposedScheduledAt);
  if (!Number.isFinite(startMs)) return null;
  const persisted = persistedScheduledDurationMs(job.scheduledAt, job.scheduledEndsAt);
  const durationMs = persisted !== null && persisted > 0
    ? persisted
    : canonicalScheduledDurationMs(job.type);
  if (durationMs === null || durationMs <= 0) return null;
  return { startsAt: new Date(startMs), endsAt: new Date(startMs + durationMs) };
}

/**
 * RESCUE-004/D1: an inclusive schedule boundary. A missing (or non-finite)
 * planned instant is unknown, never guessed — START_ONLY and unscheduled
 * historical cases keep `null`.
 */
function hasPassedBoundary(bound: string | null, evaluatedAt: Date): boolean | null {
  if (bound === null) return null;
  const boundMs = Date.parse(bound);
  if (!Number.isFinite(boundMs)) return null;
  return evaluatedAt.valueOf() >= boundMs;
}

/**
 * RESCUE-004/D2: signed milliseconds from `evaluatedAt` to one persisted
 * boundary. Positive is remaining, negative is elapsed and zero is the exact
 * boundary. An absent bound, malformed instant or a difference outside the
 * safe integer range is unknown, never guessed.
 */
function signedBoundaryDeltaMs(bound: string | null, evaluatedAt: Date): number | null {
  if (bound === null) return null;
  const boundMs = Date.parse(bound);
  if (!Number.isFinite(boundMs)) return null;
  const deltaMs = boundMs - evaluatedAt.valueOf();
  return Number.isSafeInteger(deltaMs) ? deltaMs : null;
}

/**
 * RESCUE-004/D1: the recovery timing facts of one detail read, derived from
 * the already role-filtered offer view. The offer view hides another Staff
 * member's answer (JOB-012 item 5), so deriving from it is what keeps the new
 * top-level field from becoming a privacy side channel. Time only: a `VALID`
 * proposal still needs every command precondition at confirmation time.
 *
 * RESCUE-004/D2 adds the signed `durations` child from the same `evaluatedAt`:
 * the visible offer's response deadline only while it is `OPEN`/`EXPIRED`, and
 * each planned boundary independently. No second clock read and no extra
 * query.
 */
export function deriveRecoveryTiming(
  job: Pick<JobCard, 'scheduledAt' | 'scheduledEndsAt'>,
  offer: Pick<
    JobAssignmentOfferView,
    'proposedScheduledAt' | 'proposalAcceptedAt' | 'state' | 'acceptanceDueAt'
  > | null,
  evaluatedAt: Date,
): JobRecoveryTiming {
  let proposalStatus: JobRecoveryTiming['proposalStatus'] = 'NONE';
  if (offer !== null
    && offer.proposedScheduledAt !== null
    && offer.proposalAcceptedAt === null
    && Number.isFinite(Date.parse(offer.proposedScheduledAt))) {
    proposalStatus = isAssignmentProposalExpired(offer.proposedScheduledAt, evaluatedAt)
      ? 'EXPIRED'
      : 'VALID';
  }
  const answerStillDue = offer !== null
    && (offer.state === 'OPEN' || offer.state === 'EXPIRED');
  return {
    evaluatedAt: evaluatedAt.toISOString(),
    proposalStatus,
    scheduledStartPassed: hasPassedBoundary(job.scheduledAt, evaluatedAt),
    scheduledEndPassed: hasPassedBoundary(job.scheduledEndsAt, evaluatedAt),
    durations: {
      assignmentResponseDeadlineDeltaMs: answerStillDue
        ? signedBoundaryDeltaMs(offer.acceptanceDueAt, evaluatedAt)
        : null,
      scheduledStartDeltaMs: signedBoundaryDeltaMs(job.scheduledAt, evaluatedAt),
      scheduledEndDeltaMs: signedBoundaryDeltaMs(job.scheduledEndsAt, evaluatedAt),
    },
  };
}

/**
 * The offer state a lifecycle command requires before it may answer:
 * accept/decline need the offer `OPEN`; release needs it `ACCEPTED` by the
 * actor. A mismatch is a stale view (409).
 */
export function assignmentOfferRequiredState(
  command: 'ACCEPT_ASSIGNMENT' | 'DECLINE_ASSIGNMENT' | 'RELEASE_ASSIGNMENT',
): Extract<JobAssignmentOfferState, 'OPEN' | 'ACCEPTED'> {
  return command === 'RELEASE_ASSIGNMENT' ? 'ACCEPTED' : 'OPEN';
}

export type AssignmentOfferOpenDecision =
  | {
      kind: 'open';
      acceptanceDueAt: Date;
      urgentReason: JobAssignmentOfferUrgentReason | null;
      acknowledgement: PastStartAcknowledgementInput | null;
    }
  | {
      kind: 'planned-window-passed';
      acceptanceDueAt: Date;
      urgentReason: JobAssignmentOfferUrgentReason | null;
    };

/**
 * The complete open decision shared by both producer classes. Direct
 * producers reject a too-short window and demand an acknowledgement for a
 * passed start; compound producers cannot ask anyone, so they record the
 * offer and close it at once as `PLANNED_WINDOW_PASSED`.
 */
export function decideAssignmentOfferOpen(input: {
  openedAt: Date;
  scheduledAt: Date;
  scheduledEndsAt: Date | null;
  direct: boolean;
  acknowledgement: PastStartAcknowledgementInput | null;
}):
  | { kind: 'window-too-short' }
  | { kind: 'acknowledgement-required' }
  | AssignmentOfferOpenDecision {
  if (isPlannedWindowTooShort(input.openedAt, input.scheduledEndsAt)) {
    if (input.direct) return { kind: 'window-too-short' };
    const acceptanceDueAt = computeAcceptanceDueAt(input.openedAt, input.scheduledAt);
    return {
      kind: 'planned-window-passed',
      acceptanceDueAt,
      urgentReason: resolveAssignmentUrgentReason(
        input.openedAt, input.scheduledAt, acceptanceDueAt,
      ),
    };
  }
  const acceptanceDueAt = computeAcceptanceDueAt(input.openedAt, input.scheduledAt);
  const urgentReason = resolveAssignmentUrgentReason(
    input.openedAt, input.scheduledAt, acceptanceDueAt,
  );
  if (input.direct && requiresPastStartAcknowledgement(urgentReason)
    && input.acknowledgement === null) {
    return { kind: 'acknowledgement-required' };
  }
  return { kind: 'open', acceptanceDueAt, urgentReason, acknowledgement: input.acknowledgement };
}
