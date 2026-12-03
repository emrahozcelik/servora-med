import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import type {
  ActivityInput,
  CreateNoteRecord,
  CriticalActionClaim,
  CriticalActionWorkResult,
  JobCardRepository,
  JobCardTransaction,
  LifecycleIntentClaim,
  LifecycleIntentReservation,
  LifecyclePairSnapshot,
  SubmissionDeliveryItem,
  TransitionInput,
} from '../src/modules/job-cards/repository.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type {
  JobCard,
  JobCardActor,
  JobCardStatus,
  MeetingDetailsCandidate,
} from '../src/modules/job-cards/types.js';

class LifecycleRepository implements JobCardRepository {
  job: JobCard = {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'IN_PROGRESS',
    version: 2, title: 'Teslim', description: null, customerId: 'customer-1', contactId: null,
    assignedTo: 'staff-1', createdBy: 'staff-1', priority: 'normal', dueDate: null,
    scheduledAt: '2026-07-13T11:00:00.000Z',
    scheduledEndsAt: '2026-07-13T11:30:00.000Z',
    engagementKind: null,
    sourceJobCardId: null,
    followUpInstructions: null,
    followUpProposedAt: null,
    followUpProposedType: null,
    followUpProposedAssignee: null,
    followUpProposalInstructions: null,
    followUpProposalOrigin: null,
    followUpProposedBy: null,
  };
  assignee = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true };
  customerExistsValue = true;
  activeOnSiteJobs: {
    id: string; title: string; scheduledAt: string; type: JobCard['type'];
    status: string; assignedTo: string; assigneeName: string;
  }[] = [];
  recentOnSiteVisits: {
    id: string; type: JobCard['type']; title: string; occurredAt: string;
    staffName: string; resultSummary: string | null;
  }[] = [];
  timezone = 'Europe/Istanbul';
  submissionCustomer: {
    id: string;
    organizationId: string;
    status: 'prospect' | 'active' | 'inactive';
  } | null = { id: 'customer-1', organizationId: 'org-1', status: 'active' };
  meetingDetails: MeetingDetailsCandidate | null = {
    meetingAt: '2026-07-13T12:00:00.000Z',
    outcome: 'POSITIVE',
    unsuccessfulReason: null,
    meetingSummary: 'Görüşme tamamlandı.',
    nextFollowUpAt: null,
  };
  submissionReads: string[] = [];
  items: SubmissionDeliveryItem[] = [{
    id: 'item-1', organizationId: 'org-1', jobCardId: 'job-1', productId: 'product-1',
    deliveryPurpose: 'SALE', deliveredAt: new Date(), quantity: 2, unit: 'adet',
    productNameSnapshot: 'Set', productSkuSnapshot: 'S1', productModelSnapshot: null,
    lotNo: null, serialNo: null, expiryDate: null, deliveryNote: null,
  }];
  events: ActivityInput[] = [];
  transitions: TransitionInput[] = [];
  incidents: unknown[] = [];
  recoveries: unknown[] = [];
  completed = new Map<string, unknown>();
  processing = new Set<string>();
  claims: CriticalActionClaim[] = [];
  // 049 test-double clock + intent rows. Defaults to the shared module
  // `time` instant; tests with their own service clock set intentClock.
  intentClock = new Date('2026-07-13T12:00:00.000Z');
  intentRows = new Map<string, {
    state: 'PENDING' | 'COMPLETED' | 'FAILED';
    reservedAt: Date;
    response: unknown;
    requestHash: string | undefined;
  }>();
  failTransition = false;
  failActivity = false;
  failNote = false;
  notes: CreateNoteRecord[] = [];
  acceptedAt: Date | null = null;
  acceptedBy: string | null = null;
  startedAt: Date | null = null;
  revision = { at: null as Date | null, by: null as string | null, reason: null as string | null };
  cancellation = { at: null as Date | null, by: null as string | null, reason: null as string | null };
  calendarSyncs: unknown[] = [];
  // JOB-010 release 2a: the open request the detail projects and the closes
  // the CANCEL / APPROVE paths write.
  changeRequest: {
    id: string;
    reasonCode: 'CUSTOMER_POSTPONED';
    reasonText: string;
    requestedAt: string;
    requestedBy: { id: string; name: string | null };
  } | null = null;
  closedChangeRequests: Array<{ resolution: string; resolvedBy: string | null }> = [];
  lifecycle = {
    createdAt: '2026-07-13T10:00:00.000Z',
    acceptedAt: null as string | null,
    acceptedBy: null as { id: string; name: string } | null,
    startedAt: '2026-07-13T11:00:00.000Z',
    submittedAt: null,
    submittedBy: null,
    submissionNote: null,
    approvedAt: null,
    approvedBy: null,
    approvalNote: null,
    revisionRequestedAt: null,
    revisionRequestedBy: null,
    revisionReason: null,
    cancelledAt: null,
    cancelledBy: null,
    cancelReason: null,
    cancelledFromStatus: null,
  };

  get persistedDetail() {
    return {
      ...this.job,
      assignee: { id: this.job.assignedTo, name: 'Staff One' },
      customer: this.job.customerId ? { id: this.job.customerId, name: 'Demo Klinik' } : null,
      contact: null,
      lifecycle: this.lifecycle,
      earlyStartAuthorization: this.job.earlyStartAuthorized === true
        ? { grantedAt: '2026-07-13T11:00:00.000Z', grantedBy: { id: 'manager-1', name: 'Manager One' } }
        : null,
      changeRequest: this.changeRequest,
    };
  }

  private tx(): JobCardTransaction {
    return {
      getJob: async (org, id) =>
        org === this.job.organizationId && id === this.job.id ? { ...this.job } : null,
      getJobForUpdate: async (org, id) =>
        org === this.job.organizationId && id === this.job.id ? { ...this.job } : null,
      // In-memory fake: no card is a sale-linked delivery.
      getDeliverySourceSaleId: async () => null,
      getJobDeliveryScope: async () => ({ dataClass: 'BUSINESS', demoDatasetId: null }),
      getJobDetail: async (org, id) => org === this.job.organizationId && id === this.job.id
        ? this.persistedDetail
        : null,
      transitionWithVersion: async (input) => {
        this.transitions.push(input);
        if (this.failTransition || input.expectedVersion !== this.job.version) return null;
        this.job = { ...this.job, status: input.status, version: this.job.version + 1 };
        if (input.command === 'ACCEPT_ASSIGNMENT') {
          this.acceptedAt = input.occurredAt;
          this.acceptedBy = input.actorId ?? null;
          this.lifecycle = {
            ...this.lifecycle,
            acceptedAt: input.occurredAt.toISOString(),
            acceptedBy: input.actorId ? { id: input.actorId, name: 'Staff One' } : null,
          };
        }
        if (input.command === 'START') this.startedAt ??= input.occurredAt;
        if (input.command === 'REQUEST_REVISION') {
          this.revision = { at: input.occurredAt, by: input.actorId ?? null, reason: input.revisionReason ?? null };
        }
        if (input.command === 'CANCEL') {
          this.cancellation = { at: input.occurredAt, by: input.actorId ?? null, reason: input.cancelReason ?? null };
        }
        return { ...this.job };
      },
      markDeliveryEvidence: async () => true,
      appendActivity: async (input) => {
        if (this.failActivity) throw new Error('activity failed');
        this.events.push(input);
        return { id: `activity-${this.events.length}`, createdAt: new Date('2026-07-19T14:30:00.000Z') };
      },
      getCurrentScheduleRevisionNo: async () => 1,
      getScheduleRevision: async () => ({
        revisionNo: 1, scheduledAt: null, scheduledEndsAt: null,
        dueDate: null, createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      insertSubmissionEpisodeActivation: async () => ({ id: 'activation-1', created: true }),
      getSubmissionEpisodeActivation: async () => null,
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
      insertOverdueIncident: async (input: unknown) => {
        this.incidents.push(input);
        return { id: `incident-${this.incidents.length}`, created: true };
      },
      recoverOverdueIncident: async (input: unknown) => {
        this.recoveries.push(input);
      },
      recoverOverdueIncidentEpisode: async (input: unknown) => {
        this.recoveries.push(input);
      },
      listOpenDeadlineIncidents: async () => [],
      endOverdueIncidentEpisode: async () => [],
      hasOpenDeadlineOverdueIncident: async () => false,
      appendRealtimeEvent: async (input) => ({ ...input, id: 1n }),
      listActiveManagementRecipients: async () => [],
      appendNotifications: async () => [],
      appendWebPushDeliveries: async () => [],
      getOpenChangeRequest: async () => (this.changeRequest === null
        ? null
        : {
            id: this.changeRequest.id,
            jobCardId: this.job.id,
            requestedBy: this.changeRequest.requestedBy.id,
            requestedAt: new Date(this.changeRequest.requestedAt),
            jobStatusAtRequest: this.job.status,
            reasonCode: this.changeRequest.reasonCode,
            reasonText: this.changeRequest.reasonText,
            state: 'OPEN' as const,
            resolution: null,
            resolvedBy: null,
            resolvedAt: null,
            resolutionNote: null,
            linkedJobCardId: null,
          }),
      getChangeRequestForUpdate: async () => null,
      insertChangeRequest: async () => ({
        id: 'change-request-1', requestedAt: new Date('2026-07-19T14:30:00.000Z'),
      }),
      closeOpenChangeRequest: async (input) => {
        this.closedChangeRequests.push({
          resolution: input.resolution, resolvedBy: input.resolvedBy,
        });
        return null;
      },
      resolveOpenChangeRequest: async () => true,
      assertCalendarAvailability: async () => {},
      // This legacy fixture never creates an assignment offer. The
      // RESCUE-004/A reacquire guard therefore reads the latest offer as
      // absent and performs no occupancy check, exactly like a real legacy
      // job that was never offered.
      getLatestAssignmentOffer: async () => null,
      synchronizeCalendarReminder: async (input) => { this.calendarSyncs.push(input); },
      getAssignee: async () => {
        this.submissionReads.push('assignee');
        return this.assignee;
      },
      customerExists: async () => this.customerExistsValue,
      getSubmissionCustomer: async () => {
        this.submissionReads.push('customer');
        return this.submissionCustomer;
      },
      getSubmissionMeetingDetails: async () => {
        this.submissionReads.push('meeting_details');
        return this.meetingDetails;
      },
      getSubmissionDeliveryItems: async () => this.items,
      getAssigneeForUpdate: async () => this.assignee,
      getCustomerForUpdate: async () => ({ id: 'customer-1', status: 'active' }),
      getOrganizationTimezone: async () => this.timezone,
      findCustomerVisitDuplicate: async () => null,
      listActiveOnSiteJobs: async () => this.activeOnSiteJobs,
      listRecentOnSiteVisits: async () => this.recentOnSiteVisits,
      listAssigneeCalendarIntervals: async () => [],
      getFollowUpSource: async (_org, id) => (
        id === this.job.id ? {
          id: this.job.id,
          organizationId: this.job.organizationId,
          type: this.job.type,
          status: this.job.status,
          customerId: this.job.customerId,
          contactId: this.job.contactId,
          sourceJobCardId: this.job.sourceJobCardId,
          assignedTo: this.job.assignedTo,
          scheduledAt: this.job.scheduledAt,
          startedAt: null,
          staffCompletedAt: null,
          managerApprovedAt: null,
          customer: this.job.customerId
            ? { id: this.job.customerId, name: 'Demo Klinik', customerType: 'clinic', status: 'active' }
            : null,
          contact: null,
          meetingAt: null,
          outcome: null,
        } : null
      ),
      createJobCard: async (input) => ({
        id: 'child-job-1', organizationId: input.organizationId, type: input.type,
        status: input.status, version: 1, title: input.title, description: input.description,
        customerId: input.customerId, contactId: input.contactId, assignedTo: input.assignedTo,
        createdBy: input.createdBy, priority: input.priority, dueDate: input.dueDate,
        scheduledAt: input.scheduledAt, scheduledEndsAt: input.scheduledEndsAt,
        engagementKind: input.engagementKind, sourceJobCardId: input.sourceJobCardId,
        followUpInstructions: input.followUpInstructions,
        followUpProposedAt: null, followUpProposedType: null, followUpProposedAssignee: null,
        followUpProposalInstructions: null, followUpProposalOrigin: null, followUpProposedBy: null,
      }),
      createMeetingDetails: async () => {},
      getNoteAuthorSnapshot: async (_organizationId, userId) => userId === 'manager-1'
        ? { id: userId, name: 'Manager One', role: 'MANAGER' as const, isActive: true }
        : { id: userId, name: 'Staff One', role: 'STAFF' as const, isActive: true },
      createNote: async (input) => {
        if (this.failNote) throw new Error('note failed');
        this.notes.push(input);
        return {
        id: input.id, jobCardId: input.jobCardId, note: input.note, createdAt: '2026-07-19T14:30:00.000Z',
        recordVersion: 1 as const,
        author: { id: input.authorId, name: input.authorNameSnapshot, role: input.authorRoleSnapshot, source: 'SNAPSHOT' as const },
        workflowStage: input.workflowStage, context: input.context, relatedActivityId: input.relatedActivityId,
      };
      },
    } as JobCardTransaction;
  }

  async executeCriticalAction<T>(claim: CriticalActionClaim, work: (tx: JobCardTransaction) => Promise<T>) {
    this.claims.push(claim);
    const key = `${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
    if (this.completed.has(key)) return { kind: 'replay' as const, response: this.completed.get(key) as T, realtimeEvents: [] as const };
    if (this.processing.has(key)) return { kind: 'processing' as const };
    const before = {
      job: { ...this.job }, events: [...this.events], transitions: [...this.transitions],
      acceptedAt: this.acceptedAt, acceptedBy: this.acceptedBy, startedAt: this.startedAt,
      lifecycle: { ...this.lifecycle },
      revision: { ...this.revision }, cancellation: { ...this.cancellation },
      notes: [...this.notes],
    };
    try {
      const completed = await work(this.tx());
      this.completed.set(key, completed.response);
      return { kind: 'completed' as const, response: completed.response, realtimeEvents: completed.realtimeEvents };
    } catch (error) {
      this.job = before.job; this.events = before.events; this.transitions = before.transitions;
      this.acceptedAt = before.acceptedAt; this.acceptedBy = before.acceptedBy;
      this.startedAt = before.startedAt; this.lifecycle = before.lifecycle;
      this.revision = before.revision; this.cancellation = before.cancellation;
      this.notes = before.notes;
      throw error;
    }
  }

  async executeTransaction<T>(work: (tx: JobCardTransaction) => Promise<T>) { return work(this.tx()); }
  private intentKey(claim: { userId: string; clientActionId: string; operationKey: string }) {
    return `${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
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

  async findCompletedCriticalAction<T>(claim: CriticalActionClaim): Promise<T | null> {
    const hit = this.completed.get(this.intentKey(claim));
    return (hit ?? null) as T | null;
  }

  async findCompletedLifecycleIntent<T>(claim: LifecycleIntentClaim): Promise<T | null> {
    const row = this.intentRows.get(this.intentKey(claim));
    if (!row || row.state !== 'COMPLETED') return null;
    if (claim.requestHash !== undefined && row.requestHash !== claim.requestHash) {
      this.intentConflict('CLIENT_ACTION_REUSED');
    }
    return row.response as T;
  }

  // SALE-002 §4.2: these fixtures never model a visit+sale pair.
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
      cardId: this.job.id, cardType: this.job.type, cardStatus: this.job.status,
      cardVersion: this.job.version, cardAssignedTo: this.job.assignedTo,
      visit: null, sale: null,
    };
  }

  async reserveLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    _input: { jobCardId: string; ttlMs: number },
  ): Promise<
    | { kind: 'reserved'; reservation: LifecycleIntentReservation }
    | { kind: 'replay'; response: T; reservedAt: Date }
  > {
    this.claims.push({
      organizationId: claim.organizationId,
      userId: claim.userId,
      clientActionId: claim.clientActionId,
      operationKey: claim.operationKey,
      requestHash: claim.requestHash,
    });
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
    | { kind: 'completed'; response: T; realtimeEvents: readonly unknown[] }
    | { kind: 'replay'; response: T; realtimeEvents: readonly unknown[] }
  > {
    const tx = this.tx();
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
    const before = {
      job: { ...this.job }, events: [...this.events], transitions: [...this.transitions],
      acceptedAt: this.acceptedAt, acceptedBy: this.acceptedBy, startedAt: this.startedAt,
      lifecycle: { ...this.lifecycle },
      revision: { ...this.revision }, cancellation: { ...this.cancellation },
      notes: [...this.notes],
    };
    try {
      const completedWork = await work(tx);
      current.state = 'COMPLETED';
      current.response = completedWork.response;
      return {
        kind: 'completed',
        response: completedWork.response,
        realtimeEvents: completedWork.realtimeEvents,
      };
    } catch (error) {
      this.job = before.job; this.events = before.events; this.transitions = before.transitions;
      this.acceptedAt = before.acceptedAt; this.acceptedBy = before.acceptedBy;
      this.startedAt = before.startedAt; this.lifecycle = before.lifecycle;
      this.revision = before.revision; this.cancellation = before.cancellation;
      this.notes = before.notes;
      current.state = 'FAILED';
      throw error;
    }
  }

  async listJobCards() { return { items: [], total: 0, limit: 25, offset: 0 }; }
  async listBoard() { throw new Error('unused'); }
  async findJobCard() { return this.job; }
  async findJobCardDetail() {
    return this.persistedDetail;
  }
  async getAssignee() {
    this.submissionReads.push('assignee');
    return this.assignee;
  }
  async getSubmissionCustomer() {
    this.submissionReads.push('customer');
    return this.submissionCustomer;
  }
  async getSubmissionMeetingDetails() {
    this.submissionReads.push('meeting_details');
    return this.meetingDetails;
  }
  async getSubmissionDeliveryItems() {
    this.submissionReads.push('delivery_items');
    return this.items;
  }
  async listDeliveryItems() { return this.items; }
  async listActivity() { return this.events as never; }
  async listReferenceCustomers() { return []; }
}

function twoJobRepository() {
  const base: JobCard = {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'NEW',
    version: 1, title: 'Teslim', description: null, customerId: 'customer-1', contactId: null,
    assignedTo: 'staff-1', createdBy: 'staff-1', priority: 'normal', dueDate: null,
    scheduledAt: null,
  };
  const jobs = new Map([
    ['job-1', { ...base }],
    ['job-2', { ...base, id: 'job-2', title: 'İkinci teslim' }],
  ]);
  const completed = new Map<string, unknown>();
  const events: ActivityInput[] = [];
  const detailFor = (organizationId: string, id: string) => {
    const job = jobs.get(id);
    return job?.organizationId === organizationId
      ? {
          ...job,
          assignee: { id: job.assignedTo, name: 'Staff One' },
          customer: job.customerId ? { id: job.customerId, name: 'Demo Klinik' } : null,
          contact: null,
          lifecycle: {
            createdAt: '2026-07-13T10:00:00.000Z',
            acceptedAt: job.status === 'ACCEPTED' ? time.toISOString() : null,
            acceptedBy: job.status === 'ACCEPTED' ? { id: 'staff-1', name: 'Staff One' } : null,
            startedAt: null, submittedAt: null, submittedBy: null,
            submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null,
            revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
            cancelledAt: null, cancelledBy: null, cancelReason: null,
            cancelledFromStatus: null,
          },
        }
      : null;
  };
  const intentRows = new Map<string, {
    state: 'PENDING' | 'COMPLETED' | 'FAILED';
    reservedAt: Date;
    response: unknown;
    requestHash: string | undefined;
  }>();
  const intentClock = new Date('2026-07-13T12:00:00.000Z');
  const intentKey = (claim: { userId: string; clientActionId: string; operationKey: string }) =>
    `${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
  const intentConflict = (kind: 'VERSION_CONFLICT' | 'ACTION_IN_PROGRESS' | 'CLIENT_ACTION_REUSED' | 'JOB_CARD_NOT_FOUND'): never => {
    throw new AppError(kind, kind === 'JOB_CARD_NOT_FOUND' ? 404 : 409, kind);
  };
  const buildTx = () => ({
        // RESCUE-004/A: the users-first lock set for a legacy ACCEPT/START is
        // chosen from an unlocked snapshot; the finalize transaction re-checks
        // it under the JobCard lock before touching the row.
        getJob: async (organizationId: string, id: string) => {
          const job = jobs.get(id);
          return job?.organizationId === organizationId ? { ...job } : null;
        },
        getJobForUpdate: async (organizationId: string, id: string) => {
          const job = jobs.get(id);
          return job?.organizationId === organizationId ? { ...job } : null;
        },
        // In-memory fake: no card is a sale-linked delivery.
        getDeliverySourceSaleId: async () => null,
        getJobDeliveryScope: async () => ({ dataClass: 'BUSINESS' as const, demoDatasetId: null }),
        getJobDetail: async (organizationId: string, id: string) => detailFor(organizationId, id),
        transitionWithVersion: async (input: TransitionInput) => {
          const job = jobs.get(input.jobCardId);
          if (!job || job.version !== input.expectedVersion) return null;
          const updated = { ...job, status: input.status, version: job.version + 1 };
          jobs.set(job.id, updated);
          return { ...updated };
        },
        markDeliveryEvidence: async () => true,
        appendActivity: async (input: ActivityInput) => {
          events.push(input);
          return { id: `activity-${events.length}`, createdAt: new Date('2026-07-19T14:30:00.000Z') };
        },
        getCurrentScheduleRevisionNo: async () => 1,
      getScheduleRevision: async () => ({
        revisionNo: 1, scheduledAt: null, scheduledEndsAt: null,
        dueDate: null, createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
      insertSubmissionEpisodeActivation: async () => ({ id: 'activation-1', created: true }),
      getSubmissionEpisodeActivation: async () => null,
        getNextSubmittedSeqNo: async () => 1,
        appendAccountabilityFact: async () => ({ id: 'fact-1' }),
        appendRealtimeEvent: async (input) => ({ ...input, id: 1n }),
        listActiveManagementRecipients: async () => [],
        appendNotifications: async () => [],
        appendWebPushDeliveries: async () => [],
        getAssignee: async () => ({
          id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true,
        }),
        getAssigneeForUpdate: async () => ({
          id: 'staff-1', organizationId: 'org-1', role: 'STAFF' as const, isActive: true,
        }),
        // No assignment offers exist in this fixture; a schedule-less legacy
        // job can never own a released interval, so the guard reads null.
        getLatestAssignmentOffer: async () => null,
        getSubmissionCustomer: async () => ({
          id: 'customer-1', organizationId: 'org-1', status: 'active' as const,
        }),
        getSubmissionMeetingDetails: async () => null,
        getSubmissionDeliveryItems: async () => [],
      }) as JobCardTransaction;
  const repository = {
    async executeCriticalAction<T>(claim: CriticalActionClaim, work: (tx: JobCardTransaction) => Promise<T>) {
      const key = `${claim.userId}:${claim.clientActionId}:${claim.operationKey}`;
      if (completed.has(key)) return { kind: 'replay' as const, response: completed.get(key) as T, realtimeEvents: [] as const };
      const tx = buildTx();
      const completedResult = await work(tx);
      completed.set(key, completedResult.response);
      return { kind: 'completed' as const, response: completedResult.response, realtimeEvents: completedResult.realtimeEvents };
    },
    async findCompletedCriticalAction<T>(claim: CriticalActionClaim): Promise<T | null> {
      const hit = completed.get(intentKey(claim));
      return (hit ?? null) as T | null;
    },
    async findCompletedLifecycleIntent<T>(claim: LifecycleIntentClaim): Promise<T | null> {
      const row = intentRows.get(intentKey(claim));
      if (!row || row.state !== 'COMPLETED') return null;
      return row.response as T;
    },
    async getActiveSaleForVisit() { return null; },
    async getSaleSourceVisit() { return null; },
    async findLifecycleActionIdentities() { return []; },
    async getLifecyclePair(jobCardId: string) {
      const job = jobs.get(jobCardId);
      return job
        ? {
          cardId: job.id, cardType: job.type, cardStatus: job.status,
          cardVersion: job.version, cardAssignedTo: job.assignedTo,
          visit: null, sale: null,
        }
        : null;
    },
    async reserveLifecycleIntent<T>(
      claim: LifecycleIntentClaim,
      input: { jobCardId: string; ttlMs: number },
    ): Promise<
      | { kind: 'reserved'; reservation: LifecycleIntentReservation }
      | { kind: 'replay'; response: T; reservedAt: Date }
    > {
      const key = intentKey(claim);
      const hit = completed.get(key);
      if (hit !== undefined) {
        return { kind: 'replay', response: hit as T, reservedAt: new Date(intentClock) };
      }
      const row = intentRows.get(key);
      if (row) {
        if (row.state === 'COMPLETED') {
          return { kind: 'replay', response: row.response as T, reservedAt: row.reservedAt };
        }
        intentConflict('ACTION_IN_PROGRESS');
      }
      const job = jobs.get(input.jobCardId);
      if (!job || claim.expectedVersion !== job.version) intentConflict('VERSION_CONFLICT');
      const reservedAt = new Date(intentClock);
      intentRows.set(key, { state: 'PENDING', reservedAt, response: null, requestHash: claim.requestHash });
      return { kind: 'reserved', reservation: { intentId: key, reservedAt } };
    },
    async finalizeLifecycleIntent<T>(
      claim: LifecycleIntentClaim,
      reservation: LifecycleIntentReservation,
      work: (tx: JobCardTransaction) => Promise<CriticalActionWorkResult<T>>,
      options: {
        jobCardId: string;
        lockUsers?: (transaction: JobCardTransaction) => Promise<void>;
      },
    ): Promise<
      | { kind: 'completed'; response: T; realtimeEvents: readonly unknown[] }
      | { kind: 'replay'; response: T; realtimeEvents: readonly unknown[] }
    > {
      const tx = buildTx();
      if (options.lockUsers) await options.lockUsers(tx);
      const key = intentKey(claim);
      const row = intentRows.get(key);
      if (!row) intentConflict('JOB_CARD_NOT_FOUND');
      const current = intentRows.get(key)!;
      if (current.state === 'COMPLETED') {
        return { kind: 'replay', response: current.response as T, realtimeEvents: [] };
      }
      if (current.state !== 'PENDING' || current.reservedAt.getTime() !== reservation.reservedAt.getTime()) {
        intentConflict('ACTION_IN_PROGRESS');
      }
      const completedWork = await work(tx);
      current.state = 'COMPLETED';
      current.response = completedWork.response;
      return {
        kind: 'completed',
        response: completedWork.response,
        realtimeEvents: completedWork.realtimeEvents,
      };
    },
    findJobCardDetail: async (organizationId: string, id: string) => detailFor(organizationId, id),
  } as JobCardRepository;
  return { repository, jobs, events };
}

const staff: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
const manager: JobCardActor = { id: 'manager-1', organizationId: 'org-1', role: 'MANAGER' };
const time = new Date('2026-07-13T12:00:00.000Z');
const input = (clientActionId: string, expectedVersion = 2) => ({
  clientActionId, expectedVersion, note: 'Tamamlandı',
});

function advancingClock(): () => Date {
  let step = 0;
  return () => new Date(Date.UTC(2026, 6, 19, 14, 30, 0, step++));
}

function salesMeetingRepository() {
  const repository = new LifecycleRepository();
  repository.job = {
    ...repository.job,
    type: 'SALES_MEETING',
    title: 'Kontrol görüşmesi',
    customerId: 'customer-1',
    contactId: null,
    dueDate: '2026-07-15',
    engagementKind: 'CUSTOMER_VISIT',
    // Submission-path fixtures keep an unscheduled job: R3 gates START only.
    scheduledAt: null,
    scheduledEndsAt: null,
  };
  repository.items = [];
  return repository;
}

describe('JobCard lifecycle commands', () => {
  it('returns one actor-scoped workflow context from persisted truth', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'IN_PROGRESS';
    const result = await new JobCardService(repo, () => time).detail(staff, 'job-1');
    expect(result.workflowContext).toEqual({
      allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      allowedActions: [
        'EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE', 'EDIT_DELIVERY_ACTUAL_TIME',
        'REQUEST_CHANGE',
      ],
      startLocationCaptureEnabled: false,
      // Reader-gated: absent by default so previous web bundles keep parsing.
      lifecycle: repo.persistedDetail.lifecycle,
      submissionReadiness: {
        evaluatedAt: time.toISOString(),
        ready: true,
        items: [
          { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
          { code: 'ASSIGNEE_ELIGIBLE', state: 'met', field: 'assignedTo' },
          { code: 'DELIVERY_ITEM_PRESENT', state: 'met', field: 'deliveryItems' },
          { code: 'DELIVERY_ITEMS_VALID', state: 'met', field: 'deliveryItems' },
        ],
      },
    });
  });

  it('projects ACCEPT always and START from the tolerance and authorization facts', async () => {
    const repo = new LifecycleRepository();
    repo.job.scheduledAt = '2026-07-13T13:00:00.000Z';
    repo.job.scheduledEndsAt = '2026-07-13T14:00:00.000Z';
    const commands = async (at: Date) => (await new JobCardService(repo, () => at)
      .detail(staff, 'job-1')).workflowContext.allowedCommands;

    // JOB-010 §1: acceptance is never gated by the planned instant.
    repo.job.status = 'NEW';
    expect(await commands(time)).toContain('ACCEPT_ASSIGNMENT');

    // JOB-010 §1a: 60 minutes early is outside the 30-minute tolerance.
    repo.job.status = 'ACCEPTED';
    expect(await commands(time)).not.toContain('START');
    // Equality at scheduledAt - 30 minutes is allowed.
    expect(await commands(new Date('2026-07-13T12:30:00.000Z'))).toContain('START');
    // A valid authorization widens it back to any instant.
    repo.job.earlyStartAuthorized = true;
    expect(await commands(time)).toContain('START');
    // ...but only for the planned interval types.
    repo.job.type = 'GENERAL_TASK';
    expect(await commands(time)).not.toContain('START');
  });

  it('returns null readiness outside execution, correction, and review', async () => {
    const repo = new LifecycleRepository();
    for (const status of ['NEW', 'ACCEPTED', 'COMPLETED', 'CANCELLED'] as const) {
      repo.job.status = status;
      const result = await new JobCardService(repo, () => time).detail(manager, 'job-1');
      expect(result.workflowContext.submissionReadiness).toBeNull();
    }
  });

  it('exposes start capture capability only from enabled server truth for assigned Staff', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'ACCEPTED';
    const enabled = new JobCardService(repo, () => time, undefined, {
      enabled: true,
      reverseGeocoder: { reverse: async () => ({
        neighborhood: null, district: null, city: null, approximateLabel: 'Yaklaşık konum',
      }) },
    });

    expect((await enabled.detail(staff, 'job-1')).workflowContext.startLocationCaptureEnabled)
      .toBe(true);
    expect((await enabled.detail(manager, 'job-1')).workflowContext.startLocationCaptureEnabled)
      .toBe(false);
    expect((await new JobCardService(repo, () => time).detail(staff, 'job-1'))
      .workflowContext.startLocationCaptureEnabled).toBe(false);
  });

  it('returns 404 for another Staff assignment before readiness queries', async () => {
    const repo = new LifecycleRepository();
    repo.job.assignedTo = 'staff-2';
    repo.job.status = 'IN_PROGRESS';
    await expect(new JobCardService(repo, () => time).detail(staff, 'job-1'))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    expect(repo.submissionReads).toEqual([]);
  });

  it.each([
    ['acceptAssignment', 'NEW', 'ACCEPTED', 'JOB_ACCEPTED', 'JOB_ACCEPT_ASSIGNMENT'],
    ['start', 'ACCEPTED', 'IN_PROGRESS', 'JOB_STARTED', 'JOB_START'],
    ['submitForApproval', 'IN_PROGRESS', 'WAITING_APPROVAL', 'JOB_SUBMITTED_FOR_APPROVAL', 'JOB_SUBMIT_FOR_APPROVAL'],
    ['approve', 'WAITING_APPROVAL', 'COMPLETED', 'JOB_APPROVED', 'JOB_APPROVE'],
    ['requestRevision', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'JOB_REVISION_REQUESTED', 'JOB_REQUEST_REVISION'],
    ['withdrawFromApproval', 'WAITING_APPROVAL', 'IN_PROGRESS', 'JOB_APPROVAL_WITHDRAWN', 'JOB_WITHDRAW_FROM_APPROVAL'],
    ['resume', 'REVISION_REQUESTED', 'IN_PROGRESS', 'JOB_RESUMED', 'JOB_RESUME'],
    ['cancel', 'IN_PROGRESS', 'CANCELLED', 'JOB_CANCELLED', 'JOB_CANCEL'],
  ] as const)('executes %s with one version increment and one named event', async (
    method, source, target, event, operationKey,
  ) => {
    const repo = new LifecycleRepository(); repo.job.status = source as JobCardStatus;
    const service = new JobCardService(repo, () => time);
    const commandInput = method === 'requestRevision'
      ? { ...input(method), revisionReason: ' Düzeltin ' }
      : method === 'cancel' ? { ...input(method), cancelReason: ' İptal edildi ' }
        : { ...input(method), note: method === 'approve' || method === 'submitForApproval' ? ' Not ' : undefined };

    const result = await service[method](method === 'approve' || method === 'requestRevision' || method === 'cancel' ? manager : staff, 'job-1', commandInput as never);

    expect(result).toMatchObject({ status: target, version: 3 });
    const expectedEvents = [event];
    expect(repo.events.map((item) => item.event)).toEqual(expectedEvents);
    expect(repo.events[0]).toMatchObject({ clientActionId: method });
    expect(repo.claims[0]).toMatchObject({ operationKey: `${operationKey}:job-1`, clientActionId: method });
    expect(repo.transitions).toHaveLength(1);
  });

  it('accepts an assignment as NEW -> ACCEPTED with accepted facts and JOB_ACCEPTED', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    const service = new JobCardService(repo, () => time);

    const result = await service.acceptAssignment(staff, 'job-1', input('accept-1', 1));

    expect(result).toMatchObject({
      status: 'ACCEPTED',
      version: 2,
      workflowContext: {
        lifecycle: {
          acceptedAt: time.toISOString(),
          acceptedBy: { id: 'staff-1', name: 'Staff One' },
        },
      },
    });
    expect(repo.acceptedAt).toEqual(time);
    expect(repo.acceptedBy).toBe('staff-1');
    expect(repo.transitions).toEqual([expect.objectContaining({
      command: 'ACCEPT_ASSIGNMENT', status: 'ACCEPTED', actorId: 'staff-1',
    })]);
    expect(repo.events).toEqual([expect.objectContaining({
      event: 'JOB_ACCEPTED',
      clientActionId: 'accept-1',
      oldValue: { status: 'NEW', version: 1 },
      newValue: { status: 'ACCEPTED', version: 2 },
    })]);
  });

  it.each([manager, { id: 'admin-1', organizationId: 'org-1', role: 'ADMIN' as const }])(
    'forbids management acceptance by %s without mutation',
    async (actor) => {
      const repo = new LifecycleRepository();
      repo.job.status = 'NEW';
      repo.job.version = 1;
      await expect(new JobCardService(repo, () => time).acceptAssignment(actor, 'job-1', input('mgr-accept', 1)))
        .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      expect(repo.transitions).toHaveLength(0);
      expect(repo.events).toHaveLength(0);
      expect(repo.job).toMatchObject({ status: 'NEW', version: 1 });
    },
  );

  it('rejects stale acceptance with VERSION_CONFLICT without mutation', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 2;
    await expect(new JobCardService(repo, () => time).acceptAssignment(staff, 'job-1', input('stale-accept', 1)))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT', statusCode: 409 });
    expect(repo.transitions).toHaveLength(0);
    expect(repo.events).toHaveLength(0);
  });

  it('replays a completed acceptance without duplicate transition or activity', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    const service = new JobCardService(repo, () => time);
    const command = input('accept-replay', 1);

    const first = await service.acceptAssignment(staff, 'job-1', command);
    const replay = await service.acceptAssignment(staff, 'job-1', command);

    expect(replay).toEqual(first);
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
    expect(repo.events[0]).toMatchObject({ event: 'JOB_ACCEPTED' });
    expect(repo.claims[0]?.operationKey).toBe('JOB_ACCEPT_ASSIGNMENT:job-1');
    // 049: the immutable receipt lives on the intent row, keyed by the same
    // semantic identity, with business time from the reservation.
    expect(repo.intentRows.get('staff-1:accept-replay:JOB_ACCEPT_ASSIGNMENT:job-1'))
      .toMatchObject({ state: 'COMPLETED' });
    expect(repo.intentRows.get('staff-1:accept-replay:JOB_ACCEPT_ASSIGNMENT:job-1')?.response)
      .toEqual({ jobCardId: 'job-1', evaluatedAt: time.toISOString() });
  });

  it('rechecks current assignment before replaying a completed acceptance', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    const service = new JobCardService(repo, () => time);
    const command = input('accept-reassigned-replay', 1);
    await service.acceptAssignment(staff, 'job-1', command);
    repo.job = { ...repo.job, assignedTo: 'staff-2' };

    await expect(service.acceptAssignment(staff, 'job-1', command))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
  });

  it('rechecks current role before replaying a completed management lifecycle action', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'WAITING_APPROVAL';
    repo.job.version = 2;
    const service = new JobCardService(repo, () => time);
    const command = {
      clientActionId: 'revision-demoted-replay',
      expectedVersion: 2,
      revisionReason: 'Teslim miktarını düzeltin.',
    };
    await service.requestRevision(manager, 'job-1', command);

    await expect(service.requestRevision(
      { ...manager, role: 'STAFF' },
      'job-1',
      command,
    )).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
  });

  it('decodes a legacy lifecycle detail response and runs the current presenter', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    repo.completed.set(
      'staff-1:legacy-accept-replay:JOB_ACCEPT_ASSIGNMENT:job-1',
      repo.persistedDetail,
    );
    const service = new JobCardService(repo, () => time);

    const replay = await service.acceptAssignment(
      staff,
      'job-1',
      input('legacy-accept-replay', 1),
    );

    expect(replay).toMatchObject({ id: 'job-1', followUpContext: null });
    expect(repo.transitions).toHaveLength(0);
    expect(repo.events).toHaveLength(0);
  });

  it.each([
    ['requestRevision', 'JOB_REVISION_REQUESTED', { revisionReason: ' Miktarı düzeltin ' }, 'Miktarı düzeltin'],
    ['cancel', 'JOB_CANCELLED', { cancelReason: ' Müşteri iptal etti ' }, 'Müşteri iptal etti'],
  ] as const)('stores a safe reason for %s activity', async (method, event, reasonInput, reason) => {
    const repo = new LifecycleRepository();
    repo.job.status = method === 'cancel' ? 'IN_PROGRESS' : 'WAITING_APPROVAL';
    await new JobCardService(repo)[method](manager, 'job-1', {
      clientActionId: method, expectedVersion: 2, ...reasonInput,
    } as never);
    expect(repo.events[0]).toMatchObject({ event, metadata: { noteId: expect.any(String) } });
  });

  it('does not attach reason metadata for non-revision non-cancel lifecycle events', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'ACCEPTED';
    await new JobCardService(repo).start(staff, 'job-1', input('start-no-reason'));
    expect(repo.events[0]).toMatchObject({ event: 'JOB_STARTED' });
    expect(repo.events[0]?.metadata).toBeUndefined();
  });

  it('replays a completed withdrawal without duplicate transition or activity', async () => {
    const repo = new LifecycleRepository(); repo.job.status = 'WAITING_APPROVAL'; repo.job.version = 3;
    const service = new JobCardService(repo);
    const command = { clientActionId: 'withdraw-1', expectedVersion: 3 };

    const first = await service.withdrawFromApproval(staff, 'job-1', command);
    const replay = await service.withdrawFromApproval(staff, 'job-1', command);

    expect(replay).toEqual(first);
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
    expect(repo.events[0]).toMatchObject({
      event: 'JOB_APPROVAL_WITHDRAWN',
      oldValue: { status: 'WAITING_APPROVAL' },
      newValue: { status: 'IN_PROGRESS' },
    });
    expect(repo.claims[0]?.operationKey).toBe('JOB_WITHDRAW_FROM_APPROVAL:job-1');
  });

  it.each([manager, { id: 'admin-1', organizationId: 'org-1', role: 'ADMIN' as const }])
  ('allows %s to withdraw approval with the canonical audit actor', async (actor) => {
    const repo = new LifecycleRepository(); repo.job.status = 'WAITING_APPROVAL'; repo.job.version = 3;
    const result = await new JobCardService(repo).withdrawFromApproval(actor, 'job-1', {
      clientActionId: `withdraw-${actor.role}`, expectedVersion: 3,
    });

    expect(result).toMatchObject({ status: 'IN_PROGRESS', version: 4 });
    expect(repo.events).toHaveLength(1);
    expect(repo.events[0]).toMatchObject({
      event: 'JOB_APPROVAL_WITHDRAWN', actorId: actor.id,
    });
  });

  it('allows ACCEPT_ASSIGNMENT before the server scheduled instant', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    repo.job.scheduledAt = '2026-07-13T12:00:00.001Z';

    // JOB-010 §1: acceptance is no longer gated by scheduledAt.
    await expect(new JobCardService(repo, () => time).acceptAssignment(
      staff,
      'job-1',
      input('accept-before-schedule', 1),
    )).resolves.toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
  });

  it.each([
    ['at', time.toISOString()],
    ['after', '2026-07-13T11:59:59.999Z'],
    ['without a schedule', null],
  ] as const)('allows ACCEPT_ASSIGNMENT %s its scheduled instant', async (_boundary, scheduledAt) => {
    const repo = new LifecycleRepository();
    repo.job.status = 'NEW';
    repo.job.version = 1;
    repo.job.scheduledAt = scheduledAt;

    await expect(new JobCardService(repo, () => time).acceptAssignment(
      staff,
      'job-1',
      input(`accept-${_boundary}`, 1),
    )).resolves.toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(repo.transitions).toHaveLength(1);
  });

  it('rejects START before scheduledAt for a non-interval type without mutation', async () => {
    const repo = new LifecycleRepository();
    repo.job.type = 'GENERAL_TASK';
    repo.job.status = 'ACCEPTED';
    repo.job.version = 2;
    repo.job.scheduledAt = '2026-07-13T12:00:00.001Z';
    repo.job.scheduledEndsAt = null;

    await expect(new JobCardService(repo, () => time).start(
      staff,
      'job-1',
      input('start-too-early', 2),
    )).rejects.toMatchObject({ code: 'INVALID_TRANSITION', statusCode: 409 });
    expect(repo.job).toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(repo.transitions).toHaveLength(0);
    expect(repo.events).toHaveLength(0);
  });

  it.each([
    ['exactly 30 minutes before', '2026-07-13T12:30:00.000Z', '2026-07-13T13:30:00.000Z', false, true],
    ['one millisecond earlier than the tolerance', '2026-07-13T12:30:00.001Z', '2026-07-13T13:30:00.000Z', false, false],
    ['earlier with an early-start authorization', '2026-07-13T13:00:00.000Z', '2026-07-13T14:00:00.000Z', true, true],
  ] as const)('START %s for a planned interval job', async (
    _case, scheduledAt, scheduledEndsAt, authorized, allowed,
  ) => {
    const repo = new LifecycleRepository();
    repo.job.status = 'ACCEPTED';
    repo.job.version = 2;
    repo.job.scheduledAt = scheduledAt;
    repo.job.scheduledEndsAt = scheduledEndsAt;
    repo.job.earlyStartAuthorized = authorized;

    const attempt = new JobCardService(repo, () => time).start(
      staff,
      'job-1',
      input(`start-${_case}`, 2),
    );
    if (allowed) {
      await expect(attempt).resolves.toMatchObject({ status: 'IN_PROGRESS', version: 3 });
      expect(repo.transitions).toHaveLength(1);
      // JOB-010 §1a: an early start never rewrites the planned interval.
      expect(repo.job).toMatchObject({ scheduledAt, scheduledEndsAt });
    } else {
      await expect(attempt).rejects.toMatchObject({ code: 'INVALID_TRANSITION', statusCode: 409 });
      expect(repo.job).toMatchObject({ status: 'ACCEPTED', version: 2 });
      expect(repo.transitions).toHaveLength(0);
      expect(repo.events).toHaveLength(0);
    }
  });

  it.each([
    ['at', time.toISOString(), '2026-07-13T12:30:00.000Z'],
    ['after', '2026-07-13T11:59:59.999Z', '2026-07-13T12:30:00.000Z'],
  ] as const)('allows START %s its scheduled instant', async (_boundary, scheduledAt, scheduledEndsAt) => {
    const repo = new LifecycleRepository();
    repo.job.status = 'ACCEPTED';
    repo.job.version = 2;
    repo.job.scheduledAt = scheduledAt;
    repo.job.scheduledEndsAt = scheduledEndsAt;

    await expect(new JobCardService(repo, () => time).start(
      staff,
      'job-1',
      input(`start-${_boundary}`, 2),
    )).resolves.toMatchObject({ status: 'IN_PROGRESS', version: 3 });
    expect(repo.transitions).toHaveLength(1);
  });

  it('rejects START without a planned interval', async () => {
    const repo = new LifecycleRepository();
    repo.job.status = 'ACCEPTED';
    repo.job.version = 2;
    repo.job.scheduledAt = null;
    repo.job.scheduledEndsAt = null;

    await expect(new JobCardService(repo, () => time).start(
      staff,
      'job-1',
      input('start-without-schedule', 2),
    )).rejects.toMatchObject({ code: 'SCHEDULED_INTERVAL_REQUIRED', statusCode: 400 });
    expect(repo.job).toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(repo.transitions).toHaveLength(0);
    expect(repo.events).toHaveLength(0);
  });

  it('rejects stale and non-waiting withdrawals without mutation', async () => {
    const stale = new LifecycleRepository(); stale.job.status = 'WAITING_APPROVAL'; stale.job.version = 3;
    await expect(new JobCardService(stale).withdrawFromApproval(staff, 'job-1', input('stale-withdraw', 2)))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(stale.events).toHaveLength(0);

    const invalid = new LifecycleRepository(); invalid.job.status = 'IN_PROGRESS';
    await expect(new JobCardService(invalid).withdrawFromApproval(staff, 'job-1', input('invalid-withdraw')))
      .rejects.toMatchObject({ code: 'INVALID_TRANSITION' });
    expect(invalid.events).toHaveLength(0);
  });

  it.each([
    ['acceptAssignment', 'NEW', 'ACCEPTED', 'JOB_ACCEPTED'],
    ['start', 'ACCEPTED', 'IN_PROGRESS', 'JOB_STARTED'],
    ['submitForApproval', 'IN_PROGRESS', 'WAITING_APPROVAL', 'JOB_SUBMITTED_FOR_APPROVAL'],
    ['approve', 'WAITING_APPROVAL', 'COMPLETED', 'JOB_APPROVED'],
    ['requestRevision', 'WAITING_APPROVAL', 'REVISION_REQUESTED', 'JOB_REVISION_REQUESTED'],
    ['resume', 'REVISION_REQUESTED', 'IN_PROGRESS', 'JOB_RESUMED'],
    ['cancel', 'IN_PROGRESS', 'CANCELLED', 'JOB_CANCELLED'],
  ] as const)('runs General Task %s through the shared lifecycle engine', async (
    method, source, target, event,
  ) => {
    const repo = new LifecycleRepository();
    repo.job = {
      ...repo.job, type: 'GENERAL_TASK', status: source, customerId: null,
      contactId: null, title: 'Doktoru ara',
    };
    repo.items = [];
    const commandInput = method === 'requestRevision'
      ? { ...input(`task-${method}`), revisionReason: ' Düzeltin ' }
      : method === 'cancel'
        ? { ...input(`task-${method}`), cancelReason: ' İptal edildi ' }
        : { ...input(`task-${method}`) };
    const commandActor = method === 'approve' || method === 'requestRevision' || method === 'cancel'
      ? manager : staff;

    const result = await new JobCardService(repo, () => time)[method](
      commandActor, 'job-1', commandInput as never,
    );

    expect(result).toMatchObject({ type: 'GENERAL_TASK', status: target, version: 3 });
    expect(result).toMatchObject({ assignee: { id: 'staff-1', name: 'Staff One' } });
    const expectedEvents = [event];
    expect(repo.events.map((item) => item.event)).toEqual(expectedEvents);
    expect(repo.transitions).toHaveLength(1);
  });

  it('sets accepted facts and preserves the first startedAt across start and resume', async () => {
    const repo = new LifecycleRepository(); const service = new JobCardService(repo, () => time);
    repo.job.status = 'NEW';
    await service.acceptAssignment(staff, 'job-1', input('accept'));
    expect(repo.acceptedAt).toEqual(time);
    expect(repo.acceptedBy).toBe('staff-1');

    repo.job.status = 'ACCEPTED'; repo.job.version = 3;
    await service.start(staff, 'job-1', input('start', 3));
    expect(repo.startedAt).toEqual(time);
    const firstStartedAt = repo.startedAt;

    repo.job.status = 'REVISION_REQUESTED'; repo.job.version = 4;
    await service.resume(staff, 'job-1', input('resume', 4));
    expect(repo.startedAt).toBe(firstStartedAt);
    expect(repo.transitions.at(-1)).toMatchObject({ command: 'RESUME' });
  });

  it('preserves latest revision fields on resume and replaces them on the next revision request', async () => {
    const repo = new LifecycleRepository(); const service = new JobCardService(repo, () => time);
    repo.job.status = 'WAITING_APPROVAL'; repo.job.version = 3;
    await service.requestRevision(manager, 'job-1', {
      clientActionId: 'revision-1', expectedVersion: 3, revisionReason: ' İlk neden ',
    });
    expect(repo.revision).toEqual({ at: time, by: 'manager-1', reason: 'İlk neden' });
    expect(repo.notes[0]).toMatchObject({
      authorId: 'manager-1', authorNameSnapshot: 'Manager One',
      authorRoleSnapshot: 'MANAGER', workflowStage: 'WAITING_APPROVAL',
      context: 'REQUEST_REVISION', note: 'İlk neden', relatedActivityId: 'activity-1',
    });
    expect(repo.events[0]?.metadata).toEqual({
      noteId: repo.notes[0]?.id,
      // OVR-5b §3.7: the revision activity records the stored correction
      // deadline (the 24h default against this reserved_at).
      correctionDueAt: '2026-07-14T12:00:00.000Z',
    });

    repo.job.status = 'REVISION_REQUESTED'; repo.job.version = 4;
    await service.resume(staff, 'job-1', input('resume-after-revision', 4));
    expect(repo.revision.reason).toBe('İlk neden');

    repo.job.status = 'WAITING_APPROVAL'; repo.job.version = 5;
    await service.requestRevision(manager, 'job-1', {
      clientActionId: 'revision-2', expectedVersion: 5, revisionReason: ' İkinci neden ',
    });
    expect(repo.revision).toEqual({ at: time, by: 'manager-1', reason: 'İkinci neden' });
  });

  it('writes cancellation fields only for cancel', async () => {
    const repo = new LifecycleRepository(); const service = new JobCardService(repo, () => time);
    await service.submitForApproval(staff, 'job-1', { ...input('submit'), note: ' Bitti ' });
    expect(repo.cancellation).toEqual({ at: null, by: null, reason: null });
    expect(repo.transitions[0]?.note).toBe('Bitti');
    expect(repo.notes[0]).toMatchObject({
      authorId: 'staff-1', authorNameSnapshot: 'Staff One', authorRoleSnapshot: 'STAFF',
      workflowStage: 'IN_PROGRESS', context: 'SUBMIT_FOR_APPROVAL',
      relatedActivityId: 'activity-1', note: 'Bitti',
    });
    expect(repo.events[0]).toMatchObject({
      event: 'JOB_SUBMITTED_FOR_APPROVAL', metadata: { noteId: repo.notes[0]?.id },
    });
    expect(repo.events.some((event) => event.event === 'NOTE_ADDED')).toBe(false);

    repo.job.status = 'IN_PROGRESS'; repo.job.version = 3;
    await service.cancel(manager, 'job-1', { ...input('cancel', 3), cancelReason: ' Müşteri iptal etti ' });
    expect(repo.cancellation).toEqual({ at: time, by: 'manager-1', reason: 'Müşteri iptal etti' });
    expect(repo.notes[1]).toMatchObject({
      authorId: 'manager-1', workflowStage: 'IN_PROGRESS', context: 'CANCEL',
      relatedActivityId: 'activity-2', note: 'Müşteri iptal etti',
    });
  });

  it.each([
    ['cancel', 'IN_PROGRESS', 'CANCELLED'],
    ['approve', 'WAITING_APPROVAL', 'COMPLETED'],
  ] as const)('cancels pending calendar reminders when jobs %s', async (method, status, target) => {
    const repo = new LifecycleRepository();
    repo.job = {
      ...repo.job,
      status,
      scheduledAt: '2026-07-30T09:00:00.000Z',
      scheduledEndsAt: '2026-07-30T10:00:00.000Z',
    };
    const service = new JobCardService(
      repo,
      () => time,
      undefined,
      undefined,
      undefined,
      { enabled: true, reminderLeadMinutes: 30 },
    );
    if (method === 'cancel') {
      await service.cancel(manager, 'job-1', {
        ...input('calendar-cancel'),
        cancelReason: 'İptal',
      });
      expect(repo.calendarSyncs).toEqual([expect.objectContaining({
        jobCardId: 'job-1',
        active: false,
      })]);
    } else {
      await service.approve(manager, 'job-1', input('calendar-complete'));
      expect(repo.calendarSyncs).toEqual([
        expect.objectContaining({ jobCardId: 'job-1', active: false }),
      ]);
    }
    expect(repo.job.status).toBe(target);
  });

  it('allows assigned Staff to cancel throughout the active lifecycle', async () => {
    for (const status of ['NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'] as const) {
      const repo = new LifecycleRepository(); repo.job.status = status;
      const result = await new JobCardService(repo, () => time).cancel(staff, 'job-1', {
        clientActionId: `staff-cancel-${status}`, expectedVersion: repo.job.version,
        cancelReason: 'Neden',
      });
      expect(result).toMatchObject({ status: 'CANCELLED', version: 3 });
      expect(repo.cancellation).toEqual({ at: time, by: 'staff-1', reason: 'Neden' });
      expect(repo.events[0]).toMatchObject({
        event: 'JOB_CANCELLED', oldValue: { status }, newValue: { status: 'CANCELLED' },
      });
      expect(repo.notes).toEqual([expect.objectContaining({
        workflowStage: status, context: 'CANCEL', note: 'Neden',
        relatedActivityId: 'activity-1',
      })]);
      expect(repo.events[0]?.metadata).toEqual({ noteId: repo.notes[0]?.id });
    }
  });

  it.each([1, 255] as const)('accepts a %i-code-point action ID', async (length) => {
    const repo = new LifecycleRepository(); repo.job.status = 'NEW';
    await expect(new JobCardService(repo).acceptAssignment(staff, 'job-1', input('😀'.repeat(length))))
      .resolves.toMatchObject({ status: 'ACCEPTED' });
    expect(repo.claims[0]!.clientActionId).toBe('😀'.repeat(length));
  });

  it('rejects invalid action IDs, versions, and lifecycle text before claiming an action', async () => {
    const cases: Array<() => Promise<unknown>> = [];
    for (const clientActionId of ['', '😀'.repeat(256)]) {
      cases.push(() => new JobCardService(new LifecycleRepository()).acceptAssignment(staff, 'job-1', input(clientActionId)));
    }
    cases.push(() => new JobCardService(new LifecycleRepository()).acceptAssignment(staff, 'job-1', input('bad-version', 0)));
    cases.push(() => new JobCardService(new LifecycleRepository()).submitForApproval(staff, 'job-1', {
      ...input('long-note'), note: '😀'.repeat(2_001),
    }));
    cases.push(() => new JobCardService(new LifecycleRepository()).cancel(manager, 'job-1', {
      ...input('long-cancel'), cancelReason: '😀'.repeat(2_001),
    }));
    for (const run of cases) await expect(run()).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it.each([
    ['requestRevision', 'revisionReason', 'REVISION_REASON_REQUIRED'],
    ['cancel', 'cancelReason', 'CANCEL_REASON_REQUIRED'],
  ] as const)('rejects an empty %s reason before claiming an action', async (method, field, code) => {
    const repo = new LifecycleRepository(); repo.job.status = 'WAITING_APPROVAL'; repo.job.version = 3;
    await expect(new JobCardService(repo)[method](manager, 'job-1', {
      clientActionId: `empty-${field}`, expectedVersion: 3, [field]: ' ',
    } as never)).rejects.toMatchObject({ code });
    expect(repo.claims).toHaveLength(0);
  });

  it.each([undefined, null, '  '] as const)(
    'rejects a missing or blank submission note before claiming an action',
    async (note) => {
      const repo = new LifecycleRepository();
      await expect(new JobCardService(repo).submitForApproval(staff, 'job-1', {
        ...input('required-submission-note'), note,
      })).rejects.toMatchObject({ code: 'SUBMISSION_NOTE_REQUIRED', statusCode: 400 });
      expect(repo.claims).toHaveLength(0);
    },
  );

  it('trims optional approval notes and accepts their 0/2,000 code-point bounds', async () => {
    const empty = new LifecycleRepository();
    empty.job.status = 'WAITING_APPROVAL';
    await new JobCardService(empty, () => time).approve(manager, 'job-1', { ...input('empty-note'), note: '  ' });
    expect(empty.transitions[0]!.note).toBeNull();
    expect(empty.notes).toHaveLength(0);

    const max = new LifecycleRepository();
    max.job.status = 'WAITING_APPROVAL';
    await new JobCardService(max, () => time).approve(manager, 'job-1', {
      ...input('max-note'), note: ` ${'😀'.repeat(2_000)} `,
    });
    expect(max.transitions[0]!.note).toBe('😀'.repeat(2_000));
    expect(max.notes).toEqual([expect.objectContaining({
      authorId: 'manager-1', authorRoleSnapshot: 'MANAGER',
      workflowStage: 'WAITING_APPROVAL', context: 'APPROVE', note: '😀'.repeat(2_000),
    })]);
  });

  it('returns version conflict and action-in-progress without mutation or activity', async () => {
    const stale = new LifecycleRepository();
    await expect(new JobCardService(stale).submitForApproval(staff, 'job-1', input('stale', 9)))
      .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(stale.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(stale.events).toHaveLength(0);

    const processing = new LifecycleRepository();
    processing.processing.add('staff-1:busy:JOB_SUBMIT_FOR_APPROVAL:job-1');
    await expect(new JobCardService(processing).submitForApproval(staff, 'job-1', input('busy')))
      .rejects.toMatchObject({ code: 'ACTION_IN_PROGRESS' });
    expect(processing.transitions).toHaveLength(0);
  });

  it('replays the completed response without a second transition or event', async () => {
    const repo = new LifecycleRepository();
    const service = new JobCardService(repo, advancingClock());
    const first = await service.submitForApproval(staff, 'job-1', input('replay'));
    await expect(service.submitForApproval(staff, 'job-1', input('replay'))).resolves.toEqual(first);
    await expect(service.submitForApproval(staff, 'job-1', input('replay'))).resolves.toEqual(first);
    const evaluatedAt = first.workflowContext.submissionReadiness?.evaluatedAt;
    expect(evaluatedAt).toBeTypeOf('string');
    expect(repo.claims).toHaveLength(3);
    expect(repo.job.version).toBe(3);
    expect(repo.transitions).toHaveLength(1);
    expect(repo.events).toHaveLength(1);
    expect(repo.notes).toHaveLength(1);
  });

  it('isolates same-command action replay by target JobCard', async () => {
    const { repository, jobs, events } = twoJobRepository();
    const service = new JobCardService(repository);
    const command = { clientActionId: 'shared-accept-action', expectedVersion: 1 };

    const first = await service.acceptAssignment(staff, 'job-1', command);
    const second = await service.acceptAssignment(staff, 'job-2', command);

    expect(first).toMatchObject({ id: 'job-1', status: 'ACCEPTED', version: 2 });
    expect(second).toMatchObject({ id: 'job-2', status: 'ACCEPTED', version: 2 });
    expect(second.id).not.toBe(first.id);
    expect(jobs.get('job-2')).toMatchObject({ status: 'ACCEPTED', version: 2 });
    expect(events.map((event) => event.jobCardId)).toEqual(['job-1', 'job-2']);

    await expect(service.acceptAssignment(staff, 'job-1', command)).resolves.toEqual(first);
    await expect(service.acceptAssignment(staff, 'job-2', command)).resolves.toEqual(second);
    expect(events).toHaveLength(2);
  });

  it('rolls back transition and claim effects after policy or repository failure', async () => {
    const denied = new LifecycleRepository(); denied.job.status = 'WAITING_APPROVAL'; denied.job.version = 3;
    await expect(new JobCardService(denied).approve(staff, 'job-1', input('denied', 3)))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(denied.job).toMatchObject({ status: 'WAITING_APPROVAL', version: 3 });
    expect(denied.events).toHaveLength(0);

    const failed = new LifecycleRepository(); failed.failActivity = true;
    await expect(new JobCardService(failed, () => time).submitForApproval(staff, 'job-1', input('activity-fails')))
      .rejects.toThrow('activity failed');
    expect(failed.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(failed.events).toHaveLength(0); expect(failed.transitions).toHaveLength(0);

    const noteFailed = new LifecycleRepository(); noteFailed.failNote = true;
    await expect(new JobCardService(noteFailed, () => time).submitForApproval(
      staff, 'job-1', input('note-fails'),
    )).rejects.toThrow('note failed');
    expect(noteFailed.job).toMatchObject({ status: 'IN_PROGRESS', version: 2 });
    expect(noteFailed.events).toHaveLength(0);
    expect(noteFailed.transitions).toHaveLength(0);
    expect(noteFailed.notes).toHaveLength(0);
  });

  it('keeps product-delivery readiness checks on submission', async () => {
    const repo = new LifecycleRepository(); repo.items = [];
    await expect(new JobCardService(repo).submitForApproval(staff, 'job-1', input('missing-items')))
      .rejects.toMatchObject({ code: 'DELIVERY_NOT_READY' });
    repo.items = new LifecycleRepository().items; repo.assignee.isActive = false;
    await expect(new JobCardService(repo).submitForApproval(staff, 'job-1', input('inactive-assignee')))
      .rejects.toMatchObject({ code: 'ASSIGNEE_NOT_ELIGIBLE' });
  });

  it('submits a title-only General Task without Customer or delivery items', async () => {
    const repo = new LifecycleRepository();
    repo.job = {
      ...repo.job, type: 'GENERAL_TASK', title: 'Doktoru ara', customerId: null, contactId: null,
    };
    repo.items = [];

    await expect(new JobCardService(repo, () => time).submitForApproval(staff, 'job-1', {
      ...input('task-submit'),
    }))
      .resolves.toMatchObject({ type: 'GENERAL_TASK', status: 'WAITING_APPROVAL', version: 3 });
    expect(repo.events.map((item) => item.event)).toEqual(['JOB_SUBMITTED_FOR_APPROVAL']);
  });

  it.each([
    'POSITIVE', 'FOLLOW_UP_REQUIRED', 'NO_DECISION', 'NOT_INTERESTED',
  ] as const)('submits a ready Sales Meeting with %s outcome', async (outcome) => {
    const repo = salesMeetingRepository();
    repo.meetingDetails = {
      ...repo.meetingDetails!,
      outcome,
      unsuccessfulReason: outcome === 'FOLLOW_UP_REQUIRED' ? 'REQUESTED_LATER' : null,
    };

    await expect(new JobCardService(repo, () => time).submitForApproval(
      staff,
      'job-1',
      outcome === 'FOLLOW_UP_REQUIRED'
        ? {
            ...input(`meeting-submit-${outcome}`),
            followUpProposal: {
              scheduledAt: '2026-07-13T12:15:00.000Z',
              type: 'SALES_MEETING',
              assignedTo: staff.id,
              followUpInstructions: 'Takip: Görüşme',
            },
          }
        : input(`meeting-submit-${outcome}`),
    )).resolves.toMatchObject({
      type: 'SALES_MEETING', status: 'WAITING_APPROVAL', version: 3,
    });
    expect(repo.submissionReads).toEqual([
      'assignee', 'customer', 'meeting_details',
      'assignee', 'customer', 'meeting_details',
    ]);
  });

  it('requires a structured reason and auto-schedules omitted unsuccessful-visit proposals', async () => {
    const withoutReason = salesMeetingRepository();
    withoutReason.meetingDetails = {
      ...withoutReason.meetingDetails!, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null,
    };
    await expect(new JobCardService(withoutReason, () => time).submitForApproval(
      staff, 'job-1', input('follow-up-without-reason'),
    )).rejects.toMatchObject({
      code: 'MEETING_NOT_READY', details: { fieldErrors: { unsuccessfulReason: expect.any(String) } },
    });

    const withoutProposal = salesMeetingRepository();
    withoutProposal.meetingDetails = {
      ...withoutProposal.meetingDetails!, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    };
    await expect(new JobCardService(withoutProposal, () => time).submitForApproval(
      staff, 'job-1', input('follow-up-without-proposal'),
    )).resolves.toMatchObject({ status: 'WAITING_APPROVAL' });
    expect(withoutProposal.transitions[0]?.followUpProposal).toMatchObject({
      scheduledAt: new Date('2026-07-20T12:00:00.000Z'),
      type: 'SALES_MEETING',
      assignedTo: staff.id,
      origin: 'SYSTEM',
    });

    const exactBoundary = salesMeetingRepository();
    exactBoundary.meetingDetails = {
      ...exactBoundary.meetingDetails!, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    };
    await expect(new JobCardService(exactBoundary, () => time).submitForApproval(
      staff, 'job-1', {
        ...input('follow-up-exact-boundary'),
        followUpProposal: {
          scheduledAt: '2026-07-13T12:15:00.000Z',
          type: 'SALES_MEETING', assignedTo: staff.id, followUpInstructions: 'Takip: Görüşme',
        },
      },
    )).resolves.toMatchObject({ status: 'WAITING_APPROVAL' });

    const belowBoundary = salesMeetingRepository();
    belowBoundary.meetingDetails = {
      ...belowBoundary.meetingDetails!, outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
    };
    await expect(new JobCardService(belowBoundary, () => time).submitForApproval(
      staff, 'job-1', {
        ...input('follow-up-below-boundary'),
        followUpProposal: {
          scheduledAt: '2026-07-13T12:14:59.000Z',
          type: 'SALES_MEETING', assignedTo: staff.id, followUpInstructions: 'Takip: Görüşme',
        },
      },
    )).rejects.toMatchObject({ code: 'FOLLOW_UP_PROPOSAL_INVALID', statusCode: 400 });

    const historical = salesMeetingRepository();
    historical.meetingDetails = {
      ...historical.meetingDetails!, meetingAt: '2020-01-01T09:00:00.000Z',
    };
    await expect(new JobCardService(historical, () => time).submitForApproval(
      staff, 'job-1', input('historical-meeting'),
    )).resolves.toMatchObject({ status: 'WAITING_APPROVAL' });
  });

  it.each([
    ['meetingAt', { meetingAt: null }],
    ['outcome', { outcome: null }],
    ['meetingSummary', { meetingSummary: null }],
    ['meetingSummary', { meetingSummary: '   ' }],
    ['nextFollowUpAt', {
      meetingAt: '2026-07-13T12:00:00.000Z',
      nextFollowUpAt: '2026-07-13T12:00:00.000Z',
    }],
  ] as const)('returns a safe MEETING_NOT_READY error for %s', async (field, detailPatch) => {
    const repo = salesMeetingRepository();
    repo.meetingDetails = { ...repo.meetingDetails!, ...detailPatch } as MeetingDetailsCandidate;

    await expect(new JobCardService(repo, () => time).submitForApproval(
      staff, 'job-1', input(`invalid-${field}-${JSON.stringify(detailPatch)}`),
    )).rejects.toMatchObject({
      code: 'MEETING_NOT_READY', statusCode: 400,
      details: { fieldErrors: { [field]: expect.any(String) } },
    });
    expect(repo.transitions).toHaveLength(0);
    expect(repo.events).toHaveLength(0);
  });

  it('accepts the exact +15 minute meeting boundary and rejects one millisecond later', async () => {
    const boundary = salesMeetingRepository();
    boundary.meetingDetails = {
      ...boundary.meetingDetails!, meetingAt: '2026-07-13T12:15:00.000Z',
    };
    await expect(new JobCardService(boundary, () => time).submitForApproval(
      staff, 'job-1', input('meeting-boundary'),
    )).resolves.toMatchObject({ status: 'WAITING_APPROVAL' });

    const future = salesMeetingRepository();
    future.meetingDetails = {
      ...future.meetingDetails!, meetingAt: '2026-07-13T12:15:00.001Z',
    };
    await expect(new JobCardService(future, () => time).submitForApproval(
      staff, 'job-1', input('meeting-too-far-future'),
    )).rejects.toMatchObject({
      code: 'MEETING_NOT_READY',
      details: { fieldErrors: { meetingAt: expect.any(String) } },
    });
  });

  it('uses deterministic Customer, assignee, then detail error priority', async () => {
    const missingCustomer = salesMeetingRepository();
    missingCustomer.submissionCustomer = null;
    missingCustomer.assignee.isActive = false;
    missingCustomer.meetingDetails = null;
    await expect(new JobCardService(missingCustomer, () => time).submitForApproval(
      staff, 'job-1', input('missing-customer-priority'),
    )).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND', statusCode: 404 });
    expect(missingCustomer.submissionReads).toEqual(['assignee', 'customer', 'meeting_details']);

    const inactiveCustomer = salesMeetingRepository();
    inactiveCustomer.submissionCustomer = {
      id: 'customer-1', organizationId: 'org-1', status: 'inactive',
    };
    await expect(new JobCardService(inactiveCustomer, () => time).submitForApproval(
      staff, 'job-1', input('inactive-customer-priority'),
    )).rejects.toMatchObject({ code: 'CUSTOMER_INACTIVE', statusCode: 409 });
    expect(inactiveCustomer.submissionReads).toEqual(['assignee', 'customer', 'meeting_details']);

    const crossOrganizationCustomer = salesMeetingRepository();
    crossOrganizationCustomer.submissionCustomer = {
      id: 'customer-1', organizationId: 'org-2', status: 'active',
    };
    await expect(new JobCardService(crossOrganizationCustomer, () => time).submitForApproval(
      staff, 'job-1', input('cross-organization-customer'),
    )).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND', statusCode: 404 });
    expect(crossOrganizationCustomer.submissionReads).toEqual(['assignee', 'customer', 'meeting_details']);

    const inactiveAssignee = salesMeetingRepository();
    inactiveAssignee.assignee.isActive = false;
    inactiveAssignee.meetingDetails = null;
    await expect(new JobCardService(inactiveAssignee, () => time).submitForApproval(
      staff, 'job-1', input('inactive-assignee-priority'),
    )).rejects.toMatchObject({ code: 'ASSIGNEE_NOT_ELIGIBLE', statusCode: 400 });
    expect(inactiveAssignee.submissionReads).toEqual(['assignee', 'customer', 'meeting_details']);
  });

  it('reports a missing structured detail row as a safe invariant failure', async () => {
    const repo = salesMeetingRepository();
    repo.meetingDetails = null;
    await expect(new JobCardService(repo, () => time).submitForApproval(
      staff, 'job-1', input('missing-meeting-detail'),
    )).rejects.toMatchObject({ code: 'INVARIANT_VIOLATION', statusCode: 500 });
  });

  it('resubmits a revised Sales Meeting through the shared lifecycle', async () => {
    const repo = salesMeetingRepository();
    repo.job.status = 'REVISION_REQUESTED';

    await new JobCardService(repo, () => time).resume(
      staff, 'job-1', input('resume-meeting'),
    );
    await expect(new JobCardService(repo, () => time).submitForApproval(
      staff, 'job-1', input('resubmit-meeting', 3),
    )).resolves.toMatchObject({ status: 'WAITING_APPROVAL', version: 4 });
    expect(repo.events.map((event) => event.event)).toEqual([
      'JOB_RESUMED', 'JOB_SUBMITTED_FOR_APPROVAL',
    ]);
  });

  it('rejects a General Task with an invalid persisted title or ineligible assignee', async () => {
    const invalidTitle = new LifecycleRepository();
    invalidTitle.job = {
      ...invalidTitle.job, type: 'GENERAL_TASK', title: '   ', customerId: null, contactId: null,
    };
    invalidTitle.items = [];
    await expect(new JobCardService(invalidTitle).submitForApproval(
      staff, 'job-1', input('invalid-task-title'),
    )).rejects.toMatchObject({ code: 'VALIDATION_ERROR', statusCode: 400 });
    expect(invalidTitle.transitions).toHaveLength(0);

    const inactiveAssignee = new LifecycleRepository();
    inactiveAssignee.job = {
      ...inactiveAssignee.job, type: 'GENERAL_TASK', customerId: null, contactId: null,
    };
    inactiveAssignee.items = [];
    inactiveAssignee.assignee.isActive = false;
    await expect(new JobCardService(inactiveAssignee).submitForApproval(
      staff, 'job-1', input('inactive-task-assignee'),
    )).rejects.toMatchObject({ code: 'ASSIGNEE_NOT_ELIGIBLE', statusCode: 400 });
    expect(inactiveAssignee.transitions).toHaveLength(0);
  });
});

describe('Postgres lifecycle transition persistence', () => {
  it('uses command-specific timestamp and reason assignments in one versioned update', async () => {
    const calls: Array<{ text: string; values: unknown[] }> = [];
    const client = {
      async query(text: string, values: unknown[] = []) {
        calls.push({ text, values });
        if (text.includes('UPDATE job_cards')) {
          return { rows: [{
            id: 'job-1', organization_id: 'org-1', type: 'PRODUCT_DELIVERY',
            status: 'IN_PROGRESS', version: 3, title: 'Teslim', description: null,
            customer_id: 'customer-1', contact_id: null, assigned_to: 'staff-1',
            created_by: 'staff-1', priority: 'normal', due_date: null,
          }] };
        }
        return { rows: [] };
      },
      release() {},
    };
    const repository = new PostgresJobCardRepository({ connect: async () => client } as never);

    await repository.executeTransaction((tx) => tx.transitionWithVersion({
      organizationId: 'org-1', jobCardId: 'job-1', expectedVersion: 2,
      command: 'START', status: 'IN_PROGRESS', occurredAt: time, actorId: 'staff-1',
      note: null, revisionReason: null, cancelReason: null,
    }));

    const update = calls.find((call) => call.text.includes('UPDATE job_cards'))!;
    expect(update.text).toContain("accepted_at = CASE WHEN $10 = 'RELEASE_ASSIGNMENT' THEN NULL");
    expect(update.text).toContain("WHEN $10 = 'ACCEPT_ASSIGNMENT' THEN $5");
    expect(update.text).toContain("accepted_by = CASE WHEN $10 = 'RELEASE_ASSIGNMENT' THEN NULL");
    expect(update.text).toContain("WHEN $10 = 'ACCEPT_ASSIGNMENT' THEN COALESCE($18::uuid, $6)");
    expect(update.text).not.toContain("planned_at = CASE WHEN $4 = 'PLANNED'");
    expect(update.text).toContain("started_at = CASE WHEN $10 = 'START' THEN COALESCE(started_at, $5) ELSE started_at END");
    expect(update.text).toContain("revision_requested_at = CASE WHEN $10 = 'REQUEST_REVISION'");
    expect(update.text).toContain("cancelled_at = CASE WHEN $10 = 'CANCEL'");
    expect(update.text).toContain("cancel_reason = CASE WHEN $10 = 'CANCEL' THEN $9 ELSE cancel_reason END");
    expect(update.text).toContain(
      "follow_up_cycle_end_reason = CASE WHEN $10 = 'CANCEL' THEN $17::varchar(40) ELSE follow_up_cycle_end_reason END",
    );
    expect(update.text.match(/\bWHERE\b/g)).toHaveLength(1);
    expect(update.values).toEqual([
      'org-1', 'job-1', 2, 'IN_PROGRESS', time, 'staff-1', null, null, null, 'START',
      null, null, null, null, null, null, null,
      // JOB-012: acceptedBy, has-schedule flag, scheduledAt, scheduledEndsAt.
      null, false, null, null,
    ]);
  });
});
