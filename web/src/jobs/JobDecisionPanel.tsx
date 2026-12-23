import type { ReactNode } from 'react';

import { SignalGlyph, WorkflowCommandIcon } from '../ui/signal-icons';
import type {
  JobWorkflowPresentation,
  RecordEditPresentation,
} from './job-workflow-presentation';
import type { LifecycleCommand } from './jobs-api';

const START_SCHEDULE_REASON_ID = 'start-schedule-reason';
const PAST_MEETING_RECORD_HINT_ID = 'past-meeting-record-hint';
const SUBMIT_GATE_REASON_ID = 'submit-gate-reason';

/**
 * VISIT-SUBMIT-001: why SUBMIT_FOR_APPROVAL is not offered yet and, when the
 * owner surface can help, the next step (an existing editor). Presentation
 * only; the server remains authoritative.
 */
export type SubmitGatePresentation = {
  message: string;
  actionLabel: string | null;
  onAction?: (trigger: HTMLButtonElement) => void;
};

export function JobDecisionPanel({
  primary,
  secondary,
  recordEditAction,
  pastMeetingRecord,
  pending,
  blocked = false,
  rechecking = false,
  pendingLabel,
  pendingCommand,
  startLocationCaptureEnabled,
  submitLocationCaptureEnabled = false,
  startScheduleBlockedReason,
  disabledCommands = [],
  submitGate = null,
  onCommand,
  onRecordEdit,
}: {
  primary: JobWorkflowPresentation['primaryTransition'];
  secondary: JobWorkflowPresentation['secondaryTransitions'];
  recordEditAction: JobWorkflowPresentation['recordEditAction'];
  pastMeetingRecord?: {
    pending?: boolean;
    disabled?: boolean;
    onOpen: (trigger: HTMLButtonElement) => void;
  };
  pending: boolean;
  blocked?: boolean;
  rechecking?: boolean;
  pendingLabel?: string;
  pendingCommand?: LifecycleCommand | null;
  startLocationCaptureEnabled: boolean;
  /**
   * Slice 1: advisory SUBMIT snapshot. Shown only when a SUBMIT_FOR_APPROVAL
   * transition is offered, mirroring the START notice pattern. The capture
   * never blocks submission; there is no continuous tracking.
   */
  submitLocationCaptureEnabled?: boolean;
  /**
   * Advisory SCHED-3 reason shown when the assigned STAFF viewer's START
   * control is locally disabled because the SM/PD planned interval is
   * structurally incomplete. UX guidance only — the backend remains
   * authoritative and may still return SCHEDULED_INTERVAL_REQUIRED / 400.
   */
  startScheduleBlockedReason?: string | null;
  /**
   * Commands the owner surface has declared non-executable right now (for
   * example SUBMIT_FOR_APPROVAL while the draft is dirty, or every lifecycle
   * command while an ambiguous attempt awaits an exact replay). Presentation
   * only: the server stays authoritative.
   */
  disabledCommands?: readonly LifecycleCommand[];
  /**
   * VISIT-SUBMIT-001: when set, SUBMIT_FOR_APPROVAL is shown disabled with
   * this reason. If SUBMIT would be the primary command and an action is
   * given, that action takes the primary slot and SUBMIT becomes secondary.
   */
  submitGate?: SubmitGatePresentation | null;
  onCommand: (command: LifecycleCommand, trigger: HTMLButtonElement) => void;
  onRecordEdit?: (
    action: RecordEditPresentation['action'], trigger: HTMLButtonElement,
  ) => void;
}): ReactNode {
  if (!primary && secondary.length === 0 && !recordEditAction && !pastMeetingRecord) return null;
  const hasStart = primary?.command === 'START'
    || secondary.some((transition) => transition.command === 'START');
  const hasSubmit = primary?.command === 'SUBMIT_FOR_APPROVAL'
    || secondary.some((transition) => transition.command === 'SUBMIT_FOR_APPROVAL');
  const pastMeetingPending = Boolean(pastMeetingRecord?.pending);
  const submitGateActive = Boolean(submitGate) && hasSubmit;
  const commandBlocked = (command: LifecycleCommand) => pending || pastMeetingPending || blocked
    || disabledCommands.includes(command)
    || Boolean(startScheduleBlockedReason && command === 'START')
    || (submitGateActive && command === 'SUBMIT_FOR_APPROVAL');
  const describedBy = (command: LifecycleCommand) => {
    if (startScheduleBlockedReason && command === 'START') return START_SCHEDULE_REASON_ID;
    if (submitGateActive && command === 'SUBMIT_FOR_APPROVAL') return SUBMIT_GATE_REASON_ID;
    return undefined;
  };
  // The guidance action reuses the primary slot (same DOM position), so focus
  // returning from the editor lands on the same control once SUBMIT is ready.
  const guidancePrimary = submitGateActive && primary?.command === 'SUBMIT_FOR_APPROVAL'
    && submitGate?.actionLabel && submitGate.onAction ? submitGate : null;
  const commandPending = (command: LifecycleCommand) => pending
    && !pastMeetingPending
    && (pendingCommand == null || pendingCommand === command);
  const recordEditPending = pending && !pastMeetingPending && pendingCommand == null;

  const destructiveTransitions = secondary.filter((t) => t.command === 'CANCEL');
  const secondaryTransitions = [
    ...(guidancePrimary && primary ? [primary] : []),
    ...secondary.filter((t) => t.command !== 'CANCEL'),
  ];

  return <section
    className="detail-action surface-flat"
    aria-label="İş işlemleri"
    data-job-decision-panel="true"
  >
    {startLocationCaptureEnabled && hasStart && <div className="start-location-notice">
      <p>İşi başlattığınızda cihazınızdan bir kez yaklaşık konum alınmaya çalışılır.</p>
      <details className="location-notice-more">
        <summary>Ayrıntı</summary>
        <span>
          Konum iş geçmişinde saklanır. Konum alınamazsa iş yine başlar ve yönetici
          onayına gönderirken tekrar denenir. Konum servislerinin açık olması önemlidir.
        </span>
      </details>
    </div>}
    {submitLocationCaptureEnabled && hasSubmit && <div className="submit-location-notice">
      <p>Onaya gönderdiğinizde cihazınızdan bir kez yaklaşık konum alınmaya çalışılır.</p>
      <details className="location-notice-more">
        <summary>Ayrıntı</summary>
        <span>
          Konum, yetkili kullanıcıların görebildiği iş geçmişinde saklanır.
          Konum alınamazsa gönderim engellenmez.
        </span>
      </details>
    </div>}
    {hasStart && startScheduleBlockedReason && (
      <p
        className="start-schedule-reason"
        id={START_SCHEDULE_REASON_ID}
        role="status"
        aria-live="polite"
      >
        {startScheduleBlockedReason}
      </p>
    )}
    {submitGateActive && submitGate && (
      <p
        className="field-status submit-gate-reason"
        id={SUBMIT_GATE_REASON_ID}
        role="status"
        aria-live="polite"
      >
        {submitGate.message}
      </p>
    )}
    {pending && pendingLabel === 'Konum alınıyor…' && (
      <p className="field-status location-capture-status" role="status" aria-live="polite">
        Konum alınıyor…
      </p>
    )}
    {pastMeetingRecord && (
      <p className="past-meeting-record-hint" id={PAST_MEETING_RECORD_HINT_ID}>
        Görüşme yapıldıysa gerçek zamanını kaydedin. Şimdi görüşecekseniz işi başlatın.
      </p>
    )}
    <div className="review-buttons">
      {guidancePrimary ? <button
        className="primary-button compact-button"
        type="button"
        data-submit-gate-action="true"
        disabled={pending || pastMeetingPending}
        aria-describedby={SUBMIT_GATE_REASON_ID}
        onClick={(event) => guidancePrimary.onAction?.(event.currentTarget)}
      >
        <SignalGlyph name="edit" className="button-leading-icon" size={15} />
        {guidancePrimary.actionLabel}
      </button> : primary && <button
        className="primary-button compact-button"
        type="button"
        disabled={commandBlocked(primary.command)}
        aria-describedby={describedBy(primary.command)}
        aria-disabled={rechecking || undefined}
        onClick={(event) => { if (!rechecking) onCommand(primary.command, event.currentTarget); }}
      >
        {commandPending(primary.command) ? (pendingLabel ?? 'İşleniyor…') : (
          <>
            <WorkflowCommandIcon command={primary.command} />
            {primary.label}
          </>
        )}
      </button>}
      {pastMeetingRecord && (
        <button
          className="secondary-button compact-button"
          type="button"
          data-past-meeting-record-trigger="true"
          disabled={pending || pastMeetingPending || blocked || Boolean(pastMeetingRecord.disabled)}
          aria-describedby={PAST_MEETING_RECORD_HINT_ID}
          onClick={(event) => pastMeetingRecord.onOpen(event.currentTarget)}
        >
          <SignalGlyph name="clock" className="button-leading-icon" size={15} />
          Görüşmeyi yaptım
        </button>
      )}
      {secondaryTransitions.map((transition) => <button
        key={transition.command}
        className="secondary-button compact-button"
        type="button"
        disabled={commandBlocked(transition.command)}
        aria-describedby={describedBy(transition.command)}
        aria-disabled={rechecking || undefined}
        onClick={(event) => { if (!rechecking) onCommand(transition.command, event.currentTarget); }}
      >
        {commandPending(transition.command) ? (pendingLabel ?? 'İşleniyor…') : (
          <>
            <WorkflowCommandIcon command={transition.command} />
            {transition.label}
          </>
        )}
      </button>)}
      {(primary || secondaryTransitions.length > 0) && destructiveTransitions.length > 0 && (
        <span className="review-buttons-separator" aria-hidden="true" />
      )}
      {destructiveTransitions.map((transition) => <button
        key={transition.command}
        className="destructive-button compact-button"
        type="button"
        disabled={commandBlocked(transition.command)}
        aria-disabled={rechecking || undefined}
        onClick={(event) => { if (!rechecking) onCommand(transition.command, event.currentTarget); }}
      >
        {commandPending(transition.command) ? (pendingLabel ?? 'İşleniyor…') : (
          <>
            <WorkflowCommandIcon command={transition.command} />
            {transition.label}
          </>
        )}
      </button>)}
    </div>
    {recordEditAction && <div className="detail-action-record-edit">
      <hr className="detail-action-lifecycle-end" role="none" />
      <button
        className="secondary-button compact-button"
        type="button"
        disabled={pending || pastMeetingPending || blocked}
        onClick={(event) => onRecordEdit?.(recordEditAction.action, event.currentTarget)}
      >
        {recordEditPending ? (pendingLabel ?? 'İşleniyor…') : (
          <>
            <SignalGlyph name="edit" className="button-leading-icon" size={15} />
            {recordEditAction.label}
          </>
        )}
      </button>
    </div>}
  </section>;
}
