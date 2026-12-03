import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { paths } from '../paths';
import { SignalGlyph } from '../ui/signal-icons';
import { StatusChip } from '../ui/StatusChip';
import { fetchDeliveryContinuity, type DeliveryContinuity } from './delivery-continuity-api';
import { jobCardStatusLabel } from './job-labels';
import type { LinkedDelivery } from './jobs-api';
import './sale-pair.css';

/**
 * SALE-002 §8.1: the sale card's "Bağlı teslimat" panel. Rendered only when the
 * server exposes the link at all (`undefined` = not exposed → no panel); `null`
 * says no delivery was opened at approval.
 *
 * SALE-003.1B keeps this panel as the read-failure fallback of the "Teslimat"
 * section; it is no longer the primary sale surface. `inline` renders the same
 * facts without the card surface and heading, because the fallback then lives
 * inside the section's own card.
 */
export function LinkedDeliveryPanel(props: {
  linkedDelivery: LinkedDelivery | null | undefined;
  inline?: boolean;
}): ReactNode {
  const titleId = useId();
  if (props.linkedDelivery === undefined) return null;
  const delivery = props.linkedDelivery;
  const content = delivery === null
    ? <p>Henüz teslim işi açılmadı.</p>
    : delivery.id === null
      // The delivery is carried by another staff member: the sale owner sees
      // that it exists and how it progresses, without a link it cannot open.
      ? <p>Teslim işi açıldı, başka bir personel teslim ediyor · {jobCardStatusLabel(delivery.status)}</p>
      : <p>
          <a href={paths.job(delivery.id)} className={props.inline ? 'sale-delivery-link' : undefined}>
            Teslim işini aç
          </a>
          {' · '}
          {jobCardStatusLabel(delivery.status)}
        </p>;
  if (props.inline) {
    return <div className="sale-delivery-fallback-summary" data-sale-delivery-link="true">{content}</div>;
  }
  return <section className="sale-pair-note" aria-labelledby={titleId} data-sale-delivery-link="true">
    <h3 id={titleId} className="sale-pair-heading">Bağlı teslimat</h3>
    {content}
  </section>;
}

/**
 * SALE-002 §5.5/§8.1: the delivery card's provenance line. Shown only when the
 * server names a readable source sale, so no id leaks to a viewer who cannot
 * read it.
 */
export function DeliveryProvenanceLine(props: { sourceSaleId: string | null | undefined }): ReactNode {
  if (typeof props.sourceSaleId !== 'string' || props.sourceSaleId.length === 0) return null;
  return <p className="sale-pair-note" data-delivery-provenance="true">
    Satış kaydından oluşturuldu:{' '}
    <a href={paths.job(props.sourceSaleId)}>Satış kaydını aç</a>
  </p>;
}

/** Same display as the job detail's planned-time formatter. */
function formatScheduledAt(value: string | null): string {
  if (!value) return 'Belirtilmedi';
  return new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
    .format(new Date(value));
}

const RECONCILIATION_DECLARED = 'Mutabakat gerekiyor: Önceki teslimat iptal edilmiş ancak fiziksel '
  + 'teslimat beyanı bulunuyor. Yeni teslimat öncesinde ürünlerin fiziksel durumu netleştirilmelidir.';
const RECONCILIATION_UNVERIFIABLE = 'Mutabakat gerekiyor: Önceki teslimat geçmişi doğrulanamıyor.';
/**
 * P2-02: an invalid chain is not a reconciliation state, so it gets its own
 * single warning instead of the reconciliation line. It states what cannot be
 * read and who must look at it; it never numbers or orders the attempts.
 */
const INVALID_CHAIN_WARNING = 'Teslimat geçmişi doğrulanamıyor. Bağlı teslimat kayıtları tutarlı bir '
  + 'sıra oluşturmuyor; kayıtların yönetici tarafından incelenmesi gerekiyor.';

type ContinuityState =
  | { kind: 'loading' }
  | { kind: 'error' }
  /** `refreshing` keeps the last ready content on screen during a re-read. */
  | { kind: 'ready'; continuity: DeliveryContinuity; refreshing: boolean };

function scheduledDate(value: string | null): ReactNode {
  return value === null
    ? <span>Belirtilmedi</span>
    : <time dateTime={value}>{formatScheduledAt(value)}</time>;
}

/**
 * SALE-003.1B §6: the read-only "Teslimat" section of a sale, fed by
 * `GET /:id/delivery-continuity`. Slice B has no command, so this surface never
 * renders a write button — not even a disabled one. A failed read falls back to
 * the legacy `LinkedDeliveryPanel` with a reload-only control.
 */
export function SaleDeliverySection(props: {
  saleId: string;
  linkedDelivery: LinkedDelivery | null | undefined;
  /**
   * Job-detail canonical commit signal; a change re-reads the continuity view.
   * The page owns reconciliation, so this section never subscribes itself.
   */
  refreshKey?: string | number;
}): ReactNode {
  const titleId = useId();
  const [state, setState] = useState<ContinuityState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);
  const requestRef = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reloadRef = useRef<HTMLButtonElement>(null);
  /** True while a user-triggered reload has not produced its outcome yet. */
  const retryFocusPending = useRef(false);
  const { saleId, refreshKey } = props;

  useEffect(() => {
    let current = true;
    requestRef.current += 1;
    const requestId = requestRef.current;
    // P2-01: a background re-read keeps the last ready content on screen (no
    // loading flicker, no layout jump). Only the first read, or a read that
    // follows a failure, shows the loading state.
    setState((previous) => previous.kind === 'ready'
      ? { ...previous, refreshing: true }
      : { kind: 'loading' });
    void fetchDeliveryContinuity(saleId).then((continuity) => {
      // Only the latest request may update the state: a slower older response
      // must never overwrite a newer one.
      if (!current || requestRef.current !== requestId) return;
      setState({ kind: 'ready', continuity, refreshing: false });
    }).catch(() => {
      if (!current || requestRef.current !== requestId) return;
      setState({ kind: 'error' });
    });
    return () => { current = false; };
  }, [saleId, refreshKey, retry]);

  // P2-01: a successful reload removes the only control of the error state, so
  // focus moves to the section heading instead of falling back to <body>. A
  // reload that fails again lands back on the reload button.
  useEffect(() => {
    if (!retryFocusPending.current) return;
    if (state.kind === 'ready') {
      retryFocusPending.current = false;
      headingRef.current?.focus();
    } else if (state.kind === 'error') {
      reloadRef.current?.focus();
    }
  }, [state]);

  if (state.kind === 'error') {
    // The section keeps its own card, heading and live status line; the legacy
    // facts render inline so there is no card-in-card double border.
    const hasFallback = props.linkedDelivery !== undefined;
    return <section className="sale-pair-note sale-delivery" aria-labelledby={titleId}
      data-sale-delivery-section="error">
      <h2 id={titleId} ref={headingRef} tabIndex={-1}>Teslimat</h2>
      <p className="sale-delivery-error" role="status">
        <SignalGlyph name="exclamation" className="sale-delivery-error-icon" size={16} />
        <span>{hasFallback
          ? 'Teslimat geçmişi yüklenemedi. Bağlı teslimat özeti aşağıda; yeniden deneyebilirsiniz.'
          : 'Teslimat geçmişi yüklenemedi. Yeniden deneyebilirsiniz.'}</span>
      </p>
      <LinkedDeliveryPanel linkedDelivery={props.linkedDelivery} inline />
      <button ref={reloadRef} type="button" className="secondary-button"
        onClick={() => {
          retryFocusPending.current = true;
          setRetry((value) => value + 1);
        }}>
        Yeniden yükle
      </button>
    </section>;
  }

  if (state.kind === 'loading') {
    return <section className="sale-pair-note sale-delivery" aria-labelledby={titleId}
      aria-busy="true" data-sale-delivery-section="loading">
      <h2 id={titleId} ref={headingRef} tabIndex={-1}>Teslimat</h2>
      <p role="status" className="sale-pair-status">Teslimat bilgisi yükleniyor…</p>
    </section>;
  }

  const { continuity } = state;
  const busy = state.refreshing ? 'true' : undefined;
  if (continuity.chainStatus === 'INVALID') {
    // P2-02: the stored links do not form one trustworthy history. The section
    // shows one warning and the legacy linked-delivery facts so an existing
    // delivery card stays reachable; it never numbers attempts or claims order.
    return <section className="sale-pair-note sale-delivery" aria-labelledby={titleId}
      aria-busy={busy} data-sale-delivery-section="ready" data-delivery-chain="invalid"
      data-delivery-evidence-class={continuity.evidenceClass}>
      <h2 id={titleId} ref={headingRef} tabIndex={-1}>Teslimat</h2>
      <p className="sale-delivery-warning" data-delivery-chain-warning="true">
        <SignalGlyph name="exclamation" className="sale-delivery-warning-icon" size={16} />
        <span>{INVALID_CHAIN_WARNING}</span>
      </p>
      <LinkedDeliveryPanel linkedDelivery={props.linkedDelivery} inline />
    </section>;
  }

  const current = continuity.current;
  return <section className="sale-pair-note sale-delivery" aria-labelledby={titleId}
    aria-busy={busy} data-sale-delivery-section="ready"
    data-delivery-evidence-class={continuity.evidenceClass}>
    <h2 id={titleId} ref={headingRef} tabIndex={-1}>Teslimat</h2>
    {current === null
      ? <p>Henüz planlanmadı</p>
      : <>
        <p className="sale-delivery-status"><StatusChip status={current.status} /></p>
        <p className="sale-delivery-attempt">
          {continuity.previous.length > 0
            ? `${current.attemptNumber}. teslimat denemesi`
            : 'Teslim işi'}
        </p>
        <p className="sale-pair-status">Planlanan: {scheduledDate(current.scheduledAt)}</p>
        {current.id === null
          // The delivery is carried by another staff member; the sale owner
          // sees it exists and how it progresses, without an unreadable link.
          ? <p>Teslim işi açıldı, başka bir personel teslim ediyor</p>
          : <p><a href={paths.job(current.id)} className="sale-delivery-link">Teslim işini aç</a></p>}
      </>}
    {continuity.reconciliationRequired && <p className="sale-delivery-warning"
      data-delivery-reconciliation="true">
      <SignalGlyph name="exclamation" className="sale-delivery-warning-icon" size={16} />
      <span>
        {continuity.evidenceClass === 'UNVERIFIABLE' ? RECONCILIATION_UNVERIFIABLE : RECONCILIATION_DECLARED}
      </span>
    </p>}
    {continuity.previous.length > 0 && <details className="sale-delivery-history"
      data-delivery-history="true">
      <summary className="sale-delivery-history-summary">
        Önceki denemeler ({continuity.previous.length})
      </summary>
      <ul className="sale-delivery-history-list">
        {/* Chain order is oldest first; the newest previous attempt leads. */}
        {[...continuity.previous].reverse().map((attempt) => <li
          key={attempt.attemptNumber} className="sale-delivery-history-row">
          <span className="sale-delivery-history-number">{attempt.attemptNumber}. deneme</span>
          <span aria-hidden="true"> · </span>
          {scheduledDate(attempt.scheduledAt)}
          {attempt.reason !== null && <><span aria-hidden="true"> · </span><span>{attempt.reason}</span></>}
          <span aria-hidden="true"> · </span>
          <span>{jobCardStatusLabel(attempt.status)}</span>
        </li>)}
      </ul>
    </details>}
  </section>;
}
