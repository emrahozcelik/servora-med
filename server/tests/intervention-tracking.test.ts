import { describe, expect, it, vi } from 'vitest';

import { InterventionTrackingService } from '../src/modules/job-cards/intervention-tracking.js';

const manager = { id: 'manager', role: 'MANAGER' as const, organizationId: 'organization' };
const now = new Date('2026-12-02T12:00:00.000Z');

describe('RESCUE-005/C3 tracking service', () => {
  it('scopes the read to the actor with the default page size and rejects filters and staff', async () => {
    const read = vi.fn().mockResolvedValue({ rows: [], totalJobs: 0, nextRefreshAt: null });
    const service = new InterventionTrackingService({ read }, () => now);
    await expect(service.list(manager, {})).resolves.toEqual({
      evaluatedAt: now.toISOString(), dataScope: 'ALL', totalJobs: 0, nextRefreshAt: null, items: [], nextCursor: null,
    });
    expect(read).toHaveBeenCalledExactlyOnceWith({
      organizationId: manager.organizationId, evaluatedAt: now, dataScope: 'ALL', limit: 26, after: null,
    });
    await expect(service.list(manager, { filter: 'ALL' })).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.list({ ...manager, role: 'STAFF' }, {})).rejects.toMatchObject({ statusCode: 403 });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
