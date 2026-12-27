import { ApiError, boolean, json, nullableString, number, object, request, string, type CurrentUser } from '../services/api';
import { ACTIVE_JOB_CARD_STATUSES } from './jobs-api';

const sources = ['ROUTINE_ROOT', 'ACTIVE_MEMBER', 'NON_ROUTINE', 'HISTORICAL_MEMBER', 'UNKNOWN_LEGACY'] as const;
type Actor = Pick<CurrentUser, 'organizationId' | 'id'>;

function invalid(): never {
  throw new ApiError(0, 'INVALID_RESPONSE', 'Ziyaret bilgileri doğrulanamadı.');
}

function uuid(value: unknown) {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(value) ? value : invalid();
}

function version(value: unknown) {
  const n = number(value, 'version');
  return Number.isSafeInteger(n) && n > 0 ? n : invalid();
}

function time(value: unknown) {
  if (value === null) return null;
  const instant = string(value, 'scheduledAt');
  return Number.isFinite(Date.parse(instant)) ? instant : invalid();
}

function plan(value: unknown, actor: Actor, customerId: string) {
  const row = object(value);
  if (row.organizationId !== actor.organizationId || row.customerId !== customerId || row.type !== 'SALES_MEETING') invalid();
  const source = sources.find(s => s === row.source) ?? invalid();
  const status = ACTIVE_JOB_CARD_STATUSES.find(s => s === row.status) ?? invalid();
  const ref = row.visitCycle === null ? null : object(row.visitCycle);
  if ((source === 'ACTIVE_MEMBER') !== !!ref) invalid();
  const start = time(row.scheduledAt);
  const end = time(row.scheduledEndsAt);
  if (end && (!start || Date.parse(end) <= Date.parse(start))) invalid();
  return {
    id: uuid(row.id), version: version(row.version), title: string(row.title, 'title'),
    purpose: nullableString(row.purpose, 'purpose'), status, source, start, end,
    assignedTo: row.assignedTo === null ? null : uuid(row.assignedTo),
    cycle: ref && { id: uuid(ref.id), version: version(ref.version) },
  };
}

const path = (id: string) => '/api/job-cards/customers/' + encodeURIComponent(id) + '/routine-start';

export async function readRoutineReview(actor: Actor, customerId: string, signal: AbortSignal) {
  const response = object(await request(path(customerId), { signal, cache: 'no-store' }));
  const reviewId = string(response.reviewId, 'reviewId');
  if (!/^[0-9a-f]{64}$/.test(reviewId) || !Array.isArray(response.plans)) invalid();
  const plans = response.plans.map(item => plan(item, actor, customerId));
  if (new Set(plans.map(p => p.id)).size !== plans.length) invalid();
  return { reviewId, plans, canPlan: response.routineStartVersion === 2, hasLegacyHistory: boolean(response.hasLegacyHistory, 'hasLegacyHistory') };
}

export type RoutineReview = Awaited<ReturnType<typeof readRoutineReview>>;
export type RoutineCommand = {
  clientActionId: string; reviewId: string; assignedTo: string; purpose: string;
  scheduledAt: string; commandVersion: 2;
};

export async function startRoutine(actor: Actor, customerId: string, review: RoutineReview, command: RoutineCommand) {
  if (!review.canPlan || command.reviewId !== review.reviewId) invalid();
  const receipt = object(await request(path(customerId), json('POST', command)));
  // A replay describes the original creation, even if this card has since moved.
  if (receipt.actorId !== actor.id || receipt.customerId !== customerId || receipt.source !== 'ROUTINE_ROOT'
    || 'reason' in receipt || 'confirmIndependent' in receipt
    || Object.entries(command).some(([key, value]) => receipt[key] !== value)) invalid();
  const id = uuid(receipt.jobCardId);
  if (review.plans.some(p => p.id === id)) invalid();
  return id;
}
