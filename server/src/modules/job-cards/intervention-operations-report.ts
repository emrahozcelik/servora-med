import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { AppError } from '../../errors/index.js';
import { isManagementRole } from '../auth/types.js';
import { parseInterventionDataScope, type InterventionDataScope } from './intervention-data-scope.js';
import {
  assertInterventionLocalRange,
  INTERVENTION_HISTORY_CURSOR_AGE_MS,
  type InterventionHistoryOutcomeCode,
  type InterventionHistoryRange,
  type InterventionHistorySourceKind,
} from './intervention-history.js';
import type { JobCardActor, JobCardType } from './types.js';
import type { RecoveryRiskLevel } from './recovery-risk-policy.js';
import { isoDate, validation } from './validation.js';

const METRICS = ['REASONS', 'DECISIONS', 'ACCEPTANCE', 'REPEAT', 'WAITING', 'TRACKING', 'CONTINUITY'] as const;
type ReportMetric = (typeof METRICS)[number];
type LiveCaseKind = InterventionHistorySourceKind | 'UNACCEPTED_PAST_START';
type AcceptanceOutcome = 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'OPEN' | 'WITHDRAWN' | 'UNKNOWN';
type ContinuityAction = 'STAFF_CHANGED' | 'RESCHEDULED_SAME_STAFF' | 'REOFFERED' | 'PROPOSAL_ACCEPTED'
  | 'REPLACEMENT_VISIT_CREATED' | 'JOB_CANCELLED' | 'FOLLOW_UP_CYCLE_ENDED';
type DecisionAction = 'REASSIGN' | 'RESCHEDULE' | 'REOFFER' | 'PROPOSAL_ACCEPTED'
  | 'CORRECTED' | 'RESCHEDULED' | 'LINKED_JOB_CREATED' | 'REJECTED' | 'ACKNOWLEDGED_ONLY';
type RepeatOutcome = 'OFFER_DECLINED' | 'OFFER_RELEASED' | 'OFFER_EXPIRED';
type UnmeasurableReason = 'NO_VERIFIED_DECISION' | 'INCONSISTENT_TIME';

type WaitingAge = { medianSeconds: number | null; longestSeconds: number | null; unknownStart: number };

export type InterventionOperationsSummary = {
  reasons: {
    totalCases: number;
    totalJobs: number;
    invalidatedCases: number;
    groups: Array<{
      sourceKind: InterventionHistorySourceKind;
      outcomeCode: InterventionHistoryOutcomeCode;
      reasonCode: string | null;
      count: number;
      denominator: number;
    }>;
  };
  decisions: {
    totalCases: number;
    measurableCases: number;
    totalDecisions: number;
    actions: Array<{ action: DecisionAction; count: number }>;
    medianSeconds: number | null;
    meanSeconds: number | null;
    notMeasurable: { noVerifiedDecision: number; inconsistentTime: number };
  };
  acceptance: {
    totalOffers: number;
    numerator: number;
    denominator: number;
    rate: number | null;
    declined: number;
    expired: number;
    open: number;
    withdrawn: number;
    unknownOutcome: number;
    unverifiedCandidates: number;
    released: number;
    proposalAccepted: number;
  };
  repeat: { totalOffers: number; declined: number; released: number; expired: number; liveReenteredJobs: number };
  waiting: {
    totalCases: number; totalJobs: number; appointmentRiskJobs: number; cases: WaitingAge; jobs: WaitingAge;
  };
  tracking: WaitingAge & { totalOffers: number };
  continuity: { actions: Array<{ action: ContinuityAction; count: number }>; heldVisits: number };
};

type DetailBase = { sourceId: string; jobCardId: string; jobType: JobCardType; at: string | null };
export type InterventionReportDetail = DetailBase & (
  | { metric: 'REASONS'; sourceKind: InterventionHistorySourceKind; outcomeCode: InterventionHistoryOutcomeCode;
      reasonCode: string | null; invalidated: boolean }
  | { metric: 'DECISIONS'; sourceKind: InterventionHistorySourceKind; decisionAt: string | null;
      decisionAction: DecisionAction | null; seconds: number | null; notMeasurable: UnmeasurableReason | null }
  | { metric: 'ACCEPTANCE'; outcome: AcceptanceOutcome | 'PROPOSAL_ACCEPTED' | 'UNVERIFIED'; released: boolean }
  | { metric: 'REPEAT'; outcome: RepeatOutcome; inLiveQueue: boolean }
  | { metric: 'WAITING'; sourceKind: LiveCaseKind; seconds: number | null; riskLevel: RecoveryRiskLevel }
  | { metric: 'TRACKING'; seconds: number | null }
  | { metric: 'CONTINUITY'; action: ContinuityAction; visitJobId: string | null; visitHeld: boolean }
);

// SQL uses a non-null sort instant even when a live case has an unknown start.
type DetailKey = readonly [string, string, string];

export type InterventionOperationsReportQuery = {
  organizationId: string;
  dataScope: InterventionDataScope;
  evaluatedAt: Date;
  fromDate: string | null;
  toDate: string | null;
  metric: ReportMetric | null;
  after: DetailKey | null;
  limit: number;
};

export type InterventionOperationsReportRead = {
  range: InterventionHistoryRange;
  summary: InterventionOperationsSummary;
  detailTotal: number;
  snapshotFingerprint: string;
  rows: Array<{ item: InterventionReportDetail; key: DetailKey }>;
};

type ReportReader = { read(input: InterventionOperationsReportQuery): Promise<InterventionOperationsReportRead> };
type ReportSelection = {
  dataScope: InterventionDataScope;
  fromDate: string | null;
  toDate: string | null;
  metric: ReportMetric | null;
};
type ReportCursor = {
  organizationId: string;
  selection: ReportSelection;
  evaluatedAt: string;
  range: InterventionHistoryRange;
  snapshotFingerprint: string;
  after: DetailKey;
};

function cursorRestartRequired() {
  return new AppError('CURSOR_RESTART_REQUIRED', 409, 'Rapor güncel değil. İlk sayfadan başlayın.');
}

function parseQuery(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const query = raw as Record<string, unknown>;
  for (const [key, value] of Object.entries(query)) {
    if (!['dataScope', 'fromDate', 'toDate', 'metric', 'limit', 'cursor'].includes(key)
      || typeof value !== 'string') throw validation(key);
  }
  const fromDate = query.fromDate === undefined ? undefined : isoDate(query.fromDate, 'fromDate');
  const toDate = query.toDate === undefined ? undefined : isoDate(query.toDate, 'toDate');
  if ((fromDate === undefined) !== (toDate === undefined)) {
    throw validation(fromDate === undefined ? 'fromDate' : 'toDate');
  }
  if (fromDate !== undefined && toDate !== undefined) assertInterventionLocalRange(fromDate, toDate);
  const metric = METRICS.find(value => value === query.metric);
  if (query.metric !== undefined && metric === undefined) throw validation('metric');
  const rawLimit = query.limit ?? '25';
  const limit = Number(rawLimit);
  if (typeof rawLimit !== 'string' || !/^\d{1,3}$/.test(rawLimit) || limit < 1 || limit > 100) {
    throw validation('limit');
  }
  const cursor = query.cursor;
  if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 2048 || cursor.length === 0)) {
    throw validation('cursor');
  }
  return { dataScope: parseInterventionDataScope(query.dataScope), fromDate, toDate, metric, limit, cursor };
}

export class InterventionOperationsReportService {
  constructor(
    private readonly reader: ReportReader,
    private readonly now: () => Date = () => new Date(),
    private readonly cursorKey: Buffer = randomBytes(32),
  ) {}

  async list(actor: JobCardActor, raw: unknown) {
    if (!isManagementRole(actor.role)) throw new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
    const { limit, cursor, ...requested } = parseQuery(raw);
    const now = this.now();
    const signed = cursor === undefined ? null : this.decodeCursor(cursor, actor.organizationId, now);
    const selection: ReportSelection = signed?.selection ?? {
      dataScope: requested.dataScope ?? 'ALL',
      fromDate: requested.fromDate ?? null,
      toDate: requested.toDate ?? null,
      metric: requested.metric ?? null,
    };
    for (const field of ['dataScope', 'fromDate', 'toDate', 'metric'] as const) {
      if (requested[field] !== undefined && requested[field] !== selection[field]) throw validation(field);
    }
    const evaluatedAt = signed ? new Date(signed.evaluatedAt) : now;
    const read = await this.reader.read({
      organizationId: actor.organizationId, ...selection, evaluatedAt, after: signed?.after ?? null, limit: limit + 1,
    });
    const { range, rows } = read;
    if (signed && (range.timeZone !== signed.range.timeZone || range.startAt !== signed.range.startAt
      || range.endExclusiveAt !== signed.range.endExclusiveAt
      || read.snapshotFingerprint !== signed.snapshotFingerprint)) {
      // The cursor fixes the clock, not the database snapshot between requests.
      throw cursorRestartRequired();
    }
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      evaluatedAt: evaluatedAt.toISOString(),
      range,
      dataScope: selection.dataScope,
      summary: read.summary,
      detail: selection.metric === null ? null : {
        metric: selection.metric, total: read.detailTotal, items: page.map(row => row.item),
        nextCursor: rows.length > limit && last ? this.encodeCursor({
          organizationId: actor.organizationId,
          selection: { ...selection, fromDate: range.fromDate, toDate: range.toDate },
          range, evaluatedAt: evaluatedAt.toISOString(),
          snapshotFingerprint: read.snapshotFingerprint, after: last.key,
        }) : null,
      },
    };
  }

  private signature(payload: string) {
    return createHmac('sha256', this.cursorKey).update('intervention-operations-report-v2\0').update(payload).digest();
  }

  private encodeCursor(value: ReportCursor) {
    const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
    return `${payload}.${this.signature(payload).toString('base64url')}`;
  }

  private decodeCursor(raw: string, organizationId: string, now: Date): ReportCursor {
    const match = raw.match(/^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/);
    if (!match) throw validation('cursor');
    const [, payload, encodedSignature] = match;
    const signature = Buffer.from(encodedSignature, 'base64url');
    if (signature.length !== 32 || signature.toString('base64url') !== encodedSignature
      || !timingSafeEqual(signature, this.signature(payload))) throw validation('cursor');
    // Only this service can sign this versioned payload.
    const signed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as ReportCursor;
    if (signed.organizationId !== organizationId) throw validation('cursor');
    const age = now.valueOf() - Date.parse(signed.evaluatedAt);
    if (!Number.isFinite(age) || age < 0 || age >= INTERVENTION_HISTORY_CURSOR_AGE_MS) {
      throw cursorRestartRequired();
    }
    return signed;
  }
}
