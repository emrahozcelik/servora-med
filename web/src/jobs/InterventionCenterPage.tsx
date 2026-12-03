import { useMemo, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { buildContextState, contextReturnHref } from '../shell/context-return';
import { HorizontalControlStrip } from '../ui/HorizontalControlStrip';
import { PageHeader } from '../ui/PageHeader';
import { SettingsTabs } from '../ui/antd/SettingsTabs';
import type { CurrentUser } from '../services/api';
import { paths } from '../paths';
import { InterventionDataScopeField } from './InterventionDataScopeField';
import {
  interventionFilterHref, interventionFilterParams, interventionReturnTarget, readInterventionDataScope, readInterventionDateSelection,
  setInterventionDataScope, syncInterventionReturn, type InterventionDataScope,
} from './intervention-filters';
import { useInterventionQueue } from './useInterventionQueue';
import { formatRecoveryInstant, formatScheduledSlotRange } from './assignment-transfer-helpers';
import { INTERVENTION_FILTERS, type InterventionFilter, type InterventionItem } from './intervention-queue-api';
import {
  jobTypeLabel, assignmentOfferStateLabels, assignmentOfferUrgentReasonLabels,
  changeRequestReasonLabels,
} from './job-labels';
import { RECOVERY_RISK_LEVEL_LABELS, RECOVERY_RISK_REASON_LABELS } from './recovery-risk-presentation';
import { SignalGlyph } from '../ui/signal-icons';
import { InterventionHistoryView } from './InterventionHistoryView';
import { InterventionTrackingView } from './InterventionTrackingView';
import { useInterventionReturn, useRestoreInterventionReturn } from './intervention-return';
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
          data-return-target={item.jobCardId}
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

function InterventionActiveView({ user, returnKey, scope }: {
  user: CurrentUser; returnKey: string; scope: InterventionDataScope;
}) {
  const restoration = useInterventionReturn(returnKey, 'active');
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const filter = INTERVENTION_FILTERS.find(value => value === params.get('filter')) ?? restoration.pending?.filter ?? 'ALL';
  const queue = useInterventionQueue(filter, scope);

  function setFilter(value: InterventionFilter) {
    if (value === filter) return;
    params.set('filter', value);
    navigate({ search: params.toString() }, { preventScrollReset: true, state: location.state });
  }
  const panel = useRef<HTMLElement>(null);
  const returnState = useMemo(() => buildContextState(location, interventionReturnTarget(location.state, paths.interventionReports)), [location]);
  const activeRows = queue.page?.items ?? [];

  useRestoreInterventionReturn(restoration, queue.phase, panel);

  const isStale = queue.phase === 'stale';
  const isLoading = queue.phase === 'loading';
  const countLabel = queue.phase === 'ready' && queue.page
    ? `${queue.page.totals.jobs} iş · ${queue.page.totals.cases} açık vaka`
    : 'Güncel sayım alınamadı';

  return (
    <section ref={panel} data-intervention-center="true" data-intervention-state={
      isStale ? 'stale' : queue.phase === 'ready' && activeRows.length === 0 ? 'empty' : queue.phase
    } data-intervention-phase="active" data-intervention-role={user.role}>
      {queue.page && <section className="intervention-summary" aria-label="Müdahale özeti"
        tabIndex={-1} data-intervention-return-fallback={
          queue.phase === 'ready' && activeRows.length > 0 ? true : undefined
        }>
        <strong>{countLabel}</strong>
        <span>Sunucu değerlendirmesi: <time dateTime={queue.page.evaluatedAt}>{displayInstant(queue.page.evaluatedAt)}</time></span>
      </section>}
      <HorizontalControlStrip activeKey={filter} className="intervention-filters" role="group" label="Müdahale türüne göre filtrele">
        {INTERVENTION_FILTERS.map((value) => {
          const label = FILTER_LABELS[value];
          const count = queue.page?.filterCounts[value];
          return <button key={value} type="button" data-intervention-filter={
            value === 'ALL' ? 'all' : value === 'APPOINTMENT_RISK' ? 'appointment-risk'
              : value === 'CHANGE_REQUEST' ? 'staff-requests' : value === 'ASSIGNMENT_OFFER' ? 'offers' : 'unaccepted'
          } aria-pressed={filter === value} className={filter === value ? 'intervention-filter is-active' : 'intervention-filter'}
            onClick={() => setFilter(value)}>{label}{count !== undefined && queue.phase === 'ready' ? ` · ${count}` : ''}</button>;
        })}
      </HorizontalControlStrip>
      {isStale && <div className="intervention-stale" role="status" aria-live="polite">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-warning" size={18} /></span>
        <span>{queue.issue ?? 'Liste değişti. Gösterilen kayıtlar güncel olmayabilir.'}</span>
        <button className="secondary-button" type="button" onClick={queue.refresh} disabled={queue.refreshing}>
          {queue.refreshing ? 'Yenileniyor…' : 'Listeyi yenile'}
        </button>
      </div>}
      {queue.phase === 'error' && <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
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
      {queue.phase === 'forbidden' && <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
        <p>Bu alana erişim yetkiniz yok.</p>
        <Link className="secondary-button" to={paths.jobs}>İşlere dön</Link>
      </div>}
      {isLoading && <p className="intervention-loading" role="status">Müdahale listesi yükleniyor…</p>}
      {queue.phase === 'ready' && activeRows.length === 0 && <p className="intervention-empty" role="status" tabIndex={-1} data-intervention-return-fallback>Bu filtrede müdahale gerektiren iş yok.</p>}
      {(queue.phase === 'ready' || isStale) && activeRows.length > 0 && <ol className="intervention-list" aria-label="Müdahale gerektiren işler">
        {activeRows.map((item) => <InterventionCard key={item.jobCardId} item={item} returnState={returnState}
          onOpen={(jobId) => restoration.remember(jobId, filter)} />)}
      </ol>}
      {(queue.phase === 'ready' || isStale) && queue.page?.nextCursor && <button className="secondary-button intervention-load-more"
        type="button" onClick={queue.loadMore} disabled={isStale || queue.appending}>
        {queue.appending ? 'Yükleniyor…' : 'Daha fazla yükle'}
      </button>}
      {queue.phase === 'ready' && queue.page?.nextRefreshAt && <p className="intervention-refresh-hint">Sonraki güncelleme: {displayInstant(queue.page.nextRefreshAt)}</p>}
    </section>
  );
}

const PANEL_ID = 'intervention-view';
const VIEWS = [
  { key: 'active' as const, label: 'Müdahale gerekenler' },
  { key: 'tracking' as const, label: 'Yanıt beklenenler' },
  { key: 'history' as const, label: 'Geçmiş' },
];

export function InterventionCenterPage({ user }: { user: CurrentUser }) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const requestedView = params.get('view');
  const view = VIEWS.find(item => item.key === requestedView)?.key ?? 'active';
  const scope = readInterventionDataScope(params);
  const { range } = readInterventionDateSelection(params);
  const linkedReport = interventionReturnTarget(
    syncInterventionReturn(location.state, paths.interventionReports, scope, range),
    paths.interventionReports,
  );
  const reportPath = linkedReport ? contextReturnHref(linkedReport)
    : interventionFilterHref(paths.interventionReports, interventionFilterParams(scope, range));
  const returnKey = `servora.interventions.return:${user.organizationId}:${user.id}${scope === 'ALL' ? '' : `:${scope}`}`;
  const panels = {
    active: <InterventionActiveView key={returnKey} user={user} returnKey={returnKey} scope={scope} />,
    tracking: <InterventionTrackingView key={returnKey} returnKey={returnKey} scope={scope} />,
    history: <InterventionHistoryView key={returnKey} returnKey={returnKey} scope={scope} />,
  };
  const tabs = VIEWS.map(item => {
    const selection = interventionFilterParams(scope, range);
    if (item.key !== 'active') selection.set('view', item.key);
    return { ...item, to: interventionFilterHref(paths.interventions, selection), state: location.state };
  });

  return (
    <main className="workspace intervention-center">
      <PageHeader fallbackTitle="Müdahale Merkezi" />
      <SettingsTabs items={tabs} activeKey={view} ariaLabel="Müdahale Merkezi görünümleri" panelId={PANEL_ID} scrollable />
      <div className="intervention-center-tools">
        <InterventionDataScopeField value={scope} onChange={value => {
          setInterventionDataScope(params, value);
          navigate({ search: params.toString() }, {
            preventScrollReset: true,
            state: syncInterventionReturn(location.state, paths.interventionReports, value, range),
          });
        }} />
        <Link className="secondary-button" aria-label="Müdahale Operasyon Analizi" state={buildContextState(location)}
          to={reportPath}>
          Operasyon Analizi
        </Link>
      </div>
      {VIEWS.map(({ key }) => (
        <div key={key} id={`${PANEL_ID}-${key}`} role="tabpanel"
          aria-labelledby={`${PANEL_ID}-${key}-tab`} hidden={key !== view}>
          {key === view && panels[key]}
        </div>
      ))}
    </main>
  );
}
