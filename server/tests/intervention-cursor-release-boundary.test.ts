import { createHmac } from 'node:crypto';

import Fastify, { type FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';

import { toErrorResponse } from '../src/errors/index.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import {
  InterventionHistoryService,
  type InterventionHistoryItem,
  type InterventionHistoryRead,
  type InterventionHistorySortKey,
} from '../src/modules/job-cards/intervention-history.js';
import {
  InterventionOperationsReportService,
  type InterventionOperationsReportRead,
  type InterventionOperationsSummary,
  type InterventionReportDetail,
} from '../src/modules/job-cards/intervention-operations-report.js';
import {
  InterventionQueueService,
  type InterventionItem,
  type InterventionQueueRead,
  type InterventionSortKey,
} from '../src/modules/job-cards/intervention-queue.js';
import {
  InterventionTrackingService,
  type InterventionTrackingItem,
  type InterventionTrackingRead,
  type InterventionTrackingSortKey,
} from '../src/modules/job-cards/intervention-tracking.js';

/**
 * DATA-001 slice B (B-D3): each intervention read signs its cursors with a
 * per-process key. A cursor minted before a deploy therefore fails the HMAC
 * check first and answers the ordinary 400 `VALIDATION_ERROR` with a `cursor`
 * field error; the 409 version gate is only reached by a payload the current
 * process itself signed. The web hooks treat both as "restart from page one".
 *
 * Every test builds an old process (key A) and a new process (key B) over the
 * same deterministic reader fixture, so the only difference is the key.
 */
const organizationId = '22222222-2222-2222-2222-222222222222';
const manager = {
  id: '11111111-1111-1111-1111-111111111111',
  organizationId,
  role: 'MANAGER' as const,
};
const now = new Date('2026-12-03T10:00:00.000Z');
const keyA = Buffer.alloc(32, 1);
const keyB = Buffer.alloc(32, 2);
const jobA = '33333333-3333-3333-3333-333333333333';
const jobB = '44444444-4444-4444-4444-444444444444';
const customerId = '55555555-5555-5555-5555-555555555555';
const staffId = '66666666-6666-6666-6666-666666666666';
const offerA = '77777777-7777-7777-7777-777777777777';
const offerB = '88888888-8888-8888-8888-888888888888';

type KeyedRow<Key extends readonly unknown[]> = {
  item: unknown;
  key: Key;
};

/** Deterministic keyset continuation: return the rows strictly after `after`. */
function afterRows<Key extends readonly unknown[], Row extends KeyedRow<Key>>(
  rows: readonly Row[],
  after: Key | null,
  limit: number,
) {
  if (after === null) return rows.slice(0, limit);
  const index = rows.findIndex(row => row.key.length === after.length
    && row.key.every((part, position) => part === after[position]));
  return index < 0 ? [] : rows.slice(index + 1, index + 1 + limit);
}

function queueItem(jobCardId: string): InterventionItem {
  return {
    jobCardId,
    jobPath: `/jobs/${jobCardId}`,
    title: 'Randevu riski',
    type: 'SALES_MEETING',
    status: 'NEW',
    priority: 'NORMAL',
    customer: { id: customerId, name: 'Klinik' },
    assignee: { id: staffId, name: 'Saha personeli', active: true },
    scheduledAt: '2026-12-03T09:00:00.000Z',
    scheduledEndsAt: null,
    proposal: null,
    recoveryRisk: {
      policyVersion: 1,
      evaluatedAt: now.toISOString(),
      nextEvaluationAt: null,
      overallLevel: 'WATCH',
      reasons: [],
    },
    decisionSinceAt: null,
    cases: [],
  };
}

const queueRows: Array<{ item: InterventionItem; key: InterventionSortKey }> = [
  { item: queueItem(jobA), key: [1, '2026-12-03T09:00:00.000000Z', 1, null, jobA] },
  { item: queueItem(jobB), key: [1, '2026-12-03T09:00:00.000000Z', 1, null, jobB] },
];

function queueRead(query: { after: InterventionSortKey | null; limit: number }): InterventionQueueRead {
  return {
    nextRefreshAt: null,
    totals: { jobs: 2, cases: 2 },
    filterCounts: {
      ALL: 2, APPOINTMENT_RISK: 2, CHANGE_REQUEST: 0, ASSIGNMENT_OFFER: 0, UNACCEPTED_PAST_START: 0,
    },
    rows: afterRows(queueRows, query.after, query.limit),
  };
}

const historyRange = {
  timeZone: 'Europe/Istanbul',
  fromDate: '2026-11-27',
  toDate: '2026-12-03',
  startAt: '2026-11-26T21:00:00.000000Z',
  endExclusiveAt: '2026-12-03T21:00:00.000000Z',
};

function historyItem(sourceId: string, jobCardId: string): InterventionHistoryItem {
  return {
    sourceKind: 'ASSIGNMENT_OFFER',
    sourceId,
    jobCardId,
    jobType: 'SALES_MEETING',
    eventAt: '2026-12-03T09:00:00.000000Z',
    sourceCaseAt: '2026-12-03T08:00:00.000000Z',
    physicalClosedAt: null,
    outcomeCode: 'OFFER_DECLINED',
    closedByUserId: null,
    managerResolution: null,
    currentContext: {
      jobTitle: null,
      customer: null,
      offerAssignee: null,
      closedBy: null,
      resolutionActor: null,
      linkedJobAvailable: false,
    },
    offer: {
      openedAt: '2026-12-03T08:00:00.000000Z',
      openedReason: 'REASSIGN',
      acceptanceDueAt: '2026-12-03T09:30:00.000000Z',
      persistedState: 'DECLINED',
      expirySource: null,
      urgentReason: null,
      closeReason: 'DECLINED',
      openedByUserId: staffId,
    },
  };
}

const historyRows: Array<{ item: InterventionHistoryItem; key: InterventionHistorySortKey }> = [
  { item: historyItem(offerA, jobA), key: ['2026-12-03T09:00:00.000000Z', 0, offerA] },
  { item: historyItem(offerB, jobB), key: ['2026-12-03T08:00:00.000000Z', 0, offerB] },
];

function historyRead(
  query: { after: InterventionHistorySortKey | null; limit: number },
): InterventionHistoryRead {
  return {
    ...historyRange,
    totalEpisodes: 2,
    rows: afterRows(historyRows, query.after, query.limit),
  };
}

function trackingItem(jobCardId: string, offerId: string): InterventionTrackingItem {
  return {
    jobCardId,
    jobType: 'SALES_MEETING',
    title: 'Yanıt bekleyen teklif',
    priority: 'NORMAL',
    customer: null,
    assignee: { id: staffId, name: 'Saha personeli', active: true },
    scheduledAt: null,
    scheduledEndsAt: null,
    offer: {
      id: offerId,
      openedAt: '2026-12-03T08:00:00.000000Z',
      openedReason: 'REASSIGN',
      openedByUserId: staffId,
      acceptanceDueAt: '2026-12-03T09:30:00.000000Z',
    },
    recovery: { sources: [], continuesOfferId: null },
  };
}

const trackingRows: Array<{ item: InterventionTrackingItem; key: InterventionTrackingSortKey }> = [
  {
    item: trackingItem(jobA, offerA),
    key: ['2026-12-03T09:30:00.000000Z', '2026-12-03T08:00:00.000000Z', jobA],
  },
  {
    item: trackingItem(jobB, offerB),
    key: ['2026-12-03T09:15:00.000000Z', '2026-12-03T08:15:00.000000Z', jobB],
  },
];

function trackingRead(
  query: { after: InterventionTrackingSortKey | null; limit: number },
): InterventionTrackingRead {
  return {
    totalJobs: 2,
    nextRefreshAt: null,
    rows: afterRows(trackingRows, query.after, query.limit),
  };
}

const emptySummary: InterventionOperationsSummary = {
  reasons: { totalCases: 0, totalJobs: 0, invalidatedCases: 0, groups: [] },
  decisions: {
    totalCases: 0, measurableCases: 0, totalDecisions: 0, actions: [],
    medianSeconds: null, meanSeconds: null,
    notMeasurable: { noVerifiedDecision: 0, inconsistentTime: 0 },
  },
  acceptance: {
    totalOffers: 0, numerator: 0, denominator: 0, rate: null, declined: 0, expired: 0,
    open: 0, withdrawn: 0, unknownOutcome: 0, unverifiedCandidates: 0, released: 0,
    proposalAccepted: 0,
  },
  repeat: { totalOffers: 0, declined: 0, released: 0, expired: 0, liveReenteredJobs: 0 },
  waiting: {
    totalCases: 0, totalJobs: 0, appointmentRiskJobs: 0,
    cases: { medianSeconds: null, longestSeconds: null, unknownStart: 0 },
    jobs: { medianSeconds: null, longestSeconds: null, unknownStart: 0 },
  },
  tracking: { medianSeconds: null, longestSeconds: null, unknownStart: 0, totalOffers: 0 },
  continuity: { actions: [], heldVisits: 0 },
};

function reportDetail(sourceId: string, jobCardId: string): InterventionReportDetail {
  return {
    metric: 'REASONS',
    sourceKind: 'ASSIGNMENT_OFFER',
    outcomeCode: 'OFFER_DECLINED',
    reasonCode: null,
    invalidated: false,
    sourceId,
    jobCardId,
    jobType: 'SALES_MEETING',
    at: '2026-12-03T09:00:00.000000Z',
  };
}

const reportRows: Array<{
  item: InterventionReportDetail;
  key: readonly [string, string, string];
}> = [
  { item: reportDetail(offerA, jobA), key: ['2026-12-03T09:00:00.000000Z', 'ASSIGNMENT_OFFER', offerA] },
  { item: reportDetail(offerB, jobB), key: ['2026-12-03T08:00:00.000000Z', 'ASSIGNMENT_OFFER', offerB] },
];

function reportRead(query: {
  after: readonly [string, string, string] | null;
  limit: number;
}): InterventionOperationsReportRead {
  return {
    range: historyRange,
    summary: emptySummary,
    detailTotal: 2,
    snapshotFingerprint: 'release-boundary-snapshot',
    rows: afterRows(reportRows, query.after, query.limit),
  };
}

async function buildApp(cursorKey: Buffer) {
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    reply.status(response.statusCode).send(response.body);
  });
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service: {} as JobCardService,
    interventionQueue: new InterventionQueueService(
      { read: async query => queueRead(query) }, () => now, cursorKey,
    ),
    interventionHistory: new InterventionHistoryService(
      { read: async query => historyRead(query) }, () => now, cursorKey,
    ),
    interventionTracking: new InterventionTrackingService(
      { read: async query => trackingRead(query) }, () => now, cursorKey,
    ),
    interventionOperationsReport: new InterventionOperationsReportService(
      { read: async query => reportRead(query) }, () => now, cursorKey,
    ),
    authenticate: async request => { request.currentUser = { ...manager } as never; },
  });
  return app;
}

function cursorUrl(path: string, cursor: string) {
  return `${path}${path.includes('?') ? '&' : '?'}cursor=${encodeURIComponent(cursor)}`;
}

async function expectPreviousProcessCursorRejected(app: FastifyInstance, path: string, cursor: string) {
  const response = await app.inject(cursorUrl(path, cursor));
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({
    error: 'cursor geçersizdir.',
    code: 'VALIDATION_ERROR',
    details: { fieldErrors: { cursor: 'cursor geçersizdir.' } },
  });
}

function signedCursor(key: Buffer, domain: string, value: unknown) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature = createHmac('sha256', key).update(domain).update(payload).digest();
  return `${payload}.${signature.toString('base64url')}`;
}

describe('intervention cursors across a release boundary', () => {
  it('rejects a queue cursor signed by the previous process and continues with its own', async () => {
    const [previous, current] = await Promise.all([buildApp(keyA), buildApp(keyB)]);
    try {
      const first = await previous.inject('/api/job-cards/interventions?limit=1');
      expect(first.statusCode).toBe(200);
      const staleCursor = first.json().nextCursor as string;
      expect(staleCursor).toEqual(expect.any(String));
      // The stale payload is a well-formed version 2 cursor for this reader;
      // only the process key differs, so the signature is the reason for 400.
      const payload = JSON.parse(
        Buffer.from(staleCursor.split('.')[0]!, 'base64url').toString('utf8'),
      ) as unknown[];
      expect(payload[0]).toBe(2);
      expect(payload[1]).toBe(organizationId);

      await expectPreviousProcessCursorRejected(
        current, '/api/job-cards/interventions', staleCursor,
      );

      const restart = await current.inject('/api/job-cards/interventions?limit=1');
      expect(restart.statusCode).toBe(200);
      expect(restart.json().items.map((item: { jobCardId: string }) => item.jobCardId))
        .toEqual([jobA]);
      const freshCursor = restart.json().nextCursor as string;
      expect(freshCursor).toEqual(expect.any(String));
      expect(freshCursor).not.toBe(staleCursor);

      const continuation = await current.inject(
        cursorUrl('/api/job-cards/interventions?limit=1', freshCursor),
      );
      expect(continuation.statusCode).toBe(200);
      expect(continuation.json().items.map((item: { jobCardId: string }) => item.jobCardId))
        .toEqual([jobB]);
      expect(continuation.json().nextCursor).toBeNull();
    } finally {
      await previous.close();
      await current.close();
    }
  });

  it('rejects a history cursor signed by the previous process and continues with its own', async () => {
    const [previous, current] = await Promise.all([buildApp(keyA), buildApp(keyB)]);
    try {
      const first = await previous.inject('/api/job-cards/interventions/history?limit=1');
      expect(first.statusCode).toBe(200);
      const staleCursor = first.json().nextCursor as string;
      expect(staleCursor).toEqual(expect.any(String));

      await expectPreviousProcessCursorRejected(
        current, '/api/job-cards/interventions/history', staleCursor,
      );

      const restart = await current.inject('/api/job-cards/interventions/history?limit=1');
      expect(restart.statusCode).toBe(200);
      expect(restart.json().items.map((item: { sourceId: string }) => item.sourceId))
        .toEqual([offerA]);
      const freshCursor = restart.json().nextCursor as string;
      expect(freshCursor).toEqual(expect.any(String));
      expect(freshCursor).not.toBe(staleCursor);

      const continuation = await current.inject(
        cursorUrl('/api/job-cards/interventions/history?limit=1', freshCursor),
      );
      expect(continuation.statusCode).toBe(200);
      expect(continuation.json().items.map((item: { sourceId: string }) => item.sourceId))
        .toEqual([offerB]);
      expect(continuation.json().nextCursor).toBeNull();
    } finally {
      await previous.close();
      await current.close();
    }
  });

  it('rejects a tracking cursor signed by the previous process and continues with its own', async () => {
    const [previous, current] = await Promise.all([buildApp(keyA), buildApp(keyB)]);
    try {
      const first = await previous.inject('/api/job-cards/interventions/tracking?limit=1');
      expect(first.statusCode).toBe(200);
      const staleCursor = first.json().nextCursor as string;
      expect(staleCursor).toEqual(expect.any(String));

      await expectPreviousProcessCursorRejected(
        current, '/api/job-cards/interventions/tracking', staleCursor,
      );

      const restart = await current.inject('/api/job-cards/interventions/tracking?limit=1');
      expect(restart.statusCode).toBe(200);
      expect(restart.json().items.map((item: { jobCardId: string }) => item.jobCardId))
        .toEqual([jobA]);
      const freshCursor = restart.json().nextCursor as string;
      expect(freshCursor).toEqual(expect.any(String));
      expect(freshCursor).not.toBe(staleCursor);

      const continuation = await current.inject(
        cursorUrl('/api/job-cards/interventions/tracking?limit=1', freshCursor),
      );
      expect(continuation.statusCode).toBe(200);
      expect(continuation.json().items.map((item: { jobCardId: string }) => item.jobCardId))
        .toEqual([jobB]);
      expect(continuation.json().nextCursor).toBeNull();
    } finally {
      await previous.close();
      await current.close();
    }
  });

  it('rejects a report cursor signed by the previous process and continues with its own', async () => {
    const [previous, current] = await Promise.all([buildApp(keyA), buildApp(keyB)]);
    try {
      const path = '/api/job-cards/interventions/operations-report?metric=REASONS&limit=1';
      const first = await previous.inject(path);
      expect(first.statusCode).toBe(200);
      const staleCursor = first.json().detail.nextCursor as string;
      expect(staleCursor).toEqual(expect.any(String));

      await expectPreviousProcessCursorRejected(
        current, '/api/job-cards/interventions/operations-report?metric=REASONS', staleCursor,
      );

      const restart = await current.inject(path);
      expect(restart.statusCode).toBe(200);
      expect(restart.json().detail.items.map((item: { sourceId: string }) => item.sourceId))
        .toEqual([offerA]);
      const freshCursor = restart.json().detail.nextCursor as string;
      expect(freshCursor).toEqual(expect.any(String));
      expect(freshCursor).not.toBe(staleCursor);

      const continuation = await current.inject(cursorUrl(path, freshCursor));
      expect(continuation.statusCode).toBe(200);
      expect(continuation.json().detail.items.map((item: { sourceId: string }) => item.sourceId))
        .toEqual([offerB]);
      expect(continuation.json().detail.nextCursor).toBeNull();
    } finally {
      await previous.close();
      await current.close();
    }
  });

  it('reaches the version gate only after this process accepts the signature', async () => {
    const app = await buildApp(keyB);
    try {
      // The previous release's version 1 payload shape, signed by the current
      // process, still reaches the 409 restart gate.
      const versionOne = [1, organizationId, 'ALL', now.toISOString(),
        [0, null, 0, null, jobA], 'ALL'];
      const sameKey = await app.inject(cursorUrl(
        '/api/job-cards/interventions',
        signedCursor(keyB, 'job-intervention-queue\0', versionOne),
      ));
      expect(sameKey.statusCode).toBe(409);
      expect(sameKey.json()).toMatchObject({ code: 'CURSOR_RESTART_REQUIRED' });

      // The same payload signed by the old process fails the signature check
      // first, so it never reaches the version comparison.
      const previousKey = await app.inject(cursorUrl(
        '/api/job-cards/interventions',
        signedCursor(keyA, 'job-intervention-queue\0', versionOne),
      ));
      expect(previousKey.statusCode).toBe(400);
      expect(previousKey.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        details: { fieldErrors: { cursor: 'cursor geçersizdir.' } },
      });
    } finally {
      await app.close();
    }
  });
});
