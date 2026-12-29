import { earliestFollowUpAllowedAt } from './follow-up-policy.js';
import { CONFIRMATION_LABEL, confirmationDigest } from './meeting-history-restore.js';
import { canonicalScheduledDurationMs } from './job-card-duration.js';
import type { MeetingSource } from './meeting-submission.js';
import type { MeetingTypedState } from './meeting-history-reader.js';
import type { MeetingDetailsCandidate, PatchMeetingDetailsInput, UnsuccessfulVisitReasonCode } from './types.js';
import { validation } from './validation.js';

export type Confirmation = { version: number; policyVersion: number; signature: string };
export type Draft = Omit<MeetingTypedState, 'detailFormat' | 'declarationEngagementKind'>;
export type DraftPatch = Partial<Draft> & { confirmEffect?: Confirmation };
export type StoredMeeting = MeetingDetailsCandidate & {
  draft?: Draft;
  /** Immutable declaration context, never part of a client draft patch. */
  declarationEngagementKind?: string | null;
  confirmation?: Confirmation | null;
  timezone?: string;
};
export const emptyDraft: Draft = {
  occurrence: null, typedOutcome: null, notHeldReason: null, otherExplanation: null,
  followUpIntent: null, requestedChannel: null, endRequestReason: null,
  preferredAt: null, customerConfirmedAt: null,
};
type Context = {
  routineReview?: boolean;
  oneOff?: boolean;
  meetingSource?: ReturnType<MeetingSource>;
  version: number; customerId: string | null; assignedTo: string | null;
  engagementKind?: string | null; retrospectiveRecordedAt?: string | null;
};
const legacy = {
  INTERESTED: 'POSITIVE', DECISION_PENDING: 'NO_DECISION', NOT_INTERESTED: 'NOT_INTERESTED',
} as const;
const policyVersion = 1;

export function effectPreview(...args: Parameters<typeof routineEffect>) {
  const { plan, confirmation } = routineEffect(...args);
  return { plan, confirmation };
}

export function routineEffect(job: Context, d: Draft, meetingAt: string | null,
  timezone: string, days: 7 | 14, durationMinutes = canonicalScheduledDurationMs('SALES_MEETING')! / 60000) {
  const utc = (value: string | null) => value === null ? null : new Date(value).toISOString();
  const fixedAt = utc(d.customerConfirmedAt);
  const plan = {
    assigneeId: job.assignedTo?.toLowerCase() ?? null, type: 'SALES_MEETING',
    targetForm: fixedAt ? 'FIXED' : 'FLEXIBLE', flexibleDays: fixedAt ? null : days,
    fixedAt, timezone: new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone,
    durationMinutes,
  };
  const canonicalInput = JSON.stringify([
    CONFIRMATION_LABEL, policyVersion, d.occurrence, utc(meetingAt), d.typedOutcome,
    d.notHeldReason, job.engagementKind, job.customerId?.toLowerCase(), d.followUpIntent,
    d.requestedChannel, utc(d.preferredAt), fixedAt, plan.assigneeId, plan.type,
    plan.targetForm, plan.flexibleDays, plan.fixedAt, plan.timezone, plan.durationMinutes,
  ]);
  return { canonicalInput, plan, confirmation: { version: job.version, policyVersion, signature: confirmationDigest(canonicalInput) } };
}

export function evaluateDraft(job: Context, m: MeetingDetailsCandidate, d: Draft,
  timezone: string, now: Date, saved?: Confirmation | null) {
  const kind = job.engagementKind;
  const once = job.oneOff && job.meetingSource === 'NON_ROUTINE';
  const session = once && (kind === 'TRAINING' || kind === 'PRODUCT_DEMO');
  const routine = kind === 'CUSTOMER_VISIT' || (kind === 'FOLLOW_UP' && !once);
  const absent = d.occurrence === 'NOT_HELD';
  const follow = d.followUpIntent === 'REQUEST_FOLLOW_UP' || d.followUpIntent === 'CONFIRM_ROUTINE_PLAN';
  if (absent) {
    if (job.retrospectiveRecordedAt || m.meetingAt) throw validation('meetingAt');
    if (m.metContactId) throw validation('metContactId');
    if (d.typedOutcome) throw validation('typedOutcome');
    if (m.nextFollowUpAt) throw validation('nextFollowUpAt');
  }
  if (d.occurrence === 'HELD' && d.notHeldReason) throw validation('notHeldReason');
  if (d.typedOutcome && d.notHeldReason) throw validation('notHeldReason');
  if (d.typedOutcome === 'NONCOMMERCIAL_COMPLETED' && kind !== 'PRODUCT_DEMO' && kind !== 'TRAINING') {
    throw validation('typedOutcome');
  }
  if (!routine && kind !== 'FOLLOW_UP' && d.followUpIntent === 'CONFIRM_ROUTINE_PLAN') throw validation('followUpIntent');
  if (d.endRequestReason && d.followUpIntent !== 'REQUEST_ROUTINE_END') throw validation('endRequestReason');
  const other = d.typedOutcome === 'OTHER' || d.notHeldReason === 'OTHER';
  if (!other && d.otherExplanation) throw validation('otherExplanation');
  if (d.followUpIntent && !follow) {
    if (d.requestedChannel) throw validation('requestedChannel');
    if (d.preferredAt) throw validation('preferredAt');
    if (d.customerConfirmedAt) throw validation('customerConfirmedAt');
  }

  const fields: string[] = [];
  if (!job.customerId) fields.push('customerId');
  if (!kind) fields.push('engagementKind');
  if (!d.occurrence) fields.push('occurrence');
  if (!m.meetingSummary?.trim()) fields.push('meetingSummary');
  if (absent && !d.notHeldReason) fields.push('notHeldReason');
  if (d.occurrence === 'HELD') {
    if (!m.meetingAt || Date.parse(m.meetingAt) > now.getTime() + 900000) fields.push('meetingAt');
    if (!d.typedOutcome) fields.push('typedOutcome');
  }
  if (other && !d.otherExplanation?.trim()) fields.push('otherExplanation');
  if (!d.followUpIntent) fields.push('followUpIntent');
  if (d.followUpIntent === 'REQUEST_ROUTINE_END' && !d.endRequestReason?.trim()) fields.push('endRequestReason');
  if (d.requestedChannel === 'PHONE') fields.push('requestedChannel');
  if (m.nextFollowUpAt && m.nextFollowUpAt !== d.customerConfirmedAt) fields.push('nextFollowUpAt');
  if (d.preferredAt && d.preferredAt !== d.customerConfirmedAt) fields.push('preferredAt');
  if (d.customerConfirmedAt && Date.parse(d.customerConfirmedAt) < earliestFollowUpAllowedAt({
    requestAt: now, meetingAt: m.meetingAt ? new Date(m.meetingAt) : null,
  }).getTime()) fields.push('customerConfirmedAt');
  if ((routine || (session && follow)) && !job.assignedTo) fields.push('assignedTo');
  const mapped: MeetingDetailsCandidate['outcome'] = absent
    ? 'FOLLOW_UP_REQUIRED' : legacy[d.typedOutcome as keyof typeof legacy] ?? null;
  const verifiedHeld = routine && d.occurrence === 'HELD'
    && (job.meetingSource === 'ROUTINE_ROOT' || job.meetingSource === 'ACTIVE_MEMBER');
  const pending = verifiedHeld && d.typedOutcome === 'DECISION_PENDING';
  const review = job.routineReview && routine
    && (job.meetingSource === 'ROUTINE_ROOT' || job.meetingSource === 'ACTIVE_MEMBER');
  let cell: 'GY' | 'T' | 'G7' | 'G14' | 'G0' = 'T';
  if (!fields.length) {
    if (session && d.occurrence === 'HELD' && d.followUpIntent === 'REQUEST_FOLLOW_UP'
      && d.requestedChannel === 'ON_SITE' && (d.typedOutcome === 'NONCOMMERCIAL_COMPLETED'
        || d.typedOutcome === 'INTERESTED' || d.typedOutcome === 'DECISION_PENDING')) {
      cell = d.typedOutcome === 'INTERESTED' ? 'G14' : 'G7';
    } else if (once && d.followUpIntent === 'NO_ADDITIONAL_FOLLOW_UP'
      && (session || kind === 'FOLLOW_UP')) cell = 'G0';
    else if (review && (d.followUpIntent === 'NO_ADDITIONAL_FOLLOW_UP' || d.followUpIntent === 'REQUEST_ROUTINE_END')) cell = 'GY';
    else if (review && verifiedHeld && (d.typedOutcome === 'OTHER' || d.typedOutcome === 'NOT_INTERESTED')
      && d.followUpIntent === 'CONFIRM_ROUTINE_PLAN') cell = 'G7';
    else if (routine && follow && (absent || pending)) cell = 'G7';
    else if (routine && follow && d.typedOutcome === 'INTERESTED') cell = 'G14';
    else if (!routine && mapped && d.followUpIntent === 'NO_ADDITIONAL_FOLLOW_UP') cell = 'G0';
    else fields.push(mapped ? 'followUpIntent' : 'typedOutcome');
  }
  // D03-1/2: preview only the missing choice. Never project or persist that choice.
  const previewOnly = verifiedHeld && (pending || d.typedOutcome === 'INTERESTED')
    && fields.length === 1 && fields[0] === 'followUpIntent' && !d.followUpIntent;
  const preview = cell === 'G7' || cell === 'G14'
    ? effectPreview(job, d, m.meetingAt, timezone, cell === 'G7' ? 7 : 14)
    : previewOnly
      ? effectPreview(job, { ...d, followUpIntent: 'CONFIRM_ROUTINE_PLAN' }, m.meetingAt, timezone, pending ? 7 : 14)
      : null;
  const confirmed = cell !== 'T' && !!preview && saved?.policyVersion === policyVersion
    && saved.signature === preview.confirmation.signature;
  if (cell !== 'T' && preview && !confirmed) fields.push('confirmEffect');
  // C owns final plan/source verification and the immutable submission snapshot.
  return {
    version: job.version, policyVersion, cell, fields, preview, confirmed, ready: false,
    blocker: (cell === 'T' ? 'DRAFT_INCOMPLETE_OR_UNSUPPORTED'
      : preview && !confirmed ? 'CONFIRMATION_REQUIRED' : 'TYPED_SUBMISSION_DISABLED') as string | null,
    projection: cell === 'T' ? null : {
      outcome: mapped, unsuccessfulReason: d.notHeldReason as UnsuccessfulVisitReasonCode | null,
    },
  };
}

export function prepareDraft(job: Context, current: StoredMeeting, candidate: MeetingDetailsCandidate,
  input: PatchMeetingDetailsInput, timezone: string, now: Date) {
  const { confirmEffect, ...changes } = input.draft!;
  const previous = current.draft ?? emptyDraft;
  // A legacy reason is evidence, not an inferred occurrence. Seed it only on
  // the first declaration, before applying explicit replacements or null.
  const draft = current.draft
    ? { ...previous, ...changes }
    : { ...emptyDraft, notHeldReason: current.unsuccessfulReason ?? null, ...changes };
  // An older one-off draft can be read and corrected, but cannot renew a routine choice.
  if (job.oneOff && job.meetingSource === 'NON_ROUTINE' && draft.followUpIntent === 'CONFIRM_ROUTINE_PLAN') {
    throw validation('followUpIntent');
  }
  const changed = (Object.keys(emptyDraft) as (keyof Draft)[]).filter(k => previous[k] !== draft[k]);
  if (!current.draft && (!changed.length || !job.customerId || !job.engagementKind)) throw validation('draft');
  const state = evaluateDraft(job, candidate, draft, timezone, now, current.confirmation);
  let confirmation = state.confirmed ? current.confirmation! : null;
  if (confirmEffect) {
    const prior = current.draft && evaluateDraft(job, current, current.draft, timezone, now).preview;
    if (state.cell === 'T' || !prior || confirmEffect.version !== job.version || confirmEffect.policyVersion !== policyVersion
      || confirmEffect.signature !== prior.confirmation.signature
      || confirmEffect.signature !== state.preview?.confirmation.signature) throw validation('confirmEffect');
    confirmation ??= state.preview.confirmation;
  }
  // Keep the routine projection provisional until the effect is confirmed.
  const projection = state.preview && !confirmation ? null : state.projection;
  const outcome = projection?.outcome ?? null;
  const reason = projection?.unsuccessfulReason ?? null;
  if (input.outcome !== undefined && input.outcome !== outcome) throw validation('outcome');
  if (input.unsuccessfulReason !== undefined && input.unsuccessfulReason !== reason) throw validation('unsuccessfulReason');
  if (!current.draft && current.outcome && !draft.occurrence) throw validation('occurrence');
  if (!current.draft && current.outcome && draft.occurrence === 'HELD' && !draft.typedOutcome) {
    throw validation('typedOutcome');
  }

  const fields: string[] = [...changed];
  if (confirmation?.signature !== current.confirmation?.signature) fields.push('confirmEffect');
  return { draft, confirmation, fields, outcome, unsuccessfulReason: reason,
    readiness: evaluateDraft({ ...job, version: job.version + 1 }, candidate, draft, timezone, now, confirmation) };
}
