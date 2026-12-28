/**
 * JOB-015 / RESCUE-004/D3A. Derived management risk, never lifecycle,
 * occupancy, notifications or historical incident evidence. Every decision
 * uses the injected detail evaluation instant. SQL is a read-only renderer
 * for the future RESCUE-005 queue, not a second independently ranked policy.
 */
import {
  ASSIGNMENT_ACCEPTANCE_LEAD_MS,
  ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS,
  effectiveAssignmentOfferState,
  isAssignmentOfferJobType,
} from './assignment-offer-policy.js';
import { isInstantBreached, lateStartBoundarySql, lateStartDeadlineAt } from './overdue-incidents.js';
import type {
  JobAssignmentOfferState,
  JobAssignmentOfferUrgentReason,
  PersistedJobCardDetail,
} from './types.js';

export const RECOVERY_RISK_POLICY_VERSION = 1;
export const RECOVERY_RISK_ORDER = [
  'CRITICAL', 'HIGH', 'WATCH', 'UNKNOWN', 'NORMAL', 'NOT_APPLICABLE',
] as const;
export type RecoveryRiskLevel = (typeof RECOVERY_RISK_ORDER)[number];
type ReasonLevel = Exclude<RecoveryRiskLevel, 'NORMAL' | 'NOT_APPLICABLE'>;
type Boundary = 'START' | 'END' | 'OFFER_DEADLINE' | 'NONE';

// The catalogue is shared by the TS reason projection and the SQL level /
// intervention-boundary renderer. Its ordering also stabilizes the wire array.
const RULES = [
  { code: 'APPOINTMENT_END_REACHED_UNACCEPTED', level: 'CRITICAL', source: 'SCHEDULE', boundary: 'END' },
  { code: 'LATE_START_BOUNDARY_REACHED', level: 'CRITICAL', source: 'SCHEDULE', boundary: 'END' },
  { code: 'APPOINTMENT_START_REACHED_UNACCEPTED', level: 'CRITICAL', source: 'SCHEDULE', boundary: 'START' },
  { code: 'OFFER_START_PASSED', level: 'CRITICAL', source: 'OFFER', boundary: 'START' },
  { code: 'APPOINTMENT_START_REACHED_REQUEST_OPEN', level: 'HIGH', source: 'SCHEDULE', boundary: 'START' },
  { code: 'APPOINTMENT_APPROACHING_UNRESOLVED', level: 'HIGH', source: 'SCHEDULE', boundary: 'START' },
  { code: 'OFFER_SHORT_NOTICE', level: 'HIGH', source: 'OFFER', boundary: 'OFFER_DEADLINE' },
  { code: 'OFFER_EXPIRED', level: 'HIGH', source: 'OFFER', boundary: 'OFFER_DEADLINE' },
  { code: 'OFFER_PLANNED_WINDOW_PASSED', level: 'HIGH', source: 'OFFER', boundary: 'END' },
  { code: 'ACCEPTED_START_NOT_RECORDED', level: 'WATCH', source: 'SCHEDULE', boundary: 'END' },
  { code: 'OFFER_RESPONSE_DUE_SOON', level: 'WATCH', source: 'OFFER', boundary: 'OFFER_DEADLINE' },
  { code: 'OFFER_DECLINED', level: 'WATCH', source: 'OFFER', boundary: 'START' },
  { code: 'OFFER_RELEASED', level: 'WATCH', source: 'OFFER', boundary: 'START' },
  { code: 'OPEN_CHANGE_REQUEST', level: 'WATCH', source: 'CHANGE_REQUEST', boundary: 'START' },
  { code: 'MISSING_PLANNED_START', level: 'UNKNOWN', source: 'SCHEDULE', boundary: 'NONE' },
  { code: 'MISSING_PLANNED_END', level: 'UNKNOWN', source: 'SCHEDULE', boundary: 'NONE' },
  { code: 'INVALID_PLANNED_INTERVAL', level: 'UNKNOWN', source: 'SCHEDULE', boundary: 'NONE' },
  { code: 'MISSING_OFFER', level: 'UNKNOWN', source: 'OFFER', boundary: 'START' },
  { code: 'OFFER_NOT_ACTIONABLE', level: 'UNKNOWN', source: 'OFFER', boundary: 'START' },
] as const satisfies readonly {
  code: string; level: ReasonLevel; source: 'SCHEDULE' | 'OFFER' | 'CHANGE_REQUEST'; boundary: Boundary;
}[];

type Rule = (typeof RULES)[number];
export type RecoveryRiskReasonCode = Rule['code'];
type ReasonBase<S extends Rule['source']> = {
  code: Extract<Rule, { source: S }>['code'];
  level: ReasonLevel;
  source: S;
};
type ScheduleFacts = {
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  boundaryAt: string | null;
};
type OfferFacts = {
  state: JobAssignmentOfferState | null;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  acceptanceDueAt: string | null;
  /** Effective expiry is the deadline, never the worker's close time. */
  decisionSinceAt: string | null;
  boundaryAt: string | null;
};
type ChangeRequestFacts = { requestedAt: string; boundaryAt: string | null };
export type RecoveryRiskReason =
  | (ReasonBase<'SCHEDULE'> & { sourceId: string; facts: ScheduleFacts })
  | (ReasonBase<'OFFER'> & { sourceId: string | null; facts: OfferFacts })
  | (ReasonBase<'CHANGE_REQUEST'> & { sourceId: string; facts: ChangeRequestFacts });

export type JobRecoveryRisk = {
  policyVersion: typeof RECOVERY_RISK_POLICY_VERSION;
  evaluatedAt: string;
  nextEvaluationAt: string | null;
  overallLevel: RecoveryRiskLevel;
  reasons: RecoveryRiskReason[];
};

export type RecoveryRiskInput = Pick<PersistedJobCardDetail,
  'id' | 'type' | 'status' | 'assignedTo' | 'scheduledAt' | 'scheduledEndsAt'>
  & {
    assignmentOffer: Pick<NonNullable<PersistedJobCardDetail['assignmentOffer']>,
      'id' | 'state' | 'assigneeUserId' | 'urgentReason' | 'acceptanceDueAt' | 'openedAt'
      | 'closedAt' | 'closeReason'> | null;
    changeRequest: Pick<NonNullable<PersistedJobCardDetail['changeRequest']>,
      'id' | 'requestedAt'> | null;
  };

type Facts<T> = {
  isNew: T; isAccepted: T; hasRequest: T;
  startMissing: T; endMissing: T; invalidInterval: T;
  startApproaching: T; startReached: T; endReached: T;
  hasOffer: T; open: T; accepted: T; declined: T; released: T;
  expired: T; withdrawn: T; plannedWindowPassed: T;
  shortNotice: T; offerStartPassed: T; noUrgency: T; dueSoon: T;
};

/** Only this function defines the rule predicates. The two representations
 * supply normalized booleans or trusted SQL boolean expressions, respectively.
 * This deliberately small abstraction is specific to this policy. */
function ruleMatches<T>(
  f: Facts<T>,
  and: (...xs: T[]) => T,
  or: (...xs: T[]) => T,
  not: (x: T) => T,
): Record<RecoveryRiskReasonCode, T> {
  return {
    APPOINTMENT_END_REACHED_UNACCEPTED: and(f.isNew, f.endReached),
    LATE_START_BOUNDARY_REACHED: and(f.isAccepted, f.endReached),
    APPOINTMENT_START_REACHED_UNACCEPTED: and(f.isNew, f.startReached, not(f.endReached)),
    OFFER_START_PASSED: and(f.isNew, f.open, f.offerStartPassed),
    APPOINTMENT_START_REACHED_REQUEST_OPEN: and(f.isAccepted, f.hasRequest, f.startReached, not(f.endReached)),
    APPOINTMENT_APPROACHING_UNRESOLVED: and(or(f.isNew, f.hasRequest), f.startApproaching, not(f.endReached)),
    OFFER_SHORT_NOTICE: and(f.isNew, f.open, f.shortNotice),
    OFFER_EXPIRED: and(f.isNew, f.expired),
    OFFER_PLANNED_WINDOW_PASSED: and(f.isNew, f.withdrawn, f.plannedWindowPassed),
    ACCEPTED_START_NOT_RECORDED: and(f.isAccepted, not(f.hasRequest), f.startReached, not(f.endReached)),
    OFFER_RESPONSE_DUE_SOON: and(f.isNew, f.open, f.noUrgency, f.dueSoon),
    OFFER_DECLINED: and(f.isNew, f.declined),
    OFFER_RELEASED: and(f.isNew, f.released),
    OPEN_CHANGE_REQUEST: f.hasRequest,
    MISSING_PLANNED_START: f.startMissing,
    MISSING_PLANNED_END: f.endMissing,
    INVALID_PLANNED_INTERVAL: f.invalidInterval,
    MISSING_OFFER: and(f.isNew, not(f.hasOffer)),
    OFFER_NOT_ACTIONABLE: and(f.isNew, or(f.accepted, and(f.withdrawn, not(f.plannedWindowPassed)))),
  };
}

function instantMs(value: string | null): number | null {
  if (value === null) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}
function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

function riskAt(job: RecoveryRiskInput, evaluatedAt: Date) {
  const now = evaluatedAt.valueOf();
  const rawStart = instantMs(job.scheduledAt);
  const rawEnd = instantMs(job.scheduledEndsAt);
  const invalidInterval = (job.scheduledAt !== null && rawStart === null)
    || (job.scheduledEndsAt !== null && rawEnd === null)
    || (rawStart !== null && rawEnd !== null && rawEnd <= rawStart);
  // Never guess a missing bound. A contradictory interval invalidates both.
  const start = invalidInterval ? null : rawStart;
  const end = invalidInterval ? null : rawEnd;
  // The newest row must be selected BEFORE the assignee check. A historical
  // answer from a previous assignee is not a current assignment problem.
  const offer = job.assignmentOffer?.assigneeUserId === job.assignedTo ? job.assignmentOffer : null;
  const state = offer === null ? null
    : effectiveAssignmentOfferState(offer.state, offer.acceptanceDueAt, evaluatedAt);
  const due = offer?.acceptanceDueAt.valueOf() ?? null;
  const deadline = lateStartDeadlineAt(iso(end));
  const endReached = deadline !== null && isInstantBreached(deadline, evaluatedAt);
  const matches = ruleMatches<boolean>({
    isNew: job.status === 'NEW',
    isAccepted: job.status === 'ACCEPTED',
    hasRequest: job.changeRequest !== null,
    startMissing: job.scheduledAt === null,
    endMissing: job.scheduledEndsAt === null,
    invalidInterval,
    startApproaching: start !== null && start > now && start - now <= ASSIGNMENT_ACCEPTANCE_LEAD_MS,
    startReached: start !== null && now >= start,
    endReached,
    hasOffer: offer !== null,
    open: state === 'OPEN', accepted: state === 'ACCEPTED', declined: state === 'DECLINED',
    released: state === 'RELEASED', expired: state === 'EXPIRED', withdrawn: state === 'WITHDRAWN',
    plannedWindowPassed: offer?.closeReason === 'PLANNED_WINDOW_PASSED',
    shortNotice: offer?.urgentReason === 'SHORT_NOTICE',
    offerStartPassed: offer?.urgentReason === 'START_PASSED',
    noUrgency: offer?.urgentReason === null,
    dueSoon: due !== null && due > now && due - now <= ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS,
  }, (...xs) => xs.every(Boolean), (...xs) => xs.some(Boolean), x => !x);
  const boundaries: Record<Boundary, string | null> = {
    START: iso(start), END: iso(end), OFFER_DEADLINE: iso(due), NONE: null,
  };
  const reasons: RecoveryRiskReason[] = [];
  for (const rule of RULES) {
    if (!matches[rule.code]) continue;
    const boundaryAt = boundaries[rule.boundary];
    if (rule.source === 'SCHEDULE') {
      reasons.push({ code: rule.code, level: rule.level, source: rule.source, sourceId: job.id,
        facts: { scheduledAt: iso(start), scheduledEndsAt: iso(end), boundaryAt } });
    } else if (rule.source === 'OFFER') {
      const decisionSinceAt = state === 'EXPIRED' ? iso(due)
        : state === 'OPEN' && offer?.urgentReason != null ? offer.openedAt.toISOString()
        : offer?.closedAt?.toISOString() ?? null;
      reasons.push({ code: rule.code, level: rule.level, source: rule.source, sourceId: offer?.id ?? null,
        facts: { state, urgentReason: offer?.urgentReason ?? null,
          acceptanceDueAt: iso(due), decisionSinceAt, boundaryAt } });
    } else if (job.changeRequest !== null) {
      reasons.push({ code: rule.code, level: rule.level, source: rule.source,
        sourceId: job.changeRequest.id, facts: { requestedAt: job.changeRequest.requestedAt, boundaryAt } });
    }
  }
  const overallLevel = RECOVERY_RISK_ORDER.find(level => reasons.some(r => r.level === level)) ?? 'NORMAL';
  return { reasons, overallLevel, candidates: [
    start === null ? null : start - ASSIGNMENT_ACCEPTANCE_LEAD_MS,
    start, end,
    due === null ? null : due - ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS,
    due,
  ] };
}

export function deriveRecoveryRisk(job: RecoveryRiskInput, evaluatedAt: Date): JobRecoveryRisk {
  const base = { policyVersion: RECOVERY_RISK_POLICY_VERSION, evaluatedAt: evaluatedAt.toISOString() } as const;
  if (!isAssignmentOfferJobType(job.type) || (job.status !== 'NEW' && job.status !== 'ACCEPTED')) {
    return { ...base, nextEvaluationAt: null, overallLevel: 'NOT_APPLICABLE', reasons: [] };
  }
  const current = riskAt(job, evaluatedAt);
  // Only a strictly future instant that changes the active reason set counts.
  // Durations themselves are D2 facts, not a reason transition.
  const signature = current.reasons.map(r => r.code).join(',');
  const next = current.candidates
    .filter((v): v is number => v !== null && v > evaluatedAt.valueOf())
    .sort((a, b) => a - b)
    .find(v => riskAt(job, new Date(v)).reasons.map(r => r.code).join(',') !== signature);
  return { ...base, overallLevel: current.overallLevel, reasons: current.reasons,
    nextEvaluationAt: next === undefined ? null : new Date(next).toISOString() };
}

/** Boundary of the highest-severity active reasons, clamped to the supplied
 * evaluation instant for already reached boundaries. NULL sorts last within
 * a level. Not nextEvaluationAt. Queue ownership is intentionally untouched. */
export function recoveryRiskSortBoundaryAt(risk: JobRecoveryRisk): string | null {
  const boundaries = risk.reasons.filter(r => r.level === risk.overallLevel)
    .map(r => r.facts.boundaryAt).filter((x): x is string => x !== null).sort();
  return boundaries[0] === undefined ? null
    : new Date(Math.max(Date.parse(boundaries[0]), Date.parse(risk.evaluatedAt))).toISOString();
}

/** Trusted repository column expressions / bound parameters only, never raw
 * request text. Callers must first select the canonical latest offer and
 * open request for the same org/job. All rows use one bound evaluatedAt. */
export type RecoveryRiskSqlRefs = {
  jobType: string; jobStatus: string; assignedTo: string;
  scheduledAt: string; scheduledEndsAt: string;
  offerId: string; offerAssigneeUserId: string; offerState: string;
  offerUrgentReason: string; offerAcceptanceDueAt: string; offerCloseReason: string;
  changeRequestId: string; evaluatedAt: string;
};
export function recoveryRiskSql(r: RecoveryRiskSqlRefs): {
  level: string; rank: string; boundaryAt: string; nextCandidateAt: string;
} {
  const and = (...xs: string[]) => '(' + xs.join(' AND ') + ')';
  const or = (...xs: string[]) => '(' + xs.join(' OR ') + ')';
  const not = (x: string) => '(NOT ' + x + ')';
  const bool = (x: string) => 'COALESCE((' + x + '), FALSE)';
  const eq = (ref: string, value: string) => bool(ref + " = '" + value + "'");
  const isNew = eq(r.jobStatus, 'NEW');
  const isAccepted = eq(r.jobStatus, 'ACCEPTED');
  const applies = and(bool(r.jobType + " IN ('PRODUCT_DELIVERY', 'SALES_MEETING')"), or(isNew, isAccepted));
  // PostgreSQL stores microseconds; the detail repository maps timestamps
  // through JS Date, which drops the sub-millisecond fraction. Truncate (do
  // not round) every temporal input BEFORE any comparison or derived bound,
  // including interval validation, effective expiry and queue sort keys.
  // Preserve NULL and non-finite schedule handling. This affects only this
  // advisory read model, not persisted timestamps or OVR/JOB-010 decisions.
  const millisecond = (ref: string) => "date_trunc('milliseconds', (" + ref + ')::timestamptz)';
  const rawStart = millisecond(r.scheduledAt);
  const rawEnd = millisecond(r.scheduledEndsAt);
  const rawDue = millisecond(r.offerAcceptanceDueAt);
  const now = millisecond(r.evaluatedAt);
  const invalidInterval = or(
    bool('NOT isfinite(' + rawStart + ')'),
    bool('NOT isfinite(' + rawEnd + ')'),
    bool(rawEnd + ' <= ' + rawStart),
  );
  const start = '(CASE WHEN ' + invalidInterval + ' THEN NULL ELSE ' + rawStart + ' END)';
  const end = lateStartBoundarySql({
    scheduledEndsAt: '(CASE WHEN ' + invalidInterval + ' THEN NULL ELSE ' + rawEnd + ' END)',
  });
  const hasOffer = and(bool(r.offerId + ' IS NOT NULL'), bool(r.offerAssigneeUserId + ' = ' + r.assignedTo));
  const state = '(CASE WHEN NOT ' + hasOffer + ' THEN NULL WHEN '
    + eq(r.offerState, 'OPEN') + ' AND ' + bool(now + ' >= ' + rawDue)
    + " THEN 'EXPIRED' ELSE " + r.offerState + ' END)';
  const due = '(CASE WHEN ' + hasOffer + ' THEN ' + rawDue + ' ELSE NULL END)';
  const within = (ref: string, ms: number) => and(bool(ref + ' > ' + now),
    bool(ref + ' <= ' + now + " + (" + ms + " * interval '1 millisecond')"));
  const matches = ruleMatches<string>({
    isNew, isAccepted, hasRequest: bool(r.changeRequestId + ' IS NOT NULL'),
    startMissing: bool(r.scheduledAt + ' IS NULL'), endMissing: bool(r.scheduledEndsAt + ' IS NULL'),
    invalidInterval, startApproaching: within(start, ASSIGNMENT_ACCEPTANCE_LEAD_MS),
    startReached: bool(now + ' >= ' + start), endReached: bool(now + ' >= ' + end),
    hasOffer, open: eq(state, 'OPEN'), accepted: eq(state, 'ACCEPTED'), declined: eq(state, 'DECLINED'),
    released: eq(state, 'RELEASED'), expired: eq(state, 'EXPIRED'), withdrawn: eq(state, 'WITHDRAWN'),
    plannedWindowPassed: eq(r.offerCloseReason, 'PLANNED_WINDOW_PASSED'),
    shortNotice: eq(r.offerUrgentReason, 'SHORT_NOTICE'), offerStartPassed: eq(r.offerUrgentReason, 'START_PASSED'),
    noUrgency: bool(r.offerUrgentReason + ' IS NULL'), dueSoon: within(due, ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS),
  }, and, or, not);
  const levels = RECOVERY_RISK_ORDER.filter((l): l is ReasonLevel => l !== 'NORMAL' && l !== 'NOT_APPLICABLE');
  const groups = levels.map(level => ({
    level, rules: RULES.filter(rule => rule.level === level),
  })).map(g => ({ ...g, predicate: or(...g.rules.map(rule => matches[rule.code])) }));
  const level = '(CASE WHEN NOT ' + applies + " THEN 'NOT_APPLICABLE' "
    + groups.map(g => 'WHEN ' + g.predicate + " THEN '" + g.level + "'").join(' ')
    + " ELSE 'NORMAL' END)";
  const rank = '(CASE ' + level + ' ' + RECOVERY_RISK_ORDER.map((l, i) => "WHEN '" + l + "' THEN " + i).join(' ') + ' END)';
  const bounds: Record<Boundary, string> = { START: start, END: end, OFFER_DEADLINE: due, NONE: 'NULL::timestamptz' };
  const boundary = '(CASE WHEN NOT ' + applies + ' THEN NULL::timestamptz '
    + groups.map(g => 'WHEN ' + g.predicate + ' THEN LEAST(' + g.rules.map(rule =>
      '(CASE WHEN ' + matches[rule.code] + ' THEN ' + bounds[rule.boundary] + ' END)').join(', ') + ')').join(' ')
    + ' ELSE NULL::timestamptz END)';
  // A queue may refresh conservatively at the first potential transition;
  // the detail model still reports only an actual reason change.
  const minus = (at: string, ms: number) => '(' + at + " - (" + ms + " * interval '1 millisecond'))";
  const candidates = [
    minus(start, ASSIGNMENT_ACCEPTANCE_LEAD_MS), start, end,
    minus(due, ASSIGNMENT_OFFER_MINIMUM_WINDOW_MS), due,
  ];
  const nextCandidateAt = '(CASE WHEN ' + applies + ' THEN LEAST(' + candidates
    .map(at => 'CASE WHEN isfinite(' + at + ') AND ' + at + ' > ' + now + ' THEN ' + at + ' END')
    .join(', ') + ') END)';
  return {
    level, rank, nextCandidateAt,
    boundaryAt: '(CASE WHEN ' + boundary + ' IS NULL THEN NULL::timestamptz ELSE GREATEST(' + boundary + ', ' + now + ') END)',
  };
}
