import type { FastifyReply, FastifyRequest } from 'fastify';

import { AppError } from '../../errors/index.js';
import type { JobCardService } from './service.js';
import type { InterventionQueueService } from './intervention-queue.js';
import type { InterventionHistoryService } from './intervention-history.js';
import type { InterventionTrackingService } from './intervention-tracking.js';
import type { InterventionOperationsReportService } from './intervention-operations-report.js';
import type { JobCardActor } from './types.js';
import {
  parseAvailableSlotsInput,
  parseFollowUpCreateInput,
  parseCustomerSchedulePreviewInput,
  parseJobCardCreateInput,
  parseProductDeliveryCreateInput,
} from './create-input.js';
import { parseMeetingDetailsPatch, parseMeetingJobCardId } from './meeting-details-input.js';
import {
  parseWeeklyReportBulkRequestInput,
  parseWeeklyReportCreateInput,
  parseWeeklyReportDraftPatch,
} from '../weekly-reports/create-input.js';
import {
  isoInstant,
  operationalNoteCursorTimestamp,
  uuidString,
  validation,
} from './validation.js';
import { parseJobCardBoardQuery, parseJobCardListQuery } from './workspace-query.js';
import { parseJobCardInvalidationInput } from './invalidation-input.js';
import { parseWeeklyReportRemovalInput } from '../weekly-reports/removal-input.js';
import type { WeeklyReportDetail } from '../weekly-reports/types.js';

type Params = { id: string; itemId?: string };

function actor(request: FastifyRequest): JobCardActor {
  const user = request.currentUser!;
  return { id: user.id, organizationId: user.organizationId, role: user.role };
}

export type InterventionQueueEndpoint = Pick<InterventionQueueService, 'list'>;

export function createInterventionQueueHandler(queue: InterventionQueueEndpoint) {
  return (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'private, no-store');
    return queue.list(actor(request), request.query);
  };
}

export type InterventionHistoryEndpoint = Pick<InterventionHistoryService, 'list'>;

export function createInterventionHistoryHandler(history: InterventionHistoryEndpoint) {
  return (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'private, no-store');
    return history.list(actor(request), request.query);
  };
}

export type InterventionTrackingEndpoint = Pick<InterventionTrackingService, 'list'>;

export function createInterventionTrackingHandler(tracking: InterventionTrackingEndpoint) {
  return (request: FastifyRequest) => tracking.list(actor(request), request.query);
}

export type InterventionOperationsReportEndpoint = Pick<InterventionOperationsReportService, 'list'>;

export function createInterventionOperationsReportHandler(report: InterventionOperationsReportEndpoint) {
  return (request: FastifyRequest) => report.list(actor(request), request.query);
}

function body(request: FastifyRequest, allowed: readonly string[]) {
  if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Geçerli bir istek gövdesi zorunludur.');
  }
  const value = request.body as Record<string, unknown>;
  if (Object.keys(value).some((key) => !allowed.includes(key))) {
    throw new AppError('VALIDATION_ERROR', 400, 'İstek desteklenmeyen alan içeriyor.');
  }
  return value;
}

function page(raw: unknown, defaultLimit: number) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const { includeSaleCapability: _sale, ...value } = raw as Record<string, unknown>;
  void _sale;
  for (const [key, entry] of Object.entries(value)) {
    if (!['limit', 'offset'].includes(key) || Array.isArray(entry)) throw validation(key);
  }
  const integer = (field: 'limit' | 'offset', fallback: number, minimum: number, maximum?: number) => {
    const entry = value[field];
    if (entry === undefined) return fallback;
    if (typeof entry !== 'string' || !/^\d+$/.test(entry)) throw validation(field);
    const parsed = Number(entry);
    if (!Number.isSafeInteger(parsed) || parsed < minimum
      || (maximum !== undefined && parsed > maximum)) throw validation(field);
    return parsed;
  };
  return { limit: integer('limit', defaultLimit, 1, 100), offset: integer('offset', 0, 0) };
}

/**
 * Slice 1/2 reader gate for SUBMIT location evidence. Detail-class endpoints
 * historically ignore unknown query keys (no behavior change for previous
 * bundles, which never send this parameter); only an explicit opt-in
 * receives the new response keys.
 */
function includeSubmitLocationCapability(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  return (raw as Record<string, unknown>).includeSubmitLocationCapability === 'true';
}

/**
 * Slice 3 reader gate for the meeting-details met-contact fields. Meeting
 * detail responses historically ignore unknown query keys, so previous
 * bundles (which never send this parameter) keep the legacy response shape;
 * only an explicit opt-in receives `metContactId`/`metContact`.
 */
function includeMetContactCapability(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  return (raw as Record<string, unknown>).includeMetContactCapability === 'true';
}

function queryValue(raw: unknown, key: string): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  return (raw as Record<string, unknown>)[key];
}

function saleCapability(raw: unknown) {
  return !!raw && typeof raw === 'object' && !Array.isArray(raw)
    && (raw as Record<string, unknown>).includeSaleCapability === 'true';
}
function removalCapability(raw: unknown) {
  return !!raw && typeof raw === 'object'
    && (raw as Record<string, unknown>).includeWeeklyReportRemovalCapability === 'true';
}

function weeklyReportResponse(report: WeeklyReportDetail, query: unknown) {
  if (removalCapability(query)) return report;
  const { removal: _removal, canRemove: _canRemove, ...legacy } = report;
  return legacy;
}
function requireSaleCapability(request: FastifyRequest) {
  if (!saleCapability(request.query)) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
}

/** Positive-integer route parameter (e.g. an immutable submission seq). */
function positiveIntegerParam(raw: unknown, field: string) {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) throw validation(field);
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw validation(field);
  return parsed;
}

function notePage(raw: unknown, defaultLimit: number) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('query');
  const { includeSaleCapability: _sale, ...value } = raw as Record<string, unknown>;
  void _sale;
  for (const [key, entry] of Object.entries(value)) {
    if (!['limit', 'beforeCreatedAt', 'beforeId'].includes(key) || Array.isArray(entry)) {
      throw validation(key);
    }
  }
  let limit = defaultLimit;
  if (value.limit !== undefined) {
    if (typeof value.limit !== 'string' || !/^\d+$/.test(value.limit)) {
      throw validation('limit');
    }
    limit = Number(value.limit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw validation('limit');
    }
  }
  const hasCreatedAt = value.beforeCreatedAt !== undefined;
  const hasId = value.beforeId !== undefined;
  if (hasCreatedAt !== hasId) throw validation('cursor');
  return {
    limit,
    before: hasCreatedAt
      ? {
          createdAt: operationalNoteCursorTimestamp(
            value.beforeCreatedAt,
            'beforeCreatedAt',
          ),
          id: uuidString(value.beforeId, 'beforeId'),
        }
      : null,
  };
}

const SUBMISSION_REMINDER_FIELDS = ['clientActionId', 'expectedVersion'] as const;
const EARLY_START_AUTHORIZATION_FIELDS = ['clientActionId', 'expectedVersion'] as const;
// JOB-010 release 2a: strict body allowlists for the request and its decision.
const CHANGE_REQUEST_FIELDS = ['clientActionId', 'reasonCode', 'reasonText'] as const;
const CHANGE_REQUEST_RESOLVE_FIELDS = [
  'clientActionId', 'resolution', 'note', 'linkedJobCardId', 'reportedMeetingAt',
] as const;
const PATCH_FIELDS = [
  'expectedVersion', 'title', 'description', 'customerId', 'contactId',
  'assignedTo', 'priority', 'dueDate', 'scheduledAt', 'engagementKind',
  'scheduledEndsAt', 'overrideReason',
  // JOB-010 release 2b: validated by the service as request intent for the
  // offer producer, never a JobCard column.
  'pastStartAcknowledgement',
  // OVR-5b: deadline extension reason and atomic change-request resolution.
  'deadlineExtensionReason', 'changeRequestResolution',
];
const DELIVERY_FIELDS = ['clientActionId', 'expectedVersion', 'productId', 'deliveryPurpose', 'deliveredAt', 'quantity', 'lotNo', 'serialNo', 'expiryDate', 'deliveryNote'];
const LIFECYCLE_FIELDS = ['clientActionId', 'expectedVersion'] as const;
// JOB-010 release 2b: Staff decline/release answers and the management re-offer.
const ASSIGNMENT_DECISION_FIELDS = [
  'clientActionId', 'expectedVersion', 'reasonCode', 'reasonText',
  // RESCUE-002: the typed solution the answer proposes to management.
  'suggestedSolution',
  // JOB-012: the alternative time a RESCHEDULE_SELF answer proposes.
  'proposedScheduledAt',
] as const;
const ASSIGNMENT_REOFFER_FIELDS = [
  'clientActionId', 'expectedVersion', 'pastStartAcknowledgement',
] as const;
// JOB-012: management confirms the proposal the named offer carries.
const ASSIGNMENT_ACCEPT_PROPOSAL_FIELDS = [
  'clientActionId', 'expectedVersion', 'offerId',
] as const;
const START_FIELDS = [...LIFECYCLE_FIELDS, 'locationCapture'] as const;
const RECORD_PAST_MEETING_FIELDS = [...LIFECYCLE_FIELDS, 'meetingAt'] as const;
const LIFECYCLE_NOTE_FIELDS = [...LIFECYCLE_FIELDS, 'note'] as const;
// SALE-002 §4.5 (R18): the five pair-capable commands accept the linked sale's
// concurrency precondition. LIFECYCLE_FIELDS, START_FIELDS, the cancel list and
// ASSIGNMENT_DECISION_FIELDS stay untouched and keep rejecting it.
const PAIR_VERSION_FIELDS = [...LIFECYCLE_FIELDS, 'expectedSaleVersion'] as const;
const SUBMIT_FIELDS = [...LIFECYCLE_NOTE_FIELDS, 'followUpProposal', 'locationCapture', 'expectedSaleVersion'] as const;
// SALE-002 §5.1: `delivery` is the optional sale-approval delivery object; the
// service parses it with its own strict allowlist (parseSaleApprovalDelivery).
const APPROVE_FIELDS = [...LIFECYCLE_NOTE_FIELDS, 'releaseHeldSlot', 'followUp', 'expectedSaleVersion', 'delivery', 'fieldVerification'] as const;
const REVISION_FIELDS = [
  'clientActionId', 'expectedVersion', 'revisionReason', 'correctionDueAt', 'expectedSaleVersion',
] as const;

export function createJobCardHandlers(service: JobCardService) {
  return {
    create: async (request: FastifyRequest, reply: FastifyReply) =>
      reply.code(201).send(await service.create(actor(request), parseJobCardCreateInput(request.body))),
    createProductDelivery: async (request: FastifyRequest, reply: FastifyReply) =>
      reply.code(201).send(await service.createProductDelivery(
        actor(request),
        parseProductDeliveryCreateInput(request.body),
      )),
    createWeeklyReport: async (request: FastifyRequest, reply: FastifyReply) =>
      reply.code(201).send(await service.createWeeklyReport(
        actor(request),
        parseWeeklyReportCreateInput(request.body),
      )),
    bulkRequestWeeklyReports: async (request: FastifyRequest, reply: FastifyReply) =>
      reply.code(201).send(await service.bulkRequestWeeklyReports(
        actor(request),
        parseWeeklyReportBulkRequestInput(request.body),
      )),
    getWeeklyReport: async (request: FastifyRequest<{ Params: Params }>) =>
      weeklyReportResponse(await service.getWeeklyReport(actor(request), request.params.id, saleCapability(request.query)),request.query),
    weeklyReportRemovalPreview: (request: FastifyRequest<{ Params: Params }>) =>
      service.weeklyReportRemovalPreview(actor(request),uuidString(request.params.id,'id')),
    removeWeeklyReport: (request: FastifyRequest<{ Params: Params }>) =>
      service.removeWeeklyReport(actor(request),uuidString(request.params.id,'id'),parseWeeklyReportRemovalInput(request.body)),
    getWeeklyReportReference: async (request: FastifyRequest) =>
      service.weeklyReportReference(actor(request)),
    updateWeeklyReportDraft: async (request: FastifyRequest<{ Params: Params }>) =>
      weeklyReportResponse(await service.updateWeeklyReportDraft(
        actor(request),
        request.params.id,
        parseWeeklyReportDraftPatch(request.body),
        saleCapability(request.query),
      ),request.query),
    listWeeklyReportSubmissions: async (request: FastifyRequest<{ Params: Params }>) =>
      service.listWeeklyReportSubmissions(actor(request), request.params.id, saleCapability(request.query)),
    downloadWeeklyReportSubmissionPdf: async (
      request: FastifyRequest<{ Params: { id: string; seq: string } }>,
      reply: FastifyReply,
    ) => {
      const pdf = await service.weeklyReportSubmissionPdf(
        actor(request),
        request.params.id,
        positiveIntegerParam(request.params.seq, 'seq'),
      );
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${pdf.fileName}"`)
        .header('cache-control', 'private, no-store')
        .header('x-content-type-options', 'nosniff')
        .send(pdf.buffer);
    },
    createFollowUp: async (
      request: FastifyRequest<{ Params: Params }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await service.createFollowUp(
      actor(request),
      uuidString(request.params.id, 'sourceJobCardId'),
      parseFollowUpCreateInput(request.body),
    )),
    listFollowUps: async (request: FastifyRequest<{ Params: Params }>) =>
      service.listFollowUps(
        actor(request),
        uuidString(request.params.id, 'sourceJobCardId'),
        page(request.query, 20),
      ),
    list: async (request: FastifyRequest) =>
      service.list(actor(request), { ...parseJobCardListQuery(request.query), includeSaleCapability: saleCapability(request.query) }),
    board: async (request: FastifyRequest) =>
      service.board(actor(request), { ...parseJobCardBoardQuery(request.query), includeSaleCapability: saleCapability(request.query) }),
    saleDetails: async (request: FastifyRequest<{ Params: Params }>) => {
      requireSaleCapability(request);
      return service.getSaleDetails(actor(request), request.params.id);
    },
    // SALE-003.1B §5.2: a dedicated new read surface, so no legacy
    // `includeSaleCapability` opt-in is required (and must not be demanded:
    // the legacy guard would 404 every sale).
    saleDeliveryContinuity: async (request: FastifyRequest<{ Params: Params }>) =>
      service.getSaleDeliveryContinuity(actor(request), request.params.id),
    // SALE-003.1C §4: the named delivery-attempt command. Authentication only,
    // like the continuity read: the legacy sale guard would hide every sale.
    createSaleDeliveryAttempt: async (
      request: FastifyRequest<{ Params: Params }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await service.createSaleDeliveryAttempt(
      actor(request), request.params.id, request.body,
    )),
    createStandaloneSale: async (request: FastifyRequest, reply: FastifyReply) =>
      // SALE-002 §6.1: a dedicated route is already an explicit new-client
      // surface, so it needs no legacy `includeSaleCapability` opt-in.
      reply.code(201).send(await service.createStandaloneSale(actor(request), request.body)),
    createSale: async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
      requireSaleCapability(request);
      return reply.code(201).send(await service.createSaleFromVisit(actor(request), request.params.id, request.body));
    },
    patchSaleDetails: async (request: FastifyRequest<{ Params: Params }>) => {
      requireSaleCapability(request);
      return service.patchSaleDetails(actor(request), request.params.id, request.body);
    },
    addSaleItem: async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
      requireSaleCapability(request);
      return reply.code(201).send(await service.addSaleItem(actor(request), request.params.id, request.body));
    },
    patchSaleItem: async (request: FastifyRequest<{ Params: Params & { itemId: string } }>) => {
      requireSaleCapability(request);
      return service.patchSaleItem(actor(request), request.params.id, request.params.itemId, request.body);
    },
    removeSaleItem: async (request: FastifyRequest<{ Params: Params & { itemId: string } }>) => {
      requireSaleCapability(request);
      return service.removeSaleItem(actor(request), request.params.id, request.params.itemId, request.body);
    },
    saleCreateContext: async (request: FastifyRequest<{ Params: Params }>) => {
      requireSaleCapability(request);
      return service.getSaleCreateContext(actor(request), request.params.id);
    },
    relatedSales: async (request: FastifyRequest<{ Params: Params }>) => {
      requireSaleCapability(request);
      const { includeSaleCapability: _gate, ...pagination } = request.query as Record<string, unknown>;
      void _gate;
      return service.listRelatedSales(actor(request), request.params.id, page(pagination, 20));
    },
    detail: async (request: FastifyRequest<{ Params: Params }>) => service.detail(
      actor(request),
      request.params.id,
      { includeSubmitLocationCapability: includeSubmitLocationCapability(request.query) },
    ),
    meetingDetails: async (request: FastifyRequest<{ Params: Params }>) =>
      service.getMeetingDetails(
        actor(request),
        parseMeetingJobCardId(request.params.id),
        {
          includeMetContactCapability: includeMetContactCapability(request.query),
          meetingContractVersion: queryValue(request.query, 'meetingContractVersion'),
        },
      ),
    meetingSubmissions: async (request: FastifyRequest<{ Params: Params }>) => {
      const query = request.query;
      if (!query || typeof query !== 'object' || Array.isArray(query)) throw validation('query');
      for (const key of Object.keys(query)) {
        if (key !== 'limit' && key !== 'beforeVersion') throw validation(key);
      }
      return service.listMeetingSubmissions(
        actor(request),
        parseMeetingJobCardId(request.params.id),
        query as { limit?: unknown; beforeVersion?: unknown },
      );
    },
    meetingSubmission: async (request: FastifyRequest<{ Params: Params & { submissionId: string } }>) =>
      service.getMeetingSubmission(
        actor(request),
        parseMeetingJobCardId(request.params.id),
        request.params.submissionId,
        { includeSaleCapability: saleCapability(request.query) },
      ),
    patchMeetingDetails: async (request: FastifyRequest<{ Params: Params }>) =>
      service.patchMeetingDetails(
        actor(request),
        parseMeetingJobCardId(request.params.id),
        parseMeetingDetailsPatch(request.body),
        { includeMetContactCapability: includeMetContactCapability(request.query) },
      ),
    patch: async (request: FastifyRequest<{ Params: Params }>) =>
      service.patch(actor(request), request.params.id, body(request, PATCH_FIELDS) as never),
    listDeliveryItems: async (request: FastifyRequest<{ Params: Params }>) =>
      ({ items: await service.listDeliveryItems(actor(request), request.params.id) }),
    addDeliveryItem: async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) =>
      reply.code(201).send(await service.addDeliveryItem(actor(request), request.params.id, body(request, DELIVERY_FIELDS) as never)),
    patchDeliveryItem: async (request: FastifyRequest<{ Params: Params }>) =>
      service.patchDeliveryItem(actor(request), request.params.id, request.params.itemId!, body(request, DELIVERY_FIELDS.filter((field) => field !== 'clientActionId')) as never),
    removeDeliveryItem: async (request: FastifyRequest<{ Params: Params }>) =>
      service.removeDeliveryItem(actor(request), request.params.id, request.params.itemId!, body(request, ['expectedVersion']) as never),
    accept: async (request: FastifyRequest<{ Params: Params }>) =>
      service.acceptAssignment(actor(request), request.params.id, body(request, LIFECYCLE_FIELDS) as never),
    decline: async (request: FastifyRequest<{ Params: Params }>) =>
      service.declineAssignment(
        actor(request),
        request.params.id,
        body(request, ASSIGNMENT_DECISION_FIELDS) as never,
      ),
    release: async (request: FastifyRequest<{ Params: Params }>) =>
      service.releaseAssignment(
        actor(request),
        request.params.id,
        body(request, ASSIGNMENT_DECISION_FIELDS) as never,
      ),
    reofferAssignment: async (
      request: FastifyRequest<{ Params: Params }>,
      reply: FastifyReply,
    ) => reply.code(201).send(await service.reofferAssignment(
      actor(request),
      uuidString(request.params.id, 'jobCardId'),
      body(request, ASSIGNMENT_REOFFER_FIELDS) as never,
    )),
    // JOB-012: the confirmation is 200 — it answers an existing offer.
    acceptAssignmentProposal: async (request: FastifyRequest<{ Params: Params }>) =>
      service.acceptAssignmentProposal(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
        body(request, ASSIGNMENT_ACCEPT_PROPOSAL_FIELDS) as never,
      ),
    listAssignmentOffersNeedingAction: async (request: FastifyRequest) =>
      service.listAssignmentOffersNeedingAction(actor(request), page(request.query, 25)),
    // RESCUE-004/B: fixed-appointment candidate preview shares the same
    // bounded pagination contract (limit/offset, default 25).
    listRecoveryStaffCandidates: async (request: FastifyRequest<{ Params: Params }>) =>
      service.listRecoveryStaffCandidates(
        actor(request), uuidString(request.params.id, 'jobCardId'), page(request.query, 25),
      ),
    // OVR-6 §6.2: the management unaccepted past-start list shares the
    // needs-action pagination contract (limit/offset, default 25).
    listUnacceptedPastStart: async (request: FastifyRequest) =>
      service.listUnacceptedPastStart(actor(request), page(request.query, 25)),
    start: async (request: FastifyRequest<{ Params: Params }>) =>
      service.start(
        actor(request),
        request.params.id,
        body(request, START_FIELDS) as never,
        { includeSubmitLocationCapability: includeSubmitLocationCapability(request.query) },
      ),
    recordPastMeeting: async (request: FastifyRequest<{ Params: Params }>) =>
      service.recordPastMeeting(
        actor(request),
        request.params.id,
        body(request, RECORD_PAST_MEETING_FIELDS) as never,
        { includeSubmitLocationCapability: includeSubmitLocationCapability(request.query) },
      ),
    submit: async (request: FastifyRequest<{ Params: Params }>) =>
      service.submitForApproval(
        actor(request),
        request.params.id,
        body(request, SUBMIT_FIELDS) as never,
        { includeSubmitLocationCapability: includeSubmitLocationCapability(request.query) },
      ),
    approve: async (request: FastifyRequest<{ Params: Params }>) =>
      service.approve(actor(request), request.params.id, body(request, APPROVE_FIELDS) as never),
    followUpSuggestion: async (request: FastifyRequest<{ Params: Params }>) => {
      const raw = request.query as Record<string, unknown> | null;
      const at = raw && typeof raw === 'object' && !Array.isArray(raw)
        && typeof raw.at === 'string' ? raw.at : undefined;
      return service.getFollowUpSuggestion(actor(request), request.params.id, at);
    },
    previewCustomerSchedule: async (request: FastifyRequest) =>
      service.previewCustomerSchedule(
        actor(request),
        parseCustomerSchedulePreviewInput(request.body),
      ),
    availableSlots: async (request: FastifyRequest) =>
      service.availableSlots(actor(request), parseAvailableSlotsInput(request.body)),
    requestRevision: async (request: FastifyRequest<{ Params: Params }>) =>
      service.requestRevision(actor(request), request.params.id, body(request, REVISION_FIELDS) as never),
    withdrawFromApproval: async (request: FastifyRequest<{ Params: Params }>) =>
      service.withdrawFromApproval(actor(request), request.params.id, body(request, PAIR_VERSION_FIELDS) as never),
    resume: async (request: FastifyRequest<{ Params: Params }>) =>
      service.resume(actor(request), request.params.id, body(request, PAIR_VERSION_FIELDS) as never),
    cancel: async (request: FastifyRequest<{ Params: Params }>) =>
      service.cancel(actor(request), request.params.id, body(request, ['clientActionId', 'expectedVersion', 'cancelReason', 'followUpContinuity']) as never),
    invalidate: async (request: FastifyRequest<{ Params: Params }>) =>
      service.invalidate(
        actor(request),
        request.params.id,
        parseJobCardInvalidationInput(request.body),
      ),
    activity: async (request: FastifyRequest<{ Params: Params }>) => {
      // The paginated `page()` contract rejects unknown query keys, so the
      // gate keys are separated before pagination parsing; previous bundles
      // never send them and keep receiving the ungated shape.
      const {
        includeSaleCapability: _saleGate,
        includeSubmitLocationCapability: _gate,
        includeMetContactCapability: _metGate,
        ...pageQuery
      } = (request.query as Record<string, unknown> | undefined) ?? {};
      void _gate; void _metGate; void _saleGate;
      return service.listActivity(
        actor(request),
        request.params.id,
        page(pageQuery, 50),
        {
          includeSaleCapability: saleCapability(request.query),
          includeSubmitLocationCapability: includeSubmitLocationCapability(request.query),
          includeMetContactCapability: includeMetContactCapability(request.query),
        },
      );
    },
    listOverdueIncidents: async (request: FastifyRequest<{ Params: Params }>) =>
      service.listOverdueIncidents(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
        page(request.query, 25),
      ),
    submissionLateness: async (request: FastifyRequest<{ Params: Params }>) =>
      service.getSubmissionLateness(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
      ),
    listOpenSubmissionLate: async (request: FastifyRequest) =>
      service.listOpenSubmissionLate(actor(request), page(request.query, 25)),
    sendSubmissionReminder: async (request: FastifyRequest<{ Params: Params }>) =>
      service.sendSubmissionReminder(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
        body(request, SUBMISSION_REMINDER_FIELDS) as never,
      ),
    grantEarlyStartAuthorization: async (request: FastifyRequest<{ Params: Params }>) =>
      service.grantEarlyStartAuthorization(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
        body(request, EARLY_START_AUTHORIZATION_FIELDS) as never,
      ),
    createChangeRequest: async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) =>
      reply.code(201).send(await service.createChangeRequest(
        actor(request),
        uuidString(request.params.id, 'jobCardId'),
        body(request, CHANGE_REQUEST_FIELDS) as never,
      )),
    resolveChangeRequest: async (
      request: FastifyRequest<{ Params: Params & { requestId: string } }>,
    ) => service.resolveChangeRequest(
      actor(request),
      uuidString(request.params.id, 'jobCardId'),
      uuidString(request.params.requestId, 'changeRequestId'),
      body(request, CHANGE_REQUEST_RESOLVE_FIELDS) as never,
    ),
    listOpenChangeRequests: async (request: FastifyRequest) =>
      service.listOpenChangeRequests(actor(request), page(request.query, 25)),
    listNotes: async (request: FastifyRequest<{ Params: Params }>) =>
      service.listNotes(actor(request), request.params.id, notePage(request.query, 25)),
    addNote: async (request: FastifyRequest<{ Params: Params }>, reply: FastifyReply) =>
      reply.code(201).send(await service.addNote(
        actor(request), request.params.id, body(request, ['clientActionId', 'note', 'invoiceNumber']) as never,
      )),
  };
}
