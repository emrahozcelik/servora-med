import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { useUnsavedChanges } from '../navigation/unsaved-changes';
import { paths } from '../paths';
import { ApiError, type UserRole } from '../services/api';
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

export const followUpGuidance = {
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

type PlanRead = Page | 'loading' | 'unsupported' | 'denied' | 'error' | 'separate';
type PlanState = {
  customerId: string;
  offset: number;
  result: PlanRead;
  selected?: FollowUpPlan;
  retained?: { cardId: string; local: string };
};

function loading(customerId: string, offset = 0): PlanState {
  return { customerId, offset, result: 'loading' };
}

// The form and its submit handler must use the same customer-scoped decision.
// MeetingPlanner is keyed by organization, actor and role.
export function useFollowUpChoice(customerId: string) {
  const [state, setState] = useState(() => loading(customerId));
  if (state.customerId !== customerId) setState(loading(customerId));

  useEffect(() => {
    if (!state.customerId || state.result !== 'loading') return;
    const abort = new AbortController();
    getFollowUpPlans(state.customerId, state.offset, abort.signal).then(page => {
      if (abort.signal.aborted) return;
      if (page.offset && !page.plans.length) setState({ ...state, offset: 0 });
      else setState({ ...state, result: page, retained: page.total ? state.retained : undefined });
    }, error => {
      if (abort.signal.aborted) return;
      // Standard servers do not register the controlled reader.
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setState({ ...state, result: error.status === 404 ? 'unsupported' : 'denied', retained: undefined });
      } else setState({ ...state, result: 'error' });
    });
    return () => abort.abort();
  }, [state]);

  const { result, selected, retained } = state;
  return {
    result, selected, offset: state.offset,
    canCreate: !selected && (result === 'unsupported' || result === 'separate'
      || (typeof result === 'object' && result.total === 0)),
    retainedTime: selected && retained?.cardId === selected.id ? retained.local : undefined,
    load: (offset: number) => setState({ ...loading(customerId, offset), retained }),
    select: (plan: FollowUpPlan) => setState({ ...state, selected: plan }),
    separate: () => setState({ customerId, offset: 0, result: 'separate' }),
    back: (local?: string) => setState({
      ...loading(customerId),
      retained: selected && local ? { cardId: selected.id, local } : undefined,
    }),
  };
}

export function FollowUpPlans({ choice, allowSeparate = true }: {
  choice: ReturnType<typeof useFollowUpChoice>; allowSeparate?: boolean;
}) {
  const { result, load } = choice;
  if (result === 'separate') return <div className="field-group">
    <p className="form-help" role="status">Ayrı bir iş planlıyorsunuz. Mevcut takipler değişmez.</p>
    <button type="button" className="inline-action" onClick={() => load(0)}>Açık takipleri göster</button>
  </div>;
  if (result === 'unsupported') return null;
  if (result === 'loading') return <p className="field-status" role="status">Açık takipler kontrol ediliyor…</p>;
  if (result === 'denied') return <p className="field-error" role="alert">Takipleri görüntüleme yetkiniz yok.</p>;
  if (result === 'error') return <p className="field-error" role="alert">Açık takipler doğrulanamadı.{' '}
    <button type="button" className="inline-action" onClick={() => load(choice.offset)}>Tekrar dene</button></p>;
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
        ? <button type="button" className="secondary-button" aria-label={['Bu takibi öne al', plan.title, when(plan.scheduledAt!), plan.assignee].join(' · ')}
            onClick={() => choice.select(plan)}>Bu takibi öne al</button>
        : <p className="form-help">{followUpGuidance[plan.nextStep]}</p>}
    </li>)}</ul>
    <ServoraListPagination label="Açık takip sayfaları" itemName="takip"
      total={result.total} offset={result.offset} onOffsetChange={load} />
    {allowSeparate && <button type="button" className="inline-action" onClick={choice.separate}>Ayrı iş oluştur</button>}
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

export function BringForwardForm({ customerId, customerName, role, plan, initialTime, onBack, onMoved }: {
  customerId: string; customerName: string; role: UserRole;
  plan: FollowUpPlan; initialTime: string; onMoved?: () => void; onBack: (retainedTime?: string) => void;
}) {
  const clearsAcceptance = plan.status === 'ACCEPTED' && (role === 'MANAGER' || role === 'ADMIN');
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
  const notified = useRef(false);
  useEffect(() => {
    if (!receipt || notified.current) return;
    notified.current = true;
    onMoved?.();
  }, [receipt, onMoved]);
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
          && !['INVALID_FOLLOW_UP_TIME', 'CALENDAR_CONFLICT', 'CUSTOMER_VISIT_DUPLICATE'].includes(caught.code);
        setStale(refresh);
        setError(refresh ? 'Plan değişmiş olabilir. Takipleri yenileyip güncel takibi seçin.'
          : caught instanceof ApiError ? caught.message : 'Takip öne alınamadı.');
      }
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  const back = <button type="button" className="secondary-button" onClick={() => onBack(stale ? local : undefined)}
    disabled={pending || !!retry}>{stale ? 'Takipleri yenile' : receipt || denied ? 'Planlamaya devam et' : 'Vazgeç'}</button>;
  if (denied) return <section className="job-create-section">
    <h2 ref={heading} tabIndex={-1}>Takip artık görüntülenemiyor</h2>{back}
  </section>;
  if (receipt) return <section className="job-create-section">
    <h2 ref={heading} tabIndex={-1}>Takip öne alındı</h2>
    <p role="status">Önceki zaman · {when(receipt.previous)}<br />Yeni zaman · {when(receipt.start)}</p>
    {clearsAcceptance && <p>Bu değişiklikle personelin önceki kabulü kaldırıldı. Personelin işi yeniden kabul edip etmediğini iş kartından kontrol edin.</p>}
    <Link to={paths.job(plan.id)}>{plan.title}</Link>
    <div className="form-actions">{back}</div>
  </section>;

  return <form className="task-form job-create-form" aria-labelledby="move-heading" noValidate
    onSubmit={event => { event.preventDefault(); void submit(); }}>
    <fieldset disabled={pending || !!retry || stale}>
      <section className="job-create-section">
        <h2 ref={heading} tabIndex={-1} id="move-heading">Takibi öne al</h2>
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
        {clearsAcceptance && <p id="acceptance-effect">Personelin kabulü kaldırılacak.
          Atanan personelin işi yeniden kabul etmesi gerekecek.</p>}
        <p id="move-effect" className="form-help">Seçtiğiniz kartın tarihi ve saati güncellenir. Yeni iş oluşturulmaz.
          {!onMoved && 'Farklı bir amaç için ayrı iş oluşturun.'}</p>
      </section>
    </fieldset>
    {error && <p id="move-error" tabIndex={-1} ref={alert} className="form-error" role="alert">{error}</p>}
    <div className="form-actions">{back}
      {!stale && <button type="submit" className="primary-button" disabled={pending}
        aria-describedby={clearsAcceptance ? 'acceptance-effect' : undefined}>
        {pending ? 'Kontrol ediliyor…' : retry ? 'Aynı işlemi tekrar dene' : 'Takibi öne al'}
      </button>}
    </div>
  </form>;
}
