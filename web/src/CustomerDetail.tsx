import { PhoneInput } from './ui/PhoneInput';
import { useCallback, useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { CustomerEnrichmentForm } from './CustomerEnrichmentForm';
import { addContact, contactFieldsFromFormData, ContactCreateForm, ContactListView } from './ContactManagement';
import { CustomerVisitHistory } from './jobs/CustomerVisitHistory';
import { CustomerFollowUps, IndependentRoutine } from './jobs/IndependentRoutine';
import { jobCardStatusLabel, jobTypeLabels } from './jobs/job-labels';
import type { MeetingOutcome } from './jobs/jobs-api';
import { paths } from './paths';
import { ApiError, type CurrentUser } from './services/api';
import {
  customerStatusLabels, customerTypeLabels,
  getCustomerEnrichmentScope, enrichCustomer, createEnrichmentContact, type CustomerEnrichmentScope,
  deleteCustomer, getCustomer, getCustomerOperationalSummary, listCustomerJobs, updateCustomer,
  type Customer, type CustomerDetail, type CustomerOperationalSummary,
  type JobHistoryItem, type CustomerType, type Paginated,
} from './services/crm-api';
import { listStaff, type StaffProfile } from './services/people-api';
import { createRequestGate } from './services/request-gate';
import { useRealtimeInvalidation } from './realtime/RealtimeProvider';
import { PageHeader } from './ui/PageHeader';
import { PressedFilterStrip, type PressedFilterOption } from './ui/PressedFilterStrip';
import { formatTrPhone } from './ui/phone';
import { useSetRouteRuntimeLabel } from './shell/resolved-identity';
import { ConfirmationAction } from './ui/antd/ConfirmationAction';
import { ResultState } from './ui/antd/ResultState';
import { bypassUnsavedChanges, samePathname } from './navigation/unsaved-changes';
import { useGuardedForm } from './navigation/form-changes';

function nullable(data: FormData, name: string) { return String(data.get(name) ?? '').trim() || null; }

export function customerFieldsFromFormData(data: FormData, expectedVersion: number) {
  return { expectedVersion, name: String(data.get('name') ?? '').trim(), customerType: String(data.get('customerType')) as CustomerType,
    taxNumber: nullable(data, 'taxNumber'), phone: nullable(data, 'phone'), email: nullable(data, 'email'), city: nullable(data, 'city'),
    district: nullable(data, 'district'), address: nullable(data, 'address'), assignedStaffUserId: nullable(data, 'assignedStaffUserId') };
}

export function enrichmentFieldsFromFormData(data: FormData, expectedVersion: number) {
  return { expectedVersion, phone: nullable(data, 'phone'), email: nullable(data, 'email'),
    city: nullable(data, 'city'), district: nullable(data, 'district'), address: nullable(data, 'address') };
}

export function customerMutationErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') return 'Müşteri başka bir kullanıcı tarafından güncellendi; formdaki değişiklikleriniz korunuyor. Devam etmek için güncel değerleri yükleyin.';
  return error instanceof Error ? error.message : 'İşlem tamamlanamadı. Tekrar deneyin.';
}

export function mergeCustomerDetailUpdate(current: CustomerDetail, updated: Customer, staff: StaffProfile[]): CustomerDetail {
  const assignedStaffName = updated.assignedStaffUserId
    ? staff.find((profile) => profile.user.id === updated.assignedStaffUserId)?.user.name
      ?? (updated.assignedStaffUserId === current.assignedStaffUserId ? current.assignedStaffName : null)
    : null;
  return { ...current, ...updated, assignedStaffName };
}

function CustomerIdentityFacts({ customer }: { customer: CustomerDetail }) {
  const primary = customer.primaryContact;
  return <dl className="record-facts customer-identity-facts">
    <div><dt>Sorumlu personel</dt><dd>{customer.assignedStaffName ?? 'Atanmadı'}</dd></div>
    <div><dt>Konum</dt><dd>{[customer.city, customer.district].filter(Boolean).join(', ') || 'Belirtilmedi'}</dd></div>
    <div><dt>Müşteri telefonu</dt><dd>{formatTrPhone(customer.phone) || 'Belirtilmedi'}</dd></div>
    <div><dt>Birincil kişi</dt><dd>{primary
      ? <Link className="contact-title-link" to={paths.contact(customer.id, primary.id)}>{primary.name}</Link>
      : 'Belirtilmedi'}</dd></div>
  </dl>;
}

function CustomerGeneralDetails({ customer }: { customer: CustomerDetail }) {
  return <details className="customer-general-disclosure">
    <summary>Adres, e-posta ve vergi bilgileri</summary>
    <dl className="record-facts">
      <div><dt>Vergi numarası</dt><dd>{customer.taxNumber ?? 'Belirtilmedi'}</dd></div>
      <div><dt>E-posta</dt><dd>{customer.email ?? 'Belirtilmedi'}</dd></div>
      <div className="record-fact-wide"><dt>Adres</dt><dd>{customer.address ?? 'Belirtilmedi'}</dd></div>
    </dl>
  </details>;
}

function customerDeleteDescription(customer: CustomerDetail) {
  const contactText = customer.contacts.length > 0
    ? ` Bağlı ${customer.contacts.length} ilgili kişi de kalıcı olarak silinecek.`
    : '';
  return `Bu işlem geri alınamaz. Bu müşteri için operasyon geçmişi bulunmuyor.${contactText}`;
}

type CustomerHistoryStatus = 'open' | 'completed' | 'all';

function CustomerHistory({
  customer, status, page, loading, error, onStatusChange, onPageChange,
}: {
  customer: CustomerDetail;
  status: CustomerHistoryStatus;
  page: Paginated<JobHistoryItem> | null;
  loading: boolean;
  error: string;
  onStatusChange: (status: CustomerHistoryStatus) => void;
  onPageChange: (offset: number) => void;
}) {
  const options: PressedFilterOption<CustomerHistoryStatus>[] = [
    { value: 'open', label: 'Açık', count: customer.openJobCount },
    { value: 'completed', label: 'Tamamlanan', count: customer.completedJobCount },
    // The unfiltered response can include cancelled cards in the total.
    { value: 'all', label: 'Tümü', count: status === 'all' ? page?.total : undefined },
  ];
  const items = page?.items ?? [];
  const hasPrevious = (page?.offset ?? 0) > 0;
  const hasNext = page ? page.offset + page.items.length < page.total : false;
  return <section className="record-section customer-history" aria-labelledby="customer-history-title">
    <div className="section-heading"><h2 id="customer-history-title">İş geçmişi</h2><span>{page?.total ?? '…'} kayıt</span></div>
    <PressedFilterStrip
      className="people-filters"
      label="İş geçmişi kapsamı"
      options={options}
      value={status}
      onChange={onStatusChange}
    />
    {loading && <p className="muted-copy" aria-busy="true">İş geçmişi yükleniyor…</p>}
    {!loading && error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !error && items.length === 0 && <p className="muted-copy">Bu müşteri için görüntüleyebileceğiniz iş kaydı bulunmuyor.</p>}
    {!loading && !error && items.length > 0 && <ul className="job-history-list">
      {items.map((job) => <li key={job.id} className="job-history-row">
        <div><Link to={paths.job(job.id)}>{job.title}</Link>{job.followUp && <span className="follow-up-badge">Takip</span>}
          <p>{jobTypeLabels[job.type]} · {jobCardStatusLabel(job.status)} · {job.assignee.name}</p></div>
        <time dateTime={job.completedAt ?? job.scheduledAt ?? job.createdAt}>{new Date(job.completedAt ?? job.scheduledAt ?? job.createdAt).toLocaleDateString('tr-TR')}</time>
      </li>)}
    </ul>}
    {(hasPrevious || hasNext) && <div className="pagination-actions">
      <button type="button" className="secondary-button" disabled={!hasPrevious || loading} onClick={() => onPageChange(Math.max(0, (page?.offset ?? 0) - (page?.limit ?? 20)))}>Önceki</button>
      <button type="button" className="secondary-button" disabled={!hasNext || loading} onClick={() => onPageChange((page?.offset ?? 0) + (page?.limit ?? 20))}>Daha fazla göster</button>
    </div>}
  </section>;
}

const meetingOutcomeLabels: Record<MeetingOutcome, string> = {
  POSITIVE: 'Olumlu', FOLLOW_UP_REQUIRED: 'Takip gerekli',
  NO_DECISION: 'Karar verilmedi', NOT_INTERESTED: 'İlgilenmiyor',
};

const emptyOperationalSummary: CustomerOperationalSummary = {
  latestInteraction: null, nextPlannedWork: null,
  pendingReview: { waitingApprovalCount: 0, revisionRequestedCount: 0 },
  latestMeetingOutcome: null, followUp: null,
};

function formatSummaryDate(value: string) {
  return new Date(value).toLocaleDateString('tr-TR');
}

type CustomerSummaryErrorKind = 'missing' | 'forbidden' | 'error';

function OperationalSummarySection({ summary, loading, error, errorKind = null }: {
  summary: CustomerOperationalSummary | null; loading: boolean; error: string;
  errorKind?: CustomerSummaryErrorKind | null;
}) {
  const view = summary ?? emptyOperationalSummary;
  const latest = view.latestInteraction;
  const next = view.nextPlannedWork;
  const meeting = view.latestMeetingOutcome;
  const followUp = view.followUp;
  const errorMessage = errorKind === 'missing'
    ? 'Bu müşteri için operasyonel özet verisi bulunmuyor.'
    : errorKind === 'forbidden'
      ? 'Operasyonel özeti görüntüleme yetkiniz yok.'
      : error;
  return <section className="record-section operational-summary customer-detail-secondary" aria-labelledby="operational-summary-title">
    <div className="sr-only"><h2 id="operational-summary-title">Operasyonel özet</h2></div>
    {loading && <p className="muted-copy" aria-busy="true">Operasyonel özet yükleniyor…</p>}
    {!loading && error && (
      <p className={errorKind === 'missing' ? 'muted-copy' : 'form-error'}
        role={errorKind === 'missing' ? 'status' : 'alert'}>{errorMessage}</p>
    )}
    {!loading && !error && <>
      <section className="customer-detail-plan" aria-labelledby="customer-plan-title">
        <h3 id="customer-plan-title">Plan ve onay</h3>
        <dl className="record-facts customer-summary-facts">
          <div><dt>Sonraki planlı iş</dt><dd>{next
            ? <><Link to={paths.job(next.jobCardId)}>{next.title}</Link>
              <p>{jobTypeLabels[next.type]} · {jobCardStatusLabel(next.status)} · {formatSummaryDate(next.scheduledAt)}</p></>
            : 'Planlı iş yok'}</dd></div>
          <div><dt>Onay durumu</dt><dd>
            {view.pendingReview.waitingApprovalCount > 0 ? `Onay bekleyen iş (${view.pendingReview.waitingApprovalCount})` : 'Onay bekleyen iş yok'}
            {' · '}
            {view.pendingReview.revisionRequestedCount > 0 ? `Revizyon bekleyen iş (${view.pendingReview.revisionRequestedCount})` : 'Revizyon bekleyen iş yok'}
          </dd></div>
          <div><dt>Takip bağlantısı</dt><dd>{followUp
            ? <Link to={paths.job(followUp.jobCardId)}>{followUp.kind === 'FOLLOW_UP_JOB' ? 'Takip işini aç' : 'Kaynak işi aç'}</Link>
            : 'Aktif takip bağlantısı yok'}</dd></div>
        </dl>
      </section>
      <section className="customer-detail-latest" aria-labelledby="customer-latest-title">
        <h3 id="customer-latest-title">Son gelişmeler</h3>
        <dl className="record-facts customer-summary-facts">
          <div><dt>Son etkileşim</dt><dd>{latest
            ? <><Link to={paths.job(latest.jobCardId)}>{latest.title}</Link>
              <p>{jobTypeLabels[latest.type]} · {latest.assignee.name} · {formatSummaryDate(latest.completedAt)}</p></>
            : 'Tamamlanmış etkileşim yok'}</dd></div>
          <div><dt>Son görüşme sonucu</dt><dd>{meeting
            ? <><Link to={paths.job(meeting.jobCardId)}>{meetingOutcomeLabels[meeting.outcome]}</Link>
              <p>{meeting.meetingAt ? formatSummaryDate(meeting.meetingAt) : 'Görüşme tarihi yok'}{meeting.meetingSummary ? ` · ${meeting.meetingSummary}` : ''}</p></>
            : 'Tamamlanmış görüşme sonucu yok'}</dd></div>
        </dl>
      </section>
    </>}
  </section>;
}

function CustomerEditForm({ customer, staff, refreshStaff, pending, blocked, onSave, onCancel }: { customer: CustomerDetail; staff: StaffProfile[]; refreshStaff?: () => Promise<boolean>; pending: boolean; blocked: boolean; onSave: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void }) {
  // UI-GUARD-001 phase 5: keep the same form and guard mounted while folded.
  const form = useGuardedForm(pending, 'Müşteri bilgileri', { sameRecord: samePathname });
  // A disappearing option must never turn an unsaved reassignment into a clear.
  const [assignment, setAssignment] = useState(customer.assignedStaffUserId ?? '');
  const unverified = !!assignment && assignment !== customer.assignedStaffUserId
    && !staff.some(profile => profile.user.id === assignment);
  return <form ref={form.ref} className="record-form" onSubmit={event => {
    if (blocked || pending || unverified) event.preventDefault();
    else onSave(event);
  }}><label className="field-group" htmlFor="detail-customer-name">Müşteri adı<input id="detail-customer-name" name="name" defaultValue={customer.name} required disabled={pending} /></label>
    <label className="field-group" htmlFor="detail-customer-type">Müşteri türü<select id="detail-customer-type" name="customerType" defaultValue={customer.customerType} disabled={pending}>{Object.entries(customerTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <div className="customer-form-pair"><label className="field-group" htmlFor="detail-customer-tax">Vergi numarası<input id="detail-customer-tax" name="taxNumber" defaultValue={customer.taxNumber ?? ''} disabled={pending} /></label>
      {/* A plain field on purpose: the edit contract preserves historical free-text
          phones verbatim, so forcing every value through the create-time mask here
          would destroy values such as "santral 555". Canonical `+90…` values are
          shown in the user-facing format and the server re-canonicalizes them. */}
      <label className="field-group" htmlFor="detail-customer-phone">Telefon<PhoneInput mode="free" id="detail-customer-phone" name="phone" defaultValue={formatTrPhone(customer.phone)} disabled={pending} /></label></div>
    <label className="field-group" htmlFor="detail-customer-email">E-posta<input id="detail-customer-email" name="email" type="email" defaultValue={customer.email ?? ''} disabled={pending} /></label>
    <div className="customer-form-pair"><label className="field-group" htmlFor="detail-customer-city">Şehir<input id="detail-customer-city" name="city" defaultValue={customer.city ?? ''} disabled={pending} /></label>
      <label className="field-group" htmlFor="detail-customer-district">İlçe<input id="detail-customer-district" name="district" defaultValue={customer.district ?? ''} disabled={pending} /></label></div>
    <label className="field-group" htmlFor="detail-customer-address">Adres<textarea id="detail-customer-address" name="address" rows={3} defaultValue={customer.address ?? ''} disabled={pending} /></label>
    <label className="field-group" htmlFor="detail-customer-staff">Sorumlu personel<select id="detail-customer-staff" name="assignedStaffUserId" value={assignment}
      onChange={event => setAssignment(event.target.value)} disabled={pending}
      aria-describedby={unverified ? 'assignment-error' : undefined}><option value="">Atanmadı</option>
      {customer.assignedStaffUserId && !staff.some((profile) => profile.user.id === customer.assignedStaffUserId) && <option value={customer.assignedStaffUserId}>{customer.assignedStaffName ?? 'Mevcut sorumlu'}</option>}
      {unverified && <option value={assignment} disabled>Seçilen sorumlu doğrulanamadı</option>}
      {staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}</select></label>
    {unverified && <div className="form-error" role="alert" id="assignment-error">
      Seçiminiz korundu. Personel listesini yenileyin veya başka bir sorumlu seçin.
      {refreshStaff && <button type="button" className="secondary-button" disabled={pending}
        onClick={() => void refreshStaff()}>Personel listesini yenile</button>}
    </div>}
    <div className="form-actions"><button className="secondary-button" type="button" onClick={onCancel} disabled={pending}>Vazgeç</button>
      <button className="primary-button compact-button" type="submit" disabled={pending || blocked || unverified}>Bilgileri kaydet</button></div></form>;
}

export function CustomerDetailView({ customer, user, staff, onRoutineCreated, visitRevision = 0, refreshStaff, reloading, pending, error, notice, conflict = false, formRevision = 0, editOpen = false, onEditOpenChange = () => {}, editTriggerRef, historyStatus = 'all', historyPage = null, historyLoading = false, historyError = '', summary = null, summaryLoading = false, summaryError = '', summaryErrorKind = null, onHistoryStatusChange = () => {}, onHistoryPageChange = () => {}, errorRef, createContactButtonRef, deleteConfirmOpen = false, deletePending = false, deleteTriggerRef, onSave, onCreateContact, onOpenContact, onReloadCurrent, onRequestDelete = () => {}, onConfirmDelete = () => {}, onCancelDelete = () => {}, enrichmentScope = null, enrichmentEditing = false, enrichmentScopeError = '', enrichmentScopeLoading = false, onRetryEnrichmentScope = () => {}, enrichmentTriggerRef, onOpenEnrichment = () => {}, onCancelEnrichment = () => {}, onSaveEnrichment = (event) => event.preventDefault() }: {
  onRoutineCreated?: () => void;
  visitRevision?: number;
  refreshStaff?: () => Promise<boolean>;
  reloading?: boolean;
  customer: CustomerDetail; user: CurrentUser; staff: StaffProfile[]; pending: boolean; error: string; notice: string;
  conflict?: boolean; formRevision?: number; editOpen?: boolean; onEditOpenChange?: (open: boolean) => void;
  editTriggerRef?: RefObject<HTMLElement | null>;
  enrichmentScope?: CustomerEnrichmentScope | null; enrichmentEditing?: boolean;
  enrichmentScopeError?: string; enrichmentScopeLoading?: boolean; onRetryEnrichmentScope?: () => void;
  enrichmentTriggerRef?: RefObject<HTMLButtonElement | null>;
  onOpenEnrichment?: () => void; onCancelEnrichment?: () => void; onSaveEnrichment?: (event: FormEvent<HTMLFormElement>) => void;
  historyStatus?: CustomerHistoryStatus; historyPage?: Paginated<JobHistoryItem> | null; historyLoading?: boolean; historyError?: string;
  summary?: CustomerOperationalSummary | null; summaryLoading?: boolean; summaryError?: string;
  summaryErrorKind?: CustomerSummaryErrorKind | null;
  onHistoryStatusChange?: (status: CustomerHistoryStatus) => void; onHistoryPageChange?: (offset: number) => void;
  errorRef?: RefObject<HTMLDivElement | null>;
  createContactButtonRef?: RefObject<HTMLButtonElement | null>;
  deleteConfirmOpen?: boolean; deletePending?: boolean;
  deleteTriggerRef?: RefObject<HTMLButtonElement | null>;
  onSave: (event: FormEvent<HTMLFormElement>) => void; onCreateContact: () => void;
  onOpenContact?: (customerId: string, contactId: string) => void;
  onReloadCurrent?: () => void;
  onRequestDelete?: () => void; onConfirmDelete?: () => void; onCancelDelete?: () => void;
}) {
  // editOpen owns the editing session (including realtime version protection).
  // Folding only changes visibility. Cancel ends the session and discards the draft.
  const [editFolded, setEditFolded] = useState(false);
  const canManage = user.role !== 'STAFF';
  const canDelete = user.role === 'ADMIN' && customer.hasOperationHistory === false;
  const isReferenced = user.role === 'ADMIN' && customer.hasOperationHistory === true;
  return <main className="customer-detail" aria-busy={reloading} inert={reloading}>
    <PageHeader eyebrow="" fallbackTitle={customer.name} />
    <div className="record-status"><span>{customerStatusLabels[customer.status]}</span><span>{customerTypeLabels[customer.customerType]}</span></div>
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}{notice && <div className="success-message" role="status">{notice}</div>}
    {conflict && <div className="conflict-actions"><p>Sunucudaki güncel kaydı yüklediğinizde bu formdaki değişiklikler sıfırlanır.</p>
      <button className="secondary-button" type="button" disabled={pending} onClick={onReloadCurrent}>Güncel değerleri yükle</button></div>}
    <div className="customer-detail-layout">
      <section className="customer-detail-identity" aria-label="Müşteri kimliği">
        <CustomerIdentityFacts customer={customer} />
      </section>
      <OperationalSummarySection summary={summary} loading={summaryLoading} error={summaryError} errorKind={summaryErrorKind} />
      <div className="customer-detail-details-column">
        <section className="record-section customer-detail-general" aria-labelledby="general-title">
          <div className="section-heading"><h2 id="general-title">Genel bilgiler</h2></div>
          <CustomerGeneralDetails customer={customer} />
          {canManage && <details className="customer-edit-disclosure" open={editOpen && !editFolded}>
            <summary ref={editTriggerRef} aria-disabled={pending || undefined} onClick={(event) => {
              event.preventDefault();
              if (pending) return;
              if (editOpen) setEditFolded(!editFolded);
              else { setEditFolded(false); onEditOpenChange(true); }
            }}>{editOpen && editFolded ? 'Genel bilgileri düzenle · Devam et' : 'Genel bilgileri düzenle'}</summary>
            {editOpen && <CustomerEditForm key={`${customer.id}:${formRevision}`} customer={customer} staff={staff} refreshStaff={refreshStaff} pending={pending} blocked={conflict} onSave={onSave} onCancel={() => onEditOpenChange(false)} />}
          </details>}
        </section>
        {user.role === 'STAFF' && enrichmentScopeError && <div className="form-error" role="alert">{enrichmentScopeError}
          <button className="secondary-button" type="button" disabled={pending || enrichmentScopeLoading} onClick={onRetryEnrichmentScope}>Yetki kontrolünü tekrar dene</button></div>}
        {user.role === 'STAFF' && (enrichmentScope?.canEnrich || (enrichmentEditing && !!enrichmentScopeError)) && <section className="record-section customer-detail-enrichment" aria-labelledby="customer-enrichment-title">
          <h2 id="customer-enrichment-title">İletişim bilgilerini tamamla</h2>
          {enrichmentEditing ? <CustomerEnrichmentForm key={`${customer.id}:${formRevision}`} customer={customer} pending={pending} unavailable={!!enrichmentScopeError} blocked={conflict || enrichmentScopeLoading || !!enrichmentScopeError} onSave={onSaveEnrichment} onCancel={onCancelEnrichment} />
            : <button className="secondary-button" type="button" ref={enrichmentTriggerRef} disabled={pending || enrichmentScopeLoading} onClick={onOpenEnrichment}>Bilgileri tamamla</button>}
        </section>}
      </div>
      <div className="customer-detail-contacts">
        <ContactListView state={{ kind: 'ready', contacts: customer.contacts }} canManage={canManage || enrichmentScope?.canCreateContact === true} pending={pending || enrichmentScopeLoading} createButtonRef={createContactButtonRef}
          onRetry={() => {}} onCreate={onCreateContact} onOpenContact={onOpenContact} />
      </div>
      <div className="customer-detail-full">
        {onRoutineCreated && user.role === 'STAFF' && user.isActive && customer.status !== 'inactive'
          && customer.organizationId === user.organizationId && <CustomerFollowUps
            key={[user.organizationId, user.id, customer.id].join(':')} customer={customer} user={user}
            onCreated={onRoutineCreated} />}
        {onRoutineCreated && <IndependentRoutine customer={customer} user={user}
          staff={staff.map(profile => profile.user)} onCreated={onRoutineCreated} refreshStaff={refreshStaff} />}
        {user.isActive && user.organizationId === customer.organizationId && <CustomerVisitHistory
          key={[user.organizationId, user.id, user.role, customer.id].join(':')}
          user={user} customerId={customer.id} revision={visitRevision} />}
        <CustomerHistory customer={customer} status={historyStatus} page={historyPage} loading={historyLoading} error={historyError}
          onStatusChange={onHistoryStatusChange} onPageChange={onHistoryPageChange} />
        {canDelete && <section className="record-section record-commands" aria-labelledby="customer-delete-title">
          <h2 id="customer-delete-title">Kalıcı silme</h2>
          <p>Bu müşteri için operasyon geçmişi bulunmadığı için kalıcı olarak silinebilir.</p>
          <div><button ref={deleteTriggerRef} className="destructive-button" type="button" onClick={onRequestDelete} disabled={pending || deletePending}>Kalıcı olarak sil</button></div>
        </section>}
        {isReferenced && <section className="record-section" aria-labelledby="customer-delete-blocked-title">
          <h2 id="customer-delete-blocked-title">Kalıcı silme</h2>
          <p>Bu müşteri operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.</p>
        </section>}
      </div>
    </div>
    <ConfirmationAction
      open={deleteConfirmOpen && canDelete}
      title="Müşteri kalıcı olarak silinsin mi?"
      description={customerDeleteDescription(customer)}
      details={[`Müşteri: ${customer.name}`]}
      confirmLabel="Kalıcı olarak sil"
      pending={deletePending}
      pendingLabel="Siliniyor…"
      destructive
      onConfirm={onConfirmDelete}
      onCancel={onCancelDelete}
      returnFocusRef={deleteTriggerRef}
    />
  </main>;
}

type CustomerScope = { customerId: string; user: CurrentUser };

export function CustomerDetailScreen({ customerId, user }: CustomerScope) {
  const [attempt, setAttempt] = useState(0);
  const scope = [user.organizationId, user.id, user.role, user.isActive, customerId, attempt].join(':');
  return <CustomerSession key={scope} customerId={customerId} user={user} restart={() => setAttempt(n => n + 1)} />;
}

function CustomerSession({ customerId, user, restart }: CustomerScope & { restart: () => void }) {
  const [denied, setDenied] = useState(false);
  const staffGate = useRef(createRequestGate());
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate(); const setRouteRuntimeLabel = useSetRouteRuntimeLabel();
  const [visitRevision, setVisitRevision] = useState(0);
  const [customer, setCustomer] = useState<CustomerDetail | null>(null); const [staff, setStaff] = useState<StaffProfile[]>([]);
  useEffect(() => {
    setRouteRuntimeLabel(customer?.name);
  }, [setRouteRuntimeLabel, customer?.name]);
  const [enrichmentScope, setEnrichmentScope] = useState<CustomerEnrichmentScope | null>(null);
  const [enrichmentEditing, setEnrichmentEditing] = useState(false);
  const [enrichmentScopeError, setEnrichmentScopeError] = useState('');
  const [enrichmentScopeLoading, setEnrichmentScopeLoading] = useState(false);
  const enrichmentScopeGate = useRef(createRequestGate());
  const enrichmentTriggerRef = useRef<HTMLButtonElement>(null); const enrichmentInFlightRef = useRef(false);
  const enrichmentRestoreFocusRef = useRef(false);

  const [loading, setLoading] = useState(true); const [pending, setPending] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [conflict, setConflict] = useState(false); const [formRevision, setFormRevision] = useState(0); const [creatingContact, setCreatingContact] = useState(false); const [contactError, setContactError] = useState('');
  const editRequested = searchParams.get('edit') === '1';
  const [editOpen, setEditOpen] = useState(editRequested); const editTriggerRef = useRef<HTMLElement>(null); const editRestoreFocusRef = useRef(false);
  // Keep this form's save failure separate from page-level errors so cancelling
  // the editor discards only its own error.
  const [editError, setEditError] = useState('');
  // A new `?edit=1` request opens the editor. Closing it is local state and is
  // never re-derived from the URL, so stale search parameters cannot reopen it.
  useEffect(() => { if (editRequested) setEditOpen(true); }, [editRequested]);
  useEffect(() => {
    if (!loading && !editOpen && editRestoreFocusRef.current && editTriggerRef.current) {
      editRestoreFocusRef.current = false; editTriggerRef.current.focus();
    }
  }, [editOpen, loading]);
  const draftSnapshot = useRef({ customer, editing: editOpen || enrichmentEditing || creatingContact });
  draftSnapshot.current = { customer, editing: editOpen || enrichmentEditing || creatingContact };
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false); const [deletePending, setDeletePending] = useState(false);
  const [historyStatus, setHistoryStatus] = useState<CustomerHistoryStatus>('all'); const [historyPage, setHistoryPage] = useState<Paginated<JobHistoryItem> | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true); const [historyError, setHistoryError] = useState('');
  const [summary, setSummary] = useState<CustomerOperationalSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true); const [summaryError, setSummaryError] = useState('');
  const [summaryErrorKind, setSummaryErrorKind] = useState<CustomerSummaryErrorKind | null>(null);
  const errorRef = useRef<HTMLDivElement>(null); const createContactButtonRef = useRef<HTMLButtonElement>(null); const deleteTriggerRef = useRef<HTMLButtonElement>(null); const deleteInFlightRef = useRef(false); const requestGate = useRef(createRequestGate()); const historyGate = useRef(createRequestGate()); const summaryGate = useRef(createRequestGate());
  useEffect(() => {
    if (enrichmentRestoreFocusRef.current && !enrichmentEditing && !pending && enrichmentTriggerRef.current) {
      enrichmentRestoreFocusRef.current = false;
      enrichmentTriggerRef.current.focus();
    }
  }, [enrichmentEditing, pending]);
  async function loadEnrichmentScope() {
    if (user.role !== 'STAFF' || enrichmentInFlightRef.current) return;
    const generation = enrichmentScopeGate.current.next(); setEnrichmentScopeLoading(true);
    try {
      const scope = await getCustomerEnrichmentScope(customerId);
      if (!enrichmentScopeGate.current.isCurrent(generation)) return;
      setEnrichmentScope(scope); setEnrichmentScopeError('');
      if (!scope.canEnrich) setEnrichmentEditing(false);
      if (!scope.canCreateContact) setCreatingContact(false);
    } catch {
      if (!enrichmentScopeGate.current.isCurrent(generation)) return;
      setEnrichmentScope(null);
      setEnrichmentScopeError('Düzenleme yetkisi doğrulanamadı. Müşteri bilgileri salt okunur gösteriliyor.');
    } finally {
      if (enrichmentScopeGate.current.isCurrent(generation)) setEnrichmentScopeLoading(false);
    }
  }
  const [staffError, setStaffError] = useState(false);
  const refreshStaff = useCallback(async () => {
    const generation = staffGate.current.next();
    try {
      const profiles = user.role === 'STAFF' ? [] : await listStaff('active');
      if (!staffGate.current.isCurrent(generation)) return false;
      setStaffError(false);
      setStaff(profiles);
      return true;
    } catch {
      if (staffGate.current.isCurrent(generation)) {
        setStaff([]);
        setStaffError(true);
      }
      return false;
    }
  }, [user.role]);

  async function load(reason: 'reload' | 'realtime' | 'routine' = 'reload') {
    const saving = pending || enrichmentInFlightRef.current || deleteInFlightRef.current;
    if (denied || (reason === 'realtime' && saving)) return;
    const background = reason !== 'reload';
    // Only routine completion needs an access verdict during a pending save.
    // Do not supersede the mutation or replace its draft with the read result.
    const accessOnly = reason === 'routine' && saving;
    const generation = accessOnly ? requestGate.current.current() : requestGate.current.next();
    if (!background) {
      setLoading(true); setError(''); setEditError(''); setNotice(''); setDeleteConfirmOpen(false); setEnrichmentScope(null); setEnrichmentEditing(false); setCreatingContact(false); setContactError('');
    }
    if (!accessOnly) void loadEnrichmentScope();
    const profiles = !accessOnly && refreshStaff();
    try {
      const record = await getCustomer(customerId);
      if (accessOnly) return;
      await profiles;
      if (!requestGate.current.isCurrent(generation)) return;
      if (!background) setConflict(false);
      const draft = draftSnapshot.current;
      if (background && draft.customer && draft.editing) {
        if (record.version !== draft.customer.version) {
          setConflict(true); setError('Müşteri bilgileri değişti. Taslağınız korundu; kaydetmeden önce güncel değerleri yükleyin.');
        } else setCustomer(record);
      } else setCustomer(record);
      if (!background) setFormRevision((revision) => revision + 1);
    } catch (caught) {
      // Only a customer read can revoke the whole page. Recovery starts a new
      // session so neither late reads nor a late receipt can restore old data.
      if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) {
        requestGate.current.next();
        setCustomer(null);
        setDenied(true);
      } else if (!accessOnly && requestGate.current.isCurrent(generation)) {
        setError(caught instanceof Error ? caught.message : 'Müşteri yüklenemedi.');
      }
    } finally {
      if (!accessOnly && requestGate.current.isCurrent(generation)) setLoading(false);
    }
  }
  async function loadHistory(status: CustomerHistoryStatus = historyStatus, offset = 0) {
    const generation = historyGate.current.next(); setHistoryLoading(true); setHistoryError('');
    try {
      const result = await listCustomerJobs(customerId, { status, limit: 20, offset });
      if (!historyGate.current.isCurrent(generation)) return;
      setHistoryPage(result);
    } catch (caught) {
      if (historyGate.current.isCurrent(generation)) setHistoryError(caught instanceof Error ? caught.message : 'İş geçmişi yüklenemedi.');
    } finally {
      if (historyGate.current.isCurrent(generation)) setHistoryLoading(false);
    }
  }
  async function loadSummary() {
    const generation = summaryGate.current.next(); setSummaryLoading(true); setSummaryError(''); setSummaryErrorKind(null);
    try {
      const result = await getCustomerOperationalSummary(customerId);
      if (!summaryGate.current.isCurrent(generation)) return;
      setSummary(result);
    } catch (caught) {
      if (!summaryGate.current.isCurrent(generation)) return;
      const forbidden = caught instanceof ApiError
        && (caught.status === 401 || caught.status === 403 || ['FORBIDDEN', 'UNAUTHORIZED'].includes(caught.code));
      // A missing resource or unavailable history port is a failed read.
      setSummaryErrorKind(forbidden ? 'forbidden' : 'error');
      setSummaryError(caught instanceof Error ? caught.message : 'Operasyonel özet yüklenemedi.');
    } finally {
      if (summaryGate.current.isCurrent(generation)) setSummaryLoading(false);
    }
  }
  useEffect(() => { void load(); return () => { requestGate.current.next(); enrichmentScopeGate.current.next(); }; }, [customerId, user.role]);
  useEffect(() => { void loadHistory(historyStatus, 0); return () => { historyGate.current.next(); }; }, [customerId, historyStatus]);
  useEffect(() => { void loadSummary(); return () => { summaryGate.current.next(); }; }, [customerId]);
  useRealtimeInvalidation([`customer-detail:${customerId}`], () => {
    setVisitRevision(n => n + 1);
    void load('realtime');
    void loadHistory(historyStatus, historyPage?.offset ?? 0);
    void loadSummary();
  });
  useEffect(() => { if (error || editError) errorRef.current?.focus(); }, [error, editError]);
  if (denied) return <main className="customer-detail"><ResultState status="error" title="Müşteriye erişilemiyor"
    description="Bu müşteri için erişim doğrulanamadı." headingLevel={1}
    action={<button className="secondary-button" onClick={restart}>Tekrar dene</button>} /></main>;
  if (loading && !customer) return <main className="customer-detail" aria-busy="true"><h1>Müşteri detayı yükleniyor</h1></main>;
  if (!customer) return <main className="customer-detail"><ResultState status="error" title="Müşteri yüklenemedi" description={error} headingLevel={1} action={<button className="secondary-button" onClick={() => void load()}>Tekrar dene</button>} /></main>;
  async function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (conflict) return;
    const generation = requestGate.current.current(); setPending(true); setError(''); setEditError(''); setNotice('');
    try {
      const updated = await updateCustomer(customerId, customerFieldsFromFormData(new FormData(event.currentTarget), customer!.version));
      if (!requestGate.current.isCurrent(generation)) return;
      setCustomer(mergeCustomerDetailUpdate(customer!, updated, staff)); setFormRevision((revision) => revision + 1); setNotice('Müşteri bilgileri güncellendi.');
    } catch (caught) {
      if (!requestGate.current.isCurrent(generation)) return;
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') setConflict(true);
      setEditError(customerMutationErrorMessage(caught));
    } finally { if (requestGate.current.isCurrent(generation)) setPending(false); }
  }
  function cancelEnrichment() {
    if (pending || enrichmentInFlightRef.current) return;
    enrichmentRestoreFocusRef.current = true; setEnrichmentEditing(false); setError('');
  }
  function changeEditOpen(open: boolean) {
    if (open) { setEditOpen(true); setEditError(''); return; }
    if (pending) return;
    // Discard this form's failed-save error with the draft. Page-level errors
    // from other operations are left untouched.
    setEditError('');
    editRestoreFocusRef.current = true; setEditOpen(false);
    if (editRequested) {
      const next = new URLSearchParams(searchParams);
      next.delete('edit');
      setSearchParams(next, { replace: true });
    }
    // A conflicted form is blocked on stale values. Cancelling discards the
    // draft, so load the authoritative record rather than keep stale facts.
    if (conflict) void load();
  }
  async function saveEnrichment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer || !enrichmentScope?.canEnrich || enrichmentScopeLoading || pending || conflict || enrichmentInFlightRef.current) return;
    const input = enrichmentFieldsFromFormData(new FormData(event.currentTarget), customer.version);
    const generation = requestGate.current.next(); enrichmentInFlightRef.current = true;
    setPending(true); setError(''); setNotice('');
    try {
      const updated = await enrichCustomer(customerId, input);
      if (!requestGate.current.isCurrent(generation)) return;
      enrichmentRestoreFocusRef.current = true;
      setCustomer(mergeCustomerDetailUpdate(customer, updated, staff)); setEnrichmentEditing(false);
      setNotice('İletişim bilgileri güncellendi.');
    } catch (caught) {
      if (!requestGate.current.isCurrent(generation)) return;
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') setConflict(true);
      if (caught instanceof ApiError && ['FORBIDDEN', 'CUSTOMER_NOT_FOUND'].includes(caught.code)) {
        setEnrichmentScope({ canEnrich: false, canCreateContact: false }); setEnrichmentEditing(false);
      }
      setError(customerMutationErrorMessage(caught));
    } finally {
      enrichmentInFlightRef.current = false;
      if (requestGate.current.isCurrent(generation)) setPending(false);
    }
  }

  async function createContactRecord(event: FormEvent<HTMLFormElement>) { event.preventDefault();
    if (pending || conflict || enrichmentInFlightRef.current || !customer) return;
    if (user.role === 'STAFF' && (enrichmentScopeLoading || !enrichmentScope?.canCreateContact)) return;
    enrichmentInFlightRef.current = true; setPending(true); setContactError('');
    const generation = requestGate.current.next(); setNotice('');
    try {
      const data = new FormData(event.currentTarget);
      const scoped = user.role === 'STAFF' ? await createEnrichmentContact(customerId, contactFieldsFromFormData(data, customer.version)) : null;
      const created = scoped?.contact ?? await addContact(customerId, data);
      if (!requestGate.current.isCurrent(generation)) return;
      setCustomer({ ...customer!, ...(scoped?.customer ?? {}), contacts: [...customer!.contacts.map((contact) => created.isPrimary ? { ...contact, isPrimary: false } : contact), created], primaryContact: created.isPrimary ? { id: created.id, name: created.name, title: created.title } : customer!.primaryContact }); setCreatingContact(false); setNotice('İlgili kişi eklendi.'); window.setTimeout(() => createContactButtonRef.current?.focus(), 0);
    } catch (caught) {
      if (requestGate.current.isCurrent(generation)) {
        if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') { setConflict(true); setError(customerMutationErrorMessage(caught)); }
        if (caught instanceof ApiError && ['FORBIDDEN','CUSTOMER_NOT_FOUND'].includes(caught.code)) { setEnrichmentScope({canEnrich:false,canCreateContact:false}); setCreatingContact(false); setError(customerMutationErrorMessage(caught)); }
        setContactError(caught instanceof Error ? caught.message : 'İlgili kişi eklenemedi.');
      }
    } finally { enrichmentInFlightRef.current = false; if (requestGate.current.isCurrent(generation)) setPending(false); }
  }
  async function deleteCurrentCustomer() {
    if (!customer || deletePending || deleteInFlightRef.current) return;
    deleteInFlightRef.current = true;
    const target = customer;
    setDeletePending(true); setError(''); setNotice('');
    try {
      await deleteCustomer(customerId, target.version);
      const message = `${target.name} kalıcı olarak silindi.`;
      setDeleteConfirmOpen(false); setNotice(message);
      // The record is gone; an open edit draft of it has nothing left to protect.
      navigate(paths.customers, { state: bypassUnsavedChanges({ customerNotice: message }) });
    } catch (caught) {
      const isHistoryConflict = caught instanceof ApiError && caught.code === 'CUSTOMER_HAS_OPERATION_HISTORY';
      const isVersionConflict = caught instanceof ApiError && caught.code === 'VERSION_CONFLICT';
      const message = isHistoryConflict
        ? 'Bu müşteri operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.'
        : customerMutationErrorMessage(caught);
      setDeleteConfirmOpen(false);
      if (isHistoryConflict || isVersionConflict) {
        await load();
        setError(message);
      } else {
        setError(message);
      }
    } finally {
      deleteInFlightRef.current = false;
      setDeletePending(false);
    }
  }
  return <><CustomerDetailView customer={customer} user={user} staff={staff} refreshStaff={refreshStaff} reloading={loading} pending={pending || loading} error={error || editError || (staffError ? 'Personel listesi yüklenemedi.' : '')} notice={notice} conflict={conflict} formRevision={formRevision}
    visitRevision={visitRevision} onRoutineCreated={() => { setVisitRevision(n => n + 1); void load('routine'); void loadHistory(historyStatus, 0); void loadSummary(); }}
    editOpen={editOpen} onEditOpenChange={changeEditOpen} editTriggerRef={editTriggerRef}
    historyStatus={historyStatus} historyPage={historyPage} historyLoading={historyLoading} historyError={historyError}
    summary={summary} summaryLoading={summaryLoading} summaryError={summaryError} summaryErrorKind={summaryErrorKind}
    onHistoryStatusChange={(next) => { setHistoryStatus(next); setHistoryPage(null); }} onHistoryPageChange={(offset) => { void loadHistory(historyStatus, offset); }}
    errorRef={errorRef} createContactButtonRef={createContactButtonRef}
    enrichmentScope={enrichmentScope} enrichmentEditing={enrichmentEditing} enrichmentScopeError={enrichmentScopeError} enrichmentScopeLoading={enrichmentScopeLoading} onRetryEnrichmentScope={() => void loadEnrichmentScope()} enrichmentTriggerRef={enrichmentTriggerRef}
    onOpenEnrichment={() => { setError(''); setNotice(''); setEnrichmentEditing(true); }} onCancelEnrichment={cancelEnrichment} onSaveEnrichment={(event) => void saveEnrichment(event)}
    onSave={(event) => void save(event)} onCreateContact={() => setCreatingContact(true)}
    onOpenContact={(customerIdValue, contactIdValue) => navigate(paths.contact(customerIdValue, contactIdValue))}
    onReloadCurrent={() => void load()} deleteConfirmOpen={deleteConfirmOpen} deletePending={deletePending} deleteTriggerRef={deleteTriggerRef}
    onRequestDelete={() => { setError(''); setNotice(''); setDeleteConfirmOpen(true); }} onConfirmDelete={() => void deleteCurrentCustomer()}
    onCancelDelete={() => { if (!deletePending) setDeleteConfirmOpen(false); }} />
    {creatingContact && (user.role !== 'STAFF' || enrichmentScope?.canCreateContact || !!enrichmentScopeError) && <div className="customer-detail"><ContactCreateForm pending={pending} unavailable={!!enrichmentScopeError} blocked={conflict || enrichmentScopeLoading} error={contactError} onCancel={() => { setCreatingContact(false); window.setTimeout(() => createContactButtonRef.current?.focus(), 0); }} onSubmit={(event) => void createContactRecord(event)} /></div>}</>;
}
