import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  isInterventionDataScope, parseInterventionDataScope, type InterventionDataScope,
} from './intervention-data-scope.js';
import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import { RECOVERY_RISK_POLICY_VERSION, type JobRecoveryRisk } from './recovery-risk-policy.js';
import type {
  JobAssignmentOfferState, JobAssignmentOfferUrgentReason, JobCardActor,
  JobCardPriority, JobCardStatus, JobCardType, JobChangeRequestReasonCode,
} from './types.js';
import { validation } from './validation.js';

export const INTERVENTION_FILTERS = [
  'ALL', 'APPOINTMENT_RISK', 'CHANGE_REQUEST', 'ASSIGNMENT_OFFER', 'UNACCEPTED_PAST_START',
] as const;
export type InterventionFilter = (typeof INTERVENTION_FILTERS)[number];
export const INTERVENTION_CURSOR_AGE_MS = 15 * 60_000;
const CURSOR_VERSION = 1;
const CURSOR_MAX_LENGTH = 2048;

export type InterventionCase =
  | { kind: 'ASSIGNMENT_OFFER'; sourceId: string; decisionSinceAt: string | null;
      state: JobAssignmentOfferState; assigneeId: string; urgency: JobAssignmentOfferUrgentReason | null;
      acceptanceDueAt: string; closeReason: string | null }
  | { kind: 'CHANGE_REQUEST'; sourceId: string; decisionSinceAt: string;
      reasonCode: JobChangeRequestReasonCode }
  | { kind: 'UNACCEPTED_PAST_START'; sourceId: string; decisionSinceAt: string | null };

export type InterventionItem = {
  jobCardId: string; jobPath: string; title: string; type: JobCardType;
  status: JobCardStatus; priority: JobCardPriority;
  customer: { id: string; name: string } | null;
  assignee: { id: string; name: string; active: boolean };
  scheduledAt: string | null; scheduledEndsAt: string | null;
  proposal: { offerId: string; scheduledAt: string; scheduledEndsAt: string | null } | null;
  recoveryRisk: JobRecoveryRisk;
  decisionSinceAt: string | null;
  cases: InterventionCase[];
};

export type InterventionSortKey = readonly [
  riskRank: number, boundary: string | null, priorityRank: number,
  decisionSince: string | null, jobCardId: string,
];

export type InterventionQuery = {
  organizationId: string; dataScope: InterventionDataScope; filter: InterventionFilter; evaluatedAt: Date;
  after: InterventionSortKey | null; limit: number;
};
type QueueSummary = {
  nextRefreshAt: string | null;
  totals: { jobs: number; cases: number };
  filterCounts: Record<InterventionFilter, number>;
};
export type InterventionQueueRead = QueueSummary & {
  rows: Array<{ item: InterventionItem; key: InterventionSortKey }>;
};
export type InterventionPage = QueueSummary & {
  evaluatedAt: string; dataScope: InterventionDataScope; policyVersion: typeof RECOVERY_RISK_POLICY_VERSION;
  items: InterventionItem[]; nextCursor: string | null;
};
export type InterventionQueueReadPort = {
  read(input: InterventionQuery): Promise<InterventionQueueRead>;
};

function parseQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const query = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(query)) {
    if (!['filter', 'limit', 'cursor', 'dataScope'].includes(key) || typeof value !== 'string') throw validation(key);
  }
  const rawFilter = query.filter ?? 'ALL';
  const filter = INTERVENTION_FILTERS.find(value => value === rawFilter);
  if (!filter) throw validation('filter');
  const rawLimit = query.limit ?? '25';
  const limit = Number(rawLimit);
  if (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit) || limit < 1 || limit > 100) {
    throw validation('limit');
  }
  const cursor = query.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > CURSOR_MAX_LENGTH)) {
    throw validation('cursor');
  }
  return { filter, limit, cursor, dataScope: parseInterventionDataScope(query.dataScope) };
}

function validCursorTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function validSortKey(key: unknown): key is InterventionSortKey {
  return Array.isArray(key) && key.length === 5
    && Number.isInteger(key[0]) && key[0] >= 0 && key[0] <= 4
    && (key[1] === null || validCursorTimestamp(key[1]))
    && Number.isInteger(key[2]) && key[2] >= 0 && key[2] <= 3
    && (key[3] === null || validCursorTimestamp(key[3]))
    && typeof key[4] === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key[4]);
}

export class InterventionQueueService {
  constructor(
    private readonly reader: InterventionQueueReadPort,
    private readonly now: () => Date = () => new Date(),
    // A previous-process cursor is invalid after restart; request a new first page.
    private readonly cursorKey: Buffer = randomBytes(32),
  ) {}

  async list(actor: JobCardActor, raw: unknown): Promise<InterventionPage> {
    if (!isManagementRole(actor.role)) throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
    const { filter, limit, cursor, dataScope: requestedScope } = parseQuery(raw);
    const now = this.now();
    const { evaluatedAt, after, dataScope } = cursor === undefined
      ? { evaluatedAt: now, after: null, dataScope: requestedScope ?? 'ALL' }
      : this.decodeCursor(cursor, actor.organizationId, filter, now);
    if (requestedScope !== undefined && requestedScope !== dataScope) throw validation('dataScope');
    const { rows, ...summary } = await this.reader.read({
      organizationId: actor.organizationId, filter, dataScope, evaluatedAt, after, limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      evaluatedAt: evaluatedAt.toISOString(), dataScope, policyVersion: RECOVERY_RISK_POLICY_VERSION,
      ...summary, items: page.map(row => row.item),
      nextCursor: rows.length > limit && last
        ? this.encodeCursor(actor.organizationId, filter, evaluatedAt, last.key, dataScope)
        : null,
    };
  }

  private signature(payload: string) {
    return createHmac('sha256', this.cursorKey).update('job-intervention-queue\0').update(payload).digest();
  }

  private encodeCursor(org: string, filter: InterventionFilter, at: Date, key: InterventionSortKey, dataScope: InterventionDataScope) {
    const value = [CURSOR_VERSION, org, filter, at.toISOString(), key, dataScope];
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${payload}.${this.signature(payload).toString('base64url')}`;
  }

  private decodeCursor(raw: string, org: string, filter: InterventionFilter, now: Date) {
    const match = raw.match(/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/);
    if (!match) throw validation('cursor');
    const [, payload, encodedSignature] = match;
    const signature = Buffer.from(encodedSignature, 'base64url');
    if (signature.length !== 32 || signature.toString('base64url') !== encodedSignature
      || !timingSafeEqual(signature, this.signature(payload))) throw validation('cursor');
    let decoded: unknown;
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
    catch { throw validation('cursor'); }
    if (!Array.isArray(decoded) || decoded.length !== 6 || decoded[1] !== org || decoded[2] !== filter
      || !validCursorTimestamp(decoded[3]) || !validSortKey(decoded[4]) || !isInterventionDataScope(decoded[5])) throw validation('cursor');
    const evaluatedAt = new Date(decoded[3]);
    const age = now.valueOf() - evaluatedAt.valueOf();
    if (decoded[0] !== CURSOR_VERSION || age < 0 || age >= INTERVENTION_CURSOR_AGE_MS) {
      throw new AppError('CURSOR_RESTART_REQUIRED', 409, 'Müdahale listesi güncel değil. İlk sayfadan başlayın.');
    }
    return { evaluatedAt, after: decoded[4], dataScope: decoded[5] };
  }
}
