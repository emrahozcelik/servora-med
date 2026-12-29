import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, boolean, items, nullableString, number, object, request, string } from '../services/api';
import { getJobCard } from './jobs-api';
import { deliveryQuantityLabel } from './job-labels';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { isoInstantToLocalDateTime, localDateTimeToIso } from './scheduling';

import { SignalGlyph } from '../ui/signal-icons';
import { formatTrPhone } from '../ui/phone';
import { keepOutcomeFocusVisible } from './outcome-focus';
import './approval.css';

type ContactEditor = typeof import('./CallbackContactForm');

const sourceLabels = {
  OFFICIAL_WEBSITE: 'Kurumun resmî sitesi',
  SWITCHBOARD: 'Kurum santrali',
  ORGANIZATION_DOCUMENT: 'Kurumsal belge',
  OTHER_INDEPENDENT: 'Diğer bağımsız kaynak',
};
type SourceKind = keyof typeof sourceLabels;
function sourceKind(value: unknown): SourceKind {
  if (typeof value !== 'string' || !Object.hasOwn(sourceLabels, value)) throw new Error('Unknown source');
  return value as SourceKind;
}

export type FieldVerificationInput = {
  method: 'CUSTOMER_CALLBACK';
  contactId: string;
  confirmedInPerson?: true;
  verifiedAt: string;
  findings: string;
  proof: string;
  source?: { kind: SourceKind; description: string };
};

function parseSummary(raw: unknown) {
  const data = object(raw);
  const rawPlan = data.plan === null || data.plan === undefined ? null : object(data.plan);
  const rawHistory = data.history === null || data.history === undefined ? null : object(data.history);
  const rawApproval = data.approval === null || data.approval === undefined ? null : object(data.approval);
  const saved = rawApproval?.callbackSource === undefined ? null : object(rawApproval.callbackSource);
  if (saved && (saved.version !== 1 || saved.createdBy !== rawApproval?.manager)) throw new Error('Invalid attribution');
  const action = data.callbackAction;
  if (action != null && action !== 'ADD_CONTACT' && action !== 'SELECT_CONTACT' && action !== 'OTHER_APPROVER') {
    throw new Error('Unknown callback action');
  }
  return {
    customerId: data.customerId === undefined ? null : string(data.customerId, 'customerId'),
    action,
    jobVersion: number(data.jobVersion, 'jobVersion'),
    declarant: string(data.declarant, 'declarant'),
    proof: string(data.proof, 'proof'),
    actual: nullableString(data.actual, 'actual'),
    firstActual: nullableString(data.firstActual, 'firstActual'),
    recordedAt: string(data.recordedAt, 'recordedAt'),
    submittedAt: nullableString(data.submittedAt, 'submittedAt'),
    declaration: nullableString(data.declaration, 'declaration'),
    submitLocation: nullableString(data.submitLocation, 'submitLocation'),
    channel: nullableString(data.channel, 'channel'),
    lines: items({ items: data.lines }).map(rawLine => {
      const line = object(rawLine);
      return {
        id: string(line.id, 'id'), name: string(line.name, 'name'), at: string(line.at, 'at'),
        quantity: string(line.quantity, 'quantity'), unit: string(line.unit, 'unit'),
      };
    }),
    contacts: items({ items: data.contacts }).map(rawContact => {
      const contact = object(rawContact);
      return { id: string(contact.id, 'id'), name: string(contact.name, 'name'), phone: nullableString(contact.phone ?? null, 'phone'),
        sourceRequired: contact.sourceRequired === undefined ? false : boolean(contact.sourceRequired, 'sourceRequired') };
    }),
    priorCards: number(data.priorCards, 'priorCards'),
    priorByPath: data.priorByPath === undefined ? [] : items({ items: data.priorByPath }).map(rawRow => {
      const row = object(rawRow);
      return { kind: string(row.kind, 'kind'), status: string(row.status, 'status'), count: number(row.count, 'count') };
    }),
    plan: rawPlan ? {
      generation: number(rawPlan.generation, 'generation'),
      kind: string(rawPlan.kind, 'kind'),
      state: string(rawPlan.state, 'state'),
      startsAt: string(rawPlan.startsAt, 'startsAt'),
    } : null,
    history: rawHistory ? {
      declinedOffers: number(rawHistory.declinedOffers, 'declinedOffers'),
      expiredOffers: number(rawHistory.expiredOffers, 'expiredOffers'),
      lateStartCount: number(rawHistory.lateStartCount, 'lateStartCount'),
      lateSubmissionCount: number(rawHistory.lateSubmissionCount, 'lateSubmissionCount'),
    } : { declinedOffers: 0, expiredOffers: 0, lateStartCount: 0, lateSubmissionCount: 0 },
    approval: rawApproval ? {
      source: saved ? { kind: sourceKind(saved.kind), description: string(saved.description, 'description') } : null,
      manager: string(rawApproval.manager, 'manager'),
      managerName: nullableString(rawApproval.managerName, 'managerName'),
      method: string(rawApproval.method, 'method'),
      contactName: string(rawApproval.contactName, 'contactName'),
      verifiedAt: string(rawApproval.verifiedAt, 'verifiedAt'),
      recordedAt: string(rawApproval.recordedAt, 'recordedAt'),
      findings: string(rawApproval.findings, 'findings'),
    } : null,
  };
}

type Summary = ReturnType<typeof parseSummary>;
type Draft = {
  contactId: string; time: string; findings: string; confirmedInPerson: boolean;
  kind: SourceKind | ''; description: string;
};
const empty: Draft = { contactId: '', time: '', findings: '', confirmedInPerson: false, kind: '', description: '' };
type State =
  | { key: string; status: 'loading' | 'error' | 'normal' | 'changed' }
  | { key: string; status: 'historical'; summary: Summary; draft: Draft; notice?: string; reselect?: Draft; checked?: string; selectedAfterSave?: boolean; adding?: boolean; saving?: boolean };

function callbackEntry(summary: Summary, draft: Draft) {
  const contact = summary.contacts.find(c => c.id === draft.contactId);
  const need = (id: string, label: string, error?: string) => ({ next: { id, label }, error, input: undefined });
  if (!contact) return need('callback-contact', 'İrtibat seç');
  let source: FieldVerificationInput['source'];
  if (contact.sourceRequired) {
    if (!draft.kind) return need('callback-kind', 'Numaranın kaynağını seç');
    const description = draft.description.trim();
    if (!description || Array.from(description).length > 200) return need('callback-description', 'Kaynağı açıkla',
      description ? 'Kaynak açıklaması en fazla 200 karakter olabilir.' : undefined);
    source = { kind: draft.kind, description };
  }
  const meeting = !summary.lines.length;
  if (meeting && !draft.confirmedInPerson) return need('callback-in-person', 'Görüşmeyi teyit et');
  let verifiedAt: string;
  try { verifiedAt = localDateTimeToIso(draft.time); }
  catch { return need('field-verification-time', 'Teyit zamanını gir'); }
  if (Date.parse(verifiedAt) > Date.now() || (summary.actual && Date.parse(verifiedAt) < Date.parse(summary.actual))) {
    return need('field-verification-time', 'Teyit zamanını düzelt', 'Teyit zamanı gerçekleşmeden önce veya gelecekte olamaz.');
  }
  const findings = draft.findings.trim();
  if (findings.length < 12 || /https?:\/\//i.test(findings)) {
    return need('callback-findings', 'Teyit bilgilerini yaz', findings ? 'Bağlantı eklemeden en az 12 karakter yazın.' : undefined);
  }
  const input: FieldVerificationInput = {
    method: 'CUSTOMER_CALLBACK', contactId: contact.id, verifiedAt, findings, proof: summary.proof,
    ...(meeting ? { confirmedInPerson: true } : {}), ...(source ? { source } : {}),
  };
  return { input, error: undefined, next: undefined };
}

type AccessLost = (status: number, revision?: string, code?: 'JOB_CARD_NOT_FOUND') => void;
type AccessRevision = () => string;

// A child endpoint can be forbidden even when the job itself is still readable.
// Remember an inconclusive canonical check across retries. Never repeat a CRM write.
function useVerificationRead(onAccessLost?: AccessLost, accessRevision?: AccessRevision) {
  const pendingCheck = useRef<string | null>(null);
  return useEffectEvent(async (id: string, signal: AbortSignal, checkCard = false) => {
    async function confirmAccess() {
      const revision = accessRevision?.();
      pendingCheck.current = id;
      try {
        await getJobCard(id, { includeSubmitLocationCapability: true });
        if (!signal.aborted) pendingCheck.current = null;
      } catch (error) {
        // Closing the child dialog must not suppress confirmed loss of the
        // parent card. JobDetail checks the session and snapshot lifetime.
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          onAccessLost?.(error.status, revision);
        }
        throw error;
      }
    }
    if (checkCard || pendingCheck.current === id) await confirmAccess();
    if (signal.aborted) return;
    try {
      // A closing dialog discards the data, but a late denial still belongs
      // to the mounted job. Do not cancel the server response on dialog close.
      return await request('/api/job-cards/' + id + '/field-verification?includeSaleCapability=true');
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401) onAccessLost?.(401);
        else if (error.status === 404 && error.code === 'JOB_CARD_NOT_FOUND' && onAccessLost) {
          // Only the parent can mask the whole card and serialize its recovery.
          onAccessLost(404, undefined, 'JOB_CARD_NOT_FOUND');
        } else if (error.status === 403 || error.status === 404) await confirmAccess();
      }
      throw error;
    }
  });
}

export function useFieldVerification(job: { id: string; version: number; customerId?: string | null } | null, currentUserId?: string, onAccessLost?: AccessLost, accessRevision?: AccessRevision) {
  const read = useVerificationRead(onAccessLost, accessRevision);
  const id = job?.id;
  const version = job?.version;
  const customerId = job?.customerId;
  const key = id ? JSON.stringify([id, version, customerId, currentUserId]) : '';
  const [state, setState] = useState<State>();
  const [retry, setRetry] = useState(0);
  const refresh = useRef<{
    key: string; notice: string; selected?: string; checkCard: boolean; retained?: { proof: string; draft: Draft };
  } | undefined>(undefined);
  const current = state?.key === key ? state : undefined;
  useEffect(() => {
    if (!id) {
      refresh.current = undefined;
      setState(undefined);
      return;
    }
    const abort = new AbortController();
    const previous = refresh.current?.key === key ? refresh.current : undefined;
    setState({ key, status: 'loading' });
    void read(id, abort.signal, previous?.checkCard)
      .then(value => {
        if (abort.signal.aborted) return;
        const review = object(value).review;
        if (review === null) {
          if (previous) {
            // Never turn a historical callback into an ordinary approval after a refresh.
            setState({ key, status: 'changed' });
            return;
          }
          setState({ key, status: 'normal' });
          return;
        }
        const summary = parseSummary(review);
        if (summary.jobVersion !== version || (customerId && summary.customerId && summary.customerId !== customerId)
          || summary.action === null) throw new Error('Review changed');
        const selected = summary.contacts.find(c => c.id === previous?.selected);
        const unchanged = previous?.retained?.proof === summary.proof;
        const draft = unchanged && previous?.retained ? previous.retained.draft : empty;
        setState({ key, status: 'historical', summary,
          selectedAfterSave: Boolean(selected),
          // Only a confirmed, eligible new contact may be preselected. A retained
          // statement needs an explicit choice of the same contact and proof.
          reselect: !selected && unchanged ? draft : undefined,
          draft: selected ? { ...empty, contactId: selected.id } : empty,
          notice: previous?.selected && !selected
            ? 'İrtibat kaydedildi ancak teyit için uygun değil. Başka bir irtibat seçin.' : previous?.notice });
        refresh.current = undefined;
      }).catch(() => { if (!abort.signal.aborted) setState({ key, status: 'error' }); });
    return () => abort.abort();
  }, [id, key, retry, version, customerId]);

  const historical = current?.status === 'historical' ? current : undefined;
  const selfDeclarant = Boolean(historical && (historical.summary.action === 'OTHER_APPROVER'
    || (currentUserId && historical.summary.declarant === currentUserId)));
  const entry = historical && !selfDeclarant && !historical.adding ? callbackEntry(historical.summary, historical.draft) : undefined;
  const input = entry?.input;
  const blocked = Boolean(id && current?.status !== 'normal' && !input);
  function update(patch: Partial<Extract<State, { status: 'historical' }>>) {
    setState(existing => existing?.key === key && existing.status === 'historical' ? { ...existing, ...patch } : existing);
  }
  function change(patch: Partial<Draft>) {
    setState(existing => {
      if (existing?.key !== key || existing.status !== 'historical') return existing;
      const selecting = patch.contactId !== undefined;
      const prior = existing.reselect?.contactId === patch.contactId ? existing.reselect : undefined;
      return { ...existing, notice: undefined, reselect: undefined, selectedAfterSave: false,
        checked: selecting ? undefined : existing.checked,
        draft: { ...(selecting ? prior ?? empty : existing.draft), ...patch } };
    });
  }
  function reload(notice?: string, selected?: string, checkCard = false) {
    if (notice) refresh.current = {
      key, notice, selected, checkCard,
      retained: historical ? { proof: historical.summary.proof, draft: historical.reselect ?? historical.draft } : undefined,
    };
    setState({ key, status: 'loading' });
    setRetry(i => i + 1);
  }
  const missing = historical?.summary.contacts.length ? entry?.next : undefined;
  const next = missing && { ...missing, onNavigate: () => update({ checked: missing.id }) };
  function denied(status: number) {
    if (status === 401 && onAccessLost) {
      onAccessLost(status);
      return;
    }
    reload('İrtibat eklenemedi. Mevcut irtibatlardan uygun olanı seçin.', undefined, true);
  }
  return { input, blocked, denied, selfDeclarant, current, change, update, reload, next, error: entry?.error,
    saving: historical?.saving === true, notice: refresh.current?.key === key ? refresh.current.notice : undefined };
}

const instant = (value: string) => new Date(value).toLocaleString('tr-TR');
const channels: Record<string, string> = { PHONE: 'Telefon', ONLINE: 'Çevrim içi', IN_PERSON: 'Yüz yüze' };
const pathLabels: Record<string, string> = {
  PM: 'Geçmiş görüşme',
  DELIVERY: 'Teslimat',
  PRIOR_CYCLE: 'Önceki görüşme',
  NEVER_ACCEPTED: 'Kabul edilmeyen',
  CURRENT_CYCLE: 'Mevcut görüşme',
};
const statusLabels: Record<string, string> = {
  COMPLETED: 'Onaylandı',
  WAITING_APPROVAL: 'Onay bekliyor',
  REVISION_REQUESTED: 'Düzeltme istendi',
  IN_PROGRESS: 'Devam ediyor',
  CANCELLED: 'İptal',
  INVALIDATED: 'Geçersiz',
  AWAITING_MANAGER: 'Yönetici incelemesinde',
  AWAITING_STAFF: 'Personel yanıtı bekleniyor',
  RETURNED: 'İade edildi',
  WITHDRAWN: 'Geri çekildi',
  SUPERSEDED: 'Yenilendi',
};

export function FieldVerification({ value, disabled, customer }: {
  customer?: string;
  value: ReturnType<typeof useFieldVerification>; disabled: boolean;
}) {
  const { current, selfDeclarant, change, update, reload } = value;
  const adding = current?.status === 'historical' && current.adding;
  const invalidId = current?.status === 'historical' && current.checked === value.next?.id ? current.checked : undefined;
  const invalid = (id: string) => invalidId === id || undefined;
  const description = (id: string, hint?: string) => invalid(id)
    ? [hint, 'callback-error'].filter(Boolean).join(' ') : hint;
  const feedback = (id: string) => invalid(id) && (
    <p id="callback-error" className="field-error" role="status">{value.error ?? value.next?.label}</p>
  );
  const anchor = useRef<HTMLDivElement>(null);
  const focus = useRef<string | null>(null);
  const [editor, setEditor] = useState<ContactEditor>();
  const key = current?.key;
  useEffect(() => {
    if (!adding || editor) return;
    let active = true;
    void import('./CallbackContactForm').then(module => {
      if (active) setEditor(module);
    }).catch(() => {
      if (!active) return;
      focus.current = document.activeElement === anchor.current ? 'callback-add' : null;
      anchor.current?.removeAttribute('tabindex');
      update({ adding: false, notice: 'İrtibat formu yüklenemedi. Tekrar deneyin.' });
    });
    return () => { active = false; };
  }, [adding, editor, key]);
  useLayoutEffect(() => {
    if (!focus.current || current?.status !== 'historical' || (adding && !editor)) return;
    const target = anchor.current?.querySelector<HTMLElement>('#' + focus.current);
    focus.current = null;
    if (!adding || document.activeElement === anchor.current) target?.focus();
    anchor.current?.removeAttribute('tabindex');
  }, [adding, current?.status, editor]);
  // This node survives every retry render. Do not redirect focus if the user moved.
  const retryKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node || current?.status === 'loading') return;
    // Only the loading state needs a temporary focus anchor. WebKit otherwise
    // focuses the entire fieldset when a checkbox is tapped.
    if (document.activeElement !== node) node.removeAttribute('tabindex');
    if (!retryKey.current && current?.status === 'historical' && current.notice && node.closest('[role="dialog"]')) {
      node.querySelector<HTMLElement>('.callback-notice')?.focus();
      return;
    }
    if (!retryKey.current) return;
    const sameRequest = retryKey.current === current?.key;
    retryKey.current = null;
    if (!sameRequest || document.activeElement !== node) return;
    const target = node.querySelector<HTMLElement>('#callback-kind')
      ?? node.querySelector<HTMLElement>('[data-callback-message], button:not(:disabled), select:not(:disabled)')
      ?? node.closest('[role="dialog"],dialog')?.querySelector<HTMLElement>('button:not(:disabled)');
    target?.focus();
    if (target?.id === 'callback-kind') {
      node.querySelector<HTMLElement>('[data-callback-message]')?.scrollIntoView?.({ block: 'start' });
    }
    node.removeAttribute('tabindex');
  }, [current?.key, current?.status]);
  function anchorRetry(key: string) {
    retryKey.current = key;
    if (anchor.current) { anchor.current.tabIndex = -1; anchor.current.focus(); }
  }
  const wrap = (body: React.ReactNode) => (
    <div ref={anchor} className="field-verification" data-field-verification="">{body}</div>
  );
  if (current?.status === 'normal') return wrap(null);
  if (current?.status === 'changed') return wrap(
    <p role="alert">İşin onay koşulları değişti. Pencereyi kapatıp iş ayrıntısını yenileyin.</p>
  );
  if (current?.status === 'error') return wrap(
    <>
      {value.notice && <p role="status">{value.notice}</p>}
      <p role="alert" className="field-error">Saha doğrulama bilgileri yüklenemedi. İş güncellendiyse ayrıntıyı yeniden açın.</p>
      <button type="button" className="secondary-button" disabled={disabled} onClick={()=>{
        anchorRetry(current.key);
        reload();
      }}>Yeniden yükle</button>
    </>
  );
  if (current?.status !== 'historical') return wrap(<p role="status">Saha doğrulama bilgileri yükleniyor…</p>);
  const { summary, draft } = current;
  const { history } = summary;
  const message = current.notice && <p className="callback-notice" id="callback-message" data-callback-message="" data-saved={current.selectedAfterSave || undefined} tabIndex={-1} role="status">
    <SignalGlyph name={current.selectedAfterSave ? 'check' : 'timeline-info'} size={16} /> {current.notice}
  </p>;
  const addContact = summary.customerId && !adding && (
    <button id="callback-add" type="button" className="secondary-button"
      onClick={() => {
        // Keep a focus owner while the editor loads. Only hand off if the
        // user has stayed there, including when the module was already cached.
        if (anchor.current) { anchor.current.tabIndex = -1; anchor.current.focus({ preventScroll: true }); }
        focus.current = 'callback-name';
        update({ adding: true, notice: undefined });
      }}>
      İrtibat ekle
    </button>
  );
  const hasHistoryFlags = history.declinedOffers > 0 || history.expiredOffers > 0
    || history.lateStartCount > 0 || history.lateSubmissionCount > 0;
  return wrap(
    <fieldset ref={keepOutcomeFocusVisible} className="manager-recovery-fieldset" disabled={disabled}
      onBlur={event => {
        if (value.next?.id === event.target.id && value.error) update({ checked: event.target.id });
      }}>
      <legend>Müşteri teyidi</legend>
      {!summary.contacts.length && message}
      {selfDeclarant ? <p role="alert">Kendi beyanınızı onaylayamazsınız. Başka bir yönetici incelemeli.</p> : <>
        {!summary.contacts.length && !adding && (
          <p className="callback-notice" role="status">Teyit için uygun bir müşteri irtibatı bulunamadı.
            {summary.customerId ? ' Numarayı bağımsız bir kaynaktan doğrulayın.' : ' İrtibatları CRM’de kontrol edin.'}</p>
        )}
        {!summary.contacts.length && addContact}
        {adding && !editor && <p role="status">İrtibat formu yükleniyor…</p>}
        {adding && summary.customerId && editor && (
          <editor.CallbackContactForm customer={customer} customerId={summary.customerId} busy={value.saving}
            onBusy={saving => update(saving
              ? { saving, reselect: current.reselect ?? draft, draft: empty, selectedAfterSave: false }
              : { saving })}
            onDenied={status => { anchorRetry(current.key); value.denied(status); }}
            onCancel={() => { focus.current = 'callback-add'; update({ adding: false }); }}
            onRefresh={(message, selected) => {
              anchorRetry(current.key);
              reload(message, selected);
            }} />
        )}
      </>}
      <p>İş başlatılmadan kaydedildi. {!selfDeclarant && <>Müşteriyi arayıp {summary.lines.length
        ? 'teslim zamanını, alıcıyı, ürünleri ve miktarları' : 'görüşmenin zamanını ve yüz yüze yapıldığını'} doğrulayın.</>}</p>
      <p className="callback-fact"><strong>Personel beyanı</strong> {summary.actual ? instant(summary.actual) : 'Gerçekleşme zamanı eksik'}</p>
      {summary.declaration && <p>{summary.declaration.replace(/^(IN_PERSON|ONLINE|PHONE) · /, '')}</p>}
      {summary.lines.length > 0 && <ul>{summary.lines.map(line =>
        <li key={line.id}>{line.name} · {deliveryQuantityLabel(line.quantity)} {line.unit} · {instant(line.at)}</li>)}</ul>}
      <details className="callback-history">
        <summary>Geçmiş gerçekleşme · Başlangıç konumu yok</summary>
        <p><strong>Gerçek başlangıç ve gönderim kayıtları:</strong> Başlangıç (START) kaydı yok.
          {summary.submittedAt && <> Gönderim zamanı <time>{instant(summary.submittedAt)}</time>.</>}
        </p>
        <p>{summary.submitLocation === 'CAPTURED'
          ? 'Gönderim anında alınan konum, geçmiş gerçekleşmeyi doğrulamaz.'
          : 'Gönderimde kullanılabilir konum noktası bulunmuyor.'}</p>
        {summary.firstActual && summary.firstActual !== summary.actual &&
          <p>İlk beyan zamanı <time>{instant(summary.firstActual)}</time></p>}
        <p>Sisteme kaydedildi <time>{instant(summary.recordedAt)}</time></p>
        {!summary.lines.length && <p>{channels[summary.channel ?? ''] ?? 'Görüşme kanalı kaydedilmemiş'}</p>}
        <p>Bu kayıt yönetici beyanıdır. Sistem müşteriyle görüşüldüğünü bağımsız olarak doğrulamaz.</p>
      </details>
      {summary.plan && (
        <p>Gelecek randevu planı (<time>{instant(summary.plan.startsAt)}</time>) eski görüşmeyi doğrulamaz.</p>
      )}
      {hasHistoryFlags && (
        <p><strong>Ret ve gecikme geçmişi:</strong> {[
          history.declinedOffers > 0 ? `${history.declinedOffers} teklif reddi` : null,
          history.expiredOffers > 0 ? `${history.expiredOffers} süresi dolan teklif` : null,
          history.lateStartCount > 0 ? `${history.lateStartCount} geç başlangıç` : null,
          history.lateSubmissionCount > 0 ? `${history.lateSubmissionCount} geç gönderim` : null,
        ].filter(Boolean).join(', ')}.</p>
      )}
      {summary.priorCards > 0 && (
        <div role="status">
          <p>Bu personelin son 30 günde {summary.priorCards} farklı geçmiş gerçekleşme kaydı daha var.</p>
          {summary.priorByPath.length > 0 && (
            <ul>
              {summary.priorByPath.map(row => (
                <li key={`${row.kind}:${row.status}`}>
                  {pathLabels[row.kind] ?? row.kind} · {statusLabels[row.status] ?? row.status}: {row.count}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!selfDeclarant && !adding && summary.contacts.length > 0 && <>
        {message}
        <strong>Telefonla teyit · Tüm alanlar zorunlu</strong>
        <label className="field-group">Teyit alınan müşteri irtibatı
          <select required id="callback-contact" aria-invalid={invalid('callback-contact')}
            aria-describedby={description('callback-contact')} value={draft.contactId} onChange={event => change({ contactId: event.target.value })}>
              <option value="">İrtibat seçin</option>
              {summary.contacts.map(contact => <option key={contact.id} value={contact.id}>
                {contact.name}{contact.phone ? ' · ' + formatTrPhone(contact.phone) : ''}
              </option>)}
            </select>
        </label>
        {feedback('callback-contact')}
        {addContact}
        {summary.contacts.find(c => c.id === draft.contactId)?.sourceRequired && <>
          <label className="field-group">Telefon numarasını nereden doğruladınız?
            <select required id="callback-kind" aria-invalid={invalid('callback-kind')}
              aria-describedby={description('callback-kind', current.notice ? 'callback-message' : undefined)} value={draft.kind} onChange={e => change({ kind: sourceKind(e.target.value) })}>
              <option value="" disabled>Bağımsız kaynak seçin</option>
              {Object.entries(sourceLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {feedback('callback-kind')}
          <div className="field-group">
            <label htmlFor="callback-description">Kaynak açıklaması</label>
            <span id="source-hint" className="field-hint">Örneğin kurumun iletişim sayfası. En fazla 200 karakter.</span>
            <textarea rows={2} required id="callback-description" value={draft.description}
              aria-invalid={invalid('callback-description')}
              aria-describedby={description('callback-description', 'source-hint')}
              onChange={e => change({ description: e.target.value })} />
          </div>
          {feedback('callback-description')}
        </>}
        <div hidden={!draft.contactId} className="callback-fields">
          {!summary.lines.length && <p className="form-help">Görüşmeyi doğrulayamadıysanız Vazgeç ile geri dönün.</p>}
          {!summary.lines.length && <label className="callback-check">
            <input required type="checkbox" id="callback-in-person" aria-invalid={invalid('callback-in-person')}
              aria-describedby={description('callback-in-person')} checked={draft.confirmedInPerson}
              onChange={event => change({ confirmedInPerson: event.target.checked })} />
            Müşteri görüşmenin yüz yüze yapıldığını bildirdi.
          </label>}
          {feedback('callback-in-person')}
          <WheelDateTimeField mode="datetime" id="field-verification-time" label="Müşteri teyidinin zamanı"
            invalid={invalid('field-verification-time')}
            aria-describedby={description('field-verification-time')}
            required minuteStep={1} max={isoInstantToLocalDateTime(new Date().toISOString())}
            value={draft.time} onChange={time => change({ time })} disabled={disabled} />
          {feedback('field-verification-time')}
          <div className="field-group">
            <label htmlFor="callback-findings">Müşterinin bildirdiği bilgiler</label>
            <span className="field-hint" id="findings-hint">En az 12 karakter yazın. Bağlantı eklemeyin.</span>
            <textarea required id="callback-findings" rows={3} value={draft.findings} minLength={12} maxLength={1000}
              aria-invalid={invalid('callback-findings')}
              aria-describedby={description('callback-findings', 'findings-hint')}
              onChange={event => change({ findings: event.target.value })} />
          </div>
          {feedback('callback-findings')}
        </div>
      </>}
    </fieldset>
  );
}

export function CallbackSummary({ value, customer }: {
  value: ReturnType<typeof useFieldVerification>; customer: string;
}) {
  const { current, input, selfDeclarant } = value;
  if (current?.status !== 'historical' || selfDeclarant) return null;
  if (current.adding || !current.summary.contacts.length) {
    return <p className="form-help">İşi onaylamak için önce bir irtibat kaydedip müşteri teyidini tamamlayın.</p>;
  }
  if (!input) return null;
  const contact = current.summary.contacts.find(c => c.id === input.contactId);
  return (
    <div className="approval-recap">
      <strong>{customer} · {contact?.name}{contact?.phone && ' · ' + formatTrPhone(contact.phone)}</strong>
      <p>Personel beyanı {current.summary.actual && instant(current.summary.actual)}</p>
      <p>Müşteri teyidi {instant(input.verifiedAt)}{input.source && ' · ' + sourceLabels[input.source.kind]}</p>
    </div>
  );
}

export function FieldVerificationAudit({ job, enabled, onAccessLost, accessRevision, retryRequired }: {
  retryRequired?: boolean;
  job: { id: string; version: number }; enabled: boolean; onAccessLost?: AccessLost; accessRevision?: AccessRevision;
}) {
  const read = useVerificationRead(onAccessLost, accessRevision);
  const retryButton = useRef<HTMLButtonElement>(null);
  const history = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);
  const [retry, setRetry] = useState(0);
  const [record, setRecord] = useState<{
    id: string; version: number; attempt: number; result: Summary | 'failed' | 'invalid';
  } | null>(null);
  useEffect(() => {
    if (!enabled) {
      setRecord(null);
      return;
    }
    const abort = new AbortController();
    const key = { id: job.id, version: job.version, attempt: retry };
    // A fresh card grant must not restart a denied audit GET in a loop.
    if (retryRequired && retry === 0) {
      setRecord({ ...key, result: 'failed' });
      return;
    }
    void read(job.id, abort.signal)
      .then(value => {
        if (abort.signal.aborted) return;
        try {
          const review = object(value).review;
          restoreFocus.current = document.activeElement === retryButton.current;
          setRecord(review === null ? null : { ...key, result: parseSummary(review) });
        } catch {
          setRecord({ ...key, result: 'invalid' });
        }
      }).catch(() => {
        if (!abort.signal.aborted) setRecord({ ...key, result: 'failed' });
      });
    return () => abort.abort();
  }, [enabled, job.id, job.version, retry, retryRequired]);

  useLayoutEffect(() => {
    if (restoreFocus.current && document.activeElement === document.body) history.current?.focus();
    restoreFocus.current = false;
  }, [record]);
  if (!enabled || record?.id !== job.id || record.version !== job.version) return null;
  const summary = record.result;
  if (summary === 'invalid' || (summary !== 'failed' && summary.jobVersion !== job.version)) {
    return <p className="card" role="alert">Müşteri teyidi geçmişi doğrulanamadı. İş ayrıntısını yenileyin.</p>;
  }
  if (summary === 'failed') {
    const pending = record.attempt !== retry;
    return (
      <section className="card" aria-label="Müşteri teyidi geçmişi">
        {pending ? <p role="status">Teyit geçmişi yükleniyor…</p>
          : <p role="alert">Müşteri teyidi geçmişi yüklenemedi.</p>}
        <button ref={retryButton} type="button" className="secondary-button" aria-disabled={pending}
          onClick={() => { if (!pending) setRetry(n => n + 1); }}>
          Teyit geçmişini yeniden yükle
        </button>
      </section>
    );
  }
  if (!summary.approval) return null;
  const { approval } = summary;
  return (
    <section ref={history} tabIndex={-1} className="card" aria-label="Yönetici tarafından kaydedilen müşteri teyidi" data-field-verification-audit="true">
      <h3>Yönetici tarafından kaydedilen müşteri teyidi</h3>
      <p className="form-help">Bu kayıt yöneticinin müşteri teyidi beyanıdır. Sistem {summary.lines.length ? 'fiziksel teslimatı' : 'görüşmenin gerçekleştiğini'} bağımsız olarak doğrulamaz.</p>
      <p><strong>Yöntem:</strong> Müşteri geri araması</p>
      {approval.managerName && <p><strong>Onaylayan yönetici:</strong> {approval.managerName}</p>}
      <p><strong>Teyit alınan irtibat:</strong> {approval.contactName}</p>
      {approval.source && <>
        <p>Onaylayan yönetici bu irtibatı kendisi ekledi.</p>
        <p><strong>Telefon kaynağı</strong> {sourceLabels[approval.source.kind]} · {approval.source.description}</p>
      </>}
      <p><strong>Teyit zamanı:</strong> <time>{instant(approval.verifiedAt)}</time></p>
      <p><strong>Kayıt zamanı:</strong> <time>{instant(approval.recordedAt)}</time></p>
      <p><strong>Müşterinin bildirdiği bilgiler:</strong> {approval.findings}</p>
    </section>
  );
}
