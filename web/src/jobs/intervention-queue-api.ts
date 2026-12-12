import { ApiError, boolean, number, object, request, string } from '../services/api';
import { parseRecoveryRisk, type JobRecoveryRisk, type JobCardPriority, type JobCardStatus, type JobCardType } from './jobs-api';

export const INTERVENTION_FILTERS = ['ALL', 'APPOINTMENT_RISK', 'CHANGE_REQUEST', 'ASSIGNMENT_OFFER', 'UNACCEPTED_PAST_START'] as const;
export type InterventionFilter = (typeof INTERVENTION_FILTERS)[number];

export type InterventionCase =
  | { kind: 'ASSIGNMENT_OFFER'; sourceId: string; decisionSinceAt: string | null; state: string; assigneeId: string; urgency: string | null; acceptanceDueAt: string; closeReason: string | null }
  | { kind: 'CHANGE_REQUEST'; sourceId: string; decisionSinceAt: string; reasonCode: string }
  | { kind: 'UNACCEPTED_PAST_START'; sourceId: string; decisionSinceAt: string | null };
export type InterventionItem = {
  jobCardId: string; jobPath: string; title: string; type: JobCardType; status: JobCardStatus; priority: JobCardPriority;
  customer: { id: string; name: string } | null; assignee: { id: string; name: string; active: boolean };
  scheduledAt: string | null; scheduledEndsAt: string | null;
  proposal: { offerId: string; scheduledAt: string; scheduledEndsAt: string | null } | null;
  recoveryRisk: JobRecoveryRisk; decisionSinceAt: string | null; cases: InterventionCase[];
};
export type InterventionPage = {
  outcomeReader?: true;
  evaluatedAt: string; nextRefreshAt: string | null; policyVersion: 1; items: InterventionItem[]; nextCursor: string | null;
  totals: { jobs: number; cases: number }; filterCounts: Record<InterventionFilter, number>;
};

const instant = (v: unknown, field: string) => {
  const value = string(v, field);
  if (!Number.isFinite(Date.parse(value))) throw new ApiError(0, 'INVALID_RESPONSE', `Yanıtta ${field} alanı geçersiz.`);
  return value;
};
const nullableInstant = (v: unknown, field: string) => v === null ? null : instant(v, field);
function parseCase(value: unknown): InterventionCase {
  const v = object(value); const kind = string(v.kind, 'cases.kind');
  const sourceId = string(v.sourceId, 'cases.sourceId');
  const decisionSinceAt = nullableInstant(v.decisionSinceAt, 'cases.decisionSinceAt');
  if (kind === 'ASSIGNMENT_OFFER') return { kind, sourceId, decisionSinceAt, state: string(v.state, 'cases.state'), assigneeId: string(v.assigneeId, 'cases.assigneeId'), urgency: v.urgency === null ? null : string(v.urgency, 'cases.urgency'), acceptanceDueAt: instant(v.acceptanceDueAt, 'cases.acceptanceDueAt'), closeReason: v.closeReason === null ? null : string(v.closeReason, 'cases.closeReason') };
  if (kind === 'CHANGE_REQUEST') return { kind, sourceId, decisionSinceAt: instant(v.decisionSinceAt, 'cases.decisionSinceAt'), reasonCode: string(v.reasonCode, 'cases.reasonCode') };
  if (kind === 'UNACCEPTED_PAST_START') return { kind, sourceId, decisionSinceAt };
  throw new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz müdahale kaydı alındı.');
}
function parseItem(value: unknown): InterventionItem {
  const v = object(value), customer = v.customer === null ? null : object(v.customer), assignee = object(v.assignee);
  const proposal = v.proposal === null ? null : object(v.proposal);
  const recoveryRisk = parseRecoveryRisk(v.recoveryRisk);
  if (!recoveryRisk) throw new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz risk özeti alındı.');
  if (!Array.isArray(v.cases)) throw new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz müdahale kayıtları alındı.');
  return {
    jobCardId: string(v.jobCardId, 'jobCardId'), jobPath: string(v.jobPath, 'jobPath'), title: string(v.title, 'title'),
    type: string(v.type, 'type') as JobCardType, status: string(v.status, 'status') as JobCardStatus, priority: string(v.priority, 'priority') as JobCardPriority,
    customer: customer ? { id: string(customer.id, 'customer.id'), name: string(customer.name, 'customer.name') } : null,
    assignee: { id: string(assignee.id, 'assignee.id'), name: string(assignee.name, 'assignee.name'), active: boolean(assignee.active, 'assignee.active') },
    scheduledAt: nullableInstant(v.scheduledAt, 'scheduledAt'), scheduledEndsAt: nullableInstant(v.scheduledEndsAt, 'scheduledEndsAt'),
    proposal: proposal ? { offerId: string(proposal.offerId, 'proposal.offerId'), scheduledAt: instant(proposal.scheduledAt, 'proposal.scheduledAt'), scheduledEndsAt: nullableInstant(proposal.scheduledEndsAt, 'proposal.scheduledEndsAt') } : null,
    recoveryRisk, decisionSinceAt: nullableInstant(v.decisionSinceAt, 'decisionSinceAt'), cases: v.cases.map(parseCase),
  };
}
export function parseInterventionPage(value: unknown): InterventionPage {
  const v = object(value), totals = object(v.totals), counts = object(v.filterCounts);
  if (!Array.isArray(v.items) || v.policyVersion !== 1) throw new ApiError(0, 'INVALID_RESPONSE', 'Sunucudan geçersiz müdahale sırası alındı.');
  const filterCounts = {} as Record<InterventionFilter, number>;
  for (const filter of INTERVENTION_FILTERS) filterCounts[filter] = number(counts[filter], `filterCounts.${filter}`);
  return { evaluatedAt: instant(v.evaluatedAt, 'evaluatedAt'), nextRefreshAt: nullableInstant(v.nextRefreshAt, 'nextRefreshAt'), policyVersion: 1,
    items: v.items.map(parseItem), nextCursor: v.nextCursor === null ? null : string(v.nextCursor, 'nextCursor'),
    totals: { jobs: number(totals.jobs, 'totals.jobs'), cases: number(totals.cases, 'totals.cases') }, filterCounts };
}
export async function getInterventionPage(filter: InterventionFilter, cursor?: string, signal?: AbortSignal): Promise<InterventionPage> {
  const query = new URLSearchParams({ filter, limit: '25' });
  if (cursor) query.set('cursor', cursor);
  let available=false;
  const page=parseInterventionPage(await request(`/api/job-cards/interventions?${query}`, { signal },
    headers=>{ available=headers.get('x-job-outcome-review')==='1'; }));
  return available ? {...page,outcomeReader:true as const} : page;
}
