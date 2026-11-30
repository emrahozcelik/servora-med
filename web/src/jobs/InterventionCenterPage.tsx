import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { buildContextState } from '../shell/context-return';
import { PageHeader } from '../ui/PageHeader';
import type { CurrentUser } from '../services/api';
import { paths } from '../paths';
import { useInterventionQueue } from './useInterventionQueue';
import { formatRecoveryInstant, formatScheduledSlotRange } from './assignment-transfer-helpers';
import { INTERVENTION_FILTERS, type InterventionFilter, type InterventionItem } from './intervention-queue-api';
import {
  jobTypeLabel, assignmentOfferStateLabels, assignmentOfferUrgentReasonLabels,
  changeRequestReasonLabels,
} from './job-labels';
import { RECOVERY_RISK_LEVEL_LABELS, RECOVERY_RISK_REASON_LABELS } from './recovery-risk-presentation';
import { SignalGlyph } from '../ui/signal-icons';
import './intervention-center.css';

const FILTER_LABELS: Record<InterventionFilter, string> = {
  ALL: 'Tümü',
  APPOINTMENT_RISK: 'Randevu riski',
  CHANGE_REQUEST: 'Personel talepleri',
  ASSIGNMENT_OFFER: 'Teklifler',
  UNACCEPTED_PAST_START: 'Kabul edilmemiş işler',
};

const PRIORITY_LABELS = { low: 'Düşük', normal: 'Normal', high: 'Yüksek', urgent: 'Acil' } as const;
const RISK_TONE: Record<string, string> = {
  CRITICAL: 'critical', HIGH: 'high', WATCH: 'watch', UNKNOWN: 'unknown', NORMAL: 'normal',
  NOT_APPLICABLE: 'unknown',
};
type PendingReturn = { scrollY: number; jobId: string; filter: InterventionFilter };

function readPendingReturn(key: string): PendingReturn | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<PendingReturn> | null;
    if (!saved?.filter || !INTERVENTION_FILTERS.includes(saved.filter)
      || typeof saved.scrollY !== 'number' || !Number.isFinite(saved.scrollY)
      || typeof saved.jobId !== 'string') return null;
    return { filter: saved.filter, scrollY: Math.max(0, saved.scrollY), jobId: saved.jobId };
  } catch {
    return null;
  }
}

function displayInstant(value: string | null): string {
  return value === null ? 'Belirtilmemiş' : formatRecoveryInstant(value);
}

function caseSummary(item: InterventionItem): string {
  const parts = item.cases.map((entry) => {
    if (entry.kind === 'CHANGE_REQUEST') {
      const reason = Object.entries(changeRequestReasonLabels).find(([code]) => code === entry.reasonCode)?.[1]
        ?? 'Neden belirtilmedi';
      return `Personel talebi · ${reason}`;
    }
    if (entry.kind === 'ASSIGNMENT_OFFER') {
      const state = Object.entries(assignmentOfferStateLabels).find(([code]) => code === entry.state)?.[1] ?? 'Durumu doğrulanamıyor';
      const urgency = entry.urgency
        ? Object.entries(assignmentOfferUrgentReasonLabels).find(([code]) => code === entry.urgency)?.[1]
        : null;
      return `Teklif ${state}${urgency ? ` · ${urgency}` : ''}`;
    }
    return 'Kabul edilmemiş iş';
  });
  return parts.slice(0, 2).join(' · ');
}

function caseFactSummary(item: InterventionItem): string {
  const facts = item.cases.slice(0, 2).map((entry) => {
    if (entry.kind === 'ASSIGNMENT_OFFER') return `Yanıt için son: ${displayInstant(entry.acceptanceDueAt)}`;
    if (entry.kind === 'CHANGE_REQUEST') return `Talep zamanı: ${displayInstant(entry.decisionSinceAt)}`;
    return `Başlangıç: ${displayInstant(item.scheduledAt)}`;
  });
  return facts.join(' · ');
}

function InterventionCard({ item, returnState, onOpen }: {
  item: InterventionItem;
  returnState: ReturnType<typeof buildContextState>;
  onOpen: (jobId: string) => void;
}) {
  const risk = item.recoveryRisk?.overallLevel ?? 'UNKNOWN';
  const riskLabel = RECOVERY_RISK_LEVEL_LABELS[risk];
  const mainRiskReason = item.recoveryRisk?.reasons.find(reason => reason.level === risk);
  const actualInterval = item.scheduledAt === null
    ? item.scheduledEndsAt === null
      ? 'Belirtilmemiş'
      : `Başlangıç belirtilmemiş · Bitiş ${formatRecoveryInstant(item.scheduledEndsAt)}`
    : formatScheduledSlotRange(item.scheduledAt, item.scheduledEndsAt);
  return (
    <li className="intervention-card" data-intervention-card={item.jobCardId}>
      <article>
        <div className="intervention-card-statuses">
          <span className={`intervention-status intervention-risk intervention-risk--${RISK_TONE[risk]}`}>
            <span aria-hidden="true">{risk === 'CRITICAL' || risk === 'HIGH' ? '!' : risk === 'WATCH' ? '◷' : '•'}</span>
            Risk: {riskLabel}
          </span>
          <span className="intervention-status intervention-priority">
            Kayıtlı öncelik: {PRIORITY_LABELS[item.priority]}
          </span>
        </div>
        <h2 className="intervention-card-title">{jobTypeLabel(item.type)} — {item.customer?.name ?? 'Müşteri belirtilmemiş'}</h2>
        <p className="intervention-card-job-title">{item.title}</p>
        {mainRiskReason && <p className="intervention-risk-reason">{RECOVERY_RISK_REASON_LABELS[mainRiskReason.code]}</p>}
        <Link
          className="primary-button intervention-open-job"
          to={paths.job(item.jobCardId)}
          state={returnState}
          data-return-job={item.jobCardId}
          aria-label={`İşi incele: ${item.title}`}
          onClick={(event) => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen(item.jobCardId);
          }}
        >İşi incele</Link>
        <dl className="intervention-facts">
          <div><dt>Personel</dt><dd>{item.assignee.name}{item.assignee.active ? '' : ' · Pasif'}</dd></div>
          <div><dt>Planlanan zaman</dt><dd>{actualInterval}</dd></div>
          {item.proposal && <div><dt>Personelin önerdiği zaman</dt><dd>{formatScheduledSlotRange(item.proposal.scheduledAt, item.proposal.scheduledEndsAt)}</dd></div>}
        </dl>
        <p className="intervention-case-summary">{caseSummary(item)}</p>
        <p className="intervention-case-facts">{caseFactSummary(item)}</p>
        <p className="intervention-case-count">{item.cases.length} açık vaka</p>
      </article>
    </li>
  );
}

export function InterventionCenterPage({ user }: { user: CurrentUser }) {
  const returnKey = `servora.interventions.return:${user.organizationId}:${user.id}`;
  const [pendingReturn, setPendingReturn] = useState(() => readPendingReturn(returnKey));
  const [filter, setFilter] = useState<InterventionFilter>(pendingReturn?.filter ?? 'ALL');
  const queue = useInterventionQueue(filter);
  const location = useLocation();
  const listRef = useRef<HTMLOListElement>(null);
  const returnState = useMemo(() => buildContextState(location), [location]);
  const rowCount = queue.page?.items.length ?? 0;
  const activeRows = queue.page?.items ?? [];

  useEffect(() => {
    if (queue.phase !== 'ready' || pendingReturn === null) return;
    const frame = window.requestAnimationFrame(() => {
      try {
        sessionStorage.removeItem(returnKey);
      } catch {
        // Storage access can change while a page is open.
      }
      window.scrollTo({ top: pendingReturn.scrollY, behavior: 'auto' });
      const target = Array.from(listRef.current?.querySelectorAll<HTMLAnchorElement>('[data-return-job]') ?? [])
        .find((link) => link.dataset.returnJob === pendingReturn.jobId);
      (target ?? listRef.current)?.focus({ preventScroll: true });
      setPendingReturn(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingReturn, queue.phase, returnKey]);

  function rememberReturn(jobId: string) {
    try {
      sessionStorage.setItem(returnKey, JSON.stringify({ scrollY: window.scrollY, jobId, filter }));
    } catch {
      // The browser's own history restoration remains available when storage is disabled.
    }
  }

  const isStale = queue.phase === 'stale';
  const isLoading = queue.phase === 'loading';
  const countLabel = queue.phase === 'ready' && queue.page
    ? `${queue.page.totals.jobs} iş · ${queue.page.totals.cases} açık vaka`
    : 'Güncel sayım alınamadı';

  return (
    <main className="workspace intervention-center" data-intervention-center="true" data-intervention-state={
      isStale ? 'stale' : queue.phase === 'ready' && rowCount === 0 ? 'empty' : queue.phase
    } data-intervention-phase="active" data-intervention-role={user.role}>
      <PageHeader fallbackTitle="Müdahale Merkezi" />
      {queue.page && <section className="intervention-summary" aria-label="Müdahale özeti">
        <strong>{countLabel}</strong>
        <span>Sunucu değerlendirmesi: <time dateTime={queue.page.evaluatedAt}>{displayInstant(queue.page.evaluatedAt)}</time></span>
      </section>}
      <h2 className="intervention-section-title">Müdahale gerekenler</h2>
      <div className="intervention-filters" role="group" aria-label="Müdahale türüne göre filtrele">
        {INTERVENTION_FILTERS.map((value) => {
          const label = FILTER_LABELS[value];
          const count = queue.page?.filterCounts[value];
          return <button key={value} type="button" data-intervention-filter={
            value === 'ALL' ? 'all' : value === 'APPOINTMENT_RISK' ? 'appointment-risk'
              : value === 'CHANGE_REQUEST' ? 'staff-requests' : value === 'ASSIGNMENT_OFFER' ? 'offers' : 'unaccepted'
          } aria-pressed={filter === value} className={filter === value ? 'intervention-filter is-active' : 'intervention-filter'}
            onClick={() => setFilter(value)}>{label}{count !== undefined && queue.phase === 'ready' ? ` · ${count}` : ''}</button>;
        })}
      </div>
      {isStale && <div className="intervention-stale" role="status" aria-live="polite">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-warning" size={18} /></span>
        <span>{queue.issue ?? 'Liste değişti. Gösterilen kayıtlar güncel olmayabilir.'}</span>
        <button className="secondary-button" type="button" onClick={queue.refresh} disabled={queue.refreshing}>
          {queue.refreshing ? 'Yenileniyor…' : 'Listeyi yenile'}
        </button>
      </div>}
      {queue.phase === 'error' && <div className="intervention-error" role="alert">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-danger" size={18} /></span>
        <p>{queue.issue ?? 'Müdahale listesi yüklenemedi.'}</p>
        <button className="secondary-button" type="button" onClick={queue.refresh} disabled={queue.refreshing}>Tekrar dene</button>
      </div>}
      {queue.phase === 'ready' && queue.issue && <div className="intervention-error" role="alert">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-danger" size={18} /></span>
        <p>{queue.issue}</p>
        <button className="secondary-button" type="button" onClick={queue.loadMore} disabled={queue.appending}>
          {queue.appending ? 'Yükleniyor…' : 'Tekrar dene'}
        </button>
      </div>}
      {queue.phase === 'forbidden' && <div className="intervention-error" role="alert">
        <p>Bu alana erişim yetkiniz yok.</p>
        <Link className="secondary-button" to={paths.jobs}>İşlere dön</Link>
      </div>}
      {isLoading && <p className="intervention-loading" role="status">Müdahale listesi yükleniyor…</p>}
      {queue.phase === 'ready' && activeRows.length === 0 && <p className="intervention-empty">Bu filtrede müdahale gerektiren iş yok.</p>}
      {(queue.phase === 'ready' || isStale) && <ol className="intervention-list" ref={listRef} tabIndex={-1} aria-label="Müdahale gerektiren işler">
        {activeRows.map((item) => <InterventionCard key={item.jobCardId} item={item} returnState={returnState}
          onOpen={rememberReturn} />)}
      </ol>}
      {(queue.phase === 'ready' || isStale) && queue.page?.nextCursor && <button className="secondary-button intervention-load-more"
        type="button" onClick={queue.loadMore} disabled={isStale || queue.appending}>
        {queue.appending ? 'Yükleniyor…' : 'Daha fazla yükle'}
      </button>}
      {queue.phase === 'ready' && queue.page?.nextRefreshAt && <p className="intervention-refresh-hint">Sonraki güncelleme: {displayInstant(queue.page.nextRefreshAt)}</p>}
    </main>
  );
}
