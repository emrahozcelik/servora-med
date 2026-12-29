import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { CurrentUser } from '../services/api';
import type { listStaff } from '../services/people-api';
import { SignalGlyph } from '../ui/signal-icons';
import {
  formatProposedInterval,
  formatRecoveryInstant,
  hasManagementRecoveryOffer,
  recoveryOfferHeadline,
} from './assignment-transfer-helpers';
import {
  assignmentOfferCloseReasonLabel,
  assignmentOfferUrgentReasonLabel,
  assignmentSuggestedSolutionLabel,
  changeRequestReasonLabel,
} from './job-labels';
import type { getRecoveryStaffCandidates, JobCard, MeetingDetails } from './jobs-api';
import {
  describeAppointmentDurationFacts,
  describeAppointmentTimeFact,
  describeOfferDeadlineDurationFact,
  describeProposalTimingFact,
  resolveJobRecoveryTiming,
} from './manager-recovery-policy';
import { RecoveryRiskPanel } from './RecoveryRiskPanel';
import type { RecoveryRiskRefreshView } from './recovery-risk-refresh';
import { resolveRecoveryRiskPresentation } from './recovery-risk-presentation';
import { ManagerRecoveryDrawer, type PendingCancellation } from './ManagerRecoveryDrawer';

function isManagementUser(user: CurrentUser): boolean {
  return user.role === 'MANAGER' || user.role === 'ADMIN';
}

// A new actor or card must never inherit an open dialog or a frozen request.
// Refreshing this same card (including a committed cancellation) keeps both.
export function ManagerRecoverySection(props: Parameters<typeof ScopedManagerRecovery>[0]) {
  const { user, job } = props;
  if (!user.isActive || !isManagementUser(user) || user.organizationId !== job.organizationId) return null;
  return <ScopedManagerRecovery key={JSON.stringify([user.organizationId, user.id, job.id])} {...props} />;
}

export type RecoveryCancellation = {
  attempt: PendingCancellation | null;
  setAttempt: (attempt: PendingCancellation | null) => void;
  begin: (attempt: PendingCancellation) => () => boolean;
  onSessionLost: () => void;
};

function ScopedManagerRecovery({
  cancellation,
  job,
  user,
  disabled = false,
  meetingDetails = null,
  onCommitted,
  onActionStart,
  onRefresh,
  onUnknownOutcome,
  onReassigned,
  onChanged,
  onBusyChange,
  loadStaffFn,
  loadCandidatesFn,
  riskRefresh,
}: {
  cancellation?: RecoveryCancellation;
  job: JobCard;
  user: CurrentUser;
  disabled?: boolean;
  meetingDetails?: MeetingDetails | null;
  onCommitted: (receipt: string, tone?: 'confirmed' | 'info') => Promise<void>;
  onActionStart: () => void;
  onRefresh: () => Promise<boolean>;
  onUnknownOutcome: (message: string) => void;
  onReassigned: (previous: JobCard, patched: JobCard & { assignmentTransitionId: string | null }) => void;
  onChanged: () => void;
  onBusyChange?: (busy: boolean) => void;
  loadStaffFn?: typeof listStaff;
  loadCandidatesFn?: typeof getRecoveryStaffCandidates;
  /** JOB-015: detail-level one-shot boundary refresh shared with the drawer. */
  riskRefresh?: Pick<
    RecoveryRiskRefreshView,
    'stale' | 'refreshing' | 'trusted' | 'nextEvaluationAt' | 'retry'
  >;
}) {
  // The expected version belongs to the original command, even after a newer GET.
  const [localAttempt, setLocalAttempt] = useState<PendingCancellation | null>(null);
  const unconfirmed = cancellation ? cancellation.attempt : localAttempt;
  const retry = unconfirmed?.id === job.id && unconfirmed.actor === user.id
    && unconfirmed.organization === user.organizationId
    ? unconfirmed : null;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [overlayHost, setOverlayHost] = useState<Element | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const hasOffer = hasManagementRecoveryOffer(job);
  const hasChangeRequest =
    job.changeRequest != null
    && job.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST');
  // Risk-only data is a read-only management panel. The existing decision
  // action stays tied to its original offer/request admission condition.
  const hasRecoveryAction = hasOffer || hasChangeRequest;
  const riskPresentation = resolveRecoveryRiskPresentation(job.recoveryRisk);
  const hasRisk = riskPresentation !== null;
  // A risk-only NORMAL snapshot has no intervention to announce, so its
  // information section keeps the neutral surface instead of the amber
  // intervention wash used by an actionable recovery branch.
  const riskOnlyHealthy = !hasRecoveryAction && riskPresentation?.level === 'NORMAL';

  if (!retry && !hasRecoveryAction && !hasRisk && !drawerOpen) {
    return null;
  }
  const heading = retry ? 'İptal sonucu bekleniyor' : hasRecoveryAction ? 'Müdahale gereken durum' : 'Randevu riski';

  const offer = hasOffer ? job.assignmentOffer! : null;
  const request = hasChangeRequest ? job.changeRequest! : null;
  const urgentLabel = assignmentOfferUrgentReasonLabel(offer?.urgentReason);
  const closeReasonLabel = assignmentOfferCloseReasonLabel(offer?.closeReason);
  const timing = resolveJobRecoveryTiming(job);
  const appointmentFact = describeAppointmentTimeFact(
    timing,
    job.type === 'GENERAL_TASK' ? 'planned' : 'appointment',
  );
  const proposalFact = describeProposalTimingFact(timing.proposalStatus, 'section');
  const appointmentDurations = describeAppointmentDurationFacts(timing);
  // RESCUE-004/D2: the recovery section owns the clock only for its own
  // recovery offer. An OPEN/EXPIRED normal offer stays with
  // AssignmentOfferSection so the same response duration is never rendered
  // twice on one JobDetail.
  const offerDeadlineFact = offer !== null ? describeOfferDeadlineDurationFact(timing) : null;
  const hasSharedDurations = appointmentDurations !== null || offerDeadlineFact !== null;
  const proposedAt = offer?.proposedScheduledAt ?? null;
  const pendingProposal = timing.hasPendingProposal && proposedAt !== null && proposalFact !== null;
  const proposalIntervalText =
    pendingProposal && proposedAt !== null
      ? formatProposedInterval(proposedAt, offer!.proposedScheduledEndsAt)
      : null;

  return (
    <section
      className={`detail-summary surface-flat job-recovery${riskOnlyHealthy ? ' job-recovery--risk-only-healthy' : ''}`}
      data-manager-recovery="true"
      aria-labelledby="job-recovery-title"
    >
      <div className="job-recovery-header">
        <h2 id="job-recovery-title" className="job-recovery-heading">
          {heading}
        </h2>
        {!retry && appointmentFact && (
          <span
            className={appointmentFact.toneClass}
            data-recovery-appointment-timing={appointmentFact.status}
          >
            <span className="status-chip-shape" aria-hidden="true">
              <SignalGlyph name={appointmentFact.glyph} className="status-chip-icon" size={14} />
            </span>
            {appointmentFact.label}
          </span>
        )}
      </div>

      {hasRisk && (
        <RecoveryRiskPanel
          risk={job.recoveryRisk}
          stale={riskRefresh?.stale ?? false}
          refreshing={
            riskRefresh?.refreshing === true
            || (riskRefresh !== undefined && riskRefresh.trusted === false && !riskRefresh.stale)
          }
          refreshDisabled={disabled}
          showRefresh={!drawerOpen}
          onRefresh={() => {
            if (riskRefresh !== undefined) riskRefresh.retry();
            else void onRefresh();
          }}
        />
      )}

      <div className="job-recovery-sources">
        {offer && (
          <div
            className="job-recovery-source"
            data-assignment-offer={offer.state}
            data-assignment-offer-recovery={offer.state}
          >
            <h3 className="job-recovery-source-headline">{recoveryOfferHeadline(offer)}</h3>
            {urgentLabel !== null && (
              <p className="assignment-offer-urgent" data-assignment-offer-urgent={offer.urgentReason}>
                <strong>{urgentLabel}</strong>
                {' '}— müşteri zamanı risk altında.
              </p>
            )}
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
              {offer.suggestedSolution != null && (
                <div>
                  <dt>Personelin önerisi</dt>
                  <dd data-assignment-offer-suggested-solution={offer.suggestedSolution}>
                    {assignmentSuggestedSolutionLabel(offer.suggestedSolution)}
                  </dd>
                </div>
              )}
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
                  <dd>
                    <time dateTime={offer.closedAt}>{formatRecoveryInstant(offer.closedAt)}</time>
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

        {request && (
          <div className="job-recovery-source" data-change-request="management">
            <h3 className="job-recovery-source-headline">
              {request.requestedBy.name} bu iş için değişiklik istiyor
            </h3>
            <dl className="job-row-facts">
              <div>
                <dt>Neden</dt>
                <dd>{changeRequestReasonLabel(request.reasonCode)}</dd>
              </div>
              <div>
                <dt>Personelin açıklaması</dt>
                <dd data-change-request-reason-text="true">{request.reasonText}</dd>
              </div>
              <div>
                <dt>Gönderim</dt>
                <dd>
                  <time dateTime={request.requestedAt}>{formatRecoveryInstant(request.requestedAt)}</time>
                </dd>
              </div>
            </dl>
            {request.requestedBy.id !== job.assignedTo && (
              <p className="form-help" data-change-request-reassigned="true">
                Sorumlu personel değişti; öneriyi kapatmayı unutmayın.
              </p>
            )}
          </div>
        )}

        {hasSharedDurations && (
          <dl className="job-row-facts job-recovery-shared-facts">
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
            {timing.evaluatedAt !== null && (
              <div>
                <dt>Son değerlendirme</dt>
                <dd>
                  <time
                    dateTime={timing.evaluatedAt}
                    data-recovery-timing-evaluated-at="true"
                  >
                    {formatRecoveryInstant(timing.evaluatedAt)}
                  </time>
                </dd>
              </div>
            )}
          </dl>
        )}
      </div>

      {(retry || hasRecoveryAction) && (
        <div className="review-buttons">
          <button
            ref={triggerRef}
            type="button"
            className="primary-button compact-button"
            data-manager-recovery-trigger="true"
            disabled={disabled}
            aria-expanded={drawerOpen}
            onClick={(event) => {
              setOverlayHost(
                event.currentTarget.closest('[data-job-detail="true"]')
                  ?? event.currentTarget.closest('section')
                  ?? document.body,
              );
              setDrawerOpen(true);
            }}
          >
            {retry ? 'İptal sonucunu doğrula' : 'Görevi çözüme ulaştır'}
          </button>
        </div>
      )}

      {drawerOpen && overlayHost && createPortal(
        <ManagerRecoveryDrawer
          retry={retry}
          setUnconfirmed={cancellation?.setAttempt ?? setLocalAttempt}
          beginCancellation={cancellation?.begin}
          onSessionLost={cancellation?.onSessionLost}
          open={drawerOpen}
          job={job}
          user={user}
          meetingDetails={meetingDetails}
          disabled={disabled}
          triggerRef={triggerRef}
          onClose={() => setDrawerOpen(false)}
          onCommitted={onCommitted}
          onActionStart={onActionStart}
          onRefresh={onRefresh}
          onUnknownOutcome={onUnknownOutcome}
          onReassigned={onReassigned}
          onChanged={onChanged}
          onBusyChange={onBusyChange}
          loadStaffFn={loadStaffFn}
          loadCandidatesFn={loadCandidatesFn}
          riskRefresh={riskRefresh}
        />,
        overlayHost,
      )}
    </section>
  );
}
