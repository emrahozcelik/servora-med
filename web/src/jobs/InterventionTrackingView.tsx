import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { paths } from '../paths';
import { buildContextState } from '../shell/context-return';
import { priorityChipLabels } from '../ui/PriorityChip';
import { EmptyState } from '../ui/antd/EmptyState';
import { formatDurationDeltaMs } from '../ui/duration';
import { SignalGlyph } from '../ui/signal-icons';
import { formatRecoveryInstant, formatScheduledSlotRange } from './assignment-transfer-helpers';
import { useInterventionReturn, useRestoreInterventionReturn } from './intervention-return';
import { interventionReturnTarget, type InterventionDataScope } from './intervention-filters';
import { getInterventionTrackingPage, type TrackingItem } from './intervention-tracking-api';
import { jobTypeLabel } from './job-labels';
import { useInterventionFeed } from './useInterventionFeed';

const OFFER_SOURCE_LABELS = {
  DECLINED: 'Teklif reddedildi',
  RELEASED: 'İş geri bırakıldı',
  EXPIRED: 'Yanıt süresi doldu',
  WITHDRAWN_PLANNED_WINDOW_PASSED: 'Planlanan zaman geçmişti',
  OPEN_URGENT: 'Acil teklif yanıtlanmamıştı',
};
const DECISION_LABELS = {
  REASSIGN: 'Yeni personel atandı',
  RESCHEDULE: 'Yeni zaman verildi',
  REOFFER: 'Teklif yeniden gönderildi',
};

type CausalSource = Exclude<TrackingItem['recovery']['sources'][number], { role: 'CONTEXT' }>;

function sourceLabel(source: CausalSource): string {
  switch (source.kind) {
    case 'OFFER': return OFFER_SOURCE_LABELS[source.state];
    case 'CHANGE_REQUEST': return source.resolution === 'RESCHEDULED'
      ? 'Personel talebi çözüldü (yeni zaman)' : 'Personel talebi çözüldü (düzeltme)';
    case 'UNACCEPTED_PAST_START': return 'Kabul edilmeden başlangıç geçmişti'
      + ` (önceki plan: ${formatRecoveryInstant(source.previousScheduledAt)})`;
  }
}

function TrackingCard({ item, evaluatedAt, returnState, onOpen }: {
  item: TrackingItem;
  evaluatedAt: string;
  returnState: ReturnType<typeof buildContextState>;
  onOpen: (target: string) => void;
}) {
  const { offer, recovery } = item;
  const previous = recovery.sources.filter(source => source.role !== 'CONTEXT').map(sourceLabel);
  // Tracking membership proves a positive duration. JS truncates PostgreSQL fractions below 1 ms.
  const deadline = formatDurationDeltaMs(Math.max(1, Date.parse(offer.acceptanceDueAt) - Date.parse(evaluatedAt)));
  const interval = item.scheduledAt !== null
    ? formatScheduledSlotRange(item.scheduledAt, item.scheduledEndsAt)
    : item.scheduledEndsAt === null ? 'Belirtilmemiş' : `Bitiş ${formatRecoveryInstant(item.scheduledEndsAt)}`;
  return (
    <li className="intervention-card intervention-tracking-card" data-tracking-job={item.jobCardId}>
      <article>
        <div className="intervention-card-statuses">
          <span className="intervention-status intervention-tracking-status">
            <SignalGlyph name="clock" size={18} /> Yanıt bekleniyor
          </span>
          <span className="intervention-status intervention-priority">
            Kayıtlı öncelik: {priorityChipLabels[item.priority]}
          </span>
        </div>
        <h3 className="intervention-card-title">{jobTypeLabel(item.jobType)} — {item.customer?.name ?? 'Müşteri belirtilmemiş'}</h3>
        <p className="intervention-card-job-title">{item.title}</p>
        <dl className="intervention-facts">
          <div><dt>Personel</dt><dd>{item.assignee.name}{item.assignee.active ? '' : ' · Pasif'}</dd></div>
          <div><dt>Planlanan zaman</dt><dd>{interval}</dd></div>
          <div><dt>Yanıt için son zaman</dt><dd>
            <time dateTime={offer.acceptanceDueAt}>{formatRecoveryInstant(offer.acceptanceDueAt)}</time>
            {' · '}{deadline.label}
          </dd></div>
        </dl>
        <p className="intervention-case-summary">
          Önceki durum: {previous.join(' · ')} → {DECISION_LABELS[offer.openedReason]}
          {recovery.continuesOfferId && ' · önceki müdahale yeniden düzenlendi'}
        </p>
        {recovery.sources.some(source => source.role === 'CONTEXT') && <p className="intervention-case-facts">
          Müdahale sırasında açık personel talebi vardı (bu kararla çözülmedi).
        </p>}
        <Link
          className="primary-button intervention-open-job"
          to={paths.job(item.jobCardId)}
          state={returnState}
          data-return-target={item.jobCardId}
          aria-label={`İşi incele: ${item.title}`}
          onClick={event => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen(item.jobCardId);
          }}
        >İşi incele</Link>
      </article>
    </li>
  );
}

export function InterventionTrackingView({ returnKey, scope }: { returnKey: string; scope: InterventionDataScope }) {
  const read = useCallback((cursor: string | undefined, signal: AbortSignal) => getInterventionTrackingPage(cursor, signal, scope), [scope]);
  const feed = useInterventionFeed(read, 'Yanıt bekleyen müdahaleler yenilenemedi.');
  const location = useLocation();
  const returnState = useMemo(() => buildContextState(location, interventionReturnTarget(location.state, paths.interventionReports)), [location]);
  const restoration = useInterventionReturn(returnKey, 'tracking');
  const panel = useRef<HTMLElement>(null);
  useRestoreInterventionReturn(restoration, feed.phase, panel);

  const { page, phase, issue, paginationIssue, appending, refreshing, refresh, loadMore } = feed;
  const items = page?.items ?? [];
  const isReady = phase === 'ready';
  const isStale = phase === 'stale';
  const isEmpty = isReady && items.length === 0;
  const paginationDisabled = refreshing || appending || (isStale && !paginationIssue);
  const paginationAction = isStale && paginationIssue ? refresh : loadMore;
  const paginationLabel = refreshing ? 'Yenileniyor…' : appending ? 'Yükleniyor…'
    : paginationIssue ? (isStale ? 'Listeyi yenile' : 'Tekrar dene') : 'Daha fazla yükle';
  const paginationButton = useRef<HTMLButtonElement | null>(null);
  const removedWithFocus = useRef(false);
  const firstAppendedIndex = useRef<number | null>(null);
  const setPaginationButton = useCallback((button: HTMLButtonElement | null) => {
    // React detaches the ref before removing the focused DOM node.
    if (!button && paginationButton.current && paginationButton.current === document.activeElement) {
      removedWithFocus.current = true;
    }
    paginationButton.current = button;
  }, []);

  useLayoutEffect(() => {
    const index = firstAppendedIndex.current;
    if (!appending && !refreshing) firstAppendedIndex.current = null;
    if (!removedWithFocus.current) return;
    removedWithFocus.current = false;
    if (document.activeElement !== document.body) return;
    const target = index === null ? null
      : panel.current?.querySelectorAll<HTMLElement>('[data-return-target]')[index];
    (target ?? panel.current?.querySelector<HTMLElement>('[data-intervention-return-fallback]'))?.focus();
  }, [appending, page, refreshing]);

  return (
    <section ref={panel} data-intervention-phase="tracking" data-intervention-state={isEmpty ? 'empty' : phase}>
      {page && <section className="intervention-summary" aria-label="Yanıt bekleyen müdahalelerin özeti">
        <strong>{isReady ? `${page.totalJobs} iş yanıt bekliyor` : 'Güncel sayım alınamadı'}</strong>
        <span>Sunucu değerlendirmesi: <time dateTime={page.evaluatedAt}>{formatRecoveryInstant(page.evaluatedAt)}</time></span>
      </section>}
      <p className="intervention-tracking-note">Yalnız kaydı tutulan müdahaleler listelenir.</p>
      {phase === 'loading' && <p className="intervention-loading" role="status">Yanıt bekleyen müdahaleler yükleniyor…</p>}
      {isStale && !paginationIssue && <div className="intervention-stale" role="status">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-warning" size={18} /></span>
        <span>{issue ?? 'Liste değişti. Gösterilen kayıtlar güncel olmayabilir.'}</span>
        <button className="secondary-button" type="button" onClick={refresh} disabled={refreshing}>
          {refreshing ? 'Yenileniyor…' : 'Listeyi yenile'}
        </button>
      </div>}
      {phase === 'error' && <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
        <span className="intervention-message-icon"><SignalGlyph name="timeline-danger" size={18} /></span>
        <p>{issue ?? 'Yanıt bekleyen müdahaleler yüklenemedi.'}</p>
        <button className="secondary-button" type="button" onClick={refresh}>Tekrar dene</button>
      </div>}
      {phase === 'forbidden' && <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
        <p>Bu alana erişim yetkiniz yok.</p>
        <Link className="secondary-button" to={paths.jobs}>İşlere dön</Link>
      </div>}
      {isEmpty && <div role="status" tabIndex={-1} data-intervention-return-fallback>
        <EmptyState title="Yanıt bekleyen müdahale yok." />
      </div>}
      {(isReady || isStale) && page && items.length > 0 && <>
        <h2 className="intervention-section-title" tabIndex={-1} data-intervention-return-fallback>Yanıt bekleyen müdahaleler</h2>
        <ol className="intervention-list" aria-label="Yanıt bekleyen müdahaleler">
          {items.map(item => <TrackingCard key={item.jobCardId} item={item} evaluatedAt={page.evaluatedAt}
            returnState={returnState} onOpen={restoration.remember} />)}
        </ol>
      </>}
      {(isReady || isStale) && page?.nextCursor && (
        <div className={paginationIssue
          ? `intervention-pagination ${isStale ? 'intervention-stale' : 'intervention-error'}`
          : 'intervention-pagination'}>
          <div className="intervention-pagination-message" role="status">
            {paginationIssue && issue && <>
              <span className="intervention-message-icon">
                <SignalGlyph name={isStale ? 'timeline-warning' : 'timeline-danger'} size={18} />
              </span>
              <span>{issue}</span>
            </>}
          </div>
          <button ref={setPaginationButton} type="button" className="secondary-button" aria-disabled={paginationDisabled}
            onClick={() => {
              if (paginationDisabled) return;
              firstAppendedIndex.current = isStale ? null : items.length;
              paginationAction();
            }}>{paginationLabel}</button>
        </div>
      )}
    </section>
  );
}
