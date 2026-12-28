import { useEffect, useRef, useState, type FormEvent } from 'react';

import { listStaff, type StaffProfile } from '../services/people-api';
import type { CurrentUser } from '../services/api';
import { CustomerSearchSelect } from './CustomerSearchSelect';
import {
  JOB_CARD_ENGAGEMENT_KINDS,
  type JobCard,
  type JobCardEngagementKind,
  type JobCardPriority,
  type PatchJobCardInput,
} from './jobs-api';
import { JOB_CARD_ENGAGEMENT_LABELS } from './job-labels';
import { samePathname } from '../navigation/unsaved-changes';
import { useGuardedForm } from '../navigation/form-changes';

type LoadState = 'loading' | 'ready' | 'error';
type FieldErrors = Partial<Record<'title' | 'customerId' | 'assignedTo' | 'engagementKind', string>>;

export function SalesMeetingEditForm({ job, user, pending, onCancel, onSave }: {
  job: JobCard & { type: 'SALES_MEETING' }; user: CurrentUser; pending: boolean;
  onCancel: () => void; onSave: (input: PatchJobCardInput) => Promise<void>;
}) {
  const [title, setTitle] = useState(job.title);
  const [description, setDescription] = useState(job.description ?? '');
  const [priority, setPriority] = useState<JobCardPriority>(job.priority);
  const [engagementKind, setEngagementKind] = useState<JobCardEngagementKind>(
    job.engagementKind ?? 'SALES_MEETING',
  );
  const [customerId, setCustomerId] = useState(job.customerId ?? '');
  const [customerReady, setCustomerReady] = useState(false);
  const [assignedTo, setAssignedTo] = useState(job.assignedTo);
  // UI-GUARD-001 phase 5: edits exist only in this open form; the record is the job.
  const guardedForm = useGuardedForm(pending, 'Görüşme bilgileri', { sameRecord: samePathname, values: [title, description, priority, engagementKind, customerId, assignedTo] });
  // JOB-009/server guard: a follow-up visit keeps its source customer, so the
  // form never sends customerId for one and presents the field read-only.
  const isFollowUp = job.followUpContext !== null;
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffState, setStaffState] = useState<LoadState>(user.role === 'STAFF' ? 'ready' : 'loading');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (user.role === 'STAFF') return;
    void listStaff('active').then((items) => {
      setStaff(items.filter((item) => item.user.isActive)); setStaffState('ready');
    }).catch(() => { setStaff([]); setStaffState('error'); });
  }, [user.role]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending) return;
    const normalizedTitle = title.trim();
    const nextErrors: FieldErrors = {};
    if (!normalizedTitle || Array.from(normalizedTitle).length > 255) {
      nextErrors.title = 'Başlık 1 ile 255 karakter arasında olmalıdır.';
    }
    if (!engagementKind) nextErrors.engagementKind = 'Görüşme veya ziyaret türünü seçin.';
    if (!customerId && !isFollowUp) nextErrors.customerId = 'Aktif bir müşteri seçin.';
    if (user.role !== 'STAFF' && !assignedTo) nextErrors.assignedTo = 'Aktif bir sorumlu personel seçin.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setError('Görüşme veya ziyareti kaydetmeden önce işaretli alanları düzeltin.'); return;
    }
    setError('');
    // contactId is intentionally omitted: partial-update semantics preserve any
    // historical Contact association instead of silently clearing it.
    // customerId is omitted unless the user changed it: the server rejects any
    // customerId on a follow-up (JOB-009 source-customer guard), including an
    // unchanged echo, so unrelated edits must not send it.
    const customerChanged = customerId !== (job.customerId ?? '');
    await onSave({
      expectedVersion: job.version, title: normalizedTitle,
      description: description.trim() || null,
      ...(customerChanged && !isFollowUp ? { customerId } : {}),
      assignedTo: user.role === 'STAFF' ? job.assignedTo : assignedTo,
      priority,
      engagementKind,
    });
  }

  const referencesLoading = !customerReady
    || (user.role !== 'STAFF' && staffState !== 'ready');
  return <section className="meeting-details" aria-labelledby="meeting-edit-title-heading">
    <h2 id="meeting-edit-title-heading">Görüşme / ziyareti düzenle</h2>
    {error && <div ref={errorRef} className="form-error" role="alert" tabIndex={-1}>{error}</div>}
    {staffState === 'error' && <p className="field-error" role="alert">Personel listesi yüklenemedi.</p>}
    <form ref={guardedForm.ref} className="task-form" onSubmit={submit} noValidate><fieldset disabled={pending}>
      <div className="field-group"><label htmlFor="meeting-edit-title">Başlık</label>
        <input id="meeting-edit-title" value={title} maxLength={255}
          aria-invalid={fieldErrors.title ? true : undefined}
          aria-describedby={fieldErrors.title ? 'meeting-edit-title-error' : undefined}
          onChange={(event) => setTitle(event.target.value)} />
        {fieldErrors.title && <span id="meeting-edit-title-error" className="field-error">{fieldErrors.title}</span>}</div>
      <div className="field-group"><label htmlFor="meeting-edit-description">Açıklama (isteğe bağlı)</label>
        <textarea id="meeting-edit-description" rows={4} value={description}
          onChange={(event) => setDescription(event.target.value)} /></div>
      <div className="field-group">
        <label htmlFor="meeting-edit-engagement-kind">Görüşme / ziyaret türü</label>
        <select
          id="meeting-edit-engagement-kind"
          value={engagementKind}
          aria-invalid={fieldErrors.engagementKind ? true : undefined}
          aria-describedby={fieldErrors.engagementKind
            ? 'meeting-edit-engagement-kind-error meeting-edit-engagement-kind-help'
            : 'meeting-edit-engagement-kind-help'}
          onChange={(event) => setEngagementKind(event.target.value as JobCardEngagementKind)}
        >
          {JOB_CARD_ENGAGEMENT_KINDS.map((kind) => (
            <option key={kind} value={kind}>{JOB_CARD_ENGAGEMENT_LABELS[kind]}</option>
          ))}
        </select>
        <p id="meeting-edit-engagement-kind-help" className="form-help">
          Görüşmenin veya ziyaretin ana amacını seçin. Bu bilgi liste ve raporlarda gösterilir.
        </p>
        {fieldErrors.engagementKind && (
          <span id="meeting-edit-engagement-kind-error" className="field-error">
            {fieldErrors.engagementKind}
          </span>
        )}
      </div>
      <div className="field-group"><label htmlFor="meeting-edit-customer">Müşteri</label>
        <CustomerSearchSelect
          id="meeting-edit-customer"
          value={customerId}
          onChange={setCustomerId}
          onReadyChange={setCustomerReady}
          invalid={fieldErrors.customerId ? true : undefined}
          describedBy={[
            fieldErrors.customerId ? 'meeting-edit-customer-error' : null,
            isFollowUp ? 'meeting-edit-customer-help' : null,
          ].filter(Boolean).join(' ') || undefined}
          allowClear
          disabled={isFollowUp}
        />
        {isFollowUp && (
          <p id="meeting-edit-customer-help" className="form-help">
            Takip işi kaynak görüşmenin müşterisini korur; müşteri değiştirilemez.
          </p>
        )}
        {fieldErrors.customerId && <span id="meeting-edit-customer-error" className="field-error">{fieldErrors.customerId}</span>}</div>
      {user.role !== 'STAFF' && <div className="field-group"><label htmlFor="meeting-edit-assignee">Sorumlu personel</label>
        <select id="meeting-edit-assignee" value={assignedTo} disabled={staffState !== 'ready'}
          aria-invalid={fieldErrors.assignedTo ? true : undefined}
          aria-describedby={fieldErrors.assignedTo ? 'meeting-edit-assignee-error' : undefined}
          onChange={(event) => setAssignedTo(event.target.value)}>
          <option value="">Seçin</option>{staff.map((item) => <option key={item.user.id} value={item.user.id}>{item.user.name}</option>)}</select>
        {fieldErrors.assignedTo && <span id="meeting-edit-assignee-error" className="field-error">{fieldErrors.assignedTo}</span>}</div>}
      <div className="field-group"><label htmlFor="meeting-edit-priority">Öncelik</label>
        <select id="meeting-edit-priority" value={priority}
          onChange={(event) => setPriority(event.target.value as JobCardPriority)}>
          <option value="low">Düşük</option><option value="normal">Normal</option>
          <option value="high">Yüksek</option><option value="urgent">Acil</option></select></div>
    </fieldset><div className="review-buttons inline-form-actions review-buttons--dom-order">
      <button data-cancel-meeting-edit className="secondary-button" type="button" disabled={pending} onClick={onCancel}>Vazgeç</button>
      <button className="primary-button compact-button" type="submit" disabled={pending || referencesLoading}>
        {pending ? 'Kaydediliyor…' : 'Değişiklikleri kaydet'}</button>
    </div></form>
  </section>;
}
