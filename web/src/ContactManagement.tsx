import { PhoneInput } from './ui/PhoneInput';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { ContactComparison, compareFields, type Comparison } from './ContactComparison';
import './contact-comparison.css';
import { isAmbiguousMutationError } from './jobs/mutation-attempt-error';
import { samePathname, useUnsavedChanges } from './navigation/unsaved-changes';
import { useGuardedForm } from './navigation/form-changes';
import { paths } from './paths';
import { ApiError, type CurrentUser } from './services/api';
import {
  createContact, deleteContact, getContact, getCustomer, makePrimaryContact,
  updateContact, type Contact, type ContactFields,
} from './services/crm-api';
import { createRequestGate } from './services/request-gate';
import { SignalGlyph } from './ui/signal-icons';
import { useNarrowShell } from './ui/useResponsive';
import { PageHeader } from './ui/PageHeader';
import { useSetRouteRuntimeLabel } from './shell/resolved-identity';
import { useSetRouteAncestorLabels } from './shell/route-navigation-provider';
import { CompactConfirmationAction } from './ui/antd/CompactConfirmationAction';
import { ConfirmationAction } from './ui/antd/ConfirmationAction';
import { EmptyState } from './ui/antd/EmptyState';
import { ResultState } from './ui/antd/ResultState';
import { isInteractiveTarget } from './ui/clickable-card';

export type ContactListState =
  | { kind: 'loading' }
  | { kind: 'ready'; contacts: Contact[] }
  | { kind: 'error'; message: string; retryable: boolean };

function openCardIfEmpty(
  event: MouseEvent<HTMLElement>,
  open: ((customerId: string, contactId: string) => void) | undefined,
  customerId: string,
  contactId: string,
) {
  if (!open || isInteractiveTarget(event.target)) return;
  open(customerId, contactId);
}

export function ContactListView({ state, canManage, pending = false, createButtonRef, onRetry, onCreate, onOpenContact }: {
  state: ContactListState;
  canManage: boolean;
  pending?: boolean;
  createButtonRef?: RefObject<HTMLButtonElement | null>;
  onRetry: () => void;
  onCreate: () => void;
  onOpenContact?: (customerId: string, contactId: string) => void;
}) {
  return <section className="contact-section" aria-labelledby="contacts-title">
    <div className="section-heading"><h2 id="contacts-title">İlgili kişiler</h2>
      {canManage && <button className="secondary-button" type="button" ref={createButtonRef} disabled={pending} onClick={onCreate}>İlgili kişi ekle</button>}</div>
    {state.kind === 'loading' && <div className="contact-loading" aria-busy="true" aria-live="polite">İlgili kişiler yükleniyor</div>}
    {state.kind === 'error' && <ResultState status="error" title="İlgili kişiler yüklenemedi" description={state.message} headingLevel={3}
      action={state.retryable ? <button className="secondary-button" type="button" onClick={onRetry}>Tekrar dene</button> : undefined}
    />}
    {state.kind === 'ready' && state.contacts.length === 0 && <EmptyState title="Henüz ilgili kişi yok"
      description={canManage ? 'İlk ilgili kişiyi ekleyin.' : undefined} headingLevel={3} />}
    {state.kind === 'ready' && state.contacts.length > 0 && <ul className="contact-list">{state.contacts.map((contact) => <li key={contact.id}>
      <article className="contact-row contact-list-card" data-contact-id={contact.id}
        onClick={(event) => openCardIfEmpty(event, onOpenContact, contact.customerId, contact.id)}>
        <div className="contact-identity">
          <div className="contact-signals">{contact.isPrimary && <span className="status" aria-label="Birincil kişi">Birincil kişi</span>}</div>
          <h3><Link className="contact-title-link" to={paths.contact(contact.customerId, contact.id)}>{contact.name}</Link></h3>
          <p>{contact.title ?? 'Görev belirtilmedi'}</p>
        </div>
      </article>
    </li>)}</ul>}
  </section>;
}

function nullable(data: FormData, name: string) { return String(data.get(name) ?? '').trim() || null; }

/** UI-009 P-02.3: practical syntax check; the server stays authoritative. */
const contactEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ContactEditFieldErrors = { name?: string; email?: string };

export function contactFieldsFromFormData(data: FormData, expectedVersion: number) {
  return { expectedVersion, name: String(data.get('name') ?? '').trim(), title: nullable(data, 'title'),
    phone: nullable(data, 'phone'), email: nullable(data, 'email') };
}

export function contactMutationErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') return 'Kayıt başka bir kullanıcı tarafından güncellendi; formdaki değişiklikleriniz korunuyor. Devam etmek için güncel değerleri yükleyin.';
  return error instanceof Error ? error.message : 'İşlem tamamlanamadı. Tekrar deneyin.';
}

export function ContactCreateForm({ pending, blocked = false, unavailable = false, error, onCancel, onSubmit }: {
  pending: boolean; blocked?: boolean; unavailable?: boolean; error: string; onCancel: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  // UI-GUARD-001 phase 5: a new contact exists only in this open form.
  const form = useGuardedForm(pending, 'Yeni ilgili kişi', { sameRecord: samePathname });
  return <section className="inline-record-form" aria-labelledby="new-contact-title"><h2 id="new-contact-title">İlgili kişi ekle</h2>
    {error && <div className="form-error" role="alert">{error}</div>}
    <form ref={form.ref} onSubmit={onSubmit}><label className="field-group" htmlFor="new-contact-name">Ad soyad<input id="new-contact-name" name="name" required disabled={pending || unavailable} autoFocus /></label>
      <label className="field-group" htmlFor="new-contact-title-field">Görev veya unvan<input id="new-contact-title-field" name="title" disabled={pending || unavailable} /></label>
      <div className="customer-form-pair"><label className="field-group" htmlFor="new-contact-phone">Telefon<PhoneInput mode="free" id="new-contact-phone" name="phone" disabled={pending || unavailable} /></label>
        <label className="field-group" htmlFor="new-contact-email">E-posta<input id="new-contact-email" name="email" type="email" disabled={pending || unavailable} /></label></div>
      <div className="form-actions"><button className="secondary-button" type="button" onClick={onCancel} disabled={pending}>Vazgeç</button>
        <button className="primary-button" type="submit" disabled={pending || blocked || unavailable}>{pending ? 'Ekleniyor…' : 'İlgili kişiyi ekle'}</button></div></form>
  </section>;
}

export function ContactDetailView({ contact, customerName, pending, error, notice, saved, onEdit, conflict = false, unknown, review, comparison, editRef, values = contact, formRevision = 0, canManage = true, user, deletePending = false, deleteConfirmOpen = false, onDeleteConfirmOpenChange, onDelete, deleteTriggerRef, errorRef, commandsRef, onBack, onSave, onMakePrimary, onReloadCurrent }: {
  contact: Contact; customerName: string; pending: boolean; error: string; notice: string;
  saved?: boolean; onEdit?: () => void;
  conflict?: boolean; unknown?: boolean; review?: boolean;
  comparison?: Comparison & { onReturn: () => void; onApply: (values: ContactFields) => void };
  editRef?: RefObject<HTMLFormElement | null>;
  values?: ContactFields;
  formRevision?: number;
  canManage?: boolean;
  user?: CurrentUser;
  deletePending?: boolean;
  deleteConfirmOpen?: boolean;
  onDeleteConfirmOpenChange?: (open: boolean) => void;
  onDelete?: () => void;
  deleteTriggerRef?: RefObject<HTMLButtonElement | null>;
  errorRef?: RefObject<HTMLDivElement | null>;
  commandsRef?: RefObject<HTMLElement | null>;
  onBack: () => void; onSave: (event: FormEvent<HTMLFormElement>) => void;
  onMakePrimary: (trigger: HTMLButtonElement) => void;
  onReloadCurrent?: () => void;
}) {
  const narrow = useNarrowShell();
  const primary = contact.isPrimary
    ? <span className="record-status"><span className="status">Birincil kişi</span></span>
    : null;
  const canDelete = user?.role === 'ADMIN' && contact.hasOperationHistory === false;
  const isReferenced = contact.hasOperationHistory === true;
  const [fieldErrors, setFieldErrors] = useState<ContactEditFieldErrors>({});
  useEffect(() => {
    setFieldErrors((current) => (Object.keys(current).length === 0 ? current : {}));
  }, [contact.id, formRevision]);

  function clearFieldError(field: keyof ContactEditFieldErrors) {
    setFieldErrors((current) => {
      if (current[field] === undefined) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  const busy = pending || deletePending;
  const lockCommands = busy || conflict || review;
  const feedback = useRef<HTMLDivElement>(null);
  const sectionTitle = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The replaced form may have owned focus. Leave any other target alone.
    if (saved && document.activeElement === document.body) sectionTitle.current?.focus();
  }, [saved]);
  const wasPrimary = useRef(contact.isPrimary);
  useEffect(() => {
    if (contact.isPrimary && !wasPrimary.current && !review && !conflict && !comparison) {
      commandsRef?.current?.focus();
    } else if (!comparison && !error && (conflict || notice)) feedback.current?.focus();
    wasPrimary.current = contact.isPrimary;
  }, [conflict, comparison, notice, error, review, contact.isPrimary, commandsRef]);
  function submitEdit(event: FormEvent<HTMLFormElement>) {
    if (busy || conflict) { event.preventDefault(); return; }
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    const nextErrors: ContactEditFieldErrors = {};
    if (name.length === 0) nextErrors.name = 'Ad soyad zorunludur.';
    if (email.length > 0 && !contactEmailPattern.test(email)) {
      nextErrors.email = 'Geçerli bir e-posta adresi girin.';
    }
    setFieldErrors(nextErrors);
    if (nextErrors.name !== undefined) {
      event.preventDefault();
      (event.currentTarget.elements.namedItem('name') as HTMLInputElement | null)?.focus();
      return;
    }
    if (nextErrors.email !== undefined) {
      event.preventDefault();
      (event.currentTarget.elements.namedItem('email') as HTMLInputElement | null)?.focus();
      return;
    }
    onSave(event);
  }

  return <main className="customer-detail contact-detail">
    <PageHeader fallbackTitle={contact.name} actions={!narrow || comparison ? primary : null} />
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
    {notice && <div ref={feedback} tabIndex={-1} className={review ? 'contact-review' : 'success-message'} data-info={review || undefined} role="status">{notice}</div>}
    {comparison ? <ContactComparison base={contact} {...comparison} /> : <>
    {conflict && <div className="contact-review">
      <div ref={feedback} tabIndex={-1}>
        <strong><SignalGlyph name="exclamation" size={16} /> {unknown ? 'İşlem doğrulanamadı' : 'Kayıt güncellenmiş'}</strong>
        <p>{unknown ? 'İşlem gerçekleşmiş olabilir. Taslağınızı güncel kayıtla karşılaştırın.' : 'Taslağınız korundu. Kaydetmeden önce değişiklikleri karşılaştırın.'}</p>
      </div>
      <button className="primary-button" type="button" onClick={onReloadCurrent} aria-disabled={pending}>
        {pending ? 'Kontrol ediliyor…' : unknown ? 'Güncel kaydı kontrol et' : 'Değişiklikleri karşılaştır'}
      </button>
    </div>}
    <section className="record-section" aria-labelledby="contact-fields-title"><div className="contact-fields-heading">
      <h2 ref={sectionTitle} tabIndex={-1} id="contact-fields-title">İlgili kişi bilgileri</h2>
      <span className="contact-save-status" role="status">{saved && <>
        <SignalGlyph name="check" size={18} />Kaydedildi
      </>}</span>
      {narrow && primary}
    </div>
        {canManage ? <form className="record-form" onInput={onEdit} ref={editRef} key={`${contact.id}:${formRevision}`} onSubmit={submitEdit} noValidate>
        <div className="customer-form-pair">
          <div className="field-group">
            <label htmlFor="contact-name"><span>Ad soyad <span className="field-required-tag">· Zorunlu</span></span></label>
            <input id="contact-name" name="name" defaultValue={values.name} required disabled={busy}
              aria-invalid={fieldErrors.name ? true : undefined}
              aria-describedby={fieldErrors.name ? 'contact-name-error' : undefined}
              onChange={() => clearFieldError('name')} />
            {fieldErrors.name && <span className="field-error" id="contact-name-error" role="alert">{fieldErrors.name}</span>}
          </div>
          <div className="field-group">
            <label htmlFor="contact-title">Görev veya unvan</label>
            <input id="contact-title" name="title" defaultValue={values.title ?? ''} disabled={busy} />
          </div>
        </div>
        <div className="customer-form-pair">
          <div className="field-group">
            <label htmlFor="contact-phone">Telefon</label>
            <PhoneInput mode="free" id="contact-phone" name="phone" defaultValue={values.phone ?? ''} disabled={busy} />
          </div>
          <div className="field-group">
            <label htmlFor="contact-email">E-posta</label>
            <input id="contact-email" name="email" type="email" defaultValue={values.email ?? ''} disabled={busy}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={fieldErrors.email ? 'contact-email-error' : undefined}
              onChange={() => clearFieldError('email')} />
            {fieldErrors.email && <span className="field-error" id="contact-email-error" role="alert">{fieldErrors.email}</span>}
          </div>
        </div>
        {conflict && <p className="contact-lock">Taslağı düzenleyebilirsiniz. Kaydetmeden önce değişiklikleri karşılaştırın.</p>}
        <div className="form-actions"><button className="secondary-button" type="button" onClick={onBack} disabled={busy}>Vazgeç</button>
          <button className="primary-button compact-button" type="submit" disabled={busy || conflict}>{pending && !conflict ? 'Kaydediliyor…' : 'Bilgileri kaydet'}</button></div></form>
        : <dl className="record-facts"><div><dt>Ad soyad</dt><dd>{contact.name}</dd></div><div><dt>Görev veya unvan</dt><dd>{contact.title ?? 'Belirtilmedi'}</dd></div>
          <div><dt>Telefon</dt><dd>{contact.phone ?? 'Belirtilmedi'}</dd></div><div><dt>E-posta</dt><dd>{contact.email ?? 'Belirtilmedi'}</dd></div></dl>}
    </section>
    {canManage && contact.isActive && <section className="record-section record-commands" ref={commandsRef} tabIndex={-1} aria-labelledby="contact-commands-title"><h2 id="contact-commands-title">Birincil kişi</h2>
      {contact.isPrimary
        ? <p>Bu kayıt müşterinin varsayılan ilgili kişisidir.</p>
        : <><p>Bu komut müşterinin varsayılan ilgili kişisini değiştirir.</p>
          <div><CompactConfirmationAction key={String(!!conflict || !!review)}
            title="Birincil kişi değiştirilsin mi?"
            description="Bu kayıt müşterinin varsayılan ilgili kişisi olur."
            triggerLabel="Birincil kişi yap"
            confirmLabel="Birincil kişi yap"
            pending={pending}
            disabled={lockCommands}
            onConfirm={onMakePrimary}
          /></div></>}
    </section>}
    {user?.role === 'ADMIN' && canDelete && <section className="record-section record-commands" aria-labelledby="contact-delete-title"><h2 id="contact-delete-title">Kalıcı silme</h2>
      <p>Yanlışlıkla oluşturulan kişi kaydı kalıcı olarak silinebilir. Sadece hiç kullanılmamış kişiler silinebilir.</p>
      <div><button ref={deleteTriggerRef} className="destructive-button" type="button" onClick={() => onDeleteConfirmOpenChange?.(true)} disabled={lockCommands}>Kalıcı olarak sil</button></div>
      {onDelete && <ConfirmationAction
        title="İlgili kişi silinsin mi?"
        context={
          <>
            <strong className="workflow-dialog-subject">{contact.name}</strong>
            {customerName && <p className="workflow-dialog-meta">{customerName}</p>}
          </>
        }
        description={
          <>
            <p className="workflow-dialog-warning">
              <SignalGlyph name="exclamation" size={16} />
              <span>Bu işlem geri alınamaz.</span>
            </p>
            <p className="workflow-dialog-note">
              Yalnızca operasyon geçmişinde kullanılmamış kişiler silinebilir. Müşteri kaydı korunur.
            </p>
          </>
        }
        confirmLabel="Kalıcı olarak sil"
        pending={deletePending}
        open={deleteConfirmOpen && !conflict && !review}
        destructive
        onConfirm={onDelete}
        onCancel={() => onDeleteConfirmOpenChange?.(false)}
        returnFocusRef={deleteTriggerRef}
      />}</section>}
    {user?.role === 'ADMIN' && isReferenced && <section className="record-section" aria-labelledby="contact-delete-blocked-title"><h2 id="contact-delete-blocked-title">Kalıcı silme</h2>
      <p>Bu kişi operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez. Kişiyi devre dışı bırakabilirsiniz.</p>
    </section>}
    </>}
  </main>;
}

type DetailProps = { customerId: string; contactId: string; user: CurrentUser; canManage: boolean };
export function ContactDetailScreen(props: DetailProps) {
  const { customerId, contactId, user, canManage } = props;
  return <ContactSession key={[user.organizationId, user.id, user.role, canManage, customerId, contactId].join(':')} {...props} />;
}

function ContactSession({ customerId, contactId, user, canManage }: DetailProps) {
  const navigate = useNavigate(); const setRouteRuntimeLabel = useSetRouteRuntimeLabel();
  const setAncestorLabels = useSetRouteAncestorLabels();
  const [contact, setContact] = useState<Contact | null>(null); const [customerName, setCustomerName] = useState('Müşteri'); const [loading, setLoading] = useState(true);
  useEffect(() => {
    setRouteRuntimeLabel(contact?.name);
  }, [setRouteRuntimeLabel, contact?.name]);
  useEffect(() => {
    setAncestorLabels({ customerDetail: customerName === 'Müşteri' ? undefined : customerName });
  }, [setAncestorLabels, customerName]);
  const [pending, setPending] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [conflict, setConflict] = useState(false); const [formRevision, setFormRevision] = useState(0);
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [comparison, setComparison] = useState<Comparison>();
  const [values, setValues] = useState<ContactFields>();
  const [review, setReview] = useState(false);
  /** The edit form differs from the loaded record (the inputs are uncontrolled). */
  const [draftDirty, setDraftDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const editRef = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  function checkIdentity(value: Contact) {
    if (value.id !== contactId || value.customerId !== customerId || value.organizationId !== user.organizationId
      || !Number.isSafeInteger(value.version) || value.version < (contact?.version ?? 1)) {
      throw new Error('Güncel kayıt doğrulanamadı.');
    }
    return value;
  }
  const [deletePending, setDeletePending] = useState(false); const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null); const commandsRef = useRef<HTMLElement>(null); const deleteTriggerRef = useRef<HTMLButtonElement>(null); const requestGate = useRef(createRequestGate());
  async function load() {
    const generation = requestGate.current.next(); setLoading(true); setContact(null); setError(''); setNotice(''); setConflict(false); setDraftDirty(false);
    try {
      const [nextContact, customer] = await Promise.all([getContact(customerId, contactId), getCustomer(customerId)]);
      if (!requestGate.current.isCurrent(generation)) return;
      if (customer.id !== customerId || (customer.organizationId && customer.organizationId !== user.organizationId)) {
        throw new Error('Müşteri doğrulanamadı.');
      }
      setContact(checkIdentity(nextContact)); setCustomerName(customer.name); setFormRevision((revision) => revision + 1);
    } catch (caught) {
      if (requestGate.current.isCurrent(generation)) setError(caught instanceof Error ? caught.message : 'İlgili kişi yüklenemedi.');
    } finally {
      if (requestGate.current.isCurrent(generation)) setLoading(false);
    }
  }
  useEffect(() => { void load(); return () => { requestGate.current.next(); }; }, [customerId, contactId]);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  // UI-GUARD-001 phase 4: an edited, compared or merged contact draft lives
  // only in this page. A lost save answer is resolved by comparing with the
  // current record, not by a retained replay, so the states are dirty and
  // saving. The record is the contact (pathname).
  const contactDirty = canManage && contact !== null && (draftDirty || review || comparison !== undefined);
  const leaveGuard = useUnsavedChanges(
    contactDirty ? (saving ? 'saving' : 'dirty') : null,
    'İlgili kişi bilgileri',
    { sameRecord: samePathname },
  );
  if (loading) return <main className="customer-detail" aria-busy="true"><h1>İlgili kişi yükleniyor</h1></main>;
  if (!contact) return <main className="customer-detail"><ResultState status="error" title="İlgili kişi yüklenemedi" description={error} headingLevel={1} action={<button className="secondary-button" onClick={() => void load()}>Tekrar dene</button>} /></main>;
  function denyAccess(caught: unknown) {
    if (!(caught instanceof ApiError) || ![401, 403, 404].includes(caught.status)) return false;
    setComparison(undefined); setValues(undefined); setDeleteConfirmOpen(false);
    setContact(null); setCustomerName('Müşteri'); setReview(false); setNotice('');
    setError('Kayıt artık erişilebilir değil.');
    return true;
  }

  async function compare() {
    if (!conflict || busy.current || !editRef.current || !contact) return;
    const form = new FormData(editRef.current);
    const draft = { name: String(form.get('name')), title: String(form.get('title')),
      phone: String(form.get('phone')), email: String(form.get('email')) };
    const generation = requestGate.current.current();
    busy.current = true;
    setPending(true); setError('');
    try {
      const latest = checkIdentity(await getContact(customerId, contactId));
      if (!requestGate.current.isCurrent(generation)) return;
      if (!unknown && latest.version <= contact.version) throw new Error();
      setComparison({ latest, draft });
    } catch (caught) {
      if (requestGate.current.isCurrent(generation) && !denyAccess(caught)) {
        setError('Güncel kayıt alınamadı. Taslağınız korundu. Tekrar kontrol edin.');
      }
    } finally {
      busy.current = false;
      if (requestGate.current.isCurrent(generation)) setPending(false);
    }
  }

  function applyComparison(merged: ContactFields) {
    if (!comparison) return;
    const { latest } = comparison;
    const dirty = compareFields(latest, merged, latest).some(row => row.changed);
    setReview(dirty); setDraftDirty(false);
    setContact(latest); setValues(merged); setComparison(undefined);
    setConflict(false); setUnknown(false);
    setNotice(dirty ? 'Henüz kaydedilmedi. Bilgileri kontrol edip kaydedin.' : 'Güncel kayıt seçiminizle aynı. Yeni bir kayıt gönderilmedi.');
  }

  async function write(command: 'save' | 'primary' | 'delete', data?: FormData) {
    if (!contact || !canManage || busy.current || conflict || (review && command !== 'save')) return;
    if (command === 'delete' && (!deleteConfirmOpen || user.role !== 'ADMIN' || contact.hasOperationHistory !== false)) return;
    if (command === 'primary' && (!contact.isActive || contact.isPrimary)) return;
    const generation = requestGate.current.current();
    setSavedVersion(null);
    const input = data && contactFieldsFromFormData(data, contact.version);
    if (input && !compareFields(contact, input, contact).some(row => row.changed)) {
      setReview(false); setDraftDirty(false);
      setNotice('Güncel kayıt taslağınızla aynı. Yeni bir kayıt gönderilmedi.');
      return;
    }
    busy.current = true;
    if (command === 'delete') setDeletePending(true); else setPending(true);
    if (command === 'save') setSaving(true);
    setError(''); setNotice('');
    try {
      if (command === 'delete') {
        await deleteContact(customerId, contactId, contact.version);
        if (requestGate.current.isCurrent(generation)) {
          // The record no longer exists; an open draft has nothing to save into.
          leaveGuard.release();
          navigate(paths.customer(customerId));
        }
      } else if (input) {
        const updated = checkIdentity(await updateContact(customerId, contactId, input));
        if (!requestGate.current.isCurrent(generation)) return;
        setContact(updated); setValues(undefined); setReview(false); setDraftDirty(false);
        setFormRevision(revision => revision + 1); setSavedVersion(updated.version);
        leaveGuard.saved();
      } else if (command === 'primary') {
        const result = await makePrimaryContact(customerId, contactId, contact.version);
        if (!requestGate.current.isCurrent(generation)) return;
        setContact(checkIdentity(result.contact)); setNotice('Birincil ilgili kişi güncellendi.');
      }
    } catch (caught) {
      if (!requestGate.current.isCurrent(generation) || denyAccess(caught)) return;
      if (isAmbiguousMutationError(caught) || (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT')) {
        setConflict(true); setUnknown(isAmbiguousMutationError(caught));
      } else if (caught instanceof ApiError && caught.code === 'CONTACT_HAS_OPERATION_HISTORY') {
        setError('Bu kişi operasyon geçmişinde kullanıldığı için kalıcı olarak silinemez.');
        setContact({ ...contact, hasOperationHistory: true });
      } else setError(contactMutationErrorMessage(caught));
    } finally {
      busy.current = false;
      if (requestGate.current.isCurrent(generation)) {
        setPending(false); setDeletePending(false); setDeleteConfirmOpen(false);
      }
      setSaving(false);
    }
  }
  return <ContactDetailView contact={contact} customerName={customerName} pending={pending} error={error} notice={notice} conflict={conflict} formRevision={formRevision} canManage={canManage} user={user} deletePending={deletePending} deleteConfirmOpen={deleteConfirmOpen} onDeleteConfirmOpenChange={setDeleteConfirmOpen} onDelete={() => void write('delete')}
    saved={savedVersion === contact.version && !pending && !error && !conflict && !review && !notice}
    onEdit={() => {
      setSavedVersion(null);
      const form = editRef.current;
      if (form) setDraftDirty(compareFields(contact, contactFieldsFromFormData(new FormData(form), contact.version), contact).some(row => row.changed));
    }}
    editRef={editRef} values={values} review={review} unknown={unknown}
    comparison={comparison && { ...comparison, onApply: applyComparison,
      onReturn: () => { setValues(comparison.draft); setComparison(undefined); } }} deleteTriggerRef={deleteTriggerRef} errorRef={errorRef} commandsRef={commandsRef}
    onBack={() => navigate(paths.customer(customerId))} onSave={event => { event.preventDefault(); void write('save', new FormData(event.currentTarget)); }}
    onMakePrimary={() => void write('primary')}
    onReloadCurrent={() => void compare()} />;
}

export async function addContact(customerId: string, data: FormData) {
  const fields: ContactFields = { name: String(data.get('name') ?? '').trim(), title: nullable(data, 'title'), phone: nullable(data, 'phone'), email: nullable(data, 'email') };
  return createContact(customerId, fields);
}
