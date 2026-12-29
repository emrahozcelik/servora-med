import { items, number, object, request, string, type CurrentUser } from '../services/api';
import { DEFAULT_LIST_PAGE_SIZE } from '../ui/pagination';
import { ACTIVE_JOB_CARD_STATUSES, JOB_CARD_ENGAGEMENT_KINDS, JOB_CARD_STATUSES } from './jobs-api';
import { invalid, sources, time, uuid, version } from './visit-fields';

type Actor = Pick<CurrentUser, 'id' | 'role'>;

function readVisit(value: unknown, actor: Actor) {
  const row = object(value);
  const id = uuid(row.id);
  const assignedTo = uuid(row.assignedTo);
  if (actor.role === 'STAFF' && assignedTo !== actor.id) invalid();
  const status = JOB_CARD_STATUSES.find(s => s === row.status) ?? invalid();
  const source = sources.find(s => s === row.source) ?? invalid();
  const kind = row.engagementKind === null ? null
    : JOB_CARD_ENGAGEMENT_KINDS.find(k => k === row.engagementKind) ?? invalid();
  const active = ACTIVE_JOB_CARD_STATUSES.some(s => s === status);
  const current = source === 'ACTIVE_MEMBER';
  let cycle = null;
  if (current || source === 'HISTORICAL_MEMBER') {
    const ref = object(row.cycle);
    if (ref.current !== current || (ref.state !== 'ACTIVE' && ref.state !== 'ENDED')
      || (current && (ref.state !== 'ACTIVE' || !active || kind !== 'FOLLOW_UP'))) invalid();
    cycle = { id: uuid(ref.id), ended: ref.state === 'ENDED' };
  } else if (row.cycle !== null) invalid();
  if (source === 'ROUTINE_ROOT' && (kind !== 'CUSTOMER_VISIT' && kind !== 'FOLLOW_UP')) invalid();
  version(row.version);
  time(row.scheduledEndsAt);
  return {
    id, status, source, cycle, current, kind, title: string(row.title, 'title'),
    assignee: string(row.assigneeName, 'assigneeName'), scheduledAt: time(row.scheduledAt),
  };
}
export type HistoryVisit = ReturnType<typeof readVisit>;

export async function getVisitHistory(customerId: string, actor: Actor, offset: number, signal: AbortSignal) {
  const limit = DEFAULT_LIST_PAGE_SIZE;
  const path = '/api/job-cards/customers/' + encodeURIComponent(customerId) + '/visit-history';
  const page = object(await request(path + '?limit=' + limit + '&offset=' + offset, { signal, cache: 'no-store' }));
  const total = number(page.total, 'total');
  const rows = items(page);
  if (!Number.isSafeInteger(total) || total < 0 || page.limit !== limit || page.offset !== offset
    || rows.length !== Math.max(0, Math.min(total - offset, limit))) invalid();

  // A page may omit the current card. Never infer one from order or fetch a hidden member.
  const groups = new Map<string, HistoryVisit[]>();
  const seen = new Set<string>();
  for (const row of rows) {
    const visit = readVisit(row, actor);
    if (seen.has(visit.id)) invalid();
    seen.add(visit.id);
    const key = visit.cycle ? 'cycle:' + visit.cycle.id : visit.id;
    const group = groups.get(key) ?? [];
    if (group.some(v => v.cycle?.ended !== visit.cycle?.ended || (v.current && visit.current))) invalid();
    if (visit.current) group.unshift(visit);
    else group.push(visit);
    groups.set(key, group);
  }
  return { total, groups: Array.from(groups.values()) };
}
