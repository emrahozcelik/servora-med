import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useInterventionUrlCleanup } from '../jobs/useInterventionUrlCleanup';
import {
  INTERVENTION_INVALID_RANGE_NOTICE, interventionCalendarInstant, interventionFilterHref, interventionFilterParams,
  interventionRangeError, interventionReturnTarget, readInterventionDateSelection,
  syncInterventionReturn,
} from '../jobs/intervention-filters';
import { paths } from '../paths';
import { SessionReadError } from '../ui/SessionReadError';
import { SignalGlyph } from '../ui/signal-icons';
import { buildContextState } from '../shell/context-return';
import { InterventionReportDetails } from './InterventionReportDetails';
import { InterventionReportMetrics } from './InterventionReportMetrics';
import {
  INTERVENTION_METRICS, interventionReportSearch, type InterventionMetric, type InterventionReportSelection,
} from './intervention-report-api';
import { formatReportNumber, METRIC_LABELS, REPORT_DAYS, reportClock } from './intervention-report-presentation';
import { resolveDatePreset, type ReportDatePreset } from './report-range';
import { matchingReportPreset, ReportDateRangeForm, ReportErrorState, ReportShell } from './report-shell';
import { useInterventionReport } from './useInterventionReport';
import './intervention-operations-report.css';

const TITLE = 'Müdahale Operasyon Analizi';
const PRESETS = [
  { id: 'last7', label: 'Son 7 gün' },
  { id: 'last30', label: 'Son 30 gün' },
] as const;
const DETAILS_ID = 'rapor-ayrintilari';

function readSelection(search: string) {
  const query = new URLSearchParams(search);
  const metrics = query.getAll('metric');
  const { range, invalid } = readInterventionDateSelection(query);
  const selection: InterventionReportSelection = {
    ...range,
    metric: metrics.length === 1 ? INTERVENTION_METRICS.find(metric => metric === metrics[0]) ?? null : null,
  };
  return { selection, invalidRange: invalid };
}

export function InterventionOperationsReport({ onRevalidate }: { onRevalidate?: () => void } = {}) {
  useInterventionUrlCleanup();
  const location = useLocation();
  const navigate = useNavigate();
  const { selection, invalidRange } = useMemo(() => readSelection(location.search), [location.search]);
  const { page, pending, error, restart, refresh, loadMore } = useInterventionReport(selection);
  const stale = error === 'refresh';
  const [filterError, setFilterError] = useState<{ search: string; message: string } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const focusDetails = useRef(location.hash === `#${DETAILS_ID}` && selection.metric !== null);
  const message = filterError?.search === location.search ? filterError.message : '';
  const from = selection.fromDate ?? page?.range.fromDate ?? '';
  const to = selection.toDate ?? page?.range.toDate ?? '';
  const reportSearch = interventionReportSearch({ ...selection, fromDate: from, toDate: to }).toString();
  const reportContext = { ...location, search: reportSearch ? `?${reportSearch}` : '' };
  const returnState = buildContextState({ ...reportContext, hash: `#${DETAILS_ID}` },
    interventionReturnTarget(location.state, paths.interventions));
  const centerPath = interventionFilterHref(paths.interventions, interventionFilterParams({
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
    navigate({ search, hash: location.hash }, {
      preventScrollReset: true,
      state: syncInterventionReturn(location.state, paths.interventions, filters),
    });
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

  if (error === 'expired') return (
    <ReportShell title={TITLE} current="interventions">
      <SessionReadError onRevalidate={onRevalidate} onRetry={refresh} />
    </ReportShell>
  );
  if (error === 'forbidden') return (
    <ReportShell title={TITLE} current="interventions">
      <ReportErrorState title="Rapor görüntülenemiyor" message="Bu rapora erişim yetkiniz yok." />
    </ReportShell>
  );

  return (
    <ReportShell title={TITLE} current="interventions">
      <div className="intervention-report">
        {page && invalidRange && <p className="intervention-report-warning" role="alert">
          {INTERVENTION_INVALID_RANGE_NOTICE}
        </p>}
        <div className="intervention-report-tools">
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
            state={buildContextState(reportContext)} to={centerPath}>Müdahale Merkezi</Link>}
        </div>
        <ReportDateRangeForm formKey={`${from}/${to}`} from={from} to={to} filterError={message} errorRef={errorRef}
          onSubmit={applyRange} onPreset={applyPreset} presetsDisabled={!page} presetOptions={PRESETS}
          selectedPreset={page ? matchingReportPreset(from, to, page.range.timeZone, PRESETS, new Date(page.evaluatedAt)) : null}
          formClass="intervention-report-range" />
        {page && <div className={`intervention-report-period${stale ? ' intervention-report-warning' : ''}`}>
          <div>
            <div><strong>Tarih aralığı</strong>{' '}{REPORT_DAYS.formatRange(
              new Date(interventionCalendarInstant(page.range.fromDate)), new Date(interventionCalendarInstant(page.range.toDate)),
            )}</div>
            {stale && <strong role="alert">Rapor yenilenemedi. Son başarılı değerlendirme gösteriliyor.</strong>}
            <div><strong>{stale ? 'Son doğrulama' : 'Sunucu değerlendirmesi'}</strong>{' '}
              <time dateTime={page.evaluatedAt}>{reportClock(page.range.timeZone).format(new Date(page.evaluatedAt))}</time>
              {' · '}{page.range.timeZone}</div>
          </div>
          <button type="button" className="secondary-button" onClick={refresh} disabled={pending !== null}>Raporu yenile</button>
        </div>}
        <div role="status" aria-atomic="true" className={`intervention-report-status${restart ? ' intervention-report-status--restart' : ''}`}>
          {pending === 'first' && (restart ? <span>Rapor değişti. İlk sayfa yeniden yükleniyor…</span> : 'Rapor yükleniyor…')}
          {pending === 'more' && 'Sonraki sayfa yükleniyor…'}
          {pending === 'refresh' && (stale ? 'Tekrar deneniyor…' : 'Rapor yenileniyor…')}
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
              onClick={() => { focusDetails.current = true; loadMore(); }} disabled={pending !== null || error === 'refresh'}>
              {error === 'more' ? 'Tekrar dene' : 'Daha fazla yükle'}
            </button>}
          </>}
        </section>}
        {page && <InterventionReportMetrics summary={page.summary} onDetails={showDetails}
          heading={stale ? 'Son doğrulanan durum' : pending === 'refresh' ? 'Yenileniyor' : 'Güncel değerlendirme'} />}
      </div>
    </ReportShell>
  );
}
