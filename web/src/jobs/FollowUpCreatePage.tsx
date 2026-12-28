import { quantityInput, parseProductQuantity } from './product-quantity';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { ApiError, type CurrentUser } from '../services/api';
import { listStaff, type StaffProfile } from '../services/people-api';
import { LoadingSkeleton } from '../ui/antd/LoadingSkeleton';
import { RecordDescriptions } from '../ui/antd/RecordDescriptions';
import { ResultState } from '../ui/antd/ResultState';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { counterState } from '../ui/counter-policy';
import { ProgressiveCounter } from '../ui/ProgressiveCounter';
import { JOB_CARD_ENGAGEMENT_LABELS, jobTypeLabels, DELIVERY_PURPOSE_LABELS } from './job-labels';
import {
  createFollowUp,
  DELIVERY_PURPOSES,
  getJobCard,
  getFollowUpSuggestion,
  getMeetingDetails,
  JOB_CARD_ENGAGEMENT_KINDS,
  type AvailableSlot,
  type DeliveryPurpose,
  type FollowUpCreateInput,
  type JobCard,
  type JobCardEngagementKind,
  type JobCardPriority,
} from './jobs-api';
import {
  CUSTOMERLESS_FOLLOW_UP_EXPLANATION,
  defaultFollowUpTitle,
  defaultFollowUpType,
  FOLLOW_UP_ERROR_MESSAGES,
} from './follow-up-presentation';
import { AvailableSlotsNotice } from './AvailableSlotsNotice';
import { isDefinitiveMutationError } from './mutation-attempt-error';
import {
  CANONICAL_DURATION_MINUTES,
  defaultScheduledLocalValue,
  isoInstantToLocalDateTime,
  localDateTimeToIso,
} from './scheduling';
import { CustomerScheduleNotice } from './CustomerScheduleNotice';
import { ScheduleQuickControls } from './ScheduleQuickControls';
import { useAvailableSlotSearch } from './useAvailableSlotSearch';
import { useCustomerSchedulePreview } from './useCustomerSchedulePreview';
import { PastStartAcknowledgementDrawer, isPastStartAcknowledgementRequired } from './PastStartAcknowledgementDrawer';
import { assignmentWindowErrorMessage } from './assignment-window-errors';
import { pastStartAcknowledgementPayload, type PastStartAcknowledgement } from './jobs-api';
import { PageHeader } from '../ui/PageHeader';
import { ProductSelect } from '../ProductSelect';
import { loadDeliveryProducts } from '../DeliveryCreate';
import type { Product } from '../services/products-api';
import { useUnsavedChanges } from '../navigation/unsaved-changes';
import { useFormChanges } from '../navigation/form-changes';

/** Server contract: `MAX_INITIAL_DELIVERY_ITEMS` in job-cards create-input. */
const MAX_INITIAL_DELIVERY_ITEMS = 25;
/** Cap message associated with the product area, not a colour-only hint. */
const DELIVERY_ITEMS_LIMIT_MESSAGE = `En fazla ${MAX_INITIAL_DELIVERY_ITEMS} ürün eklenebilir.`;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; source: JobCard; staff: StaffProfile[] }
  | { kind: 'error'; status: '403' | '404' | 'error'; message: string };

type FieldErrors = Partial<Record<
  'title' | 'followUpInstructions' | 'assignedTo' | 'scheduledAt' | 'type' | 'engagementKind'
  | 'items',
  string
>>;

type Attempt = { sourceId: string; input: FollowUpCreateInput };

function formatDate(value: string | null) {
  if (!value) return 'Belirtilmedi';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

function codePointLength(value: string) {
  return Array.from(value).length;
}

function sourceLoadError(error: unknown): Extract<LoadState, { kind: 'error' }> {
  if (error instanceof ApiError && (error.status === 403 || error.status === 404)) {
    return {
      kind: 'error',
      status: String(error.status) as '403' | '404',
      message: error.status === 404
        ? 'Kaynak iş bulunamadı veya bu işe erişiminiz yok.'
        : 'Bu takip işini oluşturma yetkiniz yok.',
    };
  }
  return {
    kind: 'error', status: 'error',
    message: error instanceof Error ? error.message : 'Kaynak iş yüklenemedi.',
  };
}

function errorMessage(error: ApiError) {
  return FOLLOW_UP_ERROR_MESSAGES[error.code] ?? error.message;
}

export function FollowUpCreatePage({ sourceId, user, onCancel, onCreated }: {
  sourceId: string;
  user: CurrentUser;
  onCancel: () => void;
  onCreated: (jobCardId: string) => void;
}) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [type, setType] = useState<'PRODUCT_DELIVERY' | 'GENERAL_TASK' | 'SALES_MEETING'>('GENERAL_TASK');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [suggestionFeedback, setSuggestionFeedback] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [priority, setPriority] = useState<JobCardPriority>('normal');
  const [engagementKind, setEngagementKind] = useState<JobCardEngagementKind>('FOLLOW_UP');
  const [selectedProducts, setSelectedProducts] = useState<Array<{ product: Product; quantity: string }>>([]);
  const [deliveryPurpose, setDeliveryPurpose] = useState<DeliveryPurpose>('SALE');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [productLimitError, setProductLimitError] = useState('');
  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [fatalError, setFatalError] = useState<{ status: '403' | '404' | 'error'; message: string } | null>(null);
  const [ambiguous, setAmbiguous] = useState(false);
  /** JOB-010 release 2b: create attempt waiting for the past-start acknowledgement. */
  const [ackAttempt, setAckAttempt] = useState<Attempt | null>(null);
  const [ackPending, setAckPending] = useState(false);
  const [ackError, setAckError] = useState('');
  // UI-GUARD-001 phase 5: typed input, a create in flight or a retained
  // unknown-outcome attempt exists only on this screen until it is created.
  const formChanges = useFormChanges([type, title, instructions, scheduledLocal, dueDate, assignedTo, priority,
    engagementKind, selectedProducts, deliveryPurpose, deliveryNote]);
  const leaveGuard = useUnsavedChanges(
    ambiguous ? 'unconfirmed' : pending || ackPending ? 'saving'
      : ackAttempt !== null || formChanges.dirty ? 'dirty' : null,
    'Takip işi',
  );
  /** A created record replaces this screen: drop protection, then navigate. */
  function finishCreate(...args: Parameters<typeof onCreated>) {
    leaveGuard.release();
    onCreated(...args);
  }
  const attempt = useRef<Attempt | null>(null);
  const pendingRef = useRef(false);
  const sourceRef = useRef(sourceId);
  const titleInitializedSourceRef = useRef<string | null>(null);
  const assigneeInitializedSourceRef = useRef<string | null>(null);
  const scheduleInitializedSourceRef = useRef<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sourceRef.current = sourceId;
    // An attempt is bound to its original source JobCard; a source change
    // abandons the old screen without ever replaying or migrating the attempt.
    attempt.current = null;
    setAmbiguous(false);
    setType('GENERAL_TASK');
    setTitle('');
    titleInitializedSourceRef.current = null;
    assigneeInitializedSourceRef.current = null;
    scheduleInitializedSourceRef.current = null;
    setInstructions('');
    setScheduledLocal('');
    setSuggestionFeedback('');
    setDueDate('');
    setAssignedTo('');
    setPriority('normal');
    setEngagementKind('FOLLOW_UP');
    setSelectedProducts([]);
    setDeliveryPurpose('SALE');
    setDeliveryNote('');
    setProductLimitError('');
    setPending(false);
    setSubmitError('');
    setFieldErrors({});
    setFatalError(null);
    pendingRef.current = false;
  }, [sourceId]);

  useEffect(() => {
    if (user.role === 'STAFF') return;
    let active = true;
    setState({ kind: 'loading' });
    (async () => {
      try {
        const sourceWithMeeting = getJobCard(sourceId).then(async (source) => ({
          source,
          meeting: source.type === 'SALES_MEETING'
            ? await getMeetingDetails(sourceId).catch(() => null)
            : null,
        }));
        const [{ source, meeting }, staff] = await Promise.all([
          sourceWithMeeting,
          listStaff('active'),
        ]);
        if (!active) return;
        const customerless = source.customer === null;
        const initialType = customerless ? 'GENERAL_TASK' : defaultFollowUpType(source.type);
        const explicitNextFollowUpAt = meeting?.nextFollowUpAt ?? null;
        const shouldLoadSuggestion = source.status === 'COMPLETED'
          && !customerless
          && (source.type === 'PRODUCT_DELIVERY' || source.type === 'SALES_MEETING')
          && explicitNextFollowUpAt === null;
        let suggestionScheduledAt: string | null = null;
        let suggestionFailed = false;
        if (shouldLoadSuggestion) {
          try {
            suggestionScheduledAt = (await getFollowUpSuggestion(sourceId)).scheduledAt;
          } catch {
            suggestionFailed = true;
          }
        }
        if (!active) return;
        const eligibleStaff = staff.filter((profile) => profile.user.isActive);
        setType(initialType);
        if (titleInitializedSourceRef.current !== source.id) {
          setTitle(defaultFollowUpTitle(source.title));
          titleInitializedSourceRef.current = source.id;
        }
        setEngagementKind(source.type === 'SALES_MEETING'
          ? source.engagementKind ?? 'FOLLOW_UP' : 'FOLLOW_UP');
        if (assigneeInitializedSourceRef.current !== source.id) {
          setAssignedTo(eligibleStaff.some((profile) => profile.user.id === source.assignedTo)
            ? source.assignedTo
            : '');
          assigneeInitializedSourceRef.current = source.id;
        }
        if (scheduleInitializedSourceRef.current !== source.id) {
          if (explicitNextFollowUpAt !== null) {
            setScheduledLocal(isoInstantToLocalDateTime(explicitNextFollowUpAt));
            setSuggestionFeedback('');
          } else if (suggestionScheduledAt !== null) {
            setScheduledLocal(isoInstantToLocalDateTime(suggestionScheduledAt));
            setSuggestionFeedback(
              'Sistem takip için 7 günlük hedefi başlangıç önerisi olarak gösterir. Gerekirse daha erken veya daha geç bir zaman seçebilirsiniz.',
            );
          } else if (shouldLoadSuggestion) {
            // Never recreate the old misleading "now + 1 hour" default when a
            // server-owned suggestion cannot be loaded. The form remains usable
            // and the manager can choose a time manually.
            setScheduledLocal('');
            setSuggestionFeedback(
              suggestionFailed
                ? 'Önerilen takip zamanı yüklenemedi. Planlanan zamanı manuel olarak seçebilirsiniz.'
                : 'Bu aralıkta otomatik öneri bulunamadı. Planlanan zamanı manuel olarak seçebilirsiniz.',
            );
          } else if (source.type === 'GENERAL_TASK') {
            setScheduledLocal(defaultScheduledLocalValue(new Date()));
            setSuggestionFeedback('');
          } else {
            setScheduledLocal('');
            setSuggestionFeedback('');
          }
          scheduleInitializedSourceRef.current = source.id;
        }
        setState({
          kind: 'ready', source,
          staff: eligibleStaff,
        });
      } catch (error) {
        if (active) setState(sourceLoadError(error));
      }
    })();
    return () => { active = false; };
  }, [reloadKey, sourceId, user.role]);

  useEffect(() => { if (submitError) errorRef.current?.focus(); }, [submitError]);

  const readySource = state.kind === 'ready' ? state.source : null;
  const { evaluation, previewing } = useCustomerSchedulePreview({
    engagementKind: engagementKind,
    type,
    customerId: readySource?.customerId ?? null,
    scheduledLocal,
    enabled: state.kind === 'ready' && type !== 'GENERAL_TASK' && readySource?.customerId != null,
  });
  const availableSlotType = type === 'SALES_MEETING' || type === 'PRODUCT_DELIVERY' ? type : null;
  const availableSlotSearch = useAvailableSlotSearch({
    type: availableSlotType ?? 'SALES_MEETING',
    customerId: readySource?.customerId ?? null,
    assignedTo: assignedTo || null,
    scheduledStartLocal: scheduledLocal,
    jobCardId: null,
    enabled: state.kind === 'ready' && availableSlotType !== null && readySource?.customerId != null,
  });

  function updateScheduledLocal(nextValue: string) {
    scheduleInitializedSourceRef.current = sourceRef.current;
    setScheduledLocal(nextValue);
  }

  function useAvailableSlot(slot: AvailableSlot) {
    updateScheduledLocal(isoInstantToLocalDateTime(slot.startsAt));
  }

  if (user.role === 'STAFF') {
    return <main className="workspace"><PageHeader fallbackTitle="Takip işi planla" /><ResultState status="403" title="Erişim yetkiniz yok"
      description="Takip işlerini yalnız yöneticiler oluşturabilir." /></main>;
  }
  if (state.kind === 'loading') {
    return <main className="task-create"><PageHeader fallbackTitle="Takip işi planla" /><LoadingSkeleton
      title="Takip işi hazırlanıyor" rows={6} /></main>;
  }
  if (state.kind === 'error') {
    return <main className="task-create"><PageHeader fallbackTitle="Takip işi planla" /><ResultState status={state.status}
      title={state.status === '404' ? 'Kaynak iş bulunamadı' : state.status === '403' ? 'Erişim yetkiniz yok' : 'Takip işi hazırlanamadı'}
      description={state.message}
      action={state.status === 'error'
        ? <button className="secondary-button" type="button" onClick={() => setReloadKey((value) => value + 1)}>Tekrar dene</button>
        : <button className="secondary-button" type="button" onClick={onCancel}>İşe dön</button>} />
    </main>;
  }
  if (fatalError) {
    return <main className="task-create"><PageHeader fallbackTitle="Takip işi planla" /><ResultState status={fatalError.status}
      title={fatalError.status === '403' ? 'Erişim yetkiniz yok' : fatalError.status === '404' ? 'Kaynak iş kullanılamıyor' : 'Takip işi oluşturulamadı'}
      description={fatalError.message}
      action={<button className="secondary-button" type="button" onClick={onCancel}>Kaynak işe dön</button>} />
    </main>;
  }

  const { source, staff } = state;
  if (source.type === 'SALE') {
    return <main className="task-create"><PageHeader fallbackTitle="Takip işi planla" /><ResultState status="error"
      title="Takip işi oluşturulamaz"
      description="Satış kaydı takip işi kaynağı değildir."
      action={<button className="secondary-button" type="button" onClick={onCancel}>Kaynak işe dön</button>} />
    </main>;
  }
  if (source.status !== 'COMPLETED') {
    return <main className="task-create"><PageHeader fallbackTitle="Takip işi planla" /><ResultState status="error"
      title="Takip işi oluşturulamaz"
      description="Yalnız tamamlanmış bir işten yeni takip işi oluşturulabilir."
      action={<button className="secondary-button" type="button" onClick={onCancel}>Kaynak işe dön</button>} />
    </main>;
  }

  const customerless = source.customer === null;
  const instructionCount = codePointLength(instructions);

  function changeType(nextType: 'PRODUCT_DELIVERY' | 'GENERAL_TASK' | 'SALES_MEETING') {
    if (customerless && nextType !== 'GENERAL_TASK') return;
    setType(nextType);
    setProductLimitError('');
    setFieldErrors((current) => ({
      ...current, type: undefined, scheduledAt: undefined, engagementKind: undefined, items: undefined,
    }));
  }

  function addSelectedProduct(product: Product) {
    if (selectedProducts.some((entry) => entry.product.id === product.id)) return;
    // The server rejects more than 25 initial lines; stop the selection here so
    // the extra product is never shown as added.
    if (selectedProducts.length >= MAX_INITIAL_DELIVERY_ITEMS) {
      setProductLimitError(DELIVERY_ITEMS_LIMIT_MESSAGE);
      return;
    }
    setProductLimitError('');
    setSelectedProducts((current) => [...current, { product, quantity: '1' }]);
  }

  function removeSelectedProduct(productId: string) {
    setProductLimitError('');
    setSelectedProducts((current) => current.filter((entry) => entry.product.id !== productId));
  }

  function updateSelectedQuantity(productId: string, value: string) {
    setSelectedProducts((current) => current.map((entry) => (
      entry.product.id === productId
        ? { ...entry, quantity: value }
        : entry
    )));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingRef.current) return;
    // Ambiguous outcome: only the frozen original attempt may be retried.
    if (ambiguous) {
      const attemptValue = attempt.current;
      if (attemptValue) await sendAttempt(attemptValue);
      return;
    }
    const nextErrors: FieldErrors = {};
    if (!title.trim()) nextErrors.title = 'Başlık zorunludur.';
    if (!instructions.trim()) nextErrors.followUpInstructions = 'Yeni takip işinin kapsamını yazın.';
    else if (instructionCount > 4_000) nextErrors.followUpInstructions = 'Takip kapsamı en fazla 4000 karakter olabilir.';
    if (!assignedTo) nextErrors.assignedTo = 'Sorumlu personel seçin.';
    if (type !== 'GENERAL_TASK' && !scheduledLocal) nextErrors.scheduledAt = 'Planlanan zamanı seçin.';
    if (type === 'SALES_MEETING' && !engagementKind) nextErrors.engagementKind = 'Görüşme türünü seçin.';
    if (customerless && type !== 'GENERAL_TASK') nextErrors.type = CUSTOMERLESS_FOLLOW_UP_EXPLANATION;
    // The backend creates the delivery lines atomically with the child card and
    // still validates the batch; this is only the browser-side counterpart.
    const invalidQuantityProduct = type === 'PRODUCT_DELIVERY'
      ? selectedProducts.find((entry) => parseProductQuantity(entry.quantity) === null)
      : undefined;
    if (type === 'PRODUCT_DELIVERY') {
      if (selectedProducts.length > MAX_INITIAL_DELIVERY_ITEMS) {
        nextErrors.items = DELIVERY_ITEMS_LIMIT_MESSAGE;
      } else if (selectedProducts.length === 0) nextErrors.items = 'En az bir ürün seçin.';
      else if (invalidQuantityProduct) {
        nextErrors.items = `${invalidQuantityProduct.product.name} için 1–999999999 arasında tam sayı adet girin.`;
      }
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError('Formdaki işaretli alanları kontrol edin.');
      return;
    }

    const sourceIdAtSubmit = sourceId;
    const base = {
      type,
      title: title.trim(),
      followUpInstructions: instructions.trim(),
      scheduledAt: scheduledLocal ? localDateTimeToIso(scheduledLocal) : null,
      assignedTo,
      priority,
      dueDate: type === 'SALES_MEETING' ? null : dueDate || null,
      contactId: null,
      ...(type === 'SALES_MEETING' ? { engagementKind } : {}),
    };
    const input: FollowUpCreateInput = type === 'SALES_MEETING'
      ? { ...base, type, engagementKind, clientActionId: crypto.randomUUID() }
      : type === 'PRODUCT_DELIVERY'
        ? {
          ...base,
          type,
          deliveryPurpose,
          deliveryNote: deliveryNote.trim() || null,
          items: selectedProducts.map((entry) => ({
            productId: entry.product.id,
            quantity: parseProductQuantity(entry.quantity)!,
          })),
          clientActionId: crypto.randomUUID(),
        }
        : { ...base, type, clientActionId: crypto.randomUUID() };
    const attemptValue: Attempt = { sourceId: sourceIdAtSubmit, input };
    attempt.current = attemptValue;
    await sendAttempt(attemptValue);
  }

  async function sendAttempt(attemptValue: Attempt) {
    pendingRef.current = true;
    setPending(true);
    setFieldErrors({});
    setSubmitError('');
    try {
      const requestSourceId = attemptValue.sourceId;
      const created = await createFollowUp(requestSourceId, attemptValue.input);
      if (sourceRef.current !== requestSourceId) return;
      attempt.current = null;
      setAmbiguous(false);
      finishCreate(created.id);
    } catch (error) {
      if (sourceRef.current !== attemptValue.sourceId) return;
      const apiError = error instanceof ApiError ? error : null;
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved; anything else keeps the frozen attempt so the
      // exact retry replays the original request against the original source.
      const definitive = isDefinitiveMutationError(apiError);
      if (!definitive) setAmbiguous(true);
      else setAmbiguous(false);
      if (!definitive) attempt.current = attemptValue;
      else attempt.current = null;
      if (apiError?.status === 403 || apiError?.code === 'FORBIDDEN') {
        setFatalError({ status: '403', message: 'Takip işi oluşturma yetkiniz artık bulunmuyor.' });
      } else if (apiError?.code === 'JOB_CARD_NOT_FOUND') {
        setFatalError({ status: '404', message: 'Kaynak iş artık kullanılamıyor.' });
      } else if (apiError?.code === 'CUSTOMER_NOT_FOUND') {
        setFatalError({ status: 'error', message: 'Kaynak işin müşteri kaydı artık kullanılamıyor.' });
      } else if (apiError?.code === 'FOLLOW_UP_SOURCE_NOT_COMPLETED'
        || apiError?.code === 'FOLLOW_UP_MAX_DEPTH_REACHED') {
        setFatalError({ status: 'error', message: errorMessage(apiError) });
      } else if (apiError?.code === 'FOLLOW_UP_INSTRUCTIONS_REQUIRED') {
        setFieldErrors({ followUpInstructions: errorMessage(apiError) });
        setSubmitError('Takip kapsamını kontrol edin.');
      } else if (apiError?.code === 'FOLLOW_UP_SOURCE_CUSTOMER_REQUIRED') {
        setType('GENERAL_TASK');
        setFieldErrors({ type: CUSTOMERLESS_FOLLOW_UP_EXPLANATION });
        setSubmitError(CUSTOMERLESS_FOLLOW_UP_EXPLANATION);
      } else if (apiError?.code === 'ASSIGNEE_NOT_FOUND') {
        setFieldErrors({ assignedTo: 'Seçilen personel artık kullanılamıyor.' });
        setSubmitError('Sorumlu personeli kontrol edin.');
      } else if (isPastStartAcknowledgementRequired(apiError)) {
        // JOB-010 release 2b: nothing was written; the same values are resent
        // with the customer acknowledgement the user fills in.
        setAckAttempt(attemptValue);
      } else {
        setSubmitError(apiError ? errorMessage(apiError) : 'Takip işi oluşturulamadı. Tekrar deneyin.');
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function confirmAcknowledgement(acknowledgement: PastStartAcknowledgement) {
    const attemptValue = ackAttempt;
    if (!attemptValue) return;
    setAckPending(true);
    setAckError('');
    try {
      const created = await createFollowUp(attemptValue.sourceId, {
        ...attemptValue.input,
        ...pastStartAcknowledgementPayload(acknowledgement),
      });
      setAckAttempt(null);
      finishCreate(created.id);
    } catch (caught) {
      setAckError(assignmentWindowErrorMessage(
        caught,
        caught instanceof ApiError ? errorMessage(caught) : 'Takip işi oluşturulamadı. Tekrar deneyin.',
      ));
    } finally {
      setAckPending(false);
    }
  }

  return <main className="task-create follow-up-create" data-follow-up-create="true">
    <PageHeader eyebrow="Yeni kayıt" description="Takip işi oluştur" fallbackTitle="Yeni iş" />
    <section className="follow-up-source-summary follow-up-create-source-summary" aria-labelledby="follow-up-create-source-title">
      <h2 id="follow-up-create-source-title" className="follow-up-create-source-heading">Kaynak iş</h2>
      <p className="follow-up-create-source-job-title">{source.title}</p>
      <RecordDescriptions ariaLabel="Kaynak iş özeti" items={[
        { key: 'type', label: 'İş türü', content: jobTypeLabels[source.type] },
        { key: 'customer', label: 'Müşteri', content: source.customer?.name ?? 'Müşteri bağlantısı yok' },
        { key: 'assignee', label: 'Sorumlu personel', content: source.assignee?.name ?? 'Belirtilmedi' },
        { key: 'completed', label: 'Tamamlanma tarihi', content: formatDate(source.workflowContext.lifecycle.approvedAt) },
      ]} />
    </section>
    {submitError && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{submitError}</div>}
    {ambiguous && <div className="detail-feedback" role="status">
      <p>İşlemin sonucu henüz doğrulanamadı. Özgün istek korunuyor; yeni işlemden önce tekrar deneyin.</p>
      <button type="button" className="primary-button" data-original-retry disabled={pending}
        onClick={() => { const attemptValue = attempt.current; if (attemptValue) void sendAttempt(attemptValue); }}>Özgün isteği tekrar dene</button>
    </div>}
    <form ref={formChanges.ref} className="task-form follow-up-form" onSubmit={submit} noValidate>
      <fieldset disabled={pending || ambiguous}>
        <section className="follow-up-form-section" data-follow-up-section="task" aria-labelledby="follow-up-task-heading">
          <div className="follow-up-form-section-heading">
            <h2 id="follow-up-task-heading">Takip işi</h2>
            <p>Yeni işin amacını, başlığını ve kapsamını tanımlayın.</p>
          </div>
          <div className="field-group"><label htmlFor="follow-up-type">İş türü</label>
            <select id="follow-up-type" value={type} aria-invalid={fieldErrors.type ? true : undefined}
              aria-describedby={customerless ? 'follow-up-type-help' : fieldErrors.type ? 'follow-up-type-error' : undefined}
              onChange={(event) => changeType(event.target.value as 'PRODUCT_DELIVERY' | 'GENERAL_TASK' | 'SALES_MEETING')}>
              <option value="GENERAL_TASK">Genel görev</option>
              <option value="PRODUCT_DELIVERY" disabled={customerless}>Ürün teslimi</option>
              <option value="SALES_MEETING" disabled={customerless}>Satış görüşmesi</option>
            </select>
            {customerless && <p id="follow-up-type-help" className="form-help">{CUSTOMERLESS_FOLLOW_UP_EXPLANATION}</p>}
            {fieldErrors.type && !customerless && <span id="follow-up-type-error" className="field-error">{fieldErrors.type}</span>}
          </div>
          <div className="field-group"><label htmlFor="follow-up-title">Başlık</label>
            <input id="follow-up-title" required maxLength={255} value={title}
              aria-invalid={fieldErrors.title ? true : undefined}
              aria-describedby={fieldErrors.title ? 'follow-up-title-error' : undefined}
              onChange={(event) => setTitle(event.target.value)} />
            {fieldErrors.title && <span id="follow-up-title-error" className="field-error">{fieldErrors.title}</span>}
          </div>
          <div className="field-group"><label htmlFor="follow-up-instructions">Yeni takip işinin kapsamı / talimatları <span aria-hidden="true">*</span></label>
            <textarea id="follow-up-instructions" required rows={6} value={instructions}
              aria-invalid={fieldErrors.followUpInstructions ? true : undefined}
              aria-describedby={[
                'follow-up-instructions-help',
                counterState(4000 - instructionCount) !== 'hidden' ? 'follow-up-instructions-count' : null,
                fieldErrors.followUpInstructions ? 'follow-up-instructions-error' : null,
              ].filter(Boolean).join(' ')}
              onChange={(event) => setInstructions(event.target.value)} />
            <p id="follow-up-instructions-help" className="form-help">Bu alan yeni görevin kapsamıdır. Önceki işin operasyon notları otomatik olarak kopyalanmaz.</p>
            <ProgressiveCounter
              remaining={4000 - instructionCount}
              dataCounter="follow-up-instructions"
            >{instructionCount}/4000 karakter</ProgressiveCounter>
            {fieldErrors.followUpInstructions && <span id="follow-up-instructions-error" className="field-error">{fieldErrors.followUpInstructions}</span>}
          </div>
          {type === 'PRODUCT_DELIVERY' && <div className="follow-up-delivery-items" data-follow-up-delivery-items="true">
            <h2 id="follow-up-products-heading">Ürünler ve miktarlar</h2>
            <p className="form-help">Teslim edilecek en az bir ürün ve miktar seçin. Ürünler iş oluşturulurken kaydedilir.</p>
            <ProductSelect load={loadDeliveryProducts}
              selectedProducts={selectedProducts.map((entry) => entry.product)}
              onAdd={addSelectedProduct}
              onRemove={removeSelectedProduct}
              renderQuantity={(product) => <>
                <label htmlFor={`follow-up-delivery-quantity-${product.id}`}>Miktar<span className="sr-only">: {product.name}</span></label>
                <input className="form-control" id={`follow-up-delivery-quantity-${product.id}`} {...quantityInput} required
                  value={selectedProducts.find((entry) => entry.product.id === product.id)!.quantity}
                  aria-invalid={fieldErrors.items ? true : undefined}
                  aria-describedby={fieldErrors.items ? 'follow-up-items-error' : undefined}
                  onChange={(event) => updateSelectedQuantity(product.id, event.target.value)} />
              </>} />
            {productLimitError && <span className="field-error" role="alert">{productLimitError}</span>}
            {fieldErrors.items && <span id="follow-up-items-error" className="field-error">{fieldErrors.items}</span>}
            <div className="task-field-pair">
              <div className="field-group"><label htmlFor="follow-up-delivery-purpose">Teslim amacı</label>
                <select id="follow-up-delivery-purpose" value={deliveryPurpose}
                  onChange={(event) => setDeliveryPurpose(event.target.value as DeliveryPurpose)}>
                  {DELIVERY_PURPOSES.map((purpose) => (
                    <option key={purpose} value={purpose}>{DELIVERY_PURPOSE_LABELS[purpose]}</option>
                  ))}
                </select>
              </div>
              <div className="field-group"><label htmlFor="follow-up-delivery-note">Teslim notu (isteğe bağlı)</label>
                <textarea id="follow-up-delivery-note" rows={3} value={deliveryNote}
                  onChange={(event) => setDeliveryNote(event.target.value)} />
              </div>
            </div>
          </div>}
        </section>
        <section className="follow-up-form-section" data-follow-up-section="assignment" aria-labelledby="follow-up-assignment-heading">
          <div className="follow-up-form-section-heading">
            <h2 id="follow-up-assignment-heading">Atama</h2>
            <p>Kaynak işten gelen müşteri bağlamını koruyup sorumlu kişiyi belirleyin.</p>
          </div>
          <div className="follow-up-customer-context" data-follow-up-customer-readonly>
            <span className="field-label">Müşteri</span>
            <p className="fixed-field-value">{source.customer?.name ?? 'Müşteri bağlantısı yok'}</p>
            <p className="form-help">Müşteri kaynak işten alınır ve bu sayfada değiştirilemez.</p>
          </div>
          <div className="task-field-pair">
            <div className="field-group"><label htmlFor="follow-up-assignee">Sorumlu personel</label>
              <select id="follow-up-assignee" required value={assignedTo}
                aria-invalid={fieldErrors.assignedTo ? true : undefined}
                aria-describedby={fieldErrors.assignedTo ? 'follow-up-assignee-error' : undefined}
                onChange={(event) => setAssignedTo(event.target.value)}>
                <option value="">Seçin</option>{staff.map((profile) => <option key={profile.user.id} value={profile.user.id}>{profile.user.name}</option>)}
              </select>
              {fieldErrors.assignedTo && <span id="follow-up-assignee-error" className="field-error">{fieldErrors.assignedTo}</span>}
            </div>
            <div className="field-group"><label htmlFor="follow-up-priority">Öncelik</label>
              <select id="follow-up-priority" value={priority} onChange={(event) => setPriority(event.target.value as JobCardPriority)}>
                <option value="low">Düşük</option><option value="normal">Normal</option><option value="high">Yüksek</option><option value="urgent">Acil</option>
              </select>
            </div>
          </div>
          {type === 'SALES_MEETING' && <div className="field-group"><label htmlFor="follow-up-engagement-kind">Görüşme / ziyaret türü</label>
            <select id="follow-up-engagement-kind" required value={engagementKind}
              aria-invalid={fieldErrors.engagementKind ? true : undefined}
              onChange={(event) => setEngagementKind(event.target.value as JobCardEngagementKind)}>
              {JOB_CARD_ENGAGEMENT_KINDS.map((kind) => <option key={kind} value={kind}>{JOB_CARD_ENGAGEMENT_LABELS[kind]}</option>)}
            </select>
            {fieldErrors.engagementKind && <span className="field-error">{fieldErrors.engagementKind}</span>}
          </div>}
        </section>
        <section className="follow-up-form-section" data-follow-up-section="planning" aria-labelledby="follow-up-planning-heading">
          <div className="follow-up-form-section-heading">
            <h2 id="follow-up-planning-heading">Planlama</h2>
            <p>Zamanı belirleyin ve personelin uygun saatlerini gözden geçirin.</p>
          </div>
          <div className="task-field-pair">
            <div className="field-group">
              <WheelDateTimeField
                mode="datetime"
                id="follow-up-scheduled-at"
                value={scheduledLocal}
                onChange={updateScheduledLocal}
                required={type !== 'GENERAL_TASK'}
                invalid={Boolean(fieldErrors.scheduledAt)}
                aria-describedby={fieldErrors.scheduledAt ? 'follow-up-scheduled-at-error' : undefined}
                label={`Planlanan zaman${type === 'GENERAL_TASK' ? ' (isteğe bağlı)' : ''}`}
              />
              <ScheduleQuickControls
                value={scheduledLocal}
                durationMinutes={CANONICAL_DURATION_MINUTES?.[type] ?? null}
                disabled={pending || ambiguous}
                onSelect={updateScheduledLocal}
              />
              {fieldErrors.scheduledAt && <span id="follow-up-scheduled-at-error" className="field-error">{fieldErrors.scheduledAt}</span>}
            </div>
            {type !== 'SALES_MEETING' && <div className="field-group">
              <WheelDateTimeField
                mode="date"
                id="follow-up-due-date"
                value={dueDate}
                onChange={setDueDate}
                label="Son tarih (isteğe bağlı)"
              />
            </div>}
          </div>
          {suggestionFeedback && <p className="field-status" role="status">{suggestionFeedback}</p>}
          <CustomerScheduleNotice
            evaluation={evaluation}
            mode="manager"
          />
          {previewing && <p className="field-status" role="status">Müşteri planı kontrol ediliyor…</p>}
          <AvailableSlotsNotice
            {...availableSlotSearch}
            selectedStartLocal={scheduledLocal}
            onSelect={useAvailableSlot}
          />
        </section>
      </fieldset>
      <div className="form-actions">
        <button className="secondary-button" type="button" onClick={onCancel} disabled={pending || ambiguous}>Vazgeç</button>
        <button className="primary-button" type="submit" disabled={pending || ambiguous}>{pending ? 'Oluşturuluyor…' : 'Takip işini oluştur'}</button>
      </div>
    </form>
    <PastStartAcknowledgementDrawer
      open={ackAttempt !== null}
      description="Planlanan başlangıç saati geçti. Takip işini oluşturmak için müşterinin güncel durumunu onaylayın."
      guardedByParent
      pending={ackPending}
      error={ackError}
      onShiftToFuture={() => {
        updateScheduledLocal(defaultScheduledLocalValue(new Date()));
        setAckAttempt(null);
        setAckError('');
        setSubmitError('');
      }}
      onDismiss={() => { if (!ackPending) { setAckAttempt(null); setAckError(''); } }}
      onConfirm={(acknowledgement) => { void confirmAcknowledgement(acknowledgement); }}
    />
  </main>;
}
