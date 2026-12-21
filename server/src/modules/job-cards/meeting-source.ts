import { AppError } from '../../errors/index.js';
import { ACTIVE_JOB_CARD_STATUSES, JOB_CARD_ENGAGEMENT_KINDS, type JobCard } from './types.js';
import type { MeetingSource } from './meeting-submission.js';

// ENG-B.1 §2. This is a projection of verified server records, never request
// data. The reader owns authorization, command/activity joins and locking.
// Absence of the projection is not evidence that a card predates the writer.
export type Visit = Pick<JobCard, 'organizationId' | 'id' | 'customerId' | 'type' |
  'engagementKind' | 'sourceJobCardId' | 'status'>;
type Creation = Omit<Visit, 'status'> & {
  version: 1;
  activityId: string;
  kind: 'ROUTINE_START' | 'NON_ROUTINE' | 'APPROVAL_CHILD' | 'REPLACEMENT';
};

type Member = {
  creation: Creation;
  cycleId: string;
  previousId: string | null;
  // The authorized APPROVE or CANCEL activity links the two cards.
  transition: { kind: 'APPROVE' | 'CANCEL'; activityId: string; from: string; to: string } | null;
};

type Cycle = {
  id: string;
  organizationId: string;
  customerId: string;
  rootId: string;
  version: number;
  members: readonly Member[]; // complete, in predecessor order
} & ({ state: 'ACTIVE'; currentId: string; currentStatus: Visit['status']; endActivityId: null }
  | { state: 'ENDED'; currentId: null; currentStatus: null; endActivityId: string });

export type MeetingSourceEvidence =
  | { origin: 'UNMARKED'; creation: null; cycleId: null; cycle: null }
  | { origin: 'MARKED'; creation: Creation; cycleId: string | null; cycle: Cycle | null };

function corrupt(): never {
  throw new AppError('MEETING_SOURCE_INTEGRITY_VIOLATION', 500, 'Görüşme kaynağı doğrulanamadı.');
}

// PostgreSQL emits canonical lowercase identifiers.
function uuid(value: unknown) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)) corrupt();
}

function validateCreation(record: Creation, job: Visit) {
  if (!record || record.version !== 1 || record.type !== 'SALES_MEETING'
    || record.organizationId !== job.organizationId || record.customerId !== job.customerId
    || !record.engagementKind || !JOB_CARD_ENGAGEMENT_KINDS.includes(record.engagementKind)) corrupt();
  for (const id of [record.id, record.activityId, record.organizationId, record.customerId]) uuid(id);
  if (record.sourceJobCardId !== null) uuid(record.sourceJobCardId);
  if (record.sourceJobCardId === record.id) corrupt();
  if (record.kind === 'ROUTINE_START' && (record.sourceJobCardId !== null
    || !['CUSTOMER_VISIT', 'FOLLOW_UP'].includes(record.engagementKind))) corrupt();
}

export function classifyMeetingSource(job: Visit, proof: MeetingSourceEvidence): ReturnType<MeetingSource> {
  if (job.type !== 'SALES_MEETING' || !proof) corrupt();
  const { creation, cycle } = proof;
  // A lost membership join must not demote an established root to a
  // pre-cycle start. cycleId is the independent continuity reference.
  if (proof.cycleId !== (cycle?.id ?? null)) corrupt();
  if (proof.origin === 'UNMARKED' && creation === null && cycle === null) return 'UNKNOWN_LEGACY';
  if (proof.origin !== 'MARKED' || !creation) corrupt();
  validateCreation(creation, job);
  if (creation.id !== job.id || creation.engagementKind !== job.engagementKind
    || creation.sourceJobCardId !== job.sourceJobCardId) corrupt();
  if (cycle === null) {
    if (creation.kind === 'ROUTINE_START') return 'ROUTINE_ROOT';
    if (creation.kind === 'NON_ROUTINE') return 'NON_ROUTINE';
    return corrupt();
  }

  if (!cycle || cycle.organizationId !== job.organizationId || cycle.customerId !== job.customerId
    || !Number.isSafeInteger(cycle.version) || cycle.version < 1 || !Array.isArray(cycle.members)) corrupt();
  uuid(cycle.id);
  const seen = new Set<string>();
  const activities = new Set<string>();
  let previous: Creation | undefined;
  for (const member of cycle.members) {
    if (!member || member.cycleId !== cycle.id) corrupt();
    const { creation: card, transition } = member;
    validateCreation(card, job);
    if (seen.has(card.id) || activities.has(card.activityId)) corrupt();
    seen.add(card.id);
    activities.add(card.activityId);
    if (card.id === job.id && (card.activityId !== creation.activityId || card.kind !== creation.kind
      || card.engagementKind !== job.engagementKind || card.sourceJobCardId !== job.sourceJobCardId)) corrupt();
    if (!previous) {
      if (card.id !== cycle.rootId || card.kind !== 'ROUTINE_START'
        || member.previousId !== null || transition !== null) corrupt();
    } else {
      if (!transition || member.previousId !== previous.id || transition.from !== previous.id
        || transition.to !== card.id || card.engagementKind !== 'FOLLOW_UP') corrupt();
      uuid(transition.activityId);
      if (activities.has(transition.activityId)) corrupt();
      activities.add(transition.activityId);
      if (card.kind === 'APPROVAL_CHILD') {
        if (transition.kind !== 'APPROVE' || card.sourceJobCardId !== previous.id) corrupt();
      } else if (card.kind !== 'REPLACEMENT' || transition.kind !== 'CANCEL'
        || previous.engagementKind !== 'FOLLOW_UP' || card.sourceJobCardId !== previous.sourceJobCardId) corrupt();
    }
    previous = card;
  }
  if (!previous || !seen.has(job.id)) corrupt();
  if (cycle.state === 'ENDED') {
    if (cycle.currentId !== null || cycle.currentStatus !== null || activities.has(cycle.endActivityId)) corrupt();
    uuid(cycle.endActivityId);
    return 'HISTORICAL_MEMBER';
  }
  // The reader must project the tip status with the chain even when
  // reading an older member. Never infer it from the queried card.
  if (cycle.state !== 'ACTIVE' || cycle.currentId !== previous.id || cycle.endActivityId !== null
    || !ACTIVE_JOB_CARD_STATUSES.some(status => status === cycle.currentStatus)) corrupt();
  if (cycle.currentId !== job.id) return 'HISTORICAL_MEMBER';
  if (cycle.currentStatus !== job.status) corrupt();
  return 'ACTIVE_MEMBER';
}

export type MeetingSourceReader = (job: JobCard) => MeetingSourceEvidence;

export function meetingSourceFrom(read: MeetingSourceReader): MeetingSource {
  return job => classifyMeetingSource(job, read(job));
}
