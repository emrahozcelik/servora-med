import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router-dom';

import { hasWithdrawnDeliveryOffer } from './job-workflow-presentation';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { ApiError, type CurrentUser } from '../services/api';
import { ConfirmationAction } from '../ui/antd/ConfirmationAction';
import { OperationalCard } from '../ui/antd/OperationalCard';
import { ResultState } from '../ui/antd/ResultState';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import { SignalGlyph } from '../ui/signal-icons';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { DEFAULT_LIST_PAGE_SIZE, lastListPageOffset } from '../ui/pagination';
import { assignmentWindowErrorMessage } from './assignment-window-errors';
import {
  formatProposedInterval,
  formatRecoveryInstant,
  hasManagementRecoveryOffer,
  proposalAcceptErrorMessage,
  recoveryOfferHeadline,
} from './assignment-transfer-helpers';
export { hasManagementRecoveryOffer };
import type { RenderAssignmentTransfer } from './AssignmentTransferForm';
import { PastStartAcknowledgementDrawer, isPastStartAcknowledgementRequired } from './PastStartAcknowledgementDrawer';
import { ScheduleQuickControls } from './ScheduleQuickControls';
import {
  assignmentOfferCloseReasonLabel,
  assignmentOfferStateLabel,
  assignmentOfferUrgentReasonLabel,
  assignmentReasonLabels,
  assignmentSuggestedSolutionLabel,
} from './job-labels';
import {
  ASSIGNMENT_SUGGESTED_SOLUTIONS,
  acceptAssignmentProposal,
  listAssignmentOffersNeedingAction,
  pastStartAcknowledgementPayload,
  reofferAssignment,
  type AssignmentOffer,
  type AssignmentOfferCloseReason,
  type AssignmentOfferState,
  type AssignmentOfferNeedingActionItem,
  type AssignmentReasonCode,
  type AssignmentSuggestedSolution,
  type JobCard,
  type PastStartAcknowledgement,
} from './jobs-api';
import {
  describeAppointmentTimeFact,
  describeOfferDeadlineDurationFact,
  describeProposalTimingFact,
  resolveJobRecoveryTiming,
} from './manager-recovery-policy';

/**
 * RESCUE-002 display order for the Staff reason select. The vocabulary order
 * in `jobs-api` stays append-only for the wire contract.
 */
const ASSIGNMENT_REASON_DISPLAY_ORDER: readonly AssignmentReasonCode[] = [
  'SCHEDULE_CONFLICT', 'ON_LEAVE', 'OUT_OF_TOWN', 'TOO_FAR',
  'CUSTOMER_POSTPONED', 'WRONG_PRODUCT', 'MISSING_STOCK_OR_EQUIPMENT', 'OTHER',
];

/** Offer states where management recovery is expected to open a new offer. */
const REOFFERABLE_OFFER_STATES: readonly AssignmentOfferState[] = [
  'DECLINED', 'RELEASED', 'EXPIRED', 'WITHDRAWN',
];

/** Reasons where the recovery starts with a new planned time. */
const NEW_TIME_FIRST_CLOSE_REASONS: readonly AssignmentOfferCloseReason[] = [
  'SCHEDULE_CONFLICT', 'PLANNED_WINDOW_PASSED',
];

/** One recovery control; the first rendered entry is the primary action. */
type RecoveryAction = {
  key: 'new-time' | 'reassign';
  label: string;
  run: (trigger: HTMLButtonElement) => void;
};

function isManagementUser(user: CurrentUser): boolean {
  return user.role === 'MANAGER' || user.role === 'ADMIN';
}

const formatInstant = formatRecoveryInstant;
const recoveryHeadline = recoveryOfferHeadline;

/** Moves the reader to the existing planned-time editor; no new route. */
export const SCHEDULE_EDITOR_OPEN_EVENT = 'servora:schedule-editor-open';

export function focusScheduleEditor(): void {
  const target = document.getElementById('job-scheduled-at');
  if (target !== null) {
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
    return;
  }
  // The schedule editor is collapsed by default; the page opens it and moves
  // focus once the field is rendered.
  document.dispatchEvent(new CustomEvent(SCHEDULE_EDITOR_OPEN_EVENT));
}

/** JOB-010 release 2b decline/release draft; validated in JobDetail. */
export type AssignmentReasonDraft = {
  code: AssignmentReasonCode | '';
  /**
   * RESCUE-002: mandatory typed solution. `RESCHEDULE_SELF` is the only value
   * that carries a proposed time.
   */
  suggestedSolution: AssignmentSuggestedSolution | null;
  /**
   * JOB-012 / RESCUE-002: device-local proposed time, required only for
   * `RESCHEDULE_SELF`. Converted with `localDateTimeToIso` on submit.
   */
  proposedScheduledLocal: string;
};

export const EMPTY_ASSIGNMENT_REASON: AssignmentReasonDraft = {
  code: '',
  suggestedSolution: null,
  proposedScheduledLocal: '',
};

export function AssignmentReasonSection({
  draft,
  inlineError,
  suggestionError,
  scheduleError,
  onChange,
  initialFocusRef,
}: {
  draft: AssignmentReasonDraft;
  inlineError: string | null;
  /** RESCUE-002: inline error of the mandatory suggested-solution group. */
  suggestionError: string | null;
  /** JOB-012: inline error of the proposed-time field, if any. */
  scheduleError: string | null;
  onChange: (patch: Partial<AssignmentReasonDraft>) => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
}) {
  const proposedTimeVisible = draft.suggestedSolution === 'RESCHEDULE_SELF';
  return (
    <fieldset className="assignment-reason-section">
      <legend className="sr-only">Atama yanıt nedeni</legend>
      <div className="field-group">
        <label htmlFor="assignment-reason-code">Neden</label>
        <select
          ref={initialFocusRef
            ? (node) => { initialFocusRef.current = node; }
            : undefined}
          id="assignment-reason-code"
          required
          value={draft.code}
          aria-invalid={inlineError ? true : false}
          aria-describedby={[
            'assignment-reason-help',
            inlineError ? 'assignment-reason-error' : null,
          ].filter(Boolean).join(' ')}
          onChange={(event) => onChange({ code: event.target.value as AssignmentReasonCode | '' })}
        >
          <option value="">Neden seçin</option>
          {ASSIGNMENT_REASON_DISPLAY_ORDER.map((code) => (
            <option key={code} value={code}>{assignmentReasonLabels[code]}</option>
          ))}
        </select>
        <p className="form-help" id="assignment-reason-help">
          Neden, çözüm önerisi ve açıklama yöneticiye iletilir ve iş geçmişinde saklanır.
        </p>
        {inlineError && (
          <p id="assignment-reason-error" className="field-error" role="alert">{inlineError}</p>
        )}
      </div>
      <div
        className="assignment-suggestion-block"
        data-invalid={suggestionError ? 'true' : undefined}
      >
        <fieldset
          className="assignment-suggestion-section"
          aria-describedby={[
            'assignment-suggested-solution-help',
            suggestionError ? 'assignment-suggested-solution-error' : null,
          ].filter(Boolean).join(' ')}
        >
          <legend>Çözüm öneriniz</legend>
          <p className="form-help" id="assignment-suggested-solution-help">
            Yönetici bu öneriyi dikkate alır; iş üzerinde tek başına değişiklik yapmaz.
          </p>
          <div
            className="assignment-suggestion-choices"
            data-invalid={suggestionError ? 'true' : undefined}
          >
            {ASSIGNMENT_SUGGESTED_SOLUTIONS.map((code) => (
              <label className="assignment-suggestion-choice" key={code}>
                <input
                  type="radio"
                  name="assignment-suggested-solution"
                  value={code}
                  checked={draft.suggestedSolution === code}
                  required
                  aria-invalid={suggestionError ? true : false}
                  onChange={() => onChange({ suggestedSolution: code })}
                />
                <span>{assignmentSuggestedSolutionLabel(code)}</span>
              </label>
            ))}
          </div>
          {suggestionError && (
            <p id="assignment-suggested-solution-error" className="field-error" role="alert">
              {suggestionError}
            </p>
          )}
        </fieldset>
      </div>
      {proposedTimeVisible && (
        <div className="field-group" data-assignment-proposal-field="true">
          <WheelDateTimeField
            mode="datetime"
            id="assignment-proposed-at"
            name="proposedScheduledAt"
            value={draft.proposedScheduledLocal}
            onChange={(value) => onChange({ proposedScheduledLocal: value })}
            required
            invalid={Boolean(scheduleError)}
            aria-describedby={[
              'assignment-proposed-at-help',
              scheduleError ? 'assignment-proposed-at-error' : null,
            ].filter(Boolean).join(' ')}
            label="Önerdiğiniz zaman"
          />
          <p className="form-help" id="assignment-proposed-at-help">
            Yönetici onaylarsa iş bu zamana taşınır ve sizin için kabul edilmiş olur.
          </p>
          <ScheduleQuickControls
            value={draft.proposedScheduledLocal}
            onSelect={(next) => onChange({ proposedScheduledLocal: next })}
          />
          {scheduleError && (
            <p id="assignment-proposed-at-error" className="field-error" role="alert">{scheduleError}</p>
          )}
        </div>
      )}
    </fieldset>
  );
}

export function OpenAssignmentDeadline({ job, offer }: { job: JobCard; offer: AssignmentOffer }) {
  const duration = describeOfferDeadlineDurationFact(resolveJobRecoveryTiming(job));
  const urgent = assignmentOfferUrgentReasonLabel(offer.urgentReason);
  return (
    <div className="workflow-responsibility-focus" data-assignment-offer={offer.state}>
      <strong>
        Kabul için son: <time dateTime={offer.acceptanceDueAt}>{formatInstant(offer.acceptanceDueAt)}</time>
      </strong>
      {duration && (
        <span data-assignment-offer-deadline-delta={duration.sign}>
          {duration.sign === 'boundary' ? duration.label : `Yanıt süresi: ${duration.label}`}
        </span>
      )}
      {urgent && (
        <span className="assignment-offer-urgent" data-assignment-offer-urgent={offer.urgentReason}>
          <SignalGlyph name="timeline-warning" size={16} /> <strong>{urgent}</strong> — müşteri zamanı risk altında.
        </span>
      )}
    </div>
  );
}

/**
 * JOB-010 release 2b assignment offer on the job detail: the server deadline,
 * the urgency badge and the management re-offer path. JOB-012 extends the
 * management guidance with the Staff member's time proposal and its
 * confirmation. The offer, its deadline, the proposal interval and its
 * urgency are server facts; this section never derives them from the browser
 * clock except to hide a confirm control for an already-passed proposal.
 */
export function AssignmentOfferSection({
  job, user, disabled = false, onChanged, onCommitted, onActionStart, onRefresh, onReassign, canSetNewTime = true,
  renderTransferAction, retryReview,
}: {
  job: JobCard;
  retryReview?: () => void;
  user: CurrentUser;
  disabled?: boolean;
  onChanged?: () => void;
  /**
   * UI-FEEDBACK/B: the page owns the committed receipt so it survives this
   * section unmounting. When provided, this section never renders its own
   * success status line.
   */
  onCommitted?: (receipt: string) => Promise<void>;
  /** Clears the previous page receipt when a new decision starts. */
  onActionStart?: () => void;
  /** Serialized canonical reload after a failed or conflicting decision. */
  onRefresh?: () => Promise<unknown>;
  /**
   * Opens the existing record-edit reassignment form. Purpose-bound so this
   * guidance never grows a second assignee form of its own.
   */
  onReassign?: (trigger: HTMLButtonElement) => void;
  /** False when this viewer has no planned-time editor on the page. */
  canSetNewTime?: boolean;
  renderTransferAction?: RenderAssignmentTransfer;
}) {
  const offer = job.assignmentOffer ?? null;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [ackOpen, setAckOpen] = useState(false);
  const [ackPending, setAckPending] = useState(false);
  const [ackError, setAckError] = useState('');
  const [proposalConfirmOpen, setProposalConfirmOpen] = useState(false);
  const [proposalPending, setProposalPending] = useState(false);
  const [proposalError, setProposalError] = useState('');
  // JOB-012: the confirmed offer and the offer the confirmation opened. The
  // success note shows only while one of them is the latest offer: it survives
  // the refresh right after confirming and disappears on any later change.
  const [proposalDoneOfferIds, setProposalDoneOfferIds] = useState<readonly string[]>([]);
  const reofferTriggerRef = useRef<HTMLButtonElement>(null);
  const proposalTriggerRef = useRef<HTMLButtonElement>(null);
  // A conflict refresh replaces the job version; the rejection copy is still
  // the answer to the decision the manager just made, so it must survive it.
  const preserveErrorOnVersionChange = useRef(false);
  const lastJobId = useRef(job.id);

  useEffect(() => {
    const sameJob = lastJobId.current === job.id;
    lastJobId.current = job.id;
    if (!sameJob || !preserveErrorOnVersionChange.current) setError('');
    preserveErrorOnVersionChange.current = false;
    setDone(false);
    setAckOpen(false);
    setAckError('');
  }, [job.id, job.version, offer?.id]);

  // JOB-012: a different job clears the proposal outcome entirely.
  useEffect(() => {
    setProposalConfirmOpen(false);
    setProposalError('');
    setProposalDoneOfferIds([]);
  }, [job.id]);

  if (offer === null) return null;
  const management = isManagementUser(user);
  if (!management && user.id !== job.assignedTo) return null;

  const urgentReasonLabel = assignmentOfferUrgentReasonLabel(offer.urgentReason);
  if (hasWithdrawnDeliveryOffer(job) && job.assignmentWindowApplies === false) return null;
  const canReoffer = management
    && (!hasWithdrawnDeliveryOffer(job) || job.assignmentWindowApplies === true)
    && job.status === 'NEW'
    && REOFFERABLE_OFFER_STATES.includes(offer.state);
  // A declined/released/expired offer with a NEW job leaves recovery to
  // management: the bare state row alone never says what to do next.
  const recovery = management && hasManagementRecoveryOffer(job);
  const closeReasonLabel = assignmentOfferCloseReasonLabel(offer.closeReason);
  const newTimeFirst = offer.state === 'EXPIRED'
    || (offer.closeReason !== null && NEW_TIME_FIRST_CLOSE_REASONS.includes(offer.closeReason));
  const newTimeAction: RecoveryAction | null = canSetNewTime
    ? { key: 'new-time', label: 'Yeni zaman belirle', run: () => { focusScheduleEditor(); } }
    : null;
  const reassignAction: RecoveryAction | null = onReassign === undefined
    ? null
    : { key: 'reassign', label: 'Sorumlu personeli değiştir', run: onReassign };
  const recoveryActions = (newTimeFirst
    ? [newTimeAction, reassignAction]
    : [reassignAction, newTimeAction]).filter((action): action is RecoveryAction => action !== null);
  /**
   * JOB-012 / RESCUE-004/D1: the latest closed offer carries a Staff time
   * proposal that management has not answered yet. Proposal validity and
   * appointment boundary facts come from the shared server-timing policy
   * (`resolveJobRecoveryTiming`), never from browser `Date.now()`.
   */
  const timing = resolveJobRecoveryTiming(job);
  const appointmentFact = recovery
    ? describeAppointmentTimeFact(timing, job.type === 'GENERAL_TASK' ? 'planned' : 'appointment')
    : null;
  const proposalFact = recovery ? describeProposalTimingFact(timing.proposalStatus, 'offer') : null;
  const offerDeadlineFact = describeOfferDeadlineDurationFact(timing);
  const proposedAt = offer.proposedScheduledAt;
  const pendingProposal = timing.hasPendingProposal && proposedAt !== null && proposalFact !== null;
  const proposalIntervalText = pendingProposal && proposedAt !== null
    ? formatProposedInterval(proposedAt, offer.proposedScheduledEndsAt)
    : null;
  const proposalPrimary = proposalIntervalText !== null && timing.proposalStatus === 'VALID';
  const reofferButton = canReoffer ? (
    <button
      ref={reofferTriggerRef}
      className="secondary-button compact-button"
      type="button"
      disabled={disabled || pending || done || proposalPending}
      aria-expanded={ackOpen}
      data-assignment-offer-action="reoffer"
      onClick={() => { setError(''); setAckError(''); void sendReoffer(); }}
    >
      {pending && !ackOpen ? 'Kaydediliyor…' : 'Aynı zamanla yeniden teklif et'}
    </button>
  ) : null;
  // RESCUE-002: the recorded suggestion is a fact row next to the proposed
  // time, including a cancelled job where the recovery box does not render.
  const suggestedSolutionRow = management && offer.suggestedSolution != null ? (
    <div>
      <dt>Personelin önerisi</dt>
      <dd data-assignment-offer-suggested-solution={offer.suggestedSolution}>
        {assignmentSuggestedSolutionLabel(offer.suggestedSolution)}
      </dd>
    </div>
  ) : null;

  async function refreshAfterFailure(allowChangedFallback = true) {
    if (onRefresh !== undefined) {
      preserveErrorOnVersionChange.current = true;
      await onRefresh();
      return;
    }
    // Legacy callers keep their pre-receipt behaviour: proposal rejection
    // refreshed through onChanged, a plain re-offer rejection only warned.
    if (allowChangedFallback) onChanged?.();
  }

  async function confirmProposal(target: AssignmentOffer) {
    if (target.proposedScheduledAt === null) return;
    onActionStart?.();
    setProposalPending(true);
    setProposalError('');
    try {
      const receipt = await acceptAssignmentProposal(job.id, {
        clientActionId: crypto.randomUUID(),
        expectedVersion: job.version,
        offerId: target.id,
      });
      setProposalDoneOfferIds([target.id, receipt.offerId]);
      setProposalConfirmOpen(false);
      if (onCommitted !== undefined) {
        await onCommitted(`Önerilen zaman onaylandı; iş ${target.assignee.name} için kabul edildi.`);
      } else {
        onChanged?.();
      }
    } catch (caught) {
      setProposalConfirmOpen(false);
      setProposalError(proposalAcceptErrorMessage(caught));
      // The rejected proposal means the offer or the calendar moved: refresh.
      await refreshAfterFailure();
    } finally {
      setProposalPending(false);
    }
  }

  async function sendReoffer(acknowledgement?: PastStartAcknowledgement): Promise<boolean> {
    if (disabled || pending) return false;
    onActionStart?.();
    setPending(true);
    setError('');
    if (acknowledgement !== undefined) setAckError('');
    try {
      await reofferAssignment(job.id, {
        clientActionId: crypto.randomUUID(),
        expectedVersion: job.version,
        ...pastStartAcknowledgementPayload(acknowledgement),
      });
      setDone(true);
      setAckOpen(false);
      setAckError('');
      if (onCommitted !== undefined) {
        await onCommitted('Yeni atama teklifi açıldı; personelin yanıtı bekleniyor.');
      } else {
        onChanged?.();
      }
      return true;
    } catch (caught) {
      if (acknowledgement === undefined && isPastStartAcknowledgementRequired(caught)) {
        setAckError('');
        setAckOpen(true);
        return false;
      }
      const message = assignmentWindowErrorMessage(caught, 'Yeniden atama teklifi açılamadı.');
      if (acknowledgement !== undefined) {
        setAckError(message);
      } else {
        setError(message);
        // A plain re-offer rejection means the offer/job moved on; reconcile
        // without claiming a success receipt. Only a page-owned refresh is
        // used: legacy `onChanged` callers keep their local-warning behaviour.
        // The acknowledgement retry keeps its drawer and inline error so the
        // manager can correct the input.
        await refreshAfterFailure(false);
      }
      return false;
    } finally {
      setPending(false);
    }
  }

  async function confirmAck(acknowledgement: PastStartAcknowledgement) {
    setAckPending(true);
    setAckError('');
    try {
      await sendReoffer(acknowledgement);
    } finally {
      setAckPending(false);
    }
  }

  return (
    <section
      className={recovery ? 'assignment-offer assignment-offer-recovery' : 'detail-summary surface-flat assignment-offer'}
      aria-labelledby="assignment-offer-title"
      data-assignment-offer={offer.state}
      data-assignment-offer-recovery={recovery ? offer.state : undefined}
    >
      {recovery ? (
        <>
          <h2 id="assignment-offer-title" className="assignment-offer-recovery-headline">{recoveryHeadline(offer)}</h2>
          <dl className="job-row-facts">
            {closeReasonLabel !== null && (
              <div>
                <dt>Neden</dt>
                <dd data-assignment-offer-close-reason={offer.closeReason}>{closeReasonLabel}</dd>
              </div>
            )}
            {offer.closeText !== null && offer.closeText.trim().length > 0 && (
              <div>
                <dt>Personelin açıklaması</dt>
                <dd>“{offer.closeText.trim()}”</dd>
              </div>
            )}
            {suggestedSolutionRow}
            {pendingProposal && proposedAt !== null && proposalIntervalText !== null && proposalFact !== null && (
              <div>
                <dt>Personelin önerdiği zaman</dt>
                <dd data-assignment-offer-proposal={proposalFact.dataStatus}>
                  <time dateTime={proposedAt}>{proposalIntervalText}</time>
                </dd>
              </div>
            )}
            {offer.closedAt !== null && (
              <div>
                <dt>Karar zamanı</dt>
                <dd><time dateTime={offer.closedAt}>{formatInstant(offer.closedAt)}</time></dd>
              </div>
            )}
            {appointmentFact && (
              <div>
                <dt>
                  {job.type === 'GENERAL_TASK' ? 'Planlanan zaman durumu' : 'Randevu zaman durumu'}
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
          </dl>
          <p className="assignment-offer-recovery-actions-label"><strong>Ne yapabilirsiniz</strong></p>
          <div className="review-buttons">
            {proposalPrimary && (
              <button
                ref={proposalTriggerRef}
                className="primary-button compact-button"
                type="button"
                disabled={disabled || pending || proposalPending || done
                  || proposalDoneOfferIds.includes(offer.id)}
                data-assignment-offer-action="accept-proposal"
                onClick={() => {
                  setProposalError('');
                  setProposalDoneOfferIds([]);
                  setProposalConfirmOpen(true);
                }}
              >
                Önerilen zamanı onayla
              </button>
            )}
            {recoveryActions.map((action, index) => (
              <button
                key={action.key}
                className={index === 0 && !proposalPrimary
                  ? 'primary-button compact-button'
                  : 'secondary-button compact-button'}
                type="button"
                disabled={disabled || pending || proposalPending}
                data-assignment-offer-action={action.key}
                onClick={(event) => { action.run(event.currentTarget); }}
              >
                {action.label}
              </button>
            ))}
            {renderTransferAction?.({
              disabled: disabled || pending || proposalPending || done,
              primary: recoveryActions.length === 0 && !proposalPrimary,
            })}
            {reofferButton}
          </div>
          {canReoffer && (
            <p className="form-help">Zamanı değiştirmeden aynı personele yeniden sorar.</p>
          )}
          {canSetNewTime && (
            <p className="form-help" data-assignment-offer-schedule-hint="true">
              Planlanan zamanı kaydettiğinizde {offer.assignee.name} kişisine yeni atama teklifi gider.
            </p>
          )}
        </>
      ) : (
        <>
          <h2 id="assignment-offer-title">Görev kabul durumu</h2>
          <dl className="job-row-facts">
            <div>
              <dt>Durum</dt>
              <dd data-assignment-offer-state={offer.state}>{assignmentOfferStateLabel(offer.state)}</dd>
            </div>
            <div>
              <dt>Kabul için son</dt>
              <dd>
                <time dateTime={offer.acceptanceDueAt}>{formatInstant(offer.acceptanceDueAt)}</time>
              </dd>
            </div>
            <div>
              <dt>Personel</dt>
              <dd>{offer.assignee.name}</dd>
            </div>
            {suggestedSolutionRow}
            {offerDeadlineFact && (
              <div>
                <dt>Yanıt süresi</dt>
                <dd>
                  <span data-assignment-offer-deadline-delta={offerDeadlineFact.sign}>
                    {/* The dt already names the subject; repeating it in the
                        value would read "Yanıt süresi" twice in one row. */}
                    {offerDeadlineFact.sign === 'boundary' ? 'doldu' : offerDeadlineFact.label}
                  </span>
                </dd>
              </div>
            )}
            {offerDeadlineFact && timing.evaluatedAt !== null && (
              <div>
                <dt>Son değerlendirme</dt>
                <dd>
                  <time
                    dateTime={timing.evaluatedAt}
                    data-assignment-offer-evaluated-at="true"
                  >
                    {formatInstant(timing.evaluatedAt)}
                  </time>
                </dd>
              </div>
            )}
          </dl>
        </>
      )}
      {urgentReasonLabel !== null && (
        <p className="assignment-offer-urgent" data-assignment-offer-urgent={offer.urgentReason}>
          <strong>{urgentReasonLabel}</strong>
          {' '}— müşteri zamanı risk altında.
        </p>
      )}
      {done && onCommitted === undefined && (
        <p role="status" data-assignment-offer-reoffered="true">
          Yeni atama teklifi açıldı; personelin yanıtı bekleniyor.
        </p>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      {proposalFact && (proposalFact.status === 'EXPIRED' || proposalFact.status === 'UNKNOWN') && (
        <p
          className={proposalFact.noteClass}
          data-assignment-offer-proposal-expired={proposalFact.status === 'EXPIRED' ? 'true' : undefined}
          data-assignment-offer-proposal-unknown={proposalFact.status === 'UNKNOWN' ? 'true' : undefined}
        >
          <SignalGlyph name={proposalFact.glyph} className="detail-feedback-icon" size={16} />
          <span>
            <strong>{proposalFact.headline}</strong> — {proposalFact.detail}
          </span>
        </p>
      )}
      {proposalDoneOfferIds.includes(offer.id) && onCommitted === undefined && (
        <p role="status" data-assignment-offer-proposal-accepted="true">
          Önerilen zaman onaylandı; iş {offer.assignee.name} için kabul edildi.
        </p>
      )}
      {proposalError && (
        <p className="field-error" role="alert" data-assignment-offer-proposal-error="true">
          {proposalError}
        </p>
      )}
      {canReoffer && !recovery && (
        <div className="review-buttons">{reofferButton}</div>
      )}
      {proposalPrimary && proposalIntervalText !== null && (
        <ConfirmationAction
          open={proposalConfirmOpen}
          title="Önerilen zamanı onayla"
          description={`İş ${proposalIntervalText} zamanına taşınır ve ${offer.assignee.name} için kabul edilmiş olur.`}
          details={[
            `Personel: ${offer.assignee.name}`,
            `Önerilen zaman: ${proposalIntervalText}`,
            'İş, öneri sahibi personel için kabul edilmiş olarak başlar; ayrıca kabul beklenmez.',
          ]}
          confirmLabel="Önerilen zamanı onayla"
          pending={proposalPending}
          pendingLabel="Onaylanıyor…"
          returnFocusRef={proposalTriggerRef}
          onCancel={() => {
            if (!proposalPending) setProposalConfirmOpen(false);
          }}
          onConfirm={() => { void confirmProposal(offer); }}
        />
      )}
      <PastStartAcknowledgementDrawer
        open={ackOpen}
        description={
          <>
            Planlanan başlangıç saati geçti. Yeni teklifi açmadan önce müşterinin güncel durumunu onaylayın.
            {retryReview && (
              <>
                <br />
                <span className="field-error" role="alert">
                  Sonuç bilgisi doğrulanamadı. Taslağınız korunuyor.
                </span>{' '}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={(event) => {
                    // Keep focus inside the drawer when the retry control disappears.
                    event.currentTarget.form?.querySelector('textarea')?.focus();
                    retryReview();
                  }}
                >
                  Tekrar dene
                </button>
              </>
            )}
          </>
        }
        pending={ackPending}
        submitDisabled={disabled}
        error={ackError}
        returnFocusRef={reofferTriggerRef}
        onDismiss={() => {
          if (!ackPending) {
            setAckOpen(false);
            setAckError('');
          }
        }}
        onConfirm={(acknowledgement) => { void confirmAck(acknowledgement); }}
      />
    </section>
  );
}

type AssignmentOfferListState =
  | { kind: 'loading' }
  | { kind: 'ready'; items: AssignmentOfferNeedingActionItem[]; total: number }
  | { kind: 'error'; message: string };

/**
 * JOB-010 release 2b management overview section: jobs whose latest assignment
 * offer needs a management answer, oldest deadline first. Placement and state
 * handling mirror the open Staff request section next to it.
 */
export function OpenAssignmentOffersSection({ load = listAssignmentOffersNeedingAction }: {
  load?: typeof listAssignmentOffersNeedingAction;
}) {
  const [state, setState] = useState<AssignmentOfferListState>({ kind: 'loading' });
  const [offset, setOffset] = useState(0);
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setState((current) => current.kind === 'ready' ? current : { kind: 'loading' });
    try {
      const page = await load({ limit: DEFAULT_LIST_PAGE_SIZE, offset });
      if (id !== requestId.current) return;
      const lastOffset = lastListPageOffset(page.total);
      if (offset > lastOffset) {
        setOffset(lastOffset);
        return;
      }
      setState({ kind: 'ready', items: [...page.items], total: page.total });
    } catch (caught) {
      if (id !== requestId.current) return;
      setState({
        kind: 'error',
        message: caught instanceof Error ? caught.message : 'Atama teklifleri yüklenemedi.',
      });
    }
  }, [load, offset]);

  useEffect(() => {
    void refresh();
    return () => { requestId.current += 1; };
  }, [refresh]);
  useRealtimeInvalidation(['overview', 'job-list'], () => { void refresh(); });

  if (state.kind === 'loading') return null;
  // A failed load must never look like "nothing needs action".
  if (state.kind === 'error') {
    return (
      <section
        className="overview-section"
        aria-label="Müdahale gereken atamalar"
        data-assignment-offers="error"
      >
        <ResultState
          status="error"
          title="Müdahale gereken atamalar yüklenemedi"
          description={state.message}
          headingLevel={2}
          action={(
            <button className="secondary-button" type="button" onClick={() => void refresh()}>
              Tekrar dene
            </button>
          )}
        />
      </section>
    );
  }
  if (state.items.length === 0) return null;

  return (
    <section
      className="overview-section"
      aria-labelledby="assignment-offers-title"
      data-assignment-offers="true"
    >
      <h2 id="assignment-offers-title">Müdahale gereken atamalar</h2>
      <ul className="overview-card-stack">
        {state.items.map((item) => {
          const urgentLabel = assignmentOfferUrgentReasonLabel(item.urgentReason);
          const closeReasonLabel = assignmentOfferCloseReasonLabel(item.closeReason);
          return (
            <li key={item.offerId}>
              <OperationalCard
                title={<Link to={item.jobPath}>{item.jobTitle}</Link>}
                tone="attention"
                statusLabel={assignmentOfferStateLabel(item.state)}
                className="assignment-offer-card"
              >
                <span>
                  {item.assignee.name} · {item.customer?.name ?? 'Müşteri belirtilmedi'} · Kabul için son:{' '}
                  <time dateTime={item.acceptanceDueAt}>{formatInstant(item.acceptanceDueAt)}</time>
                </span>
                {item.scheduledAt !== null && (
                  <p>
                    Planlanan zaman:{' '}
                    <time dateTime={item.scheduledAt}>{formatInstant(item.scheduledAt)}</time>
                  </p>
                )}
                {item.proposedScheduledAt !== null && (
                  <p data-assignment-offer-proposal="PENDING">
                    Personelin önerdiği zaman:{' '}
                    <time dateTime={item.proposedScheduledAt}>{formatInstant(item.proposedScheduledAt)}</time>
                  </p>
                )}
                {urgentLabel !== null && (
                  <p data-assignment-offer-urgent={item.urgentReason}>
                    <strong>{urgentLabel}</strong> — müşteri zamanı risk altında.
                  </p>
                )}
                {closeReasonLabel !== null && <p>{closeReasonLabel}</p>}
                {item.closeText && <p>{item.closeText}</p>}
              </OperationalCard>
            </li>
          );
        })}
      </ul>
      <ServoraListPagination
        total={state.total}
        offset={offset}
        label="Müdahale gereken atamalar sayfaları"
        itemName="atama"
        onOffsetChange={(nextOffset) => {
          // Hide the focused pager in the same event as the offset change so an
          // intermediate render cannot consume its keyboard-focus ticket.
          setState({ kind: 'loading' });
          setOffset(nextOffset);
        }}
      />
    </section>
  );
}
