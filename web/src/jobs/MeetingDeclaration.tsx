import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../services/api';
import { getRevisionMeeting, type SubmittedMeeting } from './jobs-api';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { JobCard, MeetingDetails, MeetingDraft, PatchMeetingDetailsInput } from './jobs-api';
import { isoInstantToLocalDateTime } from './scheduling';

import { reasonLabels, observations, intents } from './meeting-labels';
export { reasonLabels } from './meeting-labels';

const intentOptions: Record<keyof typeof intents, string> = {
  CONFIRM_ROUTINE_PLAN: 'Rutini sürdür', REQUEST_FOLLOW_UP: 'Takip iste',
  NO_ADDITIONAL_FOLLOW_UP: 'Ek takip önerme', REQUEST_ROUTINE_END: 'Rutini bitirmeyi iste',
};
const channels = { ON_SITE: 'Yerinde ziyaret', PHONE: 'Telefon' };

export function initialDeclaration(details: MeetingDetails): MeetingDraft {
  return details.draft ?? {
    occurrence: null, typedOutcome: null, notHeldReason: details.unsuccessfulReason ?? null,
    otherExplanation: null, followUpIntent: null, requestedChannel: null,
    preferredAt: null, customerConfirmedAt: null, endRequestReason: null,
  };
}

// Keep inactive answers locally until save, so changing the selection back restores them.
export function declarationForSave(draft: MeetingDraft): MeetingDraft {
  const typedOutcome = draft.occurrence === 'HELD' ? draft.typedOutcome : null;
  const notHeldReason = draft.occurrence === 'HELD' ? null : draft.notHeldReason;
  const follow = draft.followUpIntent === 'CONFIRM_ROUTINE_PLAN' || draft.followUpIntent === 'REQUEST_FOLLOW_UP';
  return {
    occurrence: draft.occurrence, typedOutcome, notHeldReason, followUpIntent: draft.followUpIntent,
    otherExplanation: typedOutcome === 'OTHER' || notHeldReason === 'OTHER' ? draft.otherExplanation?.trim() || null : null,
    endRequestReason: draft.followUpIntent === 'REQUEST_ROUTINE_END' ? draft.endRequestReason?.trim() || null : null,
    requestedChannel: follow ? draft.requestedChannel : null,
    preferredAt: follow ? draft.preferredAt : null, customerConfirmedAt: follow ? draft.customerConfirmedAt : null,
  };
}

type FieldsProps = { job: JobCard; draft: MeetingDraft; change: (changes: Partial<MeetingDraft>) => void };

export function ObservationFields({ job, draft, change }: FieldsProps) {
  const held = draft.occurrence === 'HELD';
  const commercial = job.engagementKind !== 'TRAINING' && job.engagementKind !== 'PRODUCT_DEMO';
  if (!draft.occurrence) return null;
  return <>
    {held ? <div className="field-group">
      <label htmlFor="meeting-observation">Görüşmede ne oldu?</label>
      <select id="meeting-observation" value={draft.typedOutcome ?? ''}
        onChange={e => change({ typedOutcome: (e.target.value || null) as MeetingDraft['typedOutcome'] })}>
        <option value="">Gözlem seçin</option>
        {Object.entries(observations).filter(([key]) => !commercial || key !== 'NONCOMMERCIAL_COMPLETED')
          .map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
    </div> : <div className="field-group">
      <label htmlFor="meeting-not-held">Neden gerçekleşmedi?</label>
      <select id="meeting-not-held" value={draft.notHeldReason ?? ''}
        onChange={e => change({ notHeldReason: (e.target.value || null) as MeetingDraft['notHeldReason'] })}>
        <option value="">Neden seçin</option>
        {Object.entries(reasonLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
    </div>}
    {(held ? draft.typedOutcome : draft.notHeldReason) === 'OTHER' && <div className="field-group">
      <label htmlFor="meeting-other">Diğer seçimini açıklayın</label>
      <textarea id="meeting-other" rows={3} maxLength={4000} value={draft.otherExplanation ?? ''}
        onChange={e => change({ otherExplanation: e.target.value || null })} />
    </div>}
  </>;
}

export function IntentFields({ job, draft, change }: FieldsProps) {
  const routine = job.engagementKind === 'CUSTOMER_VISIT' || (job.engagementKind === 'FOLLOW_UP' && !job.oneOffFollowUp);
  const requested = draft.followUpIntent === 'REQUEST_FOLLOW_UP';
  return <>
    <div className="field-group">
      <label htmlFor="meeting-intent">Takip için ne öneriyorsunuz?</label>
      <select id="meeting-intent" value={draft.followUpIntent ?? ''}
        aria-describedby={draft.followUpIntent ? 'meeting-intent-help' : undefined}
        onChange={e => change({ followUpIntent: (e.target.value || null) as MeetingDraft['followUpIntent'] })}>
        <option value="">Henüz karar vermedim</option>
        {Object.entries(intentOptions).filter(([key]) => job.oneOffFollowUp
          ? key === 'NO_ADDITIONAL_FOLLOW_UP' : routine || !key.includes('ROUTINE'))
          .map(([key, label]) => <option value={key} key={key}>{label}</option>)}
      </select>
      {draft.followUpIntent && <p id="meeting-intent-help" className="field-status">{intents[draft.followUpIntent]}</p>}
    </div>
    {draft.followUpIntent === 'REQUEST_ROUTINE_END' && <div className="field-group">
      <label htmlFor="meeting-end">Bu rutini neden sonlandırmak istiyorsunuz?</label>
      <textarea id="meeting-end" aria-describedby="meeting-end-help" rows={3} maxLength={4000} value={draft.endRequestReason ?? ''}
        onChange={e => change({ endRequestReason: e.target.value || null })} />
      <p id="meeting-end-help" className="field-status">Yönetici karar verene kadar rutin devam eder.</p>
    </div>}
    {(requested || draft.followUpIntent === 'CONFIRM_ROUTINE_PLAN') && <>
      <div className="field-group">
        <label htmlFor="meeting-channel">Takip yöntemi</label>
        <select id="meeting-channel" value={draft.requestedChannel ?? ''}
          aria-describedby={draft.requestedChannel === 'PHONE' ? 'meeting-channel-help' : undefined}
          onChange={e => change({ requestedChannel: (e.target.value || null) as MeetingDraft['requestedChannel'] })}>
          <option value="">Belirtilmedi</option>
          {Object.entries(channels).map(([key, label]) => <option value={key} key={key}>
            {key === 'PHONE' ? 'Telefon · Yalnızca taslak' : label}
          </option>)}
        </select>
        {draft.requestedChannel === 'PHONE' && <p id="meeting-channel-help" className="field-status">
          Telefon talebi taslakta kalır. Yerinde ziyaret planlanmaz.
        </p>}
      </div>
      <div className="field-group">
        <label htmlFor="meeting-fixed">Müşteriyle kesinleşen zaman (varsa)</label>
        <WheelDateTimeField id="meeting-fixed" mode="datetime" aria-describedby="meeting-fixed-help" ariaLabel="Müşteriyle kesinleşen zaman"
          value={draft.customerConfirmedAt ? isoInstantToLocalDateTime(draft.customerConfirmedAt) : ''}
          onChange={value => change({ customerConfirmedAt: value ? new Date(value).toISOString() : null })} />
        <span id="meeting-fixed-help" className="field-status">Yerel saat ({Intl.DateTimeFormat().resolvedOptions().timeZone}). Kesin söz yoksa boş bırakın.</span>
        {draft.preferredAt && <button type="button" className="secondary-button"
          onClick={() => change({ preferredAt: null })}>
          Zaman tercihini kaldır ({new Date(draft.preferredAt).toLocaleString('tr-TR')})
        </button>}
        {draft.customerConfirmedAt && <button type="button" className="secondary-button compact-button"
          onClick={() => change({ customerConfirmedAt: null })}>Kesin zamanı kaldır</button>}
      </div>
    </>}
  </>;
}

const blockers: Record<string, string> = {
  occurrence: 'Görüşmenin gerçekleşip gerçekleşmediğini belirtin.',
  typedOutcome: 'Görüşmedeki gözleminizi seçin.', notHeldReason: 'Görüşmenin neden gerçekleşmediğini belirtin.',
  meetingAt: 'Gerçekleşme zamanını kontrol edin.', meetingSummary: 'Görüşme özetini girin.',
  otherExplanation: 'Diğer seçimini açıklayın.', endRequestReason: 'Sonlandırma gerekçesini girin.',
  followUpIntent: 'Bu görüşme için uygun bir takip kararı seçin.',
  requestedChannel: 'Telefon talebi taslakta kalır. Takip yöntemini yöneticinizle değerlendirin.',
  customerConfirmedAt: 'Müşteriyle kesinleşen zamanı kontrol edin.',
  nextFollowUpAt: 'Önceki takip zamanını kaldırın veya müşteriyle kesinleşen zamanı kontrol edin.',
};

export function SavedDeclaration({ job, details, onConfirm, locked, dirty, timePreference }: {
  timePreference?: ReactNode;
  job: JobCard; details: MeetingDetails; onConfirm?: (draft: NonNullable<PatchMeetingDetailsInput['draft']>) => void;
  locked: boolean; dirty: boolean;
}) {
  const draft = details.draft!;
  const approved = job.status === 'COMPLETED' ? details.approvedPlan : undefined;
  const readiness = job.status === 'COMPLETED' ? undefined : job.workflowContext.submissionReadiness?.draftReadiness;
  const preview = readiness?.preview;
  const format = (instant: string, timeZone?: string) => new Intl.DateTimeFormat('tr-TR',
    { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(instant));
  const plan = preview?.plan;
  const once = job.engagementKind === 'TRAINING' || job.engagementKind === 'PRODUCT_DEMO';
  const chooseRoutine = readiness?.cell === 'T' && !!preview && draft.followUpIntent === null
    && readiness.fields.length === 1 && readiness.fields[0] === 'followUpIntent';
  const needsConfirmation = readiness?.blocker === 'CONFIRMATION_REQUIRED' && !readiness.confirmed
    && readiness.fields.length === 1 && readiness.fields[0] === 'confirmEffect';
  return <div className="meeting-result-facts">
    <dl className="detail-summary">
      <div><dt>Gerçekleşme</dt><dd>{draft.occurrence === 'HELD' ? 'Görüşme gerçekleşti.'
        : draft.occurrence === 'NOT_HELD' ? 'Görüşme gerçekleşmedi.' : 'Belirtilmedi'}</dd></div>
      {details.meetingAt && <div><dt>Gerçekleşme zamanı</dt><dd>{format(details.meetingAt)}</dd></div>}
      {details.metContact && <div><dt>Görüşülen kişi</dt><dd>{details.metContact.name}</dd></div>}
      {draft.typedOutcome && <div><dt>Gözlem</dt><dd>{observations[draft.typedOutcome]}</dd></div>}
      {draft.notHeldReason && <div><dt>Görüşme nedeni</dt><dd>{reasonLabels[draft.notHeldReason]}</dd></div>}
      {draft.otherExplanation && <div><dt>Açıklama</dt><dd>{draft.otherExplanation}</dd></div>}
      <div className="detail-summary-wide"><dt>Görüşme özeti</dt><dd>{details.meetingSummary || 'Belirtilmedi'}</dd></div>
      <div className="detail-summary-wide"><dt>Takip kararı</dt><dd>{draft.followUpIntent ? intents[draft.followUpIntent] : 'Belirtilmedi'}</dd></div>
      {draft.endRequestReason && <div><dt>Gerekçe</dt><dd>{draft.endRequestReason}</dd></div>}
      {draft.preferredAt && <div><dt>Tercih edilen zaman</dt><dd>{format(draft.preferredAt)}</dd></div>}
      {draft.customerConfirmedAt && !plan && <div><dt>Kesinleşen zaman</dt><dd>{format(draft.customerConfirmedAt)}</dd></div>}
      {draft.requestedChannel && <div><dt>Takip yöntemi</dt><dd>{channels[draft.requestedChannel]}</dd></div>}
    </dl>
    {approved && <div className="meeting-result-preview">
      <h3>Yönetici kararı</h3>
      {approved.proposedAt && (approved.proposedAt !== approved.scheduledAt
        || approved.preapprovalOperationalChange) && <p>Gönderilen öneri · {format(approved.proposedAt)}</p>}
      {approved.preapprovalOperationalChange && <p>Onay öncesinde personel değişti.</p>}
      {approved.reviewedAt && approved.reviewedAt !== approved.proposedAt
        && approved.reviewedAt !== approved.scheduledAt && <p>İncelenen öneri · {format(approved.reviewedAt)}</p>}
      {approved.decision === 'ROUTINE_END_ACCEPTED' && <p>Rutin ziyaret döngüsü sonlandırıldı.</p>}
      {approved.decision === 'ROUTINE_END_REJECTED' && <p>Sonlandırma talebi reddedildi. Rutin ziyaretler sürecek.</p>}
      {approved.decision === 'NON_ROUTINE_FOLLOW_UP' && <p>Tek seferlik takip ziyareti açıldı.</p>}
      {approved.decision === 'NON_ROUTINE_NO_FOLLOW_UP' && <p>Görüşme takipsiz tamamlandı.</p>}
      {approved.managerAdjusted && <p>Yönetici planı değiştirdi.</p>}
      {approved.systemRescheduled && <p>Sistem uygun bir saate taşıdı.</p>}
      {approved.scheduledAt && <p>Planlanan ziyaret · {approved.assignedTo === job.assignedTo && job.assignee.name + ' · '}
        {format(approved.scheduledAt)}</p>}
      {draft.customerConfirmedAt && approved.scheduledAt && draft.customerConfirmedAt !== approved.scheduledAt &&
        <p>Planlanan saat müşteriyle teyit edilmedi.</p>}
    </div>}
    {dirty ? <p role="status">Değişiklikler kaydedilince plan yeniden değerlendirilecek.</p> : <>
      {plan && preview && <div className="meeting-result-preview">
        <h3>{once ? 'Tek seferlik takip' : 'Önerilen takip'}</h3>
        <p>{plan.fixedAt ? `Müşteriyle kesinleşen zaman: ${format(plan.fixedAt, plan.timezone)} (${plan.timezone}).`
          : `Yaklaşık ${plan.flexibleDays} gün sonra.`} Ziyaret yönetici onayında planlanacak.</p>
        <p>{job.assignee.name} · {plan.durationMinutes} dakika</p>
        {timePreference}
        {readiness?.confirmed && <p>{once ? 'Tek seferlik takip teyit edildi.' : 'Rutin plan teyit edildi.'}</p>}
        {chooseRoutine && <p>Bu seçim rutin ziyaretleri sürdürür.</p>}
        {(needsConfirmation || chooseRoutine) && onConfirm && <button type="button" className="primary-button"
          disabled={locked} onClick={() => onConfirm({
            ...(chooseRoutine ? { followUpIntent: 'CONFIRM_ROUTINE_PLAN' } : {}),
            confirmEffect: preview.confirmation,
          })}>{chooseRoutine ? 'Önerilen takiple devam et' : once ? 'Tek seferlik takibi teyit et' : 'Rutin planı teyit et'}</button>}
      </div>}
      {readiness?.cell === 'GY' && <p>Rutin takibi yönetici değerlendirecek.</p>}
      {readiness?.cell === 'G0' && <p>Ek takip planlanmayacak.</p>}
      {readiness?.cell === 'T' && !chooseRoutine && <p role="status">Taslak kaydedildi. {blockers[readiness.fields[0]]
        ?? 'Bu seçimle gönderim yapılamıyor. Takip kararını yöneticinizle değerlendirin.'}</p>}
    </>}
  </div>;
}

function revisionChanges(previous: SubmittedMeeting, current: MeetingDetails) {
  const before = previous.draft;
  const after = current.draft!;
  const occurrence = { HELD: 'Gerçekleşti', NOT_HELD: 'Gerçekleşmedi' };
  const format = (value: string) => new Date(value).toLocaleString('tr-TR');
  const rows: { label: string; from: string; to: string }[] = [];
  function compare<T extends string>(label: string, from: T | null, to: T | null,
    display: (value: T) => string = value => value) {
    if (from !== to) rows.push({ label, from: from ? display(from) : 'Belirtilmedi', to: to ? display(to) : 'Belirtilmedi' });
  }
  compare('Gerçekleşme', before.occurrence, after.occurrence, value => occurrence[value]);
  compare('Görüşme zamanı', previous.meetingAt, current.meetingAt, format);
  if (previous.metContactId !== current.metContactId) {
    rows.push({ label: 'Görüşülen kişi', from: previous.metContactName ?? 'Belirtilmedi',
      to: current.metContact?.name ?? 'Belirtilmedi' });
  }
  compare('Gözlem', before.typedOutcome, after.typedOutcome, value => observations[value]);
  compare('Görüşmeme nedeni', before.notHeldReason, after.notHeldReason, value => reasonLabels[value]);
  compare('Açıklama', before.otherExplanation, after.otherExplanation);
  compare('Görüşme özeti', previous.meetingSummary, current.meetingSummary);
  compare('Takip kararı', before.followUpIntent, after.followUpIntent, value => intents[value]);
  compare('Gerekçe', before.endRequestReason, after.endRequestReason);
  compare('Takip yöntemi', before.requestedChannel, after.requestedChannel, value => channels[value]);
  compare('Önceki takip zamanı', previous.nextFollowUpAt, current.nextFollowUpAt, format);
  compare('Tercih edilen zaman', before.preferredAt, after.preferredAt, format);
  compare('Kesinleşen zaman', before.customerConfirmedAt, after.customerConfirmedAt, format);
  return rows;
}

export function MeetingRevision({ job, details, pending, onAccessDenied, retryRequired }: {
  job: JobCard; details: MeetingDetails; pending: boolean;
  onAccessDenied?: (error: ApiError) => void; retryRequired?: boolean;
}) {
  const [previous, setPrevious] = useState<SubmittedMeeting | 'loading' | 'failed' | null>(
    retryRequired ? 'failed' : 'loading',
  );
  useEffect(() => {
    // Keyed by card scope and version. An authorized recheck of this
    // version must not start another failed history read in a loop.
    if (previous !== 'loading') return;
    const controller = new AbortController();
    getRevisionMeeting(job, controller.signal).then(
      value => { if (!controller.signal.aborted) setPrevious(value); },
      error => {
        if (controller.signal.aborted) return;
        setPrevious('failed');
        if (error instanceof ApiError && (error.status === 401 || error.status === 403
          || (error.status === 404 && error.code === 'JOB_CARD_NOT_FOUND'))) onAccessDenied?.(error);
      },
    );
    return () => controller.abort();
  }, [job, previous, onAccessDenied]);
  const rows = previous && typeof previous === 'object' ? revisionChanges(previous, details) : [];
  const reason = job.workflowContext.lifecycle.revisionReason;
  return <section className="meeting-revision" aria-label="Düzeltme isteği">
    <h3>Düzeltme isteği</h3>
    {reason && <p>{reason}</p>}
    {pending ? <p>Karşılaştırma kayıt doğrulandıktan sonra güncellenir.</p>
      : previous === 'loading' ? <p role="status">Son gönderim yükleniyor…</p>
      : previous === 'failed' ? <>
        <p role="status">Son gönderim karşılaştırılamadı.</p>
        <button type="button" className="secondary-button" onClick={() => setPrevious('loading')}>Karşılaştırmayı tekrar dene</button>
      </> : !previous ? <p>Karşılaştırılabilecek bir gönderim bulunamadı.</p>
      : rows.length === 0 ? <p>Görüşme bilgileri son gönderimle aynı.</p>
      : <details>
        <summary>Son gönderimden sonra değişenler · {rows.length === 1 ? rows[0].label : rows.length + ' alan'}</summary>
        {rows.map(row => <div className="meeting-revision-field" key={row.label}>
          {rows.length > 1 && <h4>{row.label}</h4>}
          <dl>
            <div><dt>Gönderilen</dt><dd>{row.from}</dd></div>
            <div><dt>Kayıtlı</dt><dd>{row.to}</dd></div>
          </dl>
        </div>)}
      </details>}
  </section>;
}
