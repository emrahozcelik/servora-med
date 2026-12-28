import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { useUnsavedChanges } from '../navigation/unsaved-changes';
import { paths } from '../paths';
import { ApiError, type CurrentUser } from '../services/api';
import type { Customer } from '../services/crm-api';
import type { StaffProfile } from '../services/people-api';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { BringForwardForm, followUpGuidance, FollowUpPlans, useFollowUpChoice } from './FollowUpPlans';
import type { FollowUpPlan } from './follow-up-plans';
import { jobCardStatusLabel } from './job-labels';
import { isAmbiguousMutationError } from './mutation-attempt-error';
import { isMissingPlanRoute, readRoutineReview, startRoutine, type RoutineCommand, type RoutineReview } from './routine-start';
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

function OpenPlans({ review, staff, onMove }: {
  review: RoutineReview; staff: Props['staff']; onMove?: (selected: FollowUpPlan) => void;
}) {
  if (!review.plans.length) return null;
  return <>
    <h3>Açık görüşmeler ({review.plans.length})</h3>
    <ul>{review.plans.map(plan => {
      const choice = review.choices?.get(plan.id);
      const name = choice?.assignee || staff.find(person => person.id === plan.assignedTo)?.name;
      const time = plan.start ? when(plan.start) : 'Saat belirlenmedi';
      const purpose = plan.purpose || choice?.instructions || plan.title;
      return <li key={plan.id}>
        <Link to={paths.job(plan.id)}>{plan.title}</Link>
        {purpose !== plan.title && <p>{purpose}</p>}
        {choice?.instructions && choice.instructions !== purpose && <p>{choice.instructions}</p>}
        <p>{jobCardStatusLabel(plan.status)} · {labels[plan.source]}</p>
        <p>{plan.assignedTo ? name || 'Sorumlu bilgisi görüntülenemiyor' : 'Atanmamış'} · {time}</p>
        {choice && !choice.canMove && <p className="form-help">{followUpGuidance[choice.nextStep]}</p>}
        {onMove && choice?.canMove && <button className="secondary-button" type="button"
          aria-label={['Bu takibi öne al', purpose, time, name].filter(Boolean).join(' · ')}
          onClick={() => onMove(choice)}>Bu takibi öne al</button>}
      </li>;
    })}</ul>
  </>;
}

// The scoped follow-up route can be installed without independent planning.
export function CustomerFollowUps({ customer, user, onCreated }: Pick<Props, 'customer' | 'user' | 'onCreated'>) {
  const choice = useFollowUpChoice(customer.id);
  if (choice.result === 'unsupported' || (typeof choice.result === 'object' && !choice.result.total)) return null;
  return <section className="record-section routine-start">
    {choice.selected ? <BringForwardForm plan={choice.selected} role={user.role} customerId={customer.id}
      customerName={customer.name} initialTime={choice.retainedTime ?? ''} onBack={choice.back} onMoved={onCreated} />
      : <FollowUpPlans choice={choice} allowSeparate={false} />}
  </section>;
}

export function IndependentRoutine(props: Props) {
  const { user, customer } = props;
  if (!user.isActive || !['MANAGER', 'ADMIN'].includes(user.role) || customer.status === 'inactive'
    || user.organizationId !== customer.organizationId) return null;
  return <RoutinePanel key={[user.organizationId, user.id, user.role, customer.id].join(':')} {...props} />;
}

const blank = { purpose: '', assignedTo: '', local: '' };
type ReviewState = RoutineReview | 'followUpsOnly' | 'loading' | 'error' | 'unavailable' | 'denied';
type Issue = { field?: keyof typeof blank; message: string };

function RoutinePanel({ customer, user, staff, onCreated, refreshStaff }: Props) {
  const [review, setReview] = useState<ReviewState>('loading');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<FollowUpPlan | null>(null);
  const [retained, setRetained] = useState<{ id: string; local: string } | null>(null);
  const [separate, setSeparate] = useState(false);
  const purposeField = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(blank);
  const [issue, setIssue] = useState<Issue | null>(null);
  const [resolveOnly, setResolveOnly] = useState(false);
  const [closed, setClosed] = useState(false);
  const [retry, setRetry] = useState<RoutineCommand | null>(null);
  const [pending, setPending] = useState(false);
  const [reassign, setReassign] = useState(false);
  const [stale, setStale] = useState(false);
  const [created, setCreated] = useState<{ id: string; purpose: string; scheduledAt: string; assignedTo: string } | null>(null);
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
    readRoutineReview({ id, organizationId }, customer.id, abort.signal, open).then(async result => {
      if (abort.signal.aborted) return;
      if (reassign) {
        const loaded = await refreshStaff?.();
        if (abort.signal.aborted) return;
        if (!loaded) return setReview('error');
        setReassign(false);
        setIssue({ field: 'assignedTo', message: 'Atama yapılamadı. Sorumlu personeli yeniden seçin.' });
      }
      setReview(result);
    }, error => {
      if (abort.signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setDraft(blank);
        const routeMissing = isMissingPlanRoute(error);
        setReview(open ? 'denied' : routeMissing ? 'followUpsOnly' : 'unavailable');
      } else setReview('error');
    });
    return () => abort.abort();
  }, [review, open, id, organizationId, customer.id, reassign, refreshStaff]);

  useEffect(() => {
    if (open && review !== 'loading') heading.current?.focus();
  }, [open, review, created]);
  useEffect(() => {
    if (separate) purposeField.current?.focus();
  }, [separate]);
  useEffect(() => {
    if (issue?.field) {
      const id = issue.field === 'local' ? 'routine-time' : 'routine-' + issue.field;
      document.getElementById(id)?.focus();
    } else if (issue) alert.current?.focus();
  }, [issue]);

  function refresh() {
    setIssue(null);
    setStale(false);
    setReview('loading');
  }

  function change(patch: Partial<typeof blank>) {
    setClosed(false);
    setDraft(d => ({ ...d, ...patch }));
    setIssue(null);
  }

  function close() {
    if (lock.current) return;
    setOpen(false);
    setRetained(null);
    requestAnimationFrame(() => trigger.current?.focus());
    if (retry) return;
    setReassign(false);
    setClosed(false);
    setSeparate(false);
    setDraft(blank);
    setCreated(null);
    setStale(false);
    setIssue(null);
  }

  async function submit(resolving = resolveOnly) {
    if (lock.current || stale || created || typeof review !== 'object' || !review.canPlan) return;
    if (resolving && !retry) return;
    let command = retry;
    if (!command) {
      const purpose = draft.purpose.trim().normalize('NFC').replace(/\s+/gu, ' ');
      if (!purpose || [...purpose].length > 255 || [...draft.purpose.trim()].length > 255)
        return setIssue({ field: 'purpose', message: 'Yeni ziyaret amacını 1 ile 255 karakter arasında yazın.' });
      if (!eligible.some(person => person.id === draft.assignedTo))
        return setIssue({ field: 'assignedTo', message: 'Aktif bir sorumlu personel seçin.' });
      let scheduledAt: string;
      try {
        scheduledAt = localDateTimeToIso(draft.local);
        if (Date.parse(scheduledAt) <= Date.now() || isoInstantToLocalDateTime(scheduledAt) !== draft.local) throw new Error();
      } catch { return setIssue({ field: 'local', message: 'İlk ziyaret için gelecekte bir tarih ve saat seçin.' }); }
      command = { commandVersion: 2, purpose, assignedTo: draft.assignedTo, scheduledAt, reviewId: review.reviewId,
        clientActionId: crypto.randomUUID() };
    }
    lock.current = true;
    setPending(true);
    setIssue(null);
    try {
      setClosed(false);
      // A lost resolution response must only be retried as a resolution.
      if (resolving) setResolveOnly(true);
      const card = await startRoutine(user, customer.id, review, command, resolving ? 'resolve' : 'start');
      setResolveOnly(false);
      if (card === null) {
        setRetry(null);
        setClosed(true);
        refresh();
        return;
      }
      setCreated({ id: card, assignedTo: command.assignedTo, purpose: command.purpose, scheduledAt: command.scheduledAt });
      setRetry(null);
      setDraft(blank);
    } catch (error) {
      // A rejected retry does not determine the fate of a previous request.
      // Keep the original body until the server serializes a final outcome.
      if (retry && (!(error instanceof ApiError) || ![401, 403, 404].includes(error.status)
        || (resolving && isMissingPlanRoute(error)))) {
        const reason = error instanceof ApiError && error.code === 'CALENDAR_CONFLICT'
          ? 'Takvimde bu saat dolu. ' : '';
        setIssue({ message: reason + (resolving ? 'Önceki isteğin sonucu doğrulanamadı.'
          : 'Ziyaretin planlanıp planlanmadığını doğrulayamadık.') });
        return;
      }
      setResolveOnly(false);
      // FORBIDDEN can describe either the actor or the assignee. Hide the
      // draft until the customer-specific reader authorizes a fresh review.
      if (error instanceof ApiError && ((error.status === 403 && error.code === 'FORBIDDEN')
        || (error.status === 404 && error.code === 'ASSIGNEE_NOT_FOUND'))) {
        setRetry(null);
        setDraft(d => ({ ...d, assignedTo: '' }));
        setReassign(true);
        setReview('loading');
      } else if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setReview('denied');
        setRetry(null);
        setDraft(blank);
      } else if (isAmbiguousMutationError(error)) {
        setRetry(command);
        setIssue({ message: 'Ziyaretin planlanıp planlanmadığını doğrulayamadık.' });
      } else {
        setRetry(null);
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

  if (review === 'followUpsOnly') return <CustomerFollowUps customer={customer} user={user} onCreated={onCreated} />;
  if (review === 'unavailable' || (!open && review === 'loading')) return null;
  if (selected) return <section className="record-section routine-start">
    <BringForwardForm plan={selected} customerId={customer.id} customerName={customer.name}
      role={user.role} initialTime={retained?.id === selected.id ? retained.local : ''}
      onMoved={onCreated} onBack={local => {
        setRetained(local ? { id: selected.id, local } : null);
        setSelected(null);
        refresh();
      }} />
  </section>;
  const choosing = typeof review === 'object' && !separate && !dirty && !retry
    && review.choices !== null && Array.from(review.choices.values()).some(choice => choice.canMove);
  const locked = pending || stale || !!retry;
  const feedback = (field: keyof typeof blank) => issue?.field === field
    ? { 'aria-invalid': true as const, 'aria-describedby': 'routine-issue' } : {};
  return <section className="record-section routine-start" aria-labelledby="routine-heading">
    <h2 id="routine-heading" tabIndex={-1} ref={heading}>{created ? 'İlk ziyaret planlandı' : 'Görüşme planları'}</h2>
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
        {review.canPlan && !!review.plans.length && <p>Mevcut görüşmeleri inceleyin veya farklı bir amaç için ziyaret planlayın.</p>}
        <button ref={trigger} type="button" className="secondary-button" onClick={() => { setOpen(true); refresh(); }}>
          {review.canPlan && !review.plans.length ? 'Yeni ziyaret oluştur' : 'Planları incele'}</button>
      </> : created ? <>
        <p role="status">{customer.name} için ayrı bir iş kartı oluşturuldu. Mevcut işler değişmedi.</p>
        <p>{created.purpose} · İlk planlanan zaman · {when(created.scheduledAt)}</p>
        <p>İlk sorumlu · {eligible.find(person => person.id === created.assignedTo)?.name ?? 'Sorumlu bilgisi görüntülenemiyor'}</p>
        <div className="form-actions">
          <Link to={paths.job(created.id)}>İlk ziyareti görüntüle</Link>
          <button type="button" className="secondary-button" onClick={close}>Kapat</button>
        </div>
      </> : <>
        <OpenPlans review={review} staff={eligible} onMove={choosing ? setSelected : undefined} />
        {review.choices === null && <>
          <p role="status">Öne alınabilecek takipler doğrulanamadı.</p>
          <button type="button" className="secondary-button" disabled={locked} onClick={refresh}>
            Takipleri tekrar kontrol et
          </button>
        </>}
        {review.hasLegacyHistory && !review.plans.some(plan => plan.source === 'UNKNOWN_LEGACY') &&
          <p className="form-help">Bazı eski görüşmelerin rutin bağlantısı belirsiz.</p>}
        {!review.canPlan ? <>
          <p role="status">Yeni ziyaret planlama şu anda kullanılamıyor.</p>
          <button type="button" className="secondary-button" onClick={close}>Kapat</button>
        </> : choosing ? <div className="form-actions">
          <button type="button" className="secondary-button" onClick={close}>Kapat</button>
          <button type="button" className="primary-button" onClick={() => setSeparate(true)}>Yeni ziyaret oluştur</button>
        </div> :
        <form className="record-form" aria-labelledby="routine-heading" noValidate
          onSubmit={event => { event.preventDefault(); void submit(); }}>
          {closed && <p role="status">Ziyaret oluşturulmadı. Planı düzenleyebilirsiniz.</p>}
          <fieldset disabled={locked}>
            <legend>Yeni ziyaret oluştur</legend>
            {!!review.plans.length && <p className="form-help">Mevcut görüşme planları korunacak. Aynı amaç için mevcut planı açın.</p>}
            <label className="field-group">Yeni ziyaretin amacı
              <input ref={purposeField} id="routine-purpose" required value={draft.purpose} {...feedback('purpose')} onChange={e => change({ purpose: e.target.value })} />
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
          </fieldset>
          {issue && <p id="routine-issue" role={issue.field ? undefined : 'alert'} ref={alert} tabIndex={-1} className="form-error">{issue.message}</p>}
          <div className="form-actions">
            <button className="secondary-button" type="button" disabled={pending} onClick={close}>{retry ? 'Kapat' : 'Vazgeç'}</button>
            {retry && !resolveOnly && <button type="button" className="secondary-button" data-resolve-routine
              disabled={pending} onClick={() => { void submit(true); }}>Planlanmadıysa isteği durdur</button>}
            {stale ? <button className="primary-button" type="button" onClick={refresh}>Planları yenile</button>
              : <button className="primary-button" type="submit" disabled={pending}>
                {pending ? 'Kontrol ediliyor…' : resolveOnly ? 'Sonucu tekrar kontrol et' : retry ? 'Aynı işlemi tekrar dene' : 'Yeni ziyareti planla'}</button>}
          </div>
        </form>}
      </>}
  </section>;
}
