import { ApiError } from '../services/api';
import { useState } from 'react';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { jobEngagementLabel } from './job-labels';
import type { JobCard, ManagerReview, MeetingDecisionInput, MeetingDetails } from './jobs-api';
import { intents, observations, preferenceReasons, reasonLabels } from './meeting-labels';
import { localDateTimeToIso } from './scheduling';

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

export function meetingCancelTarget(job: JobCard, details?: MeetingDetails | null) {
  if (job.status !== 'WAITING_APPROVAL' || !details?.draft) {
    return job.oneOffFollowUp ? { meetingContractVersion: 2 as const } : {};
  }
  const review = details.managerReview;
  const target = review ? { meetingSubmissionId: review.id,
    ...(review.cycle && { expectedVisitCycle: review.cycle }) } : details.openTarget;
  if (!target || details.jobCardId !== job.id || details.jobCardVersion !== job.version
    || (review && !matches(job, review))) {
    throw new ApiError(409, 'VERSION_CONFLICT', 'Görüşme değişti. Güncel kaydı inceleyin.');
  }
  return { meetingContractVersion: 2 as const, ...target };
}

function options(review: ManagerReview): [Choice, string][] {
  const intent = review.draft.followUpIntent;
  if (review.source === 'NON_ROUTINE') {
    if (review.current && !review.cycle && intent === 'REQUEST_FOLLOW_UP'
      && review.draft.requestedChannel === 'ON_SITE'
      && (review.engagementKind === 'PRODUCT_DEMO' || review.engagementKind === 'TRAINING')) {
      return [['continue', 'Tek seferlik ziyareti onayla'], ['manual', 'Farklı tarihle onayla']];
    }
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
  const unchanged = original && current && !review.changes && original.at === current.scheduledAt
    && original.assignedTo === current.assignedTo && original.instructions === current.followUpInstructions;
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
    {draft.preferredAt && !review.preference && draft.preferredAt !== draft.customerConfirmedAt
      && draft.preferredAt !== original?.at && <p>Tercih edilen saat · {when(draft.preferredAt)}</p>}
    {draft.customerConfirmedAt && draft.customerConfirmedAt !== original?.at &&
      <p>Müşteriyle kesinleşen saat · {when(draft.customerConfirmedAt)}</p>}
    {review.preference && <>
      {review.preference.shown !== review.preference.selected && <p>Önerilen saat · {when(review.preference.shown)}</p>}
      {review.preference.selected !== original?.at && <p>Seçilen saat · {when(review.preference.selected)}</p>}
      {review.preference.reason && <p>Tercih nedeni · {preferenceReasons[review.preference.reason] ?? 'Belirtilmedi'}</p>}
      {review.preference.explanation && <p>{review.preference.explanation}</p>}
    </>}
    {original && <>
      <h3>{unchanged ? 'Takip planı' : 'Gönderilen öneri'}</h3>
      <p>{person(original.assignedTo)} · {when(original.at)}</p>
      {draft.customerConfirmedAt === original.at && <p>Bu saat müşteriyle kesinleşti.</p>}
      <p>{original.instructions}</p>
    </>}
    {current && !unchanged && <>
      <h3>Güncel plan</h3>
      {review.changes > 0 && <p>Gönderimden sonra sorumlu değişti.</p>}
      <p>{person(current.assignedTo)} · {when(current.scheduledAt)}</p>
      {current.followUpInstructions !== original?.instructions && <p>{current.followUpInstructions}</p>}
    </>}
    {review.source !== 'NON_ROUTINE' && <>
      {!current && <h3>Takip planı</h3>}
      <p>{review.cycle ? 'Aktif ziyaret döngüsü' : 'İlk rutin ziyaret'}</p>
      {!current && <p>Devam edilirse rutin hedef {review.targetDays} gün.
        Kesin saat onay sırasında uygunluğa göre belirlenir.</p>}
    </>}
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
  const single = choices.length === 1 && choices[0][0] === 'finish';
  const { choice: explicit, local } = selection.key === key ? selection : { local: '', choice: undefined };
  const choice = single ? 'finish' : explicit;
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
    : review.source === 'NON_ROUTINE' ? 'NON_ROUTINE_FOLLOW_UP'
    : choice === 'end' ? 'ROUTINE_END_ACCEPTED' : endRequest ? 'ROUTINE_END_REJECTED'
    : choice === 'manual' ? 'ROUTINE_CONTINUE_RESCHEDULED' : 'ROUTINE_CONTINUE';
  if (at && (choice === 'manual' || choice === 'continue')) {
    input.followUp = { type: 'SALES_MEETING', assignedTo: b?.assignedTo ?? job.assignedTo, scheduledAt: at,
      followUpInstructions: b?.followUpInstructions ?? 'Rutin müşteri ziyareti' };
  }
  const name = b && b.assignedTo !== job.assignedTo ? 'Önerideki personel' : job.assignee.name;
  const effect = choice === 'finish' ? (job.engagementKind === 'TRAINING' ? 'Eğitim' : 'Görüşme') + ' tamamlanacak. Takip işi açılmayacak.'
    : choice === 'end' ? 'Bu müşterinin yalnızca bu ziyaret döngüsü kapanacak. Takip işi açılmayacak.'
    : review.source === 'NON_ROUTINE' && at ? 'Tek seferlik takip ziyareti açılacak · ' + name + ' · ' + when(at)
    : choice === 'continue' && b ? 'Bu planla bir takip ziyareti açılacak.'
    : (endRequest ? 'Sonlandırma talebi reddedilecek. ' : '') + 'Bir takip ziyareti açılacak · ' + name
      + (at ? ' · ' + when(at) : ' · İlk uygun saat');
  const reject = (message: string) => setSelection({ key, choice, local, rejection: message });
  return { reject, error, input: error ? undefined : input, label: selected?.[1] ?? 'Kararı onayla',
    content: <div className="meeting-decision">
      {summary}
      {!single && <fieldset disabled={disabled}>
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
      </fieldset>}
      {selection.rejection && <p role="alert">{selection.rejection} Farklı bir saat seçin veya görüşmeyi düzeltme için geri gönderin.</p>}
      <div role="status">{error ?? <><strong>Onaylarsanız</strong><p>{effect}</p>
        {review.draft.customerConfirmedAt && at !== review.draft.customerConfirmedAt && input.followUp &&
          <p>Saat değişti. Yeni saat müşteriyle teyit edilmedi.</p>}</>}</div>
    </div> };
}
