import { InlineAvatar } from './ui/InlineAvatar';
import { SessionReadError } from './ui/SessionReadError';
import { CallbackSummary, FieldVerification, FieldVerificationAudit, useFieldVerification, type FieldVerificationInput } from './jobs/FieldVerification';
import { canReadOutcome, OutcomeReview, useOutcomeReview, type OutcomeReviewProps } from './jobs/OutcomeReview';
import { SaleCorrectionSection } from './jobs/SaleCorrection';
import { getSaleDetails, type SaleDetails } from './jobs/sale-api';
import { RelatedSalesSection, SaleDetailsSection } from './jobs/SaleDetails';
import {
  SalePairContextPanel,
  SalePairGuidanceNotice,
  VisitPairApproveNote,
  VisitPairLifecycleNote,
  VisitPairSubmitNote,
} from './jobs/SalePairPanels';
import { useVisitPairSale } from './jobs/useVisitPairSale';
import { DeliveryProvenanceLine, SaleDeliverySection } from './jobs/SaleDeliveryLinks';
import {
  buildSaleDeliveryRequest,
  createSaleDeliveryDraft,
  hasSaleDeliveryErrors,
  mapSaleDeliveryServerError,
  type SaleDeliveryDraft,
  type SaleDeliveryErrors,
  type SaleDeliverySource,
} from './jobs/sale-approval-delivery';
import {
  approvalCompletesSale,
  visitSubmitPairBlockers,
  coordinatedSaleVersion,
  lifecycleMovesSale,
  pairConflictGuidance,
  pairManagedSaleCommand,
  pairRedirectGuidance,
  pairSuccessSuffix,
  salePairRedirectFrom,
  salePairStateConflictFrom,
  redirectMatchesVisit,
  type SalePairRedirectCode,
  type SalePairGuidance,
} from './jobs/sale-pair';
import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type FormEvent, type ReactNode, type Ref,
} from 'react';

import { ApiError, getCurrentUser, type CurrentUser } from './services/api';
import type { AssigneeSyncHint } from './services/messaging-api';
import { markNotificationsReadByEntity } from './services/notifications-api';
import {
  acceptJobCard, approveJobCard, cancelJobCard, declineAssignment, releaseAssignment,
  getFollowUpSuggestion, getJobCard,
  getMeetingDetails, getDeclaredMeeting, listDeliveryItems,
  invalidateJobCard,
  patchDeliveryItem, patchJobCard, patchMeetingDetails, saveVisitTime, getVisitTime, readVisitTimeReceipt, isVisitTimeAccessDenied,
  pastStartAcknowledgementPayload,
  recordPastMeeting,
  requestJobCardRevision, resumeJobCard, startJobCard, submitJobCardForApproval,
  withdrawJobCardFromApproval,
  type ApproveDeliveryInput, type ApproveFollowUpInput, type AssignmentReasonCode, type AssignmentSuggestedSolution, type CustomerScheduleEvaluation,
  type DeliveryItem, type FollowUpProposalInput,
  type FollowUpCancelContinuity,
  type FollowUpProposalOrigin, type JobCard, type LifecycleCommand, type MeetingDetails,
  type JobCardInvalidationInput, type LinkedDelivery,
  type PastStartAcknowledgement,
  type PatchJobCardInput, type MeetingWrite, type RelatedName,
  type StartJobCardInput,
  type AvailableSlot,
  buildStaffFollowUpProposalInput,
  isAutoSchedulableFollowUpType,
} from './jobs/jobs-api';
import { listCalendarAssignees } from './services/calendar-api';
import {
  captureActionLocation,
  type ActionLocationCapture,
  type StartLocationCapture,
} from './jobs/start-location-capture';
import {
  deriveJobWorkflowPresentation,
  hasWithdrawnDeliveryOffer,
  isFollowUpVisit,
  requiresMandatoryFollowUpProposal,
  requirementLabels,
  type JobWorkflowPresentation,
  type RecordEditPresentation,
  type ScheduleEditPresentation,
  type TransitionPresentation,
} from './jobs/job-workflow-presentation';
import {
  CANONICAL_DURATION_MINUTES,
  defaultCorrectionDueLocalValue,
  currentDeliveryMinute,
  repeatedDeliveryInstants,
  defaultScheduledLocalValue,
  isoInstantToLocalDateTime,
  localDateTimeToIso,
} from './jobs/scheduling';
import { ScheduleQuickControls } from './jobs/ScheduleQuickControls';
import { hasOriginalSubmissionDeadline, formatCorrectionDueAt } from './jobs/overdue-correction';
import { apiFieldError } from './jobs/api-field-error';
import type { RevisionCorrectionDraft } from './jobs/RevisionCorrectionDueField';
import { hasValidPlannedIntervalForStart, plannedIntervalShape } from './jobs/job-schedule-integrity';
import { ResultState } from './ui/antd/ResultState';
import { SignalGlyph } from './ui/signal-icons';
import { WheelDateTimeField } from './ui/WheelDateTimeField';
import { formatWheelDisplay } from './ui/wheel-datetime';
import { JobApprovalReviewPanel } from './jobs/JobApprovalReviewPanel';
import { JobDecisionPanel, type SubmitGatePresentation } from './jobs/JobDecisionPanel';
import { samePathname, useUnsavedChanges } from './navigation/unsaved-changes';
import { deriveMeetingSubmitGate, type MeetingSubmitGate } from './jobs/meeting-submit-gate';
import { PastMeetingPendingBadge } from './jobs/PastMeetingPendingBadge';
import { PastMeetingRecordDrawer } from './jobs/PastMeetingRecordDrawer';
import {
  CurrentResponsibilityPanel,
  RequirementsChecklist,
  RequirementsReadySummary,
  RevisionLoopPanel,
  TerminalJobBanner,
} from './jobs/JobWorkflowPanels';
import { meetingCancelTarget, useMeetingDecision } from './jobs/MeetingDecision';
import {
  DeclineReviewContext,
  JobWorkflowDialog,
  type JobWorkflowDialogKind,
} from './jobs/JobWorkflowDialog';
import {
  EMPTY_FOLLOW_UP_CANCEL_CONTINUITY, resolveCancelContinuity,
  type FollowUpCancelContinuityDraft,
} from './jobs/FollowUpCancelContinuitySection';
import {
  type FollowUpDraft,
} from './jobs/FollowUpProposalSection';
import { CustomerCompletenessAction } from './jobs/CustomerCompletenessAction';
import { SalesMeetingEditForm } from './jobs/SalesMeetingEditForm';
import { DeliveryAssigneeEditForm } from './jobs/DeliveryAssigneeEditForm';
import { GeneralTaskEditForm, type GeneralTaskEditInput } from './jobs/GeneralTaskEditForm';
import { JobNotes } from './jobs/JobNotes';
import { JobTimeline } from './jobs/JobTimeline';
import { submitComparisonWarning } from './jobs/location-distance-format';
import {
  classifyDevice,
  readDeviceSignals,
  startLocationUnavailableAdvisory,
  submitLocationUnavailableGuidance,
} from './jobs/location-guidance';
import {
  OverdueIncidentHistorySection,
  SubmissionLatenessSection,
} from './jobs/SubmissionLateness';
import { EarlyStartAuthorizationSection } from './jobs/EarlyStartAuthorization';
import { ChangeRequestSection } from './jobs/ChangeRequests';
import { AssignmentTransferAction, type RenderAssignmentTransfer } from './jobs/AssignmentTransferForm';
import { ManagerRecoverySection, type RecoveryCancellation } from './jobs/ManagerRecoverySection';
import { formatRecoveryInstant } from './jobs/assignment-transfer-helpers';
import { isOlderRecoverySnapshot } from './jobs/manager-recovery-policy';
import {
  useRecoveryRiskBoundaryRefresh,
  type RecoveryRiskRefreshResult,
} from './jobs/recovery-risk-refresh';
import {
  AssignmentOfferSection,
  OpenAssignmentDeadline,
  EMPTY_ASSIGNMENT_REASON,
  SCHEDULE_EDITOR_OPEN_EVENT,
  hasManagementRecoveryOffer,
  type AssignmentReasonDraft,
} from './jobs/AssignmentOffer';
import { PastStartAcknowledgementDrawer, isPastStartAcknowledgementRequired } from './jobs/PastStartAcknowledgementDrawer';
import {
  assignmentWindowErrorMessage,
  isAssignmentWindowStaleError,
  structuredVersionConflictReason,
  versionConflictMessage,
} from './jobs/assignment-window-errors';
import { WeeklyReportDetail } from './jobs/WeeklyReportDetail';
import { useRealtimeInvalidation } from './realtime/RealtimeProvider';
import { jobEngagementLabel, jobCardStatusLabel, jobTypeLabels } from './jobs/job-labels';
import { JobConversationAction } from './jobs/JobConversationAction';
import {
  JobInvalidationAction,
  type JobInvalidationAttempt,
  type JobInvalidationMutationState,
} from './jobs/JobInvalidationAction';
import { useReassignmentConversationSync } from './jobs/useReassignmentConversationSync';
import { ReassignmentSyncPrompt } from './jobs/ReassignmentSyncPrompt';
import { CustomerScheduleNotice } from './jobs/CustomerScheduleNotice';
import { AvailableSlotsNotice } from './jobs/AvailableSlotsNotice';
import { useCustomerSchedulePreview } from './jobs/useCustomerSchedulePreview';
import { useAvailableSlotSearch } from './jobs/useAvailableSlotSearch';
import { PriorityChip } from './ui/PriorityChip';
import { StatusChip } from './ui/StatusChip';
import { PageHeader } from './ui/PageHeader';
import { formatCalendarDay } from './ui/calendar-date';
import { useSetRouteRuntimeLabel } from './shell/resolved-identity';
import { LoadingSkeleton } from './ui/antd/LoadingSkeleton';
import { RecordDescriptions, type RecordDescriptionItem } from './ui/antd/RecordDescriptions';
import { WorkflowSteps } from './ui/antd/WorkflowSteps';
import {
  FollowUpBadge,
  FollowUpBreadcrumb,
  FollowUpChildrenPanel,
  FollowUpCreateAction,
  FollowUpRecommendation,
  FollowUpSourcePanel,
  StaffFollowUpProposalNotice,
  SystemSelectedFollowUpNotice,
} from './jobs/FollowUpContinuity';
import { isAmbiguousMutationError, isDefinitiveMutationError } from './jobs/mutation-attempt-error';

type StaffCommand = 'start' | 'submit';
type DetailExecuteCommand = LifecycleCommand | 'RECORD_PAST_MEETING';
const PAST_MEETING_RECORD_RECEIPT = 'Geçmiş görüşme kaydedildi. Görüşme sonucunu kaydedip kontrole gönderin.';
type CommittedStaleNoticeState = { kind: 'committed' | 'unknown' | 'conflict'; message: string; operation?: 'staff-suggestion'; newerRecord?: boolean };
type CommandDependencies = {
  start: typeof startJobCard;
  submit: typeof submitJobCardForApproval;
  refresh: typeof getJobCard;
  createActionId: () => string;
};
const commandDependencies: CommandDependencies = {
  start: startJobCard, submit: submitJobCardForApproval, refresh: getJobCard,
  createActionId: () => crypto.randomUUID(),
};

export async function runStaffJobCommand(
  job: JobCard,
  command: StaffCommand,
  dependencies: CommandDependencies = commandDependencies,
  note = '',
  followUpProposal?: FollowUpProposalInput,
  meetingDetails?: MeetingDetails | null,
) {
  const input = { clientActionId: dependencies.createActionId(), expectedVersion: job.version };
  try {
    const updated = command === 'start'
      ? await dependencies.start(job.id, input)
      : await dependencies.submit(job.id, {
          ...input,
          note: note.trim(),
          ...(requiresMandatoryFollowUpProposal(job, meetingDetails) && followUpProposal
            ? { followUpProposal }
            : {}),
        });
    return { kind: 'success' as const, job: updated };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
      return { kind: 'conflict' as const, job: await dependencies.refresh(job.id) };
    }
    throw error;
  }
}

type ManagerCommand = 'approve' | 'revise';
type ManagerCommandDependencies = {
  approve: typeof approveJobCard;
  revise: typeof requestJobCardRevision;
  refresh: typeof getJobCard;
  createActionId: () => string;
};
const managerCommandDependencies: ManagerCommandDependencies = {
  approve: approveJobCard, revise: requestJobCardRevision, refresh: getJobCard,
  createActionId: () => crypto.randomUUID(),
};

export async function runManagerJobCommand(job: JobCard, command: ManagerCommand, revisionReason: string, dependencies: ManagerCommandDependencies = managerCommandDependencies) {
  const base = { clientActionId: dependencies.createActionId(), expectedVersion: job.version };
  try {
    const updated = command === 'approve'
      ? await dependencies.approve(job.id, revisionReason.trim()
        ? { ...base, note: revisionReason.trim() }
        : base)
      : await dependencies.revise(job.id, { ...base, revisionReason: revisionReason.trim() });
    return { kind: 'success' as const, job: updated };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
      return { kind: 'conflict' as const, job: await dependencies.refresh(job.id) };
    }
    throw error;
  }
}

export async function prepareMeetingEdit(
  job: JobCard & { type: 'SALES_MEETING' },
  clientActionId: string,
  withdraw: typeof withdrawJobCardFromApproval = withdrawJobCardFromApproval,
  /**
   * SALE-002 §4.5: a coordinated pair's withdraw must carry the linked sale's
   * version; an undefined value omits the field entirely.
   */
  expectedSaleVersion?: number,
) {
  if (job.status !== 'WAITING_APPROVAL') return job;
  return withdraw(job.id, {
    clientActionId,
    expectedVersion: job.version,
    ...(expectedSaleVersion === undefined ? {} : { expectedSaleVersion }),
  });
}

const purposeLabels = {
  SALE: 'Satış', SAMPLE: 'Numune', CONSIGNMENT: 'Konsinye', RETURN: 'İade', OTHER: 'Diğer',
} as const;

const WITHDRAW_EDIT_SUCCESS_MESSAGE = 'İş yönetici kontrolünden çıkarıldı ve yeniden düzenlemeye açıldı. '
  + 'Değişikliklerden sonra işi tekrar kontrole göndermeniz gerekir.';

function formatScheduledAt(value: string | null): string {
  if (!value) return 'Belirtilmedi';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

function formatScheduledInterval(startIso: string, endIso: string): ReactNode {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const sameLocalDay = start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate();
  const endTime = new Intl.DateTimeFormat('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(end);
  const minutes = Math.round((end.valueOf() - start.valueOf()) / 60_000);
  return (
    <span>
      <time dateTime={startIso}>{formatScheduledAt(startIso)}</time>
      {sameLocalDay ? `–${endTime}` : ` – ${formatScheduledAt(endIso)}`}
      {minutes > 0 ? ` (${minutes} dk)` : ''}
    </span>
  );
}

/** Compact planned-time summary: `Per 26 Kas · 13:00–13:30 (30 dk)`. */
function formatScheduleSummaryValue(job: JobCard): ReactNode {
  if (!job.scheduledAt) return 'Planlanmadı';
  const startDisplay = formatWheelDisplay(
    'datetime',
    isoInstantToLocalDateTime(job.scheduledAt),
  );
  if (!job.scheduledEndsAt) {
    return <time dateTime={job.scheduledAt}>{startDisplay}</time>;
  }
  const start = new Date(job.scheduledAt);
  const end = new Date(job.scheduledEndsAt);
  const sameLocalDay = start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate();
  const endDisplay = sameLocalDay
    ? new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(end)
    : formatWheelDisplay('datetime', isoInstantToLocalDateTime(job.scheduledEndsAt));
  const minutes = Math.round((end.valueOf() - start.valueOf()) / 60_000);
  return (
    <span>
      <time dateTime={job.scheduledAt}>{startDisplay}</time>
      {`–${endDisplay}`}
      {minutes > 0 && (
        <>{' '}<span className="job-schedule-summary-duration">({minutes} dk)</span></>
      )}
    </span>
  );
}

/**
 * Advisory SCHED-3 reason for the assigned STAFF viewer's START control.
 * Computed from raw canonical JobCard fields only. The backend remains
 * authoritative — a stale client can still receive SCHEDULED_INTERVAL_REQUIRED.
 */
function startScheduleBlockedReason(job: JobCard): string | null {
  if (hasValidPlannedIntervalForStart({
    type: job.type,
    scheduledAt: job.scheduledAt,
    scheduledEndsAt: job.scheduledEndsAt ?? null,
  })) return null;
  return 'İşi başlatmak için önce geçerli bir planlama yapın. '
    + 'Planlama bölümünden başlangıç saatini güncelleyin.';
}

function findTransition(
  presentation: JobWorkflowPresentation,
  command: LifecycleCommand,
): TransitionPresentation | undefined {
  if (presentation.primaryTransition?.command === command) {
    return presentation.primaryTransition;
  }
  return presentation.secondaryTransitions.find((entry) => entry.command === command);
}

function isManagementUser(user: CurrentUser): boolean {
  return user.role === 'MANAGER' || user.role === 'ADMIN';
}

/** Reads one server `fieldErrors` entry, falling back to the contract message. */
function deadlineFieldError(error: ApiError): string {
  return apiFieldError(
    error,
    'deadlineExtensionReason',
    'Gecikmeyi sonlandıran tarih değişikliği için gerekçe yazın.',
  );
}

/**
 * Narrow job-detail composition: the same 64rem gate as the shell. When the
 * environment has no `matchMedia` (server rendering, non-browser tests) this
 * falls back to the narrow composition, matching `useDesktopShell` in the
 * `WorkflowSteps` adapter.
 */
function useNarrowDetail(): boolean {
  const query = '(min-width: 64rem)';
  const [narrow, setNarrow] = useState(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? !window.matchMedia(query).matches
      : true
  ));

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setNarrow(!event.matches);
    setNarrow(!media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return narrow;
}

function formatDeliveredAt(value: string | null): string {
  if (!value) return 'Henüz kaydedilmedi';
  const date = new Date(value);
  const label = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  if (!repeatedDeliveryInstants(isoInstantToLocalDateTime(value))) return label;
  const offset = new Intl.DateTimeFormat('tr-TR', { timeZoneName: 'shortOffset' }).formatToParts(date)
    .find(part => part.type === 'timeZoneName')?.value;
  return offset ? label + ' (' + offset + ')' : label;
}

function formatOrganizationInstant(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(value));
}

function sameDeliveryMinute(left: string, right: string) {
  return Math.floor(Date.parse(left) / 60_000) === Math.floor(Date.parse(right) / 60_000);
}

function DeliveryItemActualTimeForm({
  item,
  pending,
  stale,
  onSave,
}: {
  item: DeliveryItem;
  pending: boolean;
  stale: boolean;
  onSave: (itemId: string, deliveredAt: string) => Promise<void>;
}) {
  const [localValue, setLocalValue] = useState(() => (
    item.deliveredAt ? isoInstantToLocalDateTime(item.deliveredAt) : ''
  ));
  const [instant, setInstant] = useState(item.deliveredAt);
  // Keep the exact saved seconds when reselecting the original occurrence.
  const choices = repeatedDeliveryInstants(localValue)?.map(time =>
    item.deliveredAt && sameDeliveryMinute(item.deliveredAt, time)
      ? item.deliveredAt : time);
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const canonicalKey = `${item.id}:${item.deliveredAt ?? ''}`;
  const lastKey = useRef(canonicalKey);
  // UI-GUARD-001 phase 5: a changed delivered-at time exists only in this
  // field until saved. The record is the job (pathname).
  const savedLocal = item.deliveredAt ? isoInstantToLocalDateTime(item.deliveredAt) : '';
  const actualTimeEdited = localValue !== savedLocal || Boolean(choices && !instant)
    || Boolean(instant && item.deliveredAt && Date.parse(instant) !== Date.parse(item.deliveredAt));
  useUnsavedChanges(
    actualTimeEdited ? (pending ? 'saving' : 'dirty') : null,
    'Gerçekleşen teslim zamanı',
    { sameRecord: samePathname },
  );

  useEffect(() => {
    if (lastKey.current === canonicalKey) return;
    lastKey.current = canonicalKey;
    setLocalValue(item.deliveredAt ? isoInstantToLocalDateTime(item.deliveredAt) : '');
    setInstant(item.deliveredAt);
    setFieldError('');
    setSubmitError('');
  }, [canonicalKey, item.deliveredAt]);

  const disabled = pending || stale;
  function fillNow() {
    if (disabled) return;
    const now = currentDeliveryMinute();
    setLocalValue(isoInstantToLocalDateTime(now));
    setInstant(item.deliveredAt && sameDeliveryMinute(item.deliveredAt, now)
      ? item.deliveredAt : now);
    setFieldError('');
    setSubmitError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || (item.deliveredAt && !actualTimeEdited)) return;
    if (choices && !instant) {
      setFieldError('Teslimin hangi saatte gerçekleştiğini seçin.');
      return;
    }
    setSubmitError('');
    if (!localValue.trim()) {
      setFieldError('Gerçekleşen teslim zamanını seçin.');
      return;
    }
    setFieldError('');
    try {
      const deliveredAt = instant ?? localDateTimeToIso(localValue);
      if (!instant && isoInstantToLocalDateTime(deliveredAt) !== localValue) {
        setFieldError('Saat değişikliği nedeniyle bu saat geçerli değil. Başka bir saat seçin.');
        return;
      }
      await onSave(item.id, deliveredAt);
    } catch (caught) {
      setSubmitError(
        caught instanceof Error ? caught.message : 'Gerçekleşen teslim zamanı kaydedilemedi.',
      );
    }
  }

  const fieldId = `delivery-actual-at-${item.id}`;
  return (
    <form className="delivery-actual-time-form" tabIndex={-1} aria-label={item.productNameSnapshot} onSubmit={submit} noValidate>
      <p className="field-hint">
        {item.deliveredAt
          ? `Kaydedildi: ${formatDeliveredAt(item.deliveredAt)}`
          : 'Teslim zamanı kaydedilmedi'}
      </p>
      <div className="field-group">
        <label htmlFor={fieldId}>Gerçekleşen teslim zamanı</label>
        <div className="meeting-actual-at-row">
          <WheelDateTimeField
            mode="datetime"
            id={fieldId}
            name="deliveredAt"
            value={localValue}
            onChange={(value) => {
              if (value === localValue) return;
              setLocalValue(value);
              setInstant(null);
              setFieldError('');
              setSubmitError('');
            }}
            required
            disabled={disabled}
            invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? `${fieldId}-error` : undefined}
            ariaLabel="Gerçekleşen teslim zamanı"
          />
          <button
            className="secondary-button compact-button"
            type="button"
            disabled={disabled}
            onClick={fillNow}
          >
            Şimdi
          </button>
        </div>
        {choices && <div className="field-group" role="group" aria-label="Teslim saati seçimi">
          <p className="field-hint">Saatler geri alındığı için bu saat iki kez yaşandı.</p>
          <div className="review-buttons inline-form-actions">
            {choices.map((time, index) => <button key={time} className="secondary-button" type="button"
              disabled={disabled} aria-pressed={!!instant && sameDeliveryMinute(instant, time)}
              onClick={() => { setInstant(time); setFieldError(''); setSubmitError(''); }}>
              {index === 0 ? 'İlk' : 'İkinci'} {new Date(time).toLocaleTimeString('tr-TR', {
                hour: '2-digit', minute: '2-digit', timeZoneName: 'shortOffset',
              })}
            </button>)}
          </div>
        </div>}
        {fieldError && <span id={`${fieldId}-error`} className="field-error">{fieldError}</span>}
      </div>
      {submitError && <p className="field-error" role="alert">{submitError}</p>}
      <div className="review-buttons inline-form-actions">
        <button className="secondary-button" type="submit" disabled={disabled || Boolean(item.deliveredAt && !actualTimeEdited)}>
          {pending ? 'Kaydediliyor…' : 'Gerçekleşen teslim zamanını kaydet'}
        </button>
      </div>
    </form>
  );
}

type DeadlineChangeOptions = {
  /** OVR-5 §4.5: management reason for a deadline change that may end lateness. */
  deadlineExtensionReason?: string;
  /** OVR-5 §4.11: resolve the job's open change request in the same patch. */
  changeRequestResolution?: { changeRequestId: string; resolution: 'RESCHEDULED' };
};

function JobScheduleEditForm({
  job,
  scheduleEdit,
  pending,
  user,
  deadlineExtensionError = null,
  scheduleShiftSignal,
  scheduleCommit,
  onEditingChange,
  onRequestChange,
  onSave,
}: {
  job: JobCard;
  scheduleEdit: ScheduleEditPresentation;
  pending: boolean;
  user: CurrentUser;
  /** OVR-5 §5.4: server field error after 400 DEADLINE_EXTENSION_REASON_REQUIRED. */
  deadlineExtensionError?: string | null;
  scheduleShiftSignal?: number;
  /** Server value from a confirmed schedule write, even if the re-read failed. */
  scheduleCommit?: { scheduledAt: string | null } | null;
  onEditingChange?: (open: boolean) => void;
  onRequestChange?: () => void;
  onSave?: (
    scheduledAt: string | null,
    scheduledEndsAt?: string | null,
    overrideReason?: string | null,
    deadlineChange?: DeadlineChangeOptions,
  ) => Promise<void> | void;
}) {
  const intervalJob = job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY';
  const intervalJobType: 'SALES_MEETING' | 'PRODUCT_DELIVERY' = intervalJob
    ? job.type as 'SALES_MEETING' | 'PRODUCT_DELIVERY'
    : 'SALES_MEETING';
  const managementUser = user.role !== 'STAFF';
  const hasOpenOverdueIncident = job.hasOpenOverdueIncident === true;
  const customerTimeLocked = !managementUser
    && job.assignmentOffer != null
    && (job.status === 'NEW' || job.status === 'ACCEPTED');
  const overdueLocked = !managementUser && hasOpenOverdueIncident;
  const scheduleLocked = customerTimeLocked || overdueLocked;
  // JOB-010: saving a planned time in the acceptance window withdraws the
  // current offer and opens a new one for the same Staff member.
  const assignmentOfferHint = managementUser
    && job.assignmentOffer != null
    && job.status === 'NEW';
  const canonicalStart = job.scheduledAt ? isoInstantToLocalDateTime(job.scheduledAt) : '';
  const [localValue, setLocalValue] = useState(canonicalStart);
  const [draftRefresh, setDraftRefresh] = useState<{
    previousStart: string;
    canonicalStart: string;
  } | 'updated' | null>(null);
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => {
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);

  /** Focus is restored only after the target branch has rendered. */
  const [focusTarget, setFocusTarget] = useState<'editor' | 'summary' | null>(null);
  const changeButtonRef = useRef<HTMLButtonElement>(null);
  const [fieldError, setFieldError] = useState('');
  const [submitError, setSubmitError] = useState('');
  // OVR-5 §5.4: the reason surface appears with open lateness, or after the
  // server answered DEADLINE_EXTENSION_REASON_REQUIRED (the scanner may not
  // have ticked when the page loaded). Entered values are kept on failure.
  const [reason, setReason] = useState('');
  const [reasonVisible, setReasonVisible] = useState(managementUser && hasOpenOverdueIncident);
  const [reasonError, setReasonError] = useState('');
  // OVR-5 §4.11: checked by default; only sent when a deadline field changed.
  const [resolveChangeRequest, setResolveChangeRequest] = useState(true);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const submitErrorRef = useRef<HTMLParagraphElement>(null);
  const canonicalKey = `${job.id}:${job.version}:${job.scheduledAt ?? ''}:${job.scheduledEndsAt ?? ''}:${job.changeRequest?.id ?? ''}`;
  const draftBasis = useRef({ key: canonicalKey, start: canonicalStart });
  // UI-GUARD-001 phase 5: a changed planned time or deadline reason exists
  // only in the open editor until saved. The record is the job (pathname).
  const scheduleEdited = editing && (localValue !== canonicalStart || reason.trim() !== '');
  useUnsavedChanges(
    scheduleEdited ? (pending ? 'saving' : 'dirty') : null,
    'Planlanan zaman',
    { sameRecord: samePathname },
  );
  const lastScheduleCommit = useRef(scheduleCommit);
  const lastShiftSignalRef = useRef(0);

  useEffect(() => {
    if (managementUser && hasOpenOverdueIncident) setReasonVisible(true);
  }, [hasOpenOverdueIncident, managementUser]);

  useEffect(() => {
    if (!deadlineExtensionError) return;
    setReasonVisible(true);
    setReasonError(deadlineExtensionError);
  }, [deadlineExtensionError]);

  useEffect(() => {
    if (scheduleShiftSignal === undefined || scheduleShiftSignal <= 0) {
      lastShiftSignalRef.current = 0;
      return;
    }
    if (scheduleShiftSignal !== lastShiftSignalRef.current) {
      lastShiftSignalRef.current = scheduleShiftSignal;
      setEditing(true);
      setLocalValue(defaultScheduledLocalValue(new Date()));
      setFieldError('');
      setSubmitError('');
    }
  }, [scheduleShiftSignal]);

  // Change-request and assignment-offer "new time" guidance opens this editor
  // even while it is collapsed.
  useEffect(() => {
    const open = () => {
      setEditing(true);
      setFocusTarget('editor');
    };
    document.addEventListener(SCHEDULE_EDITOR_OPEN_EVENT, open);
    return () => document.removeEventListener(SCHEDULE_EDITOR_OPEN_EVENT, open);
  }, []);

  useEffect(() => {
    if (focusTarget === 'editor' && editing) {
      const target = document.getElementById('job-scheduled-at');
      const targetDisabled = target === null
        || target.matches(':disabled')
        || target.getAttribute('aria-disabled') === 'true';
      if (!targetDisabled) {
        target.scrollIntoView?.({ block: 'center' });
        target.focus({ preventScroll: true });
      } else {
        // A locked planned time cannot take focus. Land on the enabled
        // change-request action, or the editor heading when there is none.
        const requestChange = document.getElementById('job-schedule-request-change');
        const fallback = requestChange !== null && !requestChange.matches(':disabled')
          ? requestChange
          : document.getElementById('job-schedule-edit-title');
        fallback?.scrollIntoView?.({ block: 'center' });
        fallback?.focus({ preventScroll: true });
      }
      setFocusTarget(null);
      return;
    }
    if (focusTarget === 'summary' && !editing) {
      changeButtonRef.current?.focus();
      setFocusTarget(null);
    }
  }, [editing, focusTarget]);

  // OVR-5b visual review: while this form is open the invalid reason field owns
  // focus on its client or server error, then the inline patch error does; the
  // page feedback stays informational.
  useEffect(() => {
    if (reasonError) reasonRef.current?.focus();
    else if (submitError) submitErrorRef.current?.focus();
  }, [reasonError, submitError]);

  const { evaluation, previewing } = useCustomerSchedulePreview({
    engagementKind: job.engagementKind,
    type: job.type,
    customerId: job.customerId,
    scheduledLocal: localValue,
    jobCardId: job.id,
    // Staff receive the server's role-projected evaluation; only a locked
    // planned time has nothing to preview.
    enabled: !scheduleLocked && (job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY'),
  });
  const availableSlotSearch = useAvailableSlotSearch({
    type: intervalJobType,
    customerId: job.customerId,
    assignedTo: job.assignedTo,
    scheduledStartLocal: localValue,
    jobCardId: job.id,
    enabled: intervalJob,
  });

  function useAvailableSlot(slot: AvailableSlot) {
    // OVR-5 §5.4 / JOB-010: Staff cannot move a locked planned time; the
    // disabled input must not change through the slot list.
    if (scheduleLocked) return;
    setLocalValue(isoInstantToLocalDateTime(slot.startsAt));
    setFieldError('');
    setSubmitError('');
  }

  // Rebase before the refreshed form can accept input or a new confirmation.
  useLayoutEffect(() => {
    const committed = scheduleCommit != null && lastScheduleCommit.current !== scheduleCommit;
    lastScheduleCommit.current = scheduleCommit;
    const previous = draftBasis.current;
    if (!committed && previous.key === canonicalKey) return;

    const nextStart = committed
      ? (scheduleCommit.scheduledAt ? isoInstantToLocalDateTime(scheduleCommit.scheduledAt) : '')
      : canonicalStart;
    draftBasis.current = { key: canonicalKey, start: nextStart };
    if (committed || !editing) {
      setLocalValue(nextStart);
      setDraftRefresh(null);
      setFieldError('');
      setSubmitError('');
      setReason('');
      setReasonError('');
      setResolveChangeRequest(true);
    } else {
      // A read updates the job's permissions and facts immediately. Only
      // untouched schedule fields follow the read. Reasons and choices are
      // user-owned until a confirmed save or an explicit discard.
      if (localValue === previous.start) {
        setLocalValue(nextStart);
        setDraftRefresh('updated');
      } else if (nextStart !== previous.start && localValue !== nextStart) {
        setDraftRefresh({ previousStart: previous.start, canonicalStart: nextStart });
      } else {
        setDraftRefresh((current) => current ?? 'updated');
      }
    }
  }, [canonicalKey, canonicalStart, editing, localValue, scheduleCommit]);

  const deadlineChanged = localValue.trim() !== canonicalStart;
  // OVR-5 §5.4: the reason only matters when the planned time actually moves
  // and the job carries open lateness (or the server demanded it on submit).
  const reasonFieldVisible = managementUser && reasonVisible && deadlineChanged;

  function deadlineChangeOptions(): DeadlineChangeOptions | undefined {
    const trimmedReason = reasonFieldVisible ? reason.trim() : '';
    const resolution = managementUser && resolveChangeRequest && deadlineChanged && job.changeRequest
      ? {
          changeRequestId: job.changeRequest.id,
          resolution: 'RESCHEDULED' as const,
        }
      : undefined;
    if (!trimmedReason && !resolution) return undefined;
    return {
      ...(trimmedReason ? { deadlineExtensionReason: trimmedReason } : {}),
      ...(resolution ? { changeRequestResolution: resolution } : {}),
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !onSave || scheduleLocked) return;
    setSubmitError('');
    if (reasonFieldVisible && !reason.trim()) {
      setReasonError('Gecikmeyi sonlandıran tarih değişikliği için gerekçe yazın.');
      return;
    }
    setReasonError('');
    if (!localValue.trim()) {
      if (!scheduleEdit.optional) {
        setFieldError(`${scheduleEdit.label} seçin.`);
        return;
      }
      setFieldError('');
      try {
        const options = deadlineChangeOptions();
        if (options) await onSave(null, null, undefined, options);
        else await onSave(null, null, undefined);
      } catch (caught) {
        setSubmitError(caught instanceof Error ? caught.message : 'Planlanan zaman kaydedilemedi.');
      }
      return;
    }
    setFieldError('');
    try {
      const options = deadlineChangeOptions();
      if (options) await onSave(localDateTimeToIso(localValue), undefined, undefined, options);
      else await onSave(localDateTimeToIso(localValue), undefined, undefined);
    } catch (caught) {
      setSubmitError(caught instanceof Error ? caught.message : 'Planlanan zaman kaydedilemedi.');
    }
  }

  function cancelEdit() {
    draftBasis.current = { key: canonicalKey, start: canonicalStart };
    setLocalValue(canonicalStart);
    setDraftRefresh(null);
    setFieldError('');
    setSubmitError('');
    setReason('');
    setReasonError('');
    setResolveChangeRequest(true);
    setEditing(false);
    setFocusTarget('summary');
  }

  if (!editing) {
    return (
      <section
        className="job-schedule-edit job-schedule-edit--summary surface-flat"
        aria-labelledby="job-schedule-summary-label"
        data-job-schedule-summary="true"
      >
        <div className="job-schedule-summary">
          <div className="job-schedule-summary-text">
            <h2 id="job-schedule-summary-label" className="job-schedule-summary-label">
              {scheduleEdit.label}
            </h2>
            <span className="job-schedule-summary-value">
              {formatScheduleSummaryValue(job)}
            </span>
          </div>
          <button
            ref={changeButtonRef}
            className="secondary-button job-schedule-summary-change"
            type="button"
            onClick={() => {
              setEditing(true);
              setFocusTarget('editor');
            }}
          >
            Değiştir
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="job-schedule-edit surface-flat" aria-labelledby="job-schedule-edit-title">
      <h2 id="job-schedule-edit-title" tabIndex={-1}>Planlanan zamanı düzenle</h2>
      <form onSubmit={submit} noValidate>
        <div className="field-group">
          <WheelDateTimeField
            mode="datetime"
            id="job-scheduled-at"
            name="scheduledAt"
            value={localValue}
            onChange={(value) => {
              setLocalValue(value);
              setFieldError('');
              setSubmitError('');
            }}
            required={!scheduleEdit.optional}
            disabled={pending || scheduleLocked}
            invalid={Boolean(fieldError)}
            aria-describedby={[
              fieldError ? 'job-scheduled-at-error' : null,
              customerTimeLocked
                ? 'job-scheduled-at-customer-time-hint'
                : overdueLocked
                  ? 'job-scheduled-at-lateness-hint'
                  : null,
              assignmentOfferHint ? 'job-scheduled-at-offer-hint' : null,
            ].filter(Boolean).join(' ') || undefined}
            label={`${scheduleEdit.label}${scheduleEdit.optional ? ' (isteğe bağlı)' : ''}`}
          />
          {fieldError && <span id="job-scheduled-at-error" className="field-error">{fieldError}</span>}
          {customerTimeLocked && (
            <span className="form-help" id="job-scheduled-at-customer-time-hint">
              Müşteri zamanı yalnızca yönetici tarafından değiştirilebilir. Plan değişikliği için yöneticiye öneri gönderin.
            </span>
          )}
          {!customerTimeLocked && overdueLocked && (
            <span className="form-help" id="job-scheduled-at-lateness-hint">
              Gecikmesi açık işin tarihini yalnızca yönetim değiştirebilir. Değişiklik talebi gönderin.
            </span>
          )}
          {assignmentOfferHint && (
            <span className="form-help" id="job-scheduled-at-offer-hint" data-schedule-offer-hint="true">
              Kaydettiğinizde {job.assignee.name} kişisine yeni atama teklifi gider.
            </span>
          )}
          <ScheduleQuickControls
            value={localValue}
            durationMinutes={(() => {
              if (job.scheduledAt && job.scheduledEndsAt) {
                const startMs = Date.parse(job.scheduledAt);
                const endMs = Date.parse(job.scheduledEndsAt);
                if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
                  return Math.round((endMs - startMs) / 60_000);
                }
              }
              return CANONICAL_DURATION_MINUTES[job.type] ?? null;
            })()}
            disabled={pending || scheduleLocked}
            onSelect={(next) => {
              setLocalValue(next);
              setFieldError('');
              setSubmitError('');
            }}
          />
        </div>
        {reasonFieldVisible && (
          <div className="field-group">
            <label htmlFor="job-schedule-extension-reason">Tarih değişikliği gerekçesi</label>
            <textarea
              ref={reasonRef}
              id="job-schedule-extension-reason"
              name="deadlineExtensionReason"
              rows={2}
              value={reason}
              maxLength={500}
              disabled={pending}
              required
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={['job-schedule-extension-reason-help',
                reasonError ? 'job-schedule-extension-reason-error' : null].filter(Boolean).join(' ')}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError('');
                setSubmitError('');
              }}
            />
            <span className="form-help" id="job-schedule-extension-reason-help">
              En fazla 500 karakter.
            </span>
            {reasonError && (
              <span id="job-schedule-extension-reason-error" className="field-error" role="alert">
                {reasonError}
              </span>
            )}
          </div>
        )}
        {managementUser && job.changeRequest && deadlineChanged && (
          <div className="form-checkbox-row">
            <input
              id="job-schedule-resolve-change-request"
              name="resolveChangeRequest"
              type="checkbox"
              checked={resolveChangeRequest}
              disabled={pending}
              onChange={(event) => setResolveChangeRequest(event.target.checked)}
            />
            <label htmlFor="job-schedule-resolve-change-request">
              Personel önerisini 'Yeniden planlandı' olarak kapat
            </label>
          </div>
        )}
        <CustomerScheduleNotice
          evaluation={evaluation}
          mode={user.role === 'STAFF' ? 'staff' : 'manager'}
        />
        {previewing && <p className="field-status" role="status">Müşteri planı kontrol ediliyor…</p>}
        <AvailableSlotsNotice
          {...availableSlotSearch}
          selectedStartLocal={localValue}
          onSelect={useAvailableSlot}
          disabled={scheduleLocked}
        />
        {draftRefresh !== null && (
          <div className="field-status" role="status"
            data-schedule-draft-refresh={draftRefresh === 'updated' ? 'updated' : 'conflict'}>
            {draftRefresh === 'updated' ? (
              <p>Güncel bilgiler yüklendi. Kaydetmeden önce planı inceleyin.</p>
            ) : (
              <>
                <p>Planlanan zaman başka bir oturumda değişti. Girdiğiniz zaman korundu.</p>
                <p>Önceki zaman: {draftRefresh.previousStart.replace('T', ' ') || 'Belirtilmedi'}</p>
                <p>Güncel zaman: {draftRefresh.canonicalStart.replace('T', ' ') || 'Belirtilmedi'}</p>
                <p>Kaydetmeden önce planı inceleyin.</p>
              </>
            )}
          </div>
        )}
        {submitError && <p ref={submitErrorRef} className="field-error" role="alert" tabIndex={-1}>{submitError}</p>}
        <div className="review-buttons">
          {scheduleLocked
            && job.workflowContext.allowedActions.includes('REQUEST_CHANGE')
            && job.changeRequest == null
            && onRequestChange && (
            <button
              id="job-schedule-request-change"
              className="secondary-button"
              type="button"
              disabled={pending}
              onClick={onRequestChange}
            >
              Değişiklik önerisi gönder
            </button>
          )}
          <button className="primary-button" type="submit"
            disabled={pending || !onSave || scheduleLocked}>
            {pending ? 'Kaydediliyor…' : 'Planlanan zamanı kaydet'}
          </button>
          <button className="secondary-button" type="button" disabled={pending} onClick={cancelEdit}>
            Vazgeç
          </button>
        </div>
      </form>
    </section>
  );
}

/**
 * UI-FEEDBACK/A (07-manager-action-feedback §2 "Committed, refresh failed"):
 * The record on screen may be stale after a mutation or a version conflict.
 * The notice's only action reuses the serialized realtime reload.
 */
export function CommittedStaleNotice({ message, kind = 'committed', suggestionStale = false, reloadPending, onReload, feedbackRef }: {
  message: string;
  kind?: CommittedStaleNoticeState['kind'];
  suggestionStale?: boolean;
  reloadPending: boolean;
  onReload: () => void;
  feedbackRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={feedbackRef}
      className="detail-feedback detail-feedback-stale"
      role="status"
      tabIndex={-1}
      data-job-detail-section="feedback"
      data-job-detail-committed-refresh="true"
    >
      <p className="detail-feedback-stale-heading">
        <SignalGlyph name="exclamation" className="detail-feedback-stale-icon" size={16} />
        <span>
          {suggestionStale ? 'Öneriniz iletildi' : kind === 'unknown'
            ? message
            : `${message ? `${message} ` : ''}Güncel kayıt henüz yüklenemedi.`}
        </span>
      </p>
      <p className="detail-feedback-stale-help">
        {suggestionStale ? 'İş bilgileri yenilenemedi. Öneriyi tekrar göndermeniz gerekmiyor.' : kind === 'unknown'
          ? 'Kaydın son durumunu görmek ve sonucu kontrol etmek için yenileyin.'
          : 'Gösterilen bilgiler eski olabilir; son durumu görmek için yenileyin.'}
      </p>
      <button className="secondary-button" type="button" disabled={reloadPending} onClick={onReload}>
        {reloadPending ? 'Yükleniyor…' : suggestionStale ? 'İş bilgilerini yenile' : 'Güncel durumu yenile'}
      </button>
    </div>
  );
}

export function JobDetailPanel({
  job, items, user, pending, message, messageIsError = false, messageIsConfirmed = false,
  messageIsInfo = false,
  feedbackRef, onCommand, onRecordEdit, pastMeetingRecord, onSaveSchedule, onSaveDeliveredAt,
  onSaveAllDeliveredAtNow, scheduleShiftSignal, scheduleCommit, onScheduleEditingChange, onRequestChange,
  meetingDetails = null, records, realtimeStaleNotice, realtimeStale = false, revisionCurrent = true, committedStaleNotice, suggestionStale = false, meetingAttemptNotice, notes, timeline, children,
  pendingLabel, pendingCommand, continuity, submissionLateness, earlyStart, managerRecovery,
  changeRequest, assignmentOffer, outcomeReview,
  overdueHistory, onCreateFollowUp, existingChildrenCount, messagingAction,
  messagingActionVisible = false, invalidationAction, mutationLocked = false, meetingWriteLocked = false,
  deadlineExtensionError = null, pairGuidance, submissionContextReady = true, pairManagedCommand = null, submitGate = null,
  saleContext = null,
}: {
  job: JobCard;
  items: DeliveryItem[];
  user: CurrentUser;
  pending: boolean;
  pendingLabel?: string;
  pendingCommand?: LifecycleCommand | null;
  message: string;
  messageIsError?: boolean;
  messageIsConfirmed?: boolean;
  messageIsInfo?: boolean;
  feedbackRef?: Ref<HTMLDivElement>;
  onCommand: (command: LifecycleCommand, trigger: HTMLButtonElement) => void;
  onRecordEdit?: (
    action: RecordEditPresentation['action'], trigger: HTMLButtonElement,
  ) => void;
  pastMeetingRecord?: {
    pending?: boolean;
    disabled?: boolean;
    onOpen: (trigger: HTMLButtonElement) => void;
  };
  onSaveSchedule?: (
    scheduledAt: string | null,
    scheduledEndsAt?: string | null,
    overrideReason?: string | null,
    deadlineChange?: DeadlineChangeOptions,
  ) => Promise<void> | void;
  onSaveDeliveredAt?: (itemId: string, deliveredAt: string) => Promise<void>;
  onSaveAllDeliveredAtNow?: () => Promise<void> | void;
  scheduleShiftSignal?: number;
  scheduleCommit?: { scheduledAt: string | null } | null;
  onScheduleEditingChange?: (open: boolean) => void;
  onRequestChange?: () => void;
  meetingDetails?: MeetingDetails | null;
  records?: ReactNode;
  meetingAttemptNotice?: ReactNode;
  realtimeStaleNotice?: ReactNode;
  realtimeStale?: boolean;
  revisionCurrent?: boolean;
  /** UI-FEEDBACK/A: committed mutation whose canonical re-read failed. */
  committedStaleNotice?: ReactNode;
  suggestionStale?: boolean;
  notes?: ReactNode;
  timeline?: ReactNode;
  children?: ReactNode;
  continuity?: ReactNode;
  submissionLateness?: ReactNode;
  /** JOB-010 §1a early-start authorization action/status. */
  earlyStart?: ReactNode;
  /** RESCUE-003/B unified management recovery surface. */
  managerRecovery?: ReactNode;
  /** JOB-010 release 2a Staff change/termination request and its decision path. */
  outcomeReview?: Omit<OutcomeReviewProps,'job'>;
  changeRequest?: ReactNode;
  /** JOB-010 release 2b server-owned assignment offer and management recovery. */
  assignmentOffer?: (submitLocked: boolean, retryReview?: () => void) => ReactNode;
  /** Manager-only lateness history: above the workflow on desktop, a collapsed
   *  disclosure below the record details on mobile (DECISIONS.md UI-005). */
  overdueHistory?: ReactNode;
  onCreateFollowUp?: () => void;
  existingChildrenCount?: number | null;
  messagingAction?: ReactNode;
  messagingActionVisible?: boolean;
  invalidationAction?: ReactNode;
  mutationLocked?: boolean;
  meetingWriteLocked?: boolean;
  /** VISIT-SUBMIT-001: why a new meeting submission is not offered yet. */
  submitGate?: SubmitGatePresentation | null;
  /** SALE-002 §4.2: server-named next action for a redirected pair command. */
  pairGuidance?: ReactNode;
  submissionContextReady?: boolean;
  /** SALE-002 S2: sale command the live visit pair withholds from this card. */
  pairManagedCommand?: LifecycleCommand | null;
  /** OVR-5 §5.4: server field error after 400 DEADLINE_EXTENSION_REASON_REQUIRED. */
  deadlineExtensionError?: string | null;
  /** SALE detail context shown beside the decision surface (verified sale rows). */
  saleContext?: {
    soldAt: string;
    itemCount: number;
    linkedDelivery: LinkedDelivery | null | undefined;
  } | null;
}) {
  const presentation = deriveJobWorkflowPresentation({
    job,
    user,
    workflowContext: job.workflowContext,
    deliveryItems: job.type === 'PRODUCT_DELIVERY' ? items : [],
    meetingDetails: job.type === 'SALES_MEETING' ? meetingDetails : null,
    pairManagedCommand,
  });
  /** UI-FEEDBACK/A: the committed notice is the single visible/announced result. */
  const committedStale = committedStaleNotice !== undefined && committedStaleNotice !== null;
  const managementReview = job.status === 'WAITING_APPROVAL' && isManagementUser(user);
  const accepting = presentation.primaryTransition?.command === 'ACCEPT_ASSIGNMENT';
  const staffAcceptance = accepting && user.role === 'STAFF' && user.id === job.assignedTo
    && job.status === 'NEW' && (job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY');
  const withdrawnDelivery = hasWithdrawnDeliveryOffer(job);
  // The recovery drawer owns decisions for an open change request. Its
  // separate reoffer entry still needs a current read while the drawer is closed.
  const headingRef = useRef<HTMLDivElement>(null);
  const review = useOutcomeReview(
    job, Boolean(outcomeReview) || withdrawnDelivery, outcomeReview?.onHold, staffAcceptance, outcomeReview?.holdRevision,
  );
  const verifyingOffer = withdrawnDelivery && (review.refreshing || review.failed);
  const hasResponsibility = presentation.terminalState === null
    && !review.view?.reviewId && !verifyingOffer;
  const narrow = useNarrowDetail();
  const checkingAcceptance = staffAcceptance && !!outcomeReview && canReadOutcome(job)
    && (review.refreshing || review.failed || !review.view);
  // A recorded OPEN offer can outlive JOB-010. Neither the compact deadline
  // nor the full fallback card should present it as binding in classic mode.
  const openOffer = staffAcceptance && job.assignmentOffer?.state === 'OPEN'
    && job.assignmentOffer.assignee.id === user.id ? job.assignmentOffer : null;
  // OPEN detail responses omit the window header. Only an in-window
  // acceptance is paired with DECLINE_ASSIGNMENT by the server policy.
  const windowApplies = job.assignmentWindowApplies
    ?? job.workflowContext.allowedCommands.includes('DECLINE_ASSIGNMENT');
  const priorityOffer = narrow && hasResponsibility && !suggestionStale && windowApplies
    ? openOffer : null;
  // Keep the same verified reoffer form mounted through a background refresh.
  const hideOffer = (openOffer && !windowApplies)
    || (withdrawnDelivery && (!!review.view?.reviewId || (verifyingOffer && !review.view)));
  const detailPilot = job.type === 'SALES_MEETING' || job.type === 'SALE';
  const readinessCurrent = !suggestionStale && !committedStale && !realtimeStale
    && !meetingAttemptNotice && !meetingWriteLocked;
  const staffChangeRequest = detailPilot && !isManagementUser(user) ? changeRequest : null;
  const recoveryContent = (
    <>
      {!detailPilot || isManagementUser(user) || !hasResponsibility ? changeRequest : null}
      {!priorityOffer && !hideOffer && assignmentOffer?.(verifyingOffer, withdrawnDelivery && review.failed ? review.refresh : undefined)}
    </>
  );
  const canEditDelivery = job.type === 'PRODUCT_DELIVERY'
    && job.workflowContext.allowedActions.includes('EDIT_DELIVERY_ACTUAL_TIME')
    && onSaveDeliveredAt !== undefined;
  const scheduleLabel = presentation.scheduleEdit?.label
    ?? (job.type === 'SALES_MEETING'
      ? 'Planlanan görüşme zamanı'
      : job.type === 'PRODUCT_DELIVERY'
        ? 'Planlanan teslim zamanı'
        : 'Planlanan zaman');
  const scheduleShape = plannedIntervalShape({
    type: job.type,
    scheduledAt: job.scheduledAt,
    scheduledEndsAt: job.scheduledEndsAt ?? null,
  });
  const scheduleFactContent = scheduleShape === 'MISSING'
    ? 'Planlanmadı'
    : scheduleShape === 'INCOMPLETE'
      ? <span>
          {job.scheduledAt
            ? <time dateTime={job.scheduledAt}>{formatScheduledAt(job.scheduledAt)}</time>
            : null} (bitiş saati eksik)
        </span>
      : scheduleShape === 'VALID' && job.scheduledAt && job.scheduledEndsAt
        ? formatScheduledInterval(job.scheduledAt, job.scheduledEndsAt)
        : job.scheduledAt
          ? <time dateTime={job.scheduledAt}>{formatScheduledAt(job.scheduledAt)}</time>
          : 'Belirtilmedi';
  const descriptionItems: RecordDescriptionItem[] = [
    { key: 'status', label: 'Durum', content: <StatusChip status={job.status} /> },
    ...(priorityOffer && job.recoveryTiming?.evaluatedAt ? [{
      key: 'offer-evaluation', label: 'Son değerlendirme',
      content: <time data-assignment-offer-evaluated-at="true" dateTime={job.recoveryTiming.evaluatedAt}>
        {formatRecoveryInstant(job.recoveryTiming.evaluatedAt)}
      </time>,
    }] : []),
    { key: 'assignee', label: 'Sorumlu personel', content: <><InlineAvatar {...job.assignee} />{job.assignee.name}</> },
    { key: 'priority', label: 'Öncelik', content: <PriorityChip priority={job.priority} /> },
    ...(job.type === 'SALE' ? [] : [{
      key: 'schedule', label: scheduleLabel,
      content: scheduleFactContent,
    }]),
    ...(job.type === 'PRODUCT_DELIVERY' ? [{
      key: 'submitted-at',
      label: 'Kontrole gönderim zamanı',
      content: job.workflowContext.lifecycle.submittedAt === null
        ? 'Henüz kontrole gönderilmedi'
        : job.organizationTimezone
          ? <time dateTime={job.workflowContext.lifecycle.submittedAt}>
              {formatOrganizationInstant(
                job.workflowContext.lifecycle.submittedAt,
                job.organizationTimezone,
              )}
            </time>
          : 'Organizasyon saat dilimi bilgisi bulunamadı',
    }] : []),
    ...(job.type === 'SALES_MEETING' || job.type === 'SALE' ? [] : [{
      key: 'due-date', label: 'Son tarih',
      content: job.dueDate ? <time dateTime={job.dueDate}>{formatCalendarDay(job.dueDate)}</time> : 'Belirtilmedi',
    }]),
    ...(job.correctionDueAt ? [{
      key: 'correction-due-at',
      label: 'Düzeltme son tarihi',
      content: (
        <time dateTime={job.correctionDueAt}>
          {formatCorrectionDueAt(job.correctionDueAt, job.organizationTimezone)}
        </time>
      ),
    }] : []),
    { key: 'customer', label: 'Müşteri', content: job.customer?.name ?? 'Belirtilmedi' },
    ...(job.type === 'SALES_MEETING' ? [
      {
        key: 'engagement',
        label: 'Görüşme türü',
        content: jobEngagementLabel(job.engagementKind),
      },
      {
        key: 'contact',
        label: 'Görüşülecek kişi',
        content: job.contact?.name ?? 'Belirtilmedi',
      },
    ] : job.type === 'SALE' ? [] : [
      { key: 'contact', label: 'İlgili kişi', content: job.contact?.name ?? 'Belirtilmedi' },
    ]),
    { key: 'description', label: 'Açıklama', content: job.description ?? 'Belirtilmedi', wide: true },
  ];

  const typeLabel = job.type === 'SALES_MEETING'
    ? jobEngagementLabel(job.engagementKind)
    : jobTypeLabels[job.type];
  const showFollowUpRecommendation = isManagementUser(user)
    && job.status === 'COMPLETED'
    && job.type === 'SALES_MEETING'
    && meetingDetails?.outcome === 'FOLLOW_UP_REQUIRED'
    && onCreateFollowUp !== undefined;
  const showFollowUpCreateAction = job.type !== 'SALE' && job.type !== 'WEEKLY_REPORT' && isManagementUser(user)
    && job.status === 'COMPLETED'
    && onCreateFollowUp !== undefined
    && !showFollowUpRecommendation;
  const localMutationPending = pending || mutationLocked || meetingWriteLocked;
  const showRequirements = !managementReview && (!detailPilot || readinessCurrent)
    && presentation.terminalState === null
    && presentation.requirements.length > 0;
  const directTrigger = useRef<HTMLButtonElement>(null);
  const canRecordDirect = !job.pastMeetingRecordAvailable && review.view?.actions.includes('DIRECT_REPORT');
  const pastMeetingPanelAction = job.pastMeetingRecordAvailable ? pastMeetingRecord
    : canRecordDirect ? {
        disabled: outcomeReview?.disabled,
        onOpen: (trigger: HTMLButtonElement) => {
          directTrigger.current = trigger;
          review.choose('DIRECT_REPORT');
        },
      } : undefined;
  const contextMeetingEditAction = hasResponsibility && job.type === 'SALES_MEETING'
    && presentation.recordEditAction?.action === 'EDIT_JOB_FIELDS'
    ? presentation.recordEditAction
    : null;
  const panelRecordEditAction = contextMeetingEditAction ? null : presentation.recordEditAction;
  const hasDecision = Boolean(
    presentation.primaryTransition
    || presentation.secondaryTransitions.length > 0
    || panelRecordEditAction
    || pastMeetingPanelAction,
  );
  const allRequirementsMet = showRequirements
    && presentation.requirements.length > 0
    && presentation.requirements.every((item) => item.state === 'met');
  const ownSubmission = detailPilot && user.role === 'STAFF' && job.assignedTo === user.id
    && (job.status === 'IN_PROGRESS' || (job.type === 'SALE' && job.status === 'ACCEPTED'
      && job.workflowContext.allowedCommands.includes('SUBMIT_FOR_APPROVAL')))
    && !pairManagedCommand && !pastMeetingPanelAction;
  const maySubmit = job.workflowContext.allowedCommands.includes('SUBMIT_FOR_APPROVAL');
  const reviewCurrent = !outcomeReview || !canReadOutcome(job) || (review.view && !review.failed);
  const readyToSubmit = ownSubmission && maySubmit && allRequirementsMet && readinessCurrent
    && submissionContextReady && Boolean(reviewCurrent)
    && job.workflowContext.submissionReadiness?.ready === true
    && presentation.primaryTransition?.command === 'SUBMIT_FOR_APPROVAL'
    && !localMutationPending && !submitGate && !pairGuidance;
  const requirements = showRequirements
    ? <RequirementsChecklist
        summarize={detailPilot && readinessCurrent}
        requirements={presentation.requirements}
        submitted={job.status === 'WAITING_APPROVAL'}
      />
    : null;
  // Keep the previous decision controls focusable only during a background
  // read of the same snapshot. A first read or a failure has no usable result.
  const rechecking = checkingAcceptance && review.refreshing && !!review.view;
  const decision = hasDecision && !suggestionStale && (!checkingAcceptance || rechecking)
    && !(accepting && review.view?.reviewId) ? (
    <JobDecisionPanel
      primary={presentation.primaryTransition}
      secondary={presentation.secondaryTransitions}
      recordEditAction={panelRecordEditAction}
      pastMeetingRecord={pastMeetingPanelAction}
      pending={pending || mutationLocked}
      blocked={meetingWriteLocked}
      rechecking={rechecking}
      pendingLabel={pendingLabel}
      pendingCommand={pendingCommand}
      startLocationCaptureEnabled={job.workflowContext.startLocationCaptureEnabled}
      submitLocationCaptureEnabled={job.workflowContext.submitLocationCaptureEnabled}
      startScheduleBlockedReason={startScheduleBlockedReason(job)}
      submitGate={submitGate}
      onCommand={onCommand}
      onRecordEdit={onRecordEdit}
    />
  ) : null;
  // Below 1024px the primary command belongs to the responsibility region and
  // renders above the compact lifecycle summary; desktop keeps it in the rail.
  const railDecision = narrow ? null : decision;
  const hasWorkflowMain = Boolean(requirements || railDecision);
  const hasRail = Boolean(
    managementReview || hasWorkflowMain || notes || messagingActionVisible || invalidationAction,
  );

  const lifecycleSection = (
    <div data-job-detail-section="lifecycle">
      <WorkflowSteps
        items={presentation.phaseItems.map((item) => ({
          key: item.phase, label: item.label, state: item.state,
        }))}
        currentKey={presentation.currentPhase}
      />
    </div>
  );

  const workflowContextSections = (
    <>
      <FollowUpSourcePanel job={job} />
      {showFollowUpRecommendation && onCreateFollowUp && (
        <FollowUpRecommendation
          job={job}
          details={meetingDetails}
          onCreate={onCreateFollowUp}
          disabled={localMutationPending}
        />
      )}
      {showFollowUpCreateAction && onCreateFollowUp && (
        <FollowUpCreateAction
          onCreate={onCreateFollowUp}
          existingChildrenCount={existingChildrenCount}
          disabled={localMutationPending}
        />
      )}
      {revisionCurrent && presentation.revisionLoop && (
        <div data-job-detail-section="revision">
          <RevisionLoopPanel
            loop={presentation.revisionLoop}
            resumed={job.status === 'IN_PROGRESS'}
            viewerIsAssignee={user.role === 'STAFF' && job.assignee.id === user.id}
          />
        </div>
      )}
      {presentation.terminalDetails && (
        <div data-job-detail-section="terminal">
          <TerminalJobBanner details={presentation.terminalDetails} />
        </div>
      )}
    </>
  );

  const contextEditDisabled = pending || mutationLocked || meetingWriteLocked
    || Boolean(pastMeetingPanelAction?.pending);
  const contextEditPending = pending && !pastMeetingPanelAction?.pending && pendingCommand == null;
  const showContextMeetingEdit = Boolean(contextMeetingEditAction) && !suggestionStale;
  const showStaffChangeRequest = Boolean(staffChangeRequest) && !suggestionStale;
  const responsibilityActions = showContextMeetingEdit || showStaffChangeRequest ? (
    <div className="workflow-responsibility-actions" data-responsibility-actions="true">
      {showContextMeetingEdit && contextMeetingEditAction && (
        <button
          className="secondary-button compact-button workflow-responsibility-edit"
          type="button"
          disabled={contextEditDisabled}
          onClick={(event) => onRecordEdit?.(contextMeetingEditAction.action, event.currentTarget)}
        >
          {contextEditPending ? (pendingLabel ?? 'İşleniyor…') : (
            <>
              <SignalGlyph name="edit" className="button-leading-icon" size={15} />
              {contextMeetingEditAction.label}
            </>
          )}
        </button>
      )}
      {showStaffChangeRequest ? staffChangeRequest : null}
    </div>
  ) : null;
  const saleInspectLink = job.type === 'SALE' && saleContext && saleContext.itemCount > 0 ? (
    <a
      href="#sale-products-title"
      className="workflow-context-link"
      onClick={(event) => {
        event.preventDefault();
        const target = document.getElementById('sale-products-title');
        if (!target) return;
        target.scrollIntoView?.({ block: 'start' });
        target.focus({ preventScroll: true });
      }}
    >
      {saleContext.itemCount} kalemi incele
    </a>
  ) : null;
  const saleDeliveryStatus = job.type === 'SALE' && saleContext
    ? saleContext.linkedDelivery === undefined
      ? null
      : saleContext.linkedDelivery === null
        ? <span className="workflow-context-muted">Teslimat planlanmadı</span>
        : <span className="workflow-context-muted">Teslimat: {jobCardStatusLabel(saleContext.linkedDelivery.status)}</span>
    : null;
  const contextContactLabel = job.type === 'SALES_MEETING' ? 'Planlanan kişi' : 'İlgili kişi';
  const responsibilityContext = (
    <div className="workflow-responsibility-focus">
      <strong className="workflow-responsibility-customer">
        {job.customer?.name ?? 'Belirtilmedi'}
      </strong>
      {job.type === 'SALE' ? (
        saleContext && (
          <span className="workflow-responsibility-plan">
            Gerçekleşen satış ·{' '}
            <time dateTime={saleContext.soldAt}>
              {new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
                .format(new Date(saleContext.soldAt))}
            </time>
          </span>
        )
      ) : (
        <span className="workflow-responsibility-plan"><span>Planlanan · {scheduleFactContent}</span></span>
      )}
      {priorityOffer && <OpenAssignmentDeadline job={job} offer={priorityOffer} />}
      {(!priorityOffer || job.contact?.name) && <span className="workflow-responsibility-people">
        {job.type !== 'SALE' && job.contact?.name && (
          <span className="workflow-responsibility-contact">
            {contextContactLabel}: {job.contact.name}
          </span>
        )}
        {!priorityOffer && <span className="workflow-responsibility-assignee">
          Sorumlu personel: <InlineAvatar {...job.assignee} /><strong>{job.assignee.name}</strong>
        </span>}
      </span>}
      {(saleInspectLink || saleDeliveryStatus) && (
        <span className="workflow-responsibility-sale-line">
          {saleInspectLink}
          {saleInspectLink && saleDeliveryStatus && ' · '}
          {saleDeliveryStatus}
        </span>
      )}
      {responsibilityActions}
    </div>
  );

  // The active review already owns the next step and its explanation.
  const responsibilitySection = hasResponsibility ? (
    <div key="responsibility" data-job-detail-section="responsibility">
      <CurrentResponsibilityPanel
        presentation={suggestionStale ? { ...presentation, responsibility: {
          ...presentation.responsibility,
          title: 'Son doğrulanan görev bilgisi',
          description: 'Güncel adımı görmek için iş bilgilerini yenileyin.',
          consequence: null,
        }} : checkingAcceptance ? { ...presentation, responsibility: {
          ...presentation.responsibility,
          title: review.failed ? 'İnceleme durumu doğrulanamadı' : 'İnceleme durumu kontrol ediliyor',
          description: 'Kabul ve ret seçenekleri için inceleme durumu doğrulanmalı.',
          consequence: null,
        }} : pastMeetingPanelAction ? {...presentation, responsibility:{
          ...presentation.responsibility,
          description:'Görüşme yapıldıysa zamanını ve ardından sonucunu kaydedin.',
          consequence:'Geçmiş görüşme kaydı için yeni bir erteleme talebi açmanız gerekmez.',
        }} : ownSubmission && !readyToSubmit ? { ...presentation, responsibility: {
          ...presentation.responsibility,
          description: !maySubmit ? 'Bu iş şu anda kontrole gönderilemiyor.'
            : !readinessCurrent ? 'Güncel adımı görmek için iş bilgilerini yenileyin.'
            : localMutationPending ? 'İşlem sonucunu bekleyin.'
            : 'Gönderim koşullarını kontrol edin.',
        }} : presentation}
        assigneeName={job.assignee.name}
        hideSubmission={managementReview || suggestionStale}
        context={detailPilot || priorityOffer ? responsibilityContext : undefined}
        readyToSubmit={readyToSubmit}
        readySummary={detailPilot && allRequirementsMet && readinessCurrent
          ? <RequirementsReadySummary requirements={presentation.requirements} />
          : undefined}
      />
    </div>
  ) : null;

  const narrowDecisionSection = narrow && decision ? (
    <div data-job-detail-section="actions">{decision}</div>
  ) : null;

  return (
    <main
      className="job-detail"
      data-job-detail="true"
      data-job-detail-committed-stale={committedStale ? 'true' : undefined}
    >
      {/* DOM/keyboard (owner decision 2026-11-25): heading → lifecycle strip →
          feedback → lateness signal → change request/assignment offer → facts →
          schedule → early start → type content → management review → actions →
          notes → timeline. Narrow keeps the responsibility panel and its primary
          commands directly below the strip; desktop keeps them in the work rail
          (DECISIONS.md UI-005). */}
      <div data-job-detail-section="heading" tabIndex={-1} ref={headingRef}>
        <PageHeader eyebrow={narrow ? undefined : typeLabel} fallbackTitle={job.title} />
        <div className="detail-heading-meta" data-job-detail-meta="true">
        {narrow && <span className="page-header-eyebrow">{typeLabel}</span>}
        <StatusChip status={job.status} />
        <PriorityChip priority={job.priority} longLabel />
        <FollowUpBadge visible={job.followUpContext !== null} />
        <PastMeetingPendingBadge visible={Boolean(job.pastMeetingResultPending)} />
        </div>
      </div>
      {lifecycleSection}
      {message && (
        <div
          ref={committedStaleNotice ? undefined : feedbackRef}
          className={`detail-feedback${messageIsError ? ' detail-feedback-error'
            : messageIsInfo ? ' detail-feedback-info'
              : messageIsConfirmed ? ' detail-feedback-confirmed' : ''}`}
          role={messageIsError ? 'alert' : 'status'}
          tabIndex={-1}
          data-job-detail-section="feedback"
        >
          {messageIsConfirmed && !messageIsError && !messageIsInfo && (
            <SignalGlyph name="timeline-success" className="detail-feedback-icon" size={16} />
          )}
          {messageIsInfo && !messageIsError && (
            <SignalGlyph name="timeline-info" className="detail-feedback-icon" size={16} />
          )}
          {message}
        </div>
      )}
      {committedStaleNotice}
      {meetingAttemptNotice}
      {pairGuidance && (
        <div
          ref={message || committedStaleNotice ? undefined : feedbackRef}
          tabIndex={-1}
          data-job-detail-section="feedback"
          data-job-detail-pair-guidance="true"
        >
          {pairGuidance}
        </div>
      )}
      {realtimeStaleNotice}
      {continuity}
      {submissionLateness}
      {managerRecovery}
      {/* The same decision panel precedes optional early reporting on an open
          mobile offer. Keep OutcomeReview mounted when the shell changes. */}
      {priorityOffer && responsibilitySection}
      {priorityOffer && narrowDecisionSection}
      {outcomeReview && <OutcomeReview {...outcomeReview} key={job.id} job={job} review={review} headingRef={headingRef}
        directTrigger={directTrigger}/>}
      {!outcomeReview && withdrawnDelivery && review.failed && (
        <button type="button" className="secondary-button" onClick={review.refresh}>
          Sonuç seçeneklerini yeniden yükle
        </button>
      )}
      {recoveryContent}
      {!narrow && overdueHistory}
      {job.followUpProposal?.origin === 'SYSTEM' && job.status === 'WAITING_APPROVAL' && (
        <SystemSelectedFollowUpNotice proposal={job.followUpProposal} />
      )}
      {job.followUpProposal?.origin === 'STAFF_ADJUSTED' && job.status === 'WAITING_APPROVAL' && (
        <StaffFollowUpProposalNotice proposal={job.followUpProposal} />
      )}
      {/* The lifecycle strip sits directly below the heading on both viewports;
          narrow then leads with the responsibility panel and its primary
          commands, desktop keeps the revision/terminal context above the work
          rail (DECISIONS.md UI-005, owner decision 2026-11-25). */}
      {/* Keep the keyed panel under main at every width so the staff
          suggestion form retains its draft and pending attempt. */}
      {narrow && !priorityOffer && responsibilitySection}
      {!priorityOffer && narrowDecisionSection}
      {workflowContextSections}
      {!narrow && responsibilitySection}
      <div className={hasRail ? 'job-detail-content job-detail-content--rail' : 'job-detail-content'}>
        <div className="job-detail-main">
          <section
            className="detail-summary surface-flat"
            data-job-detail-section="facts"
            data-job-detail-block="record-facts"
          >
            <details className="job-facts-disclosure" open={!hasResponsibility || (job.type !== 'SALE' && job.type !== 'SALES_MEETING')}>
              <summary>İş bilgileri ve açıklama</summary>
              <RecordDescriptions
                ariaLabel="İş kayıt bilgileri"
                items={descriptionItems}
                maxColumns={hasRail ? 1 : 2}
              />
            </details>
          </section>

          {presentation.scheduleEdit && (
            <JobScheduleEditForm
              job={job}
              scheduleEdit={presentation.scheduleEdit}
              pending={localMutationPending}
              user={user}
              deadlineExtensionError={deadlineExtensionError}
              scheduleShiftSignal={scheduleShiftSignal}
              scheduleCommit={scheduleCommit}
              onEditingChange={onScheduleEditingChange}
              onRequestChange={onRequestChange}
              onSave={onSaveSchedule}
            />
          )}

          {/* Early start is about the planned start time, so it follows the
              schedule section (or the record facts when no schedule edit is
              offered) instead of leading the page (owner decision 2026-11-25). */}
          {earlyStart}

          {job.type === 'PRODUCT_DELIVERY' && (
            <section
              className="delivery-lines"
              aria-labelledby="delivery-lines-title"
              data-job-detail-block="delivery"
            >
              <h2 id="delivery-lines-title">Teslim bilgileri</h2>
              {canEditDelivery && items.length > 1
                && items.some((entry) => entry.deliveredAt === null) && (
                <button
                  className="secondary-button compact-button delivery-bulk-action"
                  type="button"
                  disabled={localMutationPending || !onSaveAllDeliveredAtNow}
                  onClick={() => { void onSaveAllDeliveredAtNow?.(); }}
                >
                  {localMutationPending ? 'Kaydediliyor…' : 'Boş kalemlere şimdiki saati uygula'}
                </button>
              )}
              <ul className="delivery-lines-list">
                {items.map((entry) => (
                  <li key={entry.id} className="delivery-line-item">
                    <div className="delivery-line-product">
                      <strong>{entry.productNameSnapshot}</strong>
                      <span>{entry.productSkuSnapshot ?? 'Ürün kodu belirtilmedi'}</span>
                    </div>
                    <dl className="delivery-line-facts">
                      <div><dt>Amaç</dt><dd>{purposeLabels[entry.deliveryPurpose]}</dd></div>
                      <div>
                        <dt>Miktar</dt>
                        <dd>{entry.quantity}{entry.unit ? ` ${entry.unit}` : ''}</dd>
                      </div>
                      {!canEditDelivery && (
                        <div>
                          <dt>Gerçekleşen teslim zamanı</dt>
                          <dd>{formatDeliveredAt(entry.deliveredAt)}</dd>
                        </div>
                      )}
                    </dl>
                    {canEditDelivery && onSaveDeliveredAt && (
                      <DeliveryItemActualTimeForm
                        item={entry}
                        pending={localMutationPending}
                        stale={realtimeStale}
                        onSave={onSaveDeliveredAt}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {records && (
            <div className="job-detail-records" data-job-detail-block="records">
              {records}
            </div>
          )}
        </div>

        {hasRail && (
          <aside className="job-detail-work-rail" data-job-detail-rail="true">
            {managementReview && (
              <div
                className="job-detail-management-review"
                data-job-detail-section="management-review"
              >
                <JobApprovalReviewPanel
                  summarize={detailPilot && readinessCurrent}
                  job={job}
                  lifecycle={job.workflowContext.lifecycle}
                  requirements={presentation.requirements}
                  meetingAt={job.type === 'SALES_MEETING' ? meetingDetails?.meetingAt ?? null : null}
                />
              </div>
            )}

            {hasWorkflowMain && (
              <div
                className="job-detail-workflow-layout"
                data-job-detail-section="actions"
              >
                <div className="job-detail-workflow-main">
                  <h2 className="job-detail-rail-heading">İşlemler</h2>
                  {requirements}
                  {railDecision}
                </div>
              </div>
            )}

            {messagingAction}

            {notes && (
              <div
                className="job-detail-workflow-notes"
                data-job-detail-section="notes"
                data-job-detail-block="notes"
              >
                {notes}
              </div>
            )}

            {invalidationAction}
          </aside>
        )}
      </div>

      {narrow && overdueHistory && (
        <div
          className="job-detail-lateness-history"
          data-job-detail-section="lateness-history"
        >
          {overdueHistory}
        </div>
      )}

      {timeline && (
        <div className="job-detail-timeline" data-job-detail-section="timeline">
          {timeline}
        </div>
      )}

      <DeclineReviewContext.Provider value={outcomeReview && canReadOutcome(job) ? {
        failed: review.failed,
        checking: review.refreshing || !review.view,
        active: !!review.view?.reviewId,
        retry: review.refresh,
      } : null}>
        {children}
      </DeclineReviewContext.Provider>
    </main>
  );
}

export type LoadedJobDetail =
  | { kind: 'SALE'; job: JobCard & { type: 'SALE' }; saleDetails: SaleDetails }
  | { kind: 'PRODUCT_DELIVERY'; job: JobCard & { type: 'PRODUCT_DELIVERY' }; deliveryItems: DeliveryItem[] }
  | { kind: 'GENERAL_TASK'; job: JobCard & { type: 'GENERAL_TASK' } }
  | { kind: 'WEEKLY_REPORT'; job: JobCard & { type: 'WEEKLY_REPORT' } }
  | {
    kind: 'SALES_MEETING';
    job: JobCard & { type: 'SALES_MEETING' };
    meetingDetails: MeetingDetails | null;
    MeetingDetailsSection: typeof import('./jobs/MeetingDetails').MeetingDetailsSection | null;
  };
type DetailState = { kind: 'loading' } | { kind: 'ready'; detail: LoadedJobDetail }
  | { kind: 'error'; message: string; retryable: boolean; sessionExpired?: boolean };

const supersededPreference = 'Önceki tercih doğrulanamadı. Güncel planla devam edebilirsiniz.';
const preferenceUnconfirmed = 'Zaman tercihinin kaydedilip kaydedilmediğini doğrulayamadık.';

// A readable card (even at v+1) is not a receipt for this command.
// Only an explicit retry may send the original request after access returns.
function PreferenceRecovery({ job, actorId, canEdit, canRead, expectedVersion, busy, onRefresh, onRetry, onCheck,
  onSuperseded }: {
  job: JobCard; actorId: string; canEdit: boolean; busy: boolean;
  canRead: boolean; expectedVersion: number; onRefresh: () => void; onRetry: () => void; onCheck: () => void;
  onSuperseded: (job: JobCard) => void;
}) {
  const probe = canEdit && job.status === 'IN_PROGRESS';
  const [writer, setWriter] = useState<'checking' | 'available' | 'read-only' | 'unknown'>(
    probe ? 'checking' : 'read-only',
  );
  useEffect(() => {
    if (!probe) return;
    let active = true;
    getVisitTime(job.id, job.version, actorId).then(
      result => { if (active) setWriter(result.writable ? 'available' : 'read-only'); },
      error => {
        if (active) setWriter(error instanceof ApiError && error.status === 409
          && error.code === 'FOLLOW_UP_PROPOSAL_INVALID' ? 'read-only' : 'unknown');
      },
    );
    return () => { active = false; };
  }, [job.id, job.version, actorId, probe]);
  const newerReadOnly = canRead && job.version > expectedVersion && writer === 'read-only';
  // Older servers may serve historical receipts without advertising the route.
  // Keep the original command until the user chooses a read or moves on.
  const legacyChoice = newerReadOnly && job.timeReceiptReader === undefined;
  const checkable = (canRead && job.timeReceiptReader === true) || legacyChoice;
  useEffect(() => {
    if (!busy && newerReadOnly && job.timeReceiptReader === false) onSuperseded(job);
  }, [job, busy, newerReadOnly, onSuperseded]);
  return <div className="detail-feedback detail-feedback-stale meeting-result-unknown">
    <p role="status">{preferenceUnconfirmed}</p>
    <div className="form-actions">
      {checkable && <button type="button" className="secondary-button" disabled={busy}
        onClick={onCheck}>Kaydı kontrol et</button>}
      {legacyChoice && <button type="button" className="secondary-button" disabled={busy}
        onClick={() => onSuperseded(job)}>Güncel planla devam et</button>}
      {writer === 'checking' ? <span>Zaman tercihi kontrol ediliyor…</span> : writer === 'available'
        ? <button key="retry" type="button" className="secondary-button" disabled={busy}
            onClick={onRetry}>Aynı işlemi tekrar dene</button>
        : <button key="refresh" type="button" className="secondary-button" disabled={busy}
            onClick={onRefresh}>Güncel durumu yenile</button>}
    </div>
  </div>;
}

function isReadOnlyDeclaration(job: JobCard, details: MeetingDetails | null) {
  return !!details?.draft && (!details.draftWritesEnabled || !job.workflowContext.submissionReadiness?.draftReadiness);
}

// The card and its child records can independently return 404.
class MissingParentCard extends ApiError {}

async function loadJobDetailOnce(jobId: string): Promise<LoadedJobDetail> {
  const job = await getJobCard(jobId, { includeSubmitLocationCapability: true }).catch(error => {
    if (error instanceof ApiError && error.status === 404) {
      throw new MissingParentCard(error.status, error.code, error.message, error.retryable, error.details);
    }
    throw error;
  });
  if (job.type === 'PRODUCT_DELIVERY') {
    return {
      kind: job.type,
      job: { ...job, type: job.type },
      deliveryItems: await listDeliveryItems(jobId),
    };
  }
  if (job.type === 'GENERAL_TASK') {
    return { kind: 'GENERAL_TASK' as const, job: { ...job, type: 'GENERAL_TASK' as const } };
  }
  if (job.type === 'WEEKLY_REPORT') {
    return { kind: 'WEEKLY_REPORT' as const, job: { ...job, type: 'WEEKLY_REPORT' as const } };
  }
  if (job.type === 'SALE') {
    return { kind: 'SALE', job: { ...job, type: 'SALE' }, saleDetails: await getSaleDetails(jobId) };
  }
  const card = { ...job, type: job.type };
  if (!job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')) {
    return { kind: job.type, job: card, meetingDetails: null, MeetingDetailsSection: null };
  }
  // Load the editor alongside the authorized GET. An asset failure must not
  // hide an access denial or publish a partial card without its editor.
  const editor = import('./jobs/MeetingDetails').catch(() => null);
  // A G0 declaration can be losslessly represented by V1, but the final
  // manager decision cannot. Terminal cards have no draft readiness.
  // Without a recorded submission and approval keep the legacy V1-first negotiation.
  const { submittedAt, approvedAt } = job.workflowContext.lifecycle;
  const approved = job.status === 'COMPLETED' && !!submittedAt && !!approvedAt;
  const meetingDetails = approved || job.workflowContext.submissionReadiness?.draftReadiness
    ? await getDeclaredMeeting(jobId, approved) : await getMeetingDetails(jobId);
  const section = await editor;
  if (!section) throw new ApiError(503, 'MEETING_VIEW_UNAVAILABLE', 'Görüşme yüklenemedi. Tekrar deneyin.', true);
  return {
    kind: job.type,
    job: card,
    meetingDetails,
    MeetingDetailsSection: section.MeetingDetailsSection,
  };
}
async function loadJobDetail(jobId: string) {
  let detail = await loadJobDetailOnce(jobId);
  if (detail.kind === 'SALE') {
    if (detail.job.version === detail.saleDetails.jobCardVersion) return detail;
    const refreshed = await loadJobDetailOnce(jobId);
    if (refreshed.kind !== 'SALE' || refreshed.job.version !== refreshed.saleDetails.jobCardVersion) {
      throw new ApiError(409, 'VERSION_CONFLICT', 'İş ve satış bilgileri eşleşmedi. Tekrar deneyin.', true);
    }
    return refreshed;
  }
  if (detail.kind !== 'SALES_MEETING') return detail;
  const meeting = detail.meetingDetails;
  if (!meeting || detail.job.version === meeting.jobCardVersion) return detail;
  detail = await loadJobDetailOnce(jobId);
  if (detail.kind !== 'SALES_MEETING'
    || detail.job.version !== detail.meetingDetails?.jobCardVersion) {
    throw new ApiError(409, 'VERSION_CONFLICT', 'İş ve görüşme bilgileri eşleşmedi. Tekrar deneyin.', true);
  }
  return detail;
}

export { resolveCancelContinuity };

async function executeLifecycleCommand(
  jobId: string,
  command: DetailExecuteCommand,
  input: StartJobCardInput & {
    releaseHeldSlot?: true;
    followUpProposal?: FollowUpProposalInput;
    followUpContinuity?: FollowUpCancelContinuity;
    followUp?: ApproveFollowUpInput;
    /** SALE-002 §5.1: the optional delivery an approval that completes a sale opens. */
    delivery?: ApproveDeliveryInput;
    assignmentReason?: {
      code: AssignmentReasonCode;
      text: string;
      suggestedSolution: AssignmentSuggestedSolution;
      proposedScheduledAt?: string;
    };
    correctionDueAt?: string;
    meetingAt?: string;
    /** SALE-002 §4.5: present only for a coordinated pair command. */
    expectedSaleVersion?: number;
  },
  reason: string,
): Promise<JobCard & { linkedSaleJobCardId: string | null; deliveryJobCardId?: string }> {
  const lifecycleInput = { clientActionId: input.clientActionId, expectedVersion: input.expectedVersion };
  switch (command) {
    case 'ACCEPT_ASSIGNMENT':
      return acceptJobCard(jobId, input);
    case 'DECLINE_ASSIGNMENT':
      return declineAssignment(jobId, {
        ...lifecycleInput,
        reasonCode: input.assignmentReason?.code ?? 'OTHER',
        reasonText: input.assignmentReason?.text ?? reason,
        ...(input.assignmentReason
          ? { suggestedSolution: input.assignmentReason.suggestedSolution }
          : {}),
        ...(input.assignmentReason?.proposedScheduledAt !== undefined
          ? { proposedScheduledAt: input.assignmentReason.proposedScheduledAt }
          : {}),
      });
    case 'RELEASE_ASSIGNMENT':
      return releaseAssignment(jobId, {
        ...lifecycleInput,
        reasonCode: input.assignmentReason?.code ?? 'OTHER',
        reasonText: input.assignmentReason?.text ?? reason,
        ...(input.assignmentReason
          ? { suggestedSolution: input.assignmentReason.suggestedSolution }
          : {}),
        ...(input.assignmentReason?.proposedScheduledAt !== undefined
          ? { proposedScheduledAt: input.assignmentReason.proposedScheduledAt }
          : {}),
      });
    case 'START':
      return startJobCard(jobId, input);
    case 'SUBMIT_FOR_APPROVAL':
      return submitJobCardForApproval(jobId, {
        ...input,
        ...(reason.trim() ? { note: reason.trim() } : {}),
        ...(input.followUpProposal ? { followUpProposal: input.followUpProposal } : {}),
      });
    case 'APPROVE': {
      const base = { ...input, ...(reason.trim() ? { note: reason.trim() } : {}) };
      return approveJobCard(jobId, input.followUp
        ? { ...base, followUp: input.followUp }
        : base);
    }
    case 'REQUEST_REVISION':
      return requestJobCardRevision(jobId, { ...input, revisionReason: reason });
    case 'WITHDRAW_FROM_APPROVAL':
      return withdrawJobCardFromApproval(jobId, input);
    case 'RESUME':
      return resumeJobCard(jobId, input);
    case 'CANCEL':
      // Cancel is never a pair command: the linked sale is not cancelled or
      // edited (SALE-002 §4.3), so the receipt never names it.
      return { ...(await cancelJobCard(jobId, { ...input, cancelReason: reason })), linkedSaleJobCardId: null };
    case 'RECORD_PAST_MEETING':
      if (!input.meetingAt) {
        throw new Error('meetingAt is required for RECORD_PAST_MEETING');
      }
      return recordPastMeeting(jobId, {
        clientActionId: input.clientActionId,
        expectedVersion: input.expectedVersion,
        meetingAt: input.meetingAt,
      });
    default: {
      const _exhaustive: never = command;
      throw new Error(`Unsupported lifecycle command: ${_exhaustive}`);
    }
  }
}

export function JobDetailScreen({ jobId, user, onChanged, onCreateFollowUp, onOpenMessaging, onRevalidate }: JobDetailScreenProps) {
  const sessionKey = JSON.stringify([jobId, user.id, user.organizationId, user.role, user.isActive]);
  return <JobDetailSessionScreen onRevalidate={onRevalidate} key={sessionKey} jobId={jobId} user={user} onChanged={onChanged} onCreateFollowUp={onCreateFollowUp} onOpenMessaging={onOpenMessaging} />;
}

type JobDetailScreenProps = {
  onRevalidate?: () => void;
  jobId: string;
  user: CurrentUser;
  onChanged: () => void;
  onCreateFollowUp?: () => void;
  onOpenMessaging?: (conversationId: string) => void;
};

let sessionTokenCounter = 0;

function nextSessionToken() {
  sessionTokenCounter += 1;
  return sessionTokenCounter;
}

function JobDetailSessionScreen({ jobId, user, onChanged, onCreateFollowUp, onOpenMessaging, onRevalidate }: JobDetailScreenProps) {
  const [state, setState] = useState<DetailState>({ kind: 'loading' });
  // The lateness history is a collapsed disclosure below the workflow for
  // managers below the 64rem gate only (DECISIONS.md UI-005).
  const narrowDetail = useNarrowDetail();
  const setRouteRuntimeLabel = useSetRouteRuntimeLabel();
  // A definitive denial unmounts the record, including open forms. Keep
  // the write guard synchronous until a later canonical read settles.
  const blockedAccess = useRef<{
    source: 'revision' | 'verification' | 'detail'; version: number; type: JobCard['type'];
  } | null>(null);
  const [verificationRetryVersion, setVerificationRetryVersion] = useState<number | null>(null);
  // Scoped to this keyed card session. A child 404 can defer the final
  // access decision until after the mutation owner has been released.
  const [deliveryReceipt, setDeliveryReceipt] = useState('');
  const [cardAccessBlocked, setCardAccessBlocked] = useState(false);
  const [revisionRetryVersion, setRevisionRetryVersion] = useState<number | null>(null);
  useLayoutEffect(() => {
    setRouteRuntimeLabel(state.kind === 'ready' && !cardAccessBlocked ? state.detail.job.title : undefined);
  }, [setRouteRuntimeLabel, state, cardAccessBlocked]);
  const [messagingLookupKey, setMessagingLookupKey] = useState(0);
  const reassignmentSync = useReassignmentConversationSync(jobId, {
    onSynced: () => {
      setMessagingLookupKey((value) => value + 1);
    },
  });
  const handleRequestAssigneeSync = useCallback((conversationId: string, hint: AssigneeSyncHint) => {
    if (!isManagementUser(user)) return;
    reassignmentSync.offerFromHint(conversationId, hint);
  }, [reassignmentSync.offerFromHint, user]);
  const [pending, setPending] = useState(false);
  const [pendingCommand, setPendingCommand] = useState<DetailExecuteCommand | null>(null);
  const [startPendingPhase, setStartPendingPhase] = useState<'capturing' | 'submitting' | null>(null);
  const [submitPendingPhase, setSubmitPendingPhase] = useState<'capturing' | 'submitting' | null>(null);
  const [changeRequestSignal, setChangeRequestSignal] = useState(0);
  const [scheduleShiftSignal, setScheduleShiftSignal] = useState(0);
  const [scheduleCommit, setScheduleCommit] = useState<{ scheduledAt: string | null } | null>(null);
  const meetingConflictNoticeRef = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState('');
  const [messageIsError, setMessageIsError] = useState(false);
  const [committedChildReceipt, setCommittedChildReceipt] = useState<string | null>(null);
  const [committedChildTone, setCommittedChildTone] = useState<'confirmed' | 'info'>('confirmed');
  /** UI-FEEDBACK/A: a committed mutation whose canonical re-read failed. */
  const [committedStale, setCommittedStale] = useState<CommittedStaleNoticeState | null>(null);
  const committedStaleRef = useRef<CommittedStaleNoticeState | null>(null);
  const [meetingSubmissionError, setMeetingSubmissionError] = useState<ApiError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [timelineKey, setTimelineKey] = useState(0);
  /**
   * SALE-003.1B P2-01: counts every canonical detail the screen accepted, so
   * child read-only views can follow a realtime drain, a reconnect reconcile,
   * an explicit reload and a mutation settle through the one owning path.
   */
  const [canonicalRevision, setCanonicalRevision] = useState(0);
  const [lifecycleNoteKey, setLifecycleNoteKey] = useState(0);
  const [notesRealtimeKey, setNotesRealtimeKey] = useState(0);
  const [messagingActionVisible, setMessagingActionVisible] = useState(false);
  const [followUpChildrenCount, setFollowUpChildrenCount] = useState<number | null>(null);
  const [elapsedApprovalVersion, setElapsedApprovalVersion] = useState<number | null>(null);
  const [holdRevision, setHoldRevision] = useState(0);
  const [heldVersion,setHeldVersion] = useState<number|null>(null);
  const heldVersionRef = useRef<number|null>(null);
  const [releaseHeldSlot, setReleaseHeldSlot] = useState<boolean | null>(null);
  const [holdState, setHoldState] = useState<'ELAPSED' | 'EXPIRED'>();
  const updateHeldVersion = useCallback((version: number | null, state?: 'ELAPSED' | 'EXPIRED') => {
    if (state === 'EXPIRED') setElapsedApprovalVersion(null);
    setHoldState(state);
    if (heldVersionRef.current !== version) {
      heldVersionRef.current = version;
      setHeldVersion(version);
      setReleaseHeldSlot(null);
    }
  }, []);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [invalidationMutation, setInvalidationMutation] = useState<JobInvalidationMutationState>({ kind: 'idle' });
  const [dialog, setDialog] = useState<JobWorkflowDialogKind | null>(null);
  const fieldVerificationJob = state.kind === 'ready' && dialog?.kind === 'approve'
    && (state.detail.job.outcomeReader || state.detail.job.retrospectiveRecordedAt !== null)
    ? state.detail.job : null;
  // A lifecycle response can advance the displayed card before any canonical
  // refresh. Scope delayed child access checks to the actual displayed version.
  const displayedVersion = state.kind === 'ready' ? state.detail.job.version : null;
  const displayedVersionRef = useRef(displayedVersion);
  useLayoutEffect(() => { displayedVersionRef.current = displayedVersion; }, [displayedVersion]);
  const fieldVerification = useFieldVerification(fieldVerificationJob, user.id, onVerificationAccessLost, verificationAccessRevision);
  const fieldVerificationHeldPlan = fieldVerification.current?.status === 'historical'
    && fieldVerification.current.summary.plan?.kind === 'FOLLOW_UP_HOLD'
    && (fieldVerification.current.summary.plan.state === 'HELD'
      || fieldVerification.current.summary.plan.state === 'EXPIRED')
    ? fieldVerification.current.summary.plan
    : null;
  const hasHeldSlot = state.kind === 'ready'
    && state.detail.job.status === 'WAITING_APPROVAL'
    && (heldVersion === state.detail.job.version || fieldVerificationHeldPlan !== null);
  const heldSlotExpired = fieldVerificationHeldPlan?.state === 'EXPIRED'
    || (heldVersion === displayedVersion && holdState === 'EXPIRED');
  // A failed or delegated outcome read cannot undo an authoritative expiry conflict.
  const mustExpireHold = displayedVersion !== null && !heldSlotExpired
    && (elapsedApprovalVersion === displayedVersion || (heldVersion === displayedVersion && holdState === 'ELAPSED'));
  /**
   * SALE-002 §4.2/§8.1: pair commands answered with a coded redirect or a
   * non-coordinated pair state. Rendered as the server-named next action so a
   * stale single-card view never becomes a dead end.
   */
  const [pairGuidance, setPairGuidance] = useState<(SalePairGuidance & {
    saleId: string | null;
    saleStatus: JobCard['status'] | null;
    detached: boolean;
    redirect: SalePairRedirectCode | null;
    visitId: string | null;
  }) | null>(null);
  /**
   * OVR-5 §3.9: correction deadline draft of the open revision dialog, present
   * only when the job has an original submission deadline.
   */
  const [revisionCorrection, setRevisionCorrection] = useState<RevisionCorrectionDraft | null>(null);
  /**
   * OVR-5 §5.4: server `fieldErrors.deadlineExtensionReason` after a 400
   * DEADLINE_EXTENSION_REASON_REQUIRED, so the reason field appears even when
   * the scanner had not ticked when the page loaded.
   */
  const [deadlineExtensionError, setDeadlineExtensionError] = useState<string | null>(null);
  /** JOB-009: continuity draft, present only while cancelling a follow-up visit. */
  const [cancelContinuity, setCancelContinuity] = useState<{
    draft: FollowUpCancelContinuityDraft;
    inlineError: string | null;
  } | null>(null);
  /** JOB-010 release 2b: reason draft, present only while declining/releasing. */
  const [assignmentReason, setAssignmentReason] = useState<{
    draft: AssignmentReasonDraft;
    inlineError: string | null;
    /** RESCUE-002: inline error of the mandatory suggested-solution group. */
    suggestionError: string | null;
    /** JOB-012: inline error of the proposed-time field (RESCHEDULE_SELF). */
    scheduleError: string | null;
    /** RESCUE-002: server field error of the explanation textarea. */
    reasonTextError: string | null;
  } | null>(null);
  /**
   * JOB-010 release 2b: a management create/edit answer that the server
   * rejected with PAST_START_ACKNOWLEDGEMENT_REQUIRED. The retry replays the
   * same values plus the acknowledgement the user fills in.
   */
  const [pastStartAck, setPastStartAck] = useState<{
    title: string;
    description: string;
    run: (acknowledgement: PastStartAcknowledgement) => Promise<{ ok: true } | { ok: false; error: string }>;
    onShiftToFuture?: () => void;
  } | null>(null);
  const [pastStartAckPending, setPastStartAckPending] = useState(false);
  const [pastStartAckError, setPastStartAckError] = useState('');
  const pastStartAckOpenerRef = useRef<HTMLElement | null>(null);
  /**
   * UI-FEEDBACK/A: the drawer's focus target. It normally returns to the
   * opener, but a committed-but-stale save must land on the page notice
   * instead of the old save control that is still on screen.
   */
  const pastStartAckReturnFocusRef = useRef<HTMLElement | null>(null);
  const lastSavePatchErrorRef = useRef('');
  const [followUp, setFollowUp] = useState<{
    draft: FollowUpDraft | null;
    origin: FollowUpProposalOrigin | null;
    evaluation: CustomerScheduleEvaluation | null;
    assigneeName: string;
    assignees: RelatedName[];
    inlineError: string | null;
    /**
     * Staff AUTO no-slot fallback. False in the normal automatic path (the
     * server selects the slot); true only when a successful suggestion
     * response explicitly reports scheduledAt === null.
     */
    explicitScheduleAllowed: boolean;
    /**
     * Suggestion load failure message. Set only when the suggestion request
     * itself failed; never synthesized into a no-slot decision.
     */
    loadError: string | null;
    /**
     * Forces the Staff instructions disclosure open after a
     * required-instructions validation failure.
     */
    expandInstructions: boolean;
  } | null>(null);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [followUpLoadError, setFollowUpLoadError] = useState<string | null>(null);
  const followUpLoadTokenRef = useRef(0);
  const dialogTriggerRef = useRef<HTMLElement | null>(null);
  const dialogFocusRestoreEnabledRef = useRef(true);
  const mutationInFlight = useRef(false);
  /** UI-FEEDBACK/A: a post-commit drain is reconciling a known receipt. */
  const committedReceiptPendingRef = useRef(false);
  /** A terminal 403/404 ended the screen; no continuation may re-settle it. */
  const accessLostRef = useRef(false);
  // The component key includes actor, role, organization and card. A 401
  // unmounts the drawer but does not settle an earlier ambiguous cancellation.
  const [recoveryAttempt, showRecoveryAttempt] = useState<RecoveryCancellation['attempt']>(null);
  const recoverySession = useRef<'active' | 'masked' | 'checking'>('active');

  // A realtime GET can start and finish before the cancellation POST settles.
  // Capture ownership synchronously, independently of React render timing.
  const recoveryOwner = useRef<{
    attempt: NonNullable<RecoveryCancellation['attempt']>;
    minimumVersion: number;
  } | null>(null);

  function beginRecoveryCancellation(attempt: NonNullable<RecoveryCancellation['attempt']>) {
    const token = sessionLifetime.current.token;
    const owner = {
      attempt,
      minimumVersion: Math.max(attempt.input.expectedVersion, latestCanonicalDetail.current?.job.version ?? 0,
        recoveryOwner.current?.minimumVersion ?? 0),
    };
    recoveryOwner.current = owner;
    return () => recoveryOwner.current === owner && isOperationCurrent(token, attempt.id)
      && recoverySession.current === 'active';
  }

  function setRecoveryAttempt(attempt: RecoveryCancellation['attempt']) {
    if (!attempt) recoveryOwner.current = null;
    showRecoveryAttempt(attempt);
  }

  async function retrySessionRead() {
    if (recoverySession.current === 'checking') return;
    if (recoverySession.current === 'masked') {
      recoverySession.current = 'checking';
      try {
        const identity = await getCurrentUser();
        if (!sessionLifetime.current.active) return;
        if (!identity?.isActive || identity.mustChangePassword || identity.id !== user.id
          || identity.organizationId !== user.organizationId || identity.role !== user.role) {
          setRecoveryAttempt(null);
          onRevalidate?.();
          return;
        }
        recoverySession.current = 'active';
      } catch {
        // A network failure is not evidence that this is still the same user.
        return;
      } finally {
        if (recoverySession.current === 'checking') recoverySession.current = 'masked';
      }
    }
    setReloadKey(value => value + 1);
  }

  function loseRecoverySession() {
    enterTerminalAccessLostState('', true);
  }
  /** The terminal error screen takes focus when its trigger unmounted. */
  const terminalStateRef = useRef<HTMLElement>(null);
  const [pastMeetingDrawerOpen, setPastMeetingDrawerOpen] = useState(false);
  const [pastMeetingError, setPastMeetingError] = useState('');
  const [pastMeetingFieldError, setPastMeetingFieldError] = useState('');
  const pastMeetingTriggerRef = useRef<HTMLElement | null>(null);
  const pastMeetingReturnFocusRef = useRef<HTMLElement | null>(null);
  const lifecycleAttempt = useRef<{
    command: DetailExecuteCommand;
    input: StartJobCardInput & Partial<import('./jobs/jobs-api').MeetingDecisionInput> & {
      followUpProposal?: FollowUpProposalInput;
      followUp?: ApproveFollowUpInput;
      delivery?: ApproveDeliveryInput;
      followUpContinuity?: FollowUpCancelContinuity;
      assignmentReason?: {
        code: AssignmentReasonCode;
        text: string;
        suggestedSolution: AssignmentSuggestedSolution;
        proposedScheduledAt?: string;
      };
      correctionDueAt?: string;
      meetingAt?: string;
    };
    reason: string;
  } | null>(null);
  const withdrawEditAttempt = useRef<{
    job: JobCard & { type: 'SALES_MEETING' };
    clientActionId: string;
    expectedSaleVersion: number | null;
  } | null>(null);
  const [saleCorrectionLocked, setSaleCorrectionLocked] = useState(false);
  const saleCorrectionLockedRef = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  // The card lock survives drawer dismissal and changes to the editor's
  // edit capability. The ref also guards command entry before React renders.
  const meetingAttemptRef = useRef<MeetingWrite | null>(null);
  const [meetingAttempt, setMeetingAttempt] = useState<MeetingWrite | null>(null);
  const [preferenceReplayDenied, setPreferenceReplayDenied] = useState(false);
  const [meetingDraftDirty, setMeetingDraftDirty] = useState(false);
  // VISIT-SUBMIT-001: the decision panel asks the existing meeting editor to open.
  const [meetingOpenRequest, setMeetingOpenRequest] = useState<{ returnFocus: HTMLElement | null } | null>(null);
  const clearMeetingOpenRequest = useCallback(() => setMeetingOpenRequest(null), []);
  // VISIT-SUBMIT-001 C / UI-GUARD-001: an unsaved, in-flight or unconfirmed
  // meeting result lives only in this page; the shared guard asks before the
  // user leaves (reload/close via beforeunload, in-app links, back/forward).
  // The record is the job (pathname); query parameters never rebuild this screen.
  const meetingGuard = useUnsavedChanges(
    meetingAttempt !== null ? 'unconfirmed' : meetingDraftDirty ? (pending ? 'saving' : 'dirty') : null,
    'Görüşme sonucu',
    { sameRecord: samePathname },
  );

  function retainMeetingAttempt(input: MeetingWrite | null) {
    if (meetingAttemptRef.current === input) return;
    if (!input) setPreferenceReplayDenied(false);
    meetingAttemptRef.current = input;
    setMeetingAttempt(input);
  }
  const startCapture = useRef<{
    clientActionId: string;
    capture: StartLocationCapture;
  } | null>(null);
  // Slice 1: one-shot SUBMIT snapshot, retained per lifecycle attempt so
  // transport retry reuses the same capture and clientActionId.
  const submitCapture = useRef<{
    clientActionId: string;
    capture: ActionLocationCapture;
  } | null>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const [feedbackFocusRequest, setFeedbackFocusRequest] = useState(0);
  const [editing, setEditing] = useState(false);
  const [outcomeEditing, setOutcomeEditing] = useState(false);
  const recordEditing = useRef(false);
  useLayoutEffect(() => {
    recordEditing.current = editing || outcomeEditing || pastMeetingDrawerOpen;
  }, [editing, outcomeEditing, pastMeetingDrawerOpen]);
  // A terminal error replaces the record and the control that held focus;
  // keep keyboard and screen-reader users on the explanation, not on <body>.
  useLayoutEffect(() => {
    if (!cardAccessBlocked && (state.kind !== 'error' || state.retryable)) return;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    terminalStateRef.current?.focus();
  }, [state, cardAccessBlocked]);
  const [scheduleEditorOpen, setScheduleEditorOpen] = useState(false);
  const recordEditorOpen = editing || scheduleEditorOpen || outcomeEditing || pastMeetingDrawerOpen;
  /**
   * UI-010 P-1: a realtime stale state carries its reason. `deferred` means the
   * change could not be applied because an edit or command was in progress;
   * `failed` means the canonical read failed or did not settle (G-b).
   */
  const [realtimeStaleReason, setRealtimeStaleReason] = useState<'deferred' | 'failed' | null>(null);
  /**
   * UI-010 P-4: a drain that committed a newer record than the one displayed
   * announces it once in the same feedback slot.
   */
  const [realtimeRefreshNotice, setRealtimeRefreshNotice] = useState(false);
  const [saleOriginPending, setSaleOriginPending] = useState(false);
  const [realtimeReloadPending, setRealtimeReloadPending] = useState(false);
  const sessionLifetime = useRef({
    jobId,
    token: nextSessionToken(),
    active: true,
  });
  /**
   * SALE-002 §4.1: the visit's linked sale, discovered from existing reads and
   * reloaded whenever the visit version or either card's realtime key moves.
   * Only a visit card can carry a pair, so other types stay idle.
   */
  const [pairState, reloadPair, pairCurrent, isPairReadCurrent] = useVisitPairSale({
    visitId: jobId,
    visitType: state.kind === 'ready' ? state.detail.job.type : 'GENERAL_TASK',
    visitStatus: state.kind === 'ready' ? state.detail.job.status : 'NEW',
    visitAssignedTo: state.kind === 'ready' ? state.detail.job.assignedTo : '',
    visitVersion: state.kind === 'ready' ? state.detail.job.version : 0,
  });
  // A failed read cannot establish that a visit has no coordinated sale.
  // Also cover the render before the new snapshot's loading effect runs.
  const approvalPairRead = state.kind === 'ready' && state.detail.kind === 'SALES_MEETING'
    && state.detail.job.status === 'WAITING_APPROVAL'
    ? !pairCurrent || pairState.kind === 'idle' || pairState.kind === 'loading'
      ? 'loading' : pairState.kind === 'error' ? 'error' : undefined
    : undefined;
  const decision = useMeetingDecision(
    state.kind === 'ready' ? state.detail.job : null,
    state.kind === 'ready' && state.detail.kind === 'SALES_MEETING' ? state.detail.meetingDetails : null,
    dialog?.kind, coordinatedPairSale(), pending || uncertain);
  /**
   * SALE-002 §8.2: the optional "Teslim işi aç" draft of the open approve
   * dialog. It exists only while the approval completes a sale, either through
   * the visit pair (the coordinated sale is `WAITING_APPROVAL`) or because this
   * IS the independent sale's own approval.
   */
  const [storedDelivery, setSaleDelivery] = useState<{
    saleId: string;
    itemsKey: string;
    linesEdited: boolean;
    review: 'unchanged' | 'pending' | 'confirmed';
    draft: SaleDeliveryDraft;
    errors: SaleDeliveryErrors | null;
  } | null>(null);
  const saleDeliveryFailureSeq = useRef(0);
  const approveDeliverySource: SaleDeliverySource | null = (() => {
    if (dialog?.kind !== 'approve' || state.kind !== 'ready') return null;
    const detail = state.detail;
    if (detail.kind === 'SALES_MEETING') {
      if (!pairCurrent || pairState.kind !== 'ready' || !pairState.coordinated
        || !approvalCompletesSale(pairState.sale)) return null;
      return {
        saleId: pairState.sale.id,
        title: pairState.sale.title,
        assignedTo: pairState.sale.assignedTo,
        customerName: detail.job.customer?.name ?? null,
        customerActive: true,
        items: pairState.sale.items,
        independent: false,
      };
    }
    if (detail.kind === 'SALE' && detail.job.status === 'WAITING_APPROVAL' && detail.job.customerId) {
      return {
        saleId: detail.job.id,
        title: detail.job.title,
        assignedTo: detail.job.assignedTo,
        customerName: detail.job.customer?.name ?? null,
        customerActive: true,
        items: detail.saleDetails.items,
        independent: true,
      };
    }
    return null;
  })();
  const approveDeliverySourceId = approveDeliverySource?.saleId ?? null;
  // A version-only refresh preserves the reviewed draft. Product or quantity
  // changes invalidate that review even if the sale id stays the same.
  const itemsKey = JSON.stringify(approveDeliverySource?.items);
  const saleDelivery = storedDelivery?.saleId === approveDeliverySourceId && storedDelivery?.itemsKey === itemsKey
    ? storedDelivery : null;
  const deliveryBlocked = Boolean(approveDeliverySource && (!saleDelivery
    || (saleDelivery.draft.enabled && saleDelivery.review === 'pending')));
  useEffect(() => {
    if (dialog?.kind !== 'approve') setSaleDelivery(null);
  }, [dialog?.kind]);
  useEffect(() => {
    if (approveDeliverySource === null) return;
    const defaults = createSaleDeliveryDraft(approveDeliverySource, new Date());
    setSaleDelivery(current => {
      if (!current || current.saleId !== approveDeliverySource.saleId) {
        return { saleId: approveDeliverySource.saleId, itemsKey, linesEdited: false,
          review: 'unchanged', draft: defaults, errors: null };
      }
      if (current.itemsKey === itemsKey) return current;
      return {
        ...current, itemsKey, review: 'pending', errors: null,
        draft: { ...current.draft, lines: current.linesEdited ? current.draft.lines : defaults.lines },
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approveDeliverySourceId, itemsKey]);
  useLayoutEffect(() => {
    const lifetime = sessionLifetime.current;
    lifetime.active = true;
    return () => {
      lifetime.active = false;
    };
  }, []);
  const realtimeDrain = useRef<{
    sessionToken: number;
    drainToken: number;
    promise: Promise<boolean>;
  } | null>(null);
  const drainTokenCounter = useRef(0);
  const realtimeDrainRequested = useRef(false);
  const realtimeReloadRequested = useRef(false);
  const realtimeReloadOwner = useRef<{
    sessionToken: number;
    reloadToken: number;
    promise: Promise<void>;
  } | null>(null);
  const reloadTokenCounter = useRef(0);
  const realtimeInvalidationGeneration = useRef(0);
  const reconciledRealtimeGeneration = useRef(0);
  const checkedAccessGeneration = useRef(0);
  /** Counts fully reconciled canonical reads, so a caller can tell success. */
  const reconciledReadCount = useRef(0);
  /**
   * RESCUE-004/D1: the latest canonical detail committed to the screen. A
   * delayed read for the same record tuple must not replace it with an older
   * server evaluation (`recoveryTiming.evaluatedAt`). A rejected read returns
   * false; callers must not treat it as a reconciled or fresh answer.
   */
  const minimumDeliveryVersion = useRef(0);
  const latestCanonicalDetail = useRef<LoadedJobDetail | null>(null);
  // A live invalidation can take over an initial load or same-session retry.
  // Only the read that settles the opening may acknowledge the notification.
  const openingPending = useRef(false);
  const minimumPreferenceVersion = useRef(0);
  const continueWithoutReceipt = useCallback((job: JobCard) => {
    const attempt = meetingAttemptRef.current;
    if (!attempt || !('timePreference' in attempt) || job.version <= attempt.expectedVersion
      || latestCanonicalDetail.current?.job !== job || mutationOwner.current || blockedAccess.current
      || !sessionLifetime.current.active) return;
    retainMeetingAttempt(null);
    setMessage(supersededPreference);
    setMessageIsError(false);
    setFeedbackFocusRequest(value => value + 1);
  }, []);

  function commitCanonicalDetail(detail: LoadedJobDetail, generationAtStart: number): boolean {
    if (recoverySession.current !== 'active') return false;
    const recovery = recoveryOwner.current;
    if (recovery && (detail.job.id !== jobId || detail.job.organizationId !== user.organizationId
      || detail.job.version < recovery.minimumVersion)) return false;
    if (detail.job.version < minimumDeliveryVersion.current) return false;
    const current = latestCanonicalDetail.current;
    if (current !== null && isOlderRecoverySnapshot(detail.job, current.job)) {
      return false;
    }
    if (detail.job.version < minimumPreferenceVersion.current) return false;
    const blocked = blockedAccess.current;
    if (blocked) {
      if (generationAtStart !== realtimeInvalidationGeneration.current || detail.kind !== blocked.type
        || detail.job.id !== jobId || detail.job.organizationId !== user.organizationId
        || detail.job.version < blocked.version) return false;
      if (blocked.source === 'revision') {
        if (detail.kind !== 'SALES_MEETING' || detail.job.assignedTo !== user.id) return false;
        setRevisionRetryVersion(blocked.version);
      } else if (blocked.source === 'verification') {
        if (!isManagementUser(user)) return false;
        setVerificationRetryVersion(detail.job.version);
      }
      blockedAccess.current = null;
      setCardAccessBlocked(false);
    }
    if (detail.kind !== 'SALES_MEETING' || !detail.job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')) {
      const attempt = meetingAttemptRef.current;
      if (attempt && 'timePreference' in attempt) setPreferenceReplayDenied(true);
      else retainMeetingAttempt(null);
    }
    // Keep the newest authorized version through masking and historical replays.
    if (minimumPreferenceVersion.current > 0 || (meetingAttemptRef.current && 'timePreference' in meetingAttemptRef.current)) {
      minimumPreferenceVersion.current = detail.job.version;
    }
    if (recovery) recovery.minimumVersion = detail.job.version;
    latestCanonicalDetail.current = detail;
    accessLostRef.current = false;
    setState({ kind: 'ready', detail });
    if (openingPending.current) {
      openingPending.current = false;
      // Notification reconciliation must never fail the loaded job view.
      markNotificationsReadByEntity('job-card', jobId).catch(() => {});
    }
    // Every accepted canonical detail (initial load, realtime drain, reconnect
    // reconcile, explicit reload, mutation settle) advances this counter.
    setCanonicalRevision((value) => value + 1);
    return true;
  }

  /**
   * A 403/404 deferred because a newer mutation started; access must be
   * rechecked once that mutation ends unless a newer canonical read already
   * proved it.
   */
  const accessRecheckPending = useRef(false);
  const mutationEpoch = useRef(0);
  const mutationOwner = useRef<{ sessionToken: number; operationToken: number } | null>(null);
  const mutationOperationToken = useRef(0);
  const MAX_REALTIME_DRAIN_ROUNDS = 4;

  function isOperationCurrent(sessionToken: number, operationJobId: string) {
    return sessionLifetime.current.active
      && sessionLifetime.current.jobId === operationJobId
      && sessionLifetime.current.token === sessionToken
      && jobId === operationJobId;
  }

  /**
   * The notice is read by async continuations (not only by render), so the ref
   * mirrors the state synchronously; `markReconciledThrough` uses it to turn a
   * temporary committed notice into its ordinary success receipt.
   */
  function updateCommittedStale(next: CommittedStaleNoticeState | null) {
    committedStaleRef.current = next;
    setCommittedStale(next);
  }

  function hasPendingRealtimeInvalidation() {
    return realtimeInvalidationGeneration.current > reconciledRealtimeGeneration.current;
  }

  /**
   * UI-010 P-1/P-2: record why the realtime change is not applied. A later
   * notice (or command) replaces any earlier refreshed status (P-4).
   */
  function markRealtimeStale(reason: 'deferred' | 'failed') {
    setRealtimeRefreshNotice(false);
    setRealtimeStaleReason(reason);
  }

  function markReconciledThrough(generationSnapshot: number) {
    if (generationSnapshot > reconciledRealtimeGeneration.current) {
      reconciledRealtimeGeneration.current = generationSnapshot;
    }
    if (realtimeInvalidationGeneration.current <= reconciledRealtimeGeneration.current) {
      reconciledReadCount.current += 1;
      accessRecheckPending.current = false;
      setRealtimeStaleReason(null);
      // A notice raised while a drain was incomplete is temporary: the next
      // real reconcile turns the stored receipt back into its normal success
      // message. Other notices are simply cleared.
      const settledNotice = committedStaleRef.current;
      if (settledNotice?.kind === 'committed') {
        setMessage(settledNotice.message);
        setMessageIsError(false);
      }
      updateCommittedStale(null);
      setSaleOriginPending(false);
    }
  }

  function startMutationOperation(meetingInput?: MeetingWrite) {
    if (blockedAccess.current !== null || saleCorrectionLockedRef.current
      || (meetingAttemptRef.current !== null && meetingAttemptRef.current !== meetingInput)) return null;
    const sessionToken = sessionLifetime.current.token;
    if (!sessionLifetime.current.active) return null;
    if (mutationOwner.current?.sessionToken === sessionToken) return null;
    const owner = { sessionToken, operationToken: ++mutationOperationToken.current };
    setDeliveryReceipt('');
    mutationOwner.current = owner;
    mutationInFlight.current = true;
    // UI-010 P-4: a command retires the refreshed status before its own state.
    setRealtimeRefreshNotice(false);
    // A previous access loss belongs to its own operation; a later realtime
    // read may have restored access, so every new mutation starts clean.
    accessLostRef.current = false;
    return owner;
  }

  function endMutationOperation(owner: { sessionToken: number; operationToken: number } | null) {
    if (owner && mutationOwner.current?.sessionToken === owner.sessionToken
      && mutationOwner.current?.operationToken === owner.operationToken) {
      mutationOwner.current = null;
      mutationInFlight.current = false;
      setPending(false);
      setPendingCommand(null);
      setStartPendingPhase(null);
      setSubmitPendingPhase(null);
      runPendingAccessRecheck();
    }
  }

  function maskCard(job: JobCard, source: 'revision' | 'verification' | 'detail') {
    blockedAccess.current = { source, type: job.type, version: job.version };
    setCardAccessBlocked(true);
    setMeetingOpenRequest(null);
    setDialog(null);
    setRealtimeStaleReason(null);
  }

  // Both history and customer verification can lose the card independently
  // of realtime. Invalidate in-flight reads before scheduling the next GET.
  const recheckCardAccess = useCallback((source: 'revision' | 'verification' | 'detail' | null) => {
    const job = latestCanonicalDetail.current?.job;
    if (!sessionLifetime.current.active || !job || job.id !== jobId) return;
    if (source) maskCard(job, source);
    realtimeInvalidationGeneration.current += 1;
    accessRecheckPending.current = true;
    if (mutationOwner.current === null) runPendingAccessRecheck();
  }, [jobId, state]);

  const recheckRevisionAccess = useCallback((error: ApiError) => {
    recheckCardAccess(error.status === 401 || error.code === 'JOB_CARD_NOT_FOUND' ? 'revision' : null);
  }, [recheckCardAccess]);

  /**
   * A deferred 403/404 that no newer reconciled read superseded is rechecked
   * once through the existing serialized drain (never a mutation).
   */
  function runPendingAccessRecheck() {
    if (!accessRecheckPending.current) return;
    accessRecheckPending.current = false;
    realtimeReloadRequested.current = true;
    void requestRealtimeDrain();
  }

  useEffect(() => {
    realtimeInvalidationGeneration.current = 0;
    reconciledRealtimeGeneration.current = 0;
    checkedAccessGeneration.current = 0;
    realtimeDrainRequested.current = false;
    realtimeReloadRequested.current = false;
    realtimeReloadOwner.current = null;
    realtimeDrain.current = null;
    minimumPreferenceVersion.current = 0;
    mutationEpoch.current = 0;
    mutationOwner.current = null;
    mutationInFlight.current = false;
    committedReceiptPendingRef.current = false;
    accessLostRef.current = false;
    latestCanonicalDetail.current = null;
    lifecycleAttempt.current = null;
    withdrawEditAttempt.current = null;
    setUncertain(false);
    retainMeetingAttempt(null);
    setMeetingDraftDirty(false);
    saleCorrectionLockedRef.current = false;
    setSaleCorrectionLocked(false);
    startCapture.current = null;
    submitCapture.current = null;
    dialogTriggerRef.current = null;
    dialogFocusRestoreEnabledRef.current = true;
    setRealtimeStaleReason(null);
    updateCommittedStale(null);
    setSaleOriginPending(false);
    setRealtimeReloadPending(false);
    setRealtimeRefreshNotice(false);
    setEditing(false);
    setPending(false);
    setPendingCommand(null);
    setMessage('');
    setMessageIsError(false);
    setCommittedChildReceipt(null);
    setCommittedChildTone('confirmed');
    setMeetingSubmissionError(null);
    setInvalidationMutation({ kind: 'idle' });
    setDialog(null);
    followUpLoadTokenRef.current += 1;
    setFollowUp(null);
    setFollowUpLoading(false);
    setFollowUpLoadError(null);
    setStartPendingPhase(null);
    setSubmitPendingPhase(null);
    setChangeRequestSignal(0);
    setScheduleShiftSignal(0);
    setPastStartAck(null);
    setPastStartAckPending(false);
    setPastStartAckError('');
    setPastMeetingDrawerOpen(false);
    setPastMeetingError('');
    setPastMeetingFieldError('');
    pastMeetingTriggerRef.current = null;
    pastMeetingReturnFocusRef.current = null;
  }, [jobId]);

  function failOpening(error?: unknown) {
    openingPending.current = false;
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
      enterTerminalAccessLostState(error.message, error.status === 401);
      return;
    }
    setState({
      kind: 'error',
      message: error instanceof ApiError ? error.message
        : error === undefined ? 'Erişim doğrulanamadı.' : 'İş yüklenemedi.',
      retryable: error instanceof ApiError ? error.retryable : true,
    });
  }

  useEffect(() => {
    setState({ kind: 'loading' });
    openingPending.current = true;
    latestCanonicalDetail.current = null;
    const sessionToken = sessionLifetime.current.token;
    // A retry while the current card is already being read joins that read.
    if (realtimeDrain.current?.sessionToken === sessionToken) return;
    let active = true;
    const epochAtStart = mutationEpoch.current;
    const generationAtStart = realtimeInvalidationGeneration.current;
    const isCurrent = () => active && isOperationCurrent(sessionToken, jobId)
      && mutationEpoch.current === epochAtStart
      && realtimeInvalidationGeneration.current === generationAtStart;
    loadJobDetail(jobId)
      .then((detail) => {
        if (!isCurrent()) return;
        if (!commitCanonicalDetail(detail, generationAtStart)) {
          failOpening();
          return;
        }
        markReconciledThrough(generationAtStart);
      })
      .catch((error) => {
        if (isCurrent()) failOpening(error);
      });
    return () => { active = false; };
  }, [jobId, reloadKey]);

  useEffect(() => {
    if (feedbackFocusRequest > 0) (meetingConflictNoticeRef.current ?? feedbackRef.current)?.focus();
  }, [feedbackFocusRequest]);

  // UI-FEEDBACK/A: a past-start acknowledgement retry that commits but fails
  // its canonical re-read must return drawer focus to the stale notice, not to
  // the old save control. Refs attach before layout effects, and the drawer
  // reads this ref when it restores focus after unmount.
  useLayoutEffect(() => {
    if (pastStartAck !== null || !committedStale) return;
    if (feedbackRef.current) pastStartAckReturnFocusRef.current = feedbackRef.current;
  }, [committedStale, pastStartAck]);

  useLayoutEffect(() => {
    if (pastMeetingDrawerOpen) return;
    if (committedStale !== null && feedbackRef.current) {
      pastMeetingReturnFocusRef.current = feedbackRef.current;
      return;
    }
    if (pastMeetingTriggerRef.current?.isConnected) {
      pastMeetingReturnFocusRef.current = pastMeetingTriggerRef.current;
      return;
    }
    if (feedbackRef.current) {
      pastMeetingReturnFocusRef.current = feedbackRef.current;
      return;
    }
    pastMeetingReturnFocusRef.current = document.querySelector<HTMLElement>(
      '[data-job-decision-panel="true"] button:not([disabled]), [data-job-detail="true"] a, [data-job-detail="true"] button:not([disabled])',
    );
  }, [committedStale, message, pastMeetingDrawerOpen]);

  function resetFollowUpState() {
    followUpLoadTokenRef.current += 1;
    setFollowUp(null);
    setFollowUpLoading(false);
    setFollowUpLoadError(null);
  }
  function closeDialog() {
    // Focus restoration is owned by ConfirmationAction / ReasonDialog.
    dialogFocusRestoreEnabledRef.current = true;
    setDialog(null);
    setReleaseHeldSlot(null);
    resetFollowUpState();
    setCancelContinuity(null);
    setAssignmentReason(null);
    setRevisionCorrection(null);
  }
  async function refreshTruth(followDeliveryInvalidation = true): Promise<'fresh' | 'rejected' | 'inactive'> {
    const operationJobId = jobId;
    const operationSession = sessionLifetime.current.token;
    const generationAtStart = realtimeInvalidationGeneration.current;
    const epochAtStart = mutationEpoch.current;
    const detail = await loadJobDetail(operationJobId);
    if (!isOperationCurrent(operationSession, operationJobId)) return 'inactive';
    if (mutationEpoch.current !== epochAtStart) {
      realtimeDrainRequested.current = true;
      return 'fresh';
    }
    // A delivery read behind the acknowledged write cannot settle a newer
    // invalidation. Consume that signal once, without repeating the PATCH.
    if (followDeliveryInvalidation && detail.job.version < minimumDeliveryVersion.current
      && realtimeInvalidationGeneration.current > generationAtStart) {
      return refreshTruth(false);
    }
    // RESCUE-004/D1: an older same-record evaluation was not committed, so it
    // cannot certify freshness or settle a committed receipt.
    if (!commitCanonicalDetail(detail, generationAtStart)) return 'rejected';
    setTimelineKey((value) => value + 1);
    setLifecycleNoteKey((value) => value + 1);
    markReconciledThrough(generationAtStart);
    return 'fresh';
  }

  /**
   * UI-FEEDBACK/A: keep the committed receipt separate from its canonical
   * re-read. `refreshTruth` stays the single serialized reconciliation path;
   * this wrapper only classifies its outcome. A 403/404 after a committed
   * mutation means access to the current record was lost: the screen becomes
   * the terminal error state, never a mutation failure and never the stale
   * record. Any other read failure is not a mutation failure: the notice offers
   * the existing serialized reload instead of starting a second read pipeline
   * or retrying the mutation.
   */
  function refreshAfterCommit(successMessage: string, operation?: CommittedStaleNoticeState['operation']) {
    return refreshAfterMutation({ kind: 'committed', message: successMessage, operation });
  }

  function verificationAccessRevision() {
    return mutationEpoch.current + ':' + reconciledReadCount.current;
  }

  function onVerificationAccessLost(status: number, revision?: string, code?: 'JOB_CARD_NOT_FOUND') {
    if (!sessionLifetime.current.active || accessLostRef.current) return;
    if (code === 'JOB_CARD_NOT_FOUND') {
      recheckCardAccess('verification');
      return;
    }
    if (status !== 401 && (displayedVersionRef.current !== displayedVersion
      || revision !== verificationAccessRevision())) {
      // A newer receipt or read crossed this denial. Queue a fresh canonical
      // read, including when a drain was already running or a write owns it.
      realtimeInvalidationGeneration.current += 1;
      accessRecheckPending.current = true;
      if (!mutationOwner.current) runPendingAccessRecheck();
      return;
    }
    // Retire outstanding continuations before entering the terminal view.
    // Only an authorized read started afterwards may restore the card.
    sessionLifetime.current.token = nextSessionToken();
    settleAccessLostLifecycleAttempt('APPROVE');
    enterTerminalAccessLostState('İşin güncel kaydına artık erişilemiyor.', status === 401);
  }

  function enterTerminalAccessLostState(errorMessage: string, sessionExpired = false) {
    if (!sessionExpired) setRecoveryAttempt(null);
    else if (recoveryOwner.current) {
      // Never accept a late POST result, even after revalidating the same identity.
      sessionLifetime.current.token = nextSessionToken();
      recoverySession.current = 'masked';
      showRecoveryAttempt(recoveryOwner.current.attempt);
    }
    accessLostRef.current = true;
    setElapsedApprovalVersion(null);
    retainMeetingAttempt(null);
    // Terminal: an older read still in flight must not reopen the record.
    mutationEpoch.current += 1;
    accessRecheckPending.current = false;
    // Invalidations queued before the loss are settled by it: they must not
    // start another read. A later realtime signal still drains normally.
    reconciledRealtimeGeneration.current = realtimeInvalidationGeneration.current;
    realtimeDrainRequested.current = false;
    realtimeReloadRequested.current = false;
    latestCanonicalDetail.current = null;
    setState({
      kind: 'error',
      message: errorMessage,
      sessionExpired,
      retryable: false,
    });
    setRealtimeStaleReason(null);
    updateCommittedStale(null);
    setMessage('');
    setMessageIsError(false);
  }

  async function refreshAfterMutation(
    notice: CommittedStaleNoticeState,
  ): Promise<'fresh' | 'stale' | 'inactive' | 'access-lost'> {
    const operationJobId = jobId;
    const operationSession = sessionLifetime.current.token;
    try {
      const read = await refreshTruth();
      if (read === 'inactive') return 'inactive';
      if (read === 'rejected') {
        updateCommittedStale(notice);
        setMessage('');
        return 'stale';
      }
      return 'fresh';
    } catch (caught) {
      if (!isOperationCurrent(operationSession, operationJobId)) return 'inactive';
      if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) {
        enterTerminalAccessLostState(
          notice.kind === 'committed'
            ? 'İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.'
            : caught.message,
          caught.status === 401,
        );
        return 'access-lost';
      }
      updateCommittedStale(notice);
      setMessage('');
      return 'stale';
    }
  }

  /**
   * UI-FEEDBACK/A P2-a: a successful canonical read does not by itself settle
   * queued realtime invalidations. `requestRealtimeDrain` reports whether this
   * continuation is still current, not whether its chain reconciled; a failed
   * chain leaves the invalidation pending and sets the realtime-stale state. The
   * committed receipt must not disappear in that case, so this wrapper moves it
   * to the committed-stale notice. The drain itself is unchanged.
   */
  async function drainAfterCommit(
    successMessage: string,
    operation?: CommittedStaleNoticeState['operation'],
  ): Promise<'settled' | 'stale' | 'inactive' | 'access-lost'> {
    // A 403/404 while this known receipt is being reconciled is reported with
    // the committed wording, never as a generic read failure.
    committedReceiptPendingRef.current = true;
    // Only invalidations known when this drain started decide the outcome; one
    // arriving after a successful drain is ordinary realtime work, not a failed
    // reconcile of this receipt.
    const generationAtStart = realtimeInvalidationGeneration.current;
    try {
      const settled = await requestRealtimeDrain();
      if (accessLostRef.current) return 'access-lost';
      if (!settled) return 'inactive';
      if (reconciledRealtimeGeneration.current < generationAtStart) {
        updateCommittedStale({ kind: 'committed', message: successMessage, operation });
        setMessage('');
        return 'stale';
      }
      return 'settled';
    } finally {
      committedReceiptPendingRef.current = false;
    }
  }

  async function reconcileInvalidationAttempt(
    attempt: JobInvalidationAttempt,
    waitingMessage: string,
    allowSameVersionRetry = true,
  ) {
    setInvalidationMutation({
      kind: 'reconciling', attempt, message: waitingMessage, checking: true,
    });
    const operationJobId = jobId;
    const operationSession = sessionLifetime.current.token;
    const generationAtStart = realtimeInvalidationGeneration.current;
    try {
      const detail = await loadJobDetail(operationJobId);
      if (!isOperationCurrent(operationSession, operationJobId)) return;
      // RESCUE-004/D1: an older same-record read keeps the screen and must not
      // advance the reconciled generation.
      if (commitCanonicalDetail(detail, generationAtStart)) {
        setTimelineKey((value) => value + 1);
        setLifecycleNoteKey((value) => value + 1);
        markReconciledThrough(generationAtStart);
      }
      onChanged();
      if (detail.job.status === 'INVALIDATED') {
        setInvalidationMutation({ kind: 'idle' });
        setMessage('Kayıt zaten geçersiz durumda.');
        setMessageIsError(false);
        setFeedbackFocusRequest((value) => value + 1);
        return;
      }
      if (allowSameVersionRetry
        && detail.job.status === attempt.sourceStatus
        && detail.job.version === attempt.expectedVersion) {
        setInvalidationMutation({
          kind: 'retry-ready',
          attempt,
          message: 'Kayıt aynı durumda. Sonucu doğrulamak için aynı işlemi yeniden deneyebilirsiniz.',
        });
        return;
      }
      setInvalidationMutation({ kind: 'error', message: 'İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.' });
      setMessage('İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.');
      setMessageIsError(true);
      setFeedbackFocusRequest((value) => value + 1);
    } catch {
      if (!isOperationCurrent(operationSession, operationJobId)) return;
      setInvalidationMutation({
        kind: 'reconciling',
        attempt,
        message: 'Güncel iş durumu alınamadı. Önce durumu yeniden kontrol edin.',
        checking: false,
      });
      setMessage('İşlem sonucu doğrulanamadı.');
      setMessageIsError(true);
      setFeedbackFocusRequest((value) => value + 1);
    }
  }

  async function recheckInvalidation() {
    const current = invalidationMutation;
    if (current.kind !== 'reconciling' && current.kind !== 'retry-ready') return;
    if (current.kind === 'reconciling' && current.checking) return;
    await reconcileInvalidationAttempt(current.attempt, 'Durum yeniden kontrol ediliyor…');
  }

  async function submitInvalidation(attempt: JobInvalidationAttempt) {
    if (state.kind !== 'ready'
      || state.detail.job.status === 'INVALIDATED'
      || user.role !== 'ADMIN'
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) return;
    const owner = startMutationOperation();
    if (!owner) return;
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setInvalidationMutation({ kind: 'submitting', attempt });
    setPending(true);
    setMessage('');
    setMessageIsError(false);
    setCommittedChildReceipt(null);
    setCommittedChildTone('confirmed');
    try {
      const input: JobCardInvalidationInput = {
        clientActionId: attempt.clientActionId,
        expectedVersion: attempt.expectedVersion,
        reasonCode: attempt.reasonCode,
        note: attempt.note,
      };
      const updated = await invalidateJobCard(operationJobId, input, attempt.sourceStatus);
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      const updatedDetail: LoadedJobDetail = state.detail.kind === 'SALES_MEETING'
        ? {
            ...state.detail,
            job: updated as JobCard & { type: 'SALES_MEETING' },
            meetingDetails: state.detail.meetingDetails === null
              ? null
              : { ...state.detail.meetingDetails, jobCardVersion: updated.version },
          }
        : { ...state.detail, job: updated } as LoadedJobDetail;
      latestCanonicalDetail.current = updatedDetail;
      setState({ kind: 'ready', detail: updatedDetail });
      setInvalidationMutation({ kind: 'idle' });
      setTimelineKey((value) => value + 1);
      setLifecycleNoteKey((value) => value + 1);
      setMessage('İş kaydı geçersiz kılındı.');
      setMessageIsError(false);
      setFeedbackFocusRequest((value) => value + 1);
      onChanged();
      if (hasPendingRealtimeInvalidation()) {
        if (!(await requestRealtimeDrain())) return;
      }
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      const error = caught instanceof ApiError ? caught : null;
      const ambiguous = error !== null && (
        error.code === 'ACTION_IN_PROGRESS'
        || error.code === 'NETWORK_ERROR'
        || error.code === 'INVALID_RESPONSE'
        || error.retryable
      );
      if (ambiguous) {
        setInvalidationMutation({
          kind: 'reconciling',
          attempt,
          message: error.code === 'ACTION_IN_PROGRESS'
            ? 'İşlem sonucu henüz kesinleşmedi. Önce kaydın durumunu kontrol edin.'
            : 'İşlem sonucu doğrulanamadı. Önce kaydın durumunu kontrol edin.',
          checking: false,
        });
        setMessage('İşlem sonucu doğrulanamadı.');
        setMessageIsError(true);
        setFeedbackFocusRequest((value) => value + 1);
      } else if (error?.code === 'VERSION_CONFLICT' || error?.code === 'JOB_ALREADY_INVALIDATED') {
        await reconcileInvalidationAttempt(
          attempt,
          error.code === 'JOB_ALREADY_INVALIDATED'
            ? 'Kayıt zaten geçersiz olabilir. Güncel durum kontrol ediliyor…'
            : 'İş güncellendi. Güncel durum kontrol ediliyor…',
        );
      } else if (error?.code === 'CLIENT_ACTION_REUSED') {
        await reconcileInvalidationAttempt(
          attempt,
          'İşlem kimliği daha önce kullanılmış. Güncel durum kontrol ediliyor…',
          false,
        );
      } else {
        setInvalidationMutation({
          kind: 'error',
          message: error?.message ?? 'İş kaydı geçersiz kılınamadı. Lütfen tekrar deneyin.',
        });
        setMessageIsError(true);
        setFeedbackFocusRequest((value) => value + 1);
      }
    } finally {
      endMutationOperation(owner);
    }
  }

  function shouldDeferRecordHydration(mode: 'background' | 'explicit') {
    return mode === 'background' && recordEditing.current;
  }

  async function reconcileRealtimeTruth() {
    if (editing || outcomeEditing || pastMeetingDrawerOpen) markRealtimeStale('deferred');
    if (pending || mutationOwner.current?.sessionToken === sessionLifetime.current.token) return;
    await requestRealtimeDrain('background');
  }

  // Resume a queued check when the write finishes, or apply deferred record
  // changes when the editor closes. An open legacy editor only checks access.
  useEffect(() => {
    if (realtimeStaleReason !== 'deferred') return;
    if (pending || uncertain || meetingAttempt || committedStale !== null) return;
    if (mutationOwner.current?.sessionToken === sessionLifetime.current.token) return;
    void requestRealtimeDrain('background');
  }, [realtimeStaleReason, editing, outcomeEditing, pastMeetingDrawerOpen, pending, uncertain, meetingAttempt, committedStale]);

  async function runRealtimeDrainChain(sessionToken: number, mode: 'background' | 'explicit'): Promise<boolean> {
    const operationJobId = jobId;
    function failRead() {
      if (openingPending.current) failOpening();
      else markRealtimeStale('failed');
    }
    // UI-010 P-4: the record the screen showed when this drain started decides
    // whether a committed read is a newer version worth announcing.
    const displayedVersion = latestCanonicalDetail.current?.job.version ?? null;
    let roundEpochAtStart = mutationEpoch.current;
    let generationAtStart = realtimeInvalidationGeneration.current;
    try {
      for (let round = 0; round < MAX_REALTIME_DRAIN_ROUNDS; round += 1) {
        generationAtStart = realtimeInvalidationGeneration.current;
        const epochAtStart = mutationEpoch.current;
        roundEpochAtStart = epochAtStart;
        let detail: LoadedJobDetail | null = null;
        if (shouldDeferRecordHydration(mode)) {
          await getJobCard(operationJobId);
        } else {
          detail = await loadJobDetail(operationJobId);
        }
        if (!isOperationCurrent(sessionToken, operationJobId)) return true;
        if (mutationEpoch.current !== epochAtStart) {
          realtimeDrainRequested.current = true;
          return true;
        }
        // An invalidation arriving during this read needs a newer response.
        // Do not hydrate an open draft from an intermediate generation.
        if (realtimeInvalidationGeneration.current !== generationAtStart) continue;

        // Access is current, but the editor owns its existing snapshot.
        // Recheck the live flag because it can open or close during the GET.
        if (shouldDeferRecordHydration(mode)) {
          checkedAccessGeneration.current = generationAtStart;
          markRealtimeStale('deferred');
          return true;
        }
        if (detail === null) continue;

        // An earlier version or evaluation cannot settle a canonical refresh.
        const currentVersion = latestCanonicalDetail.current?.job.version;
        if ((currentVersion !== undefined && detail.job.version < currentVersion)
          || !commitCanonicalDetail(detail, generationAtStart)) {
          failRead();
          return false;
        }
        markReconciledThrough(generationAtStart);
        if (displayedVersion !== null && detail.job.version > displayedVersion) {
          setRealtimeRefreshNotice(true);
        }
        return true;
      }
      if (isOperationCurrent(sessionToken, operationJobId)) {
        failRead();
      }
      return false;
    } catch (error) {
      // Same guard as the success branch: a read that started before a later
      // mutation must not decide the screen, not even with a 403/404.
      if (isOperationCurrent(sessionToken, operationJobId)
        && mutationEpoch.current !== roundEpochAtStart) {
        realtimeDrainRequested.current = true;
        // Completion order does not prove which read is newer, so a deferred
        // 403/404 is always rechecked once; an extra read is the safe cost.
        // A screen already in terminal access loss needs no recheck.
        if (!accessLostRef.current
          && error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          accessRecheckPending.current = true;
          // If the newer operation already ended, nobody else will recheck:
          // do it after this chain settles.
          if (mutationOwner.current === null) setTimeout(runPendingAccessRecheck, 0);
        }
        return true;
      }
      if (isOperationCurrent(sessionToken, operationJobId)) {
        // A newer signal owns the opening or masked access check, including errors.
        if ((openingPending.current || blockedAccess.current)
          && generationAtStart !== realtimeInvalidationGeneration.current) return true;
        if (openingPending.current) {
          failOpening(error);
        } else if (state.kind === 'ready' && error instanceof ApiError
          && [401, 403, 404].includes(error.status)) {
          if (error.status === 401 && recoveryOwner.current) {
            loseRecoverySession();
            return false;
          }
          setRecoveryAttempt(null);
          const attempt = meetingAttemptRef.current;
          if (attempt && 'timePreference' in attempt) {
            // Keep the card masked. Retrying access must only issue reads.
            maskCard(state.detail.job, 'detail');
            setPreferenceReplayDenied(true);
            if (error.status === 401) onRevalidate?.();
            markRealtimeStale('failed');
            return false;
          }
          accessLostRef.current = true;
          setEditing(false);
          setPastMeetingDrawerOpen(false);
          retainMeetingAttempt(null);
          // Terminal: an older read still in flight must not reopen the record.
          mutationEpoch.current += 1;
          accessRecheckPending.current = false;
          latestCanonicalDetail.current = null;
          setState({
            kind: 'error',
            sessionExpired: error.status === 401,
            message: committedReceiptPendingRef.current
              || committedStaleRef.current?.kind === 'committed'
              ? 'İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.'
              : error.code === 'REQUEST_FAILED' ? 'İşin güncel kaydına artık erişilemiyor.' : error.message,
            retryable: false,
          });
          setRealtimeStaleReason(null);
          updateCommittedStale(null);
        } else markRealtimeStale('failed');
      }
      // A failed read cannot settle queued invalidations. Stop this drain;
      // a new signal or explicit retry may reconcile it without a hot loop.
      return false;
    }
  }
  async function requestRealtimeDrain(mode: 'background' | 'explicit' = 'explicit'): Promise<boolean> {
    if (recoverySession.current !== 'active') return false;
    function needsRead() {
      return hasPendingRealtimeInvalidation()
        && (!shouldDeferRecordHydration(mode)
          || checkedAccessGeneration.current < realtimeInvalidationGeneration.current);
    }
    const operationJobId = jobId;
    const sessionToken = sessionLifetime.current.token;
    for (;;) {
      if (!isOperationCurrent(sessionToken, operationJobId)) return false;
      const active = realtimeDrain.current;
      if (active && active.sessionToken === sessionToken) {
        realtimeDrainRequested.current = true;
        const settled = await active.promise;
        realtimeDrainRequested.current = false;
        if (!isOperationCurrent(sessionToken, operationJobId)) return false;
        if (!settled) return true;
        if (!shouldDeferRecordHydration(mode)) realtimeReloadRequested.current = false;
        if (!needsRead()) return true;
        continue;
      }
      if (!needsRead() && (!realtimeReloadRequested.current || shouldDeferRecordHydration(mode))) {
        return true;
      }
      realtimeReloadRequested.current = false;
      realtimeDrainRequested.current = false;
      const drainToken = ++drainTokenCounter.current;
      const chain = runRealtimeDrainChain(sessionToken, mode);
      realtimeDrain.current = { sessionToken, drainToken, promise: chain };
      let settled = true;
      try {
        settled = await chain;
      } finally {
        if (realtimeDrain.current?.sessionToken === sessionToken
          && realtimeDrain.current?.drainToken === drainToken) {
          realtimeDrain.current = null;
        }
      }
      if (!isOperationCurrent(sessionToken, operationJobId)) return false;
      if (!settled) return true;
      if (!realtimeDrainRequested.current) return true;
      realtimeDrainRequested.current = false;
    }
  }
  /**
   * UI-FEEDBACK/B: a new manager decision retires the previous page receipt
   * before its own request starts. A repeated success with identical wording
   * must be a new live-region update, not a silent text mutation.
   */
  function clearChildReceipt() {
    setDeliveryReceipt('');
    mutationEpoch.current += 1;
    setRealtimeRefreshNotice(false);
    setCommittedChildReceipt(null);
    setCommittedChildTone('confirmed');
    setMessage('');
    setMessageIsError(false);
  }

  /**
   * UI-FEEDBACK/B: a manager decision made inside a child section owns the same
   * committed-receipt boundary as an in-page command. The receipt is announced
   * once by the page so it survives the child section unmounting; a failed or
   * inaccessible canonical read keeps the existing committed-stale / terminal
   * access-lost states instead of surfacing a false mutation failure. The
   * helper never throws for a read failure, so a committed child mutation is
   * never re-sent by a caller that caught one.
   */
  async function settleChildCommit(
    receipt: string, tone: 'confirmed' | 'info' = 'confirmed', operation?: CommittedStaleNoticeState['operation'],
  ) {
    setCommittedChildReceipt(receipt);
    setCommittedChildTone(tone);
    // A child decision is a mutation too: invalidate reads that started before
    // the server accepted it, exactly like the in-page handlers do before their
    // request. An older realtime/refresh read must never overwrite the receipt
    // with pre-decision truth when it completes last.
    mutationEpoch.current += 1;
    // Like startMutationOperation: an earlier access loss belongs to its own
    // operation; this decision starts clean. Within the operation the flag is
    // only set by a terminal answer and is never cleared by its own reads.
    accessLostRef.current = false;
    let read = await refreshAfterCommit(receipt, operation);
    if (read === 'access-lost' || read === 'inactive') return;
    if (read === 'fresh') {
      const drain = await drainAfterCommit(receipt, operation);
      if (drain === 'access-lost' || drain === 'inactive') return;
      if (drain === 'stale') read = 'stale';
    }
    if (read === 'fresh') {
      setMessage(receipt);
      setMessageIsError(false);
      setTimelineKey((value) => value + 1);
    }
    // A fresh receipt or a committed-stale notice must own focus; the child
    // section (and its local status line) may be gone by then.
    setFeedbackFocusRequest((value) => value + 1);
    // A child decision has no mutation owner; settle any deferred access check
    // its own read did not supersede (e.g. that read failed transiently).
    runPendingAccessRecheck();
  }

  async function reloadStaleTruth() {
    const operationJobId = jobId;
    const sessionToken = sessionLifetime.current.token;
    if (pending) return;
    const activeReload = realtimeReloadOwner.current;
    if (activeReload && activeReload.sessionToken === sessionToken) {
      await activeReload.promise;
      return;
    }
    setRealtimeReloadPending(true);
    realtimeReloadRequested.current = true;
    const reloadToken = ++reloadTokenCounter.current;
    const operation = (async () => {
      try {
        await requestRealtimeDrain();
      } finally {
        realtimeReloadRequested.current = false;
      }
    })();
    realtimeReloadOwner.current = { sessionToken, reloadToken, promise: operation };
    try {
      await operation;
    } finally {
      if (realtimeReloadOwner.current?.sessionToken === sessionToken
        && realtimeReloadOwner.current?.reloadToken === reloadToken) {
        realtimeReloadOwner.current = null;
      }
      if (isOperationCurrent(sessionToken, operationJobId)) {
        setRealtimeReloadPending(false);
      }
    }
  }
  /**
   * UI-FEEDBACK/B: the committed-stale safety reload is also a fresh canonical
   * read, so the activity timeline must refetch even when realtime is offline
   * and nothing else bumps `timelineKey`.
   */
  /** Serialized reload for children; resolves true only after a reconciled read. */
  async function reloadCommittedTruth(): Promise<boolean> {
    const before = reconciledReadCount.current;
    await reloadStaleTruth();
    setTimelineKey((value) => value + 1);
    return reconciledReadCount.current > before;
  }

  /**
   * JOB-015 / RESCUE-004/D3B: the detail page owns the one canonical risk
   * boundary read. The drawer and section only render its state. A mutation
   * defers the read instead of turning a temporary lock into a stale risk.
   */
  async function refreshRecoveryRiskCanonical(): Promise<RecoveryRiskRefreshResult> {
    if (pending || mutationOwner.current !== null) return 'blocked';
    try {
      return (await reloadCommittedTruth()) ? 'fresh' : 'stale';
    } catch {
      return 'stale';
    }
  }
  const recoveryRiskJob = state.kind === 'ready' ? state.detail.job : null;
  const recoveryRiskRefresh = useRecoveryRiskBoundaryRefresh({
    enabled: state.kind === 'ready' && isManagementUser(user),
    job: recoveryRiskJob,
    refresh: refreshRecoveryRiskCanonical,
    getLatestJob: () => latestCanonicalDetail.current?.job ?? null,
    isBlocked: () => pending || mutationOwner.current !== null,
  });
  // Named so child job-detail listeners can be told apart from the page's
  // canonical reconciliation handler without matching source text.
  function handleJobDetailRealtimeInvalidation() {
    realtimeInvalidationGeneration.current += 1;
    if (state.kind === 'ready' && state.detail.kind === 'SALE') setSaleOriginPending(true);
    void reconcileRealtimeTruth();
  }
  useRealtimeInvalidation([`job-detail:${jobId}`,
    ...(state.kind === 'ready' && state.detail.kind === 'SALE' ? ['sale-origin-context:' + user.id] : []),
  ], handleJobDetailRealtimeInvalidation);
  useRealtimeInvalidation([`job-notes:${jobId}`], () => {
    setNotesRealtimeKey((value) => value + 1);
  });
  function presentationFor(detail: LoadedJobDetail): JobWorkflowPresentation {
    return deriveJobWorkflowPresentation({
      job: detail.job,
      user,
      workflowContext: detail.job.workflowContext,
      deliveryItems: detail.kind === 'PRODUCT_DELIVERY' ? detail.deliveryItems : [],
      meetingDetails: detail.kind === 'SALES_MEETING' ? detail.meetingDetails : null,
    });
  }
  /**
   * VISIT-SUBMIT-001: a NEW meeting submission needs the server's permission,
   * canonical readiness, a clean draft and no unresolved meeting write. The
   * exact replay of an uncertain lifecycle attempt is never gated here.
   */
  function meetingSubmitGateFor(detail: LoadedJobDetail): MeetingSubmitGate | null {
    if (detail.kind !== 'SALES_MEETING') return null;
    const { allowedActions } = detail.job.workflowContext;
    return deriveMeetingSubmitGate({
      type: detail.job.type,
      status: detail.job.status,
      allowedCommands: detail.job.workflowContext.allowedCommands,
      readiness: detail.job.workflowContext.submissionReadiness,
      draftDirty: meetingDraftDirty,
      writeUncertain: meetingAttemptRef.current !== null || meetingAttempt !== null,
      savedDeclaration: Boolean(detail.meetingDetails?.draft),
      draftReadOnly: isReadOnlyDeclaration(detail.job, detail.meetingDetails),
      canEditMeeting: allowedActions.includes('VIEW_MEETING_RESULT')
        && allowedActions.includes('EDIT_MEETING_RESULT')
        && detail.meetingDetails !== null && !editing,
    });
  }
  /**
   * SALE-002 §4.2: the linked sale only coordinates while it is active and
   * shares the visit's assignee. Anything else omits `expectedSaleVersion`.
   */
  function coordinatedPairSale() {
    return pairState.kind === 'ready' && pairState.coordinated ? pairState.sale : null;
  }
  /** Sale card only: the readable source visit, for pair guidance targets. */
  function saleSourceVisitId(): string | null {
    if (state.kind !== 'ready' || state.detail.kind !== 'SALE') return null;
    const source = state.detail.saleDetails.sourceVisit;
    return source.kind === 'SALE_FROM_VISIT' && source.access === 'FULL' ? source.id : null;
  }
  /** Visit card only: the discovered linked sale, for conflict targets. */
  function salePairId(): string | null {
    return pairState.kind === 'ready' ? pairState.sale.id : null;
  }
  /**
   * UI-FEEDBACK/A: a committed lifecycle command whose canonical read was
   * answered with 403/404 is finished. The record is inaccessible, so the
   * frozen attempt, its captures and any open dialog must not survive to be
   * replayed by a later realtime read.
   */
  function settleAccessLostLifecycleAttempt(command: DetailExecuteCommand) {
    lifecycleAttempt.current = null;
    setUncertain(false);
    if (command === 'START') startCapture.current = null;
    if (command === 'SUBMIT_FOR_APPROVAL') submitCapture.current = null;
    setDialog(null);
    setPastMeetingDrawerOpen(false);
    setPastMeetingError('');
    setPastMeetingFieldError('');
    resetFollowUpState();
    setCancelContinuity(null);
    setAssignmentReason(null);
    setRevisionCorrection(null);
  }
  // Every rejected command must reconcile access before showing the old card or a new action.
  async function refreshAfterRejection(command?: DetailExecuteCommand) {
    const session = sessionLifetime.current.token;
    const epoch = mutationEpoch.current;
    try {
      return await refreshTruth();
    } catch (error) {
      if (!isOperationCurrent(session, jobId) || epoch !== mutationEpoch.current) return 'inactive';
      if (!(error instanceof ApiError) || ![401, 403, 404].includes(error.status)) throw error;
      if (command) settleAccessLostLifecycleAttempt(command);
      setPairGuidance(null);
      if (error.status === 404 && !(error instanceof MissingParentCard)) {
        recheckCardAccess('detail');
      } else {
        enterTerminalAccessLostState(error.message, error.status === 401);
      }
      return 'inactive';
    }
  }

  async function execute(
    command: DetailExecuteCommand,
    reason = '',
    extra?: {
      fieldVerification?: FieldVerificationInput;
      followUpProposal?: FollowUpProposalInput;
      followUp?: ApproveFollowUpInput;
      delivery?: ApproveDeliveryInput;
      followUpContinuity?: FollowUpCancelContinuity;
      assignmentReason?: {
        code: AssignmentReasonCode;
        text: string;
        suggestedSolution: AssignmentSuggestedSolution;
        proposedScheduledAt?: string;
      };
      correctionDueAt?: string;
      meetingAt?: string;
    },
  ) {
    if (state.kind !== 'ready' || mutationOwner.current?.sessionToken === sessionLifetime.current.token) return;
    if (withdrawEditAttempt.current || (lifecycleAttempt.current && lifecycleAttempt.current.command !== command)) return;
    if ((command === 'APPROVE' || command === 'REQUEST_REVISION') && !lifecycleAttempt.current
      && decision && (!decision.input || approvalPairRead || !isPairReadCurrent())) return;
    if (command === 'APPROVE' && !lifecycleAttempt.current
      && (mustExpireHold || approvalPairRead || deliveryBlocked || !isPairReadCurrent())) return;
    // VISIT-SUBMIT-001: only a new submission is gated; a retained attempt is
    // the exact replay of an uncertain request and must stay reachable.
    if (command === 'SUBMIT_FOR_APPROVAL' && !lifecycleAttempt.current
      && meetingSubmitGateFor(state.detail) !== null) return;
    const owner = startMutationOperation();
    if (!owner) return;
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setPending(true); setPendingCommand(command); setMessage(''); setMessageIsError(false); setMeetingSubmissionError(null);
    setCommittedChildReceipt(null); setCommittedChildTone('confirmed');
    setPastMeetingError(''); setPastMeetingFieldError('');
    updateCommittedStale(null);
    setPairGuidance(null);
    const retained = lifecycleAttempt.current;
    const input = retained?.input ?? { clientActionId: crypto.randomUUID(), expectedVersion: state.detail.job.version };
    const presentation = presentationFor(state.detail);
    try {
      let commandInput: StartJobCardInput & {
        fieldVerification?: FieldVerificationInput;
        releaseHeldSlot?: true;
        followUpProposal?: FollowUpProposalInput;
        followUp?: ApproveFollowUpInput;
        delivery?: ApproveDeliveryInput;
        followUpContinuity?: FollowUpCancelContinuity;
        assignmentReason?: {
          code: AssignmentReasonCode;
          text: string;
          suggestedSolution: AssignmentSuggestedSolution;
          proposedScheduledAt?: string;
        };
        correctionDueAt?: string;
        meetingAt?: string;
        expectedSaleVersion?: number;
        meetingContractVersion?: 2;
      } = input;
      if (!retained && command === 'START' && state.detail.job.workflowContext.startLocationCaptureEnabled) {
        if (startCapture.current?.clientActionId !== input.clientActionId) {
          setStartPendingPhase('capturing');
          const capture = await captureActionLocation();
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
          startCapture.current = { clientActionId: input.clientActionId, capture };
        }
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        setStartPendingPhase('submitting');
        commandInput = { ...input, locationCapture: startCapture.current.capture };
      }
      // Slice 1: SUBMIT snapshot is advisory; an unavailable capture still
      // submits. The capture is bound to the attempt so uncertain retry
      // never recaptures and never rotates the clientActionId.
      if (!retained && command === 'SUBMIT_FOR_APPROVAL' && state.detail.job.workflowContext.submitLocationCaptureEnabled) {
        if (submitCapture.current?.clientActionId !== input.clientActionId) {
          setSubmitPendingPhase('capturing');
          const capture = await captureActionLocation();
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
          submitCapture.current = { clientActionId: input.clientActionId, capture };
        }
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        setSubmitPendingPhase('submitting');
        commandInput = { ...input, locationCapture: submitCapture.current.capture };
      }
      if (!retained) {
        if (command === 'SUBMIT_FOR_APPROVAL' && state.detail.kind === 'SALES_MEETING'
          && state.detail.meetingDetails?.draft) {
          // Freeze the query contract together with the original retry body and pair version.
          commandInput = { ...commandInput, meetingContractVersion: 2 };
        } else if (extra?.followUpProposal) commandInput = { ...commandInput, followUpProposal: extra.followUpProposal };
        if (decision?.input && (command === 'APPROVE' || command === 'REQUEST_REVISION')) {
          commandInput = { ...commandInput, ...decision.input };
        } else if (extra?.followUp) commandInput = { ...commandInput, followUp: extra.followUp };
        // §5.4: the delivery is frozen with the attempt (body, key and all), so
        // an uncertain retry replays it byte-identically.
        if (command === 'APPROVE' && releaseHeldSlot && hasHeldSlot) {
          commandInput = { ...commandInput, releaseHeldSlot: true };
        }
        if (extra?.delivery) commandInput = { ...commandInput, delivery: extra.delivery };
        if (command === 'APPROVE' && extra?.fieldVerification) {
          commandInput = { ...commandInput, fieldVerification: extra.fieldVerification };
        }
        if (command === 'CANCEL' && state.detail.kind === 'SALES_MEETING') {
          commandInput = { ...commandInput, ...meetingCancelTarget(state.detail.job, state.detail.meetingDetails) };
        }
        if (extra?.followUpContinuity) {
          commandInput = { ...commandInput, followUpContinuity: extra.followUpContinuity };
        }
        if (extra?.assignmentReason) {
          commandInput = { ...commandInput, assignmentReason: extra.assignmentReason };
        }
        if (extra?.correctionDueAt !== undefined) {
          commandInput = { ...commandInput, correctionDueAt: extra.correctionDueAt };
        }
        if (extra?.meetingAt !== undefined) {
          commandInput = { ...commandInput, meetingAt: extra.meetingAt };
        }
        // SALE-002 §4.5: the sale version is frozen into the attempt, so an
        // uncertain retry replays the identical body and the server hashes the
        // same pair identity.
        const expectedSaleVersion = command === 'RECORD_PAST_MEETING'
          ? null
          : coordinatedSaleVersion({
              command,
              visitStatus: state.detail.job.status,
              visitAssignedTo: state.detail.job.assignedTo,
              sale: coordinatedPairSale(),
            });
        if (expectedSaleVersion !== null) {
          commandInput = { ...commandInput, expectedSaleVersion };
        }
        lifecycleAttempt.current = { command, input: structuredClone(commandInput), reason };
      }
      const attempt = lifecycleAttempt.current;
      if (!attempt) return;
      const updated = await executeLifecycleCommand(operationJobId, attempt.command, attempt.input, attempt.reason);
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      // The receipt text is known before the re-read, so a committed-but-stale
      // notice can name exactly what the server accepted (UI-FEEDBACK/A).
      let receiptMessage = '';
      if (command === 'RECORD_PAST_MEETING') {
        receiptMessage = PAST_MEETING_RECORD_RECEIPT;
      } else {
        const transition = findTransition(presentation, command);
        const continuity = attempt.input.followUpContinuity;
        receiptMessage = transition
          ? (attempt.input.meetingDecision === 'ROUTINE_END_ACCEPTED' ? 'Görüşme onaylandı. Rutin ziyaret döngüsü sonlandırıldı.'
            : attempt.input.meetingDecision === 'NON_ROUTINE_NO_FOLLOW_UP' ? 'Görüşme takipsiz tamamlandı.'
            : attempt.input.meetingDecision ? 'Görüşme onaylandı ve bir takip ziyareti planlandı.' : transition.successMessage)
            + pairSuccessSuffix(command, updated.linkedSaleJobCardId ?? null)
            + (updated.deliveryJobCardId ? ' Teslim işi oluşturuldu.' : '')
          : '';
        if (command === 'CANCEL' && continuity?.decision === 'RESCHEDULE') {
          receiptMessage = `İş iptal edildi. Yeni takip ziyareti ${new Intl.DateTimeFormat('tr-TR', {
            dateStyle: 'medium', timeStyle: 'short',
          }).format(new Date(continuity.scheduledAt))} için planlandı.`;
        } else if (command === 'CANCEL' && continuity?.decision === 'END_CYCLE') {
          receiptMessage = 'İş iptal edildi ve takip döngüsü sonlandırıldı.';
        }
      }
      // #347: location is advisory at both checkpoints. Precedence is
      // deterministic: the lifecycle already succeeded, an unavailable local
      // snapshot yields enablement guidance, a captured SUBMIT keeps the
      // Slice-2 DIFFERENT distance advisory, everything else stays ordinary.
      // The advisory remains additional information; the stale heading keeps
      // the receipt sentence so a committed submit is never reported as only a
      // location warning.
      let advisoryMessage = '';
      const localCapture = attempt.input.locationCapture;
      if (command === 'START' && localCapture?.outcome === 'unavailable') {
        advisoryMessage = startLocationUnavailableAdvisory({
          reason: localCapture.reason,
          device: classifyDevice(readDeviceSignals()),
        });
      } else if (command === 'SUBMIT_FOR_APPROVAL' && localCapture?.outcome === 'unavailable') {
        advisoryMessage = submitLocationUnavailableGuidance({
          reason: localCapture.reason,
          device: classifyDevice(readDeviceSignals()),
        });
      } else if (command === 'SUBMIT_FOR_APPROVAL'
        && updated.submitLocationComparison?.outcome === 'DIFFERENT') {
        advisoryMessage = submitComparisonWarning(updated.submitLocationComparison.distanceMeters);
      }
      const committedMessage = advisoryMessage
        ? `${receiptMessage} ${advisoryMessage}`.trim()
        : receiptMessage;
      let read: 'fresh' | 'stale' | 'inactive' | 'access-lost' = 'fresh';
      if (retained || attempt.input.meetingSubmissionId || (state.detail.kind === 'SALES_MEETING' && (command === 'START' || command === 'RECORD_PAST_MEETING'))) {
        read = await refreshAfterCommit(committedMessage);
        if (read === 'access-lost') {
          settleAccessLostLifecycleAttempt(command);
          return;
        }
        if (read === 'inactive') return;
        if (read === 'fresh') {
          const drain = await drainAfterCommit(committedMessage);
          if (drain === 'access-lost') {
            settleAccessLostLifecycleAttempt(command);
            return;
          }
          if (drain === 'inactive') return;
          if (drain === 'stale') read = 'stale';
        }
      } else {
        setState({
          kind: 'ready',
          detail: state.detail.kind === 'SALES_MEETING'
            ? {
              ...state.detail,
              job: updated as JobCard & { type: 'SALES_MEETING' },
              meetingDetails: state.detail.meetingDetails === null
                ? null
                : { ...state.detail.meetingDetails, jobCardVersion: updated.version },
            }
            : { ...state.detail, job: updated } as LoadedJobDetail,
        });
        if (hasPendingRealtimeInvalidation()) {
          // The response already proved the commit; only a 403/404 during this
          // drain needs the committed wording and the attempt cleanup.
          committedReceiptPendingRef.current = true;
          // Only an access loss seen by this drain counts; an older realtime
          // read that failed while the command was in flight does not.
          accessLostRef.current = false;
          let settled: boolean;
          try {
            settled = await requestRealtimeDrain();
          } finally {
            committedReceiptPendingRef.current = false;
          }
          if (accessLostRef.current) {
            settleAccessLostLifecycleAttempt(command);
            return;
          }
          if (!settled) return;
        }
      }
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      lifecycleAttempt.current = null;
      setUncertain(false);
      if (command === 'START') startCapture.current = null;
      if (command === 'SUBMIT_FOR_APPROVAL') submitCapture.current = null;
      setTimelineKey((value) => value + 1);
      setLifecycleNoteKey((value) => value + 1);
      const completedDialogCommand = dialog !== null;
      const completedPastMeetingCommand = command === 'RECORD_PAST_MEETING' && pastMeetingDrawerOpen;
      if (completedDialogCommand) {
        // A committed-but-stale receipt owns focus; the old trigger must not
        // steal it back after the dialog unmounts.
        if (read === 'stale') dialogFocusRestoreEnabledRef.current = false;
        setDialog(null);
        resetFollowUpState();
        setCancelContinuity(null);
        setAssignmentReason(null);
        setRevisionCorrection(null);
      }
      if (command === 'RECORD_PAST_MEETING') {
        if (read === 'stale' && feedbackRef.current) {
          pastMeetingReturnFocusRef.current = feedbackRef.current;
        }
        setPastMeetingDrawerOpen(false);
        setPastMeetingError('');
        setPastMeetingFieldError('');
      }
      if (read === 'fresh') {
        const finalMessage = advisoryMessage || receiptMessage;
        if (command === 'RECORD_PAST_MEETING') {
          setCommittedChildReceipt(finalMessage);
          setCommittedChildTone('confirmed');
        }
        setMessage(finalMessage);
      }
      if (completedDialogCommand || completedPastMeetingCommand) {
        setFeedbackFocusRequest((value) => value + 1);
      }
      onChanged();
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      if (command === 'RECORD_PAST_MEETING') {
        const refreshAfterPastMeetingRejection = async (freshMessage: string) => {
          try {
            const refreshed = await refreshAfterRejection(command);
            if (refreshed === 'inactive') return;
            if (refreshed !== 'fresh') {
              markRealtimeStale('failed');
              setPastMeetingError('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
              return;
            }
            if (!(await requestRealtimeDrain())) return;
            if (accessLostRef.current) {
              settleAccessLostLifecycleAttempt(command);
              return;
            }
            setPastMeetingError(freshMessage);
          } catch {
            if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
            markRealtimeStale('failed');
            setPastMeetingError('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
          }
        };
        if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
          lifecycleAttempt.current = null;
          setUncertain(false);
          await refreshAfterPastMeetingRejection(
            versionConflictMessage(caught, 'İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.'),
          );
          return;
        }
        if (caught instanceof ApiError && (caught.status === 403 || caught.status === 404)) {
          // A refused POST does not prove that read access is gone: recheck it
          // with the canonical GET. A 403/404 there is terminal access loss; a
          // fresh read applies the current permissions and eligibility; any
          // other read failure uses the stale path. The POST is never resent.
          lifecycleAttempt.current = null;
          setUncertain(false);
          await refreshAfterPastMeetingRejection(
            'Bu işlem için yetkiniz artık bulunmuyor. Sayfa güncellendi.',
          );
          return;
        }
        if (isDefinitiveMutationError(caught)) {
          lifecycleAttempt.current = null;
          setUncertain(false);
          if (hasPendingRealtimeInvalidation()) {
            markRealtimeStale('deferred');
          }
          if (caught instanceof ApiError && caught.code === 'PAST_MEETING_RECORD_NOT_ELIGIBLE') {
            await refreshAfterPastMeetingRejection(
              'Bu iş için geçmiş görüşme kaydı artık uygun değil. Sayfa güncellendi.',
            );
            return;
          }
          if (caught instanceof ApiError && caught.code === 'PAST_MEETING_RECOVERY_DISABLED') {
            setPastMeetingError('Geçmiş görüşme kaydı şu an kullanılamıyor.');
            return;
          }
          if (caught instanceof ApiError && caught.code === 'VALIDATION_ERROR') {
            const meetingAtError = apiFieldError(caught, 'meetingAt', '');
            if (meetingAtError || caught.status === 400) {
              setPastMeetingFieldError('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');
              return;
            }
          }
          setPastMeetingError(assignmentWindowErrorMessage(caught, 'İşlem tamamlanamadı. Lütfen tekrar deneyin.'));
          return;
        }
        setUncertain(lifecycleAttempt.current !== null);
        if (hasPendingRealtimeInvalidation()) {
          markRealtimeStale('deferred');
        }
        return;
      }
      if (caught instanceof ApiError && (caught.code === 'VERSION_CONFLICT' || caught.code === 'INVALID_TRANSITION')) {
        lifecycleAttempt.current = null;
        setUncertain(false);
        if (command === 'START') startCapture.current = null;
      if (command === 'SUBMIT_FOR_APPROVAL') submitCapture.current = null;
        const structured = structuredVersionConflictReason(caught);
        if (command === 'APPROVE' && structured === 'HELD_SLOT_ELAPSED') {
          // The reservation can age out without a card edit or a realtime event.
          setElapsedApprovalVersion(input.expectedVersion);
          setReleaseHeldSlot(null);
          setHoldRevision(value => value + 1);
        }
        try {
          if ((await refreshAfterRejection(command)) !== 'fresh') return;
          if (!(await requestRealtimeDrain())) return;
          setMessage(versionConflictMessage(caught, 'İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.'));
          if (structured) setMessageIsError(true);
        } catch {
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
          markRealtimeStale('failed');
          setMessage('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
          setMessageIsError(true);
        }
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        setDialog(null);
        setRevisionCorrection(null);
        resetFollowUpState();
        setFeedbackFocusRequest((value) => value + 1);
      } else {
        if (isDefinitiveMutationError(caught)) {
          lifecycleAttempt.current = null;
          setUncertain(false);
          if (command === 'START') startCapture.current = null;
      if (command === 'SUBMIT_FOR_APPROVAL') submitCapture.current = null;
        } else {
          setUncertain(lifecycleAttempt.current !== null);
        }
        if (hasPendingRealtimeInvalidation()) {
          markRealtimeStale('deferred');
        }
        if (command === 'APPROVE' && fieldVerificationJob && caught instanceof ApiError && isDefinitiveMutationError(caught)
          && (caught.code === 'FIELD_VERIFICATION_REQUIRED'
            || (caught.code === 'VALIDATION_ERROR' && JSON.stringify(caught.details)?.includes('fieldVerification')))) {
          fieldVerification.reload('Onay kaydedilmedi. Güncel irtibatı seçip teyit bilgilerini kontrol edin.');
          return;
        }
        const pairRedirect = salePairRedirectFrom(caught);
        const pairConflict = pairRedirect === null ? salePairStateConflictFrom(caught) : null;
        const guidance = pairRedirect !== null
          ? pairRedirectGuidance(pairRedirect, saleSourceVisitId())
          : pairConflict !== null
            ? pairConflictGuidance(pairConflict, salePairId(), jobId)
            : null;
        if (guidance !== null) {
          // SALE-002 §4.2/§4.5: a coded redirect or a pair that no longer
          // coordinates is a definitive answer. Close the now-impossible dialog,
          // name the exact next action, and re-read both sides.
          lifecycleAttempt.current = null;
          setUncertain(false);
          if (command === 'SUBMIT_FOR_APPROVAL') submitCapture.current = null;
          setDialog(null);
          setRevisionCorrection(null);
          resetFollowUpState();
          try {
            if ((await refreshAfterRejection(command)) !== 'fresh') return;
            if (!(await requestRealtimeDrain())) return;
          } catch {
            if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
            markRealtimeStale('failed');
            return;
          }
          if (!isOperationCurrent(owner.sessionToken, operationJobId) || accessLostRef.current) return;
          const sale = state.detail.kind === 'SALE' ? state.detail.job
            : pairState.kind === 'ready' ? pairState.sale : null;
          setPairGuidance({
            ...guidance,
            detached: pairConflict?.reason === 'NO_COORDINATED_PAIR',
            redirect: pairRedirect?.code ?? null,
            saleId: pairRedirect?.saleId ?? pairConflict?.saleId ?? sale?.id ?? null,
            saleStatus: pairRedirect?.saleStatus ?? sale?.status ?? null,
            visitId: pairRedirect?.visitId ?? pairConflict?.visitId ?? saleSourceVisitId(),
          });
          reloadPair();
          setFeedbackFocusRequest((value) => value + 1);
          return;
        }
        if (command === 'APPROVE' && dialog?.kind === 'approve' && saleDelivery?.draft.enabled
          && isDefinitiveMutationError(caught)) {
          // SALE-002 §8.3/§5.4: a definitive answer to the delivery payload. The
          // attempt (and its key) is already reset above, so the corrected
          // approval is a new intent; the controls are re-enabled and focus
          // moves to the first invalid one.
          saleDeliveryFailureSeq.current += 1;
          const mapped = mapSaleDeliveryServerError(caught, saleDeliveryFailureSeq.current);
          if (mapped !== null) {
            setSaleDelivery((current) => current
              ? { ...current, draft: { ...current.draft, ...mapped.patch }, errors: mapped.errors }
              : current);
            return;
          }
        }
        if (isAssignmentWindowStaleError(caught)) {
          // JOB-010 release 2b: the offer moved on the server (deadline passed,
          // another answer already landed). Drop the stale dialog/draft and
          // reload the canonical offer instead of leaving dead buttons.
          setDialog(null);
          setAssignmentReason(null);
          try {
            if ((await refreshAfterRejection(command)) !== 'fresh') return;
            if (!(await requestRealtimeDrain())) return;
          } catch {
            if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
            markRealtimeStale('failed');
          }
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        }
        const dialogErrorCodes = [
          'FOLLOW_UP_PROPOSAL_REQUIRED', 'FOLLOW_UP_PROPOSAL_INVALID',
          'FOLLOW_UP_OVERRIDE_REASON_REQUIRED',
          'FOLLOW_UP_SOURCE_CUSTOMER_REQUIRED', 'ASSIGNEE_NOT_FOUND',
          'CUSTOMER_VISIT_DUPLICATE', 'CALENDAR_CONFLICT',
        ];
        if (caught instanceof ApiError && caught.code === 'VALIDATION_ERROR'
          && dialog?.kind === 'revision' && revisionCorrection) {
          // OVR-5 §3.9: the correction deadline bound/syntax error belongs to
          // the picker, not the page feedback behind the modal. The dialog and
          // the entered reason stay open for correction.
          const message = apiFieldError(caught, 'correctionDueAt', '');
          if (message) {
            setRevisionCorrection((current) => current ? { ...current, fieldError: message } : current);
            return;
          }
        }
        if (caught instanceof ApiError && dialogErrorCodes.includes(caught.code)
          && dialog !== null && (dialog.kind === 'submit' || dialog.kind === 'approve')) {
          if (decision?.reject && isDefinitiveMutationError(caught)) {
            decision.reject(caught.message);
            return;
          }
          // FOLLOW_UP_PROPOSAL_INVALID carries no structured no-slot
          // discriminator, so a POST validation error never auto-opens the
          // explicit-schedule fallback. The server message stays visible and
          // reopening the dialog re-evaluates the suggestion contract.
          setFollowUp((current) => current ? { ...current, inlineError: caught.message } : current);
          return;
        }
        if (caught instanceof ApiError
          && (dialog?.kind === 'decline' || dialog?.kind === 'release')
          && assignmentReason) {
          // RESCUE-002: every server field error stays inside the open dialog
          // and is attached to its own control, in form order.
          const reasonCodeMessage = caught.code === 'VALIDATION_ERROR'
            ? apiFieldError(caught, 'reasonCode', '')
            : '';
          if (reasonCodeMessage) {
            if (isDefinitiveMutationError(caught)) {
              // The corrected reason is a new intent with a fresh action id.
              lifecycleAttempt.current = null;
              setUncertain(false);
            }
            setAssignmentReason((current) => current
              ? { ...current, inlineError: reasonCodeMessage }
              : current);
            focusAssignmentReasonControl('reason');
            return;
          }
          // RESCUE-002: the suggestion is answered inside the still-open dialog.
          const suggestionMessage = caught.code === 'VALIDATION_ERROR'
            ? apiFieldError(caught, 'suggestedSolution', '')
            : '';
          if (suggestionMessage) {
            if (isDefinitiveMutationError(caught)) {
              // The corrected suggestion is a new intent with a fresh action id.
              lifecycleAttempt.current = null;
              setUncertain(false);
            }
            setAssignmentReason((current) => current
              ? { ...current, suggestionError: suggestionMessage }
              : current);
            focusAssignmentReasonControl('suggestion');
            return;
          }
          // JOB-012: the proposed time is answered inside the still-open dialog,
          // not in the page feedback behind the modal.
          const scheduleMessage = caught.code === 'CALENDAR_CONFLICT'
            ? assignmentWindowErrorMessage(caught, 'Önerilen zaman personelin takvimiyle çakışıyor.')
            : caught.code === 'VALIDATION_ERROR'
              ? apiFieldError(caught, 'proposedScheduledAt', '')
              : '';
          if (scheduleMessage) {
            if (isDefinitiveMutationError(caught)) {
              // The corrected time is a new intent with a fresh action id.
              lifecycleAttempt.current = null;
              setUncertain(false);
            }
            setAssignmentReason((current) => current
              ? { ...current, scheduleError: scheduleMessage }
              : current);
            focusAssignmentReasonControl('time');
            return;
          }
          // RESCUE-002: the explanation is owned by ReasonDialog; the external
          // error is rendered under the textarea and focused there.
          const reasonTextMessage = caught.code === 'VALIDATION_ERROR'
            ? apiFieldError(caught, 'reasonText', '')
            : '';
          if (reasonTextMessage) {
            if (isDefinitiveMutationError(caught)) {
              lifecycleAttempt.current = null;
              setUncertain(false);
            }
            setAssignmentReason((current) => current
              ? { ...current, reasonTextError: reasonTextMessage }
              : current);
            return;
          }
        }
        setMessage(assignmentWindowErrorMessage(caught, 'İşlem tamamlanamadı. Lütfen tekrar deneyin.'));
        setMessageIsError(true);
        if (caught instanceof ApiError && caught.code === 'MEETING_NOT_READY') {
          setMeetingSubmissionError(caught);
          dialogFocusRestoreEnabledRef.current = false;
          setDialog(null);
          resetFollowUpState();
        }
        setFeedbackFocusRequest((value) => value + 1);
      }
    } finally {
      endMutationOperation(owner);
    }
  }
  async function saveMeeting(input: MeetingWrite, { withoutEditor = false } = {}) {
    if (state.kind !== 'ready' || state.detail.kind !== 'SALES_MEETING'
      || !latestCanonicalDetail.current?.job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) {
      throw new ApiError(409, 'MEETING_SAVE_BUSY', 'Başka bir işlem devam ediyor.');
    }
    const owner = startMutationOperation(input);
    if (!owner) {
      throw new ApiError(409, 'MEETING_SAVE_BUSY', 'Başka bir işlem devam ediyor.');
    }
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setPending(true); setMessage(''); setMessageIsError(false); setMeetingSubmissionError(null);
    updateCommittedStale(null);
    const receipt = 'timePreference' in input ? 'Takip zamanı tercihi kaydedildi.'
      : input.draft?.confirmEffect ? 'Rutin plan teyit edildi.'
      : input.draft ? 'Görüşme taslağı kaydedildi.' : 'Görüşme sonucu kaydedildi.';
    try {
      // A preference changes only the version. The post-commit refresh owns the new declaration.
      let meetingDetails: MeetingDetails;
      if ('timePreference' in input) {
        if (!state.detail.meetingDetails) throw new ApiError(409, 'VERSION_CONFLICT', 'Görüşmeyi yenileyin.');
        const savedVersion = await saveVisitTime(operationJobId, input);
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return state.detail.meetingDetails;
        minimumPreferenceVersion.current = Math.max(minimumPreferenceVersion.current, savedVersion, state.detail.job.version);
        meetingDetails = state.detail.meetingDetails;
      } else {
        meetingDetails = await patchMeetingDetails(operationJobId, input);
      }
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return meetingDetails;
      retainMeetingAttempt(null);
      // UI-GUARD-001: a confirmed save lets a leave held during the save continue.
      meetingGuard.saved();
      let read = await refreshAfterCommit(receipt);
      if (read === 'access-lost') return meetingDetails;
      if (read === 'inactive') return meetingDetails;
      if (read === 'fresh') {
        const drain = await drainAfterCommit(receipt);
        if (drain === 'access-lost') return meetingDetails;
        if (drain === 'inactive') return meetingDetails;
        if (drain === 'stale') read = 'stale';
      }
      setCommittedChildReceipt(receipt);
      setCommittedChildTone('confirmed');
      if (read === 'fresh') setMessage(receipt);
      setTimelineKey((value) => value + 1);
      if (read === 'stale' || withoutEditor) setFeedbackFocusRequest((value) => value + 1);
      onChanged();
      return meetingDetails;
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) throw caught;
      if (isVisitTimeAccessDenied(input, caught)) {
        // The preference route can disappear while the card is still readable.
        if (meetingAttemptRef.current === input) {
          setPreferenceReplayDenied(true);
        } else {
          setMessage('Zaman tercihi kaydedilemedi. Güncel görüşme bilgilerini kontrol edin.');
          setMessageIsError(true);
        }
        recheckCardAccess('detail');
        throw caught;
      }
      if (!accessLostRef.current
        && latestCanonicalDetail.current?.job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')) {
        retainMeetingAttempt(isAmbiguousMutationError(caught) ? input : null);
      }
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
        const notice = {
          kind: 'conflict',
          message: versionConflictMessage(
            caught,
            withoutEditor ? 'İş başka bir işlemle güncellendi.'
              : 'İş başka bir işlemle güncellendi. Görüşme taslağınız korundu.',
          ),
        } satisfies CommittedStaleNoticeState;
        const read = await refreshAfterMutation(notice);
        if (read === 'inactive' || read === 'access-lost') throw caught;
        if (read === 'fresh') {
          const generation = realtimeInvalidationGeneration.current;
          if (!(await requestRealtimeDrain()) || accessLostRef.current) throw caught;
          if (reconciledRealtimeGeneration.current >= generation) {
            throw new ApiError(
              409,
              'VERSION_CONFLICT',
              versionConflictMessage(caught, 'İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.'),
              false,
              caught.details,
            );
          }
          updateCommittedStale(notice);
        }
        setFeedbackFocusRequest((value) => value + 1);
        // Keep the PATCH rejection definitive even if the follow-up read failed.
        throw caught;
      }
      if (hasPendingRealtimeInvalidation()) {
        markRealtimeStale('deferred');
      }
      throw caught;
    } finally { endMutationOperation(owner); }
  }
  async function checkPreferenceReceipt() {
    const input = meetingAttemptRef.current;
    const job = latestCanonicalDetail.current?.job;
    if (!input || !('timePreference' in input) || !job || job.timeReceiptReader === false || job.assignedTo !== user.id
      || !job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')) return;
    const owner = startMutationOperation(input);
    if (!owner) return;
    mutationEpoch.current += 1;
    setPending(true);
    setMessage('');
    setMessageIsError(false);
    try {
      const { saved, version } = await readVisitTimeReceipt(jobId, input);
      if (!isOperationCurrent(owner.sessionToken, jobId) || meetingAttemptRef.current !== input) return;
      if (!saved && (version === null || version <= input.expectedVersion || version < job.version)) {
        setMessage('Bu işlem için henüz kayıt bulunamadı. Daha sonra tekrar kontrol edin.');
        return;
      }
      minimumPreferenceVersion.current = Math.max(minimumPreferenceVersion.current, job.version, version ?? 0);
      if (!saved) {
        // The original version can no longer win the write. Do not claim it never committed.
        retainMeetingAttempt(null);
        const read = await refreshAfterMutation({
          kind: 'conflict', message: 'Önceki tercih doğrulanamadı. Güncel planı görmek için yenileyin.',
        });
        if (read === 'fresh') setMessage(supersededPreference);
        if (read === 'fresh' || read === 'stale') setFeedbackFocusRequest(value => value + 1);
        return;
      }
      // This is proof of the earlier command only, not of today's plan.
      retainMeetingAttempt(null);
      meetingGuard.saved();
      const receipt = 'Önceki zaman tercihiniz kaydedilmiş.';
      const read = await refreshAfterCommit(receipt);
      if (read === 'fresh' && await drainAfterCommit(receipt) === 'settled') setMessage(receipt);
      if (isOperationCurrent(owner.sessionToken, jobId)) {
        setFeedbackFocusRequest(value => value + 1);
        onChanged();
      }
    } catch (error) {
      if (!isOperationCurrent(owner.sessionToken, jobId)) return;
      if (isVisitTimeAccessDenied(input, error)) {
        maskCard(job, 'detail');
        markRealtimeStale('failed');
        if (error instanceof ApiError && error.status === 401) onRevalidate?.();
        return;
      }
      setMessage('Kayıt kontrol edilemedi. Tekrar deneyin.');
      setMessageIsError(true);
    } finally {
      endMutationOperation(owner);
    }
  }

  async function retryMeetingWithoutEditor() {
    const input = meetingAttemptRef.current;
    if (input === null) return;
    try {
      await saveMeeting(input, { withoutEditor: true });
    } catch (caught) {
      if (!sessionLifetime.current.active || accessLostRef.current || committedStaleRef.current
        || isVisitTimeAccessDenied(input, caught) || !isDefinitiveMutationError(caught)) return;
      setMessage(caught instanceof Error ? caught.message : 'Görüşme sonucu kaydedilemedi.');
      setMessageIsError(true);
      setFeedbackFocusRequest((value) => value + 1);
    }
  }
  function openRecordEditDialog(action: RecordEditPresentation['action'], trigger: HTMLElement) {
    if (state.kind !== 'ready' || meetingAttemptRef.current || committedStale !== null
      || !['SALES_MEETING', 'PRODUCT_DELIVERY', 'GENERAL_TASK'].includes(state.detail.kind)) return;
    if (action === 'EDIT_JOB_FIELDS') {
      setDeadlineExtensionError(null);
      setEditing(true);
      return;
    }
    if (state.detail.kind !== 'SALES_MEETING') return;
    const presentation = presentationFor(state.detail);
    const recordEdit = presentation.recordEditAction;
    if (!recordEdit || recordEdit.action !== 'WITHDRAW_AND_EDIT_JOB_FIELDS') return;
    dialogTriggerRef.current = trigger;
    setDialog({ kind: 'withdraw-edit', presentation: recordEdit });
  }
  async function confirmWithdrawAndEdit() {
    if (state.kind !== 'ready' || state.detail.kind !== 'SALES_MEETING'
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) return;
    const owner = startMutationOperation();
    if (!owner) return;
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setPending(true); setMessage(''); setMessageIsError(false);
    if (lifecycleAttempt.current) { endMutationOperation(owner); return; }
    withdrawEditAttempt.current ??= {
      job: structuredClone(state.detail.job),
      clientActionId: crypto.randomUUID(),
      // §4.5: frozen with the attempt so an uncertain retry replays the same pair.
      expectedSaleVersion: coordinatedSaleVersion({
        command: 'WITHDRAW_FROM_APPROVAL',
        visitStatus: state.detail.job.status,
        visitAssignedTo: state.detail.job.assignedTo,
        sale: coordinatedPairSale(),
      }),
    };
    const attempt = withdrawEditAttempt.current;
    try {
      const updated = await prepareMeetingEdit(
        attempt.job,
        attempt.clientActionId,
        withdrawJobCardFromApproval,
        attempt.expectedSaleVersion ?? undefined,
      );
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      withdrawEditAttempt.current = null;
      setUncertain(false);
      setState({
        kind: 'ready',
        detail: {
          ...state.detail,
          job: updated as JobCard & { type: 'SALES_MEETING' },
          meetingDetails: state.detail.meetingDetails === null
            ? null
            : { ...state.detail.meetingDetails, jobCardVersion: updated.version },
        },
      });
      setTimelineKey((value) => value + 1);
      setDialog(null);
      setEditing(true);
      setMessage(WITHDRAW_EDIT_SUCCESS_MESSAGE);
      setFeedbackFocusRequest((value) => value + 1);
      onChanged();
      if (hasPendingRealtimeInvalidation()) {
        if (!(await requestRealtimeDrain())) return;
      }
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      if (caught instanceof ApiError && (caught.code === 'VERSION_CONFLICT'
        || caught.code === 'INVALID_TRANSITION')) {
        withdrawEditAttempt.current = null;
        setUncertain(false);
        try {
          if ((await refreshAfterRejection()) !== 'fresh') return;
          if (!(await requestRealtimeDrain())) return;
          setMessage(versionConflictMessage(caught, 'İş güncellendi. En güncel durum gösteriliyor.'));
        } catch {
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
          markRealtimeStale('failed'); setMessage('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
        }
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        setDialog(null);
      } else {
        if (isDefinitiveMutationError(caught)) {
          withdrawEditAttempt.current = null;
          setUncertain(false);
        } else {
          setUncertain(true);
        }
        if (hasPendingRealtimeInvalidation()) {
          markRealtimeStale('deferred');
        }
        setMessage(caught instanceof ApiError ? caught.message : 'Düzenleme başlatılamadı.');
      }
      setMessageIsError(true); setFeedbackFocusRequest((value) => value + 1);
    } finally { endMutationOperation(owner); }
  }
  /**
   * Opens the JOB-010 release 2b acknowledgement dialog for a management
   * producer (create-like patch or reschedule). The retry replays the same
   * values plus the acknowledgement; focus returns to the opener.
   */
  function openPastStartAcknowledgement(request: {
    title: string;
    description: string;
    run: (acknowledgement: PastStartAcknowledgement) => Promise<{ ok: true } | { ok: false; error: string }>;
    onShiftToFuture?: () => void;
  }) {
    pastStartAckOpenerRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    pastStartAckReturnFocusRef.current = pastStartAckOpenerRef.current;
    setPastStartAckError('');
    setPastStartAck(request);
  }
  function offerReassignmentSync(previous: JobCard, patched: Awaited<ReturnType<typeof patchJobCard>>) {
    if (!patched.assignmentTransitionId || previous.assignedTo === patched.assignedTo) return;
    setMessagingLookupKey((value) => value + 1);
    void reassignmentSync.offerSync({
      transitionId: patched.assignmentTransitionId,
      oldAssignee: { id: previous.assignedTo, name: previous.assignee.name },
      newAssignee: { id: patched.assignedTo, name: patched.assignee.name },
    });
  }

  async function commitAssignmentTransfer(
    input: PatchJobCardInput,
    onConfirmed: (patched: JobCard) => string,
  ) {
    const owner = state.kind === 'ready' && committedStaleRef.current === null ? startMutationOperation() : null;
    if (!owner || state.kind !== 'ready') throw new ApiError(409, 'JOB_MUTATION_IN_PROGRESS', 'İş için başka bir işlem sürüyor.');
    const previous = state.detail.job;
    mutationEpoch.current += 1;
    clearChildReceipt();
    setPending(true);
    try {
      const patched = await patchJobCard(jobId, input).catch((caught: unknown) => {
        if (!isAmbiguousMutationError(caught)) throw caught;
        if (isOperationCurrent(owner.sessionToken, jobId)) {
          // A read begun during the PATCH can still describe the pre-write job.
          mutationEpoch.current += 1;
          updateCommittedStale({
            kind: 'unknown',
            message: 'Personel ve plan değişikliğinin sonucu doğrulanamadı.',
          });
          setFeedbackFocusRequest((value) => value + 1);
        }
        return null;
      });
      if (!patched || !isOperationCurrent(owner.sessionToken, jobId)) return;
      const receipt = onConfirmed(patched);
      await settleChildCommit(receipt);
      if (!isOperationCurrent(owner.sessionToken, jobId) || accessLostRef.current) return;
      onChanged();
      offerReassignmentSync(previous, patched);
    } finally {
      endMutationOperation(owner);
    }
  }

  async function saveJobPatch(
    input: PatchJobCardInput,
    successMessage: string,
    acknowledgement?: PastStartAcknowledgement,
    /**
     * OVR-5b visual review: `form` means the caller keeps an inline editor open
     * and renders the patch error beside its fields, so the page feedback must
     * neither take focus from that form nor swallow the error.
     */
    errorOwner: 'page' | 'form' = 'page',
  ): Promise<boolean> {
    if (state.kind !== 'ready'
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) return false;
    const owner = startMutationOperation();
    if (!owner) return false;
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    lastSavePatchErrorRef.current = '';
    setPending(true); setMessage(''); setMessageIsError(false);
    updateCommittedStale(null);
    setDeadlineExtensionError(null);
    try {
      const patched = await patchJobCard(operationJobId, acknowledgement
        ? { ...input, ...pastStartAcknowledgementPayload(acknowledgement) }
        : input);
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return false;
      let read = await refreshAfterCommit(successMessage);
      if (read === 'access-lost') {
        // A committed but inaccessible record must not keep its old drafts or
        // the acknowledgement retry that could re-send a mutation later.
        setEditing(false);
        setPastStartAck(null);
        setPastStartAckError('');
        return false;
      }
      if (read === 'inactive') return false;
      setEditing(false); setTimelineKey((value) => value + 1);
      if (read === 'fresh') {
        const drain = await drainAfterCommit(successMessage);
        if (drain === 'access-lost') {
          setEditing(false);
          setPastStartAck(null);
          setPastStartAckError('');
          return false;
        }
        if (drain === 'inactive') return false;
        if (drain === 'stale') read = 'stale';
      }
      if (read === 'fresh') setMessage(successMessage);
      else setFeedbackFocusRequest((value) => value + 1);
      onChanged();
      if (input.assignedTo !== undefined) offerReassignmentSync(state.detail.job, patched);
      return true;
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return false;
      // A start that already passed may only be assigned or rescheduled with
      // an explicit customer acknowledgement. Nothing was written, so the same
      // values are replayed once the user fills it in.
      if (isPastStartAcknowledgementRequired(caught) && acknowledgement === undefined) {
        openPastStartAcknowledgement({
          title: 'Başlangıç saati geçti',
          description: 'Planlanan başlangıç saati geçti. Değişikliği kaydetmek için müşterinin güncel durumunu onaylayın.',
          run: async (next) => {
            lastSavePatchErrorRef.current = '';
            try {
              const ok = await saveJobPatch(input, successMessage, next, errorOwner);
              return ok
                ? { ok: true }
                : { ok: false, error: lastSavePatchErrorRef.current || 'İş güncellenemedi.' };
            } catch (err) {
              return {
                ok: false,
                error: assignmentWindowErrorMessage(err, 'İş güncellenemedi.'),
              };
            }
          },
        });
        return false;
      }
      let resolvedError: string;
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
        if ((await refreshAfterRejection()) !== 'fresh') return false;
        setEditing(false);
        if (!(await requestRealtimeDrain())) return false;
        resolvedError = versionConflictMessage(
          caught,
          'İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.',
        );
        setMessage(resolvedError);
      } else {
        if (hasPendingRealtimeInvalidation()) {
          markRealtimeStale('deferred');
        }
        if (caught instanceof ApiError && caught.code === 'DEADLINE_EXTENSION_REASON_REQUIRED') {
          // OVR-5 §5.4: the deadline change would end open lateness and needs
          // a reason the form did not offer yet. Keep the entered values and
          // surface the server field error on the reason field.
          setDeadlineExtensionError(deadlineFieldError(caught));
        }
        resolvedError = assignmentWindowErrorMessage(caught, 'İş güncellenemedi.');
        setMessage(resolvedError);
      }
      lastSavePatchErrorRef.current = resolvedError;
      setMessageIsError(true);
      if (errorOwner === 'form'
        && !(caught instanceof ApiError && caught.code === 'VERSION_CONFLICT')) {
        // Only a version conflict closes the editor; for every other failure the
        // open form owns the message and the focus.
        throw new Error(resolvedError);
      }
      setFeedbackFocusRequest((value) => value + 1);
      return false;
    } finally { endMutationOperation(owner); }
  }
  async function saveJob(input: PatchJobCardInput) {
    await saveJobPatch(input, 'Görüşme bilgileri güncellendi.');
  }
  async function saveDeliveryAssignee(assignedTo: string) {
    if (state.kind !== 'ready') return;
    await saveJobPatch(
      { expectedVersion: state.detail.job.version, assignedTo },
      'Sorumlu personel güncellendi.',
    );
  }
  async function saveGeneralTask(input: GeneralTaskEditInput) {
    if (state.kind !== 'ready') return;
    await saveJobPatch(
      { expectedVersion: state.detail.job.version, ...input },
      'Görev bilgileri güncellendi.',
      undefined,
      'form',
    );
  }
  async function saveSchedule(
    scheduledAt: string | null,
    scheduledEndsAt?: string | null,
    overrideReason?: string | null,
    deadlineChange?: DeadlineChangeOptions,
    acknowledgement?: PastStartAcknowledgement,
  ) {
    if (state.kind !== 'ready' || mutationOwner.current?.sessionToken === sessionLifetime.current.token) {
      throw new ApiError(409, 'ACTION_IN_PROGRESS', 'Başka bir işlem devam ediyor.', true);
    }
    const owner = startMutationOperation();
    if (!owner) {
      throw new ApiError(409, 'ACTION_IN_PROGRESS', 'Başka bir işlem devam ediyor.', true);
    }
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setPending(true); setMessage(''); setMessageIsError(false);
    updateCommittedStale(null);
    setDeadlineExtensionError(null);
    try {
      const patched = await patchJobCard(operationJobId, {
        expectedVersion: state.detail.job.version,
        scheduledAt,
        ...(state.detail.job.type === 'SALES_MEETING' || state.detail.job.type === 'PRODUCT_DELIVERY')
          && scheduledEndsAt !== undefined
          ? { scheduledEndsAt }
          : {},
        ...(overrideReason?.trim() ? { overrideReason: overrideReason.trim() } : {}),
        ...(deadlineChange?.deadlineExtensionReason?.trim()
          ? { deadlineExtensionReason: deadlineChange.deadlineExtensionReason.trim() }
          : {}),
        ...(deadlineChange?.changeRequestResolution
          ? { changeRequestResolution: deadlineChange.changeRequestResolution }
          : {}),
        ...pastStartAcknowledgementPayload(acknowledgement),
      });
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      let read = await refreshAfterCommit('Planlanan zaman güncellendi.');
      if (read === 'access-lost') {
        setPastStartAck(null);
        setPastStartAckError('');
        return;
      }
      if (read === 'inactive') return;
      if (read === 'fresh') {
        const drain = await drainAfterCommit('Planlanan zaman güncellendi.');
        if (drain === 'access-lost') {
          setPastStartAck(null);
          setPastStartAckError('');
          return;
        }
        if (drain === 'inactive') return;
        if (drain === 'stale') read = 'stale';
      }
      setTimelineKey((value) => value + 1);
      if (read === 'fresh') setMessage('Planlanan zaman güncellendi.');
      const settledJob = read === 'fresh' ? latestCanonicalDetail.current?.job : null;
      setScheduleCommit({ scheduledAt: (settledJob ?? patched).scheduledAt });
      setFeedbackFocusRequest((value) => value + 1);
      onChanged();
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) throw caught;
      // JOB-010 release 2b: a past planned start needs the explicit customer
      // acknowledgement before the new schedule may be recorded. Nothing was
      // written, so the retry replays the same values with the field added.
      if (isPastStartAcknowledgementRequired(caught) && acknowledgement === undefined) {
        openPastStartAcknowledgement({
          title: 'Başlangıç saati geçti',
          description: 'Planlanan başlangıç saati geçti. Yeni zamanı kaydetmek için müşterinin güncel durumunu onaylayın.',
          run: async (next) => {
            try {
              await saveSchedule(scheduledAt, scheduledEndsAt, overrideReason, deadlineChange, next);
              return { ok: true };
            } catch (err) {
              return {
                ok: false,
                error: assignmentWindowErrorMessage(err, 'Planlanan zaman kaydedilemedi.'),
              };
            }
          },
          onShiftToFuture: () => {
            setPastStartAck(null);
            setPastStartAckError('');
            setMessage('');
            setMessageIsError(false);
            setScheduleShiftSignal((value) => value + 1);
          },
        });
        throw new ApiError(
          409,
          'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
          'Başlangıç saati geçti. Kaydetmek için müşteri onayı gerekiyor.',
        );
      }
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
        const conflictMessage = versionConflictMessage(
          caught,
          'İş başka bir işlemle güncellendi. Planı inceleyip yeniden kaydedin.',
        );
        const read = await refreshAfterMutation({ kind: 'conflict', message: conflictMessage });
        if (read !== 'fresh' || !(await requestRealtimeDrain()) || accessLostRef.current) throw caught;
        setMessage(conflictMessage);
        setMessageIsError(true);
        setFeedbackFocusRequest((value) => value + 1);
        throw new ApiError(409, 'VERSION_CONFLICT', conflictMessage, false, caught.details);
      }
      if (hasPendingRealtimeInvalidation()) {
        markRealtimeStale('deferred');
      }
      if (caught instanceof ApiError && caught.code === 'DEADLINE_EXTENSION_REASON_REQUIRED') {
        setDeadlineExtensionError(deadlineFieldError(caught));
      }
      const message = assignmentWindowErrorMessage(caught, 'Planlanan zaman kaydedilemedi.');
      setMessage(message);
      setMessageIsError(true);
      // OVR-5b visual review: this form renders the failure inline and focuses
      // it, so the page feedback stays informational instead of taking focus.
      throw caught instanceof Error ? caught : new Error('Planlanan zaman kaydedilemedi.');
    } finally {
      endMutationOperation(owner);
    }
  }
  function recordDeliveryVersion(version: number) {
    minimumDeliveryVersion.current = Math.max(minimumDeliveryVersion.current, version);
  }

  function handleDeliveryAccessLoss(caught: unknown) {
    if (caught instanceof ApiError && (caught.status === 401 || caught.status === 403
      || (caught.status === 404 && caught.code === 'JOB_CARD_NOT_FOUND'))) {
      enterTerminalAccessLostState(caught.message, caught.status === 401);
      return true;
    }
    return false;
  }

  async function saveDeliveredAt(itemId: string, deliveredAt: string) {
    if (state.kind !== 'ready' || state.detail.kind !== 'PRODUCT_DELIVERY'
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) {
      throw new ApiError(409, 'ACTION_IN_PROGRESS', 'Başka bir işlem devam ediyor.', true);
    }
    const owner = startMutationOperation();
    if (!owner) {
      throw new ApiError(409, 'ACTION_IN_PROGRESS', 'Başka bir işlem devam ediyor.', true);
    }
    const operationJobId = jobId;
    mutationEpoch.current += 1;
    setPending(true); setMessage(''); setMessageIsError(false);
    updateCommittedStale(null);
    try {
      const updated = await patchDeliveryItem(operationJobId, itemId, {
        expectedVersion: state.detail.job.version,
        deliveredAt,
      });
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      recordDeliveryVersion(updated.jobCardVersion);
      let read = await refreshAfterCommit('Gerçekleşen teslim zamanı kaydedildi.');
      if (read === 'access-lost') return;
      if (read === 'inactive') return;
      if (read === 'fresh') {
        const drain = await drainAfterCommit('Gerçekleşen teslim zamanı kaydedildi.');
        if (drain === 'access-lost') return;
        if (drain === 'inactive') return;
        if (drain === 'stale') read = 'stale';
      }
      setTimelineKey((value) => value + 1);
      if (read === 'fresh') setMessage('Gerçekleşen teslim zamanı kaydedildi.');
      else setFeedbackFocusRequest((value) => value + 1);
      onChanged();
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) throw caught;
      if (handleDeliveryAccessLoss(caught)) return;
      const ambiguous = isAmbiguousMutationError(caught);
      if (ambiguous || (caught instanceof ApiError && (caught.status === 404 || caught.code === 'VERSION_CONFLICT'))) {
        const unknown = 'Teslim zamanının sonucu doğrulanamadı.';
        if (ambiguous) setDeliveryReceipt(unknown);
        let newerRecord = false;
        try {
          const read = await refreshAfterRejection();
          if (read === 'inactive') return;
          if (read === 'rejected') markRealtimeStale('failed');
          else {
            if (!(await requestRealtimeDrain())) return;
            newerRecord = !hasPendingRealtimeInvalidation()
              && (latestCanonicalDetail.current?.job.version ?? 0) > state.detail.job.version;
          }
        } catch {
          if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
          markRealtimeStale('failed');
        } finally {
          if (ambiguous && isOperationCurrent(owner.sessionToken, operationJobId)) onChanged();
        }
        if (!isOperationCurrent(owner.sessionToken, operationJobId) || accessLostRef.current || blockedAccess.current) return;
        if (ambiguous) {
          updateCommittedStale({ kind: 'unknown', message: unknown, newerRecord });
          setFeedbackFocusRequest(value => value + 1);
          return;
        }
        const problem = caught instanceof ApiError && caught.code === 'VERSION_CONFLICT'
          ? versionConflictMessage(caught, 'İş başka bir işlemle güncellendi.')
          : 'Teslim kalemi bulunamadı.';
        setMessage(problem);
        setMessageIsError(true);
        setFeedbackFocusRequest(value => value + 1);
        return;
      }
      if (hasPendingRealtimeInvalidation()) {
        markRealtimeStale('deferred');
      }
      setMessage(caught instanceof ApiError ? caught.message : 'Gerçekleşen teslim zamanı kaydedilemedi.');
      setMessageIsError(true);
      setFeedbackFocusRequest((value) => value + 1);
      throw caught instanceof Error
        ? caught
        : new Error('Gerçekleşen teslim zamanı kaydedilemedi.');
    } finally {
      endMutationOperation(owner);
    }
  }
  async function saveAllDeliveredAtNow() {
    if (state.kind !== 'ready' || state.detail.kind !== 'PRODUCT_DELIVERY'
      || mutationOwner.current?.sessionToken === sessionLifetime.current.token) {
      return;
    }
    // Only lines without a recorded time: an existing delivered time is
    // evidence and is never overwritten by a bulk shortcut.
    const entries = state.detail.deliveryItems.filter((entry) => entry.deliveredAt === null);
    if (entries.length === 0) return;
    const owner = startMutationOperation();
    if (!owner) return;
    const operationJobId = jobId;
    // Capture one instant for the batch. A local time can occur twice when clocks go back.
    const deliveredAt = currentDeliveryMinute();
    mutationEpoch.current += 1;
    setPending(true); setMessage(''); setMessageIsError(false);
    updateCommittedStale(null);
    let expectedVersion = state.detail.job.version;
    let savedCount = 0;
    const receipt = `${entries.length} kalem için gerçekleşen teslim zamanı kaydedildi.`;
    try {
      for (const entry of entries) {
        const updated = await patchDeliveryItem(operationJobId, entry.id, {
          expectedVersion,
          deliveredAt,
        });
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        expectedVersion = updated.jobCardVersion;
        recordDeliveryVersion(expectedVersion);
        savedCount += 1;
      }
      const read = await refreshAfterCommit(receipt);
      if (read === 'access-lost') return;
      if (read === 'inactive') return;
      setTimelineKey((value) => value + 1);
      if (read === 'fresh') {
        const drain = await drainAfterCommit(receipt);
        if (drain === 'access-lost') return;
        if (drain === 'inactive') return;
        if (drain !== 'stale') setMessage(receipt);
      }
      onChanged();
    } catch (caught) {
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      const ambiguous = isAmbiguousMutationError(caught);
      const outcome = ambiguous ? 'Sonraki kalemin sonucu doğrulanamadı.' : 'Sonraki kalem kaydedilemedi.';
      setDeliveryReceipt(savedCount > 0
        ? `${savedCount}/${entries.length} kalem kaydedildi. ${outcome}`
        : ambiguous ? 'Teslim zamanının sonucu doğrulanamadı.' : '');
      try {
        if (handleDeliveryAccessLoss(caught)) return;
        const read = await refreshAfterRejection();
        if (read === 'inactive') return;
        if (read === 'rejected') markRealtimeStale('failed');
        else if (!(await requestRealtimeDrain())) return;
      } catch {
        if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
        markRealtimeStale('failed');
      } finally {
        if ((savedCount > 0 || ambiguous) && isOperationCurrent(owner.sessionToken, operationJobId)) onChanged();
      }
      if (!isOperationCurrent(owner.sessionToken, operationJobId)) return;
      // A subsequent realtime drain or retry can still revoke access.
      // Keep the anonymous fallback until the next user operation.
      if (accessLostRef.current || blockedAccess.current) return;
      if (savedCount > 0) {
        setTimelineKey((value) => value + 1);
      }
      const errorText = caught instanceof ApiError && caught.code === 'VERSION_CONFLICT'
        ? versionConflictMessage(caught, 'İş başka bir işlemle güncellendi.')
        : caught instanceof ApiError
          ? caught.message
          : 'Gerçekleşen teslim zamanı kaydedilemedi.';
      // An ambiguous per-item outcome may already be committed on the server:
      // never report it as a failure, never retry it automatically, and keep the
      // stale record locked until a successful reload resolves the unknown.
      if (isAmbiguousMutationError(caught)) {
        updateCommittedStale({
          kind: 'unknown',
          message: savedCount > 0
            ? `${savedCount}/${entries.length} kalem kaydedildi; sonraki kalemin sonucu doğrulanamadı.`
            : 'Gerçekleşen teslim zamanının sonucu doğrulanamadı.',
        });
        setMessage('');
        setMessageIsError(false);
        setFeedbackFocusRequest((value) => value + 1);
        return;
      }
      setMessage(savedCount > 0
        ? `${savedCount}/${entries.length} kalem kaydedildi; sonraki adımda hata oluştu: ${errorText}`
        : errorText);
      setMessageIsError(true);
    } finally {
      endMutationOperation(owner);
    }
  }
  function openPastMeetingRecordDrawer(trigger: HTMLButtonElement) {
    if (state.kind !== 'ready' || !state.detail.job.pastMeetingRecordAvailable
      || meetingAttemptRef.current || saleCorrectionLockedRef.current
      || committedStale !== null || uncertain) {
      return;
    }
    pastMeetingTriggerRef.current = trigger;
    pastMeetingReturnFocusRef.current = trigger;
    setPastMeetingError('');
    setPastMeetingFieldError('');
    setPastMeetingDrawerOpen(true);
  }
  function command(commandName: LifecycleCommand, trigger: HTMLElement) {
    if (state.kind !== 'ready' || meetingAttemptRef.current || saleCorrectionLockedRef.current
      || committedStale !== null) return;
    const presentation = presentationFor(state.detail);
    if (commandName === 'APPROVE') {
      setReleaseHeldSlot(null);
      const transition = findTransition(presentation, 'APPROVE');
      if (!transition) return;
      dialogTriggerRef.current = trigger;
      dialogFocusRestoreEnabledRef.current = true;
      setDialog({ kind: 'approve', presentation: transition });
      if (state.detail.kind === 'SALES_MEETING' && state.detail.meetingDetails?.draft) {
        resetFollowUpState();
        return;
      }
      void prepareApproveFollowUp(
        state.detail.job,
        state.detail.kind === 'SALES_MEETING' ? state.detail.meetingDetails : null,
      );
      return;
    }
    if (commandName === 'SUBMIT_FOR_APPROVAL') {
      if (meetingSubmitGateFor(state.detail) !== null) return;
      const transition = findTransition(presentation, 'SUBMIT_FOR_APPROVAL');
      if (!transition) return;
      dialogTriggerRef.current = trigger;
      dialogFocusRestoreEnabledRef.current = true;
      setDialog({ kind: 'submit', presentation: transition });
      void prepareSubmitFollowUp(
        state.detail.job,
        state.detail.kind === 'SALES_MEETING' ? state.detail.meetingDetails : null,
      );
      return;
    }
    if (commandName === 'REQUEST_REVISION') {
      const transition = findTransition(presentation, 'REQUEST_REVISION');
      if (!transition) return;
      dialogTriggerRef.current = trigger;
      dialogFocusRestoreEnabledRef.current = true;
      setRevisionCorrection(hasOriginalSubmissionDeadline(state.detail.job)
        ? { value: defaultCorrectionDueLocalValue(), fieldError: null }
        : null);
      setDialog({ kind: 'revision', presentation: transition });
      return;
    }
    if (commandName === 'CANCEL') {
      const transition = findTransition(presentation, 'CANCEL');
      if (!transition) return;
      dialogTriggerRef.current = trigger;
      dialogFocusRestoreEnabledRef.current = true;
      setCancelContinuity(state.kind === 'ready' && isFollowUpVisit(state.detail.job)
        ? { draft: { ...EMPTY_FOLLOW_UP_CANCEL_CONTINUITY, oneOff: state.detail.job.oneOffFollowUp }, inlineError: null }
        : null);
      setDialog({ kind: 'cancel', presentation: transition });
      return;
    }
    if (commandName === 'DECLINE_ASSIGNMENT' || commandName === 'RELEASE_ASSIGNMENT') {
      // JOB-010 release 2b: the server asks for a structured reason plus text;
      // the dialog owns the text, the prelude owns the code.
      const transition = findTransition(presentation, commandName);
      if (!transition) return;
      dialogTriggerRef.current = trigger;
      dialogFocusRestoreEnabledRef.current = true;
      setAssignmentReason({
        draft: EMPTY_ASSIGNMENT_REASON,
        inlineError: null,
        suggestionError: null,
        scheduleError: null,
        reasonTextError: null,
      });
      setDialog({
        kind: commandName === 'DECLINE_ASSIGNMENT' ? 'decline' : 'release',
        presentation: transition,
      });
      return;
    }
    void execute(commandName);
  }

  async function prepareSubmitFollowUp(job: JobCard, meetingDetails: MeetingDetails | null) {
    const token = ++followUpLoadTokenRef.current;
    // For a declared meeting the server plans from the confirmed effect or routes to review.
    if (meetingDetails?.draft || !requiresMandatoryFollowUpProposal(job, meetingDetails)) {
      setFollowUp(null);
      setFollowUpLoading(false);
      setFollowUpLoadError(null);
      return;
    }
    setFollowUp(null);
    setFollowUpLoading(true);
    setFollowUpLoadError(null);
    try {
      const suggestion = await getFollowUpSuggestion(job.id);
      if (followUpLoadTokenRef.current !== token) return;
      setFollowUp({
        draft: {
          // Staff AUTO: never prefill a server time. An empty value omits
          // scheduledAt from the request so the backend selects the slot.
          // An explicit value is only ever Staff-chosen via the no-slot fallback.
          scheduledAt: '',
          type: suggestion.type,
          assignedTo: suggestion.assignedTo,
          followUpInstructions: suggestion.followUpInstructions,
        },
        origin: null,
        evaluation: suggestion.evaluation,
        assigneeName: job.assignee.name,
        assignees: [],
        inlineError: null,
        explicitScheduleAllowed: suggestion.scheduledAt === null,
        loadError: null,
        expandInstructions: false,
      });
    } catch (caught) {
      if (followUpLoadTokenRef.current !== token) return;
      // Suggestion load failure is NOT a no-slot signal. Surface a visible
      // error with retry instead of fabricating a scheduling decision.
      const loadErrorMessage = caught instanceof ApiError
        ? caught.message
        : 'Takip önerisi yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.';
      setFollowUpLoadError(loadErrorMessage);
      setFollowUp({
        draft: null,
        origin: null,
        evaluation: null,
        assigneeName: job.assignee.name,
        assignees: [],
        inlineError: null,
        explicitScheduleAllowed: false,
        loadError: loadErrorMessage,
        expandInstructions: false,
      });
    } finally {
      if (followUpLoadTokenRef.current === token) {
        setFollowUpLoading(false);
      }
    }
  }

  async function retrySubmitFollowUp() {
    if (state.kind !== 'ready') return;
    const job = state.detail.job;
    const meetingDetails = state.detail.kind === 'SALES_MEETING' ? state.detail.meetingDetails : null;
    await prepareSubmitFollowUp(job, meetingDetails);
  }

  async function prepareApproveFollowUp(job: JobCard, meetingDetails: MeetingDetails | null) {
    const token = ++followUpLoadTokenRef.current;
    const persisted = job.followUpProposal;
    if (!requiresMandatoryFollowUpProposal(job, meetingDetails) && !persisted) {
      setFollowUp(null);
      setFollowUpLoading(false);
      setFollowUpLoadError(null);
      return;
    }
    setFollowUp(null);
    setFollowUpLoading(true);
    setFollowUpLoadError(null);
    try {
      let evaluation: CustomerScheduleEvaluation | null = null;
      let fallbackDraft: FollowUpDraft | null = null;
      let suggestionLoadError: string | null = null;
      try {
        const suggestion = await getFollowUpSuggestion(job.id, persisted?.scheduledAt);
        if (followUpLoadTokenRef.current !== token) return;
        evaluation = suggestion.evaluation;
        if (!persisted && suggestion.scheduledAt !== null) {
          fallbackDraft = {
            scheduledAt: suggestion.scheduledAt,
            type: suggestion.type,
            assignedTo: suggestion.assignedTo,
            followUpInstructions: suggestion.followUpInstructions,
            priority: 'normal',
            dueDate: null,
          };
        }
      } catch (caught) {
        if (followUpLoadTokenRef.current !== token) return;
        evaluation = null;
        if (!persisted) {
          suggestionLoadError = caught instanceof ApiError
            ? caught.message
            : 'Takip önerisi yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.';
        }
      }
      let assignees: RelatedName[] = [];
      try {
        assignees = await listCalendarAssignees();
      } catch {
        assignees = [];
      }
      if (followUpLoadTokenRef.current !== token) return;
      if (suggestionLoadError) {
        setFollowUpLoadError(suggestionLoadError);
      }
      setFollowUp({
        draft: persisted
          ? {
              scheduledAt: persisted.scheduledAt,
              type: persisted.type,
              assignedTo: persisted.assignedTo,
              followUpInstructions: persisted.followUpInstructions,
              priority: 'normal',
              dueDate: null,
            }
          : fallbackDraft,
        origin: persisted?.origin ?? null,
        evaluation,
        assigneeName: job.assignee.name,
        assignees,
        inlineError: null,
        explicitScheduleAllowed: false,
        loadError: suggestionLoadError,
        expandInstructions: false,
      });
    } catch (caught) {
      if (followUpLoadTokenRef.current !== token) return;
      setFollowUpLoadError(
        caught instanceof ApiError
          ? caught.message
          : 'Takip önerisi yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin.',
      );
    } finally {
      if (followUpLoadTokenRef.current === token) {
        setFollowUpLoading(false);
      }
    }
  }

  async function retryApproveFollowUp() {
    if (state.kind !== 'ready') return;
    const job = state.detail.job;
    const meetingDetails = state.detail.kind === 'SALES_MEETING' ? state.detail.meetingDetails : null;
    await prepareApproveFollowUp(job, meetingDetails);
  }

  function updateFollowUpDraft(next: Partial<FollowUpDraft>) {
    setFollowUp((current) => current?.draft
      ? {
          ...current,
          draft: {
            ...current.draft,
            ...next,
            ...(next.type === 'SALES_MEETING' ? { dueDate: null } : {}),
          },
          inlineError: null,
          ...(next.followUpInstructions !== undefined ? { expandInstructions: false } : {}),
        }
      : current);
  }

  /**
   * RESCUE-002: after a failed submit or a server field error, move focus to
   * the first invalid assignment control so its message is announced.
   */
  function focusAssignmentReasonControl(target: 'reason' | 'suggestion' | 'time') {
    requestAnimationFrame(() => {
      const element = target === 'suggestion'
        ? document.querySelector<HTMLElement>('input[name="assignment-suggested-solution"]')
        : document.getElementById(
            target === 'reason' ? 'assignment-reason-code' : 'assignment-proposed-at',
          );
      element?.focus();
    });
  }

  function retryUncertainAttempt() {
    const attempt = lifecycleAttempt.current;
    if (attempt) void execute(attempt.command);
    else if (withdrawEditAttempt.current) void confirmWithdrawAndEdit();
  }

  function validateDialogPrelude(): string | null {
    if (uncertain || !dialog || dialog.kind === 'withdraw-edit') return null;
    if (decision?.error) return decision.error;

    if (dialog.kind === 'approve') {
      const job = state.kind === 'ready' ? state.detail.job : null;
      const meetingDetails = state.kind === 'ready' && state.detail.kind === 'SALES_MEETING'
        ? state.detail.meetingDetails
        : null;
      const followUpRequired = !decision && job !== null
        && (requiresMandatoryFollowUpProposal(job, meetingDetails) || Boolean(job.followUpProposal));
      if (approvalPairRead) {
        return approvalPairRead === 'error'
          ? 'Onaydan önce bağlı satış bilgisini yeniden yükleyin.'
          : 'Bağlı satış kaydı yükleniyor. Lütfen bekleyin.';
      }
      if (deliveryBlocked) return 'Teslim ürünlerini güncel satışla karşılaştırıp doğrulayın.';
      if (followUpLoading) {
        return 'Takip önerisi yükleniyor. Lütfen bekleyin.';
      }
      if (!followUp?.draft) {
        if (followUpRequired) {
          const message = followUpLoadError
            ?? followUp?.loadError
            ?? 'Takip önerisi yüklenemedi. Lütfen tekrar deneyin.';
          setFollowUpLoadError(message);
          return message;
        }
      } else {
        if (!followUp.draft.scheduledAt) {
          const message = 'Takip tarihi ve saati zorunludur.';
          setFollowUp((current) => current ? { ...current, inlineError: message } : current);
          return message;
        }
        if (!followUp.draft.followUpInstructions.trim()) {
          const message = 'Takip kapsamı zorunludur.';
          setFollowUp((current) => current ? { ...current, inlineError: message } : current);
          return message;
        }
      }
      if (approveDeliverySource && saleDelivery && saleDelivery.draft.enabled) {
        const built = buildSaleDeliveryRequest(saleDelivery.draft, saleDeliveryFailureSeq.current + 1);
        if (!built.ok) {
          saleDeliveryFailureSeq.current += 1;
          setSaleDelivery((current) => current ? { ...current, errors: built.errors } : current);
          return built.errors.summary
            ?? Object.values(built.errors.fields)[0]
            ?? Object.values(built.errors.lines)[0]
            ?? 'Teslim işi bilgilerini kontrol edin.';
        }
      }
      return null;
    }

    if (dialog.kind === 'submit') {
      // VISIT-SUBMIT-001: readiness or the draft may change while the dialog
      // is open (save elsewhere, canonical refresh); re-check before sending.
      const gate = state.kind === 'ready' ? meetingSubmitGateFor(state.detail) : null;
      if (gate) return gate.message;
      const job = state.kind === 'ready' ? state.detail.job : null;
      const meetingDetails = state.kind === 'ready' && state.detail.kind === 'SALES_MEETING'
        ? state.detail.meetingDetails
        : null;
      if (meetingDetails?.draft) return null;
      const followUpRequired = job !== null && requiresMandatoryFollowUpProposal(job, meetingDetails);
      if (followUpLoading) {
        return 'Takip önerisi yükleniyor. Lütfen bekleyin.';
      }
      if (!followUp?.draft) {
        if (followUpRequired) {
          const message = followUpLoadError
            ?? followUp?.loadError
            ?? 'Takip önerisi yüklenemedi. Lütfen tekrar deneyin.';
          setFollowUpLoadError(message);
          return message;
        }
        return null;
      }
      const staffAuto = isAutoSchedulableFollowUpType(followUp.draft.type);
      if (!followUp.draft.scheduledAt && !(staffAuto && !followUp.explicitScheduleAllowed)) {
        const message = 'Takip tarihi ve saati zorunludur.';
        setFollowUp((current) => current ? { ...current, inlineError: message } : current);
        return message;
      }
      if (!followUp.draft.followUpInstructions.trim()) {
        const message = 'Takip kapsamı zorunludur. “Takip kapsamını düzenle” alanına yazın.';
        setFollowUp((current) => current
          ? { ...current, inlineError: message, expandInstructions: true }
          : current);
        return message;
      }
      return null;
    }

    if (dialog.kind === 'revision') {
      if (revisionCorrection) {
        const message = 'Geçerli bir düzeltme son tarihi seçin.';
        if (!revisionCorrection.value.trim()) {
          setRevisionCorrection({ ...revisionCorrection, fieldError: message });
          return message;
        }
        try {
          localDateTimeToIso(revisionCorrection.value);
        } catch {
          setRevisionCorrection({ ...revisionCorrection, fieldError: message });
          return message;
        }
      }
      return null;
    }

    if (dialog.kind === 'decline' || dialog.kind === 'release') {
      if (!assignmentReason) return 'Atama yanıt nedeni yüklenemedi.';
      if (assignmentReason.draft.code === '') {
        const message = dialog.kind === 'release'
          ? 'Görevi geri bırakma nedenini seçin.'
          : 'Görevi reddetme nedenini seçin.';
        setAssignmentReason({ ...assignmentReason, inlineError: message });
        focusAssignmentReasonControl('reason');
        return message;
      }
      // RESCUE-002: the typed suggested solution is mandatory on the new-client
      // path; the server rejects a decline/release without it.
      if (assignmentReason.draft.suggestedSolution === null) {
        const message = 'Çözüm önerisi zorunludur.';
        setAssignmentReason({ ...assignmentReason, suggestionError: message });
        focusAssignmentReasonControl('suggestion');
        return message;
      }
      // JOB-012 / RESCUE-002: only "kendim yapabilirim" carries a future
      // proposed time. The reason code no longer decides this.
      if (assignmentReason.draft.suggestedSolution === 'RESCHEDULE_SELF') {
        const localValue = assignmentReason.draft.proposedScheduledLocal.trim();
        let proposedScheduledAt = '';
        if (localValue) {
          try {
            proposedScheduledAt = localDateTimeToIso(localValue);
          } catch {
            proposedScheduledAt = '';
          }
        }
        if (!proposedScheduledAt) {
          const message = 'Önerilen zaman zorunludur.';
          setAssignmentReason({ ...assignmentReason, scheduleError: message });
          focusAssignmentReasonControl('time');
          return message;
        }
        if (Date.parse(proposedScheduledAt) <= Date.now()) {
          const message = 'Önerilen zaman gelecekte olmalı.';
          setAssignmentReason({ ...assignmentReason, scheduleError: message });
          focusAssignmentReasonControl('time');
          return message;
        }
      }
      return null;
    }

    if (dialog.kind === 'cancel' && cancelContinuity && !lifecycleAttempt.current) {
      const resolved = resolveCancelContinuity(cancelContinuity.draft);
      if ('error' in resolved) {
        setCancelContinuity({ ...cancelContinuity, inlineError: resolved.error });
        return resolved.error;
      }
    }

    return null;
  }

  function confirmDialog(reason: string) {
    if (meetingAttemptRef.current) return;
    if (uncertain) { retryUncertainAttempt(); return; }
    if (!dialog) return;
    if (validateDialogPrelude() !== null) return;
    if (dialog.kind === 'approve') {
      const resolveDelivery = (): ApproveDeliveryInput | undefined => {
        if (!approveDeliverySource || !saleDelivery || !saleDelivery.draft.enabled) return undefined;
        const built = buildSaleDeliveryRequest(saleDelivery.draft, saleDeliveryFailureSeq.current);
        if (!built.ok) return undefined;
        setSaleDelivery((current) => current ? { ...current, errors: null } : current);
        return built.delivery;
      };
      if (fieldVerification.blocked) return;
      const verification = fieldVerification.input;
      const delivery = resolveDelivery();
      if (!followUp?.draft) {
        void execute('APPROVE', reason, { delivery, fieldVerification: verification });
        return;
      }
      void execute('APPROVE', reason, {
        fieldVerification: verification,
        followUp: {
          scheduledAt: followUp.draft.scheduledAt,
          type: followUp.draft.type,
          assignedTo: followUp.draft.assignedTo,
          followUpInstructions: followUp.draft.followUpInstructions.trim(),
          priority: followUp.draft.priority ?? 'normal',
          dueDate: followUp.draft.dueDate ?? null,
        },
        ...(delivery ? { delivery } : {}),
      });
      return;
    }
    if (dialog.kind === 'submit') {
      if (!followUp?.draft) {
        void execute('SUBMIT_FOR_APPROVAL', reason);
        return;
      }
      void execute('SUBMIT_FOR_APPROVAL', reason, {
        followUpProposal: buildStaffFollowUpProposalInput(followUp.draft),
      });
      return;
    }
    if (dialog.kind === 'revision') {
      if (revisionCorrection) {
        void execute('REQUEST_REVISION', reason, {
          correctionDueAt: localDateTimeToIso(revisionCorrection.value),
        });
        return;
      }
      void execute('REQUEST_REVISION', reason);
      return;
    }
    if (dialog.kind === 'decline' || dialog.kind === 'release') {
      if (!assignmentReason) return;
      const code = assignmentReason.draft.code;
      const text = reason.trim();
      if (text.length === 0) {
        setAssignmentReason({
          ...assignmentReason,
          reasonTextError: 'Durumu açıklayan metin zorunludur.',
        });
        return;
      }
      // The prelude already validated the value; only RESCHEDULE_SELF sends a time.
      const suggestedSolution = assignmentReason.draft.suggestedSolution;
      if (suggestedSolution === null) return;
      const proposedScheduledAt = suggestedSolution === 'RESCHEDULE_SELF'
        ? localDateTimeToIso(assignmentReason.draft.proposedScheduledLocal.trim())
        : undefined;
      void execute(
        dialog.kind === 'decline' ? 'DECLINE_ASSIGNMENT' : 'RELEASE_ASSIGNMENT',
        text,
        {
          assignmentReason: {
            code: code as AssignmentReasonCode,
            text,
            suggestedSolution,
            ...(proposedScheduledAt !== undefined ? { proposedScheduledAt } : {}),
          },
        },
      );
      return;
    }
    if (dialog.kind === 'cancel') {
      if (cancelContinuity && !lifecycleAttempt.current) {
        const resolved = resolveCancelContinuity(cancelContinuity.draft);
        if ('error' in resolved) {
          setCancelContinuity({ ...cancelContinuity, inlineError: resolved.error });
          return;
        }
        void execute('CANCEL', reason, { followUpContinuity: resolved.continuity });
        return;
      }
      void execute('CANCEL', reason);
      return;
    }
    void confirmWithdrawAndEdit();
  }

  if (state.kind === 'loading') {
    return <main className="job-detail"><PageHeader fallbackTitle="İş detayı" /><LoadingSkeleton title="İş detayları yükleniyor" headingLevel={2} rows={6} /></main>;
  }
  if (state.kind === 'error') {
    if (state.sessionExpired) return <main className="job-detail" ref={terminalStateRef} tabIndex={-1}>
      <PageHeader fallbackTitle="İş detayı" />
      {deliveryReceipt && <p role="status">{deliveryReceipt}</p>}
      <SessionReadError headingLevel={2} onRevalidate={onRevalidate} onRetry={retrySessionRead} />
    </main>;
    return <main className="job-detail" ref={terminalStateRef} tabIndex={-1}><PageHeader fallbackTitle="İş detayı" />
      {deliveryReceipt && <p role="status">{deliveryReceipt}</p>}
      <ResultState status="error" title="İş yüklenemedi" description={state.message}
      action={state.retryable ? <button className="secondary-button" type="button" onClick={() => setReloadKey((value) => value + 1)}>Tekrar dene</button> : undefined}
    /></main>;
  }
  if (cardAccessBlocked) {
    const checking = !realtimeStaleReason || pending;
    return <main className="job-detail" ref={terminalStateRef} tabIndex={-1}>
      <PageHeader fallbackTitle="İş detayı" />
      {deliveryReceipt && <p role="status">{deliveryReceipt}</p>}
      {checking ? <LoadingSkeleton title="Erişim kontrol ediliyor" headingLevel={2} rows={3} />
        : <ResultState status="warning" title="Erişim doğrulanamadı"
          description={<span className="text-muted">İş bilgileri gizlendi. Bağlantınızı kontrol edip tekrar deneyin.</span>}
          action={<button className="secondary-button" type="button" aria-disabled={realtimeReloadPending}
            onClick={() => { if (!realtimeReloadPending) void reloadStaleTruth(); }}>
            {realtimeReloadPending ? 'Erişim kontrol ediliyor…' : 'Erişimi tekrar kontrol et'}
          </button>} />}
      {preferenceReplayDenied && <p role="status">{preferenceUnconfirmed}</p>}
    </main>;
  }
  const { detail } = state;
  // Weekly reports render in their dedicated component: separate draft
  // editor, system activity list and submission history. Generic meeting /
  // delivery sections must never render for this type.
  if (detail.kind === 'WEEKLY_REPORT') {
    return <WeeklyReportDetail jobCardId={jobId} user={user} />;
  }
  // A 409 describes the pair at command time. Only show its advice while
  // both the accessible link and the sale state still match that snapshot.
  function guidanceMatchesCurrentPair(advice: NonNullable<typeof pairGuidance>) {
    if (detail.kind === 'SALE') {
      const source = detail.saleDetails.sourceVisit;
      if (advice.detached) return source.kind === 'STANDALONE';
      return source.kind === 'SALE_FROM_VISIT' && source.access === 'FULL'
        && source.id === advice.visitId && (!advice.redirect || redirectMatchesVisit(advice.redirect, source.status))
        && advice.saleId === detail.job.id && advice.saleStatus === detail.job.status;
    }
    if (!pairCurrent) return false;
    if (advice.detached) return pairState.kind === 'none' || (pairState.kind === 'ready' && !pairState.coordinated);
    return pairState.kind === 'ready' && pairState.coordinated
      && (!advice.visitId || advice.visitId === jobId)
      && advice.saleId === pairState.sale.id && advice.saleStatus === pairState.sale.status;
  }
  const currentGuidance = pairGuidance && !realtimeStaleReason && guidanceMatchesCurrentPair(pairGuidance)
    ? pairGuidance : null;
  const actions = detail.job.workflowContext.allowedActions;
  const viewMeeting = actions.includes('VIEW_MEETING_RESULT');
  const editMeeting = actions.includes('EDIT_MEETING_RESULT') && detail.kind === 'SALES_MEETING'
    && !isReadOnlyDeclaration(detail.job, detail.meetingDetails);
  const viewNotes = actions.includes('VIEW_NOTES');
  const addNote = actions.includes('ADD_NOTE');
  const hasMeetingResult = detail.kind === 'SALES_MEETING' && detail.meetingDetails !== null
    && Object.values({
      declaration: detail.meetingDetails.draft ?? null,
      meetingAt: detail.meetingDetails.meetingAt,
      outcome: detail.meetingDetails.outcome,
      unsuccessfulReason: detail.meetingDetails.unsuccessfulReason,
      meetingSummary: detail.meetingDetails.meetingSummary,
      nextFollowUpAt: detail.meetingDetails.nextFollowUpAt,
      metContactId: detail.meetingDetails.metContactId,
    }).some((value) => value !== null);
  const showMeetingResult = detail.kind === 'SALES_MEETING'
    && viewMeeting && detail.meetingDetails !== null
    && (detail.job.status !== 'CANCELLED' || hasMeetingResult);
  const invalidationMutationLocked = invalidationMutation.kind === 'submitting'
    || invalidationMutation.kind === 'reconciling'
    || invalidationMutation.kind === 'retry-ready';
  const meetingEditorLocked = pending || uncertain || invalidationMutationLocked
    || saleCorrectionLocked || recoveryBusy || committedStale !== null;
  // Do not present the previous return as active while a resubmission
  // is unresolved or a confirmed receipt is awaiting its canonical read.
  const revisionCurrent = detail.kind !== 'SALES_MEETING' || user.role !== 'STAFF'
    || (viewMeeting && !uncertain && pendingCommand !== 'SUBMIT_FOR_APPROVAL'
      && committedStale === null && realtimeStaleReason === null);
  const meetingWriteUncertain = meetingAttempt !== null;
  const invalidationLocked = meetingEditorLocked || meetingWriteUncertain;
  const meetingSubmitGate = meetingSubmitGateFor(detail);
  const submitGatePresentation: SubmitGatePresentation | null = meetingSubmitGate ? {
    message: preferenceReplayDenied ? 'Kontrole göndermeden önce zaman tercihini doğrulayın.' : meetingSubmitGate.message,
    actionLabel: preferenceReplayDenied ? null : meetingSubmitGate.action?.label ?? null,
    onAction: !preferenceReplayDenied && meetingSubmitGate.action
      ? (trigger) => setMeetingOpenRequest({ returnFocus: trigger })
      : undefined,
  } : null;
  // JOB-010 recovery: the assignment guidance reuses the one record-edit
  // reassignment flow the decision panel already offers.
  const detailPresentation = presentationFor(detail);
  const assignmentRecordEdit = detailPresentation.recordEditAction;
  const hasRecoveryOffer = hasManagementRecoveryOffer(detail.job);
  const hasOpenChangeRequest = detail.job.changeRequest != null
    && detail.job.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST');
  // The risk panel may mount the read-only management section on its own, but
  // the existing decision action and ChangeRequest fallback stay owned by the
  // original offer/request eligibility independent of risk visibility. The
  // section is always mounted for management so an already-open drawer and
  // its draft survive a valid refresh that removes its entry conditions.
  const hasManagementRecoveryAction = hasRecoveryOffer || hasOpenChangeRequest;
  // JOB-015: a stale page truth is a stale risk snapshot even when the risk
  // boundary timer itself has not failed. The last verified risk stays
  // visible only with its explicit stale notice.
  const managerRiskRefresh = (recoveryRiskRefresh.stale || realtimeStaleReason !== null || committedStale !== null)
    ? {
        ...recoveryRiskRefresh,
        stale: true,
        refreshing: recoveryRiskRefresh.refreshing || realtimeReloadPending,
      }
    : recoveryRiskRefresh;
  const canTransfer = isManagementUser(user)
    && (detail.kind === 'SALES_MEETING' || detail.kind === 'PRODUCT_DELIVERY')
    && assignmentRecordEdit?.action === 'EDIT_JOB_FIELDS'
    && detailPresentation.scheduleEdit !== null;
  const transferFromChangeRequest = detail.job.changeRequest != null
    && detail.job.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST');
  const renderTransferAction: RenderAssignmentTransfer | undefined = canTransfer
    ? ({ disabled, primary }) => (
      <AssignmentTransferAction
        job={detail.job}
        disabled={disabled}
        primary={primary}
        onTransfer={commitAssignmentTransfer}
        onRefresh={reloadCommittedTruth}
      />
    )
    : undefined;

  const previousDelivery = !message && !committedStale && deliveryReceipt
    ? `Önceki işlemde ${deliveryReceipt[0].toLocaleLowerCase('tr-TR')}${deliveryReceipt.slice(1)}`
    : '';
  const meetingOwnsReadinessError = messageIsError && meetingSubmissionError !== null
    && message === meetingSubmissionError.message && showMeetingResult && editMeeting && !editing;
  const meetingOwnsConflict = committedStale?.kind === 'conflict' && showMeetingResult && editMeeting && !editing;
  const suggestionStale = committedStale?.kind === 'committed' && committedStale.operation === 'staff-suggestion';
  const readFeedback = realtimeStaleReason === 'failed' ? 'Güncel bilgiler yüklenemedi. '
    : !realtimeStaleReason && committedStale?.newerRecord ? 'Güncel bilgiler yüklendi. ' : '';
  const staleNotice = committedStale ? <CommittedStaleNotice
    suggestionStale={suggestionStale}
    message={committedStale.kind === 'unknown' ? readFeedback + committedStale.message : committedStale.message}
    kind={committedStale.kind}
    reloadPending={pending || realtimeReloadPending}
    onReload={() => { void reloadCommittedTruth(); }}
    feedbackRef={meetingOwnsConflict ? meetingConflictNoticeRef : feedbackRef}
  /> : undefined;
  const hasSaleDecision = !suggestionStale && Boolean(
    detailPresentation.primaryTransition
    || detailPresentation.secondaryTransitions.length > 0
    || detailPresentation.recordEditAction
    || detail.job.pastMeetingRecordAvailable,
  );
  const focusSaleDecision = () => {
    const panel = document.querySelector<HTMLElement>('[data-job-decision-panel="true"]');
    if (!panel) return;
    panel.scrollIntoView?.({ block: 'center' });
    const target = panel.querySelector<HTMLElement>(
      '.review-buttons button:not(:disabled), button:not(:disabled), [tabindex]',
    ) ?? panel;
    target.focus({ preventScroll: true });
  };
  const recordContent = <>
    {detail.kind === 'SALE' && <SaleDetailsSection details={detail.saleDetails} originPending={saleOriginPending}
      onReturnToDecision={hasSaleDecision ? focusSaleDecision : undefined} />}
    {detail.kind === 'SALE' && <SalePairContextPanel
      job={detail.job}
      sourceVisit={detail.saleDetails.sourceVisit}
      originPending={saleOriginPending}
    />}
    {detail.kind === 'SALE' && detail.job.customerId && (actions.includes('EDIT_JOB_FIELDS') || saleCorrectionLocked)
      && <SaleCorrectionSection details={detail.saleDetails} customerId={detail.job.customerId}
        disabled={pending || uncertain || invalidationMutationLocked || committedStale !== null
          || !actions.includes('EDIT_JOB_FIELDS')}
        onLockChange={(locked) => { saleCorrectionLockedRef.current = locked; setSaleCorrectionLocked(locked); }}
        onCommitted={settleChildCommit}
        onActionStart={clearChildReceipt}
        onRefresh={() => reloadCommittedTruth()} />}
    {detail.kind === 'SALE' && <SaleDeliverySection
      saleId={detail.job.id}
      refreshKey={`${timelineKey}:${canonicalRevision}`}
      linkedDelivery={detail.job.linkedDelivery !== undefined
        ? detail.job.linkedDelivery
        : detail.saleDetails.linkedDelivery}
      attemptSource={{
        saleId: detail.job.id,
        title: detail.job.title,
        assignedTo: detail.job.assignedTo,
        customerName: detail.job.customer?.name ?? null,
        // The server's continuity answer decides eligibility; the sale detail
        // only prefills the form from the items it already has.
        customerActive: true,
        items: detail.saleDetails.items,
        independent: true,
      }}
      disabled={pending || uncertain || invalidationMutationLocked || committedStale !== null}
      onCommitted={settleChildCommit}
      onActionStart={clearChildReceipt}
      onRefresh={() => reloadCommittedTruth()}
    />}
    {detail.kind === 'PRODUCT_DELIVERY' && <DeliveryProvenanceLine sourceSaleId={detail.job.deliverySourceSaleId} />}
    {detail.kind === 'SALE' && isManagementUser(user) && (
      <section className="sale-pair-note" aria-label="Satış kaydı kapsam bilgisi">
        <p>
          Satış kaydı finansal işlem oluşturmaz. Satış kaydı stok hareketi oluşturmaz.
          Onay sırasında ürün teslimi için ayrı bir teslim işi açılabilir ve bu iş de stok düşümü yapmaz.
        </p>
      </section>
    )}
    {detail.kind === 'SALES_MEETING' && <RelatedSalesSection visitId={jobId} disabled={invalidationLocked} />}
    {editing && detail.kind === 'SALES_MEETING'
      ? <SalesMeetingEditForm job={detail.job} user={user}
        pending={invalidationLocked} onCancel={() => setEditing(false)} onSave={saveJob} />
      : editing && detail.kind === 'PRODUCT_DELIVERY'
        ? <DeliveryAssigneeEditForm job={detail.job}
          pending={invalidationLocked} onCancel={() => setEditing(false)} onSave={saveDeliveryAssignee} />
        : editing && detail.kind === 'GENERAL_TASK'
          ? <GeneralTaskEditForm job={detail.job} user={user}
            pending={invalidationLocked}
            deadlineExtensionError={deadlineExtensionError}
            onCancel={() => setEditing(false)} onSave={saveGeneralTask} />
          : null}
    {showMeetingResult && detail.kind === 'SALES_MEETING' && detail.meetingDetails && detail.MeetingDetailsSection && <detail.MeetingDetailsSection
      job={detail.job}
      details={detail.meetingDetails}
      user={user}
      canEdit={editMeeting && !preferenceReplayDenied}
      hidden={editing}
      revisionCurrent={revisionCurrent}
      onRevisionAccessDenied={recheckRevisionAccess}
      revisionRetryRequired={revisionRetryVersion === detail.job.version}
      timePreferenceStale={committedStale?.kind === 'committed'}
      mutationPending={meetingEditorLocked}
      retainedAttempt={meetingAttempt}
      onDraftChange={setMeetingDraftDirty}
      openRequest={meetingOpenRequest}
      onOpenRequestHandled={clearMeetingOpenRequest}
      submissionError={meetingSubmissionError}
      onSave={saveMeeting}
      pageOwnsReceipt
      conflictNotice={meetingOwnsConflict ? staleNotice : undefined}
      conflictNoticeShownByPage={() => committedStaleRef.current?.kind === 'conflict'}
    />}
    <CustomerCompletenessAction job={detail.job} user={user} disabled={invalidationLocked} />
  </>;

  const activePendingLabel = startPendingPhase === 'capturing'
    ? 'Konum alınıyor…'
    : startPendingPhase === 'submitting'
      ? 'İş başlatılıyor…'
      : submitPendingPhase === 'capturing'
        ? 'Konum alınıyor…'
        : submitPendingPhase === 'submitting'
          ? 'Kontrole gönderiliyor…'
          : undefined;

  const submissionContextReady = detail.kind === 'SALES_MEETING'
    ? pairCurrent && (pairState.kind === 'none' || pairState.kind === 'unreadable'
      || (pairState.kind === 'ready' && (!pairState.coordinated
        || (pairState.sale.readiness?.ready === true
          && visitSubmitPairBlockers(pairState.sale, requirementLabels).length === 0))))
    : detail.kind !== 'SALE' || !saleOriginPending;

  return <JobDetailPanel
    submissionContextReady={submissionContextReady}
    job={detail.job}
    items={detail.kind === 'PRODUCT_DELIVERY' ? detail.deliveryItems : []}
    user={user}
    pending={pending || saleCorrectionLocked}
    pendingLabel={activePendingLabel}
    pendingCommand={pendingCommand === 'RECORD_PAST_MEETING' ? null : pendingCommand}
    message={meetingOwnsReadinessError ? '' : message || previousDelivery}
    messageIsError={messageIsError}
    messageIsConfirmed={message === committedChildReceipt && committedChildTone === 'confirmed'}
    messageIsInfo={message === supersededPreference || Boolean(previousDelivery)
      || (message === committedChildReceipt && committedChildTone === 'info')}
    feedbackRef={feedbackRef}
    realtimeStale={realtimeStaleReason !== null}
    revisionCurrent={revisionCurrent}
    realtimeStaleNotice={!committedStale ? (
      realtimeStaleReason !== null ? (
        <div
          className="detail-feedback detail-feedback-error"
          role="status"
          data-job-detail-realtime-stale={realtimeStaleReason}
        >
          <p>
            {realtimeStaleReason === 'failed'
              ? 'Güncel bilgiler yüklenemedi.'
              : 'Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.'}
          </p>
          {realtimeStaleReason === 'failed' && recordEditorOpen && <p>Açık düzenlemeniz korunuyor.</p>}
          <button className="secondary-button" type="button" disabled={pending || realtimeReloadPending}
            onClick={() => void reloadStaleTruth()}>
            {realtimeReloadPending
              ? 'Yükleniyor…'
              : realtimeStaleReason === 'failed' ? 'Tekrar dene' : 'En güncel bilgileri yükle'}
          </button>
        </div>
      ) : realtimeRefreshNotice ? (
        <div
          className="detail-feedback detail-feedback-info"
          role="status"
          data-job-detail-realtime-refreshed="true"
        >
          <p>Güncel bilgiler yüklendi.</p>
        </div>
      ) : undefined
    ) : undefined}
    suggestionStale={suggestionStale}
    committedStaleNotice={meetingOwnsConflict ? undefined : staleNotice}
    meetingAttemptNotice={preferenceReplayDenied ? (
      <PreferenceRecovery key={canonicalRevision} job={detail.job} actorId={user.id}
        canRead={showMeetingResult && detail.job.assignedTo === user.id}
        canEdit={showMeetingResult && editMeeting && detail.job.assignedTo === user.id}
        expectedVersion={meetingAttempt?.expectedVersion ?? detail.job.version}
        onSuperseded={continueWithoutReceipt}
        onCheck={() => void checkPreferenceReceipt()}
        busy={meetingEditorLocked || realtimeReloadPending || realtimeStaleReason !== null}
        onRefresh={() => recheckCardAccess('detail')} onRetry={() => void retryMeetingWithoutEditor()} />
    ) : meetingWriteUncertain && (!showMeetingResult || !editMeeting) ? (
      <div className="detail-feedback detail-feedback-stale meeting-result-unknown">
        <p role="status"><SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
          Görüşmenin kaydedilip kaydedilmediğini doğrulayamadık.
        </p>
        <button className="secondary-button" type="button" disabled={meetingEditorLocked}
          onClick={() => { void retryMeetingWithoutEditor(); }}>{meetingAttempt?.draft || (meetingAttempt && 'timePreference' in meetingAttempt)
            ? 'Aynı işlemi tekrar dene' : 'Özgün isteği tekrar dene'}</button>
      </div>
    ) : undefined}
    continuity={detail.kind !== 'SALE' && isManagementUser(user) ? <FollowUpBreadcrumb job={detail.job} /> : undefined}
    submissionLateness={
      detail.job.status === 'IN_PROGRESS' || detail.job.status === 'REVISION_REQUESTED' || isManagementUser(user)
        ? (
          <SubmissionLatenessSection
            jobId={jobId}
            jobVersion={detail.job.version}
            user={user}
            onReminded={() => setTimelineKey((value) => value + 1)}
          />
        )
        : undefined
    }
    earlyStart={
      <EarlyStartAuthorizationSection
        job={detail.job}
        user={user}
        disabled={invalidationLocked}
        onCommitted={settleChildCommit}
        onActionStart={clearChildReceipt}
        onRefresh={() => reloadCommittedTruth()}
      />
    }
    managerRecovery={
      isManagementUser(user) ? (
        <ManagerRecoverySection
          cancellation={{
            attempt: recoveryAttempt, setAttempt: setRecoveryAttempt,
            begin: beginRecoveryCancellation, onSessionLost: loseRecoverySession,
          }}
          job={detail.job}
          user={user}
          disabled={pending || uncertain || invalidationMutationLocked || saleCorrectionLocked
            || meetingWriteUncertain || committedStale !== null}
          meetingDetails={detail.kind === 'SALES_MEETING' ? detail.meetingDetails : null}
          onCommitted={settleChildCommit}
          onActionStart={clearChildReceipt}
          onRefresh={reloadCommittedTruth}
          onUnknownOutcome={(unknownMessage) => {
            mutationEpoch.current += 1;
            updateCommittedStale({ kind: 'unknown', message: unknownMessage });
            setFeedbackFocusRequest((value) => value + 1);
          }}
          onReassigned={offerReassignmentSync}
          onChanged={() => {
            setTimelineKey((value) => value + 1);
            onChanged();
          }}
          onBusyChange={setRecoveryBusy}
          riskRefresh={managerRiskRefresh}
        />
      ) : undefined
    }
    outcomeReview={(!isManagementUser(user) || !hasManagementRecoveryAction) ? {
      holdRevision,
      onReloadJob: reloadStaleTruth,
      jobReloadPending: realtimeReloadPending,
      onHold: updateHeldVersion,
      onEditingChange: setOutcomeEditing,
      disabled: invalidationLocked || pending || uncertain || committedStale !== null,
      setBusy: setRecoveryBusy,
      onCommitted: settleChildCommit,
      onUnknown: message => {
        mutationEpoch.current += 1;
        updateCommittedStale({kind:'unknown',message});
        setFeedbackFocusRequest(value => value + 1);
      },
    } : undefined}
    changeRequest={<>
      {isManagementUser(user) && detail.job.outcomeReader
        && (detail.job.status === 'COMPLETED' || detail.job.status === 'INVALIDATED') && (
          <FieldVerificationAudit job={detail.job} enabled onAccessLost={onVerificationAccessLost}
            retryRequired={verificationRetryVersion === detail.job.version} accessRevision={verificationAccessRevision} />
        )}
      {!suggestionStale && !(isManagementUser(user) && hasManagementRecoveryAction) ? (
        <ChangeRequestSection
          onAccessLost={status => enterTerminalAccessLostState('İşin güncel kaydına artık erişilemiyor.', status === 401)}
          job={detail.job}
          user={user}
          disabled={invalidationLocked}
          openRequestSignal={changeRequestSignal}
          canSetNewTime={Boolean(detailPresentation.scheduleEdit)}
          renderTransferAction={transferFromChangeRequest ? renderTransferAction : undefined}
          onReassign={assignmentRecordEdit?.action === 'EDIT_JOB_FIELDS'
            ? (trigger) => { openRecordEditDialog('EDIT_JOB_FIELDS', trigger); }
            : undefined}
          onCancel={(trigger) => { command('CANCEL', trigger); }}
          onCommitted={isManagementUser(user) ? settleChildCommit
            : receipt => settleChildCommit(receipt, 'confirmed', 'staff-suggestion')}
          onActionStart={clearChildReceipt}
          onRefresh={() => reloadCommittedTruth()}
          onChanged={() => {
            setTimelineKey((value) => value + 1);
            void refreshTruth();
          }}
        />
      ) : undefined
    }</>}
    assignmentOffer={(submitLocked, retryReview) =>
      !(isManagementUser(user) && hasRecoveryOffer) ? (
        <AssignmentOfferSection
          job={detail.job}
          user={user}
          disabled={invalidationLocked || submitLocked}
          retryReview={retryReview}
          onCommitted={settleChildCommit}
          onActionStart={clearChildReceipt}
          onRefresh={() => reloadCommittedTruth()}
          canSetNewTime={Boolean(detailPresentation.scheduleEdit)}
          renderTransferAction={transferFromChangeRequest ? undefined : renderTransferAction}
          onReassign={assignmentRecordEdit?.action === 'EDIT_JOB_FIELDS'
            ? (trigger) => { openRecordEditDialog('EDIT_JOB_FIELDS', trigger); }
            : undefined}
        />
      ) : undefined
    }
    overdueHistory={isManagementUser(user) ? (
      <OverdueIncidentHistorySection jobId={jobId} collapsible={narrowDetail} />
    ) : undefined}
    meetingDetails={detail.kind === 'SALES_MEETING' ? detail.meetingDetails : null}
    onCommand={(name, trigger) => command(name, trigger)}
    onRecordEdit={(action, trigger) => {
      openRecordEditDialog(action, trigger);
    }}
    pastMeetingRecord={detail.job.pastMeetingRecordAvailable ? {
      pending: pending && pendingCommand === 'RECORD_PAST_MEETING',
      disabled: invalidationLocked || meetingEditorLocked,
      onOpen: openPastMeetingRecordDrawer,
    } : undefined}
    onSaveSchedule={saveSchedule}
    scheduleShiftSignal={scheduleShiftSignal}
    scheduleCommit={scheduleCommit}
    onScheduleEditingChange={setScheduleEditorOpen}
    onRequestChange={() => setChangeRequestSignal((value) => value + 1)}
    onSaveDeliveredAt={detail.kind === 'PRODUCT_DELIVERY' ? saveDeliveredAt : undefined}
    onSaveAllDeliveredAtNow={detail.kind === 'PRODUCT_DELIVERY' && !realtimeStaleReason ? saveAllDeliveredAtNow : undefined}
    deadlineExtensionError={deadlineExtensionError}
    onCreateFollowUp={onCreateFollowUp}
    existingChildrenCount={followUpChildrenCount}
    mutationLocked={invalidationMutationLocked || uncertain || saleCorrectionLocked || committedStale !== null}
    meetingWriteLocked={meetingWriteUncertain}
    submitGate={submitGatePresentation}
    pairGuidance={currentGuidance ? <SalePairGuidanceNotice guidance={currentGuidance} /> : undefined}
    pairManagedCommand={detail.kind === 'SALE' && !saleOriginPending
      && detail.saleDetails.sourceVisit.kind === 'SALE_FROM_VISIT'
      && detail.saleDetails.sourceVisit.access === 'FULL'
      ? pairManagedSaleCommand({
        type: detail.job.type,
        status: detail.job.status,
        allowedCommands: detail.job.workflowContext.allowedCommands,
        sourceVisitAccess: 'FULL',
      })
      : null}
    saleContext={detail.kind === 'SALE' ? {
      soldAt: detail.saleDetails.soldAt,
      itemCount: detail.saleDetails.items.length,
      linkedDelivery: detail.job.linkedDelivery !== undefined
        ? detail.job.linkedDelivery
        : detail.saleDetails.linkedDelivery,
    } : null}
    records={recordContent}
    notes={viewNotes ? (
      <JobNotes
        jobId={jobId}
        jobType={detail.job.type}
        canAdd={addNote && !invalidationLocked}
        hideWhenEmpty={detail.job.status === 'CANCELLED'}
        refreshKey={lifecycleNoteKey}
        realtimeKey={notesRealtimeKey}
        onAdded={() => setTimelineKey((value) => value + 1)}
      />
    ) : undefined}
    messagingAction={user.capabilities?.messaging === true && onOpenMessaging ? (
      <JobConversationAction
        job={detail.job}
        user={user}
        disabled={invalidationLocked}
        refreshKey={messagingLookupKey}
        onOpenMessaging={onOpenMessaging}
        onVisibilityChange={setMessagingActionVisible}
        onRequestAssigneeSync={handleRequestAssigneeSync}
      />
    ) : undefined}
    messagingActionVisible={messagingActionVisible}
    invalidationAction={user.role === 'ADMIN' && detail.job.status !== 'INVALIDATED' ? (
      <JobInvalidationAction
        job={detail.job}
        mutationState={invalidationMutation}
        disabled={meetingWriteUncertain || committedStale !== null}
        onSubmit={(attempt) => { void submitInvalidation(attempt); }}
        onRecheck={() => { void recheckInvalidation(); }}
        onRetry={() => {
          if (invalidationMutation.kind === 'retry-ready') {
            void submitInvalidation(invalidationMutation.attempt);
          }
        }}
        onReset={() => {
          setInvalidationMutation({ kind: 'idle' });
          setMessage('');
          setMessageIsError(false);
        }}
      />
    ) : undefined}
    timeline={<JobTimeline jobId={jobId} refreshKey={timelineKey} />}
  >
    {uncertain && !dialog && !pastMeetingDrawerOpen && <div className="detail-feedback" role="status">
      <p>İşlemin sonucu henüz doğrulanamadı. Özgün istek korunuyor; yeni işlemden önce tekrar deneyin.</p>
      <button type="button" className="primary-button" disabled={pending} onClick={retryUncertainAttempt}>Özgün isteği tekrar dene</button>
    </div>}
    {detail.kind !== 'SALE' && isManagementUser(user) && <FollowUpChildrenPanel sourceId={jobId} onCountChange={setFollowUpChildrenCount} />}
    {dialog && <JobWorkflowDialog
      submissionSummary={dialog.kind === 'submit' && detail.kind === 'SALES_MEETING' && viewMeeting
        && detail.meetingDetails?.draft && detail.meetingDetails.supportsOptionalUnpairedNote
        && pairCurrent && pairState.kind === 'none'
        ? detail.meetingDetails.meetingSummary ?? undefined : undefined}
      meetingReview={decision ?? undefined}
      heldSlot={mustExpireHold || (hasHeldSlot && (fieldVerification.current?.status === 'normal' || fieldVerificationHeldPlan))
        ? { release: mustExpireHold ? null : releaseHeldSlot, expired: heldSlotExpired,
            mustExpire: mustExpireHold, needsRefresh: mustExpireHold && holdState !== 'ELAPSED',
            change: setReleaseHeldSlot }
        : undefined}
      dialog={dialog}
      pending={pending}
      pendingLabel={activePendingLabel}
      uncertain={uncertain}
      loadingFollowUp={followUpLoading}
      followUpLoadError={followUpLoadError}
      approvalContext={dialog.kind === 'approve' ? {
        title: detail.job.title, customer: detail.job.customer?.name, assignee: detail.job.assignee.name,
        next: fieldVerification.next, saving: fieldVerification.saving,
        completesSale: Boolean(approveDeliverySource),
        saleRead: approvalPairRead,
        opensFollowUp: Boolean(detail.job.followUpProposal) || requiresMandatoryFollowUpProposal(
          detail.job, detail.kind === 'SALES_MEETING' ? detail.meetingDetails : null),
        recap: <CallbackSummary value={fieldVerification} customer={detail.job.customer?.name ?? detail.job.title} />,
        waitingForContact: fieldVerification.current?.status === 'historical' && fieldVerification.blocked,
      } : undefined}
      fieldVerification={fieldVerificationJob
        ? <FieldVerification customer={detail.job.customer?.name} value={fieldVerification} disabled={pending || uncertain} /> : undefined}
      confirmBlocked={(!uncertain && Boolean(decision && (decision.error || approvalPairRead)))
        || (!uncertain && fieldVerification.blocked) || meetingWriteUncertain
        || (!uncertain && dialog.kind === 'approve' && Boolean(approvalPairRead))
        || (!uncertain && deliveryBlocked)
        || (!uncertain && dialog.kind === 'submit' && meetingSubmitGate !== null)}
      submitDraftWarning={!uncertain && meetingSubmitGate ? meetingSubmitGate.message : undefined}
      validatePrelude={validateDialogPrelude}
      onClose={() => { if (!uncertain) closeDialog(); }}
      onConfirm={confirmDialog}
      pairNote={dialog.kind === 'submit'
        ? <VisitPairSubmitNote pair={pairState} onRetry={reloadPair} />
        : dialog.kind === 'approve'
          ? <VisitPairApproveNote pair={approvalPairRead ? { kind: approvalPairRead } : pairState} onRetry={reloadPair} />
          : dialog.kind === 'revision'
            ? <VisitPairLifecycleNote
                pair={pairState}
                command="REQUEST_REVISION"
                onRetry={reloadPair}
              />
            : undefined}
      pairDetails={dialog.kind === 'withdraw-edit' && pairState.kind === 'ready' && pairState.coordinated
        ? [lifecycleMovesSale(pairState.sale, 'WITHDRAW_FROM_APPROVAL')
          ? `Bağlı satış kaydı da birlikte yeniden düzenlemeye açılır: ${pairState.sale.title}.`
          : `Bağlı satış kaydı olduğu durumda kalır: ${pairState.sale.title} · ${jobCardStatusLabel(pairState.sale.status)}.`]
        : undefined}
      saleDelivery={dialog.kind === 'approve' && approveDeliverySource && saleDelivery
        ? {
            source: approveDeliverySource,
            draft: saleDelivery.draft,
            errors: saleDelivery.errors,
            review: saleDelivery.review !== 'unchanged' && !uncertain ? {
              confirmed: saleDelivery.review === 'confirmed',
              onChange: checked => setSaleDelivery(current =>
                current?.saleId === saleDelivery.saleId && current.itemsKey === saleDelivery.itemsKey
                  ? { ...current, review: checked ? 'confirmed' : 'pending' } : current),
            } : undefined,
            pending,
            uncertain,
            onChange: (patch, touched) => setSaleDelivery((current) => {
              if (current?.saleId !== saleDelivery.saleId || current.itemsKey !== saleDelivery.itemsKey) return current;
              const errors = current.errors;
              let nextErrors = errors;
              if (errors && touched) {
                const fields = { ...errors.fields };
                delete fields[touched];
                const lines = touched === 'items' ? {} : errors.lines;
                nextErrors = { ...errors, fields, lines, summary: errors.summary };
                if (!hasSaleDeliveryErrors(nextErrors)) nextErrors = null;
              }
              return {
                ...current,
                linesEdited: current.linesEdited || patch.lines !== undefined,
                review: patch.lines && current.review === 'confirmed' ? 'pending' : current.review,
                draft: { ...current.draft, ...patch },
                errors: nextErrors,
              };
            }),
          }
        : undefined}
      followUp={(dialog.kind === 'submit' || dialog.kind === 'approve') && followUp
        ? {
            mode: dialog.kind === 'submit' ? 'staff' : 'manager',
            draft: followUp.draft,
            origin: followUp.origin,
            evaluation: followUp.evaluation,
            assigneeName: followUp.assigneeName,
            assignees: followUp.assignees,
            allowTypeEdit: dialog.kind === 'approve',
            mandatoryVisitFollowUp: dialog.kind === 'approve'
              && state.kind === 'ready'
              && state.detail.kind === 'SALES_MEETING'
              && requiresMandatoryFollowUpProposal(state.detail.job, state.detail.meetingDetails),
            inlineError: followUp.inlineError,
            autoSupported: dialog.kind === 'submit'
              && followUp.draft !== null
              && isAutoSchedulableFollowUpType(followUp.draft.type),
            allowExplicitSchedule: followUp.explicitScheduleAllowed,
            loadError: followUp.loadError,
            onRetrySuggestion: () => {
              void (dialog.kind === 'approve' ? retryApproveFollowUp() : retrySubmitFollowUp());
            },
            expandInstructions: followUp.expandInstructions,
            onChange: updateFollowUpDraft,
          }
        : undefined}
      cancelTarget={dialog.kind === 'cancel'
        ? {
            title: detail.job.title,
            scheduledAt: detail.job.scheduledAt,
            scheduledEndsAt: detail.job.scheduledEndsAt,
          }
        : undefined}
      cancelContinuity={dialog.kind === 'cancel' && cancelContinuity
        ? {
            draft: cancelContinuity.draft,
            inlineError: cancelContinuity.inlineError,
            onChange: (patch) => setCancelContinuity((current) => current
              ? { draft: { ...current.draft, ...patch }, inlineError: null }
              : current),
          }
        : undefined}
      assignmentReason={dialog.kind === 'decline' || dialog.kind === 'release'
        ? (assignmentReason
          ? {
              draft: assignmentReason.draft,
              inlineError: assignmentReason.inlineError,
              suggestionError: assignmentReason.suggestionError,
              scheduleError: assignmentReason.scheduleError,
              reasonTextError: assignmentReason.reasonTextError,
              onChange: (patch) => setAssignmentReason((current) => {
                if (!current) return current;
                // RESCUE-002: the proposed time belongs to RESCHEDULE_SELF only;
                // switching to another suggestion clears the value and its error.
                const clearsProposal = patch.suggestedSolution !== undefined
                  && patch.suggestedSolution !== 'RESCHEDULE_SELF';
                const nextDraft = clearsProposal
                  ? { ...current.draft, ...patch, proposedScheduledLocal: '' }
                  : { ...current.draft, ...patch };
                return {
                  ...current,
                  draft: nextDraft,
                  inlineError: null,
                  suggestionError: null,
                  scheduleError: null,
                };
              }),
            }
          : undefined)
        : undefined}
      revisionCorrection={dialog.kind === 'revision' && revisionCorrection
        ? {
            draft: revisionCorrection,
            onChange: setRevisionCorrection,
          }
        : undefined}
      returnFocusRef={dialogTriggerRef}
      restoreFocusEnabledRef={dialogFocusRestoreEnabledRef}
    />}
    <PastStartAcknowledgementDrawer
      open={pastStartAck !== null}
      title={pastStartAck?.title ?? 'Başlangıç saati geçti'}
      description={pastStartAck?.description ?? ''}
      pending={pastStartAckPending}
      error={pastStartAckError}
      onShiftToFuture={pastStartAck?.onShiftToFuture}
      returnFocusRef={pastStartAckReturnFocusRef}
      onDismiss={() => {
        if (!pastStartAckPending) {
          setPastStartAck(null);
          setPastStartAckError('');
        }
      }}
      onConfirm={(acknowledgement) => {
        const request = pastStartAck;
        if (!request) return;
        setPastStartAckPending(true);
        setPastStartAckError('');
        void (async () => {
          try {
            const result = await request.run(acknowledgement);
            if (result.ok) {
              setPastStartAck(null);
              setPastStartAckError('');
            } else {
              setPastStartAckError(result.error);
            }
          } catch (err) {
            setPastStartAckError(err instanceof Error ? err.message : 'İşlem tamamlanamadı.');
          } finally {
            setPastStartAckPending(false);
          }
        })();
      }}
    />
    <PastMeetingRecordDrawer
      open={pastMeetingDrawerOpen}
      job={detail.job}
      pending={pending && pendingCommand === 'RECORD_PAST_MEETING'}
      unknownOutcome={uncertain && lifecycleAttempt.current?.command === 'RECORD_PAST_MEETING'}
      submitDisabled={!detail.job.pastMeetingRecordAvailable
        && !(uncertain && lifecycleAttempt.current?.command === 'RECORD_PAST_MEETING')}
      error={pastMeetingError}
      fieldError={pastMeetingFieldError}
      retainedMeetingAt={lifecycleAttempt.current?.command === 'RECORD_PAST_MEETING'
        ? (lifecycleAttempt.current.input.meetingAt ?? null)
        : null}
      realtimeDeferredNotice={realtimeStaleReason !== null && !committedStale ? (
        <div
          className="detail-feedback detail-feedback-info"
          role="status"
          data-past-meeting-realtime-stale={realtimeStaleReason}
        >
          <p>
            {realtimeStaleReason === 'failed'
              ? 'Güncel bilgiler yüklenemedi. Açık düzenlemeniz korunuyor.'
              : 'Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.'}
          </p>
          <button
            className="secondary-button"
            type="button"
            disabled={pending || realtimeReloadPending}
            onClick={() => void reloadStaleTruth()}
          >
            {realtimeReloadPending
              ? 'Yükleniyor…'
              : realtimeStaleReason === 'failed' ? 'Tekrar dene' : 'En güncel bilgileri yükle'}
          </button>
        </div>
      ) : undefined}
      onClearErrors={() => {
        setPastMeetingError('');
        setPastMeetingFieldError('');
      }}
      onDismiss={() => {
        if (pending || (uncertain && lifecycleAttempt.current?.command === 'RECORD_PAST_MEETING')) return;
        setPastMeetingDrawerOpen(false);
        setPastMeetingError('');
        setPastMeetingFieldError('');
      }}
      onSubmit={(meetingAtIso) => {
        void execute('RECORD_PAST_MEETING', '', { meetingAt: meetingAtIso });
      }}
      onRetryUnknown={() => {
        retryUncertainAttempt();
      }}
      returnFocusRef={pastMeetingReturnFocusRef}
    />
    <ReassignmentSyncPrompt
      state={reassignmentSync.state}
      onConfirm={() => { void reassignmentSync.confirm(); }}
      onDismiss={reassignmentSync.dismiss}
    />
  </JobDetailPanel>;
}
