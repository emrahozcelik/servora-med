import { describe, expect, it, vi } from 'vitest';

import type {
  CreateJobCardRecord,
  CriticalActionClaim,
  JobCardReadScope,
  JobCardRepository,
  JobCardTransaction,
} from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type {
  JobCard,
  JobCardActor,
  JobCardAssignee,
  JobCardListQuery,
  MeetingDetailsCandidate,
  PatchMeetingDetailsInput,
  NormalizedJobCardCreateInput,
} from '../src/modules/job-cards/types.js';

type EmptyMeetingDetails = MeetingDetailsCandidate & { organizationId: string; jobCardId: string };

class SalesMeetingRepository implements JobCardRepository {
  assignees: JobCardAssignee[] = [
    { id: 'staff-1', organizationId: 'org-1', role: 'STAFF', isActive: true },
    { id: 'staff-2', organizationId: 'org-1', role: 'STAFF', isActive: true },
  ];
  customers = [
    { id: 'customer-1', organizationId: 'org-1', status: 'active' as const },
    { id: 'customer-inactive', organizationId: 'org-1', status: 'inactive' as const },
  ];
  contacts = [
    { id: 'contact-1', organizationId: 'org-1', customerId: 'customer-1', isActive: true },
  ];
  jobs: JobCard[] = [];
  meetingDetails: EmptyMeetingDetails[] = [];
  activities: string[] = [];
  activityMetadata: unknown[] = [];
  lockOrder: string[] = [];
  assigneeLookupCount = 0;
  failActivity = false;
  completed = new Map<string, unknown>();
  processing = new Set<string>();

  private detail(job: JobCard) {
    return {
      ...job,
      assignee: { id: job.assignedTo, name: `Staff ${job.assignedTo}` },
      customer: job.customerId ? { id: job.customerId, name: `Customer ${job.customerId}` } : null,
      contact: job.contactId ? { id: job.contactId, name: `Contact ${job.contactId}` } : null,
    };
  }

  private meetingCandidate(details: EmptyMeetingDetails): MeetingDetailsCandidate {
    return {
      meetingAt: details.meetingAt,
      outcome: details.outcome,
      unsuccessfulReason: details.unsuccessfulReason ?? null,
      meetingSummary: details.meetingSummary,
      nextFollowUpAt: details.nextFollowUpAt,
    };
  }

  async executeCriticalAction<T>(
    claim: CriticalActionClaim,
    work: (transaction: JobCardTransaction) => Promise<T>,
  ) {
    const key = `${claim.organizationId}:${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
    if (this.completed.has(key)) {
      return { kind: 'replay' as const, response: this.completed.get(key) as T, realtimeEvents: [] as const };
    }
    if (this.processing.has(key)) return { kind: 'processing' as const };
    this.processing.add(key);
    const jobsBefore = this.jobs.map((job) => ({ ...job }));
    const detailsBefore = this.meetingDetails.map((details) => ({ ...details }));
    const activitiesBefore = [...this.activities];
    const activityMetadataBefore = [...this.activityMetadata];
    const transaction = {
      lockMeetingReferences: async ({ organizationId, jobCardId, staffId, expectedVersion, metContactId }:
        Parameters<JobCardTransaction['lockMeetingReferences']>[0]) => {
        const job = await this.findJobCard(organizationId, jobCardId);
        if (!job || job.version !== expectedVersion || (staffId && staffId !== job.assignedTo)) return null;
        const previousMetContactId = (await this.findMeetingDetails(organizationId, jobCardId))?.metContactId ?? null;
        const next = metContactId === undefined ? previousMetContactId : metContactId;
        if (job.customerId) this.lockOrder.push('customers');
        if (next || previousMetContactId || job.contactId) this.lockOrder.push('contacts');
        return { customerId: job.customerId, plannedContactId: job.contactId, previousMetContactId,
          metContact: this.contacts.find(c => c.organizationId === organizationId && c.id === next) ?? null };
      },
      getJobForUpdate: async (organizationId: string, jobCardId: string) => {
        this.lockOrder.push('job_cards');
        return this.jobs.find(
          (job) => job.organizationId === organizationId && job.id === jobCardId,
        ) ?? null;
      },
      getAssigneeForUpdate: async (organizationId: string, userId: string) => {
        this.lockOrder.push('users');
        this.assigneeLookupCount += 1;
        return this.assignees.find(
          (assignee) => assignee.organizationId === organizationId && assignee.id === userId,
        ) ?? null;
      },
      getCustomerForUpdate: async (organizationId: string, customerId: string) => {
        this.lockOrder.push('customers');
        return this.customers.find(
          (customer) => customer.organizationId === organizationId && customer.id === customerId,
        ) ?? null;
      },
      getContactForUpdate: async (organizationId: string, contactId: string) => {
        this.lockOrder.push('contacts');
        return this.contacts.find(
          (contact) => contact.organizationId === organizationId && contact.id === contactId,
        ) ?? null;
      },
      getOrganizationTimezone: async () => 'Europe/Istanbul',
      // SCH-001: the occupancy check is core and always runs; this fake has no
      // competing plans, so it only records the call (it takes no lock).
      assertCalendarAvailability: async () => undefined,
      findCustomerVisitDuplicate: async () => null,
      listActiveOnSiteJobs: async () => [],
      listRecentOnSiteVisits: async () => [],
      createJobCard: async (input: CreateJobCardRecord) => {
        this.lockOrder.push('job_cards');
        const job: JobCard = {
          id: `job-${this.jobs.length + 1}`,
          status: 'NEW',
          version: 1,
          ...input,
        };
        this.jobs.push(job);
        return job;
      },
      createMeetingDetails: async (input: { organizationId: string; jobCardId: string }) => {
        this.lockOrder.push('meeting_details');
        this.meetingDetails.push({
          ...input,
          meetingAt: null,
          outcome: null,
          unsuccessfulReason: null,
          meetingSummary: null,
          nextFollowUpAt: null,
        });
      },
      getSubmissionMeetingDetails: async (organizationId: string, jobCardId: string) => {
        this.lockOrder.push('meeting_details');
        const details = this.meetingDetails.find(
          (details) => details.organizationId === organizationId && details.jobCardId === jobCardId,
        );
        return details ? this.meetingCandidate(details) : null;
      },
      updateMeetingDetails: async (update: EmptyMeetingDetails) => {
        const index = this.meetingDetails.findIndex(
          (details) => details.organizationId === update.organizationId
            && details.jobCardId === update.jobCardId,
        );
        if (index < 0) throw new Error('missing detail');
        this.meetingDetails[index] = { ...update };
      },
      bumpVersion: async (organizationId: string, jobCardId: string, expectedVersion: number) => {
        const index = this.jobs.findIndex(
          (job) => job.organizationId === organizationId && job.id === jobCardId
            && job.version === expectedVersion,
        );
        if (index < 0) return null;
        this.jobs[index] = { ...this.jobs[index]!, version: expectedVersion + 1 };
        return this.jobs[index]!;
      },
      appendActivity: async (input: { event: string; metadata?: unknown }) => {
        if (this.failActivity) throw new Error('activity failed');
        this.activities.push(input.event);
        this.activityMetadata.push(input.metadata ?? null);
        return { id: `activity-${this.activities.length}`, createdAt: new Date('2026-07-19T14:30:00.000Z') };
      },
      getCurrentScheduleRevisionNo: async () => 1,
      getNextSubmittedSeqNo: async () => 1,
      appendAccountabilityFact: async () => ({ id: 'fact-1' }),
      appendRealtimeEvent: async (input) => ({ ...input, id: 1n }),
      listActiveManagementRecipients: async () => [],
      appendNotifications: async () => [],
      appendWebPushDeliveries: async () => [],
      getJobDetail: async (organizationId: string, jobCardId: string) => {
        const job = this.jobs.find(
          (candidate) => candidate.organizationId === organizationId && candidate.id === jobCardId,
        );
        return job ? this.detail(job) : null;
      },
    } as unknown as JobCardTransaction;

    try {
      const completed = await work(transaction);
      this.completed.set(key, completed.response);
      return { kind: 'completed' as const, response: completed.response, realtimeEvents: completed.realtimeEvents };
    } catch (error) {
      this.jobs = jobsBefore;
      this.meetingDetails = detailsBefore;
      this.activities = activitiesBefore;
      this.activityMetadata = activityMetadataBefore;
      throw error;
    } finally {
      this.processing.delete(key);
    }
  }

  async listJobCards(_scope: JobCardReadScope, query: JobCardListQuery) {
    return { items: [], total: 0, limit: query.limit, offset: query.offset };
  }
  async listBoard() { throw new Error('unused'); }
  async findJobCard(organizationId: string, jobCardId: string) {
    return this.jobs.find(
      (job) => job.organizationId === organizationId && job.id === jobCardId,
    ) ?? null;
  }
  async findJobCardDetail(organizationId: string, jobCardId: string) {
    const job = this.jobs.find(
      (candidate) => candidate.organizationId === organizationId && candidate.id === jobCardId,
    );
    return job ? this.detail(job) as never : null;
  }
  async findMeetingDetails(organizationId: string, jobCardId: string) {
    const details = this.meetingDetails.find(
      (details) => details.organizationId === organizationId && details.jobCardId === jobCardId,
    );
    return details ? this.meetingCandidate(details) : null;
  }
  async getAssignee(organizationId: string, userId: string) {
    return this.assignees.find((item) => item.organizationId === organizationId && item.id === userId) ?? null;
  }
  async getSubmissionCustomer() { return null; }
  async getSubmissionMeetingDetails(organizationId: string, jobCardId: string) {
    return this.findMeetingDetails(organizationId, jobCardId);
  }
  async getSubmissionDeliveryItems() { return []; }
  async executeTransaction<T>(_work: (transaction: JobCardTransaction) => Promise<T>) {
    throw new Error('unused');
  }
  async listDeliveryItems() { return []; }
  async listActivity(_organizationId: string, _jobCardId: string, page: { limit: number; offset: number }) {
    return { items: [], total: 0, limit: page.limit, offset: page.offset };
  }
  async listNotes(_organizationId: string, _jobCardId: string, page: { limit: number; offset: number }) {
    return { items: [], total: 0, limit: page.limit, offset: page.offset };
  }
  async listReferenceCustomers() { return []; }

  seedMeeting(input: {
    status?: JobCard['status'];
    type?: JobCard['type'];
    assignedTo?: string;
    version?: number;
    details?: Partial<MeetingDetailsCandidate>;
  } = {}) {
    const job: JobCard = {
      id: 'job-meeting-1', organizationId: 'org-1', type: input.type ?? 'SALES_MEETING',
      status: input.status ?? 'IN_PROGRESS', version: input.version ?? 2,
      title: 'Klinik görüşmesi', description: null, customerId: 'customer-1', contactId: null,
      assignedTo: input.assignedTo ?? 'staff-1', createdBy: 'staff-1', priority: 'normal',
      dueDate: '2026-07-20', scheduledAt: '2026-07-20T10:00:00.000Z',
      engagementKind: 'SALES_MEETING',
    };
    this.jobs.push(job);
    this.meetingDetails.push({
      organizationId: 'org-1', jobCardId: job.id,
      meetingAt: '2026-07-15T10:00:00.000Z', outcome: 'NO_DECISION',
      meetingSummary: 'İlk görüşme yapıldı.', nextFollowUpAt: null,
      ...input.details,
    });
    return job;
  }
}

const staff: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
const manager: JobCardActor = { id: 'manager-1', organizationId: 'org-1', role: 'MANAGER' };
const input: NormalizedJobCardCreateInput = {
  clientActionId: 'meeting-create-1',
  type: 'SALES_MEETING',
  title: ' Klinik görüşmesi ',
  description: null,
  customerId: 'customer-1',
  contactId: 'contact-1',
  assignedTo: 'staff-1',
  priority: 'normal',
  dueDate: '2026-07-20',
  scheduledAt: '2026-07-20T10:00:00.000Z',
  scheduledEndsAt: '2026-07-20T11:00:00.000Z',
  engagementKind: 'SALES_MEETING',
};

describe('Sales Meeting create transaction', () => {
  it('creates one empty detail row in canonical lock order and only JOB_CREATED', async () => {
    const repository = new SalesMeetingRepository();

    const result = await new JobCardService(repository).create(staff, input);

    expect(result).toMatchObject({
      type: 'SALES_MEETING',
      title: 'Klinik görüşmesi',
      customerId: 'customer-1',
      contactId: 'contact-1',
      assignedTo: 'staff-1',
      dueDate: '2026-07-20',
    });
    expect(repository.meetingDetails).toEqual([{
      organizationId: 'org-1',
      jobCardId: result.id,
      meetingAt: null,
      outcome: null,
      unsuccessfulReason: null,
      meetingSummary: null,
      nextFollowUpAt: null,
    }]);
    expect(repository.activities).toEqual(['JOB_CREATED']);
    expect(repository.lockOrder).toEqual([
      'users', 'customers', 'contacts', 'job_cards', 'meeting_details',
    ]);
  });

  it('replays JOB_CREATE without another JobCard, detail row or activity', async () => {
    const repository = new SalesMeetingRepository();
    // JOB_CREATE persists only {jobCardId}, so a replay must present a fresh
    // detail read. An injected clock advanced by exactly the 1 ms that leaked
    // in CI (.081Z -> .082Z) makes that fresh read deterministic instead of
    // wall-clock dependent.
    let now = new Date('2026-07-19T14:30:00.081Z');
    const service = new JobCardService(repository, () => now);

    const first = await service.create(staff, input);
    now = new Date('2026-07-19T14:30:00.082Z');
    const replay = await service.create(staff, input);

    expect(repository.completed.get('org-1:staff-1:meeting-create-1:JOB_CREATE'))
      .toEqual({ jobCardId: first.id });

    const { recoveryTiming: firstTiming, ...firstStable } = first;
    const { recoveryTiming: replayTiming, ...replayStable } = replay;

    // Every persisted-derived detail field is identical across the replay.
    expect(replayStable).toEqual(firstStable);
    // RESCUE-004/D1: timing is a request-clock read, not a frozen receipt
    // fact, so each side reports its own exact evaluatedAt.
    expect(firstTiming).toEqual({
      evaluatedAt: '2026-07-19T14:30:00.081Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: 70_199_919,
        scheduledEndDeltaMs: 73_799_919,
      },
    });
    expect(replayTiming).toEqual({
      evaluatedAt: '2026-07-19T14:30:00.082Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: 70_199_918,
        scheduledEndDeltaMs: 73_799_918,
      },
    });

    expect(repository.jobs).toHaveLength(1);
    expect(repository.meetingDetails).toHaveLength(1);
    expect(repository.activities).toEqual(['JOB_CREATED']);
  });

  it('rolls back JobCard and detail when JOB_CREATED append fails', async () => {
    const repository = new SalesMeetingRepository();
    repository.failActivity = true;

    await expect(new JobCardService(repository).create(staff, input)).rejects.toThrow(
      'activity failed',
    );
    expect(repository.jobs).toHaveLength(0);
    expect(repository.meetingDetails).toHaveLength(0);
    expect(repository.activities).toHaveLength(0);
  });

  it('keeps Staff mismatch pre-lookup and allows management assignment', async () => {
    const repository = new SalesMeetingRepository();
    const service = new JobCardService(repository);

    await expect(service.create(staff, { ...input, assignedTo: 'staff-2' }))
      .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
    expect(repository.assigneeLookupCount).toBe(0);
    await expect(service.create(manager, {
      ...input,
      clientActionId: 'manager-meeting-create',
      assignedTo: 'staff-2',
    })).resolves.toMatchObject({ assignedTo: 'staff-2' });
  });

  it('requires an active Customer and accepts an optional active Contact', async () => {
    const repository = new SalesMeetingRepository();
    const service = new JobCardService(repository);

    await expect(service.create(staff, {
      ...input,
      clientActionId: 'inactive-customer',
      customerId: 'customer-inactive',
      contactId: null,
    })).rejects.toMatchObject({ code: 'CUSTOMER_INACTIVE', statusCode: 409 });
    await expect(service.create(staff, {
      ...input,
      clientActionId: 'meeting-without-contact',
      contactId: null,
    })).resolves.toMatchObject({ customerId: 'customer-1', contactId: null });
  });
});

describe('Sales Meeting detail reads and mutations', () => {
  const patch: PatchMeetingDetailsInput = {
    clientActionId: 'meeting-save-1', expectedVersion: 2,
    outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    meetingSummary: 'Kontrol ziyareti yapıldı.',
  };

  it('reads an owned Sales Meeting without a lock or version mutation', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();

    await expect(new JobCardService(repository).getMeetingDetails(staff, job.id, {
      includeMetContactCapability: true,
    }))
      .resolves.toEqual({
        jobCardId: job.id, meetingAt: '2026-07-15T10:00:00.000Z',
        outcome: 'NO_DECISION', unsuccessfulReason: null, meetingSummary: 'İlk görüşme yapıldı.',
        nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 2,
      });
    expect(repository.lockOrder).toEqual([]);
    expect(repository.jobs[0]!.version).toBe(2);
  });

  it.each(['NEW', 'ACCEPTED'] as const)(
    'rejects meeting result reads before start in %s with the exact edit contract',
    async (status) => {
      const repository = new SalesMeetingRepository();
      const job = repository.seedMeeting({ status });
      await expect(new JobCardService(repository).getMeetingDetails(staff, job.id))
        .rejects.toMatchObject({
          code: 'JOB_NOT_EDITABLE', statusCode: 409,
          message: 'JobCard bu durumda düzenlenemez.',
        });
      expect(repository.lockOrder).toEqual([]);
      expect(repository.jobs[0]!.version).toBe(2);
    },
  );

  it.each(['WAITING_APPROVAL', 'COMPLETED', 'CANCELLED'] as const)(
    'allows meeting result reads in review/terminal %s',
    async (status) => {
      const repository = new SalesMeetingRepository();
      const job = repository.seedMeeting({ status });
      await expect(new JobCardService(repository).getMeetingDetails(manager, job.id))
        .resolves.toMatchObject({ jobCardId: job.id, jobCardVersion: 2 });
    },
  );

  it('conceals inaccessible parents before type guard and reports invariant failure safely', async () => {
    const inaccessible = new SalesMeetingRepository();
    const inaccessibleJob = inaccessible.seedMeeting({ assignedTo: 'staff-2', type: 'GENERAL_TASK' });
    await expect(new JobCardService(inaccessible).getMeetingDetails(staff, inaccessibleJob.id))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });

    const wrongType = new SalesMeetingRepository();
    const wrongTypeJob = wrongType.seedMeeting({ type: 'GENERAL_TASK' });
    await expect(new JobCardService(wrongType).getMeetingDetails(manager, wrongTypeJob.id))
      .rejects.toMatchObject({ code: 'INVALID_JOB_TYPE', statusCode: 409 });

    const missingDetails = new SalesMeetingRepository();
    const missingDetailsJob = missingDetails.seedMeeting();
    missingDetails.meetingDetails = [];
    await expect(new JobCardService(missingDetails).getMeetingDetails(manager, missingDetailsJob.id))
      .rejects.toMatchObject({
        code: 'INVARIANT_VIOLATION',
        statusCode: 500,
        message: 'İş kaydının yapılandırılmış görüşme bilgileri bulunamadı.',
      });
  });

  it('patches a merged candidate, bumps once and records only canonical changed fields', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();

    const result = await new JobCardService(repository).patchMeetingDetails(
      staff, job.id, patch, { includeMetContactCapability: true },
    );

    expect(result).toEqual({
      jobCardId: job.id, meetingAt: '2026-07-15T10:00:00.000Z',
      outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
      meetingSummary: 'Kontrol ziyareti yapıldı.',
      nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
    });
    expect(repository.jobs[0]!.version).toBe(3);
    expect(repository.activities).toEqual(['MEETING_DETAILS_UPDATED']);
    expect(repository.activityMetadata).toEqual([{
      changedFields: ['outcome', 'unsuccessfulReason', 'meetingSummary'],
    }]);
    expect(repository.lockOrder).toEqual(['customers', 'job_cards', 'meeting_details']);
  });

  it('clears a stale unsuccessful reason when the outcome leaves the follow-up path', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({
      details: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER' },
    });

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'clear-unsuccessful-reason', expectedVersion: 2, outcome: 'POSITIVE',
    })).resolves.toMatchObject({ outcome: 'POSITIVE', unsuccessfulReason: null, jobCardVersion: 3 });
    expect(repository.activities).toEqual(['MEETING_DETAILS_UPDATED']);
    expect(repository.activityMetadata).toEqual([{ changedFields: ['outcome', 'unsuccessfulReason'] }]);
  });

  it('rejects FOLLOW_UP_REQUIRED without an effective unsuccessful reason', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'missing-unsuccessful-reason', expectedVersion: 2,
      outcome: 'FOLLOW_UP_REQUIRED',
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it('rejects an explicit null unsuccessful reason for FOLLOW_UP_REQUIRED', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'explicit-null-unsuccessful-reason', expectedVersion: 2,
      outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it('preserves an existing valid reason when a partial PATCH omits it', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({
      details: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'CONTACT_BUSY' },
    });

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'preserve-existing-unsuccessful-reason', expectedVersion: 2,
      meetingSummary: 'Yeni not',
    })).resolves.toMatchObject({
      outcome: 'FOLLOW_UP_REQUIRED',
      unsuccessfulReason: 'CONTACT_BUSY',
      meetingSummary: 'Yeni not',
      jobCardVersion: 3,
    });
  });

  it('does not silently bless a historical FOLLOW_UP_REQUIRED row without a reason', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({
      details: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null },
    });

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'historical-missing-unsuccessful-reason', expectedVersion: 2,
      meetingSummary: 'Eski kayda yeni not',
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it('rejects an explicit unsuccessful reason when the effective outcome is not follow-up', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'reason-on-positive-outcome', expectedVersion: 2,
      outcome: 'POSITIVE', unsuccessfulReason: 'CONTACT_BUSY',
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it('validates chronology against merged persisted details', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({
      details: { nextFollowUpAt: '2026-07-16T10:00:00.000Z' },
    });

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, {
      clientActionId: 'clear-meeting-time', expectedVersion: 2, meetingAt: null,
    })).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it('rejects normalized no-op and version conflict without mutation', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    const service = new JobCardService(repository);

    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'no-op', expectedVersion: 2, outcome: 'NO_DECISION',
    })).rejects.toMatchObject({
      code: 'MEETING_DETAILS_UNCHANGED', statusCode: 400,
      message: 'Görüşme sonucunda kaydedilecek bir değişiklik yok.',
    });
    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'stale', expectedVersion: 9, outcome: 'POSITIVE',
    })).rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.activities).toHaveLength(0);
  });

  it.each(['IN_PROGRESS', 'REVISION_REQUESTED'] as const)(
    'allows authorized edits in %s',
    async (status) => {
      const repository = new SalesMeetingRepository();
      const job = repository.seedMeeting({ status });
      await expect(new JobCardService(repository).patchMeetingDetails(manager, job.id, patch))
        .resolves.toMatchObject({ jobCardVersion: 3 });
    },
  );

  it.each(['NEW', 'ACCEPTED'] as const)(
    'rejects result edits before start in %s with the exact edit contract',
    async (status) => {
      const repository = new SalesMeetingRepository();
      const job = repository.seedMeeting({ status });
      await expect(new JobCardService(repository).patchMeetingDetails(manager, job.id, patch))
        .rejects.toMatchObject({
          code: 'JOB_NOT_EDITABLE', statusCode: 409,
          message: 'JobCard bu durumda düzenlenemez.',
        });
      expect(repository.jobs[0]!.version).toBe(2);
      expect(repository.activities).toHaveLength(0);
    },
  );

  it.each(['WAITING_APPROVAL', 'COMPLETED', 'CANCELLED'] as const)(
    'reuses JOB_NOT_EDITABLE in %s',
    async (status) => {
      const repository = new SalesMeetingRepository();
      const job = repository.seedMeeting({ status });
      await expect(new JobCardService(repository).patchMeetingDetails(manager, job.id, patch))
        .rejects.toMatchObject({ code: 'JOB_NOT_EDITABLE', statusCode: 409 });
    },
  );

  it('conceals Staff ownership before mutation', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({ assignedTo: 'staff-2' });
    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, patch))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    expect(repository.lockOrder).toEqual(['job_cards']);
  });

  it('replays a completed action and maps an active claim to ACTION_IN_PROGRESS', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    const service = new JobCardService(repository);
    const first = await service.patchMeetingDetails(staff, job.id, patch);
    const currentMeetingLookup = vi.spyOn(repository, 'findJobCard');
    await expect(service.patchMeetingDetails(staff, job.id, patch)).resolves.toEqual(first);
    expect(currentMeetingLookup).toHaveBeenCalledExactlyOnceWith(staff.organizationId, job.id);
    expect(repository.jobs[0]!.version).toBe(3);
    expect(repository.activities).toHaveLength(1);

    const busy = new SalesMeetingRepository();
    const busyJob = busy.seedMeeting();
    busy.processing.add(`org-1:staff-1:${patch.clientActionId}:MEETING_DETAILS_UPDATE:${busyJob.id}`);
    await expect(new JobCardService(busy).patchMeetingDetails(staff, busyJob.id, patch))
      .rejects.toMatchObject({ code: 'ACTION_IN_PROGRESS', statusCode: 409 });
  });

  it('rolls back detail and version when activity append fails', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    repository.failActivity = true;

    await expect(new JobCardService(repository).patchMeetingDetails(staff, job.id, patch))
      .rejects.toThrow('activity failed');
    expect(repository.jobs[0]!.version).toBe(2);
    expect(repository.meetingDetails[0]).toMatchObject({
      outcome: 'NO_DECISION', meetingSummary: 'İlk görüşme yapıldı.',
    });
    expect(repository.activities).toHaveLength(0);
  });
});

describe('Meeting details realtime publication', () => {
  function serviceWithPublisher(repository: SalesMeetingRepository) {
    const published: unknown[] = [];
    const service = new JobCardService(repository, () => new Date(), {
      publish: (event) => { published.push(event); },
    });
    return { service, published };
  }

  it('RT-1/RT-2/RT-3/RT-4/RT-5: successful update publishes exactly one job.updated event with correct identity', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    const { service, published } = serviceWithPublisher(repository);

    const result = await service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'meeting-rt-1', expectedVersion: 2,
      outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme.',
    });

    expect(result).toMatchObject({ jobCardId: job.id, jobCardVersion: 3 });
    expect(published).toHaveLength(1);
    expect(published[0]).toMatchObject({
      organizationId: 'org-1',
      type: 'job.updated',
      entityType: 'job-card',
      entityId: job.id,
      actorUserId: 'staff-1',
      sourceActivityId: 'activity-1',
    });
    expect((published[0] as { resourceKeys: string[] }).resourceKeys)
      .toContain(`job-detail:${job.id}`);
  });

  it('RT-6: validation failure publishes zero events', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    const { service, published } = serviceWithPublisher(repository);

    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'meeting-rt-invalid', expectedVersion: 2,
    } as never)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(published).toHaveLength(0);
  });

  it('RT-7: authorization failure publishes zero events', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting({ assignedTo: 'staff-2' });
    const { service, published } = serviceWithPublisher(repository);

    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'meeting-rt-forbidden', expectedVersion: 2,
      outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme.',
    })).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
    expect(published).toHaveLength(0);
  });

  it('RT-8: stale-version conflict publishes zero events', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    const { service, published } = serviceWithPublisher(repository);

    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'meeting-rt-conflict', expectedVersion: 1,
      outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme.',
    })).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(published).toHaveLength(0);
  });

  it('RT-9: failed persistence publishes zero events', async () => {
    const repository = new SalesMeetingRepository();
    const job = repository.seedMeeting();
    repository.failActivity = true;
    const { service, published } = serviceWithPublisher(repository);

    await expect(service.patchMeetingDetails(staff, job.id, {
      clientActionId: 'meeting-rt-failed', expectedVersion: 2,
      outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme.',
    })).rejects.toThrow('activity failed');
    expect(published).toHaveLength(0);
  });
});
