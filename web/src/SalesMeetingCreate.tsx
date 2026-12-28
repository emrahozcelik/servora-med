import { useEffect, useRef, useState, type FormEvent } from 'react';

import {
  createJobCard,
  JOB_CARD_ENGAGEMENT_KINDS,
  pastStartAcknowledgementPayload,
  type JobCardEngagementKind,
  type JobCardPriority,
  type PastStartAcknowledgement,
} from './jobs/jobs-api';
import { JOB_CARD_ENGAGEMENT_LABELS } from './jobs/job-labels';
import { BringForwardForm, FollowUpPlans, useFollowUpChoice } from './jobs/FollowUpPlans';
import { CustomerScheduleNotice } from './jobs/CustomerScheduleNotice';
import { isDefinitiveMutationError } from './jobs/mutation-attempt-error';
import { AvailableSlotsNotice } from './jobs/AvailableSlotsNotice';
import { useCustomerSchedulePreview } from './jobs/useCustomerSchedulePreview';
import { useAvailableSlotSearch } from './jobs/useAvailableSlotSearch';
import type { AvailableSlot } from './jobs/jobs-api';
import { PastStartAcknowledgementDrawer, isPastStartAcknowledgementRequired } from './jobs/PastStartAcknowledgementDrawer';
import { ScheduleQuickControls } from './jobs/ScheduleQuickControls';
import { assignmentWindowErrorMessage } from './jobs/assignment-window-errors';
import {
  defaultScheduledLocalValue,
  isoInstantToLocalDateTime,
  localDateTimeToIso,
} from './jobs/scheduling';
import { ApiError, type CurrentUser } from './services/api';
import { type Customer, type CustomerSummary } from './services/crm-api';
import { listStaff, type StaffProfile } from './services/people-api';
import { CustomerSearchSelect } from './jobs/CustomerSearchSelect';
import { CustomerCreateSideFlow } from './CustomerCreateSideFlow';
import { PageHeader } from './ui/PageHeader';
import { WheelDateTimeField } from './ui/WheelDateTimeField';
import './jobs/job-create.css';
import { useUnsavedChanges } from './navigation/unsaved-changes';
import { useFormChanges } from './navigation/form-changes';

type LoadState = 'loading' | 'ready' | 'error';
type FieldErrors = {
  title?: string;
  customerId?: string;
  scheduledAt?: string;
  assignedTo?: string;
  engagementKind?: string;
};
type CreateAttempt = { input: Parameters<typeof createJobCard>[0] };

type MeetingProps = {
  user: CurrentUser; onCancel: () => void; onCreated: (jobCardId: string) => void;
  initialCustomerId?: string;
};

export function SalesMeetingCreateScreen(props: MeetingProps) {
  const { user, initialCustomerId } = props;
  return <MeetingPlanner key={[user.organizationId, user.id, user.role, initialCustomerId].join(':')} {...props} />;
}

function MeetingPlanner({ user, onCancel, onCreated, initialCustomerId = '' }: MeetingProps) {
  const [resolved, setResolved] = useState<CustomerSummary | null>(null);
  const [timeCustomer, setTimeCustomer] = useState<string | null>(null);
  const purpose = useRef<HTMLSelectElement>(null);
  const customerHeading = useRef<HTMLHeadingElement>(null);
  function changeTime(value: string) {
    setTimeCustomer(customerId);
    setScheduledLocal(value);
  }
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<JobCardPriority>('normal');
  const [engagementKind, setEngagementKind] = useState<JobCardEngagementKind | ''>('');
  const [scheduledLocal, setScheduledLocal] = useState(
    () => defaultScheduledLocalValue(new Date()),
  );
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [customerReady, setCustomerReady] = useState(false);
  const readyCustomer = customerReady && resolved?.id === customerId ? customerId : '';
  const choice = useFollowUpChoice(readyCustomer);
  const { selected } = choice;
  const showCreate = !customerId || choice.canCreate;
  useEffect(() => {
    if (choice.result === 'separate') purpose.current?.focus();
  }, [choice.result]);
  const [pinnedCustomer, setPinnedCustomer] = useState<CustomerSummary | null>(null);
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffState, setStaffState] = useState<LoadState>(user.role === 'STAFF' ? 'ready' : 'loading');
  const [assignedTo, setAssignedTo] = useState(user.role === 'STAFF' ? user.id : '');
  const [pending, setPending] = useState(false); const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [calendarConflicts, setCalendarConflicts] = useState<Array<Record<string, unknown>>>([]);
  const errorRef = useRef<HTMLDivElement>(null);
  const attemptRef = useRef<CreateAttempt | null>(null); const [ambiguous, setAmbiguous] = useState(false);
  /** JOB-010 release 2b: create attempt waiting for the past-start acknowledgement. */
  const [ackRequest, setAckRequest] = useState<(CreateAttempt & { resolving: boolean }) | null>(null);
  const [recoverOriginal, setRecoverOriginal] = useState(false);
  const sendingAck = useRef(false);
  const [ackPending, setAckPending] = useState(false);
  const [ackError, setAckError] = useState('');
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([title, description, priority, engagementKind, scheduledLocal, customerId, assignedTo]);
  const leaveGuard = useUnsavedChanges(
    ambiguous || ackRequest?.resolving ? 'unconfirmed' : pending || ackPending ? 'saving'
      : ackRequest !== null || formChanges.dirty ? 'dirty' : null,
    'Görüşme / ziyaret planla',
  );
  /** A created record replaces this screen: drop protection, then navigate. */
  function finishCreate(...args: Parameters<typeof onCreated>) {
    leaveGuard.release();
    onCreated(...args);
  }
  const [customerCreateOpen, setCustomerCreateOpen] = useState(false);
  const customerCreateTriggerRef = useRef<HTMLButtonElement>(null);
  const activeStaffIds = useRef(new Set<string>());
  const responsibleStaffId = useRef<string | null>(null);
  const assigneeModified = useRef(false);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  // An authoritative conflict belongs to the submitted form state; once the
  // user changes a scheduling-relevant field the advisory preview takes over.
  useEffect(() => {
    setCalendarConflicts([]);
  }, [assignedTo, customerId, scheduledLocal, engagementKind]);

  const { evaluation, previewing } = useCustomerSchedulePreview({
    engagementKind: engagementKind || null,
    type: 'SALES_MEETING',
    customerId: customerId || null,
    scheduledLocal,
    enabled: user.role !== 'STAFF' && showCreate && customerReady && engagementKind !== '',
  });
  const availableSlotSearch = useAvailableSlotSearch({
    type: 'SALES_MEETING',
    customerId: customerId || null,
    assignedTo: user.role === 'STAFF' ? user.id : assignedTo || null,
    scheduledStartLocal: scheduledLocal,
    jobCardId: null,
    enabled: customerReady && showCreate,
  });

  function useAvailableSlot(slot: AvailableSlot) {
    changeTime(isoInstantToLocalDateTime(slot.startsAt));
  }

  function handleCustomerResolved(customer: CustomerSummary | null) {
    setResolved(customer);
    const responsibleId = customer?.assignedStaffUserId ?? null;
    responsibleStaffId.current = responsibleId;
    if (
      user.role !== 'STAFF'
      && !assigneeModified.current
      && responsibleId
      && activeStaffIds.current.has(responsibleId)
    ) {
      setAssignedTo(responsibleId);
    }
  }

  function addCreatedCustomer(customer: Customer) {
    // The created record is server-persisted, so the shared selector pins it
    // directly instead of merging it into a prefetched catalog.
    setPinnedCustomer({ ...customer, assignedStaffName: null, primaryContact: null });
    setCustomerId(customer.id);
    setCustomerCreateOpen(false);
  }

  async function loadActiveStaff() {
    setStaffState('loading');
    try {
      const profiles = (await listStaff('active')).filter((item) => item.user.isActive);
      activeStaffIds.current = new Set(profiles.map((item) => item.user.id));
      setStaff(profiles);
      setStaffState('ready');
      if (
        user.role !== 'STAFF'
        && !assigneeModified.current
        && responsibleStaffId.current
        && activeStaffIds.current.has(responsibleStaffId.current)
      ) {
        setAssignedTo(responsibleStaffId.current);
      }
    } catch {
      activeStaffIds.current = new Set();
      setStaff([]);
      setStaffState('error');
    }
  }
  useEffect(() => { if (user.role !== 'STAFF') void loadActiveStaff(); }, [user.id, user.role]);

  async function sendAttempt(input: Parameters<typeof createJobCard>[0]) {
    setPending(true); setError('');
    try {
      const job = await createJobCard(input);
      attemptRef.current = null; setAmbiguous(false); finishCreate(job.id);
    } catch (caught) {
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved (status-0, retryable, ACTION_IN_PROGRESS and
      // unknown errors are ambiguous — see isAmbiguousMutationError).
      const definitive = isDefinitiveMutationError(caught)
        && (!ambiguous || isPastStartAcknowledgementRequired(caught));
      if (definitive) { attemptRef.current = null; setAmbiguous(false); }
      else setAmbiguous(true);
      if (caught instanceof ApiError && caught.code === 'CALENDAR_CONFLICT') {
        const raw = caught.details?.conflicts;
        setCalendarConflicts(user.role === 'STAFF' ? [] : Array.isArray(raw) ? raw as Array<Record<string, unknown>> : []);
      }
      if (!('pastStartAcknowledgement' in input && input.pastStartAcknowledgement)
        && isPastStartAcknowledgementRequired(caught)) {
        // The planned start already passed: the server needs the explicit
        // customer acknowledgement before it can plan the visit.
        // A slower original request may still commit. Keep its key until resolved.
        setAckRequest({ input, resolving: ambiguous });
        setError('');
        return;
      }
      setError(!definitive ? 'Görüşmenin planlanıp planlanmadığını doğrulayamadık.' : assignmentWindowErrorMessage(
        caught,
        caught instanceof Error ? caught.message : 'Görüşme veya ziyaret planlanamadı. Tekrar deneyin.',
      ));
    } finally { setPending(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending || selected || ackRequest) return;
    if (ambiguous) { const attempt = attemptRef.current; if (attempt) await sendAttempt(attempt.input); return; }
    if (!showCreate) return;
    const trimmedTitle = title.trim(); const selectedAssignee = user.role === 'STAFF' ? user.id : assignedTo;
    const nextErrors: FieldErrors = {};
    if (!trimmedTitle || Array.from(trimmedTitle).length > 255) nextErrors.title = 'Başlık 1 ile 255 karakter arasında olmalıdır.';
    if (!engagementKind) nextErrors.engagementKind = 'Görüşme veya ziyaret türünü seçin.';
    if (!customerId) nextErrors.customerId = 'Aktif veya aday bir müşteri seçin.';
    if (!scheduledLocal) nextErrors.scheduledAt = 'Planlanan görüşme zamanını seçin.';
    if (!selectedAssignee) nextErrors.assignedTo = 'Aktif bir sorumlu personel seçin.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError('Görüşme veya ziyareti planlamadan önce işaretli alanları düzeltin.');
      return;
    }
    const input = {
        clientActionId: crypto.randomUUID(),
        type: 'SALES_MEETING',
        engagementKind: engagementKind as JobCardEngagementKind,
        title: trimmedTitle,
        customerId, assignedTo: selectedAssignee,
        scheduledAt: localDateTimeToIso(scheduledLocal),
        description: description.trim() || null, contactId: null, priority,
      } satisfies Parameters<typeof createJobCard>[0];
    attemptRef.current = { input };
    await sendAttempt(input);
  }

  async function confirmAcknowledgement(acknowledgement?: PastStartAcknowledgement, checkOriginal = false) {
    if (!ackRequest || sendingAck.current) return;
    const attempt = checkOriginal ? ackRequest : acknowledgement && !ambiguous && showCreate
      ? { input: { ...ackRequest.input, ...pastStartAcknowledgementPayload(acknowledgement) } }
      : attemptRef.current;
    if (!attempt) return;
    sendingAck.current = true;
    attemptRef.current = attempt;
    setAckPending(true);
    setAckError('');
    try {
      const job = await createJobCard(attempt.input);
      attemptRef.current = null;
      setAmbiguous(false);
      setAckRequest(null);
      finishCreate(job.id);
    } catch (caught) {
      if (checkOriginal) {
        setAckError(isPastStartAcknowledgementRequired(caught)
          ? 'Başlangıç saati geçti. İlk kaydı tekrar kontrol edebilir veya müşteriyle görüştüyseniz teyit verebilirsiniz.'
          : 'İlk kayıt doğrulanamadı. Tekrar kontrol edin.');
        return;
      }
      // A delayed original can win the claim before its acknowledged variant.
      // Only that exact, unmodified request can now read the original receipt.
      if (ackRequest.resolving && caught instanceof ApiError && caught.status === 409
        && caught.code === 'CLIENT_ACTION_REUSED') {
        attemptRef.current = ackRequest;
        setRecoverOriginal(true);
        setAmbiguous(true);
        setAckError('');
        return;
      }
      // A later rejection can happen before the original write is looked up.
      // Only a successful replay resolves a previously unknown ACK result.
      const definitive = !ambiguous && isDefinitiveMutationError(caught);
      if (definitive) attemptRef.current = null;
      setAmbiguous(!definitive);
      setAckError(definitive
        ? assignmentWindowErrorMessage(caught, 'Görüşme veya ziyaret planlanamadı. Tekrar deneyin.')
        : 'Görüşmenin planlanıp planlanmadığını doğrulayamadık.');
    } finally {
      sendingAck.current = false;
      setAckPending(false);
    }
  }

  const referencesUnavailable = !customerReady
    || (user.role !== 'STAFF' && staffState !== 'ready');
  return <main className="task-create meeting-create job-create">
    <PageHeader eyebrow="" fallbackTitle="Görüşme / ziyaret planla"
      description={selected ? undefined : "Müşteriyi ve ziyaret amacını belirleyin. Görüşme sonucu daha sonra kaydedilir."} />
    {selected && <BringForwardForm role={user.role} plan={selected} customerId={customerId} customerName={resolved?.name ?? ''}
      initialTime={choice.retainedTime ?? (timeCustomer === customerId || timeCustomer === '' ? scheduledLocal : '')}
      onBack={local => {
        choice.back(local);
        requestAnimationFrame(() => customerHeading.current?.focus());
      }} />}
    <div hidden={!!selected}>
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}
      {calendarConflicts.map((conflict) => (
        <p key={String(conflict.id)}>
          {String(conflict.title)} · {new Date(String(conflict.startsAt)).toLocaleString('tr-TR')}
        </p>
      ))}
    </div>}
    <form ref={formChanges.ref} aria-labelledby="meeting-info-heading" className="task-form job-create-form" onSubmit={submit} noValidate><fieldset disabled={pending || ambiguous}>
      <section className="job-create-section" aria-labelledby="meeting-info-heading">
        <h2 ref={customerHeading} tabIndex={-1} id="meeting-info-heading">Müşteri ve amaç</h2>
        <div className="field-group"><div className="field-label-row"><label htmlFor="meeting-customer">Müşteri</label><button ref={customerCreateTriggerRef} className="inline-action" type="button" onClick={() => setCustomerCreateOpen(true)}>Yeni müşteri ekle</button></div>
          <CustomerSearchSelect
            id="meeting-customer"
            value={customerId}
            onChange={setCustomerId}
            onCustomerResolved={handleCustomerResolved}
            pinnedCustomer={pinnedCustomer}
            onReadyChange={setCustomerReady}
            clearValueWhenMissing
            allowClear
            invalid={fieldErrors.customerId ? true : undefined}
            describedBy={fieldErrors.customerId ? 'meeting-customer-error' : undefined}
          />
          {fieldErrors.customerId && <span id="meeting-customer-error" className="field-error">{fieldErrors.customerId}</span>}</div>
      {!selected && readyCustomer && <FollowUpPlans choice={choice} />}
      {showCreate && <>
      <div className="field-group">
        <label htmlFor="meeting-engagement-kind">Görüşme / ziyaret türü</label>
        <select
          ref={purpose} id="meeting-engagement-kind"
          required
          value={engagementKind}
          aria-invalid={fieldErrors.engagementKind ? true : undefined}
          aria-describedby={fieldErrors.engagementKind ? 'meeting-engagement-kind-error meeting-engagement-kind-help' : 'meeting-engagement-kind-help'}
          onChange={(event) => setEngagementKind(event.target.value as JobCardEngagementKind | '')}
        >
          <option value="">Tür seçin</option>
          {JOB_CARD_ENGAGEMENT_KINDS.map((kind) => (
            <option key={kind} value={kind}>{JOB_CARD_ENGAGEMENT_LABELS[kind]}</option>
          ))}
        </select>
        <p id="meeting-engagement-kind-help" className="form-help">
          Liste ve raporlarda gösterilecek ana amacı seçin.
        </p>
        {fieldErrors.engagementKind && (
          <span id="meeting-engagement-kind-error" className="field-error">{fieldErrors.engagementKind}</span>
        )}
      </div>
      <div className="field-group"><label htmlFor="meeting-title">Başlık</label>
        <input id="meeting-title" required maxLength={255} value={title} aria-invalid={fieldErrors.title ? true : undefined}
          aria-describedby={fieldErrors.title ? 'meeting-title-error' : undefined} onChange={(event) => setTitle(event.target.value)} />
        {fieldErrors.title && <span id="meeting-title-error" className="field-error">{fieldErrors.title}</span>}</div>
      </>}
      </section>
      {showCreate && <>
      <section className="job-create-section" aria-labelledby="meeting-plan-heading">
        <h2 id="meeting-plan-heading">Planlama</h2>
        <div className="job-create-pair">
      {user.role === 'STAFF' ? <div className="field-group"><span className="field-label">Sorumlu personel</span><p className="fixed-field-value">{user.name}</p></div>
        : <div className="field-group"><label htmlFor="meeting-assignee">Sorumlu personel</label>
          <select id="meeting-assignee" required value={assignedTo} disabled={staffState !== 'ready'}
            aria-invalid={fieldErrors.assignedTo ? true : undefined}
            aria-describedby={fieldErrors.assignedTo ? 'meeting-assignee-error' : undefined}
            onChange={(event) => {
              assigneeModified.current = true;
              setAssignedTo(event.target.value);
            }}>
            <option value="">Seçin</option>{staff.map((item) => <option key={item.user.id} value={item.user.id}>{item.user.name}</option>)}</select>
          {staffState === 'loading' && <span className="field-status" role="status">Personel listesi yükleniyor…</span>}
          {staffState === 'error' && <span className="field-error" role="alert">Personel listesi yüklenemedi.{' '}<button className="inline-action" type="button" onClick={() => void loadActiveStaff()}>Tekrar dene</button></span>}
          {fieldErrors.assignedTo && <span id="meeting-assignee-error" className="field-error">{fieldErrors.assignedTo}</span>}</div>}
        <div className="field-group">
          <WheelDateTimeField
            mode="datetime"
            id="meeting-scheduled-at"
            value={scheduledLocal}
            onChange={changeTime}
            required
            invalid={Boolean(fieldErrors.scheduledAt)}
            aria-describedby={fieldErrors.scheduledAt ? 'meeting-scheduled-at-error' : undefined}
            label="Planlanan görüşme zamanı"
          />
          <ScheduleQuickControls
            value={scheduledLocal}
            durationMinutes={60}
            disabled={pending || ambiguous}
            onSelect={changeTime}
          />
          {fieldErrors.scheduledAt && <span id="meeting-scheduled-at-error" className="field-error">{fieldErrors.scheduledAt}</span>}</div>
        </div>
      <CustomerScheduleNotice
        evaluation={evaluation}
        mode={user.role === 'STAFF' ? 'staff' : 'manager'}
      />
      {previewing && <p className="field-status" role="status">Müşteri planı kontrol ediliyor…</p>}
      <AvailableSlotsNotice
        {...availableSlotSearch}
        selectedStartLocal={scheduledLocal}
        onSelect={useAvailableSlot}
      />
      </section>
      <section className="job-create-section" aria-labelledby="meeting-extra-heading">
        <h2 id="meeting-extra-heading">Ek bilgiler</h2>
      <div className="field-group"><label htmlFor="meeting-description">Açıklama (isteğe bağlı)</label>
        <textarea id="meeting-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      <div className="field-group"><label htmlFor="meeting-priority">Öncelik</label>
        <select id="meeting-priority" value={priority} onChange={(event) => setPriority(event.target.value as JobCardPriority)}>
          <option value="low">Düşük</option><option value="normal">Normal</option>
          <option value="high">Yüksek</option><option value="urgent">Acil</option></select></div>
      </section>
    </>}
    </fieldset><div className="form-actions">
      <button data-cancel-meeting className="secondary-button" type="button" onClick={onCancel} disabled={pending || ambiguous}>Vazgeç</button>
      {ambiguous && !ackRequest && <button data-original-retry className="secondary-button" type="button" disabled={pending}
        onClick={() => { const attempt = attemptRef.current; if (attempt) void sendAttempt(attempt.input); }}>Aynı işlemi tekrar dene</button>}
      {showCreate && <button className="primary-button" type="submit" disabled={pending || ambiguous || referencesUnavailable}>
        {pending ? 'Planlanıyor…' : 'Görüşme / ziyareti planla'}</button>}</div></form>
    </div>
    <CustomerCreateSideFlow
      open={customerCreateOpen}
      user={user}
      returnFocusRef={customerCreateTriggerRef}
      onCancel={() => setCustomerCreateOpen(false)}
      onCreated={addCreatedCustomer}
    />
    <PastStartAcknowledgementDrawer
      open={ackRequest !== null}
      title={recoverOriginal ? 'Görüşme kaydını kontrol edin' : undefined}
      description={recoverOriginal
        ? 'İlk kayıt daha önce işleme alındı. Sonradan yazdığınız teyit eklenmedi. İlk kaydı kontrol ederek görüşmeyi açabilirsiniz.'
        : 'Planlanan görüşme zamanı geçti. Kaydetmek için müşterinin güncel durumunu onaylayın.'}
      guardedByParent
      pending={ackPending}
      resolving={ackRequest?.resolving}
      recoverOriginal={recoverOriginal}
      onCheckOriginal={ackRequest?.resolving && !ambiguous ? () => void confirmAcknowledgement(undefined, true) : undefined}
      onRetry={ambiguous ? () => void confirmAcknowledgement() : undefined}
      error={ackError}
      onShiftToFuture={() => {
        if (sendingAck.current || ambiguous || ackRequest?.resolving) return;
        setTimeCustomer(null);
        setScheduledLocal(defaultScheduledLocalValue(new Date()));
        setAckRequest(null);
        setAckError('');
        setError('');
      }}
      onDismiss={() => { if (!sendingAck.current && !ambiguous && !ackRequest?.resolving) { setAckRequest(null); setAckError(''); } }}
      onConfirm={(acknowledgement) => { void confirmAcknowledgement(acknowledgement); }}
    />
  </main>;
}
