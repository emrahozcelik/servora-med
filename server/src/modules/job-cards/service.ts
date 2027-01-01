import type { MeetingSource } from './meeting-submission.js';
import { unavailable as routineUnavailable, validateStart } from './routine-start.js';
import { parseRoutineStart, ROUTINE_START_OPERATION, routineStartHash, type RoutineStart } from './routine-start-command.js';
import { visitOrigin } from './visit-cycle.js';
import { parseTimePreference, timeContextId, type DraftTimePreference } from './draft-time-preference.js';
import { assertVisibleFollowUp, BRING_FORWARD_OPERATION, checkBringForward, parseBringForward, type BringForward } from './bring-forward.js';
import type { MeetingDecision, MeetingTarget } from './types.js';
import { meetingProposalInput, submitEvidence, type SubmissionProof } from './meeting-submission.js';
import { prepareDraft, evaluateDraft } from './meeting-draft.js';
import {
  assertV1Representable,
  buildMeetingDetailsV2,
  isMeetingSubmissionId,
  meetingSubmissionNotFound,
  parseMeetingContractVersion,
  parseMeetingHistoryPage,
  projectSubmissionDetail, projectApprovedPlan,
  projectSubmissionListItem,
  type MeetingDetailsV2Response,
} from './meeting-history-reader.js';
import { assertCriticalActionRequestHash, clientActionReused } from '../../db/critical-action.js';
import { uuidString } from './validation.js';
import { fieldApprovalIdentity, parseFieldVerification, type FieldVerificationInput } from './field-verification.js';
import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import { createHash, randomUUID } from 'node:crypto';
import { presentActivity } from './activity-presenter.js';
import { JobCardSaleService, mapSaleDeliveryAttemptIntegrityError, mapSaleIntegrityError, saleDeliveryAlreadyExists } from './sale-service.js';
import {
  SALE_APPROVAL_DELIVERY_SCHEDULE_FIELD,
  parseSaleApprovalDelivery,
  saleApprovalDeliveryNotAllowed,
  type SaleApprovalDeliveryInput,
} from './sale-approval-delivery-input.js';
import {
  notDeliveredConfirmationNotAllowed,
  parseSaleDeliveryAttemptInput,
} from './sale-delivery-attempt-input.js';
import {
  assessSaleDeliveryAttempts,
  deriveDeliveryEvidenceFromHistory,
  validateDeliveryChains,
} from './delivery-evidence.js';
import { parseDeliveryQuantity } from './delivery-input.js';
import {
  DELIVERY_CHAIN_READ_LIMIT,
  buildDeliveryContinuity,
  deliveryRetryRule,
  isLiveDeliveryAttempt,
} from './delivery-continuity.js';
import {
  assertCanCreateForAssignee,
  assertCanCreateFollowUp,
  assertCanListFollowUps,
  assertCanInvalidate,
  assertCanListOpenSubmissionLate,
  assertCanReadOverdueIncidentHistory,
  assertCanSendSubmissionReminder,
  assertCanGrantEarlyStartAuthorization,
  assertCanCreateChangeRequest,
  assertCanResolveChangeRequest,
  assertCanListOpenChangeRequests,
  assertCanReofferAssignment,
  assertCanAcceptAssignmentProposal,
  assertCanListAssignmentOffersNeedingAction,
  assertCanListRecoveryStaffCandidates,
  assertCanListUnacceptedPastStart,
  assertCanEdit, assertCanEditDeliveryActualTime,
  assertCanEditMeetingResult,
  assertCanTransition,
  assertCanViewMeetingResult,
  assertCreateAssignmentRequest,
  assertProductDeliveryJob,
  assertFollowUpSourceEligible,
  assertSalesMeetingJob,
  evaluateMeetingHeldDecisionEligibility,
  evaluatePastMeetingRecordEligibility,
  isPastMeetingResultPending,
  isRetrospectiveMeetingTimeValid,
  isTerminalJobStatus,
  getAllowedJobActions,
  getAllowedLifecycleCommands,
  resolveSourceAccess,
} from './policy.js';
import type {
  CriticalActionResult,
  CriticalActionWorkResult,
  DeliveryItemRecord,
  FollowUpSourceReference,
  JobCardRepository,
  MeetingSnapshotReader,
  JobCardTransaction,
  JobLifecycleInstants,
  LifecycleIntentClaim,
  LifecycleIntentReservation,
  LifecyclePairSide,
  NotePageQuery,
  PageQuery,
  ProductReference,
  PersistedFollowUpListItem,
  AssignmentOfferRecord,
  AssignmentOfferResponseSnapshot,
} from './repository.js';
import {
  deliveryItemCreateRequestHash,
  earlyStartAuthorizationRequestHash,
  acceptAssignmentProposalRequestHash,
  changeRequestCreateRequestHash,
  changeRequestResolveRequestHash,
  followUpCreateRequestHash,
  jobCardCreateRequestHash,
  lifecycleRequestHash,
  meetingDetailsUpdateRequestHash,
  productDeliveryCreateRequestHash,
  reofferAssignmentRequestHash,
  salePairLifecycleRequestHash,
  saleDeliveryAttemptRequestHash,
  type LifecycleLocationCapture,
} from './critical-action-request-hash.js';
import {
  PAIR_OPERATION_KEYS,
  expectedSaleVersionRequired,
  isLivePairSource,
  isPairOwnedTogether,
  noCoordinatedPair,
  redirectsSaleCommand,
  salePairAssigneeConflict,
  salePairRedirect,
  salePairStateConflict,
  type SalePairCommand,
} from './sale-pair-policy.js';
import {
  assignmentOfferRequiredState,
  assignmentProposalRequirement,
  assignmentProposedInterval,
  computeAcceptanceDueAt,
  decideAssignmentOfferOpen,
  deriveRecoveryTiming,
  effectiveAssignmentOfferState,
  isAssignmentOfferEligible,
  isAssignmentOfferJobType,
  isAssignmentProposalExpired,
  nextAssignmentOfferOpenedAt,
} from './assignment-offer-policy.js';
import { deriveRecoveryRisk } from './recovery-risk-policy.js';
import {
  buildRecoveryEvidence,
  type RecoveryEvidenceV1,
} from './intervention-recovery-evidence.js';
import {
  ACTIVE_JOB_CARD_STATUSES,
  DELIVERY_PURPOSES,
  JOB_CARD_ENGAGEMENT_KINDS,
  JOB_CARD_INVALIDATION_REASON_CODES,
  JOB_CARD_PRIORITIES,
  JOB_CARD_TYPES,
  type DeliveryPurpose,
  type JobCard,
  type JobCardActor,
  type JobCardAssignee,
  type JobCardBoard,
  type JobCardBoardQuery,
  type JobCardActivityEvent,
  type JobCardDetail,
  type JobCardEngagementKind,
  type FollowUpCreateInput,
  type FollowUpCreateReceipt,
  type FollowUpSourceSummary,
  type JobCardListItem,
  type JobCardListQuery,
  type JobCardMutationReceipt,
  type PaginatedFollowUpList,
  type JobCardOperationalNoteContext,
  type JobCardStatus,
  type JobPermissionSubject,
  type LifecycleCommand,
  type NormalizedJobCardCreateInput,
  type ProductDeliveryCreateInput,
  type JobCardPriority,
  type MeetingOutcome,
  type PersistedJobCardDetail,
  type PersistedJobCardListItem,
  type PaginatedOverdueIncidentHistory,
  type SubmissionLatenessSnapshot,
  type OpenSubmissionLateItem,
  LIFECYCLE_INTENT_TTL_MS_DEFAULT,
  MEETING_DETAIL_FIELDS,
  type MeetingDetails,
  type MeetingDetailsCandidate,
  type MeetingDetailsContact,
  type MeetingDetailsLegacyResponse,
  type MeetingDetailsReaderResponse,
  type MeetingDetailsView,
  type PatchMeetingDetailsInput,
  type ApproveFollowUpInput,
  type FollowUpProposal,
  type FollowUpProposalInput,
  type FollowUpProposalOrigin,
  type FollowUpSuggestion,
  type JobCardType,
  type RoleProjectedCustomerScheduleEvaluation,
  type CustomerSchedulePreviewInput,
  type AvailableSlotsInput,
  type AvailableSlotsResponse,
  type JobCardInvalidationInput,
  type EarlyStartAuthorizationInput,
  type EarlyStartAuthorizationReceipt,
  type CreateChangeRequestInput,
  type CreateChangeRequestReceipt,
  type ResolveChangeRequestInput,
  type ResolveChangeRequestReceipt,
  type OpenChangeRequestItem,
  type JobChangeRequestDecision,
  type JobChangeRequestReasonCode,
  type PatchChangeRequestResolution,
  JOB_CARD_DELIVERY_CREATE_FIELDS,
  JOB_CARD_DELIVERY_PATCH_FIELDS,
  JOB_CARD_PATCH_FIELDS,
  type AddJobCardDeliveryItemInput,
  type JobCardApproveInput,
  type JobCardCancelInput,
  type JobCardDeliveryItemInput,
  type JobCardLifecycleBaseInput,
  type JobCardPairLifecycleInput,
  type JobCardRecordPastMeetingInput,
  type JobCardRevisionInput,
  type JobCardStartInput,
  type JobCardSubmitInput,
  type PatchJobCardDeliveryItemInput,
  type PatchJobCardInput,
  type SubmissionReminderInput,
  type AssignmentOfferDecisionInput,
  type AcceptAssignmentProposalInput,
  type AcceptAssignmentProposalReceipt,
  type JobAssignmentOfferOpenedReason,
  type JobAssignmentOfferState,
  type JobAssignmentOfferUrgentReason,
  type JobAssignmentOfferWithdrawReasonCode,
  type JobAssignmentOfferView,
  type NeedsActionAssignmentOfferItem,
  type RecoveryStaffCandidatesResponse,
  type UnacceptedPastStartItem,
  type PastStartAcknowledgementInput,
  type ReofferAssignmentInput,
  type ReofferAssignmentReceipt,
  JOB_CHANGE_REQUEST_DECISIONS,
  JOB_CHANGE_REQUEST_REASON_CODES,
  JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES,
  JOB_ASSIGNMENT_OFFER_LEGACY_DECLINE_REASON_CODES,
  JOB_ASSIGNMENT_OFFER_SUGGESTED_SOLUTIONS,
  type JobAssignmentOfferSuggestedSolution,
} from './types.js';
import {
  jobCardInvalidationRequestHash,
} from './invalidation-input.js';
import {
  isoInstant,
  optionalBoundedString,
  optionalLifecycleNote,
  requireActionId,
  requireLifecycleReason,
  requireSubmissionNote,
  validation,
  boundedTrimmedString,
  codePointLength,
} from './validation.js';
import {
  normalizeFollowUpDueDate,
  parsePastStartAcknowledgement,
  priority as normalizePriority,
} from './create-input.js';
import {
  WeeklyReportCreationService,
  type WeeklyReportBulkRequestResult,
  type WeeklyReportCreateResult,
  type WeeklyReportJobCard,
  type WeeklyReportJobCardInput,
  type WeeklyReportJobCreatedInput,
} from '../weekly-reports/create.js';
import { updateWeeklyReportDraft } from '../weekly-reports/draft.js';
import { readWeeklyReportReference } from '../weekly-reports/reference.js';
import { WeeklyReportReadService } from '../weekly-reports/read.js';
import { appendWeeklyReportSubmission } from '../weekly-reports/submission.js';
import type {
  WeeklyReportDetail,
  WeeklyReportSubmission,
} from '../weekly-reports/types.js';
import type {
  WeeklyReportBulkRequestInput,
  WeeklyReportCreateInput,
  WeeklyReportDraftPatchInput,
} from '../weekly-reports/create-input.js';
import {
  WeeklyReportRemovalService,
  type WeeklyReportRemovalContext,
  type WeeklyReportRemovalJobCardChange,
} from '../weekly-reports/removal.js';
import type { WeeklyReportRemovalInput } from '../weekly-reports/removal-input.js';
import { JobCardNotesService, type CreateNoteInput } from './notes-service.js';
import {
  evaluateSubmission,
  validateSubmission,
  type SubmissionEvaluation,
} from './submission-policy.js';
import { validateMeetingDetailsCandidate } from './meeting-details-input.js';
import {
  filterAvailableSlotCandidates,
  generateAvailableSlotCandidates,
} from './available-slots.js';
import type { AvailableSlotCandidate } from './available-slots.js';
import {
  isFollowUpSlotBlocked,
  iterateFollowUpSlotCandidates,
  resolveFollowUpSearchHorizonAt,
} from './follow-up-auto-scheduler.js';
import {
  evaluateCustomerSchedule,
  isOnSiteJobType,
  MAX_TZ_OFFSET_MS,
  type CustomerScheduleEvaluation,
  type CustomerFrequencyAdvisory,
} from './customer-schedule.js';
import {
  FREQUENT_VISIT_WINDOW_DAYS,
  FREQUENT_VISIT_ADVISORY_THRESHOLD,
  FOLLOW_UP_SEARCH_HORIZON_DAYS,
  defaultFollowUpInstructions,
  defaultFollowUpType,
  earliestFollowUpAllowedAt,
  followUpTargetInstant,
  assertFollowUpCancelContinuity,
  parseFollowUpCancelContinuity,
  requiresMandatoryFollowUpProposal,
  type FollowUpCancelContinuity,
  type FollowUpProposalFields,
} from './follow-up-policy.js';
import {
  canonicalScheduledDurationMs,
  canonicalScheduledEnd,
  hasValidPlannedInterval,
  persistedScheduledDurationMs,
} from './job-card-duration.js';
import {
  mapJobCardActivityToRealtime,
} from '../realtime/event-mapper.js';
import {
  createJobCardNotificationDrafts,
} from '../notifications/policy.js';
import {
  NOOP_REALTIME_EVENT_PUBLISHER,
  type RealtimeEventPublisher,
} from '../realtime/event-bus.js';
import type {
  RealtimeEventRecord,
} from '../realtime/types.js';
import type { AppendedActivity } from './repository.js';
import { lockAssigneesInOrder } from './assignee-lock.js';
import type { AppendWebPushDeliveriesInput } from '../web-push/repository.js';
import type { ReverseGeocoder } from './reverse-geocoder.js';
import {
  parseActionLocationCapture,
  parseStartLocationCapture,
  type ActionLocationCapture,
  type StartLocationCapture,
} from './start-location-input.js';
import type {
  JobActionLocationAction,
  JobActionLocationCapture,
  JobActionLocationComparison,
} from './location-types.js';
import {
  DEFAULT_SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS,
  DEFAULT_SUBMIT_LOCATION_WARNING_DISTANCE_METERS,
  classifySubmitLocationComparison,
  haversineMeters,
  type SubmitLocationComparisonPolicy,
} from './submit-location-comparison.js';
import type { ReverseGeocodingQuotaGuard } from '../geocoding/reverse-geocoding-quota.js';
import type { NotificationDraft } from '../notifications/types.js';
import { normalizeExpiryDate } from './delivery-input.js';
import {
  CORRECTION_DEADLINE_DEFAULT_HOURS,
  CORRECTION_DEADLINE_MAX_DAYS,
  CORRECTION_DEADLINE_MIN_HOURS,
  effectiveSubmissionDeadlineAt,
  lateStartDeadlineAt,
  submissionBreachInstant,
  type OverdueIncidentDelayType,
  type OverdueIncidentIdentity,
  type OverdueIncidentSource,
} from './overdue-incidents.js';
import {
  materializeApprovalWaitIfBreached as produceApprovalWaitBreach,
  materializeLateStartIfBreached as produceLateStartBreach,
  materializeLateSubmissionIfBreached as produceLateSubmissionBreach,
  overdueRevisionMissingError,
  resolveGoverningRevision,
  type OverdueBreachEvaluation,
} from './overdue-breach-producer.js';

/**
 * OVR-2 fail mode for the shared breach producer: a request-driven producer
 * treats a missing governing revision (or any other unprovable evidence) as an
 * invariant violation, while the OVR-3 scanner skips it. Only the mode lives
 * here; the eligibility decision itself is shared.
 */
function unwrapBreach(evaluation: OverdueBreachEvaluation): OverdueIncidentIdentity | null {
  if (evaluation.kind === 'unprovable' && evaluation.reason === 'REVISION_MISSING') {
    throw overdueRevisionMissingError();
  }
  return evaluation.kind === 'breached' ? evaluation.identity : null;
}

type PatchInput = PatchJobCardInput;

/** OVR-5b §4.11 / RESCUE-003/B: the atomic JOB-010 resolution carried by a job patch. */
type ChangeRequestResolutionInput = PatchChangeRequestResolution;

/** OVR-5b §4.11 / RESCUE-003/B: the resolutions a job patch may record. */
const PATCH_CHANGE_REQUEST_RESOLUTIONS = ['RESCHEDULED', 'CORRECTED'] as const;

/** OVR-5b §4.11: the complete nested shape; no other key is accepted. */
const CHANGE_REQUEST_RESOLUTION_FIELDS: readonly string[] = [
  'changeRequestId', 'resolution', 'note',
];
type DeliveryInput = JobCardDeliveryItemInput;
type AddDeliveryInput = AddJobCardDeliveryItemInput;
type PatchDeliveryInput = PatchJobCardDeliveryItemInput;
type LifecycleInput = JobCardLifecycleBaseInput & { note?: string | null };
type PairLifecycleInput = MeetingTarget & JobCardPairLifecycleInput & { note?: string | null };
type SubmitInput = JobCardSubmitInput;
type ApproveInput = JobCardApproveInput;
type StartInput = JobCardStartInput;
type RevisionInput = JobCardRevisionInput;
type CancelInput = JobCardCancelInput;
// Preserve the original identity of all approvals without a hold decision.
function approvalIdentity(base: string, releaseHeldSlot?: string, evidence?: FieldVerificationInput, definition?: LifecycleDefinition) {
  if (definition?.meetingSubmissionId || definition?.meetingDecision) {
    base = createHash('sha256').update(JSON.stringify(['MEETING_RESOLUTION', base,
      definition.meetingSubmissionId ?? null, definition.meetingDecision ?? null])).digest('hex');
  }
  if (definition?.expectedVisitCycle) {
    const { id, version } = definition.expectedVisitCycle;
    base = createHash('sha256').update(JSON.stringify(['VISIT_CYCLE', base, id, version])).digest('hex');
  }
  return fieldApprovalIdentity(base, evidence, releaseHeldSlot);
}

type PairLifecycleDefinition = LifecycleDefinition & { command: SalePairCommand };

/** §4.2: the resolved coordination of the command being executed. */
type PairPlan =
  | {
    kind: 'single';
    /** The anchor card's type, known once the pair was read (APPROVE always reads it). */
    cardType?: JobCardType;
  }
  | {
    kind: 'pair';
    command: SalePairCommand;
    visit: LifecyclePairSide;
    sale: LifecyclePairSide;
    expectedSaleVersion: number;
  };

/** SALE-002 §4.6: everything one pair command's work callback reads. */
type PairLifecycleContext = {
  callbackBaseHash?: string;
  actor: JobCardActor;
  plan: Extract<PairPlan, { kind: 'pair' }>;
  definition: LifecycleDefinition;
  requestTime: Date;
  clientActionId: string;
  expectedVersion: number;
  actionLocation?: { action: JobActionLocationAction; capture: JobActionLocationCapture };
};

type PairWorkInput = {
  context: PairLifecycleContext;
  visit: JobCard;
  sale: JobCard;
  lockedAssignees: ReadonlyMap<string, JobCardAssignee>;
};

function assertFollowUpMinimumLead(input: {
  meetingAt: string | null;
  requestTime: Date;
  scheduledAt: Date;
}) {
  const earliestAllowedAt = earliestFollowUpAllowedAt({
    meetingAt: input.meetingAt === null ? null : new Date(input.meetingAt),
    requestAt: input.requestTime,
  });
  if (input.scheduledAt.valueOf() < earliestAllowedAt.valueOf()) {
    throw new AppError(
      'FOLLOW_UP_PROPOSAL_INVALID',
      400,
      'Takip işi planı için görüşme/işlem zamanından en az 15 dakika sonrası seçilmelidir.',
    );
  }
}

function parseCycleRef(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => key !== 'id' && key !== 'version')) throw validation('expectedVisitCycle');
  const { id, version } = value as Record<string, unknown>;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) throw validation('expectedVisitCycle');
  return { id: uuidString(id, 'expectedVisitCycle').toLowerCase(), version };
}

type LifecyclePresentation = { includeSubmitLocationCapability?: boolean; meetingContractVersion?: unknown };

function meetingTarget(input: MeetingTarget) {
  return input.meetingSubmissionId === undefined ? undefined
    : uuidString(input.meetingSubmissionId, 'meetingSubmissionId').toLowerCase();
}

async function stageDecision(tx: JobCardTransaction, actor: JobCardActor, job: JobCard,
  definition: LifecycleDefinition, storedCorrectionDueAt: Date | null, sale?: JobCard) {
  const { command, meetingSubmissionId: target, meetingDecision: decision } = definition;
  if (command !== 'APPROVE' && command !== 'REQUEST_REVISION'
    && command !== 'WITHDRAW_FROM_APPROVAL' && command !== 'CANCEL') return;
  if (!tx.stageMeetingResolution && (target || decision)) throw validation('meetingSubmissionId');
  if (definition.cancelContinuity?.decision === 'CANCEL_ONCE' && !tx.meetingSource?.oneOff) {
    throw validation('followUpContinuity');
  }
  await tx.stageMeetingResolution?.({
    actor, job, sale, kind: command, target, decision, cancelContinuity: definition.cancelContinuity,
    expectedVisitCycle: definition.expectedVisitCycle, v2: definition.meetingContractVersion === '2',
    reason: definition.revisionReason ?? definition.cancelReason ?? definition.note,
    correctionDueAt: storedCorrectionDueAt?.toISOString() ?? null, scheduledAt: definition.approveFollowUp?.scheduledAt,
  });
}

type LifecycleDefinition = MeetingTarget & {
  expectedVisitCycle?: ApproveInput['expectedVisitCycle'];
  meetingDecision?: MeetingDecision;
  meetingContractVersion?: unknown;
  releaseHeldSlot?: string;
  command: LifecycleCommand;
  operationKey: string;
  target: JobCardStatus;
  event: JobCardActivityEvent;
  note: string | null;
  revisionReason: string | null;
  cancelReason: string | null;
  noteContext: JobCardOperationalNoteContext | null;
  followUpProposal?: FollowUpProposalInput;
  approveFollowUp?: ApproveFollowUpInput;
  fieldVerification?: FieldVerificationInput;
  /** SALE-002 §5: the delivery the approval opens; only ever set on APPROVE. */
  saleDelivery?: SaleApprovalDeliveryInput;
  cancelContinuity?: FollowUpCancelContinuity | null;
  /** JOB-010 release 2b: the Staff decline/release reason, part of the hash. */
  assignmentReason?: {
    code: string;
    text: string;
    /** RESCUE-002: the typed solution the answer proposes. */
    suggestedSolution?: JobAssignmentOfferSuggestedSolution | null;
    /** JOB-012: the proposed time a schedule-conflict answer carries. */
    proposedScheduledAt?: string | null;
  } | null;
  /**
   * OVR-5b §3.8: normalized REQUEST_REVISION correction deadline. Undefined
   * when the client did not send it, so the request hash stays identical.
   */
  correctionDueAt?: string;
  /**
   * PM past-meeting recovery: normalized `meetingAt` supplied to
   * `RECORD_PAST_MEETING`. Undefined for every other lifecycle command.
   */
  meetingAt?: string;
};

type OverdueRecoveryTarget = Pick<
  OverdueIncidentIdentity,
  'organizationId' | 'jobCardId' | 'delayType' | 'episodeNo'
>;

/** OVR-5b §4: the only delay types an authorized extension can end. */
type OpenDeadlineDelayType = Extract<
  OverdueIncidentDelayType,
  'LATE_START' | 'LATE_SUBMISSION'
>;

type ValidatedFollowUpProposal = FollowUpProposalFields & {
  assignee: JobCardAssignee;
};

function parseDeliveredAt(value: string | null): Date | null {
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 400, 'Teslim ürünü bilgileri geçersiz.');
  }
  const deliveredAt = new Date(value);
  if (Number.isNaN(deliveredAt.getTime())) {
    throw new AppError('VALIDATION_ERROR', 400, 'Teslim ürünü bilgileri geçersiz.');
  }
  return deliveredAt;
}

type DeliveryProductSnapshot = Pick<ProductReference, 'id' | 'name' | 'sku' | 'model' | 'unit'>;

/**
 * Maps a delivery item to its persistence record. Callers validate a supplied
 * quantity with `parseDeliveryQuantity`; the patch path deliberately passes a
 * legacy current quantity through unchanged when no new quantity was supplied.
 */
function deliveryRecord(organizationId: string, jobCardId: string, input: DeliveryInput, product: DeliveryProductSnapshot): Omit<DeliveryItemRecord, 'id'> {
  const deliveredAt = parseDeliveredAt(input.deliveredAt);
  if (!DELIVERY_PURPOSES.includes(input.deliveryPurpose) || !input.productId) {
    throw new AppError('VALIDATION_ERROR', 400, 'Teslim ürünü bilgileri geçersiz.');
  }
  return { organizationId, jobCardId, productId: product.id, deliveryPurpose: input.deliveryPurpose,
    deliveredAt, quantity: input.quantity, unit: product.unit, productNameSnapshot: product.name,
    productSkuSnapshot: product.sku, productModelSnapshot: product.model, lotNo: input.lotNo?.trim() || null,
    serialNo: input.serialNo?.trim() || null, expiryDate: normalizeExpiryDate(input.expiryDate),
    deliveryNote: input.deliveryNote?.trim() || null };
}

const MAX_INITIAL_DELIVERY_ITEMS = 25;

type InitialDeliveryItem = { productId: string; quantity: number };

function assertInitialProductDeliveryItems(input: { items?: ReadonlyArray<InitialDeliveryItem> }) {
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > MAX_INITIAL_DELIVERY_ITEMS) {
    throw new AppError('VALIDATION_ERROR', 400, 'Teslim ürünleri geçersiz.');
  }
  const seen = new Set<string>();
  for (const item of input.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
      || typeof item.productId !== 'string' || !item.productId.trim()
      || seen.has(item.productId)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Teslim ürünleri geçersiz.');
    }
    parseDeliveryQuantity(item.quantity, 'items.quantity');
    seen.add(item.productId);
  }
}

/**
 * Normalized delivery intent carried by a PRODUCT_DELIVERY follow-up. The
 * child JobCard and its initial lines are created in one transaction, so the
 * batch contract is validated exactly like a normal delivery create.
 */
function followUpDeliveryIntent(input: FollowUpCreateInput): {
  deliveryPurpose: DeliveryPurpose;
  deliveryNote: string | null;
  items: InitialDeliveryItem[];
} | null {
  if (input.type !== 'PRODUCT_DELIVERY') return null;
  if (input.deliveryPurpose === null || input.deliveryPurpose === undefined
    || !DELIVERY_PURPOSES.includes(input.deliveryPurpose)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Ürün teslimi oluşturma bilgileri geçersiz.');
  }
  const items = input.items ?? [];
  assertInitialProductDeliveryItems({ items });
  return {
    deliveryPurpose: input.deliveryPurpose,
    deliveryNote: input.deliveryNote ?? null,
    items,
  };
}

function assertKnownFields(input: object, allowed: readonly string[]) {
  if (Object.keys(input).some((key) => !allowed.includes(key))) {
    throw new AppError('VALIDATION_ERROR', 400, 'İstek desteklenmeyen alan içeriyor.');
  }
}

function invariantViolation(): never {
  throw new AppError(
    'INVARIANT_VIOLATION',
    500,
    'İş kaydının yapılandırılmış görüşme bilgileri bulunamadı.',
  );
}

function followUpInvariantViolation(): never {
  throw new AppError(
    'INVARIANT_VIOLATION',
    500,
    'Takip işinin kaynak bağlantısı geçersizdir.',
  );
}

/**
 * Role projection for assignee calendar conflicts on calendar mutations: STAFF actors get
 * the same code/status/message but never the conflict details (which may
 * expose other staff members' plans). MANAGER/ADMIN keep the rich details.
 */
function projectCalendarConflict(actor: JobCardActor, error: AppError): AppError {
  if (actor.role === 'STAFF' && error.code === 'CALENDAR_CONFLICT') {
    return new AppError(error.code, error.statusCode, error.message, { conflicts: [] });
  }
  return error;
}

/**
 * JOB-012: a Staff proposal must start after the 049 reservation instant.
 * Checked in the reservation preflight and again in finalize against the same
 * `reserved_at`, never against the service-entry clock.
 */
function assertProposalInFuture(proposedScheduledAt: string | null, reservedAt: Date) {
  if (proposedScheduledAt === null) return;
  if (Date.parse(proposedScheduledAt) > reservedAt.valueOf()) return;
  throw new AppError(
    'VALIDATION_ERROR',
    400,
    'Önerilen zaman gelecekte olmalı.',
    { fieldErrors: { proposedScheduledAt: 'Önerilen zaman gelecekte olmalı.' } },
  );
}

function offerFieldDetails(field: string | undefined, message: string) {
  return field === undefined ? null : { fieldErrors: { [field]: message } };
}

type SaleLinkedDeliveryResult = {
  deliveryJobCardId: string;
  /** The delivery's version after every initial item was added. */
  deliveryVersion: number;
  realtimeEvents: RealtimeEventRecord[];
};

/** SALE-002 §5.1 / SALE-003.1C: the delivery card a sale command created. */
type SaleApprovalDeliveryResult = SaleLinkedDeliveryResult;

/** SALE-003.1C §4.2: the sale is not a COMPLETED BUSINESS sale. */
function saleDeliveryNotEligible() {
  return new AppError(
    'SALE_NOT_ELIGIBLE',
    409,
    'Teslim denemesi yalnız tamamlanmış bir BUSINESS satış için açılabilir.',
  );
}

/** SALE-003.1C §4.2: the previous attempt is missing, extra or not the tip. */
function saleDeliveryChainConflict() {
  return new AppError(
    'SALE_DELIVERY_CHAIN_CONFLICT',
    409,
    'Teslim denemesi zinciri bu istekle çelişiyor.',
  );
}

/** SALE-003.1C §4.2: the chain or the evidence class needs reconciliation. */
function saleDeliveryReconciliationRequired() {
  return new AppError(
    'SALE_DELIVERY_RECONCILIATION_REQUIRED',
    409,
    'Teslim denemesi geçmişi mutabakat gerektiriyor.',
  );
}

type DecodedLifecycleReceipt = {
  visitCycle?: JobCardMutationReceipt['visitCycle'];
  meetingSubmissionId?: string;
  meetingResolutionId?: string;
  meetingSaleId?: string;
  jobCardId: string;
  evaluatedAt: Date | null;
  followUpJobCardId: string | null;
  /** SALE-002 §5.1: the sale a coordinated command moved (anchor is the visit). */
  linkedSaleJobCardId: string | null;
  /** SALE-002 §5.1: the delivery card the approval created atomically. */
  deliveryJobCardId: string | null;
  submitLocationComparison: JobActionLocationComparison | null;
};

function decodeJobCardMutationReceipt(value: unknown): DecodedLifecycleReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('INVARIANT_VIOLATION', 500, 'JobCard işlem sonucu geçersizdir.');
  }
  const record = value as Record<string, unknown>;
  const jobCardId = Object.hasOwn(record, 'jobCardId') ? record.jobCardId : record.id;
  if (typeof jobCardId !== 'string' || !jobCardId) {
    throw new AppError('INVARIANT_VIOLATION', 500, 'JobCard işlem sonucu geçersizdir.');
  }
  let evaluatedAt: Date | null = null;
  if (typeof record.evaluatedAt === 'string') {
    const parsed = new Date(record.evaluatedAt);
    if (!Number.isNaN(parsed.valueOf())) evaluatedAt = parsed;
  }
  const followUpJobCardId = typeof record.followUpJobCardId === 'string'
    ? record.followUpJobCardId
    : null;
  // SALE-002 §5.1 (R22): pair receipts carry the ids of the cards the command
  // actually created or moved. Decoded tolerantly so every receipt written
  // before SALE-002 keeps replaying byte-identically.
  const linkedSaleJobCardId = typeof record.linkedSaleJobCardId === 'string'
    ? record.linkedSaleJobCardId
    : null;
  const deliveryJobCardId = typeof record.deliveryJobCardId === 'string'
    ? record.deliveryJobCardId
    : null;
  // Slice 2: advisory comparison carried on the receipt. Tolerantly decoded:
  // rows persisted before Slice 2 (or non-SUBMIT commands) simply yield null.
  // Server-computed at finalize time; never client-supplied.
  const rawComparison = record.submitLocationComparison;
  let submitLocationComparison: JobActionLocationComparison | null = null;
  if (rawComparison && typeof rawComparison === 'object' && !Array.isArray(rawComparison)) {
    const candidate = rawComparison as Record<string, unknown>;
    if ((candidate.outcome === 'MATCH' || candidate.outcome === 'DIFFERENT'
        || candidate.outcome === 'UNRELIABLE')
      && typeof candidate.referenceActivityId === 'string'
      && typeof candidate.distanceMeters === 'number'
      && Number.isFinite(candidate.distanceMeters)
      && candidate.distanceMeters >= 0) {
      submitLocationComparison = {
        referenceActivityId: candidate.referenceActivityId,
        distanceMeters: candidate.distanceMeters,
        outcome: candidate.outcome,
      };
    }
  }
  let visitCycle;
  if (record.visitCycle !== undefined) {
    try { visitCycle = parseCycleRef(record.visitCycle); }
    catch { invariantViolation(); }
  }
  return { jobCardId, evaluatedAt, visitCycle,
    meetingResolutionId: typeof record.meetingResolutionId === 'string' ? record.meetingResolutionId : undefined,
    meetingSubmissionId: typeof record.meetingSubmissionId === 'string' ? record.meetingSubmissionId : undefined,
    meetingSaleId: typeof record.meetingSaleId === 'string' ? record.meetingSaleId : undefined,
    followUpJobCardId, linkedSaleJobCardId, deliveryJobCardId, submitLocationComparison };
}

function assertCurrentVisitActor(actor: JobCardActor, current: JobCardAssignee | null | undefined) {
  if (!current?.isActive || current.id !== actor.id || current.organizationId !== actor.organizationId
    || current.role !== actor.role) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
}

function assertStaffStartActor(actor: JobCardActor) {
  if (actor.role !== 'STAFF') {
    throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
  }
}

function assertPlannedIntervalForStart(job: Pick<JobCard, 'type' | 'scheduledAt' | 'scheduledEndsAt'>) {
  if (!hasValidPlannedInterval(job.type, job.scheduledAt, job.scheduledEndsAt)) {
    throw new AppError(
      'SCHEDULED_INTERVAL_REQUIRED',
      400,
      'Bu iş türü başlatılmadan önce geçerli bir planlanan zaman aralığı gereklidir.',
    );
  }
}

function meetingDetailsResponse(
  jobCardId: string,
  jobCardVersion: number,
  view: MeetingDetailsView,
): MeetingDetails {
  // ENG-2a: the 087 typed state gates V1 but is never part of the V1 shape.
  const { typedState: _typedState, ...details } = view;
  void _typedState;
  return {
    jobCardId,
    ...details,
    unsuccessfulReason: details.unsuccessfulReason ?? null,
    metContactId: details.metContactId ?? null,
    metContact: details.metContact ?? null,
    jobCardVersion,
  };
}

/**
 * Slice 3 reader projection. The canonical response (persisted in the
 * idempotency receipt) always carries the met-contact fields; this boundary
 * maps it to the requested reader shape:
 * - legacy readers never receive `metContactId`/`metContact`;
 * - opted-in readers always receive both keys, including replays of pre-056
 *   receipts that predate the met-contact column (truthfully `null`).
 */
function projectMeetingDetailsResponse(
  response: MeetingDetails | MeetingDetailsLegacyResponse,
  includeMetContact: boolean,
): MeetingDetailsReaderResponse {
  const carriesMetFields = Object.hasOwn(response, 'metContactId');
  if (includeMetContact === carriesMetFields) return response;
  if (!includeMetContact) {
    const { metContactId: _metContactId, metContact: _metContact, ...legacy } = response as MeetingDetails;
    return legacy;
  }
  return { ...response, metContactId: null, metContact: null };
}

function lifecycleReason(value: unknown, field: 'revisionReason' | 'cancelReason') {
  if (typeof value !== 'string' || !value.trim()) {
    const revision = field === 'revisionReason';
    throw new AppError(
      revision ? 'REVISION_REASON_REQUIRED' : 'CANCEL_REASON_REQUIRED',
      400,
      revision ? 'Düzeltme nedeni zorunludur.' : 'İptal nedeni zorunludur.',
    );
  }
  return requireLifecycleReason(value, field);
}

// OVR-5b §3 / §4: the two correction-deadline validation failures keep their
// accepted field error and Turkish text in one place.
const CORRECTION_DUE_AT_SYNTAX_MESSAGE = 'Geçerli bir düzeltme son tarihi seçin.';
const CORRECTION_DUE_AT_BOUNDS_MESSAGE =
  'Düzeltme son tarihi en az 1 saat, en fazla 14 gün sonrası olmalı.';

function correctionDueAtError(message: string) {
  return new AppError('VALIDATION_ERROR', 400, message, {
    fieldErrors: { correctionDueAt: message },
  });
}

/** OVR-5b §4.11: every field-level change-request resolution failure. */
function changeRequestResolutionError(message: string) {
  return new AppError('VALIDATION_ERROR', 400, message, {
    fieldErrors: { changeRequestResolution: message },
  });
}

/**
 * OVR-5b §3.1 syntax gate. Runs before the lifecycle intent claim and the
 * request hash, so an invalid value never creates a reservation. An absent key
 * and an explicit `undefined` both mean "not sent": the hash then stays
 * byte-identical to a pre-5b REQUEST_REVISION.
 */
function revisionCorrectionDueAt(input: { correctionDueAt?: unknown }): string | undefined {
  const value = input.correctionDueAt;
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw correctionDueAtError(CORRECTION_DUE_AT_SYNTAX_MESSAGE);
  try {
    return isoInstant(value, 'correctionDueAt');
  } catch {
    throw correctionDueAtError(CORRECTION_DUE_AT_SYNTAX_MESSAGE);
  }
}

/**
 * OVR-5b §4.5: the optional deadline-extension reason. Missing, explicit
 * `undefined` and blank all mean "no reason"; a non-string or more than 500
 * trimmed code points is a validation failure whenever a value is supplied.
 */
function patchDeadlineExtensionReason(input: { deadlineExtensionReason?: unknown }): string | null {
  const value = input.deadlineExtensionReason;
  if (value === undefined) return null;
  if (typeof value !== 'string') {
    const message = 'Tarih değişikliği gerekçesi geçersiz.';
    throw new AppError('VALIDATION_ERROR', 400, message, {
      fieldErrors: { deadlineExtensionReason: message },
    });
  }
  const trimmed = value.trim();
  if (codePointLength(trimmed) > 500) {
    const message = 'Tarih değişikliği gerekçesi en fazla 500 karakter olabilir.';
    throw new AppError('VALIDATION_ERROR', 400, message, {
      fieldErrors: { deadlineExtensionReason: message },
    });
  }
  return trimmed === '' ? null : trimmed;
}

/**
 * OVR-5b §4.11: the atomic change-request resolution carried by a deadline
 * patch. Shape errors are always the field-level validation failure; whether
 * the request exists, belongs to this job and is still open is decided under
 * the locks. Only the three accepted keys exist: an unknown nested key would
 * otherwise be silently dropped by a direct caller.
 */
function patchChangeRequestResolution(
  input: { changeRequestResolution?: unknown },
): ChangeRequestResolutionInput | null {
  if (!Object.hasOwn(input, 'changeRequestResolution')) return null;
  const message = 'Değişiklik talebi sonuçlandırma bilgisi geçersiz.';
  const fail = () => changeRequestResolutionError(message);
  const raw = input.changeRequestResolution;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw fail();
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).some((key) => !CHANGE_REQUEST_RESOLUTION_FIELDS.includes(key))) {
    throw fail();
  }
  try {
    uuidString(record.changeRequestId, 'changeRequestResolution');
  } catch {
    throw fail();
  }
  if (typeof record.resolution !== 'string'
    || !(PATCH_CHANGE_REQUEST_RESOLUTIONS as readonly string[]).includes(record.resolution)) {
    throw fail();
  }
  const note = record.note;
  if (note !== undefined && note !== null && typeof note !== 'string') throw fail();
  const trimmedNote = typeof note === 'string' ? note.trim() : null;
  if (trimmedNote !== null && codePointLength(trimmedNote) > 2_000) throw fail();
  const resolution = record.resolution as (typeof PATCH_CHANGE_REQUEST_RESOLUTIONS)[number];
  if (resolution === 'CORRECTED') {
    // RESCUE-003/B: the note is the management attestation of how the
    // persisted correction addressed the open request, never optional filler.
    if (trimmedNote === null || trimmedNote === '') {
      throw changeRequestResolutionError(
        'Düzeltme kapanışı için düzeltmenin talebi nasıl karşıladığını açıklayan bir not zorunludur.',
      );
    }
    return {
      changeRequestId: record.changeRequestId as string,
      resolution,
      note: trimmedNote,
    };
  }
  return {
    changeRequestId: record.changeRequestId as string,
    resolution,
    note: trimmedNote === null || trimmedNote === '' ? null : trimmedNote,
  };
}

export class JobCardService {
  private readonly notesService: JobCardNotesService;
  private readonly saleService: JobCardSaleService;
  private readonly weeklyReportCreation: WeeklyReportCreationService<JobCardTransaction>;
  private readonly weeklyReportReads: WeeklyReportReadService;
  private readonly weeklyReportRemoval: WeeklyReportRemovalService<JobCardTransaction>;

  constructor(
    private readonly repository: JobCardRepository,
    private readonly now: () => Date = () => new Date(),
    private readonly realtimePublisher: RealtimeEventPublisher =
      NOOP_REALTIME_EVENT_PUBLISHER,
    private readonly geolocation: Readonly<{
      enabled: boolean;
      reverseGeocoder?: ReverseGeocoder;
      reverseGeocoderTimeoutMs?: number;
      quotaGuard?: ReverseGeocodingQuotaGuard;
      submitLocationWarningDistanceMeters?: number;
      submitLocationMaxReliableAccuracyMeters?: number;
    }> = { enabled: false },
    private readonly webPush: Readonly<{
      enabled: boolean;
    }> = { enabled: false },
    private readonly calendar: Readonly<{
      enabled: boolean;
      reminderLeadMinutes: number;
    }> = { enabled: false, reminderLeadMinutes: 30 },
    private readonly lifecycle: Readonly<{
      intentTtlMs?: number;
    }> = {},
    /**
     * JOB-010 release 2b: the assignment acceptance window. Off by default, so
     * a deployment that never sets JOB_ASSIGNMENT_WINDOW_ENABLED keeps the
     * release 2a behaviour exactly.
     */
    private readonly assignmentWindow: Readonly<{
      enabled: boolean;
    }> = { enabled: false },
    /**
     * SALE-003.1C: `SALE_DELIVERY_ATTEMPTS_ENABLED`. Off by default, so a
     * deployment that never sets the flag keeps slice B exactly: the command
     * rejects and the continuity read offers no action.
     */
    private readonly saleDeliveryAttempts: Readonly<{
      enabled: boolean;
    }> = { enabled: false },
    private readonly outcomePrerequisitesReady = false,
  ) {
    this.notesService = new JobCardNotesService(repository);
    this.saleService = new JobCardSaleService(repository, now,
      (tx, job, activity, event, actorId) => this.appendRealtimeForActivity(tx, {
        activity, organizationId: job.organizationId, jobCardId: job.id, actorUserId: actorId,
        event, jobType: job.type, beforeAssigneeId: null, afterAssigneeId: job.assignedTo, customerId: job.customerId,
      }), (events) => this.publishRealtime(events));
    this.weeklyReportReads = new WeeklyReportReadService(repository);
    this.weeklyReportRemoval = new WeeklyReportRemovalService(repository, this.weeklyReportReads, {
      invalidateForRemoval: (tx, removal) => this.invalidateJobCardForWeeklyReportRemoval(tx, removal),
      recordInvalidation: (tx, removal, change) => this.recordWeeklyReportJobInvalidation(tx, removal, change),
      finishRemoval: (tx, removal, version, activity) => this.finishWeeklyReportJobRemoval(tx, removal, version, activity),
    }, () => this.now());
    this.weeklyReportCreation = new WeeklyReportCreationService(
      repository,
      {
        lockAndAuthorizeTargets: (tx, actor, ids) => this.lockWeeklyReportTargets(tx, actor, ids),
        create: (tx, actor, input) => this.createWeeklyReportJobCard(tx, actor, input),
        recordCreated: (tx, actor, job, input) => this.recordWeeklyReportJobCreated(tx, actor, job, input),
      },
      () => this.now(),
      (events) => this.publishRealtime(events),
    );
  }

  private publishRealtime(events: readonly RealtimeEventRecord[]) {
    for (const event of events) {
      this.realtimePublisher.publish(event);
    }
  }

  /**
   * 049: lifecycle intent processing budget. Configured via
   * JOB_CARD_LIFECYCLE_INTENT_TTL_MS, defaulting to the domain constant.
   */
  private intentTtlMs(): number {
    return this.lifecycle.intentTtlMs ?? LIFECYCLE_INTENT_TTL_MS_DEFAULT;
  }

  /** JOB-010 release 2b: single read of the activation flag. */
  private assignmentWindowEnabled(): boolean {
    return this.assignmentWindow.enabled === true;
  }

  /**
   * Slice 2 advisory comparison policy. Configured via
   * SUBMIT_LOCATION_WARNING_DISTANCE_METERS /
   * SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS, defaulting to the domain
   * constants. Server-owned SSOT: the web client never duplicates these.
   */
  private submitLocationComparisonPolicy(): SubmitLocationComparisonPolicy {
    return {
      warningDistanceMeters: this.geolocation.submitLocationWarningDistanceMeters
        ?? DEFAULT_SUBMIT_LOCATION_WARNING_DISTANCE_METERS,
      maxReliableAccuracyMeters: this.geolocation.submitLocationMaxReliableAccuracyMeters
        ?? DEFAULT_SUBMIT_LOCATION_MAX_RELIABLE_ACCURACY_METERS,
    };
  }

  /**
   * Every scheduling writer acquires User rows before JobCard, Customer, or
   * Calendar rows. Sorting and de-duplicating the ids makes multi-assignee
   * operations use one deterministic User lock order as well.
   */
  private async lockUsersInOrder(
    transaction: JobCardTransaction,
    organizationId: string,
    userIds: readonly (string | null | undefined)[],
  ) {
    return lockAssigneesInOrder(transaction, organizationId, userIds);
  }

  /**
   * Lock scheduling/note users with FOR UPDATE and, when needed for APPROVE,
   * the acting manager with FOR SHARE — all in one strict ascending UUID order
   * so concurrent offboarding (which also takes FOR SHARE on its admin actor
   * and FOR UPDATE on sorted targets/replacements) never deadlocks.
   */
  private async lockUsersForLifecycle(
    transaction: JobCardTransaction,
    organizationId: string,
    exclusiveIds: readonly (string | null | undefined)[],
    sharedActorId?: string,
  ) {
    const exclusive = [...new Set(exclusiveIds.filter((id): id is string => Boolean(id)))].sort();
    if (!sharedActorId || exclusive.includes(sharedActorId)) {
      return this.lockUsersInOrder(transaction, organizationId, exclusive);
    }
    const before = exclusive.filter((id) => id < sharedActorId);
    const after = exclusive.filter((id) => id > sharedActorId);
    const merged = new Map<string, JobCardAssignee>();
    if (before.length > 0) {
      for (const [k, v] of await this.lockUsersInOrder(transaction, organizationId, before)) {
        merged.set(k, v);
      }
    }
    await transaction.lockUserForShare?.(organizationId, sharedActorId);
    if (after.length > 0) {
      for (const [k, v] of await this.lockUsersInOrder(transaction, organizationId, after)) {
        merged.set(k, v);
      }
    }
    return merged;
  }

  private requiredLockedAssignee(
    assignees: ReadonlyMap<string, JobCardAssignee>,
    userId: string,
  ) {
    const assignee = assignees.get(userId);
    if (!assignee) throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
    return assignee;
  }

  async appendRealtimeForActivity(
    transaction: JobCardTransaction,
    input: {
      activity: AppendedActivity;
      organizationId: string;
      jobCardId: string;
      jobType?: JobCardType;
      actorUserId: string;
      event: JobCardActivityEvent;
      beforeAssigneeId: string | null;
      afterAssigneeId: string;
      calendarAffected?: boolean;
      notifyCalendarRescheduled?: boolean;
      sourceJobCardId?: string | null;
      customerId?: string | null;
      /**
       * JOB-010 release 2b: a management producer that supersedes its own
       * overdue offer handles the recovery itself, so the derived in-app
       * notification is suppressed while the activity and realtime event stay.
       */
      suppressNotifications?: boolean;
      /**
       * SALE-002 §5.5: users who must see this card's event besides its
       * assignee and management (the owner of the sale a delivery came from).
       * Audience only: no resource key of any other card is added.
       */
      extraAudienceUserIds?: readonly string[];
    },
  ): Promise<RealtimeEventRecord[]> {
    const mapped = mapJobCardActivityToRealtime({
      activityId: input.activity.id,
      organizationId: input.organizationId,
      jobCardId: input.jobCardId,
      actorUserId: input.actorUserId,
      event: input.event,
      occurredAt: input.activity.createdAt,
      beforeAssigneeId: input.beforeAssigneeId,
      afterAssigneeId: input.afterAssigneeId,
      sourceJobCardId: input.sourceJobCardId,
      customerId: input.customerId,
    });
    if (!mapped) return [];

    const managementNotification = input.suppressNotifications !== true
      && (
        input.event === 'JOB_SUBMITTED_FOR_APPROVAL'
        || input.event === 'JOB_CHANGE_REQUESTED'
        // JOB-010 release 2b: a declined/released offer and an expired
        // acceptance must reach every active MANAGER/ADMIN.
        || input.event === 'JOB_ASSIGNMENT_DECLINED'
        || input.event === 'JOB_ASSIGNMENT_RELEASED'
        || input.event === 'JOB_ASSIGNMENT_OFFER_EXPIRED'
        // V3-FIX-02: a negative staff answer must reach every active
        // MANAGER/ADMIN, exactly like a change request.
        || input.event === 'JOB_OUTCOME_REVIEW_ANSWERED'
      );
    const managementRecipients = managementNotification
      ? await transaction.listActiveManagementRecipients(input.organizationId)
      : [];
    const drafts: NotificationDraft[] = input.suppressNotifications === true
      ? []
      : [...createJobCardNotificationDrafts({
        event: input.event,
        actorUserId: input.actorUserId,
        afterAssigneeId: input.afterAssigneeId,
        jobCardId: input.jobCardId,
        managementRecipients,
      })];
    if (
      input.suppressNotifications !== true
      && input.notifyCalendarRescheduled
      && !drafts.some((draft) => draft.recipientUserId === input.afterAssigneeId)
    ) {
      drafts.push({
        recipientUserId: input.afterAssigneeId,
        kind: 'calendar.rescheduled',
        entityType: 'job-card',
        entityId: input.jobCardId,
      });
    }
    const resourceKeys = new Set(mapped.resourceKeys);
    if (input.calendarAffected) {
      resourceKeys.add('calendar');
      resourceKeys.add(`calendar:${input.afterAssigneeId}`);
      if (input.beforeAssigneeId) {
        resourceKeys.add(`calendar:${input.beforeAssigneeId}`);
      }
    }
    // Store one activity-backed event. Replay scopes relation keys and identity per current viewer.
    let audience = input.extraAudienceUserIds && input.extraAudienceUserIds.length > 0
      ? {
        roles: mapped.audience.roles,
        userIds: [...new Set([...mapped.audience.userIds, ...input.extraAudienceUserIds])].sort(),
      }
      : mapped.audience;
    if (input.jobType === 'SALES_MEETING') resourceKeys.add('sale-origin-context');
    if (input.jobType === 'SALE') {
      const snapshot = await transaction.getSubmissionSale(input.organizationId, input.jobCardId);
      // A standalone sale has no source visit; never query a null source id.
      if (snapshot?.sourceVisitId) {
        const source = await transaction.getJob(input.organizationId, snapshot.sourceVisitId);
        // SALE-002 §4.7 (R21): the source key and the source assignee join the
        // audience only for a live pair (one owner) or management. A decoupled
        // legacy pair therefore never receives the other card's job-detail key.
        if (source && source.assignedTo === input.afterAssigneeId) {
          resourceKeys.add('job-detail:' + source.id);
          audience = { roles: audience.roles, userIds: [...new Set([...audience.userIds, source.assignedTo])].sort() };
        }
      }
    }
    const realtimeEvent = await transaction.appendRealtimeEvent({
      ...mapped, audience,
      resourceKeys: drafts.length > 0
        ? [...new Set([...resourceKeys, 'notifications'])].sort()
        : [...resourceKeys].sort(),
    });
    if (drafts.length > 0) {
      const notifications = await transaction.appendNotifications({
        organizationId: input.organizationId,
        sourceRealtimeEventId: realtimeEvent.id,
        createdAt: input.activity.createdAt,
        drafts,
      });
      if (this.webPush.enabled && notifications.length > 0) {
        await transaction.appendWebPushDeliveries({
          organizationId: input.organizationId,
          notificationIds: notifications.map((n) => n.id),
          at: input.activity.createdAt,
        });
      }
    }
    return [realtimeEvent];
  }

  /**
   * JOB-010 release 2a: the requester must learn the decision even when the
   * job was reassigned in the meantime, so the standard activity audience
   * (management + current assignee) is widened with the requester identity.
   * The in-app notification is only written while the requester is still
   * active; the realtime event is always written so the job views refresh.
   */
  private async appendChangeRequestResolutionEvents(
    transaction: JobCardTransaction,
    input: {
      activity: AppendedActivity;
      actor: JobCardActor;
      job: JobCard;
      requestedBy: string;
    },
  ): Promise<RealtimeEventRecord[]> {
    const mapped = mapJobCardActivityToRealtime({
      activityId: input.activity.id,
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      actorUserId: input.actor.id,
      event: 'JOB_CHANGE_REQUEST_RESOLVED',
      occurredAt: input.activity.createdAt,
      beforeAssigneeId: null,
      afterAssigneeId: input.job.assignedTo,
      customerId: input.job.customerId,
    });
    if (!mapped) return [];
    const requester = await transaction.getAssignee(
      input.actor.organizationId, input.requestedBy,
    );
    const notifyRequester = requester?.isActive === true;
    const realtimeEvent = await transaction.appendRealtimeEvent({
      ...mapped,
      audience: {
        roles: mapped.audience.roles,
        userIds: [...new Set([...mapped.audience.userIds, input.requestedBy])].sort(),
      },
      resourceKeys: notifyRequester
        ? [...new Set([...mapped.resourceKeys, 'notifications'])].sort()
        : [...mapped.resourceKeys].sort(),
    });
    if (!notifyRequester) return [realtimeEvent];
    const notifications = await transaction.appendNotifications({
      organizationId: input.actor.organizationId,
      sourceRealtimeEventId: realtimeEvent.id,
      createdAt: input.activity.createdAt,
      drafts: [{
        recipientUserId: input.requestedBy,
        kind: 'job.change_request_resolved',
        entityType: 'job-card',
        entityId: input.job.id,
      }],
    });
    if (this.webPush.enabled && notifications.length > 0) {
      await transaction.appendWebPushDeliveries({
        organizationId: input.actor.organizationId,
        notificationIds: notifications.map((notification) => notification.id),
        at: input.activity.createdAt,
      });
    }
    return [realtimeEvent];
  }

  /**
   * JOB-010 release 2a / OVR-5b §4.11: the single writer of a management
   * decision on one OPEN request. It is shared by the dedicated resolution
   * command and by a deadline patch that carries `changeRequestResolution`,
   * so state, resolution note, resolution activity, Staff notification and
   * realtime effects can never diverge. Callers already hold the users and
   * JobCard locks; this method takes the request row FOR UPDATE last.
   */
  private async resolveChangeRequestInTransaction(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    input: {
      changeRequestId: string;
      resolution: JobChangeRequestDecision;
      note: string | null;
      linkedJobCardId: string | null;
      reportedMeetingAt?: string | null;
      requestTime: Date;
      clientActionId?: string;
    },
  ): Promise<{ changeRequestId: string; realtimeEvents: RealtimeEventRecord[] }> {
    const request = await tx.getChangeRequestForUpdate(
      actor.organizationId, job.id, input.changeRequestId,
    );
    if (!request) {
      throw new AppError('CHANGE_REQUEST_NOT_FOUND', 404, 'Öneri bulunamadı.');
    }
    if (request.state !== 'OPEN') {
      throw new AppError(
        'CHANGE_REQUEST_NOT_OPEN',
        409,
        'Bu öneri zaten sonuçlandırılmış.',
      );
    }
    if (input.linkedJobCardId !== null) {
      const linked = await tx.getJob(actor.organizationId, input.linkedJobCardId);
      if (!linked || linked.id === job.id) throw validation('linkedJobCardId');
    }
    const reportedMeetingAt = input.reportedMeetingAt ?? null;
    if (input.resolution === 'MEETING_HELD') {
      const instants = await tx.getJobLifecycleInstants(actor.organizationId, job.id);
      if (!evaluateMeetingHeldDecisionEligibility({
        actor,
        job: {
          ...job,
          acceptedAt: instants.acceptedAt,
        },
        openChangeRequest: request,
      })) {
        throw validation('resolution');
      }
      if (!isRetrospectiveMeetingTimeValid(reportedMeetingAt, {
        acceptedAt: instants.acceptedAt,
        requestTime: input.requestTime,
      })) {
        throw validation('reportedMeetingAt');
      }
    }
    const resolved = await tx.resolveOpenChangeRequest({
      organizationId: actor.organizationId,
      jobCardId: job.id,
      changeRequestId: input.changeRequestId,
      resolution: input.resolution,
      resolvedBy: actor.id,
      resolvedAt: input.requestTime,
      resolutionNote: input.note,
      linkedJobCardId: input.linkedJobCardId,
      reportedMeetingAt: reportedMeetingAt === null ? null : new Date(reportedMeetingAt),
    });
    if (!resolved) {
      throw new AppError(
        'CHANGE_REQUEST_NOT_OPEN',
        409,
        'Bu öneri zaten sonuçlandırılmış.',
      );
    }
    const activity = await tx.appendActivity({
      organizationId: actor.organizationId,
      jobCardId: job.id,
      actorId: actor.id,
      event: 'JOB_CHANGE_REQUEST_RESOLVED',
      clientActionId: input.clientActionId,
      metadata: {
        requestId: input.changeRequestId,
        resolution: input.resolution,
        linkedJobCardId: input.linkedJobCardId,
      },
    });
    const realtimeEvents = await this.appendChangeRequestResolutionEvents(tx, {
      activity,
      actor,
      job,
      requestedBy: request.requestedBy,
    });
    return { changeRequestId: input.changeRequestId, realtimeEvents };
  }

  /**
   * JOB-010 release 2b: open an assignment offer inside the caller's
   * transaction. Returns null when the producer does not apply (flag off,
   * job outside the offer rules, self-assignment).
   *
   * Direct producers (a management request) reject a planned window that can
   * no longer fit an on-time answer and demand an explicit acknowledgement
   * once the planned start passed. Compound producers (JOB-008 approval,
   * JOB-009 replacement, offboarding transfer) cannot ask anyone, so they
   * record the offer and close it at once as `PLANNED_WINDOW_PASSED`.
   */
  private async openAssignmentOffer(
    tx: JobCardTransaction,
    input: {
      actor: JobCardActor;
      job: JobCard;
      openedReason: JobAssignmentOfferOpenedReason;
      renewOwnOffer?: boolean;
      requestTime: Date;
      direct: boolean;
      acknowledgement?: PastStartAcknowledgementInput | null;
      /**
       * SALE-002 §5.4: the request field the two hard returns are reported on
       * (`delivery.scheduledAt`), so the approval dialog can map them. Absent
       * for every other producer, whose error shape is unchanged.
       */
      scheduleField?: string;
      /**
       * RESCUE-005/C2: the intervention evidence computed under the JobCard
       * lock. Only PATCH (reassign/reschedule) and REOFFER pass it; every
       * other producer leaves it undefined and the activity metadata keeps
       * exactly the four keys it always had.
       */
      recovery?: RecoveryEvidenceV1 | null;
    },
  ): Promise<{ offer: AssignmentOfferRecord; realtimeEvents: RealtimeEventRecord[] } | null> {
    if (!this.assignmentWindowEnabled()) return null;
    // A Staff move can renew the same live offer, never create a self-assignment.
    if (!isAssignmentOfferEligible(input.job, input.actor.id, input.renewOwnOffer)) return null;
    const scheduledAt = input.job.scheduledAt;
    if (scheduledAt === null) return null;
    const scheduledEndsAt = input.job.scheduledEndsAt
      ?? canonicalScheduledEnd(input.job.type, scheduledAt);
    // RESCUE-004/A ordering: the canonical latest is read under the caller's
    // JobCard lock, and the new offer records `max(requestTime, latest + 1 ms)`
    // so a tied or regressed request clock cannot leave the fresh OPEN offer
    // ranked below the DECLINED/RELEASED answer it re-acquires.
    const latestOffer = await tx.getLatestAssignmentOffer(
      input.actor.organizationId, input.job.id,
    );
    const openedAt = nextAssignmentOfferOpenedAt(
      input.requestTime, latestOffer?.openedAt ?? null,
    );
    const decision = decideAssignmentOfferOpen({
      openedAt,
      scheduledAt: new Date(scheduledAt),
      scheduledEndsAt: scheduledEndsAt === null ? null : new Date(scheduledEndsAt),
      direct: input.direct,
      acknowledgement: input.acknowledgement ?? null,
    });
    if (decision.kind === 'window-too-short') {
      throw new AppError(
        'ASSIGNMENT_WINDOW_TOO_SHORT',
        409,
        'Planlanan zaman kabul için çok kısa; lütfen daha ileri bir zaman seçin.',
        offerFieldDetails(input.scheduleField, 'Planlanan zaman kabul için çok kısa.'),
      );
    }
    if (decision.kind === 'acknowledgement-required') {
      throw new AppError(
        'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
        409,
        'Planlanan başlangıç geçti; müşteri onayı veya bekleme açıklaması zorunludur.',
        offerFieldDetails(input.scheduleField, 'Planlanan başlangıç geçti.'),
      );
    }
    const acknowledgement = decision.kind === 'open'
      && decision.urgentReason === 'START_PASSED'
      ? decision.acknowledgement
      : null;
    const offer = await tx.insertAssignmentOffer({
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      assigneeUserId: input.job.assignedTo,
      openedAt,
      openedReason: input.openedReason,
      openedBy: input.actor.id,
      assignmentHistoryId: null,
      acceptanceDueAt: decision.acceptanceDueAt,
      urgentReason: decision.urgentReason,
      ackCode: acknowledgement?.code ?? null,
      ackText: acknowledgement?.text ?? null,
      closeImmediately: decision.kind === 'planned-window-passed'
        ? {
          // The close instant cannot precede the (possibly bumped) open.
          closedAt: openedAt,
          closedBy: input.actor.id,
          closeReason: 'PLANNED_WINDOW_PASSED',
        }
        : null,
    });
    const realtimeEvents: RealtimeEventRecord[] = [];
    const openedActivity = await tx.appendActivity({
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      actorId: input.actor.id,
      event: 'JOB_ASSIGNMENT_OFFER_OPENED',
      metadata: {
        offerId: offer.id,
        openedReason: input.openedReason,
        acceptanceDueAt: decision.acceptanceDueAt.toISOString(),
        urgentReason: decision.urgentReason,
        // RESCUE-005/C2: present only when a caller computed evidence; the
        // routine producers never send the key at all.
        ...(input.recovery != null ? { recovery: input.recovery } : {}),
      },
    });
    realtimeEvents.push(...await this.appendRealtimeForActivity(tx, {
      activity: openedActivity,
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      jobType: input.job.type,
      actorUserId: input.actor.id,
      event: 'JOB_ASSIGNMENT_OFFER_OPENED',
      beforeAssigneeId: null,
      afterAssigneeId: input.job.assignedTo,
      customerId: input.job.customerId,
    }));
    if (decision.kind === 'planned-window-passed') {
      const withdrawn = await tx.appendActivity({
        organizationId: input.actor.organizationId,
        jobCardId: input.job.id,
        actorId: input.actor.id,
        event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
        metadata: { offerId: offer.id, closeReason: 'PLANNED_WINDOW_PASSED' },
      });
      realtimeEvents.push(...await this.appendRealtimeForActivity(tx, {
        activity: withdrawn,
        organizationId: input.actor.organizationId,
        jobCardId: input.job.id,
        jobType: input.job.type,
        actorUserId: input.actor.id,
        event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
        beforeAssigneeId: null,
        afterAssigneeId: input.job.assignedTo,
        customerId: input.job.customerId,
      }));
    }
    return { offer, realtimeEvents };
  }

  /**
   * JOB-010 release 2b: close a live OPEN offer as WITHDRAWN when another
   * producer replaces it (reassign, reschedule, cancel, invalidation,
   * offboarding transfer). A no-op when the job is outside the window.
   */
  private async withdrawOpenAssignmentOffer(
    tx: JobCardTransaction,
    input: {
      actor: JobCardActor;
      job: JobCard;
      requestTime: Date;
      reason: Extract<
        JobAssignmentOfferWithdrawReasonCode,
        'REASSIGNED' | 'RESCHEDULED' | 'CANCELLED' | 'INVALIDATED'
      >;
    },
  ): Promise<RealtimeEventRecord[]> {
    if (!this.assignmentWindowEnabled()) return [];
    const offer = await tx.getLatestAssignmentOffer(input.actor.organizationId, input.job.id);
    if (offer === null || offer.state !== 'OPEN') return [];
    const closed = await tx.closeAssignmentOffer({
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      offerId: offer.id,
      expectedState: 'OPEN',
      state: 'WITHDRAWN',
      closedAt: input.requestTime,
      closedBy: input.actor.id,
      closeReason: input.reason,
      closeText: null,
    });
    if (!closed) return [];
    const activity = await tx.appendActivity({
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      actorId: input.actor.id,
      event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
      metadata: { offerId: offer.id, closeReason: input.reason },
    });
    return this.appendRealtimeForActivity(tx, {
      activity,
      organizationId: input.actor.organizationId,
      jobCardId: input.job.id,
      jobType: input.job.type,
      actorUserId: input.actor.id,
      event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
      beforeAssigneeId: null,
      afterAssigneeId: input.job.assignedTo,
      customerId: input.job.customerId,
    });
  }

  /**
   * JOB-010 release 2b: the offer state a lifecycle answer requires, checked
   * in the reservation preflight and again in the finalize transaction.
   * ACCEPT_ASSIGNMENT on a job outside the window is unchanged; DECLINE and
   * RELEASE never exist there.
   */
  private async assertAssignmentOfferCommand(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    command: LifecycleCommand,
    requestTime: Date,
  ): Promise<AssignmentOfferResponseSnapshot | null> {
    if (!this.assignmentWindowEnabled()) return null;
    if (command !== 'ACCEPT_ASSIGNMENT' && command !== 'DECLINE_ASSIGNMENT'
      && command !== 'RELEASE_ASSIGNMENT') return null;
    // Role/assignment denials stay the policy's job (403), exactly as before:
    // the offer check only narrows a request the actor was otherwise allowed
    // to make.
    if (actor.role !== 'STAFF' || actor.id !== job.assignedTo) return null;
    const offer = await tx.getLatestAssignmentOfferForResponse(actor.organizationId, job.id, requestTime);
    if (offer === null) {
      if (command === 'ACCEPT_ASSIGNMENT') return null;
      throw new AppError(
        'ASSIGNMENT_OFFER_NOT_OPEN',
        409,
        'Bu iş için açık bir atama teklifi bulunmuyor.',
      );
    }
    const requiredState = assignmentOfferRequiredState(command);
    if (offer.state !== requiredState || offer.assigneeUserId !== actor.id) {
      throw new AppError(
        'ASSIGNMENT_OFFER_NOT_OPEN',
        409,
        'Atama teklifi bu işlem için uygun durumda değil.',
      );
    }
    // JOB-010 §4: the canonical 049 reservation instant compared with the
    // deadline; a late answer writes nothing whether or not the worker ran.
    if (command !== 'RELEASE_ASSIGNMENT' && !offer.acceptanceOnTime) {
      throw new AppError(
        'ACCEPTANCE_WINDOW_CLOSED',
        409,
        'Kabul süresi doldu; yönetici yeni bir teklif göndermelidir.',
      );
    }
    return offer;
  }

  /**
   * RESCUE-004/A: with the assignment window off, a legacy ACCEPT/START must
   * not silently reclaim a planned slot this Staff member already released.
   * When the newest offer for the current assignee is `DECLINED`/`RELEASED`,
   * the same user-first lock and occupancy reader every scheduling write uses
   * must prove the interval is still free (this job excluded); a conflict
   * writes nothing. Jobs without such an answer keep the release 2a rules.
   *
   * The branch mirrors the release predicate exactly: a row without a real
   * positive persisted interval (legacy START_ONLY: start, no end) never
   * occupied Staff time, so it has no released capacity to re-check. Such
   * rows keep the pre-RESCUE-004 lifecycle, including the existing START
   * interval validation.
   */
  private async assertLegacyReleasedReclaimAvailable(
    tx: JobCardTransaction,
    organizationId: string,
    job: JobCard,
  ) {
    if (this.assignmentWindowEnabled()) return;
    if (job.status !== 'NEW' && job.status !== 'ACCEPTED') return;
    if (!isAssignmentOfferJobType(job.type)
      || job.scheduledAt === null
      || job.scheduledEndsAt === null) {
      return;
    }
    if (!hasValidPlannedInterval(job.type, job.scheduledAt, job.scheduledEndsAt)) return;
    const latest = await tx.getLatestAssignmentOffer(organizationId, job.id);
    if (latest === null
      || latest.assigneeUserId !== job.assignedTo
      || (latest.state !== 'DECLINED' && latest.state !== 'RELEASED')) {
      return;
    }
    await tx.assertCalendarAvailability({
      organizationId,
      jobCardId: job.id,
      assignedUserId: job.assignedTo,
      startsAt: job.scheduledAt,
      endsAt: job.scheduledEndsAt,
      includeCalendarEvents: this.calendar.enabled,
    });
  }

  /** The offer summary `allowedCommands` reads, or null outside the window. */
  private assignmentOfferSummary(
    offer: {
      state: JobAssignmentOfferState;
      acceptanceDueAt: Date;
      assigneeUserId: string;
      acceptanceOnTime?: boolean;
    } | null | undefined,
  ): NonNullable<JobPermissionSubject['assignmentOffer']> | null {
    if (offer === null || offer === undefined) return null;
    return {
      state: offer.state,
      acceptanceDueAt: offer.acceptanceDueAt.toISOString(),
      assigneeUserId: offer.assigneeUserId,
      acceptanceOnTime: offer.acceptanceOnTime,
    };
  }

  /**
   * JOB-010 release 2b: job detail projection. An OPEN offer past its
   * deadline is presented as EXPIRED at read time, so the client never
   * computes a deadline with its own clock.
   */
  private presentAssignmentOffer(
    offer: {
      id: string;
      state: JobAssignmentOfferState;
      acceptanceDueAt: Date;
      openedAt: Date;
      urgentReason: JobAssignmentOfferUrgentReason | null;
      assigneeId: string;
      assigneeName: string | null;
      assigneeUserId: string;
      closedAt: Date | null;
      closeReason: string | null;
      closeText: string | null;
      proposedScheduledAt: Date | null;
      suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
      proposalAcceptedAt: Date | null;
    } | null | undefined,
    evaluatedAt: Date,
    job: Pick<PersistedJobCardDetail, 'type' | 'scheduledAt' | 'scheduledEndsAt'>,
    viewer: JobCardActor,
  ): JobAssignmentOfferView | null {
    if (offer === null || offer === undefined) return null;
    const expired = offer.state === 'OPEN'
      && effectiveAssignmentOfferState(offer.state, offer.acceptanceDueAt, evaluatedAt) === 'EXPIRED';
    // JOB-012 item 5 / JOB-013 item 5: the proposal and the typed suggestion
    // are private to management and the Staff member who answered this offer.
    // After a reassignment the previous answer's offer can still be the latest
    // one (for example while the assignment window is disabled); the new
    // assignee must not read the previous member's answer.
    const answerVisible = viewer.role !== 'STAFF' || offer.assigneeUserId === viewer.id;
    const showAnswer = !expired && answerVisible;
    // JOB-012: the proposed end is derived from the persisted planned duration,
    // exactly like the confirmation's interval — never stored, never computed
    // by the client.
    const proposedScheduledAt = showAnswer
      ? offer.proposedScheduledAt?.toISOString() ?? null
      : null;
    const proposedInterval = proposedScheduledAt === null
      ? null
      : assignmentProposedInterval(job, proposedScheduledAt);
    // A read-time EXPIRED offer is not persisted as closed, so it carries no
    // close fact even when a stale row would.
    return {
      id: offer.id,
      state: expired ? 'EXPIRED' : offer.state,
      acceptanceDueAt: offer.acceptanceDueAt.toISOString(),
      openedAt: offer.openedAt.toISOString(),
      urgentReason: offer.urgentReason,
      assignee: { id: offer.assigneeId, name: offer.assigneeName },
      closedAt: expired || offer.closedAt === null ? null : offer.closedAt.toISOString(),
      closeReason: expired ? null : offer.closeReason,
      closeText: expired ? null : offer.closeText,
      proposedScheduledAt,
      proposedScheduledEndsAt: proposedInterval?.endsAt.toISOString() ?? null,
      suggestedSolution: showAnswer ? offer.suggestedSolution : null,
      proposalAcceptedAt: offer.proposalAcceptedAt?.toISOString() ?? null,
    };
  }

  async listNotes(actor: JobCardActor, jobCardId: string, page: NotePageQuery) {
    return this.notesService.listNotes(actor, jobCardId, page);
  }

  async addNote(actor: JobCardActor, jobCardId: string, input: CreateNoteInput) {
    const result = await this.notesService.addNote(actor, jobCardId, input);
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') {
      this.publishRealtime(result.realtimeEvents);
    }
    return result.response;
  }

  async invalidate(
    actor: JobCardActor,
    jobCardId: string,
    input: JobCardInvalidationInput,
    presentation?: LifecyclePresentation,
  ) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    assertCanInvalidate(actor);
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    if (!(JOB_CARD_INVALIDATION_REASON_CODES as readonly string[]).includes(input.reasonCode)) {
      throw validation('reasonCode');
    }
    const note = input.note === null ? null : optionalLifecycleNote(input.note);
    if (input.reasonCode === 'OTHER' && note === null) {
      throw new AppError(
        'INVALIDATION_NOTE_REQUIRED',
        400,
        'OTHER nedeni için açıklama zorunludur.',
      );
    }
    const normalizedInput: JobCardInvalidationInput = {
      meetingSubmissionId: meetingTarget(input),
      clientActionId,
      expectedVersion: input.expectedVersion,
      reasonCode: input.reasonCode,
      note,
    };
    const requestTime = this.now();
    const operationKey = `JOB_INVALIDATE:${jobCardId}`;
    const result = await this.repository.executeCriticalAction<JobCardMutationReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: jobCardInvalidationRequestHash(jobCardId, normalizedInput),
      },
      async (tx) => {
        // Staff-user lock contract (assignee-lock.ts): the invalidation note's
        // author snapshot is a users-row lock, so it is acquired BEFORE the
        // JobCard row instead of underneath it.
        if (note !== null || tx.meetingSource) {
          await this.lockUsersInOrder(tx, actor.organizationId, [actor.id]);
        }
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (job.status === 'INVALIDATED') {
          throw new AppError('JOB_ALREADY_INVALIDATED', 409, 'JobCard zaten geçersiz kılınmış.');
        }
        if (job.version !== normalizedInput.expectedVersion) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        await tx.stageMeetingResolution?.({ actor, job, kind: 'INVALIDATE', target: normalizedInput.meetingSubmissionId,
          reason: note, invalidationCode: normalizedInput.reasonCode });
        const activeChildren = await tx.listActiveFollowUpChildrenForUpdate(
          actor.organizationId,
          jobCardId,
        );
        if (activeChildren.length > 0) {
          throw new AppError(
            'JOB_HAS_ACTIVE_FOLLOW_UPS',
            409,
            'Aktif takip işleri bulunan JobCard geçersiz kılınamaz.',
          );
        }
        const updated = await tx.invalidateWithVersion({
          organizationId: actor.organizationId,
          jobCardId,
          expectedVersion: normalizedInput.expectedVersion,
          invalidatedAt: requestTime,
          invalidatedBy: actor.id,
          reasonCode: normalizedInput.reasonCode,
        });
        if (!updated) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        // OVR-2 invalidation closure (owner decision 2026-11-20): INVALIDATE
        // ends every still-open overdue obligation of this card in the same
        // transaction, under the same lock, with the command's canonical
        // request time and actor. It is administrative closure, not recovery
        // (the recovery pair stays NULL) and it materializes nothing.
        // Recovered and already ended rows are never rewritten.
        const closedOverdueIncidents = await tx.invalidateOpenOverdueIncidents({
          organizationId: actor.organizationId,
          jobCardId,
          endedAt: requestTime,
          endedByUserId: actor.id,
        });

        // JOB-010 release 2a (D1): invalidation supersedes an OPEN
        // change/termination request in this same transaction; the decision
        // actor is recorded and the request text stays untouched history.
        const supersededRequest = await tx.closeOpenChangeRequest({
          organizationId: actor.organizationId,
          jobCardId,
          resolution: 'SUPERSEDED',
          resolvedBy: actor.id,
          resolvedAt: requestTime,
        });
        if (supersededRequest) {
          await tx.appendActivity({
            organizationId: actor.organizationId,
            jobCardId,
            actorId: actor.id,
            event: 'JOB_CHANGE_REQUEST_RESOLVED',
            metadata: {
              requestId: supersededRequest.id, resolution: 'SUPERSEDED', linkedJobCardId: null,
            },
          });
        }

        const noteId = note === null ? null : randomUUID();
        const author = noteId === null
          ? null
          : await tx.getNoteAuthorSnapshot(actor.organizationId, actor.id);
        if (noteId !== null && !author?.isActive) {
          throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
        }
        const activity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_INVALIDATED',
          clientActionId,
          oldValue: { status: job.status, version: job.version },
          newValue: { status: updated.status, version: updated.version },
          metadata: {
            reasonCode: normalizedInput.reasonCode,
            closedOverdueIncidents,
            ...(noteId ? { noteId } : {}),
          },
        });
        await tx.appendAudit({
          organizationId: actor.organizationId,
          actorUserId: actor.id,
          subjectId: jobCardId,
          oldValue: { status: job.status, version: job.version },
          newValue: { status: updated.status, version: updated.version },
          metadata: {
            reasonCode: normalizedInput.reasonCode,
            clientActionId,
            operationKey,
          },
        });
        if (note !== null && noteId !== null && author) {
          await tx.createNote({
            id: noteId,
            organizationId: actor.organizationId,
            jobCardId,
            authorId: actor.id,
            authorNameSnapshot: author.name,
            authorRoleSnapshot: author.role,
            workflowStage: job.status,
            context: 'INVALIDATE',
            relatedActivityId: activity.id,
            note,
            invoiceNumber: null,
          });
        }
        await tx.synchronizeCalendarReminder({
          organizationId: actor.organizationId,
          jobCardId,
          assignedUserId: updated.assignedTo,
          startsAt: updated.scheduledAt,
          endsAt: updated.scheduledEndsAt,
          version: updated.version,
          active: false,
          now: requestTime,
          reminderLeadMinutes: this.calendar.reminderLeadMinutes,
        });
        const realtimeEvents = await this.appendRealtimeForActivity(tx, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_INVALIDATED', jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          calendarAffected: true,
          customerId: updated.customerId,
        });
        // JOB-010 release 2b: invalidation withdraws a live OPEN offer; the
        // job can never be answered again.
        realtimeEvents.push(...await this.withdrawOpenAssignmentOffer(tx, {
          actor,
          job: updated,
          requestTime,
          reason: 'INVALIDATED',
        }));
        return {
          response: {
            ...tx.resolutionReceipt,
            jobCardId,
            evaluatedAt: requestTime.toISOString(),
          },
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    const receipt = decodeJobCardMutationReceipt(result.response);
    return this.presentLifecycleReceipt(actor, receipt, presentation);
  }

  async createSaleFromVisit(actor: JobCardActor, visitId: string, input: unknown) {
    return this.saleService.createSaleFromVisit(actor, visitId, input);
  }

  async createStandaloneSale(actor: JobCardActor, input: unknown) {
    return this.saleService.createStandaloneSale(actor, input);
  }

  async patchSaleItem(actor: JobCardActor, jobCardId: string, itemId: string, input: unknown) {
    return this.saleService.patchSaleItem(actor, jobCardId, itemId, input);
  }

  async removeSaleItem(actor: JobCardActor, jobCardId: string, itemId: string, input: unknown) {
    return this.saleService.removeSaleItem(actor, jobCardId, itemId, input);
  }

  async addSaleItem(actor: JobCardActor, jobCardId: string, input: unknown) {
    return this.saleService.addSaleItem(actor, jobCardId, input);
  }

  async patchSaleDetails(actor: JobCardActor, jobCardId: string, input: unknown) {
    return this.saleService.patchSaleDetails(actor, jobCardId, input);
  }

  // Called only after the ordinary create checks or a locked, explicit E1
  // decision. A separate visit is a normal managed create with a new offer.
  async createInTransaction(
    transaction: JobCardTransaction, actor: JobCardActor, input: NormalizedJobCardCreateInput,
    canonicalEnd: string | null, requestTime: Date, replacingSlot: string | null,
    routine?: RoutineStart,
  ) {
    const title = input.title.trim();
    const priority = input.priority;
    if (routine && !transaction.lockUserForShare) return routineUnavailable();
    const lockedAssignees = await this.lockUsersForLifecycle(
      transaction, actor.organizationId, [input.assignedTo], routine ? actor.id : undefined,
    );
    if (routine) {
      const current = await transaction.getAssignee(actor.organizationId, actor.id);
      if (!current?.isActive || current.role !== actor.role) {
        throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
      }
    }
    const assignee = this.requiredLockedAssignee(lockedAssignees, input.assignedTo);
    assertCanCreateForAssignee(actor, assignee);
    await this.validateJobReferences(transaction, actor.organizationId, input.customerId, input.contactId);
    if (routine) {
      if (!transaction.reviewRoutineStart || !input.customerId) return routineUnavailable();
      validateStart(await transaction.reviewRoutineStart(actor, input.customerId), routine, this.now());
    } else if (input.type === 'SALES_MEETING' && input.customerId
      && (input.engagementKind === 'FOLLOW_UP' || input.engagementKind === 'CUSTOMER_VISIT')
      && await transaction.hasOpenRoutinePurpose(actor, input.customerId, title)) {
      throw new AppError('CUSTOMER_VISIT_DUPLICATE', 409,
        replacingSlot
          ? 'Bu amaçla açık bir takip var. Yöneticinizden gelecek ziyaret kararını yeniden incelemesini isteyin.'
          : 'Bu amaçla açık bir takip var. Mevcut planı inceleyin.', { conflicts: [] });
    }
    // WORKING-DAY contract reconciliation: the organization-local Sunday is
    // a SYSTEM / AUTOMATIC scheduling constraint only. A human explicitly
    // choosing a Sunday time is honoured verbatim and never silently moved,
    // so no working-day guard runs on this write path.
    const frequencyAdvisory = await this.assessCustomerSchedule(transaction, actor, {
      customerId: input.customerId,
      proposedAt: input.scheduledAt ? new Date(input.scheduledAt) : null,
      jobType: input.type,
      assignedTo: input.assignedTo,
      engagementKind: input.type === 'SALES_MEETING' ? input.engagementKind : null,
    });
    if ((input.type === 'SALES_MEETING' || input.type === 'PRODUCT_DELIVERY')
      && input.scheduledAt && canonicalEnd) {
      await transaction.assertCalendarAvailability({
        organizationId: actor.organizationId,
        jobCardId: replacingSlot,
        assignedUserId: input.assignedTo,
        startsAt: input.scheduledAt,
        endsAt: canonicalEnd,
        includeCalendarEvents: this.calendar.enabled,
      });
    }
    const selfAccepted = actor.role === 'STAFF' && actor.id === input.assignedTo;
    const engagementKind = input.type === 'SALES_MEETING' ? input.engagementKind : null;
    const job = await transaction.createJobCard({
      organizationId: actor.organizationId, type: input.type,
      status: selfAccepted ? 'ACCEPTED' : 'NEW',
      title,
      description: input.description?.trim() || null, customerId: input.customerId,
      contactId: input.contactId,
      assignedTo: input.assignedTo, createdBy: actor.id, priority,
      dueDate: input.dueDate,
      scheduledAt: input.scheduledAt,
      scheduledEndsAt: canonicalEnd,
      engagementKind,
      acceptedAt: selfAccepted ? requestTime : null,
      acceptedBy: selfAccepted ? actor.id : null,
      sourceJobCardId: null,
      followUpInstructions: null,
      historySource: 'CREATE',
      historyRecordedAt: requestTime,
    });
    if (this.calendar.enabled) {
      await transaction.synchronizeCalendarReminder({
        organizationId: actor.organizationId,
        jobCardId: job.id,
        assignedUserId: job.assignedTo,
        startsAt: job.scheduledAt,
        endsAt: job.scheduledEndsAt,
        version: job.version,
        active: true,
        now: requestTime,
        reminderLeadMinutes: this.calendar.reminderLeadMinutes,
      });
    }
    if (input.type === 'SALES_MEETING') {
      await transaction.createMeetingDetails({
        organizationId: actor.organizationId,
        jobCardId: job.id,
      });
    }
    const createdValue: Record<string, unknown> = {
      status: job.status, assignedTo: job.assignedTo, version: job.version,
    };
    if (selfAccepted) {
      createdValue.acceptedAt = requestTime.toISOString();
      createdValue.acceptedBy = actor.id;
    }
    if (job.scheduledAt !== null) createdValue.scheduledAt = job.scheduledAt;
    if (job.engagementKind !== null) createdValue.engagementKind = job.engagementKind;
    const session = !this.engWritesPaused && job.type === 'SALES_MEETING' && !routine && job.customerId
      && (engagementKind === 'TRAINING' || engagementKind === 'PRODUCT_DEMO')
      && await transaction.meetingSource?.oneOff?.();
    const activity = await transaction.appendActivity({
      organizationId: actor.organizationId, jobCardId: job.id, actorId: actor.id,
      event: 'JOB_CREATED', clientActionId: input.clientActionId,
      newValue: createdValue,
      metadata: routine || session || frequencyAdvisory ? {
        ...(session && visitOrigin('NON_ROUTINE', job.customerId, engagementKind)),
        ...(frequencyAdvisory && { customerFrequencyAdvisory: frequencyAdvisory }),
        ...(routine && { ...visitOrigin('ROUTINE_START', input.customerId, engagementKind),
          independentRoutine: routine }),
      } : undefined,
    });
    const realtimeEvents = await this.appendRealtimeForActivity(transaction, {
      activity,
      organizationId: actor.organizationId,
      jobCardId: job.id,
      actorUserId: actor.id,
      event: 'JOB_CREATED',
      beforeAssigneeId: null,
      afterAssigneeId: job.assignedTo,
      calendarAffected: this.calendar.enabled && job.scheduledAt !== null,
      customerId: job.customerId,
    });
    // JOB-010 release 2b: a management create that lands in NEW is a
    // customer commitment; record its offer in this same transaction.
    const assignmentOffer = await this.openAssignmentOffer(transaction, {
      actor,
      job,
      openedReason: 'CREATE',
      requestTime,
      direct: true,
      acknowledgement: input.pastStartAcknowledgement ?? null,
    });
    if (assignmentOffer) realtimeEvents.push(...assignmentOffer.realtimeEvents);
    return {
      response: { jobCardId: job.id },
      realtimeEvents,
    };
  }

  async reviewRoutineStart(actor: JobCardActor, id: string) {
    assertCanCreateFollowUp(actor);
    if (!this.repository.reviewRoutineStart) return routineUnavailable();
    return this.repository.reviewRoutineStart(actor, uuidString(id, 'customerId').toLowerCase());
  }

  // Explicit pause keeps existing receipts reachable. The older V1-only
  // composition has no draft writer switch and retains its own route gates.
  get engWritesPaused() {
    return this.repository.draftWritesEnabled === false;
  }

  async startIndependentRoutine(actor: JobCardActor, id: string, body: unknown, allowV2 = false,
    intent: 'start' | 'resolve' = 'start') {
    assertCanCreateFollowUp(actor);
    if (!this.repository.reviewRoutineStart) return routineUnavailable();
    const customerId = uuidString(id, 'customerId').toLowerCase();
    const start = parseRoutineStart(body);
    if (intent === 'resolve' && !('commandVersion' in start)) throw validation('commandVersion');
    const operationKey = ROUTINE_START_OPERATION;
    try {
      const result = await this.repository.executeCriticalAction<Record<string, unknown>>({
        organizationId: actor.organizationId, userId: actor.id, clientActionId: start.clientActionId, operationKey,
        requestHash: routineStartHash(customerId, start),
      }, async tx => {
        // Gate fresh writes only. A completed V2 receipt survives a writer pause.
        if (this.engWritesPaused || ('commandVersion' in start && !allowV2)) {
          // Only this attempt is known to roll back. An earlier enabled
          // request with the same key may still be waiting for a connection.
          throw new AppError('VERSION_CONFLICT', 409, 'Yeni ziyaret planlaması geçici olarak durduruldu.',
            { reason: 'ROUTINE_START_PAUSED' });
        }
        // The same unique claim serializes a delayed start and explicit
        // resolution. Resolution can replay a visit but must never create one.
        if (intent === 'resolve') {
          if (!tx.lockUserForShare) return routineUnavailable();
          await tx.lockUserForShare(actor.organizationId, actor.id);
          const current = await tx.getAssignee(actor.organizationId, actor.id);
          if (!current?.isActive || current.role !== actor.role) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
          await this.validateJobReferences(tx, actor.organizationId, customerId, null);
          return { response: { ...start, actorId: actor.id, customerId, source: 'ROUTINE_NOT_STARTED' }, realtimeEvents: [] };
        }
        const end = canonicalScheduledEnd('SALES_MEETING', start.scheduledAt);
        if (!end) throw validation('scheduledAt');
        const created = await this.createInTransaction(tx, actor, {
          type: 'SALES_MEETING', engagementKind: 'CUSTOMER_VISIT', customerId, assignedTo: start.assignedTo,
          scheduledAt: start.scheduledAt, clientActionId: start.clientActionId, title: start.purpose,
          description: null, priority: 'normal', contactId: null, dueDate: null,
        }, end, this.now(), null, start);
        return { ...created, response: { ...created.response, customerId, source: 'ROUTINE_ROOT',
          actorId: actor.id, ...start } };
      });
      if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
      if (result.kind === 'replay') {
        if (!this.repository.withMeetingSnapshot) return routineUnavailable();
        await this.repository.withMeetingSnapshot(async reader => {
          assertCurrentVisitActor(actor, await reader.getAssignee(actor.organizationId, actor.id));
        });
      }
      if (intent === 'start' && result.response.source === 'ROUTINE_NOT_STARTED') {
        throw new AppError('ROUTINE_START_CLOSED', 409, 'Önceki istek kapatıldı. Ziyaret oluşturulmadı.');
      }
      if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
      return result.response;
    } catch (caught) {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    }
  }

  async create(actor: JobCardActor, input: NormalizedJobCardCreateInput) {
    if (!['PRODUCT_DELIVERY', 'SALES_MEETING', 'GENERAL_TASK'].includes(input.type)) {
      throw new AppError('INVALID_JOB_TYPE', 400, 'Bu iş türü genel oluşturma işlemiyle kullanılamaz.');
    }
    const title = input.title.trim();
    const priority = input.priority;
    if (input.type === 'PRODUCT_DELIVERY'
      && (input as { contactId: string | null }).contactId !== null) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Ürün teslimi oluştururken ilgili kişi seçilemez.',
      );
    }
    if (!input.clientActionId.trim() || !title ||
      (input.type === 'PRODUCT_DELIVERY' && !input.customerId) ||
      !input.assignedTo || !JOB_CARD_PRIORITIES.includes(priority)) {
      throw new AppError('VALIDATION_ERROR', 400, 'JobCard oluşturma bilgileri geçersiz.');
    }
    const intervalJob = input.type === 'PRODUCT_DELIVERY' || input.type === 'SALES_MEETING';
    const canonicalEnd = intervalJob && input.scheduledAt
      ? canonicalScheduledEnd(input.type, input.scheduledAt)
      : null;
    if (intervalJob && (!input.scheduledAt || canonicalEnd === null
      || (input.scheduledEndsAt !== undefined && input.scheduledEndsAt !== canonicalEnd))) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'JobCard oluşturma bilgileri geçersiz.',
      );
    }
    assertCreateAssignmentRequest(actor, input.assignedTo);
    const requestTime = this.now();
    let result: CriticalActionResult<JobCardMutationReceipt>;
    try {
      result = await this.repository.executeCriticalAction<JobCardMutationReceipt>(
        {
          organizationId: actor.organizationId, userId: actor.id,
          clientActionId: input.clientActionId, operationKey: 'JOB_CREATE',
          // JobCard critical-action request identity (AUDIT-0 remediation):
          // full normalized create intent binds this key to its content.
          requestHash: jobCardCreateRequestHash(input),
        },
        transaction => this.createInTransaction(transaction, actor, input, canonicalEnd, requestTime, null),
      );
    } catch (caught) {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    }
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') {
      this.publishRealtime(result.realtimeEvents);
    }
    return this.detail(actor, decodeJobCardMutationReceipt(result.response).jobCardId);
  }

  weeklyReportReference(actor: JobCardActor) {
    return readWeeklyReportReference(this.repository, actor.organizationId, this.now);
  }

  createWeeklyReport(
    actor: JobCardActor,
    input: WeeklyReportCreateInput,
  ): Promise<WeeklyReportCreateResult> {
    return this.weeklyReportCreation.createWeeklyReport(actor, input);
  }

  bulkRequestWeeklyReports(
    actor: JobCardActor,
    input: WeeklyReportBulkRequestInput,
  ): Promise<WeeklyReportBulkRequestResult> {
    return this.weeklyReportCreation.bulkRequestWeeklyReports(actor, input);
  }

  private async lockWeeklyReportTargets(
    transaction: JobCardTransaction,
    actor: JobCardActor,
    staffUserIds: readonly string[],
  ) {
    const lockedAssignees = await this.lockUsersInOrder(transaction, actor.organizationId, staffUserIds);
    for (const staffUserId of staffUserIds) {
      const assignee = this.requiredLockedAssignee(lockedAssignees, staffUserId);
      assertCreateAssignmentRequest(actor, staffUserId);
      assertCanCreateForAssignee(actor, assignee);
    }
  }

  private createWeeklyReportJobCard(
    transaction: JobCardTransaction,
    actor: JobCardActor,
    input: WeeklyReportJobCardInput,
  ) {
    return transaction.createJobCard({
      organizationId: actor.organizationId, type: 'WEEKLY_REPORT',
      status: input.selfCreate ? 'ACCEPTED' : 'NEW',
      title: input.title,
      description: input.instructions, customerId: null,
      contactId: null,
      assignedTo: input.staffUserId, createdBy: actor.id, priority: 'normal',
      dueDate: input.dueDate,
      scheduledAt: null,
      scheduledEndsAt: null,
      engagementKind: null,
      acceptedAt: input.selfCreate ? input.requestTime : null,
      acceptedBy: input.selfCreate ? actor.id : null,
      sourceJobCardId: null,
      followUpInstructions: null,
      historySource: 'CREATE',
      historyRecordedAt: input.requestTime,
    });
  }

  private async recordWeeklyReportJobCreated(
    transaction: JobCardTransaction,
    actor: JobCardActor,
    job: WeeklyReportJobCard,
    input: WeeklyReportJobCreatedInput,
  ) {
    const createdValue: Record<string, unknown> = {
      status: job.status, assignedTo: job.assignedTo, version: job.version,
    };
    if (input.selfCreate) {
      createdValue.acceptedAt = input.requestTime.toISOString();
      createdValue.acceptedBy = actor.id;
    }
    const activity = await transaction.appendActivity({
      organizationId: actor.organizationId, jobCardId: job.id, actorId: actor.id,
      event: 'JOB_CREATED', clientActionId: input.clientActionId,
      newValue: createdValue,
      metadata: { periodStart: input.periodStart, periodEnd: input.periodEnd },
    });
    return this.appendRealtimeForActivity(transaction, {
      activity,
      organizationId: actor.organizationId,
      jobCardId: job.id,
      actorUserId: actor.id,
      event: 'JOB_CREATED',
      beforeAssigneeId: null,
      afterAssigneeId: job.assignedTo,
      calendarAffected: false,
      customerId: null,
    });
  }

  getWeeklyReport(actor: JobCardActor, jobCardId: string, includeSaleCapability = true): Promise<WeeklyReportDetail> {
    return this.weeklyReportReads.getWeeklyReport(actor, jobCardId, includeSaleCapability);
  }

  weeklyReportRemovalPreview(actor: JobCardActor, jobCardId: string) {
    return this.weeklyReportRemoval.weeklyReportRemovalPreview(actor, jobCardId);
  }

  async removeWeeklyReport(actor: JobCardActor, jobCardId: string, input: WeeklyReportRemovalInput) {
    const result = await this.weeklyReportRemoval.removeWeeklyReport(actor, jobCardId, input);
    if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return this.getWeeklyReport(actor, decodeJobCardMutationReceipt(result.response).jobCardId);
  }

  private async invalidateJobCardForWeeklyReportRemoval(
    tx: JobCardTransaction,
    { actor, jobCardId, job, at }: WeeklyReportRemovalContext,
  ): Promise<WeeklyReportRemovalJobCardChange> {
    const updated = job.status === 'INVALIDATED'
      ? await tx.bumpVersion(actor.organizationId, jobCardId, job.version)
      : await tx.invalidateWithVersion({ organizationId: actor.organizationId, jobCardId,
        expectedVersion: job.version, invalidatedAt: at, invalidatedBy: actor.id, reasonCode: 'CREATED_BY_MISTAKE' });
    if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'Rapor başka bir işlem tarafından güncellendi.');
    // OVR-2 invalidation closure: a removal that invalidates the root uses
    // the same correction semantics as INVALIDATE, so every still-open
    // overdue obligation of the card ends here too, in this transaction and
    // with this command's request time/actor. A root that was ALREADY
    // INVALIDATED is historical data under the no-backfill rule: its open
    // rows stay untouched.
    const closedOverdueIncidents = job.status === 'INVALIDATED'
      ? 0
      : await tx.invalidateOpenOverdueIncidents({
        organizationId: actor.organizationId,
        jobCardId,
        endedAt: at,
        endedByUserId: actor.id,
      });
    return { version: updated.version, status: updated.status, closedOverdueIncidents };
  }

  private async recordWeeklyReportJobInvalidation(
    tx: JobCardTransaction,
    { actor, jobCardId, job, reportId, clientActionId }: WeeklyReportRemovalContext,
    change: WeeklyReportRemovalJobCardChange,
  ): Promise<readonly RealtimeEventRecord[]> {
    if (job.status === 'INVALIDATED') return [];
    const activity = await tx.appendActivity({
      organizationId: actor.organizationId, jobCardId, actorId: actor.id,
      event: 'JOB_INVALIDATED', clientActionId,
      oldValue: { status: job.status, version: job.version },
      newValue: { status: change.status, version: change.version },
      metadata: {
        reasonCode: 'CREATED_BY_MISTAKE', reportId, closedOverdueIncidents: change.closedOverdueIncidents,
      },
    });
    await tx.appendAudit({
      organizationId: actor.organizationId, actorUserId: actor.id, subjectId: jobCardId,
      oldValue: { status: job.status }, newValue: { status: change.status },
      metadata: { reasonCode: 'CREATED_BY_MISTAKE', clientActionId },
    });
    return this.appendRealtimeForActivity(tx, {
      activity, organizationId: actor.organizationId, jobCardId, actorUserId: actor.id,
      event: 'JOB_INVALIDATED', jobType: job.type, beforeAssigneeId: job.assignedTo,
      afterAssigneeId: job.assignedTo, calendarAffected: true, customerId: null,
    });
  }

  private async finishWeeklyReportJobRemoval(
    tx: JobCardTransaction,
    { actor, jobCardId, job, at }: WeeklyReportRemovalContext,
    version: number,
    activity: AppendedActivity,
  ): Promise<readonly RealtimeEventRecord[]> {
    await tx.synchronizeCalendarReminder({ organizationId: actor.organizationId, jobCardId,
      assignedUserId: job.assignedTo, startsAt: job.scheduledAt, endsAt: job.scheduledEndsAt,
      version, active: false, now: at, reminderLeadMinutes: this.calendar.reminderLeadMinutes });
    return this.appendRealtimeForActivity(tx, {
      activity, organizationId: actor.organizationId, jobCardId, actorUserId: actor.id,
      event: 'WEEKLY_REPORT_REMOVED', jobType: job.type, beforeAssigneeId: job.assignedTo,
      afterAssigneeId: job.assignedTo, calendarAffected: true, customerId: null,
    });
  }

  async updateWeeklyReportDraft(
    actor: JobCardActor,
    jobCardId: string,
    input: WeeklyReportDraftPatchInput,
    includeSaleCapability = true,
  ): Promise<WeeklyReportDetail> {
    await updateWeeklyReportDraft(this.repository, actor, jobCardId, input);
    return this.getWeeklyReport(actor, jobCardId, includeSaleCapability);
  }

  listWeeklyReportSubmissions(
    actor: JobCardActor,
    jobCardId: string,
    includeSaleCapability = true,
  ): Promise<WeeklyReportSubmission[]> {
    return this.weeklyReportReads.listWeeklyReportSubmissions(actor, jobCardId, includeSaleCapability);
  }

  weeklyReportSubmissionPdf(
    actor: JobCardActor,
    jobCardId: string,
    seqNo: number,
  ): Promise<{ fileName: string; buffer: Buffer }> {
    return this.weeklyReportReads.weeklyReportSubmissionPdf(actor, jobCardId, seqNo);
  }

  /**
   * Single insertion path for the initial delivery batch. Both the normal
   * Product Delivery create and a PRODUCT_DELIVERY follow-up child use it so
   * snapshots, version bumps and DELIVERY_ITEM_ADDED activities stay identical.
   * Runs inside the caller's transaction, after the JobCard's JOB_CREATED
   * activity, and returns the final JobCard version.
   */
  private async insertInitialDeliveryItems(
    transaction: JobCardTransaction,
    actor: JobCardActor,
    input: {
      jobCardId: string;
      jobVersion: number;
      clientActionId: string;
      deliveryPurpose: DeliveryPurpose;
      deliveryNote: string | null;
      items: ReadonlyArray<InitialDeliveryItem & { product: ProductReference }>;
    },
  ): Promise<number> {
    let version = input.jobVersion;
    // Display order is the request order: lines created in one transaction
    // share created_at, so sort_order is the only stable tie-breaker.
    for (const [sortOrder, entry] of input.items.entries()) {
      const item = await transaction.createDeliveryItem(deliveryRecord(
        actor.organizationId,
        input.jobCardId,
        {
          expectedVersion: version,
          productId: entry.productId,
          deliveryPurpose: input.deliveryPurpose,
          deliveredAt: null,
          quantity: entry.quantity,
          deliveryNote: input.deliveryNote,
        },
        entry.product,
      ), sortOrder);
      const updated = await transaction.bumpVersion(actor.organizationId, input.jobCardId, version);
      if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      version = updated.version;
      await transaction.appendActivity({
        organizationId: actor.organizationId, jobCardId: input.jobCardId, actorId: actor.id,
        event: 'DELIVERY_ITEM_ADDED', clientActionId: input.clientActionId,
        newValue: {
          itemId: item.id, productId: item.productId,
          deliveryPurpose: item.deliveryPurpose, quantity: item.quantity,
          deliveredAt: null,
        },
      });
    }
    return version;
  }

  /**
   * SALE-002 §4.6/§5.2 pre-JobCard reference locks of an approval, shared by the
   * single-card and the pair finalization so the two can never drift.
   *
   * Lock order (ARC-003): users (already taken by `lockUsers`, which includes
   * the delivery assignee) -> customers -> contacts -> products -> job_cards.
   * - customer: the approved card's customer. Doing it here, before any JobCard
   *   row, removes the `job_cards -> customers` inversion that
   *   `resolveApproveFollowUp` / `validateJobReferences` would otherwise create
   *   (a concurrent single approval of the same customer cannot cycle with a
   *   pair approval). Later `getCustomerForUpdate` calls only re-lock a row
   *   this transaction already holds.
   * - contacts: none is referenced by an approval or its delivery.
   * - products: the delivery lines, sorted and de-duplicated, FOR SHARE, exactly
   *   the order `createProductDelivery` uses; only existence is taken here, the
   *   eligibility verdict (and its 404) is reached in the helper under the lock.
   */
  private async lockApprovalReferences(
    tx: JobCardTransaction,
    actor: JobCardActor,
    definition: LifecycleDefinition,
    customerId: string | null,
  ): Promise<void> {
    if (definition.command !== 'APPROVE') return;
    if (customerId !== null) {
      const customer = await tx.getCustomerForUpdate(actor.organizationId, customerId);
      if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    }
    if (definition.saleDelivery) {
      const productIds = [...new Set(definition.saleDelivery.items.map((item) => item.productId))].sort();
      for (const productId of productIds) {
        await tx.getProduct(actor.organizationId, productId);
      }
    }
  }

  /**
   * SALE-002 §5 / SALE-003.1C §4.2 step 7: the ONE internal delivery-creation
   * path behind both the sale-approval delivery and the delivery-attempt
   * command. It runs inside the caller's transaction, after the sale's
   * transition (approval) or its sale checks (attempt), with the sale row, the
   * delivery assignee, the customer and the products already locked.
   * Every failure rolls the caller's transaction back with it.
   *
   * It mirrors `createProductDelivery` and reuses its pieces: assignee policy,
   * customer validation, calendar availability, product eligibility,
   * `insertInitialDeliveryItems` and the JOB-010 offer producer.
   *
   * Returns the delivery's final version (after every initial item bumped it).
   */
  private async createSaleLinkedDelivery(
    tx: JobCardTransaction,
    input: {
      actor: JobCardActor;
      /** The sale after its COMPLETED transition, locked by this transaction. */
      sale: JobCard;
      delivery: SaleApprovalDeliveryInput;
      requestTime: Date;
      clientActionId: string;
      lockedAssignees: ReadonlyMap<string, JobCardAssignee>;
      /** NULL for the first attempt and for the approval delivery. */
      predecessorId: string | null;
      openedReason: JobAssignmentOfferOpenedReason;
      /**
       * The `origin` and attempt facts of `SALE_DELIVERY_CREATED`. The approval
       * path writes only `origin: 'APPROVAL'`; a row without the key reads as
       * APPROVAL.
       */
      deliveryActivity: Record<string, unknown>;
      /** The approval path keeps "one delivery per sale" as its own guard. */
      rejectExistingDelivery: boolean;
      /** Each caller maps its own 23505 constraint names. */
      mapIntegrityError: (error: unknown) => never;
    },
  ): Promise<SaleLinkedDeliveryResult> {
    const { actor, sale, delivery, requestTime, clientActionId } = input;
    if (sale.type !== 'SALE' || sale.customerId === null) {
      throw new AppError('INVARIANT_VIOLATION', 500, 'Satış kaydı tutarsız.');
    }
    // The approval path's one-delivery-per-sale pre-check: the locked sale row
    // serializes it; the unique index below stays the last authority.
    if (input.rejectExistingDelivery
      && await tx.hasDeliveryForSale(actor.organizationId, sale.id)) {
      throw saleDeliveryAlreadyExists();
    }
    const assigneeId = delivery.assignedTo ?? sale.assignedTo;
    const assignee = this.requiredLockedAssignee(input.lockedAssignees, assigneeId);
    assertCanCreateForAssignee(actor, assignee);
    // Inactive customer: only the delivery is blocked, but it rolls the whole
    // caller back (one transaction), so nothing is partially approved/opened.
    await this.validateJobReferences(tx, actor.organizationId, sale.customerId, null);
    await tx.assertCalendarAvailability({
      organizationId: actor.organizationId,
      jobCardId: null,
      assignedUserId: assigneeId,
      startsAt: delivery.scheduledAt,
      endsAt: delivery.scheduledEndsAt,
      includeCalendarEvents: this.calendar.enabled,
    });
    // A sale delivery is asserted against the same organization-scoped active
    // product read as the plain create.
    const references = new Map<string, ProductReference>();
    for (const productId of [...new Set(delivery.items.map((item) => item.productId))].sort()) {
      const product = await tx.getProduct(actor.organizationId, productId);
      if (!product?.isActive) throw new AppError('PRODUCT_NOT_FOUND', 404, 'Aktif ürün bulunamadı.');
      references.set(productId, product);
    }
    const products = delivery.items.map((item) => ({ ...item, product: references.get(item.productId)! }));

    let job: JobCard;
    try {
      job = await tx.createJobCard({
        organizationId: actor.organizationId, type: 'PRODUCT_DELIVERY', status: 'NEW',
        title: Array.from(sale.title.trim()).slice(0, 255).join(''),
        description: delivery.note, customerId: sale.customerId, contactId: null,
        assignedTo: assigneeId, createdBy: actor.id, priority: 'normal', dueDate: null,
        scheduledAt: delivery.scheduledAt, scheduledEndsAt: delivery.scheduledEndsAt,
        engagementKind: null, acceptedAt: null, acceptedBy: null,
        sourceJobCardId: null, followUpInstructions: null,
        deliverySourceSaleId: sale.id,
        deliveryPredecessorId: input.predecessorId,
        historySource: 'CREATE', historyRecordedAt: requestTime,
      });
    } catch (error) {
      // The unique index is the last authority for the caller's slot rule.
      return input.mapIntegrityError(error);
    }
    if (this.calendar.enabled) {
      await tx.synchronizeCalendarReminder({
        organizationId: actor.organizationId, jobCardId: job.id,
        assignedUserId: job.assignedTo, startsAt: job.scheduledAt,
        endsAt: job.scheduledEndsAt, version: job.version, active: true,
        now: requestTime, reminderLeadMinutes: this.calendar.reminderLeadMinutes,
      });
    }
    const createdValue: Record<string, unknown> = {
      status: job.status, assignedTo: job.assignedTo, version: job.version,
    };
    if (job.scheduledAt !== null) createdValue.scheduledAt = job.scheduledAt;
    const created = await tx.appendActivity({
      organizationId: actor.organizationId, jobCardId: job.id, actorId: actor.id,
      event: 'JOB_CREATED', clientActionId, newValue: createdValue,
    });
    const realtimeEvents = await this.appendRealtimeForActivity(tx, {
      activity: created, organizationId: actor.organizationId, jobCardId: job.id,
      actorUserId: actor.id, event: 'JOB_CREATED', beforeAssigneeId: null,
      afterAssigneeId: job.assignedTo,
      calendarAffected: this.calendar.enabled && job.scheduledAt !== null,
      customerId: job.customerId,
      // §5.5: the sale's owner learns about the delivery even when another
      // staff member carries it. Audience only; the sale id is never a key here.
      extraAudienceUserIds: [sale.assignedTo],
    });
    const deliveryVersion = await this.insertInitialDeliveryItems(tx, actor, {
      jobCardId: job.id,
      jobVersion: job.version,
      clientActionId,
      deliveryPurpose: delivery.deliveryPurpose,
      // The note lives once, as the card description; never as deliveryNote.
      deliveryNote: null,
      items: products,
    });
    const assignmentOffer = await this.openAssignmentOffer(tx, {
      actor,
      job,
      openedReason: input.openedReason,
      requestTime,
      direct: true,
      acknowledgement: delivery.pastStartAcknowledgement ?? null,
      scheduleField: SALE_APPROVAL_DELIVERY_SCHEDULE_FIELD,
    });
    if (assignmentOffer) realtimeEvents.push(...assignmentOffer.realtimeEvents);
    await tx.appendActivity({
      organizationId: actor.organizationId, jobCardId: sale.id, actorId: actor.id,
      event: 'SALE_DELIVERY_CREATED', clientActionId,
      metadata: {
        deliveryJobCardId: job.id,
        assignedTo: assigneeId,
        scheduledAt: delivery.scheduledAt,
        itemCount: delivery.items.length,
        items: delivery.items.map((item) => ({
          productId: item.productId, quantity: item.quantity,
        })),
        ...input.deliveryActivity,
      },
    });
    return { deliveryJobCardId: job.id, deliveryVersion, realtimeEvents };
  }

  /**
   * SALE-002 §5: the delivery a manager opens while approving a sale. The one
   * implementation behind both the independent-sale approval and the pair
   * approval, delegating to the shared path with the approval's own guards.
   */
  private async createSaleApprovalDelivery(
    tx: JobCardTransaction,
    input: {
      actor: JobCardActor;
      /** The sale after its COMPLETED transition (locked by this transaction). */
      sale: JobCard;
      delivery: SaleApprovalDeliveryInput;
      requestTime: Date;
      clientActionId: string;
      lockedAssignees: ReadonlyMap<string, JobCardAssignee>;
    },
  ): Promise<SaleApprovalDeliveryResult> {
    return this.createSaleLinkedDelivery(tx, {
      ...input,
      predecessorId: null,
      openedReason: 'SALE_APPROVAL',
      // SALE-003.1C: the approval delivery records its origin from now on; a
      // row written before this slice has no key and reads as APPROVAL.
      deliveryActivity: { origin: 'APPROVAL' },
      rejectExistingDelivery: true,
      mapIntegrityError: mapSaleIntegrityError,
    });
  }

  async createProductDelivery(actor: JobCardActor, input: ProductDeliveryCreateInput) {    const title = input.title.trim();
    if (input.type !== 'PRODUCT_DELIVERY'
      || !input.clientActionId.trim() || !title || !input.customerId
      || !input.assignedTo || !JOB_CARD_PRIORITIES.includes(input.priority)) {
      throw new AppError('VALIDATION_ERROR', 400, 'Ürün teslimi oluşturma bilgileri geçersiz.');
    }
    const canonicalEnd = input.scheduledAt
      ? canonicalScheduledEnd('PRODUCT_DELIVERY', input.scheduledAt)
      : null;
    if (!input.scheduledAt || canonicalEnd === null || input.scheduledEndsAt !== canonicalEnd) {
      throw new AppError('VALIDATION_ERROR', 400, 'Ürün teslimi oluşturma bilgileri geçersiz.');
    }
    assertInitialProductDeliveryItems(input);
    assertCreateAssignmentRequest(actor, input.assignedTo);
    const requestTime = this.now();
    let result: CriticalActionResult<{ jobCardId: string; version: number }>;
    try {
      result = await this.repository.executeCriticalAction(
        {
          organizationId: actor.organizationId, userId: actor.id,
          clientActionId: input.clientActionId, operationKey: 'PRODUCT_DELIVERY_CREATE',
          requestHash: productDeliveryCreateRequestHash(input),
        },
        async (transaction) => {
          const lockedAssignees = await this.lockUsersInOrder(
            transaction,
            actor.organizationId,
            [input.assignedTo],
          );
          const assignee = this.requiredLockedAssignee(lockedAssignees, input.assignedTo);
          assertCanCreateForAssignee(actor, assignee);
          await this.validateJobReferences(transaction, actor.organizationId, input.customerId, null);
          // WORKING-DAY contract reconciliation: a human PRODUCT_DELIVERY write
          // may land on the organization-local Sunday; no working-day guard.
          await transaction.assertCalendarAvailability({
            organizationId: actor.organizationId,
            jobCardId: null,
            assignedUserId: input.assignedTo,
            startsAt: input.scheduledAt,
            endsAt: canonicalEnd,
            includeCalendarEvents: this.calendar.enabled,
          });

          // Products are resolved in deterministic ID order so concurrent
          // multi-line creates cannot acquire product row locks in opposing
          // orders; the persisted item order stays the request order.
          const references = new Map<string, ProductReference>();
          for (const productId of [...new Set(input.items.map((item) => item.productId))].sort()) {
            const product = await transaction.getProduct(actor.organizationId, productId);
            if (!product?.isActive) throw new AppError('PRODUCT_NOT_FOUND', 404, 'Aktif ürün bulunamadı.');
            references.set(productId, product);
          }
          const products = input.items.map((item) => ({ ...item, product: references.get(item.productId)! }));

          const selfAccepted = actor.role === 'STAFF' && actor.id === input.assignedTo;
          const job = await transaction.createJobCard({
            organizationId: actor.organizationId, type: 'PRODUCT_DELIVERY',
            status: selfAccepted ? 'ACCEPTED' : 'NEW', title,
            description: input.description?.trim() || null, customerId: input.customerId,
            contactId: null, assignedTo: input.assignedTo, createdBy: actor.id,
            priority: input.priority, dueDate: input.dueDate, scheduledAt: input.scheduledAt,
            scheduledEndsAt: canonicalEnd, engagementKind: null,
            acceptedAt: selfAccepted ? requestTime : null,
            acceptedBy: selfAccepted ? actor.id : null,
            sourceJobCardId: null, followUpInstructions: null,
            historySource: 'CREATE',
            historyRecordedAt: requestTime,
          });
          if (this.calendar.enabled) {
            await transaction.synchronizeCalendarReminder({
              organizationId: actor.organizationId, jobCardId: job.id,
              assignedUserId: job.assignedTo, startsAt: job.scheduledAt,
              endsAt: job.scheduledEndsAt, version: job.version, active: true,
              now: requestTime, reminderLeadMinutes: this.calendar.reminderLeadMinutes,
            });
          }
          const createdValue: Record<string, unknown> = {
            status: job.status, assignedTo: job.assignedTo, version: job.version,
          };
          if (selfAccepted) {
            createdValue.acceptedAt = requestTime.toISOString();
            createdValue.acceptedBy = actor.id;
          }
          if (job.scheduledAt !== null) createdValue.scheduledAt = job.scheduledAt;
          const activity = await transaction.appendActivity({
            organizationId: actor.organizationId, jobCardId: job.id, actorId: actor.id,
            event: 'JOB_CREATED', clientActionId: input.clientActionId,
            newValue: createdValue,
          });
          const realtimeEvents = await this.appendRealtimeForActivity(transaction, {
            activity, organizationId: actor.organizationId, jobCardId: job.id,
            actorUserId: actor.id, event: 'JOB_CREATED', beforeAssigneeId: null,
            afterAssigneeId: job.assignedTo,
            calendarAffected: this.calendar.enabled && job.scheduledAt !== null,
            customerId: job.customerId,
          });

          const version = await this.insertInitialDeliveryItems(transaction, actor, {
            jobCardId: job.id,
            jobVersion: job.version,
            clientActionId: input.clientActionId,
            deliveryPurpose: input.deliveryPurpose,
            deliveryNote: input.deliveryNote,
            items: products,
          });
          // JOB-010 release 2b: the delivery create carries the same customer
          // commitment as the generic create; its offer commits here too.
          const assignmentOffer = await this.openAssignmentOffer(transaction, {
            actor,
            job,
            openedReason: 'CREATE',
            requestTime,
            direct: true,
            acknowledgement: input.pastStartAcknowledgement ?? null,
          });
          if (assignmentOffer) realtimeEvents.push(...assignmentOffer.realtimeEvents);
          return { response: { jobCardId: job.id, version }, realtimeEvents };
        },
      );
    } catch (caught) {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    }
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  async createFollowUp(
    actor: JobCardActor,
    sourceJobCardId: string,
    input: FollowUpCreateInput,
  ) {
    if (!['PRODUCT_DELIVERY', 'SALES_MEETING', 'GENERAL_TASK'].includes(input.type)) {
      throw new AppError('INVALID_JOB_TYPE', 400, 'Bu iş türü takip işi olarak oluşturulamaz.');
    }
    if (input.type === 'PRODUCT_DELIVERY' && input.contactId !== null) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Ürün teslimi oluştururken ilgili kişi seçilemez.',
      );
    }
    // A delivery follow-up must be born with the initial lines it needs; no
    // accepted browser surface adds lines to an existing card yet.
    const delivery = followUpDeliveryIntent(input);
    const requestTime = this.now();
    const result = await this.repository.executeCriticalAction<FollowUpCreateReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId: input.clientActionId,
        operationKey: `JOB_FOLLOW_UP_CREATE:${sourceJobCardId}`,
        requestHash: followUpCreateRequestHash(sourceJobCardId, input),
      },
      async (transaction) => {
        assertCanCreateFollowUp(actor);
        const sourceSnapshot = await transaction.getFollowUpSource(
          actor.organizationId,
          sourceJobCardId,
          false,
        );
        if (!sourceSnapshot) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        if (sourceSnapshot.type === 'SALE') {
          throw new AppError('INVALID_JOB_TYPE', 400, 'Satış kaydı V1 takip işi kaynağı değildir.');
        }
        const lockedAssignees = await this.lockUsersInOrder(
          transaction,
          actor.organizationId,
          [sourceSnapshot.assignedTo, input.assignedTo],
        );
        const source = await transaction.getFollowUpSource(
          actor.organizationId,
          sourceJobCardId,
          true,
        );
        if (!source) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        assertFollowUpSourceEligible(source);
        if (input.scheduledAt !== null) {
          assertFollowUpMinimumLead({
            meetingAt: source.meetingAt,
            requestTime,
            scheduledAt: new Date(input.scheduledAt),
          });
        }
        // Follow-ups are ordinary rows: they inherit no class from the source.
        await this.assertFollowUpDepth(transaction, source);

        const lockedAssignee = lockedAssignees.get(input.assignedTo) ?? null;
        if (source.customerId === null) {
          if (input.contactId !== null) {
            throw new AppError(
              'FOLLOW_UP_CONTACT_REQUIRES_CUSTOMER',
              409,
              'Müşterisiz takip işinde ilgili kişi seçilemez.',
            );
          }
          if (input.type !== 'GENERAL_TASK') {
            throw new AppError(
              'FOLLOW_UP_SOURCE_CUSTOMER_REQUIRED',
              409,
              'Bu takip işi türü için kaynak JobCard müşteriye bağlı olmalıdır.',
            );
          }
        } else {
          // The source User and child User were locked before the source
          // JobCard; Customer validation therefore follows User -> JobCard ->
          // Customer without changing the existing validation contract.
          await this.validateJobReferences(
            transaction,
            actor.organizationId,
            source.customerId,
            input.contactId,
          );
        }

        // Same deterministic ID-ordered FOR SHARE resolution as the normal
        // delivery create. It runs before the child row exists so an
        // ineligible line cannot orphan a card; the persisted item order stays
        // the request order.
        const deliveryProducts: Array<InitialDeliveryItem & { product: ProductReference }> = [];
        if (delivery !== null) {
          const references = new Map<string, ProductReference>();
          for (const productId of [...new Set(delivery.items.map((item) => item.productId))].sort()) {
            const product = await transaction.getProduct(actor.organizationId, productId);
            if (!product?.isActive) throw new AppError('PRODUCT_NOT_FOUND', 404, 'Aktif ürün bulunamadı.');
            references.set(productId, product);
          }
          for (const item of delivery.items) {
            deliveryProducts.push({ ...item, product: references.get(item.productId)! });
          }
        }

        const { job, realtimeEvents } = await this.createFollowUpChild(transaction, actor, {
          sourceJobCardId,
          customerId: source.customerId,
          type: input.type,
          title: input.title,
          followUpInstructions: input.followUpInstructions,
          scheduledAt: input.scheduledAt,
          assignedTo: input.assignedTo,
          priority: input.priority,
          dueDate: input.dueDate,
          contactId: input.contactId,
          assignee: lockedAssignee,
          engagementKind: input.type === 'SALES_MEETING' ? input.engagementKind : null,
          clientActionId: input.clientActionId,
          requestTime,
          activityMetadata: {
            sourceJobCardId,
            ...(!this.engWritesPaused && input.type === 'SALES_MEETING' && input.engagementKind === 'FOLLOW_UP'
              && await transaction.meetingSource?.oneOff?.()
              ? { ...visitOrigin('NON_ROUTINE', source.customerId, 'FOLLOW_UP'), manualFollowUp: true } : {}),
          },
          assignmentOffer: {
            openedReason: 'FOLLOW_UP_CREATE',
            direct: true,
            acknowledgement: input.pastStartAcknowledgement ?? null,
          },
        });
        if (delivery !== null) {
          await this.insertInitialDeliveryItems(transaction, actor, {
            jobCardId: job.id,
            jobVersion: job.version,
            clientActionId: input.clientActionId,
            deliveryPurpose: delivery.deliveryPurpose,
            deliveryNote: delivery.deliveryNote,
            items: deliveryProducts,
          });
        }
        return { response: { jobCardId: job.id }, realtimeEvents };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return this.detail(actor, result.response.jobCardId);
  }

  /**
   * JOB-008: the approval-created follow-up child, shared by the single-card
   * approve path and the SALE-002 pair approve path. The 10-level chain cap
   * applies to manual createFollowUp only.
   */
  private async createApprovalFollowUpChild(
    tx: JobCardTransaction,
    actor: JobCardActor,
    input: {
      approval: {
        proposal: ValidatedFollowUpProposal;
        priority: JobCardPriority;
        dueDate: string | null;
      };
      sourceJobCardId: string;
      sourceTitle: string;
      customerId: string | null;
      followUpProposedBy: string | null;
      clientActionId: string;
      requestTime: Date;
    },
  ) {
    const { approval } = input;
    if (!await tx.getFollowUpSource(actor.organizationId, input.sourceJobCardId)) {
      followUpInvariantViolation();
    }
    const childTitle = Array.from(`Takip: ${input.sourceTitle.trim()}`).slice(0, 250).join('');
    return this.createFollowUpChild(tx, actor, {
      sourceJobCardId: input.sourceJobCardId,
      customerId: input.customerId,
      type: approval.proposal.type,
      title: childTitle,
      followUpInstructions: approval.proposal.followUpInstructions,
      scheduledAt: approval.proposal.scheduledAt.toISOString(),
      assignedTo: approval.proposal.assignedTo,
      priority: approval.priority,
      dueDate: approval.dueDate,
      contactId: null,
      engagementKind: approval.proposal.type === 'SALES_MEETING' ? 'FOLLOW_UP' : null,
      clientActionId: input.clientActionId,
      requestTime: input.requestTime,
      assignee: approval.proposal.assignee,
      ...(input.followUpProposedBy !== null
        && input.followUpProposedBy === approval.proposal.assignedTo
        ? { acceptance: { acceptedAt: input.requestTime, acceptedBy: input.followUpProposedBy } }
        : {}),
      activityMetadata: { sourceJobCardId: input.sourceJobCardId },
      // JOB-010 release 2b: the approval-created child that starts in NEW is a
      // compound producer — it can never ask for an acknowledgement.
      assignmentOffer: { openedReason: 'APPROVE_FOLLOW_UP', direct: false },
    });
  }

  /**
   * Shared linked-child creation used by both the post-hoc follow-up flow and
   * the unified approval flow. Runs fully inside the caller's transaction and
   * emits exactly one JOB_CREATED activity + realtime event for the child.
   */
  private async createFollowUpChild(
    transaction: JobCardTransaction,
    actor: JobCardActor,
    input: {
      /** JOB-009: null only for the replacement of an unlinked follow-up visit. */
      sourceJobCardId: string | null;
      customerId: string | null;
      type: JobCardType;
      title: string;
      followUpInstructions: string | null;
      scheduledAt: string | null;
      assignedTo: string;
      priority: JobCardPriority;
      dueDate: string | null;
      contactId: string | null;
      assignee: JobCardAssignee | null;
      engagementKind: JobCardEngagementKind | null;
      clientActionId: string;
      requestTime: Date;
      acceptance?: {
        acceptedAt: Date;
        acceptedBy: string;
      };
      activityMetadata?: Record<string, unknown>;
      /**
       * JOB-010 release 2b: the offer this child producer opens, or null for
       * producers whose child never starts in NEW (self-accepted follow-ups).
       */
      assignmentOffer?: {
        openedReason: JobAssignmentOfferOpenedReason;
        direct: boolean;
        acknowledgement?: PastStartAcknowledgementInput | null;
      } | null;
    },
  ): Promise<{ job: JobCard; realtimeEvents: RealtimeEventRecord[] }> {
    const assignee = input.assignee;
    if (!assignee) {
      throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
    }
    assertCanCreateForAssignee(actor, assignee);

    const scheduledEndsAt = input.scheduledAt === null
      ? null
      : canonicalScheduledEnd(input.type, input.scheduledAt);
    if (input.type !== 'GENERAL_TASK' && (input.scheduledAt === null || scheduledEndsAt === null)) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Planlanan başlangıç zamanı bu iş türü için zorunludur.',
      );
    }
    // WORKING-DAY contract reconciliation: both manual follow-up creation and
    // the approved-proposal child creation flow through here. A human-supplied
    // organization-local Sunday schedule is honoured verbatim rather than
    // rejected or silently moved. The automatic scheduler still yields only
    // working-day slots, so an approved SYSTEM proposal arrives here already
    // valid — the automatic guarantee lives in the candidate generation, not in
    // this human write path.
    const frequencyAdvisory = await this.assessCustomerSchedule(transaction, actor, {
      customerId: input.customerId, jobType: input.type,
      proposedAt: input.scheduledAt === null ? null : new Date(input.scheduledAt),
      scheduledEndsAt, assignedTo: input.assignedTo, engagementKind: input.engagementKind,
    });
    if (input.scheduledAt !== null && scheduledEndsAt !== null) {
      try {
        await transaction.assertCalendarAvailability({
          organizationId: actor.organizationId,
          jobCardId: null,
          assignedUserId: input.assignedTo,
          startsAt: input.scheduledAt,
          endsAt: scheduledEndsAt,
          includeCalendarEvents: this.calendar.enabled,
        });
      } catch (caught) {
        if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
        throw caught;
      }
    }

    const job = await transaction.createJobCard({
      organizationId: actor.organizationId,
      type: input.type,
      status: input.acceptance ? 'ACCEPTED' : 'NEW',
      title: input.title,
      description: null,
      customerId: input.customerId,
      contactId: input.contactId,
      assignedTo: input.assignedTo,
      createdBy: actor.id,
      priority: input.priority,
      dueDate: input.dueDate,
      scheduledAt: input.scheduledAt,
      scheduledEndsAt,
      engagementKind: input.engagementKind,
      acceptedAt: input.acceptance?.acceptedAt ?? null,
      acceptedBy: input.acceptance?.acceptedBy ?? null,
      sourceJobCardId: input.sourceJobCardId,
      followUpInstructions: input.followUpInstructions,
      historySource: 'FOLLOW_UP_CREATE',
      historyRecordedAt: input.requestTime,
    });
    if (this.calendar.enabled) {
      await transaction.synchronizeCalendarReminder({
        organizationId: actor.organizationId,
        jobCardId: job.id,
        assignedUserId: job.assignedTo,
        startsAt: job.scheduledAt,
        endsAt: job.scheduledEndsAt,
        version: job.version,
        active: true,
        now: input.requestTime,
        reminderLeadMinutes: this.calendar.reminderLeadMinutes,
      });
    }
    if (input.type === 'SALES_MEETING') {
      await transaction.createMeetingDetails({
        organizationId: actor.organizationId,
        jobCardId: job.id,
      });
    }
    const createdValue: Record<string, unknown> = {
      status: job.status,
      assignedTo: job.assignedTo,
      version: job.version,
    };
    if (input.acceptance) {
      createdValue.acceptedAt = input.acceptance.acceptedAt.toISOString();
      createdValue.acceptedBy = input.acceptance.acceptedBy;
    }
    if (job.scheduledAt !== null) createdValue.scheduledAt = job.scheduledAt;
    if (job.engagementKind !== null) createdValue.engagementKind = job.engagementKind;
    const activity = await transaction.appendActivity({
      organizationId: actor.organizationId,
      jobCardId: job.id,
      actorId: actor.id,
      event: 'JOB_CREATED',
      clientActionId: input.clientActionId,
      newValue: createdValue,
      metadata: {
        sourceJobCardId: input.sourceJobCardId, ...input.activityMetadata,
        ...(frequencyAdvisory ? { customerFrequencyAdvisory: frequencyAdvisory } : {}),
      },
    });
    const realtimeEvents = await this.appendRealtimeForActivity(transaction, {
      activity,
      organizationId: actor.organizationId,
      jobCardId: job.id,
      actorUserId: actor.id,
      event: 'JOB_CREATED',
      beforeAssigneeId: null,
      afterAssigneeId: job.assignedTo,
      calendarAffected: this.calendar.enabled && job.scheduledAt !== null,
      sourceJobCardId: input.sourceJobCardId,
      customerId: input.customerId,
    });
    if (input.assignmentOffer) {
      const assignmentOffer = await this.openAssignmentOffer(transaction, {
        actor,
        job,
        openedReason: input.assignmentOffer.openedReason,
        requestTime: input.requestTime,
        direct: input.assignmentOffer.direct,
        acknowledgement: input.assignmentOffer.acknowledgement ?? null,
      });
      if (assignmentOffer) realtimeEvents.push(...assignmentOffer.realtimeEvents);
    }
    return { job, realtimeEvents };
  }

  async listFollowUps(
    actor: JobCardActor,
    sourceJobCardId: string,
    page: PageQuery,
  ): Promise<PaginatedFollowUpList> {
    assertCanListFollowUps(actor);
    const source = await this.repository.findJobCard(actor.organizationId, sourceJobCardId);
    if (!source) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    const evaluatedAt = this.now();
    const result = await this.repository.listFollowUps(
      actor.organizationId,
      sourceJobCardId,
      page,
    );
    return {
      ...result,
      items: result.items.map((item) => this.presentFollowUpListItem(actor, item, evaluatedAt)),
    };
  }

  async list(actor: JobCardActor, query: JobCardListQuery) {
    if (actor.role === 'STAFF' && query.assignedTo !== null && query.assignedTo !== actor.id) {
      return { items: [], total: 0, limit: query.limit, offset: query.offset };
    }
    const evaluatedAt = this.now();
    const page = await this.repository.listJobCards(
      {
        organizationId: actor.organizationId,
        assignedTo: actor.role === 'STAFF' ? actor.id : null,
      },
      query,
      evaluatedAt,
    );
    return {
      ...page,
      items: page.items.map((item) => this.presentListItem(actor, item, evaluatedAt)),
    };
  }

  async board(actor: JobCardActor, query: JobCardBoardQuery): Promise<JobCardBoard> {
    if (actor.role === 'STAFF' && query.assignedTo !== null && query.assignedTo !== actor.id) {
      return {
        columns: {
          NEW: { items: [], count: 0 },
          ACCEPTED: { items: [], count: 0 },
          IN_PROGRESS: { items: [], count: 0 },
          WAITING_APPROVAL: { items: [], count: 0 },
          REVISION_REQUESTED: { items: [], count: 0 },
        },
        closedCounts: { COMPLETED: 0, CANCELLED: 0 },
      };
    }
    const evaluatedAt = this.now();
    const board = await this.repository.listBoard(
      {
        organizationId: actor.organizationId,
        assignedTo: actor.role === 'STAFF' ? actor.id : null,
      },
      query,
    );
    const presentColumn = (column: { items: PersistedJobCardListItem[]; count: number }) => ({
      count: column.count,
      items: column.items.map((item) => this.presentListItem(actor, item, evaluatedAt)),
    });
    return {
      columns: {
        NEW: presentColumn(board.columns.NEW),
        ACCEPTED: presentColumn(board.columns.ACCEPTED),
        IN_PROGRESS: presentColumn(board.columns.IN_PROGRESS),
        WAITING_APPROVAL: presentColumn(board.columns.WAITING_APPROVAL),
        REVISION_REQUESTED: presentColumn(board.columns.REVISION_REQUESTED),
      },
      closedCounts: board.closedCounts,
    };
  }

  async getSaleDetails(actor: JobCardActor, jobCardId: string) {
    if (!this.repository.saleReads) throw new Error('Sale readers unavailable');
    const detail = await this.repository.saleReads.details(actor, uuidString(jobCardId, 'jobCardId'));
    if (!detail) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    return detail;
  }

  /**
   * SALE-003.1B §5.2 / SALE-003.1C §5.2: the read-only delivery continuity view
   * of one sale. The action is computed here, never by the client; with the
   * flag off the surface stays exactly as in slice B. The attempt chain read
   * bound is technical (§3 P3-01), not a product rule.
   */
  async getSaleDeliveryContinuity(actor: JobCardActor, saleId: string) {
    if (!this.repository.readSaleDeliveryContinuity) {
      throw new Error('Sale delivery continuity reader unavailable');
    }
    const snapshot = await this.repository.readSaleDeliveryContinuity(
      actor, uuidString(saleId, 'jobCardId'),
    );
    if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    if (snapshot.attempts.length > DELIVERY_CHAIN_READ_LIMIT) {
      throw new AppError(
        'DELIVERY_CHAIN_LIMIT', 409,
        'Teslim denemesi zinciri okunabilir sınırı aşıyor.',
      );
    }
    return buildDeliveryContinuity({
      sale: snapshot.sale,
      attempts: snapshot.attempts,
      actor,
      attemptsEnabled: this.saleDeliveryAttempts.enabled,
    });
  }

  /**
   * SALE-003.1C §4.2: open the first delivery of an approved sale that has
   * none (C-1), or a replacement attempt after a cancelled or invalidated one
   * (C-2). Behind `SALE_DELIVERY_ATTEMPTS_ENABLED` (default off).
   *
   * Authorization runs BEFORE the critical-action receipt lookup (K9): the
   * infrastructure returns a completed receipt without running the work
   * function, so a user who lost the role or the sale must be rejected here —
   * otherwise a replay would hand them a sale id and a delivery id.
   *
   * The flag is checked after that current authority and before any write, so
   * a disabled deployment stores no receipt at all and a demoted user learns
   * nothing about the feature state.
   */
  async createSaleDeliveryAttempt(actor: JobCardActor, saleIdValue: string, value: unknown) {
    const saleId = uuidString(saleIdValue, 'jobCardId').toLowerCase();
    const input = parseSaleDeliveryAttemptInput(value);

    const currentActor = await this.repository.getAssignee(actor.organizationId, actor.id);
    if (!currentActor?.isActive || !isManagementRole(currentActor.role)) {
      throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
    }
    const readableSale = await this.repository.findJobCard(actor.organizationId, saleId);
    if (!readableSale || readableSale.type !== 'SALE') {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
    if (!this.saleDeliveryAttempts.enabled) {
      throw new AppError(
        'SALE_DELIVERY_ATTEMPTS_DISABLED',
        409,
        'Teslim denemesi özelliği bu kurulumda kapalı.',
      );
    }

    const requestTime = this.now();
    const result = await this.repository.executeCriticalAction(
      {
        organizationId: actor.organizationId, userId: actor.id,
        clientActionId: input.clientActionId,
        operationKey: `SALE_DELIVERY_ATTEMPT:${saleId}`,
        requestHash: saleDeliveryAttemptRequestHash(saleId, input),
      },
      async (tx) => {
        // §4.2 lock order: assignee user -> customer -> products (FOR SHARE,
        // sorted) -> sale FOR UPDATE -> the sale's attempts FOR UPDATE by id.
        //
        // The sale is locked BEFORE its attempts on purpose. Every writer of a
        // sale-linked delivery (the approval path and this command) locks the
        // sale row first, so once this transaction holds it the attempt set
        // cannot grow; locking the attempts first would let a concurrent
        // creator slip a new attempt between the read and the lock.
        const snapshot = await tx.getJob(actor.organizationId, saleId);
        if (!snapshot || snapshot.type !== 'SALE') {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        const assigneeId = input.delivery.assignedTo ?? snapshot.assignedTo;
        const lockedAssignees = await lockAssigneesInOrder(tx, actor.organizationId,
          [actor.id, assigneeId]);
        const lockedActor = lockedAssignees.get(actor.id);
        if (!lockedActor?.isActive || !isManagementRole(lockedActor.role)) {
          throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
        }
        if (snapshot.customerId !== null) {
          const customer = await tx.getCustomerForUpdate(actor.organizationId, snapshot.customerId);
          if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
        }
        for (const productId of [...new Set(input.delivery.items.map((item) => item.productId))].sort()) {
          await tx.getProduct(actor.organizationId, productId);
        }

        const sale = await tx.getJobForUpdate(actor.organizationId, saleId);
        if (!sale || sale.type !== 'SALE') {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        // The user and customer locks above were chosen from the unlocked
        // snapshot. If the sale's version, assignee or customer changed in
        // that window, those locks no longer cover the rows this command will
        // touch: fail closed with the same 409 as every other stale-view
        // command instead of locking a customer after the sale or 404-ing on
        // an assignee row that is no longer current.
        if (sale.version !== snapshot.version
          || sale.assignedTo !== snapshot.assignedTo
          || sale.customerId !== snapshot.customerId) {
          throw new AppError('VERSION_CONFLICT', 409, 'Satış başka bir işlem tarafından güncellendi.');
        }
        // §4.2 step 4: the sale must still be the version the client saw, a
        // COMPLETED BUSINESS sale. INVALIDATED is not COMPLETED.
        if (sale.version !== input.expectedVersion) {
          throw new AppError('VERSION_CONFLICT', 409, 'Satış başka bir işlem tarafından güncellendi.');
        }
        if (sale.status !== 'COMPLETED') throw saleDeliveryNotEligible();

        // §4.2 step 3: ids first, then FOR UPDATE by id, then a re-read. A set
        // that changed between the read and the lock is never continued with a
        // partial lock; the client retries.
        const attemptIds = await tx.listSaleDeliveryAttemptIds(actor.organizationId, saleId);
        const attempts = await tx.lockSaleDeliveryAttempts(
          actor.organizationId, saleId, attemptIds,
        );
        const recheckedIds = await tx.listSaleDeliveryAttemptIds(actor.organizationId, saleId);
        if (attempts.length !== attemptIds.length
          || attemptIds.length !== recheckedIds.length
          || attemptIds.some((id, index) => id !== recheckedIds[index])) {
          throw new AppError(
            'SALE_DELIVERY_ATTEMPTS_CHANGED',
            409,
            'Teslim denemeleri bu istek sırasında değişti; aynı istekle yeniden deneyin.',
          );
        }
        // §3 P3-01: the bound is technical, not a product rule and not a
        // reconciliation state. A write that would create a chain the read
        // side refuses (more than DELIVERY_CHAIN_READ_LIMIT attempts) is
        // rejected before anything is written.
        if (attempts.length >= DELIVERY_CHAIN_READ_LIMIT) {
          throw new AppError(
            'DELIVERY_CHAIN_LIMIT', 409,
            'Teslim denemesi zinciri okunabilir sınırı aşıyor.',
          );
        }

        // §4.2 step 5: one trustworthy history, no live and no completed slot.
        if (validateDeliveryChains(attempts).length > 0) throw saleDeliveryReconciliationRequired();
        if (attempts.some((attempt) => isLiveDeliveryAttempt(attempt.status))
          || attempts.some((attempt) => attempt.status === 'COMPLETED')) {
          throw new AppError(
            'SALE_DELIVERY_OPEN_OR_COMPLETED',
            409,
            'Bu satışta açık veya tamamlanmış bir teslim denemesi var.',
          );
        }

        // §4.2 step 5: the previous attempt must be the chain tip. With a
        // valid chain exactly one attempt has no successor.
        const predecessorIds = new Set(attempts
          .map((attempt) => attempt.deliveryPredecessorId)
          .filter((id): id is string => id !== null));
        const tip = attempts.filter((attempt) => !predecessorIds.has(attempt.id));
        if (attempts.length === 0) {
          if (input.previousDeliveryId !== undefined) throw saleDeliveryChainConflict();
        } else {
          if (input.previousDeliveryId === undefined || tip.length !== 1
            || tip[0]!.id !== input.previousDeliveryId) {
            throw saleDeliveryChainConflict();
          }
          if (tip[0]!.version !== input.expectedPreviousVersion) {
            throw new AppError(
              'VERSION_CONFLICT', 409,
              'Önceki teslim denemesi başka bir işlem tarafından güncellendi.',
            );
          }
        }

        // §4.2 step 6: the class comes from the markers AND a fresh re-read of
        // every attempt's own history, so a rollback window that wrote no
        // marker cannot turn a declared delivery into permission.
        const assessed = assessSaleDeliveryAttempts(attempts.map((attempt) => ({
          deliveryEvidence: attempt.deliveryEvidence,
          status: attempt.status,
          startedAt: attempt.startedAt,
          items: attempt.items,
          history: deriveDeliveryEvidenceFromHistory({
            status: attempt.status,
            staffCompletedAt: attempt.staffCompletedAt,
            items: attempt.items,
            activities: attempt.activities,
          }),
        })));
        if (assessed.markerConflict) {
          // Never log the reason, a customer name or any contact detail: the
          // warning is only the fact that a stored marker and its own history
          // disagree.
          console.warn('SALE_DELIVERY_EVIDENCE_MARKER_CONFLICT', {
            saleId,
            deliveryIds: attempts.map((attempt) => attempt.id),
          });
          throw saleDeliveryReconciliationRequired();
        }
        const retryRule = deliveryRetryRule(assessed.evidenceClass, attempts);
        if (retryRule === 'BLOCK') {
          throw saleDeliveryReconciliationRequired();
        }
        if (retryRule === 'CONFIRM') {
          if (!input.notDeliveredConfirmed) {
            throw new AppError(
              'SALE_DELIVERY_CONFIRMATION_REQUIRED',
              409,
              'Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit edin.',
            );
          }
        } else if (input.notDeliveredConfirmed) {
          // A clean retry must not record an unsolicited confirmation.
          throw notDeliveredConfirmationNotAllowed();
        }

        // §4.2 step 7-9: the same creation path as the approval delivery, with
        // the attempt's origin and facts recorded on the sale's activity.
        const origin = attempts.length === 0 ? 'LATE' : 'REPLACEMENT';
        const delivery = await this.createSaleLinkedDelivery(tx, {
          actor,
          sale,
          delivery: input.delivery,
          requestTime,
          clientActionId: input.clientActionId,
          lockedAssignees,
          predecessorId: input.previousDeliveryId ?? null,
          openedReason: 'SALE_DELIVERY_ATTEMPT',
          deliveryActivity: {
            origin,
            predecessorId: input.previousDeliveryId ?? null,
            reason: input.reason,
            evidenceClass: assessed.evidenceClass,
            notDeliveredConfirmed: input.notDeliveredConfirmed,
          },
          rejectExistingDelivery: false,
          mapIntegrityError: mapSaleDeliveryAttemptIntegrityError,
        });
        // §4.2 step 8: the sale version moves in the same transaction, so a
        // second request built from the old view gets VERSION_CONFLICT.
        const bumped = await tx.bumpVersion(actor.organizationId, saleId, sale.version);
        if (!bumped) {
          throw new AppError('VERSION_CONFLICT', 409, 'Satış başka bir işlem tarafından güncellendi.');
        }
        return {
          response: {
            saleId,
            saleVersion: bumped.version,
            deliveryId: delivery.deliveryJobCardId,
            deliveryVersion: delivery.deliveryVersion,
            attemptNumber: attempts.length + 1,
          },
          realtimeEvents: delivery.realtimeEvents,
        };
      },
    ).catch(mapSaleDeliveryAttemptIntegrityError);
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    // §4.2 step 11: publish after commit, like every other command.
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  async assertSaleCapability(actor: JobCardActor, jobCardId: string, enabled: boolean) {
    const job = await this.repository.findJobCard(actor.organizationId, uuidString(jobCardId, 'jobCardId'));
    if (!job || (job.type === 'SALE' && (!enabled || (actor.role === 'STAFF' && job.assignedTo !== actor.id)))) {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
  }

  async getSaleCreateContext(actor: JobCardActor, visitId: string) {
    if (!this.repository.saleReads) throw new Error('Sale readers unavailable');
    const context = await this.repository.saleReads.context(actor, uuidString(visitId, 'visitId'));
    if (!context) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    return context;
  }

  async listRelatedSales(actor: JobCardActor, visitId: string, page: PageQuery) {
    if (!Number.isSafeInteger(page.limit) || page.limit < 1 || page.limit > 100
      || !Number.isSafeInteger(page.offset) || page.offset < 0) throw new AppError('VALIDATION_ERROR', 400, 'Sayfalama geçersizdir.');
    if (!this.repository.saleReads) throw new Error('Sale readers unavailable');
    const result = await this.repository.saleReads.related(actor, uuidString(visitId, 'visitId'), page);
    if (!result) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    return result;
  }

  async fieldVerification(actor: JobCardActor, id: string) {
    if (!isManagementRole(actor.role)) throw new AppError('FORBIDDEN', 403, 'Bu kayıt için yönetici yetkisi gerekiyor.');
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw validation('id');
    return { review: await this.repository.executeTransaction(async tx => await tx.readFieldVerification?.(actor, id) ?? null) };
  }

  assignmentWindowApplies(card: JobCardDetail): boolean {
    return this.assignmentWindowEnabled() && card.scheduledAt != null
      && card.assignmentOffer != null && isAssignmentOfferJobType(card.type);
  }

  async detail(actor: JobCardActor, jobCardId: string, options?: { includeSubmitLocationCapability?: boolean }) {
    return this.detailAt(actor, jobCardId, this.now(), options);
  }

  private async detailAt(actor: JobCardActor, jobCardId: string, evaluatedAt: Date, options?: { includeSubmitLocationCapability?: boolean; submitLocationComparison?: JobActionLocationComparison | null }) {
    const read = async (reader: JobCardRepository | MeetingSnapshotReader) => {
      const job = await reader.findJobCardDetail(actor.organizationId, jobCardId);
      if (!job || (actor.role === 'STAFF' && job.assignedTo !== actor.id)) {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      // A non-pending one-off has no submission or cycle. Its replay still
      // needs current authority, in the very snapshot that supplies the card.
      if (this.repository.withMeetingSnapshot && job.engagementKind === 'FOLLOW_UP') {
        assertCurrentVisitActor(actor, await reader.getAssignee(actor.organizationId, actor.id));
      }
      return this.presentDetail(reader, actor, job, evaluatedAt, undefined, options);
    };
    return this.repository.withMeetingSnapshot
      ? this.repository.withMeetingSnapshot(read)
      : read(this.repository);
  }

  async getMeetingDetails(
    actor: JobCardActor,
    jobCardId: string,
    options?: { includeMetContactCapability?: boolean; includeOneOffPlan?: boolean; meetingContractVersion?: unknown },
  ): Promise<MeetingDetailsReaderResponse | MeetingDetailsV2Response> {
    if (options?.meetingContractVersion === '2' && this.repository.withMeetingSnapshot) {
      return this.repository.withMeetingSnapshot(async reader => {
        const job = await this.findReadableMeetingJob(actor, jobCardId, reader);
        assertCurrentVisitActor(actor, await reader.getAssignee(actor.organizationId, actor.id));
        return this.meetingDetailsV2(actor, job, reader, options.includeOneOffPlan);
      });
    }
    const job = await this.findReadableMeetingJob(actor, jobCardId);
    // ENG-2a §4.1: the version is checked only after access is proven.
    if (parseMeetingContractVersion(options?.meetingContractVersion) === 2) {
      return this.meetingDetailsV2(actor, job);
    }
    const details = await this.repository.findMeetingDetails(actor.organizationId, jobCardId);
    if (!details) invariantViolation();
    assertV1Representable(details.typedState, details, job.engagementKind ?? null);
    return projectMeetingDetailsResponse(
      meetingDetailsResponse(jobCardId, job.version, details),
      options?.includeMetContactCapability === true,
    );
  }

  private async meetingDetailsV2(actor: JobCardActor, job: JobCard, snapshot?: MeetingSnapshotReader,
    includeOneOffPlan = false) {
    const reader = snapshot ?? this.repository;
    const jobCardId = job.id;
    const model = await reader.findMeetingReadModel(actor.organizationId, jobCardId);
    if (!model) invariantViolation();
    if (actor.role === 'STAFF' && model.assignedTo !== actor.id) {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
    const response = buildMeetingDetailsV2(jobCardId, model);
    if (snapshot) {
      const cycle = await snapshot.activeVisitCycle(job);
      if (cycle) response.visitCycle = cycle;
      // Use the last submit on this card and its immutable APPROVE, never
      // today's child schedule or a prior revision. No sale or preference fields.
      if (snapshot.resolvedSubmission && model.typed.detailFormat === 1 && job.status === 'COMPLETED'
        && model.lastSubmitSubmissionResolved && model.lastSubmitSubmissionId) {
        const raw = await snapshot.resolvedSubmission(actor.organizationId, job.id, model.lastSubmitSubmissionId);
        if (raw?.submission.source === 'TYPED' && raw.resolution?.resolution_kind === 'APPROVE') {
          // Earlier V2 readers reject unknown decision enums. Keep the declaration and history intact.
          const plan = projectApprovedPlan(raw);
          if (includeOneOffPlan || plan.decision !== 'NON_ROUTINE_FOLLOW_UP') response.approvedPlan = plan;
        }
      }
    }
    if (model.typed.detailFormat !== 1) return response;
    // A writer pause blocks new drafts. Existing submissions still require
    // the authorized, same-snapshot review to be resolved by management.
    if (snapshot?.managerReview && reader.meetingSource && job.status === 'WAITING_APPROVAL'
      && isManagementRole(actor.role) && model.openSubmissionId) {
      response.managerReview = await snapshot.managerReview(job, model.openSubmissionId);
    }
    if (!this.repository.draftWritesEnabled) return response;
    response.supportsOptionalUnpairedNote = true;
    if (job.version !== model.jobCardVersion) throw new AppError('VERSION_CONFLICT', 409, 'Kartı yenileyin.');
    if (reader.meetingSource) {
      const { readiness } = await evaluateSubmission(reader, actor, job, this.now());
      if (!snapshot) {
        const current = await this.findReadableMeetingJob(actor, jobCardId);
        if (current.version !== job.version) throw new AppError('VERSION_CONFLICT', 409, 'Kartı yenileyin.');
      }
      return { ...response, draftReadiness: readiness.draftReadiness,
        effectConfirmation: readiness.draftReadiness?.confirmed ? response.effectConfirmation : null };
    }
    const draftReadiness = evaluateDraft(job, {
      meetingAt: model.meetingAt, meetingSummary: model.meetingSummary, outcome: null,
      metContactId: model.metContactId, nextFollowUpAt: model.nextFollowUpAt,
    }, model.typed, await reader.getOrganizationTimezone(actor.organizationId), this.now(),
    model.confirmedEffectSignature ? { version: model.confirmedEffectVersion!,
      policyVersion: model.confirmedEffectPolicyVersion!, signature: model.confirmedEffectSignature } : null);
    return { ...response, draftReadiness,
      effectConfirmation: draftReadiness.confirmed ? response.effectConfirmation : null };
  }

  /** ENG-2a §4.2: submission history, newest submitted version first. */
  async listMeetingSubmissions(
    actor: JobCardActor,
    jobCardId: string,
    query: { limit?: unknown; beforeVersion?: unknown },
  ) {
    await this.findReadableMeetingJob(actor, jobCardId);
    const { limit, beforeVersion } = parseMeetingHistoryPage(query);
    const page = await this.repository.listMeetingSubmissions(
      actor.organizationId, jobCardId, beforeVersion, limit + 1,
    );
    const items = page.rows.slice(0, limit).map(projectSubmissionListItem);
    return {
      items,
      nextBeforeVersion: page.rows.length > limit ? items[items.length - 1]!.submittedVersion : null,
      writerCoverage: page.hasAny ? 'PARTIAL' as const : 'NONE' as const,
    };
  }

  /** ENG-2a §4.2: one frozen submission with its resolution, if any. */
  async getMeetingSubmission(
    actor: JobCardActor,
    jobCardId: string,
    submissionId: string,
    options?: { includeSaleCapability?: boolean },
  ) {
    await this.findReadableMeetingJob(actor, jobCardId);
    if (!isMeetingSubmissionId(submissionId)) throw meetingSubmissionNotFound();
    const raw = await this.repository.findMeetingSubmission(actor.organizationId, jobCardId, submissionId);
    if (!raw) throw meetingSubmissionNotFound();
    const readable = new Map<string, boolean>();
    for (const id of [
      raw.submission.sale_job_card_id,
      raw.resolution?.sale_job_card_id,
      raw.resolution?.sale_delivery_job_card_id,
    ]) {
      if (options?.includeSaleCapability !== true || typeof id !== 'string' || readable.has(id)) continue;
      const card = await this.repository.findJobCard(actor.organizationId, id);
      readable.set(id, !!card && (actor.role !== 'STAFF' || card.assignedTo === actor.id));
    }
    const canRead = (id: string) => readable.get(id) === true;
    return projectSubmissionDetail(raw, { canReadSale: canRead, canReadDelivery: canRead,
      canReadPreference: actor.role !== 'STAFF' || raw.submission.assigned_to_at_submit === actor.id });
  }

  private async findReadableMeetingJob(actor: JobCardActor, jobCardId: string,
    reader: Pick<JobCardRepository, 'findJobCard'> = this.repository) {
    const job = await reader.findJobCard(actor.organizationId, jobCardId);
    if (!job || (actor.role === 'STAFF' && job.assignedTo !== actor.id)) {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
    assertSalesMeetingJob(job);
    assertCanViewMeetingResult(actor, job);
    return job;
  }

  async patchMeetingDetails(
    actor: JobCardActor,
    jobCardId: string,
    input: PatchMeetingDetailsInput,
    options?: { includeMetContactCapability?: boolean },
  ) {
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    if (!input.draft && !MEETING_DETAIL_FIELDS.some((field) => Object.hasOwn(input, field))) {
      throw validation('body');
    }
    const claim = {
      organizationId: actor.organizationId,
      userId: actor.id,
      clientActionId,
      operationKey: `MEETING_DETAILS_UPDATE:${jobCardId}`,
      requestHash: meetingDetailsUpdateRequestHash(jobCardId, input),
    };
    if (input.draft && !this.repository.draftWritesEnabled) {
      // A pause can follow a committed PATCH whose response was lost. Look
      // up only the original receipt without claiming a new action.
      const receipt = await this.repository.findCompletedCriticalAction<MeetingDetails>(claim);
      if (receipt === null) throw validation('draft');
      await this.findReadableMeetingJob(actor, jobCardId);
      return projectMeetingDetailsResponse(receipt, options?.includeMetContactCapability === true);
    }
    const requestTime = this.now();
    const result = await this.repository.executeCriticalAction(
      claim,
      async (transaction) => {
        const refs = await transaction.lockMeetingReferences({
          organizationId: actor.organizationId, jobCardId, expectedVersion: input.expectedVersion,
          staffId: actor.role === 'STAFF' ? actor.id : undefined, metContactId: input.metContactId,
        });
        const job = await transaction.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job || (actor.role === 'STAFF' && job.assignedTo !== actor.id)) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        assertSalesMeetingJob(job);
        if (job.version !== input.expectedVersion) {
          throw new AppError(
            'VERSION_CONFLICT',
            409,
            'JobCard başka bir işlem tarafından güncellendi.',
          );
        }
        assertCanEditMeetingResult(actor, job);
        const meetingSource = await transaction.meetingSource?.(job);
        if (meetingSource === 'HISTORICAL_MEMBER') {
          throw new AppError('VERSION_CONFLICT', 409, 'Geçmiş döngü üyesi değiştirilemez.');
        }
        const current = await transaction.getSubmissionMeetingDetails(
          actor.organizationId,
          jobCardId,
        );
        if (!current) invariantViolation();
        if (!refs || refs.customerId !== job.customerId || refs.plannedContactId !== job.contactId
          || refs.previousMetContactId !== (current.metContactId ?? null)) {
          throw new AppError('VERSION_CONFLICT', 409, 'Görüşme bilgileri değişti. Kartı yenileyin.');
        }
        if (current.draft && !input.draft) {
          assertV1Representable({
            ...current.draft, detailFormat: 1,
            declarationEngagementKind: current.declarationEngagementKind ?? null,
          }, current, job.engagementKind);
          if (!input.meetingSummary || MEETING_DETAIL_FIELDS.some(field =>
            field !== 'meetingSummary' && Object.hasOwn(input, field))) throw validation('draft');
        }
        const outcome = input.outcome === undefined ? current.outcome : input.outcome;
        const metContactId = input.metContactId === undefined
          ? current.metContactId ?? null
          : input.metContactId;
        const candidate: MeetingDetailsCandidate = {
          meetingAt: input.meetingAt === undefined ? current.meetingAt : input.meetingAt,
          outcome,
          unsuccessfulReason: input.unsuccessfulReason === undefined
            ? input.outcome !== undefined && input.outcome !== 'FOLLOW_UP_REQUIRED'
              ? null
              : current.unsuccessfulReason ?? null
            : input.unsuccessfulReason,
          meetingSummary: input.meetingSummary === undefined
            ? current.meetingSummary
            : input.meetingSummary,
          nextFollowUpAt: input.nextFollowUpAt === undefined
            ? current.nextFollowUpAt
            : input.nextFollowUpAt,
          metContactId,
        };
        const typed = input.draft ? prepareDraft({ ...job, meetingSource,
          oneOff: meetingSource === 'NON_ROUTINE' && await transaction.meetingSource?.oneOff?.(),
          routineReview: await transaction.meetingSource?.routineReview?.() }, current, candidate, input,
          current.timezone ?? await transaction.getOrganizationTimezone(actor.organizationId), requestTime) : null;
        if (typed) {
          candidate.outcome = typed.outcome;
          candidate.unsuccessfulReason = typed.unsuccessfulReason;
        }
        // Görüşülen kişi must belong to this job's customer, live in the same
        // organization and be active; the row lock keeps the check race-free.
        // A resubmitted unchanged reference is never re-validated: a contact
        // deactivated after the visit stays a valid historical reference, so
        // editing other meeting fields must not be blocked by it.
        const metContactChanged = metContactId !== (current.metContactId ?? null);
        let metContact: MeetingDetailsContact | null = null;
        if (metContactId !== null) {
          const contact = refs.metContact;
          if (!contact) {
            throw new AppError('CONTACT_NOT_FOUND', 404, 'İlgili kişi bulunamadı.');
          }
          if (metContactChanged) {
            if (job.customerId === null || contact.customerId !== job.customerId) {
              throw new AppError(
                'CONTACT_NOT_IN_CUSTOMER',
                409,
                'İlgili kişi seçilen müşteriye bağlı değil.',
              );
            }
            if (!contact.isActive) {
              throw new AppError(
                'CONTACT_INACTIVE',
                409,
                'Pasif ilgili kişi iş kartında kullanılamaz.',
              );
            }
          }
          metContact = { id: contact.id, name: contact.name, title: contact.title };
        }
        if ((job.retrospectiveRecordedAt ?? null) !== null
          && input.meetingAt !== undefined) {
          if (input.meetingAt === null) {
            throw validation('meetingAt');
          }
          const instants = await transaction.getJobLifecycleInstants(actor.organizationId, jobCardId);
          if (!isRetrospectiveMeetingTimeValid(input.meetingAt, {
            acceptedAt: instants.acceptedAt,
            requestTime,
          })) {
            throw validation('meetingAt');
          }
        }
        // Validate the merged post-patch state so a partial update cannot
        // persist FOLLOW_UP_REQUIRED without its structured unsuccessful reason.
        validateMeetingDetailsCandidate(candidate, { requireUnsuccessfulReason: true });
        const changedFields: string[] = MEETING_DETAIL_FIELDS.filter((field) => (
          typed !== null ||
          Object.hasOwn(input, field)
          || (field === 'unsuccessfulReason' && Object.hasOwn(input, 'outcome'))
        ) && candidate[field] !== current[field]);
        if (typed) changedFields.push(...typed.fields);
        if (changedFields.length === 0) {
          throw new AppError(
            'MEETING_DETAILS_UNCHANGED',
            400,
            'Görüşme sonucunda kaydedilecek bir değişiklik yok.',
          );
        }
        await transaction.updateMeetingDetails({
          organizationId: actor.organizationId,
          jobCardId,
          ...candidate,
          ...(typed ? { declaration: {
            draft: typed.draft, confirmation: typed.confirmation, actorId: actor.id,
            customerId: job.customerId!, contactId: job.contactId, engagementKind: job.engagementKind!,
          } } : {}),
        });
        const updated = await transaction.bumpVersion(
          actor.organizationId,
          jobCardId,
          input.expectedVersion,
        );
        if (!updated) {
          throw new AppError(
            'VERSION_CONFLICT',
            409,
            'JobCard başka bir işlem tarafından güncellendi.',
          );
        }
        const activity = await transaction.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'MEETING_DETAILS_UPDATED',
          ...(current.meetingAt && current.meetingAt!==candidate.meetingAt
            ? {correctedTime:{prior:current.meetingAt,actual:candidate.meetingAt}} : {}),
          clientActionId,
          metadata: { changedFields },
        });
        const realtimeEvents = await this.appendRealtimeForActivity(transaction, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'MEETING_DETAILS_UPDATED',
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: job.assignedTo,
        });
        const evaluated = typed && transaction.meetingSource
          ? await evaluateSubmission(transaction, actor, { ...job, version: updated.version }, this.now())
          : null;
        return {
          response: {
            ...meetingDetailsResponse(jobCardId, updated.version, { ...candidate, metContact }),
            ...(typed ? { draft: typed.draft, draftReadiness: evaluated?.readiness.draftReadiness ?? typed.readiness } : {}),
          },
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') {
      this.publishRealtime(result.realtimeEvents);
    } else {
      // A completed receipt does not confer access to the meeting. Reuse
      // today's read policy without rechecking the original write conditions.
      await this.findReadableMeetingJob(actor, jobCardId);
    }
    // The receipt always stores the canonical shape; the reader gate maps it
    // to the caller's bundle (legacy readers never see the met fields, and an
    // opted-in replay of a pre-056 receipt reports them as not recorded).
    return projectMeetingDetailsResponse(
      result.response,
      options?.includeMetContactCapability === true,
    );
  }

  async patch(actor: JobCardActor, jobCardId: string, input: PatchInput) {
    try {
      const committed = await this.repository.executeTransaction(this.preparePatch(actor, jobCardId, input), 'card-patch');
      this.publishRealtime(committed.realtimeEvents);
      return committed.response;
    } catch (caught) {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    }
  }

  async bringForward(actor: JobCardActor, id: string, body: unknown) {
    const jobCardId = uuidString(id, 'jobCardId').toLowerCase();
    const move = parseBringForward(body);
    // Check current access even on a lost-response retry. Only the original
    // receipt is returned, never a newly projected card or a second mutation.
    assertVisibleFollowUp(actor, await this.repository.findJobCard(actor.organizationId, jobCardId));
    const work = this.preparePatch(actor, jobCardId,
      { scheduledAt: move.scheduledAt, expectedVersion: move.expectedVersion }, move);
    try {
      const result = await this.repository.executeCriticalAction({
        organizationId: actor.organizationId, userId: actor.id, clientActionId: move.clientActionId,
        operationKey: BRING_FORWARD_OPERATION,
        requestHash: createHash('sha256').update(JSON.stringify([jobCardId, move])).digest('hex'),
      }, async tx => {
        // The claim returns completed receipts before entering this callback.
        if (this.engWritesPaused) {
          throw new AppError('VERSION_CONFLICT', 409, 'Takip planı değişiklikleri geçici olarak durduruldu.');
        }
        const { original, updated, realtimeEvents } = await work(tx);
        return { realtimeEvents, response: {
          jobCardId, jobCardVersion: updated.version, visitCycle: move.expectedVisitCycle,
          previousScheduledAt: original.scheduledAt, previousScheduledEndsAt: original.scheduledEndsAt,
          scheduledAt: updated.scheduledAt, scheduledEndsAt: updated.scheduledEndsAt,
        } };
      });
      if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
      if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
      if (result.kind === 'replay') {
        // Completed actions bypass the write locks. Recheck both sides of
        // visibility in one current snapshot before releasing the receipt.
        if (!this.repository.withMeetingSnapshot) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
        await this.repository.withMeetingSnapshot(async reader => {
          assertCurrentVisitActor(actor, await reader.getAssignee(actor.organizationId, actor.id));
          assertVisibleFollowUp(actor, await reader.findJobCard(actor.organizationId, jobCardId));
        });
      }
      return result.response;
    } catch (caught) {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    }
  }

  private preparePatch(actor: JobCardActor, jobCardId: string, input: PatchInput, move?: BringForward) {
    assertKnownFields(input, JOB_CARD_PATCH_FIELDS);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new AppError('VALIDATION_ERROR', 400, 'expectedVersion pozitif bir tam sayı olmalıdır.');
    }
    const fields = Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'expectedVersion')) as Omit<PatchInput, 'expectedVersion'> & {
      status?: JobCardStatus;
      clearAcceptance?: boolean;
    };
    delete fields.overrideReason;
    // JOB-010 release 2b: the past-start acknowledgement is request intent for
    // a direct offer producer, never a JobCard column.
    const pastStartAcknowledgement = parsePastStartAcknowledgement(
      fields.pastStartAcknowledgement,
    );
    delete fields.pastStartAcknowledgement;
    // OVR-5b §4: both new keys are patch request intent, never JobCard
    // columns. Their type/length is validated whenever they are sent.
    const deadlineExtensionReason = patchDeadlineExtensionReason(input);
    const changeRequestResolution = patchChangeRequestResolution(input);
    delete fields.deadlineExtensionReason;
    delete fields.changeRequestResolution;
    delete fields.meetingNotHeld;
    if (input.meetingNotHeld !== undefined && input.meetingNotHeld !== true) throw validation('meetingNotHeld');
    if (Object.keys(fields).length === 0) {
      if (changeRequestResolution !== null) {
        throw changeRequestResolutionError(
          changeRequestResolution.resolution === 'RESCHEDULED'
            ? 'Değişiklik talebi yalnızca zaman planı değişen bir güncellemeyle sonuçlandırılabilir.'
            : 'Değişiklik talebi yalnızca iş bilgilerinde gerçek bir değişiklik yapan güncellemeyle sonuçlandırılabilir.',
        );
      }
      throw new AppError('VALIDATION_ERROR', 400, 'JobCard güncelleme bilgileri geçersiz.');
    }
    if ((fields.title !== undefined && !fields.title.trim()) ||
      (fields.priority !== undefined && !JOB_CARD_PRIORITIES.includes(fields.priority))) {
      throw new AppError('VALIDATION_ERROR', 400, 'JobCard güncelleme bilgileri geçersiz.');
    }
    if (fields.title !== undefined) fields.title = fields.title.trim();
    if (fields.description !== undefined) fields.description = fields.description?.trim() || null;
    if (fields.scheduledAt !== undefined && fields.scheduledAt !== null) {
      fields.scheduledAt = isoInstant(fields.scheduledAt, 'scheduledAt');
    }
    if (fields.scheduledEndsAt !== undefined && fields.scheduledEndsAt !== null) {
      fields.scheduledEndsAt = isoInstant(fields.scheduledEndsAt, 'scheduledEndsAt');
    }
    if (fields.engagementKind !== undefined
      && !JOB_CARD_ENGAGEMENT_KINDS.includes(fields.engagementKind)) {
      throw new AppError('VALIDATION_ERROR', 400, 'JobCard güncelleme bilgileri geçersiz.');
    }

    return async (transaction: JobCardTransaction) => {
      const snapshot = await transaction.getJob(actor.organizationId, jobCardId);
      if (move) assertVisibleFollowUp(actor, snapshot);
      if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      if (snapshot.version !== input.expectedVersion) {
        throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      }
      if (snapshot.sourceJobCardId != null && fields.customerId !== undefined) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Takip işinin kaynak müşterisi değiştirilemez.',
        );
      }
      if (fields.engagementKind !== undefined && snapshot.type !== 'SALES_MEETING') {
        throw new AppError('VALIDATION_ERROR', 400, 'JobCard güncelleme bilgileri geçersiz.');
      }
      assertCanEdit(actor, snapshot);
      if (snapshot.type === 'SALE' && ['customerId', 'contactId', 'scheduledAt', 'scheduledEndsAt',
        'dueDate', 'engagementKind', 'followUpInstructions'].some((field) => Object.hasOwn(fields, field))) {
        throw new AppError('VALIDATION_ERROR', 400, 'Satışın kaynak müşterisi ve zaman planı genel güncellemeyle değiştirilemez.');
      }
      const snapshotIsCalendarIntervalJob = snapshot.type === 'SALES_MEETING'
        || snapshot.type === 'PRODUCT_DELIVERY';
      const snapshotScheduleChanged = fields.scheduledAt !== undefined
        && fields.scheduledAt !== snapshot.scheduledAt
        || fields.scheduledEndsAt !== undefined
        && fields.scheduledEndsAt !== (snapshot.scheduledEndsAt ?? null);
      const snapshotAssigneeChanged = fields.assignedTo !== undefined
        && fields.assignedTo !== snapshot.assignedTo;
      // R1 compatibility prediction (lock planning only): a start-only patch
      // on an interval job without a persisted end will derive a canonical end
      // after the row lock, producing an effective schedule mutation even when
      // the raw request start equals the persisted start (same-start Save).
      // Predict that repair here so the assignee lock covers the effective
      // mutation. The authoritative end is still derived from the locked row.
      const snapshotNeedsIntervalRepair = snapshotIsCalendarIntervalJob
        && fields.scheduledAt !== undefined
        && fields.scheduledAt !== null
        && fields.scheduledEndsAt === undefined
        && (snapshot.scheduledEndsAt ?? null) === null;
      const snapshotEffectiveScheduleMutation = snapshotScheduleChanged
        || snapshotNeedsIntervalRepair;
      const snapshotNeedsAssigneeLock = snapshotAssigneeChanged
        || (snapshotIsCalendarIntervalJob && snapshotEffectiveScheduleMutation);
      const lockedAssignees = move || snapshotNeedsAssigneeLock
        ? await this.lockUsersInOrder(
          transaction,
          actor.organizationId,
          [snapshot.assignedTo, fields.assignedTo, move && actor.id],
        )
        : new Map<string, JobCardAssignee>();
      // Either participant can also be edited via the general PATCH endpoint.
      // Acquire the target references before the card, preserving error precedence
      // by validating them only after locked access/version and pair checks.
      const patchReferences = (card: JobCard) => ({
        customerId: fields.customerId !== undefined ? fields.customerId : card.customerId,
        contactId: fields.contactId !== undefined ? fields.contactId
          : fields.customerId !== undefined && fields.customerId !== card.customerId ? null : card.contactId,
      });
      const planned = patchReferences(snapshot);
      const early = snapshot.type === 'SALES_MEETING' || snapshot.type === 'SALE'
        ? await this.lockJobReferences(transaction, actor.organizationId, planned.customerId, planned.contactId)
        : undefined;
      const job = await transaction.getJobForUpdate(actor.organizationId, jobCardId);
      if (move) assertVisibleFollowUp(actor, job);
      if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      if (job.version !== input.expectedVersion) {
        throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      }
      assertCanEdit(actor, job);
      // OVR-5 §4.0: the patch samples its business instant only now, after the
      // users (ARC-003) and the JobCard row are locked. A patch that waited
      // behind another transaction is judged at the moment it actually
      // applies, so a deadline that has already passed by then is never
      // treated as future.
      const requestTime = this.now();
      if (move) {
        const currentActor = lockedAssignees.get(actor.id);
        const staff = lockedAssignees.get(job.assignedTo);
        if (!currentActor?.isActive || currentActor.role !== actor.role || !staff?.isActive || staff.role !== 'STAFF') {
          throw new AppError('FORBIDDEN', 403, 'Takip planı için yetkiniz yok.');
        }
      }
      const moving = move
        ? await checkBringForward(transaction, job, move, requestTime, this.assignmentWindowEnabled())
        : null;

      if (job.type === 'PRODUCT_DELIVERY'
        && fields.contactId !== undefined
        && fields.contactId !== null) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Ürün teslimine yeni ilgili kişi eklenemez.',
        );
      }

      // Weekly Report authority (V1 Slice 2 remediation): the report's
      // identity and deadline belong to the manager request (or the
      // canonical server default); the assigned STAFF authors only the
      // report draft through the dedicated weekly endpoints. The
      // customerless / unscheduled contract is enforced for every actor so
      // a weekly report can never be attached to a customer or a calendar
      // interval.
      if (job.type === 'WEEKLY_REPORT') {
        if (fields.assignedTo !== undefined && fields.assignedTo !== job.assignedTo) {
          throw new AppError(
            'WEEKLY_REPORT_ASSIGNMENT_IMMUTABLE',
            409,
            'Haftalık raporun sahibi ve sorumlu personeli değiştirilemez.',
          );
        }
        const customerScoped = fields.customerId !== undefined && fields.customerId !== job.customerId
          || fields.contactId !== undefined && fields.contactId !== job.contactId
          || fields.scheduledAt !== undefined && fields.scheduledAt !== (job.scheduledAt ?? null)
          || fields.scheduledEndsAt !== undefined
            && fields.scheduledEndsAt !== (job.scheduledEndsAt ?? null);
        if (customerScoped) {
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            'Haftalık rapor müşteriye veya zaman planına bağlanamaz.',
          );
        }
        if (actor.role === 'STAFF') {
          const staffOwned = fields.title !== undefined && fields.title !== job.title
            || fields.description !== undefined && fields.description !== job.description
            || fields.assignedTo !== undefined && fields.assignedTo !== job.assignedTo
            || fields.dueDate !== undefined && fields.dueDate !== (job.dueDate ?? null);
          if (staffOwned) {
            throw new AppError(
              'FORBIDDEN',
              403,
              'Haftalık raporun talep alanları personel tarafından düzenlenemez.',
            );
          }
        }
        // Deadline immutability (field-test product authority, extended to
        // every actor): the submission deadline is server-canonical at
        // creation AND stays tied to the immutable report afterwards — a
        // MANAGER/ADMIN can no longer reschedule it through the generic patch
        // either. Same-value patches fall through to the ordinary
        // change-scoped machinery (a no-op); a CHANGED dueDate is rejected for
        // every role (STAFF already hit the stricter ownership check above).
        if (fields.dueDate !== undefined
          && fields.dueDate !== (job.dueDate ?? null)) {
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            'Haftalık raporun teslim son tarihi değiştirilemez.',
            { fieldErrors: { dueDate: 'Haftalık raporun teslim son tarihi değiştirilemez.' } },
          );
        }
      }

      const isCalendarIntervalJob = job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY';
      // Preliminary request-level signal for lock-map validation below; the
      // authoritative scheduleChanged is recomputed after schedule
      // normalization/fallback injection (Phase B).
      let scheduleChanged = fields.scheduledAt !== undefined
        && fields.scheduledAt !== job.scheduledAt
        || fields.scheduledEndsAt !== undefined
        && fields.scheduledEndsAt !== (job.scheduledEndsAt ?? null);
      // FOUNDATION-1: a dueDate change is an authoritative schedule revision
      // even though it is not a calendar interval change; it must not alter
      // the existing calendar/acceptance-reset semantics of `scheduleChanged`.
      const dueDateChanged = fields.dueDate !== undefined
        && fields.dueDate !== (job.dueDate ?? null);
      let scheduleRevisionChanged = scheduleChanged || dueDateChanged;
      const assigneeChanged = fields.assignedTo !== undefined
        && fields.assignedTo !== job.assignedTo;
      // SALE-002 §4.2/§4.3 (R17): one owner per live pair. A reassignment
      // that would make a live pair diverge is rejected — the supported way to
      // give the physical work to another person is the delivery assignee at
      // approval. Symmetric on both cards: a visit reassignment that would
      // strand its live sale is the same divergence. The partner read is
      // unlocked on purpose; the pair command re-proves the invariant under
      // both JobCard locks, and a benign race only decouples the pair (a valid
      // legacy state), never corrupts it.
      if (assigneeChanged && (job.type === 'SALE' || job.type === 'SALES_MEETING')) {
        const pair = await transaction.getLifecyclePair(actor.organizationId, jobCardId);
        if (job.type === 'SALE' && pair?.visit != null
          && isLivePairSource(pair.visit.status)
          && pair.visit.assignedTo !== fields.assignedTo) {
          throw salePairAssigneeConflict({
            visitAssignee: pair.visit.assignedTo,
            requestedAssignee: fields.assignedTo!,
          });
        }
        if (job.type === 'SALES_MEETING' && pair?.sale != null
          && isLivePairSource(job.status)
          && pair.sale.assignedTo !== fields.assignedTo) {
          throw salePairAssigneeConflict({
            visitAssignee: job.assignedTo,
            requestedAssignee: fields.assignedTo!,
          });
        }
      }
      const needsCalendarAssigneeLock = isCalendarIntervalJob
        && (scheduleChanged || assigneeChanged);
      if (fields.assignedTo !== undefined && assigneeChanged) {
        const assignee = lockedAssignees.get(fields.assignedTo);
        if (!assignee) throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
        assertCanCreateForAssignee(actor, assignee);
      } else if (needsCalendarAssigneeLock) {
        if (!lockedAssignees.has(job.assignedTo)) {
          throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
        }
      }
      const { customerId: nextCustomerId, contactId: nextContactId } = patchReferences(job);
      if (early && (planned.customerId !== nextCustomerId || planned.contactId !== nextContactId)) {
        throw new AppError('VERSION_CONFLICT', 409, 'İş kartının müşteri veya kişi bilgileri değişti.');
      }
      await this.validateJobReferences(transaction, actor.organizationId, nextCustomerId, nextContactId, early);
      if (job.type === 'SALES_MEETING' && (nextCustomerId !== job.customerId || assigneeChanged
        || (fields.engagementKind !== undefined && fields.engagementKind !== job.engagementKind))) {
        const source = await transaction.meetingSource?.(job);
        if (source && source !== 'UNKNOWN_LEGACY') {
          if (nextCustomerId !== job.customerId) throw validation('customerId');
          if (fields.engagementKind !== undefined && fields.engagementKind !== job.engagementKind) {
            throw validation('engagementKind');
          }
        }
        const meeting = await transaction.getSubmissionMeetingDetails(actor.organizationId, jobCardId);
        if (meeting?.draft) {
          if (nextCustomerId !== job.customerId) throw validation('customerId');
          const next = { ...job, ...fields };
          const state = evaluateDraft({ ...next, meetingSource: source,
            oneOff: source === 'NON_ROUTINE' && await transaction.meetingSource?.oneOff?.(),
            routineReview: await transaction.meetingSource?.routineReview?.() }, meeting, meeting.draft, meeting.timezone!, this.now());
          if (meeting.confirmation || (!state.projection && meeting.outcome)) {
            await transaction.invalidateMeetingEffect(actor.organizationId, jobCardId);
          }
        }
        if (nextCustomerId !== job.customerId && meeting?.metContactId != null) {
          throw new AppError('CONTACT_NOT_IN_CUSTOMER', 409, 'İlgili kişi seçilen müşteriye bağlı değil.');
        }
      }
      if (fields.customerId !== undefined && fields.contactId === undefined && fields.customerId !== job.customerId) {
        fields.contactId = null;
      }

      if (fields.scheduledAt === null
        && (job.type === 'PRODUCT_DELIVERY' || job.type === 'SALES_MEETING')) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Planlanan zaman bu iş türü için zorunludur.',
        );
      }
      const nextScheduledAt = fields.scheduledAt === undefined
        ? job.scheduledAt
        : fields.scheduledAt;
      let nextScheduledEndsAt = fields.scheduledEndsAt === undefined
        ? job.scheduledEndsAt ?? null
        : fields.scheduledEndsAt;
      const scheduleFieldProvided = fields.scheduledAt !== undefined
        || fields.scheduledEndsAt !== undefined;
      if (job.type === 'GENERAL_TASK' && fields.scheduledEndsAt !== undefined
        && fields.scheduledEndsAt !== null) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'General Task için planlanan bitiş zamanı desteklenmiyor.',
        );
      }
      if (job.type === 'GENERAL_TASK' && scheduleFieldProvided) {
        nextScheduledEndsAt = null;
        fields.scheduledEndsAt = null;
      }
      // When only the start moves, preserve the existing interval length so a
      // scheduledAt-only reschedule keeps a valid calendar interval.
      if (isCalendarIntervalJob
        && fields.scheduledEndsAt === undefined
        && fields.scheduledAt !== undefined
        && job.scheduledAt !== null
        && job.scheduledEndsAt !== null
        && nextScheduledAt !== null) {
        const delta = Date.parse(nextScheduledAt) - Date.parse(job.scheduledAt);
        nextScheduledEndsAt = new Date(Date.parse(job.scheduledEndsAt) + delta).toISOString();
        fields.scheduledEndsAt = nextScheduledEndsAt;
      }
      // Compatibility repair for interval jobs without a valid persisted
      // duration (NULL/NULL or START_ONLY legacy/demo rows): a start-only
      // patch derives the canonical domain end instead of failing. Requires
      // an explicitly supplied start so unrelated patches (e.g. assignee-only)
      // never synthesize a schedule.
      if (isCalendarIntervalJob
        && fields.scheduledEndsAt === undefined
        && fields.scheduledAt !== undefined
        && nextScheduledAt !== null
        && nextScheduledEndsAt === null) {
        const canonicalEnd = canonicalScheduledEnd(job.type, nextScheduledAt);
        if (canonicalEnd !== null) {
          nextScheduledEndsAt = canonicalEnd;
          fields.scheduledEndsAt = nextScheduledEndsAt;
        }
      }
      // Phase B: authoritative change signals describe the effective persisted
      // mutation, not only the raw request. A START_ONLY same-start repair
      // (10:30/null → 10:30/11:00) must traverse the full scheduling chain
      // even though the supplied start did not differ.
      scheduleChanged = nextScheduledAt !== (job.scheduledAt ?? null)
        || nextScheduledEndsAt !== (job.scheduledEndsAt ?? null);
      scheduleRevisionChanged = scheduleChanged || dueDateChanged;
      const management = isManagementRole(actor.role);
      // RESCUE-003/B: a PATCH `CORRECTED` closure must be bound to the locked
      // request's reason code and actual persisted evidence. Only reason
      // `OTHER` has a supported correction in the recovery form: a real
      // description change, or a permitted SALES_MEETING customer or
      // engagement-kind change. Title, priority, schedule, assignee and
      // contact edits are never sufficient evidence; every other reason stays
      // open (neutral acknowledgement has its own command).
      const correctedEvidence =
        (fields.description !== undefined && fields.description !== (job.description ?? null))
        || (job.type === 'SALES_MEETING'
          && ((fields.customerId !== undefined && fields.customerId !== (job.customerId ?? null))
            || (fields.engagementKind !== undefined
              && fields.engagementKind !== (job.engagementKind ?? null))));
      // OVR-5b §4.11 / RESCUE-003/B: only management may resolve the Staff request.
      // RESCHEDULED requires a schedule revision; CORRECTED requires the OPEN
      // request's reason plus supporting persisted evidence and a management
      // attestation note. Nothing is written on failure.
      if (changeRequestResolution !== null) {
        if (!management) {
          throw changeRequestResolutionError(
            'Değişiklik talebini yalnızca yönetim sonuçlandırabilir.',
          );
        }
        if (changeRequestResolution.resolution === 'RESCHEDULED' && !scheduleRevisionChanged) {
          throw changeRequestResolutionError(
            'Değişiklik talebi yalnızca zaman planı değişen bir güncellemeyle sonuçlandırılabilir.',
          );
        }
        if (changeRequestResolution.resolution === 'CORRECTED') {
          const request = await transaction.getChangeRequestForUpdate(
            actor.organizationId, jobCardId, changeRequestResolution.changeRequestId,
          );
          if (!request) {
            throw new AppError('CHANGE_REQUEST_NOT_FOUND', 404, 'Öneri bulunamadı.');
          }
          if (request.state !== 'OPEN') {
            throw new AppError(
              'CHANGE_REQUEST_NOT_OPEN',
              409,
              'Bu öneri zaten sonuçlandırılmış.',
            );
          }
          if (request.reasonCode !== 'OTHER') {
            throw changeRequestResolutionError(
              'Bu talep nedeni için iş bilgileri düzeltmesiyle kapatma desteklenmiyor; talebi açık bırakın veya kayda alarak kapatın.',
            );
          }
          if (!correctedEvidence) {
            throw changeRequestResolutionError(
              'Düzeltme yalnızca açıklama veya uygun satış görüşmesi müşteri/tür değişikliğiyle kapatılabilir.',
            );
          }
        }
      }
      // JOB-010 §4 (Q9, P1-B): for a job in the window in NEW or ACCEPTED,
      // only management changes the customer time. Staff edits therefore
      // never move a deadline or open, withdraw or reopen an offer. This runs
      // before the interval-shape invariants so a Staff request for a
      // protected field is always the contract's 403, never a generic 400.
      if (this.assignmentWindowEnabled() && !moving
        && !management
        && ['NEW', 'ACCEPTED'].includes(job.status)
        && (await transaction.getLatestAssignmentOffer(actor.organizationId, jobCardId)) !== null
        && (scheduleChanged || dueDateChanged)) {
        throw new AppError(
          'CUSTOMER_TIME_MANAGEMENT_ONLY',
          403,
          'Müşteri zamanı yalnız yönetici tarafından değiştirilebilir.',
        );
      }
      if (isCalendarIntervalJob && scheduleFieldProvided
        && (nextScheduledAt === null || nextScheduledEndsAt === null)) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Planlanan zaman bu iş türü için zorunludur.',
        );
      }
      if (isCalendarIntervalJob && fields.scheduledEndsAt !== undefined
        && fields.scheduledEndsAt !== null
        && nextScheduledAt !== null
        && nextScheduledEndsAt !== null) {
        const existingDurationMs = persistedScheduledDurationMs(job.scheduledAt, job.scheduledEndsAt);
        const nextDurationMs = Date.parse(nextScheduledEndsAt) - Date.parse(nextScheduledAt);
        if (existingDurationMs !== null && nextDurationMs !== existingDurationMs) {
          throw new AppError(
            'VALIDATION_ERROR',
            400,
            'Mevcut planın süresi değiştirilemez.',
          );
        }
      }
      if (
        nextScheduledEndsAt !== null
        && (
          nextScheduledAt === null
          || Date.parse(nextScheduledEndsAt) <= Date.parse(nextScheduledAt)
        )
      ) {
        throw new AppError(
          'VALIDATION_ERROR',
          400,
          'Planlanan bitiş zamanı başlangıç zamanından sonra olmalıdır.',
        );
      }

      // WORKING-DAY contract reconciliation: a human reschedule onto the
      // organization-local Sunday is honoured verbatim — no rejection, no
      // silent advance to Monday — so no working-day guard runs here.
      if ((scheduleChanged || assigneeChanged)
        && job.status !== 'NEW' && job.status !== 'ACCEPTED') {
        throw new AppError('JOB_NOT_EDITABLE', 409, 'JobCard bu durumda düzenlenemez.');
      }
      if (management && job.status === 'ACCEPTED' && (scheduleChanged || assigneeChanged)) {
        if (job.type === 'SALES_MEETING' && this.outcomePrerequisitesReady) {
          const open = await transaction.getOpenChangeRequest(actor.organizationId, jobCardId);
          const details = await transaction.getSubmissionMeetingDetails(actor.organizationId, jobCardId);
          if (details?.meetingAt || details?.outcome) {
            throw new AppError('VERSION_CONFLICT', 409,
              'Bu kartta kayıtlı görüşme bilgisi bulunduğu için kabul sıfırlanamaz. Plan veya sorumlu değiştirilemez.',
              { reason: 'MEETING_EVIDENCE_EXISTS' });
          }
          const past = job.scheduledAt !== null && Date.parse(job.scheduledAt) <= requestTime.getTime();
          const missingResolution = open && (!scheduleChanged || changeRequestResolution?.resolution !== 'RESCHEDULED'
            || changeRequestResolution.changeRequestId !== open.id);
          if (((open || past) && !input.meetingNotHeld) || missingResolution) {
            throw new AppError('VERSION_CONFLICT', 409,
              'Önce görüşmenin gerçekleşip gerçekleşmediğini doğrulayın. Yapılmadıysa yeni zamanla birlikte açık talebi sonuçlandırın.',
              { reason: 'MEETING_RESET_CONFIRMATION_REQUIRED' });
          }
        }
        fields.status = 'NEW';
        fields.clearAcceptance = true;
      }
      const customerChanged = fields.customerId !== undefined
        && fields.customerId !== job.customerId;
      const engagementChanged = fields.engagementKind !== undefined && fields.engagementKind !== job.engagementKind;
      const frequencyAdvisory = (scheduleChanged || customerChanged || assigneeChanged || engagementChanged)
        ? await this.assessCustomerSchedule(transaction, actor, {
            customerId: nextCustomerId,
            proposedAt: nextScheduledAt !== null ? new Date(nextScheduledAt) : null,
            jobType: job.type,
            excludeJobId: job.id,
            assignedTo: fields.assignedTo ?? job.assignedTo,
            engagementKind: fields.engagementKind ?? job.engagementKind,
            scheduledEndsAt: nextScheduledEndsAt,
          })
        : null;
      if (isCalendarIntervalJob && (scheduleChanged || assigneeChanged)) {
        await transaction.assertCalendarAvailability({
          organizationId: actor.organizationId,
          jobCardId,
          assignedUserId: fields.assignedTo ?? job.assignedTo,
          startsAt: nextScheduledAt,
          endsAt: nextScheduledEndsAt,
          includeCalendarEvents: this.calendar.enabled,
        });
      }

      // RESCUE-005/C2 §4: the recovery snapshot is read after every
      // validation and BEFORE the first mutation, at the command's own clock.
      // Only a management reassign/reschedule of an offer-type job can open a
      // new offer, so a rejected or routine patch never pays for the read.
      // The request is still OPEN here; it is closed later in this same
      // transaction with `resolved_at = requestTime`, which is exactly the
      // `observedAt` the evidence records.
      const recoverySnapshot = this.assignmentWindowEnabled() && management
        && isAssignmentOfferJobType(job.type) && (assigneeChanged || scheduleChanged)
        ? await transaction.getRecoverySnapshot({
          organizationId: actor.organizationId,
          jobCardId,
          requestTime,
        })
        : null;

      // OVR-2: read eligibility BEFORE the row update below: the update
      // itself may void the acceptance (management edit returns NEW), while
      // assignment history and schedule revisions still resolve pre-move
      // afterwards. The pre-image commitment belongs to the breach.
      const preMutationInstants: JobLifecycleInstants | null =
        (assigneeChanged || scheduleRevisionChanged) && job.status === 'ACCEPTED'
          ? await transaction.getJobLifecycleInstants(actor.organizationId, jobCardId)
          : null;
      // A dueDate-only revision is legal in IN_PROGRESS and
      // REVISION_REQUESTED. Resolve that pending submission episode before
      // the row/revision mutation so a breach of the old deadline is
      // preserved under the old governing revision.
      const pendingSubmissionEpisodeNo: number | null = dueDateChanged
        && (job.status === 'IN_PROGRESS' || job.status === 'REVISION_REQUESTED')
        ? await transaction.getNextSubmittedSeqNo(actor.organizationId, jobCardId)
        : null;
      if (pendingSubmissionEpisodeNo !== null) {
        await this.materializeLateSubmissionIfBreached(transaction, {
          organizationId: actor.organizationId,
          jobCardId,
          scheduledEndsAt: job.scheduledEndsAt,
          scheduledAt: job.scheduledAt,
          type: job.type,
          dueDate: job.dueDate,
          episodeNo: pendingSubmissionEpisodeNo,
          allowStartedAtFallback: job.status === 'IN_PROGRESS',
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          source: 'MUTATION',
          requestTime,
        });
      }
      const updated = await transaction.updateFieldsWithVersion({
        organizationId: actor.organizationId, jobCardId, expectedVersion: input.expectedVersion, fields,
      });
      if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      // OVR-2: a reassignment or deadline revision after a breach must not
      // erase it. Materialize against PRE-mutation history: the row above is
      // already updated, but assignment history and schedule revisions are
      // still untouched at this point, so attribution and the governing
      // revision resolve exactly as before the mutation. Eligibility
      // (preMutationInstants, read before the update) belongs to the
      // pre-image commitment: the update itself may void the acceptance.
      // Never recovered here: changing who owns the job or where its
      // deadline sits does not resolve the breach. The accepted-job path
      // below preserves LATE_START; the active-submission dueDate path above
      // preserves LATE_SUBMISSION before the mutation.
      if ((assigneeChanged || scheduleRevisionChanged) && job.status === 'ACCEPTED') {
        // Revision/history resolution stays inside the materializer, AFTER
        // its deadline and eligibility early-returns: jobs without a
        // breachable deadline must never fail here (e.g. fixtures without
        // schedule history rows).
        await this.materializeLateStartIfBreached(transaction, {
          organizationId: actor.organizationId,
          jobCardId,
          scheduledEndsAt: job.scheduledEndsAt,
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          instants: preMutationInstants ?? undefined,
          source: 'MUTATION',
          requestTime,
        });
      }
      // OVR-5b §5.1: Staff never move a deadline that is currently late. The
      // check runs after every existing guard and after the pre-mutation
      // materialization, so a breach the scanner has not ticked yet is locked
      // first and then rolled back with the whole transaction (§5.3 / S3).
      // The stricter guards above keep precedence.
      if (!management
        && (scheduleChanged || dueDateChanged)
        && await transaction.hasOpenDeadlineOverdueIncident({
          organizationId: actor.organizationId,
          jobCardId,
        })) {
        throw new AppError(
          'DEADLINE_CHANGE_REQUIRES_MANAGEMENT',
          409,
          'Gecikmesi açık işin tarihini yalnızca yönetim değiştirebilir. Değişiklik talebi gönderin.',
        );
      }
      if ((this.calendar.enabled || moving) && (scheduleChanged || assigneeChanged)) {
        await transaction.synchronizeCalendarReminder({
          pushCancellationReason: scheduleChanged ? 'SCHEDULE_CHANGED' : undefined,
          organizationId: actor.organizationId,
          jobCardId,
          assignedUserId: updated.assignedTo,
          startsAt: updated.scheduledAt,
          endsAt: updated.scheduledEndsAt,
          version: updated.version,
          active: this.calendar.enabled && (ACTIVE_JOB_CARD_STATUSES as readonly string[]).includes(updated.status),
          now: requestTime,
          reminderLeadMinutes: this.calendar.reminderLeadMinutes,
        });
      }
      const realtimeEvents: RealtimeEventRecord[] = [];
      let assignmentTransitionId: string | null = null;
      if (fields.assignedTo !== undefined && fields.assignedTo !== job.assignedTo) {
        const activity = await transaction.appendActivity({
          organizationId: actor.organizationId, jobCardId, actorId: actor.id,
          event: 'JOB_ASSIGNED',
          oldValue: { assignedTo: job.assignedTo }, newValue: { assignedTo: updated.assignedTo },
        });
        assignmentTransitionId = activity.id;
        realtimeEvents.push(...await this.appendRealtimeForActivity(transaction, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_ASSIGNED', jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          calendarAffected: this.calendar.enabled,
          customerId: updated.customerId,
        }));
      }
      const nonAssignmentFields = Object.keys(fields).filter(
        (key) => key !== 'assignedTo' && key !== 'clearAcceptance',
      );
      if (nonAssignmentFields.length > 0) {
        const activity = await transaction.appendActivity({
          organizationId: actor.organizationId, jobCardId, actorId: actor.id,
          event: 'JOB_FIELDS_UPDATED',
          ...(move && { clientActionId: move.clientActionId }),
          oldValue: Object.fromEntries(nonAssignmentFields.map((key) => [key, job[key as keyof typeof job]])),
          newValue: Object.fromEntries(nonAssignmentFields.map((key) => [key, updated[key as keyof typeof updated]])),
          metadata: moving || frequencyAdvisory !== null
            ? {
                ...(moving && { bringForward: { source: moving.source, visitCycle: move!.expectedVisitCycle } }),
                ...(frequencyAdvisory !== null && { customerFrequencyAdvisory: frequencyAdvisory }),
              }
            : undefined,
        });
        realtimeEvents.push(...await this.appendRealtimeForActivity(transaction, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_FIELDS_UPDATED', jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          calendarAffected: this.calendar.enabled && scheduleChanged,
          notifyCalendarRescheduled: this.calendar.enabled && scheduleChanged,
          customerId: updated.customerId,
        }));
      }
      // FOUNDATION-1: authoritative history rides the same critical-action
      // transaction. Schedule revision uses the locked pre-state numbering
      // (MAX+1 under the job row lock) and snapshots the final schedule.
      let appendedScheduleRevisionNo: number | null = null;
      if (scheduleRevisionChanged) {
        const appended = await transaction.appendScheduleRevision({
          organizationId: actor.organizationId, jobCardId,
          scheduledAt: updated.scheduledAt, scheduledEndsAt: updated.scheduledEndsAt,
          dueDate: updated.dueDate, source: 'RESCHEDULE', createdBy: actor.id,
          // Domain-effective instant: OVR-2 derives revision activation
          // from the request clock, not the DB statement clock.
          createdAt: requestTime,
        });
        appendedScheduleRevisionNo = appended.revisionNo;
      }
      // OVR-5b §4.1–§4.7: a management extension whose new first-late boundary
      // lies in the future ends the open obligation of that delay type and
      // episode in this same transaction. It runs after the appended revision
      // (the ending binds to it) and before the post-revision MUTATION
      // producers below, which therefore find nothing breached. A boundary that
      // would be removed is rejected (§4.3), and a missing reason rejects the
      // whole patch before anything is written (§4.5).
      if (management && scheduleRevisionChanged && appendedScheduleRevisionNo !== null) {
        const ending = await this.endOpenObligationsByExtension(transaction, {
          organizationId: actor.organizationId,
          jobCardId,
          job: updated,
          actorId: actor.id,
          requestTime,
          reason: deadlineExtensionReason,
          scheduleRevisionNo: appendedScheduleRevisionNo,
        });
        if (ending !== null) {
          const activity = await transaction.appendActivity({
            organizationId: actor.organizationId,
            jobCardId,
            actorId: actor.id,
            event: 'JOB_OVERDUE_ENDED_BY_EXTENSION',
            metadata: {
              delayTypes: ending.delayTypes,
              endings: ending.endings,
              reason: ending.reason,
              scheduleRevisionNo: appendedScheduleRevisionNo,
            },
          });
          realtimeEvents.push(...await this.appendRealtimeForActivity(transaction, {
            activity,
            organizationId: actor.organizationId,
            jobCardId,
            actorUserId: actor.id,
            event: 'JOB_OVERDUE_ENDED_BY_EXTENSION',
            jobType: job.type,
            beforeAssigneeId: job.assignedTo,
            afterAssigneeId: updated.assignedTo,
            customerId: updated.customerId,
          }));
        }
      }
      // OVR-5b §4.11: the patch may close the job's OPEN change request with
      // the very same effects as the dedicated resolution command, inside this
      // transaction, after the job lock and with the users -> job -> request
      // lock order. A patch never resolves a request it did not name.
      if (changeRequestResolution !== null) {
        const resolved = await this.resolveChangeRequestInTransaction(transaction, actor, updated, {
          changeRequestId: changeRequestResolution.changeRequestId,
          resolution: changeRequestResolution.resolution,
          note: changeRequestResolution.note ?? null,
          linkedJobCardId: null,
          requestTime,
        });
        realtimeEvents.push(...resolved.realtimeEvents);
      }
      // OVR-2: a revision that moves the first-late boundary into the past
      // breaches under the NEW governing revision, but never before the revision
      // itself took effect: breached_at = max(new deadline, acceptance,
      // this requestTime). The pre-write materialization above already
      // preserved any breach of the OLD deadline; this binds the newly
      // introduced breach to the new revision. Only ACCEPTED jobs are
      // eligible (a management edit voids acceptance and returns NEW).
      if (scheduleChanged
        && appendedScheduleRevisionNo !== null
        && updated.status === 'ACCEPTED') {
        await this.materializeLateStartIfBreached(transaction, {
          organizationId: actor.organizationId,
          jobCardId,
          scheduledEndsAt: updated.scheduledEndsAt,
          scheduleRevisionNo: appendedScheduleRevisionNo,
          revisionEffectiveAt: requestTime,
          instants: preMutationInstants ?? undefined,
          source: 'MUTATION',
          requestTime,
        });
      }
      // A dueDate revision in an active submission state is evaluated under
      // the NEW governing revision after the revision row exists. This can
      // introduce a new already-breached incident, but it can never rewrite
      // or recover the old revision-bound row materialized above.
      if (dueDateChanged
        && pendingSubmissionEpisodeNo !== null
        && appendedScheduleRevisionNo !== null) {
        await this.materializeLateSubmissionIfBreached(transaction, {
          organizationId: actor.organizationId,
          jobCardId,
          scheduledEndsAt: updated.scheduledEndsAt,
          scheduledAt: updated.scheduledAt,
          type: updated.type,
          dueDate: updated.dueDate,
          episodeNo: pendingSubmissionEpisodeNo,
          allowStartedAtFallback: job.status === 'IN_PROGRESS',
          scheduleRevisionNo: appendedScheduleRevisionNo,
          revisionEffectiveAt: requestTime,
          source: 'MUTATION',
          requestTime,
        });
      }
      if (assignmentTransitionId !== null) {
        await transaction.appendAssignmentHistory({
          organizationId: actor.organizationId, jobCardId,
          fromUserId: job.assignedTo, toUserId: updated.assignedTo,
          changedBy: actor.id, source: 'PATCH_REASSIGN', changedAt: requestTime,
          activityId: assignmentTransitionId,
        });
      }
      // JOB-010 §1a: a valid early-start authorization lives only while the
      // assignee and the planned interval it was granted for are unchanged.
      // Any effective change voids it one-way in this same transaction; a
      // dueDate-only revision does not (scheduleChanged excludes it).
      if (assigneeChanged || scheduleChanged) {
        await transaction.voidEarlyStartAuthorizations({
          organizationId: actor.organizationId, jobCardId, voidedAt: requestTime,
          voidReason: assigneeChanged ? 'REASSIGNED' : 'RESCHEDULED',
        });
      }
      // JOB-010 release 2b: a reassignment or planned-interval change closes a
      // live OPEN offer and opens a new one for the resulting assignment (the
      // JOB-006 ACCEPTED->NEW reset is a reschedule). A dueDate-only revision
      // moves no planned interval, so it never opens or withdraws an offer.
      if (this.assignmentWindowEnabled() && (assigneeChanged || scheduleChanged)) {
        realtimeEvents.push(...await this.withdrawOpenAssignmentOffer(transaction, {
          actor,
          job: updated,
          requestTime,
          reason: assigneeChanged ? 'REASSIGNED' : 'RESCHEDULED',
        }));
        const assignmentOffer = await this.openAssignmentOffer(transaction, {
          actor,
          job: updated,
          openedReason: assigneeChanged ? 'REASSIGN' : 'RESCHEDULE',
          renewOwnOffer: !management && moving?.renewOffer,
          requestTime,
          direct: true,
          acknowledgement: pastStartAcknowledgement,
          // RESCUE-005/C2: the pre-mutation snapshot plus the request this
          // same transaction is closing. When the resolution targets a
          // different request the open one stays CONTEXT, exactly as the
          // snapshot observed it.
          recovery: recoverySnapshot === null
            ? null
            : buildRecoveryEvidence(
              recoverySnapshot,
              changeRequestResolution === null
                ? null
                : {
                  id: changeRequestResolution.changeRequestId,
                  resolution: changeRequestResolution.resolution,
                },
            ),
        });
        if (assignmentOffer) realtimeEvents.push(...assignmentOffer.realtimeEvents);
      }
      const detail = await transaction.getJobDetail(actor.organizationId, jobCardId);
      if (!detail) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      return {
        original: job, updated,
        response: {
          ...(await this.presentDetail(transaction, actor, detail, requestTime)),
          assignmentTransitionId,
        },
        realtimeEvents,
      };
    };
  }

  private async assertFollowUpDepth(
    transaction: JobCardTransaction,
    source: FollowUpSourceReference,
  ) {
    let ancestorId = source.sourceJobCardId;
    let sourceDepth = 0;
    const visited = new Set([source.id]);
    while (ancestorId !== null) {
      sourceDepth += 1;
      if (sourceDepth >= 10) {
        throw new AppError(
          'FOLLOW_UP_MAX_DEPTH_REACHED',
          409,
          'Takip işi zinciri izin verilen azami derinliğe ulaştı.',
        );
      }
      if (visited.has(ancestorId)) followUpInvariantViolation();
      visited.add(ancestorId);
      const ancestor = await transaction.getJob(source.organizationId, ancestorId);
      if (!ancestor) followUpInvariantViolation();
      ancestorId = ancestor.sourceJobCardId;
    }
  }

  private async lockJobReferences(tx: JobCardTransaction, organizationId: string,
    customerId: string | null, contactId: string | null) {
    const customer = customerId ? await tx.getCustomerForUpdate(organizationId, customerId) : null;
    const contact = customer && customer.status !== 'inactive' && contactId
      ? await tx.getContactForUpdate(organizationId, contactId) : null;
    return { customer, contact };
  }

  private async validateJobReferences(tx: JobCardTransaction, organizationId: string,
    customerId: string | null, contactId: string | null,
    locked?: Awaited<ReturnType<JobCardService['lockJobReferences']>>) {
    if (!customerId) {
      if (contactId) {
        throw new AppError('CONTACT_NOT_IN_CUSTOMER', 409, 'İlgili kişi seçilen müşteriye bağlı değil.');
      }
      return;
    }
    const { customer, contact } = locked ?? await this.lockJobReferences(tx, organizationId, customerId, contactId);
    if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    if (customer.status === 'inactive') throw new AppError('CUSTOMER_INACTIVE', 409, 'Pasif müşteri için iş oluşturulamaz.');
    if (!contactId) return;
    if (!contact) throw new AppError('CONTACT_NOT_FOUND', 404, 'İlgili kişi bulunamadı.');
    if (contact.customerId !== customerId) throw new AppError('CONTACT_NOT_IN_CUSTOMER', 409, 'İlgili kişi seçilen müşteriye bağlı değil.');
    if (!contact.isActive) throw new AppError('CONTACT_INACTIVE', 409, 'Pasif ilgili kişi iş kartında kullanılamaz.');
  }

  async addDeliveryItem(actor: JobCardActor, jobCardId: string, input: AddDeliveryInput) {
    assertKnownFields(input, JOB_CARD_DELIVERY_CREATE_FIELDS);
    if (!input.clientActionId.trim()) throw new AppError('VALIDATION_ERROR', 400, 'clientActionId zorunludur.');
    const requestTime = this.now();
    const result = await this.repository.executeCriticalAction(
      { organizationId: actor.organizationId, userId: actor.id, clientActionId: input.clientActionId, operationKey: 'DELIVERY_ITEM_CREATE',
        requestHash: deliveryItemCreateRequestHash(jobCardId, input) },
      async (tx) => {
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (actor.role === 'STAFF' && actor.id !== job.assignedTo) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        assertProductDeliveryJob(job);
        if (job.version !== input.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        assertCanEdit(actor, job);
        parseDeliveryQuantity(input.quantity);
        const plannedDeliveredAt = parseDeliveredAt(input.deliveredAt);
        if (plannedDeliveredAt !== null) {
          assertCanEditDeliveryActualTime(actor, job);
        }
        const product = await tx.getProduct(actor.organizationId, input.productId);
        if (!product?.isActive) throw new AppError('PRODUCT_NOT_FOUND', 404, 'Aktif ürün bulunamadı.');
        const item = await tx.createDeliveryItem(deliveryRecord(actor.organizationId, jobCardId, input, product));
        const updated = await tx.bumpVersion(actor.organizationId, jobCardId, input.expectedVersion);
        if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        await tx.appendActivity({ organizationId: actor.organizationId, jobCardId, actorId: actor.id,
          event: 'DELIVERY_ITEM_ADDED', clientActionId: input.clientActionId,
          newValue: {
            itemId: item.id, productId: item.productId, deliveryPurpose: item.deliveryPurpose,
            quantity: item.quantity,
            deliveredAt: item.deliveredAt === null ? null : item.deliveredAt.toISOString(),
          } });
        // SALE-003.1A §3: a written delivery time is physical delivery evidence.
        // Same transaction as the item and its activity; write-once.
        if (item.deliveredAt !== null) {
          await tx.markDeliveryEvidence({
            organizationId: actor.organizationId, jobCardId,
            evidence: 'DECLARED', source: 'ITEM_DELIVERED',
            occurredAt: requestTime, recordedAt: requestTime,
          });
        }
        return { response: { item, jobCardVersion: updated.version }, realtimeEvents: [] };
      });
    if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  async patchDeliveryItem(actor: JobCardActor, jobCardId: string, itemId: string, input: PatchDeliveryInput) {
    assertKnownFields(input, JOB_CARD_DELIVERY_PATCH_FIELDS);
    const requestTime = this.now();
    return this.repository.executeTransaction(async (tx) => {
      const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
      if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      if (actor.role === 'STAFF' && actor.id !== job.assignedTo) {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      assertProductDeliveryJob(job);
      if (job.version !== input.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      assertCanEdit(actor, job);
      const current = await tx.getDeliveryItemForUpdate(actor.organizationId, jobCardId, itemId);
      if (!current) throw new AppError('DELIVERY_ITEM_NOT_FOUND', 404, 'Teslim ürünü bulunamadı.');
      // Only a supplied replacement quantity is validated. A legacy fractional
      // row must stay editable for purpose/note/time changes without a
      // backfill or a new database constraint.
      if (input.quantity !== undefined && input.quantity !== null) parseDeliveryQuantity(input.quantity);
      if (input.deliveredAt !== undefined) {
        const nextDeliveredAt = parseDeliveredAt(input.deliveredAt);
        const previousIso = current.deliveredAt === null ? null : current.deliveredAt.toISOString();
        const nextIso = nextDeliveredAt === null ? null : nextDeliveredAt.toISOString();
        if (nextIso !== previousIso) {
          // Actual delivery time is execution-stage only (backend capability gate).
          assertCanEditDeliveryActualTime(actor, job);
        }
      }
      let product: DeliveryProductSnapshot;
      if (input.productId && input.productId !== current.productId) {
        const found = await tx.getProduct(actor.organizationId, input.productId);
        if (!found?.isActive) throw new AppError('PRODUCT_NOT_FOUND', 404, 'Aktif ürün bulunamadı.');
        product = found;
      } else {
        product = {
          id: current.productId, name: current.productNameSnapshot,
          sku: current.productSkuSnapshot, model: current.productModelSnapshot, unit: current.unit };
      }
      const merged: DeliveryInput = { expectedVersion: input.expectedVersion, productId: input.productId ?? current.productId,
        deliveryPurpose: input.deliveryPurpose ?? current.deliveryPurpose,
        deliveredAt: input.deliveredAt !== undefined
          ? input.deliveredAt
          : current.deliveredAt === null ? null : current.deliveredAt.toISOString(),
        quantity: input.quantity ?? current.quantity,
        lotNo: input.lotNo === undefined ? current.lotNo : input.lotNo, serialNo: input.serialNo === undefined ? current.serialNo : input.serialNo,
        expiryDate: input.expiryDate === undefined ? current.expiryDate : input.expiryDate,
        deliveryNote: input.deliveryNote === undefined ? current.deliveryNote : input.deliveryNote };
      const item = await tx.updateDeliveryItem(itemId, deliveryRecord(actor.organizationId, jobCardId, merged, product));
      const updated = await tx.bumpVersion(actor.organizationId, jobCardId, input.expectedVersion);
      if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      await tx.appendActivity({ organizationId: actor.organizationId, jobCardId, actorId: actor.id,
        event: 'DELIVERY_ITEM_UPDATED',
        ...(current.deliveredAt ? {correctedTime:{itemId,prior:current.deliveredAt.toISOString(),actual:item.deliveredAt?.toISOString()??null}} : {}),
        oldValue: {
          itemId, quantity: current.quantity, deliveryPurpose: current.deliveryPurpose,
          deliveredAt: current.deliveredAt === null ? null : current.deliveredAt.toISOString(),
        },
        newValue: {
          itemId, quantity: item.quantity, deliveryPurpose: item.deliveryPurpose,
          deliveredAt: item.deliveredAt === null ? null : item.deliveredAt.toISOString(),
        } });
      // SALE-003.1A §3: the resulting item carries a delivery time. Clearing it
      // never reverses an already written marker (the marker is one-way).
      if (item.deliveredAt !== null) {
        await tx.markDeliveryEvidence({
          organizationId: actor.organizationId, jobCardId,
          evidence: 'DECLARED', source: 'ITEM_DELIVERED',
          occurredAt: requestTime, recordedAt: requestTime,
        });
      }
      return { item, jobCardVersion: updated.version };
    });
  }

  async removeDeliveryItem(actor: JobCardActor, jobCardId: string, itemId: string, input: { expectedVersion: number }) {
    return this.repository.executeTransaction(async (tx) => {
      const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
      if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      if (actor.role === 'STAFF' && actor.id !== job.assignedTo) {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      assertProductDeliveryJob(job);
      if (job.version !== input.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      assertCanEdit(actor, job);
      const item = await tx.getDeliveryItemForUpdate(actor.organizationId, jobCardId, itemId);
      if (!item) throw new AppError('DELIVERY_ITEM_NOT_FOUND', 404, 'Teslim ürünü bulunamadı.');
      await tx.deleteDeliveryItem(itemId);
      const updated = await tx.bumpVersion(actor.organizationId, jobCardId, input.expectedVersion);
      if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      await tx.appendActivity({ organizationId: actor.organizationId, jobCardId, actorId: actor.id,
        event: 'DELIVERY_ITEM_REMOVED', oldValue: { itemId, productId: item.productId, quantity: item.quantity } });
      return { id: itemId, jobCardVersion: updated.version };
    });
  }

  async listDeliveryItems(actor: JobCardActor, jobCardId: string) {
    const job = await this.detail(actor, jobCardId);
    assertProductDeliveryJob(job);
    return this.repository.listDeliveryItems(actor.organizationId, jobCardId);
  }

  async listActivity(
    actor: JobCardActor,
    jobCardId: string,
    page: PageQuery,
    options?: { includeSubmitLocationCapability?: boolean; includeMetContactCapability?: boolean; includeSaleCapability?: boolean },
  ) {
    await this.detail(actor, jobCardId);
    const result = await this.repository.listActivity(actor.organizationId, jobCardId, {
      ...page, ...(options?.includeSaleCapability === false ? { includeSaleCapability: false } : {}),
    });
    return {
      items: result.items.map((item) => presentActivity(item, {
        ...options,
        viewer: { id: actor.id, role: actor.role },
      })),
      total: result.total,
      limit: result.limit,
      offset: result.offset,
    };
  }

  /**
   * OVR-2 management-only breach history. STAFF is rejected before any
   * lookup; the detail read below keeps the existing 404 concealment for
   * missing/cross-org jobs without widening STAFF visibility anywhere.
   */
  async listOverdueIncidents(
    actor: JobCardActor,
    jobCardId: string,
    page: PageQuery,
  ): Promise<PaginatedOverdueIncidentHistory> {
    assertCanReadOverdueIncidentHistory(actor);
    await this.detail(actor, jobCardId);
    const result = await this.repository.listOverdueIncidents(
      actor.organizationId, jobCardId, page,
    );
    // OVR-4 metrics: one rollup read per job (not per row), joined in memory.
    // Manual timestamps are proven domain facts; legacy episodes without any
    // reminder keep nulls instead of guesses.
    const stats = await this.repository.listSubmissionReminderStats(
      actor.organizationId, jobCardId,
    );
    // NEW-1: the rollup is keyed by incident. Episode numbers repeat per delay
    // type and per schedule revision, so episode-only keys leak a previous
    // cycle's reminders into the obligation that replaced it.
    const statsByIncident = new Map(stats.map((entry) => [entry.incidentId, entry]));
    // One reminder read per ended incident, shared by its rows (Promise.all).
    const remindersByIncident = new Map<string, ReturnType<
      JobCardRepository['listSubmissionRemindersForIncident']
    >>();
    const items = await Promise.all(result.items.map(async (item) => {
      // Manual submission reminders belong to LATE_SUBMISSION incidents only
      // (migration 053). An APPROVAL_WAIT or LATE_START row never inherits the
      // submission episode's statistics.
      const isSubmissionDelay = item.delayType === 'LATE_SUBMISSION';
      // Only reminders sent at or before the closing instant measure the
      // nudge effect; a reminder sent afterwards belongs to a later cycle.
      // OVR-5 (§6): an ended row stops its statistics at `endedAt`, a
      // recovered row at `recoveredAt`. The rollup only carries the latest
      // overall instant, so an ended episode needs its reminder rows to count
      // the ones that predate the ending.
      const endedAtMs = item.endedAt === null ? null : item.endedAt.getTime();
      const recoveredAtMs = item.recoveredAt === null ? null : item.recoveredAt.getTime();
      let manualReminderCount = 0;
      let latestManualReminderAt: Date | null = null;
      if (isSubmissionDelay && endedAtMs !== null) {
        let pending = remindersByIncident.get(item.id);
        if (pending === undefined) {
          pending = this.repository.listSubmissionRemindersForIncident(
            actor.organizationId, jobCardId, item.id,
          );
          remindersByIncident.set(item.id, pending);
        }
        const reminders = await pending;
        const beforeEnding = reminders.filter(
          (reminder) => reminder.sentAt.getTime() <= endedAtMs,
        );
        manualReminderCount = beforeEnding.length;
        latestManualReminderAt = beforeEnding[0]?.sentAt ?? null;
      } else {
        const incidentStats = isSubmissionDelay
          ? statsByIncident.get(item.id) ?? null
          : null;
        const reminderBeforeRecovery = incidentStats !== null
          && (recoveredAtMs === null || incidentStats.latestSentAt.getTime() <= recoveredAtMs)
          ? incidentStats
          : null;
        manualReminderCount = incidentStats?.count ?? 0;
        latestManualReminderAt = reminderBeforeRecovery?.latestSentAt ?? null;
      }
      const manualReminderSentAt = latestManualReminderAt === null
        ? null
        : latestManualReminderAt.toISOString();
      // An ended obligation is neither recovered nor on time: the delay ends
      // at ending, so the recovery-based metrics stay null and the ended
      // duration (ended - breached, same rounding) is the measurement.
      const totalDelaySeconds = endedAtMs === null && recoveredAtMs !== null
        ? Math.max(0, Math.floor((recoveredAtMs - item.breachedAt.getTime()) / 1000))
        : null;
      const postReminderDelaySeconds = endedAtMs === null
        && latestManualReminderAt !== null && recoveredAtMs !== null
        ? Math.max(
          0,
          Math.floor(
            (recoveredAtMs - latestManualReminderAt.getTime()) / 1000,
          ),
        )
        : null;
      const endedDurationSeconds = endedAtMs === null
        ? null
        : Math.max(0, Math.floor((endedAtMs - item.breachedAt.getTime()) / 1000));
      return {
        id: item.id,
        delayType: item.delayType,
        episodeNo: item.episodeNo,
        scheduleRevisionNo: item.scheduleRevisionNo,
        deadlineAt: item.deadlineAt.toISOString(),
        breachedAt: item.breachedAt.toISOString(),
        accountableRole: item.accountableRole,
        accountableSource: item.accountableSource,
        accountableUser: item.accountableUserId === null
          ? null
          : { id: item.accountableUserId, name: item.accountableUserName },
        source: item.source,
        recordedAt: item.recordedAt.toISOString(),
        recoveredAt: item.recoveredAt === null ? null : item.recoveredAt.toISOString(),
        recoveryActor: item.recoveryActorUserId === null
          ? null
          : { id: item.recoveryActorUserId, name: item.recoveryActorUserName },
        endedAt: item.endedAt === null ? null : item.endedAt.toISOString(),
        endedBy: item.endedByUserId === null
          ? null
          : { id: item.endedByUserId, name: item.endedByUserName },
        endReason: item.endReason,
        endNote: item.endNote,
        endedByScheduleRevisionNo: item.endedByScheduleRevisionNo,
        endedDurationSeconds,
        totalDelaySeconds,
        manualReminderSentAt,
        manualReminderCount,
        postReminderDelaySeconds,
      };
    }));
    return {
      items,
      total: result.total,
      limit: result.limit,
      offset: result.offset,
    };
  }

  /**
   * OVR-4 server-owned open LATE_SUBMISSION snapshot for one job.
   *
   * Visibility follows the existing detail contract: STAFF reads its own
   * jobs, MANAGEMENT reads every job; cross-org stays 404. The elapsed
   * duration is computed from the injected request clock against the
   * canonical (earliest open) breach — clients render it verbatim and never
   * recompute domain time. The due-date `Geciken` contract is untouched.
   */
  async getSubmissionLateness(
    actor: JobCardActor,
    jobCardId: string,
  ): Promise<SubmissionLatenessSnapshot> {
    await this.detail(actor, jobCardId);
    const requestTime = this.now();
    const open = await this.repository.getOpenLateSubmissionIncidents(
      actor.organizationId, jobCardId,
    );
    if (open.length === 0) return { open: null };
    // Canonical operational signal: the earliest open breach of the current
    // episode. Revision-bound duplicates never move the visible clock.
    const byEpisode = new Map<number, Array<(typeof open)[number]>>();
    for (const incident of open) {
      const group = byEpisode.get(incident.episodeNo);
      if (group) group.push(incident);
      else byEpisode.set(incident.episodeNo, [incident]);
    }
    const current = [...byEpisode.values()]
      .map((rows) => rows[0]!)
      .sort((left, right) => left.breachedAt.getTime() - right.breachedAt.getTime())[0]!;
    const staffDelivery = await this.repository.getOverdueNotificationDelivery({
      organizationId: actor.organizationId,
      incidentId: current.id,
      kind: 'STAFF_REMINDER',
    });
    const escalationDelivery = await this.repository.getOverdueNotificationDelivery({
      organizationId: actor.organizationId,
      incidentId: current.id,
      kind: 'MANAGEMENT_ESCALATION',
    });
    const reminders = await this.repository.listSubmissionRemindersForIncident(
      actor.organizationId, jobCardId, current.id,
    );
    // JOB-010 release 2a (D1 §5): while a request is open, automatic OVR-4
    // Staff reminders stop and the wait is management time. The incident
    // itself is never closed or rewritten by the request.
    const openChangeRequest = await this.repository.getOpenChangeRequest(
      actor.organizationId, jobCardId,
    );
    return {
      open: {
        incidentId: current.id,
        delayType: 'LATE_SUBMISSION',
        episodeNo: current.episodeNo,
        scheduleRevisionNo: current.scheduleRevisionNo,
        deadlineAt: current.deadlineAt.toISOString(),
        breachedAt: current.breachedAt.toISOString(),
        elapsedSeconds: Math.max(
          0,
          Math.floor((requestTime.getTime() - current.breachedAt.getTime()) / 1000),
        ),
        accountableUser: current.accountableUserId === null
          ? null
          : { id: current.accountableUserId, name: current.accountableUserName },
        accountableRole: current.accountableRole,
        staffReminderSentAt: staffDelivery?.sentAt.toISOString() ?? null,
        escalationSentAt: escalationDelivery?.sentAt.toISOString() ?? null,
        manualReminderSentAt: reminders[0]?.sentAt.toISOString() ?? null,
        manualReminderCount: reminders.length,
        changeRequestOpenSince: openChangeRequest?.requestedAt.toISOString() ?? null,
      },
    };
  }

  /**
   * OVR-4 manager operational list: currently open LATE_SUBMISSION episodes,
   * longest-waiting first, with the navigation context an escalation needs.
   * Management-only; STAFF keeps its per-job snapshot.
   */
  async listOpenSubmissionLate(
    actor: JobCardActor,
    page: PageQuery,
  ): Promise<{ items: OpenSubmissionLateItem[]; total: number; limit: number; offset: number }> {
    assertCanListOpenSubmissionLate(actor);
    const requestTime = this.now();
    const result = await this.repository.listOpenSubmissionLate({
      organizationId: actor.organizationId,
      limit: page.limit,
      offset: page.offset,
    });
    return {
      items: result.items.map((item) => ({
        jobCardId: item.jobCardId,
        jobTitle: item.jobTitle,
        episodeNo: item.episodeNo,
        deadlineAt: item.deadlineAt.toISOString(),
        breachedAt: item.breachedAt.toISOString(),
        elapsedSeconds: Math.max(
          0,
          Math.floor((requestTime.getTime() - item.breachedAt.getTime()) / 1000),
        ),
        staff: { id: item.staffId, name: item.staffName },
        customer: item.customerId === null
          ? null
          : { id: item.customerId, name: item.customerName ?? 'Belirtilmedi' },
        jobPath: `/jobs/${item.jobCardId}`,
      })),
      total: result.total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  /**
   * OVR-4 manual manager reminder for an open LATE_SUBMISSION episode.
   *
   * Fail-closed: STAFF is rejected with 403 before any lookup; unknown or
   * cross-org jobs stay 404; stale versions, non-submittable statuses and
   * recovered (or never-late) episodes stay 409 without side effects.
   * Idempotency is two-layered: `processed_actions` replays the stored
   * response for the same clientActionId, and the UNIQUE manager-action
   * identity absorbs any residual duplicate before it can duplicate facts,
   * activities or notifications.
   */
  async sendSubmissionReminder(
    actor: JobCardActor,
    jobCardId: string,
    input: SubmissionReminderInput,
  ): Promise<{ jobCardId: string; reminderId: string; sentAt: string }> {
    assertCanSendSubmissionReminder(actor);
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    const requestTime = this.now();
    const operationKey = `JOB_SUBMISSION_REMINDER:${jobCardId}`;
    const result = await this.repository.executeCriticalAction(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
      },
      async (tx) => {
        // Staff-user lock contract (assignee-lock.ts): the reminder target
        // depends on the job, so the JobCard is read through a NON-locking
        // snapshot, both involved User rows are locked in one sorted call, and
        // only then is the JobCard locked — the same users -> JobCard order the
        // overdue/lateness workers and offboarding follow. A reassignment in
        // between must never silently redirect the reminder, so the assignment
        // is re-checked under the JobCard lock and a change is the same
        // VERSION_CONFLICT every concurrent edit reports.
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        const lockedAssignees = await this.lockUsersInOrder(tx, actor.organizationId, [
          actor.id,
          snapshot?.assignedTo,
        ]);
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (!snapshot || snapshot.assignedTo !== job.assignedTo) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        if (job.version !== input.expectedVersion) {
          throw new AppError(
            'VERSION_CONFLICT',
            409,
            'JobCard başka bir işlem tarafından güncellendi.',
          );
        }
        if (job.status !== 'IN_PROGRESS' && job.status !== 'REVISION_REQUESTED') {
          throw new AppError(
            'SUBMISSION_REMINDER_NOT_APPLICABLE',
            409,
            'Bu iş şu anda onaya gönderme aşamasında değil.',
          );
        }
        const open = await tx.listOpenLateSubmissionIncidents(
          actor.organizationId, jobCardId,
        );
        if (open.length === 0) {
          throw new AppError(
            'SUBMISSION_NOT_LATE',
            409,
            'Bu işin açık bir onaya gönderme gecikmesi bulunmuyor.',
          );
        }
        const canonical = open[0]!;
        const target = lockedAssignees.get(job.assignedTo) ?? null;
        if (target === null || !target.isActive || target.role !== 'STAFF') {
          throw new AppError(
            'SUBMISSION_REMINDER_TARGET_UNPROVABLE',
            409,
            'Hatırlatma gönderilecek aktif personel bulunamadı.',
          );
        }
        const reminder = await tx.insertSubmissionReminder({
          organizationId: actor.organizationId,
          jobCardId,
          incidentId: canonical.id,
          episodeNo: canonical.episodeNo,
          scheduleRevisionNo: canonical.scheduleRevisionNo,
          managerUserId: actor.id,
          targetStaffUserId: target.id,
          sentAt: requestTime,
          clientActionId,
          operationKey,
        });
        const activity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_SUBMISSION_REMINDER_SENT',
          clientActionId,
          metadata: {
            incidentId: canonical.id,
            delayType: 'LATE_SUBMISSION',
            episodeNo: canonical.episodeNo,
            scheduleRevisionNo: canonical.scheduleRevisionNo,
            breachedAt: canonical.breachedAt.toISOString(),
            deadlineAt: canonical.deadlineAt.toISOString(),
            sentAt: requestTime.toISOString(),
            targetStaffUserId: target.id,
          },
        });
        const mapped = mapJobCardActivityToRealtime({
          activityId: activity.id,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_SUBMISSION_REMINDER_SENT',
          occurredAt: requestTime,
          beforeAssigneeId: null,
          afterAssigneeId: job.assignedTo,
        });
        if (!mapped) {
          return {
            response: {
              jobCardId,
              reminderId: reminder.id,
              sentAt: requestTime.toISOString(),
            },
            realtimeEvents: [],
          };
        }
        const realtimeEvent = await tx.appendRealtimeEvent({
          ...mapped,
          resourceKeys: [...new Set([...mapped.resourceKeys, 'notifications'])].sort(),
        });
        const notifications = await tx.appendNotifications({
          organizationId: actor.organizationId,
          sourceRealtimeEventId: realtimeEvent.id,
          createdAt: requestTime,
          drafts: [{
            recipientUserId: target.id,
            kind: 'job.submission_reminder',
            entityType: 'job-card',
            entityId: jobCardId,
          }],
        });
        if (this.webPush.enabled && notifications.length > 0) {
          await tx.appendWebPushDeliveries({
            organizationId: actor.organizationId,
            notificationIds: notifications.map((notification) => notification.id),
            at: requestTime,
          });
        }
        return {
          response: {
            jobCardId,
            reminderId: reminder.id,
            sentAt: requestTime.toISOString(),
          },
          realtimeEvents: [realtimeEvent],
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-010 §1a management early-start authorization.
   *
   * Fail-closed: STAFF is rejected with 403 before any lookup; unknown or
   * cross-org jobs stay 404; stale versions, terminal/other-type jobs and
   * already-authorized jobs stay 409 without side effects. The row records the
   * assignee and planned interval it was granted for, so a later reassignment
   * or reschedule invalidates it. Idempotency is `processed_actions` replay of
   * the stored response for the same clientActionId.
   */
  async grantEarlyStartAuthorization(
    actor: JobCardActor,
    jobCardId: string,
    input: EarlyStartAuthorizationInput,
  ): Promise<EarlyStartAuthorizationReceipt> {
    assertCanGrantEarlyStartAuthorization(actor);
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    const requestTime = this.now();
    const operationKey = `JOB_EARLY_START_AUTHORIZATION:${jobCardId}`;
    const result = await this.repository.executeCriticalAction(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: earlyStartAuthorizationRequestHash(jobCardId, input.expectedVersion),
      },
      async (tx) => {
        // Staff-user lock contract (assignee-lock.ts): lock the assignee User
        // row BEFORE the JobCard row, like every other scheduling writer and
        // offboarding, so a concurrent offboarding transfer cannot deadlock
        // against the FK KEY SHARE taken by the authorization insert.
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        await this.lockUsersInOrder(tx, actor.organizationId, [snapshot.assignedTo]);
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (job.version !== input.expectedVersion || job.assignedTo !== snapshot.assignedTo) {
          throw new AppError(
            'VERSION_CONFLICT',
            409,
            'JobCard başka bir işlem tarafından güncellendi.',
          );
        }
        if (
          (job.type !== 'PRODUCT_DELIVERY' && job.type !== 'SALES_MEETING')
          || (job.status !== 'NEW' && job.status !== 'ACCEPTED')
          || job.scheduledAt === null
        ) {
          throw new AppError(
            'EARLY_START_NOT_APPLICABLE',
            409,
            'Erken başlama izni yalnız planlanmış ürün teslimi veya satış görüşmesi '
              + 'işleri için, iş yeni ya da kabul edildi durumundayken verilebilir.',
          );
        }
        const scheduledAt = new Date(job.scheduledAt);
        const scheduledEndsAt = job.scheduledEndsAt === null ? null : new Date(job.scheduledEndsAt);
        const live = await tx.getLiveEarlyStartAuthorization(actor.organizationId, jobCardId);
        const stillValid = live !== null
          && live.assigneeUserId === job.assignedTo
          && live.scheduledAt.getTime() === scheduledAt.getTime()
          && (live.scheduledEndsAt?.getTime() ?? null)
            === (scheduledEndsAt?.getTime() ?? null);
        if (stillValid) {
          throw new AppError(
            'EARLY_START_ALREADY_AUTHORIZED',
            409,
            'Bu iş için geçerli bir erken başlama izni zaten var.',
          );
        }
        // A live row that no longer matches the job is a stale fact (the
        // invalidating edit happened outside the covered paths). Void it
        // truthfully before the partial-unique insert, so history stays
        // one-way and the new authorization is representable.
        if (live) {
          await tx.voidEarlyStartAuthorizations({
            organizationId: actor.organizationId,
            jobCardId,
            voidedAt: requestTime,
            voidReason: live.assigneeUserId !== job.assignedTo ? 'REASSIGNED' : 'RESCHEDULED',
          });
        }
        const scheduleRevisionNo = await tx.getCurrentScheduleRevisionNo(
          actor.organizationId, jobCardId,
        );
        if (scheduleRevisionNo === null) {
          throw new AppError(
            'EARLY_START_AUTHORIZATION_UNAVAILABLE',
            409,
            'İşin plan revizyonu bulunamadığı için erken başlama izni kaydedilemedi.',
          );
        }
        const authorization = await tx.insertEarlyStartAuthorization({
          organizationId: actor.organizationId,
          jobCardId,
          assigneeUserId: job.assignedTo,
          scheduleRevisionNo,
          scheduledAt,
          scheduledEndsAt,
          grantedBy: actor.id,
          grantedAt: requestTime,
          clientActionId,
        });
        const updated = await tx.bumpVersion(
          actor.organizationId, jobCardId, input.expectedVersion,
        );
        if (!updated) {
          throw new AppError(
            'VERSION_CONFLICT',
            409,
            'JobCard başka bir işlem tarafından güncellendi.',
          );
        }
        const activity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_EARLY_START_AUTHORIZED',
          clientActionId,
          metadata: {
            authorizationId: authorization.id,
            assigneeUserId: job.assignedTo,
            scheduleRevisionNo,
            scheduledAt: scheduledAt.toISOString(),
            scheduledEndsAt: scheduledEndsAt?.toISOString() ?? null,
            grantedAt: authorization.grantedAt.toISOString(),
          },
        });
        const realtimeEvents = await this.appendRealtimeForActivity(tx, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_EARLY_START_AUTHORIZED',
          beforeAssigneeId: null,
          afterAssigneeId: job.assignedTo,
          customerId: job.customerId,
        });
        return {
          response: {
            jobCardId,
            authorizationId: authorization.id,
            grantedAt: authorization.grantedAt.toISOString(),
          } satisfies EarlyStartAuthorizationReceipt,
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-010 release 2a (decision D1): Staff change/termination request.
   *
   * The request is the truthful alternative to cancelling a customer's job:
   * it never changes the JobCard row, status or version and deletes nothing.
   * Fail-closed: only the assigned STAFF may raise it (403 before any lookup
   * otherwise), unknown and cross-org jobs stay 404, a terminal job is 409
   * `JOB_NOT_ACTIVE` and a second request is 409 `CHANGE_REQUEST_ALREADY_OPEN`.
   * Idempotency is `processed_actions` replay of the stored response for the
   * same clientActionId. Activity, realtime event and the management
   * notifications commit in this same transaction.
   */
  async createChangeRequest(
    actor: JobCardActor,
    jobCardId: string,
    input: CreateChangeRequestInput,
  ): Promise<CreateChangeRequestReceipt> {
    assertCanCreateChangeRequest(actor);
    const clientActionId = requireActionId(input.clientActionId);
    if (!(JOB_CHANGE_REQUEST_REASON_CODES as readonly string[]).includes(input.reasonCode)) {
      throw validation('reasonCode');
    }
    const reasonCode = input.reasonCode as JobChangeRequestReasonCode;
    const reasonText = requireLifecycleReason(input.reasonText, 'reasonText');
    const requestTime = this.now();
    const operationKey = `JOB_CHANGE_REQUEST_CREATE:${jobCardId}`;
    const result = await this.repository.executeCriticalAction<CreateChangeRequestReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: changeRequestCreateRequestHash(jobCardId, { reasonCode, reasonText }),
      },
      async (tx) => {
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        if (!snapshot || snapshot.assignedTo !== actor.id) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        // Assignee-before-JobCard lock order (assignee-lock.ts), like every
        // other writer that takes the FK KEY SHARE of the requested_by user.
        await this.lockUsersInOrder(tx, actor.organizationId, [snapshot.assignedTo]);
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job || job.assignedTo !== actor.id) {
          throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        }
        if (isTerminalJobStatus(job.status)) {
          throw new AppError(
            'JOB_NOT_ACTIVE',
            409,
            'İş artık aktif olmadığı için öneri gönderilemez.',
          );
        }
        const existing = await tx.getOpenChangeRequest(actor.organizationId, jobCardId);
        if (existing !== null) {
          throw new AppError(
            'CHANGE_REQUEST_ALREADY_OPEN',
            409,
            'Bu iş için zaten açık bir öneri bulunuyor.',
          );
        }
        const changeRequest = await tx.insertChangeRequest({
          organizationId: actor.organizationId,
          jobCardId,
          requestedBy: actor.id,
          requestedAt: requestTime,
          jobStatusAtRequest: job.status,
          reasonCode,
          reasonText,
          clientActionId,
        });
        const activity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_CHANGE_REQUESTED',
          clientActionId,
          metadata: {
            requestId: changeRequest.id,
            reasonCode,
            jobStatusAtRequest: job.status,
          },
        });
        const realtimeEvents = await this.appendRealtimeForActivity(tx, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          jobType: job.type,
          actorUserId: actor.id,
          event: 'JOB_CHANGE_REQUESTED',
          beforeAssigneeId: null,
          afterAssigneeId: job.assignedTo,
          customerId: job.customerId,
        });
        return {
          response: {
            jobCardId,
            changeRequestId: changeRequest.id,
            requestedAt: changeRequest.requestedAt.toISOString(),
          } satisfies CreateChangeRequestReceipt,
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-010 release 2a (decision D1): management decision on an OPEN request.
   *
   * It records the decision only and never changes the JobCard; correcting,
   * rescheduling, creating a linked job or cancelling stay the existing
   * commands. Fail-closed: STAFF is rejected with 403 before any lookup,
   * unknown jobs and requests stay 404, an already closed request is 409
   * `CHANGE_REQUEST_NOT_OPEN`, a rejected request needs a note and a linked
   * job must be a different same-organization JobCard. Activity, realtime
   * event and the requester notification commit in this same transaction.
   */
  async resolveChangeRequest(
    actor: JobCardActor,
    jobCardId: string,
    changeRequestId: string,
    input: ResolveChangeRequestInput,
  ): Promise<ResolveChangeRequestReceipt> {
    assertCanResolveChangeRequest(actor);
    const clientActionId = requireActionId(input.clientActionId);
    if (!(JOB_CHANGE_REQUEST_DECISIONS as readonly string[]).includes(input.resolution)) {
      throw validation('resolution');
    }
    const resolution = input.resolution as JobChangeRequestDecision;
    const note = input.note === undefined || input.note === null
      ? null
      : optionalBoundedString(input.note, 'note', 2_000);
    if ((resolution === 'REJECTED' || resolution === 'ACKNOWLEDGED_ONLY') && note === null) {
      throw validation('note');
    }
    const linkedJobCardId = input.linkedJobCardId === undefined
      || input.linkedJobCardId === null
      ? null
      : uuidString(input.linkedJobCardId, 'linkedJobCardId');
    if (resolution === 'LINKED_JOB_CREATED' && linkedJobCardId === null) {
      throw validation('linkedJobCardId');
    }
    if (resolution !== 'LINKED_JOB_CREATED' && linkedJobCardId !== null) {
      throw validation('linkedJobCardId');
    }
    const rawReportedMeetingAt = input.reportedMeetingAt;
    if (resolution === 'MEETING_HELD'
      && (rawReportedMeetingAt === undefined || rawReportedMeetingAt === null)) {
      throw validation('reportedMeetingAt');
    }
    if (resolution !== 'MEETING_HELD'
      && rawReportedMeetingAt !== undefined && rawReportedMeetingAt !== null) {
      throw validation('reportedMeetingAt');
    }
    const reportedMeetingAt = rawReportedMeetingAt === undefined || rawReportedMeetingAt === null
      ? null
      : isoInstant(rawReportedMeetingAt, 'reportedMeetingAt');
    const requestTime = this.now();
    const operationKey = `JOB_CHANGE_REQUEST_RESOLVE:${changeRequestId}`;
    const result = await this.repository.executeCriticalAction<ResolveChangeRequestReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: changeRequestResolveRequestHash(jobCardId, changeRequestId, {
          resolution,
          note,
          linkedJobCardId,
          reportedMeetingAt,
        }),
      },
      async (tx) => {
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        await this.lockUsersInOrder(tx, actor.organizationId, [snapshot.assignedTo]);
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        const resolved = await this.resolveChangeRequestInTransaction(tx, actor, job, {
          changeRequestId,
          resolution,
          note,
          linkedJobCardId,
          reportedMeetingAt,
          requestTime,
          clientActionId,
        });
        return {
          response: {
            jobCardId,
            changeRequestId,
            resolution,
            resolvedAt: requestTime.toISOString(),
            ...(resolution === 'MEETING_HELD' && reportedMeetingAt !== null
              ? { reportedMeetingAt }
              : {}),
          } satisfies ResolveChangeRequestReceipt,
          realtimeEvents: resolved.realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-010 release 2a management decision list: OPEN requests, oldest first.
   * Management-only; STAFF is rejected with 403 before the read.
   */
  async listOpenChangeRequests(
    actor: JobCardActor,
    page: PageQuery,
  ): Promise<{ items: OpenChangeRequestItem[]; total: number; limit: number; offset: number }> {
    assertCanListOpenChangeRequests(actor);
    const result = await this.repository.listOpenChangeRequests({
      organizationId: actor.organizationId,
      limit: page.limit,
      offset: page.offset,
    });
    return {
      items: result.items.map((item) => ({
        changeRequestId: item.changeRequestId,
        jobCardId: item.jobCardId,
        jobTitle: item.jobTitle,
        jobType: item.jobType,
        jobStatus: item.jobStatus,
        reasonCode: item.reasonCode,
        reasonText: item.reasonText,
        requestedAt: item.requestedAt.toISOString(),
        requestedBy: { id: item.requestedById, name: item.requestedByName },
        customer: item.customerId === null
          ? null
          : { id: item.customerId, name: item.customerName ?? 'Belirtilmedi' },
        jobPath: `/jobs/${item.jobCardId}`,
      })),
      total: result.total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  async listReferenceCustomers(actor: JobCardActor) {
    const customers = await this.repository.listReferenceCustomers(actor.organizationId);
    if (actor.role !== 'STAFF') return customers;
    return customers.map((customer) => ({
      id: customer.id,
      name: customer.name,
      customerType: customer.customerType,
      status: customer.status,
    }));
  }

  /**
   * JOB-010 release 2b: management re-offers the same Staff member. A live
   * OPEN offer is a 409; an overdue one is closed EXPIRED in this same
   * transaction, so recovery never waits for the expiry worker.
   */
  async reofferAssignment(
    actor: JobCardActor,
    jobCardId: string,
    input: ReofferAssignmentInput,
  ): Promise<ReofferAssignmentReceipt> {
    assertCanReofferAssignment(actor);
    if (!this.assignmentWindowEnabled()) {
      throw new AppError(
        'ASSIGNMENT_WINDOW_DISABLED',
        409,
        'Atama kabul penceresi etkin değil.',
      );
    }
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    const acknowledgement = parsePastStartAcknowledgement(input.pastStartAcknowledgement);
    const requestTime = this.now();
    const operationKey = `JOB_ASSIGNMENT_REOFFER:${jobCardId}`;
    const result = await this.repository.executeCriticalAction<ReofferAssignmentReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: reofferAssignmentRequestHash(
          jobCardId, input.expectedVersion, acknowledgement,
        ),
      },
      async (tx) => {
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        // Assignee-before-JobCard lock order for every offer writer.
        await this.lockUsersInOrder(tx, actor.organizationId, [snapshot.assignedTo]);
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        // The User row locked above is the snapshot assignee. A reassignment
        // that committed while this request waited on that lock (or on the
        // JobCard row) moves the offer target to a Staff member whose User lock
        // this transaction does not hold, so every occupancy/offer write below
        // would run outside the SCH-001 users-first contract. Fail closed like
        // grantEarlyStartAuthorization: only the observed assignee may be
        // re-offered to.
        if (job.version !== input.expectedVersion || job.assignedTo !== snapshot.assignedTo) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        if (job.status !== 'NEW'
          || !isAssignmentOfferJobType(job.type)
          || job.scheduledAt === null) {
          throw new AppError(
            'INVALID_TRANSITION',
            409,
            'Yalnız yeni durumdaki planlı ürün teslimi veya satış görüşmesi için teklif yenilenebilir.',
          );
        }
        const realtimeEvents: RealtimeEventRecord[] = [];
        const latest = await tx.getLatestAssignmentOffer(actor.organizationId, jobCardId);
        // RESCUE-005/C2 §4: the snapshot is read before the on-time guard, with
        // the command's existing clock. It is a pure read: a rejected request
        // writes nothing.
        const recoverySnapshot = await tx.getRecoverySnapshot({
          organizationId: actor.organizationId,
          jobCardId,
          requestTime,
        });
        // 11 §2: the "live, on-time OPEN offer" rejection uses the snapshot's
        // SQL microsecond comparison (`answerable`), so a sub-millisecond
        // deadline cannot let this command expire an offer the queue still
        // shows as answerable. Established JOB-010 precedence is unchanged: the
        // rejection happens before any occupancy check, even when stale or
        // historical rows overlap the interval. Nothing below (including the
        // calendar read) runs.
        const snapshotLatest = recoverySnapshot.latestOffer;
        const snapshotMatchesLatest = latest !== null
          && snapshotLatest !== null
          && snapshotLatest.id === latest.id;
        if (latest !== null && latest.state === 'OPEN'
          && (!snapshotMatchesLatest || snapshotLatest.answerable)) {
          throw new AppError(
            'ASSIGNMENT_OFFER_ALREADY_OPEN',
            409,
            'Bu iş için hâlâ yanıtlanmayı bekleyen bir atama teklifi var.',
          );
        }
        // A re-offer never resolves a request, so an open request can only
        // ever be CONTEXT, and the on-time OPEN guard above means the latest
        // offer is never a chain predecessor here.
        // RESCUE-004/A: a re-offer makes the reservation active again (the
        // newest offer stops being DECLINED/RELEASED). Under the same
        // user-first lock every scheduling writer takes, prove the original
        // interval is still free without counting this job; a conflict writes
        // nothing, including the overdue-offer close below. Only a row with a
        // real positive persisted interval released capacity; a legacy
        // START_ONLY row (start, no end) has no stored interval to acquire and
        // keeps its existing canonical-end offer policy.
        if (job.scheduledEndsAt !== null
          && hasValidPlannedInterval(job.type, job.scheduledAt, job.scheduledEndsAt)) {
          await tx.assertCalendarAvailability({
            organizationId: actor.organizationId,
            jobCardId,
            assignedUserId: job.assignedTo,
            startsAt: job.scheduledAt,
            endsAt: job.scheduledEndsAt,
            includeCalendarEvents: this.calendar.enabled,
          });
        }
        if (latest !== null && latest.state === 'OPEN') {
          const expired = await tx.closeAssignmentOffer({
            organizationId: actor.organizationId,
            jobCardId,
            offerId: latest.id,
            expectedState: 'OPEN',
            state: 'EXPIRED',
            closedAt: requestTime,
            closedBy: null,
            closeReason: null,
            closeText: null,
          });
          if (!expired) {
            throw new AppError(
              'ASSIGNMENT_OFFER_ALREADY_OPEN',
              409,
              'Bu iş için hâlâ yanıtlanmayı bekleyen bir atama teklifi var.',
            );
          }
          const expiredActivity = await tx.appendActivity({
            organizationId: actor.organizationId,
            jobCardId,
            actorId: actor.id,
            event: 'JOB_ASSIGNMENT_OFFER_EXPIRED',
            metadata: {
              offerId: latest.id,
              acceptanceDueAt: latest.acceptanceDueAt.toISOString(),
              supersededByReoffer: true,
            },
          });
          realtimeEvents.push(...await this.appendRealtimeForActivity(tx, {
            activity: expiredActivity,
            organizationId: actor.organizationId,
            jobCardId,
            jobType: job.type,
            actorUserId: actor.id,
            event: 'JOB_ASSIGNMENT_OFFER_EXPIRED',
            beforeAssigneeId: null,
            afterAssigneeId: job.assignedTo,
            customerId: job.customerId,
            // The acting manager is already recovering this job with the new
            // offer: the overdue close is history, not a fresh alarm.
            suppressNotifications: true,
          }));
        }
        const opened = await this.openAssignmentOffer(tx, {
          actor,
          job,
          openedReason: 'REOFFER',
          requestTime,
          direct: true,
          acknowledgement,
          recovery: buildRecoveryEvidence(recoverySnapshot, null),
        });
        if (opened === null) {
          throw new AppError(
            'INVALID_TRANSITION',
            409,
            'Bu iş için yeni bir atama teklifi oluşturulamadı.',
          );
        }
        const bumped = await tx.bumpVersion(
          actor.organizationId, jobCardId, input.expectedVersion,
        );
        if (!bumped) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        realtimeEvents.push(...opened.realtimeEvents);
        return {
          response: {
            jobCardId,
            offerId: opened.offer.id,
            acceptanceDueAt: opened.offer.acceptanceDueAt.toISOString(),
            urgentReason: opened.offer.urgentReason,
          } satisfies ReofferAssignmentReceipt,
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-012 (Q2): management confirms the time the Staff member proposed. The
   * job moves to the proposed interval **and is accepted for the proposing
   * Staff member** in one transaction — no second Staff acceptance.
   *
   * Idempotent like re-offer: `executeCriticalAction` over the request hash of
   * `jobCardId, expectedVersion, offerId`, assignee-before-job lock order.
   */
  async acceptAssignmentProposal(
    actor: JobCardActor,
    jobCardId: string,
    input: AcceptAssignmentProposalInput,
  ): Promise<AcceptAssignmentProposalReceipt> {
    assertCanAcceptAssignmentProposal(actor);
    if (!this.assignmentWindowEnabled()) {
      throw new AppError(
        'ASSIGNMENT_WINDOW_DISABLED',
        409,
        'Atama kabul penceresi etkin değil.',
      );
    }
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    const offerId = uuidString(input.offerId, 'offerId');
    const requestTime = this.now();
    const operationKey = `JOB_ASSIGNMENT_ACCEPT_PROPOSAL:${jobCardId}`;
    const notAvailable = () => new AppError(
      'ASSIGNMENT_PROPOSAL_NOT_AVAILABLE',
      409,
      'Onaylanacak bir zaman önerisi bulunmuyor.',
    );
    const result = await this.repository.executeCriticalAction<AcceptAssignmentProposalReceipt>(
      {
        organizationId: actor.organizationId,
        userId: actor.id,
        clientActionId,
        operationKey,
        requestHash: acceptAssignmentProposalRequestHash(
          jobCardId, input.expectedVersion, offerId,
        ),
      },
      async (tx) => {
        const snapshot = await tx.getJob(actor.organizationId, jobCardId);
        if (!snapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        // Assignee-before-JobCard lock order for every offer writer.
        const lockedAssignees = await this.lockUsersInOrder(
          tx, actor.organizationId, [snapshot.assignedTo],
        );
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (job.version !== input.expectedVersion) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        // JOB-012 preconditions: nothing is written unless the job is still
        // waiting, the named offer is the job's latest answer, it carries an
        // unconfirmed proposal for the current assignee, and that assignee is
        // still an active Staff member.
        if (job.status !== 'NEW'
          || !isAssignmentOfferJobType(job.type)
          || job.scheduledAt === null) {
          throw notAvailable();
        }
        const latest = await tx.getLatestAssignmentOffer(actor.organizationId, jobCardId);
        if (latest === null
          || latest.id !== offerId
          || (latest.state !== 'DECLINED' && latest.state !== 'RELEASED')
          || latest.proposedScheduledAt === null
          || latest.proposalAcceptedAt !== null
          || latest.assigneeUserId !== job.assignedTo) {
          throw notAvailable();
        }
        const proposer = lockedAssignees.get(job.assignedTo);
        if (!proposer || proposer.role !== 'STAFF' || !proposer.isActive) {
          throw notAvailable();
        }
        // RESCUE-005/C PRE-1 + 11 §3: one offer-ordering instant for the
        // confirmation, read under the JobCard lock like every other offer
        // opener. It equals `requestTime` unless the clock tied or regressed
        // against the answered offer, so the new ACCEPTED offer is always the
        // canonical latest. 11 §3 adds the staff answer as a floor: the
        // ordering instant may never precede `answeredOffer.closed_at`, or C1
        // history would show the proposal accepted before it was answered. The
        // answered offer's `proposal_accepted_at` and the new offer's
        // `opened_at` share it, which keeps the C1 verified successor link
        // (`s.opened_at = p.proposal_accepted_at`). The job's own business
        // instants below (accepted_at, schedule revision, early-start void,
        // proposal expiry) stay on `requestTime`.
        const answeredNotBefore = latest.closedAt !== null
          && latest.closedAt.valueOf() > requestTime.valueOf()
          ? latest.closedAt
          : requestTime;
        const acceptedAt = nextAssignmentOfferOpenedAt(answeredNotBefore, latest.openedAt);
        const proposedScheduledAt = latest.proposedScheduledAt.toISOString();
        if (isAssignmentProposalExpired(proposedScheduledAt, requestTime)) {
          throw new AppError(
            'ASSIGNMENT_PROPOSAL_EXPIRED',
            409,
            'Önerilen zaman geçti; işi yeniden planlayın.',
          );
        }
        const interval = assignmentProposedInterval(job, proposedScheduledAt);
        if (interval === null) throw notAvailable();
        // The same occupancy reader a management reschedule uses, excluding
        // this job: a conflict writes nothing.
        await tx.assertCalendarAvailability({
          organizationId: actor.organizationId,
          jobCardId,
          assignedUserId: job.assignedTo,
          startsAt: interval.startsAt.toISOString(),
          endsAt: interval.endsAt.toISOString(),
          includeCalendarEvents: this.calendar.enabled,
        });
        const realtimeEvents: RealtimeEventRecord[] = [];
        // Effect 1: the confirmed interval, exactly as a management reschedule
        // does — version +1 and the acceptance recorded for the proposer.
        const updated = await tx.transitionWithVersion({
          organizationId: actor.organizationId, jobCardId,
          expectedVersion: input.expectedVersion,
          command: 'ACCEPT_ASSIGNMENT', status: 'ACCEPTED',
          occurredAt: requestTime, actorId: actor.id,
          acceptedBy: job.assignedTo,
          schedule: {
            scheduledAt: interval.startsAt,
            scheduledEndsAt: interval.endsAt,
          },
        });
        if (!updated) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        await tx.appendScheduleRevision({
          organizationId: actor.organizationId, jobCardId,
          scheduledAt: updated.scheduledAt, scheduledEndsAt: updated.scheduledEndsAt,
          dueDate: updated.dueDate, source: 'RESCHEDULE', createdBy: actor.id,
          createdAt: requestTime,
        });
        await tx.voidEarlyStartAuthorizations({
          organizationId: actor.organizationId, jobCardId, voidedAt: requestTime,
          voidReason: 'RESCHEDULED',
        });
        if (this.calendar.enabled) {
          const scheduleChanged = updated.scheduledAt !== job.scheduledAt
            || updated.scheduledEndsAt !== job.scheduledEndsAt;
          await tx.synchronizeCalendarReminder({
            pushCancellationReason: scheduleChanged ? 'SCHEDULE_CHANGED' : undefined,
            organizationId: actor.organizationId,
            jobCardId,
            assignedUserId: updated.assignedTo,
            startsAt: updated.scheduledAt,
            endsAt: updated.scheduledEndsAt,
            version: updated.version,
            active: true,
            now: requestTime,
            reminderLeadMinutes: this.calendar.reminderLeadMinutes,
          });
        }
        const fieldsActivity = await tx.appendActivity({
          organizationId: actor.organizationId, jobCardId, actorId: actor.id,
          event: 'JOB_FIELDS_UPDATED',
          oldValue: {
            scheduledAt: job.scheduledAt,
            scheduledEndsAt: job.scheduledEndsAt,
          },
          newValue: {
            scheduledAt: updated.scheduledAt,
            scheduledEndsAt: updated.scheduledEndsAt,
          },
          metadata: { via: 'TIME_PROPOSAL', proposalOfferId: latest.id },
        });
        realtimeEvents.push(...await this.appendRealtimeForActivity(tx, {
          activity: fieldsActivity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_FIELDS_UPDATED', jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          calendarAffected: this.calendar.enabled,
          notifyCalendarRescheduled: this.calendar.enabled,
          customerId: updated.customerId,
        }));
        // Effect 2: the answered offer records the one-way confirmation.
        const confirmed = await tx.markAssignmentOfferProposalAccepted({
          organizationId: actor.organizationId,
          jobCardId,
          offerId: latest.id,
          proposalAcceptedAt: acceptedAt,
          proposalAcceptedBy: actor.id,
        });
        if (!confirmed) throw notAvailable();
        // Effect 3: the confirmation's own offer, already ACCEPTED because the
        // proposer accepted by proposing. No JOB_ASSIGNMENT_OFFER_OPENED fact
        // and no reminder/expiry: this offer is never answerable.
        const confirmedOffer = await tx.insertAssignmentOffer({
          organizationId: actor.organizationId,
          jobCardId,
          assigneeUserId: job.assignedTo,
          openedAt: acceptedAt,
          openedReason: 'PROPOSAL_ACCEPTED',
          openedBy: actor.id,
          assignmentHistoryId: null,
          acceptanceDueAt: computeAcceptanceDueAt(acceptedAt, interval.startsAt),
          urgentReason: null,
          ackCode: null,
          ackText: null,
          closeImmediately: {
            state: 'ACCEPTED',
            closedAt: acceptedAt,
            closedBy: job.assignedTo,
            closeReason: null,
          },
        });
        // Effect 4: the acceptance itself, attributed to management.
        const acceptedActivity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_ACCEPTED',
          clientActionId,
          oldValue: { status: job.status, version: job.version },
          newValue: { status: updated.status, version: updated.version },
          metadata: {
            via: 'TIME_PROPOSAL',
            offerId: confirmedOffer.id,
            proposalOfferId: latest.id,
            proposerId: job.assignedTo,
          },
        });
        realtimeEvents.push(...await this.appendRealtimeForActivity(tx, {
          activity: acceptedActivity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: 'JOB_ACCEPTED', jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          customerId: updated.customerId,
        }));
        return {
          response: {
            jobCardId,
            offerId: confirmedOffer.id,
            scheduledAt: updated.scheduledAt ?? interval.startsAt.toISOString(),
            scheduledEndsAt: updated.scheduledEndsAt ?? interval.endsAt.toISOString(),
          } satisfies AcceptAssignmentProposalReceipt,
          realtimeEvents,
        };
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    return result.response;
  }

  /**
   * JOB-010 release 2b §8: the management needs-action list. Management-only;
   * STAFF is rejected with 403 before the read. Deadlines are evaluated at
   * read time, so the list stays correct while the expiry worker is off.
   */
  async listAssignmentOffersNeedingAction(
    actor: JobCardActor,
    page: PageQuery,
  ): Promise<{
    items: NeedsActionAssignmentOfferItem[];
    total: number;
    limit: number;
    offset: number;
  }> {
    assertCanListAssignmentOffersNeedingAction(actor);
    const requestTime = this.now();
    const result = await this.repository.listAssignmentOffersNeedingAction({
      organizationId: actor.organizationId,
      requestTime,
      limit: page.limit,
      offset: page.offset,
    });
    return {
      items: result.items.map((item) => ({
        jobCardId: item.jobCardId,
        jobTitle: item.jobTitle,
        jobType: item.jobType,
        offerId: item.offerId,
        state: item.state,
        closeReason: item.closeReason,
        closeText: item.closeText,
        acceptanceDueAt: item.acceptanceDueAt.toISOString(),
        urgentReason: item.urgentReason,
        scheduledAt: item.scheduledAt?.toISOString() ?? null,
        proposedScheduledAt: item.proposedScheduledAt?.toISOString() ?? null,
        assignee: { id: item.assigneeId, name: item.assigneeName },
        customer: item.customerId === null
          ? null
          : { id: item.customerId, name: item.customerName ?? 'Belirtilmedi' },
        jobPath: `/jobs/${item.jobCardId}`,
      })),
      total: result.total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  /**
   * RESCUE-004/B: management preview of Staff who could take the job's stored
   * customer appointment. Read-only and preview-only — the version-checked
   * PATCH (or a later recovery command) remains authoritative. Only a
   * pre-start (`NEW` / `ACCEPTED`) planned on-site card with a positive stored
   * interval can be reassigned at that same appointment; anything else is
   * `409 JOB_NOT_EDITABLE`. Availability comes from the canonical occupancy
   * reader with the optional Calendar contribution and the RESCUE-004/A
   * released reservation. The current assignee is never a candidate.
   */
  async listRecoveryStaffCandidates(
    actor: JobCardActor,
    jobCardId: string,
    page: PageQuery,
  ): Promise<RecoveryStaffCandidatesResponse> {
    assertCanListRecoveryStaffCandidates(actor);
    const job = await this.repository.findJobCard(actor.organizationId, jobCardId);
    if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    const scheduledAt = job.scheduledAt;
    const scheduledEndsAt = job.scheduledEndsAt;
    if (!isOnSiteJobType(job.type)
      || (job.status !== 'NEW' && job.status !== 'ACCEPTED')
      || scheduledAt === null
      || scheduledEndsAt === null
      || !hasValidPlannedInterval(job.type, scheduledAt, scheduledEndsAt)) {
      throw new AppError(
        'JOB_NOT_EDITABLE',
        409,
        'Bu iş için sabit randevulu personel adayları listelenemez.',
      );
    }
    const candidates = await this.repository.listRecoveryStaffCandidates({
      organizationId: actor.organizationId,
      excludeUserId: job.assignedTo,
      startsAt: scheduledAt,
      endsAt: scheduledEndsAt,
      excludeJobCardId: job.id,
      includeCalendarEvents: this.calendar.enabled,
      limit: page.limit,
      offset: page.offset,
    });
    return {
      jobCardId: job.id,
      jobVersion: job.version,
      scheduledAt,
      scheduledEndsAt,
      items: candidates.items,
      limit: page.limit,
      offset: page.offset,
      hasMore: candidates.hasMore,
    };
  }

  /**
   * OVR-6 §6.2: jobs JOB-010 does not own whose planned start passed without an
   * acceptance. Read-time clock, oldest planned start first, management only.
   * The list itself is never quiet-hours gated; only the automatic alert is.
   */
  async listUnacceptedPastStart(
    actor: JobCardActor,
    page: PageQuery,
  ): Promise<{
    items: UnacceptedPastStartItem[];
    total: number;
    limit: number;
    offset: number;
  }> {
    assertCanListUnacceptedPastStart(actor);
    const requestTime = this.now();
    const result = await this.repository.listUnacceptedPastStart({
      organizationId: actor.organizationId,
      requestTime,
      limit: page.limit,
      offset: page.offset,
    });
    return {
      items: result.items.map((item) => ({
        jobCardId: item.jobCardId,
        title: item.jobTitle,
        type: item.jobType,
        jobPath: `/jobs/${item.jobCardId}`,
        assignee: { id: item.assigneeId, name: item.assigneeName, active: item.assigneeActive },
        scheduledAt: item.scheduledAt.toISOString(),
        elapsedSeconds: Math.max(
          0,
          Math.floor((requestTime.valueOf() - item.scheduledAt.valueOf()) / 1000),
        ),
        hasOpenChangeRequest: item.hasOpenChangeRequest,
      })),
      total: result.total,
      limit: page.limit,
      offset: page.offset,
    };
  }

  async acceptAssignment(actor: JobCardActor, jobCardId: string, input: LifecycleInput) {
    return this.runLifecycle(actor, jobCardId, this.lifecycleInput(input), {
      command: 'ACCEPT_ASSIGNMENT', operationKey: 'JOB_ACCEPT_ASSIGNMENT',
      target: 'ACCEPTED', event: 'JOB_ACCEPTED',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
    });
  }

  /**
   * JOB-010 release 2b (§5): the assigned Staff member hands the assignment
   * back before management acts. The job stays NEW and assigned; the offer is
   * closed DECLINED with the structured reason and its mandatory text.
   *
   * JOB-012: a `SCHEDULE_CONFLICT` answer also proposes the alternative time
   * management may confirm. Staff only propose; the customer time stays a
   * management power.
   */
  async declineAssignment(
    actor: JobCardActor,
    jobCardId: string,
    input: AssignmentOfferDecisionInput,
  ) {
    const assignmentReason = this.assignmentDecisionReason(input);
    return this.runLifecycle(actor, jobCardId, this.lifecycleInput(input), {
      command: 'DECLINE_ASSIGNMENT', operationKey: 'JOB_DECLINE_ASSIGNMENT',
      target: 'NEW', event: 'JOB_ASSIGNMENT_DECLINED',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
      assignmentReason,
    }).catch((caught) => {
      // A Staff calendar conflict is projected to the Staff-safe shape: the
      // conflict is the answering member's own calendar, never another's.
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    });
  }

  /**
   * JOB-010 release 2b (§5): the assigned Staff member releases an accepted
   * assignment before START. The LATE_START obligation of the pre-release
   * acceptance is materialized first, then the job returns to NEW and the
   * offer moves ACCEPTED -> RELEASED. JOB-012: a `SCHEDULE_CONFLICT` release
   * carries the same proposal as a decline.
   */
  async releaseAssignment(
    actor: JobCardActor,
    jobCardId: string,
    input: AssignmentOfferDecisionInput,
  ) {
    const assignmentReason = this.assignmentDecisionReason(input);
    return this.runLifecycle(actor, jobCardId, this.lifecycleInput(input), {
      command: 'RELEASE_ASSIGNMENT', operationKey: 'JOB_RELEASE_ASSIGNMENT',
      target: 'NEW', event: 'JOB_ASSIGNMENT_RELEASED',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
      assignmentReason,
    }).catch((caught) => {
      if (caught instanceof AppError) throw projectCalendarConflict(actor, caught);
      throw caught;
    });
  }

  /**
   * JOB-010 §5 + JOB-012 + RESCUE-002: the answer's structured reason, its
   * typed suggestion and its optional proposal, validated before the
   * reservation so nothing is written. A new-client answer may suggest any of
   * the five solutions; a time is required only with `RESCHEDULE_SELF` and
   * forbidden with every other suggestion. A legacy answer (no suggestion)
   * keeps the JOB-012 rule: only the original five reasons, with a time
   * required for `SCHEDULE_CONFLICT` and forbidden otherwise.
   */
  private assignmentDecisionReason(
    input: AssignmentOfferDecisionInput,
  ): {
    code: string;
    text: string;
    suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
    proposedScheduledAt: string | null;
  } {
    if (!(JOB_ASSIGNMENT_OFFER_DECLINE_REASON_CODES as readonly string[])
      .includes(input.reasonCode)) {
      throw validation('reasonCode');
    }
    const suggestedSolution = input.suggestedSolution === undefined
      || input.suggestedSolution === null
      ? null
      : input.suggestedSolution;
    if (suggestedSolution !== null
      && !(JOB_ASSIGNMENT_OFFER_SUGGESTED_SOLUTIONS as readonly string[])
        .includes(suggestedSolution)) {
      throw validation('suggestedSolution');
    }
    // The three RESCUE-002 reason codes exist only with a typed suggestion; a
    // legacy client cannot select them and have the server fabricate one.
    if (suggestedSolution === null
      && !(JOB_ASSIGNMENT_OFFER_LEGACY_DECLINE_REASON_CODES as readonly string[])
        .includes(input.reasonCode)) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Çözüm önerisi zorunludur.',
        { fieldErrors: { suggestedSolution: 'Çözüm önerisi zorunludur.' } },
      );
    }
    const hasProposedTime = input.proposedScheduledAt !== undefined
      && input.proposedScheduledAt !== null;
    // RESCUE-002: the "time only with RESCHEDULE_SELF" rule is decided before
    // instant parsing, so a malformed time sent with another suggestion still
    // gets the contract copy instead of a generic parse error. The legacy path
    // deliberately keeps its existing parse-first order below.
    if (suggestedSolution !== null
      && suggestedSolution !== 'RESCHEDULE_SELF'
      && hasProposedTime) {
      const message = 'Önerilen zaman yalnızca "Başka bir zamanda kendim yapabilirim" seçildiğinde verilebilir.';
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        message,
        { fieldErrors: { proposedScheduledAt: message } },
      );
    }
    const proposed = input.proposedScheduledAt === undefined
      || input.proposedScheduledAt === null
      ? null
      : isoInstant(input.proposedScheduledAt, 'proposedScheduledAt');
    const requirement = assignmentProposalRequirement({
      reasonCode: input.reasonCode,
      suggestedSolution,
    });
    if (requirement === 'REQUIRED' && proposed === null) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Önerilen zaman zorunludur.',
        { fieldErrors: { proposedScheduledAt: 'Önerilen zaman zorunludur.' } },
      );
    }
    if (requirement === 'FORBIDDEN' && proposed !== null) {
      // Only the legacy path can reach this now; the new-client path is
      // rejected above before parsing.
      const message = 'Önerilen zaman yalnızca plan çakışması nedeniyle verilebilir.';
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        message,
        { fieldErrors: { proposedScheduledAt: message } },
      );
    }
    return {
      code: input.reasonCode,
      text: requireLifecycleReason(input.reasonText, 'reasonText'),
      suggestedSolution,
      proposedScheduledAt: proposed,
    };
  }

  async start(
    actor: JobCardActor,
    jobCardId: string,
    input: StartInput,
    presentation?: { includeSubmitLocationCapability?: boolean },
  ) {
    const lifecycleInput = this.lifecycleInput(input);
    const definition: LifecycleDefinition = {
      command: 'START', operationKey: 'JOB_START', target: 'IN_PROGRESS', event: 'JOB_STARTED',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
    };
    assertStaffStartActor(actor);
    if (!this.geolocation.enabled) {
      return this.runLifecycle(actor, jobCardId, lifecycleInput, definition, undefined, undefined, presentation);
    }

    const capture = parseStartLocationCapture(input.locationCapture);
    const claim = this.intentClaim(actor, jobCardId, lifecycleInput.clientActionId, definition, lifecycleInput, capture);
    const completed = await this.repository.findCompletedLifecycleIntent<unknown>(claim);
    if (completed) {
      const receipt = decodeJobCardMutationReceipt(completed);
      return this.presentLifecycleReceipt(actor, receipt, presentation);
    }

    // #347 product decision: location is important but never workflow-blocking.
    // A valid UNAVAILABLE capture starts the job exactly like a captured one;
    // the unavailable envelope is persisted as JOB_STARTED evidence below.
    // 049: reserve BEFORE the provider call. The reservation commits and
    // releases the JobCard lock, so geocoder latency never holds it; the
    // claim hash covers only the pre-provider capture core, which the
    // normalizer keeps stable across provider resolution, so the same
    // claim finalizes below.
    const reserved = await this.repository.reserveLifecycleIntent<JobCardMutationReceipt>(
      claim,
      { jobCardId, ttlMs: this.intentTtlMs(),
        preflight: async (tx, jobs, reservedAt) => this.assertLifecycleReservation(
          tx, actor, jobs.get(jobCardId)!, definition, reservedAt,
        ),
      },
    );
    if (reserved.kind === 'replay') {
      const receipt = decodeJobCardMutationReceipt(reserved.response);
      return this.presentLifecycleReceipt(actor, receipt, presentation);
    }
    const resolvedCapture = await this.resolveActionLocation({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      capture,
      correlationId: lifecycleInput.clientActionId,
      // #347: location infrastructure must never prevent START. Quota-store
      // exceptions degrade to FAILED enrichment, exactly like advisory SUBMIT.
      softInfrastructureFailure: true,
    });
    return this.runLifecycle(actor, jobCardId, lifecycleInput, definition, { action: 'JOB_STARTED', capture: resolvedCapture }, {
      claim,
      reservation: reserved.reservation,
    }, presentation);
  }

  /**
   * PM contract §5: retrospective recording for an overdue, unstarted
   * `SALES_MEETING` backed by a current-cycle change request. Transitions the
   * card to `IN_PROGRESS`, sets `retrospective_recorded_at = reserved_at`,
   * keeps `started_at = NULL`, writes no `STARTED` fact or location, and
   * materializes + recovers `LATE_START` episode 1 at `reserved_at`.
   */
  async recordPastMeeting(
    actor: JobCardActor,
    jobCardId: string,
    input: JobCardRecordPastMeetingInput,
    presentation?: { includeSubmitLocationCapability?: boolean },
  ) {
    const lifecycleInput = this.lifecycleInput(input);
    const meetingAt = isoInstant(input.meetingAt, 'meetingAt');
    assertStaffStartActor(actor);
    const definition: LifecycleDefinition = {
      command: 'RECORD_PAST_MEETING',
      operationKey: 'JOB_RECORD_PAST_MEETING',
      target: 'IN_PROGRESS',
      event: 'JOB_PAST_MEETING_RECORDED',
      note: null,
      revisionReason: null,
      cancelReason: null,
      noteContext: null,
      meetingAt,
    };
    // Like START (#347/P2): the receipt replaces the screen state before a
    // same-screen SUBMIT, so it carries the reader-gated SUBMIT capability.
    return this.runLifecycle(
      actor, jobCardId, lifecycleInput, definition, undefined, undefined, presentation,
    );
  }

  private async assertPastMeetingRecordCommand(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    meetingAt: string,
    requestTime: Date,
  ): Promise<void> {
    if (actor.organizationId !== job.organizationId
      || actor.role !== 'STAFF'
      || actor.id !== job.assignedTo) {
      throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
    }
    const instants = await tx.getJobLifecycleInstants(actor.organizationId, job.id);
    const revision = await resolveGoverningRevision(tx, actor.organizationId, job.id);
    const offer = this.assignmentWindowEnabled()
      ? await tx.getLatestAssignmentOffer(actor.organizationId, job.id)
      : null;
    const changeRequests = await tx.listPastMeetingEligibilityChangeRequests(
      actor.organizationId, job.id,
    );
    const eligible = evaluatePastMeetingRecordEligibility(
      {
        assignmentWindowEnabled: this.assignmentWindowEnabled(),
        actor,
        job: {
          ...job,
          startedAt: instants.startedAt,
          retrospectiveRecordedAt: job.retrospectiveRecordedAt ?? null,
          acceptedAt: instants.acceptedAt,
          revisionEffectiveAt: revision?.createdAt ?? null,
          assignmentOffer: this.assignmentOfferSummary(offer),
        },
        changeRequests,
      },
      requestTime,
    );
    if (!eligible) {
      throw new AppError(
        'PAST_MEETING_RECORD_NOT_ELIGIBLE',
        409,
        'Geçmiş görüşme kaydı bu iş kartı için uygun değil.',
      );
    }
    if (!isRetrospectiveMeetingTimeValid(meetingAt, {
      acceptedAt: instants.acceptedAt,
      requestTime,
    })) {
      throw validation('meetingAt');
    }
  }

  async submitForApproval(
    actor: JobCardActor,
    jobCardId: string,
    input: SubmitInput,
    presentation?: LifecyclePresentation,
  ) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    const lifecycleInput = this.lifecycleInput(input);
    const definition: PairLifecycleDefinition = {
      command: 'SUBMIT_FOR_APPROVAL', operationKey: 'JOB_SUBMIT_FOR_APPROVAL',
      target: 'WAITING_APPROVAL', event: 'JOB_SUBMITTED_FOR_APPROVAL',
      meetingContractVersion: presentation?.meetingContractVersion,
      // Only a saved V2 declaration may stand on its own. Check the
      // authoritative card and declaration below, including on reservation.
      note: presentation?.meetingContractVersion === '2' && input.expectedSaleVersion === undefined
        ? optionalLifecycleNote(input.note) : requireSubmissionNote(input.note),
      revisionReason: null, cancelReason: null,
      noteContext: 'SUBMIT_FOR_APPROVAL',
      followUpProposal: input.followUpProposal,
    };
    const capture = this.geolocation.enabled && actor.role === 'STAFF'
      && input.locationCapture !== undefined
      ? parseActionLocationCapture(input.locationCapture)
      : undefined;
    return this.runPairCapableLifecycle(
      actor, jobCardId, lifecycleInput, definition, input.expectedSaleVersion, presentation, capture,
    );
  }

  async approve(actor: JobCardActor, jobCardId: string, input: ApproveInput, presentation?: LifecyclePresentation) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    const lifecycleInput = this.lifecycleInput(input);
    if (input.meetingDecision !== undefined && !['NON_ROUTINE_FOLLOW_UP', 'NON_ROUTINE_NO_FOLLOW_UP', 'ROUTINE_CONTINUE',
      'ROUTINE_CONTINUE_RESCHEDULED', 'ROUTINE_END_ACCEPTED', 'ROUTINE_END_REJECTED'].includes(input.meetingDecision)) throw validation('meetingDecision');
    if (input.meetingDecision === 'ROUTINE_END_ACCEPTED' && input.followUp !== undefined) throw validation('followUp');
    if (input.expectedVisitCycle !== undefined && (presentation?.meetingContractVersion !== '2'
      || !input.meetingSubmissionId || !input.meetingDecision?.startsWith('ROUTINE_'))) {
      throw validation('expectedVisitCycle');
    }
    if (input.releaseHeldSlot !== undefined && input.releaseHeldSlot !== true) throw validation('releaseHeldSlot');
    const definition: PairLifecycleDefinition = {
      ...(input.releaseHeldSlot ? { releaseHeldSlot: boundedTrimmedString(input.note, 'note', 1, 2000) } : {}),
      meetingSubmissionId: meetingTarget(input),
      meetingDecision: input.meetingDecision,
      meetingContractVersion: presentation?.meetingContractVersion,
      expectedVisitCycle: input.expectedVisitCycle === undefined ? undefined : parseCycleRef(input.expectedVisitCycle),
      command: 'APPROVE', operationKey: 'JOB_APPROVE', target: 'COMPLETED', event: 'JOB_APPROVED',
      note: optionalLifecycleNote(input.note), revisionReason: null, cancelReason: null,
      noteContext: 'APPROVE',
      approveFollowUp: input.followUp,
      fieldVerification: parseFieldVerification(input.fieldVerification),
      // SALE-002 §5.1: syntax first (strict allowlist, reused parsers), before
      // the intent claim and the hash. Absent = no delivery; null is invalid.
      ...(input.delivery === undefined
        ? {}
        : { saleDelivery: parseSaleApprovalDelivery(input.delivery) }),
    };
    return this.runPairCapableLifecycle(actor, jobCardId, lifecycleInput, definition, input.expectedSaleVersion, presentation);
  }

  async requestRevision(actor: JobCardActor, jobCardId: string, input: RevisionInput, presentation?: LifecyclePresentation) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    // OVR-5b §3.1: syntax first, before the intent claim and the hash.
    const correctionDueAt = revisionCorrectionDueAt(input);
    const lifecycleInput = this.lifecycleInput(input);
    const definition: PairLifecycleDefinition = {
      meetingSubmissionId: meetingTarget(input),
      meetingContractVersion: presentation?.meetingContractVersion,
      command: 'REQUEST_REVISION', operationKey: 'JOB_REQUEST_REVISION', target: 'REVISION_REQUESTED',
      event: 'JOB_REVISION_REQUESTED', note: null,
      revisionReason: lifecycleReason(input.revisionReason, 'revisionReason'), cancelReason: null,
      noteContext: 'REQUEST_REVISION',
      ...(correctionDueAt === undefined ? {} : { correctionDueAt }),
    };
    return this.runPairCapableLifecycle(actor, jobCardId, lifecycleInput, definition, input.expectedSaleVersion, presentation);
  }

  async withdrawFromApproval(actor: JobCardActor, jobCardId: string, input: PairLifecycleInput, presentation?: LifecyclePresentation) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    const lifecycleInput = this.lifecycleInput(input);
    const definition: PairLifecycleDefinition = {
      meetingSubmissionId: meetingTarget(input),
      meetingContractVersion: presentation?.meetingContractVersion,
      command: 'WITHDRAW_FROM_APPROVAL', operationKey: 'JOB_WITHDRAW_FROM_APPROVAL',
      target: 'IN_PROGRESS', event: 'JOB_APPROVAL_WITHDRAWN',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
    };
    return this.runPairCapableLifecycle(actor, jobCardId, lifecycleInput, definition, input.expectedSaleVersion, presentation);
  }

  async resume(actor: JobCardActor, jobCardId: string, input: PairLifecycleInput) {
    const lifecycleInput = this.lifecycleInput(input);
    const definition: PairLifecycleDefinition = {
      command: 'RESUME', operationKey: 'JOB_RESUME', target: 'IN_PROGRESS', event: 'JOB_RESUMED',
      note: null, revisionReason: null, cancelReason: null,
      noteContext: null,
    };
    return this.runPairCapableLifecycle(actor, jobCardId, lifecycleInput, definition, input.expectedSaleVersion);
  }

  async cancel(actor: JobCardActor, jobCardId: string, input: CancelInput, presentation?: LifecyclePresentation) {
    parseMeetingContractVersion(presentation?.meetingContractVersion);
    if (input.expectedVisitCycle !== undefined && presentation?.meetingContractVersion !== '2') {
      throw validation('expectedVisitCycle');
    }
    return this.runLifecycle(actor, jobCardId, this.lifecycleInput(input), {
      meetingSubmissionId: meetingTarget(input),
      expectedVisitCycle: input.expectedVisitCycle === undefined ? undefined : parseCycleRef(input.expectedVisitCycle),
      meetingContractVersion: presentation?.meetingContractVersion,
      command: 'CANCEL', operationKey: 'JOB_CANCEL', target: 'CANCELLED', event: 'JOB_CANCELLED',
      note: null, revisionReason: null,
      cancelReason: lifecycleReason(input.cancelReason, 'cancelReason'),
      noteContext: 'CANCEL',
      cancelContinuity: parseFollowUpCancelContinuity(input.followUpContinuity),
    }, undefined, undefined, presentation);
  }

  private lifecycleInput(input: LifecycleInput) {
    const clientActionId = requireActionId(input.clientActionId);
    if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw validation('expectedVersion');
    }
    return { clientActionId, expectedVersion: input.expectedVersion };
  }

  private async readSubmissionPreference(tx: JobCardTransaction, job: JobCard,
    submission: Awaited<ReturnType<typeof validateSubmission>>) {
    const signature = submission.meetingDetails?.confirmation?.signature;
    return signature && submission.meetingProof?.canonicalInput && !submission.meetingProof.fixedAt
      ? await tx.submissionPreference?.(job, signature) ?? null : null;
  }

  private async submissionProposal(tx: JobCardTransaction, actor: JobCardActor, job: JobCard,
    requestTime: Date, lockedAssignees: ReadonlyMap<string, JobCardAssignee>,
    submission: Awaited<ReturnType<typeof validateSubmission>>, definition: LifecycleDefinition) {
    this.assertMeetingContract(submission, definition);
    const supplied = definition.followUpProposal;
    const submissionMeetingDetails = submission.meetingDetails;
    let proposalInput = meetingProposalInput(job, submissionMeetingDetails, supplied, submission.meetingProof);
    const timePreference = await this.readSubmissionPreference(tx, job, submission);
    if (timePreference) {
      proposalInput = {
        scheduledAt: timePreference.selectedAt, type: 'SALES_MEETING', assignedTo: job.assignedTo,
        followUpInstructions: supplied?.followUpInstructions ?? defaultFollowUpInstructions(job.title),
      };
    }
    const followUpRequired = submission.readiness.draftReadiness
      ? Boolean(submission.meetingProof?.canonicalInput)
      : requiresMandatoryFollowUpProposal({ ...job, ...submissionMeetingDetails });
    if (!followUpRequired && proposalInput !== undefined) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Bu iş türü için takip işi planı desteklenmiyor.',
      );
    }
    let persistedProposal: {
      scheduledAt: Date;
      type: JobCardType;
      assignedTo: string;
      instructions: string;
      origin: FollowUpProposalOrigin;
      proposedBy: string | null;
    } | null = null;
    if (followUpRequired) {
      const autoScheduled = proposalInput?.scheduledAt === undefined;
      const proposal = autoScheduled
        ? await this.autoScheduleFollowUpProposal(
          tx,
          actor,
          job,
          requestTime,
          submissionMeetingDetails?.meetingAt ?? null,
          false,
          proposalInput,
          undefined,
          lockedAssignees,
          {
            outcome: submissionMeetingDetails?.outcome ?? null,
            nextFollowUpAt: submissionMeetingDetails?.nextFollowUpAt ?? null,
          },
        )
        : await this.validateFollowUpProposal(
          actor,
          job,
          proposalInput,
          requestTime,
          lockedAssignees,
          {
            followUpRequired,
            meetingAt: submissionMeetingDetails?.meetingAt ?? null,
          },
        );
      if (timePreference) {
        await this.assertPreferenceAvailable(tx, actor, proposal.assignedTo, timePreference.selectedAt);
      } else if (submission.meetingProof?.fixedAt) {
        const startsAt = proposal.scheduledAt.toISOString();
        await tx.assertCalendarAvailability({
          organizationId: actor.organizationId, jobCardId: job.id, assignedUserId: proposal.assignedTo,
          startsAt, endsAt: canonicalScheduledEnd('SALES_MEETING', startsAt)!,
          includeCalendarEvents: this.calendar.enabled,
        });
      }
      persistedProposal = {
        scheduledAt: new Date(proposal.scheduledAt),
        type: proposal.type,
        assignedTo: proposal.assignedTo,
        instructions: proposal.followUpInstructions,
        origin: autoScheduled || timePreference?.reason === null ? 'SYSTEM' : 'STAFF_ADJUSTED',
        proposedBy: actor.id,
      };
    }
    return { persistedProposal, timePreference };
  }

  private assertMeetingContract(result: Awaited<ReturnType<typeof validateSubmission>>,
    definition: LifecycleDefinition) {
    const details = result.meetingDetails;
    // A classified legacy meeting can also create a snapshot. Pause all
    // new ENG history without affecting the unclassified legacy pipeline.
    if (result.meetingProof && !this.repository.draftWritesEnabled) {
      throw new AppError('MEETING_NOT_READY', 409, 'Yeni görüşme gönderimleri durduruldu.');
    }
    if (!details?.draft) {
      if (definition.note === null) requireSubmissionNote(undefined);
      return;
    }
    const version = parseMeetingContractVersion(definition.meetingContractVersion);
    if (version === 1) {
      assertV1Representable({ ...details.draft, detailFormat: 1,
        declarationEngagementKind: details.declarationEngagementKind ?? null },
      details, details.declarationEngagementKind ?? null);
    }
  }

  private async preflightMeeting(tx: JobCardTransaction, actor: JobCardActor, job: JobCard,
    definition: LifecycleDefinition, instant: Date) {
    if (tx.meetingSource && job.type === 'SALES_MEETING' && definition.command === 'SUBMIT_FOR_APPROVAL') {
      const result = await validateSubmission(tx, actor, job, instant);
      this.assertMeetingContract(result, definition);
      meetingProposalInput(job, result.meetingDetails, definition.followUpProposal, result.meetingProof);
      await this.readSubmissionPreference(tx, job, result);
    }
  }

  private async assertLifecycleReservation(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    definition: LifecycleDefinition,
    reservedAt: Date,
  ): Promise<void> {
    if (definition.command === 'START') assertStaffStartActor(actor);
    if (definition.command === 'RECORD_PAST_MEETING') {
      await this.assertPastMeetingRecordCommand(tx, actor, job, definition.meetingAt!, reservedAt);
      return;
    }
    // JOB-010 release 2b: the offer state is read under the same JobCard lock
    // and passed to the policy so the answer commands exist only in the
    // window, then checked against the deadline (preflight).
    const offer = await this.assertAssignmentOfferCommand(
      tx, actor, job, definition.command, reservedAt,
    );
    assertCanTransition(
      actor,
      { ...job, assignmentOffer: this.assignmentOfferSummary(offer) },
      definition.command,
      definition.revisionReason ?? definition.cancelReason ?? undefined,
      reservedAt,
      { assignmentWindowEnabled: this.assignmentWindowEnabled() },
    );
    await this.preflightMeeting(tx, actor, job, definition, reservedAt);
    if (definition.command === 'START') assertPlannedIntervalForStart(job);
    if (definition.command === 'CANCEL') {
      if (this.repository.withMeetingSnapshot && job.engagementKind === 'FOLLOW_UP') {
        assertCurrentVisitActor(actor, await tx.getAssignee(actor.organizationId, actor.id));
      }
      assertFollowUpCancelContinuity(job, definition.cancelContinuity ?? null, reservedAt);
    }
    // OVR-5b §3.1: the correction-deadline bound is checked against the
    // reservation instant here and again in finalize against the same
    // reserved_at. Skipped when the job has no original submission deadline.
    if (definition.correctionDueAt !== undefined) {
      await this.assertCorrectionDeadlineBounds(tx, job, definition.correctionDueAt, reservedAt);
    }
    assertProposalInFuture(definition.assignmentReason?.proposedScheduledAt ?? null, reservedAt);
  }

  private async runPairCapableLifecycle(
    actor: JobCardActor,
    jobCardId: string,
    input: { clientActionId: string; expectedVersion: number },
    definition: PairLifecycleDefinition,
    expectedSaleVersionInput: unknown,
    presentation?: LifecyclePresentation,
    capture?: ActionLocationCapture,
  ) {
    const expectedSaleVersion = this.expectedSaleVersionValue(expectedSaleVersionInput);
    const singleClaim = this.intentClaim(actor, jobCardId, input.clientActionId, definition, input, capture);
    const pairKey = `${PAIR_OPERATION_KEYS[definition.command]}:${jobCardId}`;
    const findReplay = () => this.findPairCapableReplay(
      actor, jobCardId, input, definition, singleClaim, pairKey, expectedSaleVersion, capture,
    );
    const replay = await findReplay();
    if (replay) return this.presentLifecycleReceipt(actor, replay, presentation);

    try {
      const plan = await this.resolvePairPlan(actor, jobCardId, definition.command, expectedSaleVersion);
      if (definition.command === 'SUBMIT_FOR_APPROVAL' && definition.note === null
        && (plan.kind === 'pair' || plan.cardType !== 'SALES_MEETING')) {
        requireSubmissionNote(undefined);
      }
      if (plan.kind === 'pair') {
        return await this.runPairLifecycle(actor, plan, input, definition, presentation, capture);
      }
      if (definition.saleDelivery !== undefined && plan.cardType !== 'SALE') {
        throw saleApprovalDeliveryNotAllowed();
      }
    } catch (error) {
      // A concurrent completion can change the route or its participant
      // between the initial lookup and reservation.
      if (!(error instanceof AppError) || !this.isPairRoutingConflict(error)) throw error;
      const completed = await findReplay();
      if (completed) return this.presentLifecycleReceipt(actor, completed, presentation);
      throw error;
    }
    if (capture === undefined) {
      return this.runLifecycle(actor, jobCardId, input, definition, undefined, undefined, presentation);
    }

    // Geolocation for a single submit runs after reservation so an exact
    // retry can recover the receipt without making another provider call.
    const reserved = await this.repository.reserveLifecycleIntent<JobCardMutationReceipt>(
      singleClaim,
      { jobCardId, ttlMs: this.intentTtlMs(),
        preflight: async (tx, jobs, reservedAt) => this.assertLifecycleReservation(
          tx, actor, jobs.get(jobCardId)!, definition, reservedAt,
        ),
      },
    );
    if (reserved.kind === 'replay') {
      return this.presentLifecycleReceipt(actor, decodeJobCardMutationReceipt(reserved.response), presentation);
    }
    const resolvedCapture = await this.resolveSubmitLocation(actor, input.clientActionId, capture);
    return this.runLifecycle(
      actor, jobCardId, input, definition, { action: 'JOB_SUBMITTED_FOR_APPROVAL', capture: resolvedCapture },
      { claim: singleClaim, reservation: reserved.reservation }, presentation,
    );
  }

  private isPairRoutingConflict(error: AppError): boolean {
    return error.code === 'CLIENT_ACTION_REUSED'
      || error.code === 'SALE_PAIR_STATE_CONFLICT'
      || error.code === 'VALIDATION_ERROR'
      || error.code.endsWith('_VIA_VISIT_REQUIRED');
  }

  private resolveSubmitLocation(actor: JobCardActor, clientActionId: string, capture: ActionLocationCapture) {
    return this.resolveActionLocation({
      organizationId: actor.organizationId,
      actorUserId: actor.id,
      capture,
      correlationId: clientActionId,
      softInfrastructureFailure: true,
    });
  }

  private async findPairCapableReplay(
    actor: JobCardActor,
    jobCardId: string,
    input: { clientActionId: string; expectedVersion: number },
    definition: PairLifecycleDefinition,
    singleClaim: LifecycleIntentClaim,
    pairKey: string,
    expectedSaleVersion: number | undefined,
    capture?: ActionLocationCapture,
  ) {
    const identities = await this.repository.findLifecycleActionIdentities(
      singleClaim, singleClaim.operationKey, pairKey,
    );
    const [identity] = identities;
    if (identity === undefined) return null;

    const job = await this.repository.findJobCard(actor.organizationId, jobCardId);
    if (!job || (actor.role === 'STAFF' && job.assignedTo !== actor.id)) {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
    const paired = identity.operationKey === pairKey;
    if (identities.length > 1 || paired !== (expectedSaleVersion !== undefined)) {
      throw clientActionReused();
    }

    let claim = singleClaim;
    if (expectedSaleVersion !== undefined) {
      if (identity.participantId === null) invariantViolation();
      claim = this.pairIntentClaim(actor, jobCardId, identity.participantId, expectedSaleVersion, input, definition, capture);
    }
    assertCriticalActionRequestHash(claim.requestHash, identity.requestHash);
    if (identity.receipt === null && identity.schemaRetry && definition.command === 'SUBMIT_FOR_APPROVAL') {
      // Re-enter normal routing and preflight with the verified identity.
      return null;
    }
    let response = identity.receipt;
    if (response === null) {
      // 049 arbitrates a known pending/failed identity under its original
      // locks. It may have finished since the read, so use its receipt check.
      const reserved = await this.repository.reserveLifecycleIntent<JobCardMutationReceipt>(claim, {
        jobCardId,
        ttlMs: this.intentTtlMs(),
        ...(identity.participantId !== null && expectedSaleVersion !== undefined ? {
          additionalJobCardIds: [identity.participantId],
          expectedVersions: { [identity.participantId]: expectedSaleVersion },
        } : {}),
        replayOnly: true,
        preflight: async () => invariantViolation(), // A recorded attempt cannot become a new one.
      });
      if (reserved.kind !== 'replay') invariantViolation();
      response = reserved.response;
    }
    const receipt = decodeJobCardMutationReceipt(response);
    if (receipt.jobCardId !== jobCardId
      || (paired && receipt.linkedSaleJobCardId !== null
        && receipt.linkedSaleJobCardId !== identity.participantId)) {
      invariantViolation();
    }
    return receipt;
  }

  /**
   * SALE-002 §4.2: decide whether this command is a coordinated pair command,
   * a redirected single-card sale command, or an independent single-card
   * command. Planning only (unlocked); the reservation and the finalization
   * re-read every row under the sorted JobCard locks.
   */
  private async resolvePairPlan(
    actor: JobCardActor,
    jobCardId: string,
    command: SalePairCommand,
    expectedSaleVersion: number | undefined,
  ): Promise<PairPlan> {
    const pair = await this.repository.getLifecyclePair(actor.organizationId, jobCardId);
    if (!pair) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    const card: LifecyclePairSide = {
      id: pair.cardId,
      status: pair.cardStatus,
      version: pair.cardVersion,
      assignedTo: pair.cardAssignedTo,
    };
    if (pair.cardType === 'SALE') {
      // §4.2: the sale card is never the pair anchor. A live, coupled source
      // redirects the command to the visit. The guard only replaces a command
      // that could otherwise execute: a terminal sale keeps the truthful
      // INVALID_TRANSITION, and a terminal source, a standalone sale or a
      // decoupled legacy pair keep the independent lifecycle.
      const visit = pair.visit;
      if (visit !== null && isLivePairSource(visit.status)
        && isPairOwnedTogether(visit, card)
        && !isTerminalJobStatus(card.status)
        && redirectsSaleCommand(command, visit.status)) {
        throw salePairRedirect({
          command, visitId: visit.id, saleId: card.id, saleStatus: card.status,
        });
      }
      if (expectedSaleVersion !== undefined) throw noCoordinatedPair();
      return { kind: 'single', cardType: pair.cardType };
    }
    const sale = pair.sale;
    const coordinated = pair.cardType === 'SALES_MEETING' && sale !== null
      && isPairOwnedTogether(card, sale)
      && this.pairVisitCommandStatus(command) === card.status;
    if (!coordinated) {
      if (expectedSaleVersion !== undefined) throw noCoordinatedPair();
      return { kind: 'single', cardType: pair.cardType };
    }
    if (expectedSaleVersion === undefined) throw expectedSaleVersionRequired();
    return {
      kind: 'pair', command, visit: card, sale, expectedSaleVersion,
    };
  }

  /** §4.3: the visit status each pair command owns. */
  private pairVisitCommandStatus(command: SalePairCommand): JobCardStatus {
    return command === 'SUBMIT_FOR_APPROVAL' ? 'IN_PROGRESS'
      : command === 'RESUME' ? 'REVISION_REQUESTED'
        : 'WAITING_APPROVAL';
  }

  private expectedSaleVersionValue(value: unknown): number | undefined {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw validation('expectedSaleVersion');
    }
    return value;
  }

  /**
   * SALE-002 §4.6: reservation preflight for a pair. Runs with BOTH rows
   * locked, so the visit's transition/offer/deadline state and the sale's
   * transition/offer state are validated in one place without extra locks.
   */
  private async assertPairReservation(
    tx: JobCardTransaction,
    actor: JobCardActor,
    jobs: ReadonlyMap<string, JobCard>,
    plan: Extract<PairPlan, { kind: 'pair' }>,
    definition: LifecycleDefinition,
    reservedAt: Date,
  ): Promise<void> {
    const visit = jobs.get(plan.visit.id);
    const sale = jobs.get(plan.sale.id);
    if (!visit || !sale) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    await this.assertPairPolicy(tx, actor, visit, sale, definition, reservedAt);
  }

  /**
   * The pair policy itself, with both rows already locked. Called by the
   * reservation preflight and again by the finalize work callback, so a stale
   * view is always a 409 and writes nothing.
   */
  private async assertPairPolicy(
    tx: JobCardTransaction,
    actor: JobCardActor,
    visit: JobCard,
    sale: JobCard,
    definition: LifecycleDefinition,
    instant: Date,
  ): Promise<void> {
    // The ownership invariant cannot be created after S2, so a divergence here
    // can only mean a concurrent reassignment: fail closed like any stale view.
    if (!isPairOwnedTogether(visit, sale)) {
      throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
    }
    const reason = definition.revisionReason ?? definition.cancelReason ?? undefined;
    const flags = { assignmentWindowEnabled: this.assignmentWindowEnabled() };
    const visitOffer = await this.assertAssignmentOfferCommand(
      tx, actor, visit, definition.command, instant,
    );
    assertCanTransition(
      actor,
      { ...visit, assignmentOffer: this.assignmentOfferSummary(visitOffer) },
      definition.command, reason, instant, flags,
    );
    if (definition.saleDelivery !== undefined && sale.status !== 'WAITING_APPROVAL') {
      // §5.1: a legacy visit approval that does not complete the sale offers no
      // delivery; the sale's own later approval has that chance.
      throw saleApprovalDeliveryNotAllowed();
    }
    if (definition.command === 'SUBMIT_FOR_APPROVAL') {
      await this.preflightMeeting(tx, actor, visit, definition, instant);
      // §4.3 step 3: the sale must be submittable by itself. A sale that still
      // needs a single-card command gets that exact next action, never a
      // silent split submission.
      if (sale.status === 'NEW') {
        throw salePairStateConflict({
          visitId: visit.id, saleId: sale.id, saleStatus: sale.status,
          allowedSaleCommand: 'ACCEPT_ASSIGNMENT',
        });
      }
      if (sale.status === 'REVISION_REQUESTED') {
        throw salePairStateConflict({
          visitId: visit.id, saleId: sale.id, saleStatus: sale.status,
          allowedSaleCommand: 'RESUME',
        });
      }
      if (sale.status === 'ACCEPTED' || sale.status === 'IN_PROGRESS') {
        const saleOffer = await this.assertAssignmentOfferCommand(
          tx, actor, sale, definition.command, instant,
        );
        assertCanTransition(
          actor,
          { ...sale, assignmentOffer: this.assignmentOfferSummary(saleOffer) },
          definition.command, reason, instant, flags,
        );
      }
    } else if (definition.command === 'RESUME') {
      if (sale.status === 'REVISION_REQUESTED') {
        assertCanTransition(actor, sale, definition.command, reason, instant, flags);
      }
    } else if (sale.status === 'WAITING_APPROVAL') {
      // §4.3: approve/revision/withdraw move the sale only while it is
      // WAITING_APPROVAL; a legacy card in another state is left untouched.
      assertCanTransition(actor, sale, definition.command, reason, instant, flags);
    }
    if (definition.command === 'REQUEST_REVISION' && definition.correctionDueAt !== undefined) {
      await this.assertCorrectionDeadlineBounds(tx, visit, definition.correctionDueAt, instant);
    }
  }

  private pairIntentClaim(
    actor: JobCardActor,
    visitId: string,
    saleId: string,
    saleExpectedVersion: number,
    input: { clientActionId: string; expectedVersion: number },
    definition: PairLifecycleDefinition,
    capture?: LifecycleLocationCapture,
  ): LifecycleIntentClaim {
    const pairOperation = PAIR_OPERATION_KEYS[definition.command];
    return {
      organizationId: actor.organizationId,
      userId: actor.id,
      clientActionId: input.clientActionId,
      // §4.5: the visit is the receipt anchor; the sale owns a participant
      // reservation derived from this key.
      operationKey: `${pairOperation}:${visitId}`,
      command: definition.command,
      expectedVersion: input.expectedVersion,
      ...approvalIdentity(salePairLifecycleRequestHash({
        pairOperation,
        visitId,
        visitExpectedVersion: input.expectedVersion,
        saleId,
        saleExpectedVersion,
        note: definition.note,
        revisionReason: definition.revisionReason,
        followUpProposal: definition.followUpProposal ?? null,
        approveFollowUp: definition.approveFollowUp ?? null,
        locationCapture: capture ?? null,
        correctionDueAt: definition.correctionDueAt ?? null,
        delivery: definition.saleDelivery ?? null,
      }), definition.releaseHeldSlot, definition.fieldVerification, definition),
    };
  }

  /**
   * SALE-002 §4.3/§4.6: one pair command = one transaction, two intents and
   * two JobCard row locks. The visit is the receipt anchor; the sale is the
   * participant. A replay returns the stored anchor receipt and publishes
   * nothing.
   */
  private async runPairLifecycle(
    actor: JobCardActor,
    plan: Extract<PairPlan, { kind: 'pair' }>,
    input: { clientActionId: string; expectedVersion: number },
    definition: PairLifecycleDefinition,
    presentation?: LifecyclePresentation,
    capture?: ActionLocationCapture,
  ) {
    const visitId = plan.visit.id;
    const saleId = plan.sale.id;
    const claim = this.pairIntentClaim(
      actor, visitId, saleId, plan.expectedSaleVersion, input,
      definition, capture,
    );
    const reserved = await this.repository.reserveLifecycleIntent<JobCardMutationReceipt>(
      claim,
      {
        jobCardId: visitId,
        // §4.6: both cards are locked (sorted) and reserved together.
        additionalJobCardIds: [saleId],
        expectedVersions: { [saleId]: plan.expectedSaleVersion },
        ttlMs: this.intentTtlMs(),
        preflight: async (tx, jobs, reservedAt) =>
          this.assertPairReservation(tx, actor, jobs, plan, definition, reservedAt),
      },
    );
    if (reserved.kind === 'replay') {
      const receipt = decodeJobCardMutationReceipt(reserved.response);
      return this.presentLifecycleReceipt(actor, receipt, presentation);
    }
    // Advisory SUBMIT geolocation runs only for the reservation winner and
    // never holds the JobCard locks while calling the provider.
    const actionLocation = capture === undefined ? undefined : {
      action: 'JOB_SUBMITTED_FOR_APPROVAL' as const,
      capture: await this.resolveSubmitLocation(actor, input.clientActionId, capture),
    };
    const requestTime = reserved.reservation.reservedAt;
    let lockedAssignees = new Map<string, JobCardAssignee>();
    // The visit's unlocked pre-lock snapshot decides the users-first locks; the
    // finalize transaction re-proves it under the sorted JobCard locks.
    let lockedVisitSnapshot: JobCard | null = null;
    const context: PairLifecycleContext = {
      callbackBaseHash: claim.callbackBaseHash,
      actor, plan, definition, requestTime,
      clientActionId: input.clientActionId,
      expectedVersion: input.expectedVersion,
      ...(actionLocation ? { actionLocation } : {}),
    };
    const result = await this.repository.finalizeLifecycleIntent<JobCardMutationReceipt>(
      claim,
      reserved.reservation,
      async (tx) => this.applyPairLifecycle(tx, context, {
        lockedAssignees: () => lockedAssignees,
        lockedVisitSnapshot: () => lockedVisitSnapshot,
      }),
      {
        jobCardId: visitId,
        jobCardIds: [visitId, saleId],
        lockUsers: async (tx) => {
          lockedAssignees = new Map<string, JobCardAssignee>();
          const jobSnapshot = await tx.getJob(actor.organizationId, visitId);
          if (!jobSnapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
          lockedVisitSnapshot = jobSnapshot;
          const mayScheduleFollowUp = definition.command === 'SUBMIT_FOR_APPROVAL'
            || definition.command === 'APPROVE';
          const mayWriteTransitionNote = definition.noteContext !== null
            && (definition.note ?? definition.revisionReason ?? definition.cancelReason) !== null;
          const userIds: Array<string | null | undefined> = [
            ...(mayWriteTransitionNote || tx.meetingSource ? [actor.id] : []),
          ];
          if (mayScheduleFollowUp) {
            const needsSchedulingUserLocks = jobSnapshot.type === 'SALES_MEETING'
              || jobSnapshot.followUpProposedAssignee !== null
              || definition.followUpProposal?.assignedTo !== undefined
              || definition.approveFollowUp?.assignedTo !== undefined;
            if (needsSchedulingUserLocks) {
              userIds.push(
                jobSnapshot.assignedTo,
                jobSnapshot.followUpProposedAssignee,
                definition.followUpProposal?.assignedTo,
                definition.approveFollowUp?.assignedTo,
              );
            }
          }
          if (definition.command === 'APPROVE' && definition.saleDelivery) {
            // §5.2: the delivery assignee joins the sorted users-first lock set
            // (the pair's sale assignee when the body names none).
            userIds.push(definition.saleDelivery.assignedTo ?? plan.sale.assignedTo);
          }
          lockedAssignees = await this.lockUsersForLifecycle(
            tx, actor.organizationId, userIds,
            definition.command === 'APPROVE' ? actor.id : undefined,
          );
        },
        // §4.6: the pair's customer lock is taken BEFORE both JobCard rows, so
        // a pair approval and a single visit approval of the same customer can
        // never form a `customers -> job_cards` / `job_cards -> customers`
        // cycle; S3 adds the delivery products to the same phase.
        lockReferences: async (tx) => this.lockApprovalReferences(
          tx, actor, definition, lockedVisitSnapshot?.customerId ?? null,
        ),
      },
    );
    if (result.kind === 'processing') {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    const receipt = decodeJobCardMutationReceipt(result.response);
    return this.presentLifecycleReceipt(actor, receipt, presentation);
  }

  /** §4.6 work-callback re-validation: both rows, every invariant, no writes on doubt. */
  private async lockPairForWork(
    tx: JobCardTransaction,
    context: PairLifecycleContext,
    snapshots: {
      lockedAssignees: () => ReadonlyMap<string, JobCardAssignee>;
      lockedVisitSnapshot: () => JobCard | null;
    },
  ): Promise<{ visit: JobCard; sale: JobCard }> {
    void snapshots.lockedAssignees;
    const { actor, plan, expectedVersion } = context;
    const visit = await tx.getJobForUpdate(actor.organizationId, plan.visit.id);
    const sale = await tx.getJobForUpdate(actor.organizationId, plan.sale.id);
    if (!visit || !sale) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    if (visit.version !== expectedVersion || sale.version !== plan.expectedSaleVersion) {
      throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
    }
    const preLock = snapshots.lockedVisitSnapshot();
    if (visit.assignedTo !== plan.visit.assignedTo || sale.assignedTo !== plan.sale.assignedTo
      || (preLock !== null
        && (visit.assignedTo !== preLock.assignedTo
          || visit.followUpProposedAssignee !== preLock.followUpProposedAssignee))) {
      throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
    }
    // §4.6: the linked sale must still be the one the identity names and must
    // still be active; §4.2: the pair cannot span customers.
    const linked = await tx.getActiveSaleForVisit(actor.organizationId, visit.id, true);
    if (!linked || linked.id !== sale.id
      || visit.type !== 'SALES_MEETING' || sale.type !== 'SALE') {
      throw new AppError('INVARIANT_VIOLATION', 500, 'Ziyaret ve satış çifti tutarsız.');
    }
    if (!isPairOwnedTogether(visit, sale)) {
      throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
    }
    if (visit.customerId === null || sale.customerId !== visit.customerId) {
      throw new AppError('INVARIANT_VIOLATION', 500, 'Ziyaret ve satış çifti tutarsız.');
    }
    return { visit, sale };
  }

  /** The command-specific half of a pair command, with both rows locked. */
  private async applyPairLifecycle(
    tx: JobCardTransaction,
    context: PairLifecycleContext,
    snapshots: {
      lockedAssignees: () => ReadonlyMap<string, JobCardAssignee>;
      lockedVisitSnapshot: () => JobCard | null;
    },
  ): Promise<CriticalActionWorkResult<JobCardMutationReceipt>> {
    const { plan, definition, requestTime } = context;
    const { visit, sale } = await this.lockPairForWork(tx, context, snapshots);
    // Re-prove the pair policy in the finalize transaction under the same
    // locks; a stale view is a 409 and writes nothing.
    await this.assertPairPolicy(tx, context.actor, visit, sale, definition, requestTime);
    const pairOptions = {
      context,
      visit,
      sale,
      lockedAssignees: snapshots.lockedAssignees(),
    };
    switch (plan.command) {
      case 'SUBMIT_FOR_APPROVAL':
        return this.applyPairSubmit(tx, pairOptions);
      case 'APPROVE':
        await stageDecision(tx, context.actor, visit, definition, null, sale);
        return this.applyPairApprove(tx, pairOptions);
      case 'REQUEST_REVISION':
      case 'WITHDRAW_FROM_APPROVAL':
      case 'RESUME':
        return this.applyPairMove(tx, pairOptions);
      default:
        throw new AppError('INVARIANT_VIOLATION', 500, 'Desteklenmeyen çift işlemi.');
    }
  }

  /**
   * SALE-002 §4.7: exactly one lifecycle activity row per card that actually
   * moved, plus its own accountability/overdue/episode effects and the bodyless
   * realtime invalidation. Shared by both cards of a pair command so the two
   * sides can never drift apart.
   */
  private async applyPairCardTransition(
    tx: JobCardTransaction,
    input: PairWorkInput,
    transition: {
      card: JobCard;
      otherJobCardId: string;
      target: JobCardStatus;
      followUpProposal?: {
        scheduledAt: Date;
        type: JobCardType;
        assignedTo: string;
        instructions: string;
        origin: FollowUpProposalOrigin;
        proposedBy: string | null;
      } | null;
      metadataExtra?: Record<string, unknown>;
      storedCorrectionDueAt?: Date | null;
    },
  ): Promise<{ updated: JobCard; activityId: string; realtimeEvents: RealtimeEventRecord[] }> {
    const { context } = input;
    const { actor, definition, requestTime } = context;
    const jobCardId = transition.card.id;
    const command = definition.command;
    // OVR-2: a breach is materialized BEFORE the transition from this card's
    // own historical inputs; the semantic obligation the command closes is
    // resolved separately, so an on-time current episode cannot hide an older
    // open one.
    await this.materializeOverdueBreachForCommand(
      tx, actor, jobCardId, transition.card, command, requestTime,
    );
    const overdueRecoveryTarget = await this.resolveOverdueRecoveryTarget(
      tx, actor, jobCardId, transition.card, command,
    );
    const updated = await tx.transitionWithVersion({
      organizationId: actor.organizationId,
      jobCardId,
      expectedVersion: transition.card.version,
      command,
      status: transition.target,
      occurredAt: requestTime,
      actorId: actor.id,
      note: definition.note,
      revisionReason: definition.revisionReason,
      cancelReason: definition.cancelReason,
      followUpCycleEndReason: null,
      followUpProposal: transition.followUpProposal ?? null,
    });
    if (!updated) {
      throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
    }
    const reason = definition.revisionReason ?? definition.cancelReason;
    const transitionNoteBody = definition.note ?? reason;
    let noteId: string | null = null;
    let authorNameSnapshot: string | null = null;
    let authorRoleSnapshot: JobCardAssignee['role'] | null = null;
    if (definition.noteContext && transitionNoteBody) {
      // The author's users row was already locked users-first in `lockUsers`;
      // this snapshot only re-reads it.
      const author = await tx.getNoteAuthorSnapshot(actor.organizationId, actor.id);
      if (!author?.isActive) {
        throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
      }
      authorNameSnapshot = author.name;
      authorRoleSnapshot = author.role;
      noteId = randomUUID();
    }
    const metadata: Record<string, unknown> = {
      // §4.3 step 6 / §5.5: every pair activity names the other card.
      pair: true,
      linkedJobCardId: transition.otherJobCardId,
      ...(noteId ? { noteId } : {}),
      ...(command === 'REQUEST_REVISION'
        ? {
          // OVR-5b §3.7: the stored correction deadline of the episode. Only
          // the visit episode carries one; a sale row records null.
          correctionDueAt: transition.storedCorrectionDueAt
            ? transition.storedCorrectionDueAt.toISOString()
            : null,
        }
        : {}),
      ...(transition.metadataExtra ?? {}),
    };
    const activity = await tx.appendActivity({
      organizationId: actor.organizationId,
      jobCardId,
      actorId: actor.id,
      event: definition.event,
      clientActionId: context.clientActionId,
      oldValue: { status: transition.card.status, version: transition.card.version },
      newValue: { status: updated.status, version: updated.version },
      metadata,
    });
    if (noteId && definition.noteContext && transitionNoteBody
      && authorNameSnapshot && authorRoleSnapshot) {
      await tx.createNote({
        id: noteId,
        organizationId: actor.organizationId,
        jobCardId,
        authorId: actor.id,
        authorNameSnapshot,
        authorRoleSnapshot,
        workflowStage: transition.card.status,
        context: definition.noteContext,
        relatedActivityId: activity.id,
        note: transitionNoteBody,
        invoiceNumber: null,
      });
    }
    if (command === 'SUBMIT_FOR_APPROVAL') {
      // FOUNDATION-2: the fact freezes with the transition. A sale submitted
      // from ACCEPTED writes no STARTED fact — nothing is fabricated (R9).
      await this.appendLifecycleAccountabilityFact(tx, {
        actor,
        jobCardId,
        job: transition.card,
        occurredAt: requestTime,
        activityId: activity.id,
        command: 'SUBMIT_FOR_APPROVAL',
      });
    }
    if (command === 'REQUEST_REVISION' || command === 'WITHDRAW_FROM_APPROVAL') {
      const armedEpisodeNo = await this.activateNextSubmissionEpisode(
        tx,
        actor.organizationId,
        jobCardId,
        command,
        requestTime,
        command === 'REQUEST_REVISION' ? transition.storedCorrectionDueAt ?? null : null,
      );
      if (command === 'WITHDRAW_FROM_APPROVAL') {
        await this.materializeLateSubmissionIfBreached(tx, {
          organizationId: actor.organizationId,
          jobCardId,
          scheduledEndsAt: transition.card.scheduledEndsAt,
          scheduledAt: transition.card.scheduledAt,
          type: transition.card.type,
          dueDate: transition.card.dueDate,
          episodeNo: armedEpisodeNo,
          allowStartedAtFallback: false,
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          source: 'TRANSITION',
          requestTime,
        });
      }
    }
    if (overdueRecoveryTarget) {
      await this.recoverOverdueIncident(tx, overdueRecoveryTarget, actor, requestTime);
    }
    if (command === 'APPROVE') {
      // JOB-010 release 2a: the command that ends the job's open question also
      // closes an OPEN change/termination request, truthfully as SUPERSEDED.
      const closed = await tx.closeOpenChangeRequest({
        organizationId: actor.organizationId,
        jobCardId,
        resolution: 'SUPERSEDED',
        resolvedBy: actor.id,
        resolvedAt: requestTime,
      });
      if (closed) {
        await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: 'JOB_CHANGE_REQUEST_RESOLVED',
          metadata: { requestId: closed.id, resolution: 'SUPERSEDED', linkedJobCardId: null },
        });
      }
    }
    const calendarTerminal = transition.target === 'COMPLETED';
    if (this.calendar.enabled && calendarTerminal) {
      await tx.synchronizeCalendarReminder({
        pushCancellationReason: 'JOB_COMPLETED',
        organizationId: actor.organizationId,
        jobCardId,
        assignedUserId: updated.assignedTo,
        startsAt: updated.scheduledAt,
        endsAt: updated.scheduledEndsAt,
        version: updated.version,
        active: false,
        now: requestTime,
        reminderLeadMinutes: this.calendar.reminderLeadMinutes,
      });
    }
    const realtimeEvents = await this.appendRealtimeForActivity(tx, {
      activity,
      organizationId: actor.organizationId,
      jobCardId,
      actorUserId: actor.id,
      event: definition.event,
      jobType: transition.card.type,
      beforeAssigneeId: transition.card.assignedTo,
      afterAssigneeId: updated.assignedTo,
      calendarAffected: this.calendar.enabled && calendarTerminal,
      customerId: updated.customerId,
    });
    return { updated, activityId: activity.id, realtimeEvents };
  }

  /** §4.3: submit the visit and its linked sale as one submission. */
  private async applyPairSubmit(
    tx: JobCardTransaction,
    input: PairWorkInput,
  ): Promise<CriticalActionWorkResult<JobCardMutationReceipt>> {
    const { context } = input;
    const { actor, plan, definition, requestTime } = context;
    // Step 1: the visit's own validation runs first, so the familiar
    // MEETING_NOT_READY field errors keep their order.
    const submission = await validateSubmission(tx, actor, input.visit, requestTime);
    // Step 2: the linked sale is validated with its own readiness contract. A
    // failure returns the sale's own error and writes nothing (D3: no split
    // submission, no "skip the sale" option).
    await validateSubmission(tx, actor, input.sale, requestTime);
    const saleMoves = input.sale.status === 'ACCEPTED' || input.sale.status === 'IN_PROGRESS';
    // Step 3 is already enforced by the reservation preflight; re-proved here
    // against the locked row so a race cannot slip an unsubmittable sale in.
    if (input.sale.status === 'NEW') {
      throw salePairStateConflict({
        visitId: input.visit.id, saleId: input.sale.id, saleStatus: input.sale.status,
        allowedSaleCommand: 'ACCEPT_ASSIGNMENT',
      });
    }
    if (input.sale.status === 'REVISION_REQUESTED') {
      throw salePairStateConflict({
        visitId: input.visit.id, saleId: input.sale.id, saleStatus: input.sale.status,
        allowedSaleCommand: 'RESUME',
      });
    }
    if (!saleMoves && input.sale.status !== 'WAITING_APPROVAL') {
      throw new AppError('INVALID_TRANSITION', 409, 'JobCard bu geçiş için uygun durumda değil.');
    }
    const { persistedProposal, timePreference } = await this.submissionProposal(tx, actor, input.visit, requestTime,
      input.lockedAssignees, submission, definition);
    const evidence = submission.meetingProof && submitEvidence(input.visit, submission.meetingProof);
    // Step 5: both transitions use the same reservation instant.
    const visitEffects = await this.applyPairCardTransition(tx, input, {
      card: input.visit,
      otherJobCardId: input.sale.id,
      target: 'WAITING_APPROVAL',
      metadataExtra: evidence ? { engHistory: evidence } : undefined,
      followUpProposal: persistedProposal,
    });
    const saleEffects = saleMoves
      ? await this.applyPairCardTransition(tx, input, {
        card: input.sale,
        otherJobCardId: input.visit.id,
        target: 'WAITING_APPROVAL',
      })
      : null;
    if (evidence) {
      tx.pendingMeetingSubmission = {
        actor, evidence, timePreference, activityId: visitEffects.activityId, canonicalInput: submission.meetingProof!.canonicalInput,
        sale: { id: input.sale.id, previousVersion: input.sale.version,
          submittedVersion: saleEffects?.updated.version ?? input.sale.version },
      };
    }
    let submitLocationComparison: JobActionLocationComparison | null = null;
    if (context.actionLocation) {
      submitLocationComparison = await this.resolveSubmitLocationComparison(
        tx, actor.organizationId, input.visit.id, context.actionLocation.capture,
      );
      await tx.appendJobActionLocation({
        organizationId: actor.organizationId,
        jobCardId: input.visit.id,
        activityId: visitEffects.activityId,
        actorUserId: actor.id,
        action: context.actionLocation.action,
        capture: context.actionLocation.capture,
        ...(submitLocationComparison ? { comparison: submitLocationComparison } : {}),
      });
    }
    return {
      response: {
        ...(evidence ? { meetingSubmissionId: evidence.submissionId, meetingSaleId: input.sale.id } : {}),
        jobCardId: input.visit.id,
        evaluatedAt: requestTime.toISOString(),
        ...(saleEffects ? { linkedSaleJobCardId: input.sale.id } : {}),
        ...(submitLocationComparison ? { submitLocationComparison } : {}),
      },
      realtimeEvents: [...visitEffects.realtimeEvents, ...(saleEffects?.realtimeEvents ?? [])],
    };
  }

  /** §4.3: the pair's single approval surface. */
  private async applyPairApprove(
    tx: JobCardTransaction,
    input: PairWorkInput,
  ): Promise<CriticalActionWorkResult<JobCardMutationReceipt>> {
    const { context } = input;
    const { actor, definition, requestTime } = context;
    await tx.recordFieldVerification?.(actor, input.visit.id, definition.fieldVerification, context.clientActionId, context.callbackBaseHash);
    const approval = await this.resolveApproveFollowUp(
      tx, actor, input.visit, definition.approveFollowUp, requestTime, input.lockedAssignees,
    );
    const saleCompletes = input.sale.status === 'WAITING_APPROVAL';
    const visitEffects = await this.applyPairCardTransition(tx, input, {
      card: input.visit,
      otherJobCardId: input.sale.id,
      target: 'COMPLETED',
      metadataExtra: approval
        ? {
          followUpProposal: {
            scheduledAt: approval.proposal.scheduledAt.toISOString(),
            type: approval.proposal.type,
            assignedTo: approval.proposal.assignedTo,
            followUpInstructions: approval.proposal.followUpInstructions,
          },
        }
        : {},
    });
    // JOB-008: the follow-up child is created from the visit exactly as today.
    let followUpJobCardId: string | null = null;
    let childRealtimeEvents: RealtimeEventRecord[] = [];
    if (approval) {
      const child = await this.createApprovalFollowUpChild(tx, actor, {
        approval,
        sourceJobCardId: input.visit.id,
        sourceTitle: visitEffects.updated.title,
        customerId: visitEffects.updated.customerId,
        followUpProposedBy: input.visit.followUpProposedBy,
        clientActionId: context.clientActionId,
        requestTime,
      });
      followUpJobCardId = child.job.id;
      childRealtimeEvents = child.realtimeEvents;
    }
    const saleEffects = saleCompletes
      ? await this.applyPairCardTransition(tx, input, {
        card: input.sale,
        otherJobCardId: input.visit.id,
        target: 'COMPLETED',
      })
      : null;
    // SALE-002 §5: the delivery commits with the sale's completion, through the
    // same helper the independent sale approval uses.
    let delivery: SaleApprovalDeliveryResult | null = null;
    if (definition.saleDelivery) {
      if (!saleEffects) throw saleApprovalDeliveryNotAllowed();
      delivery = await this.createSaleApprovalDelivery(tx, {
        actor,
        sale: saleEffects.updated,
        delivery: definition.saleDelivery,
        requestTime,
        clientActionId: context.clientActionId,
        lockedAssignees: input.lockedAssignees,
      });
    }
    return {
      response: {
        ...tx.resolutionReceipt,
        jobCardId: input.visit.id,
        evaluatedAt: requestTime.toISOString(),
        ...(followUpJobCardId ? { followUpJobCardId } : {}),
        ...(saleEffects ? { linkedSaleJobCardId: input.sale.id } : {}),
        ...(delivery ? { deliveryJobCardId: delivery.deliveryJobCardId } : {}),
      },
      realtimeEvents: [
        ...visitEffects.realtimeEvents,
        ...childRealtimeEvents,
        ...(saleEffects?.realtimeEvents ?? []),
        ...(delivery?.realtimeEvents ?? []),
      ],
    };
  }

  /**
   * §4.3: revision/withdraw/resume. Every card of the pair that is in the
   * matching state moves; a legacy card in another state is never forced into
   * a state it never had.
   */
  private async applyPairMove(
    tx: JobCardTransaction,
    input: PairWorkInput,
  ): Promise<CriticalActionWorkResult<JobCardMutationReceipt>> {
    const { context } = input;
    const { requestTime } = context;
    const target = context.plan.command === 'REQUEST_REVISION' ? 'REVISION_REQUESTED'
      : 'IN_PROGRESS';
    const saleMoves = context.plan.command === 'RESUME'
      ? input.sale.status === 'REVISION_REQUESTED'
      : input.sale.status === 'WAITING_APPROVAL';
    // OVR-5b §3: the correction deadline belongs to the visit episode only.
    const storedCorrectionDueAt = context.plan.command === 'REQUEST_REVISION'
      ? await this.resolveStoredCorrectionDueAt(
        tx, input.visit, context.definition.correctionDueAt, requestTime,
      )
      : null;
    await stageDecision(tx, context.actor, input.visit, context.definition, storedCorrectionDueAt, input.sale);
    const visitEffects = await this.applyPairCardTransition(tx, input, {
      card: input.visit,
      otherJobCardId: input.sale.id,
      target,
      ...(context.plan.command === 'REQUEST_REVISION'
        ? { storedCorrectionDueAt }
        : {}),
    });
    const saleEffects = saleMoves
      ? await this.applyPairCardTransition(tx, input, {
        card: input.sale,
        otherJobCardId: input.visit.id,
        target,
      })
      : null;
    return {
      response: {
        ...tx.resolutionReceipt,
        jobCardId: input.visit.id,
        evaluatedAt: requestTime.toISOString(),
        ...(saleEffects ? { linkedSaleJobCardId: input.sale.id } : {}),
      },
      realtimeEvents: [...visitEffects.realtimeEvents, ...(saleEffects?.realtimeEvents ?? [])],
    };
  }

  private async runLifecycle(
    actor: JobCardActor,
    jobCardId: string,
    input: { clientActionId: string; expectedVersion: number },
    definition: LifecycleDefinition,
    actionLocation?: { action: JobActionLocationAction; capture: JobActionLocationCapture },
    preReserved?: { claim: LifecycleIntentClaim; reservation: LifecycleIntentReservation },
    presentation?: LifecyclePresentation,
  ) {
    const claim = preReserved?.claim
      ?? this.intentClaim(actor, jobCardId, input.clientActionId, definition, input, actionLocation?.capture);
    // Pre-049 compatibility: a completed processed_actions receipt for the
    // same identity still replays through the same hash gate, and legacy
    // NULL-hash rows stay fail-closed via CLIENT_ACTION_REUSED.
    const legacyCompleted = await this.repository.findCompletedCriticalAction<unknown>({
      organizationId: claim.organizationId,
      userId: claim.userId,
      clientActionId: claim.clientActionId,
      operationKey: claim.operationKey,
      requestHash: claim.requestHash,
    });
    if (legacyCompleted) {
      const receipt = decodeJobCardMutationReceipt(legacyCompleted);
      return this.presentLifecycleReceipt(actor, receipt, presentation);
    }
    const reserved = preReserved
      ? { kind: 'reserved' as const, reservation: preReserved.reservation }
      : await this.repository.reserveLifecycleIntent<JobCardMutationReceipt>(
        claim,
        { jobCardId, ttlMs: this.intentTtlMs(),
        preflight: async (tx, jobs, reservedAt) => this.assertLifecycleReservation(
          tx, actor, jobs.get(jobCardId)!, definition, reservedAt,
        ),
      },
      );
    if (reserved.kind === 'replay') {
      const receipt = decodeJobCardMutationReceipt(reserved.response);
      return this.presentLifecycleReceipt(actor, receipt, presentation);
    }
    // 049: business time is the reservation instant sampled under the
    // JobCard lock — never service-entry time.
    const requestTime = reserved.reservation.reservedAt;
    let lockedAssignees = new Map<string, JobCardAssignee>();
    // The users locked in `lockUsers` are chosen from this UNLOCKED snapshot.
    // Kept so the finalize transaction can prove the governed assignment did
    // not change between choosing the locks and taking the JobCard lock.
    let lockedJobSnapshot: JobCard | null = null;
    // Slice 2: advisory SUBMIT comparison computed inside the finalize
    // transaction (null when inapplicable). Carried on the receipt response
    // so replays return the identical durable result without recomputing.
    let submitLocationComparison: JobActionLocationComparison | null = null;
    const result = await this.repository.finalizeLifecycleIntent<JobCardMutationReceipt>(
      claim,
      reserved.reservation,
      async (tx) => {
        const job = await tx.getJobForUpdate(actor.organizationId, jobCardId);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        if (job.version !== input.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        // The locked users were resolved from the pre-lock snapshot. If the
        // assignment or the persisted follow-up proposal changed in that
        // window, those locks no longer cover the rows this command will
        // touch: fail closed with the same concurrency error as every other
        // stale-view command instead of 404-ing on a missing assignee row or
        // silently proceeding on locks taken for a previous owner.
        if (lockedJobSnapshot !== null
          && (job.customerId !== lockedJobSnapshot.customerId || job.contactId !== lockedJobSnapshot.contactId
            || job.assignedTo !== lockedJobSnapshot.assignedTo
            || job.followUpProposedAssignee !== lockedJobSnapshot.followUpProposedAssignee)) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
        if (definition.command === 'START' && actionLocation) assertStaffStartActor(actor);
        let lifecycleAssignmentOffer: AssignmentOfferResponseSnapshot | null = null;
        if (definition.command === 'RECORD_PAST_MEETING') {
          await this.assertPastMeetingRecordCommand(
            tx, actor, job, definition.meetingAt!, requestTime,
          );
        } else {
          // JOB-010 release 2b: re-check the offer state and the deadline in the
          // finalize transaction. A stale view is a 409 and writes nothing.
          lifecycleAssignmentOffer = await this.assertAssignmentOfferCommand(
            tx, actor, job, definition.command, requestTime,
          );
          assertCanTransition(
            actor,
            { ...job, assignmentOffer: this.assignmentOfferSummary(lifecycleAssignmentOffer) },
            definition.command,
            definition.revisionReason ?? definition.cancelReason ?? undefined,
            requestTime,
            { assignmentWindowEnabled: this.assignmentWindowEnabled() },
          );
        }
        if (definition.command === 'START') {
          assertPlannedIntervalForStart(job);
        }
        // RESCUE-004/A: an assignment-window flag toggle must never make a
        // released reservation silently occupied again.
        if (!this.assignmentWindowEnabled()
          && (definition.command === 'ACCEPT_ASSIGNMENT'
            || definition.command === 'START')) {
          await this.assertLegacyReleasedReclaimAvailable(
            tx, actor.organizationId, job,
          );
        }
        if (definition.command === 'CANCEL') {
          if (this.repository.withMeetingSnapshot && job.engagementKind === 'FOLLOW_UP') {
            assertCurrentVisitActor(actor, lockedAssignees.get(actor.id));
          }
          assertFollowUpCancelContinuity(job, definition.cancelContinuity ?? null, requestTime);
        }
        // JOB-012: a schedule-conflict answer may carry one alternative time.
        // The derived interval `[proposed, proposed + D)` is checked against the
        // answering Staff member's calendar with the same occupancy reader a
        // reschedule uses (this job excluded); a conflict is a 409 and writes
        // nothing. Only an answer that really closes the offer can carry it.
        assertProposalInFuture(
          definition.assignmentReason?.proposedScheduledAt ?? null, requestTime,
        );
        const assignmentProposal = lifecycleAssignmentOffer !== null
          && definition.assignmentReason?.proposedScheduledAt
          ? assignmentProposedInterval(job, definition.assignmentReason.proposedScheduledAt)
          : null;
        if (assignmentProposal !== null) {
          await tx.assertCalendarAvailability({
            organizationId: actor.organizationId,
            jobCardId,
            assignedUserId: job.assignedTo,
            startsAt: assignmentProposal.startsAt.toISOString(),
            endsAt: assignmentProposal.endsAt.toISOString(),
            includeCalendarEvents: this.calendar.enabled,
          });
        }
        // OVR-5b §3: the stored correction deadline of a revision episode is
        // decided once here, under the JobCard lock and against reserved_at:
        // the supplied value, else reserved_at + 24h, else NULL when the job
        // has no original deadline at all (§3.4). It never changes afterwards.
        const storedCorrectionDueAt = definition.command === 'REQUEST_REVISION'
          ? await this.resolveStoredCorrectionDueAt(tx, job, definition.correctionDueAt, requestTime)
          : null;
        // JOB-010 §5: releasing materializes the OVR-2 obligation of the
        // acceptance that is about to be cleared, so handing the job back can
        // never hide a breach. It runs BEFORE the transition, like the JOB-006
        // management reset and the offboarding transfer.
        if (definition.command === 'RELEASE_ASSIGNMENT') {
          await this.materializeLateStartIfBreached(tx, {
            organizationId: actor.organizationId,
            jobCardId,
            scheduledEndsAt: job.scheduledEndsAt,
            scheduleRevisionNo: null,
            revisionEffectiveAt: null,
            source: 'MUTATION',
            requestTime,
          });
        }
        await stageDecision(tx, actor, job, definition, storedCorrectionDueAt);
        // OVR-2: derive the semantic obligation resolved by this command
        // independently from breach discovery. A current revision may be on
        // time while an older revision-bound incident is still open.
        const overdueRecoveryTarget = await this.resolveOverdueRecoveryTarget(
          tx, actor, jobCardId, job, definition.command,
        );
        // Materialize a breach BEFORE the transition runs. The same
        // transaction later recovers the semantic target, so late
        // START/SUBMIT (or an approval/cancel past its threshold) can never
        // slip through without immutable history.
        await this.materializeOverdueBreachForCommand(
          tx, actor, jobCardId, job, definition.command, requestTime,
        );
        let persistedProposal: {
          scheduledAt: Date;
          type: JobCardType;
          assignedTo: string;
          instructions: string;
          origin: FollowUpProposalOrigin;
          proposedBy: string | null;
        } | null = null;
        let meetingProof: SubmissionProof | undefined;
        let timePreference: DraftTimePreference | null = null;
        let approval: {
          proposal: ValidatedFollowUpProposal;
          priority: JobCardPriority;
          dueDate: string | null;
        } | null = null;
        if (definition.command === 'SUBMIT_FOR_APPROVAL') {
          const submission = await validateSubmission(tx, actor, job, requestTime);
          meetingProof = submission.meetingProof;
          ({ persistedProposal, timePreference } = await this.submissionProposal(tx, actor, job, requestTime,
            lockedAssignees, submission, definition));
        }
        if (definition.command === 'APPROVE') {
          await tx.recordFieldVerification?.(actor, job.id, definition.fieldVerification, input.clientActionId, claim.callbackBaseHash);
          approval = await this.resolveApproveFollowUp(
            tx, actor, job, definition.approveFollowUp, requestTime, lockedAssignees,
          );
        }
        const occurredAt = requestTime;
        const updated = await tx.transitionWithVersion({
          organizationId: actor.organizationId, jobCardId, expectedVersion: input.expectedVersion,
          command: definition.command, status: definition.target, occurredAt, actorId: actor.id,
          note: definition.note, revisionReason: definition.revisionReason,
          cancelReason: definition.cancelReason,
          followUpCycleEndReason: definition.cancelContinuity?.decision === 'END_CYCLE'
            ? definition.cancelContinuity.endReason
            : null,
          followUpProposal: persistedProposal,
        });
        if (!updated) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        if (definition.command === 'RECORD_PAST_MEETING') {
          const existingDetails = await tx.getSubmissionMeetingDetails(
            actor.organizationId, jobCardId,
          );
          if (!existingDetails) invariantViolation();
          if (existingDetails.draft) throw validation('draft');
          await tx.updateMeetingDetails({
            organizationId: actor.organizationId,
            jobCardId,
            meetingAt: definition.meetingAt!,
            outcome: existingDetails.outcome,
            unsuccessfulReason: existingDetails.unsuccessfulReason ?? null,
            meetingSummary: existingDetails.meetingSummary,
            nextFollowUpAt: existingDetails.nextFollowUpAt,
            metContactId: existingDetails.metContactId ?? null,
          });
        }
        // SALE-003.1A §3: a successful PRODUCT_DELIVERY submission is physical
        // delivery evidence, written in the same finalize transaction as the
        // transition (anything failing later rolls both back). Write-once: an
        // item-level ITEM_DELIVERED marker keeps the value it was written with.
        if (definition.command === 'SUBMIT_FOR_APPROVAL' && job.type === 'PRODUCT_DELIVERY') {
          await tx.markDeliveryEvidence({
            organizationId: actor.organizationId, jobCardId,
            evidence: 'DECLARED', source: 'SUBMITTED',
            occurredAt: occurredAt, recordedAt: occurredAt,
          });
        }
        // JOB-010 release 2b: the answer commands close their offer in this
        // same transaction. CANCEL takes a live OPEN offer back. The offer id
        // rides the command's own activity so every close has an activity row
        // that names it (the accepted one is JOB_ACCEPTED itself).
        let assignmentOfferMetadata: Record<string, unknown> | null = null;
        const lifecycleOfferEvents: RealtimeEventRecord[] = [];
        if (lifecycleAssignmentOffer !== null
          && (definition.command === 'ACCEPT_ASSIGNMENT'
            || definition.command === 'DECLINE_ASSIGNMENT'
            || definition.command === 'RELEASE_ASSIGNMENT')) {
          const reasonCode = definition.assignmentReason?.code ?? null;
          const reasonText = definition.assignmentReason?.text ?? null;
          const suggestedSolution = definition.assignmentReason?.suggestedSolution ?? null;
          const closeState = definition.command === 'ACCEPT_ASSIGNMENT'
            ? 'ACCEPTED' as const
            : definition.command === 'DECLINE_ASSIGNMENT'
              ? 'DECLINED' as const
              : 'RELEASED' as const;
          const closed = await tx.closeAssignmentOffer({
            organizationId: actor.organizationId,
            jobCardId,
            offerId: lifecycleAssignmentOffer.id,
            expectedState: definition.command === 'RELEASE_ASSIGNMENT' ? 'ACCEPTED' : 'OPEN',
            state: closeState,
            closedAt: requestTime,
            closedBy: actor.id,
            closeReason: closeState === 'ACCEPTED' ? null : reasonCode,
            closeText: closeState === 'ACCEPTED' ? null : reasonText,
            // RESCUE-002: the typed suggestion lives on the answer that closed
            // the offer; it never fabricates one for a legacy client.
            suggestedSolution: closeState === 'ACCEPTED' ? null : suggestedSolution,
            // JOB-012: the proposal lives on the answer that closed the offer.
            proposedScheduledAt: closeState === 'ACCEPTED'
              ? null
              : assignmentProposal?.startsAt ?? null,
          });
          if (!closed) {
            throw new AppError(
              'ASSIGNMENT_OFFER_NOT_OPEN',
              409,
              'Atama teklifi bu işlem için uygun durumda değil.',
            );
          }
          assignmentOfferMetadata = closeState === 'ACCEPTED'
            ? { offerId: lifecycleAssignmentOffer.id }
            : {
                offerId: lifecycleAssignmentOffer.id,
                reasonCode,
                reasonText,
                ...(suggestedSolution === null
                  ? {}
                  : { suggestedSolution }),
                ...(assignmentProposal === null
                  ? {}
                  : { proposedScheduledAt: assignmentProposal.startsAt.toISOString() }),
              };
        }
        if (definition.command === 'CANCEL') {
          // JOB-010 release 2b: cancellation withdraws a live OPEN offer.
          lifecycleOfferEvents.push(...await this.withdrawOpenAssignmentOffer(tx, {
            actor,
            job: updated,
            requestTime,
            reason: 'CANCELLED',
          }));
        }
        // JOB-010 release 2a (D1): the command that ends the job's open
        // question also closes an OPEN change/termination request in this same
        // transaction — CANCEL truthfully as CANCELLED, APPROVE as SUPERSEDED.
        // The cancel reason stays the actor's own text; the request text is
        // never copied into it.
        if (definition.command === 'CANCEL' || definition.command === 'APPROVE') {
          const resolution = definition.command === 'CANCEL' ? 'CANCELLED' : 'SUPERSEDED';
          const closed = await tx.closeOpenChangeRequest({
            organizationId: actor.organizationId,
            jobCardId,
            resolution,
            resolvedBy: actor.id,
            resolvedAt: requestTime,
          });
          // Audit trail: the closure is its own fact in the job timeline. The
          // command's own activity/realtime already covers notifications.
          if (closed) {
            await tx.appendActivity({
              organizationId: actor.organizationId,
              jobCardId,
              actorId: actor.id,
              event: 'JOB_CHANGE_REQUEST_RESOLVED',
              metadata: { requestId: closed.id, resolution, linkedJobCardId: null },
            });
          }
        }
        const calendarTerminal = definition.target === 'CANCELLED'
          || definition.target === 'COMPLETED';
        if (this.calendar.enabled && calendarTerminal) {
          await tx.synchronizeCalendarReminder({
            pushCancellationReason: definition.target === 'COMPLETED' ? 'JOB_COMPLETED' : undefined,
            organizationId: actor.organizationId,
            jobCardId,
            assignedUserId: updated.assignedTo,
            startsAt: updated.scheduledAt,
            endsAt: updated.scheduledEndsAt,
            version: updated.version,
            active: false,
            now: requestTime,
            reminderLeadMinutes: this.calendar.reminderLeadMinutes,
          });
        }
        const reason = definition.revisionReason ?? definition.cancelReason;
        const transitionNoteBody = definition.note ?? reason;
        let noteId: string | null = null;
        let authorNameSnapshot: string | null = null;
        let authorRoleSnapshot: JobCardAssignee['role'] | null = null;
        let metadata: Record<string, unknown> | undefined;

        if (definition.noteContext && transitionNoteBody) {
          // The author's users row was already locked users-first in the
          // finalize `lockUsers` hook; this snapshot only re-reads it.
          const author = await tx.getNoteAuthorSnapshot(
            actor.organizationId,
            actor.id,
          );
          if (!author?.isActive) {
            throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz bulunmuyor.');
          }
          authorNameSnapshot = author.name;
          authorRoleSnapshot = author.role;
          noteId = randomUUID();
          metadata = { noteId };
        }
        if (approval) {
          metadata = {
            ...(metadata ?? {}),
            followUpProposal: {
              scheduledAt: approval.proposal.scheduledAt.toISOString(),
              type: approval.proposal.type,
              assignedTo: approval.proposal.assignedTo,
              followUpInstructions: approval.proposal.followUpInstructions,
            },
          };
        }

        if (definition.cancelContinuity) {
          // JOB-009: the cancel records whether the follow-up cycle continues.
          metadata = {
            ...(metadata ?? {}),
            followUpContinuity: definition.cancelContinuity,
          };
        }
        if (assignmentOfferMetadata !== null) {
          metadata = { ...(metadata ?? {}), ...assignmentOfferMetadata };
        }
        // OVR-5b §3.7: the revision activity records the stored correction
        // deadline (null when the job has no original deadline). The in-app
        // notification text stays unchanged.
        if (definition.command === 'REQUEST_REVISION') {
          metadata = {
            ...(metadata ?? {}),
            correctionDueAt: storedCorrectionDueAt === null
              ? null
              : storedCorrectionDueAt.toISOString(),
          };
        }
        if (definition.command === 'RECORD_PAST_MEETING') {
          metadata = {
            ...(metadata ?? {}),
            meetingAt: definition.meetingAt!,
          };
        }

        const evidence = meetingProof && submitEvidence(job, meetingProof);
        if (evidence) metadata = { ...metadata, engHistory: evidence };
        const activity = await tx.appendActivity({
          organizationId: actor.organizationId,
          jobCardId,
          actorId: actor.id,
          event: definition.event,
          clientActionId: input.clientActionId,
          oldValue: { status: job.status, version: job.version },
          newValue: { status: updated.status, version: updated.version },
          metadata,
        });

        if (evidence) {
          tx.pendingMeetingSubmission = {
            actor, evidence, timePreference, activityId: activity.id, canonicalInput: meetingProof!.canonicalInput,
          };
        }

        // Weekly Report atomic submit (V1 Slice 2): the immutable submission
        // snapshot is appended in this SAME transaction, linked to the exact
        // JOB_SUBMITTED_FOR_APPROVAL activity created above. Any failure
        // rolls back the transition, the activity and the submission
        // together — no partial state is committable.
        if (definition.command === 'SUBMIT_FOR_APPROVAL' && job.type === 'WEEKLY_REPORT') {
          await appendWeeklyReportSubmission(tx, {
            organizationId: actor.organizationId,
            staffUserId: actor.id,
            jobCardId,
            activityId: activity.id,
            occurredAt,
            jobVersion: updated.version,
          });
        }

        if (noteId && definition.noteContext && transitionNoteBody
          && authorNameSnapshot && authorRoleSnapshot) {
          await tx.createNote({
            id: noteId,
            organizationId: actor.organizationId,
            jobCardId,
            authorId: actor.id,
            authorNameSnapshot,
            authorRoleSnapshot,
            workflowStage: job.status,
            context: definition.noteContext,
            relatedActivityId: activity.id,
            note: transitionNoteBody,
            invoiceNumber: null,
          });
        }
        if (actionLocation) {
          // Slice 2: the SUBMIT comparison is computed from immutable
          // evidence inside the same transaction and persisted with the
          // SUBMIT row, so submit + activity + location + comparison commit
          // (or roll back) atomically. START rows never carry comparison.
          submitLocationComparison = actionLocation.action === 'JOB_SUBMITTED_FOR_APPROVAL'
            ? await this.resolveSubmitLocationComparison(
              tx, actor.organizationId, jobCardId, actionLocation.capture,
            )
            : null;
          await tx.appendJobActionLocation({
            organizationId: actor.organizationId,
            jobCardId,
            activityId: activity.id,
            actorUserId: actor.id,
            action: actionLocation.action,
            capture: actionLocation.capture,
            ...(submitLocationComparison ? { comparison: submitLocationComparison } : {}),
          });
        }
        if (definition.command === 'START' || definition.command === 'SUBMIT_FOR_APPROVAL') {
          await this.appendLifecycleAccountabilityFact(tx, {
            actor,
            jobCardId,
            job,
            occurredAt,
            activityId: activity.id,
            command: definition.command,
          });
        }
        // OVR-2: REQUEST_REVISION and WITHDRAW_FROM_APPROVAL re-open the
        // submission obligation. Arm the next episode at exact requestTime
        // in this same transaction (durable activation row); a later SUBMIT
        // or CANCEL proves the episode from that row, never from the
        // previous SUBMITTED fact.
        if (definition.command === 'REQUEST_REVISION'
          || definition.command === 'WITHDRAW_FROM_APPROVAL') {
          const armedEpisodeNo = await this.activateNextSubmissionEpisode(
            tx, actor.organizationId, jobCardId, definition.command, requestTime,
            storedCorrectionDueAt,
          );
          // WITHDRAW creates the staff obligation; it does not satisfy it.
          // When the newly activated episode is already late, lock it OPEN
          // immediately (breached_at = activation when activation is later
          // than the first-late boundary). Deliberately not recovered here.
          if (definition.command === 'WITHDRAW_FROM_APPROVAL') {
            await this.materializeLateSubmissionIfBreached(tx, {
              organizationId: actor.organizationId,
              jobCardId,
              scheduledEndsAt: job.scheduledEndsAt,
              scheduledAt: job.scheduledAt,
              type: job.type,
              dueDate: job.dueDate,
              episodeNo: armedEpisodeNo,
              allowStartedAtFallback: false,
              scheduleRevisionNo: null,
              revisionEffectiveAt: null,
              source: 'TRANSITION',
              requestTime,
            });
          }
        }
        // OVR-2: recovery is driven by the command's resolved obligation, not
        // by whether this request happened to materialize a NEW incident.
        if (overdueRecoveryTarget) {
          await this.recoverOverdueIncident(tx, overdueRecoveryTarget, actor, requestTime);
        }
        let childRealtimeEvents: RealtimeEventRecord[] = [];
        let followUpJobCardId: string | null = null;
        if (approval) {
          const child = await this.createApprovalFollowUpChild(tx, actor, {
            approval,
            sourceJobCardId: jobCardId,
            sourceTitle: updated.title,
            customerId: updated.customerId,
            followUpProposedBy: job.followUpProposedBy,
            clientActionId: input.clientActionId,
            requestTime,
          });
          followUpJobCardId = child.job.id;
          childRealtimeEvents = child.realtimeEvents;
        }
        let saleDeliveryJobCardId: string | null = null;
        if (definition.command === 'APPROVE' && definition.saleDelivery) {
          // SALE-002 §5: only a SALE can complete into a delivery. The type is
          // immutable, so this is a defence-in-depth proof under the lock.
          if (job.type !== 'SALE') throw saleApprovalDeliveryNotAllowed();
          const delivery = await this.createSaleApprovalDelivery(tx, {
            actor,
            sale: updated,
            delivery: definition.saleDelivery,
            requestTime,
            clientActionId: input.clientActionId,
            lockedAssignees,
          });
          saleDeliveryJobCardId = delivery.deliveryJobCardId;
          childRealtimeEvents.push(...delivery.realtimeEvents);
        }
        if (definition.cancelContinuity?.decision === 'RESCHEDULE') {
          // JOB-009: the replacement commits with the cancel. The cancelled
          // visit no longer occupies the calendar, so the same Staff may take
          // an overlapping replacement slot.
          // The replacement follows up the same completed visit as the
          // cancelled one (a follow-up source is always an approved JobCard);
          // which visit it replaces is recorded on its JOB_CREATED activity.
          if (!await tx.getFollowUpSource(actor.organizationId, jobCardId)) followUpInvariantViolation();
          const replacement = await this.createFollowUpChild(tx, actor, {
            sourceJobCardId: updated.sourceJobCardId,
            customerId: updated.customerId,
            type: 'SALES_MEETING',
            title: updated.title,
            followUpInstructions: updated.followUpInstructions,
            scheduledAt: definition.cancelContinuity.scheduledAt,
            assignedTo: updated.assignedTo,
            priority: updated.priority,
            dueDate: null,
            contactId: updated.contactId,
            engagementKind: 'FOLLOW_UP',
            clientActionId: input.clientActionId,
            requestTime,
            assignee: lockedAssignees.get(updated.assignedTo) ?? null,
            ...(actor.id === updated.assignedTo
              ? { acceptance: { acceptedAt: requestTime, acceptedBy: actor.id } }
              : {}),
            activityMetadata: {
              replacesJobCardId: jobCardId,
            },
            // JOB-010 release 2b: the JOB-009 replacement that starts in NEW
            // is a compound producer.
            assignmentOffer: {
              openedReason: 'CANCEL_REPLACEMENT',
              direct: false,
            },
          });
          followUpJobCardId = replacement.job.id;
          childRealtimeEvents = replacement.realtimeEvents;
        }
        const realtimeEvents = await this.appendRealtimeForActivity(tx, {
          activity,
          organizationId: actor.organizationId,
          jobCardId,
          actorUserId: actor.id,
          event: definition.event, jobType: job.type,
          beforeAssigneeId: job.assignedTo,
          afterAssigneeId: updated.assignedTo,
          calendarAffected: this.calendar.enabled && calendarTerminal,
          customerId: updated.customerId,
        });
        return {
          response: {
            jobCardId,
            ...tx.resolutionReceipt,
            ...(evidence ? { meetingSubmissionId: evidence.submissionId } : {}),
            evaluatedAt: requestTime.toISOString(),
            ...(followUpJobCardId ? { followUpJobCardId } : {}),
            ...(saleDeliveryJobCardId ? { deliveryJobCardId: saleDeliveryJobCardId } : {}),
            ...(submitLocationComparison ? { submitLocationComparison } : {}),
          },
          realtimeEvents: [...realtimeEvents, ...childRealtimeEvents, ...lifecycleOfferEvents],
        };
      },
      {
        jobCardId,
        // 049: scheduling user locks stay ahead of the JobCard/intent
        // locks (users -> job_cards -> intents), exactly as before.
        lockUsers: async (tx) => {
          lockedAssignees = new Map<string, JobCardAssignee>();
          const mayScheduleFollowUp = definition.command === 'SUBMIT_FOR_APPROVAL'
            || definition.command === 'APPROVE';
          const mayReschedule = definition.cancelContinuity?.decision === 'RESCHEDULE';
          // RESCUE-004/A: a legacy (window-off) ACCEPT/START can make a
          // released job occupy its original interval again, so the assignee
          // joins the users-first lock set exactly like a reschedule.
          const mayReclaimReleasedSlot = !this.assignmentWindowEnabled()
            && (definition.command === 'ACCEPT_ASSIGNMENT'
              || definition.command === 'START');
          // The transition note's author snapshot is a users-row lock taken
          // further down, under the JobCard lock. Its id is known here, so it
          // joins the same sorted users-first lock set as the scheduling ids.
          const mayWriteTransitionNote = definition.noteContext !== null
            && (definition.note ?? definition.revisionReason ?? definition.cancelReason) !== null;
          const userIds: Array<string | null | undefined> = [
            ...(mayWriteTransitionNote || tx.meetingSource ? [actor.id] : []),
          ];
          if (mayReschedule || mayScheduleFollowUp || mayReclaimReleasedSlot
            || (tx.meetingSource && definition.command === 'CANCEL')) {
            // One unlocked snapshot decides which users to lock; the finalize
            // transaction re-checks it under the JobCard lock.
            const jobSnapshot = await tx.getJob(actor.organizationId, jobCardId);
            if (!jobSnapshot) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
            lockedJobSnapshot = jobSnapshot;
            if (mayReschedule || mayReclaimReleasedSlot) {
              userIds.push(jobSnapshot.assignedTo);
            }
            if (mayScheduleFollowUp) {
              const needsSchedulingUserLocks = jobSnapshot.type === 'SALES_MEETING'
                || jobSnapshot.followUpProposedAssignee !== null
                || definition.followUpProposal?.assignedTo !== undefined
                || definition.approveFollowUp?.assignedTo !== undefined;
              if (needsSchedulingUserLocks) {
                userIds.push(
                  jobSnapshot.assignedTo,
                  jobSnapshot.followUpProposedAssignee,
                  definition.followUpProposal?.assignedTo,
                  definition.approveFollowUp?.assignedTo,
                );
              }
              if (definition.command === 'APPROVE' && definition.saleDelivery) {
                // SALE-002 §5.2: the delivery assignee (default: the sale's own
                // assignee, re-proved against this snapshot under the lock).
                userIds.push(definition.saleDelivery.assignedTo ?? jobSnapshot.assignedTo);
              }
            }
          }
          lockedAssignees = await this.lockUsersForLifecycle(
            tx, actor.organizationId, userIds,
            definition.command === 'APPROVE' ? actor.id : undefined,
          );
        },
        // SALE-002 §4.6 (R20): the approve path's customer lock moves out of
        // resolveApproveFollowUp / autoScheduleFollowUpProposal — where it ran
        // AFTER the JobCard row — into the pre-JobCard phase. A pair approval
        // and a single visit approval of the same customer can then never form
        // a `customers -> job_cards` / `job_cards -> customers` cycle. The
        // later reads stay, but they are no longer the ordering authority.
        lockReferences: async (tx) => {
          const snapshot = lockedJobSnapshot;
          if (definition.command === 'CANCEL' && snapshot?.type === 'SALES_MEETING' && snapshot.customerId) {
            await tx.getCustomerForUpdate(actor.organizationId, snapshot.customerId);
            if (definition.cancelContinuity?.decision === 'RESCHEDULE' && snapshot.contactId) {
              const contact = await tx.getContactForUpdate(actor.organizationId, snapshot.contactId);
              if (!contact || contact.customerId !== snapshot.customerId) throw validation('contactId');
            }
          }
          await this.lockApprovalReferences(tx, actor, definition, snapshot?.customerId ?? null);
        },
      },
    );
    if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    const receipt = decodeJobCardMutationReceipt(result.response);
    return this.presentLifecycleReceipt(actor, receipt, presentation);
  }

  private async presentLifecycleReceipt(
    actor: JobCardActor,
    receipt: ReturnType<typeof decodeJobCardMutationReceipt>,
    presentation?: LifecyclePresentation,
  ) {
    const detail = await this.detailAt(actor, receipt.jobCardId, receipt.evaluatedAt ?? this.now(), {
      ...presentation,
      submitLocationComparison: receipt.submitLocationComparison,
    });
    // Re-project the durable links against current access, including when a
    // replay was recovered by the reservation rather than the early lookup.
    const visibleLink = async (id: string | null) => {
      if (id && actor.role === 'STAFF') {
        const linkedJob = await this.repository.findJobCard(actor.organizationId, id);
        return linkedJob?.assignedTo === actor.id ? id : undefined;
      }
      return id;
    };
    const [followUpJobCardId, linkedSaleJobCardId, deliveryJobCardId] = await Promise.all([
      visibleLink(receipt.followUpJobCardId),
      visibleLink(receipt.linkedSaleJobCardId),
      visibleLink(receipt.deliveryJobCardId),
    ]);
    const v2 = presentation?.meetingContractVersion === '2' && (receipt.meetingSubmissionId || receipt.visitCycle);
    if (v2) {
      const current = await this.repository.getAssignee(actor.organizationId, actor.id);
      if (!current?.isActive || current.role !== actor.role) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
      await this.findReadableMeetingJob(actor, receipt.jobCardId);
    }
    const meetingSaleId = v2 && await visibleLink(receipt.meetingSaleId ?? null);
    return {
      ...detail,
      ...(v2 && receipt.meetingSubmissionId ? { meetingSubmissionId: receipt.meetingSubmissionId } : {}),
      ...(v2 && receipt.visitCycle ? { visitCycle: receipt.visitCycle } : {}),
      ...(v2 && receipt.meetingResolutionId ? { meetingResolutionId: receipt.meetingResolutionId } : {}),
      ...(meetingSaleId ? { meetingSaleId } : {}),
      ...(followUpJobCardId ? { followUpJobCardId } : {}),
      ...(linkedSaleJobCardId ? { linkedSaleJobCardId } : {}),
      ...(deliveryJobCardId ? { deliveryJobCardId } : {}),
    };
  }

  /**
   * FOUNDATION-2: freeze the STARTED/SUBMITTED accountability fact in the same
   * critical-action transaction. The JobCard row is already locked FOR UPDATE
   * and the lifecycle activity already inserted; any failure here rolls back
   * the whole business mutation.
   *
   * occurredAt is the same instant persisted by the transition into
   * started_at / staff_completed_at (runLifecycle passes requestTime as the
   * transition occurredAt), so the fact carries the exact persisted instant
   * without re-reading the row.
   */
  private async appendLifecycleAccountabilityFact(
    tx: JobCardTransaction,
    input: {
      actor: JobCardActor;
      jobCardId: string;
      job: JobCard;
      occurredAt: Date;
      activityId: string;
      command: 'START' | 'SUBMIT_FOR_APPROVAL';
    },
  ) {
    const factType = input.command === 'START' ? 'STARTED' : 'SUBMITTED';
    const revisionNo = await tx.getCurrentScheduleRevisionNo(
      input.actor.organizationId, input.jobCardId,
    );
    if (revisionNo === null) {
      throw new AppError(
        'ACCOUNTABILITY_REVISION_MISSING', 500, 'İş zaman planı kaydı bulunamadı.');
    }
    const seqNo = factType === 'STARTED'
      ? 1
      : await tx.getNextSubmittedSeqNo(input.actor.organizationId, input.jobCardId);
    await tx.appendAccountabilityFact({
      organizationId: input.actor.organizationId,
      jobCardId: input.jobCardId,
      factType,
      seqNo,
      occurredAt: input.occurredAt,
      scheduleRevisionNo: revisionNo,
      responsibleUserId: input.job.assignedTo,
      actorUserId: input.actor.id,
      sourceActivityId: input.activityId,
    });
  }

  /**
   * OVR-2: request-driven breach materialization. Delegates to the single
   * shared producer in `overdue-breach-producer.ts`, which the OVR-3 clock-only
   * scanner also evaluates through — there is deliberately no second copy of
   * the boundary, revision, activation, accountability or timezone rules.
   *
   * A mutation that is about to move (or has just observed) the historical
   * inputs of a deterministically provable breach must lock that breach as
   * an immutable incident in the SAME transaction first. Later
   * reassignment, deadline revision, recovery, completion or cancellation
   * can then no longer erase it. Returns the incident identity when a
   * breach was locked (or already existed), null when nothing is provable.
   *
   * Deliberately untouched: RESUME starts no episode and recovers nothing
   * by itself; INVALIDATE must never create one (§17) and is handled on
   * its own path without incident calls.
   */
  async materializeLateStartIfBreached(
    tx: JobCardTransaction,
    input: {
      organizationId: string;
      jobCardId: string;
      scheduledEndsAt: string | null;
      /**
       * The acceptance about to be written by the enclosing ACCEPT_ASSIGNMENT
       * (not yet persisted, so it cannot be read back). Omitted everywhere
       * else: eligibility is read from the locked job row.
       */
      acceptedAtOverride?: Date;
      scheduleRevisionNo: number | null;
      revisionEffectiveAt: Date | null;
      /**
       * Pre-mutation lifecycle instants. The patch path updates the job row
       * BEFORE materializing (so assignment/schedule history still resolves
       * pre-move), which would void a management-cleared acceptance before
       * it is read — pass the pre-write read there. Lifecycle paths omit
       * this: they materialize before their transition runs.
       */
      instants?: JobLifecycleInstants;
      source: OverdueIncidentSource;
      requestTime: Date;
    },
  ): Promise<OverdueIncidentIdentity | null> {
    return unwrapBreach(await produceLateStartBreach(tx, input));
  }

  private async materializeLateSubmissionIfBreached(
    tx: JobCardTransaction,
    input: {
      organizationId: string;
      jobCardId: string;
      scheduledEndsAt: string | null;
      scheduledAt: string | null;
      type: JobCard['type'];
      dueDate: string | null;
      episodeNo: number;
      allowStartedAtFallback: boolean;
      scheduleRevisionNo: number | null;
      revisionEffectiveAt: Date | null;
      source: OverdueIncidentSource;
      requestTime: Date;
    },
  ): Promise<OverdueIncidentIdentity | null> {
    return unwrapBreach(await produceLateSubmissionBreach(tx, input));
  }

  private async materializeApprovalWaitIfBreached(
    tx: JobCardTransaction,
    input: {
      organizationId: string;
      jobCardId: string;
      source: OverdueIncidentSource;
      requestTime: Date;
    },
  ): Promise<OverdueIncidentIdentity | null> {
    return unwrapBreach(await produceApprovalWaitBreach(tx, input));
  }

  /**
   * CANCEL backstop for REVISION_REQUESTED: REQUEST_REVISION has already
   * armed the current pending episode in the same critical transaction, so
   * CANCEL evaluates that next SUBMITTED sequence, not the previous fact.
   * A missing activation row means a legacy episode whose exact start is
   * not provable; it remains unattributable rather than being backdated.
   */
  private async materializeCurrentSubmissionIfBreached(
    tx: JobCardTransaction,
    input: {
      organizationId: string;
      jobCardId: string;
      job: JobCard;
      source: OverdueIncidentSource;
      requestTime: Date;
    },
  ): Promise<OverdueIncidentIdentity | null> {
    const episodeNo = await tx.getNextSubmittedSeqNo(
      input.organizationId, input.jobCardId,
    );
    return this.materializeLateSubmissionIfBreached(tx, {
      organizationId: input.organizationId,
      jobCardId: input.jobCardId,
      scheduledEndsAt: input.job.scheduledEndsAt,
      scheduledAt: input.job.scheduledAt,
      type: input.job.type,
      dueDate: input.job.dueDate,
      episodeNo,
      allowStartedAtFallback: input.job.status === 'IN_PROGRESS',
      scheduleRevisionNo: null,
      revisionEffectiveAt: null,
      source: input.source,
      requestTime: input.requestTime,
    });
  }

  /**
   * Arm the next submission episode at exact requestTime. The episode
   * number is the next SUBMITTED sequence (no new fact exists yet in this
   * transaction), so the row deterministically aligns with the next
   * SUBMITTED fact and its incident. Replays converge via UNIQUE.
   * Legacy WAITING without any SUBMITTED fact arms tracked episode 1 here;
   * this is not a claim about an historical submission count.
   */
  private async activateNextSubmissionEpisode(
    tx: JobCardTransaction,
    organizationId: string,
    jobCardId: string,
    command: 'REQUEST_REVISION' | 'WITHDRAW_FROM_APPROVAL',
    requestTime: Date,
    correctionDueAt: Date | null = null,
  ): Promise<number> {
    const episodeNo = await tx.getNextSubmittedSeqNo(organizationId, jobCardId);
    await tx.insertSubmissionEpisodeActivation({
      organizationId,
      jobCardId,
      episodeNo,
      activatedAt: requestTime,
      activatedByCommand: command,
      // OVR-5b §3: only a REQUEST_REVISION activation can carry one.
      correctionDueAt: command === 'REQUEST_REVISION' ? correctionDueAt : null,
    });
    return episodeNo;
  }

  /**
   * OVR-5b §3.4: the job's original effective submission deadline under the
   * current governing values, ignoring any correction. Null means the job has
   * no submission lateness today and keeps none.
   */
  private async originalSubmissionDeadline(
    tx: JobCardTransaction,
    job: JobCard,
  ): Promise<Date | null> {
    const phaseDeadline = job.scheduledEndsAt
      ?? (job.type === 'SALES_MEETING' ? null : job.scheduledAt);
    if (phaseDeadline === null && job.dueDate === null) return null;
    // The due-date fallback is the only timezone-dependent branch, exactly as
    // the shared producer resolves it.
    const timezone = phaseDeadline === null
      ? await tx.getOrganizationTimezone(job.organizationId)
      : 'UTC';
    return effectiveSubmissionDeadlineAt({
      scheduledEndsAt: job.scheduledEndsAt,
      scheduledAt: job.scheduledAt,
      type: job.type,
      dueDate: job.dueDate,
      timezone,
    });
  }

  /** OVR-5b §3.1 accepted bound: 1 hour to 14 days after the arming instant. */
  private assertCorrectionDeadlineBoundsValue(correction: Date, reservedAt: Date): void {
    const value = correction.getTime();
    const earliest = reservedAt.getTime() + CORRECTION_DEADLINE_MIN_HOURS * 3_600_000;
    const latest = reservedAt.getTime() + CORRECTION_DEADLINE_MAX_DAYS * 86_400_000;
    if (Number.isNaN(value) || value < earliest || value > latest) {
      throw correctionDueAtError(CORRECTION_DUE_AT_BOUNDS_MESSAGE);
    }
  }

  /**
   * OVR-5b §3.1 reservation preflight: validate the supplied correction
   * deadline against `reservedAt`. Skipped when §3.4 applies (no original
   * deadline), so a syntactically valid value is ignored there.
   */
  private async assertCorrectionDeadlineBounds(
    tx: JobCardTransaction,
    job: JobCard,
    correctionDueAt: string,
    reservedAt: Date,
  ): Promise<void> {
    if (await this.originalSubmissionDeadline(tx, job) === null) return;
    this.assertCorrectionDeadlineBoundsValue(new Date(correctionDueAt), reservedAt);
  }

  /**
   * OVR-5b §3: the value persisted on the REQUEST_REVISION activation row.
   * Re-validates the bound against the same reserved_at the finalize commits,
   * materializes the 24h default, and returns NULL when the job has no
   * original deadline.
   */
  private async resolveStoredCorrectionDueAt(
    tx: JobCardTransaction,
    job: JobCard,
    supplied: string | undefined,
    reservedAt: Date,
  ): Promise<Date | null> {
    if (await this.originalSubmissionDeadline(tx, job) === null) return null;
    const correction = supplied === undefined
      ? new Date(reservedAt.getTime() + CORRECTION_DEADLINE_DEFAULT_HOURS * 3_600_000)
      : new Date(supplied);
    this.assertCorrectionDeadlineBoundsValue(correction, reservedAt);
    return correction;
  }

  /**
   * Resolve the semantic delay episode closed by a lifecycle command.
   * Materialization is intentionally separate: an on-time current revision
   * must not prevent recovery of an older open revision-bound incident.
   */
  private async resolveOverdueRecoveryTarget(
    tx: JobCardTransaction,
    actor: JobCardActor,
    jobCardId: string,
    job: JobCard,
    command: LifecycleCommand,
  ): Promise<OverdueRecoveryTarget | null> {
    const scope = { organizationId: actor.organizationId, jobCardId };
    const pendingSubmissionTarget = async (): Promise<OverdueRecoveryTarget> => ({
      ...scope,
      delayType: 'LATE_SUBMISSION',
      episodeNo: await tx.getNextSubmittedSeqNo(actor.organizationId, jobCardId),
    });
    const approvalWaitTarget = async (): Promise<OverdueRecoveryTarget | null> => {
      const fact = await tx.getLatestSubmittedFact(actor.organizationId, jobCardId);
      if (fact === null) return null;
      return {
        ...scope,
        delayType: 'APPROVAL_WAIT',
        episodeNo: fact.seqNo,
      };
    };

    switch (command) {
      case 'START':
      case 'RECORD_PAST_MEETING':
        return job.status === 'ACCEPTED'
          ? { ...scope, delayType: 'LATE_START', episodeNo: 1 }
          : null;
      case 'SUBMIT_FOR_APPROVAL':
        return job.status === 'IN_PROGRESS' ? pendingSubmissionTarget() : null;
      case 'APPROVE':
      case 'REQUEST_REVISION':
      case 'WITHDRAW_FROM_APPROVAL':
        return job.status === 'WAITING_APPROVAL' ? approvalWaitTarget() : null;
      case 'CANCEL':
        if (job.status === 'NEW' || job.status === 'ACCEPTED') {
          // A management schedule edit can return an accepted job to NEW
          // while leaving its already-open LATE_START history unresolved.
          return { ...scope, delayType: 'LATE_START', episodeNo: 1 };
        }
        if (job.status === 'IN_PROGRESS' || job.status === 'REVISION_REQUESTED') {
          return pendingSubmissionTarget();
        }
        if (job.status === 'WAITING_APPROVAL') return approvalWaitTarget();
        return null;
      default:
        return null;
    }
  }

  private async recoverOverdueIncident(
    tx: JobCardTransaction,
    identity: OverdueRecoveryTarget,
    actor: JobCardActor,
    requestTime: Date,
  ): Promise<void> {
    await tx.recoverOverdueIncidentEpisode({
      organizationId: identity.organizationId,
      jobCardId: identity.jobCardId,
      delayType: identity.delayType,
      episodeNo: identity.episodeNo,
      recoveredAt: requestTime,
      recoveryActorUserId: actor.id,
    });
  }

  /**
   * OVR-5b §4.1–§4.7: the authorized deadline extension of one management
   * patch. Under the NEW field values it evaluates, per open deadline
   * obligation, that delay type's first-late boundary:
   *
   * - `null` => the patch removes the governing boundary of a still-open
   *   obligation: rejected with `OPEN_LATENESS_DEADLINE_REQUIRED` (§4.3);
   * - after the patch instant => the obligation is no longer late: every open
   *   row of that (job, delay type, episode) is ended with the reason, the
   *   actor, the instant and the appended revision (§4.6);
   * - at or before the patch instant => still late, nothing is ended (§4.2).
   *
   * Only `LATE_START` episode 1 and the current `LATE_SUBMISSION` episode take
   * part. `APPROVAL_WAIT` is management delay with no schedule deadline and is
   * never ended (§4.4). A missing reason is rejected before any ending (§4.5).
   */
  private async endOpenObligationsByExtension(
    tx: JobCardTransaction,
    input: {
      organizationId: string;
      jobCardId: string;
      job: JobCard;
      actorId: string;
      requestTime: Date;
      reason: string | null;
      scheduleRevisionNo: number;
    },
  ): Promise<{
    delayTypes: OpenDeadlineDelayType[];
    endings: Array<{
      delayType: OpenDeadlineDelayType;
      episodeNo: number;
      previousFirstLateAt: string;
      newFirstLateAt: string;
    }>;
    reason: string;
  } | null> {
    const open = await tx.listOpenDeadlineIncidents({
      organizationId: input.organizationId,
      jobCardId: input.jobCardId,
    });
    if (open.length === 0) return null;

    const currentEpisodeNo = await tx.getNextSubmittedSeqNo(
      input.organizationId, input.jobCardId,
    );
    // The correction deadline of the evaluated submission episode belongs to
    // the §3 effective-deadline formula; the LATE_START boundary needs none.
    let submissionFirstLateAt: Date | null | undefined;
    const lateStartFirstLateAt = lateStartDeadlineAt(input.job.scheduledEndsAt);
    const groups = new Map<string, {
      delayType: OpenDeadlineDelayType;
      episodeNo: number;
      newFirstLateAt: Date;
    }>();

    for (const incident of open) {
      if (incident.delayType === 'LATE_START' && incident.episodeNo !== 1) continue;
      if (incident.delayType === 'LATE_SUBMISSION'
        && incident.episodeNo !== currentEpisodeNo) continue;
      let firstLateAt: Date | null;
      if (incident.delayType === 'LATE_START') {
        firstLateAt = lateStartFirstLateAt;
      } else {
        if (submissionFirstLateAt === undefined) {
          const activation = await tx.getSubmissionEpisodeActivation(
            input.organizationId, input.jobCardId, currentEpisodeNo,
          );
          const phaseDeadline = input.job.scheduledEndsAt
            ?? (input.job.type === 'SALES_MEETING' ? null : input.job.scheduledAt);
          const timezone = phaseDeadline === null && input.job.dueDate !== null
            ? await tx.getOrganizationTimezone(input.organizationId)
            : 'UTC';
          const effective = effectiveSubmissionDeadlineAt({
            scheduledEndsAt: input.job.scheduledEndsAt,
            scheduledAt: input.job.scheduledAt,
            type: input.job.type,
            dueDate: input.job.dueDate,
            timezone,
            correctionDueAt: activation?.correctionDueAt ?? null,
          });
          submissionFirstLateAt = effective === null
            ? null
            : submissionBreachInstant(effective);
        }
        firstLateAt = submissionFirstLateAt;
      }
      if (firstLateAt === null) {
        throw new AppError(
          'OPEN_LATENESS_DEADLINE_REQUIRED',
          409,
          'Gecikmesi açık işin son tarihi kaldırılamaz; ileri bir tarih seçin.',
        );
      }
      if (firstLateAt.getTime() <= input.requestTime.getTime()) continue;
      groups.set(`${incident.delayType}:${incident.episodeNo}`, {
        delayType: incident.delayType,
        episodeNo: incident.episodeNo,
        newFirstLateAt: firstLateAt,
      });
    }

    if (groups.size === 0) return null;
    if (input.reason === null) {
      const message = 'Gecikmeyi sonlandıran tarih değişikliği için gerekçe yazın.';
      throw new AppError('DEADLINE_EXTENSION_REASON_REQUIRED', 400, message, {
        fieldErrors: { deadlineExtensionReason: message },
      });
    }

    const endings: Array<{
      delayType: OpenDeadlineDelayType;
      episodeNo: number;
      previousFirstLateAt: string;
      newFirstLateAt: string;
    }> = [];
    for (const group of groups.values()) {
      const ended = await tx.endOverdueIncidentEpisode({
        organizationId: input.organizationId,
        jobCardId: input.jobCardId,
        delayType: group.delayType,
        episodeNo: group.episodeNo,
        endedAt: input.requestTime,
        endedByUserId: input.actorId,
        endReason: 'DEADLINE_EXTENDED',
        endNote: input.reason,
        endedByScheduleRevisionNo: input.scheduleRevisionNo,
      });
      // The canonical row of the episode is its earliest breach, exactly as
      // the reminder worker selects it; its own deadline_at is the first-late
      // boundary that governed before the extension.
      const canonical = [...ended].sort((left, right) => (
        left.breachedAt.getTime() - right.breachedAt.getTime()
        || left.id.localeCompare(right.id)
      ))[0];
      if (!canonical) continue;
      endings.push({
        delayType: group.delayType,
        episodeNo: group.episodeNo,
        previousFirstLateAt: canonical.deadlineAt.toISOString(),
        newFirstLateAt: group.newFirstLateAt.toISOString(),
      });
    }
    if (endings.length === 0) return null;
    return {
      delayTypes: [...new Set(endings.map((ending) => ending.delayType))],
      endings,
      reason: input.reason,
    };
  }

  private async materializeOverdueBreachForCommand(
    tx: JobCardTransaction,
    actor: JobCardActor,
    jobCardId: string,
    job: JobCard,
    command: LifecycleCommand,
    requestTime: Date,
  ): Promise<OverdueIncidentIdentity | null> {
    const scope = { organizationId: actor.organizationId, jobCardId };
    switch (command) {
      case 'ACCEPT_ASSIGNMENT': {
        // The commitment starts here: accepting an already-past end opens
        // a LATE_START incident at acceptance (never backdated before it).
        // runLifecycle deliberately does NOT recover it (see below).
        if (job.status !== 'NEW') return null;
        return this.materializeLateStartIfBreached(tx, {
          ...scope,
          scheduledEndsAt: job.scheduledEndsAt,
          acceptedAtOverride: requestTime,
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          source: 'TRANSITION',
          requestTime,
        });
      }
      case 'START':
      case 'RECORD_PAST_MEETING': {
        if (job.status !== 'ACCEPTED') return null;
        return this.materializeLateStartIfBreached(tx, {
          ...scope,
          scheduledEndsAt: job.scheduledEndsAt,
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          source: 'TRANSITION',
          requestTime,
        });
      }
      case 'SUBMIT_FOR_APPROVAL': {
        if (job.status !== 'IN_PROGRESS') return null;
        // Same job-lock discipline as the accountability fact below: the
        // sequence read here and the fact insert later in this transaction
        // observe the same MAX, so incident and fact share the episode.
        const episodeNo = await tx.getNextSubmittedSeqNo(
          actor.organizationId, jobCardId,
        );
        return this.materializeLateSubmissionIfBreached(tx, {
          ...scope,
          scheduledEndsAt: job.scheduledEndsAt,
          scheduledAt: job.scheduledAt,
          type: job.type,
          dueDate: job.dueDate,
          episodeNo,
          allowStartedAtFallback: true,
          scheduleRevisionNo: null,
          revisionEffectiveAt: null,
          source: 'TRANSITION',
          requestTime,
        });
      }
      case 'APPROVE':
      case 'REQUEST_REVISION':
      case 'WITHDRAW_FROM_APPROVAL': {
        if (job.status !== 'WAITING_APPROVAL') return null;
        return this.materializeApprovalWaitIfBreached(tx, {
          ...scope, source: 'TRANSITION', requestTime,
        });
      }
      case 'CANCEL': {
        // Cancel exits exactly the delay its current state represents; no
        // unbounded sweep. NEW has no commitment and proves no breach.
        if (job.status === 'WAITING_APPROVAL') {
          return this.materializeApprovalWaitIfBreached(tx, {
            ...scope, source: 'TRANSITION', requestTime,
          });
        }
        if (job.status === 'ACCEPTED') {
          return this.materializeLateStartIfBreached(tx, {
            ...scope,
            scheduledEndsAt: job.scheduledEndsAt,
            scheduleRevisionNo: null,
            revisionEffectiveAt: null,
            source: 'TRANSITION',
            requestTime,
          });
        }
        if (job.status === 'IN_PROGRESS') {
          const episodeNo = await tx.getNextSubmittedSeqNo(
            actor.organizationId, jobCardId,
          );
          return this.materializeLateSubmissionIfBreached(tx, {
            ...scope,
            scheduledEndsAt: job.scheduledEndsAt,
            scheduledAt: job.scheduledAt,
            type: job.type,
            dueDate: job.dueDate,
            episodeNo,
            allowStartedAtFallback: true,
            scheduleRevisionNo: null,
            revisionEffectiveAt: null,
            source: 'TRANSITION',
            requestTime,
          });
        }
        if (job.status === 'REVISION_REQUESTED') {
          return this.materializeCurrentSubmissionIfBreached(tx, {
            ...scope,
            job,
            source: 'TRANSITION',
            requestTime,
          });
        }
        return null;
      }
      default:
        return null;
    }
  }

  private intentClaim(
    actor: JobCardActor,
    jobCardId: string,
    clientActionId: string,
    definition: LifecycleDefinition,
    input: { expectedVersion: number },
    actionLocation?: LifecycleLocationCapture,
  ): LifecycleIntentClaim {
    return {
      organizationId: actor.organizationId,
      userId: actor.id,
      clientActionId,
      operationKey: `${definition.operationKey}:${jobCardId}`,
      command: definition.command,
      expectedVersion: input.expectedVersion,
      // JobCard critical-action request identity (AUDIT-0 remediation, F5):
      // expectedVersion is a concurrency precondition and part of the
      // semantic request.
      ...approvalIdentity(lifecycleRequestHash({
        command: definition.command,
        jobCardId,
        expectedVersion: input.expectedVersion,
        note: definition.note,
        revisionReason: definition.revisionReason,
        cancelReason: definition.cancelReason,
        followUpProposal: definition.followUpProposal ?? null,
        approveFollowUp: definition.approveFollowUp ?? null,
        locationCapture: actionLocation ?? null,
        ...(definition.cancelContinuity ? { cancelContinuity: definition.cancelContinuity } : {}),
        ...(definition.assignmentReason ? { assignmentReason: definition.assignmentReason } : {}),
        // OVR-5b §3.8: only when the client sent it.
        ...(definition.correctionDueAt === undefined
          ? {}
          : { correctionDueAt: definition.correctionDueAt }),
        // SALE-002 §5.4: present only when sent, so pre-S3 hashes are stable.
        ...(definition.saleDelivery ? { delivery: definition.saleDelivery } : {}),
        // PM past-meeting recovery: present only for RECORD_PAST_MEETING.
        ...(definition.meetingAt !== undefined ? { meetingAt: definition.meetingAt } : {}),
      }), definition.releaseHeldSlot, definition.fieldVerification, definition),
    };
  }

  /**
   * Normalize + validate a follow-up proposal against the source Job and the
   * acting role. Shared by Staff submission and Manager approval so the
   * mandatory invariant has one server-side truth.
   */
  private async validateFollowUpProposal(
    actor: JobCardActor,
    job: JobCard,
    input: FollowUpProposalInput | undefined,
    requestTime: Date,
    lockedAssignees: ReadonlyMap<string, JobCardAssignee>,
    context: {
      followUpRequired: boolean;
      meetingAt: string | null;
      enforceMinimumLead?: boolean;
    } = { followUpRequired: false, meetingAt: null },
  ): Promise<ValidatedFollowUpProposal> {
    if (!input || typeof input !== 'object') {
      throw new AppError('FOLLOW_UP_PROPOSAL_REQUIRED', 400, 'Takip işi planı zorunludur.');
    }
    const scheduled = isoInstant(input.scheduledAt, 'followUpProposal.scheduledAt');
    const scheduledAt = new Date(scheduled);
    if (scheduledAt.valueOf() <= requestTime.valueOf()) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Takip işi planı için gelecek bir tarih zorunludur.',
      );
    }
    if (context.enforceMinimumLead !== false) {
      assertFollowUpMinimumLead({
        meetingAt: context.meetingAt,
        requestTime,
        scheduledAt,
      });
    }
    // WEEKLY_REPORT stays closed: no public creation path exists yet, so it
    // must never be proposed (or built) as a follow-up child.
    if (input.type === 'WEEKLY_REPORT' || input.type === 'SALE'
      || !(JOB_CARD_TYPES as readonly string[]).includes(input.type)) {
      throw new AppError('FOLLOW_UP_PROPOSAL_INVALID', 400, 'Takip işi türü geçersizdir.');
    }
    if (context.followUpRequired && input.type !== 'SALES_MEETING') {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Müşteri ziyareti takip işi Sales Meeting olmalıdır.',
      );
    }
    if (actor.role === 'STAFF' && input.type !== defaultFollowUpType(job.type)) {
      throw new AppError('FORBIDDEN', 403, 'Personel takip işi türünü değiştiremez.');
    }
    if (job.customerId === null && input.type !== 'GENERAL_TASK') {
      throw new AppError(
        'FOLLOW_UP_SOURCE_CUSTOMER_REQUIRED',
        409,
        'Bu takip işi türü için kaynak JobCard müşteriye bağlı olmalıdır.',
      );
    }
    const assignee = lockedAssignees.get(input.assignedTo);
    if (!assignee) {
      throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
    }
    assertCanCreateForAssignee(actor, assignee);
    const followUpInstructions = boundedTrimmedString(
      input.followUpInstructions,
      'followUpProposal.followUpInstructions',
      1,
      4_000,
    );
    // WORKING-DAY contract reconciliation: this is the shared seam for Staff
    // submission and Manager approval, i.e. an explicit human choice. A
    // human-supplied organization-local Sunday is accepted and persisted
    // verbatim — including approving a persisted human-origin (STAFF_ADJUSTED)
    // Sunday proposal. The automatic candidate generator still never proposes
    // Sunday, so a SYSTEM proposal arrives here already working-day valid.
    return {
      scheduledAt,
      type: input.type,
      assignedTo: input.assignedTo,
      followUpInstructions,
      assignee,
    };
  }

  /** Caller holds the Customer row lock, after User/JobCard locks. */
  private async assertCustomerVisitUnique(
    tx: JobCardTransaction,
    actor: JobCardActor,
    input: {
      customerId: string | null; jobType: JobCardType; proposedAt: Date | null;
      scheduledEndsAt?: string | null; assignedTo: string;
      engagementKind: JobCardEngagementKind | null; excludeJobId?: string;
    },
  ): Promise<void> {
    if (input.jobType !== 'SALES_MEETING' || input.customerId === null
      || input.proposedAt === null || input.engagementKind === null) return;
    const startsAt = input.proposedAt.toISOString();
    const endsAt = input.scheduledEndsAt ?? canonicalScheduledEnd('SALES_MEETING', startsAt);
    if (endsAt === null) throw validation('scheduledAt');
    const duplicate = await tx.findCustomerVisitDuplicate({
      organizationId: actor.organizationId, customerId: input.customerId,
      assignedTo: input.assignedTo, engagementKind: input.engagementKind,
      startsAt, endsAt, excludeJobId: input.excludeJobId,
    });
    if (duplicate) throw new AppError(
      'CUSTOMER_VISIT_DUPLICATE', 409,
      'Aynı müşteri, personel ve ziyaret türü için bu saat aralığında zaten bir plan bulunuyor.',
      { conflicts: actor.role === 'STAFF' ? [] : [duplicate] },
    );
  }

  /** Duplicate authorization and frequency observation remain independent. */
  private async assessCustomerSchedule(
    tx: JobCardTransaction,
    actor: JobCardActor,
    input: {
      customerId: string | null; proposedAt: Date | null; jobType: JobCardType;
      scheduledEndsAt?: string | null; assignedTo: string;
      engagementKind: JobCardEngagementKind | null; excludeJobId?: string;
    },
  ): Promise<CustomerFrequencyAdvisory | null> {
    await this.assertCustomerVisitUnique(tx, actor, input);
    if (input.proposedAt === null) return null;
    const evaluation = await evaluateCustomerSchedule({
      reader: tx, organizationId: actor.organizationId, ...input, proposedAt: input.proposedAt, now: this.now(),
    });
    return evaluation.frequencyCount > FREQUENT_VISIT_ADVISORY_THRESHOLD
      ? { source: 'SYSTEM', windowDays: FREQUENT_VISIT_WINDOW_DAYS, countIncludingCandidate: evaluation.frequencyCount }
      : null;
  }

  private async resolveApproveFollowUp(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    input: ApproveFollowUpInput | undefined,
    requestTime: Date,
    lockedAssignees: ReadonlyMap<string, JobCardAssignee>,
  ): Promise<{
    proposal: ValidatedFollowUpProposal;
    priority: JobCardPriority;
    dueDate: string | null;
  } | null> {
    // GY has no staff proposal. Only the locked submission can authorize a manager plan.
    const review = tx.routineDecision;
    if (review?.end) return null;
    if (review && input?.scheduledAt === undefined) {
      if (input !== undefined) throw validation('followUp');
      const proposal = await this.autoScheduleFollowUpProposal(tx, actor, job, requestTime,
        review.meetingAt, true, undefined, undefined, lockedAssignees,
        { outcome: review.days === 14 ? 'POSITIVE' : null, nextFollowUpAt: null });
      return { proposal, priority: normalizePriority(undefined), dueDate: null };
    }
    if (review && input?.type !== 'SALES_MEETING') throw validation('followUp.type');
    const meetingDetails = job.type === 'SALES_MEETING'
      ? await tx.getSubmissionMeetingDetails(actor.organizationId, job.id)
      : null;
    const followUpRequired = tx.nonRoutinePlan
      ?? (!!review || requiresMandatoryFollowUpProposal({ ...job, ...meetingDetails }));
    const persisted = job.followUpProposedAt !== null
      && job.followUpProposedType !== null
      && job.followUpProposedAssignee !== null
      && job.followUpProposalInstructions !== null;
    // Owner decision 2026-11-23: every Product Delivery must carry its
    // products, and approval-time follow-ups have no delivery-item input.
    // A Product Delivery follow-up is created only from the dedicated
    // follow-up screen (and future SALE approval), never from this path.
    const proposedType = input?.type ?? job.followUpProposedType ?? null;
    if (proposedType === 'PRODUCT_DELIVERY') {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Ürün teslimi takibi onay sırasında açılamaz; ürünleriyle birlikte Takip işi oluştur ekranından açın.',
      );
    }
    if (!persisted && !input) {
      if (followUpRequired) {
        throw new AppError('FOLLOW_UP_PROPOSAL_REQUIRED', 400, 'Takip işi planı zorunludur.');
      }
      return null;
    }
    if (!followUpRequired && !persisted && input) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Bu iş türü için takip işi planı desteklenmiyor.',
      );
    }
    const managerProvidedSchedule = input?.scheduledAt !== undefined;
    if (followUpRequired
      && persisted
      && job.followUpProposalOrigin === 'SYSTEM'
      && !managerProvidedSchedule) {
      // D1: omitting scheduledAt keeps server-side automatic slot selection,
      // but manager-supplied semantic overrides (type/assignee/instructions)
      // remain authoritative — the same merge the persisted-proposal branch
      // below applies. Availability, authorization, and locking therefore run
      // against the final overridden values, never stale persisted ones.
      const proposal = await this.autoScheduleFollowUpProposal(
        tx,
        actor,
        job,
        requestTime,
        meetingDetails?.meetingAt ?? null,
        true,
        {
          type: input?.type ?? job.followUpProposedType!,
          assignedTo: input?.assignedTo ?? job.followUpProposedAssignee!,
          followUpInstructions: input?.followUpInstructions ?? job.followUpProposalInstructions!,
        },
        new Date(job.followUpProposedAt!),
        lockedAssignees,
      );
      return {
        proposal,
        priority: normalizePriority(input?.priority),
        dueDate: normalizeFollowUpDueDate(input?.dueDate, proposal.type),
      };
    }
    const proposalInput = managerProvidedSchedule
      ? input
      : (persisted ? {
        scheduledAt: job.followUpProposedAt!,
        type: input?.type ?? job.followUpProposedType!,
        assignedTo: input?.assignedTo ?? job.followUpProposedAssignee!,
        followUpInstructions: input?.followUpInstructions ?? job.followUpProposalInstructions!,
      } : undefined);
    const proposal = await this.validateFollowUpProposal(
      actor,
      job,
      proposalInput,
      requestTime,
      lockedAssignees,
      {
        followUpRequired,
        meetingAt: meetingDetails?.meetingAt ?? null,
        // Proposals persisted before the 15-minute policy are legacy data;
        // approving them must remain backward compatible. New/edited proposals
        // are validated at submission or when the Manager supplies an override.
        enforceMinimumLead: input !== undefined || !persisted,
      },
    );
    const priority = normalizePriority(input?.priority);
    const dueDate = normalizeFollowUpDueDate(input?.dueDate, proposal.type);
    if (job.customerId !== null) {
      const customer = await tx.getCustomerForUpdate(actor.organizationId, job.customerId);
      if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    }
    return { proposal, priority, dueDate };
  }

  private async autoScheduleFollowUpProposal(
    tx: JobCardTransaction,
    actor: JobCardActor,
    job: JobCard,
    requestTime: Date,
    meetingAt: string | null,
    lockCustomer: boolean,
    input?: FollowUpProposalInput,
    preferredAt?: Date,
    lockedAssignees?: ReadonlyMap<string, JobCardAssignee>,
    targetContext: {
      outcome: MeetingOutcome | null;
      nextFollowUpAt: string | null;
    } = { outcome: null, nextFollowUpAt: null },
  ): Promise<ValidatedFollowUpProposal> {
    const type = input?.type ?? defaultFollowUpType(job.type);
    if (!(JOB_CARD_TYPES as readonly string[]).includes(type) || type !== 'SALES_MEETING') {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Müşteri ziyareti takip işi Sales Meeting olmalıdır.',
      );
    }
    if (actor.role === 'STAFF' && type !== defaultFollowUpType(job.type)) {
      throw new AppError('FORBIDDEN', 403, 'Personel takip işi türünü değiştiremez.');
    }
    if (job.customerId === null) {
      throw new AppError(
        'FOLLOW_UP_SOURCE_CUSTOMER_REQUIRED',
        409,
        'Bu takip işi türü için kaynak JobCard müşteriye bağlı olmalıdır.',
      );
    }
    const assignedTo = input?.assignedTo ?? job.assignedTo;
    const assignee = lockedAssignees?.get(assignedTo);
    if (!assignee) {
      throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
    }
    assertCanCreateForAssignee(actor, assignee);
    if (lockCustomer && job.customerId !== null) {
      const customer = await tx.getCustomerForUpdate(actor.organizationId, job.customerId);
      if (!customer) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    }

    const slot = await this.automaticFollowUpSlot(tx, actor, job, assignedTo, requestTime, meetingAt,
      { ...targetContext, excludeJobId: job.id }, preferredAt);
    return {
      scheduledAt: slot.startsAt, type, assignedTo, assignee,
      followUpInstructions: input === undefined
        ? defaultFollowUpInstructions(job.title)
        : boundedTrimmedString(input.followUpInstructions, 'followUpProposal.followUpInstructions', 1, 4_000),
    };
  }

  private async automaticFollowUpSlot(
    tx: Pick<JobCardTransaction, 'getOrganizationTimezone' | 'listAssigneeCalendarIntervals'>,
    actor: JobCardActor, job: JobCard, assignedTo: string, requestTime: Date, meetingAt: string | null,
    targetContext: { outcome: MeetingOutcome | null; nextFollowUpAt: string | null; timezone?: string; excludeJobId: string | null },
    preferredAt?: Date,
  ): Promise<AvailableSlotCandidate> {
    const type = 'SALES_MEETING';
    const policyEarliestAt = earliestFollowUpAllowedAt({
      meetingAt: meetingAt === null ? null : new Date(meetingAt),
      requestAt: requestTime,
    });
    const timezone = targetContext.timezone ?? await tx.getOrganizationTimezone(actor.organizationId);
    // Target-first automatic scheduling (TARGET_TOLERANCE=NONE): the desired
    // start is the persisted SYSTEM target when re-running at Manager
    // approval, otherwise the JOB-008 target (Staff nextFollowUpAt, else +7 /
    // +14 calendar days by outcome). The effective start never precedes the
    // 15-minute floor; the search horizon is resolved below.
    const desiredTargetAt = preferredAt
      ?? followUpTargetInstant({
        evaluatedAt: requestTime,
        sourceScheduledAt: job.scheduledAt ? new Date(job.scheduledAt) : null,
        timezone,
        durationMs: canonicalScheduledDurationMs(type),
        outcome: targetContext.outcome,
        nextFollowUpAt: targetContext.nextFollowUpAt,
      });
    const effectiveTargetAt = desiredTargetAt.valueOf() > policyEarliestAt.valueOf()
      ? desiredTargetAt
      : policyEarliestAt;
    // Lazy candidate selection: only the actually inspected prefix of the
    // 30-day horizon is ever generated. Snapshot bounds come from a constant
    // search envelope instead of the last materialized candidate, so the
    // iterator is never exhausted merely to discover query bounds.
    const durationMs = canonicalScheduledDurationMs(type);
    if (durationMs === null) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        409,
        'Otomatik takip zamanı bulunamadı. Lütfen tarihi manuel seçin.',
      );
    }
    // JOB-008: the 30-day envelope stays anchored at the lead floor; a
    // target beyond it (e.g. a distant Staff nextFollowUpAt) gets its own
    // envelope anchored at the target instead of failing outright.
    const floorHorizonAt = resolveFollowUpSearchHorizonAt(policyEarliestAt, timezone);
    const horizonAnchorAt = effectiveTargetAt.valueOf() >= floorHorizonAt.valueOf()
      ? effectiveTargetAt
      : policyEarliestAt;
    const horizonAt = resolveFollowUpSearchHorizonAt(horizonAnchorAt, timezone);
    const slotCandidates = iterateFollowUpSlotCandidates({
      earliestAllowedAt: effectiveTargetAt,
      horizonAnchorAt,
      type,
      timezone,
    });
    const firstSlot = slotCandidates.next();
    if (firstSlot.done) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        409,
        'Otomatik takip zamanı bulunamadı. Lütfen tarihi manuel seçin.',
      );
    }
    const firstCandidate = firstSlot.value;

    const assigneeIntervals = await tx.listAssigneeCalendarIntervals(
      actor.organizationId,
      assignedTo,
      firstCandidate.startsAt,
      new Date(horizonAt.valueOf() + durationMs),
      targetContext.excludeJobId,
      this.calendar.enabled,
    );
    const blockers = assigneeIntervals.map((interval) => ({
      startsAt: new Date(interval.startsAt),
      endsAt: new Date(interval.endsAt),
    }));
    let current: IteratorResult<AvailableSlotCandidate, void> = { done: false, value: firstCandidate };
    while (!current.done) {
      const candidate = current.value;
      if (!isFollowUpSlotBlocked(candidate, blockers)) {
        return candidate;
      }
      current = slotCandidates.next();
    }
    throw new AppError(
      'FOLLOW_UP_PROPOSAL_INVALID',
      409,
      '30 günlük aralıkta uygun takip zamanı bulunamadı. Lütfen tarihi manuel seçin.',
    );
  }

  private projectEvaluation(
    actor: JobCardActor,
    evaluation: CustomerScheduleEvaluation,
  ): RoleProjectedCustomerScheduleEvaluation {
    if (actor.role === 'STAFF') {
      return { level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null, suggestedAlternativeAt: null };
    }

    return {
      level: evaluation.level,
      safeMessage: evaluation.safeMessage,
      conflicts: evaluation.conflicts,
      recentVisit: evaluation.recentVisit === null
        ? null
        : {
            ...evaluation.recentVisit,
            resultSummary: evaluation.recentVisit.resultSummary === null
              ? null
              : Array.from(evaluation.recentVisit.resultSummary).slice(0, 200).join(''),
          },
      suggestedAlternativeAt: evaluation.suggestedAlternativeAt,
    };
  }

  // D03-6: a saved flexible declaration can be evaluated before effect
  // confirmation. This read neither confirms the effect nor reserves a slot.
  async readTimePreferenceReceipt(actor: JobCardActor, id: string, action: string) {
    const jobCardId = uuidString(id, 'jobCardId').toLowerCase();
    const clientActionId = requireActionId(action);
    if (actor.role !== 'STAFF') throw new AppError('FORBIDDEN', 403, 'Yalnız atanan personel kontrol edebilir.');
    const missing = () => new AppError('JOB_CARD_NOT_FOUND', 404, 'İş bulunamadı.');
    if (!this.repository.withMeetingSnapshot) throw missing();
    return this.repository.withMeetingSnapshot(async reader => {
      const job = await this.findReadableMeetingJob(actor, jobCardId, reader);
      const staff = await reader.getAssignee(actor.organizationId, actor.id);
      if (!staff || !reader.preferenceReceipt) throw missing();
      assertCanCreateForAssignee(actor, staff);
      const preference = await reader.preferenceReceipt(actor.organizationId, job.id, actor.id, clientActionId);
      // Version and receipt share the authorized snapshot. Absence alone cannot
      // rule out a concurrent commit at the caller's expected version.
      return { jobCardId, jobCardVersion: job.version, clientActionId, preference };
    });
  }

  async previewDraftFollowUpTime(actor: JobCardActor, id: string, expectedVersion: number, includePreference = false) {
    const jobCardId = uuidString(id, 'jobCardId');
    if (actor.role !== 'STAFF') throw new AppError('FORBIDDEN', 403, 'Yalnız atanan personel öneri alabilir.');
    if (!this.repository.draftWritesEnabled || !this.repository.withMeetingSnapshot) {
      throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    }
    return this.repository.withMeetingSnapshot(async reader => {
      const job = await this.findReadableMeetingJob(actor, jobCardId, reader);
      const staff = await reader.getAssignee(actor.organizationId, actor.id);
      if (!staff) throw new AppError('FORBIDDEN', 403, 'Personel doğrulanamadı.');
      assertCanCreateForAssignee(actor, staff);
      const { suggestion } = await this.evaluateDraftTime(reader, actor, job, expectedVersion, this.now(),
        await reader.meetingSource?.(job), await reader.activeVisitCycle(job) ?? null);
      if (!includePreference) return suggestion;
      const lastPreference = await reader.lastPreference?.(actor.organizationId, job.id, actor.id) ?? null;
      return { ...suggestion, lastPreference };
    });
  }

  private async evaluateDraftTime(reader: MeetingSnapshotReader | JobCardTransaction, actor: JobCardActor,
    job: JobCard, expectedVersion: number, now: Date, source: ReturnType<MeetingSource> | undefined,
    visitCycle: NonNullable<JobCardMutationReceipt['visitCycle']> | null) {
    if (job.version !== expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'Kartı yenileyin.');
    const unavailable = () => new AppError('FOLLOW_UP_PROPOSAL_INVALID', 409,
      'Bu taslak için otomatik takip zamanı önerilemiyor.');
    if (job.status !== 'IN_PROGRESS' || !job.customerId) throw unavailable();
    if (source !== 'ROUTINE_ROOT' && source !== 'ACTIVE_MEMBER') throw unavailable();
    const customer = await reader.getSubmissionCustomer(actor.organizationId, job.customerId);
    if (!customer || customer.status === 'inactive') throw unavailable();
    const details = await reader.getSubmissionMeetingDetails(actor.organizationId, job.id);
    if (!details?.draft || !details.timezone || details.declarationEngagementKind !== job.engagementKind) {
      throw unavailable();
    }
    const { preview, projection, policyVersion } = evaluateDraft(
      { ...job, meetingSource: source, routineReview: await reader.meetingSource?.routineReview?.() }, details, details.draft, details.timezone, now);
    if (!preview || !projection || preview.plan.fixedAt !== null) throw unavailable();
    // The persisted legacy outcome is provisional until Staff confirms.
    // Use the same typed projection that confirmation will persist.
    // An authorized early START can leave the source occupying the G7/G14 target.
    // Retain it here just as in the preference write's availability check.
    const slot = await this.automaticFollowUpSlot(reader, actor, job, actor.id, now, details.meetingAt,
      { outcome: projection.outcome, nextFollowUpAt: null, timezone: details.timezone, excludeJobId: null });
    const context = {
      jobCardId: job.id, jobCardVersion: job.version, visitCycle, policyVersion,
      assignedTo: actor.id, type: preview.plan.type, timezone: preview.plan.timezone,
      targetDays: preview.plan.flexibleDays, scheduledAt: slot.startsAt.toISOString(),
      scheduledEndsAt: slot.endsAt.toISOString(),
    };
    // Equality marker only. Never accept this as a confirmation or write capability.
    const contextId = timeContextId(actor.organizationId, source, preview.confirmation.signature,
      this.calendar.enabled, context);
    return { suggestion: { ...context, contextId, evaluatedAt: now.toISOString() }, meetingAt: details.meetingAt };
  }

  private async assertPreferenceAvailable(tx: JobCardTransaction, actor: JobCardActor,
    assignedUserId: string, selectedAt: string) {
    const endsAt = canonicalScheduledEnd('SALES_MEETING', selectedAt);
    if (!endsAt) throw validation('selectedAt');
    try {
      // A new follow-up does not move or release the source meeting.
      await tx.assertCalendarAvailability({ organizationId: actor.organizationId, jobCardId: null, assignedUserId,
        startsAt: selectedAt, endsAt, includeCalendarEvents: this.calendar.enabled });
    } catch (error) {
      if (error instanceof AppError) throw projectCalendarConflict(actor, error);
      throw error;
    }
  }

  async saveDraftTimePreference(actor: JobCardActor, id: string, body: unknown) {
    const jobCardId = uuidString(id, 'jobCardId').toLowerCase();
    if (actor.role !== 'STAFF') throw new AppError('FORBIDDEN', 403, 'Yalnız atanan personel seçim yapabilir.');
    const missing = () => new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    if (!this.repository.draftWritesEnabled || !this.repository.withMeetingSnapshot) throw missing();
    const input = parseTimePreference(body);
    const { clientActionId, expectedVersion, selectedAt, reason, explanation } = input;
    const { organizationId } = actor;
    const result = await this.repository.executeCriticalAction({
      organizationId, userId: actor.id, clientActionId, operationKey: 'DRAFT_TIME_PREFERENCE',
      requestHash: createHash('sha256').update(JSON.stringify([jobCardId, input])).digest('hex'),
    }, async tx => {
      if (!tx.preference) throw missing();
      const staff = (await this.lockUsersInOrder(tx, organizationId, [actor.id])).get(actor.id);
      if (!staff) throw missing();
      assertCanCreateForAssignee(actor, staff);
      const refs = await tx.lockMeetingReferences({ organizationId, jobCardId, expectedVersion, staffId: actor.id });
      const job = await tx.getJobForUpdate(organizationId, jobCardId);
      if (!job || job.assignedTo !== actor.id) throw missing();
      assertSalesMeetingJob(job);
      assertCanEditMeetingResult(actor, job);
      const stale = () => new AppError('VERSION_CONFLICT', 409, 'Zaman önerisini yenileyin.');
      if (!refs || job.version !== expectedVersion) throw stale();
      const visit = await tx.preference.lockVisit(job);
      const now = this.now();
      const { suggestion, meetingAt } = await this.evaluateDraftTime(tx, actor, job, expectedVersion,
        now, visit.source, visit.target ?? null);
      if (input.contextId !== suggestion.contextId) throw stale();
      if ((selectedAt !== suggestion.scheduledAt) !== (reason !== null)) throw validation('reason');
      const scheduledAt = new Date(selectedAt);
      assertFollowUpMinimumLead({ meetingAt, requestTime: now, scheduledAt });
      await this.assertPreferenceAvailable(tx, actor, actor.id, selectedAt);
      const updated = await tx.bumpVersion(organizationId, jobCardId, expectedVersion);
      if (!updated) throw stale();
      const activity = await tx.appendActivity({ organizationId, jobCardId, actorId: actor.id,
        event: 'MEETING_DETAILS_UPDATED', clientActionId, metadata: { changedFields: ['timePreference'] } });
      const { evaluatedAt: verifiedAt, ...plan } = suggestion;
      const preference = { savedVersion: updated.version, suggestion: { ...plan, verifiedAt },
        selectedAt, reason, explanation };
      await tx.preference.append(organizationId, activity.id, preference);
      const realtimeEvents = await this.appendRealtimeForActivity(tx, {
        activity, organizationId, jobCardId, actorUserId: actor.id, event: 'MEETING_DETAILS_UPDATED',
        beforeAssigneeId: job.assignedTo, afterAssigneeId: job.assignedTo,
      });
      return { response: { jobCardId, jobCardVersion: updated.version, preference }, realtimeEvents };
    });
    if (result.kind === 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'İşlem sürüyor.');
    if (result.kind === 'completed') this.publishRealtime(result.realtimeEvents);
    else {
      await this.findReadableMeetingJob(actor, jobCardId);
      const staff = await this.repository.getAssignee(organizationId, actor.id);
      if (!staff) throw missing();
      assertCanCreateForAssignee(actor, staff);
    }
    return result.response;
  }

  async getFollowUpSuggestion(
    actor: JobCardActor,
    jobCardId: string,
    at?: string,
  ): Promise<FollowUpSuggestion> {
    const detail = await this.detail(actor, jobCardId);
    if (detail.type === 'SALE') throw new AppError('INVALID_JOB_TYPE', 400, 'Satış kaydı V1 takip işi kaynağı değildir.');
    const completedPostHoc = detail.status === 'COMPLETED';
    if (completedPostHoc) {
      // Post-hoc suggestions use the same management authorization as the
      // mutating createFollowUp path. Staff may still use this endpoint for
      // non-terminal mandatory proposal flows below.
      assertCanCreateFollowUp(actor);
    } else if (isTerminalJobStatus(detail.status)) {
      throw new AppError('INVALID_TRANSITION', 409, 'Bu iş için takip önerisi oluşturulamaz.');
    }
    const meetingDetails = detail.type === 'SALES_MEETING'
      ? await this.repository.findMeetingDetails(actor.organizationId, detail.id)
      : null;
    if (!completedPostHoc && meetingDetails) {
      assertV1Representable(meetingDetails.typedState, meetingDetails, detail.engagementKind ?? null);
    }
    if (at === undefined && !completedPostHoc && !requiresMandatoryFollowUpProposal({
      ...detail,
      ...meetingDetails,
    })) {
      throw new AppError(
        'FOLLOW_UP_PROPOSAL_INVALID',
        400,
        'Bu iş türü için takip işi önerisi bulunmuyor.',
      );
    }
    const timezone = await this.repository.getOrganizationTimezone(actor.organizationId);
    const defaultFields: FollowUpProposalFields = {
      scheduledAt: followUpTargetInstant({
        evaluatedAt: this.now(),
        sourceScheduledAt: detail.scheduledAt ? new Date(detail.scheduledAt) : null,
        timezone,
        durationMs: canonicalScheduledDurationMs(defaultFollowUpType(detail.type)),
        outcome: meetingDetails?.outcome ?? null,
        nextFollowUpAt: meetingDetails?.nextFollowUpAt ?? null,
      }),
      type: defaultFollowUpType(detail.type),
      assignedTo: detail.assignedTo,
      followUpInstructions: defaultFollowUpInstructions(detail.title),
    };
    const job: JobCard = {
      ...detail,
      sourceJobCardId: null,
      followUpInstructions: null,
    } as unknown as JobCard;

    if (at !== undefined) {
      const evaluatedAt = new Date(isoInstant(at, 'at'));
      const evaluation = await this.repository.executeTransaction((tx) => (
        evaluateCustomerSchedule({
          reader: tx,
          organizationId: actor.organizationId,
          customerId: detail.customerId,
          proposedAt: evaluatedAt,
          jobType: defaultFields.type,
          excludeJobId: detail.id,
          now: this.now(),
        })
      ));
      return {
        scheduledAt: null,
        type: defaultFields.type,
        assignedTo: defaultFields.assignedTo,
        followUpInstructions: defaultFields.followUpInstructions,
        evaluation: this.projectEvaluation(actor, evaluation),
      };
    }
    const fields = defaultFields;
    const finalEvaluation = await this.repository.executeTransaction((tx) => (
      evaluateCustomerSchedule({
        reader: tx,
        organizationId: actor.organizationId,
        customerId: job.customerId,
        proposedAt: fields.scheduledAt,
        jobType: fields.type,
        excludeJobId: job.id,
        now: this.now(),
      })
    ));
    return {
      scheduledAt: fields.scheduledAt.toISOString(),
      type: fields.type,
      assignedTo: fields.assignedTo,
      followUpInstructions: fields.followUpInstructions,
      evaluation: this.projectEvaluation(actor, finalEvaluation),
    };
  }

  async previewCustomerSchedule(
    actor: JobCardActor,
    input: CustomerSchedulePreviewInput,
  ): Promise<RoleProjectedCustomerScheduleEvaluation> {
    const proposedAt = new Date(isoInstant(input.scheduledAt, 'scheduledAt'));
    return this.repository.executeTransaction((tx) => this.previewInTransaction(tx, actor, input, proposedAt));
  }

  async availableSlots(
    actor: JobCardActor,
    input: AvailableSlotsInput,
  ): Promise<AvailableSlotsResponse> {
    assertCreateAssignmentRequest(actor, input.assignedTo);
    // The additive version precondition is only meaningful against a concrete
    // JobCard anchor; the HTTP parser enforces the same rule.
    if (input.expectedJobVersion !== undefined
      && (input.jobCardId === null || input.jobCardId === undefined)) {
      throw validation('expectedJobVersion');
    }
    const startsAt = new Date(isoInstant(input.scheduledAt, 'scheduledAt'));
    const canonicalEnd = canonicalScheduledEnd(input.type, input.scheduledAt);
    if (canonicalEnd === null) throw validation('scheduledAt');
    const requestedEndsAt = input.scheduledEndsAt === undefined
      ? null
      : new Date(isoInstant(input.scheduledEndsAt, 'scheduledEndsAt'));
    if (input.jobCardId === null || input.jobCardId === undefined) {
      if (requestedEndsAt !== null && requestedEndsAt.toISOString() !== canonicalEnd) {
        throw validation('scheduledEndsAt');
      }
    }
    const endsAt = requestedEndsAt ?? new Date(canonicalEnd);
    if (!isOnSiteJobType(input.type)) {
      throw validation('scheduledEndsAt');
    }
    return this.repository.executeTransaction((tx) => (
      this.availableSlotsInTransaction(tx, actor, input, startsAt, endsAt)
    ));
  }

  private async availableSlotsInTransaction(
    tx: JobCardTransaction,
    actor: JobCardActor,
    input: AvailableSlotsInput,
    startsAt: Date,
    endsAt: Date,
  ): Promise<AvailableSlotsResponse> {
    let excludeJobId: string | undefined;
    let effectiveEndsAt = endsAt;
    // Set only when the request supplied an additive version precondition, so
    // the legacy no-precondition receipt keeps exactly `{ slots }`.
    let versionedJobVersion: number | undefined;
    if (input.jobCardId !== null && input.jobCardId !== undefined) {
      const job = await tx.getJob(actor.organizationId, input.jobCardId);
      if (!job
        || job.organizationId !== actor.organizationId
        || !isOnSiteJobType(job.type)
        || job.type !== input.type
        || job.customerId !== input.customerId) {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      try {
        assertCanEdit(actor, job);
      } catch {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      excludeJobId = job.id;
      // The version precondition and the persisted duration both come from
      // this one JobCard read in this transaction; no second snapshot is used.
      if (input.expectedJobVersion !== undefined) versionedJobVersion = job.version;
      const persistedDurationMs = persistedScheduledDurationMs(
        job.scheduledAt,
        job.scheduledEndsAt,
      );
      if (persistedDurationMs !== null && persistedDurationMs > 0) {
        effectiveEndsAt = new Date(startsAt.valueOf() + persistedDurationMs);
      }
    }
    if (effectiveEndsAt.valueOf() <= startsAt.valueOf()) throw validation('scheduledEndsAt');
    const assignee = await tx.getAssignee(actor.organizationId, input.assignedTo);
    if (!assignee) throw new AppError('ASSIGNEE_NOT_FOUND', 404, 'Atanacak personel bulunamadı.');
    assertCanCreateForAssignee(actor, assignee);
    if (!(await tx.customerExists(actor.organizationId, input.customerId))) {
      throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    }
    // Eligibility and concealment keep their existing precedence: only a
    // reachable, editable job with an eligible assignee can reach this check.
    if (input.expectedJobVersion !== undefined
      && versionedJobVersion !== input.expectedJobVersion) {
      throw new AppError(
        'VERSION_CONFLICT',
        409,
        'JobCard başka bir işlem tarafından güncellendi.',
      );
    }

    const timezone = await tx.getOrganizationTimezone(actor.organizationId);
    const candidates = generateAvailableSlotCandidates({
      startsAt,
      endsAt: effectiveEndsAt,
      timezone,
      horizonDays: FOLLOW_UP_SEARCH_HORIZON_DAYS,
      notBefore: this.now(),
    });
    if (candidates.length === 0) {
      return versionedJobVersion === undefined
        ? { slots: [] }
        : { slots: [], jobVersion: versionedJobVersion };
    }

    const lastCandidate = candidates[candidates.length - 1]!;
    const assigneeIntervals = await tx.listAssigneeCalendarIntervals(
      actor.organizationId, input.assignedTo,
      new Date(startsAt.valueOf() - MAX_TZ_OFFSET_MS),
      new Date(lastCandidate.endsAt.valueOf() + MAX_TZ_OFFSET_MS),
      excludeJobId ?? null,
      this.calendar.enabled,
    );
    const available = filterAvailableSlotCandidates(
      candidates,
      assigneeIntervals.map((interval) => ({
        startsAt: new Date(interval.startsAt),
        endsAt: new Date(interval.endsAt),
      })),
    );
    const slots = available.map((slot) => ({
      startsAt: slot.startsAt.toISOString(),
      endsAt: slot.endsAt.toISOString(),
    }));
    return versionedJobVersion === undefined
      ? { slots }
      : { slots, jobVersion: versionedJobVersion };
  }

  private async previewInTransaction(
    tx: JobCardTransaction,
    actor: JobCardActor,
    input: CustomerSchedulePreviewInput,
    proposedAt: Date,
  ): Promise<RoleProjectedCustomerScheduleEvaluation> {
    let excludeJobId: string | undefined;
    if (input.jobCardId !== null && input.jobCardId !== undefined) {
      // Never trust a client-supplied exclude id. Load the Job under the same
      // organization and confirm the actor may reach it; derive excludeJobId
      // server-side from the authorized Job.
      const job = await tx.getJob(actor.organizationId, input.jobCardId);
      if (!job || (actor.role === 'STAFF' && job.assignedTo !== actor.id)) {
        throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
      }
      excludeJobId = job.id;
    }
    if (input.customerId !== null) {
      const exists = await tx.customerExists(actor.organizationId, input.customerId);
      if (!exists) throw new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
    }
    const evaluation = await evaluateCustomerSchedule({
      reader: tx,
      organizationId: actor.organizationId,
      customerId: input.customerId,
      proposedAt,
      jobType: input.type,
      engagementKind: input.engagementKind,
      excludeJobId,
      now: this.now(),
    });
    return this.projectEvaluation(actor, evaluation);
  }

  /**
   * Slice 2 advisory comparison. Resolves the canonical START reference for
   * the job inside the SUBMIT transaction and classifies the current SUBMIT
   * snapshot against it. Returns null (no comparison) when the SUBMIT
   * evidence is unavailable, no valid START reference exists, or the START
   * reference itself carries no coordinates. Never throws for missing
   * evidence: the submission always succeeds.
   */
  private async resolveSubmitLocationComparison(
    tx: JobCardTransaction,
    organizationId: string,
    jobCardId: string,
    submit: JobActionLocationCapture,
  ): Promise<JobActionLocationComparison | null> {
    if (submit.outcome !== 'CAPTURED') return null;
    const reference = await tx.findStartActionLocationForComparison(organizationId, jobCardId);
    if (!reference) return null;
    const policy = this.submitLocationComparisonPolicy();
    const distanceMeters = haversineMeters(
      reference.latitude,
      reference.longitude,
      submit.latitude,
      submit.longitude,
    );
    const outcome = classifySubmitLocationComparison({
      distanceMeters,
      startAccuracyMeters: reference.accuracyMeters,
      submitAccuracyMeters: submit.accuracyMeters,
      policy,
    });
    return { referenceActivityId: reference.activityId, distanceMeters, outcome };
  }

  private async resolveActionLocation(input: {
    organizationId: string;
    actorUserId: string;
    capture: StartLocationCapture;
    correlationId: string;
    /**
     * Slice 1: SUBMIT location is advisory, so a quota infrastructure
     * failure degrades to FAILED enrichment instead of aborting the
     * lifecycle. START keeps the historical strict behavior (false).
     */
    softInfrastructureFailure: boolean;
  }): Promise<JobActionLocationCapture> {
    const { capture, correlationId, organizationId, actorUserId, softInfrastructureFailure } = input;
    if (capture.outcome === 'UNAVAILABLE') return capture;
    const base = {
      ...capture,
      neighborhood: null as string | null,
      district: null as string | null,
      city: null as string | null,
      approximateLabel: null as string | null,
      geocodingProvider: null as 'GOOGLE' | null,
    };
    if (capture.accuracyMeters > 1_000) {
      return { ...base, geocodingStatus: 'NOT_REQUESTED' };
    }

    const quotaGuard = this.geolocation.quotaGuard;
    if (quotaGuard) {
      let decision;
      try {
        decision = await quotaGuard.reserve({
          provider: 'GOOGLE',
          organizationId,
          actorUserId,
          now: this.now(),
        });
      } catch (quotaError) {
        // START keeps the historical behavior: the raw quota error
        // propagates unchanged. Only advisory SUBMIT degrades to FAILED.
        if (!softInfrastructureFailure) throw quotaError;
        return { ...base, geocodingStatus: 'FAILED' };
      }
      if (!decision.allowed) {
        return { ...base, geocodingStatus: 'FAILED' };
      }
    }

    try {
      // Google adapter owns AbortController timeout. Optional safety race remains
      // only when reverseGeocoderTimeoutMs is explicitly provided (unit tests).
      const timeoutMs = this.geolocation.reverseGeocoderTimeoutMs;
      const reversePromise = this.geolocation.reverseGeocoder!.reverse({
        latitude: capture.latitude,
        longitude: capture.longitude,
        accuracyMeters: capture.accuracyMeters,
        correlationId,
      });
      let address;
      if (timeoutMs === undefined) {
        address = await reversePromise;
      } else {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        try {
          address = await Promise.race([
            reversePromise,
            new Promise<never>((_resolve, reject) => {
              timeoutId = setTimeout(
                () => reject(new Error('Reverse geocoder timed out')),
                timeoutMs,
              );
            }),
          ]);
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId);
        }
      }
      return {
        ...base,
        ...address,
        geocodingStatus: 'RESOLVED',
        geocodingProvider: 'GOOGLE',
      };
    } catch {
      return {
        ...base,
        geocodingStatus: 'FAILED',
        geocodingProvider: 'GOOGLE',
      };
    }
  }

  private async presentDetail(
    reader: JobCardRepository | JobCardTransaction | MeetingSnapshotReader,
    actor: JobCardActor,
    persisted: PersistedJobCardDetail,
    evaluatedAt: Date,
    precomputed?: SubmissionEvaluation,
    options?: { includeSubmitLocationCapability?: boolean; submitLocationComparison?: JobActionLocationComparison | null },
  ): Promise<JobCardDetail> {
    const { lifecycle, ...persistedJob } = persisted;
    const {
      sourceJobCardId,
      followUpInstructions,
      // SALE-002 §5.5: internal, viewer-scoped below; never spread into the DTO.
      deliverySourceSale = null,
      linkedDelivery = null,
      pastMeetingEligibility = null,
      meetingHeldDeclaration = null,
      ...job
    } = persistedJob;
    const readinessStatuses: JobCardStatus[] = [
      'IN_PROGRESS', 'REVISION_REQUESTED', 'WAITING_APPROVAL',
    ];
    const evaluation = readinessStatuses.includes(job.status)
      ? precomputed ?? await evaluateSubmission(reader, actor, persistedJob, evaluatedAt)
      : null;
    const allowedCommands = getAllowedLifecycleCommands(
      actor,
      {
        ...persistedJob,
        // JOB-010 §1a: only a currently valid authorization widens START;
        // an absent fact defaults to false (never true).
        earlyStartAuthorized: (persistedJob.earlyStartAuthorization ?? null) !== null,
        // JOB-010 release 2b: the latest offer (absent = outside the window).
        assignmentOffer: this.assignmentOfferSummary(persisted.assignmentOffer),
      },
      evaluatedAt,
      { assignmentWindowEnabled: this.assignmentWindowEnabled() },
    );
    let followUpContext: JobCardDetail['followUpContext'] = null;
    if (sourceJobCardId != null) {
      if (followUpInstructions == null) followUpInvariantViolation();
      const source = await reader.getFollowUpSource(actor.organizationId, sourceJobCardId);
      if (!source || source.managerApprovedAt === null) followUpInvariantViolation();
      if (source.customerId !== null && source.customer === null) followUpInvariantViolation();
      if (source.contactId !== null && source.contact === null) followUpInvariantViolation();
      const sourceAccess = resolveSourceAccess(actor, source);
      const sourceSummary: FollowUpSourceSummary = {
        sourceType: source.type,
        sourcePlannedAt: source.scheduledAt,
        sourceOccurredAt: (source.type === 'SALES_MEETING'
          ? source.meetingAt
          : source.startedAt) ?? source.staffCompletedAt,
        sourceCompletedAt: source.managerApprovedAt,
        customer: source.customer,
        contact: source.contact,
        outcome: source.type === 'SALES_MEETING' ? source.outcome : null,
      };
      followUpContext = {
        sourceJobCardId,
        followUpInstructions,
        sourceAccess,
        sourceJobPath: sourceAccess === 'FULL' ? `/jobs/${sourceJobCardId}` : null,
        sourceSummary,
      };
    }
    let followUpProposal: FollowUpProposal | null = null;
    if (job.followUpProposedAt != null
      && job.followUpProposedType != null
      && job.followUpProposedAssignee != null
      && job.followUpProposalInstructions != null) {
      if (!persisted.proposer) followUpInvariantViolation();
      followUpProposal = {
        scheduledAt: job.followUpProposedAt,
        type: job.followUpProposedType,
        assignedTo: job.followUpProposedAssignee,
        followUpInstructions: job.followUpProposalInstructions,
        origin: job.followUpProposalOrigin ?? 'SYSTEM',
        proposedBy: persisted.proposer,
      };
    }
    // JOB-010 release 2b: latest offer, EXPIRED at read time once its
    // deadline passed. RESCUE-004/D1 derives the top-level timing facts from
    // this same role-filtered view, so a hidden answer cannot leak through
    // them.
    const assignmentOffer = this.presentAssignmentOffer(
      persisted.assignmentOffer, evaluatedAt, persisted, actor,
    );
    const retrospectiveRecordedAt = job.retrospectiveRecordedAt ?? null;
    const pastMeetingRecordAvailable = evaluatePastMeetingRecordEligibility(
      {
        assignmentWindowEnabled: this.assignmentWindowEnabled(),
        actor,
        job: {
          ...persistedJob,
          startedAt: lifecycle?.startedAt ?? null,
          retrospectiveRecordedAt,
          acceptedAt: lifecycle?.acceptedAt ?? null,
          revisionEffectiveAt: pastMeetingEligibility?.revisionEffectiveAt ?? null,
          earlyStartAuthorized: (persistedJob.earlyStartAuthorization ?? null) !== null,
          assignmentOffer: this.assignmentOfferSummary(persisted.assignmentOffer),
        },
        changeRequests: pastMeetingEligibility?.changeRequests ?? [],
      },
      evaluatedAt,
    );
    const pastMeetingResultPending = isPastMeetingResultPending({
      retrospectiveRecordedAt,
      status: job.status,
    });
    const openChangeRequest = pastMeetingEligibility?.changeRequests.find(
      (cr) => cr.state === 'OPEN',
    ) ?? null;
    const meetingHeldDecisionAvailable = evaluateMeetingHeldDecisionEligibility({
      actor,
      job: {
        ...persistedJob,
        acceptedAt: lifecycle?.acceptedAt ?? null,
      },
      openChangeRequest,
    });
    // Before the first declaration there is no V2 row to signal a paused
    // writer. Do not advertise an editor whose only valid PATCH is disabled.
    const typedMeeting = evaluation?.readiness.draftReadiness
      || evaluation?.readiness.items.some(item => item.code === 'TYPED_SUBMISSION_DISABLED');
    return {
      ...job,
      retrospectiveRecordedAt,
      pastMeetingRecordAvailable,
      pastMeetingResultPending,
      meetingHeldDecisionAvailable,
      meetingHeldDeclaration,
      workflowContext: {
        allowedCommands,
        // JOB-010 release 2a: REQUEST_CHANGE / RESOLVE_CHANGE_REQUEST are
        // computed from the OPEN request read with the detail; an absent
        // request means neither action exists.
        allowedActions: getAllowedJobActions(actor, {
          ...persistedJob,
          // The offer fact only widens lifecycle commands.
          assignmentOffer: null,
          hasOpenChangeRequest: (persistedJob.changeRequest ?? null) !== null,
        }).filter(action => action !== 'EDIT_MEETING_RESULT' || !typedMeeting || this.repository.draftWritesEnabled),
        startLocationCaptureEnabled: this.geolocation.enabled
          && actor.role === 'STAFF'
          && allowedCommands.includes('START'),
        // Reader-gated (see JobWorkflowContext): only opted-in readers
        // receive the new key, so previous bundles keep parsing this response.
        ...(options?.includeSubmitLocationCapability ? {
          submitLocationCaptureEnabled: this.geolocation.enabled
            && actor.role === 'STAFF'
            && allowedCommands.includes('SUBMIT_FOR_APPROVAL'),
        } : {}),
        lifecycle,
        submissionReadiness: evaluation?.readiness ?? null,
      },
      // Slice 2: the just-completed SUBMIT comparison, reader-gated like the
      // capability flag. Omitted (not null) without opt-in or comparison.
      ...(options?.includeSubmitLocationCapability && options?.submitLocationComparison
        ? {
            submitLocationComparison: {
              outcome: options.submitLocationComparison.outcome,
              distanceMeters: options.submitLocationComparison.distanceMeters,
            },
          }
        : {}),
      followUpContext,
      ...(job.engagementKind === 'FOLLOW_UP' && await reader.meetingSource?.oneOff?.()
        && await reader.meetingSource?.(persistedJob) === 'NON_ROUTINE' && { oneOffFollowUp: true as const }),
      followUpProposal,
      // SALE-002 §5.5: the provenance link exists only for a viewer who can
      // read the sale (STAFF: the sale's own assignee).
      deliverySourceSaleId: deliverySourceSale !== null
        && (actor.role !== 'STAFF' || deliverySourceSale.assignedTo === actor.id)
        ? deliverySourceSale.id
        : null,
      // The sale is already readable here; the delivery id only when the
      // delivery is readable too (STAFF: its own assignee).
      linkedDelivery: linkedDelivery === null
        ? null
        : {
          id: actor.role !== 'STAFF' || linkedDelivery.assignedTo === actor.id
            ? linkedDelivery.id
            : null,
          status: linkedDelivery.status,
        },
      // JOB-010 release 2b: latest offer, EXPIRED at read time once its
      // deadline passed.
      assignmentOffer,
      recoveryTiming: deriveRecoveryTiming(job, assignmentOffer, evaluatedAt),
      ...(isManagementRole(actor.role) ? {
        recoveryRisk: deriveRecoveryRisk({ ...persisted,
          assignmentOffer: persisted.assignmentOffer ?? null,
          changeRequest: persisted.changeRequest ?? null,
        }, evaluatedAt),
      } : {}),
    };
  }

  private presentFollowUpListItem(
    actor: JobCardActor,
    item: PersistedFollowUpListItem,
    evaluatedAt = this.now(),
  ) {
    const { sourceJobCardId, ...job } = item;
    return {
      ...this.presentListItem(actor, job, evaluatedAt),
      followUp: { sourceJobCardId },
    };
  }

  private presentListItem(
    actor: JobCardActor,
    rawItem: PersistedJobCardListItem,
    evaluatedAt = this.now(),
  ): JobCardListItem {
    // JOB-010 §1a / release 2b: the permission facts are server-internal;
    // never serialized.
    const { earlyStartAuthorized, assignmentOffer, ...item } = rawItem;
    const subject: JobPermissionSubject = {
      organizationId: actor.organizationId,
      type: item.type,
      status: item.status,
      assignedTo: item.assignee.id,
      scheduledAt: item.scheduledAt,
      earlyStartAuthorized,
      assignmentOffer: assignmentOffer ?? null,
    };
    return {
      ...item,
      pastMeetingResultPending: item.pastMeetingResultPending === true,
      allowedCommands: getAllowedLifecycleCommands(
        actor, subject, evaluatedAt,
        { assignmentWindowEnabled: this.assignmentWindowEnabled() },
      ),
    };
  }

}
