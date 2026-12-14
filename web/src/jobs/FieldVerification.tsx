import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { items, nullableString, number, object, request, string } from '../services/api';
import { deliveryQuantityLabel } from './job-labels';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { localDateTimeToIso } from './scheduling';

export type FieldVerificationInput = {
  method: 'CUSTOMER_CALLBACK';
  contactId: string;
  confirmedInPerson?: true;
  verifiedAt: string;
  findings: string;
  proof: string;
};

function parseSummary(raw: unknown) {
  const data = object(raw);
  const rawPlan = data.plan === null || data.plan === undefined ? null : object(data.plan);
  const rawHistory = data.history === null || data.history === undefined ? null : object(data.history);
  const rawApproval = data.approval === null || data.approval === undefined ? null : object(data.approval);
  return {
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
      return { id: string(contact.id, 'id'), name: string(contact.name, 'name'), phone: nullableString(contact.phone ?? null, 'phone') };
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
type Draft = { contactId: string; time: string; findings: string; confirmedInPerson: boolean };
type State =
  | { key: string; status: 'loading' | 'error' | 'normal' }
  | { key: string; status: 'historical'; summary: Summary; draft: Draft };

export function useFieldVerification(job: { id: string; version: number } | null, currentUserId?: string) {
  const id = job?.id;
  const version = job?.version;
  const key = id ? id + '/' + version : '';
  const [state, setState] = useState<State>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!id) {
      setState(undefined);
      return;
    }
    const abort = new AbortController();
    setState({ key, status: 'loading' });
    void request('/api/job-cards/' + id + '/field-verification?includeSaleCapability=true', { signal: abort.signal })
      .then(value => {
        if (abort.signal.aborted) return;
        const review = object(value).review;
        if (review === null) {
          setState({ key, status: 'normal' });
          return;
        }
        const summary = parseSummary(review);
        if (summary.jobVersion !== version) throw new Error('Version changed');
        setState({ key, status: 'historical', summary, draft: { contactId: '', time: '', findings: '', confirmedInPerson: false } });
      }).catch(() => { if (!abort.signal.aborted) setState({ key, status: 'error' }); });
    return () => abort.abort();
  }, [id, key, retry, version]);
  const current = state?.key === key ? state : undefined;
  const selfDeclarant = Boolean(
    current?.status === 'historical' && currentUserId && current.summary.declarant === currentUserId,
  );
  let input: FieldVerificationInput | undefined;
  if (current?.status === 'historical' && !selfDeclarant) {
    const { draft, summary } = current;
    const findings = draft.findings.trim();
    const meeting = summary.lines.length === 0;
    if ((!meeting || draft.confirmedInPerson) && draft.contactId && findings.length >= 12 && !/https?:\/\//i.test(findings)) {
      try {
        input = {
          method: 'CUSTOMER_CALLBACK', contactId: draft.contactId,
          ...(meeting ? { confirmedInPerson: true } : {}),
          verifiedAt: localDateTimeToIso(draft.time), findings, proof: summary.proof,
        };
      } catch { /* The date picker has not supplied a complete value yet. */ }
    }
  }
  const blocked = Boolean(id && current?.status !== 'normal' && !input);
  const change = (patch: Partial<Draft>) => setState(existing => existing?.status === 'historical'
    ? { ...existing, draft: { ...existing.draft, ...patch } } : existing);
  return { input, blocked, selfDeclarant, current, change, reload: () => setRetry(i => i + 1) };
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

export function FieldVerification({ value, disabled }: {
  value: ReturnType<typeof useFieldVerification>; disabled: boolean;
}) {
  const { current, selfDeclarant, change, reload } = value;
  // This node survives every retry render. Do not redirect focus if the user moved.
  const anchor = useRef<HTMLDivElement>(null);
  const retryKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node || !retryKey.current || current?.status === 'loading') return;
    const sameRequest = retryKey.current === current?.key;
    retryKey.current = null;
    if (!sameRequest || document.activeElement !== node) return;
    const target = node.querySelector<HTMLElement>('button:not(:disabled), select:not(:disabled)')
      ?? node.closest('[role="dialog"],dialog')?.querySelector<HTMLElement>('button:not(:disabled)');
    target?.focus();
  }, [current?.key, current?.status]);
  const wrap = (body: React.ReactNode) => (
    <div ref={anchor} tabIndex={-1} className="field-verification" data-field-verification="">{body}</div>
  );
  if (current?.status === 'normal') return wrap(null);
  if (current?.status === 'error') return wrap(
    <>
      <p role="alert" className="field-error">Saha doğrulama bilgileri yüklenemedi. İş güncellendiyse ayrıntıyı yeniden açın.</p>
      <button type="button" className="secondary-button" disabled={disabled} onClick={()=>{
        retryKey.current = current.key;
        anchor.current?.focus();
        reload();
      }}>Yeniden yükle</button>
    </>
  );
  if (current?.status !== 'historical') return wrap(<p role="status">Saha doğrulama bilgileri yükleniyor…</p>);
  const { summary, draft } = current;
  const { history } = summary;
  const hasHistoryFlags = history.declinedOffers > 0 || history.expiredOffers > 0
    || history.lateStartCount > 0 || history.lateSubmissionCount > 0;
  return wrap(
    <fieldset className="manager-recovery-fieldset" disabled={disabled}>
      <legend>Geçmiş gerçekleşme · Başlangıç konumu yok</legend>
      <p><strong>Gerçek başlangıç ve gönderim kayıtları:</strong> Başlangıç (START) kaydı yok.
        {summary.submittedAt && <> Gönderim zamanı <time>{instant(summary.submittedAt)}</time>.</>}
      </p>
      <p>{summary.submitLocation === 'CAPTURED'
        ? 'Gönderim anında alınan konum, geçmiş gerçekleşmeyi doğrulamaz.'
        : 'Gönderimde kullanılabilir konum noktası bulunmuyor.'}</p>
      <p><strong>Personel beyanı:</strong> {summary.actual ? instant(summary.actual) : 'Gerçekleşme zamanı eksik'}</p>
      {summary.firstActual && summary.firstActual !== summary.actual &&
        <p>İlk beyan zamanı <time>{instant(summary.firstActual)}</time></p>}
      <p>Sisteme kaydedildi <time>{instant(summary.recordedAt)}</time></p>
      {!summary.lines.length && <p>{channels[summary.channel ?? ''] ?? 'Görüşme kanalı kaydedilmemiş'}</p>}
      {summary.declaration && <p>{summary.declaration.replace(/^(IN_PERSON|ONLINE|PHONE) · /, '')}</p>}
      {summary.lines.length > 0 && <ul>{summary.lines.map(line =>
        <li key={line.id}>{line.name} · {deliveryQuantityLabel(line.quantity)} {line.unit} · {instant(line.at)}</li>)}</ul>}
      {summary.plan && (
        <p>Gelecek randevu planı (<time>{instant(summary.plan.startsAt)}</time>) eski görüşmeyi doğrulamaz.</p>
      )}
      {hasHistoryFlags && (
        <p>Ret ve gecikme geçmişi: {[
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
      {selfDeclarant && (
        <p role="alert">Kendi beyanınızı onaylayamazsınız; başka bir yönetici onaylamalıdır.</p>
      )}
      <h3>Yönetici tarafından kaydedilen müşteri teyidi</h3>
      <p>Kayıtlı müşteri irtibatıyla görüşerek gerçekleşme bilgilerini teyit edin. Bu kayıt
        yöneticinin müşteri teyidi beyanıdır. Sistem {summary.lines.length ? 'fiziksel teslimatı' : 'görüşmenin gerçekleştiğini'} bağımsız olarak doğrulamaz.</p>
      <p className="form-help">Gerçekleşme zamanını ve {summary.lines.length
        ? 'alıcıyı, ürünleri ve miktarları' : 'görüşmenin yapıldığını'} yalnız müşteriyle
        görüşerek kaydedin.</p>
      {!summary.contacts.length && (
        <p role="alert">Teyit için uygun bir müşteri irtibatı bulunamadı. Başka bir yönetici, numarayı
          bağımsız bir kaynaktan doğrulayıp CRM'de yeni bir irtibat oluşturabilir.</p>
      )}
      <label className="field-group">Teyit alınan müşteri irtibatı
        <select value={draft.contactId} onChange={event => change({ contactId: event.target.value })}>
          <option value="">İrtibat seçin</option>
          {summary.contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}{contact.phone ? ' · ' + contact.phone : ''}</option>)}
        </select>
      </label>
      {!summary.lines.length && <label>
        <input type="checkbox" checked={draft.confirmedInPerson}
          onChange={event => change({ confirmedInPerson: event.target.checked })} />
        Müşteri görüşmenin yüz yüze yapıldığını bildirdi.
      </label>}
      <WheelDateTimeField mode="datetime" id="field-verification-time" label="Müşteri teyidinin zamanı"
        value={draft.time} onChange={time => change({ time })} disabled={disabled} />
      <label className="field-group">Müşterinin bildirdiği bilgiler
        <span className="field-hint">En az 12 karakter yazın. Bağlantı eklemeyin.</span>
        <textarea value={draft.findings} minLength={12} maxLength={1000}
          onChange={event => change({ findings: event.target.value })} />
      </label>
    </fieldset>
  );
}

export function FieldVerificationAudit({ job, enabled }: {
  job: { id: string; version: number }; enabled: boolean;
}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    if (!enabled) {
      setSummary(null);
      return;
    }
    const abort = new AbortController();
    void request('/api/job-cards/' + job.id + '/field-verification?includeSaleCapability=true', { signal: abort.signal })
      .then(value => {
        if (abort.signal.aborted) return;
        const review = object(value).review;
        setSummary(review === null ? null : parseSummary(review));
      }).catch(() => { if (!abort.signal.aborted) setSummary(null); });
    return () => abort.abort();
  }, [enabled, job.id, job.version]);

  if (!summary?.approval || summary.jobVersion !== job.version) return null;
  const { approval } = summary;
  return (
    <section className="card" aria-label="Yönetici tarafından kaydedilen müşteri teyidi" data-field-verification-audit="true">
      <h3>Yönetici tarafından kaydedilen müşteri teyidi</h3>
      <p className="form-help">Bu kayıt yöneticinin müşteri teyidi beyanıdır. Sistem {summary.lines.length ? 'fiziksel teslimatı' : 'görüşmenin gerçekleştiğini'} bağımsız olarak doğrulamaz.</p>
      <p><strong>Yöntem:</strong> Müşteri geri araması</p>
      {approval.managerName && <p><strong>Onaylayan yönetici:</strong> {approval.managerName}</p>}
      <p><strong>Teyit alınan irtibat:</strong> {approval.contactName}</p>
      <p><strong>Teyit zamanı:</strong> <time>{instant(approval.verifiedAt)}</time></p>
      <p><strong>Kayıt zamanı:</strong> <time>{instant(approval.recordedAt)}</time></p>
      <p><strong>Müşterinin bildirdiği bilgiler:</strong> {approval.findings}</p>
    </section>
  );
}
