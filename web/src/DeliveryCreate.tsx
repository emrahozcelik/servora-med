import { useEffect, useRef, useState, type FormEvent } from 'react';

import {
  ApiError,
  createProductDelivery as createProductDeliveryRequest,
  type CurrentUser,
  type DeliveryPurpose,
} from './services/api';
import { ProductSelect } from './ProductSelect';
import { isDefinitiveMutationError } from './jobs/mutation-attempt-error';
import { CustomerScheduleNotice } from './jobs/CustomerScheduleNotice';
import { AvailableSlotsNotice } from './jobs/AvailableSlotsNotice';
import { useCustomerSchedulePreview } from './jobs/useCustomerSchedulePreview';
import { useAvailableSlotSearch } from './jobs/useAvailableSlotSearch';
import {
  pastStartAcknowledgementPayload,
  type AvailableSlot,
  type PastStartAcknowledgement,
} from './jobs/jobs-api';
import { PastStartAcknowledgementDrawer, isPastStartAcknowledgementRequired } from './jobs/PastStartAcknowledgementDrawer';
import { ScheduleQuickControls } from './jobs/ScheduleQuickControls';
import { assignmentWindowErrorMessage } from './jobs/assignment-window-errors';
import { defaultScheduledLocalValue, isoInstantToLocalDateTime, localDateTimeToIso } from './jobs/scheduling';
import { listStaff, type StaffProfile } from './services/people-api';
import { CustomerSearchSelect } from './jobs/CustomerSearchSelect';
import { listProducts, type Product, type ProductFilters } from './services/products-api';
import type { Customer, CustomerSummary } from './services/crm-api';
import { CustomerCreateSideFlow } from './CustomerCreateSideFlow';
import { PageHeader } from './ui/PageHeader';
import { WheelDateTimeField } from './ui/WheelDateTimeField';
import './jobs/job-create.css';
import { useUnsavedChanges } from './navigation/unsaved-changes';
import { useFormChanges } from './navigation/form-changes';

export type DeliveryFormValues = {
  customerId: string;
  customerName: string;
  assignedTo: string;
  items: Array<{ productId: string; quantity: number }>;
  deliveryPurpose: DeliveryPurpose;
  /** Device-local `YYYY-MM-DDTHH:mm` planned time for the JobCard. */
  scheduledAt: string;
  deliveryNote?: string;
  overrideReason?: string | null;
  /** JOB-010 release 2b: present only after the user answered the past-start dialog. */
  pastStartAcknowledgement?: PastStartAcknowledgement;
};

type FlowDependencies = {
  createDelivery: (input: Parameters<typeof createProductDeliveryRequest>[0]) => Promise<{ jobCardId: string; version: number }>;
  createActionId: () => string;
};

const defaultDependencies: FlowDependencies = {
  createDelivery: createProductDeliveryRequest,
  createActionId: () => crypto.randomUUID(),
};

export type ProductDeliveryCreateRequest = Parameters<typeof createProductDeliveryRequest>[0];

/**
 * Delivery items use the active product catalog, shared by the normal delivery
 * create and the delivery follow-up batch.
 */
export const loadDeliveryProducts = (filters: ProductFilters) =>
  listProducts({ ...filters, status: 'active' });

/**
 * Pure request builder; transport-free so the component can freeze the fully
 * constructed request (including clientActionId) for exact retry after an
 * ambiguous committed-response-loss failure.
 */
export function buildProductDeliveryRequest(
  user: CurrentUser,
  values: DeliveryFormValues,
  createActionId: () => string = defaultDependencies.createActionId,
): ProductDeliveryCreateRequest {
  return {
    clientActionId: createActionId(),
    type: 'PRODUCT_DELIVERY',
    title: `${values.customerName} ürün teslimi`,
    customerId: values.customerId,
    assignedTo: user.role === 'STAFF' ? user.id : values.assignedTo,
    priority: 'normal',
    scheduledAt: localDateTimeToIso(values.scheduledAt),
    deliveryPurpose: values.deliveryPurpose,
    deliveryNote: values.deliveryNote?.trim() || null,
    items: values.items,
    ...(values.overrideReason?.trim() ? { overrideReason: values.overrideReason.trim() } : {}),
    ...pastStartAcknowledgementPayload(values.pastStartAcknowledgement),
  };
}

export async function createProductDelivery(
  user: CurrentUser,
  values: DeliveryFormValues,
  dependencies: FlowDependencies = defaultDependencies,
) {
  return dependencies.createDelivery(buildProductDeliveryRequest(user, values, dependencies.createActionId));
}

export function DeliveryCreateView({ user, onCancel, onCreated, initialCustomerId = '' }: {
  user: CurrentUser;
  initialCustomerId?: string;
  onCancel: () => void;
  onCreated: (result: { jobCardId: string; version: number }) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummary | null>(null);
  const [customerReady, setCustomerReady] = useState(false);
  const [pinnedCustomer, setPinnedCustomer] = useState<CustomerSummary | null>(null);
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [staffState, setStaffState] = useState<'loading' | 'ready' | 'error'>(user.role === 'STAFF' ? 'ready' : 'loading');
  const [assignedTo, setAssignedTo] = useState(user.role === 'STAFF' ? user.id : '');
  const [selectedProducts, setSelectedProducts] = useState<Array<{ product: Product; quantity: number | '' }>>([]);
  const [scheduledLocal, setScheduledLocal] = useState(
    () => defaultScheduledLocalValue(new Date()),
  );
  const [calendarConflicts, setCalendarConflicts] = useState<Array<Record<string, unknown>>>([]);
  const errorRef = useRef<HTMLDivElement>(null);
  const attemptRef = useRef<ProductDeliveryCreateRequest | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  /**
   * JOB-010 release 2b: the frozen create request the server rejected with
   * PAST_START_ACKNOWLEDGEMENT_REQUIRED. Nothing was written, so the same
   * values are resent with the acknowledgement the user fills in.
   */
  const [ackRequest, setAckRequest] = useState<ProductDeliveryCreateRequest | null>(null);
  const [ackPending, setAckPending] = useState(false);
  const [ackError, setAckError] = useState('');
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([customerId, assignedTo, selectedProducts, scheduledLocal]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending || ackPending ? 'saving' : formChanges.dirty ? 'dirty' : null,
    'Yeni ürün teslimi',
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
  }, [assignedTo, customerId, scheduledLocal]);

  const { evaluation, previewing } = useCustomerSchedulePreview({
    type: 'PRODUCT_DELIVERY',
    customerId: customerId || null,
    scheduledLocal,
    enabled: user.role !== 'STAFF' && customerReady,
  });
  const availableSlotSearch = useAvailableSlotSearch({
    type: 'PRODUCT_DELIVERY',
    customerId: customerId || null,
    assignedTo: user.role === 'STAFF' ? user.id : assignedTo || null,
    scheduledStartLocal: scheduledLocal,
    jobCardId: null,
    enabled: customerReady,
  });

  function useAvailableSlot(slot: AvailableSlot) {
    setScheduledLocal(isoInstantToLocalDateTime(slot.startsAt));
  }

  function applyCustomerSelection(customer: CustomerSummary | undefined) {
    const responsibleId = customer?.assignedStaffUserId ?? null;
    responsibleStaffId.current = responsibleId;
    assigneeModified.current = false;
    if (user.role !== 'STAFF') {
      setAssignedTo(
        responsibleId && activeStaffIds.current.has(responsibleId) ? responsibleId : '',
      );
    }
  }

  function handleCustomerChange(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    // A manual pick reevaluates responsible staff from the new customer.
    assigneeModified.current = false;
  }

  function handleCustomerResolved(customer: CustomerSummary | null) {
    setSelectedCustomer(customer);
    if (!assigneeModified.current) applyCustomerSelection(customer ?? undefined);
  }
  useEffect(() => {
    if (user.role === 'STAFF') return;
    let active = true; setStaffState('loading');
    listStaff('active').then((profiles) => {
      if (!active) return;
      setStaff(profiles); activeStaffIds.current = new Set(profiles.map((profile) => profile.user.id)); setStaffState('ready');
      if (!assigneeModified.current && responsibleStaffId.current && activeStaffIds.current.has(responsibleStaffId.current)) {
        setAssignedTo(responsibleStaffId.current);
      }
    }).catch(() => { if (active) setStaffState('error'); });
    return () => { active = false; };
  }, [user.role]);
  function addCreatedCustomer(customer: Customer) {
    setPinnedCustomer({ ...customer, assignedStaffName: null, primaryContact: null });
    setCustomerId(customer.id);
    setCustomerCreateOpen(false);
  }

  function addSelectedProduct(product: Product) {
    setSelectedProducts((current) => current.some((entry) => entry.product.id === product.id)
      ? current
      : [...current, { product, quantity: 1 }]);
  }

  function removeSelectedProduct(productId: string) {
    setSelectedProducts((current) => current.filter((entry) => entry.product.id !== productId));
  }

  function updateSelectedQuantity(productId: string, value: string) {
    setSelectedProducts((current) => current.map((entry) => (
      entry.product.id === productId
        ? { ...entry, quantity: value === '' ? '' : Number(value) }
        : entry
    )));
  }

  async function sendAttempt(request: ProductDeliveryCreateRequest) {
    setPending(true); setError('');
    try {
      const result = await createProductDeliveryRequest(request);
      attemptRef.current = null;
      setAmbiguous(false);
      finishCreate(result);
    } catch (caught) {
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved; anything else keeps the frozen attempt so the
      // exact retry replays the original request (committed-response-loss
      // must never escalate into a second Product Delivery JobCard).
      const definitive = isDefinitiveMutationError(caught);
      if (definitive) { attemptRef.current = null; setAmbiguous(false); }
      else setAmbiguous(true);
      if (caught instanceof ApiError && caught.code === 'CALENDAR_CONFLICT') {
        // STAFF never receives conflict details (server projects them away);
        // MANAGER/ADMIN may see the rich same-org conflict list.
        const raw = caught.details?.conflicts;
        setCalendarConflicts(user.role === 'STAFF'
          ? []
          : Array.isArray(raw) ? raw as Array<Record<string, unknown>> : []);
      }
      if (!request.pastStartAcknowledgement && isPastStartAcknowledgementRequired(caught)) {
        // The planned start already passed: the server needs the explicit
        // customer acknowledgement before it can record the delivery.
        setAckRequest(request);
        setError('');
        return;
      }
      setError(assignmentWindowErrorMessage(
        caught,
        caught instanceof Error ? caught.message : 'Teslim kaydı oluşturulamadı. Tekrar deneyin.',
      ));
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (ambiguous) {
      const attempt = attemptRef.current;
      if (attempt) await sendAttempt(attempt);
      return;
    }
    setPending(true); setError('');
    const data = new FormData(event.currentTarget);
    const customer = selectedCustomer && selectedCustomer.id === customerId && selectedCustomer.status !== 'inactive'
      ? selectedCustomer
      : null;
    try {
      if (!customer) throw new Error('Geçerli bir müşteri seçin.');
      if (selectedProducts.length === 0) throw new Error('En az bir ürün seçin.');
      if (!scheduledLocal) throw new Error('Planlanan teslim zamanını seçin.');
      const selectedAssignee = user.role === 'STAFF' ? user.id : String(data.get('assignedTo') ?? '');
      if (!selectedAssignee) throw new Error('Geçerli bir sorumlu personel seçin.');
      const items = selectedProducts.map((entry) => {
        if (entry.quantity === '' || !Number.isInteger(entry.quantity)
          || entry.quantity < 1 || entry.quantity > 999_999_999) {
          throw new Error(`${entry.product.name} için 1–999999999 arasında tam sayı adet girin.`);
        }
        return { productId: entry.product.id, quantity: entry.quantity };
      });
      const request = buildProductDeliveryRequest(user, {
        customerId: customer.id,
        customerName: customer.name,
        assignedTo: selectedAssignee,
        items,
        deliveryPurpose: String(data.get('deliveryPurpose') ?? '') as DeliveryPurpose,
        scheduledAt: scheduledLocal,
        deliveryNote: String(data.get('deliveryNote') ?? ''),
      });
      attemptRef.current = request;
      setPending(false);
      await sendAttempt(request);
      return;
    } catch (caught) {
      attemptRef.current = null;
      setError(caught instanceof Error ? caught.message : 'Teslim kaydı oluşturulamadı. Tekrar deneyin.');
      setPending(false);
    }
  }

  const referencesPending = !customerReady || staffState === 'loading';
  const submitDisabled = pending || ambiguous || !customerReady || selectedProducts.length === 0
    || referencesPending || (user.role !== 'STAFF' && !assignedTo);
  const semanticInputsDisabled = pending || ambiguous;

  async function confirmAcknowledgement(acknowledgement: PastStartAcknowledgement) {
    const request = ackRequest;
    if (!request) return;
    setAckPending(true);
    setAckError('');
    try {
      const result = await createProductDeliveryRequest({
        ...request,
        ...pastStartAcknowledgementPayload(acknowledgement),
      });
      setAckRequest(null);
      finishCreate(result);
    } catch (caught) {
      setAckError(assignmentWindowErrorMessage(
        caught,
        'Teslim kaydı oluşturulamadı. Tekrar deneyin.',
      ));
    } finally {
      setAckPending(false);
    }
  }
  return <main className="delivery-create job-create">
    <PageHeader eyebrow="" fallbackTitle="Yeni ürün teslimi"
      description="Müşteriyi, ürünleri ve teslimat planını belirleyin. Tamamlanan teslimat yönetici onayına gönderilir." />
    {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}
      {calendarConflicts.map((conflict) => (
        <p key={String(conflict.id)}>
          {String(conflict.title)} · {new Date(String(conflict.startsAt)).toLocaleString('tr-TR')}
        </p>
      ))}
    </div>}
    {ambiguous && <div className="detail-feedback" role="status">
      <p>İşlemin sonucu henüz doğrulanamadı. Özgün istek korunuyor; yeni işlemden önce tekrar deneyin.</p>
      <button type="button" className="primary-button" data-original-retry disabled={pending}
        onClick={() => { const attempt = attemptRef.current; if (attempt) void sendAttempt(attempt); }}>Özgün isteği tekrar dene</button>
    </div>}
    <form ref={formChanges.ref} className="delivery-form job-create-form" onSubmit={submit} noValidate>
      <fieldset disabled={semanticInputsDisabled} className="delivery-form-fieldset">
      <section className="job-create-section" aria-labelledby="delivery-customer-heading">
        <h2 id="delivery-customer-heading">Müşteri ve sorumlu</h2>
      <div className="field-group"><div className="field-label-row"><label htmlFor="delivery-customer">Müşteri</label>
        <button ref={customerCreateTriggerRef} className="inline-action" type="button" disabled={semanticInputsDisabled} onClick={() => setCustomerCreateOpen(true)}>Yeni müşteri ekle</button></div>
        <CustomerSearchSelect
          id="delivery-customer"
          value={customerId}
          onChange={handleCustomerChange}
          onCustomerResolved={handleCustomerResolved}
          pinnedCustomer={pinnedCustomer}
          onReadyChange={setCustomerReady}
          clearValueWhenMissing
          isEligible={(customer) => customer.status !== 'inactive'}
          disabled={semanticInputsDisabled}
        />
      </div>
      {user.role === 'STAFF' ? <div className="field-group"><span className="field-label">Sorumlu personel</span><p className="fixed-field-value">{user.name}</p></div> : <div className="field-group"><label htmlFor="delivery-assignee">Sorumlu personel</label>
        <select id="delivery-assignee" name="assignedTo" required disabled={semanticInputsDisabled || staffState !== 'ready'} value={assignedTo}
          onChange={(event) => { assigneeModified.current = true; setAssignedTo(event.target.value); }}>
          <option value="">Seçin</option>{staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}
        </select>
        {staffState === 'loading' && <span className="field-status" role="status">Personel listesi yükleniyor…</span>}
        {staffState === 'error' && <span className="field-error" role="alert">Personel listesi yüklenemedi. Sayfayı yenileyip tekrar deneyin.</span>}
      </div>}
      </section>
      <section className="job-create-section" aria-labelledby="delivery-products-heading">
        <h2 id="delivery-products-heading">Ürünler ve miktarlar</h2>
      <ProductSelect load={loadDeliveryProducts} selectedProducts={selectedProducts.map((entry) => entry.product)}
        onAdd={addSelectedProduct} onRemove={removeSelectedProduct} disabled={semanticInputsDisabled || !customerReady}
        renderQuantity={(product) => <>
          <label htmlFor={`delivery-quantity-${product.id}`}>Miktar<span className="sr-only">: {product.name}</span></label>
          <input className="form-control" id={`delivery-quantity-${product.id}`} type="number" min="1" max="999999999" step="1"
            inputMode="numeric" value={selectedProducts.find((entry) => entry.product.id === product.id)!.quantity}
            required disabled={semanticInputsDisabled}
            onChange={(event) => updateSelectedQuantity(product.id, event.target.value)} />
        </>} />
      </section>
      <section className="job-create-section" aria-labelledby="delivery-plan-heading">
        <h2 id="delivery-plan-heading">Teslimat planı</h2>
      <div className="job-create-pair">
        <div className="field-group"><label htmlFor="delivery-purpose">Teslim amacı</label>
          <select id="delivery-purpose" name="deliveryPurpose" required disabled={semanticInputsDisabled} defaultValue="SALE">
            <option value="SALE">Satış</option><option value="SAMPLE">Numune</option><option value="CONSIGNMENT">Konsinye</option><option value="RETURN">İade</option><option value="OTHER">Diğer</option>
          </select></div>
      <div className="field-group">
        <WheelDateTimeField
          mode="datetime"
          id="delivery-scheduled-at"
          name="scheduledAt"
          value={scheduledLocal}
          onChange={setScheduledLocal}
          required
          disabled={semanticInputsDisabled}
          label="Planlanan teslim zamanı"
        />
        <ScheduleQuickControls
          value={scheduledLocal}
          durationMinutes={30}
          disabled={semanticInputsDisabled}
          onSelect={setScheduledLocal}
        /></div>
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
      <div className="field-group"><label htmlFor="delivery-note">Teslim notu (isteğe bağlı)</label>
        <textarea id="delivery-note" name="deliveryNote" rows={3} disabled={semanticInputsDisabled} /></div>
      </section>
      </fieldset>
      <div className="form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={semanticInputsDisabled}>Vazgeç</button>
        <button className="primary-button" type="submit" disabled={submitDisabled}>{pending ? 'Teslimat oluşturuluyor…' : 'Teslimat oluştur'}</button>
      </div>
    </form>
    <CustomerCreateSideFlow
      open={customerCreateOpen}
      user={user}
      returnFocusRef={customerCreateTriggerRef}
      onCancel={() => setCustomerCreateOpen(false)}
      onCreated={addCreatedCustomer}
    />
    <PastStartAcknowledgementDrawer
      open={ackRequest !== null}
      description="Planlanan teslim zamanı geçti. Teslimi kaydetmek için müşterinin güncel durumunu onaylayın."
      pending={ackPending}
      error={ackError}
      onShiftToFuture={() => {
        setScheduledLocal(defaultScheduledLocalValue(new Date()));
        setAckRequest(null);
        setAckError('');
        setError('');
      }}
      onDismiss={() => { if (!ackPending) { setAckRequest(null); setAckError(''); } }}
      onConfirm={(acknowledgement) => { void confirmAcknowledgement(acknowledgement); }}
    />
  </main>;
}
