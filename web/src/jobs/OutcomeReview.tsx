import { useEffect, useId, useRef, useState } from 'react';
import { ApiError, items, json, nullableString, number, object, request, string } from '../services/api';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { JobCard } from './jobs-api';
import { localDateTimeToIso } from './scheduling';

const labels = {
  EXPIRE_HOLD: 'Süresi dolan rezervasyonu kaydet',
  REQUEST: 'Sonuç kaydını personelden iste',
  APPLY: 'Sonucu kaydet',
  DECLARE: 'Görüşmeyi yöneticiye bildir',
  CONFIRM: 'Beyanı doğrula ve personele gönder',
  DIRECT_REPORT: 'Görüşme gerçekleşti, sonucunu gir',
  RESULT_REPORTED: 'Daha önce yaptım',
  REPORT_ELSEWHERE: 'Amaç başka şekilde karşılandı',
  RETURN: 'İncelemeyi sonlandır',
  WITHDRAW: 'Sonuç talebini geri çevir',
};
type Action = keyof typeof labels;
export function parseReview(value: unknown) {
  const v = object(value);
  if (!Array.isArray(v.actions) || v.actions.some(a => a==='REPORT_ELSEWHERE' || typeof a !== 'string' || !Object.hasOwn(labels, a))) {
    throw new Error('Geçersiz karar.');
  }
  return {
    slotState:nullableString(v.slotState ?? null,'slotState'), resetCheck:v.resetCheck===true, elsewhere:v.elsewhere===true,
    actions: (v.actions as Action[]).flatMap((a):Action[]=>a==='RESULT_REPORTED'?[a,'REPORT_ELSEWHERE']:[a]), jobVersion: number(v.jobVersion, 'jobVersion'),
    reviewId: nullableString(v.reviewId, 'reviewId'), reviewVersion: number(v.reviewVersion, 'reviewVersion'),
    proof: string(v.proof, 'proof'), reason: nullableString(v.reason,'reason'),
    actual: nullableString(v.actual ?? null, 'actual'), kind: nullableString(v.kind ?? null, 'kind'),
    purpose: nullableString(v.purpose ?? null, 'purpose'),
    independentTitle: nullableString(v.independentTitle ?? null, 'independentTitle'),
    plan: nullableString(v.plan ?? null, 'plan'), evidence: nullableString(v.evidence ?? null, 'evidence'),
    items: items(v).map(item => {
      const line = object(item);
      return { id: string(line.id,'id'), name: string(line.name,'name'),
        unit: string(line.unit,'unit'), quantity: string(line.quantity,'quantity') };
    }),
  };
}
type View = ReturnType<typeof parseReview>;
type Props = {
  onResetCheck?:(needed:boolean)=>void;
  onHold?:(version:number|null)=>void;
  job: JobCard; disabled: boolean; setBusy: (pending: boolean) => void;
  onCommitted: (message: string) => Promise<void>; onUnknown: (message: string) => void;
};
export function OutcomeReview(props: Props) {
  const {job,onResetCheck,onHold} = props;
  const [view,setView] = useState<View>();
  const [failed,setFailed] = useState(false);
  const [revision,reload] = useState(0);
  const path = `/api/job-cards/${job.id}/outcome-review?includeSaleCapability=true`;
  const relevant = job.outcomeReader === true && (job.type === 'PRODUCT_DELIVERY' || job.type === 'SALES_MEETING')
    && (job.status === 'NEW' || job.status === 'ACCEPTED' || job.status === 'IN_PROGRESS' || job.status === 'REVISION_REQUESTED' || job.status === 'WAITING_APPROVAL');
  useEffect(() => {
    if (!relevant) return;
    let current = true;
    setView(undefined);
    setFailed(false);
    void request(path).then(parseReview).then(v => {
      if (current && v.jobVersion === job.version) { setView(v); onResetCheck?.(v.resetCheck);
        onHold?.(v.plan==='FOLLOW_UP_HOLD' ? v.jobVersion : null); }
    }).catch(error => {
      if (current && (!(error instanceof ApiError) || error.status !== 404)) setFailed(true);
    });
    return () => { current = false; };
  },[path,job.version,relevant,revision,onResetCheck,onHold]);
  if (!relevant) return null;
  if (failed) return <button type="button" className="secondary-button" disabled={props.disabled}
    onClick={() => reload(i => i+1)}>Sonuç seçeneklerini yeniden yükle</button>;
  if (!view || view.jobVersion !== job.version || (!view.actions.length && !view.actual && !view.reviewId)) return null;
  return <ReviewFields key={path+view.proof+view.reviewVersion} {...props} path={path} view={view}
    refresh={() => reload(i => i+1)} />;
}

function ReviewFields({job,disabled,setBusy,onCommitted,onUnknown,path,view,refresh}:
    Props & {path:string;view:View;refresh:()=>void}) {
  const [action,choose] = useState<Action>();
  const [reason,setReason] = useState('');
  const [times,setTimes] = useState<Record<string,string>>({});
  const [physical,setPhysical] = useState(false);
  const [contact,setContact] = useState('');
  const [channel,setChannel] = useState('');
  const [plan,setPlan] = useState('');
  const [purpose,setPurpose] = useState(view.independentTitle ?? '');
  const [error,setError] = useState('');
  const lock = useRef(false);
  const prefix = useId();
  const delivery = job.type === 'PRODUCT_DELIVERY';
  const lines = action === 'APPLY' && delivery;
  const meeting = action === 'DECLARE' || action === 'DIRECT_REPORT';
  const prior = action === 'CONFIRM' && view.kind === 'PRIOR_CYCLE';
  const evidence = view.evidence?.replace(/^IN_PERSON · /, 'Yüz yüze · ')
    .replace(/^ONLINE · /, 'Çevrim içi · ').replace(/^PHONE · /, 'Telefon · ');
  const label = (a:Action) => delivery && a==='WITHDRAW' ? 'Teslimatı doğrulayamıyorum'
    : a === 'APPLY'
    ? delivery ? 'Teslimi onaya gönder' : 'Görüşme sonucuna geç'
    : a === 'REQUEST' && delivery ? 'Teslim sonucunu personelden iste' : labels[a];
  function time(id:string, title:string) {
    return <div className="field-group" key={id}>
      <span>{title}</span>
      <WheelDateTimeField mode="datetime" id={prefix+id} value={times[id] ?? ''} required
        disabled={disabled} ariaLabel={title} onChange={t => setTimes(old => ({...old,[id]:t}))}/>
    </div>;
  }
  async function submit() {
    if (disabled || lock.current || !action) return;
    if (!reason.trim()) return setError('Dayanağınızı veya gerekçenizi yazın.');
    if (lines && (!physical || !view.items.length)) return setError('Yalnız eksiksiz fiziksel teslimi onaya gönderebilirsiniz.');
    if (meeting && (!channel || !contact.trim())) return setError('Görüşme biçimini ve görüştüğünüz kişiyi belirtin.');
    if (prior && plan==='INDEPENDENT' && purpose.trim().length<3) return setError('Ziyaretin ayrı amacını belirtin.');
    if (prior && !plan) return setError('Gelecek randevunun amacını doğrulamadan ilerleyemezsiniz.');
    const {jobVersion,reviewId,reviewVersion,proof} = view;
    let body;
    try {
      body = {jobVersion,reviewId,reviewVersion,proof,
        ...(action==='REPORT_ELSEWHERE' ? {action:'RESULT_REPORTED',elsewhere:true} : {action}),
        reason:reason.trim(),clientActionId:crypto.randomUUID(),
        ...(lines ? {physicalDelivery:true, lines:view.items.map(({id,quantity}) =>
          ({id,quantity,deliveredAt:localDateTimeToIso(times[id])}))} : {}),
        ...(meeting ? {meetingAt:localDateTimeToIso(times.meeting),channel,contact:contact.trim()} : {}),
        ...(prior ? {plan,...(plan==='INDEPENDENT'?{purpose:purpose.trim()}:{})} : {})};
    } catch { return setError('Gerçekleşme zamanını eksiksiz girin.'); }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const receipt = object(await request(path,json('POST',body)));
      const phase = string(receipt.phase,'phase');
      refresh();
      await onCommitted(phase === 'EXPIRED' ? 'Rezervasyonun süresi doldu. Onay için yeni randevu kararı gerekli.'
        : phase === 'APPLIED' ? delivery ? 'Teslim yönetici onayına gönderildi.' : 'Görüşme kaydedildi. Sonucu aynı kartta tamamlayın.'
        : phase === 'AWAITING_STAFF' ? 'Personelin sonuç kaydı bekleniyor.'
        : phase === 'AWAITING_MANAGER' ? 'Yönetici kararı bekleniyor.' : 'İnceleme kapatıldı. İşin durumu korundu.');
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) setError(e.message);
      else onUnknown('Sonuç doğrulanamadı. Tekrar işlem yapmadan önce kartı yenileyin.');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return <fieldset className="manager-recovery-fieldset" disabled={disabled} data-outcome-review="">
    <legend>Sonuçlandırma incelemesi</legend>
    {view.elsewhere && <p>Amaç başka şekilde karşılanmış olabilir. İlgili kaydı kontrol edin. Bu beyanla iş tamamlanamaz.</p>}
    {view.reason && !view.evidence?.endsWith(' · '+view.reason) && <p>{view.reason}</p>}
    {view.slotState==='EXPIRED' && <p>Takip süresi doldu. Onay için yeni planı seçin ve eski saati bırakma nedenini yazın.</p>}
    {view.actions.includes('EXPIRE_HOLD') && <p>Takibe hazırlık süresi yetersiz. Önce süre dolumunu kaydedin. Randevu kararı ayrıca alınacak.</p>}
    {view.plan==='FOLLOW_UP_HOLD' && view.slotState!=='EXPIRED' && !view.actions.includes('EXPIRE_HOLD') && <p>Gelecek saat takip için ayrıldı. Takip kartı yalnız yönetici onayıyla açılır.</p>}
    {view.plan==='INDEPENDENT' && <p>Ayrı müşteri ziyareti korunur. Ziyaretin amacı · {view.purpose}</p>}
    {view.plan==='RELEASE' && <p>Gelecek randevu gerekmiyor. Sonuç kaydıyla birlikte bu saat serbest kalır.</p>}
    {evidence && <p>{evidence}</p>}
    {view.actual && <p>Fiilî zaman · {new Date(view.actual).toLocaleString('tr-TR')}</p>}
    {delivery && view.actions.includes('APPLY') && <strong>Ürünlerin tamamını fiziksel olarak teslim ettiniz mi?</strong>}
    {delivery && <p className="form-help">Satış ve ödeme fiziksel teslimi kanıtlamaz. Tüm ürünlerin müşteriye ulaştığını görevli doğrulamalı.</p>}
    {view.actions.map(a => <button key={a} type="button" className="secondary-button"
      aria-pressed={action===a} onClick={() => { choose(a===action ? undefined : a); setReason(''); setError(''); setPlan(''); setPhysical(false); }}>{label(a)}</button>)}
    {action && <>
      {action==='WITHDRAW' && delivery && <p>Teslim yapılmadıysa veya emin değilseniz nedeni yazın. Teslim kaydı oluşmaz ve iş açık kalır.</p>}
      {action==='REQUEST' && <p>{job.assignee.name} gerçek sonucu bildirecek. Bu adım işi tamamlamaz.</p>}
      {action==='REPORT_ELSEWHERE' && <p>İlgili kaydı ve bağlantısını açıklayın. Teklif geri çekilir. Yönetici ilişkiyi inceler. Bu kartta sonuç veya teslim kaydı oluşmaz.</p>}
      {action==='RESULT_REPORTED' && <p>Teklif geri çekilir. Yönetici beyanı incelemeden sonuç kaydına geçemezsiniz.</p>}
      {lines && <>
        {view.items.map(l => time(l.id,`${l.name} · ${l.quantity} ${l.unit} · Teslim zamanı`))}
        <label><input type="checkbox" checked={physical} onChange={e=>setPhysical(e.target.checked)}/> Tüm kalemleri belirtilen miktarlarda teslim ettim.</label>
      </>}
      {meeting && <>
        {time('meeting','Gerçek görüşme zamanı')}
        <label className="field-group">Görüşme biçimi<select value={channel} onChange={e=>setChannel(e.target.value)}>
          <option value="">Seçin</option><option value="IN_PERSON">Yüz yüze</option>
          <option value="PHONE">Telefon</option><option value="ONLINE">Çevrim içi</option>
        </select></label>
        <label className="field-group">Görüşülen kişi veya açıklama<input value={contact} maxLength={255} onChange={e=>setContact(e.target.value)}/></label>
      </>}
      {(lines || meeting) && <p className="form-help">Saat dilimi · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>}
      {prior && <fieldset className="manager-recovery-fieldset">
        <legend>Gelecek randevu ne için?</legend>
        {job.scheduledAt && <p>{new Date(job.scheduledAt).toLocaleString('tr-TR',{timeZone:job.organizationTimezone})} · {job.organizationTimezone}</p>}
        <label><input type="radio" name={prefix} disabled={!!view.independentTitle} checked={plan==='RELEASE'} onChange={()=>setPlan('RELEASE')}/>
          Gerekmediğini doğruladım. Personel kaydı tamamladığında bu saati serbest bırak.</label>
        <label><input type="radio" name={prefix} disabled={!!view.independentTitle} checked={plan==='FOLLOW_UP_HOLD'} onChange={()=>setPlan('FOLLOW_UP_HOLD')}/>
          Bu görüşmenin takibi için ayır. Takip kartını yönetici onayıyla oluştur.</label>
        <label><input type="radio" name={prefix} checked={plan==='INDEPENDENT'} onChange={()=>setPlan('INDEPENDENT')}/>
          {view.independentTitle ? `Ayrı ziyaretin amacını doğruladım. “${view.independentTitle}” kaydını bağla.`
            : 'Aynı saatte ayrı bir müşteri ziyareti oluştur ve aynı personele yeni teklif gönder.'}</label>
        {plan==='INDEPENDENT' && !view.independentTitle && <label className="field-group">Ayrı ziyaretin amacı
          <input maxLength={120} value={purpose} onChange={e=>setPurpose(e.target.value)}/></label>}
        <p className="form-help">Amaç belirsizse bu adımı onaylamayın. Mevcut plan korunur.</p>
      </fieldset>}
      <label className="field-group">{meeting ? 'Görüşmenin özeti' : 'Dayanak ve gerekçe'}
        <textarea maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      {error && <p role="alert" className="field-error">{error}</p>}
      <button className="primary-button" type="button" onClick={()=>void submit()}>Onayla ve gönder</button>
    </>}
  </fieldset>;
}
