import Fastify from 'fastify';
import { expect, it, vi } from 'vitest';

import { jobCardRoutes } from '../src/modules/job-cards/routes.js';
import type { JobCardService } from '../src/modules/job-cards/service.js';
import { InterventionQueueService, type InterventionPage } from '../src/modules/job-cards/intervention-queue.js';

it('dispatches the authenticated interventions collection read before the job detail route', async () => {
  const manager = { id: '11111111-1111-1111-1111-111111111111',
    organizationId: '22222222-2222-2222-2222-222222222222', role: 'MANAGER' as const };
  const page: InterventionPage = {
    evaluatedAt: '2026-11-30T10:00:00.000Z', nextRefreshAt: null, policyVersion: 1,
    items: [], nextCursor: null, totals: { jobs: 0, cases: 0 },
    filterCounts: { ALL: 0, APPOINTMENT_RISK: 0, CHANGE_REQUEST: 0,
      ASSIGNMENT_OFFER: 0, UNACCEPTED_PAST_START: 0 },
  };
  const list = vi.fn(async () => page);
  const app = Fastify();
  try {
    await app.register(jobCardRoutes, {
      prefix: '/api/job-cards',
      service: {} as JobCardService,
      interventionQueue: { list },
      authenticate: async (request) => { request.currentUser = { ...manager } as never; },
    });
    const response = await app.inject('/api/job-cards/interventions?limit=7');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.json()).toEqual(page);
    expect(list).toHaveBeenCalledExactlyOnceWith(manager, { limit: '7' });
  } finally {
    await app.close();
  }
});

it('checks management roles and rejects invalid query values before touching the reader', async () => {
  const read = vi.fn(async () => { throw new Error('Unexpected intervention queue read'); });
  const queue = new InterventionQueueService({ read });
  const actor = { id: 'manager-id', organizationId: 'org-id', role: 'MANAGER' as const };
  await expect(queue.list({ ...actor, role: 'STAFF' }, { filter: 'invalid' }))
    .rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  for (const query of [{ filter: 'UNKNOWN' }, { limit: '101' }, { offset: '1' }, { cursor: ['a', 'b'] }]) {
    await expect(queue.list(actor, query)).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  }
  expect(read).not.toHaveBeenCalled();
});
