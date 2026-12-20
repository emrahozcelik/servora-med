import { AppError } from '../../errors/index.js';
import {
  MEETING_OUTCOMES,
  UNSUCCESSFUL_VISIT_REASON_CODES,
  type MeetingDetailsCandidate,
  type MeetingOutcome,
  type PatchMeetingDetailsInput,
  type UnsuccessfulVisitReasonCode,
} from './types.js';
import {
  codePointLength,
  requireActionId,
  uuidString,
  validation,
} from './validation.js';

const PATCH_FIELDS = [
  'draft',
  'clientActionId', 'expectedVersion', 'meetingAt', 'outcome',
  'unsuccessfulReason', 'meetingSummary', 'nextFollowUpAt', 'metContactId',
] as const;
const MUTATION_FIELDS = [
  'meetingAt', 'outcome', 'unsuccessfulReason', 'meetingSummary', 'nextFollowUpAt', 'metContactId',
] as const;
const INSTANT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

function exactRecord(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !PATCH_FIELDS.includes(key as never))) {
    throw validation('body');
  }
  return record;
}

function expectedVersion(value: unknown) {
  if (!Number.isInteger(value) || (value as number) < 1) throw validation('expectedVersion');
  return value as number;
}

function instant(value: unknown, field: string) {
  if (value === null) return null;
  if (typeof value !== 'string') throw validation(field);
  const match = INSTANT_PATTERN.exec(value);
  if (!match) throw validation(field);
  const [, year, month, day, hour, minute, second, zone] = match;
  const yearNumber = Number(year);
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  const daysInMonth = new Date(Date.UTC(yearNumber, monthNumber, 0)).getUTCDate();
  const zoneHour = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
  const zoneMinute = zone === 'Z' ? 0 : Number(zone.slice(4, 6));
  if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > daysInMonth
    || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59
    || zoneHour > 23 || zoneMinute > 59) {
    throw validation(field);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) throw validation(field);
  return parsed.toISOString();
}

function outcome(value: unknown) {
  if (value === null) return null;
  if (!MEETING_OUTCOMES.includes(value as MeetingOutcome)) throw validation('outcome');
  return value as MeetingOutcome;
}

function unsuccessfulReason(value: unknown) {
  if (value === null) return null;
  if (!UNSUCCESSFUL_VISIT_REASON_CODES.includes(value as UnsuccessfulVisitReasonCode)) {
    throw validation('unsuccessfulReason');
  }
  return value as UnsuccessfulVisitReasonCode;
}

function summary(value: unknown, field = 'meetingSummary') {
  if (value === null) return null;
  if (typeof value !== 'string') throw validation(field);
  const normalized = value.trim();
  if (!normalized) return null;
  if (codePointLength(normalized) > 4_000) throw validation(field);
  return normalized;
}

/**
 * Görüşülen kişi reference. null clears the association; omitted leaves it
 * untouched. Existence, customer ownership and active state are validated
 * inside the patch transaction, not here.
 */
function metContact(value: unknown) {
  if (value === null) return null;
  return uuidString(value, 'metContactId');
}

const choices = {
  occurrence: ['HELD', 'NOT_HELD'],
  typedOutcome: ['INTERESTED', 'DECISION_PENDING', 'NOT_INTERESTED', 'NONCOMMERCIAL_COMPLETED', 'OTHER'],
  notHeldReason: UNSUCCESSFUL_VISIT_REASON_CODES,
  followUpIntent: ['NO_ADDITIONAL_FOLLOW_UP', 'REQUEST_FOLLOW_UP', 'CONFIRM_ROUTINE_PLAN', 'REQUEST_ROUTINE_END'],
  requestedChannel: ['ON_SITE', 'PHONE'],
};
function parseDraft(value: unknown): import('./meeting-draft.js').DraftPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('draft');
  const draft: import('./meeting-draft.js').DraftPatch = {};
  for (const [field, raw] of Object.entries(value)) {
    if (field === 'confirmEffect') {
      if (!raw || typeof raw !== 'object' || Object.keys(raw).length !== 3
        || raw.policyVersion !== 1 || typeof raw.signature !== 'string'
        || !/^[a-f0-9]{64}$/.test(raw.signature)) throw validation(field);
      draft.confirmEffect = { version: expectedVersion(raw.version), policyVersion: 1, signature: raw.signature };
    } else if (field === 'preferredAt' || field === 'customerConfirmedAt') {
      draft[field] = instant(raw, field);
    } else if (field === 'otherExplanation' || field === 'endRequestReason') {
      draft[field] = summary(raw, field);
    } else if (Object.hasOwn(choices, field)) {
      const key = field as keyof typeof choices;
      if (raw !== null && !choices[key].includes(raw as never)) throw validation(field);
      draft[key] = raw;
    } else throw validation('draft');
  }
  return draft;
}

export function parseMeetingDetailsPatch(value: unknown, allowDraft = false): PatchMeetingDetailsInput {
  const record = exactRecord(value);
  const typed = Object.hasOwn(record, 'draft');
  if (typed && !allowDraft) throw validation('draft');
  if (!typed && !MUTATION_FIELDS.some((field) => Object.hasOwn(record, field))) {
    throw validation('body');
  }
  const parsed: PatchMeetingDetailsInput = {
    clientActionId: requireActionId(record.clientActionId),
    expectedVersion: expectedVersion(record.expectedVersion),
  };
  if (typed) parsed.draft = parseDraft(record.draft);
  if (Object.hasOwn(record, 'meetingAt')) parsed.meetingAt = instant(record.meetingAt, 'meetingAt');
  if (Object.hasOwn(record, 'outcome')) parsed.outcome = outcome(record.outcome);
  if (Object.hasOwn(record, 'unsuccessfulReason')) {
    parsed.unsuccessfulReason = unsuccessfulReason(record.unsuccessfulReason);
  }
  if (Object.hasOwn(record, 'meetingSummary')) parsed.meetingSummary = summary(record.meetingSummary);
  if (Object.hasOwn(record, 'nextFollowUpAt')) {
    parsed.nextFollowUpAt = instant(record.nextFollowUpAt, 'nextFollowUpAt');
  }
  if (Object.hasOwn(record, 'metContactId')) {
    parsed.metContactId = metContact(record.metContactId);
  }
  return parsed;
}

export function parseMeetingJobCardId(value: unknown) {
  try {
    return uuidString(value, 'jobCardId');
  } catch {
    throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
  }
}

export function validateMeetingDetailsCandidate(
  candidate: MeetingDetailsCandidate,
  options: { requireUnsuccessfulReason?: boolean } = {},
) {
  const reason = candidate.unsuccessfulReason ?? null;
  if (options.requireUnsuccessfulReason && candidate.outcome === 'FOLLOW_UP_REQUIRED' && reason === null) {
    throw validation('unsuccessfulReason');
  }
  if (reason !== null && candidate.outcome !== 'FOLLOW_UP_REQUIRED') {
    throw validation('unsuccessfulReason');
  }
  if (candidate.nextFollowUpAt !== null && (candidate.meetingAt === null
    || new Date(candidate.nextFollowUpAt) <= new Date(candidate.meetingAt))) {
    throw validation('nextFollowUpAt');
  }
}
