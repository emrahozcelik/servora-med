import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';

import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { SignalGlyph } from '../ui/signal-icons';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { JobCard } from './jobs-api';
import {
  cardScheduleFact,
  isoInstantToLocalDateTime,
  isoInstantToLocalDateTimeCeilMinute,
  localDateTimeToIso,
} from './scheduling';

function timezoneLabel() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function describedBy(...ids: Array<string | false | undefined>) {
  return ids.filter(Boolean).join(' ') || undefined;
}

export function PastMeetingRecordDrawer({
  open,
  job,
  pending = false,
  unknownOutcome = false,
  submitDisabled = false,
  error = '',
  fieldError = '',
  realtimeDeferredNotice,
  retainedMeetingAt = null,
  onClearErrors,
  onDismiss,
  onSubmit,
  onRetryUnknown,
  returnFocusRef,
}: {
  open: boolean;
  job: JobCard;
  pending?: boolean;
  unknownOutcome?: boolean;
  submitDisabled?: boolean;
  error?: string;
  fieldError?: string;
  realtimeDeferredNotice?: ReactNode;
  retainedMeetingAt?: string | null;
  onClearErrors?: () => void;
  onDismiss: () => void;
  onSubmit: (meetingAtIso: string) => void;
  onRetryUnknown?: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const [meetingAt, setMeetingAt] = useState('');
  const [maxLocal, setMaxLocal] = useState(() => isoInstantToLocalDateTime(new Date().toISOString()));
  const [localError, setLocalError] = useState('');
  const [localFieldError, setLocalFieldError] = useState('');
  const fieldControlRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setMaxLocal(isoInstantToLocalDateTime(new Date().toISOString()));
    if (retainedMeetingAt) {
      try {
        setMeetingAt(isoInstantToLocalDateTime(retainedMeetingAt));
      } catch {
        setMeetingAt('');
      }
    } else {
      setMeetingAt('');
    }
    setLocalError('');
    setLocalFieldError('');
  }, [open]);

  useEffect(() => {
    if (open && fieldError) {
      fieldControlRef.current?.focus();
    }
  }, [open, fieldError]);

  useUnsavedChanges(
    !open ? null : unknownOutcome ? 'unconfirmed' : pending ? 'saving' : meetingAt ? 'dirty' : null,
    'Geçmiş görüşme zamanı',
    { sameRecord: samePathname },
  );

  const acceptedAt = job.workflowContext.lifecycle.acceptedAt;
  let acceptedAtLocal: string | undefined;
  if (acceptedAt) {
    try {
      acceptedAtLocal = isoInstantToLocalDateTimeCeilMinute(acceptedAt);
    } catch {
      acceptedAtLocal = undefined;
    }
  }
  const schedule = cardScheduleFact({
    type: job.type,
    scheduledAt: job.scheduledAt,
    scheduledEndsAt: job.scheduledEndsAt ?? null,
    dueDate: job.dueDate,
  });
  const activeFieldError = localFieldError || fieldError;
  const activeFormError = localError || error;
  const inputsLocked = pending || unknownOutcome || submitDisabled;

  function dismiss() {
    if (pending || unknownOutcome) return;
    onDismiss();
  }

  function handleNow() {
    if (inputsLocked) return;
    const nowLocal = isoInstantToLocalDateTime(new Date().toISOString());
    setMaxLocal(nowLocal);
    setMeetingAt(nowLocal);
    setLocalFieldError('');
    setLocalError('');
    onClearErrors?.();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (unknownOutcome) {
      onRetryUnknown?.();
      return;
    }
    if (submitDisabled) return;

    const trimmed = meetingAt.trim();
    if (!trimmed) {
      setLocalFieldError('Görüşmenin yapıldığı zaman zorunludur.');
      fieldControlRef.current?.focus();
      return;
    }

    let meetingAtIso: string;
    try {
      meetingAtIso = localDateTimeToIso(trimmed);
    } catch {
      setLocalFieldError('Geçerli bir görüşme zamanı seçin.');
      fieldControlRef.current?.focus();
      return;
    }

    setLocalFieldError('');
    setLocalError('');
    onClearErrors?.();
    onSubmit(meetingAtIso);
  }

  return (
    <ResponsiveFormDrawer
      open={open}
      title="Görüşmeyi yaptım"
      onDismiss={dismiss}
      returnFocusRef={returnFocusRef}
      rootClassName="past-meeting-record-drawer"
      dismissDisabled={pending || unknownOutcome}
    >
      <div className="meeting-result-context">
        <strong>{job.title}</strong>
        <span>Müşteri: {job.customer?.name ?? 'Belirtilmedi'}</span>
        <span>
          {schedule.label}:{' '}
          {schedule.dateTime
            ? <time dateTime={schedule.dateTime}>{schedule.text}</time>
            : schedule.text}
        </span>
      </div>
      {realtimeDeferredNotice}
      <form
        className="past-meeting-record-form"
        data-past-meeting-record-form="true"
        onSubmit={submit}
        noValidate
      >
        <div className="field-group">
          <label htmlFor="past-meeting-at">Görüşmenin yapıldığı zaman</label>
          <div className="meeting-actual-at-row">
            <WheelDateTimeField
              mode="datetime"
              id="past-meeting-at"
              value={meetingAt}
              min={acceptedAtLocal}
              max={maxLocal}
              required
              disabled={inputsLocked}
              invalid={Boolean(activeFieldError)}
              aria-describedby={describedBy(
                'past-meeting-timezone-help',
                activeFieldError && 'past-meeting-at-error',
              )}
              ariaLabel="Görüşmenin yapıldığı zaman"
              controlRef={fieldControlRef}
              onChange={(next) => {
                setMeetingAt(next);
                setLocalFieldError('');
                setLocalError('');
                onClearErrors?.();
              }}
            />
            <button
              className="secondary-button compact-button"
              type="button"
              disabled={inputsLocked}
              onClick={handleNow}
            >
              Şimdi
            </button>
          </div>
          <span id="past-meeting-timezone-help" className="field-status">
            Kendi bildiğiniz görüşme saatini girin. Saat dilimi · {timezoneLabel()}
          </span>
          {activeFieldError && (
            <span id="past-meeting-at-error" className="field-error" role="alert">
              {activeFieldError}
            </span>
          )}
        </div>

        <section
          className="manager-recovery-preview manager-recovery-preview--info past-meeting-record-preview"
          aria-label="İşlem sonucu önizlemesi"
        >
          <h3>İşlem sonucu</h3>
          <ul className="manager-recovery-preview-list">
            <li>
              İş <strong>Uygulanıyor</strong> durumuna geçer; seçilen zaman görüşme zamanı
              olarak kaydedilir.
            </li>
            <li>
              Görüşme sonucu ve varsa bağlı satış kaydı bir sonraki adımda kaydedilip yönetici
              kontrolüne gönderilir.
            </li>
            <li>Başlatma kaydı ve konum bilgisi oluşturulmaz.</li>
            <li>Varsa açık tarih değişikliği talebi açık kalır.</li>
          </ul>
        </section>

        {unknownOutcome && (
          <div className="detail-feedback meeting-result-unknown" role="status">
            <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
            Kaydın tamamlanıp tamamlanmadığı doğrulanamadı. Sonucu öğrenmek için özgün isteği
            tekrar deneyin.
          </div>
        )}
        {activeFormError && !unknownOutcome && (
          <p className="field-error" role="alert">
            {activeFormError}
          </p>
        )}
        {submitDisabled && !unknownOutcome && !activeFormError && (
          <p className="field-status" role="status">
            Bu iş için geçmiş görüşme kaydı artık uygun değil.
          </p>
        )}

        <div className="review-buttons review-buttons--dom-order">
          <button
            className="secondary-button"
            type="button"
            disabled={pending || unknownOutcome}
            onClick={dismiss}
          >
            Vazgeç
          </button>
          {unknownOutcome ? (
            <button
              className="primary-button compact-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Kaydediliyor…' : 'Özgün isteği tekrar dene'}
            </button>
          ) : (
            <button
              className="primary-button compact-button"
              type="submit"
              disabled={pending || submitDisabled}
            >
              {pending ? 'Kaydediliyor…' : 'Zamanı kaydet ve sonuca geç'}
            </button>
          )}
        </div>
      </form>
    </ResponsiveFormDrawer>
  );
}
