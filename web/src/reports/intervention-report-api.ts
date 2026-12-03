import { HISTORY_OUTCOMES } from '../jobs/intervention-history-api';
import {
  INTERVENTION_DATA_SCOPES, interventionFilterParams, interventionRangeError,
  type InterventionDataScope, type InterventionDateRange,
} from '../jobs/intervention-filters';
import { JOB_CARD_TYPES, RECOVERY_RISK_LEVELS } from '../jobs/jobs-api';
import { ApiError, boolean, nullableString, number, object, request, string } from '../services/api';

export const INTERVENTION_METRICS = ['REASONS', 'DECISIONS', 'ACCEPTANCE', 'REPEAT', 'WAITING', 'TRACKING', 'CONTINUITY'] as const;
export type InterventionMetric = (typeof INTERVENTION_METRICS)[number];

export type InterventionReportSelection = InterventionDateRange & {
  dataScope: InterventionDataScope;
  metric: InterventionMetric | null;
};

const SOURCE_KINDS = ['ASSIGNMENT_OFFER', 'CHANGE_REQUEST'] as const;
const WAITING_KINDS = [...SOURCE_KINDS, 'UNACCEPTED_PAST_START'] as const;
const REPEAT_OUTCOMES = ['OFFER_DECLINED', 'OFFER_RELEASED', 'OFFER_EXPIRED'] as const;
const ACCEPTANCE_OUTCOMES = ['ACCEPTED', 'DECLINED', 'EXPIRED', 'OPEN', 'WITHDRAWN', 'UNKNOWN', 'PROPOSAL_ACCEPTED', 'UNVERIFIED'] as const;
const DECISION_ACTIONS = ['REASSIGN', 'RESCHEDULE', 'REOFFER', 'PROPOSAL_ACCEPTED', 'CORRECTED', 'RESCHEDULED', 'LINKED_JOB_CREATED', 'REJECTED', 'ACKNOWLEDGED_ONLY'] as const;
const CONTINUITY_ACTIONS = ['STAFF_CHANGED', 'RESCHEDULED_SAME_STAFF', 'REOFFERED', 'PROPOSAL_ACCEPTED', 'REPLACEMENT_VISIT_CREATED', 'JOB_CANCELLED', 'FOLLOW_UP_CYCLE_ENDED'] as const;
const NOT_MEASURABLE = ['NO_VERIFIED_DECISION', 'INCONSISTENT_TIME'] as const;

function invalid(field: string): never {
  throw new ApiError(0, 'INVALID_RESPONSE', `Rapor yanıtındaki ${field} alanı geçersiz.`);
}

function oneOf<T extends string>(value: unknown, options: readonly T[], field: string): T {
  return options.find(option => option === value) ?? invalid(field);
}

function rows<T>(value: unknown, field: string, parse: (record: Record<string, unknown>) => T): T[] {
  if (!Array.isArray(value)) invalid(field);
  return value.map(item => parse(object(item)));
}

function count(record: Record<string, unknown>, field: string) {
  const value = number(record[field], field);
  return Number.isSafeInteger(value) && value >= 0 ? value : invalid(field);
}

function duration(record: Record<string, unknown>, field: string) {
  if (record[field] === null) return null;
  const value = number(record[field], field);
  return value >= 0 ? value : invalid(field);
}

function instant(value: unknown, field: string) {
  const parsed = string(value, field);
  return Number.isFinite(Date.parse(parsed)) ? parsed : invalid(field);
}

function nullableInstant(value: unknown, field: string) {
  return value === null ? null : instant(value, field);
}

function waitingAge(value: unknown) {
  const data = object(value);
  return {
    medianSeconds: duration(data, 'medianSeconds'),
    longestSeconds: duration(data, 'longestSeconds'),
    unknownStart: count(data, 'unknownStart'),
  };
}

function reason(data: Record<string, unknown>) {
  return {
    sourceKind: oneOf(data.sourceKind, SOURCE_KINDS, 'sourceKind'),
    outcomeCode: oneOf(data.outcomeCode, HISTORY_OUTCOMES, 'outcomeCode'),
    reasonCode: nullableString(data.reasonCode, 'reasonCode'),
  };
}

function parseSummary(value: unknown) {
  const summary = object(value);
  const reasons = object(summary.reasons);
  const decisions = object(summary.decisions);
  const notMeasurable = object(decisions.notMeasurable);
  const acceptance = object(summary.acceptance);
  const repeat = object(summary.repeat);
  const waiting = object(summary.waiting);
  const tracking = object(summary.tracking);
  const continuity = object(summary.continuity);
  const rate = acceptance.rate === null ? null : number(acceptance.rate, 'rate');
  if (rate !== null && (rate < 0 || rate > 1)) invalid('rate');
  return {
    reasons: {
      totalCases: count(reasons, 'totalCases'), totalJobs: count(reasons, 'totalJobs'),
      invalidatedCases: count(reasons, 'invalidatedCases'),
      groups: rows(reasons.groups, 'groups', item => ({
        ...reason(item), count: count(item, 'count'), denominator: count(item, 'denominator'),
      })),
    },
    decisions: {
      totalCases: count(decisions, 'totalCases'), measurableCases: count(decisions, 'measurableCases'),
      totalDecisions: count(decisions, 'totalDecisions'),
      actions: rows(decisions.actions, 'actions', item => ({
        action: oneOf(item.action, DECISION_ACTIONS, 'action'), count: count(item, 'count'),
      })),
      medianSeconds: duration(decisions, 'medianSeconds'), meanSeconds: duration(decisions, 'meanSeconds'),
      notMeasurable: {
        noVerifiedDecision: count(notMeasurable, 'noVerifiedDecision'), inconsistentTime: count(notMeasurable, 'inconsistentTime'),
      },
    },
    acceptance: {
      totalOffers: count(acceptance, 'totalOffers'), numerator: count(acceptance, 'numerator'),
      denominator: count(acceptance, 'denominator'), rate,
      declined: count(acceptance, 'declined'), expired: count(acceptance, 'expired'),
      open: count(acceptance, 'open'), withdrawn: count(acceptance, 'withdrawn'),
      unknownOutcome: count(acceptance, 'unknownOutcome'), unverifiedCandidates: count(acceptance, 'unverifiedCandidates'),
      released: count(acceptance, 'released'), proposalAccepted: count(acceptance, 'proposalAccepted'),
    },
    repeat: {
      totalOffers: count(repeat, 'totalOffers'), declined: count(repeat, 'declined'),
      released: count(repeat, 'released'), expired: count(repeat, 'expired'),
      liveReenteredJobs: count(repeat, 'liveReenteredJobs'),
    },
    waiting: {
      totalCases: count(waiting, 'totalCases'), totalJobs: count(waiting, 'totalJobs'),
      appointmentRiskJobs: count(waiting, 'appointmentRiskJobs'), cases: waitingAge(waiting.cases), jobs: waitingAge(waiting.jobs),
    },
    tracking: { ...waitingAge(tracking), totalOffers: count(tracking, 'totalOffers') },
    continuity: {
      actions: rows(continuity.actions, 'actions', item => ({
        action: oneOf(item.action, CONTINUITY_ACTIONS, 'action'), count: count(item, 'count'),
      })),
      heldVisits: count(continuity, 'heldVisits'),
    },
  };
}

function parseDetail(metric: InterventionMetric, item: Record<string, unknown>) {
  if (metric !== item.metric) invalid('metric');
  const base = {
    sourceId: string(item.sourceId, 'sourceId'), jobCardId: string(item.jobCardId, 'jobCardId'),
    jobType: oneOf(item.jobType, JOB_CARD_TYPES, 'jobType'), at: nullableInstant(item.at, 'at'),
  };
  switch (metric) {
    case 'REASONS':
      return { ...base, metric, ...reason(item), invalidated: boolean(item.invalidated, 'invalidated') };
    case 'DECISIONS':
      return { ...base, metric, sourceKind: oneOf(item.sourceKind, SOURCE_KINDS, 'sourceKind'),
        decisionAt: nullableInstant(item.decisionAt, 'decisionAt'),
        decisionAction: item.decisionAction === null ? null : oneOf(item.decisionAction, DECISION_ACTIONS, 'decisionAction'),
        seconds: duration(item, 'seconds'),
        notMeasurable: item.notMeasurable === null ? null : oneOf(item.notMeasurable, NOT_MEASURABLE, 'notMeasurable') };
    case 'ACCEPTANCE':
      return { ...base, metric, outcome: oneOf(item.outcome, ACCEPTANCE_OUTCOMES, 'outcome'),
        released: boolean(item.released, 'released') };
    case 'REPEAT':
      return { ...base, metric, outcome: oneOf(item.outcome, REPEAT_OUTCOMES, 'outcome'),
        inLiveQueue: boolean(item.inLiveQueue, 'inLiveQueue') };
    case 'WAITING':
      return { ...base, metric, sourceKind: oneOf(item.sourceKind, WAITING_KINDS, 'sourceKind'),
        seconds: duration(item, 'seconds'), riskLevel: oneOf(item.riskLevel, RECOVERY_RISK_LEVELS, 'riskLevel') };
    case 'TRACKING':
      return { ...base, metric, seconds: duration(item, 'seconds') };
    case 'CONTINUITY':
      return { ...base, metric, action: oneOf(item.action, CONTINUITY_ACTIONS, 'action'),
        visitJobId: nullableString(item.visitJobId, 'visitJobId'), visitHeld: boolean(item.visitHeld, 'visitHeld') };
  }
}

export function parseInterventionReport(value: unknown, selection: InterventionReportSelection) {
  const data = object(value);
  if (data.dataScope !== selection.dataScope) invalid('dataScope');
  const range = object(data.range);
  const fromDate = string(range.fromDate, 'fromDate');
  const toDate = string(range.toDate, 'toDate');
  if (interventionRangeError(fromDate, toDate)
      || (selection.fromDate && selection.fromDate !== fromDate)
      || (selection.toDate && selection.toDate !== toDate)) invalid('range');
  const timeZone = string(range.timeZone, 'timeZone');
  try {
    new Intl.DateTimeFormat('tr-TR', { timeZone });
  } catch {
    invalid('timeZone');
  }
  const metric = selection.metric;
  const detail = metric === null ? null : object(data.detail);
  if ((detail && detail.metric !== metric) || (!detail && data.detail !== null)) invalid('detail');
  return {
    evaluatedAt: instant(data.evaluatedAt, 'evaluatedAt'),
    range: { fromDate, toDate, timeZone, startAt: instant(range.startAt, 'startAt'), endExclusiveAt: instant(range.endExclusiveAt, 'endExclusiveAt') },
    summary: parseSummary(data.summary),
    detail: detail && metric ? {
      metric, total: count(detail, 'total'),
      items: rows(detail.items, 'items', item => parseDetail(metric, item)),
      nextCursor: nullableString(detail.nextCursor, 'nextCursor'),
    } : null,
  };
}

export type InterventionReportPage = ReturnType<typeof parseInterventionReport>;
export type InterventionReportRow = ReturnType<typeof parseDetail>;

export function interventionReportSearch(selection: InterventionReportSelection) {
  const params = interventionFilterParams(selection.dataScope, selection);
  if (selection.metric) params.set('metric', selection.metric);
  return params;
}

export async function getInterventionReport(selection: InterventionReportSelection, cursor: string | null, signal: AbortSignal) {
  const params = interventionReportSearch(selection);
  if (cursor) params.set('cursor', cursor);
  return parseInterventionReport(await request(`/api/job-cards/interventions/operations-report?${params}`, { signal }), selection);
}
