import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { paths } from '../paths';
import { addCalendarDays, calendarDayInTimeZone, formatYmd } from '../reports/report-range';
import { buildContextState } from '../shell/context-return';
import { EmptyState, IconSegmented } from '../ui/antd';
import { SignalGlyph } from '../ui/signal-icons';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { changeRequestReasonLabels, jobTypeLabel } from './job-labels';
import { HISTORY_FILTERS, historyKey, type HistoryFilter, type HistoryItem, type HistoryOutcome, type HistoryPerson } from './intervention-history-api';
import { useInterventionReturn, useRestoreInterventionReturn } from './intervention-return';
import { useInterventionHistory } from './useInterventionHistory';

const FILTER_LABELS: Record<HistoryFilter, string> = {
  ALL: 'Tümü',
  ASSIGNMENT_OFFER: 'Teklifler',
  CHANGE_REQUEST: 'Personel talepleri',
};
const rangeDateFormatter = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric',
});
const PRESETS = [
  { value: '1', label: 'Bugün' },
  { value: '7', label: '7 gün' },
  { value: '31', label: '31 gün' },
  { value: 'custom', label: 'Özel aralık' },
];

type OutcomePresentation = {
  label: string;
  category: string;
  signal: 'timeline-warning' | 'timeline-neutral';
  actor?: 'Yanıtlayan' | 'Kararı veren' | 'İşlemi yapan' | 'Açan';
  muted?: boolean;
};

const OUTCOMES: Record<HistoryOutcome, OutcomePresentation> = {
  OFFER_DECLINED: { label: 'Teklif reddedildi', category: 'Personel yanıtı', signal: 'timeline-warning', actor: 'Yanıtlayan' },
  OFFER_RELEASED: { label: 'İş geri bırakıldı', category: 'Personel yanıtı', signal: 'timeline-warning', actor: 'Yanıtlayan' },
  OFFER_EXPIRED: { label: 'Yanıt süresi doldu', category: 'Sistem', signal: 'timeline-warning' },
  OFFER_PLANNED_WINDOW_PASSED: { label: 'Planlanan zaman geçti', category: 'Sistem', signal: 'timeline-warning', actor: 'Açan' },
  OFFER_WITHDRAWN_AFTER_DEADLINE: { label: 'Süre dolduktan sonra teklif geri çekildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  OFFER_URGENT_WITHDRAWN: { label: 'Acil teklif geri çekildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  REQUEST_CLOSED_BY_CANCELLATION: { label: 'Talep, iş iptal edilince kapandı', category: 'İşlem sonucu · İptal', signal: 'timeline-neutral', actor: 'İşlemi yapan', muted: true },
  REQUEST_CORRECTION_RECORDED: { label: 'Düzeltme kaydedildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  REQUEST_RESCHEDULE_RECORDED: { label: 'Yeni zaman kaydedildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  REQUEST_LINK_RECORDED: { label: 'Bağlantılı iş kaydedildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  REQUEST_REJECTED: { label: 'Talep reddedildi', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
  REQUEST_SUPERSEDED: { label: 'Talep geçersiz kaldı', category: 'İşlem sonucu · Onay veya geçersiz kılma', signal: 'timeline-neutral', actor: 'İşlemi yapan', muted: true },
  REQUEST_ACKNOWLEDGED: { label: 'Talep alındı (düzeltme yok)', category: 'Yönetici kararı', signal: 'timeline-neutral', actor: 'Kararı veren' },
};

const WITHDRAW_CONTEXT: Record<string, { suffix: string; category: string }> = {
  CANCELLED: { suffix: 'iş iptal edilince', category: 'İşlem sonucu · İptal' },
  INVALIDATED: { suffix: 'iş geçersiz kılınınca', category: 'İşlem sonucu · Geçersiz kılma' },
  OFFBOARDING_TRANSFER: { suffix: 'personel devri sırasında', category: 'İşlem sonucu · Personel devri' },
};

function calendarInstant(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(date.getTime())
    && date.toISOString().slice(0, 10) === value ? date.getTime() : NaN;
}

function rangeError(from: string, to: string, maximum = '9999-12-30') {
  const start = calendarInstant(from);
  const end = calendarInstant(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || from < '0001-01-02') return 'Başlangıç ve bitiş tarihlerini seçin.';
  if (start > end) return 'Başlangıç tarihi bitiş tarihinden sonra olamaz.';
  if (to > maximum) return 'Bitiş tarihi bugün veya daha önce olmalıdır.';
  if ((end - start) / 86_400_000 >= 31) return 'En fazla 31 günlük bir aralık seçin.';
  return '';
}

function selectionFromSearch(search: string) {
  const params = new URLSearchParams(search);
  const filter = HISTORY_FILTERS.find((entry) => entry === params.get('filter')) ?? 'ALL';
  const fromDate = params.get('fromDate');
  const toDate = params.get('toDate');
  const hasRange = fromDate !== null || toDate !== null;
  const valid = !hasRange || !rangeError(fromDate ?? '', toDate ?? '');
  return {
    selection: { filter, fromDate: valid ? fromDate ?? undefined : undefined, toDate: valid ? toDate ?? undefined : undefined },
    invalid: !valid,
  };
}

function presentOutcome(item: HistoryItem): OutcomePresentation {
  const presentation = OUTCOMES[item.outcomeCode];
  if (item.outcomeCode !== 'OFFER_WITHDRAWN_AFTER_DEADLINE' && item.outcomeCode !== 'OFFER_URGENT_WITHDRAWN') return presentation;
  const context = WITHDRAW_CONTEXT[item.offer?.closeReason ?? ''];
  return context
    ? { ...presentation, label: `${presentation.label} · ${context.suffix}`, category: context.category, actor: 'İşlemi yapan', muted: true }
    : presentation;
}

function personName(person: HistoryPerson | null | undefined) {
  return person ? `${person.name}${person.active ? '' : ' · Pasif'}` : 'Kayıtlı değil';
}

function HistoryCard({ item, formatter, returnState, onOpen }: {
  item: HistoryItem;
  formatter: Intl.DateTimeFormat;
  returnState: ReturnType<typeof buildContextState>;
  onOpen: (target: string) => void;
}) {
  const outcome = presentOutcome(item);
  const context = item.currentContext;
  const target = historyKey(item);
  const linked = context?.linkedJobAvailable ? item.request?.linkedJobCardId : null;
  const date = (value: string) => <time dateTime={value}>{formatter.format(new Date(value))}</time>;
  const reason = Object.entries(changeRequestReasonLabels).find(([key]) => key === item.request?.reasonCode)?.[1];
  const actorLabel = outcome.actor === 'Açan' && !item.hasClosedBy ? undefined : outcome.actor;
  const canOpen = Boolean(context?.jobTitle);

  // Each link has its own return target so returning from either job focuses
  // the link that was used; the episode key alone would match both links.
  const currentTarget = `${target}:current`;
  const linkedTarget = `${target}:linked`;

  function remember(returnTarget: string) {
    return (event: MouseEvent<HTMLAnchorElement>) => {
      if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen(returnTarget);
    };
  }

  return (
    <li className="intervention-card intervention-history-card" data-history-episode={target}>
      <article>
        <div className="intervention-history-status">
          <span className={outcome.signal === 'timeline-warning' ? 'intervention-history-warning'
            : outcome.muted ? 'intervention-history-muted' : undefined}>
            <SignalGlyph name={outcome.signal} size={18} />
            <strong>{outcome.label}</strong>
          </span>
          <span className="intervention-history-category">{outcome.category}</span>
        </div>
        <h3 className="intervention-card-title">{jobTypeLabel(item.jobType)}</h3>
        <dl className="intervention-facts intervention-history-facts">
          <div><dt>Olay zamanı</dt><dd>{date(item.eventAt)}</dd></div>
          <div><dt>{item.offer ? 'Teklifin açılışı' : 'Personel talebi'}</dt><dd>
            {date(item.offer?.openedAt ?? item.sourceCaseAt)}{reason ? ` · ${reason}` : ''}
          </dd></div>
          {item.offer && item.sourceCaseAt !== item.offer.openedAt && <div><dt>Kaynak vaka zamanı</dt><dd>{date(item.sourceCaseAt)}</dd></div>}
          {item.physicalClosedAt && item.physicalClosedAt !== item.eventAt && <div>
            <dt>Kayda işlenen kapanış</dt><dd>{date(item.physicalClosedAt)}</dd>
          </div>}
          {item.proposalApprovedAt && <div><dt>Karar</dt><dd>
            Önerilen zaman onaylandı · <span className="intervention-history-current-name">{personName(context?.resolutionActor)} (güncel ad)</span>
            {' · '}{date(item.proposalApprovedAt)}
          </dd></div>}
        </dl>
        {(context?.jobTitle || context?.customer || actorLabel || (item.offer && item.outcomeCode !== 'OFFER_EXPIRED')) && (
          <div className="intervention-history-context">
            <p>Güncel kayıtlardaki bilgiler</p>
            <dl className="intervention-facts">
              {context?.jobTitle && <div><dt>Güncel iş başlığı</dt><dd>{context.jobTitle}</dd></div>}
              {context?.customer && <div><dt>Müşteri</dt><dd>
                {context.customer.name}{context.customer.status === 'inactive' ? ' · Pasif' : ''}
              </dd></div>}
              {item.offer && item.outcomeCode !== 'OFFER_EXPIRED' && <div><dt>Teklifin atananı</dt><dd>{personName(context?.offerAssignee)}</dd></div>}
              {actorLabel && <div><dt>{actorLabel}</dt><dd>{personName(context?.closedBy)}</dd></div>}
            </dl>
          </div>
        )}
        {(canOpen || linked) && <div className="intervention-history-links">
          {canOpen && <Link className="secondary-button" to={paths.job(item.jobCardId)} state={returnState}
            data-return-target={currentTarget} onClick={remember(currentTarget)}
          >İşin güncel durumunu aç</Link>}
          {linked && <Link className="secondary-button" to={paths.job(linked)} state={returnState}
            data-return-target={linkedTarget} onClick={remember(linkedTarget)}
          >Bağlantılı işi aç</Link>}
        </div>}
      </article>
    </li>
  );
}

export function InterventionHistoryView({ returnKey }: { returnKey: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { search } = location;
  const { selection, invalid } = useMemo(() => selectionFromSearch(search), [search]);
  const history = useInterventionHistory(selection);
  const restoration = useInterventionReturn(returnKey, 'history', search);
  const panel = useRef<HTMLElement>(null);
  const fromControl = useRef<HTMLElement>(null);
  const returnState = useMemo(() => buildContextState(location), [location]);
  const page = history.page;
  const timeZone = page?.range.timeZone ?? null;
  const [todayYmd, setTodayYmd] = useState<string>();
  useEffect(() => {
    const zone = timeZone;
    if (!zone) return;
    const syncToday = () => setTodayYmd(formatYmd(calendarDayInTimeZone(new Date(), zone)));
    syncToday();
    const timer = window.setInterval(syncToday, 60_000);
    window.addEventListener('focus', syncToday);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncToday);
    };
  }, [timeZone]);
  const today = timeZone ? calendarDayInTimeZone(new Date(), timeZone) : null;
  const maximum = timeZone ? todayYmd ?? (today ? formatYmd(today) : undefined) : undefined;
  const [draft, setDraft] = useState<{ search: string; from?: string; to?: string; preset?: string }>({ search });
  const [error, setError] = useState({ search, message: '' });
  const localDraft = draft.search === search ? draft : null;
  const from = localDraft?.from ?? selection.fromDate ?? page?.range.fromDate ?? '';
  const to = localDraft?.to ?? selection.toDate ?? page?.range.toDate ?? '';
  const preset = localDraft?.preset ?? PRESETS.find(({ value }) => today && maximum === to
    && value !== 'custom' && formatYmd(addCalendarDays(today, 1 - Number(value))) === from)?.value ?? 'custom';
  const validation = error.search === search && error.message
    ? error.message
    : invalid ? 'Bağlantıdaki tarih aralığı geçersiz. Varsayılan aralık gösteriliyor.' : '';
  const formatter = useMemo(() => timeZone && new Intl.DateTimeFormat('tr-TR', {
    timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }), [timeZone]);
  const ready = history.phase === 'ready';
  const stale = history.phase === 'stale';
  const empty = ready && page?.items.length === 0;
  const paginationDisabled = history.refreshing || history.appending || (stale && !history.paginationIssue);
  const paginationAction = stale && history.paginationIssue ? history.refresh : history.loadMore;
  const paginationLabel = history.refreshing ? 'Yenileniyor…' : history.appending ? 'Yükleniyor…'
    : history.paginationIssue ? (stale ? 'Listeyi yenile' : 'Tekrar dene') : 'Daha fazla yükle';

  useRestoreInterventionReturn(restoration, history.phase, panel);

  function openSelection(filter: HistoryFilter, nextFrom?: string, nextTo?: string) {
    const params = new URLSearchParams({ view: 'history' });
    if (filter !== 'ALL') params.set('filter', filter);
    if (nextFrom && nextTo) {
      params.set('fromDate', nextFrom);
      params.set('toDate', nextTo);
    }
    if (`?${params}` !== search) navigate({ search: params.toString() }, { preventScrollReset: true });
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const latestDay = timeZone ? formatYmd(calendarDayInTimeZone(new Date(), timeZone)) : maximum;
    const message = rangeError(from, to, latestDay);
    setError({ search, message });
    if (message) {
      fromControl.current?.focus();
      return;
    }
    openSelection(selection.filter, from, to);
  }

  function selectPreset(value: string) {
    setError({ search, message: '' });
    if (!timeZone) return;
    const currentDay = calendarDayInTimeZone(new Date(), timeZone);
    const currentDate = formatYmd(currentDay);
    setTodayYmd(currentDate);
    if (value === 'custom') {
      setDraft({ search, from, to, preset: value });
      requestAnimationFrame(() => fromControl.current?.focus());
    } else {
      setDraft({ search, from: formatYmd(addCalendarDays(currentDay, 1 - Number(value))), to: currentDate, preset: value });
    }
  }

  function editDate(field: 'from' | 'to', value: string) {
    setError({ search, message: '' });
    setDraft({ search, from, to, [field]: value, preset: 'custom' });
  }

  return (
    <section ref={panel} data-intervention-center="true" data-intervention-phase="history"
      data-intervention-state={empty ? 'empty' : history.phase}>
      {page && <div className="intervention-summary" aria-label="Geçmiş özeti">
        <strong>{ready ? `${page.totalEpisodes} kayıt` : 'Güncel sayım alınamadı'}</strong>
        <span>{rangeDateFormatter.formatRange(new Date(calendarInstant(page.range.fromDate)),
          new Date(calendarInstant(page.range.toDate)))} · {timeZone}</span>
      </div>}
      {history.phase !== 'forbidden' && <>
        <div className="intervention-history-presets">
          <IconSegmented ariaLabel="Hızlı tarih aralığı" options={PRESETS} value={preset}
            onChange={selectPreset} disabled={!timeZone} block responsiveVertical />
        </div>
        <form className={`intervention-history-form${preset !== 'custom' && !validation ? ' intervention-history-form--preset' : ''}`}
          aria-label="Geçmiş tarih aralığı" onSubmit={apply} noValidate>
          <div><label htmlFor="history-from">Başlangıç</label>
            <WheelDateTimeField mode="date" id="history-from" ariaLabel="Başlangıç" value={from}
              max={maximum} onChange={(value) => editDate('from', value)} controlRef={fromControl}
              invalid={Boolean(validation)} aria-describedby={validation ? 'history-range-error' : undefined} />
          </div>
          <div><label htmlFor="history-to">Bitiş</label>
            <WheelDateTimeField mode="date" id="history-to" ariaLabel="Bitiş" value={to}
              max={maximum} onChange={(value) => editDate('to', value)}
              invalid={Boolean(validation)} aria-describedby={validation ? 'history-range-error' : undefined} />
          </div>
          <button type="submit" className="secondary-button" disabled={!timeZone}>Uygula</button>
        </form>
        {validation && <p id="history-range-error" className="form-error" role="alert">{validation}</p>}
        <div className="intervention-filters" role="group" aria-label="Geçmiş türüne göre filtrele">
          {HISTORY_FILTERS.map((filter) => <button key={filter} type="button" className="intervention-filter"
            aria-pressed={selection.filter === filter}
            onClick={() => openSelection(filter, selection.fromDate, selection.toDate)}>{FILTER_LABELS[filter]}</button>)}
        </div>
      </>}
      {stale && !history.paginationIssue && <div className="intervention-stale" role="status">
        <span className="intervention-message-icon"><SignalGlyph name="timeline-warning" size={18} /></span>
        <span>{history.issue ?? 'Liste değişti. Gösterilen kayıtlar güncel olmayabilir.'}</span>
        <button type="button" className="secondary-button" onClick={history.refresh} disabled={history.refreshing}>
          {history.refreshing ? 'Yenileniyor…' : 'Listeyi yenile'}
        </button>
      </div>}
      {history.phase === 'error' && (
        <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
          <span className="intervention-message-icon"><SignalGlyph name="timeline-danger" size={18} /></span>
          <p>{history.issue}</p>
          <button type="button" className="secondary-button" onClick={history.refresh}>Tekrar dene</button>
        </div>
      )}
      {history.phase === 'forbidden' && <div className="intervention-error" role="alert" tabIndex={-1} data-intervention-return-fallback>
        <p>Bu alana erişim yetkiniz yok.</p>
        <Link className="secondary-button" to={paths.jobs}>İşlere dön</Link>
      </div>}
      {history.phase === 'loading' && <p className="intervention-loading" role="status">Geçmiş yükleniyor…</p>}
      {empty && <div role="status" tabIndex={-1} data-intervention-return-fallback>
        <EmptyState title="Bu aralıkta geçmiş kaydı yok." headingLevel={3} />
      </div>}
      {(ready || stale) && formatter && page && page.items.length > 0 && (
        <>
          <h2 className="intervention-section-title" tabIndex={-1}
            data-intervention-return-fallback={ready ? true : undefined}>Geçmiş kayıtları</h2>
          <ol className="intervention-list" aria-label="Geçmiş kayıtları">
            {page.items.map((item) => <HistoryCard key={historyKey(item)} item={item} formatter={formatter}
              returnState={returnState} onOpen={restoration.remember} />)}
          </ol>
        </>
      )}
      {(ready || stale) && page?.nextCursor && (
        <div className={history.paginationIssue
          ? `intervention-pagination ${stale ? 'intervention-stale' : 'intervention-error'}`
          : 'intervention-pagination'}>
          <div className="intervention-pagination-message" role="status">
            {history.paginationIssue && history.issue && <>
              <span className="intervention-message-icon"><SignalGlyph name={stale ? 'timeline-warning' : 'timeline-danger'} size={18} /></span>
              <span>{history.issue}</span>
            </>}
          </div>
          <button type="button" className="secondary-button" aria-disabled={paginationDisabled}
            onClick={() => { if (!paginationDisabled) paginationAction(); }}>{paginationLabel}</button>
        </div>
      )}
    </section>
  );
}
