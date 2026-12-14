import type { JobCardActivityEvent } from '../job-cards/types.js';

import type { NotificationDraft } from './types.js';

type ManagementRecipient = Readonly<{
  id: string;
  role: 'ADMIN' | 'MANAGER';
  isActive: boolean;
}>;

type JobCardNotificationPolicyInput = Readonly<{
  event: JobCardActivityEvent;
  actorUserId: string | null;
  afterAssigneeId: string;
  jobCardId: string;
  managementRecipients: readonly ManagementRecipient[];
}>;

function draft(
  recipientUserId: string,
  kind: NotificationDraft['kind'],
  jobCardId: string,
): NotificationDraft {
  return { recipientUserId, kind, entityType: 'job-card', entityId: jobCardId };
}

function excludingActor(
  recipientUserIds: readonly string[],
  actorUserId: string | null,
): readonly string[] {
  return [...new Set(recipientUserIds)].filter((userId) => userId !== actorUserId);
}

export function createJobCardNotificationDrafts(
  input: JobCardNotificationPolicyInput,
): readonly NotificationDraft[] {
  const assignedKinds: Partial<Record<JobCardActivityEvent, NotificationDraft['kind']>> = {
    JOB_CREATED: 'job.assigned',
    JOB_ASSIGNED: 'job.reassigned',
    JOB_APPROVED: 'job.approved',
    JOB_REVISION_REQUESTED: 'job.revision_requested',
    JOB_CANCELLED: 'job.cancelled',
    JOB_INVALIDATED: 'job.invalidated',
    // JOB-010 release 2b: the automatic pre-deadline nudge is addressed to the
    // assignee only and sent once per offer (durable delivery state).
    JOB_ASSIGNMENT_REMINDER_SENT: 'job.acceptance_reminder',
    // V3-FIX-01: the manager asked the assignee for the delivery/meeting
    // result. The card stays open; answering it is the next step.
    JOB_OUTCOME_REVIEW_REQUESTED: 'job.outcome_review_requested',
  };
  const kind = assignedKinds[input.event];
  if (kind) {
    return excludingActor([input.afterAssigneeId], input.actorUserId)
      .map((recipientUserId) => draft(recipientUserId, kind, input.jobCardId));
  }

  // JOB-010 release 2a (D1): a Staff change/termination request is addressed
  // to every active MANAGER/ADMIN (the same recipient query as the OVR-4
  // escalation), because a human must decide it.
  // JOB-010 release 2b: a declined/released offer and an expired acceptance
  // are management decisions too — nobody else can recover the commitment.
  const managementKinds: Partial<Record<JobCardActivityEvent, NotificationDraft['kind']>> = {
    JOB_CHANGE_REQUESTED: 'job.change_requested',
    JOB_ASSIGNMENT_DECLINED: 'job.assignment_declined',
    JOB_ASSIGNMENT_RELEASED: 'job.assignment_declined',
    JOB_ASSIGNMENT_OFFER_EXPIRED: 'job.acceptance_expired',
    // V3-FIX-02: a negative staff answer is a manager decision. Nobody else can
    // close the review or return the card to an ordinary decision.
    JOB_OUTCOME_REVIEW_ANSWERED: 'job.outcome_review_answered',
  };
  const managementKind = managementKinds[input.event];
  if (managementKind) {
    return excludingActor(
      input.managementRecipients.filter((recipient) => recipient.isActive)
        .map((recipient) => recipient.id),
      input.actorUserId,
    ).map((recipientUserId) => draft(recipientUserId, managementKind, input.jobCardId));
  }

  if (input.event !== 'JOB_SUBMITTED_FOR_APPROVAL') return [];
  return excludingActor(
    input.managementRecipients.filter((recipient) => recipient.isActive).map((recipient) => recipient.id),
    input.actorUserId,
  ).map((recipientUserId) => draft(recipientUserId, 'job.awaiting_approval', input.jobCardId));
}

export type NoteAddedNotificationInput = Readonly<{
  actorUserId: string;
  assigneeId: string;
  jobCardId: string;
  managementRecipients: readonly ManagementRecipient[];
}>;

export function createNoteAddedNotificationDrafts(
  input: NoteAddedNotificationInput,
): readonly NotificationDraft[] {
  const recipientIds = new Set(input.managementRecipients
    .filter((r) => r.isActive)
    .map((r) => r.id));
  recipientIds.add(input.assigneeId);
  recipientIds.delete(input.actorUserId);
  return [...recipientIds].map((recipientUserId) =>
    draft(recipientUserId, 'job.note_added', input.jobCardId),
  );
}
