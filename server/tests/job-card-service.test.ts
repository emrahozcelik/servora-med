import { describe, expect, it, vi } from 'vitest';

import { AppError } from '../src/errors/index.js';
import type {
  CriticalActionClaim,
  CriticalActionWorkResult,
  JobCardRepository,
  JobCardTransaction,
  ActiveManagementRecipient,
  LifecycleIntentClaim,
  LifecycleIntentReservation,
  LifecycleIntentReservationInput,
  LifecyclePairSnapshot,
} from '../src/modules/job-cards/repository.js';
import type { NotificationAppendInput } from '../src/modules/notifications/types.js';
import type { RealtimeEventPublisher } from '../src/modules/realtime/event-bus.js';
import type { RealtimeEventRecord } from '../src/modules/realtime/types.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type {
  JobCard,
  JobCardActivityEvent,
  JobCardActor,
} from '../src/modules/job-cards/types.js';
import type { AppendJobActionLocationInput } from '../src/modules/job-cards/location-types.js';

function advancingClock(): () => Date {
  let step = 0;
  return () => new Date(Date.UTC(2026, 6, 19, 14, 30, 0, step++));
}

type Activity = { event: JobCardActivityEvent; jobCardId: string; actorId: string; clientActionId: string };

class MemoryJobCardRepository implements JobCardRepository {
  job: JobCard = {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'ACCEPTED',
    version: 1, title: 'Klinik teslimi', customerId: 'customer-1', contactId: null,
    assignedTo: 'staff-1', createdBy: 'staff-1', priority: 'normal', dueDate: null,
    description: null, scheduledAt: '2026-07-16T11:30:00.000Z',
    scheduledEndsAt: '2026-07-16T12:00:00.000Z',
  };
  activities: Activity[] = [];
  realtimeEvents: RealtimeEventRecord[] = [];
  notificationAppends: NotificationAppendInput[] = [];
  nextCriticalResult: 'completed' | 'replay' = 'completed';
  completed = new Map<string, unknown>();
  processing = new Set<string>();
  failActivity = false;
  failLocation = false;
  beforeCriticalWork?: () => void;
  locationAppends: AppendJobActionLocationInput[] = [];
  // 049 test-double clock + intent rows. The fake DB clock defaults to real
  // time; tests asserting exact business instants set intentClock explicitly.
  intentClock = new Date();
  intentRows = new Map<string, {
    state: 'PENDING' | 'COMPLETED' | 'FAILED';
    reservedAt: Date;
    response: unknown;
    requestHash: string | undefined;
  }>();

  private persistedDetail() {
    return {
      ...this.job,
      assignee: { id: this.job.assignedTo, name: 'Staff One' },
      customer: this.job.customerId ? { id: this.job.customerId, name: 'Demo Klinik' } : null,
      contact: null,
      lifecycle: {
        createdAt: '2026-07-13T10:00:00.000Z',
        acceptedAt: '2026-07-13T10:05:00.000Z',
        acceptedBy: { id: 'staff-1', name: 'Staff One' },
        startedAt: null, submittedAt: null, submittedBy: null,
        submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null,
        revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
        cancelledAt: null, cancelledBy: null, cancelReason: null,
        cancelledFromStatus: null,
      },
    };
  }

  async findCompletedCriticalAction<T>(claim: CriticalActionClaim): Promise<T | null> {
    const key = `${claim.organizationId}:${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
    return (this.completed.get(key) as T | undefined) ?? null;
  }

  async findJobCard(organizationId: string, id: string) {
    return this.job.organizationId === organizationId && this.job.id === id ? { ...this.job } : null;
  }

  async findJobCardDetail(organizationId: string, id: string) {
    return this.job.organizationId === organizationId && this.job.id === id
      ? this.persistedDetail() as never
      : null;
  }

  async getAssignee() {
    return { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true };
  }

  async getOrganizationTimezone() {
    return 'Europe/Istanbul';
  }

  async listActiveOnSiteJobs() { return []; }

  async listRecentOnSiteVisits() { return []; }

  async getSubmissionCustomer() {
    return { id: 'customer-1', organizationId: 'org-1', status: 'active' as const };
  }

  async getSubmissionMeetingDetails() { return null; }

  async getSubmissionDeliveryItems() { return []; }

  async executeCriticalAction<T>(claim: CriticalActionClaim, work: (tx: JobCardTransaction) => Promise<CriticalActionWorkResult<T>>) {
    const key = `${claim.organizationId}:${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
    if (this.completed.has(key)) return { kind: 'replay' as const, response: this.completed.get(key) as T, realtimeEvents: [] as const };
    if (this.processing.has(key)) return { kind: 'processing' as const };
    this.processing.add(key);
    const jobBefore = { ...this.job };
    const activityCount = this.activities.length;
    const locationCount = this.locationAppends.length;
    const tx = this.transaction();
    try {
      this.beforeCriticalWork?.();
      const workResult = await work(tx);
      this.completed.set(key, workResult.response);
      if (this.nextCriticalResult === 'replay') {
        return { kind: 'replay' as const, response: workResult.response, realtimeEvents: [] as const };
      }
      return { kind: 'completed' as const, response: workResult.response, realtimeEvents: workResult.realtimeEvents };
    } catch (error) {
      this.job = jobBefore;
      this.activities.splice(activityCount);
      this.locationAppends.splice(locationCount);
      throw error;
    } finally { this.processing.delete(key); }
  }

  private transaction(): JobCardTransaction {
    return {
      getJob: async (organizationId, id) =>
        this.job.organizationId === organizationId && this.job.id === id ? { ...this.job } : null,
      getJobForUpdate: async (organizationId, id) =>
        this.job.organizationId === organizationId && this.job.id === id ? { ...this.job } : null,
      // In-memory fake: no card is a sale-linked delivery.
      getDeliverySourceSaleId: async () => null,
      getJobDeliveryScope: async () => ({ dataClass: 'BUSINESS', demoDatasetId: null }),
      getJobDetail: async (organizationId, id) =>
        this.job.organizationId === organizationId && this.job.id === id
          ? this.persistedDetail() as never
          : null,
      getNoteAuthorSnapshot: async () => ({
        id: 'staff-1',
        name: 'Staff One',
        role: 'STAFF' as const,
        isActive: true,
      }),
      transitionWithVersion: async (input) => {
        if (this.job.id !== input.jobCardId || this.job.version !== input.expectedVersion) return null;
        this.job = { ...this.job, status: input.status, version: this.job.version + 1 };
        return { ...this.job };
      },
      markDeliveryEvidence: async () => true,
      createMeetingDetails: async () => { throw new Error('unused'); },
      getAssigneeForUpdate: async () => ({
        id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true,
      }),
      getOrganizationTimezone: async () => 'Europe/Istanbul',
      findCustomerVisitDuplicate: async () => null,
      listActiveOnSiteJobs: async () => [],
      listRecentOnSiteVisits: async () => [],
      createNote: async (input) => ({
        id: input.id,
        jobCardId: input.jobCardId,
        note: input.note,
        author: {
          id: input.authorId,
          name: input.authorNameSnapshot,
          role: input.authorRoleSnapshot,
          source: 'SNAPSHOT' as const,
        },
        workflowStage: input.workflowStage,
        context: input.context,
        relatedActivityId: input.relatedActivityId,
        recordVersion: 1 as const,
        createdAt: '2026-07-19T14:30:00.000Z',
      }),
      appendActivity: async (input) => {
        if (this.failActivity) throw new Error('activity failed');
        this.activities.push({ event: input.event, jobCardId: input.jobCardId, actorId: input.actorId, clientActionId: input.clientActionId });
        return { id: `activity-${this.activities.length}`, createdAt: new Date('2026-07-19T14:30:00.000Z') };
      },
      getCurrentScheduleRevisionNo: async () => 1,
      getScheduleRevision: async () => ({
        revisionNo: 1, scheduledAt: null, scheduledEndsAt: null,
        dueDate: null, createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      getNextSubmittedSeqNo: async () => 1,
      appendAccountabilityFact: async () => ({ id: 'fact-1' }),
      getLatestSubmittedFact: async () => null,
      insertSubmissionEpisodeActivation: async () => ({ id: 'activation-1', created: true }),
      getSubmissionEpisodeActivation: async () => null,
      getAssigneeAtInstant: async () => null,
      getJobLifecycleInstants: async () => ({
        acceptedAt: new Date('2026-01-01T00:00:00.000Z'),
        startedAt: new Date('2026-01-01T00:00:00.000Z'),
        revisionRequestedAt: null,
      }),
      insertOverdueIncident: async () => ({ id: 'incident-1', created: true }),
      recoverOverdueIncident: async () => undefined,
      recoverOverdueIncidentEpisode: async () => undefined,
      listOpenDeadlineIncidents: async () => [],
      endOverdueIncidentEpisode: async () => [],
      hasOpenDeadlineOverdueIncident: async () => false,
      appendJobActionLocation: async (location) => {
        if (this.failLocation) throw new Error('location failed');
        this.locationAppends.push(location);
        return { ...location, id: `location-${this.locationAppends.length}`, createdAt: new Date() };
      },
      findStartActionLocationForComparison: async (organizationId, jobCardId) => {
        const row = this.locationAppends.find((entry) =>
          entry.organizationId === organizationId && entry.jobCardId === jobCardId
          && entry.action === 'JOB_STARTED' && entry.capture.outcome === 'CAPTURED');
        if (!row || row.capture.outcome !== 'CAPTURED') return null;
        return {
          activityId: row.activityId,
          latitude: row.capture.latitude,
          longitude: row.capture.longitude,
          accuracyMeters: row.capture.accuracyMeters,
        };
      },
      appendRealtimeEvent: async (input) => {
        const record: RealtimeEventRecord = { ...input, id: BigInt(this.realtimeEvents.length + 1) };
        this.realtimeEvents.push(record);
        return record;
      },
      listActiveManagementRecipients: async (): Promise<readonly ActiveManagementRecipient[]> => [
        { id: 'manager-1', role: 'MANAGER', isActive: true },
        { id: 'admin-1', role: 'ADMIN', isActive: true },
        { id: 'inactive-manager', role: 'MANAGER', isActive: false },
      ],
      appendNotifications: async (input) => {
        this.notificationAppends.push(input);
        return [];
      },
      appendWebPushDeliveries: async () => [],
      // This legacy fixture never creates an assignment offer. The
      // RESCUE-004/A reacquire guard therefore reads the latest offer as
      // absent and performs no occupancy check, exactly like a real legacy
      // job that was never offered.
      getLatestAssignmentOffer: async () => null,
      getAssignee: async () => ({
        id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true,
      }),
      getSubmissionCustomer: async () => ({
        id: 'customer-1', organizationId: 'org-1', status: 'active' as const,
      }),
      getSubmissionMeetingDetails: async () => null,
      getSubmissionDeliveryItems: async () => [],
    };
  }

  private intentKey(claim: { organizationId: string; userId: string; clientActionId: string; operationKey: string }) {
    return `${claim.organizationId}:${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
  }

  private intentConflict(kind: 'VERSION_CONFLICT' | 'ACTION_IN_PROGRESS' | 'CLIENT_ACTION_REUSED' | 'JOB_CARD_NOT_FOUND'): never {
    const statusCode = kind === 'JOB_CARD_NOT_FOUND' ? 404 : 409;
    const message =
      kind === 'VERSION_CONFLICT'
        ? 'JobCard ba\u015fka bir i\u015flem taraf\u0131ndan g\u00fcncellendi.'
        : kind === 'ACTION_IN_PROGRESS'
          ? 'Ayn\u0131 i\u015flem halen devam ediyor.'
          : kind === 'JOB_CARD_NOT_FOUND'
            ? 'JobCard bulunamad\u0131.'
            : 'clientActionId farkl\u0131 bir i\u015flem i\u00e7eri\u011fiyle yeniden kullan\u0131lamaz.';
    throw new AppError(kind, statusCode, message);
  }

  // SALE-002 §4.2: the fake card has no visit/sale partner, so every pair read
  // reports "no pair" and the command stays on its single-card path.
  async getActiveSaleForVisit(): Promise<null> {
    return null;
  }

  async getSaleSourceVisit(): Promise<null> {
    return null;
  }

  async findLifecycleActionIdentities(): Promise<[]> {
    return [];
  }

  async getLifecyclePair(): Promise<LifecyclePairSnapshot | null> {
    return {
      cardId: this.job.id,
      cardType: this.job.type,
      cardStatus: this.job.status,
      cardVersion: this.job.version,
      cardAssignedTo: this.job.assignedTo,
      visit: null,
      sale: null,
    };
  }

  async findCompletedLifecycleIntent<T>(claim: LifecycleIntentClaim): Promise<T | null> {
    const row = this.intentRows.get(this.intentKey(claim));
    if (!row || row.state !== 'COMPLETED') return null;
    if (claim.requestHash !== undefined && row.requestHash !== claim.requestHash) {
      this.intentConflict('CLIENT_ACTION_REUSED');
    }
    return row.response as T;
  }

  async reserveLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    input: LifecycleIntentReservationInput,
  ): Promise<
    | { kind: 'reserved'; reservation: LifecycleIntentReservation }
    | { kind: 'replay'; response: T; reservedAt: Date }
  > {
    // Mirrors the production reservation ordering: org-scoped job resolution,
    // completed-receipt recheck, intent-row checks, version fence, clock
    // sample, eligibility preflight, then the PENDING insert.
    if (claim.organizationId !== this.job.organizationId) this.intentConflict('JOB_CARD_NOT_FOUND');
    const key = this.intentKey(claim);
    const completed = this.completed.get(key);
    if (completed !== undefined) {
      return { kind: 'replay', response: completed as T, reservedAt: new Date(this.intentClock) };
    }
    if (this.processing.has(key)) this.intentConflict('ACTION_IN_PROGRESS');
    const row = this.intentRows.get(key);
    if (row) {
      if (claim.requestHash !== undefined && row.requestHash !== claim.requestHash) {
        this.intentConflict('CLIENT_ACTION_REUSED');
      }
      if (row.state === 'COMPLETED') {
        return { kind: 'replay', response: row.response as T, reservedAt: row.reservedAt };
      }
      if (row.state === 'PENDING') this.intentConflict('ACTION_IN_PROGRESS');
      if (row.state === 'FAILED') throw new AppError('LIFECYCLE_INTENT_FAILED', 409, 'Failed identity cannot renew.');
    }
    if (claim.expectedVersion !== this.job.version) this.intentConflict('VERSION_CONFLICT');
    const reservedAt = new Date(this.intentClock);
    // SALE-002 §4.6: preflight receives every locked card by id.
    if (input.preflight) {
      await input.preflight(
        this.transaction(), new Map([[this.job.id, this.job]]), reservedAt,
      );
    }
    this.intentRows.set(key, {
      state: 'PENDING', reservedAt, response: null, requestHash: claim.requestHash,
    });
    return { kind: 'reserved', reservation: { intentId: key, reservedAt } };
  }

  async finalizeLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    reservation: LifecycleIntentReservation,
    work: (tx: JobCardTransaction) => Promise<CriticalActionWorkResult<T>>,
    options: {
      jobCardId: string;
      lockUsers?: (transaction: JobCardTransaction) => Promise<void>;
    },
  ): Promise<
    | { kind: 'completed'; response: T; realtimeEvents: readonly RealtimeEventRecord[] }
    | { kind: 'replay'; response: T; realtimeEvents: readonly RealtimeEventRecord[] }
  > {
    const tx = this.transaction();
    if (options.lockUsers) await options.lockUsers(tx);
    const key = this.intentKey(claim);
    const row = this.intentRows.get(key);
    if (!row) this.intentConflict('JOB_CARD_NOT_FOUND');
    const current = this.intentRows.get(key)!;
    if (claim.requestHash !== undefined && current.requestHash !== claim.requestHash) {
      this.intentConflict('CLIENT_ACTION_REUSED');
    }
    if (current.state === 'COMPLETED') {
      return { kind: 'replay', response: current.response as T, realtimeEvents: [] };
    }
    if (current.state !== 'PENDING' || current.reservedAt.getTime() !== reservation.reservedAt.getTime()) {
      this.intentConflict('ACTION_IN_PROGRESS');
    }
    const jobBefore = { ...this.job };
    const activityCount = this.activities.length;
    const locationCount = this.locationAppends.length;
    try {
      this.beforeCriticalWork?.();
      const workResult = await work(tx);
      current.state = 'COMPLETED';
      current.response = workResult.response;
      if (this.nextCriticalResult === 'replay') {
        return { kind: 'replay', response: workResult.response, realtimeEvents: [] };
      }
      return {
        kind: 'completed',
        response: workResult.response,
        realtimeEvents: workResult.realtimeEvents,
      };
    } catch (error) {
      this.job = jobBefore;
      this.activities.splice(activityCount);
      this.locationAppends.splice(locationCount);
      current.state = 'FAILED';
      throw error;
    }
  }
}

const staff: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
const manager: JobCardActor = { id: 'manager-1', organizationId: 'org-1', role: 'MANAGER' };
const admin: JobCardActor = { id: 'admin-1', organizationId: 'org-1', role: 'ADMIN' };
const input = { expectedVersion: 1, clientActionId: 'action-1' };

describe('JobCardService critical command foundation', () => {
  it('starts a JobCard, increments version, and appends one canonical activity', async () => {
    const repository = new MemoryJobCardRepository();
    const result = await new JobCardService(repository).start(staff, 'job-1', input);
    expect(result).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(repository.activities).toEqual([{ event: 'JOB_STARTED', jobCardId: 'job-1', actorId: 'staff-1', clientActionId: 'action-1' }]);
  });

  it('replays the completed mutation without another mutation or event', async () => {
    const repository = new MemoryJobCardRepository();
    const service = new JobCardService(repository, advancingClock());
    const first = await service.start(staff, 'job-1', input);
    const duplicate = await service.start(staff, 'job-1', input);

    expect(duplicate).toEqual(first);
    expect(repository.job.version).toBe(2);
    expect(repository.activities).toHaveLength(1);
  });

  it('returns ACTION_IN_PROGRESS for a live duplicate claim', async () => {
    const repository = new MemoryJobCardRepository();
    repository.processing.add('org-1:staff-1:action-1:JOB_START:job-1');
    await expect(new JobCardService(repository).start(staff, 'job-1', input)).rejects.toMatchObject({
      code: 'ACTION_IN_PROGRESS', statusCode: 409,
    });
  });

  it('returns VERSION_CONFLICT without mutation or activity for stale input', async () => {
    const repository = new MemoryJobCardRepository();
    await expect(new JobCardService(repository).start(staff, 'job-1', { ...input, expectedVersion: 9 }))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toHaveLength(0);
  });

  it('rolls back the mutation if activity append fails', async () => {
    const repository = new MemoryJobCardRepository(); repository.failActivity = true;
    await expect(new JobCardService(repository).start(staff, 'job-1', input)).rejects.toThrow('activity failed');
    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toHaveLength(0);
  });

  it('rejects cross-organization access without revealing the JobCard', async () => {
    const repository = new MemoryJobCardRepository();
    await expect(new JobCardService(repository).start({ ...staff, organizationId: 'org-2' }, 'job-1', input))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
  });

  it.each([manager, admin] as const)('rejects %s START when geolocation is disabled without mutation', async (actor) => {
    const repository = new MemoryJobCardRepository();

    await expect(new JobCardService(repository).start(actor, 'job-1', input))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toHaveLength(0);
    expect(repository.realtimeEvents).toHaveLength(0);
    expect(repository.notificationAppends).toHaveLength(0);
    expect(repository.locationAppends).toHaveLength(0);
    expect(repository.completed.size).toBe(0);
  });

  it('rejects an unassigned Staff START without mutation when geolocation is disabled', async () => {
    const repository = new MemoryJobCardRepository();

    await expect(new JobCardService(repository).start({ ...staff, id: 'staff-2' }, 'job-1', input))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toHaveLength(0);
    expect(repository.realtimeEvents).toHaveLength(0);
    expect(repository.notificationAppends).toHaveLength(0);
  });
});

describe('JobCardService action-scoped start location', () => {
  const captured = {
    outcome: 'captured' as const,
    latitude: 39.92077,
    longitude: 32.85411,
    accuracyMeters: 24,
    capturedAt: '2026-07-21T09:15:30+03:00',
  };

  function enabledService(
    repository = new MemoryJobCardRepository(),
    options: {
      quota?: { reserve: ReturnType<typeof vi.fn> };
      now?: () => Date;
    } = {},
  ) {
    const reverse = vi.fn().mockResolvedValue({
      neighborhood: 'Kızılay',
      district: 'Çankaya',
      city: 'Ankara',
      approximateLabel: 'Kızılay, Çankaya / Ankara',
    });
    const quota = options.quota ?? {
      reserve: vi.fn().mockResolvedValue({
        allowed: true, userUsed: 1, organizationUsed: 1, globalUsed: 1,
      }),
    };
    const service = new JobCardService(repository, options.now, undefined, {
      enabled: true,
      reverseGeocoder: { reverse },
      quotaGuard: quota,
    });
    return { repository, reverse, service, quota };
  }

  it('preflights, geocodes, and appends the captured outcome beside JOB_STARTED', async () => {
    const { repository, reverse, service, quota } = enabledService();
    await service.start(staff, 'job-1', { ...input, locationCapture: captured });

    expect(quota.reserve).toHaveBeenCalledOnce();
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toEqual([
      expect.objectContaining({
        jobCardId: 'job-1',
        activityId: 'activity-1',
        actorUserId: 'staff-1',
        action: 'JOB_STARTED',
        capture: expect.objectContaining({
          outcome: 'CAPTURED',
          geocodingStatus: 'RESOLVED',
          geocodingProvider: 'GOOGLE',
          approximateLabel: 'Kızılay, Çankaya / Ankara',
        }),
      }),
    ]);
    const publicRealtimeEnvelope = JSON.stringify(
      repository.realtimeEvents,
      (_key, value) => typeof value === 'bigint' ? value.toString() : value,
    );
    expect(publicRealtimeEnvelope).not.toContain('39.92077');
    expect(publicRealtimeEnvelope).not.toContain('Kızılay');
    expect(publicRealtimeEnvelope).not.toContain('accuracyMeters');
  });

  it('skips provider I/O when quota is denied but still starts the job', async () => {
    const { repository, reverse, service, quota } = enabledService(undefined, {
      quota: {
        reserve: vi.fn().mockResolvedValue({
          allowed: false, reason: 'USER_DAILY_LIMIT',
        }),
      },
    });
    await service.start(staff, 'job-1', { ...input, locationCapture: captured });

    expect(quota.reserve).toHaveBeenCalledOnce();
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends[0]?.capture).toMatchObject({
      outcome: 'CAPTURED',
      geocodingStatus: 'FAILED',
      geocodingProvider: null,
      approximateLabel: null,
    });
    expect(repository.job.status).toBe('IN_PROGRESS');
  });

  it.each([
    'PERMISSION_DENIED',
    'POSITION_UNAVAILABLE',
    'TIMEOUT',
    'UNSUPPORTED',
    'UNKNOWN',
  ] as const)('starts with unavailable %s capture, persisting the evidence without provider I/O', async (reason) => {
    const { repository, reverse, service, quota } = enabledService();
    const result = await service.start(staff, 'job-1', {
      ...input,
      clientActionId: `unavailable-${reason}`,
      locationCapture: { outcome: 'unavailable', reason },
    });

    expect(result).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(quota.reserve).not.toHaveBeenCalled();
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.activities.map((activity) => activity.event)).toEqual(['JOB_STARTED']);
    expect(repository.locationAppends).toEqual([
      expect.objectContaining({
        jobCardId: 'job-1',
        activityId: 'activity-1',
        actorUserId: 'staff-1',
        action: 'JOB_STARTED',
        capture: { outcome: 'UNAVAILABLE', reason },
      }),
    ]);
  });

  it('keeps one transition, activity, and evidence row across a frozen unavailable retry', async () => {
    const { repository, service, quota } = enabledService(undefined, { now: advancingClock() });
    const request = {
      ...input,
      clientActionId: 'retry-unavailable',
      locationCapture: { outcome: 'unavailable' as const, reason: 'PERMISSION_DENIED' as const },
    };
    const first = await service.start(staff, 'job-1', request);
    const replay = await service.start(staff, 'job-1', request);

    expect(replay).toEqual(first);
    expect(repository.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(repository.activities.map((activity) => activity.event)).toEqual(['JOB_STARTED']);
    expect(repository.locationAppends).toHaveLength(1);
    expect(repository.locationAppends[0]?.capture)
      .toMatchObject({ outcome: 'UNAVAILABLE', reason: 'PERMISSION_DENIED' });
    expect(quota.reserve).not.toHaveBeenCalled();
  });

  it('omits the SUBMIT capability flag without the reader gate and includes it with the gate', async () => {
    // P2: the START response replaces web local state, so it must carry the
    // reader-gated capability when requested; previous readers keep the old
    // shape without the key.
    const plain = await enabledService().service.start(staff, 'job-1', {
      ...input,
      clientActionId: 'gate-plain',
      locationCapture: { outcome: 'unavailable', reason: 'TIMEOUT' },
    });
    expect(plain.workflowContext).not.toHaveProperty('submitLocationCaptureEnabled');

    const gated = await enabledService().service.start(staff, 'job-1', {
      ...input,
      clientActionId: 'gate-opt-in',
      locationCapture: { outcome: 'unavailable', reason: 'TIMEOUT' },
    }, { includeSubmitLocationCapability: true });
    expect(gated.workflowContext.submitLocationCaptureEnabled).toBe(true);
  });

  it('retains the presentation gate on an ambiguous START retry', async () => {
    const { service } = enabledService();
    const request = {
      ...input,
      clientActionId: 'retry-gate',
      locationCapture: { outcome: 'unavailable' as const, reason: 'TIMEOUT' as const },
    };
    const presentation = { includeSubmitLocationCapability: true };
    const first = await service.start(staff, 'job-1', request, presentation);
    const replay = await service.start(staff, 'job-1', request, presentation);

    expect(replay).toEqual(first);
    expect(replay.workflowContext.submitLocationCaptureEnabled).toBe(true);
  });

  it('does not call provider for malformed, stale, unauthorized, or ineligible requests', async () => {
    const scenarios: Array<{ actor: JobCardActor; version: number; status?: JobCard['status']; capture: unknown }> = [
      { actor: staff, version: 1, capture: { ...captured, latitude: 91 } },
      { actor: staff, version: 9, capture: captured },
      { actor: { ...staff, id: 'staff-2' }, version: 1, capture: captured },
      { actor: { ...staff, role: 'MANAGER' }, version: 1, capture: captured },
      { actor: staff, version: 1, status: 'IN_PROGRESS', capture: captured },
      { actor: { ...staff, organizationId: 'org-2' }, version: 1, capture: captured },
    ];

    for (const scenario of scenarios) {
      const { repository, reverse, service, quota } = enabledService();
      if (scenario.status) repository.job = { ...repository.job, status: scenario.status };
      await expect(service.start(scenario.actor, 'job-1', {
        expectedVersion: scenario.version,
        clientActionId: `action-${scenario.actor.id}-${scenario.version}`,
        locationCapture: scenario.capture,
      })).rejects.toBeDefined();
      expect(quota.reserve).not.toHaveBeenCalled();
      expect(reverse).not.toHaveBeenCalled();
      expect(repository.job).toMatchObject({ status: scenario.status ?? 'ACCEPTED', version: 1 });
      expect(repository.activities).toHaveLength(0);
      expect(repository.realtimeEvents).toHaveLength(0);
      expect(repository.notificationAppends).toHaveLength(0);
      expect(repository.locationAppends).toEqual([]);
    }
  });

  it.each([manager, admin] as const)('rejects %s START when geolocation is enabled without mutation', async (actor) => {
    const { repository, reverse, service, quota } = enabledService();

    await expect(service.start(actor, 'job-1', {
      ...input,
      locationCapture: captured,
    })).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });

    expect(quota.reserve).not.toHaveBeenCalled();
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toHaveLength(0);
    expect(repository.realtimeEvents).toHaveLength(0);
    expect(repository.notificationAppends).toHaveLength(0);
    expect(repository.locationAppends).toHaveLength(0);
  });

  it('returns a completed replay before calling provider again', async () => {
    const { repository, reverse, service, quota } = enabledService(undefined, {
      now: advancingClock(),
    });
    const request = { ...input, locationCapture: captured };
    const first = await service.start(staff, 'job-1', request);
    const replay = await service.start(staff, 'job-1', request);

    expect(replay).toEqual(first);
    expect(reverse).toHaveBeenCalledOnce();
    expect(quota.reserve).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(1);
  });

  it('keeps the legacy path location-free while the capability is disabled', async () => {
    const repository = new MemoryJobCardRepository();
    const reverse = vi.fn();
    const service = new JobCardService(repository, undefined, undefined, {
      enabled: false,
      reverseGeocoder: { reverse },
    });
    await service.start(staff, 'job-1', { ...input, locationCapture: captured });

    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends).toEqual([]);
  });

  it('continues start with FAILED geocoding and skips low-accuracy address lookup', async () => {
    const failed = enabledService();
    failed.reverse.mockRejectedValueOnce(new Error('provider timeout'));
    await failed.service.start(staff, 'job-1', { ...input, locationCapture: captured });
    expect(failed.repository.locationAppends[0]?.capture)
      .toMatchObject({
        outcome: 'CAPTURED',
        geocodingStatus: 'FAILED',
        geocodingProvider: 'GOOGLE',
      });

    const lowAccuracy = enabledService();
    await lowAccuracy.service.start(staff, 'job-1', {
      ...input,
      clientActionId: 'low-accuracy',
      locationCapture: { ...captured, accuracyMeters: 1_001 },
    });
    expect(lowAccuracy.quota.reserve).not.toHaveBeenCalled();
    expect(lowAccuracy.reverse).not.toHaveBeenCalled();
    expect(lowAccuracy.repository.locationAppends[0]?.capture)
      .toMatchObject({
        outcome: 'CAPTURED',
        geocodingStatus: 'NOT_REQUESTED',
        geocodingProvider: null,
      });
  });

  it('bounds a hanging reverse geocoder and continues the start command', async () => {
    const repository = new MemoryJobCardRepository();
    const reverse = vi.fn(() => new Promise<never>(() => undefined));
    const service = new JobCardService(repository, undefined, undefined, {
      enabled: true,
      reverseGeocoder: { reverse },
      reverseGeocoderTimeoutMs: 1,
    });

    await service.start(staff, 'job-1', { ...input, locationCapture: captured });

    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends[0]?.capture)
      .toMatchObject({ outcome: 'CAPTURED', geocodingStatus: 'FAILED' });
  });

  it('rolls back transition and activity when location append fails', async () => {
    const { repository, service } = enabledService();
    repository.failLocation = true;

    await expect(service.start(staff, 'job-1', { ...input, locationCapture: captured }))
      .rejects.toThrow('location failed');
    expect(repository.job).toMatchObject({ status: 'ACCEPTED', version: 1 });
    expect(repository.activities).toEqual([]);
    expect(repository.locationAppends).toEqual([]);
  });

  it('may call provider after preflight but commits nothing on a transaction race', async () => {
    const { repository, reverse, service } = enabledService();
    repository.beforeCriticalWork = () => {
      repository.job = { ...repository.job, version: 2, status: 'IN_PROGRESS' };
    };

    await expect(service.start(staff, 'job-1', { ...input, locationCapture: captured }))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.activities).toEqual([]);
    expect(repository.locationAppends).toEqual([]);
  });
});

describe('JobCardService action-scoped submit location (slice 1)', () => {
  const captured = {
    outcome: 'captured' as const,
    latitude: 39.92077,
    longitude: 32.85411,
    accuracyMeters: 18,
    capturedAt: '2026-07-21T11:37:00+03:00',
  };
  const submitNote = 'Görev tamamlandı.';

  function enabledSubmitService(
    repository = new MemoryJobCardRepository(),
    options: {
      quota?: { reserve: ReturnType<typeof vi.fn> };
      now?: () => Date;
    } = {},
  ) {
    const reverse = vi.fn().mockResolvedValue({
      neighborhood: 'Kızılay',
      district: 'Çankaya',
      city: 'Ankara',
      approximateLabel: 'Kızılay, Çankaya / Ankara',
    });
    const quota = options.quota ?? {
      reserve: vi.fn().mockResolvedValue({
        allowed: true, userUsed: 1, organizationUsed: 1, globalUsed: 1,
      }),
    };
    const service = new JobCardService(repository, options.now, undefined, {
      enabled: true,
      reverseGeocoder: { reverse },
      quotaGuard: quota,
    });
    return { repository, reverse, service, quota };
  }

  function toInProgressGeneralTask(repository: MemoryJobCardRepository) {
    repository.job = {
      ...repository.job,
      type: 'GENERAL_TASK',
      customerId: null,
    };
  }

  async function startGeneralTask(
    service: JobCardService,
    repository: MemoryJobCardRepository,
    clientActionId: string,
    locationCapture: unknown = captured,
  ) {
    toInProgressGeneralTask(repository);
    await service.start(staff, 'job-1', { ...input, clientActionId, locationCapture });
  }

  it('persists a captured SUBMIT location beside JOB_SUBMITTED_FOR_APPROVAL', async () => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, 'submit-start-1');
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-captured-1',
      note: submitNote,
      locationCapture: captured,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    expect(reverse).toHaveBeenCalledTimes(2);
    expect(repository.locationAppends).toHaveLength(2);
    expect(repository.locationAppends[1]).toMatchObject({
      jobCardId: 'job-1',
      activityId: 'activity-2',
      actorUserId: 'staff-1',
      action: 'JOB_SUBMITTED_FOR_APPROVAL',
      capture: expect.objectContaining({
        outcome: 'CAPTURED',
        geocodingStatus: 'RESOLVED',
        geocodingProvider: 'GOOGLE',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
      }),
    });
    // Existing submit behavior is preserved: one approval notification batch.
    expect(repository.notificationAppends).toHaveLength(1);
    expect(repository.activities.map((activity) => activity.event)).toEqual([
      'JOB_STARTED',
      'JOB_SUBMITTED_FOR_APPROVAL',
    ]);
  });

  it.each([
    'PERMISSION_DENIED',
    'POSITION_UNAVAILABLE',
    'TIMEOUT',
    'UNSUPPORTED',
    'UNKNOWN',
  ] as const)('persists unavailable SUBMIT evidence for %s without blocking', async (reason) => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, `submit-start-${reason}`);
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: `submit-unavailable-${reason}`,
      note: submitNote,
      locationCapture: { outcome: 'unavailable', reason },
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    // Only the START capture used the provider; the unavailable SUBMIT did not.
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(2);
    expect(repository.locationAppends[1]).toMatchObject({
      action: 'JOB_SUBMITTED_FOR_APPROVAL',
      activityId: 'activity-2',
      capture: { outcome: 'UNAVAILABLE', reason },
    });
  });

  it('does not suppress a later captured SUBMIT after an unavailable START', async () => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, 'start-unavailable-captured', {
      outcome: 'unavailable',
      reason: 'POSITION_UNAVAILABLE',
    });

    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-after-unavailable-start',
      note: submitNote,
      locationCapture: captured,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    // Fresh SUBMIT attempt uses the provider; START evidence stays unavailable.
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(2);
    expect(repository.locationAppends[0]?.capture)
      .toMatchObject({ outcome: 'UNAVAILABLE', reason: 'POSITION_UNAVAILABLE' });
    expect(repository.locationAppends[1]?.capture)
      .toMatchObject({ outcome: 'CAPTURED', geocodingStatus: 'RESOLVED' });
    // No captured START reference exists: the SUBMIT carries no comparison.
    expect(repository.locationAppends[1]?.comparison).toBeUndefined();
  });

  it('retains both unavailable evidence rows when SUBMIT is also unavailable', async () => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, 'start-unavailable-both', {
      outcome: 'unavailable',
      reason: 'PERMISSION_DENIED',
    });

    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-unavailable-both',
      note: submitNote,
      locationCapture: { outcome: 'unavailable', reason: 'TIMEOUT' },
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends).toHaveLength(2);
    expect(repository.locationAppends[0]?.capture)
      .toMatchObject({ outcome: 'UNAVAILABLE', reason: 'PERMISSION_DENIED' });
    expect(repository.locationAppends[1]?.capture)
      .toMatchObject({ outcome: 'UNAVAILABLE', reason: 'TIMEOUT' });
    expect(repository.locationAppends[1]?.comparison).toBeUndefined();
  });

  it('succeeds without a SUBMIT location when capture is omitted', async () => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, 'submit-start-omitted');
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-omitted',
      note: submitNote,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(1);
    expect(repository.locationAppends[0]).toMatchObject({ action: 'JOB_STARTED' });
  });

  it.each([
    ['latitude out of range', { ...captured, latitude: 91 }],
    ['longitude out of range', { ...captured, longitude: -181 }],
    ['non-positive accuracy', { ...captured, accuracyMeters: 0 }],
    ['non-finite accuracy', { ...captured, accuracyMeters: Number.NaN }],
    ['invalid capturedAt', { ...captured, capturedAt: 'not-an-instant' }],
    ['extra key', { ...captured, distanceMeters: 12 }],
    ['missing key', { outcome: 'captured', latitude: 1, longitude: 2, accuracyMeters: 3 }],
    ['unknown reason', { outcome: 'unavailable', reason: 'NETWORK_ERROR' }],
    ['null envelope', null],
  ])('rejects malformed SUBMIT location (%s) without mutation', async (name, locationCapture) => {
    const { repository, reverse, service } = enabledSubmitService();
    await startGeneralTask(service, repository, `submit-start-malformed-${String(name).replaceAll(' ', '-')}`);

    await expect(service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: `submit-malformed-${String(name).replaceAll(' ', '-')}`,
      note: submitNote,
      locationCapture,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });

    expect(repository.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(repository.activities.map((activity) => activity.event)).toEqual(['JOB_STARTED']);
    expect(repository.locationAppends).toHaveLength(1);
    expect(reverse).toHaveBeenCalledOnce();
  });

  it('replays the same SUBMIT attempt without a second activity, location, or geocoder call', async () => {
    const { repository, reverse, service, quota } = enabledSubmitService();
    await startGeneralTask(service, repository, 'submit-start-replay');
    const request = {
      expectedVersion: 2,
      clientActionId: 'submit-replay',
      note: submitNote,
      locationCapture: captured,
    };
    const first = await service.submitForApproval(staff, 'job-1', request);
    const replay = await service.submitForApproval(staff, 'job-1', request);

    expect(replay).toEqual(first);
    expect(reverse).toHaveBeenCalledTimes(2);
    expect(quota.reserve).toHaveBeenCalledTimes(2);
    expect(repository.activities.map((activity) => activity.event)).toEqual([
      'JOB_STARTED',
      'JOB_SUBMITTED_FOR_APPROVAL',
    ]);
    expect(repository.locationAppends).toHaveLength(2);
  });

  it('discards SUBMIT location while the capability is disabled', async () => {
    const repository = new MemoryJobCardRepository();
    toInProgressGeneralTask(repository);
    const reverse = vi.fn();
    const service = new JobCardService(repository, undefined, undefined, {
      enabled: false,
      reverseGeocoder: { reverse },
    });
    await service.start(staff, 'job-1', input);
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-disabled',
      note: submitNote,
      locationCapture: captured,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends).toEqual([]);
  });

  it('discards SUBMIT location for non-Staff actors without blocking', async () => {
    const { repository, reverse, service } = enabledSubmitService();
    toInProgressGeneralTask(repository);
    repository.job = { ...repository.job, status: 'IN_PROGRESS' };
    const submitted = await service.submitForApproval(manager, 'job-1', {
      expectedVersion: 1,
      clientActionId: 'submit-manager',
      note: submitNote,
      locationCapture: captured,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 2 });
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends).toEqual([]);
  });

  it('keeps ACTION_IN_PROGRESS and VERSION_CONFLICT semantics with location', async () => {
    const busy = enabledSubmitService();
    await startGeneralTask(busy.service, busy.repository, 'submit-start-busy');
    busy.repository.processing.add('org-1:staff-1:submit-busy:JOB_SUBMIT_FOR_APPROVAL:job-1');
    await expect(busy.service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-busy',
      note: submitNote,
      locationCapture: captured,
    })).rejects.toMatchObject({ code: 'ACTION_IN_PROGRESS', statusCode: 409 });
    expect(busy.reverse).toHaveBeenCalledOnce();

    const stale = enabledSubmitService();
    await startGeneralTask(stale.service, stale.repository, 'submit-start-stale');
    await expect(stale.service.submitForApproval(staff, 'job-1', {
      expectedVersion: 9,
      clientActionId: 'submit-stale',
      note: submitNote,
      locationCapture: captured,
    })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
    expect(stale.reverse).toHaveBeenCalledOnce();
    expect(stale.repository.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(stale.repository.locationAppends).toHaveLength(1);
  });

  it('rolls back transition and activity when the SUBMIT location append fails', async () => {
    const { repository, service } = enabledSubmitService();
    await startGeneralTask(service, repository, 'submit-start-rollback');
    repository.failLocation = true;

    await expect(service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-rollback',
      note: submitNote,
      locationCapture: captured,
    })).rejects.toThrow('location failed');
    expect(repository.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(repository.activities.map((activity) => activity.event)).toEqual(['JOB_STARTED']);
    expect(repository.locationAppends).toHaveLength(1);
  });

  it('exposes submitLocationCaptureEnabled only to Staff with SUBMIT allowed', async () => {
    const { repository, service } = enabledSubmitService();
    toInProgressGeneralTask(repository);
    repository.job = { ...repository.job, status: 'IN_PROGRESS' };
    const gated = { includeSubmitLocationCapability: true };

    expect((await service.detail(staff, 'job-1', gated)).workflowContext.submitLocationCaptureEnabled)
      .toBe(true);
    expect((await service.detail(manager, 'job-1', gated)).workflowContext.submitLocationCaptureEnabled)
      .toBe(false);
    expect((await new JobCardService(repository, () => new Date(), undefined, { enabled: false })
      .detail(staff, 'job-1', gated)).workflowContext.submitLocationCaptureEnabled).toBe(false);
  });

  it('keeps the default detail shape readable by previous web bundles', async () => {
    // Previous deployed bundles parse workflowContext with a strict key
    // allowlist: any new key on the default shape turns every JobCard read on
    // already-open tabs into INVALID_RESPONSE until reload. The SUBMIT flag is
    // therefore reader-gated — absent unless explicitly requested.
    const { repository, service } = enabledSubmitService();
    toInProgressGeneralTask(repository);
    repository.job = { ...repository.job, status: 'IN_PROGRESS' };

    const previous = await service.detail(staff, 'job-1');
    expect(previous.workflowContext).not.toHaveProperty('submitLocationCaptureEnabled');
    expect(Object.keys(previous.workflowContext).sort()).toEqual([
      'allowedActions', 'allowedCommands', 'lifecycle',
      'startLocationCaptureEnabled', 'submissionReadiness',
    ]);

    const gated = await service.detail(staff, 'job-1', { includeSubmitLocationCapability: true });
    expect(gated.workflowContext.submitLocationCaptureEnabled).toBe(true);
  });

  it('completes advisory SUBMIT when the quota guard throws, with FAILED enrichment', async () => {
    const { repository, reverse, service, quota } = enabledSubmitService();
    await startGeneralTask(service, repository, 'submit-start-quota-throw');
    quota.reserve.mockRejectedValueOnce(new Error('quota store unavailable'));
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-quota-throw',
      note: submitNote,
      locationCapture: captured,
    });

    expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    // The START capture used the provider; the throwing SUBMIT quota degraded.
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(2);
    expect(repository.locationAppends[1]).toMatchObject({
      action: 'JOB_SUBMITTED_FOR_APPROVAL',
      activityId: 'activity-2',
      capture: expect.objectContaining({
        outcome: 'CAPTURED',
        latitude: 39.92077,
        longitude: 32.85411,
        accuracyMeters: 18,
        geocodingStatus: 'FAILED',
        geocodingProvider: null,
        approximateLabel: null,
      }),
    });
    expect(repository.notificationAppends).toHaveLength(1);
    expect(quota.reserve).toHaveBeenCalledTimes(2);

    // Intent completed: replay returns the stored receipt without new I/O.
    const replay = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-quota-throw',
      note: submitNote,
      locationCapture: captured,
    });
    expect(replay).toEqual(submitted);
    expect(quota.reserve).toHaveBeenCalledTimes(2);
    expect(reverse).toHaveBeenCalledOnce();
    expect(repository.locationAppends).toHaveLength(2);
  });

  it('starts with FAILED enrichment when the quota guard throws', async () => {
    const quotaError = new Error('quota store unavailable');
    const repository = new MemoryJobCardRepository();
    const reverse = vi.fn();
    const quota = { reserve: vi.fn().mockRejectedValue(quotaError) };
    const service = new JobCardService(repository, undefined, undefined, {
      enabled: true,
      reverseGeocoder: { reverse },
      quotaGuard: quota,
    });

    const result = await service.start(staff, 'job-1', {
      ...input,
      locationCapture: captured,
    });

    // #347: infrastructure failure no longer rolls back the START.
    expect(result).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(repository.activities.map((activity) => activity.event)).toEqual(['JOB_STARTED']);
    expect(reverse).not.toHaveBeenCalled();
    expect(repository.locationAppends).toHaveLength(1);
    expect(repository.locationAppends[0]?.capture)
      .toMatchObject({
        outcome: 'CAPTURED',
        geocodingStatus: 'FAILED',
        geocodingProvider: null,
        approximateLabel: null,
      });
  });

  describe('submit-vs-start comparison (slice 2)', () => {
    const istanbul = {
      outcome: 'captured' as const,
      latitude: 40.99025,
      longitude: 29.02702,
      accuracyMeters: 22,
      capturedAt: '2026-07-21T12:05:00+03:00',
    };
    const GATE = { includeSubmitLocationCapability: true };

    async function submitOnce(
      service: JobCardService,
      repository: MemoryJobCardRepository,
      clientActionId: string,
      locationCapture: unknown,
      expectedVersion: number,
      presentation?: { includeSubmitLocationCapability?: boolean },
    ) {
      return service.submitForApproval(staff, 'job-1', {
        expectedVersion,
        clientActionId,
        note: submitNote,
        locationCapture,
      }, presentation);
    }

    it('persists a MATCH comparison with the exact START reference and gates the response projection', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-match');
      const submitted = await submitOnce(service, repository, 'cmp-submit-match', captured, 2, GATE);

      expect(repository.locationAppends).toHaveLength(2);
      const submitRow = repository.locationAppends[1]!;
      expect(submitRow.action).toBe('JOB_SUBMITTED_FOR_APPROVAL');
      expect(submitRow.comparison).toMatchObject({
        referenceActivityId: 'activity-1',
        outcome: 'MATCH',
      });
      expect(submitRow.comparison!.distanceMeters).toBeCloseTo(0, 3);
      // The START row never carries comparison.
      expect(repository.locationAppends[0]).not.toHaveProperty('comparison');

      // Gated readers receive outcome + distance only (no reference identity,
      // no coordinates); ungated readers keep the Slice-1 shape.
      expect(submitted).toMatchObject({
        status: 'WAITING_APPROVAL',
        submitLocationComparison: { outcome: 'MATCH', distanceMeters: expect.any(Number) },
      });
      expect(submitted.submitLocationComparison).not.toHaveProperty('referenceActivityId');
      const ungated = await service.detail(staff, 'job-1');
      expect(ungated).not.toHaveProperty('submitLocationComparison');
    });

    it('persists DIFFERENT with server-computed distance for far snapshots', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-diff');
      const submitted = await submitOnce(service, repository, 'cmp-submit-diff', istanbul, 2, GATE);

      const submitRow = repository.locationAppends[1]!;
      expect(submitRow.comparison).toMatchObject({
        referenceActivityId: 'activity-1',
        outcome: 'DIFFERENT',
      });
      expect(submitRow.comparison!.distanceMeters).toBeGreaterThan(300_000);
      expect(submitRow.comparison!.distanceMeters).toBeLessThan(360_000);
      expect(submitted.submitLocationComparison).toMatchObject({ outcome: 'DIFFERENT' });
      expect(submitted.submitLocationComparison!.distanceMeters).toBeCloseTo(
        submitRow.comparison!.distanceMeters, 6,
      );
    });

    it('keeps the raw distance on UNRELIABLE without ever classifying DIFFERENT', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-unrel', {
        ...captured,
        accuracyMeters: 150,
      });
      const submitted = await submitOnce(service, repository, 'cmp-submit-unrel', istanbul, 2, GATE);

      const submitRow = repository.locationAppends[1]!;
      // Far apart, but the poor START fix forbids a DIFFERENT verdict.
      expect(submitRow.comparison).toMatchObject({
        referenceActivityId: 'activity-1',
        outcome: 'UNRELIABLE',
      });
      expect(submitRow.comparison!.distanceMeters).toBeGreaterThan(300_000);
      expect(submitted.submitLocationComparison).toMatchObject({ outcome: 'UNRELIABLE' });
    });

    it('classifies UNRELIABLE on a poor SUBMIT fix even for nearby snapshots', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-unrel-2');
      const submitted = await submitOnce(
        service, repository, 'cmp-submit-unrel-2', { ...captured, accuracyMeters: 250 }, 2, GATE,
      );
      expect(repository.locationAppends[1]!.comparison).toMatchObject({ outcome: 'UNRELIABLE' });
      expect(submitted.submitLocationComparison).toMatchObject({ outcome: 'UNRELIABLE' });
    });

    it.each([
      ['no START evidence at all', 'none'],
      ['START evidence unavailable', 'unavailable-start'],
      ['SUBMIT evidence unavailable', 'unavailable-submit'],
    ])('records no comparison when %s', async (_name, variant) => {
      const { repository, service } = enabledSubmitService();
      toInProgressGeneralTask(repository);
      let submitCapture: unknown = captured;
      if (variant === 'unavailable-submit') {
        await startGeneralTask(service, repository, 'cmp-start-then-unavail');
        submitCapture = { outcome: 'unavailable', reason: 'TIMEOUT' };
      } else {
        repository.job = { ...repository.job, status: 'IN_PROGRESS' };
        if (variant === 'unavailable-start') {
          repository.locationAppends.push({
            organizationId: 'org-1',
            jobCardId: 'job-1',
            activityId: 'activity-1',
            actorUserId: 'staff-1',
            action: 'JOB_STARTED',
            capture: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
          });
        }
      }
      const submitted = await submitOnce(
        service, repository, `cmp-no-ref-${variant}`, submitCapture,
        variant === 'unavailable-submit' ? 2 : 1, GATE,
      );

      expect(submitted).toMatchObject({ status: 'WAITING_APPROVAL' });
      expect(submitted).not.toHaveProperty('submitLocationComparison');
      const submitRows = repository.locationAppends.filter(
        (entry) => entry.action === 'JOB_SUBMITTED_FOR_APPROVAL',
      );
      expect(submitRows).toHaveLength(1);
      expect(submitRows[0]).not.toHaveProperty('comparison');
    });

    it('references the canonical START on resubmission after revision', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-resub');
      await submitOnce(service, repository, 'cmp-submit-1', captured, 2, GATE);
      await service.withdrawFromApproval(staff, 'job-1', { expectedVersion: 3, clientActionId: 'cmp-withdraw' });
      const resubmitted = await submitOnce(service, repository, 'cmp-submit-2', istanbul, 4, GATE);

      const submitRows = repository.locationAppends.filter(
        (entry) => entry.action === 'JOB_SUBMITTED_FOR_APPROVAL',
      );
      expect(submitRows).toHaveLength(2);
      expect(submitRows[0]!.comparison).toMatchObject({ referenceActivityId: 'activity-1', outcome: 'MATCH' });
      expect(submitRows[1]!.comparison).toMatchObject({ referenceActivityId: 'activity-1', outcome: 'DIFFERENT' });
      expect(resubmitted.submitLocationComparison).toMatchObject({ outcome: 'DIFFERENT' });
    });

    it('replays the identical comparison without new rows or recomputation', async () => {
      const { repository, reverse, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-replay');
      const first = await submitOnce(service, repository, 'cmp-submit-replay', captured, 2, GATE);
      const replay = await submitOnce(service, repository, 'cmp-submit-replay', captured, 2, GATE);

      expect(replay).toEqual(first);
      expect(replay.submitLocationComparison).toMatchObject({ outcome: 'MATCH' });
      expect(repository.locationAppends).toHaveLength(2);
      expect(repository.locationAppends[1]!.comparison).toMatchObject({
        referenceActivityId: 'activity-1',
        outcome: 'MATCH',
      });
      // No provider/geocoder work on replay (START + SUBMIT resolved once).
      expect(reverse).toHaveBeenCalledTimes(2);
    });

    it('rolls back comparison evidence with the failed SUBMIT', async () => {
      const { repository, service } = enabledSubmitService();
      await startGeneralTask(service, repository, 'cmp-start-rollback');
      repository.failLocation = true;
      await expect(submitOnce(service, repository, 'cmp-submit-rollback', captured, 2, GATE))
        .rejects.toThrow('location failed');
      expect(repository.locationAppends).toHaveLength(1);
      expect(repository.locationAppends[0]!.action).toBe('JOB_STARTED');
      expect(repository.locationAppends.every((entry) => entry.comparison === undefined)).toBe(true);
    });
  });
});

describe('JobCardService realtime event emission', () => {
  function withPublisher() {
    const repository = new MemoryJobCardRepository();
    const published: RealtimeEventRecord[] = [];
    const publisher: RealtimeEventPublisher = {
      publish(event) {
        published.push(event);
      },
    };
    const service = new JobCardService(
      repository,
      () => new Date('2026-07-19T14:30:00.000Z'),
      publisher,
    );
    return { repository, published, service };
  }

  it('persists and publishes a covered event after successful commit', async () => {
    const { repository, published, service } = withPublisher();
    await service.start(staff, 'job-1', input);

    expect(repository.realtimeEvents).toHaveLength(1);
    expect(repository.realtimeEvents[0]).toMatchObject({
      type: 'job.started',
      entityId: 'job-1',
      sourceActivityId: 'activity-1',
    });
    expect(published).toEqual(repository.realtimeEvents);
  });

  it('does not publish an idempotent replay', async () => {
    const { repository, published, service } = withPublisher();
    repository.nextCriticalResult = 'replay';

    await service.start(staff, 'job-1', input);

    expect(published).toEqual([]);
  });

  it('persists and publishes a note realtime event with notifications resource key', async () => {
    const { repository, published, service } = withPublisher();
    await service.addNote(staff, 'job-1', {
      clientActionId: 'note-action',
      note: 'Kapıya bırakıldı.',
    });

    expect(repository.realtimeEvents).toHaveLength(1);
    expect(repository.realtimeEvents[0]).toMatchObject({
      type: 'job.updated',
      entityId: 'job-1',
    });
    // Always includes dedicated notes invalidation, never job-detail.
    expect(repository.realtimeEvents[0]!.resourceKeys).toContain('job-notes:job-1');
    expect(repository.realtimeEvents[0]!.resourceKeys).not.toContain('job-detail:job-1');
    // notifications key included because non-actor recipients exist
    // (active management: manager-1 + admin-1; actor staff-1 excluded).
    expect(repository.realtimeEvents[0]!.resourceKeys).toContain('notifications');
    // Active assignee (staff-1) is in the realtime audience.
    expect(repository.realtimeEvents[0]!.audience.userIds).toContain('staff-1');
    expect(published).toEqual(repository.realtimeEvents);
  });

  it('submits a non-visit General Task without creating a follow-up proposal', async () => {
    const { repository, published, service } = withPublisher();
    repository.job = {
      ...repository.job,
      type: 'GENERAL_TASK',
      customerId: null,
    };

    await service.start(staff, 'job-1', input);
    const submitted = await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-general-task',
      note: 'Görev tamamlandı.',
    });

    expect(submitted).toMatchObject({
      status: 'WAITING_APPROVAL',
      followUpProposal: null,
    });
    expect(repository.notificationAppends).toHaveLength(1);
    expect(published.some((event) => event.type === 'job.submitted_for_approval')).toBe(true);
  });

  it('does not return a completion follow-up suggestion for a non-visit job', async () => {
    const { service } = withPublisher();

    await expect(service.getFollowUpSuggestion(staff, 'job-1'))
      .rejects.toMatchObject({ code: 'FOLLOW_UP_PROPOSAL_INVALID', statusCode: 400 });
  });

  it('does not publish realtime events on idempotent note replay', async () => {
    const { repository, published, service } = withPublisher();
    repository.nextCriticalResult = 'replay';

    await service.addNote(staff, 'job-1', {
      clientActionId: 'note-replay',
      note: 'Replay notu.',
    });

    expect(published).toEqual([]);
  });

  it('persists notification drafts before publishing an approval submission event', async () => {
    const { repository, published, service } = withPublisher();
    repository.job = {
      ...repository.job,
      type: 'GENERAL_TASK',
      customerId: null,
    };

    await service.start(staff, 'job-1', input);
    await service.submitForApproval(staff, 'job-1', {
      expectedVersion: 2,
      clientActionId: 'submit-action',
      note: 'Görev tamamlandı.',
    });

    expect(repository.notificationAppends).toEqual([
      expect.objectContaining({
        organizationId: 'org-1',
        sourceRealtimeEventId: 2n,
        drafts: expect.arrayContaining([
          expect.objectContaining({
            recipientUserId: 'admin-1',
            kind: 'job.awaiting_approval',
          }),
          expect.objectContaining({
            recipientUserId: 'manager-1',
            kind: 'job.awaiting_approval',
          }),
        ]),
      }),
    ]);
    const submitted = published.find((event) => event.type === 'job.submitted_for_approval');
    expect(submitted?.resourceKeys).toContain('notifications');
  });
});
