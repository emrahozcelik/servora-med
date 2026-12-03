import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { InterventionDataScopeField } from '../jobs/InterventionDataScopeField';
import {
  interventionCalendarInstant, interventionFilterHref, interventionFilterParams, interventionRangeError,
  readInterventionDataScope, readInterventionDateRange, setInterventionDataScope,
} from '../jobs/intervention-filters';
import { paths } from '../paths';
import { SignalGlyph } from '../ui/signal-icons';
import { buildContextState } from '../shell/context-return';
import { InterventionReportDetails } from './InterventionReportDetails';
import { InterventionReportMetrics } from './InterventionReportMetrics';
import {
  INTERVENTION_METRICS, interventionReportSearch, type InterventionMetric, type InterventionReportSelection,
} from './intervention-report-api';
import { formatReportNumber, METRIC_LABELS, REPORT_DAYS, reportClock } from './intervention-report-presentation';
import { resolveDatePreset, type ReportDatePreset } from './report-range';
import { ReportDateRangeForm, ReportErrorState, ReportShell } from './report-shell';
import { useInterventionReport } from './useInterventionReport';
import './intervention-operations-report.css';

const TITLE = 'Müdahale Operasyon Analizi';
const PRESETS = [
  { id: 'last7', label: 'Son 7 gün' },
  { id: 'last30', label: 'Son 30 gün' },
] as const;
const DETAILS_ID = 'rapor-ayrintilari';

function readSelection(search: string): InterventionReportSelection {
  const query = new URLSearchParams(search);
  const metrics = query.getAll('metric');
  return {
    ...readInterventionDateRange(query),
    dataScope: readInterventionDataScope(query),
    metric: metrics.length === 1 ? INTERVENTION_METRICS.find(metric => metric === metrics[0]) ?? null : null,
  };
}

export function InterventionOperationsReport() {
  const location = useLocation();
  const navigate = useNavigate();
  const selection = useMemo(() => readSelection(location.search), [location.search]);
  const { page, pending, error, restart, refresh, loadMore } = useInterventionReport(selection);
  const [filterError, setFilterError] = useState<{ search: string; message: string } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const focusDetails = useRef(location.hash === `#${DETAILS_ID}` && selection.metric !== null);
  const message = filterError?.search === location.search ? filterError.message : '';
  const from = selection.fromDate ?? page?.range.fromDate ?? '';
  const to = selection.toDate ?? page?.range.toDate ?? '';
  const returnState = buildContextState({
    pathname: location.pathname,
    search: `?${interventionReportSearch({ ...selection, fromDate: from, toDate: to })}`,
    hash: `#${DETAILS_ID}`,
  });
  const centerPath = interventionFilterHref(paths.interventions, interventionFilterParams(selection.dataScope, {
    fromDate: from, toDate: to,
  }));

  useEffect(() => {
    const alert = errorRef.current;
    if (!message || !alert) return;
    alert.focus({ preventScroll: true });
    alert.scrollIntoView?.({ block: 'center' });
  }, [filterError, message]);

  useEffect(() => {
    if (!focusDetails.current || !selection.metric || pending !== null) return;
    focusDetails.current = false;
    detailsHeading.current?.focus();
  }, [pending, selection.metric]);

  function updateSelection(next: InterventionReportSelection) {
    const filters = !next.fromDate && from && to ? { ...next, fromDate: from, toDate: to } : next;
    const search = interventionReportSearch(filters).toString();
    setFilterError(null);
    if (search === location.search.slice(1)) return;
    let state: unknown = location.state;
    const origin = location.state?.from;
    if (origin?.pathname === paths.interventions) {
      const centerSearch = new URLSearchParams(origin.search);
      setInterventionDataScope(centerSearch, filters.dataScope);
      for (const field of ['fromDate', 'toDate'] as const) {
        if (filters[field]) centerSearch.set(field, filters[field]);
        else centerSearch.delete(field);
      }
      const query = centerSearch.toString();
      state = buildContextState({ pathname: paths.interventions, search: query ? `?${query}` : '' });
    }
    navigate({ search }, { preventScrollReset: true, state });
  }

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const fromDate = String(data.get('from') ?? '');
    const toDate = String(data.get('to') ?? '');
    const problem = interventionRangeError(fromDate, toDate);
    if (problem) {
      setFilterError({ search: location.search, message: problem });
      return;
    }
    updateSelection({ ...selection, fromDate, toDate });
  }

  function applyPreset(preset: ReportDatePreset) {
    if (!page) return;
    const range = resolveDatePreset(preset, page.range.timeZone);
    updateSelection({ ...selection, fromDate: range.from, toDate: range.to });
  }

  function showDetails(metric: InterventionMetric) {
    if (selection.metric === metric) {
      detailsHeading.current?.focus();
      return;
    }
    focusDetails.current = true;
    updateSelection({ ...selection, metric });
  }

  if (error === 'forbidden') return (
    <ReportShell title={TITLE} current="interventions">
      <ReportErrorState title="Rapor görüntülenemiyor" message="Bu rapora erişim yetkiniz yok." />
    </ReportShell>
  );

  return (
    <ReportShell title={TITLE} current="interventions">
      <div className="intervention-report">
        <div className="intervention-report-tools">
          <InterventionDataScopeField value={selection.dataScope}
            onChange={dataScope => updateSelection({ ...selection, dataScope })} />
          <label className="intervention-report-cohort">
            <span>Ayrıntı listesi</span>
            <select value={selection.metric ?? ''} onChange={event => updateSelection({
              ...selection, metric: INTERVENTION_METRICS.find(metric => metric === event.currentTarget.value) ?? null,
            })}>
              <option value="">Yalnızca özet</option>
              {INTERVENTION_METRICS.map(metric => <option key={metric} value={metric}>{METRIC_LABELS[metric]}</option>)}
            </select>
          </label>
          {location.state?.from?.pathname !== paths.interventions && <Link className="secondary-button"
            state={buildContextState(location)} to={centerPath}>Müdahale Merkezi</Link>}
        </div>
        <ReportDateRangeForm formKey={`${from}/${to}`} from={from} to={to} filterError={message} errorRef={errorRef}
          onSubmit={applyRange} onPreset={applyPreset} presetsDisabled={!page} presetOptions={PRESETS}
          formClass="intervention-report-range" />
        {page && <div className="intervention-report-period">
          <div>
            <div><strong>Tarih aralığı</strong>{' '}{REPORT_DAYS.formatRange(
              new Date(interventionCalendarInstant(page.range.fromDate)), new Date(interventionCalendarInstant(page.range.toDate)),
            )}</div>
            <div><strong>Sunucu değerlendirmesi</strong>{' '}
              <time dateTime={page.evaluatedAt}>{reportClock(page.range.timeZone).format(new Date(page.evaluatedAt))}</time>
              {' · '}{page.range.timeZone}</div>
          </div>
          <button type="button" className="secondary-button" onClick={refresh} disabled={pending !== null}>Raporu yenile</button>
        </div>}
        <div role="status" aria-atomic="true" className={`intervention-report-status${restart ? ' intervention-report-status--restart' : ''}`}>
          {pending === 'first' && (restart ? <span>Rapor değişti. İlk sayfa yeniden yükleniyor…</span> : 'Rapor yükleniyor…')}
          {pending === 'more' && 'Sonraki sayfa yükleniyor…'}
          {pending === null && restart && page && <span>
            Rapor değişti. <time dateTime={page.evaluatedAt}>{reportClock(page.range.timeZone).format(new Date(page.evaluatedAt))}</time>
            {' değerlendirmesinin ilk sayfası gösteriliyor.'}
          </span>}
          {restart && (pending === 'first' || page) && <span className="intervention-report-restart-icon" aria-hidden="true">
            <SignalGlyph name="timeline-neutral" size={18} />
          </span>}
        </div>
        {error === 'first' && <ReportErrorState title="Rapor yüklenemedi"
          message={restart ? 'Güncel rapor alınamadı. İlk sayfayı tekrar yükleyin.' : 'Rapor şu anda alınamadı.'}
          onRetry={refresh} />}
        {selection.metric && <section className="intervention-report-section" id={DETAILS_ID} aria-labelledby="intervention-report-detail-heading">
          <h2 id="intervention-report-detail-heading" tabIndex={-1} ref={detailsHeading}>{METRIC_LABELS[selection.metric]} — Ayrıntılar</h2>
          {selection.metric === 'REPEAT' && <p>Tarih aralığındaki doğrulanmış tekrar teklifleri. Etkin teklif, aynı teklif hâlâ kuyruktaysa işaretlenir.</p>}
          {page?.detail && <>
            <p>{page.detail.total === 0 ? 'Bu seçimde eşleşen kayıt yok.'
              : `${formatReportNumber(page.detail.total)} kaydın ${formatReportNumber(page.detail.items.length)} tanesi gösteriliyor.`}</p>
            {page.detail.items.length > 0 && <InterventionReportDetails page={page} returnState={returnState} />}
            {error === 'more' && <p role="alert">Sonraki sayfa yüklenemedi. Yeniden deneyin.</p>}
            {page.detail.nextCursor && <button type="button" className="secondary-button intervention-report-more"
              onClick={() => { focusDetails.current = true; loadMore(); }} disabled={pending !== null}>
              {error === 'more' ? 'Tekrar dene' : 'Daha fazla yükle'}
            </button>}
          </>}
        </section>}
        {page && <InterventionReportMetrics summary={page.summary} onDetails={showDetails} />}
      </div>
    </ReportShell>
  );
}
