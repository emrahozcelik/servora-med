import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { useUnsavedChanges } from '../navigation/unsaved-changes';
import { paths } from '../paths';
import { ApiError, type CurrentUser } from '../services/api';
import type { Customer } from '../services/crm-api';
import type { StaffProfile } from '../services/people-api';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { jobCardStatusLabel } from './job-labels';
import { isAmbiguousMutationError } from './mutation-attempt-error';
import { readRoutineReview, startRoutine, type RoutineCommand, type RoutineReview } from './routine-start';
import { isoInstantToLocalDateTime, localDateTimeToIso } from './scheduling';

type Props = {
  customer: Pick<Customer, 'id' | 'name' | 'status' | 'organizationId'>;
  user: Pick<CurrentUser, 'id' | 'organizationId' | 'role' | 'isActive'>;
  staff: Pick<StaffProfile['user'], 'id' | 'name' | 'isActive' | 'organizationId' | 'role'>[];
  onCreated: () => void;
  refreshStaff?: () => Promise<boolean>;
};

const labels = {
  ROUTINE_ROOT: 'İlk rutin ziyareti', ACTIVE_MEMBER: 'Devam eden rutin', NON_ROUTINE: 'Tek seferlik görüşme',
  HISTORICAL_MEMBER: 'Geçmiş rutin ziyareti', UNKNOWN_LEGACY: 'Rutin bağlantısı belirsiz',
};
const when = (time: string) => new Date(time).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

function OpenPlans({ review, staff }: { review: RoutineReview; staff: Props['staff'] }) {
  return <>
    {review.hasLegacyHistory && <p>Bazı eski görüşmelerin hangi rutine ait olduğu doğrulanamıyor.</p>}
    {!review.plans.length ? <p>Açık görüşme yok.</p> : <>
      <h3>Açık görüşmeler ({review.plans.length})</h3>
      <ul>{review.plans.map(plan => <li key={plan.id}>
        <Link to={paths.job(plan.id)}>{plan.title}</Link>
        <p>{labels[plan.source]} · {jobCardStatusLabel(plan.status)}</p>
        {plan.purpose && <p>İlk amaç · {plan.purpose}</p>}
        <p>{plan.assignedTo ? staff.find(person => person.id === plan.assignedTo)?.name ?? plan.assignedTo
          : 'Atanmamış'} · {plan.start ? when(plan.start) : 'Saat belirlenmedi'}{plan.end && ' – ' + when(plan.end)}</p>
        <details><summary>Kayıt bilgileri</summary>
          <p>İş kartı · {plan.id} · Sürüm {plan.version}</p>
          {plan.cycle && <p>Döngü · {plan.cycle.id} · Sürüm {plan.cycle.version}</p>}
        </details>
      </li>)}</ul>
    </>}
  </>;
}

export function IndependentRoutine(props: Props) {
  const { user, customer } = props;
  if (!user.isActive || !['MANAGER', 'ADMIN'].includes(user.role) || customer.status === 'inactive'
    || user.organizationId !== customer.organizationId) return null;
  return <RoutinePanel key={[user.organizationId, user.id, user.role, customer.id].join(':')} {...props} />;
}

const blank = { purpose: '', reason: '', assignedTo: '', local: '', confirmed: false };
type ReviewState = RoutineReview | 'loading' | 'error' | 'unavailable' | 'denied';
type Issue = { field?: keyof typeof blank; message: string };

function RoutinePanel({ customer, user, staff, onCreated, refreshStaff }: Props) {
  const [review, setReview] = useState<ReviewState>('loading');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [retry, setRetry] = useState<RoutineCommand | null>(null);
  const [pending, setPending] = useState(false);
  const [reassign, setReassign] = useState(false);
  const [stale, setStale] = useState(false);
  const [created, setCreated] = useState<{ id: string; purpose: string; scheduledAt: string } | null>(null);
  const lock = useRef(false);
  // Refresh only the currently mounted customer and its current history filter.
  const refreshCustomer = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    refreshCustomer.current = onCreated;
    return () => { refreshCustomer.current = null; };
  }, [onCreated]);
  const heading = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { organizationId, id } = user;
  const eligible = staff.filter(s => s.isActive && s.organizationId === organizationId && s.role === 'STAFF');
  const dirty = Object.values(draft).some(Boolean);
  useUnsavedChanges(pending ? 'saving' : retry ? 'unconfirmed' : dirty && !created ? 'dirty' : null, 'Bağımsız rutin');

  useEffect(() => {
    if (review !== 'loading') return;
    const abort = new AbortController();
    readRoutineReview({ id, organizationId }, customer.id, abort.signal).then(async result => {
      if (abort.signal.aborted) return;
      if (reassign) {
        const loaded = await refreshStaff?.();
        if (abort.signal.aborted) return;
        if (!loaded) return setReview('error');
        setReassign(false);
        setIssue({ field: 'assignedTo', message: 'Atama yapılamadı. Sorumlu personeli yeniden seçip planı teyit edin.' });
      }
      setReview(result);
    }, error => {
      if (abort.signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setDraft(blank);
        setReview(open ? 'denied' : 'unavailable');
      } else setReview('error');
    });
    return () => abort.abort();
  }, [review, open, id, organizationId, customer.id, reassign, refreshStaff]);

  useEffect(() => {
    if (open && review !== 'loading') heading.current?.focus();
  }, [open, review, created]);
  useEffect(() => {
    if (issue?.field) {
      const id = issue.field === 'local' ? 'routine-time' : 'routine-' + issue.field;
      document.getElementById(id)?.focus();
    } else if (issue) alert.current?.focus();
  }, [issue]);

  function refresh() {
    setDraft(d => ({ ...d, confirmed: false }));
    setIssue(null);
    setStale(false);
    setReview('loading');
  }

  function change(patch: Partial<typeof blank>) {
    setDraft(d => ({ ...d, confirmed: false, ...patch }));
    setIssue(null);
  }

  function close() {
    if (lock.current) return;
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
    if (retry) return;
    setReassign(false);
    setDraft(blank);
    setCreated(null);
    setStale(false);
    setIssue(null);
  }

  async function submit() {
    if (lock.current || stale || created || typeof review !== 'object') return;
    let command = retry;
    if (!command) {
      const purpose = draft.purpose.trim().normalize('NFC').replace(/\s+/gu, ' ');
      const reason = draft.reason.trim();
      if (!purpose || [...purpose].length > 255 || [...draft.purpose.trim()].length > 255)
        return setIssue({ field: 'purpose', message: 'Yeni ziyaret amacını 1 ile 255 karakter arasında yazın.' });
      if (!reason || [...reason].length > 1000)
        return setIssue({ field: 'reason', message: 'Ayrı rutin gerekçesini 1 ile 1000 karakter arasında yazın.' });
      if (!eligible.some(person => person.id === draft.assignedTo))
        return setIssue({ field: 'assignedTo', message: 'Aktif bir sorumlu personel seçin.' });
      let scheduledAt: string;
      try {
        scheduledAt = localDateTimeToIso(draft.local);
        if (Date.parse(scheduledAt) <= Date.now() || isoInstantToLocalDateTime(scheduledAt) !== draft.local) throw new Error();
      } catch { return setIssue({ field: 'local', message: 'İlk ziyaret için gelecekte bir tarih ve saat seçin.' }); }
      if (!draft.confirmed) return setIssue({ field: 'confirmed', message: 'Bağımsız başlangıcı teyit edin.' });
      command = { purpose, reason, assignedTo: draft.assignedTo, scheduledAt, reviewId: review.reviewId,
        confirmIndependent: true, clientActionId: crypto.randomUUID() };
    }
    lock.current = true;
    setPending(true);
    setIssue(null);
    try {
      const card = await startRoutine(user, customer.id, review, command);
      setCreated({ id: card, purpose: command.purpose, scheduledAt: command.scheduledAt });
      setRetry(null);
      setDraft(blank);
    } catch (error) {
      // FORBIDDEN can describe either the actor or the assignee. Hide the
      // draft until the customer-specific reader authorizes a fresh review.
      if (error instanceof ApiError && ((error.status === 403 && error.code === 'FORBIDDEN')
        || (error.status === 404 && error.code === 'ASSIGNEE_NOT_FOUND'))) {
        setRetry(null);
        setDraft(d => ({ ...d, assignedTo: '', confirmed: false }));
        setReassign(true);
        setReview('loading');
      } else if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setReview('denied');
        setRetry(null);
        setDraft(blank);
      } else if (isAmbiguousMutationError(error)) {
        setRetry(command);
        setIssue({ message: 'Sonuç doğrulanamadı. Aynı isteği tekrar göndererek kaydı kontrol edin.' });
      } else {
        setRetry(null);
        setDraft(d => ({ ...d, confirmed: false }));
        setStale(error instanceof ApiError && error.status === 409);
        setIssue({ message: error instanceof ApiError ? error.message : 'İlk ziyaret planlanamadı.' });
      }
      return;
    } finally {
      lock.current = false;
      setPending(false);
    }
    refreshCustomer.current?.();
  }

  if (review === 'unavailable' || (!open && review === 'loading')) return null;
  const locked = pending || stale || !!retry;
  const feedback = (field: keyof typeof blank) => issue?.field === field
    ? { 'aria-invalid': true as const, 'aria-describedby': 'routine-issue' } : {};
  return <section className="record-section routine-start" aria-labelledby="routine-heading">
    <h2 id="routine-heading" tabIndex={-1} ref={heading}>{created ? 'İlk ziyaret planlandı' : 'Bağımsız ziyaret rutini'}</h2>
    {review === 'denied' ? <p role="alert">Bu müşterinin ziyaret planlarına artık erişilemiyor.</p>
      : review === 'loading' ? <p role="status">Güncel ziyaretler yükleniyor…</p>
      : review === 'error' ? <>
        <p role="alert">{reassign ? 'Ziyaret planları veya personel listesi doğrulanamadı.' : 'Ziyaret planları doğrulanamadı.'}</p>
        <button ref={trigger} className="secondary-button" type="button" onClick={refresh}>Planları tekrar yükle</button>
        {open && <button className="secondary-button" type="button" onClick={close}>Vazgeç</button>}
      </> : !open && retry ? <>
        <p>İlk ziyaretin oluşturulup oluşturulmadığı doğrulanamadı.</p>
        <button ref={trigger} type="button" className="secondary-button" onClick={() => setOpen(true)}>
          Oluşturma sonucunu incele</button>
      </> : !open ? <>
        <p>Farklı bir amaç için mevcut işleri değiştirmeden yeni bir ziyaret dizisi planlayın.</p>
        <button ref={trigger} type="button" className="secondary-button" onClick={() => { setOpen(true); refresh(); }}>
          Planları incele</button>
      </> : created ? <>
        <p role="status">{customer.name} için ayrı bir iş kartı oluşturuldu. Mevcut işler değişmedi.</p>
        <p>{created.purpose} · İlk planlanan zaman · {when(created.scheduledAt)}</p>
        <div className="form-actions">
          <Link to={paths.job(created.id)}>İlk ziyareti görüntüle</Link>
          <button type="button" className="secondary-button" onClick={close}>Kapat</button>
        </div>
      </> : <>
        <OpenPlans review={review} staff={eligible} />
        <form className="record-form" aria-labelledby="routine-heading" noValidate
          onSubmit={event => { event.preventDefault(); void submit(); }}>
          <fieldset disabled={locked}>
            <legend>{customer.name} için ilk ziyaret</legend>
            <p className="form-help">Tüm alanlar zorunludur. Aynı amaçla açık bir görüşme varsa o iş kartından devam edin.</p>
            <label className="field-group">Yeni ziyaretin amacı
              <input id="routine-purpose" required value={draft.purpose} {...feedback('purpose')} onChange={e => change({ purpose: e.target.value })} />
            </label>
            <label className="field-group">Ayrı rutin gerekçesi
              <textarea id="routine-reason" required rows={3} value={draft.reason} {...feedback('reason')} onChange={e => change({ reason: e.target.value })} />
            </label>
            <label className="field-group">Sorumlu personel
              <select id="routine-assignedTo" required value={draft.assignedTo} {...feedback('assignedTo')} onChange={e => change({ assignedTo: e.target.value })}>
                <option value="">Seçin</option>
                {eligible.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
            </label>
            {!eligible.length && <p className="field-error">Atanabilecek aktif personel bulunamadı.</p>}
            <div className="field-group">
              <WheelDateTimeField id="routine-time" label="İlk ziyaret zamanı" mode="datetime" required
                value={draft.local} onChange={local => change({ local })} disabled={locked}
                invalid={issue?.field === 'local'} aria-describedby={feedback('local')['aria-describedby']} />
            </div>
            <div className="form-checkbox-row">
              <input id="routine-confirmed" type="checkbox" required checked={draft.confirmed}
                {...feedback('confirmed')} onChange={e => change({ confirmed: e.target.checked })} />
              <label htmlFor="routine-confirmed">Yeni rutinin önceki işleri devralmayacağını veya kapatmayacağını teyit ediyorum.</label>
            </div>
          </fieldset>
          {issue && <p id="routine-issue" role={issue.field ? undefined : 'alert'} ref={alert} tabIndex={-1} className="form-error">{issue.message}</p>}
          <div className="form-actions">
            <button className="secondary-button" type="button" disabled={pending} onClick={close}>{retry ? 'Kapat' : 'Vazgeç'}</button>
            {stale ? <button className="primary-button" type="button" onClick={refresh}>Planları yenile</button>
              : <button className="primary-button" type="submit" disabled={pending}>
                {pending ? 'Kontrol ediliyor…' : retry ? 'Özgün isteği tekrar dene' : 'İlk ziyareti planla'}</button>}
          </div>
        </form>
      </>}
  </section>;
}
