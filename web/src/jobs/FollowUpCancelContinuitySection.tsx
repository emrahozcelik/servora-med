import { type ReactNode, type RefObject } from 'react';

import { FOLLOW_UP_CYCLE_END_REASONS, type FollowUpCancelContinuity, type FollowUpCycleEndReason } from './jobs-api';
import { followUpCycleEndReasonLabels } from './job-workflow-presentation';
import { localDateTimeToIso } from './scheduling';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';

/** JOB-009 cancel draft for a follow-up visit; validated in JobDetail. */
export type FollowUpCancelContinuityDraft = {
  oneOff?: boolean;
  decision: 'RESCHEDULE' | 'CANCEL_ONCE' | 'END_CYCLE' | null;
  /** Device-local `YYYY-MM-DDTHH:mm` from the datetime-local input. */
  scheduledLocal: string;
  endReason: FollowUpCycleEndReason | '';
};

export const EMPTY_FOLLOW_UP_CANCEL_CONTINUITY: FollowUpCancelContinuityDraft = {
  decision: null,
  scheduledLocal: '',
  endReason: '',
};

export type FollowUpCancelContinuitySectionProps = {
  draft: FollowUpCancelContinuityDraft;
  inlineError: string | null;
  onChange: (patch: Partial<FollowUpCancelContinuityDraft>) => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * JOB-009: turn the cancel continuity draft into the request field, or the
 * inline message that keeps the dialog open. The server re-validates.
 */
export function resolveCancelContinuity(
  draft: FollowUpCancelContinuityDraft,
  now: Date = new Date(),
): { continuity: FollowUpCancelContinuity } | { error: string } {
  if (draft.decision === null) {
    if (draft.oneOff) return { error: 'Yeni bir tarih seçin veya yalnızca bu ziyareti iptal edin.' };
    return { error: 'Yeniden planlamayı ya da döngüyü sonlandırmayı seçin.' };
  }
  if (draft.decision === 'CANCEL_ONCE') return { continuity: { decision: 'CANCEL_ONCE' } };
  if (draft.decision === 'END_CYCLE') {
    if (draft.endReason === '') return { error: 'Sonlandırma nedenini seçin.' };
    return { continuity: { decision: 'END_CYCLE', endReason: draft.endReason } };
  }
  if (!draft.scheduledLocal.trim()) return { error: 'Yeni ziyaret tarihi ve saatini seçin.' };
  let scheduledAt: string;
  try {
    scheduledAt = localDateTimeToIso(draft.scheduledLocal);
  } catch {
    return { error: 'Yeni ziyaret tarihi ve saatini seçin.' };
  }
  if (Date.parse(scheduledAt) <= now.valueOf()) {
    return { error: 'Yeni ziyaret zamanı gelecekte olmalıdır.' };
  }
  return { continuity: { decision: 'RESCHEDULE', scheduledAt } };
}

export function FollowUpCancelContinuitySection(props: FollowUpCancelContinuitySectionProps): ReactNode {
  const { draft, inlineError, onChange, initialFocusRef } = props;
  const stop = draft.oneOff ? 'CANCEL_ONCE' : 'END_CYCLE';
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const errorId = inlineError ? 'follow-up-cancel-continuity-error' : undefined;
  return (
    <fieldset className="follow-up-cancel-continuity" aria-describedby={errorId}>
      <legend>{draft.oneOff ? 'Tek seferlik takip' : 'Takip döngüsü'}</legend>
      <p className="form-help">
        {draft.oneOff ? 'Yeni bir tarih seçin veya yalnızca bu ziyareti iptal edin.'
          : 'Bu ziyaret müşterinin takip döngüsünün parçası. Yeni bir ziyaret planlayın ya da döngüyü neden sonlandırdığınızı seçin.'}
      </p>
      <div className="follow-up-cancel-choices">
        <label className="follow-up-cancel-choice">
          <input
            ref={initialFocusRef
              ? (node) => { initialFocusRef.current = node; }
              : undefined}
            type="radio"
            name="follow-up-cancel-decision"
            value="RESCHEDULE"
            checked={draft.decision === 'RESCHEDULE'}
            onChange={() => onChange({ decision: 'RESCHEDULE' })}
          />
          <span>Yeniden planla</span>
        </label>
        <label className="follow-up-cancel-choice">
          <input
            type="radio"
            name="follow-up-cancel-decision"
            value={stop}
            checked={draft.decision === stop}
            onChange={() => onChange({ decision: stop })}
          />
          <span>{draft.oneOff ? 'Yalnızca bu ziyareti iptal et' : 'Döngüyü sonlandır'}</span>
        </label>
      </div>
      {draft.decision === 'RESCHEDULE' && (
        <div className="field-group">
          <WheelDateTimeField
            mode="datetime"
            id="follow-up-cancel-scheduled-at"
            value={draft.scheduledLocal}
            onChange={(value) => onChange({ scheduledLocal: value })}
            required
            label="Yeni ziyaret tarihi ve saati"
          />
          <p className="form-help">
            Aynı müşteri, personel ve talimatla yeni bir takip ziyareti oluşturulur. Saat dilimi: {timeZone}
          </p>
        </div>
      )}
      {draft.decision === 'END_CYCLE' && (
        <div className="field-group">
          <label htmlFor="follow-up-cancel-end-reason">Sonlandırma nedeni</label>
          <select
            id="follow-up-cancel-end-reason"
            required
            value={draft.endReason}
            onChange={(event) => onChange({ endReason: event.target.value as FollowUpCycleEndReason | '' })}
          >
            <option value="">Seçin</option>
            {FOLLOW_UP_CYCLE_END_REASONS.map((reason) => (
              <option key={reason} value={reason}>{followUpCycleEndReasonLabels[reason]}</option>
            ))}
          </select>
          <p className="form-help">Açıklamayı aşağıdaki iptal nedeni alanına yazın.</p>
        </div>
      )}
      {inlineError && <p id={errorId} className="field-error" role="alert">{inlineError}</p>}
    </fieldset>
  );
}
