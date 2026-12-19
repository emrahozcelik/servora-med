import { quantityInput, parseProductQuantity } from './jobs/product-quantity';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ProductSelect } from './ProductSelect';
import { type CurrentUser } from './services/api';
import { type CustomerSummary } from './services/crm-api';
import { listStaff, type StaffProfile } from './services/people-api';
import { type Product } from './services/products-api';
import {
  createSaleFromVisit, createStandaloneSale, getSaleCreateContext,
  type SaleCreateContext, type SaleCreateInput, type SaleContact, type StandaloneSaleCreateInput,
} from './jobs/sale-api';
import { defaultDeliveredAtLocalValue, localDateTimeToIso } from './jobs/scheduling';
import { isDefinitiveMutationError } from './jobs/mutation-attempt-error';
import { CustomerSearchSelect } from './jobs/CustomerSearchSelect';
import { SaleContactSelect } from './jobs/SaleContactSelect';
import { PageHeader } from './ui/PageHeader';
import { WheelDateTimeField } from './ui/WheelDateTimeField';
import { RecordDescriptions } from './ui/antd/RecordDescriptions';
import { loadSaleProducts } from './jobs/sale-form';
import { paths } from './paths';
import { useRealtimeInvalidation } from './realtime/RealtimeProvider';
import { useUnsavedChanges } from './navigation/unsaved-changes';
import { useFormChanges } from './navigation/form-changes';

function contactText(contact: SaleContact | null) {
  return contact ? [contact.name, contact.title].filter(Boolean).join(' · ') : 'Belirtilmedi';
}

/**
 * SALE-002 §6.3: the same Sale form serves the visit-origin mode
 * (`/jobs/:visitId/new-sale`) and the standalone mode (`/jobs/new-sale`).
 */
export type SaleCreateMode = { kind: 'visit'; visitId: string } | { kind: 'standalone' };

export function SaleCreateScreen({ mode, user, onCancel, onCreated }: {
  mode: SaleCreateMode; user: CurrentUser; onCancel: () => void; onCreated: (id: string) => void;
}) {
  return mode.kind === 'visit'
    ? <VisitSaleCreateScreen visitId={mode.visitId} user={user} onCancel={onCancel} onCreated={onCreated} />
    : <StandaloneSaleCreateScreen user={user} onCancel={onCancel} onCreated={onCreated} />;
}

function VisitSaleCreateScreen({ visitId, user, onCancel, onCreated }: {
  visitId: string; user: CurrentUser; onCancel: () => void; onCreated: (id: string) => void;
}) {
  const [context, setContext] = useState<SaleCreateContext | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [soldLocal, setSoldLocal] = useState(() => defaultDeliveredAtLocalValue());
  const [contact, setContact] = useState<SaleContact | null>(null);
  const [products, setProducts] = useState<Array<{ product: Product; quantity: string }>>([]);
  const [pending, setPending] = useState(false);
  const [ambiguous, setAmbiguous] = useState(false);
  const attempt = useRef<SaleCreateInput | null>(null);
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([title, description, soldLocal, contact, products]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending ? 'saving' : formChanges.dirty ? 'dirty' : null,
    'Satış kaydı',
  );
  /** A created record replaces this screen: drop protection, then navigate. */
  function finishCreate(id: string) {
    leaveGuard.release();
    onCreated(id);
  }
  const sending = useRef(false);
  const lifetime = useRef({ active: true, visitId, actorId: user.id, organizationId: user.organizationId });
  const errorRef = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  const locked = pending || ambiguous;
  useEffect(() => { lifetime.current.active = true; return () => { lifetime.current.active = false; }; }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    let active = true;
    setContext(null);
    void getSaleCreateContext(visitId).then((value) => {
      if (!active) return;
      setContext(value);
      if (!initialized.current) { setTitle((value.customer?.name ?? '') + ' satış kaydı'); initialized.current = true; }
    }).catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : 'Ziyaret doğrulanamadı.'); });
    return () => { active = false; };
  }, [visitId, reload]);
  useRealtimeInvalidation(['job-detail:' + visitId], () => {
    // A context refresh may revoke eligibility, never rewrite a frozen intent.
    setReload((v) => v + 1);
  });
  async function send(input: SaleCreateInput) {
    if (sending.current) return;
    sending.current = true; setPending(true); setError('');
    const owner = lifetime.current;
    try {
      const result = await createSaleFromVisit(visitId, input);
      if (!owner.active || lifetime.current !== owner) return;
      attempt.current = null; setAmbiguous(false); finishCreate(result.jobCardId);
    } catch (caught) {
      if (!owner.active || lifetime.current !== owner) return;
      if (isDefinitiveMutationError(caught)) {
        attempt.current = null; setAmbiguous(false); setReload((v) => v + 1);
      } else setAmbiguous(true);
      setError(caught instanceof Error ? caught.message : 'Satış kaydı oluşturulamadı.');
    } finally { if (owner.active && lifetime.current === owner) { sending.current = false; setPending(false); } }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || ambiguous || !context?.eligible || !context.customer) return;
    if (!title.trim() || Array.from(title.trim()).length > 255 || Array.from(description.trim()).length > 4000
      || products.length < 1 || products.length > 25 || products.some((row) => parseProductQuantity(row.quantity) === null)) {
      setError('Başlık, en az bir ürün ve 1–999999999 arasında tam sayı adet girin.'); return;
    }
    let soldAt: string;
    try { soldAt = localDateTimeToIso(soldLocal); } catch { setError('Geçerli satış tarihi ve saati girin.'); return; }
    const input: SaleCreateInput = { clientActionId: crypto.randomUUID(), expectedSourceVersion: context.sourceVersion,
      title: title.trim(), description: description.trim() || null, soldAt, saleContactId: contact?.id ?? null,
      items: products.map((row) => ({ productId: row.product.id, quantity: parseProductQuantity(row.quantity)! })) };
    attempt.current = input; void send(input);
  }
  return <main className="workspace sale-create">
    <PageHeader fallbackTitle="Satış kaydı oluştur" description="Satış kaydı ziyaret ve teslimattan bağımsız olarak yönetici onayına gönderilir." />
    {error && <div ref={errorRef} role="alert" tabIndex={-1} className="form-error">{error}</div>}
    {!context && !error && <p role="status">Kaynak ziyaret doğrulanıyor…</p>}
    {!context && error && <button type="button" className="secondary-button" onClick={() => { setError(''); setReload((v) => v + 1); }}>Ziyareti tekrar yükle</button>}
    {context && !context.eligible && <section><h2>Bu ziyaretten satış oluşturulamıyor</h2>
      {context.activeSale?.access === 'FULL' ? locked ? <p>Mevcut satış kaydı: {context.activeSale.title}</p> : <a href={paths.job(context.activeSale.id)}>Mevcut satış kaydı: {context.activeSale.title}</a>
        : <p>{context.activeSale ? 'Bu ziyaretin erişemediğiniz bir aktif satış kaydı var.' : 'Ziyaret veya ilgili kayıtlar satış oluşturmaya uygun değil.'}</p>}
      <button type="button" className="secondary-button" disabled={locked} onClick={onCancel}>Ziyarete dön</button></section>}
    {context?.eligible && context.customer && <form ref={formChanges.ref} className="task-form" onSubmit={submit} noValidate>
      <h2>Kaynak ziyaret</h2>
      {locked ? <p>Kaynak ziyaret kaydı</p> : <a href={paths.job(visitId)}>Kaynak ziyaret kaydı</a>}
      <RecordDescriptions ariaLabel="Doğrulanmış satış bağlamı" items={[
        { key: 'customer', label: 'Müşteri', content: context.customer.name },
        { key: 'staff', label: 'Sorumlu personel', content: context.assignee.name },
        { key: 'planned', label: 'Ziyarette planlanan kişi', content: contactText(context.plannedContact) },
        { key: 'met', label: 'Ziyarette görüşülen kişi', content: contactText(context.metContact) },
      ]} />
      <fieldset disabled={locked}>
        <div className="field-group"><label htmlFor="sale-title">Başlık</label><input id="sale-title" maxLength={255} value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
        <SaleContactSelect customerId={context.customer.id} selected={contact} onChange={setContact} disabled={locked} />
        <div className="field-group sale-time">
          <WheelDateTimeField
            mode="datetime"
            id="sale-sold-at"
            value={soldLocal}
            onChange={setSoldLocal}
            required
            label="Gerçekleşen satış zamanı"
          />
          <p className="form-help">Cihazınızın yerel saat dilimi: {Intl.DateTimeFormat().resolvedOptions().timeZone}</p></div>
        <ProductSelect load={loadSaleProducts} disabled={locked} selectedProducts={products.map((row) => row.product)}
          onAdd={(product) => { if (products.length >= 25) { setError('En fazla 25 farklı ürün seçebilirsiniz.'); return; }
            setProducts((rows) => rows.some((row) => row.product.id === product.id) ? rows : [...rows, { product, quantity: '1' }]); }}
          onRemove={(id) => setProducts((rows) => rows.filter((row) => row.product.id !== id))}
          renderQuantity={(product) => <label className="field-group sale-quantity-field">Adet<input {...quantityInput} aria-label={product.name + ' satış adedi'}
            value={products.find((row) => row.product.id === product.id)?.quantity ?? ''} onChange={(e) => setProducts((rows) => rows.map((row) => row.product.id === product.id ? { ...row, quantity: e.target.value } : row))} /></label>} />
        <div className="field-group"><label htmlFor="sale-description">Açıklama (isteğe bağlı)</label><textarea id="sale-description" rows={3} maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      </fieldset>
      <div className="form-actions"><button type="button" className="secondary-button" disabled={locked} onClick={onCancel}>Vazgeç</button>
        <button className="primary-button" type="submit" disabled={locked}>{pending ? 'Kaydediliyor…' : 'Satış kaydını oluştur'}</button></div>
    </form>}
    {ambiguous && <div role="status" className="detail-feedback"><p>İşlem sonucu doğrulanamadı. Özgün istek korunuyor; değişiklik yapmadan aynı isteği tekrar deneyin.</p>
      <button type="button" className="secondary-button" disabled={pending} onClick={() => { if (attempt.current) void send(attempt.current); }}>Özgün isteği tekrar dene</button></div>}
  </main>;
}

/** Derived exactly like the delivery form's title: the contract lists no title input. */
function standaloneSaleTitle(customerName: string) {
  return Array.from(customerName + ' satış kaydı').slice(0, 255).join('');
}

function StandaloneSaleCreateScreen({ user, onCancel, onCreated }: {
  user: CurrentUser; onCancel: () => void; onCreated: (id: string) => void;
}) {
  const [customerId, setCustomerId] = useState('');
  const [customer, setCustomer] = useState<CustomerSummary | null>(null);
  const [customerReady, setCustomerReady] = useState(false);
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffState, setStaffState] = useState<'loading' | 'ready' | 'error'>(user.role === 'STAFF' ? 'ready' : 'loading');
  const [assignedTo, setAssignedTo] = useState(user.role === 'STAFF' ? user.id : '');
  const [contact, setContact] = useState<SaleContact | null>(null);
  const [soldLocal, setSoldLocal] = useState(() => defaultDeliveredAtLocalValue());
  const [products, setProducts] = useState<Array<{ product: Product; quantity: string }>>([]);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [ambiguous, setAmbiguous] = useState(false);
  const attempt = useRef<StandaloneSaleCreateInput | null>(null);
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([customerId, assignedTo, contact, soldLocal, products, description]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending ? 'saving' : formChanges.dirty ? 'dirty' : null,
    'Satış kaydı',
  );
  /** A created record replaces this screen: drop protection, then navigate. */
  function finishCreate(id: string) {
    leaveGuard.release();
    onCreated(id);
  }
  const sending = useRef(false);
  const lifetime = useRef({ active: true, actorId: user.id, organizationId: user.organizationId });
  const errorRef = useRef<HTMLDivElement>(null);
  const locked = pending || ambiguous;
  useEffect(() => { lifetime.current.active = true; return () => { lifetime.current.active = false; }; }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    if (user.role === 'STAFF') return;
    let active = true; setStaffState('loading');
    listStaff('active').then((profiles) => { if (!active) return; setStaff(profiles); setStaffState('ready'); })
      .catch(() => { if (active) setStaffState('error'); });
    return () => { active = false; };
  }, [user.role]);
  async function send(input: StandaloneSaleCreateInput) {
    if (sending.current) return;
    sending.current = true; setPending(true); setError('');
    const owner = lifetime.current;
    try {
      const result = await createStandaloneSale(input);
      if (!owner.active || lifetime.current !== owner) return;
      attempt.current = null; setAmbiguous(false); finishCreate(result.jobCardId);
    } catch (caught) {
      if (!owner.active || lifetime.current !== owner) return;
      // A definitive rejection writes nothing, so the user corrects the form and
      // starts a new intent; an unresolved outcome keeps the frozen request.
      if (isDefinitiveMutationError(caught)) { attempt.current = null; setAmbiguous(false); }
      else setAmbiguous(true);
      setError(caught instanceof Error ? caught.message : 'Satış kaydı oluşturulamadı.');
    } finally { if (owner.active && lifetime.current === owner) { sending.current = false; setPending(false); } }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (sending.current || ambiguous) return;
    if (!customer || customer.status === 'inactive') { setError('Geçerli bir müşteri seçin.'); return; }
    const assignee = user.role === 'STAFF' ? user.id : assignedTo;
    if (!assignee) { setError('Geçerli bir sorumlu personel seçin.'); return; }
    if (products.length < 1 || products.length > 25 || products.some((row) => parseProductQuantity(row.quantity) === null)) {
      setError('En az bir ürün ve 1–999999999 arasında tam sayı adet girin.'); return;
    }
    if (Array.from(description.trim()).length > 4000) { setError('Açıklama en fazla 4000 karakter olabilir.'); return; }
    let soldAt: string;
    try { soldAt = localDateTimeToIso(soldLocal); } catch { setError('Geçerli satış tarihi ve saati girin.'); return; }
    const input: StandaloneSaleCreateInput = {
      clientActionId: crypto.randomUUID(), title: standaloneSaleTitle(customer.name),
      description: description.trim() || null, customerId: customer.id, assignedTo: assignee,
      soldAt, saleContactId: contact?.id ?? null,
      items: products.map((row) => ({ productId: row.product.id, quantity: parseProductQuantity(row.quantity)! })),
    };
    attempt.current = input; void send(input);
  }
  return <main className="workspace sale-create standalone-sale">
    <PageHeader fallbackTitle="Satış kaydı oluştur" description="Ziyaret kaydı olmadan satış kaydı oluşturun; kayıt yönetici onayına gönderilir." />
    {error && <div ref={errorRef} role="alert" tabIndex={-1} className="form-error">{error}</div>}
    <form ref={formChanges.ref} className="task-form" onSubmit={submit} noValidate>
      <fieldset disabled={locked}>
        <div className="field-group"><label htmlFor="sale-customer">Müşteri</label>
          <CustomerSearchSelect id="sale-customer" value={customerId} disabled={locked}
            onChange={(value) => { setCustomerId(value); setContact(null); }}
            onCustomerResolved={setCustomer} onReadyChange={setCustomerReady}
            clearValueWhenMissing isEligible={(value) => value.status !== 'inactive'} />
          {!customer && <p className="form-help">Satışta görüşülen kişiyi seçmek için önce müşteri seçin.</p>}
        </div>
        {user.role === 'STAFF'
          ? <div className="field-group"><span className="field-label">Sorumlu personel</span><p className="fixed-field-value">{user.name}</p></div>
          : <div className="field-group"><label htmlFor="sale-assignee">Sorumlu personel</label>
            <select id="sale-assignee" required disabled={locked || staffState !== 'ready'} value={assignedTo}
              onChange={(event) => setAssignedTo(event.target.value)}>
              <option value="">Seçin</option>
              {staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}
            </select>
            {staffState === 'loading' && <span className="field-status" role="status">Personel listesi yükleniyor…</span>}
            {staffState === 'error' && <span className="field-error" role="alert">Personel listesi yüklenemedi. Sayfayı yenileyip tekrar deneyin.</span>}
          </div>}
        {customer && <SaleContactSelect key={customer.id} customerId={customer.id} selected={contact} onChange={setContact} disabled={locked} />}
        <div className="field-group sale-time">
          <WheelDateTimeField
            mode="datetime"
            id="sale-sold-at"
            value={soldLocal}
            onChange={setSoldLocal}
            required
            label="Gerçekleşen satış zamanı"
          />
          <p className="form-help">Cihazınızın yerel saat dilimi: {Intl.DateTimeFormat().resolvedOptions().timeZone}</p></div>
        <ProductSelect load={loadSaleProducts} disabled={locked || !customer} selectedProducts={products.map((row) => row.product)}
          onAdd={(product) => { if (products.length >= 25) { setError('En fazla 25 farklı ürün seçebilirsiniz.'); return; }
            setProducts((rows) => rows.some((row) => row.product.id === product.id) ? rows : [...rows, { product, quantity: '1' }]); }}
          onRemove={(id) => setProducts((rows) => rows.filter((row) => row.product.id !== id))}
          renderQuantity={(product) => <label className="field-group sale-quantity-field">Adet<input {...quantityInput} aria-label={product.name + ' satış adedi'}
            value={products.find((row) => row.product.id === product.id)?.quantity ?? ''} onChange={(event) => setProducts((rows) => rows.map((row) => row.product.id === product.id ? { ...row, quantity: event.target.value } : row))} /></label>} />
        <div className="field-group"><label htmlFor="sale-description">Açıklama (isteğe bağlı)</label>
          <textarea id="sale-description" rows={3} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      </fieldset>
      <div className="form-actions">
        <button type="button" className="secondary-button" disabled={locked} onClick={onCancel}>Vazgeç</button>
        <button className="primary-button" type="submit" disabled={locked || !customer || !customerReady || products.length === 0 || (user.role !== 'STAFF' && !assignedTo)}>
          {pending ? 'Kaydediliyor…' : 'Satış kaydını oluştur'}</button>
      </div>
    </form>
    {ambiguous && <div role="status" className="detail-feedback"><p>İşlem sonucu doğrulanamadı. Özgün istek korunuyor; değişiklik yapmadan aynı isteği tekrar deneyin.</p>
      <button type="button" className="secondary-button" disabled={pending} onClick={() => { if (attempt.current) void send(attempt.current); }}>Özgün isteği tekrar dene</button></div>}
  </main>;
}
