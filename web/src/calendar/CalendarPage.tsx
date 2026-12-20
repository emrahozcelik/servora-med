import { FormEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { buildContextState } from '../shell/context-return';

import {
  patchJobCard,
  pastStartAcknowledgementPayload,
  type AvailableSlot,
  type PastStartAcknowledgement,
} from '../jobs/jobs-api';
import { AvailableSlotsNotice } from '../jobs/AvailableSlotsNotice';
import {
  PastStartAcknowledgementDrawer,
  isPastStartAcknowledgementRequired,
} from '../jobs/PastStartAcknowledgementDrawer';
import { assignmentWindowErrorMessage, versionConflictMessage } from '../jobs/assignment-window-errors';
import { isDefinitiveMutationError } from '../jobs/mutation-attempt-error';
import { defaultScheduledLocalValue, shiftInterval } from '../jobs/scheduling';
import { useAvailableSlotSearch } from '../jobs/useAvailableSlotSearch';
import { useReassignmentConversationSync } from '../jobs/useReassignmentConversationSync';
import { ReassignmentSyncPrompt } from '../jobs/ReassignmentSyncPrompt';
import { paths } from '../paths';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { ApiError, CurrentUser } from '../services/api';
import { markNotificationsReadByEntity } from '../services/notifications-api';
import { intervalIntersectsLocalDay, localDayKey } from './calendar-date';
import {
  cancelManualEvent,
  createManualEvent,
  getCalendarEvent,
  listCalendar,
  listCalendarAssignees,
  patchManualEvent,
  type CalendarAssignee,
  type CalendarEvent,
  type ManualEventInput,
  type ManualEventPatch,
} from '../services/calendar-api';
import { EmptyState } from '../ui/antd/EmptyState';
import { LoadingSkeleton } from '../ui/antd/LoadingSkeleton';
import { PageHeader } from '../ui/PageHeader';
import { OperationalCard } from '../ui/antd/OperationalCard';
import { ReasonDialog } from '../ui/antd/ReasonDialog';
import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { ResultState } from '../ui/antd/ResultState';
import { ServoraCalendar } from '../ui/antd/ServoraCalendar';
import type { ServoraCalendarEventSummary } from '../ui/antd/ServoraCalendar';
import { SignalGlyph } from '../ui/signal-icons';
import { useCompact } from '../ui/useResponsive';
import { useRegisterPageCreateAction } from '../shell/page-create-action';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import { useFormChanges } from '../navigation/form-changes';

// ── helpers ──

const localInput = (instant: string) => {
  const d = new Date(instant);
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.valueOf() - off).toISOString().slice(0, 16);
};
const instant = (value: string) => new Date(value).toISOString();

function formatAgendaDateTime(value: string): string {
  return new Date(value).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Monday of the week containing `d`. */
function mondayOf(d: Date): Date {
  const r = new Date(d);
  const day = (r.getDay() + 6) % 7;
  r.setHours(0, 0, 0, 0);
  r.setDate(r.getDate() - day);
  return r;
}

/**
 * Visible calendar grid range: from Monday of the first visible week
 * to Monday after the last visible week (35–42 days).
 */
function visibleMonthRange(anchor: Date) {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const from = mondayOf(firstDay);
  // 42 local calendar days from Monday, DST-safe
  const to = new Date(from);
  to.setDate(to.getDate() + 42);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
  };
}

/** Convert CalendarEvent to ServoraCalendarEventSummary. */
function toSummary(event: CalendarEvent): ServoraCalendarEventSummary {
  return {
    id: event.id,
    source: event.source,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    ...(event.source === 'JOB' && event.staffReservationReleased === true
      ? { staffReservationReleased: true }
      : {}),
  };
}

// ── EventForm (moved into drawer) ──

type Draft = {
  assignedUserId: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
};

function drawerTitle(event: CalendarEvent | null): string {
  if (!event) return 'Kişisel plan ekle';
  if (event.source === 'JOB') return 'İş zamanını güncelle';
  return 'Planı düzenle';
}

export type PastStartAckRequest = {
  title: string;
  description: string;
  run: (acknowledgement: PastStartAcknowledgement) => Promise<{ ok: true } | { ok: false; error: string }>;
  shiftStartToFuture?: () => void;
};

/**
 * One logical manual mutation owns one id AND its exact request payload.
 * The frozen input is the only request an attempt may ever send; later draft
 * edits cannot leak into a retry of the same attempt.
 */
type ManualMutationAttempt =
  | { kind: 'create'; input: ManualEventInput }
  | { kind: 'patch'; eventId: string; input: ManualEventPatch };

/** Authoritative rejection presentation for manual mutations (definitive path). */
function describeManualMutationError(caught: unknown): {
  message: string;
  conflicts: Array<Record<string, unknown>>;
} {
  const api = caught as ApiError;
  if (api.code === 'NON_WORKING_DAY') {
    // WORKING-DAY V1: organization-local Sunday is a non-working day. The
    // server owns the decision (it alone knows the organization timezone),
    // so the form surfaces its message verbatim and stays usable.
    return { message: api.message, conflicts: [] };
  }
  if (api.code === 'CALENDAR_CONFLICT') {
    const raw = api.details?.conflicts;
    return {
      message: 'Bu zaman aralığı başka bir planla çakışıyor. Taslağınız korundu.',
      conflicts: Array.isArray(raw) ? raw as Array<Record<string, unknown>> : [],
    };
  }
  if (api.code === 'CUSTOMER_VISIT_DUPLICATE') {
    return { message: 'Aynı müşteri, personel ve ziyaret türü için bu saat aralığında zaten bir plan bulunuyor. Taslağınız korundu.', conflicts: [] };
  }
  if (api.code === 'VERSION_CONFLICT') {
    return {
      message: versionConflictMessage(
        api,
        'Bu kayıt başka bir kullanıcı tarafından değiştirildi. Taslağınız korundu; güncel değerleri yükleyin.',
      ),
      conflicts: [],
    };
  }
  return { message: caught instanceof Error ? caught.message : 'Plan kaydedilemedi.', conflicts: [] };
}

export function EventForm({
  user,
  assignees,
  event,
  defaultDate,
  defaultAssigneeId,
  onCommitted,
  onSaved,
  onClose,
  onReassignmentOffer,
  onPastStartRequired,
}: {
  user: CurrentUser;
  assignees: CalendarAssignee[];
  event: CalendarEvent | null;
  defaultDate?: Date;
  defaultAssigneeId: string;
  onCommitted?: () => void;
  onSaved: () => void;
  onClose: () => void;
  onReassignmentOffer?: (params: {
    transitionId: string;
    oldAssignee: { id: string | null; name: string | null };
    newAssignee: { id: string | null; name: string | null };
  }) => void;
  onPastStartRequired?: (request: PastStartAckRequest) => void;
}) {
  const initialAssignee = event?.assignedUser.id ?? defaultAssigneeId;
  const isGeneralTaskJob = event?.source === 'JOB' && event.jobType === 'GENERAL_TASK';
  const intervalJobType = event?.source === 'JOB'
    && (event.jobType === 'SALES_MEETING' || event.jobType === 'PRODUCT_DELIVERY')
    ? event.jobType
    : null;
  const now = new Date();
  now.setMinutes(Math.ceil(now.getMinutes() / 30) * 30, 0, 0);
  const defaultEnd = new Date(now.valueOf() + 60 * 60_000);
  const todayKey = localDayKey(new Date());
  const defaultDateKey = defaultDate ? localDayKey(defaultDate) : todayKey;
  const seedFromSelectedDate = !event && defaultDateKey !== todayKey;

  const [draft, setDraft] = useState<Draft>({
    assignedUserId: initialAssignee,
    title: event?.title ?? '',
    description: event?.source === 'MANUAL' ? event.description ?? '' : '',
    startsAt: event
      ? localInput(event.startsAt)
      : seedFromSelectedDate
        ? `${defaultDateKey}T09:00`
        : localInput(now.toISOString()),
    endsAt: event?.endsAt
      ? localInput(event.endsAt)
      : isGeneralTaskJob
        ? ''
        : seedFromSelectedDate
          ? `${defaultDateKey}T10:00`
          : localInput(defaultEnd.toISOString()),
  });
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<Array<Record<string, unknown>>>([]);
  const [pending, setPending] = useState(false);
  /**
   * Frozen logical attempt (MeetingDetails convention): while an attempt is
   * ambiguous the outcome is unknown, so the exact original request is the
   * only thing that may be retried. The drawer unmounts this form on
   * close/success, so mount lifetime bounds one operation; a fresh open
   * mounts a new form and therefore a new attempt.
   */
  const attemptRef = useRef<ManualMutationAttempt | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // UI-GUARD-001 phase 5: the plan exists only in this drawer until it is
  // saved; an ambiguous attempt keeps the exact retry here. The record is the
  // calendar page (pathname), whose query parameters hold the view.
  const formChanges = useFormChanges();
  const trackForm = formChanges.ref;
  const attachForm = useCallback((form: HTMLFormElement | null) => {
    formRef.current = form;
    trackForm(form);
  }, [trackForm]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending ? 'saving' : formChanges.dirty ? 'dirty' : null,
    'Takvim planı',
    { sameRecord: samePathname },
  );
  const writing = useRef(false);
  // EventForm updates independently of the drawer. Repair focus in the same
  // commit that disables/removes the active submit, before the next Tab.
  useLayoutEffect(() => {
    const form = formRef.current;
    const active = document.activeElement;
    if (!form || (active !== document.body && active && !active.matches(':disabled'))) return;
    const target = pending ? '[data-saving-plan]' : ambiguous ? '[data-original-retry]' : '[role="alert"]';
    form.querySelector<HTMLElement>(target)?.focus({ focusVisible: true } as FocusOptions);
  }, [pending, ambiguous, error]);
  const availableSlotSearch = useAvailableSlotSearch({
    type: intervalJobType ?? 'SALES_MEETING',
    customerId: event?.source === 'JOB' ? event.customer?.id ?? null : null,
    assignedTo: intervalJobType ? draft.assignedUserId : null,
    scheduledStartLocal: draft.startsAt,
    jobCardId: event?.source === 'JOB' ? event.jobCardId : null,
    enabled: user.capabilities?.calendar === true && intervalJobType !== null,
  });

  function useAvailableSlot(slot: AvailableSlot) {
    setDraft((current) => ({
      ...current,
      startsAt: localInput(slot.startsAt),
      endsAt: localInput(slot.endsAt),
    }));
  }

  /**
   * User-planned interval semantics: moving the start preserves the current
   * interval duration (elapsed time) instead of leaving a stale absolute end.
   * Editing the end directly is a plain value set — the resulting duration
   * then owns later start moves. Invalid current pairs only move the start;
   * submit-time validation rejects end <= start without inventing a duration.
   */
  function handleStartChange(value: string) {
    setDraft((current) => {
      const parts = [current.startsAt, current.endsAt, value];
      if (parts.some((part) => !part || Number.isNaN(Date.parse(part)))) {
        return { ...current, startsAt: value };
      }
      try {
        const [, shiftedEnd] = shiftInterval(current.startsAt, current.endsAt, value);
        return { ...current, startsAt: value, endsAt: shiftedEnd };
      } catch {
        return { ...current, startsAt: value };
      }
    });
  }

  /**
   * Sends exactly the frozen attempt input. Returns true when the mutation
   * was saved. A definitive rejection resolves the attempt (the next submit
   * is a new logical operation); an ambiguous outcome keeps the attempt
   * frozen so only the exact original request may be retried.
   */
  async function sendAttempt(attempt: ManualMutationAttempt): Promise<boolean> {
    setPending(true);
    setError(null);
    setConflicts([]);
    try {
      if (attempt.kind === 'create') {
        await createManualEvent(attempt.input);
      } else {
        await patchManualEvent(attempt.eventId, attempt.input);
      }
      attemptRef.current = null;
      setAmbiguous(false);
      return true;
    } catch (caught) {
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved (status-0, retryable, ACTION_IN_PROGRESS and
      // unknown errors are ambiguous — see isAmbiguousMutationError).
      if (isDefinitiveMutationError(caught)) {
        attemptRef.current = null;
        setAmbiguous(false);
        const failure = describeManualMutationError(caught);
        setError(failure.message);
        setConflicts(failure.conflicts);
      } else {
        setAmbiguous(true);
        setError('Sonuç belirsiz: plan sunucuya kaydedilmiş olabilir. Lütfen özgün isteği tekrar deneyin; form, sonuç netleşene kadar kilitli.');
        setConflicts([]);
      }
      return false;
    } finally {
      setPending(false);
    }
  }

  function finishSave() {
    // Calendar data belongs to the page. Only this form may dismiss its drawer.
    onCommitted?.();
    leaveGuard.saved();
    if (formRef.current) onSaved();
  }

  async function retryAttempt() {
    const attempt = attemptRef.current;
    if (!attempt || pending || writing.current) return;
    writing.current = true;
    try {
      if (await sendAttempt(attempt)) finishSave();
    } finally {
      writing.current = false;
    }
  }

  const submit = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    if (pending || ambiguous || writing.current) return;
    writing.current = true;
    setPending(true);
    setError(null);
    setConflicts([]);
    try {
      if (!event || event.source === 'MANUAL') {
        const startMs = Date.parse(draft.startsAt);
        const endMs = Date.parse(draft.endsAt);
        if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
          setError('Bitiş zamanı başlangıç zamanından sonra olmalıdır.');
          return;
        }
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const attempt: ManualMutationAttempt = !event
          ? {
            kind: 'create',
            input: {
              clientActionId: crypto.randomUUID(),
              assignedUserId: draft.assignedUserId,
              title: draft.title,
              description: draft.description.trim() || null,
              startsAt: instant(draft.startsAt),
              endsAt: instant(draft.endsAt),
              timezone,
            },
          }
          : {
            kind: 'patch',
            eventId: event.id,
            input: {
              clientActionId: crypto.randomUUID(),
              expectedVersion: event.version,
              assignedUserId: draft.assignedUserId,
              title: draft.title,
              description: draft.description.trim() || null,
              startsAt: instant(draft.startsAt),
              endsAt: instant(draft.endsAt),
              timezone,
            },
          };
        attemptRef.current = attempt;
        if (await sendAttempt(attempt)) finishSave();
      } else {
        const jobCardId = event.jobCardId;
        const payload = {
          expectedVersion: event.version,
          assignedTo: draft.assignedUserId,
          scheduledAt: instant(draft.startsAt),
        };
        const oldAssigneeName = event.assignedUser.name;
        const runJobPatch = async (acknowledgement?: PastStartAcknowledgement) => {
          const patched = await patchJobCard(jobCardId, {
            ...payload,
            ...pastStartAcknowledgementPayload(acknowledgement),
          });
          if (
            formRef.current && patched.assignmentTransitionId
            && payload.assignedTo !== initialAssignee
          ) {
            onReassignmentOffer?.({
              transitionId: patched.assignmentTransitionId,
              oldAssignee: { id: initialAssignee, name: oldAssigneeName },
              newAssignee: { id: payload.assignedTo, name: patched.assignee.name },
            });
          }
          finishSave();
        };
        try {
          await runJobPatch();
        } catch (caught) {
          if (formRef.current && isPastStartAcknowledgementRequired(caught) && onPastStartRequired) {
            onPastStartRequired({
              title: 'Geçmiş başlangıç onayı',
              description: 'Planlanan başlangıç saati geçti. Değişikliği kaydetmek için müşterinin güncel durumunu onaylayın.',
              run: async (acknowledgement) => {
                try {
                  await runJobPatch(acknowledgement);
                  return { ok: true };
                } catch (retryCaught) {
                  return {
                    ok: false,
                    error: assignmentWindowErrorMessage(
                      retryCaught,
                      describeManualMutationError(retryCaught).message,
                    ),
                  };
                }
              },
              shiftStartToFuture: () => {
                handleStartChange(defaultScheduledLocalValue(new Date()));
                setError(null);
                setConflicts([]);
              },
            });
            return;
          }
          throw caught;
        }
      }
    } catch (caught) {
      // Only the JOB path (which owns no frozen attempt) reaches this catch;
      // manual attempts map their errors inside sendAttempt.
      const failure = describeManualMutationError(caught);
      setError(failure.message);
      setConflicts(failure.conflicts);
    } finally {
      writing.current = false;
      setPending(false);
    }
  };

  return (
    <form ref={attachForm} className="calendar-form" onSubmit={submit}>
      {event?.source === 'JOB' && event.staffReservationReleased === true && (
        <p className="calendar-form-released-notice" data-reservation-released="true">
          <SignalGlyph name="exclamation" className="calendar-released-badge-icon" size={15} />
          <span>
            Bu iş için personel ataması reddedildi veya geri bırakıldı; personel kapasitesi serbesttir, plan müdahale bekliyor.
          </span>
        </p>
      )}
      <fieldset disabled={pending || ambiguous}>
      {user.role !== 'STAFF' && (
        <label className="field-group"><span className="field-label">Personel</span>
          <select value={draft.assignedUserId} onChange={(e) => setDraft({ ...draft, assignedUserId: e.target.value })}>
            {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
      {event?.source !== 'JOB' && (
        <>
          <label className="field-group"><span className="field-label">Başlık</span>
            <input required maxLength={200} value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className="field-group"><span className="field-label">Açıklama (isteğe bağlı)</span>
            <textarea maxLength={4000} value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </label>
        </>
      )}
      <div className="calendar-form-times">
        <div className="field-group">
          <WheelDateTimeField
            mode="datetime"
            id="calendar-event-starts-at"
            value={draft.startsAt}
            required
            label="Başlangıç"
            onChange={(value) => handleStartChange(value)}
          />
        </div>
        {event?.source !== 'JOB' && (
          <div className="field-group">
            <WheelDateTimeField
              mode="datetime"
              id="calendar-event-ends-at"
              value={draft.endsAt}
              required
              label="Bitiş"
              onChange={(value) => setDraft({ ...draft, endsAt: value })}
            />
          </div>
        )}
      </div>
      <AvailableSlotsNotice
        {...availableSlotSearch}
        selectedStartLocal={draft.startsAt}
        onSelect={useAvailableSlot}
      />
      </fieldset>
      {error && <div className="form-error" tabIndex={-1} role="alert"><p>{error}</p>
        {conflicts.map((c) => (
          <p key={String(c.id)}>
            {String(c.title)} · {formatAgendaDateTime(String(c.startsAt))}
          </p>
        ))}
      </div>}
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={onClose}>Vazgeç</button>
        {ambiguous && (
          <button data-original-retry className="secondary-button" type="button" disabled={pending}
            onClick={() => { void retryAttempt(); }}>
            Özgün isteği tekrar dene
          </button>
        )}
        {pending ? (
          <div className="calendar-saving" data-saving-plan role="status" tabIndex={0}>
            <SignalGlyph name="clock" size={18} />Plan kaydediliyor…
          </div>
        ) : <button type="submit" className="primary-button" disabled={ambiguous}>Kaydet</button>}
      </div>
    </form>
  );
}

// ── EventItem (agenda card) ──

export function EventItem({
  event,
  onEdit,
  onCancelled,
  selected,
  cancelTriggerRef,
}: {
  event: CalendarEvent;
  onEdit: () => void;
  onCancelled: () => void;
  selected: boolean;
  cancelTriggerRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);
  /**
   * Frozen cancel attempt (MeetingDetails convention): the first confirm
   * captures eventId, clientActionId, expectedVersion and cancelReason as one
   * immutable unit. While the outcome is ambiguous no new normal CANCEL may
   * start; only the exact original body may be retried. Success or a
   * definitive rejection resolves the attempt.
   */
  const cancelAttemptRef = useRef<{
    eventId: string;
    input: { clientActionId: string; expectedVersion: number; cancelReason: string };
  } | null>(null);
  const [cancelAmbiguous, setCancelAmbiguous] = useState(false);
  const localCancelRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = cancelTriggerRef ?? localCancelRef;
  const location = useLocation();
  const calendarReturnState = buildContextState({
    pathname: location.pathname,
    search: location.search,
    hash: '',
  });

  async function runCancelAttempt(attempt: {
    eventId: string;
    input: { clientActionId: string; expectedVersion: number; cancelReason: string };
  }) {
    setCancelPending(true);
    setError(null);
    try {
      await cancelManualEvent(attempt.eventId, attempt.input);
      cancelAttemptRef.current = null;
      setCancelAmbiguous(false);
      setCancelOpen(false);
      onCancelled();
    } catch (caught) {
      setCancelOpen(false);
      if (isDefinitiveMutationError(caught)) {
        cancelAttemptRef.current = null;
        setCancelAmbiguous(false);
        setError(caught instanceof Error ? caught.message : 'Plan iptal edilemedi.');
      } else {
        setCancelAmbiguous(true);
        setError('İptal sonucu belirsiz: plan sunucuda iptal edilmiş olabilir. Lütfen özgün isteği tekrar deneyin.');
      }
    } finally {
      setCancelPending(false);
    }
  }

  const handleCancelConfirm = async (reason: string) => {
    if (cancelPending || cancelAmbiguous) return;
    const attempt = {
      eventId: event.id,
      input: {
        clientActionId: crypto.randomUUID(),
        expectedVersion: event.version,
        cancelReason: reason,
      },
    };
    cancelAttemptRef.current = attempt;
    await runCancelAttempt(attempt);
  };

  async function retryCancel() {
    const attempt = cancelAttemptRef.current;
    if (!attempt || cancelPending) return;
    await runCancelAttempt(attempt);
  }

  const sourceLabel = event.source === 'JOB' ? 'İŞ' : 'Kişisel plan';
  const isReleased = event.source === 'JOB' && event.staffReservationReleased === true;
  const followUpContext = event.source === 'JOB' ? event.followUpContext : null;
  const timeText = formatAgendaDateTime(event.startsAt)
    + (event.endsAt
      ? ` – ${new Date(event.endsAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`
      : '');

  const actionBar = (
    <div className="calendar-event-actions">
      {event.source === 'JOB' && (
        <Link to={event.relatedJobPath} state={calendarReturnState ?? undefined}>İşi aç</Link>
      )}
      {followUpContext?.sourceJobPath && (
        <Link to={followUpContext.sourceJobPath} state={calendarReturnState ?? undefined}>Önceki işi aç</Link>
      )}
      {event.canEdit && <button type="button" className="secondary-button" onClick={onEdit}>Düzenle</button>}
      {event.canCancel && (
        <button
          ref={cancelBtnRef}
          type="button"
          className="destructive-button"
          disabled={cancelAmbiguous}
          onClick={() => setCancelOpen(true)}
        >
          İptal et
        </button>
      )}
      {cancelAmbiguous && (
        <button
          data-original-retry
          type="button"
          className="secondary-button"
          disabled={cancelPending}
          onClick={() => { void retryCancel(); }}
        >
          Özgün isteği tekrar dene
        </button>
      )}
    </div>
  );

  return (
    <>
      <article aria-current={selected ? 'true' : undefined}>
        <OperationalCard
          tone={selected ? 'selected' : 'default'}
          actions={actionBar}
          className={`calendar-event-card${isReleased ? ' calendar-event-card--released' : ''}`}
        >
          <div className="calendar-event-badges">
            <span className={`calendar-source calendar-source--${event.source.toLowerCase()}`}>
              {sourceLabel}
            </span>
            {followUpContext && <span className="calendar-follow-up-badge">Takip</span>}
            {isReleased && (
              <span className="calendar-released-badge" data-reservation-released="true">
                <SignalGlyph name="exclamation" className="calendar-released-badge-icon" size={14} />
                <span>Müdahale gerekiyor</span>
              </span>
            )}
          </div>
          <h3>{event.title}</h3>
          <p className="calendar-event-time">{timeText}</p>
          <p>{event.assignedUser.name}</p>
          {isReleased && (
            <p className="calendar-event-released-note">
              Atanan personel görevi reddetti veya geri bıraktı; personel kapasitesi serbesttir, randevu planı müdahale bekliyor.
            </p>
          )}
          {followUpContext && (
            <dl className="calendar-follow-up-context">
              {followUpContext.sourcePlannedAt && <div><dt>Planlanan tarih</dt><dd>{formatAgendaDateTime(followUpContext.sourcePlannedAt)}</dd></div>}
              {followUpContext.sourceOccurredAt && <div><dt>Gerçekleşme tarihi</dt><dd>{formatAgendaDateTime(followUpContext.sourceOccurredAt)}</dd></div>}
              <div><dt>Tamamlanma tarihi</dt><dd>{formatAgendaDateTime(followUpContext.sourceCompletedAt)}</dd></div>
            </dl>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </OperationalCard>
      </article>

      <ReasonDialog
        open={cancelOpen}
        title="Plan iptali"
        description={
          <>
            <strong>{event.title}</strong> planını iptal etmek istediğinize emin misiniz?
          </>
        }
        reasonLabel="İptal nedeni"
        confirmLabel="İptal et"
        cancelLabel="Vazgeç"
        maxLength={500}
        required
        pending={cancelPending}
        pendingLabel="İptal ediliyor…"
        destructive
        onConfirm={(reason) => { void handleCancelConfirm(reason); }}
        onCancel={() => setCancelOpen(false)}
        returnFocusRef={cancelBtnRef}
      />
    </>
  );
}

// ── CalendarPage ──

const MAX_VISIBLE_PER_DAY = 3;

export function CalendarPage({ user }: { user: CurrentUser }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedEventId = searchParams.get('event');
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const assignedTo = user.role === 'STAFF' ? user.id : searchParams.get('assignedTo') ?? '';
  function setAssignedTo(id: string) {
    const next = new URLSearchParams(searchParams);
    if (id) next.set('assignedTo', id);
    else next.delete('assignedTo');
    setSearchParams(next, { replace: true });
  }
  const [assignees, setAssignees] = useState<CalendarAssignee[]>([]);
  const missingAssignee = Boolean(assignedTo && user.role !== 'STAFF' && !assignees.some(a => a.id === assignedTo));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<CalendarEvent | null | 'new'>(null);
  const [pastStartAck, setPastStartAck] = useState<PastStartAckRequest | null>(null);
  const [pastStartAckPending, setPastStartAckPending] = useState(false);
  const [pastStartAckError, setPastStartAckError] = useState('');
  const pastStartAckOpenerRef = useRef<HTMLElement | null>(null);
  const reassignmentSync = useReassignmentConversationSync(
    editing !== null && editing !== 'new' && editing.source === 'JOB'
      ? editing.jobCardId
      : '',
  );
  // Whichever control opened the new-plan drawer (page button or desktop
  // topbar) receives focus back when it closes.
  const newPlanOpenerRef = useRef<HTMLElement | null>(null);

  const range = useMemo(() => visibleMonthRange(month), [month]);
  const compact = useCompact();

  // Event summaries for calendar cells
  const summaries = useMemo(() => events.map(toSummary), [events]);

  // Events intersecting selected day for agenda
  const selectedDayEvents = useMemo(() => {
    const dayStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
    return events.filter((e) => intervalIntersectsLocalDay(e.startsAt, e.endsAt, dayStart));
  }, [events, selectedDate]);

  // A save belongs to the page even after its drawer is gone. Refresh the
  // current filter and month, never the ones captured by the old form.
  const [saveRevision, setSaveRevision] = useState(0);
  const readGeneration = useRef(0);
  const refresh = useCallback(async () => {
    const generation = ++readGeneration.current;
    setState('loading');
    try {
      const [calendar, users] = await Promise.all([
        listCalendar({
          from: range.from,
          to: range.to,
          assignedTo: user.role === 'STAFF' ? undefined : assignedTo,
        }),
        listCalendarAssignees(),
      ]);
      if (generation !== readGeneration.current) return;
      setEvents(calendar);
      setAssignees(users);
      setState('ready');
    } catch (caught) {
      if (generation !== readGeneration.current) return;
      setError(caught instanceof Error ? caught.message : 'Takvim yüklenemedi.');
      setState('error');
    }
  }, [assignedTo, range, user.role]);

  useEffect(() => { void refresh(); }, [refresh, saveRevision]);

  // Deep-link: navigate to event's month and select its date
  useEffect(() => {
    if (!selectedEventId) return;
    let active = true;
    const eventId = selectedEventId;
    void getCalendarEvent(eventId).then((selected) => {
      if (!active) return;
      const d = new Date(selected.startsAt);
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
      setSelectedDate(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
      // Entity-view notification reconciliation: the event resolved for the viewer
      // and owns the selection. Never fails the calendar; never fires for failed
      // or superseded resolutions.
      markNotificationsReadByEntity('calendar-event', eventId).catch(() => {});
    }).catch(() => {
      // Event unavailable — calendar remains usable.
    });
    return () => { active = false; };
  }, [selectedEventId]);

  useRealtimeInvalidation(['calendar', `calendar:${assignedTo}`], () => { void refresh(); });

  const onMonthChange = useCallback((m: Date) => setMonth(m), []);
  const onDateSelect = useCallback((d: Date) => setSelectedDate(d), []);
  const onEventSelect = useCallback((eventId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('event', eventId);
    setSearchParams(next);
  }, [searchParams, setSearchParams]);
  const openNewPlan = useCallback((opener: HTMLElement | null) => {
    newPlanOpenerRef.current = opener;
    setEditing('new');
  }, []);
  const createDisabled = missingAssignee || (user.role !== 'STAFF' && assignees.length === 0);
  useRegisterPageCreateAction({
    label: 'Yeni plan',
    disabled: createDisabled,
    run: openNewPlan,
  });

  return (
    <main className="workspace calendar-workspace">
      <PageHeader
        fallbackTitle="Takvim"
        description="İşlerinizi ve operasyonel planlarınızı aylık zaman çizelgesinde görün."
        actions={(
          <button
            type="button"
            className="primary-button page-create-action"
            disabled={createDisabled}
            onClick={(event) => openNewPlan(event.currentTarget)}
          >
            Kişisel plan ekle
          </button>
        )}
      />

      {/* Loading state */}
      {state === 'loading' && (
        <LoadingSkeleton title="Takvim yükleniyor…" headingLevel={2} rows={4} />
      )}

      {/* Error state with retry */}
      {state === 'error' && (
        <ResultState
          status="error"
          title="Takvim yüklenemedi"
          description={error}
          action={
            <button type="button" className="secondary-button" onClick={() => { void refresh(); }}>
              Tekrar dene
            </button>
          }
        />
      )}

      {/* Monthly calendar + agenda */}
      {state === 'ready' && (
        <>
          {/* Toolbar with Staff filter for Manager/Admin */}
          {user.role !== 'STAFF' && (
            <div className="calendar-toolbar surface-flat">
              <label htmlFor="calendar-personnel-filter"><span>Personel</span>
                <select id="calendar-personnel-filter" name="personnel" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
                  <option value="">Tüm yetkili personel</option>
                  {missingAssignee &&
                    <option value={assignedTo} disabled>Seçili personel listede yok</option>}
                  {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </label>
            </div>
          )}

          <div className="calendar-layout">
            <section className="calendar-grid-section" aria-label="Aylık takvim">
              <ServoraCalendar
                month={month}
                selectedDate={selectedDate}
                events={summaries}
                compact={compact}
                maxVisibleEventsPerDay={MAX_VISIBLE_PER_DAY}
                onMonthChange={onMonthChange}
                onDateSelect={onDateSelect}
                onEventSelect={onEventSelect}
              />
            </section>
            <section className="calendar-agenda-section" aria-label="Seçili gün planları">
              <h2 className="calendar-agenda-heading">
                {selectedDate.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}
              </h2>
              {selectedDayEvents.length === 0 ? (
                <EmptyState
                  title="Bu gün için plan bulunmuyor"
                  description="Seçili tarihte herhangi bir plan kaydı yok."
                />
              ) : (
                <div className="calendar-list">
                  {selectedDayEvents.map((e) => (
                    <EventItem
                      key={`${e.source}:${e.id}`}
                      event={e}
                      selected={e.id === selectedEventId}
                      onEdit={() => setEditing(e)}
                      onCancelled={() => { void refresh(); }}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <ReassignmentSyncPrompt
        state={reassignmentSync.state}
        onConfirm={() => { void reassignmentSync.confirm(); }}
        onDismiss={reassignmentSync.dismiss}
      />
      {/* Form drawer */}
      <ResponsiveFormDrawer
        open={editing !== null}
        title={drawerTitle(editing === 'new' ? null : editing)}
        dismissDisabled={pastStartAck !== null}
        onDismiss={() => {
          if (pastStartAck !== null) return;
          setEditing(null);
        }}
        returnFocusRef={editing === 'new' ? newPlanOpenerRef : undefined}
      >
        <EventForm
          user={user}
          assignees={assignees}
          event={editing === 'new' ? null : editing}
          defaultDate={editing === 'new' ? selectedDate : undefined}
          defaultAssigneeId={assignedTo || assignees[0]?.id || user.id}
          onClose={() => {
            if (pastStartAck !== null) return;
            setEditing(null);
          }}
          onCommitted={() => setSaveRevision(value => value + 1)}
          onSaved={() => {
            setPastStartAck(null);
            setPastStartAckError('');
            setEditing(null);
          }}
          onReassignmentOffer={(params) => { void reassignmentSync.offerSync(params); }}
          onPastStartRequired={(request) => {
            pastStartAckOpenerRef.current = document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null;
            setPastStartAckError('');
            setPastStartAck(request);
          }}
        />
      </ResponsiveFormDrawer>
      <PastStartAcknowledgementDrawer
        open={pastStartAck !== null}
        title={pastStartAck?.title ?? 'Geçmiş başlangıç onayı'}
        description={pastStartAck?.description ?? ''}
        pending={pastStartAckPending}
        error={pastStartAckError}
        onShiftToFuture={pastStartAck?.shiftStartToFuture
          ? () => {
              if (pastStartAckPending) return;
              pastStartAck.shiftStartToFuture?.();
              setPastStartAck(null);
              setPastStartAckError('');
            }
          : undefined}
        returnFocusRef={pastStartAckOpenerRef}
        onDismiss={() => {
          if (pastStartAckPending) return;
          setPastStartAck(null);
          setPastStartAckError('');
        }}
        onConfirm={(acknowledgement) => {
          const request = pastStartAck;
          if (!request || pastStartAckPending) return;
          setPastStartAckPending(true);
          setPastStartAckError('');
          void request.run(acknowledgement).then((result) => {
            if (result.ok) {
              setPastStartAck(null);
              setPastStartAckError('');
            } else {
              setPastStartAckError(result.error);
            }
          }).finally(() => {
            setPastStartAckPending(false);
          });
        }}
      />

      <p className="calendar-help"><Link to={paths.docs}>Takvim kullanım yardımını aç</Link></p>
    </main>
  );
}
