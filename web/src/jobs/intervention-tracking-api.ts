import { setInterventionDataScope, type InterventionDataScope } from './intervention-filters';
import { ApiError, boolean, number, object, request, string } from '../services/api';
import { JOB_CARD_PRIORITIES, type JobCardPriority } from './jobs-api';

const JOB_TYPES = ['PRODUCT_DELIVERY', 'SALES_MEETING'] as const;
const OPENED_REASONS = ['REASSIGN', 'RESCHEDULE', 'REOFFER'] as const;
const OFFER_STATES = [
  'DECLINED', 'RELEASED', 'EXPIRED', 'WITHDRAWN_PLANNED_WINDOW_PASSED', 'OPEN_URGENT',
] as const;
const REQUEST_RESOLUTIONS = ['RESCHEDULED', 'CORRECTED'] as const;

type TrackingSource =
  | { kind: 'OFFER'; role: 'INTERVENED'; id: string; state: typeof OFFER_STATES[number] }
  | { kind: 'CHANGE_REQUEST'; role: 'RESOLVED'; id: string; resolution: typeof REQUEST_RESOLUTIONS[number] }
  | { kind: 'CHANGE_REQUEST'; role: 'CONTEXT'; id: string; resolution: null }
  | { kind: 'UNACCEPTED_PAST_START'; role: 'INTERVENED'; jobVersion: number; previousScheduledAt: string };

export type TrackingItem = {
  jobCardId: string;
  jobType: typeof JOB_TYPES[number];
  title: string;
  priority: JobCardPriority;
  customer: { id: string; name: string } | null;
  assignee: { id: string; name: string; active: boolean };
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  offer: {
    id: string; openedAt: string; openedReason: typeof OPENED_REASONS[number];
    openedByUserId: string; acceptanceDueAt: string;
  };
  recovery: { sources: TrackingSource[]; continuesOfferId: string | null };
};

export type TrackingPage = {
  evaluatedAt: string;
  totalJobs: number;
  items: TrackingItem[];
  nextCursor: string | null;
  nextRefreshAt: string | null;
};

function invalid(field: string): never {
  throw new ApiError(0, 'INVALID_RESPONSE', `Yanıtta ${field} alanı geçersiz.`);
}

function enumValue<T extends string>(choices: readonly T[], value: unknown, field: string): T {
  return choices.find(choice => choice === value) ?? invalid(field);
}

function instant(value: unknown, field: string): string {
  const text = string(value, field);
  return Number.isFinite(Date.parse(text)) ? text : invalid(field);
}

function nullableInstant(value: unknown, field: string) {
  return value === null ? null : instant(value, field);
}

function parseSource(raw: unknown): TrackingSource {
  const source = object(raw);
  const { kind, role } = source;
  if (kind === 'OFFER' && role === 'INTERVENED') {
    return { kind, role, id: string(source.id, 'source.id'), state: enumValue(OFFER_STATES, source.state, 'source.state') };
  }
  if (kind === 'CHANGE_REQUEST' && role === 'RESOLVED') {
    return { kind, role, id: string(source.id, 'source.id'),
      resolution: enumValue(REQUEST_RESOLUTIONS, source.resolution, 'source.resolution') };
  }
  if (kind === 'CHANGE_REQUEST' && role === 'CONTEXT' && source.resolution === null) {
    return { kind, role, id: string(source.id, 'source.id'), resolution: null };
  }
  if (kind === 'UNACCEPTED_PAST_START' && role === 'INTERVENED') {
    return { kind, role, jobVersion: number(source.jobVersion, 'source.jobVersion'),
      previousScheduledAt: instant(source.previousScheduledAt, 'source.previousScheduledAt') };
  }
  return invalid('recovery.sources');
}

function parseItem(raw: unknown): TrackingItem {
  const row = object(raw);
  const customer = row.customer === null ? null : object(row.customer);
  const assignee = object(row.assignee);
  const offer = object(row.offer);
  const recovery = object(row.recovery);
  if (!Array.isArray(recovery.sources)) return invalid('recovery.sources');
  const sources = recovery.sources.map(parseSource);
  if (!sources.some(source => source.role !== 'CONTEXT')) return invalid('recovery.sources');
  return {
    jobCardId: string(row.jobCardId, 'jobCardId'), title: string(row.title, 'title'),
    jobType: enumValue(JOB_TYPES, row.jobType, 'jobType'), priority: enumValue(JOB_CARD_PRIORITIES, row.priority, 'priority'),
    customer: customer && { id: string(customer.id, 'customer.id'), name: string(customer.name, 'customer.name') },
    assignee: { id: string(assignee.id, 'assignee.id'), name: string(assignee.name, 'assignee.name'),
      active: boolean(assignee.active, 'assignee.active') },
    scheduledAt: nullableInstant(row.scheduledAt, 'scheduledAt'),
    scheduledEndsAt: nullableInstant(row.scheduledEndsAt, 'scheduledEndsAt'),
    offer: {
      id: string(offer.id, 'offer.id'), openedAt: instant(offer.openedAt, 'offer.openedAt'),
      openedReason: enumValue(OPENED_REASONS, offer.openedReason, 'offer.openedReason'),
      openedByUserId: string(offer.openedByUserId, 'offer.openedByUserId'),
      acceptanceDueAt: instant(offer.acceptanceDueAt, 'offer.acceptanceDueAt'),
    },
    recovery: { sources, continuesOfferId: recovery.continuesOfferId === null
      ? null : string(recovery.continuesOfferId, 'recovery.continuesOfferId') },
  };
}

export async function getInterventionTrackingPage(cursor: string | undefined, signal: AbortSignal, scope: InterventionDataScope = 'ALL'): Promise<TrackingPage> {
  const query = new URLSearchParams({ limit: '25' });
  setInterventionDataScope(query, scope);
  if (cursor) query.set('cursor', cursor);
  const page = object(await request(`/api/job-cards/interventions/tracking?${query}`, { signal }));
  if (!Array.isArray(page.items)) return invalid('items');
  return {
    evaluatedAt: instant(page.evaluatedAt, 'evaluatedAt'), totalJobs: number(page.totalJobs, 'totalJobs'),
    items: page.items.map(parseItem), nextRefreshAt: nullableInstant(page.nextRefreshAt, 'nextRefreshAt'),
    nextCursor: page.nextCursor === null ? null : string(page.nextCursor, 'nextCursor'),
  };
}
