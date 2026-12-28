import { viewerKey } from './services/viewer-key';
import { customerFiltersFromParams } from './customer-search';
import {
  startTransition, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type MouseEvent, type RefObject,
} from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { buildContextState, type ContextReturnState } from './shell/context-return';
import { duplicateCustomersTitle } from './shell/route-identity';
import { paths } from './paths';
import { ApiError, type CurrentUser } from './services/api';
import {
  createContact, createCustomer, customerStatusLabels, customerTypeLabels,
  listCustomers, type ContactFields,
  type CreateCustomerInput, type CustomerFilters,
  type Customer,
  type CustomerSummary, type CustomerType,
} from './services/crm-api';
import { listStaff, type StaffProfile } from './services/people-api';
import { createRequestGate } from './services/request-gate';
import { PageHeader } from './ui/PageHeader';
import { PhoneInput } from './ui/PhoneInput';
import { isTrPhoneMaskComplete, missingLocalPhoneDigits } from './ui/phone';
import { LoadingSkeleton } from './ui/antd/LoadingSkeleton';
import { EmptyState } from './ui/antd/EmptyState';
import { SessionReadError } from './ui/SessionReadError';
import { ResultState } from './ui/antd/ResultState';
import { isInteractiveTarget } from './ui/clickable-card';
import { useListQuery } from './ui/live-search';
import { AppliedFilters, FilterDraftNote, ListSearch, type AppliedFilter } from './ui/ListFilters';
import { FilterSheet } from './ui/FilterSheet';
import { SignalGlyph } from './ui/signal-icons';
import { useNarrowShell } from './ui/useResponsive';
import { DEFAULT_LIST_PAGE_SIZE, lastListPageOffset, normalizeListOffset } from './ui/pagination';
import { ServoraListPagination } from './ui/antd/ServoraPagination';
import { useRegisterPageCreateAction } from './shell/page-create-action';
import { useUnsavedChanges } from './navigation/unsaved-changes';
import { useFormChanges } from './navigation/form-changes';

export { customerFiltersFromParams };
export { createRequestGate, createTemporaryReferenceBuffer } from './services/request-gate';

export type CustomerFilterValues = Partial<CustomerFilters>;
export const CUSTOMER_PAGE_SIZE = DEFAULT_LIST_PAGE_SIZE;
export type CustomerListState =
  | { kind: 'loading' }
  | { kind: 'ready'; customers: CustomerSummary[]; total?: number; offset?: number }
  | { kind: 'error'; message: string; retryable: boolean; forbidden?: boolean };

function customerCriteria(filters: CustomerFilterValues, staff: StaffProfile[]) {
  const assigned = staff.find(profile => profile.user.id === filters.assignedStaffUserId);
  return [
    { key: 'status', label: 'Durum', value: filters.status && customerStatusLabels[filters.status] },
    { key: 'customerType', label: 'Müşteri türü', value: filters.customerType && customerTypeLabels[filters.customerType] },
    { key: 'city', label: 'Şehir', value: filters.city },
    { key: 'assignedStaffUserId', label: 'Sorumlu', value: filters.assignedStaffUserId && !filters.unassigned
      ? assigned?.user.name ?? 'Sorumlu seçili' : undefined },
    { key: 'unassigned', label: 'Atama', value: filters.unassigned ? 'Atanmamış' : undefined },
  ].filter((item): item is Omit<AppliedFilter, 'remove'> => Boolean(item.value));
}

export function countActiveCustomerFilters(filters: CustomerFilterValues): number {
  return customerCriteria(filters, []).length;
}

type CustomerDraft = {
  q: string;
  status: string;
  customerType: string;
  city: string;
  assignedStaffUserId: string;
  unassigned: boolean;
};

function draftFromFilters(filters: CustomerFilterValues): CustomerDraft {
  return {
    q: filters.q ?? '',
    status: filters.status ?? '',
    customerType: filters.customerType ?? '',
    city: filters.city ?? '',
    assignedStaffUserId: filters.assignedStaffUserId ?? '',
    unassigned: filters.unassigned ?? false,
  };
}

type StaffOptionsState = 'loading' | 'ready' | 'failed' | 'retrying' | 'denied';

function CustomerFiltersView({ filters, staff, options, retryStaff, onChange, onApplyMany, onSearchEnter, searching }: {
  options: StaffOptionsState;
  retryStaff?: () => void;
  filters: CustomerFilterValues;
  staff: StaffProfile[];
  onSearchEnter: () => void;
  searching: boolean;
  onChange: (name: string, value: string | boolean) => void;
  onApplyMany?: (next: CustomerDraft) => void;
}) {
  const narrow = useNarrowShell();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState(() => draftFromFilters(filters));
  const criteria = customerCriteria(filters, staff);
  const selectedId = narrow ? draft.assignedStaffUserId : filters.assignedStaffUserId;
  const missingSelection = selectedId && !staff.some(p => p.user.id === selectedId);
  const staffPending = options === 'loading' || options === 'retrying';
  const staffUnavailable = options !== 'ready';
  const retryFocused = useRef(false);
  const showWarning = options === 'denied' || options === 'failed' || options === 'retrying';
  const warning = showWarning && <div className="customer-options-warning">
    <div role="status">
      <strong>{options === 'denied' ? 'Sorumlu filtresine erişiminiz yok'
        : 'Sorumlu personel listesi alınamadı'}</strong>
      <p>{options === 'retrying' ? 'Personel listesi yenileniyor…'
        : filters.assignedStaffUserId ? 'Seçili sorumlu filtresi korunuyor.' : 'Diğer filtreleri kullanabilirsiniz.'}</p>
    </div>
    {retryStaff && options !== 'denied' && <button type="button" className="secondary-button" onFocus={() => { retryFocused.current = true; }}
      onBlur={() => { retryFocused.current = false; }}
      aria-disabled={staffPending} onClick={() => { if (!staffPending) retryStaff(); }}>Personel listesini yenile</button>}
  </div>;
  // When the action disappears, move only the focus it still owns.
  useLayoutEffect(() => {
    if (!retryFocused.current || options === 'retrying' || options === 'failed') return;
    retryFocused.current = false;
    if (document.activeElement !== document.body) return;
    const field = document.getElementById('customer-staff') as HTMLSelectElement | null;
    (narrow ? trigger.current : field && !field.disabled ? field : desktopStatus.current)?.focus();
  }, [options, narrow]);
  const activeCount = criteria.length;
  const hasAnyFilter = Boolean(filters.q || activeCount);
  const trigger = useRef<HTMLButtonElement>(null);
  const desktopStatus = useRef<HTMLSelectElement>(null);
  const search = <div className="field-group"><label htmlFor="customer-search">Müşteri ara</label>
    <ListSearch id="customer-search" onEnter={onSearchEnter} busy={searching} value={filters.q ?? ''} onChange={value => onChange('q', value)}
      onClear={() => onChange('q', '')} /></div>;
  const applied = <AppliedFilters fallback={narrow ? trigger : desktopStatus} onMore={narrow ? openSheet : undefined}
    items={criteria.map(item => ({ ...item, remove: () => onChange(item.key, item.key === 'unassigned' ? false : '') }))} />;

  function changeNote(key: keyof CustomerDraft) {
    if (!narrow || draft[key] === draftFromFilters(filters)[key]) return null;
    return <FilterDraftNote applied={criteria.find(item => item.key === key)?.value ?? 'filtre yok'} />;
  }

  useEffect(() => {
    setDraft(draftFromFilters(filters));
  }, [filters.q, filters.status, filters.customerType, filters.city, filters.assignedStaffUserId, filters.unassigned]);

  function openSheet() {
    setDraft(draftFromFilters(filters));
    setSheetOpen(true);
  }

  function dismissSheet() {
    setDraft(draftFromFilters(filters));
    setSheetOpen(false);
  }

  function applySheet() {
    startTransition(() => {
      onApplyMany?.(draft);
      setSheetOpen(false);
    });
  }

  function clearSheet() {
    const cleared: CustomerDraft = {
      q: '', status: '', customerType: '', city: '', assignedStaffUserId: '', unassigned: false,
    };
    setDraft(cleared);
    startTransition(() => {
      onApplyMany?.(cleared);
      setSheetOpen(false);
    });
  }

  const filterFields = (prefix: string) => (
    <>
      <label className="field-group" htmlFor={`${prefix}-status`}><span id={`${prefix}-status-label`}>Durum</span>
        {changeNote('status')}
        <select ref={desktopStatus} id={`${prefix}-status`} aria-labelledby={`${prefix}-status-label`} value={narrow ? draft.status : (filters.status ?? '')}
          onChange={(event) => (narrow
            ? setDraft({ ...draft, status: event.target.value })
            : onChange('status', event.target.value))}>
          <option value="">Aktif ve aday</option><option value="active">Yalnız aktif</option><option value="prospect">Yalnız aday</option>
        </select>
      </label>
      <label className="field-group" htmlFor={`${prefix}-type`}><span id={`${prefix}-type-label`}>Müşteri türü</span>
        {changeNote('customerType')}
        <select id={`${prefix}-type`} aria-labelledby={`${prefix}-type-label`} value={narrow ? draft.customerType : (filters.customerType ?? '')}
          onChange={(event) => (narrow
            ? setDraft({ ...draft, customerType: event.target.value })
            : onChange('customerType', event.target.value))}>
          <option value="">Tümü</option>{Object.entries(customerTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="field-group" htmlFor={`${prefix}-city`}><span id={`${prefix}-city-label`}>Şehir</span>
        {changeNote('city')}
        <input id={`${prefix}-city`} aria-labelledby={`${prefix}-city-label`} value={narrow ? draft.city : (filters.city ?? '')}
          onChange={(event) => (narrow
            ? setDraft({ ...draft, city: event.target.value })
            : onChange('city', event.target.value))} />
      </label>
      <label className="field-group" htmlFor={`${prefix}-staff`}><span id={`${prefix}-staff-label`}>Sorumlu personel</span>
        {changeNote('assignedStaffUserId')}
        <select id={`${prefix}-staff`} aria-labelledby={`${prefix}-staff-label`}
          value={narrow ? draft.assignedStaffUserId : (filters.assignedStaffUserId ?? '')}
          disabled={staffUnavailable || (narrow ? draft.unassigned : filters.unassigned)}
          onChange={(event) => (narrow
            ? setDraft({ ...draft, assignedStaffUserId: event.target.value })
            : onChange('assignedStaffUserId', event.target.value))}>
          <option value="">{staffPending ? 'Yükleniyor…' : staffUnavailable ? 'Kullanılamıyor' : 'Tümü'}</option>
          {missingSelection && <option value={selectedId}>Sorumlu seçili</option>}
          {staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}
        </select>
      </label>
      <div className="customer-filter-actions">
        <label className="customer-check" htmlFor={`${prefix}-unassigned`}>
          <input id={`${prefix}-unassigned`} aria-labelledby={`${prefix}-unassigned-label`} type="checkbox"
            checked={narrow ? draft.unassigned : (filters.unassigned ?? false)}
            onChange={(event) => (narrow
              ? setDraft({
                ...draft,
                unassigned: event.target.checked,
                assignedStaffUserId: event.target.checked ? '' : draft.assignedStaffUserId,
              })
              : onChange('unassigned', event.target.checked))} />
          <span><span id={`${prefix}-unassigned-label`}>Atanmamış müşteriler</span> {changeNote('unassigned')}</span>
        </label>
        {!narrow && applied}
        {!narrow && hasAnyFilter && onApplyMany && (
          <button type="button" className="secondary-button compact-button" onClick={() => {
            desktopStatus.current?.focus();
            clearSheet();
          }}>Tümünü temizle</button>
        )}
      </div>
    </>
  );


  if (narrow) {
    return (
      <div className="filter-region">
      <div className="customer-filters customer-filters--compact surface-flat">
        <form className="customer-filter-compact-bar" role="search" onSubmit={(event) => event.preventDefault()}>
          {search}
          <button
            ref={trigger}
            type="button"
            className="secondary-button filter-sheet-trigger"
            aria-expanded={sheetOpen}
            aria-label={activeCount > 0 ? `Filtreler, ${activeCount} etkin` : 'Filtreler'}
            title={activeCount > 0 ? `Filtreler, ${activeCount} etkin` : 'Filtreler'}
            data-filter-count={activeCount}
            onClick={openSheet}
          >
            <SignalGlyph name="filter" size={18} />
            {activeCount > 0 && (
              <span className="filter-sheet-trigger-count" aria-hidden="true" data-filter-badge="true">
                {activeCount}
              </span>
            )}
          </button>
        </form>
        {applied}
        <FilterSheet
          open={sheetOpen}
          title="Müşteri filtreleri"
          onDismiss={dismissSheet}
          onApply={applySheet}
          onClear={clearSheet}
          clearLabel="Tümünü temizle"
          hideClear={!hasAnyFilter}
          returnFocusRef={trigger}
        >
          {filterFields('customer-sheet')}
        </FilterSheet>
      </div>
      {warning}
      </div>
    );
  }


  return <div className="filter-region"><form className="customer-filters surface-flat" role="search" onSubmit={(event) => event.preventDefault()}>
    {search}
    {filterFields('customer')}
  </form>{warning}</div>;
}

function openCardIfEmpty(
  event: MouseEvent<HTMLElement>,
  open: ((id: string) => void) | undefined,
  id: string,
) {
  if (!open || isInteractiveTarget(event.target)) return;
  open(id);
}

export function CustomerListView({ state, user, hasFilters, onRetry, onCreate, filters, staff = [], options = 'ready', retryStaff, onSearchEnter, onFilterChange, onApplyFilters, onOpenCustomer, onPageChange, detailState, feedback = '' }: {
  state: CustomerListState;
  user: CurrentUser;
  hasFilters: boolean;
  onRetry: () => void;
  onCreate: () => void;
  filters?: CustomerFilterValues;
  staff?: StaffProfile[];
  options?: StaffOptionsState;
  retryStaff?: () => void;
  onSearchEnter?: () => void;
  onFilterChange?: (name: string, value: string | boolean) => void;
  onApplyFilters?: (next: CustomerDraft) => void;
  onOpenCustomer?: (customerId: string) => void;
  detailState?: ContextReturnState | null;
  onPageChange?: (offset: number) => void;
  feedback?: string;
}) {
  const canManage = user.role !== 'STAFF';
  const forbidden = state.kind === 'error' && state.forbidden;
  useRegisterPageCreateAction(forbidden ? null : { label: 'Yeni müşteri', run: () => onCreate() });
  if (forbidden) return <main className="workspace customer-workspace">
    <PageHeader fallbackTitle="Müşteriler" />
    <ResultState status="403" title="Bu alana erişim yetkiniz yok"
      description={<span className="text-muted">Müşteri listesine erişim için yöneticinizle görüşün.</span>}
      action={user.capabilities?.overviewDashboard
        ? <Link className="secondary-button" to={paths.overview}>Genel Bakış’a dön</Link> : undefined} />
  </main>;
  const total = state.kind === 'ready' ? (state.total ?? state.customers.length) : 0;
  const offset = state.kind === 'ready' ? (state.offset ?? 0) : 0;

  return <main className="workspace customer-workspace">
    <PageHeader fallbackTitle="Müşteriler"
      actions={<>{canManage && user.capabilities?.duplicateCustomerComparison === true && <Link className="secondary-button" to={paths.duplicateCustomers}>{duplicateCustomersTitle}</Link>}<button className="primary-button compact-button page-create-action" type="button" onClick={onCreate}>Yeni müşteri</button></>}
    />
    {filters && onFilterChange && <CustomerFiltersView filters={filters} staff={staff} options={options} retryStaff={retryStaff} searching={state.kind === 'loading'} onSearchEnter={onSearchEnter ?? (() => {})}
      onChange={onFilterChange} onApplyMany={onApplyFilters} />}
    {feedback && <div className="success-message" role="status" aria-live="polite">{feedback}</div>}
    {state.kind === 'loading' && <LoadingSkeleton title="Müşteriler yükleniyor" rows={3} />}
    {state.kind === 'error' && <ResultState status="error" title="Müşteriler yüklenemedi" description={state.message}
      action={state.retryable ? <button className="secondary-button" type="button" onClick={onRetry}>Tekrar dene</button> : undefined}
    />}
    {state.kind === 'ready' && state.customers.length === 0 && <EmptyState
      title={filters?.q ? `“${filters.q}” için sonuç yok` : hasFilters ? 'Filtrelere uygun müşteri bulunamadı' : 'Aktif veya aday müşteri yok'}
      description={hasFilters ? 'Filtreleri değiştirerek yeniden deneyin.' : 'Yeni bir kayıt için “Yeni müşteri”yi seçin.'}
      action={filters?.q && onFilterChange ? (
        <button type="button" className="secondary-button" onClick={() => {
          document.getElementById('customer-search')?.focus();
          onFilterChange('q', '');
        }}>Aramayı temizle</button>
      ) : hasFilters && onApplyFilters ? (
        <button
          type="button"
          className="secondary-button"
          onClick={() => onApplyFilters({
            q: '', status: '', customerType: '', city: '', assignedStaffUserId: '', unassigned: false,
          })}
        >
          Filtreleri temizle
        </button>
      ) : undefined}
    />}
    {state.kind === 'ready' && state.customers.length > 0 && <ul className="customer-list">{state.customers.map((customer) => <li key={customer.id}>
      <article className="customer-row customer-list-card" data-customer-id={customer.id}
        onClick={(event) => openCardIfEmpty(event, onOpenCustomer, customer.id)}>
        <div className="customer-identity">
          <h2><Link className="customer-title-link" to={paths.customer(customer.id)} state={detailState}>{customer.name}</Link></h2>
          <div className="customer-signals">
            <span className="status" data-status={customer.status}>{customerStatusLabels[customer.status]}</span>
            <span>{customerTypeLabels[customer.customerType]}</span>
            <span className="customer-location">{[customer.city, customer.district].filter(Boolean).join(', ') || 'Konum belirtilmedi'}</span>
          </div>
        </div>
        <dl className="customer-facts">
          <div><dt>Sorumlu personel</dt><dd>{customer.assignedStaffName || <span className="text-muted">Atanmadı</span>}</dd></div>
          <div><dt>Birincil kişi</dt><dd>{customer.primaryContact?.name || <span className="text-muted">Belirlenmedi</span>}</dd></div>
        </dl>
      </article></li>)}</ul>}
    {state.kind === 'ready' && total > CUSTOMER_PAGE_SIZE && state.customers.length > 0 && (
      <div className="customer-pagination">
        <ServoraListPagination label="Müşteri listesi sayfaları" itemName="müşteri"
          total={total} offset={offset} pageSize={CUSTOMER_PAGE_SIZE}
          onOffsetChange={(nextOffset) => onPageChange?.(nextOffset)} />
      </div>
    )}
  </main>;
}

export type CustomerFieldErrors = Partial<Record<
  'name' | 'phone' | 'customerType' | 'email' | 'contactName', string
>>;

/** Server-side `fieldErrors` for the Customer create contract, defensively decoded. */
export function customerServerFieldErrors(error: ApiError): CustomerFieldErrors {
  const value = error.details?.fieldErrors;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const fields = value as Record<string, unknown>;
  return {
    ...(typeof fields.name === 'string' ? { name: fields.name } : {}),
    ...(typeof fields.phone === 'string' ? { phone: fields.phone } : {}),
  };
}

export function CustomerCreateForm({ staff, pending, similarCustomers, fieldErrors = {}, error = '', errorRef, onCancel, onSubmit, onNameChange, onPhoneChange, staffMode = false, currentUserName = '', contactNotice = '', contactNoticeCustomerId = '', onOpenCreatedCustomer = () => {}, embedded = false, formRef }: {
  staff: StaffProfile[];
  pending: boolean;
  similarCustomers: CustomerSummary[];
  fieldErrors?: CustomerFieldErrors;
  error?: string;
  errorRef?: RefObject<HTMLDivElement | null>;
  onCancel: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onNameChange?: (name: string) => void;
  onPhoneChange?: () => void;
  staffMode?: boolean;
  currentUserName?: string;
  contactNotice?: string;
  contactNoticeCustomerId?: string;
  onOpenCreatedCustomer?: (customerId: string) => void;
  embedded?: boolean;
  /** UI-GUARD-001: lets the owning flow track unsaved changes of this form. */
  formRef?: (form: HTMLFormElement | null) => void;
}) {
  const Root = embedded ? 'div' : 'main';
  return <Root className="customer-create">{embedded ? <h2>Yeni müşteri</h2> : <PageHeader fallbackTitle="Yeni müşteri" />}
    <p className="form-intro">Müşteri kaydını oluşturun. İletişim kişisi eklemek isteğe bağlıdır.</p>
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
    {contactNotice && <div className="success-message" role="status">{contactNotice}
      {contactNoticeCustomerId && <div><button className="inline-action" type="button" onClick={() => onOpenCreatedCustomer(contactNoticeCustomerId)}>{embedded ? 'Müşteriyi seç' : 'Müşteri detayına git'}</button></div>}</div>}
    {similarCustomers.length > 0 && <section className="similar-customers" aria-labelledby="similar-title"><h2 id="similar-title">Benzer müşteri kayıtları</h2>
      <p>Bu kayıtlar oluşturmayı engellemez. Yinelenen müşteri olmadığını kontrol edin.</p><ul>{similarCustomers.map((customer) => <li key={customer.id}><Link to={paths.customer(customer.id)}>{customer.name}</Link></li>)}</ul></section>}
    <form ref={formRef} className="customer-form" onSubmit={onSubmit} noValidate>
      <div className="field-group"><label htmlFor="customer-name">Müşteri / kurum adı</label>
        <input id="customer-name" name="name" required disabled={pending} aria-invalid={fieldErrors.name ? true : undefined}
          aria-describedby={fieldErrors.name ? 'customer-name-error customer-name-help' : 'customer-name-help'} onChange={(event) => onNameChange?.(event.target.value)} />
        <p id="customer-name-help" className="form-help">Klinik, poliklinik, şirket veya kişi adı yazabilirsiniz.</p>
      </div>{fieldErrors.name && <p className="field-error" id="customer-name-error">{fieldErrors.name}</p>}
      <div className="field-group"><label htmlFor="customer-phone">Telefon (isteğe bağlı)</label>
        <PhoneInput mode="tr" id="customer-phone" name="phone" onChange={onPhoneChange} disabled={pending} invalid={Boolean(fieldErrors.phone)}
          describedBy={fieldErrors.phone ? 'customer-phone-error customer-phone-help' : 'customer-phone-help'} />
        {fieldErrors.phone && <p className="field-error" id="customer-phone-error">{fieldErrors.phone}</p>}
        <p id="customer-phone-help" className="form-help">Örnek (0532) 123 45 67</p>
      </div>
      <label className="field-group" htmlFor="create-customer-type">Müşteri türü
        <select id="create-customer-type" name="customerType" defaultValue="clinic" disabled={pending}>{Object.entries(customerTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
      </label>
      <div className="customer-form-pair"><label className="field-group" htmlFor="customer-tax">Vergi numarası<input id="customer-tax" name="taxNumber" disabled={pending} /></label>
        <label className="field-group" htmlFor="customer-email">E-posta<input id="customer-email" name="email" type="email" disabled={pending}
          aria-invalid={fieldErrors.email ? true : undefined} aria-describedby={fieldErrors.email ? 'customer-email-error' : undefined} /></label></div>
      {fieldErrors.email && <p className="field-error" id="customer-email-error">{fieldErrors.email}</p>}
      <div className="customer-form-pair"><label className="field-group" htmlFor="customer-create-city">Şehir<input id="customer-create-city" name="city" disabled={pending} /></label>
        <label className="field-group" htmlFor="customer-district">İlçe<input id="customer-district" name="district" disabled={pending} /></label></div>
      <label className="field-group" htmlFor="customer-address">Adres<textarea id="customer-address" name="address" rows={3} disabled={pending} /></label>
      {staffMode
        ? <div className="field-group"><span className="field-label">Sorumlu personel</span><p className="fixed-field-value">{currentUserName}</p></div>
        : <label className="field-group" htmlFor="customer-assignee">Sorumlu personel<select id="customer-assignee" name="assignedStaffUserId" disabled={pending}><option value="">Atanmadı</option>
          {staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}</select></label>}
      {!staffMode && <details className="task-optional">
        <summary>İletişim kişisi ekle</summary>
        <div className="task-optional-fields">
          <div className="field-group"><label htmlFor="customer-contact-name">Ad soyad
            <input id="customer-contact-name" name="contactName" autoComplete="off" disabled={pending}
              aria-invalid={fieldErrors.contactName ? true : undefined}
              aria-describedby={fieldErrors.contactName ? 'customer-contact-name-error' : undefined} /></label></div>
          {fieldErrors.contactName && <p className="field-error" id="customer-contact-name-error">{fieldErrors.contactName}</p>}
          <div className="field-group"><label htmlFor="customer-contact-title">Görev / ünvan
            <input id="customer-contact-title" name="contactTitle" autoComplete="off" disabled={pending} /></label></div>
          <div className="customer-form-pair">
            <label className="field-group" htmlFor="customer-contact-phone">Telefon<PhoneInput mode="free" id="customer-contact-phone" name="contactPhone" disabled={pending} /></label>
            <label className="field-group" htmlFor="customer-contact-email">E-posta<input id="customer-contact-email" name="contactEmail" type="email" disabled={pending} /></label>
          </div>
        </div>
      </details>}
      <div className="form-actions"><button className="secondary-button" type="button" onClick={onCancel} disabled={pending}>Vazgeç</button>
        <button className="primary-button compact-button" type="submit" disabled={pending}>{pending ? 'Oluşturuluyor…' : 'Müşteriyi oluştur'}</button></div>
    </form>
  </Root>;
}

export async function createCustomerWithRecovery(input: CreateCustomerInput, dependencies = {
  create: createCustomer, refetch: listCustomers,
}) {
  try { return { customer: await dependencies.create(input), resultUnknown: false, matches: [] as CustomerSummary[] }; }
  catch (error) {
    if (!(error instanceof ApiError) || (error.code !== 'NETWORK_ERROR' && error.code !== 'INVALID_RESPONSE')) throw error;
    const result = await dependencies.refetch({ q: input.name });
    return { customer: null, resultUnknown: true, matches: result.items };
  }
}

export function customerRequestFilters(filters: CustomerFilterValues, debouncedQuery: string): CustomerFilters {
  return {
    ...filters,
    q: debouncedQuery || undefined,
    limit: CUSTOMER_PAGE_SIZE,
    offset: normalizeListOffset(filters.offset ?? 0),
  };
}

function nullable(data: FormData, name: string) {
  return String(data.get(name) ?? '').trim() || null;
}

export function customerInputFromFormData(data: FormData): CreateCustomerInput {
  return {
    name: String(data.get('name') ?? '').trim(),
    customerType: String(data.get('customerType')) as CustomerType,
    taxNumber: nullable(data, 'taxNumber'), phone: nullable(data, 'phone'), email: nullable(data, 'email'),
    city: nullable(data, 'city'), district: nullable(data, 'district'), address: nullable(data, 'address'),
    assignedStaffUserId: nullable(data, 'assignedStaffUserId'), status: 'prospect',
  };
}

export function contactInputFromFormData(data: FormData): ContactFields | null {
  const name = String(data.get('contactName') ?? '').trim();
  if (!name) return null;
  return {
    name,
    title: nullable(data, 'contactTitle'),
    phone: nullable(data, 'contactPhone'),
    email: nullable(data, 'contactEmail'),
  };
}

export function incompleteContactInput(data: FormData): boolean {
  const name = String(data.get('contactName') ?? '').trim();
  if (name) return false;
  return ['contactTitle', 'contactPhone', 'contactEmail']
    .some((field) => String(data.get(field) ?? '').trim() !== '');
}

type CustomerListScreenProps = {
  onRevalidate?: () => void;
  loadStaff?: typeof listStaff;
  user: CurrentUser;
  load?: typeof listCustomers;
};

export function CustomerListScreen(props: CustomerListScreenProps) {
  return <CustomerListScreenContent key={viewerKey(props.user)} {...props} />;
}

function CustomerListScreenContent({ user, onRevalidate, load = listCustomers, loadStaff = listStaff }: CustomerListScreenProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const queryKey = params.toString();
  const filters = customerFiltersFromParams(params);
  const { query: debouncedQuery, flush } = useListQuery(filters.q);
  const [result, setResult] = useState<{ queryKey: string; state: CustomerListState } | null>(null);
  const state: CustomerListState = result?.queryKey === queryKey ? result.state : { kind: 'loading' };
  const [expired, setExpired] = useState(false);
  const [options, setOptions] = useState<{ kind: StaffOptionsState; staff: StaffProfile[] }>(
    { kind: user.role === 'STAFF' ? 'ready' : 'loading', staff: [] },
  );
  const [staffAttempt, setStaffAttempt] = useState(0);
  const denied = state.kind === 'error' && state.forbidden === true;
  useEffect(() => {
    if (user.role === 'STAFF') return;
    if (expired || denied) {
      setOptions({ kind: 'loading', staff: [] });
      return;
    }
    let current = true;
    loadStaff('active').then(staff => {
      if (current) setOptions({ kind: 'ready', staff });
    }).catch(error => {
      if (!current) return;
      const status = error instanceof ApiError ? error.status : 0;
      if (status === 401) setExpired(true);
      else setOptions({ kind: status === 403 ? 'denied' : 'failed', staff: [] });
    });
    return () => { current = false; };
  }, [user.role, loadStaff, staffAttempt, denied, expired]);
  const [reloadKey, setReloadKey] = useState(0);
  const navigationNotice = typeof (location.state as { customerNotice?: unknown } | null)?.customerNotice === 'string'
    ? (location.state as { customerNotice: string }).customerNotice : '';
  const [feedback, setFeedback] = useState(navigationNotice);

  useEffect(() => {
    if (!navigationNotice) return;
    setFeedback(navigationNotice);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, navigate, navigationNotice]);

  useEffect(() => {
    setResult(null);
    if (expired) return;
    const setState = (state: CustomerListState) => setResult({ queryKey, state });
    let active = true;
    const canonicalOffset = filters.offset ?? 0;
    if (params.has('offset') && params.get('offset') !== String(canonicalOffset)) {
      const next = new URLSearchParams(params);
      if (canonicalOffset > 0) next.set('offset', String(canonicalOffset));
      else next.delete('offset');
      next.delete('limit');
      setParams(next, { replace: true });
      return;
    }
    if (debouncedQuery !== (filters.q ?? '')) return;
    const requestFilters = customerRequestFilters(filters, debouncedQuery);
    load(requestFilters)
      .then(result => {
        if (!active) return;
        const requestedOffset = requestFilters.offset ?? 0;
        if (requestedOffset >= result.total && requestedOffset > 0) {
          // Deletion or a copied out-of-range URL may invalidate a page.
          const recoveredOffset = lastListPageOffset(result.total);
          const next = new URLSearchParams(params);
          if (recoveredOffset > 0) next.set('offset', String(recoveredOffset));
          else next.delete('offset');
          next.delete('limit');
          setParams(next, { replace: true });
          return;
        }
        setState({ kind: 'ready', customers: result.items, total: result.total, offset: result.offset });
      })
      .catch(error => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) setExpired(true);
        else setState({ kind: 'error', forbidden: error instanceof ApiError && error.status === 403,
          message: error instanceof Error ? error.message : 'Müşteriler yüklenemedi.',
          retryable: error instanceof ApiError ? error.retryable : true });
      });
    return () => { active = false; };
  }, [debouncedQuery, filters.q, filters.status, filters.customerType, filters.city, filters.assignedStaffUserId, filters.unassigned, filters.limit, filters.offset, reloadKey, user.role, load, queryKey, expired]);
  function changeFilter(name: string, value: string | boolean) {
    const next = new URLSearchParams(params);
    if (value === '' || value === false) next.delete(name); else next.set(name, String(value));
    if (name === 'unassigned' && value === true) next.delete('assignedStaffUserId');
    next.delete('offset'); setParams(next, { replace: name === 'q' });
  }
  function changePage(nextOffset: number) {
    const next = new URLSearchParams(params);
    if (nextOffset > 0) next.set('offset', String(nextOffset));
    else next.delete('offset');
    next.delete('limit');
    setParams(next);
  }
  function applyManyFilters(draft: CustomerDraft) {
    const next = new URLSearchParams();
    if (draft.q) next.set('q', draft.q);
    if (draft.status) next.set('status', draft.status);
    if (draft.customerType) next.set('customerType', draft.customerType);
    if (draft.city) next.set('city', draft.city);
    if (draft.unassigned) next.set('unassigned', 'true');
    else if (draft.assignedStaffUserId) next.set('assignedStaffUserId', draft.assignedStaffUserId);
    setParams(next);
  }
  const detailState = buildContextState(location);
  const hasFilters = Boolean(filters.q || filters.customerType || filters.city || filters.assignedStaffUserId || filters.unassigned || filters.status);
  if (expired) return <main className="workspace customer-workspace">
    <PageHeader fallbackTitle="Müşteriler" />
    <SessionReadError onRevalidate={onRevalidate} onRetry={() => setExpired(false)} />
  </main>;
  return <>
    <CustomerListView state={state}
      user={user} hasFilters={hasFilters} filters={filters} staff={options.staff} options={options.kind}
      retryStaff={() => {
        setOptions({ kind: 'retrying', staff: [] });
        setStaffAttempt(value => value + 1);
      }}
      onFilterChange={changeFilter} onSearchEnter={flush} onApplyFilters={applyManyFilters}
      onRetry={() => setReloadKey((value) => value + 1)} onCreate={() => navigate(paths.newCustomer)}
      detailState={detailState}
      onOpenCustomer={(customerId) => navigate(paths.customer(customerId), { state: detailState })}
      onPageChange={changePage}
      feedback={feedback} />
  </>;
}

export type CustomerCreateFlowProps = {
  user: CurrentUser;
  source?: string | null;
  embedded?: boolean;
  onCancel?: () => void;
  onCreated?: (customer: Customer) => void;
  onPendingChange?: (pending: boolean) => void;
};

export function CustomerCreateFlow({
  user,
  source = null,
  embedded = false,
  onCancel,
  onCreated,
  onPendingChange,
}: CustomerCreateFlowProps) {
  const navigate = useNavigate();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [similar, setSimilar] = useState<CustomerSummary[]>([]);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<CustomerFieldErrors>({});
  const [error, setError] = useState('');
  const [contactNotice, setContactNotice] = useState('');
  const [contactNoticeCustomerId, setContactNoticeCustomerId] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const createdCustomerRef = useRef<Customer | null>(null);
  const mountedRef = useRef(true);
  const createAttemptRef = useRef(0);
  const staffMode = user.role === 'STAFF';
  // UI-GUARD-001 phase 5: typed customer data exists only here until it is created.
  const formChanges = useFormChanges();
  const leaveGuard = useUnsavedChanges(pending ? 'saving' : formChanges.dirty ? 'dirty' : null, 'Yeni müşteri');
  useEffect(() => { if (!staffMode) void listStaff('active').then(setStaff).catch(() => setStaff([])); }, [staffMode]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const similarRequestGate = useRef(createRequestGate());
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      createAttemptRef.current += 1;
    };
  }, []);
  useEffect(() => () => { if (searchTimer.current) clearTimeout(searchTimer.current); similarRequestGate.current.next(); }, []);
  function nameChanged(name: string) {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const requestGeneration = similarRequestGate.current.next();
    searchTimer.current = setTimeout(() => {
      if (name.trim().length < 2) { setSimilar([]); return; }
      void listCustomers({ q: name.trim(), limit: 5, offset: 0 })
        .then((result) => { if (similarRequestGate.current.isCurrent(requestGeneration)) setSimilar(result.items); })
        .catch(() => { if (similarRequestGate.current.isCurrent(requestGeneration)) setSimilar([]); });
    }, 250);
  }
  function redirectAfterCreate(customer: Customer) {
    leaveGuard.release();
    if (embedded) {
      onCreated?.(customer);
      return;
    }
    if (source === 'meeting') navigate(paths.newMeeting + `?customerId=${customer.id}`);
    else if (source === 'task') navigate(paths.newTask + `?customerId=${customer.id}`);
    else if (source === 'delivery') navigate(paths.newDelivery + `?customerId=${customer.id}`);
    else navigate(paths.customer(customer.id));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(''); setFieldErrors({}); setContactNotice('');
    const data = new FormData(event.currentTarget); const input = customerInputFromFormData(data); const { name, email } = input;
    if (staffMode) input.assignedStaffUserId = null;
    const errors: CustomerFieldErrors = {};
    if (!name) errors.name = 'Müşteri adı zorunludur.';
    if (input.phone && !isTrPhoneMaskComplete(input.phone)) {
      const missing = missingLocalPhoneDigits(input.phone);
      errors.phone = missing === null
        ? 'Geçerli bir telefon numarası girin. Alanı boş da bırakabilirsiniz.'
        : `Numarayı tamamlamak için ${missing} rakam daha girin veya alanı boş bırakın.`;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Geçerli bir e-posta adresi yazın.';
    if (!staffMode && !contactInputFromFormData(data) && incompleteContactInput(data)) {
      errors.contactName = 'İletişim kişisi bilgileri girildiğinde ad soyad zorunludur.';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      const firstErrorId = errors.name ? 'customer-name' : errors.phone ? 'customer-phone'
        : errors.email ? 'customer-email' : 'customer-contact-name';
      setTimeout(() => {
        const target = document.getElementById(firstErrorId);
        if (firstErrorId === 'customer-contact-name') target?.closest('details')?.setAttribute('open', '');
        target?.focus();
      }, 0);
      return;
    }
    const attempt = createAttemptRef.current + 1;
    createAttemptRef.current = attempt;
    const isCurrentAttempt = () => mountedRef.current && createAttemptRef.current === attempt;
    setPending(true);
    onPendingChange?.(true);
    try {
      const result = await createCustomerWithRecovery(input);
      if (!isCurrentAttempt()) return;
      if (result.customer) {
        createdCustomerRef.current = result.customer;
        const contact = staffMode ? null : contactInputFromFormData(data);
        if (contact) {
          try {
            await createContact(result.customer.id, contact);
          } catch {
            if (!isCurrentAttempt()) return;
            // The customer is stored; the notice explains how to add the contact.
            leaveGuard.saved();
            formChanges.reset();
            setContactNotice('Müşteri oluşturuldu ancak iletişim kişisi eklenemedi. İletişim kişisini müşteri detayından tekrar ekleyebilirsiniz.');
            setContactNoticeCustomerId(result.customer.id);
            return;
          }
        }
        if (!isCurrentAttempt()) return;
        redirectAfterCreate(result.customer);
      }
      else { setSimilar(result.matches); setError('Kayıt isteğinin sonucu doğrulanamadı. Benzer kayıtları kontrol edip gerekirse yeniden deneyin.'); }
    } catch (caught) {
      if (!isCurrentAttempt()) return;
      // The server owns the create contract, so surface its field errors inline
      // instead of only showing the top-level message.
      if (caught instanceof ApiError) setFieldErrors(customerServerFieldErrors(caught));
      setError(caught instanceof Error ? caught.message : 'Müşteri oluşturulamadı. Tekrar deneyin.');
    } finally {
      if (isCurrentAttempt()) {
        setPending(false);
        onPendingChange?.(false);
      }
    }
  }
  return <CustomerCreateForm staff={staff} pending={pending} similarCustomers={similar} fieldErrors={fieldErrors} error={error} errorRef={errorRef}
    contactNotice={contactNotice} contactNoticeCustomerId={contactNoticeCustomerId}
    onOpenCreatedCustomer={(customerId) => {
      if (embedded) {
        if (createdCustomerRef.current?.id === customerId) onCreated?.(createdCustomerRef.current);
        return;
      }
      navigate(paths.customer(customerId));
    }}
    onCancel={() => {
      if (embedded) {
        onCancel?.();
      } else if (source === 'meeting') navigate(paths.newMeeting);
      else if (source === 'task') navigate(paths.newTask);
      else if (source === 'delivery') navigate(paths.newDelivery);
      else navigate(paths.customers);
    }} onSubmit={(event) => void submit(event)} onNameChange={nameChanged}
    onPhoneChange={() => {
      if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
    }}
    staffMode={staffMode} currentUserName={user.name} embedded={embedded} formRef={formChanges.ref} />;
}

export function CustomerCreateScreen({ user }: { user: CurrentUser }) {
  const [params] = useSearchParams();
  return <CustomerCreateFlow user={user} source={params.get('source')} />;
}
