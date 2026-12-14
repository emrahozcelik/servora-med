export type NotificationViewer = Readonly<{
  organizationId: string;
  userId: string;
}>;

export const NOTIFICATION_KINDS = [
  'job.assigned',
  'job.reassigned',
  'job.awaiting_approval',
  'job.approved',
  'job.revision_requested',
  'job.cancelled',
  'job.invalidated',
  'job.note_added',
  'job.submission_reminder',
  'job.submission_auto_reminder',
  'job.submission_auto_escalation',
  'job.change_requested',
  'job.change_request_resolved',
  'job.acceptance_reminder',
  'job.assignment_declined',
  'job.acceptance_expired',
  // OVR-6: quiet-hours-gated automatic lateness alerts (start reminder,
  // approval-wait alert, unaccepted past-start alert).
  'job.start_reminder',
  'job.approval_wait_alert',
  'job.pending_acceptance_alert',
  // V3-FIX-01/02: the outcome review conversation. A request is addressed to
  // the assigned staff member; a negative answer is addressed to management
  // because a human must decide it.
  'job.outcome_review_requested',
  'job.outcome_review_answered',
  'calendar.assigned',
  'calendar.rescheduled',
  'calendar.cancelled',
  'calendar.reminder',
  'message.received',
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_ENTITY_TYPES = [
  'job-card',
  'calendar-event',
  'conversation',
] as const;

export type NotificationEntityType = (typeof NOTIFICATION_ENTITY_TYPES)[number];

export type NotificationRecord = Readonly<{
  id: string;
  organizationId: string;
  recipientUserId: string;
  sourceRealtimeEventId: bigint;
  kind: NotificationKind;
  entityType: NotificationEntityType;
  entityId: string;
  outcomeJobType?: string | null;
  outcomeRetracted?: boolean;
  createdAt: Date;
  readAt: Date | null;
}>;

export type NotificationCursor = Readonly<{
  createdAt: Date;
  id: string;
}>;

export type NotificationPage = Readonly<{
  items: readonly NotificationRecord[];
  nextCursor: NotificationCursor | null;
}>;

export type NotificationDraft = Readonly<{
  recipientUserId: string;
  kind: NotificationKind;
  entityType: NotificationEntityType;
  entityId: string;
}>;

export type NotificationAppendInput = Readonly<{
  organizationId: string;
  sourceRealtimeEventId: bigint;
  createdAt: Date;
  drafts: readonly NotificationDraft[];
}>;
