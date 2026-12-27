import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { useUnsavedChanges } from '../navigation/unsaved-changes';
import { paths } from '../paths';
import { ApiError } from '../services/api';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { getFollowUpPlans, moveFollowUp, moveRequest, type FollowUpPlan } from './follow-up-plans';
import { jobCardStatusLabel, JOB_CARD_ENGAGEMENT_LABELS } from './job-labels';
import { isAmbiguousMutationError } from './mutation-attempt-error';
import { localDateTimeToIso } from './scheduling';

const continuity = {
  ROUTINE_ROOT: 'İlk ziyaret planlandı',
  ACTIVE_MEMBER: 'Rutin ziyaret sürüyor', HISTORICAL_MEMBER: 'Geçmiş ziyaret',
  NON_ROUTINE: 'Tek seferlik takip', UNKNOWN_LEGACY: 'Eski kaydın rutin bağlantısı doğrulanamadı',
};
function continuityLabel(plan: FollowUpPlan) {
  if (plan.source === 'ROUTINE_ROOT') {
    if (plan.status === 'IN_PROGRESS' || plan.status === 'REVISION_REQUESTED') return 'İlk ziyaret sürüyor';
    if (plan.status === 'WAITING_APPROVAL') return 'İlk ziyaret değerlendirmede';
  }
  return continuity[plan.source];
}

const guidance = {
  REVIEW_ASSIGNMENT: 'Atama durumunu inceleyin.',
  REVIEW_TIMING: 'Karttaki planı kontrol edin.',
  CONTACT_MANAGEMENT: 'Saat değişikliği için yöneticinizle görüşün.',
  OPEN_JOB: 'İş kartından devam edin.',
  REVIEW_EARLIER_TIME: 'Bu plan yalnızca görüntülenebilir.',
};

function when(time: string) {
  return new Date(time).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
}

type Page = Awaited<ReturnType<typeof getFollowUpPlans>>;

export function FollowUpPlans({ customerId, onSelect, onSeparate }: {
  customerId: string;
  onSelect: (plan: FollowUpPlan) => void;
  onSeparate: () => void;
}) {
  const [separate, setSeparate] = useState(false);
  const [query, setQuery] = useState({ offset: 0 });
  const [result, setResult] = useState<Page | 'loading' | 'unsupported' | 'denied' | 'error'>('loading');
  function load(offset: number) {
    setResult('loading');
    setQuery({ offset });
  }
  useEffect(() => {
    const abort = new AbortController();
    getFollowUpPlans(customerId, query.offset, abort.signal).then(page => {
      if (abort.signal.aborted) return;
      if (page.offset && !page.plans.length) load(0);
      else setResult(page);
    }, error => {
      if (abort.signal.aborted) return;
      // Standard servers do not register the controlled reader.
      if (error instanceof ApiError && error.status === 404) setResult('unsupported');
      else if (error instanceof ApiError && [401, 403].includes(error.status)) setResult('denied');
      else setResult('error');
    });
    return () => abort.abort();
  }, [customerId, query]);

  if (separate) return <div className="field-group">
    <p className="form-help" role="status">Ayrı bir iş planlıyorsunuz. Mevcut takipler değişmez.</p>
    <button type="button" className="inline-action" onClick={() => {
      setSeparate(false);
      load(0);
    }}>Açık takipleri göster</button>
  </div>;
  if (result === 'unsupported') return null;
  if (result === 'loading') return <p className="field-status" role="status">Açık takipler kontrol ediliyor…</p>;
  if (result === 'denied') return <p className="field-error" role="alert">Takipleri görüntüleme yetkiniz yok.</p>;
  if (result === 'error') return <p className="field-error" role="alert">Açık takipler doğrulanamadı.{' '}
    <button type="button" className="inline-action" onClick={() => load(query.offset)}>Tekrar dene</button></p>;
  if (!result.total) return <p className="form-help" role="status">Görüntüleyebileceğiniz açık takip yok.</p>;

  return <section className="meeting-follow-ups" aria-labelledby="open-follow-ups">
    <h3 id="open-follow-ups">Açık takipler</h3>
    <ul>{result.plans.map(plan => <li key={plan.id}>
      <div>
        <Link to={paths.job(plan.id)}>{plan.title}</Link>
        <p>{plan.scheduledAt ? when(plan.scheduledAt) : 'Saat belirlenmedi'} · {plan.assignee}</p>
        <p className="form-help">{jobCardStatusLabel(plan.status)} · {continuityLabel(plan)}</p>
        {plan.instructions && <p>{plan.instructions}</p>}
      </div>
      {plan.canMove
        ? <button type="button" className="secondary-button" aria-label={'Bu takibi öne al · ' + plan.title}
            onClick={() => onSelect(plan)}>Bu takibi öne al</button>
        : <p className="form-help">{guidance[plan.nextStep]}</p>}
    </li>)}</ul>
    <ServoraListPagination label="Açık takip sayfaları" itemName="takip"
      total={result.total} offset={result.offset} onOffsetChange={load} />
    <button type="button" className="inline-action" onClick={() => { setSeparate(true); onSeparate(); }}>Ayrı iş oluştur</button>
  </section>;
}

function earlierTime(local: string, plan: FollowUpPlan) {
  if (!local) return null;
  try {
    const iso = localDateTimeToIso(local);
    return Date.now() < Date.parse(iso) && Date.parse(iso) < Date.parse(plan.scheduledAt!) ? iso : null;
  } catch { return null; }
}

type Attempt = ReturnType<typeof moveRequest>;
type Receipt = Awaited<ReturnType<typeof moveFollowUp>>;

export function BringForwardForm({ customerId, customerName, plan, initialTime, onBack }: {
  customerId: string; customerName: string; plan: FollowUpPlan; initialTime: string; onBack: () => void;
}) {
  const [local, setLocal] = useState(() => earlierTime(initialTime, plan) ? initialTime : '');
  const preview = earlierTime(local, plan);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<Attempt | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [stale, setStale] = useState(false);
  const lock = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { heading.current?.focus(); }, [receipt, denied]);
  useEffect(() => { if (error) alert.current?.focus(); }, [error, pending]);
  useUnsavedChanges(denied || receipt ? null : pending ? 'saving' : retry ? 'unconfirmed' : local ? 'dirty' : null,
    'Takibi öne al');

  async function submit() {
    if (lock.current || denied || stale || receipt) return;
    const scheduledAt = retry?.scheduledAt ?? earlierTime(local, plan);
    if (!scheduledAt) {
      setInvalid(true);
      setError('Mevcut plandan daha erken, gelecekte bir saat seçin.');
      alert.current?.focus();
      return;
    }
    const body = retry ?? moveRequest(plan, customerId, scheduledAt);
    lock.current = true;
    setPending(true);
    setError('');
    try {
      setReceipt(await moveFollowUp(plan, body));
      setRetry(null);
    } catch (caught) {
      if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) {
        setDenied(true);
        setRetry(null);
      } else if (isAmbiguousMutationError(caught)) {
        setRetry(body);
        setError('Sonuç doğrulanamadı. Aynı isteği tekrar deneyerek kaydı kontrol edin.');
      } else {
        setRetry(null);
        const refresh = caught instanceof ApiError && caught.status === 409
          && !['INVALID_FOLLOW_UP_TIME', 'CALENDAR_CONFLICT'].includes(caught.code);
        setStale(refresh);
        setError(refresh ? 'Plan değişmiş olabilir. Takipleri yenileyip güncel takibi seçin.'
          : caught instanceof ApiError ? caught.message : 'Takip öne alınamadı.');
      }
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  const back = <button type="button" className="secondary-button" onClick={onBack}
    disabled={pending || !!retry}>{stale ? 'Takipleri yenile' : receipt || denied ? 'Planlamaya devam et' : 'Vazgeç'}</button>;
  if (denied) return <section className="job-create-section">
    <h2 ref={heading} tabIndex={-1}>Takip artık görüntülenemiyor</h2>{back}
  </section>;
  if (receipt) return <section className="job-create-section">
    <h2 ref={heading} tabIndex={-1}>Takip öne alındı</h2>
    <p role="status">Önceki zaman · {when(receipt.previous)}<br />Yeni zaman · {when(receipt.start)}</p>
    <Link to={paths.job(plan.id)}>{plan.title}</Link>
    <div className="form-actions">{back}</div>
  </section>;

  return <form className="task-form job-create-form" noValidate
    onSubmit={event => { event.preventDefault(); void submit(); }}>
    <fieldset disabled={pending || !!retry || stale}>
      <section className="job-create-section">
        <h2 ref={heading} tabIndex={-1}>Takibi öne al</h2>
        <div className="field-group">
          <strong>{customerName} · {plan.title}</strong>
          <span>{JOB_CARD_ENGAGEMENT_LABELS.FOLLOW_UP} · {plan.assignee}</span>
          {plan.instructions && <span>{plan.instructions}</span>}
          <span>Mevcut zaman · {when(plan.scheduledAt!)}</span>
        </div>
        <div className="field-group">
          <WheelDateTimeField mode="datetime" id="earlier-follow-up" label="Yeni görüşme zamanı"
            value={local} required invalid={invalid} aria-describedby={invalid ? 'move-error' : 'move-effect'}
            onChange={value => { setLocal(value); setInvalid(false); setError(''); }} />
          {preview && <span className="form-help">Yeni zaman · {when(preview)}</span>}
        </div>
        <p id="move-effect" className="form-help">Seçtiğiniz kartın tarihi ve saati güncellenir. Yeni iş oluşturulmaz.
          Farklı bir amaç için ayrı iş oluşturun.</p>
      </section>
    </fieldset>
    {error && <p id="move-error" tabIndex={-1} ref={alert} className="form-error" role="alert">{error}</p>}
    <div className="form-actions">{back}
      {!stale && <button type="submit" className="primary-button" disabled={pending}>
        {pending ? 'Kontrol ediliyor…' : retry ? 'Özgün isteği tekrar dene' : 'Takibi öne al'}
      </button>}
    </div>
  </form>;
}
