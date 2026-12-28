import { AppError } from '../../errors/index.js';
import { validation } from './validation.js';
import {
  meetingHistoryIntegrityViolation,
  parseEngHistoryEvidence,
  parseStoredProposalChange,
} from './meeting-history-evidence.js';
import {
  classifyCurrentMeeting,
  classifySnapshot,
  k3LegacyProjection,
  type K2Class,
} from './meeting-reader-policy.js';

/**
 * ENG-2a versioned meeting reader: V1 compatibility gate, V2 DTO and the
 * submission history projection. Owning contract:
 * docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md §4.
 */

/** Typed declaration state of the current detail row (087 columns). */
export type MeetingTypedState = {
  detailFormat: number | null;
  occurrence: string | null;
  typedOutcome: string | null;
  notHeldReason: string | null;
  otherExplanation: string | null;
  followUpIntent: string | null;
  requestedChannel: string | null;
  endRequestReason: string | null;
  preferredAt: string | null;
  customerConfirmedAt: string | null;
  declarationEngagementKind: string | null;
};

export type MeetingReadModel = {
  jobCardVersion: number;
  assignedTo: string | null;
  engagementKind: string | null;
  meetingAt: string | null;
  outcome: string | null;
  unsuccessfulReason: string | null;
  meetingSummary: string | null;
  nextFollowUpAt: string | null;
  metContactId: string | null;
  metContactName: string | null;
  metContactTitle: string | null;
  typed: MeetingTypedState;
  declarationActorId: string | null;
  declarationCustomerId: string | null;
  declarationContactId: string | null;
  declarationAt: string | null;
  confirmedEffectVersion: number | null;
  confirmedEffectPolicyVersion: number | null;
  confirmedEffectSignature: string | null;
  openSubmissionId: string | null;
  hasSubmitActivity: boolean;
  lastSubmitAt: string | null;
  approvedAfterLastSubmit: boolean;
  hasSubmissions: boolean;
  status: string;
  /** Metadata of the latest JOB_SUBMITTED_FOR_APPROVAL activity, if any. */
  lastSubmitMetadata: unknown;
  /** Snapshot whose submit activity is that latest activity, if any. */
  lastSubmitSubmissionId: string | null;
  lastSubmitSubmissionResolved: boolean;
};

/**
 * §4.4: a waiting card whose latest submit carries history evidence must point
 * at its own snapshot, that snapshot must still be open and own the slot.
 * An unmarked latest submit is a pre-writer legacy cycle and is left alone.
 */
export function assertCurrentCycleIntegrity(model: MeetingReadModel) {
  if (model.status !== 'WAITING_APPROVAL') return;
  const marker = parseEngHistoryEvidence(model.lastSubmitMetadata);
  if (marker === null) {
    // Only an unbound pre-writer submit is legacy. A latest submit that owns a
    // snapshot, or a slot that is still held, is physical history without its marker.
    if (model.lastSubmitSubmissionId !== null || model.openSubmissionId !== null) {
      throw meetingHistoryIntegrityViolation();
    }
    return;
  }
  if (
    marker.kind !== 'SUBMIT'
    || model.lastSubmitSubmissionId === null
    || marker.submissionId !== model.lastSubmitSubmissionId
    || model.lastSubmitSubmissionResolved
    || model.openSubmissionId !== model.lastSubmitSubmissionId
  ) {
    throw meetingHistoryIntegrityViolation();
  }
}

export type MeetingHistoryWriterCoverage = 'NONE' | 'PARTIAL';

export type ManagerMeetingReview = {
  targetDays: 7 | 14;
  source: ReturnType<import('./meeting-submission.js').MeetingSource>;
  submission: Record<string, unknown>;
  currentProposal: import('./meeting-history-evidence.js').EngHistoryProposalFields | null;
  proposalChanges: number;
};

export type MeetingDetailsV2Response = {
  managerReview?: ManagerMeetingReview;
  approvedPlan?: {
    decision: string; scheduledAt: string | null; assignedTo: string | null;
    proposedAt: string | null; reviewedAt: string | null;
    managerAdjusted: boolean; systemRescheduled: boolean; preapprovalOperationalChange: boolean;
  };
  visitCycle?: import('./types.js').VisitCycleRef;
  supportsOptionalUnpairedNote?: true;
  draftReadiness?: ReturnType<typeof import('./meeting-draft.js').evaluateDraft>;
  contractVersion: 2;
  jobCardId: string;
  jobCardVersion: number;
  detailFormat: number | null;
  legacy: {
    meetingAt: string | null;
    outcome: string | null;
    unsuccessfulReason: string | null;
    meetingSummary: string | null;
    nextFollowUpAt: string | null;
    metContactId: string | null;
    metContact: { id: string; name: string; title: string | null } | null;
  };
  declaration: {
    occurrence: string | null;
    typedOutcome: string | null;
    notHeldReason: string | null;
    otherExplanation: string | null;
    followUpIntent: string | null;
    requestedChannel: string | null;
    endRequestReason: string | null;
    preferredAt: string | null;
    customerConfirmedAt: string | null;
    declarationActorId: string | null;
    declarationCustomerId: string | null;
    declarationContactId: string | null;
    declarationEngagementKind: string | null;
    declarationAt: string | null;
  } | null;
  effectConfirmation: { version: number; policyVersion: number; signature: string } | null;
  classification: K2Class;
  history: { openSubmissionId: string | null; writerCoverage: MeetingHistoryWriterCoverage };
};

export type MeetingContractVersion = 1 | 2;

/** Parsed after the access checks so an unauthorized caller learns nothing. */
export function parseMeetingContractVersion(raw: unknown): MeetingContractVersion {
  if (raw === undefined || raw === '1') return 1;
  if (raw === '2') return 2;
  throw new AppError(
    'MEETING_CONTRACT_VERSION_UNSUPPORTED',
    400,
    'Görüşme sözleşme sürümü desteklenmiyor.',
  );
}

/** §4.1.1: throws unless the typed detail is losslessly representable in V1. */
export function assertV1Representable(
  typed: MeetingTypedState | null | undefined,
  legacy: { outcome: string | null; unsuccessfulReason?: string | null },
  cardEngagementKind: string | null,
) {
  if (!typed || typed.detailFormat === null) return;
  const projection = k3LegacyProjection({
    engagementKind: typed.declarationEngagementKind ?? cardEngagementKind,
    occurrence: typed.occurrence,
    typedOutcome: typed.typedOutcome,
    notHeldReason: typed.notHeldReason,
    otherExplanation: typed.otherExplanation,
    followUpIntent: typed.followUpIntent,
    requestedChannel: typed.requestedChannel,
    endRequestReason: typed.endRequestReason,
    preferredAt: typed.preferredAt,
    customerConfirmedAt: typed.customerConfirmedAt,
    legacyOutcome: legacy.outcome,
    legacyUnsuccessfulReason: legacy.unsuccessfulReason ?? null,
  });
  if (projection === 'INTEGRITY_VIOLATION') throw meetingHistoryIntegrityViolation();
  if (projection === 'UPGRADE_REQUIRED') {
    throw new AppError(
      'MEETING_CONTRACT_UPGRADE_REQUIRED',
      409,
      'Bu görüşme kaydını görmek için uygulamanın güncel sürümü gerekir.',
    );
  }
}

export function buildMeetingDetailsV2(jobCardId: string, model: MeetingReadModel): MeetingDetailsV2Response {
  assertCurrentCycleIntegrity(model);
  const typed = model.typed;
  const classification = classifyCurrentMeeting({
    detailFormat: typed.detailFormat,
    hasSubmitActivity: model.hasSubmitActivity,
    approvedAfterLastSubmit: model.approvedAfterLastSubmit,
    meetingAt: model.meetingAt === null ? null : new Date(model.meetingAt),
    lastSubmitAt: model.lastSubmitAt === null ? null : new Date(model.lastSubmitAt),
  });
  const effectConfirmation = model.confirmedEffectSignature !== null
    && model.confirmedEffectVersion !== null
    && model.confirmedEffectPolicyVersion !== null
    ? {
        version: model.confirmedEffectVersion,
        policyVersion: model.confirmedEffectPolicyVersion,
        signature: model.confirmedEffectSignature,
      }
    : null;
  return {
    contractVersion: 2,
    jobCardId,
    jobCardVersion: model.jobCardVersion,
    detailFormat: typed.detailFormat,
    legacy: {
      meetingAt: model.meetingAt,
      outcome: model.outcome,
      unsuccessfulReason: model.unsuccessfulReason,
      meetingSummary: model.meetingSummary,
      nextFollowUpAt: model.nextFollowUpAt,
      metContactId: model.metContactId,
      metContact: model.metContactId === null ? null : {
        id: model.metContactId,
        name: model.metContactName ?? '',
        title: model.metContactTitle,
      },
    },
    declaration: typed.detailFormat === null ? null : {
      occurrence: typed.occurrence,
      typedOutcome: typed.typedOutcome,
      notHeldReason: typed.notHeldReason,
      otherExplanation: typed.otherExplanation,
      followUpIntent: typed.followUpIntent,
      requestedChannel: typed.requestedChannel,
      endRequestReason: typed.endRequestReason,
      preferredAt: typed.preferredAt,
      customerConfirmedAt: typed.customerConfirmedAt,
      declarationActorId: model.declarationActorId,
      declarationCustomerId: model.declarationCustomerId,
      declarationContactId: model.declarationContactId,
      declarationEngagementKind: typed.declarationEngagementKind,
      declarationAt: model.declarationAt,
    },
    effectConfirmation,
    classification,
    history: {
      openSubmissionId: model.openSubmissionId,
      writerCoverage: model.hasSubmissions ? 'PARTIAL' : 'NONE',
    },
  };
}

export const MEETING_HISTORY_DEFAULT_LIMIT = 20;
export const MEETING_HISTORY_MAX_LIMIT = 50;

function positiveIntegerQuery(raw: unknown, field: string, max?: number): number {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) throw validation(field);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || (max !== undefined && value > max)) {
    throw validation(field);
  }
  return value;
}

export function parseMeetingHistoryPage(query: { limit?: unknown; beforeVersion?: unknown }) {
  return {
    limit: query.limit === undefined
      ? MEETING_HISTORY_DEFAULT_LIMIT
      : positiveIntegerQuery(query.limit, 'limit', MEETING_HISTORY_MAX_LIMIT),
    beforeVersion: query.beforeVersion === undefined
      ? null
      : positiveIntegerQuery(query.beforeVersion, 'beforeVersion', 2_147_483_647),
  };
}

/** Raw snapshot + resolution as read in one statement (to_jsonb rows). */
export type MeetingSubmissionRaw = {
  submission: Record<string, unknown>;
  submitMetadata: unknown;
  resolution: Record<string, unknown> | null;
  resolutionMetadata: unknown;
};

const instant = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value as string);
  if (Number.isNaN(parsed.getTime())) throw meetingHistoryIntegrityViolation();
  return parsed.toISOString();
};
const nullable = <T>(value: unknown) => (value === undefined ? null : value) as T | null;

/**
 * Cross-checks the submit and resolution evidence against the physical rows
 * and classifies the snapshot. Any mismatch is an integrity violation.
 */
export function verifySubmissionEvidence(raw: MeetingSubmissionRaw): K2Class {
  const s = raw.submission;
  const submit = parseEngHistoryEvidence(raw.submitMetadata);
  if (
    submit === null || submit.kind !== 'SUBMIT'
    || submit.submissionId !== s.id
    || submit.previousJobVersion !== s.previous_version
    || submit.resultingJobVersion !== s.submitted_version
    || submit.effectConfirmationUsed !== (s.confirmed_effect_signature !== null)
  ) {
    throw meetingHistoryIntegrityViolation();
  }
  const r = raw.resolution;
  if (r !== null) {
    const resolution = parseEngHistoryEvidence(raw.resolutionMetadata);
    if (
      resolution === null || resolution.kind !== 'RESOLUTION'
      || resolution.submissionId !== s.id
      || resolution.resolutionId !== r.id
      || resolution.resolutionKind !== r.resolution_kind
      || resolution.previousJobVersion !== r.previous_version
      || resolution.resultingJobVersion !== r.resolved_version
    ) {
      throw meetingHistoryIntegrityViolation();
    }
  }
  const date = (value: unknown) => (value === null || value === undefined ? null : new Date(value as string));
  return classifySnapshot({
    source: s.source as 'LEGACY' | 'TYPED',
    validationBranch: String(s.validation_branch),
    meetingAt: date(s.meeting_at),
    submittedAt: new Date(s.submitted_at as string),
    metContactId: nullable(s.met_contact_id),
    metContactName: nullable(s.met_contact_name),
    legacyNextFollowUpAt: date(s.legacy_next_follow_up_at),
    legacyOutcome: nullable(s.legacy_outcome),
    legacyUnsuccessfulReason: nullable(s.legacy_unsuccessful_reason_code),
    meetingSummary: nullable(s.meeting_summary),
  });
}

export type MeetingHistoryAccess = {
  canReadPreference?: boolean;
  /** Sale participant fields are shown only for a sale-capable reader that may read that card. */
  canReadSale: (saleJobCardId: string) => boolean;
  canReadDelivery: (deliveryJobCardId: string) => boolean;
};

export function projectApprovedPlan(raw: MeetingSubmissionRaw) {
  const r = raw.resolution;
  if (verifySubmissionEvidence(raw) !== 'TYPED' || r?.resolution_kind !== 'APPROVE'
    || typeof r.decision_kind !== 'string' || typeof r.manager_adjusted !== 'boolean'
    || typeof r.system_rescheduled !== 'boolean' || typeof r.preapproval_operational_change !== 'boolean'
    || (r.c_assignee_id !== null && typeof r.c_assignee_id !== 'string')) throw meetingHistoryIntegrityViolation();
  return {
    decision: r.decision_kind, scheduledAt: instant(r.c_scheduled_at), assignedTo: r.c_assignee_id,
    proposedAt: instant(raw.submission.a_proposed_at), reviewedAt: instant(r.b_proposed_at),
    managerAdjusted: r.manager_adjusted, systemRescheduled: r.system_rescheduled,
    preapprovalOperationalChange: r.preapproval_operational_change,
  };
}

export function projectSubmissionListItem(raw: MeetingSubmissionRaw) {
  const classification = verifySubmissionEvidence(raw);
  const s = raw.submission;
  const r = raw.resolution;
  return {
    id: s.id as string,
    previousVersion: s.previous_version as number,
    submittedVersion: s.submitted_version as number,
    submittedAt: instant(s.submitted_at)!,
    submittedBy: s.submitted_by as string,
    submitActorRole: s.submit_actor_role as string,
    source: s.source as string,
    validationBranch: s.validation_branch as string,
    classification,
    resolution: r === null ? null : {
      id: r.id as string,
      resolutionKind: r.resolution_kind as string,
      resolvedAt: instant(r.resolved_at)!,
      resolvedVersion: r.resolved_version as number,
    },
  };
}

export function projectSubmissionDetail(raw: MeetingSubmissionRaw, access: MeetingHistoryAccess) {
  const classification = verifySubmissionEvidence(raw);
  const s = raw.submission;
  const detail: Record<string, unknown> = {
    id: s.id,
    jobCardId: s.job_card_id,
    submittedBy: s.submitted_by,
    assignedToAtSubmit: s.assigned_to_at_submit,
    previousVersion: s.previous_version,
    submittedVersion: s.submitted_version,
    submittedAt: instant(s.submitted_at),
    submitActorRole: s.submit_actor_role,
    submitActivityId: s.submit_activity_id,
    snapshotVersion: s.snapshot_version,
    ...(access.canReadPreference && s.time_preference ? { timePreference: s.time_preference } : {}),
    source: s.source,
    validationPolicyVersion: s.validation_policy_version,
    validationBranch: s.validation_branch,
    classification,
    customerId: s.customer_id,
    engagementKind: s.engagement_kind,
    plannedContactId: nullable(s.planned_contact_id),
    meetingAt: instant(s.meeting_at),
    legacyNextFollowUpAt: instant(s.legacy_next_follow_up_at),
    legacyOutcome: nullable(s.legacy_outcome),
    legacyUnsuccessfulReason: nullable(s.legacy_unsuccessful_reason_code),
    meetingSummary: nullable(s.meeting_summary),
    metContactId: nullable(s.met_contact_id),
    metContactName: nullable(s.met_contact_name),
    metContactTitle: nullable(s.met_contact_title),
    occurrence: nullable(s.occurrence),
    typedOutcome: nullable(s.typed_outcome),
    notHeldReason: nullable(s.not_held_reason),
    otherExplanation: nullable(s.other_explanation),
    followUpIntent: nullable(s.follow_up_intent),
    requestedChannel: nullable(s.requested_channel),
    endRequestReason: nullable(s.end_request_reason),
    preferredAt: instant(s.preferred_at),
    customerConfirmedAt: instant(s.customer_confirmed_at),
    declarationAt: instant(s.declaration_at),
    declarationActorId: nullable(s.declaration_actor_id),
    declarationCustomerId: nullable(s.declaration_customer_id),
    declarationContactId: nullable(s.declaration_contact_id),
    declarationEngagementKind: nullable(s.declaration_engagement_kind),
    effectConfirmation: s.confirmed_effect_signature === null ? null : {
      version: s.confirmed_effect_version,
      policyVersion: s.confirmed_effect_policy_version,
      signature: s.confirmed_effect_signature,
    },
    aProposedAt: instant(s.a_proposed_at),
    aProposedType: nullable(s.a_proposed_type),
    aProposedAssigneeId: nullable(s.a_proposed_assignee_id),
    aInstructions: nullable(s.a_instructions),
    aOrigin: nullable(s.a_origin),
    aProposedBy: nullable(s.a_proposed_by),
  };
  if (typeof s.sale_job_card_id === 'string' && access.canReadSale(s.sale_job_card_id)) {
    Object.assign(detail, {
      saleJobCardId: s.sale_job_card_id,
      salePreviousVersion: s.sale_previous_version,
      saleSubmittedVersion: s.sale_submitted_version,
    });
  }
  const r = raw.resolution;
  detail.resolution = r === null ? null : projectResolution(r, access);
  return detail;
}

/**
 * The stored APPROVE evidence keeps the receipt id for restore; the API shows an
 * explicit field list only. Every element is parsed with the shared evidence
 * rules first, so no untyped nested value reaches the response.
 */
function projectProposalChangeEvidence(value: unknown) {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) throw meetingHistoryIntegrityViolation();
  return value.map((item) => {
    const { receiptId: _internal, ...visible } = parseStoredProposalChange(item);
    return visible;
  });
}

function projectResolution(r: Record<string, unknown>, access: MeetingHistoryAccess) {
  const resolution: Record<string, unknown> = {
    id: r.id,
    resolutionVersion: r.resolution_version,
    resolutionKind: r.resolution_kind,
    resolvedBy: r.resolved_by,
    resolvedAt: instant(r.resolved_at),
    resolverRole: r.resolver_role,
    previousVersion: r.previous_version,
    resolvedVersion: r.resolved_version,
    proposalTipActivityId: r.proposal_tip_activity_id,
    reason: nullable(r.reason),
    invalidationReasonCode: nullable(r.invalidation_reason_code),
    revisionCorrectionDueAt: instant(r.revision_correction_due_at),
    decisionKind: nullable(r.decision_kind),
    proposalChangeEvidence: projectProposalChangeEvidence(r.proposal_change_evidence),
    proposalPreserved: nullable(r.proposal_preserved),
    preapprovalOperationalChange: nullable(r.preapproval_operational_change),
    managerAdjusted: nullable(r.manager_adjusted),
    systemRescheduled: nullable(r.system_rescheduled),
    bProposedAt: instant(r.b_proposed_at),
    bProposedType: nullable(r.b_proposed_type),
    bProposedAssigneeId: nullable(r.b_proposed_assignee_id),
    bInstructions: nullable(r.b_instructions),
    bOrigin: nullable(r.b_origin),
    bProposedBy: nullable(r.b_proposed_by),
    cScheduledAt: instant(r.c_scheduled_at),
    cScheduledEndsAt: instant(r.c_scheduled_ends_at),
    cType: nullable(r.c_type),
    cAssigneeId: nullable(r.c_assignee_id),
    cInstructions: nullable(r.c_instructions),
    cPriority: nullable(r.c_priority),
    cDueDate: nullable(r.c_due_date),
    followUpJobCardId: nullable(r.follow_up_job_card_id),
  };
  if (typeof r.sale_job_card_id === 'string' && access.canReadSale(r.sale_job_card_id)) {
    Object.assign(resolution, {
      saleJobCardId: r.sale_job_card_id,
      salePreviousVersion: r.sale_previous_version,
      saleResolvedVersion: r.sale_resolved_version,
    });
    if (typeof r.sale_delivery_job_card_id === 'string' && access.canReadDelivery(r.sale_delivery_job_card_id)) {
      resolution.saleDeliveryJobCardId = r.sale_delivery_job_card_id;
    }
  }
  return resolution;
}

const SUBMISSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id is reported as not found, never as a database cast error. */
export function isMeetingSubmissionId(value: unknown): value is string {
  return typeof value === 'string' && SUBMISSION_ID_PATTERN.test(value);
}

export function meetingSubmissionNotFound() {
  return new AppError('MEETING_SUBMISSION_NOT_FOUND', 404, 'Görüşme gönderimi bulunamadı.');
}
