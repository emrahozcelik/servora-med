import type { SignalGlyphName } from '../ui/signal-icons';
import {
  formatDurationDeltaMs,
  type DurationDeltaSign,
} from '../ui/duration';
import {
  formatProposedInterval,
  hasManagementRecoveryOffer,
} from './assignment-transfer-helpers';
import type { JobWorkflowPresentation } from './job-workflow-presentation';
import {
  isCanonicalInstant,
  parseRecoveryTiming,
  type AssignmentSuggestedSolution,
  type ChangeRequestReasonCode,
  type JobCard,
  type JobCardEngagementKind,
  type JobCardPriority,
  type JobRecoveryDurations,
  type JobRecoveryRisk,
  type JobRecoveryTiming,
  type RecoveryRiskLevel,
} from './jobs-api';

export const MANAGER_RECOVERY_DECISION_IDS = [
  'ACCEPT_PROPOSED_TIME',
  'RESCHEDULE',
  'REASSIGN_KEEP_TIME',
  'REASSIGN_AND_RESCHEDULE',
  'REOFFER',
  'CORRECT',
  'CANCEL',
  'MEETING_HELD',
  'REJECT_CHANGE_REQUEST',
  'ACKNOWLEDGED_ONLY',
] as const;

export type ManagerRecoveryDecisionId = (typeof MANAGER_RECOVERY_DECISION_IDS)[number];

export const MANAGER_RECOVERY_DECISION_LABELS: Record<ManagerRecoveryDecisionId, string> = {
  ACCEPT_PROPOSED_TIME: 'Önerilen zamanı onayla',
  RESCHEDULE: 'Farklı bir zaman belirle',
  REASSIGN_KEEP_TIME: 'Başka personele devret',
  REASSIGN_AND_RESCHEDULE: 'Personeli ve zamanı değiştir',
  REOFFER: 'Yeniden teklif gönder',
  CORRECT: 'İş bilgilerini düzelt',
  CANCEL: 'İptal et',
  MEETING_HELD: 'Görüşme gerçekleşti, sonuç kaydı bekleniyor',
  REJECT_CHANGE_REQUEST: 'Talebi reddet',
  ACKNOWLEDGED_ONLY: 'Talebi kayda al ve kapat',
};

export type ManagerRecoveryDecisionOption = {
  id: ManagerRecoveryDecisionId;
  label: string;
  description: string;
  recommended: boolean;
  suggestedByStaff: boolean;
  destructive: boolean;
};

export type RecoveryProposalState = 'NONE' | 'VALID' | 'EXPIRED' | 'UNKNOWN';

export type AppointmentTimeStatus =
  | 'NOT_APPLICABLE'
  | 'UPCOMING'
  | 'START_REACHED'
  | 'END_REACHED'
  | 'UNKNOWN';

export type ResolvedRecoveryTiming = {
  evaluatedAt: string | null;
  hasServerTiming: boolean;
  hasPendingProposal: boolean;
  proposalStatus: RecoveryProposalState;
  appointmentStatus: AppointmentTimeStatus;
  scheduledStartPassed: boolean | null;
  scheduledEndPassed: boolean | null;
  missingStartBound: boolean;
  missingEndBound: boolean;
  assignmentResponseDeadlineDeltaMs: number | null;
  scheduledStartDeltaMs: number | null;
  scheduledEndDeltaMs: number | null;
};

export type AppointmentDurationFacts = {
  startSign: DurationDeltaSign | null;
  startText: string | null;
  endSign: DurationDeltaSign | null;
  endText: string | null;
};

export type OfferDeadlineDurationFact = {
  sign: DurationDeltaSign;
  label: string;
};

const NO_RECOVERY_DURATIONS: JobRecoveryDurations = {
  assignmentResponseDeadlineDeltaMs: null,
  scheduledStartDeltaMs: null,
  scheduledEndDeltaMs: null,
};

function alignBoundaryDelta(deltaMs: number | null, passed: boolean | null): number | null {
  if (deltaMs === null || passed === null) return null;
  if (passed) return deltaMs <= 0 ? deltaMs : null;
  return deltaMs > 0 ? deltaMs : null;
}

/**
 * RESCUE-004/D2: a duration is only usable when the D1 snapshot agrees with
 * its sign, so a malformed or stale duration never contradicts (or replaces)
 * the appointment fact D1 already established. Each planned bound is gated on
 * its own persisted boundary, so an end-only schedule can still show the end
 * and never invents a start. A contradictory D1 pair suppresses both planned
 * durations. The offer countdown is limited to already-visible OPEN/EXPIRED
 * states on a live NEW/ACCEPTED job; answered, withdrawn and terminal jobs
 * keep their server deadline but get no countdown.
 */
function resolveRecoveryDurations(
  job: JobCard,
  timing: JobRecoveryTiming | undefined,
): JobRecoveryDurations {
  const raw = timing?.durations;
  if (raw === undefined) return NO_RECOVERY_DURATIONS;
  const offer = job.assignmentOffer ?? null;
  const terminalJob =
    job.status === 'COMPLETED' || job.status === 'CANCELLED' || job.status === 'INVALIDATED';
  let offerDelta = raw.assignmentResponseDeadlineDeltaMs;
  if (
    offerDelta !== null
    && (terminalJob
      || offer === null
      || (offer.state !== 'OPEN' && offer.state !== 'EXPIRED')
      || (offer.state === 'OPEN' && offerDelta < 0)
      || (offer.state === 'EXPIRED' && offerDelta > 0))
  ) {
    offerDelta = null;
  }
  if (terminalJob || job.type === 'SALE' || timing === undefined) {
    return {
      assignmentResponseDeadlineDeltaMs: offerDelta,
      scheduledStartDeltaMs: null,
      scheduledEndDeltaMs: null,
    };
  }
  const contradictoryBounds =
    timing.scheduledStartPassed === false && timing.scheduledEndPassed === true;
  if (contradictoryBounds) {
    return {
      assignmentResponseDeadlineDeltaMs: offerDelta,
      scheduledStartDeltaMs: null,
      scheduledEndDeltaMs: null,
    };
  }
  const startBoundKnown = job.scheduledAt != null && timing.scheduledStartPassed !== null;
  const endBoundKnown = job.scheduledEndsAt != null && timing.scheduledEndPassed !== null;
  let scheduledStartDeltaMs = startBoundKnown
    ? alignBoundaryDelta(raw.scheduledStartDeltaMs, timing.scheduledStartPassed)
    : null;
  let scheduledEndDeltaMs = endBoundKnown
    ? alignBoundaryDelta(raw.scheduledEndDeltaMs, timing.scheduledEndPassed)
    : null;
  /**
   * The persisted planned interval is strictly positive (`scheduledEndsAt >
   * scheduledAt`, schema 043) whenever an end exists. Both deltas share one
   * server `evaluatedAt`, so a valid pair must also be strictly increasing.
   * A non-null pair that is equal or inverted cannot describe that interval,
   * so both fail closed together; one-sided and legacy values stay untouched.
   */
  if (
    scheduledStartDeltaMs !== null
    && scheduledEndDeltaMs !== null
    && scheduledEndDeltaMs <= scheduledStartDeltaMs
  ) {
    scheduledStartDeltaMs = null;
    scheduledEndDeltaMs = null;
  }
  return {
    assignmentResponseDeadlineDeltaMs: offerDelta,
    scheduledStartDeltaMs,
    scheduledEndDeltaMs,
  };
}

export function describeOfferDeadlineDurationFact(
  timing: ResolvedRecoveryTiming,
): OfferDeadlineDurationFact | null {
  const delta = timing.assignmentResponseDeadlineDeltaMs;
  if (delta === null) return null;
  const formatted = formatDurationDeltaMs(delta);
  return {
    sign: formatted.sign,
    label: formatted.sign === 'boundary' ? 'Yanıt süresi doldu' : formatted.label,
  };
}

/**
 * The D1 appointment chip is the authority for an exact planned boundary and
 * already announces it ("Planlanan başlangıç saati geldi" / "Planlanan bitiş
 * saati geldi"). The shared duration row is rendered beside that chip, so it
 * keeps only the bounds the chip does not state; otherwise one instant would be
 * printed twice inside the same recovery group. The chip itself stays the only
 * place that speaks about a missing start bound.
 */
export function describeAppointmentDurationFacts(
  timing: ResolvedRecoveryTiming,
): AppointmentDurationFacts | null {
  const start = timing.scheduledStartDeltaMs;
  const end = timing.scheduledEndDeltaMs;
  if (start === null && end === null) return null;
  const startFormatted = start === null ? null : formatDurationDeltaMs(start);
  const endFormatted = end === null ? null : formatDurationDeltaMs(end);
  const startStatedByChip =
    startFormatted?.sign === 'boundary' && timing.appointmentStatus === 'START_REACHED';
  const endStatedByChip =
    endFormatted?.sign === 'boundary' && timing.appointmentStatus === 'END_REACHED';
  const startFact = startFormatted === null || startStatedByChip ? null : startFormatted;
  const endFact = endFormatted === null || endStatedByChip ? null : endFormatted;
  if (startFact === null && endFact === null) return null;
  return {
    startSign: startFact?.sign ?? null,
    startText: startFact === null
      ? null
      : startFact.sign === 'boundary'
        ? 'Planlanan başlangıç saati geldi'
        : `Planlanan başlangıç: ${startFact.label}`,
    endSign: endFact?.sign ?? null,
    endText: endFact === null
      ? null
      : endFact.sign === 'boundary'
        ? 'Planlanan bitiş saati geldi'
        : `Planlanan bitiş: ${endFact.label}`,
  };
}

export type AppointmentTimeFactPresentation = {
  status: Exclude<AppointmentTimeStatus, 'NOT_APPLICABLE'>;
  label: string;
  glyph: SignalGlyphName;
  toneClass: string;
};

export type ProposalTimingFactPresentation = {
  status: Exclude<RecoveryProposalState, 'NONE'>;
  dataStatus: 'PENDING' | 'EXPIRED' | 'UNKNOWN';
  glyph: SignalGlyphName;
  noteClass: string;
  headline: string;
  detail: string;
};

/**
 * RESCUE-004/D1: a delayed canonical read must not replace a newer server
 * evaluation for the same record tuple. Only canonical server instants are
 * compared; a different job revision, offer, request or a legacy snapshot
 * without server timing is never treated as older, so genuine updates and
 * missing legacy facts are not masked.
 */
export function isOlderRecoverySnapshot(incoming: JobCard, current: JobCard): boolean {
  if (incoming.id !== current.id) return false;
  if (incoming.version !== current.version) return false;
  if ((incoming.assignmentOffer?.id ?? null) !== (current.assignmentOffer?.id ?? null)) return false;
  if ((incoming.changeRequest?.id ?? null) !== (current.changeRequest?.id ?? null)) return false;
  const incomingEvaluatedAt = incoming.recoveryTiming?.evaluatedAt;
  const currentEvaluatedAt = current.recoveryTiming?.evaluatedAt;
  if (!isCanonicalInstant(incomingEvaluatedAt) || !isCanonicalInstant(currentEvaluatedAt)) {
    return false;
  }
  return Date.parse(incomingEvaluatedAt) < Date.parse(currentEvaluatedAt);
}

/**
 * Single shared recovery timing policy (RESCUE-004/D1): derives proposal
 * expiry and appointment boundary facts strictly from server-evaluated
 * `recoveryTiming` without ever reading browser `Date.now()`.
 */
export function resolveJobRecoveryTiming(job: JobCard): ResolvedRecoveryTiming {
  const timing = parseRecoveryTiming(job.recoveryTiming);
  const durations = resolveRecoveryDurations(job, timing);
  const hasServerTiming = timing !== undefined;
  const hasRecoveryOffer = hasManagementRecoveryOffer(job);
  const offer = job.assignmentOffer ?? null;
  const hasPendingProposal =
    hasRecoveryOffer && offer !== null && offer.proposedScheduledAt !== null && offer.proposalAcceptedAt === null;

  let proposalStatus: RecoveryProposalState = 'NONE';
  if (hasPendingProposal) {
    if (!timing || timing.proposalStatus === 'NONE') {
      proposalStatus = 'UNKNOWN';
    } else {
      proposalStatus = timing.proposalStatus;
    }
  }

  if (job.type === 'SALE') {
    return {
      evaluatedAt: timing?.evaluatedAt ?? null,
      hasServerTiming,
      hasPendingProposal,
      proposalStatus,
      appointmentStatus: 'NOT_APPLICABLE',
      scheduledStartPassed: null,
      scheduledEndPassed: null,
      missingStartBound: false,
      missingEndBound: false,
      ...durations,
    };
  }

  const missingStartBound = job.scheduledAt == null;
  const missingEndBound =
    job.scheduledEndsAt === null
    || (job.scheduledEndsAt === undefined && (timing?.scheduledEndPassed ?? null) === null);

  if (missingStartBound) {
    return {
      evaluatedAt: timing?.evaluatedAt ?? null,
      hasServerTiming,
      hasPendingProposal,
      proposalStatus,
      appointmentStatus: 'UNKNOWN',
      scheduledStartPassed: null,
      scheduledEndPassed: null,
      missingStartBound: true,
      missingEndBound: true,
      ...durations,
    };
  }

  const inconsistentNullEnd = job.scheduledEndsAt === null && timing?.scheduledEndPassed !== null;
  const contradictoryBounds =
    timing?.scheduledStartPassed === false && timing?.scheduledEndPassed === true;
  if (
    !timing
    || timing.scheduledStartPassed === null
    || (!missingEndBound && timing.scheduledEndPassed === null)
    || inconsistentNullEnd
    || contradictoryBounds
  ) {
    return {
      evaluatedAt: timing?.evaluatedAt ?? null,
      hasServerTiming,
      hasPendingProposal,
      proposalStatus,
      appointmentStatus: 'UNKNOWN',
      scheduledStartPassed: null,
      scheduledEndPassed: null,
      missingStartBound: false,
      missingEndBound,
      ...durations,
    };
  }

  const scheduledEndPassed = missingEndBound ? null : timing.scheduledEndPassed;
  if (scheduledEndPassed === true) {
    return {
      evaluatedAt: timing.evaluatedAt,
      hasServerTiming: true,
      hasPendingProposal,
      proposalStatus,
      appointmentStatus: 'END_REACHED',
      scheduledStartPassed: timing.scheduledStartPassed,
      scheduledEndPassed: true,
      missingStartBound: false,
      missingEndBound: false,
      ...durations,
    };
  }

  if (timing.scheduledStartPassed === true) {
    return {
      evaluatedAt: timing.evaluatedAt,
      hasServerTiming: true,
      hasPendingProposal,
      proposalStatus,
      appointmentStatus: 'START_REACHED',
      scheduledStartPassed: true,
      scheduledEndPassed,
      missingStartBound: false,
      missingEndBound,
      ...durations,
    };
  }

  return {
    evaluatedAt: timing.evaluatedAt,
    hasServerTiming: true,
    hasPendingProposal,
    proposalStatus,
    appointmentStatus: 'UPCOMING',
    scheduledStartPassed: false,
    scheduledEndPassed,
    missingStartBound: false,
    missingEndBound,
    ...durations,
  };
}

export function describeAppointmentTimeFact(
  timing: ResolvedRecoveryTiming,
  /** GENERAL_TASK planned time is not a customer appointment. */
  subject: 'appointment' | 'planned' = 'appointment',
): AppointmentTimeFactPresentation | null {
  switch (timing.appointmentStatus) {
    case 'NOT_APPLICABLE':
      return null;
    case 'UPCOMING':
      return {
        status: 'UPCOMING',
        label: timing.missingEndBound
          ? 'Planlanan zaman henüz gelmedi · bitiş sınırı belirtilmedi'
          : 'Planlanan zaman henüz gelmedi',
        glyph: 'clock',
        toneClass: 'status-chip status-chip--accepted',
      };
    case 'START_REACHED':
      return {
        status: 'START_REACHED',
        label: timing.missingEndBound
          ? 'Planlanan başlangıç saati geldi · bitiş sınırı bilinmiyor'
          : 'Planlanan başlangıç saati geldi · bitiş henüz geçmedi',
        glyph: 'exclamation',
        toneClass: 'status-chip status-chip--waiting_approval',
      };
    case 'END_REACHED':
      return {
        status: 'END_REACHED',
        label: 'Planlanan bitiş saati geldi',
        glyph: 'exclamation',
        toneClass: 'status-chip status-chip--waiting_approval',
      };
    case 'UNKNOWN': {
      /**
       * An end-only schedule keeps its own validated end fact row, so the chip
       * must name only the missing start instead of repeating a generic
       * "time limit unknown". The generic wording stays for schedules whose end
       * is unknown too.
       */
      let label: string;
      if (timing.missingStartBound) {
        label = timing.scheduledEndDeltaMs === null
          ? 'Planlanan zaman sınırı bilinmiyor'
          : 'Planlanan başlangıç bilinmiyor';
      } else {
        label = subject === 'planned'
          ? 'Planlanan zaman durumu bilinmiyor'
          : 'Randevu zaman durumu bilinmiyor';
      }
      return {
        status: 'UNKNOWN',
        label,
        glyph: 'circle',
        toneClass: 'status-chip',
      };
    }
  }
}

export function describeProposalTimingFact(
  proposalStatus: RecoveryProposalState,
  context: 'section' | 'drawer' | 'offer' = 'section',
): ProposalTimingFactPresentation | null {
  switch (proposalStatus) {
    case 'NONE':
      return null;
    case 'VALID':
      return {
        status: 'VALID',
        dataStatus: 'PENDING',
        glyph: 'clock',
        noteClass: 'field-status',
        headline: 'Önerilen zaman henüz geçmedi',
        detail: 'sunucunun son kontrolünde önerilen zaman henüz gelmedi.',
      };
    case 'EXPIRED':
      return {
        status: 'EXPIRED',
        dataStatus: 'EXPIRED',
        glyph: 'exclamation',
        noteClass: 'field-status',
        headline: 'Önerilen zaman geçti',
        detail: context === 'offer'
          ? 'personelden yeni bir zaman isteyin.'
          : 'doğrudan onaylanamıyor; farklı bir zaman belirleyebilirsiniz.',
      };
    case 'UNKNOWN':
      return {
        status: 'UNKNOWN',
        dataStatus: 'UNKNOWN',
        glyph: 'circle',
        noteClass: 'field-status',
        headline: 'Önerilen zaman durumu bilinmiyor',
        detail: context === 'offer'
          ? 'sunucu doğrulaması olmadan doğrudan onaylanamıyor.'
          : 'sunucu zaman bilgisi doğrulanamadığı için doğrudan onaylanamıyor; en güncel bilgileri yükleyin veya farklı bir karar verin.',
      };
  }
}

export type ManagerRecoveryPlan = {
  hasRecoveryOffer: boolean;
  hasOpenChangeRequest: boolean;
  isStartedCase: boolean;
  proposalStatus: RecoveryProposalState;
  timing: ResolvedRecoveryTiming;
  options: ManagerRecoveryDecisionOption[];
  recommendedId: ManagerRecoveryDecisionId | null;
  defaultSelectedId: ManagerRecoveryDecisionId | null;
  advisoryNote: string;
  unavailableNotes: string[];
  /** JOB-015: verified server risk, or null when absent/stale. */
  riskLevel: RecoveryRiskLevel | null;
  riskNote: string | null;
};

export type CorrectDraftValues = {
  title: string;
  description: string;
  priority: JobCardPriority;
  engagementKind: JobCardEngagementKind;
  customerId: string;
};

export type CorrectClosureEligibility = {
  hasAnyEdit: boolean;
  titleChanged: boolean;
  descriptionChanged: boolean;
  priorityChanged: boolean;
  engagementChanged: boolean;
  customerChanged: boolean;
  qualifyingFields: string[];
  hasQualifyingChange: boolean;
  hasOpenChangeRequest: boolean;
  requestReasonCode: ChangeRequestReasonCode | null;
  canOptInClosure: boolean;
};

export function evaluateCorrectClosureEligibility(
  job: JobCard,
  draft: CorrectDraftValues,
): CorrectClosureEligibility {
  const isFollowUp = job.followUpContext !== null;
  const titleChanged = draft.title.trim() !== job.title;
  const normalizedDraftDesc = draft.description.trim() || null;
  const normalizedJobDesc = job.description?.trim() || null;
  const descriptionChanged = normalizedDraftDesc !== normalizedJobDesc;
  const priorityChanged = draft.priority !== job.priority;
  const engagementChanged =
    job.type === 'SALES_MEETING'
    && draft.engagementKind !== (job.engagementKind ?? 'SALES_MEETING');
  const rawCustomerChanged =
    job.type === 'SALES_MEETING'
    && !isFollowUp
    && draft.customerId !== (job.customerId ?? '');
  const customerChanged = rawCustomerChanged && draft.customerId.trim() !== '';

  const qualifyingFields: string[] = [];
  if (descriptionChanged) qualifyingFields.push('Açıklama');
  if (engagementChanged) qualifyingFields.push('Görüşme / ziyaret türü');
  if (customerChanged) qualifyingFields.push('Müşteri');

  const hasAnyEdit =
    titleChanged
    || descriptionChanged
    || priorityChanged
    || engagementChanged
    || rawCustomerChanged;

  const hasOpenChangeRequest =
    job.changeRequest != null
    && job.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST');
  const requestReasonCode = hasOpenChangeRequest ? job.changeRequest!.reasonCode : null;

  return {
    hasAnyEdit,
    titleChanged,
    descriptionChanged,
    priorityChanged,
    engagementChanged,
    customerChanged,
    qualifyingFields,
    hasQualifyingChange: qualifyingFields.length > 0,
    hasOpenChangeRequest,
    requestReasonCode,
    canOptInClosure:
      hasOpenChangeRequest
      && requestReasonCode === 'OTHER'
      && qualifyingFields.length > 0,
  };
}

const STARTED_STATUSES = new Set<JobCard['status']>([
  'IN_PROGRESS',
  'WAITING_APPROVAL',
  'REVISION_REQUESTED',
]);

const REOFFERABLE_OFFER_STATES = new Set([
  'DECLINED',
  'RELEASED',
  'EXPIRED',
  'WITHDRAWN',
]);

const RESCHEDULE_FIRST_CHANGE_REASONS = new Set([
  'CUSTOMER_POSTPONED',
  'CUSTOMER_ABSENT',
  'VISIT_NOT_POSSIBLE',
]);

function decisionDescription(
  id: ManagerRecoveryDecisionId,
  job: JobCard,
  proposalStatus: RecoveryProposalState,
): string {
  const offer = job.assignmentOffer;
  switch (id) {
    case 'ACCEPT_PROPOSED_TIME':
      if (proposalStatus === 'VALID' && offer?.proposedScheduledAt) {
        return `Personelin önerisi · ${formatProposedInterval(offer.proposedScheduledAt, offer.proposedScheduledEndsAt)}`;
      }
      return 'Personelin önerdiği aralığı doğrudan uygular ve işi kabul edilmiş sayar.';
    case 'RESCHEDULE':
      return job.type === 'GENERAL_TASK'
        ? 'Mevcut sorumlu korunur; planlanan zaman veya son tarih güncellenir.'
        : 'Mevcut sorumlu korunur; farklı bir tarih ve saat seçilir.';
    case 'REASSIGN_KEEP_TIME':
      return 'Mevcut planlanan aralık korunur; iş başka bir aktif personele devredilir.';
    case 'REASSIGN_AND_RESCHEDULE':
      return 'Tek işlemde hem sorumlu personel hem planlanan zaman güncellenir.';
    case 'REOFFER':
      return `Mevcut plan ve personel (${job.assignee.name}) ile yeni atama teklifi açar.`;
    case 'CORRECT':
      if (job.changeRequest?.reasonCode === 'OTHER') {
        return 'Yetkili iş bilgilerini günceller; nitelikli düzenlemede talebi onay ve not ile kapatabilirsiniz.';
      }
      if (job.changeRequest != null) {
        return 'Yetkili iş bilgilerini günceller; bu talep nedeni düzenlemeyle kapatılmaz ve talep açık kalır.';
      }
      return 'Yetkili iş bilgilerini günceller.';
    case 'CANCEL':
      return 'İşi kalıcı olarak iptal eder; onay penceresinde iptal nedeni istenir.';
    case 'MEETING_HELD':
      return 'Görüşmenin yapıldığı zamanı beyan ederek talebi kapatır; iş durumu, plan ve gecikme kaydı değişmez.';
    case 'REJECT_CHANGE_REQUEST':
      return 'Personelin talebini açıklama ile reddeder; iş kaydı değişmez.';
    case 'ACKNOWLEDGED_ONLY':
      return 'Talebi not ekleyerek kapatır; iş, plan, teklif ve gecikme durumu değişmez.';
  }
}

function uniqueOrder(order: readonly ManagerRecoveryDecisionId[]): ManagerRecoveryDecisionId[] {
  const seen = new Set<ManagerRecoveryDecisionId>();
  const result: ManagerRecoveryDecisionId[] = [];
  for (const id of order) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  for (const id of MANAGER_RECOVERY_DECISION_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

export type ManagerRecoveryRiskStatus = 'verified' | 'stale' | 'unavailable';

function describeRiskNote(riskStatus: ManagerRecoveryRiskStatus): string | null {
  // The panel owns the level, reason names and facts. The recommendation note
  // only explains the consequence of an unverified snapshot instead of
  // repeating the same summary a second time.
  if (riskStatus === 'stale') {
    return 'Risk bilgisi doğrulanmadığı için öneri yalnızca kayıtlı iş, teklif ve '
      + 'talep bilgilerine dayanır.';
  }
  return null;
}

export function buildManagerRecoveryPlan(input: {
  /** Server requires a negative meeting declaration before resetting acceptance. */
  resetCheck?: boolean;
  job: JobCard;
  presentation: JobWorkflowPresentation;
  /** JOB-015: a stale risk snapshot must never back a recommendation. */
  riskStatus?: ManagerRecoveryRiskStatus;
}): ManagerRecoveryPlan {
  const { job, presentation, riskStatus = 'verified' } = input;
  const hasRecoveryOffer = hasManagementRecoveryOffer(job);
  const hasOpenChangeRequest = job.changeRequest != null
    && job.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST');
  const isStartedCase = STARTED_STATUSES.has(job.status);
  const isPreStart = job.status === 'NEW' || job.status === 'ACCEPTED';
  const offer = job.assignmentOffer ?? null;

  const timing = resolveJobRecoveryTiming(job);
  const proposalStatus = timing.proposalStatus;

  const evaluated = Date.parse(timing.evaluatedAt ?? '');
  const previous = offer ? Date.parse(offer.openedAt) + 1 : evaluated;
  const ends = Date.parse(job.scheduledEndsAt ?? '');
  const pastWindow = timing.scheduledEndPassed === true
    || (offer !== null && ends <= Math.max(evaluated, previous) + 10 * 60_000);
  const eligible: Record<ManagerRecoveryDecisionId, boolean> = {
    ACCEPT_PROPOSED_TIME: proposalStatus === 'VALID',
    RESCHEDULE: presentation.scheduleEdit !== null,
    REASSIGN_KEEP_TIME:
      presentation.recordEditAction?.action === 'EDIT_JOB_FIELDS'
      && job.type !== 'SALE'
      && !isStartedCase
      && isPreStart && !pastWindow
      // An open request must be resolved with an actual time change.
      && !(input.resetCheck && hasOpenChangeRequest),
    REASSIGN_AND_RESCHEDULE:
      (job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY')
      && presentation.recordEditAction?.action === 'EDIT_JOB_FIELDS'
      && presentation.scheduleEdit !== null,
    REOFFER:
      !pastWindow && job.status === 'NEW'
      && offer !== null
      && REOFFERABLE_OFFER_STATES.has(offer.state)
      && job.scheduledAt !== null,
    CORRECT:
      presentation.recordEditAction?.action === 'EDIT_JOB_FIELDS'
      && (job.type === 'SALES_MEETING' || job.type === 'GENERAL_TASK'),
    CANCEL: job.workflowContext.allowedCommands.includes('CANCEL'),
    MEETING_HELD: job.meetingHeldDecisionAvailable === true,
    REJECT_CHANGE_REQUEST: hasOpenChangeRequest,
    ACKNOWLEDGED_ONLY: hasOpenChangeRequest,
  };

  const unavailableNotes: string[] = [];
  if (proposalStatus === 'EXPIRED') {
    unavailableNotes.push(
      'Personelin önerdiği zaman geçmişte kaldığı için doğrudan onaylanamıyor; farklı bir zaman seçebilir veya başka bir karar verebilirsiniz.',
    );
  } else if (proposalStatus === 'UNKNOWN') {
    unavailableNotes.push(
      'Personelin önerdiği zamanın sunucu geçerlilik bilgisi doğrulanamadığı için doğrudan onaylanamıyor; en güncel bilgileri yükleyin veya farklı bir karar verin.',
    );
  }
  if (isStartedCase) {
    unavailableNotes.push(
      'İş başlatıldığı için ön aşama devir, yeniden planlama veya yeniden atama teklifi uygulanamaz; yürütme kanıtları korunur.',
    );
    if (job.status === 'WAITING_APPROVAL' && job.type === 'SALES_MEETING') {
      unavailableNotes.push(
        'Yönetici kontrolündeki görüşme bilgilerini düzeltmek için önce İşlemler panelinden kontrolü sonlandırın.',
      );
    }
  }
  if (job.type === 'PRODUCT_DELIVERY' && presentation.recordEditAction?.action === 'EDIT_JOB_FIELDS') {
    unavailableNotes.push(
      'Ürün teslim kalemleri teslim bilgileri bölümünden düzenlenir; burada planlama, devir veya talep sonuçlandırma yapılır.',
    );
  }
  if (job.type === 'SALE') {
    unavailableNotes.push(
      'Satış kaydı düzeltmeleri satış düzeltme bölümünden yapılır.',
    );
  }

  const reassignRescheduleFirst = offer?.urgentReason === 'START_PASSED' || job.scheduledAt === null;

  let orderedIds: ManagerRecoveryDecisionId[];
  let cancelSuggestedByStaff = false;
  let forceNoDefault = false;

  if (hasRecoveryOffer && offer !== null) {
    const suggested = offer.suggestedSolution;
    if (suggested === 'CANCEL_REQUEST' || job.changeRequest?.reasonCode === 'CUSTOMER_CHANGED_MIND') {
      cancelSuggestedByStaff = true;
    }
    switch (suggested) {
      case 'RESCHEDULE_SELF':
        orderedIds = [
          'ACCEPT_PROPOSED_TIME',
          'RESCHEDULE',
          'REASSIGN_AND_RESCHEDULE',
          'REASSIGN_KEEP_TIME',
          'REOFFER',
          'CORRECT',
          'CANCEL',
          'MEETING_HELD',
          'ACKNOWLEDGED_ONLY',
          'REJECT_CHANGE_REQUEST',
        ];
        break;
      case 'REASSIGN':
        orderedIds = reassignRescheduleFirst
          ? [
              'REASSIGN_AND_RESCHEDULE',
              'REASSIGN_KEEP_TIME',
              'RESCHEDULE',
              'ACCEPT_PROPOSED_TIME',
              'REOFFER',
              'CORRECT',
              'CANCEL',
              'MEETING_HELD',
              'ACKNOWLEDGED_ONLY',
              'REJECT_CHANGE_REQUEST',
            ]
          : [
              'REASSIGN_KEEP_TIME',
              'REASSIGN_AND_RESCHEDULE',
              'RESCHEDULE',
              'ACCEPT_PROPOSED_TIME',
              'REOFFER',
              'CORRECT',
              'CANCEL',
              'MEETING_HELD',
              'ACKNOWLEDGED_ONLY',
              'REJECT_CHANGE_REQUEST',
            ];
        break;
      case 'CORRECT_DETAILS':
        orderedIds = [
          'CORRECT',
          'RESCHEDULE',
          'REASSIGN_KEEP_TIME',
          'REASSIGN_AND_RESCHEDULE',
          'REOFFER',
          'ACCEPT_PROPOSED_TIME',
          'CANCEL',
          'MEETING_HELD',
          'ACKNOWLEDGED_ONLY',
          'REJECT_CHANGE_REQUEST',
        ];
        break;
      case 'CANCEL_REQUEST':
        forceNoDefault = true;
        orderedIds = [
          'CANCEL',
          'ACCEPT_PROPOSED_TIME',
          'RESCHEDULE',
          'REASSIGN_KEEP_TIME',
          'REASSIGN_AND_RESCHEDULE',
          'REOFFER',
          'CORRECT',
          'MEETING_HELD',
          'ACKNOWLEDGED_ONLY',
          'REJECT_CHANGE_REQUEST',
        ];
        break;
      case 'MANAGEMENT_DECIDES':
      case null:
        if (proposalStatus === 'VALID') {
          orderedIds = [
            'ACCEPT_PROPOSED_TIME',
            'RESCHEDULE',
            'REASSIGN_AND_RESCHEDULE',
            'REASSIGN_KEEP_TIME',
            'REOFFER',
            'CORRECT',
            'CANCEL',
            'MEETING_HELD',
            'ACKNOWLEDGED_ONLY',
            'REJECT_CHANGE_REQUEST',
          ];
        } else if (
          offer.closeReason === 'SCHEDULE_CONFLICT'
          || offer.state === 'EXPIRED'
          || offer.closeReason === 'PLANNED_WINDOW_PASSED'
        ) {
          orderedIds = [
            'RESCHEDULE',
            'REASSIGN_AND_RESCHEDULE',
            'REASSIGN_KEEP_TIME',
            'REOFFER',
            'CORRECT',
            'ACCEPT_PROPOSED_TIME',
            'CANCEL',
            'MEETING_HELD',
            'ACKNOWLEDGED_ONLY',
            'REJECT_CHANGE_REQUEST',
          ];
        } else {
          orderedIds = reassignRescheduleFirst
            ? [
                'REASSIGN_AND_RESCHEDULE',
                'REASSIGN_KEEP_TIME',
                'RESCHEDULE',
                'REOFFER',
                'CORRECT',
                'ACCEPT_PROPOSED_TIME',
                'CANCEL',
                'MEETING_HELD',
                'ACKNOWLEDGED_ONLY',
                'REJECT_CHANGE_REQUEST',
              ]
            : [
                'REASSIGN_KEEP_TIME',
                'REASSIGN_AND_RESCHEDULE',
                'RESCHEDULE',
                'REOFFER',
                'CORRECT',
                'ACCEPT_PROPOSED_TIME',
                'CANCEL',
                'MEETING_HELD',
                'ACKNOWLEDGED_ONLY',
                'REJECT_CHANGE_REQUEST',
              ];
        }
        break;
    }
  } else if (hasOpenChangeRequest && job.changeRequest !== null) {
    const reasonCode = job.changeRequest.reasonCode;
    if (reasonCode === 'CUSTOMER_CHANGED_MIND') {
      cancelSuggestedByStaff = true;
      forceNoDefault = true;
      orderedIds = [
        'CANCEL',
        'RESCHEDULE',
        'REASSIGN_KEEP_TIME',
        'REASSIGN_AND_RESCHEDULE',
        'CORRECT',
        'MEETING_HELD',
        'ACKNOWLEDGED_ONLY',
        'REJECT_CHANGE_REQUEST',
      ];
    } else if (RESCHEDULE_FIRST_CHANGE_REASONS.has(reasonCode)) {
      orderedIds = [
        'RESCHEDULE',
        'REASSIGN_AND_RESCHEDULE',
        'REASSIGN_KEEP_TIME',
        'CORRECT',
        'MEETING_HELD',
        'ACKNOWLEDGED_ONLY',
        'REJECT_CHANGE_REQUEST',
        'CANCEL',
      ];
    } else if (reasonCode === 'WRONG_PRODUCT') {
      orderedIds = [
        'CORRECT',
        'REASSIGN_KEEP_TIME',
        'RESCHEDULE',
        'REASSIGN_AND_RESCHEDULE',
        'MEETING_HELD',
        'ACKNOWLEDGED_ONLY',
        'REJECT_CHANGE_REQUEST',
        'CANCEL',
      ];
    } else {
      orderedIds = [
        'REASSIGN_KEEP_TIME',
        'RESCHEDULE',
        'REASSIGN_AND_RESCHEDULE',
        'CORRECT',
        'MEETING_HELD',
        'ACKNOWLEDGED_ONLY',
        'REJECT_CHANGE_REQUEST',
        'CANCEL',
      ];
    }
  } else {
    orderedIds = [...MANAGER_RECOVERY_DECISION_IDS];
  }

  const eligibleOrdered = uniqueOrder(orderedIds).filter((id) => eligible[id]);
  const firstNonDestructive =
    eligibleOrdered.find((id) => id !== 'CANCEL' && id !== 'MEETING_HELD') ?? null;
  const recommendedId = forceNoDefault ? null : firstNonDestructive;
  const defaultSelectedId = forceNoDefault ? null : recommendedId;

  const options: ManagerRecoveryDecisionOption[] = eligibleOrdered.map((id) => ({
    id,
    label: MANAGER_RECOVERY_DECISION_LABELS[id],
    description: decisionDescription(id, job, proposalStatus),
    recommended: recommendedId === id,
    suggestedByStaff:
      (id === 'ACCEPT_PROPOSED_TIME' && proposalStatus === 'VALID')
      || (id === 'CORRECT' && offer?.suggestedSolution === 'CORRECT_DETAILS')
      || (id === 'CANCEL' && cancelSuggestedByStaff),
    destructive: id === 'CANCEL',
  }));

  const verifiedRisk = riskStatus === 'verified' ? job.recoveryRisk : undefined;
  const advisoryNote = timing.hasServerTiming
    ? 'Sıralama mevcut iş, teklif, talep kayıtları ve sunucu zaman değerlendirmesine göre önerilir; '
      + 'personel uygunluğu ve ek randevu riskleri bilinmiyor kabul edilir. '
      + 'Kesin geçerlilik ve takvim çakışması kaydetme sırasında sunucu tarafından doğrulanır.'
    : 'Sıralama mevcut iş, teklif ve talep kayıtlarına göre önerilir; '
      + 'sunucu zaman bilgisi alınamadığı için öneri ve randevu sınırları bilinmiyor kabul edilir. '
      + 'Personel uygunluğu ve ek randevu riskleri bilinmiyor kabul edilir. '
      + 'Kesin geçerlilik ve takvim çakışması kaydetme sırasında sunucu tarafından doğrulanır.';

  return {
    hasRecoveryOffer,
    hasOpenChangeRequest,
    isStartedCase,
    proposalStatus,
    timing,
    options,
    recommendedId,
    defaultSelectedId,
    advisoryNote,
    unavailableNotes,
    riskLevel: riskStatus === 'verified' ? verifiedRisk?.overallLevel ?? null : null,
    riskNote: describeRiskNote(riskStatus),
  };
}

export type RecoveryRiskRecommendation = {
  recommendedId: ManagerRecoveryDecisionId | null;
  sameTimeCandidatePreferred: boolean;
  note: string | null;
};

/**
 * JOB-015 / RESCUE-004/D3B: risk may refine the advisory recommendation but
 * never command admission. A verified same-time candidate is preferred over
 * unnecessary movement only while the original planned interval is still
 * ahead and the baseline recommendation is a scheduling or transfer option.
 * Staff time, correction and cancellation suggestions take precedence, as
 * does an open change request. This function leaves the manager's selection
 * to the form.
 */
export function recommendRecoveryDecision(input: {
  options: readonly ManagerRecoveryDecisionOption[];
  recommendedId: ManagerRecoveryDecisionId | null;
  risk: JobRecoveryRisk | undefined;
  riskStatus: ManagerRecoveryRiskStatus;
  appointmentStatus: AppointmentTimeStatus;
  suggestedSolution: AssignmentSuggestedSolution | null;
  changeRequestReason: ChangeRequestReasonCode | null;
  hasOpenChangeRequest: boolean;
  verifiedSameTimeCandidateAvailable: boolean;
}): RecoveryRiskRecommendation {
  const base = { recommendedId: input.recommendedId, sameTimeCandidatePreferred: false, note: null };
  if (input.riskStatus !== 'verified' || input.risk === undefined) return base;
  if (input.risk.overallLevel === 'NOT_APPLICABLE') return base;
  if (!input.verifiedSameTimeCandidateAvailable) return base;
  if (!input.options.some((option) => option.id === 'REASSIGN_KEEP_TIME')) return base;
  if (input.recommendedId !== 'RESCHEDULE'
    && input.recommendedId !== 'REASSIGN_AND_RESCHEDULE'
    && input.recommendedId !== 'REASSIGN_KEEP_TIME') {
    return base;
  }
  // Keeping the original appointment is only "feasible" before it starts.
  if (input.appointmentStatus !== 'UPCOMING') return base;
  // Respect the Staff member's typed suggestion and the request reason.
  if (input.suggestedSolution === 'RESCHEDULE_SELF'
    || input.suggestedSolution === 'CORRECT_DETAILS'
    || input.suggestedSolution === 'CANCEL_REQUEST') {
    return base;
  }
  if (input.hasOpenChangeRequest
    || input.changeRequestReason === 'CUSTOMER_CHANGED_MIND'
    || (input.changeRequestReason !== null
      && RESCHEDULE_FIRST_CHANGE_REASONS.has(input.changeRequestReason))) {
    return base;
  }
  const closedOfferReasons = new Set([
    'OFFER_DECLINED',
    'OFFER_RELEASED',
    'OFFER_EXPIRED',
    'OFFER_PLANNED_WINDOW_PASSED',
    'OFFER_NOT_ACTIONABLE',
    'MISSING_OFFER',
  ]);
  if (!input.risk.reasons.some((reason) => closedOfferReasons.has(reason.code))) return base;
  return {
    recommendedId: 'REASSIGN_KEEP_TIME',
    sameTimeCandidatePreferred: true,
    note: 'Aynı planlanan zaman için uygun bir personel doğrulandı; '
      + 'zamanı değiştirmeden devretmek öneriliyor. '
      + 'Kesin uygunluk ve çakışma kaydetme sırasında yeniden kontrol edilir.',
  };
}

export type ManagerRecoveryPreview = {
  summary: string;
  effects: string[];
  nonEffects: string[];
  offerOutcome: string | null;
  requestDisposition: string | null;
  tone: 'neutral' | 'info' | 'warning' | 'danger';
};

export function buildManagerRecoveryPreview(input: {
  job: JobCard;
  selectedDecisionId: ManagerRecoveryDecisionId | null;
  hasRecoveryOffer: boolean;
  hasOpenChangeRequest: boolean;
  selectedStaffName?: string | null;
  proposedTimeLabel?: string | null;
  scheduledTimeLabel?: string | null;
  resolveChangeRequest?: boolean;
  hasCorrectionChanges?: boolean;
  correctClosureEligibility?: Pick<
    CorrectClosureEligibility,
    'canOptInClosure' | 'hasQualifyingChange' | 'requestReasonCode'
  >;
  followUpCancelDecision?: 'RESCHEDULE' | 'CANCEL_ONCE' | 'END_CYCLE' | null;
}): ManagerRecoveryPreview {
  const {
    job,
    selectedDecisionId,
    hasRecoveryOffer,
    hasOpenChangeRequest,
    selectedStaffName,
    proposedTimeLabel,
    scheduledTimeLabel,
    resolveChangeRequest = false,
    hasCorrectionChanges = false,
    correctClosureEligibility,
    followUpCancelDecision = null,
  } = input;

  if (selectedDecisionId === null) {
    return {
      summary: 'Devam etmek için yukarıdan bir karar seçin.',
      effects: [],
      nonEffects: ['Henüz hiçbir kayıt değiştirilmedi.'],
      offerOutcome: null,
      requestDisposition: null,
      tone: 'neutral',
    };
  }

  const coexistingRequestNote = hasOpenChangeRequest
    ? 'Açık personel değişiklik talebi bu işlemle kapatılmaz; ayrıca karara bağlanmalıdır.'
    : null;
  const coexistingOfferNote = hasRecoveryOffer
    ? 'Mevcut atama teklifi durumu, iş bilgileri ve planlanan zaman değişmez.'
    : null;

  switch (selectedDecisionId) {
    case 'ACCEPT_PROPOSED_TIME':
      return {
        summary: `İş önerilen zamana${proposedTimeLabel ? ` (${proposedTimeLabel})` : ''} taşınacak ve ${job.assignee.name} için kabul edilmiş olacak.`,
        effects: [
          `Planlanan zaman ${proposedTimeLabel ?? 'personelin önerdiği aralık'} olarak güncellenir.`,
          `İş ${job.assignee.name} için “Kabul edildi” aşamasına geçer.`,
        ],
        nonEffects: [
          'İkinci bir atama teklifi açılmaz.',
          ...(coexistingRequestNote ? [coexistingRequestNote] : []),
        ],
        offerOutcome: 'Önerilen zaman onaylanır ve atama kabul edilmiş sayılır.',
        requestDisposition: coexistingRequestNote,
        tone: 'info',
      };

    case 'RESCHEDULE':
      return {
        summary: scheduledTimeLabel
          ? `Planlanan zaman ${scheduledTimeLabel} olarak güncellenecek.`
          : 'Planlanan zaman seçtiğiniz tarihe göre güncellenecek.',
        effects: [
          job.type === 'GENERAL_TASK'
            ? 'Görevin planlanan zamanı ve/veya son tarihi güncellenir.'
            : 'İşin planlanan zaman aralığı (mevcut süre korunarak) güncellenir.',
          ...(job.status === 'ACCEPTED'
            ? ['Yönetici plan değişikliği nedeniyle iş yeniden “Atandı” aşamasına döner.']
            : []),
        ],
        nonEffects: [
          `Sorumlu personel (${job.assignee.name}) değişmez.`,
          ...(hasOpenChangeRequest && !resolveChangeRequest
            ? ['Açık personel talebi işaretlenmezse açık kalır.']
            : []),
        ],
        offerOutcome:
          job.status === 'NEW' || job.status === 'ACCEPTED'
            ? `${job.assignee.name} için yeni atama teklifi açılabilir; personelin yanıtı beklenir.`
            : null,
        requestDisposition: hasOpenChangeRequest
          ? resolveChangeRequest
            ? 'Açık personel talebi aynı işlemde “Yeniden planlandı” olarak kapatılacak.'
            : 'Açık personel talebi açık kalacak.'
          : null,
        tone: 'info',
      };

    case 'REASSIGN_KEEP_TIME':
      return {
        summary: selectedStaffName
          ? `İş mevcut planlanan zamanı korunarak ${selectedStaffName} kişisine devredilecek.`
          : 'İş mevcut planlanan zamanı korunarak seçilen aktif personele devredilecek.',
        effects: [
          `Sorumlu personel ${selectedStaffName ?? 'seçilen personel'} olarak güncellenir.`,
          ...(job.status === 'ACCEPTED' ? ['İş yeniden “Atandı” aşamasına döner.'] : []),
        ],
        nonEffects: [
          'Planlanan zaman aralığı ve süresi değişmez.',
          ...(coexistingRequestNote ? [coexistingRequestNote] : []),
        ],
        offerOutcome: `${selectedStaffName ?? 'Yeni personel'} için atama teklifi açılabilir; personelin yanıtı beklenir.`,
        requestDisposition: coexistingRequestNote,
        tone: 'info',
      };

    case 'REASSIGN_AND_RESCHEDULE':
      return {
        summary:
          `${selectedStaffName ?? 'Seçilen personel'} ve ${scheduledTimeLabel ?? 'yeni planlanan zaman'} tek işlemde güncellenecek.`,
        effects: [
          `Sorumlu personel ${selectedStaffName ?? 'seçilen personel'} olarak güncellenir.`,
          `Planlanan zaman ${scheduledTimeLabel ?? 'yeni aralık'} olarak güncellenir (süre korunur).`,
        ],
        nonEffects: [
          'Takvim çakışması veya geçersiz zaman durumunda hiçbir değişiklik kaydedilmez.',
          ...(hasOpenChangeRequest && !resolveChangeRequest
            ? ['Açık personel talebi işaretlenmezse açık kalır.']
            : []),
        ],
        offerOutcome: `${selectedStaffName ?? 'Yeni personel'} için yeni atama teklifi açılabilir; personelin yanıtı beklenir.`,
        requestDisposition: hasOpenChangeRequest
          ? resolveChangeRequest
            ? 'Açık personel talebi aynı işlemde “Yeniden planlandı” olarak kapatılacak.'
            : 'Açık personel talebi açık kalacak.'
          : null,
        tone: 'info',
      };

    case 'REOFFER':
      return {
        summary: `${job.assignee.name} kişisine mevcut zamanla yeniden atama teklifi gönderilecek.`,
        effects: [`${job.assignee.name} için yanıt bekleyen yeni bir atama teklifi açılır.`],
        nonEffects: [
          'İşin planlanan zamanı, sorumlu personeli ve diğer alanları değişmez.',
          'İş otomatik olarak kabul edilmiş sayılmaz; personelin yanıtı beklenir.',
          ...(coexistingRequestNote ? [coexistingRequestNote] : []),
        ],
        offerOutcome: 'Yeni teklif “Yanıt bekliyor” durumunda açılır.',
        requestDisposition: coexistingRequestNote,
        tone: 'info',
      };

    case 'CORRECT': {
      const reasonCode =
        correctClosureEligibility?.requestReasonCode ?? (hasOpenChangeRequest ? job.changeRequest?.reasonCode ?? null : null);
      const canCloseOther =
        correctClosureEligibility?.canOptInClosure
        ?? (hasOpenChangeRequest && reasonCode === 'OTHER' && hasCorrectionChanges);
      const hasQualifyingChange = correctClosureEligibility?.hasQualifyingChange ?? hasCorrectionChanges;
      const willCloseAsCorrected = hasOpenChangeRequest && canCloseOther && resolveChangeRequest;

      return {
        summary: !hasCorrectionChanges
          ? 'Kaydetmek için en az bir iş bilgisini güncelleyin.'
          : willCloseAsCorrected
            ? 'Düzenlenen iş bilgileri kaydedilecek ve açık “Diğer” talebi notunuzla “Düzeltildi” olarak kapatılacak.'
            : 'Düzenlenen iş bilgileri kaydedilecek.',
        effects: [
          'Yalnızca değiştirdiğiniz yetkili iş bilgileri güncellenir.',
          ...(willCloseAsCorrected
            ? ['Bir sonraki adımda girilecek açıklama notuyla açık personel talebi “Düzeltildi” olarak kapatılır.']
            : []),
        ],
        nonEffects: [
          'Planlanan zaman, sorumlu personel ve atama teklifi değişmez.',
          ...(hasOpenChangeRequest && !willCloseAsCorrected
            ? ['Açık personel talebi kapatılmaz.']
            : []),
        ],
        offerOutcome: null,
        requestDisposition: hasOpenChangeRequest
          ? willCloseAsCorrected
            ? 'Onay notu adımından sonra açık personel talebi aynı işlemde “Düzeltildi” olarak kapatılacak.'
            : reasonCode !== 'OTHER'
              ? 'Bu talep nedeni düzenlemeyle kapatılmaz; talep açık kalacak.'
              : !hasQualifyingChange
                ? '“Diğer” talebini kapatmak için açıklama, görüşme türü veya izinli müşteri değişmelidir; talep açık kalacak.'
                : 'Açık personel talebi açık kalacak.'
          : null,
        tone: 'info',
      };
    }

    case 'CANCEL':
      return {
        summary:
          followUpCancelDecision === 'RESCHEDULE'
            ? 'Onay adımında iptal nedeni ve yeni takip ziyareti zamanı alınarak iş iptal edilecek.'
            : 'Onay adımında iptal nedeni girildikten sonra iş kalıcı olarak iptal edilecek.',
        effects: [
          'İş “İptal edildi” durumuna geçer ve yeniden açılamaz.',
          'İş geçmişine iptal kaydı ve nedeni eklenir.',
        ],
        nonEffects: [
          'Devam eden onay penceresini onaylamadan iş iptal edilmez.',
        ],
        offerOutcome: hasRecoveryOffer ? 'İptal ile açık/kapalı atama döngüsü sona erer.' : null,
        requestDisposition: hasOpenChangeRequest
          ? 'İptal komutu açık talebi iptal kapsamında kapatır.'
          : null,
        tone: 'danger',
      };

    case 'MEETING_HELD':
      return {
        summary: scheduledTimeLabel
          ? `Görüşme zamanı (${scheduledTimeLabel}) beyan edilerek personel talebi “Görüşme gerçekleşti” olarak kapatılacak.`
          : 'Görüşmenin yapıldığı zaman beyan edilerek personel talebi “Görüşme gerçekleşti” olarak kapatılacak.',
        effects: [
          'Personelin görüşme sonucunu ayrıca kaydetmesi beklenir.',
        ],
        nonEffects: [
          'İş durumu, planlanan zaman, atama teklifi ve gecikme kaydı değişmez.',
        ],
        offerOutcome: null,
        requestDisposition: 'Talep “Görüşme gerçekleşti” olarak kapatılacak.',
        tone: 'info',
      };

    case 'REJECT_CHANGE_REQUEST':
      return {
        summary: 'Personelin değişiklik talebi yazdığınız açıklama ile reddedilecek.',
        effects: [
          'Açık personel talebi “Reddedildi” olarak kapatılır ve personele bildirim gider.',
        ],
        nonEffects: [
          'İş durumu, iş bilgileri, planlanan zaman ve atama teklifi değişmez.',
          'Mevcut gecikme ve teslim son tarihi kaydı korunur.',
          ...(coexistingOfferNote ? [coexistingOfferNote] : []),
        ],
        offerOutcome: null,
        requestDisposition: 'Talep “Reddedildi” olarak kapatılacak.',
        tone: 'warning',
      };

    case 'ACKNOWLEDGED_ONLY':
      return {
        summary: 'Personel talebi kayda alınarak kapatılacak; iş kaydı üzerinde hiçbir değişiklik yapılmaz.',
        effects: [
          'Açık personel talebi “Kayda alındı ve kapatıldı” olarak kapatılır.',
          'Yazdığınız yönetici notu kaydedilir ve personele bildirim gider.',
        ],
        nonEffects: [
          'İş durumu, iş bilgileri, planlanan zaman ve sorumlu personel değişmez.',
          'Teslim son tarihi, atama teklifi ve mevcut gecikme sorumluluğu korunur.',
        ],
        offerOutcome: null,
        requestDisposition: 'Talep nötr “Kayda alındı ve kapatıldı” olarak kapatılacak.',
        tone: 'info',
      };
  }
}
