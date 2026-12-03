import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  isInterventionDataScope, parseInterventionDataScope, type InterventionDataScope,
} from './intervention-data-scope.js';
import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import type { RecoverySource } from './intervention-recovery-evidence.js';
import { INTERVENTION_CURSOR_AGE_MS } from './intervention-queue.js';
import type { JobCardActor, JobCardPriority } from './types.js';
import { validation } from './validation.js';

const CURSOR_VERSION = 1;
const CURSOR_MAX_LENGTH = 2048;
const CURSOR_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

export type InterventionTrackingItem = {
  jobCardId: string;
  jobType: 'PRODUCT_DELIVERY' | 'SALES_MEETING';
  title: string;
  priority: JobCardPriority;
  customer: { id: string; name: string } | null;
  assignee: { id: string; name: string; active: boolean };
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  offer: {
    id: string;
    openedAt: string;
    openedReason: 'REASSIGN' | 'RESCHEDULE' | 'REOFFER';
    openedByUserId: string;
    acceptanceDueAt: string;
  };
  recovery: { sources: RecoverySource[]; continuesOfferId: string | null };
};

/** PostgreSQL six-digit UTC text keeps distinct offers in the same millisecond ordered. */
export type InterventionTrackingSortKey = readonly [
  acceptanceDueAt: string, openedAt: string, jobCardId: string,
];

export type InterventionTrackingQuery = {
  organizationId: string;
  dataScope: InterventionDataScope;
  evaluatedAt: Date;
  after: InterventionTrackingSortKey | null;
  limit: number;
};

type TrackingSummary = { totalJobs: number; nextRefreshAt: string | null };

export type InterventionTrackingRead = TrackingSummary & {
  rows: Array<{ item: InterventionTrackingItem; key: InterventionTrackingSortKey }>;
};

export type InterventionTrackingReadPort = {
  read(input: InterventionTrackingQuery): Promise<InterventionTrackingRead>;
};

export type InterventionTrackingPage = TrackingSummary & {
  evaluatedAt: string;
  dataScope: InterventionDataScope;
  items: InterventionTrackingItem[];
  nextCursor: string | null;
};

function parseQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const query = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(query)) {
    if (!['limit', 'cursor', 'dataScope'].includes(key) || typeof value !== 'string') throw validation(key);
  }
  const rawLimit = query.limit ?? '25';
  const limit = Number(rawLimit);
  if (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit) || limit < 1 || limit > 100) {
    throw validation('limit');
  }
  const cursor = query.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length === 0
    || cursor.length > CURSOR_MAX_LENGTH)) throw validation('cursor');
  return { limit, cursor, dataScope: parseInterventionDataScope(query.dataScope) };
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && CURSOR_TIMESTAMP.test(value) && Number.isFinite(Date.parse(value));
}

function validSortKey(key: unknown): key is InterventionTrackingSortKey {
  return Array.isArray(key) && key.length === 3
    && validTimestamp(key[0]) && validTimestamp(key[1])
    && typeof key[2] === 'string' && UUID.test(key[2]);
}

export class InterventionTrackingService {
  constructor(
    private readonly reader: InterventionTrackingReadPort,
    private readonly now: () => Date = () => new Date(),
    private readonly cursorKey: Buffer = randomBytes(32),
  ) {}

  async list(actor: JobCardActor, raw: unknown): Promise<InterventionTrackingPage> {
    if (!isManagementRole(actor.role)) throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
    const { limit, cursor, dataScope: requestedScope } = parseQuery(raw);
    const now = this.now();
    const { evaluatedAt, after, dataScope } = cursor === undefined
      ? { evaluatedAt: now, after: null, dataScope: requestedScope ?? 'ALL' }
      : this.decodeCursor(cursor, actor.organizationId, now);
    if (requestedScope !== undefined && requestedScope !== dataScope) throw validation('dataScope');
    const { rows, ...summary } = await this.reader.read({
      organizationId: actor.organizationId, evaluatedAt, dataScope, after, limit: limit + 1,
    });
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      ...summary, evaluatedAt: evaluatedAt.toISOString(), dataScope, items: page.map(row => row.item),
      nextCursor: rows.length > limit && last
        ? this.encodeCursor(actor.organizationId, evaluatedAt, last.key, dataScope)
        : null,
    };
  }

  private signature(payload: string) {
    return createHmac('sha256', this.cursorKey).update('job-intervention-tracking\0').update(payload).digest();
  }

  private encodeCursor(organizationId: string, at: Date, key: InterventionTrackingSortKey, dataScope: InterventionDataScope) {
    const value = [CURSOR_VERSION, organizationId, at.toISOString(), key, dataScope];
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${payload}.${this.signature(payload).toString('base64url')}`;
  }

  private decodeCursor(raw: string, organizationId: string, now: Date) {
    const match = raw.match(/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/);
    if (!match) throw validation('cursor');
    const [, payload, encodedSignature] = match;
    const signature = Buffer.from(encodedSignature, 'base64url');
    if (signature.length !== 32 || signature.toString('base64url') !== encodedSignature
      || !timingSafeEqual(signature, this.signature(payload))) throw validation('cursor');
    let decoded: unknown;
    try { decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); }
    catch { throw validation('cursor'); }
    if (!Array.isArray(decoded) || decoded.length !== 5 || decoded[1] !== organizationId
      || !validTimestamp(decoded[2]) || !validSortKey(decoded[3]) || !isInterventionDataScope(decoded[4])) throw validation('cursor');
    const evaluatedAt = new Date(decoded[2]);
    const age = now.valueOf() - evaluatedAt.valueOf();
    if (decoded[0] !== CURSOR_VERSION || age < 0 || age >= INTERVENTION_CURSOR_AGE_MS) {
      throw new AppError('CURSOR_RESTART_REQUIRED', 409, 'Takip listesi güncel değil. İlk sayfadan başlayın.');
    }
    return { evaluatedAt, after: decoded[3], dataScope: decoded[4] };
  }
}
