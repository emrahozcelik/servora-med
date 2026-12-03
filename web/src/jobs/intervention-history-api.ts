import { ApiError, boolean, number, object, request, string } from '../services/api';
import type { JobCardType } from './jobs-api';

import { setInterventionDataScope, type InterventionDataScope } from './intervention-filters';

export const HISTORY_FILTERS = ['ALL', 'ASSIGNMENT_OFFER', 'CHANGE_REQUEST'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];
export type HistorySelection = { filter: HistoryFilter; fromDate?: string; toDate?: string; dataScope?: InterventionDataScope };

export const HISTORY_OUTCOMES = [
  'OFFER_DECLINED', 'OFFER_RELEASED', 'OFFER_EXPIRED', 'OFFER_PLANNED_WINDOW_PASSED',
  'OFFER_WITHDRAWN_AFTER_DEADLINE', 'OFFER_URGENT_WITHDRAWN',
  'REQUEST_CLOSED_BY_CANCELLATION', 'REQUEST_CORRECTION_RECORDED', 'REQUEST_RESCHEDULE_RECORDED',
  'REQUEST_LINK_RECORDED', 'REQUEST_REJECTED', 'REQUEST_SUPERSEDED', 'REQUEST_ACKNOWLEDGED',
] as const;
export type HistoryOutcome = (typeof HISTORY_OUTCOMES)[number];

export type HistoryPerson = { id: string; name: string; active: boolean };
type CurrentContext = {
  jobTitle: string | null;
  customer: { name: string; status: string } | null;
  offerAssignee: HistoryPerson | null;
  closedBy: HistoryPerson | null;
  resolutionActor: HistoryPerson | null;
  linkedJobAvailable: boolean;
};
export type HistoryItem = {
  sourceKind: 'ASSIGNMENT_OFFER' | 'CHANGE_REQUEST';
  sourceId: string;
  jobCardId: string;
  jobType: JobCardType;
  eventAt: string;
  sourceCaseAt: string;
  physicalClosedAt: string | null;
  hasClosedBy: boolean;
  outcomeCode: HistoryOutcome;
  proposalApprovedAt: string | null;
  offer: { openedAt: string; closeReason: string | null } | null;
  request: { reasonCode: string; linkedJobCardId: string | null } | null;
  currentContext: CurrentContext | null;
};
export type HistoryPage = {
  evaluatedAt: string;
  range: { fromDate: string; toDate: string; timeZone: string };
  totalEpisodes: number;
  items: HistoryItem[];
  nextCursor: string | null;
};

export function historyKey(item: HistoryItem) {
  return `${item.sourceKind}:${item.sourceId}`;
}

function invalid(field: string): never {
  throw new ApiError(0, 'INVALID_RESPONSE', `Yanıtta ${field} alanı geçersiz.`);
}

function instant(value: unknown, field: string) {
  const result = string(value, field);
  return Number.isFinite(Date.parse(result)) ? result : invalid(field);
}

function optionalString(value: unknown, field: string) {
  return value == null ? null : string(value, field);
}

function person(value: unknown): HistoryPerson | null {
  if (value == null) return null;
  const row = object(value);
  return { id: string(row.id, 'id'), name: string(row.name, 'name'), active: boolean(row.active, 'active') };
}

function currentContext(value: unknown): CurrentContext | null {
  if (value == null) return null;
  const row = object(value);
  const customer = row.customer == null ? null : object(row.customer);
  return {
    jobTitle: optionalString(row.jobTitle, 'jobTitle'),
    customer: customer && { name: string(customer.name, 'customer.name'), status: string(customer.status, 'customer.status') },
    offerAssignee: person(row.offerAssignee),
    closedBy: person(row.closedBy),
    resolutionActor: person(row.resolutionActor),
    linkedJobAvailable: boolean(row.linkedJobAvailable, 'linkedJobAvailable'),
  };
}

function parseItem(value: unknown): HistoryItem {
  const row = object(value);
  const sourceKind = row.sourceKind;
  if (sourceKind !== 'ASSIGNMENT_OFFER' && sourceKind !== 'CHANGE_REQUEST') invalid('sourceKind');
  const outcomeCode = HISTORY_OUTCOMES.find((code) => code === row.outcomeCode) ?? invalid('outcomeCode');
  const offer = sourceKind === 'ASSIGNMENT_OFFER' ? object(row.offer) : null;
  const change = sourceKind === 'CHANGE_REQUEST' ? object(row.request) : null;
  const resolution = row.managerResolution == null ? null : object(row.managerResolution);
  return {
    sourceKind,
    sourceId: string(row.sourceId, 'sourceId'),
    jobCardId: string(row.jobCardId, 'jobCardId'),
    jobType: string(row.jobType, 'jobType') as JobCardType,
    eventAt: instant(row.eventAt, 'eventAt'),
    sourceCaseAt: instant(row.sourceCaseAt, 'sourceCaseAt'),
    physicalClosedAt: row.physicalClosedAt === null ? null : instant(row.physicalClosedAt, 'physicalClosedAt'),
    hasClosedBy: typeof row.closedByUserId === 'string',
    outcomeCode,
    proposalApprovedAt: resolution?.kind === 'PROPOSAL_ACCEPTED' ? instant(resolution.at, 'resolution.at') : null,
    offer: offer && { openedAt: instant(offer.openedAt, 'offer.openedAt'), closeReason: optionalString(offer.closeReason, 'offer.closeReason') },
    request: change && { reasonCode: string(change.reasonCode, 'request.reasonCode'), linkedJobCardId: optionalString(change.linkedJobCardId, 'request.linkedJobCardId') },
    currentContext: currentContext(row.currentContext),
  };
}

export async function getInterventionHistory(selection: HistorySelection, cursor: string | null, signal: AbortSignal): Promise<HistoryPage> {
  const params = new URLSearchParams({ limit: '25' });
  setInterventionDataScope(params, selection.dataScope ?? 'ALL');
  if (cursor) {
    params.set('cursor', cursor);
  } else {
    params.set('filter', selection.filter);
    if (selection.fromDate && selection.toDate) {
      params.set('fromDate', selection.fromDate);
      params.set('toDate', selection.toDate);
    }
  }
  const row = object(await request(`/api/job-cards/interventions/history?${params}`, { signal }));
  const range = object(row.range);
  if (!Array.isArray(row.items)) invalid('items');
  const timeZone = string(range.timeZone, 'timeZone');
  try {
    new Intl.DateTimeFormat('tr-TR', { timeZone });
  } catch {
    invalid('timeZone');
  }
  return {
    evaluatedAt: instant(row.evaluatedAt, 'evaluatedAt'),
    range: { fromDate: string(range.fromDate, 'fromDate'), toDate: string(range.toDate, 'toDate'), timeZone },
    totalEpisodes: number(row.totalEpisodes, 'totalEpisodes'),
    items: row.items.map(parseItem),
    nextCursor: optionalString(row.nextCursor, 'nextCursor'),
  };
}
