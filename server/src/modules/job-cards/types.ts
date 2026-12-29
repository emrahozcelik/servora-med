import type { MeetingTypedState } from './meeting-history-reader.js';
import type { JobRecoveryRisk } from './recovery-risk-policy.js';
import type { UserRole } from '../auth/types.js';
import type { JobActionLocationComparison } from './location-types.js';
import type {
  OverdueAccountableRole,
  OverdueAccountableSource,
  OverdueIncidentDelayType,
  OverdueIncidentEndReason,
  OverdueIncidentSource,
} from './overdue-incidents.js';

export const JOB_CARD_STATUSES = [
  'NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL',
  'REVISION_REQUESTED', 'COMPLETED', 'CANCELLED', 'INVALIDATED',
] as const;
export type JobCardStatus = (typeof JOB_CARD_STATUSES)[number];
export const JOB_CARD_INVALIDATION_REASON_CODES = [
  'DUPLICATE', 'WRONG_CUSTOMER', 'CREATED_BY_MISTAKE', 'TRAINING_OR_TEST_RECORD', 'OTHER',
] as const;
export type JobCardInvalidationReasonCode = (typeof JOB_CARD_INVALIDATION_REASON_CODES)[number];
export const OPEN_WORK_STATUSES = ['NEW', 'ACCEPTED', 'IN_PROGRESS'] as const satisfies readonly JobCardStatus[];
export const ACTIVE_JOB_CARD_STATUSES = [
  ...OPEN_WORK_STATUSES, 'WAITING_APPROVAL', 'REVISION_REQUESTED',
] as const satisfies readonly JobCardStatus[];
export const TERMINAL_JOB_CARD_STATUSES = [
  'COMPLETED', 'CANCELLED', 'INVALIDATED',
] as const satisfies readonly JobCardStatus[];
export function isOperationallyValidJobCard(status: JobCardStatus): boolean {
  return status !== 'INVALIDATED';
}
export const JOB_CARD_TYPES = ['PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING', 'WEEKLY_REPORT', 'SALE'] as const;
export type JobCardType = (typeof JOB_CARD_TYPES)[number];

export const JOB_CARD_ENGAGEMENT_KINDS = [
  'SALES_MEETING',
  'CUSTOMER_VISIT',
  'PRODUCT_DEMO',
  'TRAINING',
  'FOLLOW_UP',
  'OTHER',
] as const;
export type JobCardEngagementKind = (typeof JOB_CARD_ENGAGEMENT_KINDS)[number];

/** JOB-009: why a cancelled follow-up visit ends the customer's visit cycle. */
export const FOLLOW_UP_CYCLE_END_REASONS = [
  'NOT_INTERESTED',
  'WORKS_WITH_COMPETITOR',
  'CUSTOMER_INACTIVE',
  'DUPLICATE_RECORD',
  'OTHER',
] as const;
export type FollowUpCycleEndReason = (typeof FOLLOW_UP_CYCLE_END_REASONS)[number];

export const MEETING_OUTCOMES = [
  'POSITIVE', 'FOLLOW_UP_REQUIRED', 'NO_DECISION', 'NOT_INTERESTED',
] as const;
export type MeetingOutcome = (typeof MEETING_OUTCOMES)[number];

export const UNSUCCESSFUL_VISIT_REASON_CODES = [
  'CONTACT_NOT_AVAILABLE',
  'CONTACT_BUSY',
  'CUSTOMER_UNREACHABLE',
  'REQUESTED_LATER',
  'OTHER',
] as const;
export type UnsuccessfulVisitReasonCode = (typeof UNSUCCESSFUL_VISIT_REASON_CODES)[number];

/**
 * JOB-010 release 2a (D1): a Staff change/termination request never changes
 * the JobCard. These codes carry the operational reason; the free text stays
 * mandatory so a code alone is never the whole story.
 */
export const JOB_CHANGE_REQUEST_REASON_CODES = [
  'CUSTOMER_CHANGED_MIND',
  'CUSTOMER_POSTPONED',
  'CUSTOMER_ABSENT',
  'WRONG_PRODUCT',
  'MISSING_STOCK_OR_EQUIPMENT',
  'VISIT_NOT_POSSIBLE',
  'OTHER',
] as const;
export type JobChangeRequestReasonCode = (typeof JOB_CHANGE_REQUEST_REASON_CODES)[number];

/** Every close fact a request can carry; CANCELLED/SUPERSEDED are not decisions. */
export const JOB_CHANGE_REQUEST_RESOLUTIONS = [
  'CANCELLED',
  'CORRECTED',
  'RESCHEDULED',
  'LINKED_JOB_CREATED',
  'REJECTED',
  'SUPERSEDED',
  'ACKNOWLEDGED_ONLY',
  'MEETING_HELD',
] as const;
export type JobChangeRequestResolution = (typeof JOB_CHANGE_REQUEST_RESOLUTIONS)[number];

/** The subset the management resolve command accepts (other paths own the rest). */
export const JOB_CHANGE_REQUEST_DECISIONS = [
  'CORRECTED',
  'RESCHEDULED',
  'LINKED_JOB_CREATED',
  'REJECTED',
  'ACKNOWLEDGED_ONLY',
  'MEETING_HELD',
] as const;
export type JobChangeRequestDecision = (typeof JOB_CHANGE_REQUEST_DECISIONS)[number];

/**
 * JOB-010 release 2b: one durable "please take this job by then" record.
 * A job may have many offers over time but only one is OPEN; closed offers
 * are append-only history.
 */
export const JOB_ASSIGNMENT_OFFER_OPENED_REASONS = [
  'CREATE',
  'REASSIGN',
  'RESCHEDULE',
  'FOLLOW_UP_CREATE',
  'APPROVE_FOLLOW_UP',
  'CANCEL_REPLACEMENT',
  'OFFBOARDING_TRANSFER',
  'REOFFER',
  // SALE-002 §5.4: the delivery the manager opens while approving a sale.
  'SALE_APPROVAL',
  // SALE-003.1C §4.2: the delivery attempt a manager opens from the continuity
  // surface (migration 078 already widened the DB vocabulary).
  'SALE_DELIVERY_ATTEMPT',
  // JOB-012: management confirmed the time the Staff member proposed; the new
  // offer is recorded directly in `ACCEPTED` (the proposer accepted by
  // proposing), so no second Staff acceptance is asked for.
  'PROPOSAL_ACCEPTED',
] as const;
export type JobAssignmentOfferOpenedReason =
  (typeof JOB_ASSIGNMENT_OFFER_OPENED_REASONS)[number];

export const JOB_ASSIGNMENT_OFFER_STATES = [
  'OPEN',
  'ACCEPTED',
  'DECLINED',
  'RELEASED',
  'EXPIRED',
  'WITHDRAWN',
] as const;
export type JobAssignmentOfferState = (typeof JOB_ASSIGNMENT_OFFER_STATES)[number];

/** Why an offer is shown to management as "customer time at risk". */
export const JOB_ASSIGNMENT_OFFER_URGENT_REASONS = [
  'SHORT_NOTICE',
  'START_PASSED',
] as const;
export type JobAssignmentOfferUrgentReason =
  (typeof JOB_ASSIGNMENT_OFFER_URGENT_REASONS)[number];

/** JOB-010 §3: a management acknowledgement for an already-started plan. */
export const JOB_ASSIGNMENT_OFFER_ACK_CODES = [
  'CUSTOMER_CONFIRMED_LATER_TIME',
  'CUSTOMER_WAITING',
  'OTHER',
] as const;
export type JobAssignmentOfferAckCode = (typeof JOB_ASSIGNMENT_OFFER_ACK_CODES)[number];

/**
 * JOB-010 §5: the original Staff decline/release reason codes (Q5). A legacy
 * answer (no typed suggestion) still accepts exactly these five.
 */
export const JOB_ASSIGNMENT_OFFER_LEGACY_DECLINE_REASON_CODES = [
  'SCHEDULE_CONFLICT',
  'ON_LEAVE',
  'TOO_FAR',
  'MISSING_STOCK_OR_EQUIPMENT',
  'OTHER',
] as const;

/**
 * RESCUE-002: Staff decline/release reason codes. The three new codes are
 * appended after the original five so no existing value is renamed or
 * reordered. UI display order is owned by the web label map.
 */
export const JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES = [
  ...JOB_ASSIGNMENT_OFFER_LEGACY_DECLINE_REASON_CODES,
  'OUT_OF_TOWN',
  'CUSTOMER_POSTPONED',
  'WRONG_PRODUCT',
] as const;
export type JobAssignmentOfferDeclineReasonCode =
  (typeof JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES)[number];

/**
 * RESCUE-002: the typed solution a decline/release answer proposes to
 * management. A suggestion never authorizes a mutation; management decides.
 */
export const JOB_ASSIGNMENT_OFFER_SUGGESTED_SOLUTIONS = [
  'RESCHEDULE_SELF',
  'REASSIGN',
  'CORRECT_DETAILS',
  'CANCEL_REQUEST',
  'MANAGEMENT_DECIDES',
] as const;
export type JobAssignmentOfferSuggestedSolution =
  (typeof JOB_ASSIGNMENT_OFFER_SUGGESTED_SOLUTIONS)[number];

/** JOB-010 §3: every management/system producer that takes an offer back. */
export const JOB_ASSIGNMENT_OFFER_WITHDRAW_REASON_CODES = [
  'REASSIGNED',
  'RESCHEDULED',
  'CANCELLED',
  'INVALIDATED',
  'OFFBOARDING_TRANSFER',
  'PLANNED_WINDOW_PASSED',
] as const;
export type JobAssignmentOfferWithdrawReasonCode =
  (typeof JOB_ASSIGNMENT_OFFER_WITHDRAW_REASON_CODES)[number];

/** Latest offer projected on the job detail (management and assignee). */
export type JobAssignmentOfferView = {
  id: string;
  state: JobAssignmentOfferState;
  acceptanceDueAt: string;
  openedAt: string;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  assignee: { id: string; name: string | null };
  /** The persisted close instant; null while `OPEN`. */
  closedAt: string | null;
  /**
   * The persisted close reason code: a decline/release code for `DECLINED` /
   * `RELEASED`, a withdraw code for `WITHDRAWN`, null for `ACCEPTED` and for
   * an `EXPIRED` close without a reason.
   */
  closeReason: string | null;
  closeText: string | null;
  /**
   * JOB-012: the time the answering Staff member proposed when the suggestion
   * is `RESCHEDULE_SELF`, or null. It is private to management and the
   * answering member (JOB-012 item 5); any other Staff viewer sees null. The
   * end is derived at read time from the job's planned duration, never stored.
   */
  proposedScheduledAt: string | null;
  proposedScheduledEndsAt: string | null;
  /**
   * RESCUE-002: the typed solution the answer proposes, or null. Null also
   * covers a legacy answer and a Staff viewer who did not answer this offer
   * (JOB-013 item 5).
   */
  suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
  /** JOB-012: set once, when management confirmed the proposal. */
  proposalAcceptedAt: string | null;
};

/**
 * RESCUE-004/D2: signed millisecond distances from the same `evaluatedAt` to
 * each persisted boundary that the enclosing projection already carries.
 * Positive means time remaining, negative means elapsed, zero is the exact
 * boundary. `null` means absent, inapplicable, malformed or unsafe. These are
 * time facts only: no permission, urgency rank or threshold is derived here.
 */
export type JobRecoveryTimingDurations = {
  /**
   * The visible latest offer's `acceptanceDueAt` while that offer is `OPEN` or
   * `EXPIRED` (including an `OPEN` offer the read presents as expired). Null
   * for an answered or withdrawn offer, which has no response deadline left to
   * count, and for no offer at all.
   */
  assignmentResponseDeadlineDeltaMs: number | null;
  /** Planned start minus `evaluatedAt`; null when the bound is absent/unknown. */
  scheduledStartDeltaMs: number | null;
  /** Planned end minus `evaluatedAt`; null for a START_ONLY or unknown bound. */
  scheduledEndDeltaMs: number | null;
};

/**
 * RESCUE-004/D1: server-derived recovery timing facts carried by the job
 * detail (and every detail-shaped response). Time only: `VALID` never means
 * "may accept" — permissions, eligibility and occupancy keep their own
 * authorities.
 */
export type JobRecoveryTiming = {
  /** The single request instant the enclosing detail projection used. */
  evaluatedAt: string;
  /**
   * A visible, pending JOB-012 proposal: `VALID` strictly before its proposed
   * start, `EXPIRED` at or after it. `NONE` when there is no proposal, it was
   * already accepted, or the viewer cannot see the answer.
   */
  proposalStatus: 'NONE' | 'VALID' | 'EXPIRED';
  /** Planned start reached at `evaluatedAt` (inclusive), or null if absent. */
  scheduledStartPassed: boolean | null;
  /** Planned end reached at `evaluatedAt` (inclusive), or null if absent. */
  scheduledEndPassed: boolean | null;
  /** RESCUE-004/D2: signed distances from the same `evaluatedAt`. */
  durations: JobRecoveryTimingDurations;
};

/** Latest offer fact carried by the list/board/follow-up projections. */
export type JobAssignmentOfferSummary = {
  state: JobAssignmentOfferState;
  acceptanceDueAt: string;
  /** JOB-010 §5: only the assignee the offer was addressed to may answer it. */
  assigneeUserId: string;
};

export type PastStartAcknowledgementInput = {
  code: JobAssignmentOfferAckCode;
  text: string;
};

export const ASSIGNMENT_DECISION_FIELDS = [
  'clientActionId', 'expectedVersion', 'reasonCode', 'reasonText',
  // RESCUE-002: the typed solution the answer proposes to management.
  'suggestedSolution',
  // JOB-012: the alternative time a RESCHEDULE_SELF answer proposes.
  'proposedScheduledAt',
] as const satisfies readonly (keyof AssignmentOfferDecisionInput)[];

/** JOB-010 §5: Staff decline / release body, hashed like a lifecycle command. */
export type AssignmentOfferDecisionInput = {
  clientActionId: string;
  expectedVersion: number;
  reasonCode: JobAssignmentOfferDeclineReasonCode;
  reasonText: string;
  /**
   * RESCUE-002: the typed solution the answer proposes. When present, a time is
   * required only with `RESCHEDULE_SELF` and forbidden with every other
   * suggestion. When absent/null (legacy), only the original five reasons are
   * accepted and `SCHEDULE_CONFLICT` still requires a time.
   */
  suggestedSolution?: JobAssignmentOfferSuggestedSolution | null;
  /**
   * JOB-012: the alternative time a `RESCHEDULE_SELF` answer proposes (or, on
   * the legacy path, a `SCHEDULE_CONFLICT` answer). Always in the future.
   * Management confirms it explicitly.
   */
  proposedScheduledAt?: string | null;
};

export const ASSIGNMENT_REOFFER_FIELDS = [
  'clientActionId', 'expectedVersion', 'pastStartAcknowledgement',
] as const satisfies readonly (keyof ReofferAssignmentInput)[];

export type ReofferAssignmentInput = {
  clientActionId: string;
  expectedVersion: number;
  pastStartAcknowledgement?: PastStartAcknowledgementInput | null;
};

export type ReofferAssignmentReceipt = {
  jobCardId: string;
  offerId: string;
  acceptanceDueAt: string;
  urgentReason: JobAssignmentOfferUrgentReason | null;
};

export const ASSIGNMENT_ACCEPT_PROPOSAL_FIELDS = [
  'clientActionId', 'expectedVersion', 'offerId',
] as const satisfies readonly (keyof AcceptAssignmentProposalInput)[];

/** JOB-012: management confirms the time the Staff member proposed. */
export type AcceptAssignmentProposalInput = {
  clientActionId: string;
  expectedVersion: number;
  /** The declined/released offer that carries the proposal. */
  offerId: string;
};

/**
 * JOB-012: the confirmed interval. `offerId` is the new `PROPOSAL_ACCEPTED`
 * offer created in state `ACCEPTED`; the confirmed proposal offer is the
 * request's own `offerId`.
 */
export type AcceptAssignmentProposalReceipt = {
  jobCardId: string;
  offerId: string;
  scheduledAt: string;
  scheduledEndsAt: string;
};

/** One row of the management "needs action" assignment list, oldest first. */
export type NeedsActionAssignmentOfferItem = {
  jobCardId: string;
  jobTitle: string;
  jobType: JobCardType;
  offerId: string;
  state: JobAssignmentOfferState;
  closeReason: string | null;
  closeText: string | null;
  acceptanceDueAt: string;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  scheduledAt: string | null;
  /** JOB-012: the pending Staff proposal, or null. */
  proposedScheduledAt: string | null;
  assignee: { id: string; name: string | null };
  customer: { id: string; name: string } | null;
  jobPath: string;
};

/**
 * RESCUE-004/B: whether an active assignable Staff member is free at the job's
 * stored customer appointment. Occupancy is the canonical SCH-001 definition
 * (including the optional Calendar contribution and the RESCUE-004/A released
 * reservation); the conflicting record itself is never exposed.
 */
export const RECOVERY_STAFF_CANDIDATE_AVAILABILITIES = [
  'AVAILABLE',
  'CALENDAR_CONFLICT',
] as const;
export type RecoveryStaffCandidateAvailability =
  (typeof RECOVERY_STAFF_CANDIDATE_AVAILABILITIES)[number];

export type RecoveryStaffCandidate = {
  id: string;
  name: string;
  availability: RecoveryStaffCandidateAvailability;
};

/**
 * RESCUE-004/B fixed-appointment candidate preview. Preview-only: the existing
 * version-checked PATCH (or a later recovery command) stays authoritative.
 */
export type RecoveryStaffCandidatesResponse = {
  jobCardId: string;
  jobVersion: number;
  scheduledAt: string;
  scheduledEndsAt: string;
  items: RecoveryStaffCandidate[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

/**
 * OVR-6 §6.2: one management unaccepted past-start row. A job that JOB-010
 * does not own, listed at read time with its elapsed planned-start age.
 */
export type UnacceptedPastStartItem = {
  jobCardId: string;
  title: string;
  type: JobCardType;
  jobPath: string;
  /**
   * `active: false` means the assignee was deactivated after planning.
   * `users.name` is NOT NULL and the list inner-joins `users`, so the name is
   * always a string (matching the web parser).
   */
  assignee: { id: string; name: string; active: boolean };
  scheduledAt: string;
  elapsedSeconds: number;
  hasOpenChangeRequest: boolean;
};

export const DELIVERY_PURPOSES = ['SALE', 'SAMPLE', 'CONSIGNMENT', 'RETURN', 'OTHER'] as const;
export type DeliveryPurpose = (typeof DELIVERY_PURPOSES)[number];

export const JOB_CARD_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type JobCardPriority = (typeof JOB_CARD_PRIORITIES)[number];

export const JOB_CARD_ACTIVITY_EVENTS = [
  'WEEKLY_REPORT_REMOVED',
  'JOB_CREATED', 'JOB_ASSIGNED', 'JOB_PLANNED', 'JOB_ACCEPTED', 'JOB_STARTED',
  'JOB_SUBMITTED_FOR_APPROVAL', 'JOB_APPROVED', 'JOB_REVISION_REQUESTED',
  'JOB_RESUMED', 'JOB_CANCELLED', 'JOB_INVALIDATED', 'JOB_FIELDS_UPDATED', 'DELIVERY_ITEM_ADDED',
  'DELIVERY_ITEM_UPDATED', 'DELIVERY_ITEM_REMOVED', 'NOTE_ADDED',
  'MEETING_DETAILS_UPDATED', 'JOB_APPROVAL_WITHDRAWN',
  'SALE_FROM_VISIT_CREATED', 'SALE_DETAILS_UPDATED', 'SALE_ITEM_ADDED', 'SALE_ITEM_UPDATED', 'SALE_ITEM_REMOVED',
  'JOB_SUBMISSION_REMINDER_SENT', 'JOB_SUBMISSION_AUTO_REMINDER_SENT',
  'JOB_SUBMISSION_AUTO_ESCALATION_SENT',
  'JOB_EARLY_START_AUTHORIZED',
  'JOB_CHANGE_REQUESTED',
  'JOB_CHANGE_REQUEST_RESOLVED',
  'JOB_ASSIGNMENT_OFFER_OPENED',
  'JOB_ASSIGNMENT_REMINDER_SENT',
  'JOB_ASSIGNMENT_DECLINED',
  'JOB_ASSIGNMENT_RELEASED',
  'JOB_ASSIGNMENT_OFFER_EXPIRED',
  'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
  'JOB_OVERDUE_ENDED_BY_EXTENSION',
  // OVR-6: quiet-hours-gated automatic lateness alerts.
  'JOB_START_REMINDER_SENT',
  'JOB_APPROVAL_WAIT_ALERT_SENT',
  'JOB_PENDING_ACCEPTANCE_ALERT_SENT',
  // SALE-002 §5.5: the one delivery an approval opened, recorded on the sale.
  'SALE_DELIVERY_CREATED',
  // PM past-meeting recovery: retrospective recording of an overdue unstarted visit.
  'JOB_PAST_MEETING_RECORDED',
  // V3-FIX-01/02: the outcome review conversation. Both are notification
  // anchors only — neither is a lifecycle transition and neither touches the
  // card's status, assignment or delivery evidence.
  'JOB_OUTCOME_REVIEW_REQUESTED',
  'JOB_OUTCOME_REVIEW_ANSWERED',
  'JOB_OUTCOME_REVIEW_CHANGED',
] as const;
export type JobCardActivityEvent = (typeof JOB_CARD_ACTIVITY_EVENTS)[number];

export type JobCardActor = { id: string; organizationId: string; role: UserRole };
export type JobCardAssignee = JobCardActor & { isActive: boolean };

export type JobCard = {
  id: string;
  organizationId: string;
  type: JobCardType;
  status: JobCardStatus;
  version: number;
  title: string;
  description: string | null;
  customerId: string | null;
  contactId: string | null;
  assignedTo: string;
  createdBy: string;
  priority: JobCardPriority;
  dueDate: string | null;
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  engagementKind: JobCardEngagementKind | null;
  sourceJobCardId: string | null;
  followUpInstructions: string | null;
  followUpProposedAt: string | null;
  followUpProposedType: JobCardType | null;
  followUpProposedAssignee: string | null;
  followUpProposalInstructions: string | null;
  followUpProposalOrigin: FollowUpProposalOrigin | null;
  followUpProposedBy: string | null;
  invalidatedAt: string | null;
  invalidatedBy: string | null;
  invalidationReasonCode: JobCardInvalidationReasonCode | null;
  /**
   * PM past-meeting recovery: first-wins instant set by `RECORD_PAST_MEETING`
   * while `startedAt` remains NULL. Optional on the internal type so unit
   * fixtures remain source-compatible; DB readers always populate it.
   */
  retrospectiveRecordedAt?: string | null;
  /**
   * JOB-010 §1a permission fact. Server-computed, never stored on the row and
   * never serialized on the wire: a job whose current assignee and planned
   * interval still match a non-voided early-start authorization. Absent means
   * false, so every caller that cannot prove the fact fails closed.
   */
  earlyStartAuthorized?: boolean;
};

export type VisitCycleRef = { id: string; version: number };
export type MeetingTarget = { meetingSubmissionId?: string };
export type MeetingDecision = 'NON_ROUTINE_FOLLOW_UP' | 'NON_ROUTINE_NO_FOLLOW_UP' | 'ROUTINE_CONTINUE' | 'ROUTINE_CONTINUE_RESCHEDULED'
  | 'ROUTINE_END_ACCEPTED' | 'ROUTINE_END_REJECTED';

export type JobCardInvalidationInput = MeetingTarget & {
  clientActionId: string;
  expectedVersion: number;
  reasonCode: JobCardInvalidationReasonCode;
  note: string | null;
};

export type FollowUpProposalOrigin = 'SYSTEM' | 'STAFF_ADJUSTED';

export type FollowUpProposalInput = {
  scheduledAt?: string;
  type: JobCardType;
  assignedTo: string;
  followUpInstructions: string;
};

export type ApproveFollowUpInput = FollowUpProposalInput & {
  priority?: JobCardPriority;
  dueDate?: string | null;
  overrideReason?: string | null;
};

export type FollowUpProposal = {
  scheduledAt: string;
  type: JobCardType;
  assignedTo: string;
  followUpInstructions: string;
  origin: FollowUpProposalOrigin;
  proposedBy: RelatedIdentity;
};

export type JobCardCreateInput =
  | {
    clientActionId: string; type: 'PRODUCT_DELIVERY'; title: string;
    description?: string | null; customerId: string;
    assignedTo: string; priority?: JobCardPriority; dueDate?: string | null;
    scheduledAt: string; scheduledEndsAt?: string;
  }
  | {
    clientActionId: string; type: 'GENERAL_TASK'; title: string;
    description?: string | null; customerId?: string | null; contactId?: string | null;
    assignedTo: string; priority?: JobCardPriority; dueDate?: string | null;
    scheduledAt?: string | null;
  }
  | {
    clientActionId: string; type: 'SALES_MEETING'; title: string;
    description?: string | null; customerId: string; contactId?: string | null;
    assignedTo: string; priority?: JobCardPriority; dueDate?: string | null;
    scheduledAt: string; scheduledEndsAt?: string; engagementKind?: JobCardEngagementKind;
  };

type NormalizedCommonCreateInput = {
  clientActionId: string; title: string; description: string | null; contactId: string | null;
  assignedTo: string; priority: JobCardPriority; dueDate: string | null;
  scheduledAt: string | null;
  scheduledEndsAt?: string | null;
  /**
   * JOB-010 release 2b: accepted on every create path and ignored when the
   * resulting offer is not `START_PASSED`. Part of the request hash.
   */
  pastStartAcknowledgement?: PastStartAcknowledgementInput | null;
};

export type NormalizedJobCardCreateInput =
  | NormalizedCommonCreateInput & {
      type: 'PRODUCT_DELIVERY'; customerId: string; contactId: null; scheduledAt: string;
      overrideReason?: string | null;
    }
  | NormalizedCommonCreateInput & { type: 'GENERAL_TASK'; customerId: string | null }
  | NormalizedCommonCreateInput & {
      type: 'SALES_MEETING'; customerId: string; scheduledAt: string;
      engagementKind: JobCardEngagementKind;
      overrideReason?: string | null;
    };

export type ProductDeliveryCreateInput = Extract<
  NormalizedJobCardCreateInput,
  { type: 'PRODUCT_DELIVERY' }
> & {
  deliveryPurpose: DeliveryPurpose;
  deliveryNote: string | null;
  items: Array<{ productId: string; quantity: number }>;
};

export type CustomerSchedulePreviewInput = {
  engagementKind?: JobCardEngagementKind | null;
  type: JobCardType;
  customerId: string | null;
  scheduledAt: string;
  jobCardId?: string | null;
};

export type AvailableSlotsInput = {
  type: 'SALES_MEETING' | 'PRODUCT_DELIVERY';
  customerId: string;
  assignedTo: string;
  scheduledAt: string;
  scheduledEndsAt?: string;
  jobCardId?: string | null;
  /**
   * Additive preview precondition: when present, the same transaction JobCard
   * read that supplies the persisted duration must still be at this version.
   * Only valid together with a non-null `jobCardId`.
   */
  expectedJobVersion?: number;
};

export type AvailableSlot = {
  startsAt: string;
  endsAt: string;
};

export type AvailableSlotsResponse = {
  slots: AvailableSlot[];
  /**
   * Present only for a request that supplied `expectedJobVersion`: the
   * server-verified version from the same JobCard read. Legacy responses stay
   * `{ slots }`.
   */
  jobVersion?: number;
};

export type MeetingDetails = {
  jobCardId: string;
  meetingAt: string | null;
  outcome: MeetingOutcome | null;
  unsuccessfulReason: UnsuccessfulVisitReasonCode | null;
  meetingSummary: string | null;
  nextFollowUpAt: string | null;
  metContactId: string | null;
  metContact: MeetingDetailsContact | null;
  jobCardVersion: number;
};

/**
 * Slice 3 reader gate. Previously deployed web bundles parse meeting details
 * with a strict allowlist, so `metContactId`/`metContact` are only serialized
 * for readers that explicitly opt in (`includeMetContactCapability`). The
 * default (absent) keeps the pre-Slice-3 wire shape.
 */
export type MeetingDetailsLegacyResponse = Omit<MeetingDetails, 'metContactId' | 'metContact'>;
export type MeetingDetailsReaderResponse = MeetingDetails | MeetingDetailsLegacyResponse;

/** Contact identity projected with a meeting-result read (display only). */
export type MeetingDetailsContact = { id: string; name: string; title: string | null };

export type MeetingDetailsCandidate = {
  meetingAt: string | null;
  outcome: MeetingOutcome | null;
  unsuccessfulReason?: UnsuccessfulVisitReasonCode | null;
  meetingSummary: string | null;
  nextFollowUpAt: string | null;
  metContactId?: string | null;
};

/** Candidate plus the locked/joined contact identity for response building. */
export type MeetingDetailsView = MeetingDetailsCandidate & {
  metContact?: MeetingDetailsContact | null;
  /** ENG-2a: 087 typed declaration state; never serialized in V1 responses. */
  typedState?: MeetingTypedState | null;
};

export const MEETING_DETAIL_FIELDS = [
  'meetingAt', 'outcome', 'unsuccessfulReason', 'meetingSummary', 'nextFollowUpAt', 'metContactId',
] as const;
export type MeetingDetailField = (typeof MEETING_DETAIL_FIELDS)[number];

export type PatchMeetingDetailsInput = {
  draft?: import('./meeting-draft.js').DraftPatch;
  clientActionId: string;
  expectedVersion: number;
  meetingAt?: string | null;
  outcome?: MeetingOutcome | null;
  unsuccessfulReason?: UnsuccessfulVisitReasonCode | null;
  meetingSummary?: string | null;
  nextFollowUpAt?: string | null;
  metContactId?: string | null;
};

export type RelatedIdentity = { id: string; name: string };

export type ReferenceCustomer = {
  id: string;
  name: string;
  customerType: string;
  status: string;
  assignedStaffUserId?: string | null;
};

export type ReferenceContact = {
  id: string;
  name: string;
  title: string | null;
};

export type JobLifecycleFacts = {
  createdAt: string;
  acceptedAt: string | null;
  acceptedBy: RelatedIdentity | null;
  startedAt: string | null;
  submittedAt: string | null;
  submittedBy: RelatedIdentity | null;
  submissionNote: string | null;
  approvedAt: string | null;
  approvedBy: RelatedIdentity | null;
  approvalNote: string | null;
  revisionRequestedAt: string | null;
  revisionRequestedBy: RelatedIdentity | null;
  revisionReason: string | null;
  cancelledAt: string | null;
  cancelledBy: RelatedIdentity | null;
  cancelReason: string | null;
  cancelledFromStatus: JobCardStatus | null;
  followUpCycleEndReason: FollowUpCycleEndReason | null;
  invalidatedAt: string | null;
  invalidatedBy: RelatedIdentity | null;
  invalidationReasonCode: JobCardInvalidationReasonCode | null;
  invalidatedFromStatus: JobCardStatus | null;
};

export type PersistedJobCardDetail = JobCard & {
  organizationTimezone: string;
  /**
   * SALE-002 §5.5: the delivery <-> sale link, read unscoped and only for a
   * PRODUCT_DELIVERY (`deliverySourceSale`) or a SALE (`linkedDelivery`);
   * absent otherwise. The presenter applies the viewer rule and exposes
   * `deliverySourceSaleId` / `linkedDelivery` without the assignees.
   */
  deliverySourceSale?: { id: string; assignedTo: string } | null;
  linkedDelivery?: { id: string; status: JobCardStatus; assignedTo: string } | null;
  assignee: RelatedIdentity & { avatarVersion?: string };
  customer: RelatedIdentity | null;
  contact: RelatedIdentity | null;
  lifecycle: JobLifecycleFacts;
  proposer: RelatedIdentity | null;
  /**
   * JOB-010 §1a: the currently valid early-start authorization, or null. Only
   * a row that still matches the job's assignee and planned interval is read,
   * so an absent value means "no authorization", never "unknown".
   */
  earlyStartAuthorization: EarlyStartAuthorizationView | null;
  /**
   * JOB-010 release 2a: the request that is OPEN right now, or null. Closed
   * requests stay in the append-only table and never surface here.
   */
  changeRequest: ChangeRequestView | null;
  /**
   * JOB-010 release 2b: the latest assignment offer, or null when the job was
   * never offered (pre-rollout jobs and jobs outside the window). Internal
   * projection: the detail presenter turns it into `JobAssignmentOfferView`.
   */
  assignmentOffer: JobAssignmentOfferRecord | null;
  /**
   * OVR-5b §5.3: an open (neither recovered nor ended) LATE_START or
   * LATE_SUBMISSION incident exists right now. The Staff deadline rule and the
   * management reason field read this server-computed fact.
   */
  hasOpenOverdueIncident: boolean;
  /**
   * OVR-5b §3.7: the effective submission deadline of the current submission
   * episode — `max(original, stored correction)` — when that episode was armed
   * by REQUEST_REVISION with a stored value and the job is REVISION_REQUESTED
   * or IN_PROGRESS; otherwise null.
   */
  correctionDueAt: string | null;
  /**
   * PM past-meeting recovery: server-internal facts read with a `SALES_MEETING`
   * `ACCEPTED` detail so `evaluatePastMeetingRecordEligibility` runs on the
   * exact same rule set as 049 preflight and finalize. Stripped before wire.
   */
  pastMeetingEligibility?: {
    revisionEffectiveAt: Date | null;
    changeRequests: readonly PastMeetingEligibilityChangeRequest[];
  };
  /**
   * PM past-meeting recovery (contract §8.1): latest closed `MEETING_HELD`
   * decision on the card across all statuses.
   */
  meetingHeldDeclaration?: MeetingHeldDeclarationView | null;
};

export type MeetingHeldDeclarationView = {
  changeRequestId: string;
  reportedMeetingAt: string;
  declaredBy: { id: string; name: string | null } | null;
  declaredAt: string;
  note: string | null;
};

export type PastMeetingEligibilityChangeRequest = {
  jobStatusAtRequest: JobCardStatus;
  requestedBy: string;
  requestedAt: Date;
  state: 'OPEN' | 'CLOSED';
  resolution: JobChangeRequestResolution | null;
};

/** JOB-010 release 2b: persisted latest offer, server-internal shape. */
export type JobAssignmentOfferRecord = {
  id: string;
  state: JobAssignmentOfferState;
  openedAt: Date;
  openedReason: JobAssignmentOfferOpenedReason;
  acceptanceDueAt: Date;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  /** The Staff member the offer is addressed to (permission fact). */
  assigneeUserId: string;
  assigneeId: string;
  assigneeName: string | null;
  closedAt: Date | null;
  closeReason: string | null;
  closeText: string | null;
  /** JOB-012: the pending Staff proposal, or null. */
  proposedScheduledAt: Date | null;
  /** RESCUE-002: the typed solution the answer proposes, or null (legacy). */
  suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
  /** JOB-012: set once, when management confirmed the proposal. */
  proposalAcceptedAt: Date | null;
};

/** JOB-010 release 2a: the open request a job detail exposes. */
export type ChangeRequestView = {
  id: string;
  reasonCode: JobChangeRequestReasonCode;
  reasonText: string;
  requestedAt: string;
  requestedBy: { id: string; name: string | null };
};

export const CHANGE_REQUEST_FIELDS = [
  'clientActionId', 'reasonCode', 'reasonText',
] as const satisfies readonly (keyof CreateChangeRequestInput)[];

export type CreateChangeRequestInput = {
  clientActionId: string;
  reasonCode: JobChangeRequestReasonCode;
  reasonText: string;
};

export type CreateChangeRequestReceipt = {
  jobCardId: string;
  changeRequestId: string;
  requestedAt: string;
};

/**
 * OVR-5b §4.11 / RESCUE-003/B: the change-request closure carried by a job
 * patch. `CORRECTED` is evidence-bound: the patch must persist a supported
 * field change AND the manager must attest in `note` (trimmed 1–2000 code
 * points) how the correction addressed the open request. `RESCHEDULED` keeps
 * its optional note.
 */
export type PatchChangeRequestResolution =
  | {
    changeRequestId: string;
    resolution: 'RESCHEDULED';
    note?: string | null;
  }
  | {
    changeRequestId: string;
    resolution: 'CORRECTED';
    note: string;
  };

export const JOB_CARD_PATCH_FIELDS = [
  'expectedVersion', 'title', 'description', 'customerId', 'contactId',
  'assignedTo', 'priority', 'dueDate', 'scheduledAt', 'scheduledEndsAt',
  'engagementKind', 'overrideReason', 'pastStartAcknowledgement',
  // OVR-5b: deadline extension reason and atomic change-request resolution.
  'deadlineExtensionReason', 'changeRequestResolution', 'meetingNotHeld',
] as const satisfies readonly (keyof PatchJobCardInput)[];

export type PatchJobCardInput = {
  meetingNotHeld?: true;
  expectedVersion: number;
  title?: string;
  description?: string | null;
  customerId?: string;
  contactId?: string | null;
  assignedTo?: string;
  priority?: JobCardPriority;
  dueDate?: string | null;
  scheduledAt?: string | null;
  scheduledEndsAt?: string | null;
  engagementKind?: JobCardEngagementKind;
  overrideReason?: string | null;
  /** JOB-010 release 2b: required when a direct producer opens a passed-start offer. */
  pastStartAcknowledgement?: PastStartAcknowledgementInput | null;
  /** OVR-5b §4.5: the reason of an extension that ends open lateness. */
  deadlineExtensionReason?: string | null;
  /** OVR-5b §4.11 / RESCUE-003/B: resolve the job's OPEN change request in this same patch. */
  changeRequestResolution?: PatchChangeRequestResolution | null;
};

export const CHANGE_REQUEST_RESOLVE_FIELDS = [
  'clientActionId', 'resolution', 'note', 'linkedJobCardId', 'reportedMeetingAt',
] as const satisfies readonly (keyof ResolveChangeRequestInput)[];

export type ResolveChangeRequestInput = {
  clientActionId: string;
  resolution: JobChangeRequestDecision;
  note?: string | null;
  linkedJobCardId?: string | null;
  reportedMeetingAt?: string | null;
};

export type ResolveChangeRequestReceipt = {
  jobCardId: string;
  changeRequestId: string;
  resolution: JobChangeRequestDecision;
  resolvedAt: string;
  /** Present only when `resolution === 'MEETING_HELD'` so old web strict parsers stay intact. */
  reportedMeetingAt?: string;
};

/** One row of the management open-request list, oldest first. */
export type OpenChangeRequestItem = {
  changeRequestId: string;
  jobCardId: string;
  jobTitle: string;
  jobType: JobCardType;
  jobStatus: JobCardStatus;
  reasonCode: JobChangeRequestReasonCode;
  reasonText: string;
  requestedAt: string;
  requestedBy: { id: string; name: string | null };
  customer: { id: string; name: string } | null;
  jobPath: string;
};

export type EarlyStartAuthorizationView = {
  grantedAt: string;
  grantedBy: { id: string; name: string | null };
};

export type EarlyStartVoidReason = 'REASSIGNED' | 'RESCHEDULED' | 'OFFBOARDING_TRANSFER';

export type EarlyStartAuthorizationRecord = {
  id: string;
  assigneeUserId: string;
  scheduledAt: Date;
  scheduledEndsAt: Date | null;
  grantedAt: Date;
  grantedBy: string;
};

export const EARLY_START_AUTHORIZATION_FIELDS = [
  'clientActionId', 'expectedVersion',
] as const satisfies readonly (keyof EarlyStartAuthorizationInput)[];

export type EarlyStartAuthorizationInput = {
  clientActionId: string;
  expectedVersion: number;
};

export type SubmissionReminderInput = {
  clientActionId: string;
  expectedVersion: number;
};

export const SUBMISSION_REMINDER_FIELDS = [
  'clientActionId', 'expectedVersion',
] as const satisfies readonly (keyof SubmissionReminderInput)[];

export type JobCardDeliveryItemInput = {
  expectedVersion: number;
  productId: string;
  deliveryPurpose: DeliveryPurpose;
  deliveredAt: string | null;
  quantity: number;
  lotNo?: string | null;
  serialNo?: string | null;
  expiryDate?: string | null;
  deliveryNote?: string | null;
};

export type AddJobCardDeliveryItemInput = JobCardDeliveryItemInput & { clientActionId: string };
export type PatchJobCardDeliveryItemInput =
  { expectedVersion: number } & Partial<Omit<JobCardDeliveryItemInput, 'expectedVersion'>>;

export const JOB_CARD_DELIVERY_PATCH_FIELDS = [
  'expectedVersion', 'productId', 'deliveryPurpose', 'deliveredAt', 'quantity',
  'lotNo', 'serialNo', 'expiryDate', 'deliveryNote',
] as const satisfies readonly (keyof PatchJobCardDeliveryItemInput)[];

export const JOB_CARD_DELIVERY_CREATE_FIELDS = [
  'clientActionId', ...JOB_CARD_DELIVERY_PATCH_FIELDS,
] as const satisfies readonly (keyof AddJobCardDeliveryItemInput)[];

export type JobCardLifecycleBaseInput = {
  clientActionId: string;
  expectedVersion: number;
};

export const JOB_CARD_LIFECYCLE_FIELDS = [
  'clientActionId', 'expectedVersion',
] as const satisfies readonly (keyof JobCardLifecycleBaseInput)[];

/**
 * SALE-002 §4.5 (R18): the five pair-capable commands accept the linked sale's
 * concurrency precondition. Start, accept/decline/release, cancel and invalidate
 * stay on their own allowlists and keep rejecting `expectedSaleVersion`.
 */
export type JobCardPairLifecycleInput = JobCardLifecycleBaseInput & {
  expectedSaleVersion?: unknown;
};

export const JOB_CARD_PAIR_VERSION_FIELDS = [
  ...JOB_CARD_LIFECYCLE_FIELDS, 'expectedSaleVersion',
] as const satisfies readonly (keyof JobCardPairLifecycleInput)[];

export type JobCardStartInput = JobCardLifecycleBaseInput & { locationCapture?: unknown };
export const JOB_CARD_START_FIELDS = [
  ...JOB_CARD_LIFECYCLE_FIELDS, 'locationCapture',
] as const satisfies readonly (keyof JobCardStartInput)[];

export type JobCardRecordPastMeetingInput = JobCardLifecycleBaseInput & { meetingAt?: unknown };
export const JOB_CARD_RECORD_PAST_MEETING_FIELDS = [
  ...JOB_CARD_LIFECYCLE_FIELDS, 'meetingAt',
] as const satisfies readonly (keyof JobCardRecordPastMeetingInput)[];

export type JobCardSubmitInput = JobCardPairLifecycleInput & {
  note?: string | null;
  followUpProposal?: FollowUpProposalInput;
  locationCapture?: unknown;
};
export const JOB_CARD_SUBMIT_FIELDS = [
  ...JOB_CARD_LIFECYCLE_FIELDS, 'note', 'followUpProposal', 'locationCapture', 'expectedSaleVersion',
] as const satisfies readonly (keyof JobCardSubmitInput)[];

export type JobCardApproveInput = MeetingTarget & JobCardPairLifecycleInput & {
  meetingDecision?: MeetingDecision;
  expectedVisitCycle?: VisitCycleRef;
  note?: string | null;
  releaseHeldSlot?: true;
  followUp?: ApproveFollowUpInput;
  /** SALE-002 §5.1: raw body member, parsed by `parseSaleApprovalDelivery`. */
  delivery?: unknown;
  fieldVerification?: unknown;
};
export const JOB_CARD_APPROVE_FIELDS = [
  'meetingSubmissionId', 'meetingDecision', 'expectedVisitCycle',
  ...JOB_CARD_LIFECYCLE_FIELDS, 'note', 'releaseHeldSlot', 'followUp', 'expectedSaleVersion', 'delivery', 'fieldVerification',
] as const satisfies readonly (keyof JobCardApproveInput)[];

export type JobCardRevisionInput = MeetingTarget & JobCardPairLifecycleInput & {
  revisionReason: string;
  /** OVR-5b §3: optional management correction deadline (ISO instant). */
  correctionDueAt?: string | null;
};
export const JOB_CARD_REVISION_FIELDS = [
  'meetingSubmissionId',
  'clientActionId', 'expectedVersion', 'revisionReason', 'correctionDueAt', 'expectedSaleVersion',
] as const satisfies readonly (keyof JobCardRevisionInput)[];

export type JobCardCancelInput = MeetingTarget & JobCardLifecycleBaseInput & {
  expectedVisitCycle?: VisitCycleRef;
  cancelReason: string;
  followUpContinuity?: unknown;
};
export const JOB_CARD_CANCEL_FIELDS = [
  'meetingSubmissionId', 'expectedVisitCycle',
  'clientActionId', 'expectedVersion', 'cancelReason', 'followUpContinuity',
] as const satisfies readonly (keyof JobCardCancelInput)[];

export type CreateJobCardNoteInput = {
  clientActionId: string;
  note: string;
  invoiceNumber?: string | null;
};
export const JOB_CARD_NOTE_CREATE_FIELDS = [
  'clientActionId', 'note', 'invoiceNumber',
] as const satisfies readonly (keyof CreateJobCardNoteInput)[];

// Compile-time guard: adding a property to any of these HTTP input types
// without adding it to its shared allowlist fails `tsc`.
type MissingFields<T, F extends readonly (keyof T)[]> =
  Exclude<keyof T, F[number]>;
type AssertNever<T extends never> = T;
type _JobCardFieldListsComplete = [
  MissingFields<PatchJobCardInput, typeof JOB_CARD_PATCH_FIELDS>,
  MissingFields<AssignmentOfferDecisionInput, typeof ASSIGNMENT_DECISION_FIELDS>,
  MissingFields<ReofferAssignmentInput, typeof ASSIGNMENT_REOFFER_FIELDS>,
  MissingFields<AcceptAssignmentProposalInput, typeof ASSIGNMENT_ACCEPT_PROPOSAL_FIELDS>,
  MissingFields<CreateChangeRequestInput, typeof CHANGE_REQUEST_FIELDS>,
  MissingFields<ResolveChangeRequestInput, typeof CHANGE_REQUEST_RESOLVE_FIELDS>,
  MissingFields<EarlyStartAuthorizationInput, typeof EARLY_START_AUTHORIZATION_FIELDS>,
  MissingFields<SubmissionReminderInput, typeof SUBMISSION_REMINDER_FIELDS>,
  MissingFields<PatchJobCardDeliveryItemInput, typeof JOB_CARD_DELIVERY_PATCH_FIELDS>,
  MissingFields<AddJobCardDeliveryItemInput, typeof JOB_CARD_DELIVERY_CREATE_FIELDS>,
  MissingFields<JobCardLifecycleBaseInput, typeof JOB_CARD_LIFECYCLE_FIELDS>,
  MissingFields<JobCardPairLifecycleInput, typeof JOB_CARD_PAIR_VERSION_FIELDS>,
  MissingFields<JobCardStartInput, typeof JOB_CARD_START_FIELDS>,
  MissingFields<JobCardRecordPastMeetingInput, typeof JOB_CARD_RECORD_PAST_MEETING_FIELDS>,
  MissingFields<JobCardSubmitInput, typeof JOB_CARD_SUBMIT_FIELDS>,
  MissingFields<JobCardApproveInput, typeof JOB_CARD_APPROVE_FIELDS>,
  MissingFields<JobCardRevisionInput, typeof JOB_CARD_REVISION_FIELDS>,
  MissingFields<JobCardCancelInput, typeof JOB_CARD_CANCEL_FIELDS>,
  MissingFields<CreateJobCardNoteInput, typeof JOB_CARD_NOTE_CREATE_FIELDS>,
];
export type JobCardFieldListsComplete = AssertNever<_JobCardFieldListsComplete[number]>;

export type EarlyStartAuthorizationReceipt = {
  jobCardId: string;
  authorizationId: string;
  grantedAt: string;
};

export type JobWorkflowContext = {
  allowedCommands: LifecycleCommand[];
  allowedActions: JobWorkflowAction[];
  startLocationCaptureEnabled: boolean;
  /**
   * Slice 1 SUBMIT capability. Reader-gated on the wire: the detail presenter
   * only serializes this key when the reader explicitly opts in
   * (`includeSubmitLocationCapability`). Previously deployed web bundles parse
   * workflowContext with a strict allowlist, so an unconditional new key
   * would turn every JobCard read into INVALID_RESPONSE on already-open tabs
   * until reload. The default (absent) keeps the pre-Slice-1 response shape.
   */
  submitLocationCaptureEnabled?: boolean;
  lifecycle: JobLifecycleFacts;
  submissionReadiness: SubmissionReadiness | null;
};

export type FollowUpSourceSummary = {
  sourceType: JobCardType;
  sourcePlannedAt: string | null;
  sourceOccurredAt: string | null;
  sourceCompletedAt: string;
  customer: ReferenceCustomer | null;
  contact: ReferenceContact | null;
  outcome: MeetingOutcome | null;
};

export type FollowUpSourceAccess = 'FULL' | 'RESTRICTED';

export type JobCardFollowUpContext = {
  sourceJobCardId: string;
  followUpInstructions: string;
  sourceAccess: FollowUpSourceAccess;
  sourceJobPath: string | null;
  sourceSummary: FollowUpSourceSummary;
};

export type JobCardDetail = Omit<
  PersistedJobCardDetail,
  'lifecycle' | 'sourceJobCardId' | 'followUpInstructions' | 'proposer' | 'assignmentOffer'
  | 'deliverySourceSale' | 'linkedDelivery' | 'pastMeetingEligibility' | 'meetingHeldDeclaration'
> & {
  /** PM past-meeting recovery DTO facts (contract §8). */
  retrospectiveRecordedAt: string | null;
  pastMeetingRecordAvailable: boolean;
  pastMeetingResultPending: boolean;
  meetingHeldDecisionAvailable: boolean;
  meetingHeldDeclaration: MeetingHeldDeclarationView | null;
  /**
   * SALE-002 §5.5 (sale detail): the delivery opened from this sale; null when
   * there is none. `id` is present only when the viewer can read the delivery
   * (management, or the delivery's own assignee). A sale owner whose delivery
   * another staff member carries sees `{ id: null, status }`: the fact and its
   * progress, never an id they cannot open.
   */
  linkedDelivery: { id: string | null; status: JobCardStatus } | null;
  /**
   * SALE-002 §5.5: the sale a delivery was opened from, only when the viewer
   * can read that sale (management, or the sale's own assignee); otherwise
   * null, so a staff member never learns an id they cannot open.
   */
  deliverySourceSaleId: string | null;
  workflowContext: JobWorkflowContext;
  oneOffFollowUp?: true;
  followUpContext: JobCardFollowUpContext | null;
  followUpProposal: FollowUpProposal | null;
  /** JOB-010 release 2b: latest offer, an OPEN offer past its deadline is EXPIRED. */
  assignmentOffer: JobAssignmentOfferView | null;
  /**
   * RESCUE-004/D1: server-derived proposal expiry and appointment time facts,
   * evaluated at the same request instant as the rest of this detail. An
   * additive top-level member: previous bundles ignore top-level keys they do
   * not parse, while `assignmentOffer` / `workflowContext` stay exact.
   */
  recoveryTiming: JobRecoveryTiming;
  /** JOB-015: management-only derived risk; omitted for Staff. */
  recoveryRisk?: JobRecoveryRisk;
  /**
   * Slice 2 advisory comparison of the just-completed SUBMIT, present only
   * for explicitly opted-in readers (same reader gate as the SUBMIT
   * capability flag). Absent (undefined) on plain reads and for previous
   * bundles; no comparison means no key (never serialized null).
   */
  submitLocationComparison?: JobCardSubmitLocationComparison;
};

export type DeliveryItem = {
  id?: string;
  organizationId?: string;
  jobCardId?: string;
  productId: string;
  deliveryPurpose: DeliveryPurpose;
  deliveredAt: Date | null;
  quantity: number;
  unit?: string | null;
  productNameSnapshot?: string;
  productSkuSnapshot?: string | null;
  productModelSnapshot?: string | null;
  lotNo?: string | null;
  serialNo?: string | null;
  expiryDate?: string | null;
  deliveryNote?: string | null;
};

export type LifecycleCommand =
  | 'ACCEPT_ASSIGNMENT'
  | 'DECLINE_ASSIGNMENT'
  | 'RELEASE_ASSIGNMENT'
  | 'START'
  | 'RECORD_PAST_MEETING'
  | 'SUBMIT_FOR_APPROVAL'
  | 'APPROVE'
  | 'REQUEST_REVISION'
  | 'WITHDRAW_FROM_APPROVAL'
  | 'RESUME'
  | 'CANCEL';

/** Active statuses plus legacy PLANNED retained only for historical activity presentation. */
export type JobCardActivityStatus = JobCardStatus | 'PLANNED';

export type JobPermissionSubject = Pick<
  JobCard,
  'organizationId' | 'type' | 'status' | 'assignedTo'
> & Partial<Pick<
  JobCard,
  'scheduledAt' | 'earlyStartAuthorized'
>> & {
  /**
   * JOB-010 release 2a: true only when a request is OPEN right now. Absent
   * means "no open request", so every caller that cannot prove it keeps the
   * pre-2a action set.
   */
  hasOpenChangeRequest?: boolean;
  /**
   * JOB-010 release 2b: the latest assignment offer. Absent/null means the job
   * is outside the acceptance window, so the pre-2b rules apply. Only read when
   * `assignmentWindowEnabled` is passed to the policy.
   */
  assignmentOffer?: (JobAssignmentOfferSummary & {
    /** Result of the locked PostgreSQL comparison at the command's 049 reservation instant. */
    acceptanceOnTime?: boolean;
  }) | null;
};

export const JOB_WORKFLOW_ACTIONS = [
  'EDIT_JOB_FIELDS', 'WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT',
  'EDIT_MEETING_RESULT', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE',
  'REQUEST_CHANGE', 'RESOLVE_CHANGE_REQUEST',
] as const;
export type JobWorkflowAction = (typeof JOB_WORKFLOW_ACTIONS)[number];

export const SUBMISSION_REQUIREMENT_CODES = [
  'SALE_ORIGIN_VALID', 'SALE_TIME_VALID', 'SALE_ITEM_PRESENT', 'SALE_ITEMS_VALID',
  'CUSTOMER_ELIGIBLE', 'ASSIGNEE_ELIGIBLE', 'DELIVERY_ITEM_PRESENT',
  'DELIVERY_ITEMS_VALID', 'TASK_TITLE_VALID', 'MEETING_TIME_VALID',
  'MEETING_OUTCOME_VALID', 'MEETING_SUMMARY_PRESENT', 'UNSUCCESSFUL_REASON_PRESENT',
  'FOLLOW_UP_TIME_VALID', 'TYPED_SUBMISSION_DISABLED',
  'WEEKLY_REPORT_FOUND', 'WEEKLY_DRAFT_VALID', 'WEEKLY_ANSWERS_COMPLETE',
  'WEEKLY_SOURCE_WORK_READY',
] as const;
export type SubmissionRequirementCode = (typeof SUBMISSION_REQUIREMENT_CODES)[number];
export type SubmissionRequirement = {
  code: SubmissionRequirementCode;
  state: 'met' | 'missing' | 'invalid';
  field?: string;
};
export type SubmissionReadiness = {
  draftReadiness?: ReturnType<typeof import('./meeting-draft.js').evaluateDraft>;
  evaluatedAt: string;
  ready: boolean;
  items: SubmissionRequirement[];
};

export type JobCardStatusFilter = JobCardStatus | 'active' | 'openWork' | 'completedThisMonth' | 'closed' | 'all';

export type JobCardFollowUpFilter = 'only' | null;

export type JobCardBaseFilters = {
  includeSaleCapability?: boolean;
  q: string | null;
  type: JobCardType | null;
  assignedTo: string | null;
  customerId: string | null;
  priority: JobCardPriority | null;
  dueBefore: string | null;
  dueAfter: string | null;
  followUp: JobCardFollowUpFilter;
};

export type JobCardWorkspaceFilters = JobCardBaseFilters & { status: JobCardStatusFilter };
export type JobCardListQuery = JobCardWorkspaceFilters & {
  limit: number;
  offset: number;
  /** Server-owned overdue filter: active statuses + due_date before org-local today. */
  overdue: boolean;
};
export type JobCardBoardQuery = JobCardBaseFilters & { limit: number };

export type PersistedJobCardListItem = {
  id: string;
  type: JobCardType;
  engagementKind: JobCardEngagementKind | null;
  status: JobCardStatus;
  version: number;
  title: string;
  priority: JobCardPriority;
  dueDate: string | null;
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  createdAt: string;
  updatedAt: string;
  staffCompletedAt: string | null;
  customer: RelatedIdentity | null;
  contact: RelatedIdentity | null;
  assignee: RelatedIdentity & { avatarVersion?: string };
  deliveryItemCount: number;
  /**
   * PM past-meeting recovery (contract §8.2): true while a retrospectively
   * recorded SALES_MEETING still awaits its meeting result
   * (`retrospectiveRecordedAt !== null` and status in `IN_PROGRESS` | `REVISION_REQUESTED`).
   * Emitted only on the job list, board, and follow-up projections — never on
   * report items (`ApprovalItem`).
   */
  pastMeetingResultPending?: boolean;
  /**
   * Derived current-overdue snapshot. Both fields are present ONLY on the
   * server-owned overdue list view (`overdue=true`), which is the single
   * surface that evaluates lateness; they are absent everywhere else.
   *
   * `overdueSince` is the first instant of lateness — the organization-local
   * midnight immediately after `due_date` — and `latenessSeconds` is the whole
   * number of seconds elapsed since then, measured from the request clock.
   * Neither is stored: overdue stays a derived condition, never a status.
   */
  overdueSince?: string | null;
  latenessSeconds?: number | null;
  /**
   * JOB-010 §1a permission fact for `allowedCommands`. Present on the list,
   * board and follow-up projections and stripped by the presenter before the
   * item is serialized; absent means false.
   */
  earlyStartAuthorized?: boolean;
  /**
   * JOB-010 release 2b permission fact for `allowedCommands`. Present on the
   * list, board and follow-up projections and stripped by the presenter before
   * serialization; absent means the job is outside the acceptance window.
   */
  assignmentOffer?: JobAssignmentOfferSummary | null;
};

export type JobCardListItem = PersistedJobCardListItem & {
  pastMeetingResultPending: boolean;
  allowedCommands: LifecycleCommand[];
};

export type Paginated<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};

export type PaginatedJobCardList = Paginated<JobCardListItem>;

export type FollowUpListItem = JobCardListItem & {
  followUp: { sourceJobCardId: string } | null;
};

export type PaginatedFollowUpList = Paginated<FollowUpListItem>;

/**
 * OVR-2 management history item: immutable breach/accountability facts plus
 * the one-way recovery pair. Identity fields never change after creation.
 *
 * OVR-4 measurement appendix (server-computed, never client-derived):
 * - `totalDelaySeconds` = recoveredAt - breachedAt for recovered incidents,
 *   null while open and null for an ended incident (an ending is never a
 *   recovery or an on-time result);
 * - `manualReminderSentAt` = latest manual manager reminder for the episode
 *   at or before the closing instant (recovery or ending; the latest overall
 *   while open), null when the episode was never manually nudged — never
 *   guessed for legacy history;
 * - `postReminderDelaySeconds` = recoveredAt - manualReminderSentAt, null
 *   unless both endpoints are proven and the incident was not ended.
 *
 * OVR-5 ending appendix: an authorized deadline extension ends an open
 * obligation without erasing its evidence. Every ending field is null on a
 * non-ended row and all of them are set on an ended row:
 * - `endedAt` / `endedBy` / `endedByScheduleRevisionNo` = the ending instant,
 *   actor and the schedule revision that proved the new boundary;
 * - `endReason` = 'DEADLINE_EXTENDED'; `endNote` = the mandatory reason;
 * - `endedDurationSeconds` = endedAt - breachedAt (same rounding as above).
 *
 * OVR-2 invalidation appendix (owner decision 2026-11-20): an authorized
 * `INVALIDATE` ends every open obligation of the card with `endReason` =
 * 'CARD_INVALIDATED'. It is neither completion nor recovery: `recoveredAt` /
 * `recoveryActor` stay null, `totalDelaySeconds` stays null, no schedule
 * revision is claimed (`endedByScheduleRevisionNo` null) and
 * `endedDurationSeconds` is the actual delay the card carried until it was
 * invalidated. Cards invalidated before this rule keep their open rows.
 */
export type OverdueIncidentHistoryItem = {
  id: string;
  delayType: OverdueIncidentDelayType;
  episodeNo: number;
  scheduleRevisionNo: number;
  deadlineAt: string;
  breachedAt: string;
  accountableRole: OverdueAccountableRole;
  accountableSource: OverdueAccountableSource;
  accountableUser: { id: string; name: string | null } | null;
  source: OverdueIncidentSource;
  recordedAt: string;
  recoveredAt: string | null;
  recoveryActor: { id: string; name: string | null } | null;
  endedAt: string | null;
  endedBy: { id: string; name: string | null } | null;
  endReason: OverdueIncidentEndReason | null;
  endNote: string | null;
  endedByScheduleRevisionNo: number | null;
  endedDurationSeconds: number | null;
  totalDelaySeconds: number | null;
  manualReminderSentAt: string | null;
  manualReminderCount: number;
  postReminderDelaySeconds: number | null;
};

/**
 * OVR-4 server-owned open LATE_SUBMISSION snapshot for one job.
 *
 * `open` is null when no submission episode is currently late; otherwise it
 * carries the canonical operational signal derived from the immutable
 * incident contract (earliest open breach of the current episode) with the
 * request-clock elapsed duration. Clients render this snapshot verbatim and
 * never recompute domain time from their own clock.
 */
export type SubmissionLatenessSnapshot = {
  open: null | {
    incidentId: string;
    delayType: 'LATE_SUBMISSION';
    episodeNo: number;
    scheduleRevisionNo: number;
    deadlineAt: string;
    breachedAt: string;
    /** Whole seconds from breachedAt to the request clock, clamped at zero. */
    elapsedSeconds: number;
    accountableUser: { id: string; name: string | null } | null;
    accountableRole: OverdueAccountableRole;
    staffReminderSentAt: string | null;
    escalationSentAt: string | null;
    manualReminderSentAt: string | null;
    manualReminderCount: number;
    /**
     * JOB-010 release 2a (D1 §5): while a change/termination request is open,
     * automatic OVR-4 Staff reminders stop and the wait until the management
     * decision is management time. Null means no open request; the incident
     * itself is never closed or rewritten by a request.
     */
    changeRequestOpenSince: string | null;
  };
};

/**
 * OVR-4 manager open-submission-late list item: one row per currently open
 * LATE_SUBMISSION episode with the navigation and accountability context an
 * escalation needs. Bounded, longest-waiting first.
 */
export type OpenSubmissionLateItem = {
  jobCardId: string;
  jobTitle: string;
  episodeNo: number;
  deadlineAt: string;
  breachedAt: string;
  elapsedSeconds: number;
  staff: { id: string; name: string | null };
  customer: { id: string; name: string } | null;
  jobPath: string;
};

export type PaginatedOverdueIncidentHistory = Paginated<OverdueIncidentHistoryItem>;

export type JobCardMutationReceipt = {
  visitCycle?: VisitCycleRef;
  meetingResolutionId?: string;
  meetingSubmissionId?: string;
  meetingSaleId?: string;
  jobCardId: string;
  evaluatedAt?: string;
  followUpJobCardId?: string;
  /**
   * SALE-002 §5.1 (R22): the linked sale that this coordinated pair command
   * actually moved. Present only when the sale moved; the anchor card remains
   * the visit.
   */
  linkedSaleJobCardId?: string;
  /**
   * SALE-002 §5.1: the delivery card created atomically with the approval.
   * Reserved for S3; never present before the delivery payload ships.
   */
  deliveryJobCardId?: string;
  /**
   * Slice 2 advisory SUBMIT comparison, present only when the finalized
   * SUBMIT classified one. Persisted verbatim on the intent response so
   * replays return the identical durable result. Server-computed; never
   * client-supplied.
   */
  submitLocationComparison?: JobActionLocationComparison;
};

/**
 * Slice 2 safe SUBMIT comparison projection. Reference activity identity
 * stays server-side; authorized viewers receive only the classification and
 * the server-computed distance. No raw coordinates.
 */
export type JobCardSubmitLocationComparison = Readonly<{
  outcome: 'MATCH' | 'DIFFERENT' | 'UNRELIABLE';
  distanceMeters: number;
}>;

export type FollowUpCreateReceipt = JobCardMutationReceipt;

export type FollowUpCreateInput = {
  clientActionId: string;
  type: JobCardType;
  title: string;
  followUpInstructions: string;
  scheduledAt: string | null;
  assignedTo: string;
  priority: JobCardPriority;
  dueDate: string | null;
  contactId: string | null;
  engagementKind: JobCardEngagementKind | null;
  overrideReason?: string | null;
  /** JOB-010 release 2b: see NormalizedJobCardCreateInput. */
  pastStartAcknowledgement?: PastStartAcknowledgementInput | null;
  /**
   * PRODUCT_DELIVERY only; the parser requires the purpose and at least one
   * item, with the note optional. A follow-up delivery JobCard is created
   * together with its initial delivery lines because no accepted browser
   * surface adds lines to an existing card yet.
   */
  deliveryPurpose?: DeliveryPurpose | null;
  deliveryNote?: string | null;
  items?: Array<{ productId: string; quantity: number }>;
};

export type JobCardBoardColumn = { items: JobCardListItem[]; count: number };
export type JobCardBoard = {
  columns: {
    NEW: JobCardBoardColumn;
    ACCEPTED: JobCardBoardColumn;
    IN_PROGRESS: JobCardBoardColumn;
    WAITING_APPROVAL: JobCardBoardColumn;
    REVISION_REQUESTED: JobCardBoardColumn;
  };
  closedCounts: { COMPLETED: number; CANCELLED: number };
};

type JobCardNoteBase = {
  id: string;
  jobCardId: string;
  note: string;
  invoiceNumber: string | null;
  createdAt: string;
};

export type JobCardOperationalNoteContext =
  | 'GENERAL'
  | 'SUBMIT_FOR_APPROVAL'
  | 'APPROVE'
  | 'REQUEST_REVISION'
  | 'CANCEL'
  | 'INVALIDATE';

export type JobCardNoteDto = JobCardNoteBase & (
  | {
      recordVersion: 0;
      author: {
        id: string;
        name: string;
        role: null;
        source: 'LEGACY_CURRENT';
      };
      workflowStage: null;
      context: null;
      relatedActivityId: null;
    }
  | {
      recordVersion: 1;
      author: {
        id: string;
        name: string;
        role: UserRole;
        source: 'SNAPSHOT';
      };
      workflowStage: JobCardStatus;
      context: JobCardOperationalNoteContext;
      relatedActivityId: string;
    }
);

export type JobCardNoteCursor = {
  createdAt: string;
  id: string;
};

export type PaginatedJobCardNotes = {
  items: JobCardNoteDto[];
  limit: number;
  nextCursor: JobCardNoteCursor | null;
};

export type ActivityRecord = {
  id: string;
  jobCardId: string;
  actorId: string | null;
  actorName: string | null;
  eventType: JobCardActivityEvent;
  oldValue: unknown;
  newValue: unknown;
  metadata: unknown;
  clientActionId: string | null;
  createdAt: Date;
};

export type JobCardActivityLocation =
  | {
      outcome: 'CAPTURED';
      approximateLabel: string | null;
      accuracyMeters: number;
      capturedAt: string;
      geocodingProvider: 'GOOGLE' | null;
    }
  | {
      outcome: 'UNAVAILABLE';
      reason: 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT'
        | 'UNSUPPORTED' | 'UNKNOWN';
    };

export type JobCardActivityDetails =
  | { kind: 'SALE_RELATION' }
  | {
      kind: 'SALE_DELIVERY';
      deliveryJobCardId: string;
      assignedTo: string;
      scheduledAt: string;
      itemCount: number;
      items: Array<{ productId: string; quantity: number }>;
    }
  | { kind: 'SALE_DETAILS'; changedFields: Array<'soldAt' | 'saleContact'> }
  | { kind: 'SALE_ITEM'; operation: 'ADDED' | 'UPDATED' | 'REMOVED'; itemId: string;
      productName: string; quantity: string; previousQuantity: string | null }
  | {
      kind: 'STATUS_TRANSITION';
      fromStatus: JobCardActivityStatus;
      toStatus: JobCardActivityStatus;
      reason: string | null;
      startLocation?: JobCardActivityLocation;
      submitLocation?: JobCardActivityLocation;
      /**
       * Slice 2 advisory comparison of this SUBMIT against its START
       * reference. Reader-gated like the SUBMIT capability flag: omitted
       * (not null) without opt-in or classification. No raw coordinates.
       */
      submitComparison?: JobCardSubmitLocationComparison;
    }
  | {
      kind: 'FIELDS_UPDATED';
      changedFields: Array<
        'title' | 'description' | 'customer' | 'contact' |
        'assignee' | 'priority' | 'dueDate' | 'scheduledAt'
        | 'scheduledEndsAt' | 'engagementKind'
      >;
    }
  | {
      kind: 'DELIVERY_ITEM';
      operation: 'ADDED' | 'UPDATED' | 'REMOVED';
      itemId: string;
      purpose: DeliveryPurpose | null;
      quantity: number | null;
    }
  | { kind: 'NOTE'; noteId: string }
  | { kind: 'MEETING_DETAILS'; changedFields: MeetingDetailField[] }
  | {
      /**
       * JOB-010 §5: the Staff member's own decline/release reason, so management
       * can act on it. Only the allowlisted code and trimmed text are projected.
       */
      kind: 'ASSIGNMENT_DECISION';
      decision: 'DECLINED' | 'RELEASED';
      reasonCode: JobAssignmentOfferDeclineReasonCode | null;
      reasonText: string | null;
      /** RESCUE-002: the typed solution the answer proposed, or null. */
      suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
      /** JOB-012: the Staff proposal, under the same reader scope. */
      proposedScheduledAt: string | null;
    }
  | {
      kind: 'CHANGE_REQUEST_RESOLVED';
      resolution: JobChangeRequestResolution;
    }
  | { kind: 'NONE' };

export type JobCardActivityDto = {
  id: string;
  jobCardId: string;
  eventType: JobCardActivityEvent;
  actor: { id: string; name: string } | null;
  details: JobCardActivityDetails;
  createdAt: string;
};

export type PaginatedJobCardActivity = Paginated<JobCardActivityDto>;

import type {
  CustomerScheduleConflictDetail,
  CustomerScheduleLevel,
  RecentVisitSummary,
} from './customer-schedule.js';

export type RoleProjectedCustomerScheduleEvaluation = {
  level: CustomerScheduleLevel;
  safeMessage: string | null;
  conflicts: CustomerScheduleConflictDetail[];
  recentVisit: RecentVisitSummary | null;
  suggestedAlternativeAt: string | null;
};

export type FollowUpSuggestion = {
  scheduledAt: string | null;
  type: JobCardType;
  assignedTo: string;
  followUpInstructions: string;
  evaluation: RoleProjectedCustomerScheduleEvaluation;
};

/**
 * 049: lifecycle intent processing budget. A PENDING intent reserves
 * exactly this long (expires_at = reserved_at + TTL, no renewal); an
 * expired/FAILED identity cannot renew and requires a new client action key.
 * Owned here (domain constant); config.ts only mirrors it as the env
 * default for JOB_CARD_LIFECYCLE_INTENT_TTL_MS.
 */
export const LIFECYCLE_INTENT_TTL_MS_DEFAULT = 60_000;
