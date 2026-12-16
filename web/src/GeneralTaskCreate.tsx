import { useEffect, useRef, useState, type FormEvent, type SyntheticEvent } from 'react';

import { createJobCard, type JobCardPriority } from './jobs/jobs-api';
import { localDateTimeToIso } from './jobs/scheduling';
import { ScheduleQuickControls } from './jobs/ScheduleQuickControls';
import { ApiError, type CurrentUser } from './services/api';
import {
  listContacts,
  type Contact,
  type Customer,
  type CustomerSummary,
} from './services/crm-api';
import { listStaff, type StaffProfile } from './services/people-api';
import { createRequestGate } from './services/request-gate';
import { PageHeader } from './ui/PageHeader';
import { WheelDateTimeField } from './ui/WheelDateTimeField';
import './jobs/job-create.css';
import { CustomerSearchSelect } from './jobs/CustomerSearchSelect';
import { CustomerCreateSideFlow } from './CustomerCreateSideFlow';
import { isDefinitiveMutationError } from './jobs/mutation-attempt-error';
import { useUnsavedChanges } from './navigation/unsaved-changes';
import { useFormChanges } from './navigation/form-changes';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';
type FieldErrors = { title?: string; assignedTo?: string };
type CreateAttempt = { input: Parameters<typeof createJobCard>[0] };

async function loadAllContacts(customerId: string) {
  const all: Contact[] = [];
  let offset = 0;
  while (true) {
    const page = await listContacts(customerId, { status: 'active', limit: 200, offset });
    all.push(...page.items);
    if (all.length >= page.total || page.items.length === 0) return all;
    offset += page.items.length;
  }
}

export function GeneralTaskCreateScreen({ user, onCancel, onCreated, initialCustomerId = '' }: {
  user: CurrentUser;
  onCancel: () => void;
  onCreated: (jobCardId: string) => void;
  initialCustomerId?: string;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<JobCardPriority>('normal');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [assignedTo, setAssignedTo] = useState(user.role === 'STAFF' ? user.id : '');
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffState, setStaffState] = useState<LoadState>(user.role === 'STAFF' ? 'ready' : 'loading');
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [pinnedCustomer, setPinnedCustomer] = useState<CustomerSummary | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactState, setContactState] = useState<LoadState>('idle');
  const [contactId, setContactId] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const errorRef = useRef<HTMLDivElement>(null);
  const attemptRef = useRef<CreateAttempt | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([title, description, priority, scheduledLocal, assignedTo, customerId, contactId]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending ? 'saving' : formChanges.dirty ? 'dirty' : null,
    'Yeni genel görev',
  );
  /** A created record replaces this screen: drop protection, then navigate. */
  function finishCreate(...args: Parameters<typeof onCreated>) {
    leaveGuard.release();
    onCreated(...args);
  }
  const contactGate = useRef(createRequestGate());
  const contactsLoadedForRef = useRef<string | null>(null);
  const [customerCreateOpen, setCustomerCreateOpen] = useState(false);
  const customerCreateTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function loadActiveStaff() {
    setStaffState('loading');
    try {
      const profiles = (await listStaff('active')).filter((profile) => profile.user.isActive);
      setStaff(profiles); setStaffState('ready');
    } catch {
      setStaff([]); setStaffState('error');
    }
  }

  useEffect(() => {
    if (user.role === 'STAFF') return;
    void loadActiveStaff();
  // The signed-in identity owns the initial assignee policy.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id, user.role]);

  useEffect(() => () => {
    contactGate.current.next();
  }, []);

  async function loadContactsForCustomer(nextCustomerId: string) {
    if (contactsLoadedForRef.current === nextCustomerId) return;
    contactsLoadedForRef.current = nextCustomerId;
    setCustomerId(nextCustomerId); setContactId(''); setContacts([]);
    const generation = contactGate.current.next();
    if (!nextCustomerId) { setContactState('idle'); return; }
    setContactState('loading');
    try {
      const nextContacts = await loadAllContacts(nextCustomerId);
      if (!contactGate.current.isCurrent(generation)) return;
      setContacts(nextContacts); setContactState('ready');
    } catch {
      if (!contactGate.current.isCurrent(generation)) return;
      setContacts([]); setContactState('error');
    }
  }

  function handleCustomerChange(nextCustomerId: string) {
    contactsLoadedForRef.current = null;
    setContactId('');
    void loadContactsForCustomer(nextCustomerId);
  }

  function handleCustomerResolved(customer: CustomerSummary | null) {
    if (customer) void loadContactsForCustomer(customer.id);
    else if (!customerId) {
      contactsLoadedForRef.current = '';
      setContacts([]);
      setContactId('');
      setContactState('idle');
    }
  }

  function addCreatedCustomer(customer: Customer) {
    setPinnedCustomer({ ...customer, assignedStaffName: null, primaryContact: null });
    setCustomerId(customer.id);
    void loadContactsForCustomer(customer.id);
    setCustomerCreateOpen(false);
  }

  async function sendAttempt(input: Parameters<typeof createJobCard>[0]) {
    setPending(true); setError('');
    try {
      const job = await createJobCard(input);
      attemptRef.current = null; setAmbiguous(false);
      finishCreate(job.id);
    } catch (caught) {
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved (status-0, retryable, ACTION_IN_PROGRESS and
      // unknown errors are ambiguous — see isAmbiguousMutationError).
      const definitive = isDefinitiveMutationError(caught);
      if (definitive) { attemptRef.current = null; setAmbiguous(false); }
      else setAmbiguous(true);
      if (definitive) { attemptRef.current = null; setAmbiguous(false); }
      else setAmbiguous(true);
      setError(caught instanceof Error ? caught.message : 'Görev oluşturulamadı. Tekrar deneyin.');
    } finally { setPending(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (ambiguous) { const attempt = attemptRef.current; if (attempt) await sendAttempt(attempt.input); return; }
    const trimmedTitle = title.trim();
    const nextErrors: FieldErrors = {};
    if (!trimmedTitle || Array.from(trimmedTitle).length > 255) {
      nextErrors.title = 'Başlık 1 ile 255 karakter arasında olmalıdır.';
    }
    const selectedAssignee = user.role === 'STAFF' ? user.id : assignedTo;
    if (!selectedAssignee) nextErrors.assignedTo = 'Aktif bir sorumlu personel seçin.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError('Görevi oluşturmadan önce işaretli alanları düzeltin.');
      return;
    }

    const input = {
        clientActionId: crypto.randomUUID(),
        type: 'GENERAL_TASK',
        title: trimmedTitle,
        assignedTo: selectedAssignee,
        description: description.trim() || null,
        priority,
        dueDate: null,
        scheduledAt: scheduledLocal ? localDateTimeToIso(scheduledLocal) : null,
        customerId: customerId || null,
        contactId: contactId || null,
      } satisfies Parameters<typeof createJobCard>[0];
    attemptRef.current = { input };
    await sendAttempt(input);
  }

  const staffUnavailable = user.role !== 'STAFF' && staffState !== 'ready';

  return <main className="task-create job-create">
    <PageHeader eyebrow="" fallbackTitle="Yeni genel görev"
      description="Yapılacak işi ve sorumlusunu belirleyin. Müşteri bağlantısı isteğe bağlıdır." />
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
    <form ref={formChanges.ref} className="task-form job-create-form" onSubmit={submit} noValidate>
      <fieldset disabled={pending || ambiguous}>
        <section className="job-create-section" aria-labelledby="task-info-heading">
          <h2 id="task-info-heading">Görev bilgileri</h2>
        <div className="field-group">
          <label htmlFor="task-title">Başlık</label>
          <input id="task-title" name="title" required maxLength={255} value={title}
            placeholder="Örn. Klinik eğitim materyallerini hazırla"
            aria-invalid={fieldErrors.title ? true : undefined}
            aria-describedby={fieldErrors.title ? 'task-title-error' : undefined}
            onChange={(event) => setTitle(event.target.value)} />
          {fieldErrors.title && <span id="task-title-error" className="field-error">{fieldErrors.title}</span>}
        </div>
        <div className="field-group">
          <label htmlFor="task-description">Açıklama (isteğe bağlı)</label>
          <textarea id="task-description" name="description" rows={3} value={description}
            placeholder="Örn. Cuma günkü ürün eğitimi için sunumu ve broşürleri hazırla."
            aria-describedby="task-description-help"
            onChange={(event) => setDescription(event.target.value)} />
          <p id="task-description-help" className="form-help">Görevin nerede ve nasıl yapılacağını, varsa dikkat edilecek noktaları yazın.</p>
        </div>
        </section>
        <section className="job-create-section" aria-labelledby="task-plan-heading">
          <h2 id="task-plan-heading">Planlama</h2>
          <div className="job-create-pair">
        {user.role === 'STAFF'
          ? <div className="field-group"><span className="field-label">Sorumlu personel</span>
              <p className="fixed-field-value">{user.name}</p></div>
          : <div className="field-group">
              <label htmlFor="task-assignee">Sorumlu personel</label>
              <select id="task-assignee" required value={assignedTo} disabled={pending || staffState !== 'ready'}
                aria-invalid={fieldErrors.assignedTo ? true : undefined}
                aria-describedby={fieldErrors.assignedTo ? 'task-assignee-error' : undefined}
                onChange={(event) => setAssignedTo(event.target.value)}>
                <option value="">Seçin</option>
                {staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}
              </select>
              {staffState === 'loading' && <span className="field-status" role="status">Personel listesi yükleniyor…</span>}
              {staffState === 'error' && <span className="field-error" role="alert">Personel listesi yüklenemedi.{' '}
                <button data-retry-staff className="inline-action" type="button" onClick={() => void loadActiveStaff()}>Tekrar dene</button></span>}
              {fieldErrors.assignedTo && <span id="task-assignee-error" className="field-error">{fieldErrors.assignedTo}</span>}
            </div>}

              <div className="field-group">
                <WheelDateTimeField
                  mode="datetime"
                  id="task-scheduled-at"
                  value={scheduledLocal}
                  onChange={setScheduledLocal}
                  label="Planlanan zaman (isteğe bağlı)"
                />
                <ScheduleQuickControls
                  value={scheduledLocal}
                  disabled={pending || ambiguous}
                  onSelect={setScheduledLocal}
                /></div>
          </div>
        </section>
        <details className="task-optional job-create-optional">
          <summary>Müşteri ve öncelik <span className="job-create-optional-hint">{customerId ? 'Müşteri seçildi' : 'İsteğe bağlı'}</span></summary>
          <div className="task-optional-fields">
            <div className="field-group"><div className="field-label-row"><label htmlFor="task-customer">Müşteri (isteğe bağlı)</label><button ref={customerCreateTriggerRef} className="inline-action" type="button" onClick={() => setCustomerCreateOpen(true)}>Yeni müşteri ekle</button></div>
              <CustomerSearchSelect
                id="task-customer"
                value={customerId}
                onChange={handleCustomerChange}
                onCustomerResolved={handleCustomerResolved}
                pinnedCustomer={pinnedCustomer}
                clearValueWhenMissing
                allowClear
              />
            </div>
            <div className="field-group"><label htmlFor="task-contact">İlgili kişi (isteğe bağlı)</label>
              <select id="task-contact" value={contactId}
                disabled={!customerId || contactState !== 'ready'} onChange={(event) => setContactId(event.target.value)}>
                <option value="">İlgili kişi seçilmedi</option>
                {contacts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              {contactState === 'loading' && <span className="field-status" role="status">İlgili kişiler yükleniyor…</span>}
              {contactState === 'error' && <span className="field-error" role="alert">İlgili kişiler yüklenemedi. Müşteriyi yeniden seçip deneyin.</span>}
            </div>
              <div className="field-group"><label htmlFor="task-priority">Öncelik</label>
                <select id="task-priority" value={priority} onChange={(event) => setPriority(event.target.value as JobCardPriority)}>
                  <option value="low">Düşük</option><option value="normal">Normal</option>
                  <option value="high">Yüksek</option><option value="urgent">Acil</option>
                </select></div>
          </div>
        </details>
      </fieldset>
      <div className="form-actions">
        <button data-cancel-task className="secondary-button" type="button" onClick={onCancel} disabled={pending || ambiguous}>Vazgeç</button>
        {ambiguous && <button data-original-retry className="secondary-button" type="button" disabled={pending}
          onClick={() => { const attempt = attemptRef.current; if (attempt) void sendAttempt(attempt.input); }}>Özgün isteği tekrar dene</button>}
        <button className="primary-button" type="submit" disabled={pending || ambiguous || staffUnavailable}>
          {pending ? 'Görev oluşturuluyor…' : 'Görevi oluştur'}
        </button>
      </div>
    </form>
    <CustomerCreateSideFlow
      open={customerCreateOpen}
      user={user}
      returnFocusRef={customerCreateTriggerRef}
      onCancel={() => setCustomerCreateOpen(false)}
      onCreated={addCreatedCustomer}
    />
  </main>;
}
