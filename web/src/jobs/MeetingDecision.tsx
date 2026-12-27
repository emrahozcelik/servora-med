import { useState } from 'react';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { jobEngagementLabel } from './job-labels';
import type { JobCard, ManagerReview, MeetingDecisionInput, MeetingDetails } from './jobs-api';
import { intents, observations, reasonLabels } from './meeting-labels';
import { localDateTimeToIso } from './scheduling';

const preferenceReasons: Record<string, string> = {
  CUSTOMER_REQUEST: 'Müşteri talebi', CUSTOMER_UNAVAILABLE: 'Müşteri uygun değil',
  AWAITING_EVALUATION: 'Değerlendirme bekleniyor', STAFF_AVAILABILITY: 'Personelin uygunluğu',
  ROUTE_PLAN: 'Rota planı', EARLIER_ATTENTION: 'Erken görüşme ihtiyacı', OTHER: 'Diğer',
};

type Choice = 'continue' | 'manual' | 'end' | 'finish';
type Selection = { choice?: Choice; local: string; rejection?: string };
const when = (at: string) => new Date(at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

function matches(job: JobCard, review: ManagerReview) {
  const lifecycle = job.workflowContext.lifecycle;
  const b = review.current;
  const plan = job.followUpProposal;
  return job.status === 'WAITING_APPROVAL' && job.customerId === review.customerId
    && job.engagementKind === review.engagementKind && lifecycle.submittedBy?.id === review.submittedBy
    && lifecycle.submittedAt === review.submittedAt
    && (b ? plan && b.scheduledAt === plan.scheduledAt && b.assignedTo === plan.assignedTo
      && b.type === plan.type && b.followUpInstructions === plan.followUpInstructions
      && b.origin === plan.origin && b.proposedBy === plan.proposedBy.id : !plan);
}

function options(review: ManagerReview): [Choice, string][] {
  const intent = review.draft.followUpIntent;
  if (review.source === 'NON_ROUTINE') {
    return !review.current && intent === 'NO_ADDITIONAL_FOLLOW_UP' ? [['finish', 'Takipsiz tamamla']] : [];
  }
  if (intent === 'REQUEST_ROUTINE_END' && review.draft.endRequestReason?.trim() && !review.current) {
    return [['end', 'Sonlandırmayı onayla'], ['continue', 'Talebi reddet ve rutin planı sürdür'],
      ['manual', 'Talebi reddet ve farklı tarih seç']];
  }
  const wantsPlan = intent === 'REQUEST_FOLLOW_UP' || intent === 'CONFIRM_ROUTINE_PLAN';
  if (intent === 'REQUEST_ROUTINE_END' || !!review.current !== wantsPlan) return [];
  return [['continue', review.current ? 'İncelenen öneriyle onayla' : 'Rutin planla onayla'],
    ['manual', 'Farklı tarihle onayla']];
}

function ReviewSummary({ job, review }: { job: JobCard; review: ManagerReview }) {
  const { draft, original, current } = review;
  const sender = job.workflowContext.lifecycle.submittedBy!;
  const person = (id: string) => id === job.assignedTo ? job.assignee.name : id === sender.id ? sender.name : 'Önceki personel';
  return <>
    <strong>{job.customer?.name} · {jobEngagementLabel(job.engagementKind)}</strong>
    <p>Gönderen · {sender.name} · {when(review.submittedAt)}</p>
    {job.workflowContext.lifecycle.submissionNote && <p>Gönderim notu · {job.workflowContext.lifecycle.submissionNote}</p>}
    {job.assignedTo !== sender.id && <p>Şimdi atanan · {job.assignee.name}</p>}
    {review.metContactName && <p>Görüşülen kişi · {review.metContactName}</p>}
    <h3>Personelin beyanı</h3>
    <p>{draft.occurrence === 'HELD' ? 'Görüşme yapıldı' : 'Görüşme yapılamadı'}
      {review.meetingAt && ' · ' + when(review.meetingAt)}</p>
    {draft.typedOutcome && <p>{observations[draft.typedOutcome]}</p>}
    {draft.notHeldReason && <p>{reasonLabels[draft.notHeldReason]}</p>}
    {draft.otherExplanation && <p>{draft.otherExplanation}</p>}
    {review.meetingSummary && <p>{review.meetingSummary}</p>}
    <p>{draft.followUpIntent && intents[draft.followUpIntent]}</p>
    {draft.requestedChannel && <p>Takip yöntemi · {draft.requestedChannel === 'PHONE' ? 'Telefon' : 'Yerinde ziyaret'}</p>}
    {draft.endRequestReason && <p>Sonlandırma gerekçesi · {draft.endRequestReason}</p>}
    {draft.preferredAt && !review.preference && <p>Tercih edilen saat · {when(draft.preferredAt)}</p>}
    {draft.customerConfirmedAt && <p>Müşteriyle kesinleşen saat · {when(draft.customerConfirmedAt)}</p>}
    {review.preference && <>
      <p>Personele gösterilen saat · {when(review.preference.shown)}</p>
      <p>Seçilen saat · {when(review.preference.selected)}</p>
      {review.preference.reason && <p>Tercih nedeni · {preferenceReasons[review.preference.reason] ?? 'Belirtilmedi'}</p>}
      {review.preference.explanation && <p>{review.preference.explanation}</p>}
    </>}
    <h3>Gönderilen öneri</h3>
    {original ? <><p>{person(original.assignedTo)} · {when(original.at)}</p><p>{original.instructions}</p></>
      : <p>Personel bir takip zamanı önermedi.</p>}
    <h3>İncelenen plan</h3>
    <p>{review.cycle ? 'Aktif ziyaret döngüsü · sürüm ' + review.cycle.version
      : review.source === 'ROUTINE_ROOT' ? 'İlk rutin ziyaret' : 'Rutin dışı görüşme'}</p>
    {current ? <>
      {review.changes > 0 && <p>Gönderimden sonra personel devri doğrulandı.</p>}
      <p>{person(current.assignedTo)} · {when(current.scheduledAt)}</p>
      {current.followUpInstructions !== original?.instructions && <p>{current.followUpInstructions}</p>}
    </> : review.source !== 'NON_ROUTINE' && <p>Devam edilirse rutin hedef {review.targetDays} gün.
      Kesin saat onay sırasında uygunluğa göre belirlenir.</p>}
  </>;
}

export function useMeetingDecision(job: JobCard | null, details: MeetingDetails | null, kind: string | undefined,
  sale: { id: string; version: number } | null, disabled: boolean) {
  const [selection, setSelection] = useState<Selection & { key: string }>({ key: '', local: '' });
  const review = details?.managerReview;
  const active = job && details?.draft && (kind === 'approve' || kind === 'revision');
  const key = active ? JSON.stringify([kind, job.id, job.version, review?.id, review?.cycle, sale?.id, sale?.version]) : '';
  // Never carry consent to a refreshed card, cycle, submission or coordinated sale.
  if (key !== selection.key) setSelection({ key, local: '' });
  if (!active) return null;
  const invalid = 'Plan değişikliği doğrulanamadı. Güncel kaydı inceleyin.';
  if (!review || details.jobCardVersion !== job.version || !matches(job, review)) {
    return { error: invalid, content: <p role="alert">{invalid}</p> };
  }
  const input: MeetingDecisionInput = { meetingContractVersion: 2, meetingSubmissionId: review.id };
  const summary = <ReviewSummary job={job} review={review} />;
  if (kind === 'revision') return { input, content: <div className="meeting-decision">{summary}
    <p>Görüşme düzeltme için geri gönderilecek. Yeni iş açılmayacak, döngü değişmeyecek.</p></div> };

  const choices = options(review);
  const { choice, local } = selection.key === key ? selection : { local: '', choice: undefined };
  const selected = choices.find(([value]) => value === choice);
  const endRequest = review.draft.followUpIntent === 'REQUEST_ROUTINE_END';
  const b = review.current;
  let at = b?.scheduledAt;
  let error = selected ? undefined : choices.length ? 'Bir karar seçin.' : invalid;
  if (choice === 'manual') {
    try {
      at = localDateTimeToIso(local);
      if (at === b?.scheduledAt || Date.parse(at) <= Date.now()) error = 'Gelecekte farklı bir saat seçin.';
    } catch { error = 'Takip tarihini ve saatini seçin.'; }
  }
  if (review.cycle) input.expectedVisitCycle = review.cycle;
  input.meetingDecision = choice === 'finish' ? 'NON_ROUTINE_NO_FOLLOW_UP'
    : choice === 'end' ? 'ROUTINE_END_ACCEPTED' : endRequest ? 'ROUTINE_END_REJECTED'
    : choice === 'manual' ? 'ROUTINE_CONTINUE_RESCHEDULED' : 'ROUTINE_CONTINUE';
  if (at && (choice === 'manual' || choice === 'continue')) {
    input.followUp = { type: 'SALES_MEETING', assignedTo: b?.assignedTo ?? job.assignedTo, scheduledAt: at,
      followUpInstructions: b?.followUpInstructions ?? 'Rutin müşteri ziyareti' };
  }
  const name = b && b.assignedTo !== job.assignedTo ? 'Önerideki personel' : job.assignee.name;
  const effect = choice === 'finish' ? (job.engagementKind === 'TRAINING' ? 'Eğitim' : 'Görüşme') + ' tamamlanacak. Takip işi açılmayacak.'
    : choice === 'end' ? 'Bu müşterinin yalnızca bu ziyaret döngüsü kapanacak. Takip işi açılmayacak.'
    : (endRequest ? 'Sonlandırma talebi reddedilecek. ' : '') + 'Bir takip ziyareti açılacak · ' + name
      + (at ? ' · ' + when(at) : ' · İlk uygun saat');
  const reject = (message: string) => setSelection({ key, choice, local, rejection: message });
  return { reject, error, input: error ? undefined : input, label: selected?.[1] ?? 'Kararı onayla',
    content: <div className="meeting-decision">
      {summary}
      <fieldset disabled={disabled}>
        <legend>Kararınız</legend>
        {choices.map(([value, label]) => <label key={value}>
          <input type="radio" name="meeting-decision" checked={choice === value}
            onChange={() => setSelection({ key, choice: value, local: '' })} />{label}
        </label>)}
        {choice === 'manual' && <div className="field-group">
          <label htmlFor="manager-visit">Takip tarihi ve saati</label>
          <WheelDateTimeField id="manager-visit" mode="datetime" ariaLabel="Takip tarihi ve saati"
            value={local} onChange={value => setSelection({ key, choice, local: value })} />
          <span className="field-status">Yerel saat ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
            Uygunluk onay sırasında kontrol edilir.</span>
        </div>}
      </fieldset>
      {selection.rejection && <p role="alert">{selection.rejection} Farklı bir saat seçin veya görüşmeyi düzeltme için geri gönderin.</p>}
      <div role="status">{error ?? <><strong>Onaylarsanız</strong><p>{effect}</p>
        {review.draft.customerConfirmedAt && at !== review.draft.customerConfirmedAt && input.followUp &&
          <p>Saat değişti. Yeni saat müşteriyle teyit edilmedi.</p>}</>}</div>
    </div> };
}
