import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react';

import { ConfirmationAction } from '../ui/antd/ConfirmationAction';
import { ReasonDialog } from '../ui/antd/ReasonDialog';
import { SignalGlyph } from '../ui/signal-icons';
import {
  saleDeliveryApproveCopy,
  type RecordEditPresentation,
  type TransitionPresentation,
} from './job-workflow-presentation';
import {
  FollowUpCancelContinuitySection,
  type FollowUpCancelContinuitySectionProps,
} from './FollowUpCancelContinuitySection';
import {
  AssignmentReasonSection,
  type AssignmentReasonDraft,
} from './AssignmentOffer';
import {
  FollowUpProposalSection,
  type FollowUpDraft,
  type FollowUpProposalSectionProps,
} from './FollowUpProposalSection';
import {
  SaleApprovalDeliverySection,
  type SaleApprovalDeliverySectionProps,
} from './SaleApprovalDeliverySection';
import {
  RevisionCorrectionDueField,
  type RevisionCorrectionDraft,
} from './RevisionCorrectionDueField';

export type CancelDialogTarget = Readonly<{
  title: string;
  scheduledAt: string | null;
  scheduledEndsAt?: string | null;
}>;

function formatCancelDateTime(date: Date): string {
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatCancelSchedule(scheduledAt: string | null, scheduledEndsAt?: string | null): ReactNode {
  if (!scheduledAt) return null;
  const start = new Date(scheduledAt);
  if (Number.isNaN(start.valueOf())) return null;
  if (!scheduledEndsAt) {
    return <time dateTime={scheduledAt}>{formatCancelDateTime(start)}</time>;
  }
  const end = new Date(scheduledEndsAt);
  if (Number.isNaN(end.valueOf()) || end.valueOf() <= start.valueOf()) {
    return <time dateTime={scheduledAt}>{formatCancelDateTime(start)}</time>;
  }
  const sameLocalDay = start.getFullYear() === end.getFullYear()
    && start.getMonth() === end.getMonth()
    && start.getDate() === end.getDate();
  const endTime = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(end);
  return (
    <>
      <time dateTime={scheduledAt}>{formatCancelDateTime(start)}</time>
      {sameLocalDay ? (
        <>
          {'–'}
          <time dateTime={scheduledEndsAt}>{endTime}</time>
        </>
      ) : (
        <>
          {' – '}
          <time dateTime={scheduledEndsAt}>{formatCancelDateTime(end)}</time>
        </>
      )}
    </>
  );
}

export type JobWorkflowDialogKind =
  | { kind: 'submit'; presentation: TransitionPresentation }
  | { kind: 'approve'; presentation: TransitionPresentation }
  | { kind: 'revision'; presentation: TransitionPresentation }
  | { kind: 'withdraw-edit'; presentation: RecordEditPresentation }
  | { kind: 'cancel'; presentation: TransitionPresentation }
  | { kind: 'decline'; presentation: TransitionPresentation }
  | { kind: 'release'; presentation: TransitionPresentation };

// The open dialog shares the panel's canonical read, including realtime refreshes.
export const DeclineReviewContext = createContext<{
  failed: boolean;
  checking: boolean;
  active: boolean;
  retry: () => void;
} | null>(null);

/**
 * Job workflow overlay router: confirmation vs reason capture.
 * Domain command selection stays in JobDetail; adapters own focus/draft.
 */
export function JobWorkflowDialog(props: {
  dialog: JobWorkflowDialogKind;
  pending: boolean;
  pendingLabel?: string;
  uncertain?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
  followUp?: FollowUpProposalSectionProps;
  loadingFollowUp?: boolean;
  followUpLoadError?: string | null;
  /** Locks a new confirmation while a required read is unresolved. */
  confirmBlocked?: boolean;
  validatePrelude?: () => string | null;
  submitDraftWarning?: string;
  submissionSummary?: string;
  approvalContext?: {
    title: string; customer?: string; assignee: string; saving: boolean; waitingForContact: boolean;
    recap?: ReactNode;
    opensFollowUp: boolean;
    completesSale: boolean;
    saleRead?: 'loading' | 'error';
    next?: { id: string; label: string; onNavigate: () => void };
  };
  fieldVerification?: ReactNode;
  heldSlot?: { release: boolean | null; expired?: boolean; mustExpire?: boolean; needsRefresh?: boolean; change: (value: boolean) => void };
  /**
   * SALE-002 §8.1: pair summary rendered above the preludes for the visit
   * submit / approve / revision dialogs, and appended to the withdraw
   * confirmation details. Presentation only; the server owns coordination.
   */
  meetingReview?: { content: ReactNode; label?: string };
  pairNote?: ReactNode;
  pairDetails?: readonly string[];
  /**
   * SALE-002 §8.2: the "Teslim işi aç" section, offered only on an approve
   * dialog that completes a sale (visit pair or independent sale). It renders
   * after the follow-up proposal prelude.
   */
  saleDelivery?: SaleApprovalDeliverySectionProps;
  /** JOB-009: present only when cancelling a follow-up visit. */
  cancelContinuity?: FollowUpCancelContinuitySectionProps;
  /** P-08.4: verified job identity and schedule shown in the cancel dialog. */
  cancelTarget?: CancelDialogTarget;
  /** JOB-010 release 2b: present only for decline / release of an assignment. */
  assignmentReason?: {
    draft: AssignmentReasonDraft;
    inlineError: string | null;
    /** RESCUE-002: inline error of the mandatory suggested-solution group. */
    suggestionError: string | null;
    /** JOB-012: inline error of the proposed-time field. */
    scheduleError: string | null;
    /** RESCUE-002: server field error of the explanation textarea. */
    reasonTextError: string | null;
    onChange: (patch: Partial<AssignmentReasonDraft>) => void;
  };
  /**
   * OVR-5 §3.9: present only for a revision when the job has an original
   * submission deadline; a job without one never offers or sends the picker.
   */
  revisionCorrection?: {
    draft: RevisionCorrectionDraft;
    onChange: (next: RevisionCorrectionDraft) => void;
  };
  returnFocusRef?: RefObject<HTMLElement | null>;
  restoreFocusEnabledRef?: RefObject<boolean>;
}): ReactNode {
  const {
    dialog, pending, pendingLabel, uncertain = false, onClose, onConfirm, followUp, cancelContinuity, cancelTarget,
    assignmentReason, revisionCorrection, returnFocusRef, restoreFocusEnabledRef,
    pairNote, pairDetails = [], saleDelivery, submitDraftWarning,
    loadingFollowUp: readingFollowUp = false, followUpLoadError = null, confirmBlocked = false, validatePrelude,
  } = props;
  const review = useContext(DeclineReviewContext);
  // An uncertain attempt locks dismissal and only permits replay of the
  // original payload. The review gate applies to new declines.
  const declineReview = dialog.kind === 'decline' && !uncertain ? review : null;
  const declineBlocked = declineReview?.failed || declineReview?.checking || declineReview?.active;
  const continuity = dialog.kind === 'cancel' ? cancelContinuity : undefined;
  const followUpInitialFocusRef = useRef<HTMLElement>(null);

  if (dialog.kind === 'withdraw-edit') {
    const title = dialog.presentation.confirmation?.title ?? dialog.presentation.label;
    const details = [...(dialog.presentation.confirmation?.details ?? []), ...pairDetails];
    const confirmLabel = dialog.presentation.confirmation?.confirmLabel
      ?? 'Kontrolden çıkar ve düzenle';
    return (
      <ConfirmationAction
        open
        title={title}
        description={dialog.presentation.consequence}
        details={details}
        confirmLabel={uncertain ? 'Özgün isteği tekrar dene' : confirmLabel}
        pending={pending}
        returnFocusRef={returnFocusRef}
        onCancel={onClose}
        onConfirm={() => onConfirm('')}
      />
    );
  }

  const title = dialog.kind === 'approve' || dialog.kind === 'submit'
    ? (dialog.presentation.confirmation?.title ?? dialog.presentation.label)
    : dialog.kind === 'cancel'
      ? 'İş iptal edilsin mi?'
      : dialog.presentation.label;
  const deliveryCopy = dialog.kind === 'approve' && saleDelivery?.draft.enabled
    ? saleDeliveryApproveCopy(followUp !== undefined)
    : undefined;
  const dialogDetails = dialog.kind === 'approve' || dialog.kind === 'submit'
    ? [
        ...(dialog.kind === 'submit' && submitDraftWarning ? [submitDraftWarning] : []),
        ...(dialog.presentation.confirmation?.details ?? []),
        ...(deliveryCopy ? [deliveryCopy.detail] : []),
      ]
    : [];
  const cancelSchedule = dialog.kind === 'cancel' && cancelTarget
    ? formatCancelSchedule(cancelTarget.scheduledAt, cancelTarget.scheduledEndsAt)
    : null;
  const approval = dialog.kind === 'approve' ? props.approvalContext : undefined;
  const compact = Boolean(approval && !approval.completesSale && !saleDelivery);
  const dialogContext = compact && approval ? (
    <>
      <strong className="workflow-dialog-subject">{approval.title}</strong>
      {!props.meetingReview && <p className="workflow-dialog-meta">{[approval.customer, approval.assignee].filter(Boolean).join(' · ')}</p>}
    </>
  ) : dialog.kind === 'cancel' && cancelTarget ? (
    <>
      <strong className="workflow-dialog-subject">{cancelTarget.title}</strong>
      {cancelSchedule && <p className="workflow-dialog-meta">{cancelSchedule}</p>}
    </>
  ) : undefined;
  const approvalConsequence = approval?.saleRead === 'error'
    ? 'Bağlı satış bilgisi okunamadı. Onayın hangi kayıtları kapsayacağı henüz belli değil.'
    : approval?.saleRead === 'loading'
      ? 'Onayın hangi kayıtları kapsadığı kontrol ediliyor…'
      : approval?.opensFollowUp ? 'İş kapanacak ve aşağıdaki takip işi açılacak.' : 'İş kapanacak ve aktif listeden kaldırılacak.';
  const description: ReactNode = dialog.kind === 'submit'
    ? props.submissionSummary ? 'Yönetici görüşmeyi incelerken kaydı düzenleyemezsiniz.'
      : dialog.presentation.consequence
    : dialog.kind === 'approve'
      ? props.meetingReview ? 'Görüşmeyi ve kararınızın sonucunu inceleyin.'
        : compact ? approvalConsequence : dialog.presentation.consequence
      : dialog.kind === 'revision'
        ? 'Personelin neyi düzeltmesi gerektiğini açıklayın.'
        : dialog.kind === 'decline' || dialog.kind === 'release'
          ? `${dialog.presentation.consequence}\nSeçtiğiniz neden ve açıklama yöneticiye iletilir.`
          : (
              <p className="workflow-dialog-warning">
                <SignalGlyph name="exclamation" size={16} />
                <span>
                  {continuity?.draft.decision === 'RESCHEDULE'
                    ? 'İptal edilen iş yeniden açılamaz; seçtiğiniz zamana yeni bir takip ziyareti oluşturulur.'
                    : 'İptal edilen iş yeniden açılamaz.'}
                </span>
              </p>
            );
  // A replay sends the retained command. Live pair reads can no longer add requirements.
  const replaySubmit = uncertain && dialog.kind === 'submit';
  const loadingFollowUp = !replaySubmit && readingFollowUp;
  const reasonLabel = dialog.kind === 'submit'
    ? replaySubmit ? 'Gönderilen not' : props.submissionSummary ? 'Yöneticiye not (isteğe bağlı)' : 'Tamamlanma sonucu'
    : dialog.kind === 'approve'
      ? 'Onay notu'
      : dialog.kind === 'revision'
        ? 'Düzeltme nedeni'
        : dialog.kind === 'decline' || dialog.kind === 'release'
          ? 'Açıklama'
          : 'İptal nedeni';
  const confirmLabel = dialog.kind === 'submit'
    ? (dialog.presentation.confirmation?.confirmLabel ?? dialog.presentation.label)
    : dialog.kind === 'approve'
      ? approval?.saleRead ? 'İşi onayla'
        : props.meetingReview?.label ?? (deliveryCopy?.confirmLabel ?? dialog.presentation.confirmation?.confirmLabel ?? 'İşi tamamla')
      : dialog.kind === 'revision'
        ? 'Düzeltme için geri gönder'
        : dialog.kind === 'decline'
          ? 'Görevi reddet'
          : dialog.kind === 'release'
            ? 'Görevi geri bırak'
            : continuity?.draft.decision === 'RESCHEDULE'
              ? 'İptal et ve yeniden planla'
              : continuity?.draft.decision === 'END_CYCLE'
                ? 'İptal et ve döngüyü sonlandır'
                : 'İşi iptal et';

  const preludeContent = (dialog.kind === 'submit' || dialog.kind === 'approve') && followUp
    ? <fieldset disabled={pending || uncertain}><FollowUpProposalSection {...followUp} initialFocusRef={followUpInitialFocusRef} /></fieldset>
    : continuity
      ? <fieldset disabled={pending || uncertain}><FollowUpCancelContinuitySection {...continuity} initialFocusRef={followUpInitialFocusRef} /></fieldset>
      : (dialog.kind === 'decline' || dialog.kind === 'release') && assignmentReason
        ? <>
            {declineBlocked && declineReview && (
              <div role="status">
                {declineReview.failed ? <>
                  İnceleme durumu doğrulanamadı.{' '}
                  <button type="button" className="secondary-button" onClick={declineReview.retry}>Tekrar dene</button>
                </> : declineReview.checking ? 'İnceleme durumu kontrol ediliyor…'
                  : 'Sonuç incelemesi açıkken görevi reddedemezsiniz.'}
              </div>
            )}
            <fieldset disabled={pending || uncertain}>
              <AssignmentReasonSection
                draft={assignmentReason.draft}
                inlineError={assignmentReason.inlineError}
                suggestionError={assignmentReason.suggestionError}
                scheduleError={assignmentReason.scheduleError}
                onChange={assignmentReason.onChange}
                initialFocusRef={followUpInitialFocusRef}
              />
            </fieldset>
          </>
        : dialog.kind === 'revision' && revisionCorrection
          ? <fieldset disabled={pending || uncertain}>
              <RevisionCorrectionDueField
                draft={revisionCorrection.draft}
                onChange={revisionCorrection.onChange}
              />
            </fieldset>
          : undefined;
  const followUpStatusContent = (dialog.kind === 'submit' || dialog.kind === 'approve')
    && (loadingFollowUp || followUpLoadError)
    ? (
        <>
          {loadingFollowUp && (
            <p className="field-status" role="status">Takip önerisi yükleniyor…</p>
          )}
          {followUpLoadError && (
            <p className="form-error" role="alert">{followUpLoadError}</p>
          )}
        </>
      )
    : undefined;
  // The pair summary is informational, so it sits above the (optionally
  // disabled) prelude and never becomes the initial focus target.
  const deliveryContent = dialog.kind === 'approve' && saleDelivery
    ? <SaleApprovalDeliverySection {...saleDelivery} />
    : undefined;
  const hold = dialog.kind==='approve' ? props.heldSlot : undefined;
  const prelude = props.submissionSummary || props.meetingReview || props.fieldVerification || pairNote || followUpStatusContent || preludeContent || deliveryContent || hold
    ? <>{props.submissionSummary && <div className="field-group">
        <strong>Görüşme özeti</strong><p>{props.submissionSummary}</p>
      </div>}
      {props.meetingReview?.content}{approval?.saleRead && pairNote}{props.fieldVerification}{!approval?.saleRead && pairNote}
        {followUpStatusContent}{preludeContent}{deliveryContent}
        {hold?.mustExpire && <p role="status" className="workflow-dialog-warning">
          {hold.needsRefresh
            ? 'Ayrılan saat artık kullanılamıyor. Pencereyi kapatıp güncel rezervasyon bilgisini yükleyin.'
            : 'Onaydan önce bu pencereyi kapatıp “Süresi dolan rezervasyonu kaydet” seçeneğini kullanın.'}
        </p>}
        {hold && !hold.mustExpire && <fieldset className="manager-recovery-fieldset" disabled={pending || uncertain}>
          <legend>Ayrılan takip randevusu</legend>
          <p>{hold.expired
            ? 'Ayrılan takip randevusunun süresi doldu. Saati bırakıp gerekçenizi yazın.'
            : 'Saati korumak için aynı personeli ve zamanı seçin. Saati bırakırsanız onayladığınız yeni plan geçerli olur.'}</p>
          <div className="held-slot-actions">
            {!hold.expired && <button type="button" className="secondary-button" aria-pressed={hold.release === false}
              onClick={() => hold.change(false)}>Ayrılan saati koru</button>}
            <button type="button" data-release-slot className="secondary-button" aria-pressed={hold.release === true}
              onClick={() => hold.change(true)}>{hold.expired ? 'Süresi dolan saati bırak' : 'Ayrılan saati bırak'}</button>
          </div>
          {hold.release !== null && <p role="status">{hold.release
            ? 'Onayladığınızda ayrılan saat bırakılacak.' : !hold.expired && 'Takip aynı personele ve aynı saate planlanırsa ayrılan saat korunur.'}</p>}
        </fieldset>}
      </>
    : undefined;
  const hasPreludeFocus = followUp !== undefined
    || continuity !== undefined
    || assignmentReason !== undefined;

  return (
    <ReasonDialog
      open
      title={compact ? 'İş onayı' : title}
      compactDecision={compact}
      beforeActions={approval?.recap}
      hideConfirm={!uncertain && !pending && approval?.waitingForContact}
      nextAction={!uncertain && !pending && !approval?.saving ? approval?.next : undefined}
      context={dialogContext}
      description={uncertain ? 'İşlemin sonucu henüz doğrulanamadı. Aynı işlemi tekrar deneyin.' : description}
      details={compact || props.submissionSummary ? [] : dialogDetails}
      reasonLabel={hold?.release ? 'Ayrılan saati bırakma gerekçesi' : reasonLabel}
      helperText={dialog.kind === 'submit' && !replaySubmit && !props.submissionSummary
        ? 'Bu açıklama, yönetici kontrolüne gönderilen iş kaydında saklanır.'
        : dialog.kind === 'cancel'
          ? 'Yazdığınız neden iş geçmişine eklenir.'
          : undefined}
      requiredMessage={dialog.kind === 'submit'
        ? 'Tamamlanma sonucu zorunludur.'
        : undefined}
      confirmLabel={uncertain ? (props.submissionSummary || props.meetingReview ? 'Aynı işlemi tekrar dene' : 'Özgün isteği tekrar dene') : confirmLabel}
      maxLength={2000}
      required={(!replaySubmit && dialog.kind !== 'approve' && !props.submissionSummary) || hold?.release === true}
      pending={pending}
      pendingLabel={pendingLabel}
      confirmSuspended={declineBlocked}
      confirmDisabled={loadingFollowUp || confirmBlocked || (!uncertain && !!hold
        && (hold.release === null || (hold.expired === true && !hold.release)))}
      inputsDisabled={uncertain || approval?.saving}
      destructive={dialog.kind === 'cancel' || dialog.kind === 'decline' || dialog.kind === 'release'}
      prelude={prelude}
      validatePrelude={replaySubmit ? undefined : validatePrelude}
      initialFocusRef={hasPreludeFocus ? followUpInitialFocusRef : undefined}
      initialFocusReady={hasPreludeFocus && !approval}
      externalError={assignmentReason?.reasonTextError ?? null}
      returnFocusRef={returnFocusRef}
      restoreFocusEnabledRef={restoreFocusEnabledRef}
      onCancel={onClose}
      onConfirm={onConfirm}
    />
  );
}
