import { createHmac } from 'node:crypto';

import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { toErrorResponse } from '../src/errors/index.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import { InterventionHistoryService } from '../src/modules/job-cards/intervention-history.js';
import { InterventionOperationsReportService } from '../src/modules/job-cards/intervention-operations-report.js';
import { InterventionQueueService } from '../src/modules/job-cards/intervention-queue.js';
import { InterventionTrackingService } from '../src/modules/job-cards/intervention-tracking.js';

/**
 * DATA-001 slice B (B-D2/B-D3): the retired `dataScope` query key is rejected
 * with the ordinary 400 validation error on all four intervention reads, and a
 * version 1 cursor is rejected through the existing 409 restart path.
 */
const manager = {
  id: '11111111-1111-1111-1111-111111111111',
  organizationId: '22222222-2222-2222-2222-222222222222',
  role: 'MANAGER' as const,
};
const now = new Date('2026-12-03T10:00:00.000Z');
const cursorKey = Buffer.alloc(32, 7);

const ROUTES = [
  { name: 'queue', url: '/api/job-cards/interventions', domain: 'job-intervention-queue\0' },
  { name: 'history', url: '/api/job-cards/interventions/history', domain: 'job-intervention-history\0' },
  { name: 'tracking', url: '/api/job-cards/interventions/tracking', domain: 'job-intervention-tracking\0' },
  {
    name: 'report',
    url: '/api/job-cards/interventions/operations-report?metric=REASONS',
    domain: 'intervention-operations-report-v2\0',
  },
] as const;

function sign(domain: string, payload: string) {
  return createHmac('sha256', cursorKey).update(domain).update(payload).digest();
}

function encodeCursor(domain: string, value: unknown) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${payload}.${sign(domain, payload).toString('base64url')}`;
}

/** The exact version 1 payload shapes signed by the previous release. */
function version1Cursor(name: (typeof ROUTES)[number]['name'], domain: string) {
  const at = now.toISOString();
  const jobId = '33333333-3333-3333-3333-333333333333';
  if (name === 'queue') return encodeCursor(domain, [1, manager.organizationId, 'ALL', at, [0, null, 0, null, jobId], 'ALL']);
  if (name === 'tracking') {
    return encodeCursor(domain, [1, manager.organizationId, at,
      ['2026-12-03T09:00:00.000000Z', '2026-12-03T08:00:00.000000Z', jobId], 'ALL']);
  }
  if (name === 'history') {
    return encodeCursor(domain, [1, manager.organizationId, 'ALL', '2026-12-03', '2026-12-03', 'UTC',
      '2026-12-03T00:00:00.000000Z', '2026-12-04T00:00:00.000000Z', at,
      '2026-12-03T09:00:00.000000Z', 0, jobId, 'ALL']);
  }
  return encodeCursor(domain, {
    organizationId: manager.organizationId,
    selection: { dataScope: 'ALL', fromDate: null, toDate: null, metric: 'REASONS' },
    evaluatedAt: at,
    range: { fromDate: '2026-12-03', toDate: '2026-12-03', timeZone: 'UTC',
      startAt: '2026-12-03T00:00:00.000000Z', endExclusiveAt: '2026-12-04T00:00:00.000000Z' },
    snapshotFingerprint: 'stale',
    after: [null, 'REASONS', jobId],
  });
}

async function buildApp() {
  const read = vi.fn(async () => { throw new Error('Unexpected intervention read'); });
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    const response = toErrorResponse(error);
    reply.status(response.statusCode).send(response.body);
  });
  await app.register(jobCardRoutes, {
    prefix: '/api/job-cards',
    service: {} as JobCardService,
    interventionQueue: new InterventionQueueService({ read }, () => now, cursorKey),
    interventionHistory: new InterventionHistoryService({ read }, () => now, cursorKey),
    interventionTracking: new InterventionTrackingService({ read }, () => now, cursorKey),
    interventionOperationsReport: new InterventionOperationsReportService({ read }, () => now, cursorKey),
    authenticate: async request => { request.currentUser = { ...manager } as never; },
  });
  return { app, read };
}

describe('intervention data scope retirement', () => {
  it('rejects dataScope=ALL, BUSINESS and DEMO with 400 on every intervention read', async () => {
    const { app, read } = await buildApp();
    try {
      for (const route of ROUTES) {
        for (const dataScope of ['ALL', 'BUSINESS', 'DEMO']) {
          const separator = route.url.includes('?') ? '&' : '?';
          const response = await app.inject(`${route.url}${separator}dataScope=${dataScope}`);
          expect(response.statusCode, `${route.name} ${dataScope}`).toBe(400);
          expect(response.json()).toMatchObject({
            code: 'VALIDATION_ERROR',
            details: { fieldErrors: { dataScope: 'dataScope geçersizdir.' } },
          });
        }
      }
      expect(read).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('rejects a version 1 cursor with 409 CURSOR_RESTART_REQUIRED on every paged read', async () => {
    const { app, read } = await buildApp();
    try {
      for (const route of ROUTES) {
        const cursor = version1Cursor(route.name, route.domain);
        const separator = route.url.includes('?') ? '&' : '?';
        const response = await app.inject(`${route.url}${separator}cursor=${encodeURIComponent(cursor)}`);
        expect(response.statusCode, route.name).toBe(409);
        expect(response.json(), route.name).toMatchObject({ code: 'CURSOR_RESTART_REQUIRED' });
      }
      expect(read).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
