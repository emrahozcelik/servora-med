import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import {
  isInterventionDataScope, parseInterventionDataScope, type InterventionDataScope,
} from './intervention-data-scope.js';
import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import type {
  JobAssignmentOfferOpenedReason,
  JobAssignmentOfferState,
  JobAssignmentOfferUrgentReason,
  JobCardActor,
  JobCardType,
  JobChangeRequestReasonCode,
  JobChangeRequestResolution,
} from './types.js';
import type { CustomerStatus } from '../crm/types.js';
import { isoDate, uuidString, validation } from './validation.js';

/**
 * RESCUE-005/C1 read-only intervention history.
 *
 * One episode per source row: `ASSIGNMENT_OFFER` keyed by offer ID and
 * `CHANGE_REQUEST` keyed by request ID. The active queue keeps its own
 * membership; this read never feeds or changes it.
 */
export const INTERVENTION_HISTORY_FILTERS = [
  'ALL',
  'ASSIGNMENT_OFFER',
  'CHANGE_REQUEST',
] as const;
export type InterventionHistoryFilter = (typeof INTERVENTION_HISTORY_FILTERS)[number];

export const INTERVENTION_HISTORY_OUTCOME_CODES = [
  'OFFER_DECLINED',
  'OFFER_RELEASED',
  'OFFER_EXPIRED',
  'OFFER_PLANNED_WINDOW_PASSED',
  'OFFER_WITHDRAWN_AFTER_DEADLINE',
  'OFFER_URGENT_WITHDRAWN',
  'REQUEST_CLOSED_BY_CANCELLATION',
  'REQUEST_CORRECTION_RECORDED',
  'REQUEST_RESCHEDULE_RECORDED',
  'REQUEST_LINK_RECORDED',
  'REQUEST_REJECTED',
  'REQUEST_SUPERSEDED',
  'REQUEST_ACKNOWLEDGED',
] as const;
export type InterventionHistoryOutcomeCode = (typeof INTERVENTION_HISTORY_OUTCOME_CODES)[number];

export const INTERVENTION_HISTORY_EXPIRY_SOURCES = ['PERSISTED', 'EFFECTIVE'] as const;
export type InterventionHistoryExpirySource =
  (typeof INTERVENTION_HISTORY_EXPIRY_SOURCES)[number];

/** Only kinds a persisted decision record proves; lifecycle/system closes never qualify. */
export const INTERVENTION_HISTORY_MANAGER_RESOLUTION_KINDS = [
  'PROPOSAL_ACCEPTED',
  'CORRECTED',
  'RESCHEDULED',
  'LINKED_JOB_CREATED',
  'REJECTED',
  'ACKNOWLEDGED_ONLY',
] as const;
export type InterventionHistoryManagerResolutionKind =
  (typeof INTERVENTION_HISTORY_MANAGER_RESOLUTION_KINDS)[number];

export const INTERVENTION_HISTORY_CURSOR_AGE_MS = 15 * 60_000;
export const INTERVENTION_HISTORY_DEFAULT_RANGE_DAYS = 7;
export const INTERVENTION_HISTORY_MAX_RANGE_DAYS = 31;
const CURSOR_VERSION = 1;
const CURSOR_MAX_LENGTH = 2048;

export type InterventionHistorySourceKind = 'ASSIGNMENT_OFFER' | 'CHANGE_REQUEST';

export type InterventionHistoryManagerResolution = {
  kind: InterventionHistoryManagerResolutionKind;
  /** PostgreSQL six-digit UTC text. */
  at: string;
  actorUserId: string | null;
  /** JOB-012 successor offer, only when the activity link proves one unique successor. */
  successorOfferId: string | null;
};

export type InterventionHistoryOfferFacts = {
  openedAt: string;
  openedReason: JobAssignmentOfferOpenedReason;
  acceptanceDueAt: string;
  persistedState: JobAssignmentOfferState;
  expirySource: InterventionHistoryExpirySource | null;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  closeReason: string | null;
  openedByUserId: string;
};

export type InterventionHistoryRequestFacts = {
  status: 'CLOSED';
  reasonCode: JobChangeRequestReasonCode;
  resolution: JobChangeRequestResolution;
  linkedJobCardId: string | null;
};

type HistoryPerson = { id: string; name: string; active: boolean };

export type InterventionHistoryItem = {
  sourceKind: InterventionHistorySourceKind;
  sourceId: string;
  jobCardId: string;
  jobType: JobCardType;
  /** Range membership and keyset anchor; PostgreSQL six-digit UTC text. */
  eventAt: string;
  sourceCaseAt: string;
  /** Persisted close instant; null for an effective expiry and never invented. */
  physicalClosedAt: string | null;
  outcomeCode: InterventionHistoryOutcomeCode;
  closedByUserId: string | null;
  managerResolution: InterventionHistoryManagerResolution | null;
  currentContext: {
    jobTitle: string | null;
    customer: { id: string; name: string; status: CustomerStatus } | null;
    offerAssignee: HistoryPerson | null;
    closedBy: HistoryPerson | null;
    resolutionActor: HistoryPerson | null;
    linkedJobAvailable: boolean;
  };
  offer?: InterventionHistoryOfferFacts;
  request?: InterventionHistoryRequestFacts;
};

/**
 * Fixed order: `event_at DESC, source_kind_rank ASC, source_id ASC`.
 * `eventAt` keeps PostgreSQL microseconds as text so the continuation tuple
 * never passes through a JavaScript `Date`.
 */
export type InterventionHistorySortKey = readonly [
  eventAt: string,
  sourceKindRank: number,
  sourceId: string,
];

export type InterventionHistoryQuery = {
  dataScope: InterventionDataScope;
  organizationId: string;
  filter: InterventionHistoryFilter;
  evaluatedAt: Date;
  /** Local `YYYY-MM-DD`; null on a first page that uses the 7-day default. */
  fromDate: string | null;
  toDate: string | null;
  after: InterventionHistorySortKey | null;
  limit: number;
};

export type InterventionHistoryRead = {
  timeZone: string;
  fromDate: string;
  toDate: string;
  /** Resolved half-open UTC range, PostgreSQL six-digit UTC text. */
  startAt: string;
  endExclusiveAt: string;
  totalEpisodes: number;
  rows: Array<{ item: InterventionHistoryItem; key: InterventionHistorySortKey }>;
};

export type InterventionHistoryReadPort = {
  read(input: InterventionHistoryQuery): Promise<InterventionHistoryRead>;
};

export type InterventionHistoryRange = {
  fromDate: string;
  toDate: string;
  timeZone: string;
  startAt: string;
  endExclusiveAt: string;
};

export type InterventionHistoryPage = {
  dataScope: InterventionDataScope;
  evaluatedAt: string;
  range: InterventionHistoryRange;
  filter: InterventionHistoryFilter;
  totalEpisodes: number;
  items: InterventionHistoryItem[];
  nextCursor: string | null;
};

function parseQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const query = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(query)) {
    if (!['filter', 'fromDate', 'toDate', 'limit', 'cursor', 'dataScope'].includes(key)
      || typeof value !== 'string') {
      throw validation(key);
    }
  }
  const rawFilter = query.filter;
  const filter = rawFilter === undefined
    ? undefined
    : INTERVENTION_HISTORY_FILTERS.find(value => value === rawFilter);
  if (rawFilter !== undefined && filter === undefined) throw validation('filter');
  const fromDate = query.fromDate === undefined ? undefined : isoDate(query.fromDate, 'fromDate');
  const toDate = query.toDate === undefined ? undefined : isoDate(query.toDate, 'toDate');
  if ((fromDate === undefined) !== (toDate === undefined)) {
    throw validation(fromDate === undefined ? 'fromDate' : 'toDate');
  }
  if (fromDate !== undefined && toDate !== undefined) assertInterventionLocalRange(fromDate, toDate);
  const rawLimit = query.limit ?? '25';
  const limit = Number(rawLimit);
  if (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit) || limit < 1 || limit > 100) {
    throw validation('limit');
  }
  const rawCursor = query.cursor;
  if (rawCursor !== undefined && (typeof rawCursor !== 'string'
    || rawCursor.length === 0 || rawCursor.length > CURSOR_MAX_LENGTH)) {
    throw validation('cursor');
  }
  return { filter, fromDate, toDate, limit, cursor: rawCursor, dataScope: parseInterventionDataScope(query.dataScope) };
}

/** Inclusive local calendar days; both bounds are required together. */
export function assertInterventionLocalRange(fromDate: string, toDate: string) {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  // Leave room for a zone offset around each bound without leaving the
  // four-digit calendar accepted by the API and the signed cursor.
  if (fromDate < '0001-01-02') throw validation('fromDate');
  if (to < from || toDate > '9999-12-30') throw validation('toDate');
  if ((to - from) / 86_400_000 + 1 > INTERVENTION_HISTORY_MAX_RANGE_DAYS) {
    throw validation('toDate');
  }
}

const EVENT_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const EVALUATED_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/;

/** Server-generated episode instants keep PostgreSQL microseconds. */
function validEventTimestamp(value: unknown): value is string {
  return typeof value === 'string' && EVENT_TIMESTAMP_PATTERN.test(value)
    && Number.isFinite(Date.parse(value));
}

/** `evaluatedAt` is a JavaScript instant, so milliseconds are acceptable there. */
function validEvaluatedTimestamp(value: unknown): value is string {
  return typeof value === 'string' && EVALUATED_TIMESTAMP_PATTERN.test(value)
    && Number.isFinite(Date.parse(value));
}

function validTimeZone(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 64
    && /^[A-Za-z0-9_+\-/]+$/.test(value);
}

function cursorDate(value: string): string {
  try {
    return isoDate(value, 'cursor');
  } catch {
    throw validation('cursor');
  }
}

function cursorUuid(value: unknown): string {
  try {
    return uuidString(value, 'cursor');
  } catch {
    throw validation('cursor');
  }
}

function cursorRange(fromDate: string, toDate: string) {
  try {
    assertInterventionLocalRange(fromDate, toDate);
  } catch {
    throw validation('cursor');
  }
}

type DecodedCursor = {
  dataScope: InterventionDataScope;
  filter: InterventionHistoryFilter;
  fromDate: string;
  toDate: string;
  timeZone: string;
  startAt: string;
  endExclusiveAt: string;
  evaluatedAt: Date;
  after: InterventionHistorySortKey;
};

type EncodeCursorInput = {
  dataScope: InterventionDataScope;
  filter: InterventionHistoryFilter;
  fromDate: string;
  toDate: string;
  timeZone: string;
  startAt: string;
  endExclusiveAt: string;
  evaluatedAt: Date;
  after: InterventionHistorySortKey;
};

export class InterventionHistoryService {
  constructor(
    private readonly reader: InterventionHistoryReadPort,
    private readonly now: () => Date = () => new Date(),
    // A previous-process cursor is invalid after restart; request a new first page.
    private readonly cursorKey: Buffer = randomBytes(32),
  ) {}

  async list(actor: JobCardActor, raw: unknown): Promise<InterventionHistoryPage> {
    if (!isManagementRole(actor.role)) {
      throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
    }
    const { filter, fromDate, toDate, limit, cursor, dataScope: requestedScope } = parseQuery(raw);
    const now = this.now();
    let evaluatedAt = now;
    let dataScope: InterventionDataScope = requestedScope ?? 'ALL';
    let selection: {
      filter: InterventionHistoryFilter;
      fromDate: string | null;
      toDate: string | null;
    } = { filter: filter ?? 'ALL', fromDate: fromDate ?? null, toDate: toDate ?? null };
    let after: InterventionHistorySortKey | null = null;
    let signed: DecodedCursor | null = null;
    if (cursor !== undefined) {
      const decoded = this.decodeCursor(cursor, actor.organizationId, now);
      // A continuation may omit the selection, but an explicit one must match
      // the signed selection exactly.
      if (requestedScope !== undefined && requestedScope !== decoded.dataScope) throw validation('dataScope');
      dataScope = decoded.dataScope;
      if (filter !== undefined && filter !== decoded.filter) throw validation('filter');
      if (fromDate !== undefined && fromDate !== decoded.fromDate) throw validation('fromDate');
      if (toDate !== undefined && toDate !== decoded.toDate) throw validation('toDate');
      selection = {
        filter: decoded.filter, fromDate: decoded.fromDate, toDate: decoded.toDate,
      };
      evaluatedAt = decoded.evaluatedAt;
      after = decoded.after;
      signed = decoded;
    }
    const read = await this.reader.read({
      organizationId: actor.organizationId,
      dataScope,
      filter: selection.filter,
      evaluatedAt,
      fromDate: selection.fromDate,
      toDate: selection.toDate,
      after,
      limit: limit + 1,
    });
    // The signed organization time zone and its resolved boundaries must still
    // be the current ones; otherwise the client starts a new first page.
    if (signed !== null && (signed.timeZone !== read.timeZone
      || signed.startAt !== read.startAt
      || signed.endExclusiveAt !== read.endExclusiveAt)) {
      throw validation('cursor');
    }
    const page = read.rows.slice(0, limit);
    const last = page.at(-1);
    return {
      evaluatedAt: evaluatedAt.toISOString(),
      dataScope,
      range: {
        fromDate: read.fromDate,
        toDate: read.toDate,
        timeZone: read.timeZone,
        startAt: read.startAt,
        endExclusiveAt: read.endExclusiveAt,
      },
      filter: selection.filter,
      totalEpisodes: read.totalEpisodes,
      items: page.map(row => row.item),
      nextCursor: read.rows.length > limit && last
        ? this.encodeCursor(actor.organizationId, {
          dataScope,
          filter: selection.filter,
          fromDate: read.fromDate,
          toDate: read.toDate,
          timeZone: read.timeZone,
          startAt: read.startAt,
          endExclusiveAt: read.endExclusiveAt,
          evaluatedAt,
          after: last.key,
        })
        : null,
    };
  }

  private signature(payload: string) {
    return createHmac('sha256', this.cursorKey)
      .update('job-intervention-history\0')
      .update(payload)
      .digest();
  }

  private encodeCursor(organizationId: string, input: EncodeCursorInput) {
    const value = [
      CURSOR_VERSION,
      organizationId,
      input.filter,
      input.fromDate,
      input.toDate,
      input.timeZone,
      input.startAt,
      input.endExclusiveAt,
      input.evaluatedAt.toISOString(),
      input.after[0],
      input.after[1],
      input.after[2],
      input.dataScope,
    ];
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${payload}.${this.signature(payload).toString('base64url')}`;
  }

  private decodeCursor(raw: string, organizationId: string, now: Date): DecodedCursor {
    const match = raw.match(/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/);
    if (!match) throw validation('cursor');
    const [, payload, encodedSignature] = match;
    const signature = Buffer.from(encodedSignature, 'base64url');
    if (signature.length !== 32 || signature.toString('base64url') !== encodedSignature
      || !timingSafeEqual(signature, this.signature(payload))) {
      throw validation('cursor');
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw validation('cursor');
    }
    if (!Array.isArray(decoded) || decoded.length !== 13) throw validation('cursor');
    const [
      version, organization, filter, fromDate, toDate, timeZone,
      startAt, endExclusiveAt, evaluatedAt, eventAt, kindRank, sourceId, dataScope,
    ] = decoded as unknown[];
    if (version !== CURSOR_VERSION || organization !== organizationId || !isInterventionDataScope(dataScope)) {
      throw validation('cursor');
    }
    if (typeof filter !== 'string'
      || !INTERVENTION_HISTORY_FILTERS.some(value => value === filter)) {
      throw validation('cursor');
    }
    if (typeof fromDate !== 'string' || typeof toDate !== 'string') throw validation('cursor');
    const localFrom = cursorDate(fromDate);
    const localTo = cursorDate(toDate);
    cursorRange(localFrom, localTo);
    if (!validTimeZone(timeZone) || !validEventTimestamp(startAt)
      || !validEventTimestamp(endExclusiveAt) || !validEvaluatedTimestamp(evaluatedAt)
      || !validEventTimestamp(eventAt) || typeof kindRank !== 'number'
      || !Number.isInteger(kindRank) || (kindRank !== 0 && kindRank !== 1)) {
      throw validation('cursor');
    }
    const source = cursorUuid(sourceId);
    const evaluated = new Date(evaluatedAt);
    const age = now.valueOf() - evaluated.valueOf();
    if (age < 0 || age >= INTERVENTION_HISTORY_CURSOR_AGE_MS) {
      throw new AppError(
        'CURSOR_RESTART_REQUIRED',
        409,
        'Müdahale geçmişi güncel değil. İlk sayfadan başlayın.',
      );
    }
    return {
      dataScope,
      filter: filter as InterventionHistoryFilter,
      fromDate: localFrom,
      toDate: localTo,
      timeZone,
      startAt,
      endExclusiveAt,
      evaluatedAt: evaluated,
      after: [eventAt, kindRank, source],
    };
  }
}
