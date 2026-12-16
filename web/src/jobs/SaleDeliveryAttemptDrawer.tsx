import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';

import { ApiError } from '../services/api';
import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { SignalGlyph } from '../ui/signal-icons';
import { apiFieldError } from './api-field-error';
import type { DeliveryContinuity } from './delivery-continuity-api';
import {
  buildSaleDeliveryAttemptBody,
  postDeliveryAttempt,
  type SaleDeliveryAttemptRequest,
  type SaleDeliveryAttemptReceipt,
  type SaleDeliveryAttemptTarget,
} from './delivery-attempt-api';
import { isAmbiguousMutationError } from './mutation-attempt-error';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import { SaleApprovalDeliverySection } from './SaleApprovalDeliverySection';
import {
  buildSaleDeliveryRequest,
  createSaleDeliveryDraft,
  firstInvalidField,
  hasSaleDeliveryErrors,
  mapSaleDeliveryServerError,
  type SaleDeliveryDraft,
  type SaleDeliveryErrors,
  type SaleDeliveryField,
  type SaleDeliverySource,
} from './sale-approval-delivery';
import './sale-delivery-attempt.css';

/** The lifecycle-note bound the server applies to `reason`. */
export const SALE_DELIVERY_ATTEMPT_REASON_MAX = 2_000;

const CONFIRMATION_TEXT = 'Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit ediyorum.';
const CONFIRMATION_INFO = 'Önceki teslimata başlanmış · Teslim edilmiş ürün kaydı bulunmuyor';

/**
 * One clear Turkish message per definitive conflict. None of them suggests an
 * unlinked delivery: reconciliation and an open/completed attempt are states a
 * manager must read, not routes around the chain.
 */
const CONFLICT_MESSAGES: Record<string, string> = {
  VERSION_CONFLICT:
    'Satış başka bir işlemle güncellendi. Girdileriniz korundu; güncel durumu inceleyip tekrar deneyin.',
  SALE_DELIVERY_ATTEMPTS_CHANGED:
    'Teslim denemeleri bu sırada değişti. Girdileriniz korundu; güncel durumu inceleyip tekrar deneyin.',
  SALE_DELIVERY_OPEN_OR_COMPLETED:
    'Bu satışta açık veya tamamlanmış bir teslim var. Girdileriniz korundu; güncel durumu inceleyin.',
  SALE_DELIVERY_CHAIN_CONFLICT:
    'Teslim denemesi zinciri bu istekle çelişiyor. Girdileriniz korundu; güncel durumu inceleyin.',
  SALE_DELIVERY_RECONCILIATION_REQUIRED:
    'Teslim geçmişi mutabakat gerektiriyor. Girdileriniz korundu; güncel durumu inceleyin.',
  SALE_DELIVERY_CONFIRMATION_REQUIRED:
    'Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit edin.',
  SALE_NOT_ELIGIBLE:
    'Bu satış için yeni teslim denemesi açılamıyor. Girdileriniz korundu; güncel durumu inceleyin.',
  SALE_DELIVERY_ATTEMPTS_DISABLED:
    'Teslim denemesi özelliği bu kurulumda kapalı.',
  // A technical read bound, not a product rule: the server refuses a new
  // attempt when the sale already has DELIVERY_CHAIN_READ_LIMIT attempts.
  DELIVERY_CHAIN_LIMIT:
    'Bu satış için yeni teslim denemesi açılamıyor: deneme sayısı teknik sınıra ulaştı. '
    + 'Girdileriniz korundu; destek için sistem yöneticinize başvurun.',
};

const UNKNOWN_OUTCOME_MESSAGE =
  'İşlemin sonucu doğrulanamadı. Girdileriniz korundu; aynı istekle tekrar deneyebilirsiniz.';
const REOPEN_MESSAGE =
  'Bu işlem artık geçerli değil; formu kapatıp yeniden açın.';
const FALLBACK_MESSAGE = 'Teslimat oluşturulamadı. Lütfen tekrar deneyin.';

type Baseline = {
  saleVersion: number;
  previousDeliveryId: string | null;
  previousVersion: number | null;
  confirmationRequired: boolean;
};

function baselineFrom(continuity: DeliveryContinuity): Baseline {
  return {
    saleVersion: continuity.saleVersion,
    previousDeliveryId: continuity.current?.id ?? null,
    previousVersion: continuity.current?.version ?? null,
    confirmationRequired: continuity.confirmationRequired,
  };
}

function codePoints(value: string): number {
  return Array.from(value).length;
}

function receiptText(receipt: SaleDeliveryAttemptReceipt, replacement: boolean): string {
  return `${replacement ? 'Yeni teslimat denemesi oluşturuldu' : 'Teslimat oluşturuldu'}`
    + ` · ${receipt.attemptNumber}. teslimat denemesi`;
}

/**
 * SALE-003.1C §6: the manager's delivery-attempt form. One owned
 * `ResponsiveFormDrawer`, the approval delivery fields reused through
 * `SaleApprovalDeliverySection` in `attempt` mode, one submit. The server owns
 * eligibility; the drawer only builds the contract body, maps definitive
 * answers to their controls and freezes an ambiguous attempt for a deliberate
 * retry with the same `clientActionId`.
 */
export function SaleDeliveryAttemptDrawer(props: {
  title: string;
  saleId: string;
  /** The continuity answer the drawer opened on (the baseline for the body). */
  continuity: DeliveryContinuity;
  source: SaleDeliverySource;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onCommitted: (receipt: string, tone?: 'confirmed' | 'info') => Promise<void>;
  onActionStart: () => void;
  /** The page's canonical detail re-read after a conflict. */
  onRefresh: () => Promise<boolean>;
  /** A direct continuity re-read so a manual retry can use the fresh versions. */
  onReloadContinuity: () => Promise<DeliveryContinuity | null>;
}): ReactNode {
  const {
    title, saleId, continuity, source, triggerRef, onClose, onCommitted,
    onActionStart, onRefresh, onReloadContinuity,
  } = props;
  const replacement = continuity.availableAction === 'OPEN_REPLACEMENT';
  const confirmationRequired = continuity.confirmationRequired;
  const [baseline, setBaseline] = useState<Baseline>(() => baselineFrom(continuity));
  const [draft, setDraft] = useState<SaleDeliveryDraft>(() => ({
    ...createSaleDeliveryDraft(source, new Date()),
    enabled: true,
  }));
  /** The prefilled draft the drawer opened with; edits are measured against it. */
  const [initialDraft] = useState(draft);
  const [deliveryErrors, setDeliveryErrors] = useState<SaleDeliveryErrors | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [confirmationError, setConfirmationError] = useState('');
  const [message, setMessage] = useState('');
  const [messageFocusSeq, setMessageFocusSeq] = useState(0);
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  /** A conflict left a state the open form can no longer express. */
  const [submitBlocked, setSubmitBlocked] = useState(false);

  const id = useId();
  const reasonId = `${id}-reason`;
  const reasonHelpId = `${id}-reason-help`;
  const reasonErrorId = `${id}-reason-error`;
  const confirmId = `${id}-confirm`;
  const confirmLabelId = `${id}-confirm-label`;
  const confirmErrorId = `${id}-confirm-error`;
  const messageId = `${id}-message`;

  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const clientActionIdRef = useRef<string>(crypto.randomUUID());
  const attemptBodyRef = useRef<SaleDeliveryAttemptRequest | null>(null);
  const failureSeqRef = useRef(0);
  /** The last answer focused a field, so its message must not steal focus. */
  const skipMessageFocusRef = useRef(false);

  const replacementBlocked = replacement
    && (baseline.previousDeliveryId === null || baseline.previousVersion === null);
  const confirmationGatesSubmit = confirmationRequired && !confirmed
    && !replacementBlocked && !submitBlocked;
  const submitDisabled = pending || submitBlocked || replacementBlocked
    || (confirmationRequired && !confirmed);

  // UI-GUARD-001 phase 4: the attempt exists only in this drawer until the
  // server commits it. Leaving the page while it is edited, in flight or of
  // unknown outcome (the exact retry is kept only here) asks first. The record
  // is the page (pathname); closing the drawer itself is not a page leave.
  const edited = reason.trim() !== '' || confirmed
    || JSON.stringify(draft) !== JSON.stringify(initialDraft);
  const leaveGuard = useUnsavedChanges(
    uncertain ? 'unconfirmed' : pending ? 'saving' : edited ? 'dirty' : null,
    'Teslimat denemesi',
    { sameRecord: samePathname },
  );

  // The message node mounts in the same commit as the state change, so focus
  // must be requested after render, never synchronously from the handler.
  useEffect(() => {
    if (messageFocusSeq === 0 || skipMessageFocusRef.current) return;
    messageRef.current?.focus();
  }, [messageFocusSeq]);

  function dismiss() {
    if (pending) return;
    onClose();
  }

  /** Show a drawer-level message and move focus to it unless a field owns it. */
  function announce(text: string, options?: { keepFieldFocus?: boolean }) {
    setMessage(text);
    skipMessageFocusRef.current = options?.keepFieldFocus === true;
    setMessageFocusSeq((value) => value + 1);
  }

  function onDraftChange(patch: Partial<SaleDeliveryDraft>, touched?: SaleDeliveryField) {
    setDraft((current) => ({ ...current, ...patch }));
    setDeliveryErrors((current) => {
      if (!current || !touched) return current;
      const fields = { ...current.fields };
      delete fields[touched];
      const lines = touched === 'items' ? {} : current.lines;
      const next = { ...current, fields, lines };
      return hasSaleDeliveryErrors(next) ? next : null;
    });
  }

  function target(): SaleDeliveryAttemptTarget | null {
    if (!replacement) return { action: 'OPEN_FIRST' };
    if (baseline.previousDeliveryId === null || baseline.previousVersion === null) return null;
    return {
      action: 'OPEN_REPLACEMENT',
      previousDeliveryId: baseline.previousDeliveryId,
      expectedPreviousVersion: baseline.previousVersion,
    };
  }

  /** The reason/confirmation errors the drawer owns inside a VALIDATION_ERROR. */
  function drawerFieldErrors(error: ApiError): { reason: string | null; confirmation: string | null } {
    if (error.code !== 'VALIDATION_ERROR') return { reason: null, confirmation: null };
    const raw = error.details?.fieldErrors;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { reason: null, confirmation: null };
    }
    const keys = Object.keys(raw as Record<string, unknown>);
    return {
      reason: keys.includes('reason') ? apiFieldError(error, 'reason', error.message) : null,
      confirmation: keys.includes('notDeliveredConfirmed')
        ? apiFieldError(error, 'notDeliveredConfirmed', error.message)
        : null,
    };
  }

  /**
   * A definitive conflict keeps the user's input. The page re-reads its
   * canonical detail and the drawer re-reads the continuity view; when the
   * fresh answer still describes the same action, a deliberate resubmit is a
   * new intent at the fresh versions. Otherwise the form is frozen and the
   * user is told to reopen it.
   */
  async function rereadAfterConflict() {
    const [fresh] = await Promise.all([onReloadContinuity(), onRefresh()]);
    if (!fresh) {
      // P2-02: a failed re-read leaves nothing the open form can trust; the
      // next deliberate submit would be built from a view that no longer
      // exists. Freeze it and ask for a reopen instead of leaving it live.
      setSubmitBlocked(true);
      setMessage((current) => `${current} ${REOPEN_MESSAGE}`.trim());
      return;
    }
    const freshReplacement = fresh.availableAction === 'OPEN_REPLACEMENT';
    const sameShape = fresh.availableAction !== 'NONE'
      && freshReplacement === replacement
      && fresh.confirmationRequired === confirmationRequired
      && (!freshReplacement || (fresh.current?.id != null && fresh.current.version != null));
    // P2-01: the class-2 confirmation belongs to one previous attempt
    // id+version. A fresh previous attempt (or a new version of it) cannot
    // inherit the user's statement about the old one, so it is unchecked and
    // the form is frozen; reason and delivery fields stay visible.
    const samePrevious = !replacement
      || (fresh.current?.id === baseline.previousDeliveryId
        && fresh.current.version === baseline.previousVersion);
    if (!sameShape || !samePrevious) {
      if (!samePrevious) setConfirmed(false);
      setSubmitBlocked(true);
      setMessage((current) => `${current} ${REOPEN_MESSAGE}`.trim());
      return;
    }
    setBaseline(baselineFrom(fresh));
  }

  async function handleDefinitive(caught: unknown) {
    if (!(caught instanceof ApiError)) {
      announce(FALLBACK_MESSAGE);
      return;
    }
    // A definitive answer ends this request. The server rejects a reused key
    // whose body changed, so the corrected resubmit is a new intent with a new
    // key; only the uncertain path keeps the original body and key.
    clientActionIdRef.current = crypto.randomUUID();
    attemptBodyRef.current = null;

    const conflict = CONFLICT_MESSAGES[caught.code];
    if (conflict !== undefined) {
      const confirmationCode = caught.code === 'SALE_DELIVERY_CONFIRMATION_REQUIRED';
      if (confirmationCode) {
        setConfirmationError('Önceki denemede müşteriye hiçbir ürün teslim edilmediğini teyit edin.');
        confirmRef.current?.focus();
      }
      announce(conflict, { keepFieldFocus: confirmationCode && confirmRef.current !== null });
      await rereadAfterConflict();
      return;
    }

    const mapped = mapSaleDeliveryServerError(caught, failureSeqRef.current + 1, 'attempt');
    if (mapped !== null && mapped.reread) {
      // A state answer (inactive customer / existing delivery): keep the input,
      // show the drawer message and re-read like a conflict.
      announce(mapped.message ?? caught.message);
      await rereadAfterConflict();
      return;
    }
    if (mapped !== null) {
      failureSeqRef.current = mapped.errors.seq;
      if (Object.keys(mapped.patch).length > 0) {
        setDraft((current) => ({ ...current, ...mapped.patch }));
      }
      const hasErrors = hasSaleDeliveryErrors(mapped.errors);
      setDeliveryErrors(hasErrors ? mapped.errors : null);
      if (mapped.message) {
        // A field error owns focus; the message is read without stealing it.
        if (hasErrors) setMessage(mapped.message);
        else announce(mapped.message);
      }
    }

    const { reason: nextReason, confirmation: nextConfirmation } = drawerFieldErrors(caught);
    if (nextReason !== null || nextConfirmation !== null) {
      setReasonError(nextReason ?? '');
      setConfirmationError(nextConfirmation ?? '');
      // Delivery fields own their focus through the shared section. Only focus a
      // drawer-owned control when no delivery field is invalid.
      if (mapped === null || !hasSaleDeliveryErrors(mapped.errors)) {
        if (nextReason !== null) reasonRef.current?.focus();
        else confirmRef.current?.focus();
      }
      return;
    }
    if (mapped === null) announce(caught.message || FALLBACK_MESSAGE);
  }

  async function send(body: SaleDeliveryAttemptRequest) {
    onActionStart();
    setPending(true);
    setMessage('');
    try {
      const receipt = await postDeliveryAttempt(saleId, body);
      setPending(false);
      // Committed: a leave held during the request may continue.
      leaveGuard.saved();
      onClose();
      await onCommitted(receiptText(receipt, replacement));
    } catch (caught) {
      setPending(false);
      if (isAmbiguousMutationError(caught)) {
        // The outcome is unknown: never resend automatically and never mint a
        // new key. Only the deliberate "Tekrar dene" repeats this exact body.
        setUncertain(true);
        announce(UNKNOWN_OUTCOME_MESSAGE);
        return;
      }
      setUncertain(false);
      await handleDefinitive(caught);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (uncertain) {
      if (attemptBodyRef.current) void send(attemptBodyRef.current);
      return;
    }
    if (submitBlocked || replacementBlocked) return;

    if (replacement) {
      const trimmed = reason.trim();
      if (trimmed.length === 0) {
        setReasonError('Yeni teslimat denemesi için gerekçe yazın.');
        reasonRef.current?.focus();
        return;
      }
      if (codePoints(trimmed) > SALE_DELIVERY_ATTEMPT_REASON_MAX) {
        setReasonError(`Gerekçe en fazla ${SALE_DELIVERY_ATTEMPT_REASON_MAX.toLocaleString('tr-TR')} karakter olabilir.`);
        reasonRef.current?.focus();
        return;
      }
    }
    if (confirmationRequired && !confirmed) {
      setConfirmationError('Devam etmek için önceki denemede hiçbir ürün teslim edilmediğini teyit edin.');
      confirmRef.current?.focus();
      return;
    }

    const built = buildSaleDeliveryRequest(draft, failureSeqRef.current + 1);
    if (!built.ok) {
      failureSeqRef.current = built.errors.seq;
      setDeliveryErrors(built.errors);
      return;
    }
    const resolvedTarget = target();
    if (resolvedTarget === null) {
      setSubmitBlocked(true);
      announce(REOPEN_MESSAGE);
      return;
    }

    setReasonError('');
    setConfirmationError('');
    setDeliveryErrors(null);
    setMessage('');
    const body = buildSaleDeliveryAttemptBody({
      clientActionId: clientActionIdRef.current,
      saleVersion: baseline.saleVersion,
      target: resolvedTarget,
      reason: replacement ? reason : null,
      confirmationRequired,
      notDeliveredConfirmed: confirmed,
      delivery: built.delivery,
    });
    attemptBodyRef.current = body;
    void send(body);
  }

  return <ResponsiveFormDrawer
    open
    title={title}
    onDismiss={dismiss}
    returnFocusRef={triggerRef}
    dismissDisabled={pending}
    rootClassName="sale-delivery-attempt-drawer-root"
  >
    <form
      className="sale-delivery-attempt-form"
      data-sale-delivery-attempt-form="true"
      onSubmit={submit}
      noValidate
    >
      {confirmationRequired && <p className="sale-delivery-attempt-info">
        <SignalGlyph name="exclamation" className="sale-delivery-attempt-icon" size={16} />
        <span>{continuity.evidenceClass === 'STARTED' ? CONFIRMATION_INFO
          : 'Önceki teslimatın sonucu belirsiz. Yalnızca hiçbir ürün teslim edilmediyse devam edin.'}</span>
      </p>}

      {replacement && <div className="field-group">
        <label htmlFor={reasonId}>Gerekçe</label>
        <textarea
          ref={reasonRef}
          id={reasonId}
          rows={3}
          required
          maxLength={SALE_DELIVERY_ATTEMPT_REASON_MAX}
          value={reason}
          disabled={pending || uncertain}
          aria-invalid={reasonError ? true : undefined}
          aria-describedby={reasonError ? `${reasonHelpId} ${reasonErrorId}` : reasonHelpId}
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError('');
          }}
        />
        <span className="form-help" id={reasonHelpId}>
          Yeni denemenin neden açıldığını yazın. En fazla
          {' '}{SALE_DELIVERY_ATTEMPT_REASON_MAX.toLocaleString('tr-TR')} karakter.
        </span>
        {reasonError && <p className="field-error" id={reasonErrorId} role="alert">{reasonError}</p>}
      </div>}

      <SaleApprovalDeliverySection
        mode="attempt"
        source={source}
        draft={draft}
        errors={deliveryErrors}
        pending={pending}
        uncertain={uncertain}
        onChange={onDraftChange}
      />

      {replacementBlocked && <p className="sale-delivery-attempt-message" role="alert">
        <SignalGlyph name="exclamation" className="sale-delivery-attempt-icon" size={16} />
        <span>Önceki teslim denemesi bilgisi okunamadı; formu kapatıp güncel durumu inceleyin.</span>
      </p>}
      {message && <p
        className="sale-delivery-attempt-message"
        id={messageId}
        ref={messageRef}
        role="alert"
        tabIndex={-1}
      >
        <SignalGlyph name="exclamation" className="sale-delivery-attempt-icon" size={16} />
        <span>{message}</span>
      </p>}

      {confirmationRequired && <div className="sale-delivery-attempt-confirm">
        <div className="form-checkbox-row">
          <input
            ref={confirmRef}
            id={confirmId}
            type="checkbox"
            checked={confirmed}
            disabled={pending || uncertain}
            aria-invalid={confirmationError ? true : undefined}
            aria-describedby={confirmationError ? confirmErrorId : undefined}
            onChange={(event) => {
              setConfirmed(event.target.checked);
              setConfirmationError('');
            }}
          />
          <label htmlFor={confirmId} id={confirmLabelId}>{CONFIRMATION_TEXT}</label>
        </div>
        {confirmationError && <p className="field-error" id={confirmErrorId} role="alert">{confirmationError}</p>}
      </div>}

      <div className="form-actions">
        <button type="button" className="secondary-button" disabled={pending} onClick={dismiss}>
          Vazgeç
        </button>
        <button
          type="submit"
          className="primary-button"
          disabled={submitDisabled}
          aria-describedby={confirmationGatesSubmit ? confirmLabelId : undefined}
        >
          {pending ? 'Oluşturuluyor…' : uncertain ? 'Tekrar dene' : title}
        </button>
      </div>
    </form>
  </ResponsiveFormDrawer>;
}
