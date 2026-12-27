import { ApiError, items, json, nullableString, number, object, request, string } from '../services/api';
import { DEFAULT_LIST_PAGE_SIZE } from '../ui/pagination';
import { ACTIVE_JOB_CARD_STATUSES } from './jobs-api';
import { hasValidPlannedIntervalForStart } from './job-schedule-integrity';

const sources = ['ACTIVE_MEMBER', 'ROUTINE_ROOT', 'NON_ROUTINE', 'UNKNOWN_LEGACY', 'HISTORICAL_MEMBER'] as const;
const nextSteps = ['OPEN_JOB', 'REVIEW_TIMING', 'REVIEW_ASSIGNMENT', 'CONTACT_MANAGEMENT', 'REVIEW_EARLIER_TIME'] as const;

function invalid(): never {
  throw new ApiError(0, 'INVALID_RESPONSE', 'Takip planı doğrulanamadı.');
}

function choice<T extends string>(value: unknown, options: readonly T[]): T {
  return options.find(option => option === value) ?? invalid();
}

function positive(value: unknown) {
  const n = number(value, 'version');
  return Number.isSafeInteger(n) && n > 0 ? n : invalid();
}

function cycle(value: unknown) {
  if (value === null) return null;
  const ref = object(value);
  return { id: string(ref.id, 'id'), version: positive(ref.version) };
}

function instant(value: unknown) {
  const time = string(value, 'scheduledAt');
  return Number.isFinite(Date.parse(time)) ? time : invalid();
}

function parsePlan(value: unknown, enabled: boolean) {
  const v = object(value);
  const visitCycle = cycle(v.visitCycle);
  const source = choice(v.source, sources);
  if ((source === 'ACTIVE_MEMBER') !== Boolean(visitCycle)) invalid();
  const nextStep = choice(v.nextStep, nextSteps);
  const status = choice(v.status, ACTIVE_JOB_CARD_STATUSES);
  const scheduledAt = v.scheduledAt === null ? null : instant(v.scheduledAt);
  const scheduledEndsAt = v.scheduledEndsAt === null ? null : instant(v.scheduledEndsAt);
  const canMove = enabled && nextStep === 'REVIEW_EARLIER_TIME' && source !== 'HISTORICAL_MEMBER'
    && (status === 'NEW' || status === 'ACCEPTED')
    && hasValidPlannedIntervalForStart({ type: 'SALES_MEETING', scheduledAt, scheduledEndsAt });
  return {
    id: string(v.id, 'id'), version: positive(v.version), title: string(v.title, 'title'),
    instructions: nullableString(v.followUpInstructions, 'followUpInstructions'),
    assignee: string(v.assigneeName, 'assigneeName'), assignedTo: string(v.assignedTo, 'assignedTo'),
    status, scheduledAt, scheduledEndsAt, source, visitCycle, nextStep, canMove,
  };
}
export type FollowUpPlan = ReturnType<typeof parsePlan>;

export async function getFollowUpPlans(customerId: string, offset: number, signal: AbortSignal) {
  const limit = DEFAULT_LIST_PAGE_SIZE;
  const path = '/api/job-cards/customers/' + encodeURIComponent(customerId) + '/follow-up-plans';
  let enabled = false;
  const page = object(await request(path + '?limit=' + limit + '&offset=' + offset,
    { signal, cache: 'no-store' }, headers => { enabled = headers.get('x-bring-forward-enabled') === 'true'; }));
  const total = number(page.total, 'total');
  const plans = items(page).map(item => parsePlan(item, enabled));
  if (!Number.isSafeInteger(total) || total < 0 || page.limit !== limit || page.offset !== offset
    || plans.length !== Math.max(0, Math.min(total - offset, limit))
    || new Set(plans.map(plan => plan.id)).size !== plans.length) invalid();
  return { plans, offset, total };
}

export function moveRequest(plan: FollowUpPlan, customerId: string, scheduledAt: string) {
  if (!plan.canMove) invalid();
  return {
    clientActionId: crypto.randomUUID(), customerId, scheduledAt,
    type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP',
    expectedVersion: plan.version, expectedVisitCycle: plan.visitCycle,
  };
}

export async function moveFollowUp(plan: FollowUpPlan, body: ReturnType<typeof moveRequest>) {
  const receipt = object(await request('/api/job-cards/' + encodeURIComponent(plan.id) + '/bring-forward', json('POST', body)));
  const ref = cycle(receipt.visitCycle);
  const previous = instant(receipt.previousScheduledAt);
  const previousEnd = instant(receipt.previousScheduledEndsAt);
  const start = instant(receipt.scheduledAt);
  const end = instant(receipt.scheduledEndsAt);
  // A malformed success may still have committed. Retain the original attempt.
  if (receipt.jobCardId !== plan.id || positive(receipt.jobCardVersion) !== body.expectedVersion + 1
    || ref?.id !== plan.visitCycle?.id || ref?.version !== plan.visitCycle?.version
    || Date.parse(previous) !== Date.parse(plan.scheduledAt!)
    || Date.parse(previousEnd) !== Date.parse(plan.scheduledEndsAt!)
    || Date.parse(start) !== Date.parse(body.scheduledAt)
    || Date.parse(end) - Date.parse(start) !== Date.parse(previousEnd) - Date.parse(previous)) invalid();
  return { previous, start, end };
}
