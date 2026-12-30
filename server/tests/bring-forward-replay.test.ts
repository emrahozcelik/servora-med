import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { JobCardRepository, MeetingSnapshotReader } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

function completed(role: JobCardActor['role'] = 'MANAGER') {
  const actor = { id: randomUUID(), organizationId: randomUUID(), role };
  const current = { ...actor, isActive: true };
  const input = { type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', expectedVisitCycle: null,
    expectedVersion: 1, clientActionId: randomUUID(), customerId: randomUUID(), scheduledAt: '2099-01-05T09:00:00Z' };
  const job = { ...input, id: randomUUID(), assignedTo: role === 'STAFF' ? actor.id : randomUUID() };
  const receipt = { jobCardId: job.id, jobCardVersion: 2, scheduledAt: input.scheduledAt };
  // The request sees a visible card. The replay snapshot can observe a change
  // after that initial check, even if the session still carries the old role.
  const snapshot = {
    getAssignee: vi.fn(async () => current),
    findJobCard: vi.fn(async () => job),
  };
  const repository = {
    findJobCard: vi.fn().mockResolvedValue({ ...job }),
    executeCriticalAction: async () => ({ kind: 'replay', response: receipt }),
    withMeetingSnapshot: async <T>(read: (reader: MeetingSnapshotReader) => Promise<T>) =>
      read(snapshot as unknown as MeetingSnapshotReader),
  };
  const service = new JobCardService(repository as unknown as JobCardRepository);
  return { actor, current, job, snapshot, receipt, repository, retry: () => service.bringForward(actor, job.id, input) };
}

describe('bring-forward completed receipt visibility', () => {
  it.each([{ role: 'STAFF' }, { role: 'ADMIN' }, { isActive: false },
    { organizationId: randomUUID() }, { id: randomUUID() }])('denies changed identity or authority %o', async change => {
    const { current, retry } = completed();
    Object.assign(current, change);
    await expect(retry()).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });

  it('fails closed when no current snapshot can be supplied', async () => {
    const { repository, retry } = completed();
    Reflect.deleteProperty(repository, 'withMeetingSnapshot');
    await expect(retry()).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
  });

  it('hides the receipt from staff after reassignment', async () => {
    const { job, retry } = completed('STAFF');
    job.assignedTo = randomUUID();
    await expect(retry()).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
  });

  it.each(['STAFF', 'MANAGER'] as const)('preserves the original receipt for an authorized %s', async role => {
    const { actor, job, snapshot, repository, retry, receipt } = completed(role);
    await expect(retry()).resolves.toEqual(receipt);
    expect(repository.findJobCard).toHaveBeenCalledTimes(1);
    expect(snapshot.getAssignee).toHaveBeenCalledWith(actor.organizationId, actor.id);
    expect(snapshot.findJobCard).toHaveBeenCalledWith(actor.organizationId, job.id);
  });
});
