import { AppError } from '../../errors/index.js';
import { isFollowUpVisit } from './follow-up-policy.js';
import { hasValidPlannedInterval } from './job-card-duration.js';
import type { JobCardTransaction } from './repository.js';
import type { JobCard, JobCardActor } from './types.js';
import { isoInstant, requireActionId, uuidString, validation } from './validation.js';

export const BRING_FORWARD_OPERATION = 'FOLLOW_UP_BRING_FORWARD';

function exact(value: unknown, keys: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !keys.includes(key))) throw validation('body');
  return value as Record<string, unknown>;
}

function version(value: unknown, field: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw validation(field);
  return value;
}

export function parseBringForward(body: unknown) {
  const input = exact(body, ['clientActionId', 'expectedVersion', 'customerId', 'type', 'engagementKind',
    'scheduledAt', 'expectedVisitCycle']);
  if (input.type !== 'SALES_MEETING' || input.engagementKind !== 'FOLLOW_UP') {
    throw new AppError('INCOMPATIBLE_FOLLOW_UP_TYPE', 400,
      'Bu takip yalnız takip görüşmesi olarak öne alınabilir. Farklı ihtiyaç için ayrı iş oluşturun.');
  }
  const cycle = input.expectedVisitCycle === null ? null : exact(input.expectedVisitCycle, ['id', 'version']);
  return {
    clientActionId: requireActionId(input.clientActionId),
    expectedVersion: version(input.expectedVersion, 'expectedVersion'),
    customerId: uuidString(input.customerId, 'customerId').toLowerCase(),
    scheduledAt: isoInstant(input.scheduledAt, 'scheduledAt'),
    expectedVisitCycle: cycle && {
      id: uuidString(cycle.id, 'expectedVisitCycle').toLowerCase(),
      version: version(cycle.version, 'expectedVisitCycle'),
    },
  };
}

export type BringForward = ReturnType<typeof parseBringForward>;

export function assertVisibleFollowUp(actor: JobCardActor, job: JobCard | null): asserts job is JobCard {
  if (!job || !isFollowUpVisit(job) || (actor.role === 'STAFF' && actor.id !== job.assignedTo)) {
    throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
  }
}

// Called only after the scheduling users, customer references and card are locked.
export async function checkBringForward(tx: JobCardTransaction, job: JobCard, move: BringForward,
  now: Date, windowEnabled: boolean) {
  const conflict = () => new AppError('VERSION_CONFLICT', 409, 'Takip planı değişti. Kartı yenileyin.');
  if (!tx.lockVisitForMove || job.customerId !== move.customerId
    || !['NEW', 'ACCEPTED'].includes(job.status) || job.retrospectiveRecordedAt
    || !hasValidPlannedInterval(job.type, job.scheduledAt, job.scheduledEndsAt)) throw conflict();
  const visit = await tx.lockVisitForMove(job);
  if (visit.source === 'HISTORICAL_MEMBER' || visit.target?.id !== move.expectedVisitCycle?.id
    || visit.target?.version !== move.expectedVisitCycle?.version) throw conflict();
  if (Date.parse(move.scheduledAt) <= now.valueOf() || Date.parse(move.scheduledAt) >= Date.parse(job.scheduledAt!)) {
    throw new AppError('INVALID_FOLLOW_UP_TIME', 409, 'Mevcut plandan daha erken, gelecekte bir saat seçin.');
  }
  const instants = await tx.getJobLifecycleInstants(job.organizationId, job.id);
  if (instants.startedAt || (job.status === 'ACCEPTED') !== !!instants.acceptedAt
    || await tx.getOpenChangeRequest(job.organizationId, job.id)) throw conflict();
  const details = await tx.getSubmissionMeetingDetails(job.organizationId, job.id);
  if (details?.meetingAt || details?.outcome || details?.draft) throw conflict();
  const offer = await tx.getLatestAssignmentOfferForResponse(job.organizationId, job.id, now);
  if (offer && (!windowEnabled || offer.assigneeUserId !== job.assignedTo
    || (job.status === 'NEW'
      ? offer.state !== 'OPEN' || !offer.acceptanceOnTime || offer.urgentReason !== null
      : offer.state !== 'ACCEPTED'))) throw conflict();
  return { source: visit.source, renewOffer: offer?.state === 'OPEN' };
}
