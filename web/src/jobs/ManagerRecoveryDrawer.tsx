import { meetingCancelTarget } from './MeetingDecision';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { keepOutcomeFocusVisible } from './outcome-focus';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';

import { ApiError, type CurrentUser } from '../services/api';
import { listStaff, type StaffProfile } from '../services/people-api';
import { ProgressiveCounter } from '../ui/ProgressiveCounter';
import { PriorityChip } from '../ui/PriorityChip';
import { StatusChip } from '../ui/StatusChip';
import { ReasonDialog } from '../ui/antd/ReasonDialog';
import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { counterState } from '../ui/counter-policy';
import { SignalGlyph } from '../ui/signal-icons';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { formatWheelDisplay, parseWheelValue } from '../ui/wheel-datetime';
import { apiFieldError } from './api-field-error';
import {
  assignmentWindowErrorMessage,
  meetingResetConflictReason,
  versionConflictMessage,
} from './assignment-window-errors';
import {
  buildPatchCommitReceipt,
  filterEligibleTransferStaff,
  formatProposedInterval,
  formatRecoveryInstant,
  formatScheduledSlotRange,
  hasManagementRecoveryOffer,
  plannedIntervalDurationMinutes,
  proposalAcceptErrorMessage,
  recoveryOfferHeadline,
} from './assignment-transfer-helpers';
import { AvailableSlotsNotice } from './AvailableSlotsNotice';
import { StaffSlotComparison } from './StaffSlotComparison';
import { CustomerSearchSelect } from './CustomerSearchSelect';
import {
  EMPTY_FOLLOW_UP_CANCEL_CONTINUITY, resolveCancelContinuity,
  FollowUpCancelContinuitySection,
  type FollowUpCancelContinuityDraft,
} from './FollowUpCancelContinuitySection';
import {
  assignmentOfferCloseReasonLabel,
  assignmentOfferUrgentReasonLabel,
  assignmentSuggestedSolutionLabel,
  changeRequestReasonLabel,
  JOB_CARD_ENGAGEMENT_LABELS,
} from './job-labels';
import {
  deriveJobWorkflowPresentation,
  followUpCycleEndReasonLabels,
  isFollowUpVisit,
} from './job-workflow-presentation';
import { plannedIntervalShape } from './job-schedule-integrity';
import {
  acceptAssignmentProposal,
  cancelJobCard,
  getRecoveryStaffCandidates,
  isCanonicalInstant,
  JOB_CARD_ENGAGEMENT_KINDS,
  pastStartAcknowledgementPayload,
  patchJobCard,
  reofferAssignment,
  resolveChangeRequest,
  type FollowUpCancelContinuity,
  type JobCard,
  type JobCardEngagementKind,
  type JobCardPriority,
  type MeetingDetails,
  type PastStartAcknowledgement,
  type PatchJobCardInput,
  type RecoveryStaffCandidate,
  type RecoveryStaffCandidatesResponse,
} from './jobs-api';
import {
  buildManagerRecoveryPlan,
  buildManagerRecoveryPreview,
  describeAppointmentDurationFacts,
  describeAppointmentTimeFact,
  describeOfferDeadlineDurationFact,
  describeProposalTimingFact,
  evaluateCorrectClosureEligibility,
  recommendRecoveryDecision,
  type ManagerRecoveryDecisionId,
  type ManagerRecoveryRiskStatus,
} from './manager-recovery-policy';
import { RecoveryRiskPanel } from './RecoveryRiskPanel';
import type { RecoveryRiskRefreshView } from './recovery-risk-refresh';
import { isAmbiguousMutationError, isDefinitiveMutationError } from './mutation-attempt-error';
import {
  isPastStartAcknowledgementRequired,
  PastStartAcknowledgementDrawer,
} from './PastStartAcknowledgementDrawer';
import { ScheduleQuickControls } from './ScheduleQuickControls';
import {
  defaultScheduledLocalValue,
  isoInstantToLocalDateTime,
  isoInstantToLocalDateTimeCeilMinute,
  localDateTimeToIso,
} from './scheduling';
import {
  useAvailableSlotSearch,
  type AvailableSlotSearchScope,
} from './useAvailableSlotSearch';

type DrawerPanel =
  | 'closed'
  | 'recovery'
  | 'reason'
  | 'acknowledgement'
  | 'cancel-confirm'
  | 'correct-resolve';
type StaffLoadState = { kind: 'loading' | 'error' } | { kind: 'ready'; staff: StaffProfile[] };
type CandidateLoadSource = 'initial' | 'refresh' | 'conflict';
type CandidateLoadState =
  | { kind: 'idle' }
  | { kind: 'loading'; source: CandidateLoadSource }
  | { kind: 'error'; source: CandidateLoadSource }
  | { kind: 'stale' }
  | {
      kind: 'ready';
      items: RecoveryStaffCandidate[];
      nextOffset: number;
      hasMore: boolean;
      loadingMore: boolean;
      loadMoreError: string | null;
    };
type ComparisonConflictSnapshot = {
  jobCardId: string;
  jobVersion: number;
  anchorLocal: string;
  anchorIso: string;
  currentStaffId: string;
  currentStaffName: string;
  selectedStaffId: string;
  selectedStaffName: string;
};
type CanonicalReadReason = 'opening' | 'retry';
type CanonicalReadState =
  | { kind: 'pending'; reason: CanonicalReadReason }
  | { kind: 'ready' }
  | { kind: 'error'; reason: CanonicalReadReason };

const CANDIDATE_PAGE_SIZE = 25;

function formatCandidateStatusAnnouncement(
  items: RecoveryStaffCandidate[],
  hasMore: boolean,
): string {
  if (items.length === 0 && !hasMore) {
    return 'Aday listesi yenilendi: aktif başka personel bulunmuyor.';
  }
  const availableCount = items.filter((item) => item.availability === 'AVAILABLE').length;
  if (availableCount === 0) {
    return hasMore
      ? `Aday listesi yenilendi: ${items.length} aday listelendi, uygun personel yok; diğer adayları yükleyebilirsiniz.`
      : `Aday listesi yenilendi: ${items.length} aday listelendi, uygun personel yok.`;
  }
  return `Aday listesi yenilendi: ${items.length} aday, ${availableCount} uygun personel.`;
}

function isCandidateResponseFresh(
  res: RecoveryStaffCandidatesResponse,
  job: Pick<JobCard, 'id' | 'version' | 'scheduledAt' | 'scheduledEndsAt'>,
): boolean {
  if (res.jobCardId !== job.id) return false;
  if (res.jobVersion !== job.version) return false;
  if (res.scheduledAt !== (job.scheduledAt ?? null)) return false;
  if (job.scheduledEndsAt !== undefined && res.scheduledEndsAt !== job.scheduledEndsAt) {
    return false;
  }
  return true;
}

/**
 * A settled result may only preserve an earlier shared anchor when it was
 * produced by the currently requested search scope. The server-confirmed
 * version is compared separately; the request's own version label may still be
 * null for a versioned comparison.
 */
function isSameSlotSearchRequest(
  left: AvailableSlotSearchScope,
  right: AvailableSlotSearchScope,
): boolean {
  return left.type === right.type
    && left.customerId === right.customerId
    && left.assignedTo === right.assignedTo
    && left.jobCardId === right.jobCardId
    && left.scheduledStartLocal === right.scheduledStartLocal
    && left.scheduledAt === right.scheduledAt;
}

function isSelectUserInvalid(element: HTMLSelectElement, interacted: boolean): boolean {
  try {
    if (element.matches(':user-invalid')) return true;
  } catch {
    // Older DOM implementations (e.g. jsdom) may not support :user-invalid.
  }
  return interacted && !element.validity.valid;
}

type FieldErrors = Partial<{
  decision: string;
  staff: string;
  scheduledAt: string;
  dueDate: string;
  deadlineExtensionReason: string;
  title: string;
  engagementKind: string;
  customerId: string;
  meetingHeldAt: string;
  meetingHeldNote: string;
  rejectNote: string;
  acknowledgeNote: string;
  general: string;
}>;

const NOTE_MAX_LENGTH = 2000;
const REASON_REQUIRED_MESSAGE = 'Gecikmeyi sonlandıran tarih değişikliği için gerekçe yazın.';
// UI-010 D-2: the reload keeps the open draft, so the out-of-date notice no
// longer asks the manager to reopen the form.
const STALE_MESSAGE =
  'Bu iş başka bir işlemle güncellendi. Seçimleriniz korunuyor; devam etmek için en güncel bilgileri yükleyin.';
// UI-010 D-3/D-5: in-place reload and removed-decision notices.
const ADOPTED_MESSAGE = 'Güncel bilgiler yüklendi. Seçimlerinizi kontrol edip yeniden onaylayın.';
const DECISION_REMOVED_MESSAGE =
  'Seçili karar artık geçerli değil. Güncel bilgileri inceleyip kararı yeniden seçin.';
const ADOPT_CONFLICTS_TITLE =
  'Başka bir oturumda da değişen alanlar (sizin değeriniz korundu):';

function comparisonRange(start: string, end: string, otherStart?: string | null): string {
  const year = new Date(start).getFullYear();
  if (year !== new Date(end).getFullYear() || (otherStart && year !== new Date(otherStart).getFullYear())) {
    return `${formatRecoveryInstant(start)} – ${formatRecoveryInstant(end)}`;
  }
  return formatScheduledSlotRange(start, end);
}

function CurrentPlan({ job, draft }: { job: JobCard; draft: string }) {
  if (!job.scheduledAt) return null;
  return (
    <div className="recovery-time-range">
      Mevcut plan
      <strong>{job.scheduledEndsAt
        ? comparisonRange(job.scheduledAt, job.scheduledEndsAt, draft)
        : formatRecoveryInstant(job.scheduledAt)}</strong>
    </div>
  );
}

function NewPlan({ value, minutes, current }: {
  value: string; minutes: number | null; current: string | null;
}) {
  if (!minutes || minutes <= 0) return null;
  let start: string;
  try {
    start = localDateTimeToIso(value);
  } catch {
    return null;
  }
  const end = new Date(Date.parse(start) + minutes * 60_000).toISOString();
  return (
    <div className="recovery-time-range recovery-time-range--draft">
      Yeni plan · {minutes} dk
      <strong>{comparisonRange(start, end, current)}</strong>
    </div>
  );
}

function formatContextSchedule(job: JobCard): string {
  if (!job.scheduledAt) return 'Planlanmadı';
  const range = formatScheduledSlotRange(job.scheduledAt, job.scheduledEndsAt ?? null);
  if (!job.scheduledEndsAt) return range;
  const minutes = Math.round((Date.parse(job.scheduledEndsAt) - Date.parse(job.scheduledAt)) / 60_000);
  return minutes > 0 ? `${range} (${minutes} dk)` : range;
}

function submitButtonLabel(
  decision: ManagerRecoveryDecisionId | null,
  correctWithClosure = false,
): string {
  switch (decision) {
    case 'ACCEPT_PROPOSED_TIME':
      return 'Önerilen zamanı onayla';
    case 'RESCHEDULE':
      return 'Planlanan zamanı kaydet';
    case 'REASSIGN_KEEP_TIME':
      return 'Personeli değiştir';
    case 'REASSIGN_AND_RESCHEDULE':
      return 'Devret ve planla';
    case 'REOFFER':
      return 'Yeniden teklif gönder';
    case 'CORRECT':
      return correctWithClosure ? 'Not ekleyip kaydet' : 'Değişiklikleri kaydet';
    case 'CANCEL':
      return 'İptal adımına geç';
    case 'MEETING_HELD':
      return 'Görüşmeyi bildir ve talebi kapat';
    case 'REJECT_CHANGE_REQUEST':
      return 'Talebi reddet';
    case 'ACKNOWLEDGED_ONLY':
      return 'Kayda al ve kapat';
    case null:
      return 'Kararı uygula';
  }
}

import { canReadOutcome, type ReviewText, OutcomeChoices, OutcomeContext, OutcomeFields, useOutcomeReview } from './OutcomeReview';

export type PendingCancellation = {
  id: string;
  actor: string;
  organization: string;
  input: Parameters<typeof cancelJobCard>[1];
};

function cancellationSummary(continuity?: FollowUpCancelContinuity): string {
  switch (continuity?.decision) {
    case 'RESCHEDULE':
      return `İptal et ve ${formatRecoveryInstant(continuity.scheduledAt)} için yeniden planla`;
    case 'END_CYCLE':
      return `İptal et ve takip döngüsünü sonlandır (${followUpCycleEndReasonLabels[continuity.endReason]})`;
    case 'CANCEL_ONCE':
      return 'Yalnızca bu ziyareti iptal et';
    default:
      return 'İşi iptal et';
  }
}

export function ManagerRecoveryDrawer({
  retry,
  setUnconfirmed,
  beginCancellation,
  onSessionLost,
  open,
  job,
  user,
  meetingDetails = null,
  disabled = false,
  triggerRef,
  onClose,
  onCommitted,
  onActionStart,
  onRefresh,
  onUnknownOutcome,
  onReassigned,
  onChanged,
  onBusyChange,
  loadStaffFn = listStaff,
  loadCandidatesFn = getRecoveryStaffCandidates,
  riskRefresh,
}: {
  retry: PendingCancellation | null;
  setUnconfirmed: (attempt: PendingCancellation | null) => void;
  beginCancellation?: (attempt: PendingCancellation) => () => boolean;
  onSessionLost?: () => void;
  open: boolean;
  job: JobCard;
  user: CurrentUser;
  meetingDetails?: MeetingDetails | null;
  disabled?: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCommitted: (receipt: string, tone?: 'confirmed' | 'info') => Promise<void>;
  onActionStart: () => void;
  onRefresh: () => Promise<boolean>;
  onUnknownOutcome: (message: string) => void;
  onReassigned: (previous: JobCard, patched: JobCard & { assignmentTransitionId: string | null }) => void;
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
  loadStaffFn?: typeof listStaff;
  loadCandidatesFn?: typeof getRecoveryStaffCandidates;
  /** JOB-015: detail-level boundary refresh state, never a second timer. */
  riskRefresh?: Pick<
    RecoveryRiskRefreshView,
    'stale' | 'refreshing' | 'trusted' | 'nextEvaluationAt' | 'retry'
  >;
}) {
  const [panel, setPanel] = useState<DrawerPanel>('closed');
  const [reviewedJob, setReviewedJob] = useState<JobCard>(job);
  const [selectedDecision, setSelectedDecision] = useState<ManagerRecoveryDecisionId | null>(null);

  // Shared staff list (REASSIGN_AND_RESCHEDULE) and recovery candidates (REASSIGN_KEEP_TIME)
  const [staffLoad, setStaffLoad] = useState<StaffLoadState>({ kind: 'loading' });
  const [staffReloadKey, setStaffReloadKey] = useState(0);
  const [candidateSelectionUnavailable, setCandidateSelectionUnavailable] = useState(false);
  const [candidateLoad, setCandidateLoad] = useState<CandidateLoadState>({ kind: 'idle' });
  const candidateLoadRef = useRef<CandidateLoadState>({ kind: 'idle' });
  candidateLoadRef.current = candidateLoad;
  const candidateSeqRef = useRef(0);
  const keepStaffInteractedRef = useRef(false);
  const [candidateStatusAnnouncement, setCandidateStatusAnnouncement] = useState('');
  const pendingCandidateFocusRef = useRef<'retry' | 'refresh' | 'select' | null>(null);

  // Conditional drafts (preserved across decision switches within the open session)
  const [rescheduleLocal, setRescheduleLocal] = useState('');
  const [rescheduleDueDate, setRescheduleDueDate] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [rescheduleReasonRequired, setRescheduleReasonRequired] = useState(false);
  const [rescheduleResolveCr, setRescheduleResolveCr] = useState(false);

  const [reassignKeepStaffId, setReassignKeepStaffId] = useState('');

  const [transferStaffId, setTransferStaffId] = useState('');
  const [transferLocal, setTransferLocal] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transferReasonRequired, setTransferReasonRequired] = useState(false);
  const [transferResolveCr, setTransferResolveCr] = useState(false);

  const [correctTitle, setCorrectTitle] = useState('');
  const [correctDescription, setCorrectDescription] = useState('');
  const [correctEngagementKind, setCorrectEngagementKind] = useState<JobCardEngagementKind>('SALES_MEETING');
  const [correctCustomerId, setCorrectCustomerId] = useState('');
  const [correctCustomerReady, setCorrectCustomerReady] = useState(true);
  const [correctCustomerLookupRevision, setCorrectCustomerLookupRevision] = useState(0);
  const [correctPriority, setCorrectPriority] = useState<JobCardPriority>('normal');
  const [correctResolveCr, setCorrectResolveCr] = useState(false);

  const [meetingHeldLocal, setMeetingHeldLocal] = useState('');
  const [meetingHeldNote, setMeetingHeldNote] = useState('');
  const [meetingHeldMaxLocal, setMeetingHeldMaxLocal] = useState(
    () => isoInstantToLocalDateTime(new Date().toISOString()),
  );
  const [rejectNote, setRejectNote] = useState('');
  const [acknowledgeNote, setAcknowledgeNote] = useState('');

  const [cancelContinuity, setCancelContinuity] = useState<{
    draft: FollowUpCancelContinuityDraft;
    inlineError: string | null;
  } | null>(null);
  const [acknowledgement, setAcknowledgement] = useState<PastStartAcknowledgement | undefined>(undefined);
  const [ackOriginDecision, setAckOriginDecision] = useState<
    'RESCHEDULE' | 'REASSIGN_KEEP_TIME' | 'REASSIGN_AND_RESCHEDULE' | 'REOFFER' | null
  >(null);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [validationFocusTick, setValidationFocusTick] = useState(0);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const [comparisonConflict, setComparisonConflict] = useState<ComparisonConflictSnapshot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reviewText, setReviewText] = useState<{ key: string; text: ReviewText }>();
  const [editingOutcome, setEditingOutcome] = useState(false);
  const restoreReviewChoice = useRef(false);
  const [answer,setAnswer] = useState('');
  const [pending, setPending] = useState(false);
  // UI-010 D-3/D-4: an in-place reload requests an adoption that runs after the
  // parent re-render, so it sees the reloaded record.
  const [adoptTick, setAdoptTick] = useState(0);
  const [adoptConflicts, setAdoptConflicts] = useState<string[]>([]);
  const [adopted, setAdopted] = useState(false);
  const [decisionRemovedNotice, setDecisionRemovedNotice] = useState(false);
  const adoptionDecisionCheckRef = useRef(false);
  const adoptFocusPendingRef = useRef(false);
  const [canonicalRead, setCanonicalRead] = useState<CanonicalReadState>({
    kind: 'pending',
    reason: 'opening',
  });

  const canonicalSeqRef = useRef(0);
  const canonicalInFlightRef = useRef<Promise<boolean> | null>(null);
  const latestOnRefreshRef = useRef(onRefresh);
  latestOnRefreshRef.current = onRefresh;
  const openRef = useRef(open);
  openRef.current = open;
  const canonicalRetryBtnRef = useRef<HTMLButtonElement>(null);
  const canonicalRetryFocusRef = useRef<'retry' | null>(null);
  const submitBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    onBusyChange?.(pending);
  }, [pending, onBusyChange]);

  useEffect(() => () => {
    onBusyChange?.(false);
  }, [onBusyChange]);

  const intentActionIdRef = useRef<string | null>(null);

  const idPrefix = useId();
  const decisionErrorId = `${idPrefix}-decision-error`;
  const rescheduleTimeId = `${idPrefix}-reschedule-time`;
  const rescheduleDueDateId = `${idPrefix}-reschedule-due-date`;
  const rescheduleReasonId = `${idPrefix}-reschedule-reason`;
  const rescheduleCloseCrId = `${idPrefix}-reschedule-close-cr`;
  const reassignKeepStaffDomId = `${idPrefix}-reassign-keep-staff`;
  const transferStaffDomId = `${idPrefix}-transfer-staff`;
  const transferTimeId = `${idPrefix}-transfer-time`;
  const transferCloseCrId = `${idPrefix}-transfer-close-cr`;
  const correctTitleId = `${idPrefix}-correct-title`;
  const correctDescId = `${idPrefix}-correct-desc`;
  const correctEngagementId = `${idPrefix}-correct-engagement`;
  const correctCustomerIdDom = `${idPrefix}-correct-customer`;
  const correctPriorityId = `${idPrefix}-correct-priority`;
  const correctCloseCrId = `${idPrefix}-correct-close-cr`;
  const meetingHeldTimeId = `${idPrefix}-meeting-held-at`;
  const meetingHeldNoteId = `${idPrefix}-meeting-held-note`;
  const rejectNoteId = `${idPrefix}-reject-note`;
  const ackNoteId = `${idPrefix}-ack-note`;

  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const rescheduleTimeRef = useRef<HTMLElement | null>(null);
  const rescheduleDueDateRef = useRef<HTMLElement | null>(null);
  const rescheduleReasonRef = useRef<HTMLTextAreaElement>(null);
  const reassignKeepStaffRef = useRef<HTMLSelectElement>(null);
  const candidateRefreshBtnRef = useRef<HTMLButtonElement>(null);
  const candidateRetryBtnRef = useRef<HTMLButtonElement>(null);
  const transferStaffRef = useRef<HTMLSelectElement>(null);
  const transferTimeRef = useRef<HTMLElement | null>(null);
  const correctTitleRef = useRef<HTMLInputElement>(null);
  const correctEngagementRef = useRef<HTMLSelectElement>(null);
  const meetingHeldTimeRef = useRef<HTMLElement | null>(null);
  const meetingHeldNoteRef = useRef<HTMLTextAreaElement>(null);
  const rejectNoteRef = useRef<HTMLTextAreaElement>(null);
  const ackNoteRef = useRef<HTMLTextAreaElement>(null);

  function runCanonicalRefresh(reason: CanonicalReadReason): Promise<boolean> {
    const active = canonicalInFlightRef.current;
    if (active) return active;
    const seq = canonicalSeqRef.current;
    setCanonicalRead({ kind: 'pending', reason });
    // Assigned before any await settles; the assertion keeps the self-reference
    // in `finally` type-safe without changing the single-flight contract.
    let promise!: Promise<boolean>;
    promise = (async () => {
      try {
        const settled = await latestOnRefreshRef.current();
        if (canonicalSeqRef.current === seq && openRef.current) {
          setCanonicalRead(settled ? { kind: 'ready' } : { kind: 'error', reason });
        }
        return settled;
      } catch {
        if (canonicalSeqRef.current === seq && openRef.current) {
          setCanonicalRead({ kind: 'error', reason });
        }
        return false;
      } finally {
        if (canonicalInFlightRef.current === promise) {
          canonicalInFlightRef.current = null;
        }
      }
    })();
    canonicalInFlightRef.current = promise;
    return promise;
  }

  function retryCanonicalRead() {
    if (pending || canonicalRead.kind !== 'error') return;
    canonicalRetryFocusRef.current = 'retry';
    setSubmitError('');
    void runCanonicalRefresh('retry');
  }

  function reloadCanonicalTiming() {
    if (pending || blocked || canonicalRead.kind === 'pending') return;
    canonicalRetryFocusRef.current = 'retry';
    setSubmitError('');
    void runCanonicalRefresh('retry');
  }

  useEffect(() => {
    if (canonicalRead.kind === 'pending') return;
    if (canonicalRetryFocusRef.current !== 'retry') return;
    canonicalRetryFocusRef.current = null;
    if (canonicalRead.kind === 'error') {
      canonicalRetryBtnRef.current?.focus();
      return;
    }
    const submit = submitBtnRef.current;
    if (submit && !submit.disabled) {
      submit.focus();
      return;
    }
    // RESCUE-004/D1: when a fresh answer leaves no enabled submit (an
    // invalidated selection or a blocked lookup), focus the current recovery
    // decision or retry instead of a disabled submit.
    const form = submit?.closest('form')
      ?? document.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]');
    const decision = form?.querySelector<HTMLInputElement>(
      'input[name="manager-recovery-decision"]:checked',
    ) ?? form?.querySelector<HTMLInputElement>(
      'input[name="manager-recovery-decision"]:not(:disabled)',
    );
    (decision ?? canonicalRetryBtnRef.current)?.focus();
  }, [canonicalRead.kind]);

  // Initialize snapshot and drafts each time the drawer opens.
  useEffect(() => {
    canonicalSeqRef.current += 1;
    canonicalInFlightRef.current = null;
    if (!open) {
      candidateSeqRef.current += 1;
      setComparisonConflict(null);
      setPanel('closed');
      return;
    }
    setCanonicalRead({ kind: 'pending', reason: 'opening' });
    canonicalRetryFocusRef.current = null;
    const presentation = deriveJobWorkflowPresentation({
      job,
      user,
      workflowContext: job.workflowContext,
      deliveryItems: [],
      meetingDetails: job.type === 'SALES_MEETING' ? meetingDetails : null,
    });
    setAnswer('');
    const nextPlan = buildManagerRecoveryPlan({ job, presentation });
    const startLocal = job.scheduledAt ? isoInstantToLocalDateTime(job.scheduledAt) : '';

    setReviewedJob(job);
    setEditingOutcome(false);
    // A recommendation must not compete with a pending outcome or PM decision.
    setReviewText(undefined);
    const mayRecover = job.meetingHeldDecisionAvailable || canReadOutcome(job);
    setSelectedDecision(retry ? 'CANCEL' : mayRecover ? null : nextPlan.defaultSelectedId);
    setStaffLoad({ kind: 'loading' });
    candidateSeqRef.current += 1;
    keepStaffInteractedRef.current = false;
    pendingCandidateFocusRef.current = null;
    setCandidateStatusAnnouncement('');
    const idleState: CandidateLoadState = { kind: 'idle' };
    candidateLoadRef.current = idleState;
    setCandidateLoad(idleState);

    setRescheduleLocal(startLocal);
    setRescheduleDueDate(job.dueDate ?? '');
    setRescheduleReason('');
    setRescheduleReasonRequired(job.hasOpenOverdueIncident === true);
    setRescheduleResolveCr(false);

    setReassignKeepStaffId('');
    setCandidateSelectionUnavailable(false);

    setTransferStaffId('');
    setTransferLocal(startLocal);
    setTransferReason('');
    setTransferReasonRequired(false);
    setTransferResolveCr(false);

    setCorrectTitle(job.title);
    setCorrectDescription(job.description ?? '');
    setCorrectEngagementKind(job.engagementKind ?? 'SALES_MEETING');
    setCorrectCustomerId(job.customerId ?? '');
    setCorrectCustomerReady(job.type !== 'SALES_MEETING' || job.followUpContext !== null);
    setCorrectPriority(job.priority);
    setCorrectResolveCr(false);

    setMeetingHeldLocal('');
    setMeetingHeldNote('');
    setMeetingHeldMaxLocal(isoInstantToLocalDateTime(new Date().toISOString()));
    setRejectNote('');
    setAcknowledgeNote('');
    setCancelContinuity(
      isFollowUpVisit(job)
        ? { draft: { ...EMPTY_FOLLOW_UP_CANCEL_CONTINUITY, oneOff: job.oneOffFollowUp }, inlineError: null }
        : null,
    );
    setAcknowledgement(undefined);
    setAckOriginDecision(null);
    setErrors({});
    setSubmitError('');
    setRefreshRequired(false);
    setComparisonConflict(null);
    setAdoptConflicts([]);
    setAdopted(false);
    setDecisionRemovedNotice(false);
    adoptionDecisionCheckRef.current = false;
    adoptFocusPendingRef.current = false;
    intentActionIdRef.current = null;
    setPanel(retry ? 'cancel-confirm' : 'recovery');
    void runCanonicalRefresh('opening');
    return () => {
      // A read that settles after close, reopen or navigation must not decide
      // the newly opened drawer.
      canonicalSeqRef.current += 1;
      canonicalInFlightRef.current = null;
    };
    // Only re-initialize when opening transitions from false -> true.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const active = open && panel !== 'closed';
  const formOpen = open && panel === 'recovery';

  const presentation = deriveJobWorkflowPresentation({
    job: reviewedJob,
    user,
    workflowContext: reviewedJob.workflowContext,
    deliveryItems: [],
    meetingDetails: reviewedJob.type === 'SALES_MEETING' ? meetingDetails : null,
  });
  const sameRecordSnapshot =
    job.id === reviewedJob.id
    && job.version === reviewedJob.version
    && (job.changeRequest?.id ?? null) === (reviewedJob.changeRequest?.id ?? null)
    && (job.assignmentOffer?.id ?? null) === (reviewedJob.assignmentOffer?.id ?? null);
  const stale = !sameRecordSnapshot;
  const blocked = stale || refreshRequired;
  const canonicalPending = canonicalRead.kind === 'pending';
  const canonicalFailed = canonicalRead.kind === 'error';
  const canonicalBlocked = canonicalPending || canonicalFailed;
  // Only a settled read without a known conflict can speak for the current
  // proposal or appointment boundary. Until then, timing is explicitly
  // unknown and cannot back an acceptance.
  const timingTrusted = canonicalRead.kind === 'ready' && !stale && !refreshRequired;
  // A canonical refresh can move a time fact (VALID -> EXPIRED) without any
  // write or version change. Keep the open form draft, but evaluate the plan
  // against the latest server timing for the same record context.
  const riskStale = riskRefresh?.stale === true
    || riskRefresh?.trusted === false
    || canonicalFailed
    || (stale && job.recoveryRisk !== undefined);
  // A canonical refresh can move the current offer to effective EXPIRED while
  // its ID and the job version stay identical. Keep the manager's drafts, but
  // evaluate eligibility, ordering and risk against the refreshed records.
  const planJob = timingTrusted
    ? (sameRecordSnapshot
      ? {
          ...reviewedJob,
          assignmentOffer: job.assignmentOffer,
          changeRequest: job.changeRequest,
          meetingHeldDecisionAvailable: job.meetingHeldDecisionAvailable,
          recoveryTiming: job.recoveryTiming,
          recoveryRisk: job.recoveryRisk,
        }
      : reviewedJob)
    : { ...reviewedJob, recoveryTiming: undefined, recoveryRisk: undefined };
  const riskStatus: ManagerRecoveryRiskStatus = riskStale
    ? 'stale'
    : (job.recoveryRisk === undefined ? 'unavailable' : 'verified');
  const review = useOutcomeReview(reviewedJob, active);
  const resetCheck = review.view?.resetCheck === true && reviewedJob.status === 'ACCEPTED';
  const plan = buildManagerRecoveryPlan({ job: planJob, presentation, riskStatus, resetCheck });
  // RESCUE-004/D1: while freshness is unproven, the last server evaluation may
  // stay visible only as a verified snapshot, never as the current timing fact
  // that could back an acceptance.
  const currentTimingEvaluatedAt =
    timingTrusted && isCanonicalInstant(plan.timing.evaluatedAt)
      ? plan.timing.evaluatedAt
      : null;
  const lastVerifiedEvaluatedAt = currentTimingEvaluatedAt
    ?? (isCanonicalInstant(job.recoveryTiming?.evaluatedAt)
      ? job.recoveryTiming.evaluatedAt
      : (isCanonicalInstant(reviewedJob.recoveryTiming?.evaluatedAt)
        ? reviewedJob.recoveryTiming.evaluatedAt
        : null));
  const timingSnapshotIsCurrent = currentTimingEvaluatedAt !== null;

  // The transaction reserves NEW cards while their review is open. Do not
  // offer a competing mutation during the initial read or after a failed read.
  const missingReview = active && canReadOutcome(reviewedJob) && !review.view;
  const reviewPending = missingReview && review.refreshing;
  const reviewUnavailable = review.failed || (missingReview && !review.refreshing);
  const reviewOpen = reviewedJob.status === 'NEW' && Boolean(review.view?.reviewId);
  const recoveryReserved = reviewOpen || reviewPending || reviewUnavailable;
  const needsAnswer = resetCheck && (
    selectedDecision === 'RESCHEDULE' || selectedDecision === 'REASSIGN_KEEP_TIME'
    || selectedDecision === 'REASSIGN_AND_RESCHEDULE'
  );
  const waitingForConfirmation = needsAnswer && answer !== 'NO';
  const selectedDecisionEligible =
    selectedDecision === null || (!recoveryReserved && plan.options.some((option) => option.id === selectedDecision));
  // RESCUE-004/D1: the recorded choice and its drafts stay intact, but a
  // preview/label may only describe it while the canonical facts can back it.
  // A pending or failed opening read must never render the old proposal plan.
  const displayDecision =
    blocked || canonicalBlocked || !selectedDecisionEligible ? null : selectedDecision;
  const formLocked = pending || blocked || canonicalBlocked;
  // Keep the reviewed snapshot through sub-dialogs and blocked reads. Only adoption replaces it.
  const textKey = JSON.stringify([reviewedJob.id, reviewedJob.assignedTo, reviewedJob.customerId,
    reviewedJob.assignmentOffer?.id, review.view?.reviewId, review.view?.kind, review.action]);
  // Compare with the reviewed snapshot, not a newer job awaiting explicit adoption.
  // Switching panels hides fields but leaves their values in this drawer.
  const originalStart = reviewedJob.scheduledAt ? isoInstantToLocalDateTime(reviewedJob.scheduledAt) : '';
  const planEdited = rescheduleLocal !== originalStart || rescheduleDueDate !== (reviewedJob.dueDate ?? '')
    || rescheduleReason || rescheduleResolveCr || reassignKeepStaffId || transferStaffId
    || transferLocal !== originalStart || transferReason || transferResolveCr;
  const correctionEdited = correctTitle !== reviewedJob.title
    || correctDescription !== (reviewedJob.description ?? '')
    || correctEngagementKind !== (reviewedJob.engagementKind ?? 'SALES_MEETING')
    || correctCustomerId !== (reviewedJob.customerId ?? '')
    || correctPriority !== reviewedJob.priority || correctResolveCr;
  const continuity = cancelContinuity?.draft;
  const decisionEdited = answer || meetingHeldLocal || meetingHeldNote || rejectNote || acknowledgeNote
    || acknowledgement || continuity?.decision || continuity?.scheduledLocal || continuity?.endReason
    || (reviewText?.key === textKey && (reviewText.text.reason
      || reviewText.text.purpose !== (review.view?.independentTitle ?? '')));
  const dirty = planEdited || correctionEdited || decisionEdited;
  useUnsavedChanges(
    !open || panel === 'closed' ? null : pending ? 'saving' : dirty ? 'dirty' : null,
    'Müdahale kararı',
    { sameRecord: samePathname },
  );

  const hasOutcome = Boolean(review.view?.actions.length);
  const hasRecoveryChoice = hasOutcome || reviewedJob.meetingHeldDecisionAvailable;
  const outcomeActive = !!review.action && !selectedDecision;
  const editingReview = outcomeActive && editingOutcome;
  useEffect(() => {
    if (!restoreReviewChoice.current) return;
    restoreReviewChoice.current = false;
    if (formOpen && !editingReview) {
      document.getElementById(decisionErrorId+'-choices')?.querySelector<HTMLInputElement>('[data-outcome-choice]:checked')?.focus();
    }
  }, [formOpen, editingReview, decisionErrorId]);
  const decisionRows = recoveryReserved ? [] : hasRecoveryChoice
    ? [...plan.options].sort((a,b) => Number(b.id==='MEETING_HELD') - Number(a.id==='MEETING_HELD')
      || Number(a.destructive) - Number(b.destructive)
      || Number(b.id==='RESCHEDULE') - Number(a.id==='RESCHEDULE'))
    : plan.options;
  const timingRefreshRecommended =
    timingTrusted
    && (plan.proposalStatus === 'UNKNOWN' || plan.timing.appointmentStatus === 'UNKNOWN');

  useEffect(() => {
    if (!open || !timingTrusted) return;
    if (selectedDecisionEligible) {
      adoptionDecisionCheckRef.current = false;
      return;
    }
    // Fresh facts removed the selected action (for example
    // ACCEPT_PROPOSED_TIME after same-version EXPIRED). Clear only that
    // selection; never auto-select a fallback and keep every draft value.
    setSelectedDecision(null);
    setErrors((prev) => (prev.decision ? { ...prev, decision: undefined } : prev));
    if (adoptionDecisionCheckRef.current) {
      // UI-010 D-5: the in-place reload removed the selected decision (R-7
      // still applies: no replacement is chosen automatically).
      adoptionDecisionCheckRef.current = false;
      setDecisionRemovedNotice(true);
    }
  }, [open, timingTrusted, selectedDecisionEligible]);

  // UI-010 D-3: after a successful in-place reload, focus follows the existing
  // canonical retry pattern: the enabled submit, else the checked or first
  // enabled decision. It never steals focus on its own; only an adoption
  // requested it.
  useEffect(() => {
    if (!adoptFocusPendingRef.current || !formOpen || formLocked || review.refreshing) return;
    adoptFocusPendingRef.current = false;
    const submit = submitBtnRef.current;
    if (submit && !submit.disabled) {
      submit.focus();
      return;
    }
    const form = submit?.closest('form')
      ?? document.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]');
    const decision = form?.querySelector<HTMLInputElement>(
      'input[name="manager-recovery-decision"]:checked',
    ) ?? form?.querySelector<HTMLInputElement>(
      'input[name="manager-recovery-decision"]:not(:disabled)',
    );
    decision?.focus();
  }, [formOpen, formLocked, selectedDecision, selectedDecisionEligible, review.refreshing]);

  // Gate the candidate endpoint strictly to pre-start on-site jobs with a positive stored interval.
  // GENERAL_TASK, historical START_ONLY, and unscheduled jobs stay on listStaff -> PATCH without availability claims.
  const isPreStart = reviewedJob.status === 'NEW' || reviewedJob.status === 'ACCEPTED';
  const useRecoveryCandidatesLane =
    selectedDecision === 'REASSIGN_KEEP_TIME'
    && isPreStart
    && plannedIntervalShape({
      type: reviewedJob.type,
      scheduledAt: reviewedJob.scheduledAt,
      scheduledEndsAt: reviewedJob.scheduledEndsAt,
    }) === 'VALID';
  const needsRecoveryCandidates = !waitingForConfirmation && useRecoveryCandidatesLane;
  const needsLegacyKeepTimeStaff =
    selectedDecision === 'REASSIGN_KEEP_TIME' && !useRecoveryCandidatesLane;
  const needsStaffList = !waitingForConfirmation
    && (selectedDecision === 'REASSIGN_AND_RESCHEDULE' || needsLegacyKeepTimeStaff);

  useEffect(() => {
    if (!active || !needsStaffList) return;
    let live = true;
    setStaffLoad((current) => (current.kind === 'ready' ? current : { kind: 'loading' }));
    void loadStaffFn('active')
      .then((profiles) => {
        if (!live) return;
        setStaffLoad({
          kind: 'ready',
          staff: filterEligibleTransferStaff(profiles, reviewedJob.assignedTo),
        });
      })
      .catch(() => {
        if (live) setStaffLoad({ kind: 'error' });
      });
    return () => {
      live = false;
    };
  }, [active, needsStaffList, reviewedJob.assignedTo, staffReloadKey, loadStaffFn]);

  function startCandidateLoad(source: CandidateLoadSource) {
    const seq = ++candidateSeqRef.current;
    if (source !== 'initial') {
      setCandidateStatusAnnouncement('');
    }
    const loadingState: CandidateLoadState = { kind: 'loading', source };
    candidateLoadRef.current = loadingState;
    setCandidateLoad(loadingState);
    // An initial load with a saved selection follows canonical adoption.
    // Search the newly verified pages through that selection before deciding
    // that it is unavailable. A failed page leaves the draft intact for retry.
    const retainedStaffId = source === 'initial' ? reassignKeepStaffId : '';
    void (async () => {
      const items: RecoveryStaffCandidate[] = [];
      let nextOffset = 0;
      let hasMore: boolean;
      do {
        const response = await loadCandidatesFn(reviewedJob.id, {
          limit: CANDIDATE_PAGE_SIZE,
          offset: nextOffset,
        });
        if (candidateSeqRef.current !== seq) return;
        if (!isCandidateResponseFresh(response, reviewedJob)) {
          const staleState: CandidateLoadState = { kind: 'stale' };
          candidateLoadRef.current = staleState;
          setCandidateLoad(staleState);
          setRefreshRequired(true);
          setSubmitError(STALE_MESSAGE);
          return;
        }
        if (response.offset !== nextOffset) throw new Error('Unexpected candidate page offset');
        items.push(...response.items);
        nextOffset += response.items.length;
        hasMore = response.hasMore && response.items.length > 0;
      } while (hasMore && retainedStaffId !== '' && !items.some((item) => item.id === retainedStaffId));

      const readyState: CandidateLoadState = {
        kind: 'ready', items, nextOffset, hasMore, loadingMore: false, loadMoreError: null,
      };
      candidateLoadRef.current = readyState;
      setCandidateLoad(readyState);
      if (source === 'conflict') {
        setReassignKeepStaffId('');
        keepStaffInteractedRef.current = false;
      } else {
        const isAvailable = (staffId: string) => items.some(
          (item) => item.id === staffId && item.availability === 'AVAILABLE',
        );
        setCandidateSelectionUnavailable(retainedStaffId !== '' && !isAvailable(retainedStaffId));
        setReassignKeepStaffId((current) => {
          if (current === '' || isAvailable(current)) return current;
          keepStaffInteractedRef.current = false;
          return '';
        });
      }
      if (source !== 'initial') {
        setCandidateStatusAnnouncement(formatCandidateStatusAnnouncement(items, hasMore));
      }
    })()
      .catch((caught: unknown) => {
        if (candidateSeqRef.current !== seq) return;
        if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
          const staleState: CandidateLoadState = { kind: 'stale' };
          candidateLoadRef.current = staleState;
          setCandidateLoad(staleState);
          setRefreshRequired(true);
          setSubmitError(STALE_MESSAGE);
          return;
        }
        if (source === 'refresh') {
          setReassignKeepStaffId('');
          keepStaffInteractedRef.current = false;
          if (document.activeElement === candidateRefreshBtnRef.current) {
            pendingCandidateFocusRef.current = 'retry';
          }
        }
        const errorState: CandidateLoadState = { kind: 'error', source };
        candidateLoadRef.current = errorState;
        setCandidateLoad(errorState);
      });
  }

  useEffect(() => {
    if (!active || blocked) {
      candidateSeqRef.current += 1;
    }
  }, [active, blocked]);

  useEffect(() => {
    if (!active || !needsRecoveryCandidates || blocked) return;
    if (candidateLoadRef.current.kind !== 'idle') return;
    startCandidateLoad('initial');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, needsRecoveryCandidates, blocked, reviewedJob, loadCandidatesFn, candidateLoad.kind]);

  useEffect(() => {
    if (!formOpen || blocked || !useRecoveryCandidatesLane) return;
    const target = pendingCandidateFocusRef.current;
    if (!target) return;
    if (candidateLoad.kind === 'error') {
      pendingCandidateFocusRef.current = null;
      candidateRetryBtnRef.current?.focus();
      return;
    }
    if (candidateLoad.kind === 'ready') {
      pendingCandidateFocusRef.current = null;
      if (target === 'refresh') {
        candidateRefreshBtnRef.current?.focus();
      } else if (target === 'select') {
        reassignKeepStaffRef.current?.focus();
      }
    }
  }, [formOpen, blocked, useRecoveryCandidatesLane, candidateLoad.kind]);

  function refreshCandidates() {
    if (formLocked || candidateLoadRef.current.kind === 'loading') return;
    pendingCandidateFocusRef.current =
      document.activeElement === candidateRefreshBtnRef.current ? 'refresh' : null;
    setErrors((prev) => (prev.staff ? { ...prev, staff: undefined } : prev));
    setSubmitError('');
    clearIntentKey();
    startCandidateLoad('refresh');
  }

  function retryCandidates() {
    if (formLocked || candidateLoadRef.current.kind !== 'error') return;
    const errorSource = candidateLoadRef.current.source;
    pendingCandidateFocusRef.current =
      document.activeElement === candidateRetryBtnRef.current
        ? (errorSource === 'refresh' ? 'refresh' : 'select')
        : null;
    keepStaffInteractedRef.current = false;
    startCandidateLoad(errorSource);
  }

  function loadMoreCandidates() {
    const current = candidateLoadRef.current;
    if (formLocked || current.kind !== 'ready' || current.loadingMore || !current.hasMore) {
      return;
    }
    const seq = ++candidateSeqRef.current;
    const requestOffset = current.nextOffset;
    setCandidateStatusAnnouncement('');
    const loadingMoreState: CandidateLoadState = {
      ...current,
      loadingMore: true,
      loadMoreError: null,
    };
    candidateLoadRef.current = loadingMoreState;
    setCandidateLoad(loadingMoreState);
    void loadCandidatesFn(reviewedJob.id, { limit: CANDIDATE_PAGE_SIZE, offset: requestOffset })
      .then((response) => {
        if (candidateSeqRef.current !== seq) return;
        if (!isCandidateResponseFresh(response, reviewedJob)) {
          const staleState: CandidateLoadState = { kind: 'stale' };
          candidateLoadRef.current = staleState;
          setCandidateLoad(staleState);
          setRefreshRequired(true);
          setSubmitError(STALE_MESSAGE);
          return;
        }
        const effectiveHasMore = response.hasMore && response.items.length > 0;
        setCandidateLoad((prev) => {
          if (prev.kind !== 'ready') return prev;
          const seen = new Set(prev.items.map((item) => item.id));
          const merged = [
            ...prev.items,
            ...response.items.filter((item) => !seen.has(item.id)),
          ];
          const readyState: CandidateLoadState = {
            kind: 'ready',
            items: merged,
            nextOffset: response.offset + response.items.length,
            hasMore: effectiveHasMore,
            loadingMore: false,
            loadMoreError: null,
          };
          candidateLoadRef.current = readyState;
          return readyState;
        });
      })
      .catch((caught: unknown) => {
        if (candidateSeqRef.current !== seq) return;
        if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
          const staleState: CandidateLoadState = { kind: 'stale' };
          candidateLoadRef.current = staleState;
          setCandidateLoad(staleState);
          setRefreshRequired(true);
          setSubmitError(STALE_MESSAGE);
          return;
        }
        setCandidateLoad((prev) => {
          if (prev.kind !== 'ready') return prev;
          const errState: CandidateLoadState = {
            ...prev,
            loadingMore: false,
            loadMoreError: 'Diğer personel adayları yüklenemedi.',
          };
          candidateLoadRef.current = errState;
          return errState;
        });
      });
  }

  useEffect(() => {
    if (!formOpen || (!submitError && !stale && validationFocusTick === 0)) return;
    if (stale) {
      errorSummaryRef.current?.focus();
      return;
    }
    focusFirstInvalid(errors);
    // Focus runs after validation/submit failures settle in the DOM, never on field typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, stale, submitError, validationFocusTick]);

  const intervalType =
    reviewedJob.type === 'SALES_MEETING' || reviewedJob.type === 'PRODUCT_DELIVERY'
      ? reviewedJob.type
      : null;
  const durationMinutes = plannedIntervalDurationMinutes(reviewedJob);
  const currentStartLocal = reviewedJob.scheduledAt
    ? isoInstantToLocalDateTime(reviewedJob.scheduledAt)
    : '';

  const eligibleStaff = staffLoad.kind === 'ready' ? staffLoad.staff : [];
  const selectedTransferStaff =
    selectedDecision === 'REASSIGN_AND_RESCHEDULE' && staffLoad.kind === 'ready'
      ? eligibleStaff.find((profile) => profile.user.id === transferStaffId) ?? null
      : null;
  const validTransferLocal = (() => {
    const trimmed = transferLocal.trim();
    if (!trimmed || parseWheelValue('datetime', trimmed) === null) return null;
    try {
      return { local: trimmed, iso: localDateTimeToIso(trimmed) };
    } catch {
      return null;
    }
  })();

  const rescheduleSlotSearch = useAvailableSlotSearch({
    type: intervalType ?? 'SALES_MEETING',
    customerId: reviewedJob.customerId,
    assignedTo: reviewedJob.assignedTo,
    scheduledStartLocal: rescheduleLocal,
    jobCardId: reviewedJob.id,
    jobVersion: reviewedJob.version,
    enabled:
      formOpen
      && !waitingForConfirmation
      && selectedDecision === 'RESCHEDULE'
      && intervalType !== null
      && rescheduleLocal !== ''
      && !blocked,
  });

  const transferSlotSearchEnabled =
    formOpen
    && !waitingForConfirmation
    && !blocked
    && selectedDecision === 'REASSIGN_AND_RESCHEDULE'
    && intervalType !== null
    && Boolean(reviewedJob.customerId)
    && selectedTransferStaff !== null
    && validTransferLocal !== null;

  const transferComparisonExpectedVersion =
    reviewedJob.assignedTo
    && selectedTransferStaff !== null
    && selectedTransferStaff.user.id !== reviewedJob.assignedTo
      ? reviewedJob.version
      : null;

  const transferSlotSearch = useAvailableSlotSearch({
    type: intervalType ?? 'SALES_MEETING',
    customerId: reviewedJob.customerId,
    assignedTo: selectedTransferStaff?.user.id ?? null,
    scheduledStartLocal: validTransferLocal?.local ?? '',
    jobCardId: reviewedJob.id,
    jobVersion: reviewedJob.version,
    expectedJobVersion: transferComparisonExpectedVersion,
    enabled: transferSlotSearchEnabled,
  });

  const matchesExistingTransferSlot =
    transferSlotSearchEnabled
    && !transferSlotSearch.searching
    && !transferSlotSearch.versionConflict
    && selectedTransferStaff !== null
    && validTransferLocal !== null
    && transferSlotSearch.resolvedScope !== null
    && transferSlotSearch.anchor !== null
    && transferSlotSearch.resolvedScope.assignedTo === selectedTransferStaff.user.id
    && transferSlotSearch.resolvedScope.jobCardId === reviewedJob.id
    && transferSlotSearch.resolvedScope.jobVersion === reviewedJob.version
    && isSameSlotSearchRequest(transferSlotSearch.resolvedScope, transferSlotSearch.anchor)
    && transferSlotSearch.slots.some((slot) => {
      try {
        return isoInstantToLocalDateTime(slot.startsAt) === validTransferLocal.local;
      } catch {
        return false;
      }
    });

  const comparisonAnchor = (() => {
    if (!transferSlotSearchEnabled || validTransferLocal === null) return null;
    if (matchesExistingTransferSlot && transferSlotSearch.anchor) {
      return {
        local: transferSlotSearch.anchor.scheduledStartLocal,
        iso: transferSlotSearch.anchor.scheduledAt,
      };
    }
    return validTransferLocal;
  })();

  const canCompareTransferSlots =
    transferSlotSearchEnabled
    && comparisonAnchor !== null
    && Boolean(reviewedJob.assignedTo)
    && selectedTransferStaff !== null
    && selectedTransferStaff.user.id !== reviewedJob.assignedTo;

  const currentStaffSlotSearch = useAvailableSlotSearch({
    type: intervalType ?? 'SALES_MEETING',
    customerId: reviewedJob.customerId,
    assignedTo: reviewedJob.assignedTo || null,
    scheduledStartLocal: comparisonAnchor?.local ?? '',
    jobCardId: reviewedJob.id,
    jobVersion: reviewedJob.version,
    expectedJobVersion: canCompareTransferSlots ? reviewedJob.version : null,
    enabled: canCompareTransferSlots,
    preserveSlotsWhenAnchorMatches: false,
  });

  useEffect(() => {
    if (!formOpen || blocked || selectedDecision !== 'REASSIGN_AND_RESCHEDULE') return;
    if (!transferSlotSearch.versionConflict && !currentStaffSlotSearch.versionConflict) return;
    if (
      comparisonAnchor
      && selectedTransferStaff
      && intervalType
      && reviewedJob.customerId
      && reviewedJob.assignedTo
    ) {
      setComparisonConflict({
        jobCardId: reviewedJob.id,
        jobVersion: reviewedJob.version,
        anchorLocal: comparisonAnchor.local,
        anchorIso: comparisonAnchor.iso,
        currentStaffId: reviewedJob.assignedTo,
        currentStaffName: reviewedJob.assignee.name,
        selectedStaffId: selectedTransferStaff.user.id,
        selectedStaffName: selectedTransferStaff.user.name,
      });
    }
    setRefreshRequired(true);
    setSubmitError(STALE_MESSAGE);
  }, [
    formOpen,
    blocked,
    selectedDecision,
    transferSlotSearch.versionConflict,
    currentStaffSlotSearch.versionConflict,
    comparisonAnchor,
    selectedTransferStaff,
    intervalType,
    reviewedJob.id,
    reviewedJob.version,
    reviewedJob.customerId,
    reviewedJob.assignedTo,
    reviewedJob.assignee.name,
  ]);

  const candidateItems = candidateLoad.kind === 'ready' ? candidateLoad.items : [];
  const availableCandidates = candidateItems.filter((c) => c.availability === 'AVAILABLE');
  const conflictCandidates = candidateItems.filter((c) => c.availability === 'CALENDAR_CONFLICT');
  const isFollowUp = reviewedJob.followUpContext !== null;

  // JOB-015: risk may refine which option is tagged as recommended. It never
  // changes the recorded selection or any command admission. A same-time
  // candidate is used only from the currently loaded, server-verified page and
  // only while the planned appointment is still ahead.
  const riskRecommendation = recommendRecoveryDecision({
    options: plan.options,
    recommendedId: plan.recommendedId,
    risk: planJob.recoveryRisk,
    riskStatus,
    appointmentStatus: plan.timing.appointmentStatus,
    suggestedSolution: planJob.assignmentOffer?.suggestedSolution ?? null,
    changeRequestReason: planJob.changeRequest?.reasonCode ?? null,
    hasOpenChangeRequest: plan.hasOpenChangeRequest,
    verifiedSameTimeCandidateAvailable: availableCandidates.length > 0,
  });
  const effectiveRecommendedId = riskRecommendation.recommendedId;
  const riskForPanel = riskStale
    ? (job.recoveryRisk ?? reviewedJob.recoveryRisk)
    : planJob.recoveryRisk;

  const riskPanelStale = (
    riskRefresh?.stale === true
    || canonicalFailed
    || (stale && job.recoveryRisk !== undefined)
  ) && riskForPanel !== undefined;
  const riskPanelWithheld = riskStale && !riskPanelStale && riskForPanel !== undefined;
  const riskPanelRefreshing = riskRefresh?.refreshing === true
    || canonicalPending
    || riskPanelWithheld;

  const correctEligibility = evaluateCorrectClosureEligibility(reviewedJob, {
    title: correctTitle,
    description: correctDescription,
    priority: correctPriority,
    engagementKind: correctEngagementKind,
    customerId: correctCustomerId,
  });
  const hasCorrectionChanges = correctEligibility.hasAnyEdit;
  const canOptInCorrectClosure = correctEligibility.canOptInClosure;
  const customerChanged =
    reviewedJob.type === 'SALES_MEETING'
    && !isFollowUp
    && correctCustomerId !== (reviewedJob.customerId ?? '');

  // Clear stale opt-in when qualifying fields or request eligibility disappear,
  // or return to the main recovery form if the record turns stale while in dialog.
  useEffect(() => {
    if (!canOptInCorrectClosure) {
      setCorrectResolveCr(false);
      setPanel((current) => (current === 'correct-resolve' ? 'recovery' : current));
    }
  }, [canOptInCorrectClosure]);

  useEffect(() => {
    if (stale && panel === 'correct-resolve') {
      setPanel('recovery');
    }
  }, [stale, panel]);

  const rescheduleDeadlineChanged =
    rescheduleLocal.trim() !== currentStartLocal
    || (reviewedJob.type === 'GENERAL_TASK' && rescheduleDueDate !== (reviewedJob.dueDate ?? ''));
  const rescheduleReasonVisible =
    (reviewedJob.hasOpenOverdueIncident === true || rescheduleReasonRequired)
    && rescheduleDeadlineChanged;

  const offer = reviewedJob.assignmentOffer ?? null;
  const changeRequest = plan.hasOpenChangeRequest ? reviewedJob.changeRequest : null;
  const urgentReasonLabel = assignmentOfferUrgentReasonLabel(offer?.urgentReason);
  const appointmentFact = describeAppointmentTimeFact(
    plan.timing,
    reviewedJob.type === 'GENERAL_TASK' ? 'planned' : 'appointment',
  );
  const proposalFact = describeProposalTimingFact(plan.proposalStatus, 'drawer');
  const appointmentDurations = describeAppointmentDurationFacts(plan.timing);
  const offerDeadlineFact = describeOfferDeadlineDurationFact(plan.timing);

  const selectedTransferStaffName =
    selectedDecision === 'REASSIGN_KEEP_TIME'
      ? useRecoveryCandidatesLane
        ? availableCandidates.find((c) => c.id === reassignKeepStaffId)?.name ?? null
        : eligibleStaff.find((s) => s.user.id === reassignKeepStaffId)?.user.name ?? null
      : selectedDecision === 'REASSIGN_AND_RESCHEDULE'
        ? eligibleStaff.find((s) => s.user.id === transferStaffId)?.user.name ?? null
        : null;

  const activeTimeLabel = (() => {
    const localVal =
      selectedDecision === 'RESCHEDULE'
        ? rescheduleLocal
        : selectedDecision === 'REASSIGN_AND_RESCHEDULE'
          ? transferLocal
          : selectedDecision === 'MEETING_HELD'
            ? meetingHeldLocal
            : '';
    if (!localVal) return null;
    try {
      return formatWheelDisplay('datetime', localVal);
    } catch {
      return localVal;
    }
  })();

  const proposedTimeLabel =
    offer?.proposedScheduledAt
      ? formatProposedInterval(offer.proposedScheduledAt, offer.proposedScheduledEndsAt)
      : null;

  const confirmedReset = needsAnswer && answer === 'NO' ? { meetingNotHeld: true as const } : {};
  // A protected reset must close the same request in the same PATCH. Other
  // scheduling decisions keep their existing, independent opt-in drafts.
  const mustResolveRequest = needsAnswer && changeRequest != null;
  const resolveOnReschedule = mustResolveRequest || rescheduleResolveCr;
  const resolveOnTransfer = mustResolveRequest || transferResolveCr;

  const preview = buildManagerRecoveryPreview({
    job: reviewedJob,
    selectedDecisionId: displayDecision,
    hasRecoveryOffer: plan.hasRecoveryOffer,
    hasOpenChangeRequest: plan.hasOpenChangeRequest,
    selectedStaffName: selectedTransferStaffName,
    proposedTimeLabel,
    scheduledTimeLabel: activeTimeLabel,
    resolveChangeRequest:
      selectedDecision === 'RESCHEDULE'
        ? resolveOnReschedule
        : selectedDecision === 'REASSIGN_AND_RESCHEDULE'
          ? resolveOnTransfer
          : selectedDecision === 'CORRECT'
            ? canOptInCorrectClosure && correctResolveCr
            : false,
    hasCorrectionChanges,
    correctClosureEligibility: correctEligibility,
    followUpCancelDecision: cancelContinuity?.draft.decision ?? null,
  });

  function clearIntentKey() {
    intentActionIdRef.current = null;
  }

  function currentIntentKey(): string {
    if (!intentActionIdRef.current) {
      intentActionIdRef.current = crypto.randomUUID();
    }
    return intentActionIdRef.current;
  }

  function selectDecision(nextId: ManagerRecoveryDecisionId) {
    if (formLocked) return;
    review.choose();
    setEditingOutcome(false);
    setReviewText(undefined);
    setSelectedDecision(nextId);
    setDecisionRemovedNotice(false);
    setErrors({});
    setSubmitError('');
    clearIntentKey();
  }

  function selectReview() {
    setSelectedDecision(null);
    setEditingOutcome(false);
    setDecisionRemovedNotice(false);
    setErrors({});
    setSubmitError('');
    clearIntentKey();
  }

  function dismissDrawer() {
    if (pending || refreshing) return;
    setPanel('closed');
    onClose();
  }

  /**
   * UI-010 D-3/D-7: `En güncel bilgileri yükle` reloads in place. On success
   * the drawer stays open and requests an adoption that runs in an effect after
   * the parent re-render, so it adopts the reloaded record rather than the one
   * this click started from. A reload that settles after close, reopen or
   * navigation is ignored (`canonicalSeqRef` / `openRef`).
   */
  async function refreshFromConflict() {
    const seq = canonicalSeqRef.current;
    setRefreshing(true);
    try {
      if (await onRefresh()) {
        if (!openRef.current || canonicalSeqRef.current !== seq) return;
        setAdoptTick((value) => value + 1);
      }
    } finally {
      setRefreshing(false);
    }
  }

  /**
   * UI-010 D-4: three-way adoption. A draft still equal to the value derived
   * from the opening snapshot follows the reloaded record; a changed draft is
   * kept, and a field the canonical record also changed is listed as a
   * same-field conflict. Server-derived requirements follow the record and are
   * never relaxed; user-only drafts are untouched.
   */
  function adoptCanonicalRecord(nextJob: JobCard) {
    const previous = reviewedJob;
    const conflicts: string[] = [];
    function adoptValue<T extends string>(label: string, draft: T, before: T, after: T): T {
      if (draft === before) return after;
      if (before !== after) conflicts.push(label);
      return draft;
    }
    const beforeStart = previous.scheduledAt ? isoInstantToLocalDateTime(previous.scheduledAt) : '';
    const afterStart = nextJob.scheduledAt ? isoInstantToLocalDateTime(nextJob.scheduledAt) : '';

    setRescheduleLocal(adoptValue('Yeni planlanan zaman', rescheduleLocal, beforeStart, afterStart));
    setTransferLocal(adoptValue('Yeni planlanan zaman', transferLocal, beforeStart, afterStart));
    setRescheduleDueDate(adoptValue(
      'Son tarih (isteğe bağlı)',
      rescheduleDueDate,
      previous.dueDate ?? '',
      nextJob.dueDate ?? '',
    ));
    setCorrectTitle(adoptValue('Başlık', correctTitle, previous.title, nextJob.title));
    setCorrectDescription(adoptValue(
      'Açıklama',
      correctDescription,
      previous.description ?? '',
      nextJob.description ?? '',
    ));
    setCorrectEngagementKind(adoptValue(
      'Görüşme / ziyaret türü',
      correctEngagementKind,
      previous.engagementKind ?? 'SALES_MEETING',
      nextJob.engagementKind ?? 'SALES_MEETING',
    ));
    const nextCustomerId = adoptValue(
      'Müşteri',
      correctCustomerId,
      previous.customerId ?? '',
      nextJob.customerId ?? '',
    );
    if (nextCustomerId !== correctCustomerId) {
      setCorrectCustomerId(nextCustomerId);
      if (nextJob.type === 'SALES_MEETING' && nextJob.followUpContext === null) {
        setCorrectCustomerReady(false);
        setCorrectCustomerLookupRevision((value) => value + 1);
      }
    }
    setCorrectPriority(adoptValue('Öncelik', correctPriority, previous.priority, nextJob.priority));

    // Server-derived requirements follow the canonical record and never relax.
    setRescheduleReasonRequired(
      nextJob.hasOpenOverdueIncident === true || rescheduleReasonRequired,
    );
    // A past-start acknowledgement is a renewed review, never carried over.
    setAcknowledgement(undefined);
    setAckOriginDecision(null);
    setErrors({});
    setSubmitError('');
    setRefreshRequired(false);
    setComparisonConflict(null);
    clearIntentKey();
    setCandidateSelectionUnavailable(false);
    // Availability belongs to the reviewed version and interval. A reload
    // revalidates the selection through the initial candidate fetch.
    candidateSeqRef.current += 1;
    pendingCandidateFocusRef.current = null;
    setCandidateStatusAnnouncement('');
    const idleState: CandidateLoadState = { kind: 'idle' };
    candidateLoadRef.current = idleState;
    setCandidateLoad(idleState);
    setCanonicalRead({ kind: 'ready' });
    setAdoptConflicts(conflicts);
    setAdopted(true);
    setDecisionRemovedNotice(false);
    adoptionDecisionCheckRef.current = selectedDecision !== null;
    adoptFocusPendingRef.current = true;
    // The adopted record becomes the new opening snapshot.
    setEditingOutcome(false);
    review.choose();
    review.refresh();
    setAnswer('');
    setReviewedJob(nextJob);
  }

  // Runs after the parent re-render that follows a settled in-place reload.
  useEffect(() => {
    if (adoptTick === 0 || !openRef.current) return;
    adoptCanonicalRecord(job);
    // Adoption uses the record of the render that carries the reloaded prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adoptTick]);

  function focusFirstInvalid(nextErrors: FieldErrors) {
    if (nextErrors.staff) {
      const staffSelect =
        selectedDecision === 'REASSIGN_KEEP_TIME'
          ? reassignKeepStaffRef.current
          : transferStaffRef.current;
      if (staffSelect) {
        staffSelect.focus();
        return;
      }
    }
    if (nextErrors.scheduledAt) {
      (rescheduleTimeRef.current ?? transferTimeRef.current)?.focus();
      return;
    }
    if (nextErrors.dueDate) {
      rescheduleDueDateRef.current?.focus();
      return;
    }
    if (nextErrors.deadlineExtensionReason) {
      rescheduleReasonRef.current?.focus();
      return;
    }
    if (nextErrors.title) {
      correctTitleRef.current?.focus();
      return;
    }
    if (nextErrors.engagementKind) {
      correctEngagementRef.current?.focus();
      return;
    }
    if (nextErrors.customerId) {
      document.getElementById(correctCustomerIdDom)?.focus();
      return;
    }
    if (nextErrors.meetingHeldAt) {
      meetingHeldTimeRef.current?.focus();
      return;
    }
    if (nextErrors.meetingHeldNote) {
      meetingHeldNoteRef.current?.focus();
      return;
    }
    if (nextErrors.rejectNote) {
      rejectNoteRef.current?.focus();
      return;
    }
    if (nextErrors.acknowledgeNote) {
      ackNoteRef.current?.focus();
      return;
    }
    errorSummaryRef.current?.focus();
  }

  function handleMutationError(
    caught: unknown,
    fallbackMessage: string,
    opts?: {
      onConflict?: () => void;
      onPastStart?: () => void;
      onDeadlineReason?: (msg: string) => void;
      mapMessage?: (err: unknown) => string;
      keepDialogOnError?: (err: unknown) => boolean;
    },
  ) {
    if (isAmbiguousMutationError(caught)) {
      // Never auto-retry ambiguous mutations; lock conflicting controls until canonical review.
      setPanel('closed');
      onClose();
      onUnknownOutcome(`${fallbackMessage} İşlemin sonucu doğrulanamadı.`);
      return;
    }
    clearIntentKey();
    if (caught instanceof ApiError && caught.code === 'PAST_START_ACKNOWLEDGEMENT_REQUIRED' && opts?.onPastStart) {
      opts.onPastStart();
      return;
    }
    if (caught instanceof ApiError && caught.code === 'DEADLINE_EXTENSION_REASON_REQUIRED' && opts?.onDeadlineReason) {
      opts.onDeadlineReason(apiFieldError(caught, 'deadlineExtensionReason', REASON_REQUIRED_MESSAGE));
      return;
    }
    if (
      caught instanceof ApiError
      && (caught.code === 'VERSION_CONFLICT'
        || caught.code === 'CHANGE_REQUEST_NOT_OPEN'
        || caught.code === 'ASSIGNMENT_PROPOSAL_NOT_AVAILABLE'
        || caught.code === 'ASSIGNMENT_PROPOSAL_EXPIRED')
    ) {
      const reason = meetingResetConflictReason(caught);
      if (reason !== 'MEETING_EVIDENCE_EXISTS') setRefreshRequired(true);
      if (reason) {
        setSubmitError(caught.message);
      } else if (caught.details?.reason === 'OUTCOME_REVIEW_OPEN') {
        setSubmitError('Sonuç incelemesi açık. Güncel yanıtı yükleyip önce incelemeyi sonlandırın.');
      } else if (caught.code === 'CHANGE_REQUEST_NOT_OPEN') {
        setSubmitError('Bu öneri zaten sonuçlandırılmış. En güncel bilgileri yükleyin.');
      } else if (caught.code === 'ASSIGNMENT_PROPOSAL_EXPIRED' || caught.code === 'ASSIGNMENT_PROPOSAL_NOT_AVAILABLE') {
        setSubmitError(proposalAcceptErrorMessage(caught));
      } else {
        setSubmitError(versionConflictMessage(caught, STALE_MESSAGE));
      }
      setPanel('recovery');
      opts?.onConflict?.();
      return;
    }
    const message = opts?.mapMessage
      ? opts.mapMessage(caught)
      : assignmentWindowErrorMessage(caught, fallbackMessage);
    setSubmitError(message);
    if (panel === 'reason' || (panel === 'correct-resolve' && !opts?.keepDialogOnError?.(caught))) {
      setPanel('recovery');
    }
  }

  async function runAcceptProposedTime() {
    if (!offer || offer.proposedScheduledAt === null) return;
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      await acceptAssignmentProposal(reviewedJob.id, {
        clientActionId: currentIntentKey(),
        expectedVersion: reviewedJob.version,
        offerId: offer.id,
      });
      setPanel('closed');
      onClose();
      await onCommitted(`Önerilen zaman onaylandı; iş ${offer.assignee.name} için kabul edildi.`);
      onChanged();
    } catch (caught) {
      handleMutationError(caught, 'Önerilen zaman onaylanamadı.', {
        mapMessage: proposalAcceptErrorMessage,
      });
    } finally {
      setPending(false);
    }
  }

  async function runReschedule(nextAck?: PastStartAcknowledgement) {
    const input: PatchJobCardInput = {
      expectedVersion: reviewedJob.version,
      ...pastStartAcknowledgementPayload(nextAck),
    };
    const startChanged = rescheduleLocal.trim() !== currentStartLocal;
    const dueChanged =
      reviewedJob.type === 'GENERAL_TASK' && rescheduleDueDate !== (reviewedJob.dueDate ?? '');
    if (startChanged || reviewedJob.type !== 'GENERAL_TASK') {
      input.scheduledAt = rescheduleLocal.trim() ? localDateTimeToIso(rescheduleLocal) : null;
    }
    if (dueChanged) {
      input.dueDate = rescheduleDueDate.trim() ? rescheduleDueDate : null;
    }
    if (rescheduleReasonVisible && rescheduleReason.trim()) {
      input.deadlineExtensionReason = rescheduleReason.trim();
    }
    if (resolveOnReschedule && changeRequest) {
      input.changeRequestResolution = {
        changeRequestId: changeRequest.id,
        resolution: 'RESCHEDULED',
      };
    }

    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      const patched = await patchJobCard(reviewedJob.id, { ...input, ...confirmedReset });
      setPanel('closed');
      onClose();
      await onCommitted(
        buildPatchCommitReceipt(patched, {
          kind: 'RESCHEDULE',
          resolvedChangeRequest: input.changeRequestResolution?.resolution ?? null,
        }),
      );
      onChanged();
    } catch (caught) {
      handleMutationError(caught, 'Planlanan zaman kaydedilemedi.', {
        onPastStart:
          nextAck === undefined
            ? () => {
                setAckOriginDecision('RESCHEDULE');
                setPanel('acknowledgement');
              }
            : undefined,
        onDeadlineReason: (msg) => {
          setRescheduleReasonRequired(true);
          setErrors((prev) => ({ ...prev, deadlineExtensionReason: msg }));
          setSubmitError(msg);
          requestAnimationFrame(() => rescheduleReasonRef.current?.focus());
        },
      });
    } finally {
      setPending(false);
    }
  }

  async function runReassignKeepTime(nextAck?: PastStartAcknowledgement) {
    const input: PatchJobCardInput = {
      expectedVersion: reviewedJob.version,
      assignedTo: reassignKeepStaffId,
      ...pastStartAcknowledgementPayload(nextAck),
    };
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      const patched = await patchJobCard(reviewedJob.id, { ...input, ...confirmedReset });
      setPanel('closed');
      onClose();
      await onCommitted(
        buildPatchCommitReceipt(patched, { kind: 'REASSIGN_KEEP_TIME' }),
      );
      onChanged();
      onReassigned(reviewedJob, patched);
    } catch (caught) {
      if (
        useRecoveryCandidatesLane
        && caught instanceof ApiError
        && caught.code === 'CALENDAR_CONFLICT'
      ) {
        clearIntentKey();
        setReassignKeepStaffId('');
        keepStaffInteractedRef.current = false;
        pendingCandidateFocusRef.current = null;
        setErrors((prev) => (prev.staff ? { ...prev, staff: undefined } : prev));
        setSubmitError(assignmentWindowErrorMessage(caught, 'Sorumlu personel güncellenemedi.'));
        setPanel('recovery');
        startCandidateLoad('conflict');
        return;
      }
      handleMutationError(caught, 'Sorumlu personel güncellenemedi.', {
        onPastStart:
          nextAck === undefined
            ? () => {
                setAckOriginDecision('REASSIGN_KEEP_TIME');
                setPanel('acknowledgement');
              }
            : undefined,
      });
    } finally {
      setPending(false);
    }
  }

  async function runTransfer(nextReason = transferReason, nextAck?: PastStartAcknowledgement) {
    const input: PatchJobCardInput = {
      expectedVersion: reviewedJob.version,
      assignedTo: transferStaffId,
      scheduledAt: localDateTimeToIso(transferLocal),
      ...pastStartAcknowledgementPayload(nextAck),
    };
    if (nextReason.trim()) input.deadlineExtensionReason = nextReason.trim();
    if (resolveOnTransfer && changeRequest) {
      input.changeRequestResolution = {
        changeRequestId: changeRequest.id,
        resolution: 'RESCHEDULED',
      };
    }
    setTransferReason(nextReason);
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      const patched = await patchJobCard(reviewedJob.id, { ...input, ...confirmedReset });
      setPanel('closed');
      onClose();
      await onCommitted(
        buildPatchCommitReceipt(patched, {
          kind: 'REASSIGN_AND_RESCHEDULE',
          resolvedChangeRequest: input.changeRequestResolution?.resolution ?? null,
        }),
      );
      onChanged();
      onReassigned(reviewedJob, patched);
    } catch (caught) {
      handleMutationError(caught, 'Personel ve plan değişikliği kaydedilemedi.', {
        onPastStart:
          nextAck === undefined
            ? () => {
                setAckOriginDecision('REASSIGN_AND_RESCHEDULE');
                setPanel('acknowledgement');
              }
            : undefined,
        onDeadlineReason: (msg) => {
          setTransferReasonRequired(true);
          setSubmitError(msg);
          setPanel('reason');
        },
      });
    } finally {
      setPending(false);
    }
  }

  async function runReoffer(nextAck?: PastStartAcknowledgement) {
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      await reofferAssignment(reviewedJob.id, {
        clientActionId: currentIntentKey(),
        expectedVersion: reviewedJob.version,
        ...pastStartAcknowledgementPayload(nextAck),
      });
      setPanel('closed');
      onClose();
      await onCommitted('Yeni atama teklifi açıldı; personelin yanıtı bekleniyor.');
      onChanged();
    } catch (caught) {
      handleMutationError(caught, 'Yeniden atama teklifi açılamadı.', {
        onPastStart:
          nextAck === undefined
            ? () => {
                setAckOriginDecision('REOFFER');
                setPanel('acknowledgement');
              }
            : undefined,
      });
    } finally {
      setPending(false);
    }
  }

  function validateCorrectDraft(): FieldErrors {
    const next: FieldErrors = {};
    const normalizedTitle = correctTitle.trim();
    if (!normalizedTitle || Array.from(normalizedTitle).length > 255) {
      next.title = 'Başlık 1 ile 255 karakter arasında olmalıdır.';
    }
    if (reviewedJob.type === 'SALES_MEETING') {
      if (!correctEngagementKind) {
        next.engagementKind = 'Görüşme veya ziyaret türünü seçin.';
      }
      if (!correctCustomerId && !isFollowUp) {
        next.customerId = 'Aktif bir müşteri seçin.';
      }
    }
    if (Object.keys(next).length === 0 && !hasCorrectionChanges) {
      next.general = 'Kaydetmek için en az bir iş bilgisini değiştirin.';
    }
    return next;
  }

  async function runCorrect(resolutionNote?: string) {
    const isConfirmedClosure = resolutionNote !== undefined;
    if (pending || disabled) return;
    if (blocked) {
      if (isConfirmedClosure) {
        setPanel('recovery');
      }
      return;
    }
    if (selectedDecision !== 'CORRECT') {
      if (isConfirmedClosure) {
        setSubmitError('Seçili karar değiştiği için düzeltme kapatma işlemi uygulanmadı.');
      }
      return;
    }

    const draftErrors = validateCorrectDraft();
    const customerNotReady =
      customerChanged && !isFollowUp && !correctCustomerReady;
    if (Object.keys(draftErrors).length > 0 || customerNotReady) {
      setErrors(draftErrors);
      setSubmitError(
        customerNotReady
          ? 'Müşteri bilgisi hazır olmadan değişiklik kaydedilemez.'
          : (draftErrors.general ?? 'Devam etmeden önce işaretli alanları düzeltin.'),
      );
      if (!isConfirmedClosure) {
        setValidationFocusTick((t) => t + 1);
      }
      return;
    }

    let trimmedNote = '';
    if (isConfirmedClosure) {
      if (
        !canOptInCorrectClosure
        || !correctResolveCr
        || changeRequest === null
        || changeRequest.reasonCode !== 'OTHER'
      ) {
        setSubmitError('Nitelikli düzenleme veya talep kapatma onayı geçerli olmadığı için talep kapatılmadı.');
        return;
      }
      trimmedNote = resolutionNote.trim();
      if (trimmedNote.length === 0) {
        setSubmitError('Talebi “Düzeltildi” olarak kapatmak için açıklama notu zorunludur.');
        return;
      }
      if (Array.from(trimmedNote).length > NOTE_MAX_LENGTH) {
        setSubmitError(`Düzeltme açıklaması en fazla ${NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakter olmalıdır.`);
        return;
      }
    }

    const normalizedTitle = correctTitle.trim();
    const input: PatchJobCardInput = {
      expectedVersion: reviewedJob.version,
      title: normalizedTitle,
      description: correctDescription.trim() || null,
      priority: correctPriority,
      ...(reviewedJob.type === 'SALES_MEETING'
        ? {
            engagementKind: correctEngagementKind,
            ...(customerChanged && !isFollowUp ? { customerId: correctCustomerId } : {}),
          }
        : {}),
      ...(isConfirmedClosure
        ? {
            changeRequestResolution: {
              changeRequestId: changeRequest!.id,
              resolution: 'CORRECTED',
              note: trimmedNote,
            },
          }
        : {}),
    };
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      const patched = await patchJobCard(reviewedJob.id, { ...input, ...confirmedReset });
      setPanel('closed');
      onClose();
      await onCommitted(
        buildPatchCommitReceipt(patched, {
          kind: 'CORRECT',
          resolvedChangeRequest: input.changeRequestResolution?.resolution ?? null,
        }),
      );
      onChanged();
    } catch (caught) {
      handleMutationError(caught, 'İş bilgileri güncellenemedi.', {
        keepDialogOnError: () => isConfirmedClosure,
      });
    } finally {
      setPending(false);
    }
  }

  async function runResolveRequest(
    resolution: 'REJECTED' | 'ACKNOWLEDGED_ONLY' | 'MEETING_HELD',
    extra: { note: string | null; reportedMeetingAt?: string },
  ) {
    if (!changeRequest) return;
    onActionStart();
    setPending(true);
    setSubmitError('');
    try {
      await resolveChangeRequest(reviewedJob.id, changeRequest.id, {
        clientActionId: currentIntentKey(),
        resolution,
        ...extra,
      });
      setPanel('closed');
      onClose();
      const receipt =
        resolution === 'REJECTED'
          ? 'Öneri reddedildi. İş bilgileri değişmedi.'
          : resolution === 'MEETING_HELD'
            ? 'Talep kapatıldı: görüşme gerçekleşti. Sonuç kaydı personelden bekleniyor.'
            : 'Öneri kayda alındı ve kapatıldı. İş bilgileri, planlanan zaman ve gecikme kaydı değişmedi.';
      await onCommitted(receipt, 'info');
      onChanged();
    } catch (caught) {
      if (resolution === 'MEETING_HELD' && caught instanceof ApiError && caught.code === 'VALIDATION_ERROR') {
        const fieldMsg = apiFieldError(caught, 'reportedMeetingAt', '');
        if (fieldMsg) {
          setErrors((prev) => ({
            ...prev,
            meetingHeldAt: 'Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.',
          }));
        }
      }
      handleMutationError(caught, 'Öneri karara bağlanamadı.', {
        mapMessage: (err) => {
          if (err instanceof ApiError && err.code === 'PAST_MEETING_RECOVERY_DISABLED') {
            return 'Görüşme gerçekleşti beyanı şu an kullanılamıyor.';
          }
          if (
            resolution === 'MEETING_HELD'
            && err instanceof ApiError
            && err.code === 'VALIDATION_ERROR'
            && apiFieldError(err, 'reportedMeetingAt', '')
          ) {
            return 'Devam etmeden önce işaretli alanları düzeltin.';
          }
          return assignmentWindowErrorMessage(err, 'Öneri karara bağlanamadı.');
        },
      });
    } finally {
      setPending(false);
    }
  }

  // A lost response can follow a committed cancellation. Retry only the exact
  // target and action, even when the original appointment has since passed.
  const sendingCancel = useRef(false);
  // Eligibility and version changes prevent new decisions. An explicit replay
  // still requires a successful canonical read, and can send only the frozen input.
  const cancelConfirmationBlocked = disabled || review.refreshing || pending || canonicalBlocked
    || (!retry && (blocked || !selectedDecisionEligible));

  async function runCancel(cancelReason: string) {
    if (cancelConfirmationBlocked || sendingCancel.current) return;
    let continuity = retry?.input.followUpContinuity;
    if (!retry && cancelContinuity) {
      const resolved = resolveCancelContinuity(cancelContinuity.draft);
      if ('error' in resolved) {
        setCancelContinuity({ ...cancelContinuity, inlineError: resolved.error });
        return;
      }
      continuity = resolved.continuity;
    }

    sendingCancel.current = true;
    onActionStart();
    setPending(true);
    setSubmitError('');
    let attempt = retry;
    let ownsResponse: (() => boolean) | undefined;
    try {
      attempt ??= { id: reviewedJob.id, actor: user.id, organization: user.organizationId, input: {
        ...meetingCancelTarget(reviewedJob, meetingDetails),
        clientActionId: currentIntentKey(),
        expectedVersion: reviewedJob.version,
        cancelReason,
        ...(continuity ? { followUpContinuity: continuity } : {}),
      } };
      ownsResponse = beginCancellation?.(attempt);
      await cancelJobCard(attempt.id, attempt.input, { expectedOrganizationId: attempt.organization });
      if (ownsResponse && !ownsResponse()) return;
      attempt = null;
      setUnconfirmed(null);
      setPanel('closed');
      onClose();
      let receipt = 'İş iptal edildi.';
      if (continuity?.decision === 'RESCHEDULE') {
        receipt = retry
          ? 'İptal doğrulandı. Yeni takip ziyareti oluşturuldu.'
          : `İş iptal edildi. Yeni takip ziyareti ${formatRecoveryInstant(continuity.scheduledAt)} için planlandı.`;
      } else if (continuity?.decision === 'END_CYCLE') {
        receipt = 'İş iptal edildi ve takip döngüsü sonlandırıldı.';
      }
      await onCommitted(receipt, 'info');
      onChanged();
    } catch (caught) {
      if (attempt && ownsResponse && !ownsResponse()) return;
      if (attempt && caught instanceof ApiError && caught.status === 401) {
        // The denial applies to this request only. A previous response may have been lost.
        setPanel('closed');
        onClose();
        onSessionLost?.();
        return;
      }
      if (attempt && caught instanceof ApiError && (caught.status === 403 || caught.status === 404)) {
        setUnconfirmed(null);
        setPanel('closed');
        onClose();
        onUnknownOutcome('İptal sonucu görüntülenemiyor. Güncel işi kontrol edin.');
        return;
      }
      if (attempt && isAmbiguousMutationError(caught)) {
        setUnconfirmed(attempt);
        return;
      }
      setUnconfirmed(null);
      handleMutationError(caught, 'İş iptal edilemedi.');
    } finally {
      sendingCancel.current = false;
      setPending(false);
    }
  }

  function submitMainForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (formLocked || disabled || review.refreshing) return;

    if (outcomeActive) {
      // Enter on a decision may open its details. Only the review's explicit button writes.
      if (!editingReview) setEditingOutcome(true);
      return;
    }
    if (selectedDecision === null) {
      const next: FieldErrors = { decision: 'Devam etmek için bir karar seçin.' };
      setErrors(next);
      setSubmitError(next.decision!);
      setValidationFocusTick((t) => t + 1);
      return;
    }

    // The clearing effect runs after the paint; a submit in that window must
    // still reject a decision the freshest facts already removed.
    if (!plan.options.some((option) => option.id === selectedDecision)) {
      const message = 'Seçili karar artık geçerli değil. Güncel bilgileri inceleyip kararı yeniden seçin.';
      setSelectedDecision(null);
      setErrors({ decision: message });
      setSubmitError(message);
      setValidationFocusTick((t) => t + 1);
      return;
    }

    if (waitingForConfirmation || recoveryReserved) return;
    const next: FieldErrors = {};
    switch (selectedDecision) {
      case 'ACCEPT_PROPOSED_TIME':
        break;
      case 'RESCHEDULE':
        if (reviewedJob.type !== 'GENERAL_TASK') {
          if (!rescheduleLocal.trim()) next.scheduledAt = 'Yeni planlanan zamanı seçin.';
          else if (rescheduleLocal.trim() === currentStartLocal) {
            next.scheduledAt = 'Planlanan zamanı değiştirin.';
          }
        } else if (!rescheduleDeadlineChanged) {
          next.scheduledAt = 'Planlanan zamanı veya son tarihi değiştirin.';
        }
        if (rescheduleReasonVisible && !rescheduleReason.trim()) {
          next.deadlineExtensionReason = REASON_REQUIRED_MESSAGE;
        }
        break;
      case 'REASSIGN_KEEP_TIME':
        if (useRecoveryCandidatesLane) {
          if (
            candidateLoad.kind !== 'ready'
            || !availableCandidates.some((candidate) => candidate.id === reassignKeepStaffId)
          ) {
            next.staff = 'Yeni sorumlu personel seçin.';
          }
        } else if (!eligibleStaff.some((p) => p.user.id === reassignKeepStaffId)) {
          next.staff = 'Yeni sorumlu personel seçin.';
        }
        break;
      case 'REASSIGN_AND_RESCHEDULE':
        if (!eligibleStaff.some((p) => p.user.id === transferStaffId)) {
          next.staff = 'Yeni sorumlu personel seçin.';
        }
        if (!transferLocal.trim()) {
          next.scheduledAt = 'Yeni planlanan zamanı seçin.';
        } else if (transferLocal.trim() === currentStartLocal) {
          next.scheduledAt = 'Planlanan zamanı değiştirin.';
        }
        break;
      case 'REOFFER':
        break;
      case 'CORRECT': {
        Object.assign(next, validateCorrectDraft());
        break;
      }
      case 'CANCEL':
        setErrors({});
        setSubmitError('');
        setPanel('cancel-confirm');
        return;
      case 'MEETING_HELD': {
        const trimmedTime = meetingHeldLocal.trim();
        if (!trimmedTime) {
          next.meetingHeldAt = 'Görüşmenin yapıldığı zaman zorunludur.';
        } else {
          let reportedIso: string | null = null;
          try {
            reportedIso = localDateTimeToIso(trimmedTime);
          } catch {
            reportedIso = null;
          }
          if (reportedIso === null) {
            next.meetingHeldAt = 'Geçerli bir görüşme zamanı seçin.';
          } else {
            const acceptedAt = reviewedJob.workflowContext.lifecycle.acceptedAt;
            const acceptedAtMs = acceptedAt ? Date.parse(acceptedAt) : null;
            const minAcceptedMs = acceptedAtMs !== null && Number.isFinite(acceptedAtMs)
              ? Math.ceil(acceptedAtMs / 60_000) * 60_000
              : null;
            const reportedMs = Date.parse(reportedIso);
            const nowMs = Date.now();
            const beforeAccepted = minAcceptedMs !== null && reportedMs < minAcceptedMs;
            if (beforeAccepted || reportedMs > nowMs) {
              next.meetingHeldAt =
                minAcceptedMs !== null
                  ? 'Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.'
                  : 'Görüşme zamanı gelecekte olamaz.';
            }
          }
        }
        const normalizedNote = meetingHeldNote.trim();
        if (normalizedNote.length > 0 && Array.from(normalizedNote).length > NOTE_MAX_LENGTH) {
          next.meetingHeldNote = `Not ${NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakteri geçemez.`;
        }
        break;
      }
      case 'REJECT_CHANGE_REQUEST': {
        const normalized = rejectNote.trim();
        if (normalized.length === 0) {
          next.rejectNote = 'Reddetmek için açıklama zorunludur.';
        } else if (Array.from(normalized).length > NOTE_MAX_LENGTH) {
          next.rejectNote = `Açıklama ${NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakteri geçemez.`;
        }
        break;
      }
      case 'ACKNOWLEDGED_ONLY': {
        const normalized = acknowledgeNote.trim();
        if (normalized.length === 0) {
          next.acknowledgeNote = 'Kayda almak için not yazmanız zorunludur.';
        } else if (Array.from(normalized).length > NOTE_MAX_LENGTH) {
          next.acknowledgeNote = `Not ${NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakteri geçemez.`;
        }
        break;
      }
    }

    setErrors(next);
    if (Object.keys(next).length > 0) {
      setSubmitError(
        next.general ?? 'Devam etmeden önce işaretli alanları düzeltin.',
      );
      setValidationFocusTick((t) => t + 1);
      return;
    }

    setSubmitError('');
    switch (selectedDecision) {
      case 'ACCEPT_PROPOSED_TIME':
        void runAcceptProposedTime();
        break;
      case 'RESCHEDULE':
        void runReschedule();
        break;
      case 'REASSIGN_KEEP_TIME':
        void runReassignKeepTime();
        break;
      case 'REASSIGN_AND_RESCHEDULE':
        if (transferReasonRequired && !transferReason.trim()) {
          setPanel('reason');
        } else {
          void runTransfer();
        }
        break;
      case 'REOFFER':
        void runReoffer();
        break;
      case 'CORRECT':
        if (canOptInCorrectClosure && correctResolveCr) {
          setSubmitError('');
          setPanel('correct-resolve');
          return;
        }
        void runCorrect();
        break;
      case 'MEETING_HELD':
        void runResolveRequest('MEETING_HELD', {
          reportedMeetingAt: localDateTimeToIso(meetingHeldLocal.trim()),
          note: meetingHeldNote.trim() || null,
        });
        break;
      case 'REJECT_CHANGE_REQUEST':
        void runResolveRequest('REJECTED', { note: rejectNote.trim() });
        break;
      case 'ACKNOWLEDGED_ONLY':
        void runResolveRequest('ACKNOWLEDGED_ONLY', { note: acknowledgeNote.trim() });
        break;
    }
  }

  function handlePastStartConfirm(nextAck: PastStartAcknowledgement) {
    if (review.refreshing || waitingForConfirmation || !selectedDecisionEligible) return;
    setAcknowledgement(nextAck);
    if (ackOriginDecision === 'RESCHEDULE') void runReschedule(nextAck);
    else if (ackOriginDecision === 'REASSIGN_KEEP_TIME') void runReassignKeepTime(nextAck);
    else if (ackOriginDecision === 'REASSIGN_AND_RESCHEDULE') void runTransfer(transferReason, nextAck);
    else if (ackOriginDecision === 'REOFFER') void runReoffer(nextAck);
  }

  const submitBlockedByLookup =
    (needsStaffList && (staffLoad.kind !== 'ready' || eligibleStaff.length === 0))
    || (needsRecoveryCandidates
      && (candidateLoad.kind !== 'ready' || availableCandidates.length === 0 || candidateSelectionUnavailable))
    || (selectedDecision === 'CORRECT' && reviewedJob.type === 'SALES_MEETING' && !isFollowUp && !correctCustomerReady);

  if (!open) return null;

  return (
    <>
      <ResponsiveFormDrawer
        open={formOpen}
        rootClassName="manager-recovery-drawer-root"
        title="Görevi çözüme ulaştır"
        onDismiss={dismissDrawer}
        returnFocusRef={triggerRef}
        dismissDisabled={pending || refreshing}
      >
        <form
          className="manager-recovery-form"
          data-manager-recovery-form="true"
          onSubmit={submitMainForm}
          noValidate
        >
          <div className="manager-recovery-grid" data-review-choices={hasRecoveryChoice || undefined}>
            <aside className="manager-recovery-context" aria-label="İş ve durum özeti">
              <div className="manager-recovery-context-head">
                <h3>{reviewedJob.title}</h3>
                <div className="manager-recovery-context-chips">
                  <StatusChip status={reviewedJob.status} />
                  <PriorityChip priority={reviewedJob.priority} />
                </div>
              </div>
              <dl className="job-row-facts manager-recovery-facts">
                <div>
                  <dt>Müşteri</dt>
                  <dd>{reviewedJob.customer?.name ?? 'Belirtilmedi'}</dd>
                </div>
                <div>
                  <dt>Sorumlu</dt>
                  <dd>{reviewedJob.assignee.name}</dd>
                </div>
                {reviewedJob.type !== 'SALE' && (
                  <div>
                    <dt>Planlanan zaman</dt>
                    <dd>{formatContextSchedule(reviewedJob)}</dd>
                  </div>
                )}
                {appointmentFact && (
                  <div>
                    <dt>
                      {reviewedJob.type === 'GENERAL_TASK'
                        ? 'Planlanan zaman durumu'
                        : 'Randevu zaman durumu'}
                    </dt>
                    <dd>
                      <span
                        className={appointmentFact.toneClass}
                        data-recovery-appointment-timing={appointmentFact.status}
                      >
                        <span className="status-chip-shape" aria-hidden="true">
                          <SignalGlyph name={appointmentFact.glyph} className="status-chip-icon" size={14} />
                        </span>
                        {appointmentFact.label}
                      </span>
                    </dd>
                  </div>
                )}
                {hasRecoveryChoice && plan.hasRecoveryOffer && offer?.closeText?.trim() && (
                  <div className="recovery-review-quote">
                    <dt>Önceki atama açıklaması · {offer.assignee.name}</dt>
                    <dd>“{offer.closeText.trim()}”</dd>
                  </div>
                )}
                {appointmentDurations && (
                  <div>
                    <dt>Zaman sınırı</dt>
                    <dd data-recovery-appointment-durations="true">
                      {appointmentDurations.startText !== null && (
                        <span data-recovery-start-delta={appointmentDurations.startSign}>
                          {appointmentDurations.startText}
                        </span>
                      )}
                      {appointmentDurations.startText !== null && appointmentDurations.endText !== null && ' · '}
                      {appointmentDurations.endText !== null && (
                        <span data-recovery-end-delta={appointmentDurations.endSign}>
                          {appointmentDurations.endText}
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {lastVerifiedEvaluatedAt && (
                  <div>
                    <dt>
                      {timingSnapshotIsCurrent
                        ? 'Son değerlendirme'
                        : 'Son doğrulanmış değerlendirme'}
                    </dt>
                    <dd>
                      <time
                        dateTime={lastVerifiedEvaluatedAt}
                        data-recovery-timing-evaluated-at="true"
                        data-recovery-timing-current={timingSnapshotIsCurrent ? 'true' : 'false'}
                      >
                        {formatRecoveryInstant(lastVerifiedEvaluatedAt)}
                      </time>
                      {' '}
                      {!timingSnapshotIsCurrent && (
                        <span className="field-hint" data-recovery-timing-snapshot-note="true">
                          Güncel doğrulama tamamlanmadı; bu saat son doğrulanmış
                          değerlendirmedir ve tek başına karar için geçerli değildir.
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {reviewedJob.hasOpenOverdueIncident && (
                  <div>
                    <dt>Gecikme durumu</dt>
                    <dd data-recovery-overdue="open">Açık gecikme kaydı var</dd>
                  </div>
                )}
              </dl>

              {plan.hasRecoveryOffer && offer && (
                <div className="manager-recovery-source" data-recovery-source="offer">
                  <h4>{recoveryOfferHeadline(offer)}</h4>
                  {urgentReasonLabel !== null && (
                    <p className="assignment-offer-urgent" data-assignment-offer-urgent={offer.urgentReason}>
                      <strong>{urgentReasonLabel}</strong>
                      {' '}— müşteri zamanı risk altında.
                    </p>
                  )}
                  <dl className="job-row-facts">
                    {assignmentOfferCloseReasonLabel(offer.closeReason) !== null && (
                      <div>
                        <dt>Neden</dt>
                        <dd data-assignment-offer-close-reason={offer.closeReason}>
                          {assignmentOfferCloseReasonLabel(offer.closeReason)}
                        </dd>
                      </div>
                    )}
                    {!hasRecoveryChoice && offer.closeText && offer.closeText.trim().length > 0 && (
                      <div>
                        <dt>Personelin açıklaması</dt>
                        <dd>“{offer.closeText.trim()}”</dd>
                      </div>
                    )}
                    {offer.suggestedSolution != null && (
                      <div>
                        <dt>Personelin önerisi</dt>
                        <dd data-assignment-offer-suggested-solution={offer.suggestedSolution}>
                          {assignmentSuggestedSolutionLabel(offer.suggestedSolution)}
                        </dd>
                      </div>
                    )}
                    {plan.timing.hasPendingProposal && proposedTimeLabel && offer.proposedScheduledAt && proposalFact && (
                      <div>
                        <dt>Önerilen zaman</dt>
                        <dd data-assignment-offer-proposal={proposalFact.dataStatus}>
                          <time dateTime={offer.proposedScheduledAt}>{proposedTimeLabel}</time>
                        </dd>
                      </div>
                    )}
                    {offer.closedAt && (
                      <div>
                        <dt>Karar zamanı</dt>
                        <dd>
                          <time dateTime={offer.closedAt}>{formatRecoveryInstant(offer.closedAt)}</time>
                        </dd>
                      </div>
                    )}
                    {offerDeadlineFact && (
                      <div>
                        <dt>Kabul için son</dt>
                        <dd>
                          <span data-assignment-offer-deadline-delta={offerDeadlineFact.sign}>
                            {offerDeadlineFact.label}
                          </span>
                        </dd>
                      </div>
                    )}
                  </dl>
                  {proposalFact && (
                    <p
                      className={proposalFact.noteClass}
                      data-assignment-offer-proposal-valid={proposalFact.status === 'VALID' ? 'true' : undefined}
                      data-assignment-offer-proposal-expired={proposalFact.status === 'EXPIRED' ? 'true' : undefined}
                      data-assignment-offer-proposal-unknown={proposalFact.status === 'UNKNOWN' ? 'true' : undefined}
                    >
                      <SignalGlyph name={proposalFact.glyph} className="detail-feedback-icon" size={16} />
                      <span>
                        <strong>{proposalFact.headline}</strong> — {proposalFact.detail}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {changeRequest && (
                <div className="manager-recovery-source" data-recovery-source="change-request">
                  <h4>{changeRequest.requestedBy.name} bu iş için değişiklik istiyor</h4>
                  <dl className="job-row-facts">
                    <div>
                      <dt>Neden</dt>
                      <dd>{changeRequestReasonLabel(changeRequest.reasonCode)}</dd>
                    </div>
                    <div>
                      <dt>Personelin açıklaması</dt>
                      <dd data-change-request-reason-text="true">{changeRequest.reasonText}</dd>
                    </div>
                    <div>
                      <dt>Gönderim</dt>
                      <dd>
                        <time dateTime={changeRequest.requestedAt}>
                          {formatRecoveryInstant(changeRequest.requestedAt)}
                        </time>
                      </dd>
                    </div>
                  </dl>
                  {changeRequest.requestedBy.id !== reviewedJob.assignedTo && (
                    <p className="form-help" data-change-request-reassigned="true">
                      Sorumlu personel değişti; öneriyi kapatmayı unutmayın.
                    </p>
                  )}
                </div>
              )}
              {riskForPanel !== undefined && (
                <RecoveryRiskPanel
                  risk={riskForPanel}
                  stale={riskPanelStale}
                  refreshing={riskPanelRefreshing}
                  refreshDisabled={pending || blocked || canonicalPending}
                  onRefresh={reloadCanonicalTiming}
                  showRefresh={false}
                  variant="drawer"
                />
              )}

            </aside>

            <div ref={hasOutcome ? keepOutcomeFocusVisible : undefined} className="manager-recovery-main" data-outcome-review={hasOutcome ? '' : undefined}>
              {reviewPending && <p role="status">Sonuç incelemesi yükleniyor…</p>}
              {reviewOpen && <p className="form-help">İşi iptal etmek, devretmek veya yeniden planlamak için önce sonuç incelemesini sonlandırın. İş açık kalır.</p>}
              {reviewUnavailable && <button type="button" className="secondary-button" disabled={formLocked}
                onClick={review.refresh}>Sonuç seçeneklerini yeniden yükle</button>}
              {review.view && (hasOutcome || review.view.reviewId) && (
                <OutcomeContext view={review.view} delivery={reviewedJob.type==='PRODUCT_DELIVERY'} assignee={reviewedJob.assignee.name} />
              )}
              {editingReview && review.view && (
                <OutcomeFields key={review.view.proof + review.view.reviewVersion + review.action}
                  job={reviewedJob} review={review} disabled={formLocked || disabled || review.refreshing}
                  setBusy={setPending}
                  savedText={reviewText?.key === textKey ? reviewText.text : undefined}
                  onTextChange={text => setReviewText({ key: textKey, text })}
                  onConflict={() => {
                    setRefreshRequired(true);
                    setSubmitError(STALE_MESSAGE);
                  }}
                  onUnknown={message => {
                    setPanel('closed');
                    onClose();
                    onUnknownOutcome(message);
                  }}
                  cancel={() => {
                    setReviewText(undefined);
                    restoreReviewChoice.current = true;
                    setEditingOutcome(false);
                  }}
                  onCommitted={async message => {
                    setPanel('closed');
                    onClose();
                    await onCommitted(message);
                    onChanged();
                  }} />
              )}
              {!editingReview && !reviewPending && !reviewUnavailable && <fieldset
                id={decisionErrorId+'-choices'}
                className="manager-recovery-decisions"
                disabled={formLocked}
                aria-invalid={errors.decision ? true : undefined}
                aria-describedby={errors.decision ? decisionErrorId : undefined}
              >
                <legend>{hasRecoveryChoice
                  ? reviewedJob.type === 'PRODUCT_DELIVERY' ? 'Teslimat için ne yapmak istiyorsunuz?' : 'Görüşme için ne yapmak istiyorsunuz?'
                  : 'Kararınız'}</legend>
                {!hasRecoveryChoice && <p className="form-help manager-recovery-advisory-note" data-recovery-advisory-note="true">
                  {plan.advisoryNote}
                </p>}
                {plan.riskNote !== null && (
                  <p className="form-help manager-recovery-risk-note" data-recovery-risk-note="true">
                    {plan.riskNote}
                  </p>
                )}
                {riskRecommendation.note !== null && (
                  <p
                    className="form-help manager-recovery-risk-note"
                    data-recovery-risk-candidate-note="true"
                  >
                    {riskRecommendation.note}
                  </p>
                )}
                <div className="manager-recovery-decision-list">
                  <OutcomeChoices job={reviewedJob} review={review} name="manager-recovery-decision"
                    onSelect={selectReview} disabled={formLocked || disabled} />
                  {decisionRows.map((option) => {
                    const radioId = `${idPrefix}-decision-${option.id}`;
                    const checked = selectedDecision === option.id;
                    return (
                      <label
                        key={option.id}
                        htmlFor={radioId}
                        className={`manager-recovery-decision-row${checked ? ' manager-recovery-decision-row--selected' : ''}${option.destructive ? ' manager-recovery-decision-row--destructive' : ''}`}
                        data-recovery-decision={option.id}
                      >
                        <input
                          id={radioId}
                          type="radio"
                          name="manager-recovery-decision"
                          value={option.id}
                          checked={checked}
                          onChange={() => selectDecision(option.id)}
                        />
                        <span className="manager-recovery-decision-body">
                          <span className="manager-recovery-decision-title-line">
                            <span className="manager-recovery-decision-title">{hasRecoveryChoice && option.id === 'CANCEL' ? 'İşi iptal et'
                              : hasRecoveryChoice && option.id === 'RESCHEDULE' ? 'Yeni tarih belirle'
                              : hasRecoveryChoice && option.id === 'REASSIGN_AND_RESCHEDULE' ? 'Başka personel ve tarih seç'
                              : option.label}</span>
                            {!hasRecoveryChoice && option.id === effectiveRecommendedId && (
                              <span className="manager-recovery-tag manager-recovery-tag--recommended">
                                Önerilen
                              </span>
                            )}
                            {option.suggestedByStaff && (
                              <span className="manager-recovery-tag manager-recovery-tag--staff">
                                Personel önerisi
                              </span>
                            )}
                          </span>
                          <span className="manager-recovery-decision-desc">{option.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {hasRecoveryChoice && <p className="form-help manager-recovery-advisory-note" data-recovery-advisory-note="true">
                  {plan.timing.hasServerTiming ? 'Personel uygunluğu ve takvim çakışmaları kaydederken kontrol edilir.' : plan.advisoryNote}
                </p>}
                {errors.decision && (
                  <p id={decisionErrorId} className="field-error" role="alert">
                    {errors.decision}
                  </p>
                )}
              </fieldset>}

              {!outcomeActive && (!hasRecoveryChoice || selectedDecision !== null) && plan.unavailableNotes.length > 0 && (
                <div className="manager-recovery-unavailable" data-recovery-unavailable="true">
                  {plan.unavailableNotes.map((note) => (
                    <p key={note} className="form-help">{note}</p>
                  ))}
                </div>
              )}

              {!blocked
                && (canonicalPending || canonicalFailed || timingRefreshRecommended
                  || riskPanelStale) && (
                <div
                  className="manager-recovery-candidate-retry"
                  data-recovery-canonical-state={canonicalRead.kind}
                >
                  {canonicalPending && (
                    <p className="field-status" role="status">
                      Güncel iş bilgileri yükleniyor…
                    </p>
                  )}
                  {canonicalFailed && (
                    <p className="field-error" role="alert">
                      Güncel iş bilgileri yüklenemedi. Önerilen zaman ve randevu durumu
                      doğrulanmadan karar uygulanamaz.
                    </p>
                  )}
                  {(canonicalFailed || timingRefreshRecommended || riskPanelStale) && (
                    <button
                      ref={canonicalRetryBtnRef}
                      className="secondary-button"
                      type="button"
                      data-recovery-timing-refresh="true"
                      onClick={canonicalFailed ? retryCanonicalRead : reloadCanonicalTiming}
                    >
                      En güncel bilgileri yükle
                    </button>
                  )}
                </div>
              )}

              {selectedDecision !== null && selectedDecisionEligible && (
                <div className="manager-recovery-fields" data-recovery-fields={selectedDecision}>
                  {needsAnswer && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <legend>Görüşme gerçekleşti mi?</legend>
                      <div className="manager-recovery-decision-list">
                        {([['YES', 'Evet'], ['NO', 'Hayır'], ['UNKNOWN', 'Bilinmiyor']] as const).map(([value, text]) => (
                          <label key={value} className={`manager-recovery-decision-row${answer === value ? ' manager-recovery-decision-row--selected' : ''}`}>
                            <input
                              type="radio"
                              name="meeting-held-before-reset"
                              value={value}
                              checked={answer === value}
                              onChange={() => {
                                setAnswer(value);
                                setErrors({});
                                setSubmitError('');
                              }}
                            />
                            {text}
                          </label>
                        ))}
                      </div>
                      <p className="form-help" role="status">
                        {answer === 'YES' ? 'Mevcut planı koruyun. Personel gerçek görüşmeyi bu karttan kaydedebilir.'
                          : answer === 'UNKNOWN' ? 'Planı değiştirmeden önce görüşmenin yapılıp yapılmadığını personelden öğrenin.'
                          : answer !== 'NO' ? 'Planı yalnızca görüşme gerçekleşmediyse değiştirebilirsiniz.'
                          : mustResolveRequest
                            ? 'Kaydettiğinizde mevcut kabul sıfırlanır ve açık personel talebi “Yeniden planlandı” olarak kapanır.'
                            : 'Kaydettiğinizde mevcut kabul sıfırlanır.'}
                      </p>
                    </fieldset>
                  )}
                  {selectedDecision === 'ACCEPT_PROPOSED_TIME' && offer && (
                    <dl className="job-row-facts">
                      <div>
                        <dt>Personel</dt>
                        <dd>{offer.assignee.name}</dd>
                      </div>
                      <div>
                        <dt>Onaylanacak aralık</dt>
                        <dd>{proposedTimeLabel ?? 'Belirtilmedi'}</dd>
                      </div>
                    </dl>
                  )}

                  {!waitingForConfirmation && selectedDecision === 'RESCHEDULE' && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <div className="field-group">
                        <CurrentPlan job={reviewedJob} draft={rescheduleLocal} />
                        <WheelDateTimeField
                          mode="datetime"
                          id={rescheduleTimeId}
                          name="scheduledAt"
                          value={rescheduleLocal}
                          onChange={(val) => {
                            setRescheduleLocal(val);
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                          required={reviewedJob.type !== 'GENERAL_TASK'}
                          disabled={formLocked}
                          invalid={Boolean(errors.scheduledAt)}
                          controlRef={rescheduleTimeRef}
                          aria-describedby={errors.scheduledAt ? `${rescheduleTimeId}-error` : undefined}
                          label={
                            reviewedJob.type === 'GENERAL_TASK'
                              ? 'Yeni planlanan zaman (isteğe bağlı)'
                              : 'Yeni planlanan zaman'
                          }
                        />
                        <ScheduleQuickControls
                          value={rescheduleLocal}
                          durationMinutes={durationMinutes}
                          durationPreview={<NewPlan value={rescheduleLocal} minutes={durationMinutes} current={reviewedJob.scheduledAt} />}
                          disabled={formLocked}
                          onSelect={(val) => {
                            setRescheduleLocal(val);
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                        />
                        {errors.scheduledAt && (
                          <p id={`${rescheduleTimeId}-error`} className="field-error" role="alert">
                            {errors.scheduledAt}
                          </p>
                        )}
                      </div>

                      {reviewedJob.type === 'GENERAL_TASK' && (
                        <div className="field-group">
                          <WheelDateTimeField
                            mode="date"
                            id={rescheduleDueDateId}
                            name="dueDate"
                            value={rescheduleDueDate}
                            onChange={(val) => {
                              setRescheduleDueDate(val);
                              setErrors((prev) => ({ ...prev, scheduledAt: undefined, dueDate: undefined }));
                              setSubmitError('');
                              clearIntentKey();
                            }}
                            disabled={formLocked}
                            invalid={Boolean(errors.dueDate)}
                            controlRef={rescheduleDueDateRef}
                            label="Son tarih (isteğe bağlı)"
                          />
                        </div>
                      )}

                      {intervalType !== null && (
                        <AvailableSlotsNotice
                          {...rescheduleSlotSearch}
                          selectedStartLocal={rescheduleLocal}
                          onSelect={(slot) => {
                            setRescheduleLocal(isoInstantToLocalDateTime(slot.startsAt));
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                          disabled={formLocked}
                        />
                      )}

                      {rescheduleReasonVisible && (
                        <div className="field-group">
                          <label htmlFor={rescheduleReasonId}>Tarih değişikliği gerekçesi</label>
                          <textarea
                            ref={rescheduleReasonRef}
                            id={rescheduleReasonId}
                            name="deadlineExtensionReason"
                            rows={2}
                            maxLength={500}
                            value={rescheduleReason}
                            required
                            aria-invalid={errors.deadlineExtensionReason ? true : undefined}
                            aria-describedby={[
                              `${rescheduleReasonId}-help`,
                              errors.deadlineExtensionReason ? `${rescheduleReasonId}-error` : null,
                            ].filter(Boolean).join(' ')}
                            onChange={(event) => {
                              setRescheduleReason(event.target.value);
                              setErrors((prev) => ({ ...prev, deadlineExtensionReason: undefined }));
                              setSubmitError('');
                            }}
                          />
                          <span className="form-help" id={`${rescheduleReasonId}-help`}>
                            Açık gecikmeyi sonlandıran tarih değişikliği için gerekçe yazın (en fazla 500 karakter).
                          </span>
                          {errors.deadlineExtensionReason && (
                            <p id={`${rescheduleReasonId}-error`} className="field-error" role="alert">
                              {errors.deadlineExtensionReason}
                            </p>
                          )}
                        </div>
                      )}

                      {changeRequest && !mustResolveRequest && (
                        <div className="form-checkbox-row">
                          <input
                            id={rescheduleCloseCrId}
                            name="resolveChangeRequest"
                            type="checkbox"
                            checked={rescheduleResolveCr}
                            onChange={(event) => setRescheduleResolveCr(event.target.checked)}
                          />
                          <label htmlFor={rescheduleCloseCrId}>
                            Personel önerisini 'Yeniden planlandı' olarak kapat
                          </label>
                        </div>
                      )}
                    </fieldset>
                  )}

                  {!waitingForConfirmation && selectedDecision === 'REASSIGN_KEEP_TIME' && (() => {
                    const keepTimeReady = useRecoveryCandidatesLane
                      ? candidateLoad.kind === 'ready'
                      : staffLoad.kind === 'ready';
                    const isCandidateRefreshing =
                      useRecoveryCandidatesLane
                      && candidateLoad.kind === 'loading'
                      && candidateLoad.source === 'refresh';
                    const isCandidateConflictReloading =
                      useRecoveryCandidatesLane
                      && candidateLoad.kind === 'loading'
                      && candidateLoad.source === 'conflict';
                    const showCandidateRefreshAction =
                      useRecoveryCandidatesLane
                      && !blocked
                      && (candidateLoad.kind === 'ready' || isCandidateRefreshing);
                    return (
                      <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                        <div className="field-group">
                          <label htmlFor={keepTimeReady ? reassignKeepStaffDomId : undefined}>
                            Yeni sorumlu personel
                          </label>
                          {useRecoveryCandidatesLane ? (
                            <>
                              <p className="sr-only" role="status" data-recovery-candidates-status="true">
                                {candidateStatusAnnouncement}
                              </p>
                              {(candidateLoad.kind === 'idle'
                                || (candidateLoad.kind === 'loading' && candidateLoad.source === 'initial'))
                                && !blocked && (
                                <p className="field-status" role="status">
                                  {reassignKeepStaffId ? 'Seçili personelin uygunluğu doğrulanıyor…' : 'Uygun personel adayları yükleniyor…'}
                                </p>
                              )}
                              {(isCandidateRefreshing || isCandidateConflictReloading) && !blocked && (
                                <p className="field-status">Aday listesi yenileniyor…</p>
                              )}
                              {candidateLoad.kind === 'stale' && (
                                <p className="form-help">
                                  İş bilgisi güncellendiği için aday listesi yenilenmelidir.
                                </p>
                              )}
                              {candidateSelectionUnavailable && !blocked && (
                                <p className="field-error" role="alert">Seçili personel artık uygun değil. Yeni personel seçin.</p>
                              )}
                              {candidateLoad.kind === 'error' && !blocked && (
                                <div className="manager-recovery-candidate-retry">
                                  <p className="field-error" role="alert">
                                    {candidateLoad.source === 'initial' && reassignKeepStaffId
                                      ? 'Seçili personelin uygunluğu doğrulanamadı.' : 'Personel adayları yüklenemedi.'}
                                  </p>
                                  <button
                                    ref={candidateRetryBtnRef}
                                    className="secondary-button compact-button"
                                    type="button"
                                    onClick={retryCandidates}
                                  >
                                    Tekrar dene
                                  </button>
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              {staffLoad.kind === 'loading' && (
                                <p className="field-status" role="status">Aktif personel yükleniyor…</p>
                              )}
                              {staffLoad.kind === 'error' && (
                                <div className="manager-recovery-candidate-retry">
                                  <p className="field-error" role="alert">Personel listesi yüklenemedi.</p>
                                  <button
                                    className="secondary-button compact-button"
                                    type="button"
                                    onClick={() => {
                                      setStaffLoad({ kind: 'loading' });
                                      setStaffReloadKey((v) => v + 1);
                                    }}
                                  >
                                    Tekrar dene
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                          {keepTimeReady && (
                            <>
                              <select
                                ref={reassignKeepStaffRef}
                                id={reassignKeepStaffDomId}
                                name="assignedTo"
                                value={reassignKeepStaffId}
                                required
                                aria-invalid={errors.staff ? 'true' : 'false'}
                                aria-describedby={errors.staff ? `${reassignKeepStaffDomId}-error` : undefined}
                                onChange={(event) => {
                                  keepStaffInteractedRef.current = true;
                                  setReassignKeepStaffId(event.target.value);
                                  setCandidateSelectionUnavailable(false);
                                  setErrors((prev) => ({ ...prev, staff: undefined }));
                                  setSubmitError('');
                                  clearIntentKey();
                                }}
                                onBlur={(event) => {
                                  if (isSelectUserInvalid(event.currentTarget, keepStaffInteractedRef.current)) {
                                    setErrors((prev) => (
                                      prev.staff ? prev : { ...prev, staff: 'Yeni sorumlu personel seçin.' }
                                    ));
                                  }
                                }}
                              >
                                <option value="">Personel seçin</option>
                                {useRecoveryCandidatesLane
                                  ? candidateItems.map((candidate) =>
                                      candidate.availability === 'CALENDAR_CONFLICT' ? (
                                        <option key={candidate.id} value={candidate.id} disabled>
                                          {`${candidate.name} (Takvim çakışması)`}
                                        </option>
                                      ) : (
                                        <option key={candidate.id} value={candidate.id}>
                                          {candidate.name}
                                        </option>
                                      ),
                                    )
                                  : eligibleStaff.map((profile) => (
                                      <option key={profile.user.id} value={profile.user.id}>
                                        {profile.user.name}
                                      </option>
                                    ))}
                              </select>
                              {errors.staff && (
                                <p id={`${reassignKeepStaffDomId}-error`} className="field-error" role="alert">
                                  {errors.staff}
                                </p>
                              )}
                              {useRecoveryCandidatesLane ? (
                                <>
                                  {candidateItems.length === 0 && candidateLoad.kind === 'ready' && !candidateLoad.hasMore && (
                                    <p
                                      className="form-help"
                                      role={candidateStatusAnnouncement ? undefined : 'status'}
                                      data-recovery-candidates-empty="true"
                                    >
                                      Aktif başka personel bulunmuyor.
                                    </p>
                                  )}
                                  {candidateItems.length > 0 && availableCandidates.length === 0 && (
                                    <p
                                      className="form-help"
                                      role={candidateStatusAnnouncement ? undefined : 'status'}
                                      data-recovery-no-availability="true"
                                    >
                                      {candidateLoad.kind === 'ready' && candidateLoad.hasMore
                                        ? 'Yüklenen adayların bu zaman aralığında takvim çakışması var. Diğer adayları yükleyebilir veya zamanı değiştiren bir karar seçebilirsiniz.'
                                        : 'Bu zaman aralığı için uygun personel bulunmuyor; tüm adayların takvim çakışması var. Zamanı değiştiren bir karar seçebilirsiniz.'}
                                    </p>
                                  )}
                                  {availableCandidates.length > 0 && conflictCandidates.length > 0 && (
                                    <p className="form-help" data-recovery-conflict-note="true">
                                      Takvim çakışması olan adaylar seçilemez.
                                    </p>
                                  )}
                                  {candidateLoad.kind === 'ready' && candidateLoad.loadMoreError && (
                                    <div className="manager-recovery-candidate-retry">
                                      <p className="field-error" role="alert">{candidateLoad.loadMoreError}</p>
                                      <button
                                        className="secondary-button compact-button"
                                        type="button"
                                        disabled={formLocked}
                                        onClick={loadMoreCandidates}
                                      >
                                        Tekrar dene
                                      </button>
                                    </div>
                                  )}
                                </>
                              ) : (
                                eligibleStaff.length === 0 && (
                                  <p className="form-help" role="status" data-recovery-staff-empty="true">
                                    Aktif başka personel bulunmuyor.
                                  </p>
                                )
                              )}
                            </>
                          )}
                          {showCandidateRefreshAction && (
                            <div className="pagination-actions">
                              <button
                                ref={candidateRefreshBtnRef}
                                className="secondary-button compact-button"
                                type="button"
                                aria-disabled={isCandidateRefreshing || undefined}
                                aria-busy={isCandidateRefreshing || undefined}
                                data-recovery-candidates-refresh="true"
                                onClick={refreshCandidates}
                              >
                                Adayları yenile
                              </button>
                              {candidateLoad.kind === 'ready' && candidateLoad.hasMore && (
                                <button
                                  className="secondary-button compact-button"
                                  type="button"
                                  disabled={formLocked || candidateLoad.loadingMore}
                                  aria-busy={candidateLoad.loadingMore ? true : undefined}
                                  data-recovery-candidates-more="true"
                                  onClick={loadMoreCandidates}
                                >
                                  {candidateLoad.loadingMore ? 'Yükleniyor…' : 'Daha fazla personel göster'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        <dl className="job-row-facts">
                          <div>
                            <dt>Korunan planlanan zaman</dt>
                            <dd>{formatContextSchedule(reviewedJob)}</dd>
                          </div>
                        </dl>
                      </fieldset>
                    );
                  })()}

                  {!waitingForConfirmation && selectedDecision === 'REASSIGN_AND_RESCHEDULE' && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <div className="field-group">
                        <label htmlFor={transferStaffDomId}>Yeni sorumlu personel</label>
                        {staffLoad.kind === 'loading' && (
                          <p className="field-status" role="status">Aktif personel yükleniyor…</p>
                        )}
                        {staffLoad.kind === 'error' && (
                          <>
                            <p className="field-error" role="alert">Personel listesi yüklenemedi.</p>
                            <button
                              className="secondary-button compact-button"
                              type="button"
                              onClick={() => {
                                setStaffLoad({ kind: 'loading' });
                                setStaffReloadKey((v) => v + 1);
                              }}
                            >
                              Tekrar dene
                            </button>
                          </>
                        )}
                        {staffLoad.kind === 'ready' && (
                          <>
                            <select
                              ref={transferStaffRef}
                              id={transferStaffDomId}
                              name="assignedTo"
                              value={transferStaffId}
                              required
                              aria-invalid={errors.staff ? true : undefined}
                              aria-describedby={errors.staff ? `${transferStaffDomId}-error` : undefined}
                              onChange={(event) => {
                                setTransferStaffId(event.target.value);
                                setErrors((prev) => ({ ...prev, staff: undefined }));
                                setSubmitError('');
                                clearIntentKey();
                              }}
                            >
                              <option value="">Personel seçin</option>
                              {eligibleStaff.map((profile) => (
                                <option key={profile.user.id} value={profile.user.id}>
                                  {profile.user.name}
                                </option>
                              ))}
                            </select>
                            {eligibleStaff.length === 0 && (
                              <p className="form-help">Aktif başka personel bulunmuyor.</p>
                            )}
                            {errors.staff && (
                              <p id={`${transferStaffDomId}-error`} className="field-error" role="alert">
                                {errors.staff}
                              </p>
                            )}
                          </>
                        )}
                      </div>
                      <div className="field-group">
                        <CurrentPlan job={reviewedJob} draft={transferLocal} />
                        <WheelDateTimeField
                          mode="datetime"
                          id={transferTimeId}
                          name="scheduledAt"
                          value={transferLocal}
                          onChange={(val) => {
                            setTransferLocal(val);
                            setAcknowledgement(undefined);
                            setTransferReason('');
                            setTransferReasonRequired(false);
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                          required
                          disabled={formLocked}
                          invalid={Boolean(errors.scheduledAt)}
                          controlRef={transferTimeRef}
                          aria-describedby={
                            errors.scheduledAt
                              ? `${transferTimeId}-help ${transferTimeId}-error`
                              : `${transferTimeId}-help`
                          }
                          label="Yeni planlanan zaman"
                        />
                        <p className="form-help" id={`${transferTimeId}-help`}>
                          Planlanan işin süresi korunur.
                        </p>
                        <ScheduleQuickControls
                          value={transferLocal}
                          durationMinutes={durationMinutes}
                          durationPreview={<NewPlan value={transferLocal} minutes={durationMinutes} current={reviewedJob.scheduledAt} />}
                          disabled={formLocked}
                          onSelect={(val) => {
                            setTransferLocal(val);
                            setAcknowledgement(undefined);
                            setTransferReason('');
                            setTransferReasonRequired(false);
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                        />
                        {errors.scheduledAt && (
                          <p id={`${transferTimeId}-error`} className="field-error" role="alert">
                            {errors.scheduledAt}
                          </p>
                        )}
                      </div>
                      {!blocked
                        && !transferSlotSearch.versionConflict
                        && !currentStaffSlotSearch.versionConflict
                        && comparisonConflict === null && (
                        <AvailableSlotsNotice
                          {...transferSlotSearch}
                          selectedStartLocal={transferLocal}
                          onSelect={(slot) => {
                            setTransferLocal(isoInstantToLocalDateTime(slot.startsAt));
                            setAcknowledgement(undefined);
                            setTransferReason('');
                            setTransferReasonRequired(false);
                            setErrors((prev) => ({ ...prev, scheduledAt: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                          disabled={formLocked}
                        />
                      )}
                      {((canCompareTransferSlots && comparisonAnchor && selectedTransferStaff)
                        || (comparisonConflict !== null
                          && !stale
                          && comparisonConflict.jobCardId === reviewedJob.id))
                        && intervalType
                        && reviewedJob.customerId && (
                        <StaffSlotComparison
                          anchorLocal={
                            comparisonConflict !== null && !stale
                              ? comparisonConflict.anchorLocal
                              : comparisonAnchor!.local
                          }
                          anchorIso={
                            comparisonConflict !== null && !stale
                              ? comparisonConflict.anchorIso
                              : comparisonAnchor!.iso
                          }
                          expectedScope={{
                            type: intervalType,
                            customerId: reviewedJob.customerId,
                            jobCardId: reviewedJob.id,
                            jobVersion:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.jobVersion
                                : reviewedJob.version,
                            scheduledAt:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.anchorIso
                                : comparisonAnchor!.iso,
                          }}
                          currentStaff={{
                            id:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.currentStaffId
                                : reviewedJob.assignedTo,
                            name:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.currentStaffName
                                : reviewedJob.assignee.name,
                            result: currentStaffSlotSearch,
                          }}
                          selectedStaff={{
                            id:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.selectedStaffId
                                : selectedTransferStaff!.user.id,
                            name:
                              comparisonConflict !== null && !stale
                                ? comparisonConflict.selectedStaffName
                                : selectedTransferStaff!.user.name,
                            result: transferSlotSearch,
                          }}
                          conflictInvalidated={comparisonConflict !== null && !stale}
                        />
                      )}
                      {changeRequest && !mustResolveRequest && (
                        <div className="form-checkbox-row">
                          <input
                            id={transferCloseCrId}
                            name="resolveChangeRequest"
                            type="checkbox"
                            checked={transferResolveCr}
                            onChange={(event) => setTransferResolveCr(event.target.checked)}
                          />
                          <label htmlFor={transferCloseCrId}>
                            Personel önerisini 'Yeniden planlandı' olarak kapat
                          </label>
                        </div>
                      )}
                    </fieldset>
                  )}

                  {selectedDecision === 'REOFFER' && (
                    <dl className="job-row-facts">
                      <div>
                        <dt>Sorumlu personel</dt>
                        <dd>{reviewedJob.assignee.name}</dd>
                      </div>
                      <div>
                        <dt>Planlanan zaman</dt>
                        <dd>{formatContextSchedule(reviewedJob)}</dd>
                      </div>
                    </dl>
                  )}

                  {selectedDecision === 'CORRECT' && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <div className="field-group">
                        <label htmlFor={correctTitleId}>Başlık</label>
                        <input
                          ref={correctTitleRef}
                          id={correctTitleId}
                          name="title"
                          value={correctTitle}
                          maxLength={255}
                          required
                          aria-invalid={errors.title ? true : undefined}
                          aria-describedby={errors.title ? `${correctTitleId}-error` : undefined}
                          onChange={(event) => {
                            setCorrectTitle(event.target.value);
                            setErrors((prev) => ({ ...prev, title: undefined, general: undefined }));
                            setSubmitError('');
                          }}
                        />
                        {errors.title && (
                          <p id={`${correctTitleId}-error`} className="field-error" role="alert">
                            {errors.title}
                          </p>
                        )}
                      </div>

                      <div className="field-group">
                        <label htmlFor={correctDescId}>Açıklama</label>
                        <textarea
                          id={correctDescId}
                          name="description"
                          rows={3}
                          value={correctDescription}
                          onChange={(event) => {
                            setCorrectDescription(event.target.value);
                            setErrors((prev) => ({ ...prev, general: undefined }));
                            setSubmitError('');
                          }}
                        />
                      </div>

                      {reviewedJob.type === 'SALES_MEETING' && (
                        <>
                          <div className="field-group">
                            <label htmlFor={correctEngagementId}>Görüşme / ziyaret türü</label>
                            <select
                              ref={correctEngagementRef}
                              id={correctEngagementId}
                              name="engagementKind"
                              value={correctEngagementKind}
                              aria-invalid={errors.engagementKind ? true : undefined}
                              aria-describedby={
                                errors.engagementKind ? `${correctEngagementId}-error` : undefined
                              }
                              onChange={(event) => {
                                setCorrectEngagementKind(event.target.value as JobCardEngagementKind);
                                setErrors((prev) => ({
                                  ...prev,
                                  engagementKind: undefined,
                                  general: undefined,
                                }));
                                setSubmitError('');
                              }}
                            >
                              {JOB_CARD_ENGAGEMENT_KINDS.map((kind) => (
                                <option key={kind} value={kind}>
                                  {JOB_CARD_ENGAGEMENT_LABELS[kind]}
                                </option>
                              ))}
                            </select>
                            {errors.engagementKind && (
                              <p id={`${correctEngagementId}-error`} className="field-error" role="alert">
                                {errors.engagementKind}
                              </p>
                            )}
                          </div>

                          <div className="field-group">
                            <label htmlFor={correctCustomerIdDom}>Müşteri</label>
                            <CustomerSearchSelect
                              key={correctCustomerLookupRevision}
                              id={correctCustomerIdDom}
                              value={correctCustomerId}
                              onChange={(val) => {
                                setCorrectCustomerId(val);
                                setErrors((prev) => ({
                                  ...prev,
                                  customerId: undefined,
                                  general: undefined,
                                }));
                                setSubmitError('');
                              }}
                              onReadyChange={setCorrectCustomerReady}
                              invalid={errors.customerId ? true : undefined}
                              describedBy={[
                                errors.customerId ? `${correctCustomerIdDom}-error` : null,
                                isFollowUp ? `${correctCustomerIdDom}-help` : null,
                              ].filter(Boolean).join(' ') || undefined}
                              allowClear
                              disabled={isFollowUp}
                            />
                            {isFollowUp && (
                              <p id={`${correctCustomerIdDom}-help`} className="form-help">
                                Takip işi kaynak görüşmenin müşterisini korur; müşteri değiştirilemez.
                              </p>
                            )}
                            {errors.customerId && (
                              <p id={`${correctCustomerIdDom}-error`} className="field-error" role="alert">
                                {errors.customerId}
                              </p>
                            )}
                          </div>
                        </>
                      )}

                      <div className="field-group">
                        <label htmlFor={correctPriorityId}>Öncelik</label>
                        <select
                          id={correctPriorityId}
                          name="priority"
                          value={correctPriority}
                          onChange={(event) => {
                            setCorrectPriority(event.target.value as JobCardPriority);
                            setErrors((prev) => ({ ...prev, general: undefined }));
                            setSubmitError('');
                          }}
                        >
                          <option value="low">Düşük</option>
                          <option value="normal">Normal</option>
                          <option value="high">Yüksek</option>
                          <option value="urgent">Acil</option>
                        </select>
                      </div>

                      {changeRequest && changeRequest.reasonCode !== 'OTHER' && (
                        <p className="form-help" data-correct-closure-ineligible="unsupported-reason">
                          “{changeRequestReasonLabel(changeRequest.reasonCode)}” nedenli talep bu düzenleme ile kapatılmaz; iş bilgilerini bağımsız olarak kaydedebilirsiniz (talep açık kalır) veya ayrı olarak “Talebi kayda al ve kapat” kararını kullanabilirsiniz.
                        </p>
                      )}

                      {changeRequest && changeRequest.reasonCode === 'OTHER' && !correctEligibility.hasQualifyingChange && (
                        <p className="form-help" data-correct-closure-ineligible="qualifying-field-required">
                          {reviewedJob.type === 'SALES_MEETING'
                            ? isFollowUp
                              ? 'Açık “Diğer” talebini kapatmak için açıklama veya görüşme / ziyaret türü alanlarından en az birini güncelleyin; yalnızca başlık veya öncelik değişikliği talebi kapatmaz.'
                              : 'Açık “Diğer” talebini kapatmak için açıklama, görüşme / ziyaret türü veya müşteri alanlarından en az birini güncelleyin; yalnızca başlık veya öncelik değişikliği talebi kapatmaz.'
                            : 'Açık “Diğer” talebini kapatmak için açıklama alanını güncelleyin; yalnızca başlık veya öncelik değişikliği talebi kapatmaz.'}
                        </p>
                      )}

                      {canOptInCorrectClosure && (
                        <div className="field-group" data-correct-closure-optin="true">
                          <div className="form-checkbox-row">
                            <input
                              id={correctCloseCrId}
                              name="resolveChangeRequest"
                              type="checkbox"
                              checked={correctResolveCr}
                              disabled={formLocked}
                              onChange={(event) => {
                                setCorrectResolveCr(event.target.checked);
                                clearIntentKey();
                              }}
                            />
                            <label htmlFor={correctCloseCrId}>
                              Bu düzenlemenin personel talebini karşıladığını onaylıyor ve talebi “Düzeltildi” olarak kapatmak istiyorum
                            </label>
                          </div>
                          <p className="form-help">
                            İşaretlerseniz kaydetmeden önce bu düzenlemenin talebi nasıl karşıladığını açıklayan 1–2.000 karakterlik kapanış notu istenir. İşaretlemezseniz yalnızca iş bilgileri güncellenir ve talep açık kalır.
                          </p>
                        </div>
                      )}
                    </fieldset>
                  )}

                  {selectedDecision === 'CANCEL' && (
                    <p className="form-help" data-recovery-cancel-note="true">
                      “İptal adımına geç” seçildiğinde kalıcı iptal onay penceresi açılır
                      {reviewedJob.oneOffFollowUp ? ' ve bu ziyareti iptal edebilir veya yeniden planlayabilirsiniz.'
                        : isFollowUpVisit(reviewedJob) ? ' ve takip döngüsü sürekliliği (yeniden planlama veya döngüyü sonlandırma) istenir.'
                        : ' ve iptal nedeni istenir.'}
                    </p>
                  )}

                  {selectedDecision === 'MEETING_HELD' && (() => {
                    const acceptedAt = reviewedJob.workflowContext.lifecycle.acceptedAt;
                    let meetingHeldMinLocal: string | undefined;
                    if (acceptedAt) {
                      try {
                        meetingHeldMinLocal = isoInstantToLocalDateTimeCeilMinute(acceptedAt);
                      } catch {
                        meetingHeldMinLocal = undefined;
                      }
                    }
                    const remaining = NOTE_MAX_LENGTH - Array.from(meetingHeldNote.trim()).length;
                    return (
                      <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                        <div className="field-group">
                          <WheelDateTimeField
                            mode="datetime"
                            id={meetingHeldTimeId}
                            name="reportedMeetingAt"
                            value={meetingHeldLocal}
                            min={meetingHeldMinLocal}
                            max={meetingHeldMaxLocal}
                            onChange={(val) => {
                              setMeetingHeldLocal(val);
                              setErrors((prev) => ({ ...prev, meetingHeldAt: undefined }));
                              setSubmitError('');
                              clearIntentKey();
                            }}
                            required
                            disabled={formLocked}
                            invalid={Boolean(errors.meetingHeldAt)}
                            controlRef={meetingHeldTimeRef}
                            aria-describedby={errors.meetingHeldAt ? `${meetingHeldTimeId}-error` : undefined}
                            label="Görüşmenin yapıldığı zaman"
                          />
                          {errors.meetingHeldAt && (
                            <p id={`${meetingHeldTimeId}-error`} className="field-error" role="alert">
                              {errors.meetingHeldAt}
                            </p>
                          )}
                        </div>
                        <div className="field-group">
                          <label htmlFor={meetingHeldNoteId}>Not (isteğe bağlı)</label>
                          <textarea
                            ref={meetingHeldNoteRef}
                            id={meetingHeldNoteId}
                            name="meetingHeldNote"
                            rows={4}
                            value={meetingHeldNote}
                            aria-invalid={errors.meetingHeldNote ? true : undefined}
                            aria-describedby={[
                              `${meetingHeldNoteId}-help`,
                              errors.meetingHeldNote ? `${meetingHeldNoteId}-error` : null,
                            ].filter(Boolean).join(' ')}
                            onChange={(event) => {
                              setMeetingHeldNote(event.target.value);
                              setErrors((prev) => ({ ...prev, meetingHeldNote: undefined }));
                              setSubmitError('');
                              clearIntentKey();
                            }}
                          />
                          <span className="form-help" id={`${meetingHeldNoteId}-help`}>
                            İsteğe bağlı olarak yönetici beyanına not ekleyebilirsiniz. En fazla
                            {' '}{NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakter.
                          </span>
                          {counterState(remaining) !== 'hidden' && (
                            <ProgressiveCounter
                              remaining={remaining}
                              dataCounter="meeting-held-note"
                            >
                              {Math.max(0, remaining).toLocaleString('tr-TR')} karakter kaldı
                            </ProgressiveCounter>
                          )}
                          {errors.meetingHeldNote && (
                            <p id={`${meetingHeldNoteId}-error`} className="field-error" role="alert">
                              {errors.meetingHeldNote}
                            </p>
                          )}
                        </div>
                      </fieldset>
                    );
                  })()}

                  {selectedDecision === 'REJECT_CHANGE_REQUEST' && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <div className="field-group">
                        <label htmlFor={rejectNoteId}>Reddetme açıklaması</label>
                        <textarea
                          ref={rejectNoteRef}
                          id={rejectNoteId}
                          name="rejectNote"
                          rows={4}
                          value={rejectNote}
                          required
                          aria-invalid={errors.rejectNote ? true : undefined}
                          aria-describedby={[
                            `${rejectNoteId}-help`,
                            errors.rejectNote ? `${rejectNoteId}-error` : null,
                          ].filter(Boolean).join(' ')}
                          onChange={(event) => {
                            setRejectNote(event.target.value);
                            setErrors((prev) => ({ ...prev, rejectNote: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                        />
                        <span className="form-help" id={`${rejectNoteId}-help`}>
                          Personelin önerisinin neden reddedildiğini açıklayın. En fazla
                          {' '}{NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakter.
                        </span>
                        <ProgressiveCounter
                          remaining={NOTE_MAX_LENGTH - Array.from(rejectNote.trim()).length}
                          dataCounter="reject-note"
                        >
                          {Math.max(0, NOTE_MAX_LENGTH - Array.from(rejectNote.trim()).length).toLocaleString('tr-TR')} karakter kaldı
                        </ProgressiveCounter>
                        {errors.rejectNote && (
                          <p id={`${rejectNoteId}-error`} className="field-error" role="alert">
                            {errors.rejectNote}
                          </p>
                        )}
                      </div>
                    </fieldset>
                  )}

                  {selectedDecision === 'ACKNOWLEDGED_ONLY' && (
                    <fieldset className="manager-recovery-fieldset" disabled={formLocked}>
                      <div className="field-group">
                        <label htmlFor={ackNoteId}>Kapanış notu</label>
                        <textarea
                          ref={ackNoteRef}
                          id={ackNoteId}
                          name="acknowledgeNote"
                          rows={4}
                          value={acknowledgeNote}
                          required
                          aria-invalid={errors.acknowledgeNote ? true : undefined}
                          aria-describedby={[
                            `${ackNoteId}-help`,
                            errors.acknowledgeNote ? `${ackNoteId}-error` : null,
                          ].filter(Boolean).join(' ')}
                          onChange={(event) => {
                            setAcknowledgeNote(event.target.value);
                            setErrors((prev) => ({ ...prev, acknowledgeNote: undefined }));
                            setSubmitError('');
                            clearIntentKey();
                          }}
                        />
                        <span className="form-help" id={`${ackNoteId}-help`}>
                          Bu seçenek iş bilgilerini, planlanan zamanı, teslim son tarihini, atama teklifini ve mevcut gecikme sorumluluğunu değiştirmez; yalnızca talebi notunuzla birlikte kayda alıp kapatır. En fazla
                          {' '}{NOTE_MAX_LENGTH.toLocaleString('tr-TR')} karakter.
                        </span>
                        {counterState(NOTE_MAX_LENGTH - Array.from(acknowledgeNote.trim()).length) !== 'hidden' && (
                          <ProgressiveCounter
                            remaining={NOTE_MAX_LENGTH - Array.from(acknowledgeNote.trim()).length}
                            dataCounter="ack-note"
                          >
                            {Math.max(0, NOTE_MAX_LENGTH - Array.from(acknowledgeNote.trim()).length).toLocaleString('tr-TR')} karakter kaldı
                          </ProgressiveCounter>
                        )}
                        {errors.acknowledgeNote && (
                          <p id={`${ackNoteId}-error`} className="field-error" role="alert">
                            {errors.acknowledgeNote}
                          </p>
                        )}
                      </div>
                    </fieldset>
                  )}
                </div>
              )}

              {!blocked && !waitingForConfirmation && !recoveryReserved && !outcomeActive && (!hasRecoveryChoice || displayDecision !== null) && (
                <section
                  className={`manager-recovery-preview manager-recovery-preview--${preview.tone}`}
                  aria-label="İşlem sonucu önizlemesi"
                  data-recovery-preview={displayDecision ?? 'NONE'}
                >
                  <h3>İşlem sonucu</h3>
                  <p className="manager-recovery-preview-summary">{preview.summary}</p>
                  {preview.effects.length > 0 && (
                    <ul className="manager-recovery-preview-list">
                      {preview.effects.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                  {preview.nonEffects.length > 0 && (
                    <div className="manager-recovery-preview-unchanged">
                      <strong>Değişmeyenler</strong>
                      <ul className="manager-recovery-preview-list">
                        {preview.nonEffects.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {preview.offerOutcome && (
                    <p className="form-help">
                      <strong>Atama teklifi:</strong> {preview.offerOutcome}
                    </p>
                  )}
                  {preview.requestDisposition && (
                    <p className="form-help">
                      <strong>Personel talebi:</strong> {preview.requestDisposition}
                    </p>
                  )}
                </section>
              )}

              {(submitError || stale) && (
                <div
                  ref={errorSummaryRef}
                  className="field-error manager-recovery-error-summary"
                  role="alert"
                  tabIndex={-1}
                  data-recovery-submit-error="true"
                >
                  <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
                  <span>{stale ? STALE_MESSAGE : submitError}</span>
                </div>
              )}

              {!blocked && adopted && (
                <p className="field-status" role="status" data-recovery-adopted="true">
                  {ADOPTED_MESSAGE}
                </p>
              )}
              {!blocked && decisionRemovedNotice && (
                <p className="field-error" role="alert" data-recovery-adopted-decision-removed="true">
                  {DECISION_REMOVED_MESSAGE}
                </p>
              )}
              {!blocked && adoptConflicts.length > 0 && (
                <div className="manager-recovery-unavailable" data-recovery-adopt-conflicts="true">
                  <p className="form-help">{ADOPT_CONFLICTS_TITLE}</p>
                  <ul className="manager-recovery-preview-list">
                    {adoptConflicts.map((label) => (
                      <li key={label}>{label}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {(!editingReview || blocked) && <div className="manager-recovery-footer review-buttons review-buttons--dom-order">
            <button
              className="secondary-button"
              type="button"
              disabled={pending || refreshing}
              onClick={dismissDrawer}
            >
              Vazgeç
            </button>
            {blocked ? (
              <button
                className="primary-button compact-button"
                type="button"
                disabled={refreshing || pending}
                onClick={() => void refreshFromConflict()}
              >
                {refreshing ? 'Yükleniyor…' : 'En güncel bilgileri yükle'}
              </button>
            ) : (
              <button
                ref={submitBtnRef}
                className={
                  displayDecision === 'CANCEL'
                    ? 'destructive-button compact-button'
                    : 'primary-button compact-button'
                }
                type="submit"
                disabled={
                  pending
                  || disabled
                  || waitingForConfirmation
                  || submitBlockedByLookup
                  || canonicalBlocked
                  || review.refreshing || reviewUnavailable
                  || (!outcomeActive && decisionRemovedNotice)
                  || (selectedDecision !== null && !selectedDecisionEligible)
                }
                data-recovery-submit="true"
              >
                {pending && <SignalGlyph name="clock" className="detail-feedback-icon" size={16} />}
                {pending
                  ? 'Kaydediliyor…'
                  : canonicalPending || review.refreshing
                    ? 'Güncel bilgiler yükleniyor…'
                    : outcomeActive || (hasRecoveryChoice && displayDecision === null) ? 'Seçimi incele'
                    : submitButtonLabel(displayDecision, canOptInCorrectClosure && correctResolveCr)}
              </button>
            )}
          </div>}
        </form>
      </ResponsiveFormDrawer>

      <ReasonDialog
        open={panel === 'correct-resolve'}
        title="Talebi “Düzeltildi” olarak kapat"
        description="Düzenlenen iş bilgileri kaydedilecek ve personelin “Diğer” talebi yazdığınız açıklama ile “Düzeltildi” olarak kapatılacak."
        details={[
          `Nitelikli değişiklik: ${correctEligibility.qualifyingFields.join(', ')}`,
          'Yönetici onayı: Bu düzenlemenin personelin talebini karşıladığını onaylıyorsunuz.',
        ]}
        reasonLabel="Düzeltme açıklaması"
        helperText="Bu düzenlemenin personelin talebini nasıl karşıladığını açıklayın (1–2.000 karakter)."
        requiredMessage="Talebi “Düzeltildi” olarak kapatmak için açıklama notu zorunludur."
        confirmLabel="Kaydet ve talebi kapat"
        cancelLabel="Düzenlemeye dön"
        maxLength={NOTE_MAX_LENGTH}
        required
        pending={pending}
        pendingLabel="Kaydediliyor…"
        confirmDisabled={blocked || disabled || review.refreshing}
        externalError={panel === 'correct-resolve' ? submitError : null}
        onReasonChange={() => setSubmitError('')}
        returnFocusRef={triggerRef}
        onCancel={() => {
          setSubmitError('');
          setPanel('recovery');
        }}
        onConfirm={(note) => {
          void runCorrect(note);
        }}
      />

      <ReasonDialog
        open={panel === 'reason'}
        title="Tarih değişikliği gerekçesi"
        description="Yeni plan açık gecikmeyi sonlandırıyor. Kayda eklenecek gerekçeyi yazın."
        reasonLabel="Gerekçe"
        requiredMessage={REASON_REQUIRED_MESSAGE}
        confirmLabel="Devret ve planla"
        confirmDisabled={blocked || disabled || review.refreshing || waitingForConfirmation}
        cancelLabel="Plana dön"
        maxLength={500}
        required
        pending={pending}
        pendingLabel="Kaydediliyor…"
        externalError={submitError}
        returnFocusRef={triggerRef}
        onCancel={() => {
          setSubmitError('');
          setPanel('recovery');
        }}
        onConfirm={(nextReason) => {
          void runTransfer(nextReason, acknowledgement);
        }}
      />

      <PastStartAcknowledgementDrawer
        open={panel === 'acknowledgement'}
        description={
          ackOriginDecision === 'REOFFER'
            ? 'Planlanan başlangıç saati geçti. Yeni teklifi açmadan önce müşterinin güncel durumunu onaylayın.'
            : 'Planlanan başlangıç saati geçti. Değişikliği kaydetmek için müşterinin güncel durumunu onaylayın.'
        }
        pending={pending}
        error={submitError}
        onShiftToFuture={
          ackOriginDecision === 'RESCHEDULE' || ackOriginDecision === 'REASSIGN_AND_RESCHEDULE'
            ? () => {
                const futureVal = defaultScheduledLocalValue(new Date());
                if (ackOriginDecision === 'RESCHEDULE') {
                  setRescheduleLocal(futureVal);
                } else {
                  setTransferLocal(futureVal);
                }
                setAcknowledgement(undefined);
                setSubmitError('');
                setPanel('recovery');
              }
            : undefined
        }
        shiftToFutureLabel="Saati şimdiye / geleceğe al"
        returnFocusRef={triggerRef}
        onDismiss={() => {
          setAcknowledgement(undefined);
          setSubmitError('');
          setPanel('recovery');
        }}
        onConfirm={handlePastStartConfirm}
      />

      <ReasonDialog
        open={panel === 'cancel-confirm'}
        title={retry ? 'İptal sonucunu doğrula' : 'İşi iptal et'}
        description={retry ? (job.status === 'CANCELLED'
          ? 'İş iptal edilmiş. Gönderdiğiniz isteğin sonucunu kontrol edebilirsiniz.'
          : 'İptal yanıtı alınamadı. Sonucu doğruladığınızda iptal kaydedilmemişse aynı bilgilerle tamamlanır.') :
          cancelContinuity?.draft.decision === 'RESCHEDULE'
            ? 'İptal edilen iş yeniden açılamaz; seçtiğiniz zamana yeni bir takip ziyareti oluşturulur. İptal nedenini iş geçmişine ekleyin.'
            : 'İptal edilen iş yeniden açılamaz.\nİptal nedenini iş geçmişine ekleyin.'
        }
        reasonLabel="İptal nedeni"
        details={retry ? [cancellationSummary(retry.input.followUpContinuity)] : undefined}
        lockedReason={retry?.input.cancelReason}
        cancelLabel={retry ? 'Kapat' : undefined}
        confirmLabel={retry ? 'Sonucu doğrula' :
          cancelContinuity?.draft.decision === 'RESCHEDULE'
            ? 'İptal et ve yeniden planla'
            : cancelContinuity?.draft.decision === 'END_CYCLE'
              ? 'İptal et ve döngüyü sonlandır'
              : 'İşi iptal et'
        }
        maxLength={2000}
        required={!retry}
        destructive
        pending={pending}
        pendingLabel={retry ? 'Doğrulanıyor…' : 'Kaydediliyor…'}
        prelude={
          !retry && cancelContinuity ? (
            <fieldset disabled={pending}>
              <FollowUpCancelContinuitySection
                draft={cancelContinuity.draft}
                inlineError={cancelContinuity.inlineError}
                onChange={(patch) =>
                  setCancelContinuity((current) =>
                    current
                      ? { draft: { ...current.draft, ...patch }, inlineError: null }
                      : current,
                  )
                }
              />
            </fieldset>
          ) : undefined
        }
        validatePrelude={
          !retry && cancelContinuity
            ? () => {
                const resolved = resolveCancelContinuity(cancelContinuity.draft);
                if ('error' in resolved) {
                  setCancelContinuity({ ...cancelContinuity, inlineError: resolved.error });
                  return resolved.error;
                }
                return null;
              }
            : undefined
        }
        confirmDisabled={cancelConfirmationBlocked}
        externalError={panel === 'cancel-confirm' ? (stale && !retry ? STALE_MESSAGE : submitError) : null}
        returnFocusRef={triggerRef}
        onCancel={() => {
          if (retry) {
            setPanel('closed');
            onClose();
            if (job.status !== 'CANCELLED') onUnknownOutcome('İptal sonucu alınamadı. Güncel işi kontrol edin.');
            return;
          }
          setSubmitError('');
          setPanel('recovery');
        }}
        onConfirm={(cancelReason) => {
          void runCancel(cancelReason);
        }}
      />
    </>
  );
}
