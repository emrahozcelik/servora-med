import {
  ApiError,
  boolean,
  nullableString,
  number,
  object,
  request,
  string,
} from '../services/api';
import {
  ACTIVE_JOB_CARD_STATUSES,
  CHANGE_REQUEST_REASON_CODES,
  DELIVERY_PURPOSES,
  FOLLOW_UP_CHILD_JOB_CARD_TYPES,
  JOB_CARD_TYPES,
  PRODUCTIVE_JOB_CARD_TYPES,
  MEETING_OUTCOMES,
  parsePersistedJobCardListItem,
  type JobCardType,
  type ProductiveJobCardType,
} from '../jobs/jobs-api';
import {
  CUSTOMER_STATUSES,
  CUSTOMER_TYPES,
} from '../services/crm-api';
import type {
  ApprovalItem,
  ApprovalReportResponse,
  ActiveStatusDistributionItem,
  CreatedWorkTypeDistributionItem,
  CustomerReportItem,
  CustomerReportRequest,
  CustomerReportResponse,
  CustomerReportSnapshot,
  CustomerReportPeriod,
  CustomerReportUnassigned,
  DashboardReportResponse,
  BusinessTrendCounts,
  BusinessTrendReportResponse,
  DeliveryDayItem,
  DeliveryProductItem,
  DeliveryPurposeItem,
  DeliveryReportRequest,
  DeliveryReportResponse,
  DeliveryStaffItem,
  RequestedReportRange,
  ResolvedReportRange,
  CompletionWorkType,
  SalesFollowUpReportRequest,
  SalesFollowUpReportResponse,
  StaffCurrentWorkload,
  StaffExecutionMetrics,
  StaffHistoricalPerformance,
  StaffLatenessIncidentItem,
  StaffLatenessIncidentListResponse,
  StaffLatenessSummary,
  LatenessDurationStats,
  LatenessGroupCounts,
  LatenessOpenStats,
  LatenessTypeBreakdown,
  OrganizationLatenessSummary,
  StaffOnTimeMetrics,
  StaffPriorPerformance,
  StaffPerformanceItem,
  StaffPerformanceResponse,
  StaffReportResponse,
  StaffSubmissionAttributionMetrics,
} from './report-types';

const DELIVERY_GROUPS = ['day', 'purpose', 'product', 'staff'] as const;
const PAGE_KEYS = ['groupBy', 'items', 'range', 'total', 'limit', 'offset'] as const;
const LIST_ITEM_KEYS = [
  'id', 'type', 'status', 'version', 'title', 'priority', 'dueDate', 'scheduledAt',
  'scheduledEndsAt',
  'engagementKind',
  'createdAt', 'updatedAt', 'staffCompletedAt', 'customer', 'contact', 'assignee',
  'deliveryItemCount', 'waitingMinutes',
] as const;
const CUSTOMER_PAGE_KEYS = ['range', 'total', 'limit', 'offset', 'items', 'unassigned'] as const;
const CUSTOMER_ITEM_KEYS = ['customer', 'activity'] as const;
const CUSTOMER_IDENTITY_KEYS = ['id', 'name', 'customerType', 'status'] as const;
const CUSTOMER_SNAPSHOT_KEYS = [
  'active', 'actionable', 'waitingApproval', 'revisionRequested', 'overdue',
] as const;
const CUSTOMER_PERIOD_KEYS = [
  'created', 'createdWorkTypes', 'managerApproved', 'followUpChildren',
] as const;
const LATENESS_DELAY_TYPES = ['LATE_START', 'LATE_SUBMISSION'] as const;
const LATENESS_OUTCOMES = ['RECOVERED', 'EXTENDED', 'OPEN'] as const;
const LATENESS_OPERATIONAL_RESOLUTIONS = [
  'CANCELLED', 'CORRECTED', 'RESCHEDULED', 'LINKED_JOB_CREATED',
] as const;
const LATENESS_GROUP_KEYS = ['delayedJobCount', 'incidentCount'] as const;

function invalid(field: string): never {
  throw new ApiError(0, 'INVALID_RESPONSE', `Yanıtta ${field} alanı geçersiz.`);
}

function exactObject(value: unknown, field: string, keys: readonly string[]) {
  const parsed = object(value);
  if (Object.keys(parsed).some((key) => !keys.includes(key))) invalid(field);
  return parsed;
}

function array(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(field);
  return value;
}

function oneOf<const T extends readonly string[]>(
  value: unknown,
  field: string,
  allowed: T,
): T[number] {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) invalid(field);
  return value as T[number];
}

function nonNegativeInteger(value: unknown, field: string) {
  const parsed = number(value, field);
  if (!Number.isInteger(parsed) || parsed < 0) invalid(field);
  return parsed;
}

function nonNegativeNumber(value: unknown, field: string) {
  const parsed = number(value, field);
  if (parsed < 0) invalid(field);
  return parsed;
}

function positiveInteger(value: unknown, field: string) {
  const parsed = nonNegativeInteger(value, field);
  if (parsed === 0) invalid(field);
  return parsed;
}

function nullableNonNegativeInteger(value: unknown, field: string) {
  return value === null ? null : nonNegativeInteger(value, field);
}

function nullableRate(value: unknown, field: string) {
  if (value === null) return null;
  const parsed = nonNegativeNumber(value, field);
  if (parsed > 1) invalid(field);
  return parsed;
}

function approximatelyEqual(left: number, right: number) {
  return Math.abs(left - right) <= 1e-12;
}

function decimalQuantity(value: unknown, field: string) {
  const parsed = string(value, field);
  if (!/^(0|[1-9]\d*)\.\d{3}$/.test(parsed)) invalid(field);
  return parsed;
}

function parseResolvedRange(value: unknown): ResolvedReportRange {
  const row = exactObject(value, 'range', ['from', 'to', 'timezone']);
  return {
    from: string(row.from, 'range.from'),
    to: string(row.to, 'range.to'),
    timezone: string(row.timezone, 'range.timezone'),
  };
}

function parseStaffIdentity(value: unknown, includeAvatar = false) {
  const row = exactObject(value, 'staff', [
    'userId', 'name', 'isActive', ...(includeAvatar ? ['avatarVersion'] : []),
  ]);
  return {
    ...(row.avatarVersion !== undefined && { avatarVersion: string(row.avatarVersion, 'staff.avatarVersion') }),
    userId: string(row.userId, 'staff.userId'),
    name: string(row.name, 'staff.name'),
    isActive: boolean(row.isActive, 'staff.isActive'),
  };
}

function parseStaffCurrentWorkload(value: unknown): StaffCurrentWorkload {
  const row = exactObject(value, 'currentWorkload', [
    'openJobCards', 'overdueJobCards', 'waitingApproval', 'revisionRequested',
  ]);
  return {
    openJobCards: nonNegativeInteger(row.openJobCards, 'currentWorkload.openJobCards'),
    overdueJobCards: nonNegativeInteger(row.overdueJobCards, 'currentWorkload.overdueJobCards'),
    waitingApproval: nonNegativeInteger(row.waitingApproval, 'currentWorkload.waitingApproval'),
    revisionRequested: nonNegativeInteger(
      row.revisionRequested,
      'currentWorkload.revisionRequested',
    ),
  };
}

function parseStaffHistoricalPerformance(value: unknown): StaffHistoricalPerformance {
  const row = exactObject(value, 'performance', [
    'completedJobs', 'completionDays', 'jobsPerCompletionDay',
    'correctionRequestEvents', 'authoredOperationalNotes',
  ]);
  return {
    completedJobs: nonNegativeInteger(row.completedJobs, 'performance.completedJobs'),
    completionDays: nonNegativeInteger(row.completionDays, 'performance.completionDays'),
    jobsPerCompletionDay: nonNegativeNumber(
      row.jobsPerCompletionDay,
      'performance.jobsPerCompletionDay',
    ),
    correctionRequestEvents: nonNegativeInteger(
      row.correctionRequestEvents,
      'performance.correctionRequestEvents',
    ),
    authoredOperationalNotes: nonNegativeInteger(
      row.authoredOperationalNotes,
      'performance.authoredOperationalNotes',
    ),
  };
}

function parseStaffPriorPerformance(value: unknown): StaffPriorPerformance {
  const row = exactObject(value, 'priorPerformance', ['available', 'performance']);
  const available = boolean(row.available, 'priorPerformance.available');
  if (available && row.performance === null) invalid('priorPerformance.performance');
  if (!available && row.performance !== null) invalid('priorPerformance.performance');
  return {
    available,
    performance: available ? parseStaffHistoricalPerformance(row.performance) : null,
  };
}

function parseStaffExecution(value: unknown): StaffExecutionMetrics {
  const row = exactObject(value, 'staffExecution', [
    'staffCompletedJobs', 'staffCompletionDays',
    'jobsPerStaffCompletionDay', 'missingStaffCompletionTimestamp',
  ]);
  const result = {
    staffCompletedJobs: nonNegativeInteger(
      row.staffCompletedJobs,
      'staffExecution.staffCompletedJobs',
    ),
    staffCompletionDays: nonNegativeInteger(
      row.staffCompletionDays,
      'staffExecution.staffCompletionDays',
    ),
    jobsPerStaffCompletionDay: nonNegativeNumber(
      row.jobsPerStaffCompletionDay,
      'staffExecution.jobsPerStaffCompletionDay',
    ),
    missingStaffCompletionTimestamp: nonNegativeInteger(
      row.missingStaffCompletionTimestamp,
      'staffExecution.missingStaffCompletionTimestamp',
    ),
  };
  if ((result.staffCompletedJobs === 0)
    !== (result.staffCompletionDays === 0)
    || result.staffCompletionDays > result.staffCompletedJobs) {
    invalid('staffExecution');
  }
  const expectedRatio = result.staffCompletionDays === 0
    ? 0
    : result.staffCompletedJobs / result.staffCompletionDays;
  if (!approximatelyEqual(result.jobsPerStaffCompletionDay, expectedRatio)) {
    invalid('staffExecution.jobsPerStaffCompletionDay');
  }
  return result;
}

function parseStaffSubmissionAttribution(value: unknown): StaffSubmissionAttributionMetrics {
  const row = exactObject(value, 'staffSubmissionAttribution', [
    'recordedSubmissionCount', 'recordedSubmissionDays',
  ]);
  const recordedSubmissionCount = nonNegativeInteger(
    row.recordedSubmissionCount,
    'staffSubmissionAttribution.recordedSubmissionCount',
  );
  const recordedSubmissionDays = nonNegativeInteger(
    row.recordedSubmissionDays,
    'staffSubmissionAttribution.recordedSubmissionDays',
  );
  if ((recordedSubmissionCount === 0) !== (recordedSubmissionDays === 0)
    || recordedSubmissionDays > recordedSubmissionCount) {
    invalid('staffSubmissionAttribution');
  }
  return { recordedSubmissionCount, recordedSubmissionDays };
}

function parseStaffOnTime(value: unknown): StaffOnTimeMetrics {
  const row = exactObject(value, 'onTime', [
    'eligibleScheduledCompletedJobs', 'onTimeCompletedJobs', 'lateCompletedJobs',
    'ineligibleOrNoDeadlineCompletedJobs', 'onTimeRate',
  ]);
  const result = {
    eligibleScheduledCompletedJobs: nonNegativeInteger(
      row.eligibleScheduledCompletedJobs,
      'onTime.eligibleScheduledCompletedJobs',
    ),
    onTimeCompletedJobs: nonNegativeInteger(
      row.onTimeCompletedJobs,
      'onTime.onTimeCompletedJobs',
    ),
    lateCompletedJobs: nonNegativeInteger(row.lateCompletedJobs, 'onTime.lateCompletedJobs'),
    ineligibleOrNoDeadlineCompletedJobs: nonNegativeInteger(
      row.ineligibleOrNoDeadlineCompletedJobs,
      'onTime.ineligibleOrNoDeadlineCompletedJobs',
    ),
    onTimeRate: nullableRate(row.onTimeRate, 'onTime.onTimeRate'),
  };
  if (result.eligibleScheduledCompletedJobs
    !== result.onTimeCompletedJobs + result.lateCompletedJobs) invalid('onTime');
  if (result.eligibleScheduledCompletedJobs === 0 && result.onTimeRate !== null) {
    invalid('onTime.onTimeRate');
  }
  if (result.eligibleScheduledCompletedJobs > 0 && result.onTimeRate === null) {
    invalid('onTime.onTimeRate');
  }
  if (result.onTimeRate !== null && !approximatelyEqual(
    result.onTimeRate,
    result.onTimeCompletedJobs / result.eligibleScheduledCompletedJobs,
  )) invalid('onTime.onTimeRate');
  return result;
}

function parseCanonicalWorkTypeBuckets(value: unknown, field: string): CompletionWorkType[] {
  const values = array(value, field);
  if (values.length !== PRODUCTIVE_JOB_CARD_TYPES.length) invalid(field);
  return values.map((entry, index) => {
    const row = exactObject(entry, field, ['type', 'count']);
    const type = oneOf(row.type, `${field}.type`, PRODUCTIVE_JOB_CARD_TYPES);
    if (type !== PRODUCTIVE_JOB_CARD_TYPES[index]) invalid(field);
    return { type, count: nonNegativeInteger(row.count, `${field}.count`) };
  });
}

function parseReportTrend(value: unknown, field: string) {
  return array(value, field).map((entry) => {
    const point = exactObject(entry, field, ['date', 'count']);
    return {
      date: string(point.date, `${field}.date`),
      count: nonNegativeInteger(point.count, `${field}.count`),
    };
  });
}

function parseCompletedTrend(value: unknown) {
  return parseReportTrend(value, 'completedTrend');
}

function parseDailyCreatedTrend(value: unknown) {
  return parseReportTrend(value, 'dailyCreatedTrend');
}

function parseActiveStatusDistribution(value: unknown): ActiveStatusDistributionItem[] {
  const values = array(value, 'activeStatusDistribution');
  if (values.length !== ACTIVE_JOB_CARD_STATUSES.length) invalid('activeStatusDistribution');
  return values.map((entry, index) => {
    const row = exactObject(entry, 'activeStatusDistribution', ['status', 'count']);
    const status = oneOf(row.status, 'activeStatusDistribution.status',
      ACTIVE_JOB_CARD_STATUSES);
    if (status !== ACTIVE_JOB_CARD_STATUSES[index]) invalid('activeStatusDistribution');
    return {
      status,
      count: nonNegativeInteger(row.count, 'activeStatusDistribution.count'),
    };
  });
}

function parseCreatedWorkTypeDistribution(value: unknown): CreatedWorkTypeDistributionItem[] {
  const values = array(value, 'createdWorkTypeDistribution');
  if (values.length !== PRODUCTIVE_JOB_CARD_TYPES.length) invalid('createdWorkTypeDistribution');
  return values.map((entry, index) => {
    const row = exactObject(entry, 'createdWorkTypeDistribution', ['type', 'count']);
    const type = oneOf(row.type, 'createdWorkTypeDistribution.type', PRODUCTIVE_JOB_CARD_TYPES);
    if (type !== PRODUCTIVE_JOB_CARD_TYPES[index]) invalid('createdWorkTypeDistribution');
    return {
      type,
      count: nonNegativeInteger(row.count, 'createdWorkTypeDistribution.count'),
    };
  });
}

function parseStaffPerformanceItem(value: unknown): StaffPerformanceItem {
  const row = exactObject(value, 'staffPerformanceItem', [
    'staff', 'performance', 'priorPerformance', 'staffExecution',
    'staffSubmissionAttribution', 'onTime', 'completionWorkTypes',
    'currentWorkloadByType', 'currentWorkload',
  ]);
  return {
    staff: parseStaffIdentity(row.staff, true),
    performance: parseStaffHistoricalPerformance(row.performance),
    priorPerformance: parseStaffPriorPerformance(row.priorPerformance),
    staffExecution: parseStaffExecution(row.staffExecution),
    staffSubmissionAttribution: parseStaffSubmissionAttribution(row.staffSubmissionAttribution),
    onTime: parseStaffOnTime(row.onTime),
    completionWorkTypes: parseCanonicalWorkTypeBuckets(
      row.completionWorkTypes,
      'completionWorkTypes',
    ),
    currentWorkloadByType: parseCanonicalWorkTypeBuckets(
      row.currentWorkloadByType,
      'currentWorkloadByType',
    ),
    currentWorkload: parseStaffCurrentWorkload(row.currentWorkload),
  };
}

function parseMeetingsByOutcome(value: unknown) {
  const values = array(value, 'meetingsByOutcome');
  if (values.length !== MEETING_OUTCOMES.length) invalid('meetingsByOutcome');
  return values.map((value, index) => {
    const row = exactObject(value, 'meetingOutcomeItem', ['outcome', 'count']);
    const outcome = oneOf(row.outcome, 'outcome', MEETING_OUTCOMES);
    if (outcome !== MEETING_OUTCOMES[index]) invalid('meetingsByOutcome');
    return { outcome, count: nonNegativeInteger(row.count, 'count') };
  });
}

function parseDeliveryDayItem(value: unknown): DeliveryDayItem {
  const row = exactObject(value, 'deliveryDayItem', ['date', 'unit', 'quantity']);
  return { date: string(row.date, 'date'), unit: nullableString(row.unit, 'unit'),
    quantity: decimalQuantity(row.quantity, 'quantity') };
}

export function parseDeliveryPurposeItem(value: unknown): DeliveryPurposeItem {
  const row = exactObject(value, 'deliveryPurposeItem', ['purpose', 'unit', 'quantity']);
  return { purpose: oneOf(row.purpose, 'purpose', DELIVERY_PURPOSES),
    unit: nullableString(row.unit, 'unit'), quantity: decimalQuantity(row.quantity, 'quantity') };
}

function parseDeliveryProductItem(value: unknown): DeliveryProductItem {
  const row = exactObject(value, 'deliveryProductItem', [
    'productId', 'productNameSnapshot', 'productSkuSnapshot', 'productModelSnapshot',
    'unit', 'quantity',
  ]);
  return {
    productId: string(row.productId, 'productId'),
    productNameSnapshot: string(row.productNameSnapshot, 'productNameSnapshot'),
    productSkuSnapshot: nullableString(row.productSkuSnapshot, 'productSkuSnapshot'),
    productModelSnapshot: nullableString(row.productModelSnapshot, 'productModelSnapshot'),
    unit: nullableString(row.unit, 'unit'),
    quantity: decimalQuantity(row.quantity, 'quantity'),
  };
}

function parseDeliveryStaffItem(value: unknown): DeliveryStaffItem {
  const row = exactObject(value, 'deliveryStaffItem', ['staff', 'unit', 'quantity']);
  return { staff: parseStaffIdentity(row.staff), unit: nullableString(row.unit, 'unit'),
    quantity: decimalQuantity(row.quantity, 'quantity') };
}

function parsePageAndRange(value: Record<string, unknown>) {
  const limit = positiveInteger(value.limit, 'limit');
  if (limit > 200) invalid('limit');
  return { range: parseResolvedRange(value.range), total: nonNegativeInteger(value.total, 'total'),
    limit, offset: nonNegativeInteger(value.offset, 'offset') };
}

export function parseDeliveryReport(value: unknown): DeliveryReportResponse {
  const candidate = object(value);
  const groupBy = oneOf(candidate.groupBy, 'groupBy', DELIVERY_GROUPS);
  const row = exactObject(value, `deliveryReport.${groupBy}`, PAGE_KEYS);
  const base = parsePageAndRange(row);
  const values = array(row.items, 'items');
  if (groupBy === 'day') return { groupBy, ...base, items: values.map(parseDeliveryDayItem) };
  if (groupBy === 'purpose') return { groupBy, ...base, items: values.map(parseDeliveryPurposeItem) };
  if (groupBy === 'product') return { groupBy, ...base, items: values.map(parseDeliveryProductItem) };
  return { groupBy, ...base, items: values.map(parseDeliveryStaffItem) };
}

export function parseDashboardReport(value: unknown): DashboardReportResponse {
  const row = exactObject(value, 'dashboardReport', [
    'range', 'counters', 'completedTrend', 'dailyCreatedTrend',
    'activeStatusDistribution', 'createdWorkTypeDistribution',
  ]);
  const counters = exactObject(row.counters, 'counters', [
    'activeJobCards', 'overdueJobCards', 'waitingApproval', 'revisionRequested',
    'completedInPeriod', 'cancelledInPeriod',
  ]);
  return {
    range: parseResolvedRange(row.range),
    counters: {
      activeJobCards: nonNegativeInteger(counters.activeJobCards, 'counters.activeJobCards'),
      overdueJobCards: nonNegativeInteger(counters.overdueJobCards, 'counters.overdueJobCards'),
      waitingApproval: nonNegativeInteger(counters.waitingApproval, 'counters.waitingApproval'),
      revisionRequested: nonNegativeInteger(counters.revisionRequested, 'counters.revisionRequested'),
      completedInPeriod: nonNegativeInteger(counters.completedInPeriod, 'counters.completedInPeriod'),
      cancelledInPeriod: nonNegativeInteger(counters.cancelledInPeriod, 'counters.cancelledInPeriod'),
    },
    completedTrend: parseCompletedTrend(row.completedTrend),
    dailyCreatedTrend: parseDailyCreatedTrend(row.dailyCreatedTrend),
    activeStatusDistribution: parseActiveStatusDistribution(row.activeStatusDistribution),
    createdWorkTypeDistribution: parseCreatedWorkTypeDistribution(
      row.createdWorkTypeDistribution,
    ),
  };
}

export function parseStaffPerformance(value: unknown): StaffPerformanceResponse {
  const row = exactObject(value, 'staffPerformance', ['range', 'priorRange', 'items']);
  return {
    range: parseResolvedRange(row.range),
    priorRange: parseResolvedRange(row.priorRange),
    items: array(row.items, 'items').map(parseStaffPerformanceItem),
  };
}

function parseLatenessDurationStats(value: unknown, field: string): LatenessDurationStats {
  const row = exactObject(value, field, ['count', 'medianSeconds', 'maxSeconds']);
  const count = nonNegativeInteger(row.count, `${field}.count`);
  const medianSeconds = nullableNonNegativeInteger(
    row.medianSeconds,
    `${field}.medianSeconds`,
  );
  const maxSeconds = nullableNonNegativeInteger(row.maxSeconds, `${field}.maxSeconds`);
  if ((count === 0) !== (medianSeconds === null)) invalid(field);
  if ((count === 0) !== (maxSeconds === null)) invalid(field);
  return { count, medianSeconds, maxSeconds };
}

function parseLatenessOpenStats(value: unknown, field: string): LatenessOpenStats {
  const row = exactObject(value, field, ['count', 'maxElapsedSeconds']);
  const count = nonNegativeInteger(row.count, `${field}.count`);
  const maxElapsedSeconds = nullableNonNegativeInteger(
    row.maxElapsedSeconds,
    `${field}.maxElapsedSeconds`,
  );
  if ((count === 0) !== (maxElapsedSeconds === null)) invalid(field);
  return { count, maxElapsedSeconds };
}

function parseLatenessGroupCounts(
  delayedJobCount: unknown,
  incidentCount: unknown,
  field: string,
): LatenessGroupCounts {
  const delayedJobs = nonNegativeInteger(delayedJobCount, `${field}.delayedJobCount`);
  const incidents = nonNegativeInteger(incidentCount, `${field}.incidentCount`);
  if (delayedJobs > incidents) invalid(field);
  if ((delayedJobs === 0) !== (incidents === 0)) invalid(field);
  return { delayedJobCount: delayedJobs, incidentCount: incidents };
}

function parseLatenessByType(value: unknown): LatenessTypeBreakdown[] {
  const field = 'lateness.staffResponsibility.byType';
  const values = array(value, field);
  if (values.length !== LATENESS_DELAY_TYPES.length) invalid(field);
  return values.map((entry, index) => {
    const row = exactObject(entry, field, [
      'delayType', 'incidentCount', 'recovered', 'extended', 'open',
    ]);
    const delayType = oneOf(row.delayType, `${field}.delayType`, LATENESS_DELAY_TYPES);
    if (delayType !== LATENESS_DELAY_TYPES[index]) invalid(field);
    const incidentCount = nonNegativeInteger(row.incidentCount, `${field}.incidentCount`);
    const recovered = parseLatenessDurationStats(row.recovered, `${field}.recovered`);
    const extended = parseLatenessDurationStats(row.extended, `${field}.extended`);
    const open = parseLatenessOpenStats(row.open, `${field}.open`);
    if (incidentCount !== recovered.count + extended.count + open.count) invalid(field);
    return { delayType, incidentCount, recovered, extended, open };
  });
}

function parseLatenessByReason(value: unknown) {
  const field = 'lateness.operational.byReason';
  return array(value, field).map((entry) => {
    const row = exactObject(entry, field, ['reasonCode', 'incidentCount']);
    return {
      reasonCode: oneOf(row.reasonCode, `${field}.reasonCode`, CHANGE_REQUEST_REASON_CODES),
      incidentCount: nonNegativeInteger(row.incidentCount, `${field}.incidentCount`),
    };
  });
}

export function parseStaffLatenessSummary(value: unknown): StaffLatenessSummary {
  const row = exactObject(value, 'lateness', [
    'trackingStartedOn', 'generatedAt', 'staffResponsibility', 'operational',
  ]);
  const responsibility = exactObject(row.staffResponsibility, 'lateness.staffResponsibility', [
    ...LATENESS_GROUP_KEYS, 'byType',
  ]);
  const staffResponsibilityCounts = parseLatenessGroupCounts(
    responsibility.delayedJobCount,
    responsibility.incidentCount,
    'lateness.staffResponsibility',
  );
  const byType = parseLatenessByType(responsibility.byType);
  if (byType.reduce((sum, item) => sum + item.incidentCount, 0)
    !== staffResponsibilityCounts.incidentCount) invalid('lateness.staffResponsibility');

  const operational = exactObject(row.operational, 'lateness.operational', [
    ...LATENESS_GROUP_KEYS, 'byReason',
  ]);
  const operationalCounts = parseLatenessGroupCounts(
    operational.delayedJobCount,
    operational.incidentCount,
    'lateness.operational',
  );
  const byReason = parseLatenessByReason(operational.byReason);
  if (byReason.reduce((sum, item) => sum + item.incidentCount, 0)
    !== operationalCounts.incidentCount) invalid('lateness.operational');

  return {
    trackingStartedOn: string(row.trackingStartedOn, 'lateness.trackingStartedOn'),
    generatedAt: string(row.generatedAt, 'lateness.generatedAt'),
    staffResponsibility: { ...staffResponsibilityCounts, byType },
    operational: { ...operationalCounts, byReason },
  };
}

export function parseOrganizationLatenessSummary(value: unknown): OrganizationLatenessSummary {
  const field = 'organizationLateness';
  const row = exactObject(value, field, [
    'range', 'trackingStartedOn', 'generatedAt', 'totalIncidentCount',
    'staffResponsibility', 'operational', 'unknownAccountability', 'managementApprovalWait',
  ]);
  const totalIncidentCount = nonNegativeInteger(row.totalIncidentCount, `${field}.totalIncidentCount`);
  const groupCounts = (groupField: string, group: unknown) => {
    const exact = exactObject(group, `${field}.${groupField}`, LATENESS_GROUP_KEYS);
    return parseLatenessGroupCounts(
      exact.delayedJobCount,
      exact.incidentCount,
      `${field}.${groupField}`,
    );
  };
  const staffResponsibility = groupCounts('staffResponsibility', row.staffResponsibility);
  const operational = groupCounts('operational', row.operational);
  const unknownAccountability = groupCounts('unknownAccountability', row.unknownAccountability);
  const waitField = `${field}.managementApprovalWait`;
  const wait = exactObject(row.managementApprovalWait, waitField, [
    ...LATENESS_GROUP_KEYS, 'recovered', 'open',
  ]);
  const managementApprovalWait = {
    ...parseLatenessGroupCounts(wait.delayedJobCount, wait.incidentCount, waitField),
    recovered: parseLatenessDurationStats(wait.recovered, `${waitField}.recovered`),
    open: parseLatenessOpenStats(wait.open, `${waitField}.open`),
  };
  const accountableIncidents = staffResponsibility.incidentCount
    + operational.incidentCount
    + unknownAccountability.incidentCount
    + managementApprovalWait.incidentCount;
  if (accountableIncidents !== totalIncidentCount) invalid(`${field}.totalIncidentCount`);
  return {
    range: parseResolvedRange(row.range),
    trackingStartedOn: string(row.trackingStartedOn, `${field}.trackingStartedOn`),
    generatedAt: string(row.generatedAt, `${field}.generatedAt`),
    totalIncidentCount,
    staffResponsibility,
    operational,
    unknownAccountability,
    managementApprovalWait,
  };
}

function parseLatenessIncidentJob(value: unknown): StaffLatenessIncidentItem['job'] {
  if (value === null) return null;
  const field = 'latenessIncident.job';
  const row = exactObject(value, field, ['id', 'title', 'type', 'jobPath']);
  const id = string(row.id, `${field}.id`);
  const jobPath = string(row.jobPath, `${field}.jobPath`);
  if (jobPath !== `/jobs/${id}`) invalid(`${field}.jobPath`);
  return {
    id,
    title: string(row.title, `${field}.title`),
    type: oneOf(row.type, `${field}.type`, JOB_CARD_TYPES),
    jobPath,
  };
}

function parseLatenessIncidentOperationalReason(
  value: unknown,
): StaffLatenessIncidentItem['operationalReason'] {
  if (value === null) return null;
  const field = 'latenessIncident.operationalReason';
  const row = exactObject(value, field, ['reasonCode', 'resolution', 'resolvedAt']);
  return {
    reasonCode: oneOf(row.reasonCode, `${field}.reasonCode`, CHANGE_REQUEST_REASON_CODES),
    resolution: oneOf(
      row.resolution,
      `${field}.resolution`,
      LATENESS_OPERATIONAL_RESOLUTIONS,
    ),
    resolvedAt: string(row.resolvedAt, `${field}.resolvedAt`),
  };
}

function parseStaffLatenessIncident(value: unknown): StaffLatenessIncidentItem {
  const field = 'latenessIncident';
  const row = exactObject(value, field, [
    'incidentId', 'delayType', 'episodeNo', 'scheduleRevisionNo', 'deadlineAt',
    'breachedAt', 'outcome', 'closedAt', 'durationSeconds', 'operationalReason', 'job',
  ]);
  const outcome = oneOf(row.outcome, `${field}.outcome`, LATENESS_OUTCOMES);
  const closedAt = row.closedAt === null ? null : string(row.closedAt, `${field}.closedAt`);
  if ((outcome === 'OPEN') !== (closedAt === null)) invalid(`${field}.closedAt`);
  return {
    incidentId: string(row.incidentId, `${field}.incidentId`),
    delayType: oneOf(row.delayType, `${field}.delayType`, LATENESS_DELAY_TYPES),
    episodeNo: positiveInteger(row.episodeNo, `${field}.episodeNo`),
    scheduleRevisionNo: positiveInteger(row.scheduleRevisionNo, `${field}.scheduleRevisionNo`),
    deadlineAt: string(row.deadlineAt, `${field}.deadlineAt`),
    breachedAt: string(row.breachedAt, `${field}.breachedAt`),
    outcome,
    closedAt,
    durationSeconds: nonNegativeInteger(row.durationSeconds, `${field}.durationSeconds`),
    operationalReason: parseLatenessIncidentOperationalReason(row.operationalReason),
    job: parseLatenessIncidentJob(row.job),
  };
}

export function parseStaffLatenessIncidentList(value: unknown): StaffLatenessIncidentListResponse {
  const field = 'staffLatenessIncidents';
  const row = exactObject(value, field, ['range', 'items', 'total', 'limit', 'offset']);
  const limit = positiveInteger(row.limit, 'limit');
  if (limit > 200) invalid('limit');
  const items = array(row.items, 'items').map(parseStaffLatenessIncident);
  if (items.length > limit) invalid('items');
  return {
    range: parseResolvedRange(row.range),
    items,
    total: nonNegativeInteger(row.total, 'total'),
    limit,
    offset: nonNegativeInteger(row.offset, 'offset'),
  };
}

export function parseStaffReport(value: unknown): StaffReportResponse {
  const row = exactObject(value, 'staffReport', [
    'staff', 'range', 'priorRange', 'performance', 'priorPerformance',
    'staffExecution', 'staffSubmissionAttribution', 'onTime', 'completionWorkTypes',
    'currentWorkloadByType', 'completedTrend',
    'deliveriesByPurpose', 'meetingsByOutcome', 'currentWorkload', 'lateness',
  ]);
  return {
    staff: parseStaffIdentity(row.staff),
    range: parseResolvedRange(row.range),
    priorRange: parseResolvedRange(row.priorRange),
    performance: parseStaffHistoricalPerformance(row.performance),
    priorPerformance: parseStaffPriorPerformance(row.priorPerformance),
    staffExecution: parseStaffExecution(row.staffExecution),
    staffSubmissionAttribution: parseStaffSubmissionAttribution(row.staffSubmissionAttribution),
    onTime: parseStaffOnTime(row.onTime),
    completionWorkTypes: parseCanonicalWorkTypeBuckets(
      row.completionWorkTypes,
      'completionWorkTypes',
    ),
    currentWorkloadByType: parseCanonicalWorkTypeBuckets(
      row.currentWorkloadByType,
      'currentWorkloadByType',
    ),
    completedTrend: parseCompletedTrend(row.completedTrend),
    deliveriesByPurpose: array(row.deliveriesByPurpose, 'deliveriesByPurpose')
      .map(parseDeliveryPurposeItem),
    meetingsByOutcome: parseMeetingsByOutcome(row.meetingsByOutcome),
    currentWorkload: parseStaffCurrentWorkload(row.currentWorkload),
    lateness: parseStaffLatenessSummary(row.lateness),
  };
}

function parseApprovalItem(value: unknown): ApprovalItem {
  const row = exactObject(value, 'approvalItem', LIST_ITEM_KEYS);
  return {
    ...parsePersistedJobCardListItem(row),
    waitingMinutes: nonNegativeInteger(row.waitingMinutes, 'waitingMinutes'),
  };
}

export function parseApprovalReport(value: unknown): ApprovalReportResponse {
  const row = exactObject(value, 'approvalReport', ['summary', 'items', 'total', 'limit', 'offset']);
  const summary = exactObject(row.summary, 'summary', [
    'pendingCount', 'oldestWaitingMinutes', 'averageWaitingMinutes', 'under2Hours',
    'between2And8Hours', 'between8And24Hours', 'over24Hours',
  ]);
  const limit = positiveInteger(row.limit, 'limit');
  if (limit > 200) invalid('limit');
  return {
    summary: {
      pendingCount: nonNegativeInteger(summary.pendingCount, 'summary.pendingCount'),
      oldestWaitingMinutes: nullableNonNegativeInteger(summary.oldestWaitingMinutes, 'summary.oldestWaitingMinutes'),
      averageWaitingMinutes: nullableNonNegativeInteger(summary.averageWaitingMinutes, 'summary.averageWaitingMinutes'),
      under2Hours: nonNegativeInteger(summary.under2Hours, 'summary.under2Hours'),
      between2And8Hours: nonNegativeInteger(summary.between2And8Hours, 'summary.between2And8Hours'),
      between8And24Hours: nonNegativeInteger(summary.between8And24Hours, 'summary.between8And24Hours'),
      over24Hours: nonNegativeInteger(summary.over24Hours, 'summary.over24Hours'),
    },
    items: array(row.items, 'items').map(parseApprovalItem),
    total: nonNegativeInteger(row.total, 'total'), limit,
    offset: nonNegativeInteger(row.offset, 'offset'),
  };
}

function parseCustomerSnapshot(value: unknown): CustomerReportSnapshot {
  const row = exactObject(value, 'snapshot', CUSTOMER_SNAPSHOT_KEYS);
  return {
    active: nonNegativeInteger(row.active, 'snapshot.active'),
    actionable: nonNegativeInteger(row.actionable, 'snapshot.actionable'),
    waitingApproval: nonNegativeInteger(row.waitingApproval, 'snapshot.waitingApproval'),
    revisionRequested: nonNegativeInteger(row.revisionRequested, 'snapshot.revisionRequested'),
    overdue: nonNegativeInteger(row.overdue, 'snapshot.overdue'),
  };
}

function parseCustomerPeriod(value: unknown): CustomerReportPeriod {
  const row = exactObject(value, 'period', CUSTOMER_PERIOD_KEYS);
  const workTypes = exactObject(row.createdWorkTypes, 'createdWorkTypes', PRODUCTIVE_JOB_CARD_TYPES);
  return {
    created: nonNegativeInteger(row.created, 'period.created'),
    createdWorkTypes: Object.fromEntries(PRODUCTIVE_JOB_CARD_TYPES.map((type) => [
      type,
      nonNegativeInteger(workTypes[type], `createdWorkTypes.${type}`),
    ])) as Record<ProductiveJobCardType, number>,
    managerApproved: nonNegativeInteger(row.managerApproved, 'period.managerApproved'),
    followUpChildren: nonNegativeInteger(row.followUpChildren, 'period.followUpChildren'),
  };
}

function parseCustomerReportItem(value: unknown): CustomerReportItem {
  const row = exactObject(value, 'customerReportItem', CUSTOMER_ITEM_KEYS);
  const customer = exactObject(row.customer, 'customer', CUSTOMER_IDENTITY_KEYS);
  const activity = exactObject(row.activity, 'activity', ['snapshot', 'period']);
  return {
    customer: {
      id: string(customer.id, 'customer.id'),
      name: string(customer.name, 'customer.name'),
      customerType: oneOf(customer.customerType, 'customer.customerType', CUSTOMER_TYPES),
      status: oneOf(customer.status, 'customer.status', CUSTOMER_STATUSES),
    },
    activity: {
      snapshot: parseCustomerSnapshot(activity.snapshot),
      period: parseCustomerPeriod(activity.period),
    },
  };
}

export function parseCustomerReport(value: unknown): CustomerReportResponse {
  const row = exactObject(value, 'customerReport', CUSTOMER_PAGE_KEYS);
  const base = parsePageAndRange(row);
  const unassigned = exactObject(row.unassigned, 'unassigned', ['snapshot', 'period']);
  return {
    ...base,
    items: array(row.items, 'items').map(parseCustomerReportItem),
    unassigned: {
      snapshot: parseCustomerSnapshot(unassigned.snapshot),
      period: parseCustomerPeriod(unassigned.period),
    },
  };
}

function parseSalesFollowUpStatusDistribution(value: unknown, field: string) {
  const values = array(value, field);
  if (values.length !== ACTIVE_JOB_CARD_STATUSES.length) invalid(field);
  return values.map((entry, index) => {
    const row = exactObject(entry, field, ['status', 'count']);
    const status = oneOf(row.status, `${field}.status`, ACTIVE_JOB_CARD_STATUSES);
    if (status !== ACTIVE_JOB_CARD_STATUSES[index]) invalid(field);
    return { status, count: nonNegativeInteger(row.count, `${field}.count`) };
  });
}

function parseSalesFollowUpTypeDistribution(value: unknown, field: string) {
  const values = array(value, field);
  if (values.length !== FOLLOW_UP_CHILD_JOB_CARD_TYPES.length) invalid(field);
  return values.map((entry, index) => {
    const row = exactObject(entry, field, ['type', 'count']);
    const type = oneOf(row.type, `${field}.type`, FOLLOW_UP_CHILD_JOB_CARD_TYPES);
    if (type !== FOLLOW_UP_CHILD_JOB_CARD_TYPES[index]) invalid(field);
    return { type, count: nonNegativeInteger(row.count, `${field}.count`) };
  });
}

function parseSalesFollowUpOutcomeDistribution(value: unknown) {
  const values = array(value, 'meetingOutcomeDistribution');
  if (values.length !== MEETING_OUTCOMES.length) invalid('meetingOutcomeDistribution');
  return values.map((entry, index) => {
    const row = exactObject(entry, 'meetingOutcomeDistribution', ['outcome', 'count']);
    const outcome = oneOf(row.outcome, 'meetingOutcomeDistribution.outcome', MEETING_OUTCOMES);
    if (outcome !== MEETING_OUTCOMES[index]) invalid('meetingOutcomeDistribution');
    return { outcome, count: nonNegativeInteger(row.count, 'meetingOutcomeDistribution.count') };
  });
}

function parseSalesFollowUpAssignee(value: unknown, field: string) {
  const row = exactObject(value, field, ['userId', 'name']);
  return { userId: string(row.userId, `${field}.userId`), name: string(row.name, `${field}.name`) };
}

function parseSalesFollowUpCustomer(value: unknown, field: string) {
  const row = exactObject(value, field, ['id', 'name']);
  return { id: string(row.id, `${field}.id`), name: string(row.name, `${field}.name`) };
}

function parseSalesFollowUpQueueItem(value: unknown) {
  const row = exactObject(value, 'salesMeetingQueueItem', ['id', 'status', 'scheduledAt', 'customer', 'assignee']);
  return {
    id: string(row.id, 'salesMeetingQueueItem.id'),
    status: oneOf(row.status, 'salesMeetingQueueItem.status', ACTIVE_JOB_CARD_STATUSES),
    scheduledAt: row.scheduledAt === null ? null : string(row.scheduledAt, 'salesMeetingQueueItem.scheduledAt'),
    customer: row.customer === null ? null : parseSalesFollowUpCustomer(row.customer, 'salesMeetingQueueItem.customer'),
    assignee: parseSalesFollowUpAssignee(row.assignee, 'salesMeetingQueueItem.assignee'),
  };
}

function parseSalesFollowUpProposalItem(value: unknown) {
  const row = exactObject(value, 'proposalQueueItem', [
    'id', 'status', 'customer', 'assignee', 'followUpProposedType',
    'followUpProposedAssignee', 'followUpProposalInstructions',
    'proposedFollowUpAt', 'followUpProposalOrigin',
  ]);
  const followUpProposedType = row.followUpProposedType === null
    ? null
    : oneOf(row.followUpProposedType, 'proposalQueueItem.followUpProposedType', JOB_CARD_TYPES);
  const followUpProposedAssignee = row.followUpProposedAssignee === null
    ? null
    : parseSalesFollowUpAssignee(row.followUpProposedAssignee, 'proposalQueueItem.followUpProposedAssignee');
  const followUpProposalOrigin = row.followUpProposalOrigin === null
    ? null
    : oneOf(row.followUpProposalOrigin, 'proposalQueueItem.followUpProposalOrigin', ['SYSTEM', 'STAFF_ADJUSTED'] as const);
  return {
    id: string(row.id, 'proposalQueueItem.id'),
    status: oneOf(row.status, 'proposalQueueItem.status', ['WAITING_APPROVAL', 'REVISION_REQUESTED'] as const),
    customer: row.customer === null ? null : parseSalesFollowUpCustomer(row.customer, 'proposalQueueItem.customer'),
    assignee: parseSalesFollowUpAssignee(row.assignee, 'proposalQueueItem.assignee'),
    followUpProposedType,
    followUpProposedAssignee,
    followUpProposalInstructions: row.followUpProposalInstructions === null
      ? null : string(row.followUpProposalInstructions, 'proposalQueueItem.followUpProposalInstructions'),
    proposedFollowUpAt: row.proposedFollowUpAt === null
      ? null : string(row.proposedFollowUpAt, 'proposalQueueItem.proposedFollowUpAt'),
    followUpProposalOrigin,
  };
}

export function parseSalesFollowUpReport(value: unknown): import('./report-types').SalesFollowUpReportResponse {
  const row = exactObject(value, 'salesFollowUpReport', ['range', 'current', 'period', 'relationships']);
  const range = parseResolvedRange(row.range);
  const current = exactObject(row.current, 'current', ['salesMeetings', 'proposalQueue', 'followUpChildren']);
  const salesMeetings = exactObject(current.salesMeetings, 'current.salesMeetings', ['total', 'statusDistribution', 'items', 'limit', 'offset']);
  const proposalQueue = exactObject(current.proposalQueue, 'current.proposalQueue', ['total', 'limit', 'offset', 'items']);
  const followUpChildren = exactObject(current.followUpChildren, 'current.followUpChildren', ['total', 'statusDistribution', 'typeDistribution', 'overdueDueDatedFollowUpChildren']);
  const period = exactObject(row.period, 'period', ['salesMeetingsCreated', 'salesMeetingsManagerApproved', 'meetingOutcomeDistribution', 'followUpChildrenCreated', 'followUpChildrenCreatedByType']);
  const relationships = exactObject(row.relationships, 'relationships', ['directFollowUpLinks', 'currentCustomerDivergence']);
  return {
    range,
    current: {
      salesMeetings: {
        total: nonNegativeInteger(salesMeetings.total, 'current.salesMeetings.total'),
        statusDistribution: parseSalesFollowUpStatusDistribution(salesMeetings.statusDistribution, 'current.salesMeetings.statusDistribution'),
        items: array(salesMeetings.items, 'current.salesMeetings.items').map(parseSalesFollowUpQueueItem),
        limit: positiveInteger(salesMeetings.limit, 'current.salesMeetings.limit'),
        offset: nonNegativeInteger(salesMeetings.offset, 'current.salesMeetings.offset'),
      },
      proposalQueue: {
        total: nonNegativeInteger(proposalQueue.total, 'current.proposalQueue.total'),
        limit: positiveInteger(proposalQueue.limit, 'current.proposalQueue.limit'),
        offset: nonNegativeInteger(proposalQueue.offset, 'current.proposalQueue.offset'),
        items: array(proposalQueue.items, 'current.proposalQueue.items').map(parseSalesFollowUpProposalItem),
      },
      followUpChildren: {
        total: nonNegativeInteger(followUpChildren.total, 'current.followUpChildren.total'),
        statusDistribution: parseSalesFollowUpStatusDistribution(followUpChildren.statusDistribution, 'current.followUpChildren.statusDistribution'),
        typeDistribution: parseSalesFollowUpTypeDistribution(followUpChildren.typeDistribution, 'current.followUpChildren.typeDistribution'),
        overdueDueDatedFollowUpChildren: nonNegativeInteger(followUpChildren.overdueDueDatedFollowUpChildren, 'current.followUpChildren.overdueDueDatedFollowUpChildren'),
      },
    },
    period: {
      salesMeetingsCreated: nonNegativeInteger(period.salesMeetingsCreated, 'period.salesMeetingsCreated'),
      salesMeetingsManagerApproved: nonNegativeInteger(period.salesMeetingsManagerApproved, 'period.salesMeetingsManagerApproved'),
      meetingOutcomeDistribution: parseSalesFollowUpOutcomeDistribution(period.meetingOutcomeDistribution),
      followUpChildrenCreated: nonNegativeInteger(period.followUpChildrenCreated, 'period.followUpChildrenCreated'),
      followUpChildrenCreatedByType: parseSalesFollowUpTypeDistribution(period.followUpChildrenCreatedByType, 'period.followUpChildrenCreatedByType'),
    },
    relationships: {
      directFollowUpLinks: nonNegativeInteger(relationships.directFollowUpLinks, 'relationships.directFollowUpLinks'),
      currentCustomerDivergence: nonNegativeInteger(relationships.currentCustomerDivergence, 'relationships.currentCustomerDivergence'),
    },
  };
}

function query(entries: Record<string, string | number | null | undefined>) {
  const search = new URLSearchParams();
  Object.entries(entries).forEach(([key, value]) => {
    if (value !== null && value !== undefined) search.set(key, String(value));
  });
  search.set('includeSaleCapability', 'true');
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

function rangeQuery(requestedRange: RequestedReportRange) {
  return { from: requestedRange?.from, to: requestedRange?.to };
}

function parseBusinessCounts(value: unknown): BusinessTrendCounts {
  const row = exactObject(value, 'businessCounts', ['visits', 'followUps', 'sales']);
  const counts = {
    visits: nonNegativeInteger(row.visits, 'visits'),
    followUps: nonNegativeInteger(row.followUps, 'followUps'),
    sales: nonNegativeInteger(row.sales, 'sales'),
  };
  if (counts.followUps > counts.visits) invalid('followUps');
  return counts;
}

export function parseBusinessTrendReport(value: unknown): BusinessTrendReportResponse {
  const row = exactObject(value, 'businessTrend', ['range', 'asOf', 'observedThrough', 'partialDay', 'totals', 'points', 'comparison', 'relationships']);
  const comparison = row.comparison === null ? null : exactObject(row.comparison, 'comparison', ['range', 'totals']);
  const relationships = exactObject(row.relationships, 'relationships', ['visitsWithFollowUp', 'visitsWithSale', 'followUpsWithSale']);
  return {
    range: parseResolvedRange(row.range),
    asOf: string(row.asOf, 'asOf'),
    observedThrough: row.observedThrough === null ? null : string(row.observedThrough, 'observedThrough'),
    partialDay: boolean(row.partialDay, 'partialDay'),
    totals: parseBusinessCounts(row.totals),
    points: array(row.points, 'points').map((value) => {
      const point = exactObject(value, 'point', ['date', 'visits', 'followUps', 'sales']);
      return { date: string(point.date, 'date'), ...parseBusinessCounts({ visits: point.visits, followUps: point.followUps, sales: point.sales }) };
    }),
    comparison: comparison === null ? null : { range: parseResolvedRange(comparison.range), totals: parseBusinessCounts(comparison.totals) },
    relationships: {
      visitsWithFollowUp: nonNegativeInteger(relationships.visitsWithFollowUp, 'visitsWithFollowUp'),
      visitsWithSale: nonNegativeInteger(relationships.visitsWithSale, 'visitsWithSale'),
      followUpsWithSale: nonNegativeInteger(relationships.followUpsWithSale, 'followUpsWithSale'),
    },
  };
}

// An omitted range asks the server to choose the initial period.
function inRange<T extends { range: { from: string; to: string } }>(
  expected: RequestedReportRange, response: T,
): T {
  if (expected && (response.range.from !== expected.from || response.range.to !== expected.to)) {
    throw new ApiError(0, 'INVALID_RESPONSE', 'Rapor dönemi seçilen aralıkla eşleşmiyor.');
  }
  return response;
}

function checkOffset(expected: number | undefined, actual: number) {
  if ((expected ?? 0) !== actual) invalid('offset');
}

export const getBusinessTrendReport = async (requestedRange: RequestedReportRange) =>
  inRange(requestedRange, parseBusinessTrendReport(await request(`/api/reports/business-trend${query(rangeQuery(requestedRange))}`)));
export const getDashboardReport = async (requestedRange: RequestedReportRange) =>
  inRange(requestedRange, parseDashboardReport(await request(`/api/reports/dashboard${query(rangeQuery(requestedRange))}`)));
export const getStaffPerformance = async (requestedRange: RequestedReportRange) =>
  inRange(requestedRange, parseStaffPerformance(await request(`/api/reports/staff${query({ ...rangeQuery(requestedRange), includeAvatarVersion: 'true' })}`)));
export const getOwnStaffReport = async (requestedRange: RequestedReportRange) =>
  inRange(requestedRange, parseStaffReport(await request(`/api/reports/staff/me${query(rangeQuery(requestedRange))}`)));
export const getStaffReport = async (staffUserId: string, requestedRange: RequestedReportRange) => {
  const response = parseStaffReport(await request(`/api/reports/staff/${encodeURIComponent(staffUserId)}${query(rangeQuery(requestedRange))}`));
  if (response.staff.userId !== staffUserId) invalid('staff.userId');
  return inRange(requestedRange, response);
};
export const getLatenessSummary = async (requestedRange: RequestedReportRange) =>
  inRange(requestedRange, parseOrganizationLatenessSummary(
    await request(`/api/reports/lateness${query(rangeQuery(requestedRange))}`),
  ));
export const listStaffLatenessIncidents = async (
  staffUserId: string,
  requestedRange: RequestedReportRange,
  page: { limit: number; offset: number },
) => {
  const response = parseStaffLatenessIncidentList(
    await request(
      `/api/reports/staff/${encodeURIComponent(staffUserId)}/lateness-incidents${query({
        ...rangeQuery(requestedRange), limit: page.limit, offset: page.offset,
      })}`,
    ),
  );
  checkOffset(page.offset, response.offset);
  return inRange(requestedRange, response);
};
export const listOwnLatenessIncidents = async (
  requestedRange: RequestedReportRange,
  page: { limit: number; offset: number },
) => {
  const response = parseStaffLatenessIncidentList(
    await request(
      `/api/reports/staff/me/lateness-incidents${query({
        ...rangeQuery(requestedRange), limit: page.limit, offset: page.offset,
      })}`,
    ),
  );
  checkOffset(page.offset, response.offset);
  return inRange(requestedRange, response);
};
export const getDeliveryReport = async (input: DeliveryReportRequest) => {
  const response = parseDeliveryReport(
    await request(`/api/reports/deliveries${query({
      ...rangeQuery(input.requestedRange), groupBy: input.groupBy,
      staffUserId: input.staffUserId, limit: input.limit, offset: input.offset,
    })}`),
  );
  if (input.groupBy !== response.groupBy) invalid('groupBy');
  checkOffset(input.offset, response.offset);
  return inRange(input.requestedRange, response);
};
export const getApprovalReport = async (page: { limit?: number; offset?: number } = {}) => {
  const response = parseApprovalReport(await request(`/api/reports/approvals${query(page)}`));
  checkOffset(page.offset, response.offset);
  return response;
};
export const getCustomerReport = async (input: CustomerReportRequest) => {
  const normalizedSearch = input.search?.trim();
  const response = parseCustomerReport(
      await request(`/api/reports/customers${query({
        ...rangeQuery(input.requestedRange), search: normalizedSearch || undefined,
        status: input.status, type: input.customerType,
        limit: input.limit, offset: input.offset,
      })}`),
    );
  checkOffset(input.offset, response.offset);
  return inRange(input.requestedRange, response);
};
export const getSalesFollowUpReport = async (input: SalesFollowUpReportRequest) => {
  const response = parseSalesFollowUpReport(
    await request(`/api/reports/sales-follow-up${query({
      ...rangeQuery(input.requestedRange),
      limit: input.limit,
      offset: input.offset,
      proposalLimit: input.proposalLimit,
      proposalOffset: input.proposalOffset,
    })}`),
  );
  checkOffset(input.offset, response.current.salesMeetings.offset);
  checkOffset(input.proposalOffset, response.current.proposalQueue.offset);
  return inRange(input.requestedRange, response);
};
