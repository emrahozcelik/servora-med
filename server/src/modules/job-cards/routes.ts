import type { FastifyPluginAsync, preHandlerHookHandler } from 'fastify';

import {
  createInterventionHistoryHandler,
  createInterventionOperationsReportHandler,
  createInterventionQueueHandler,
  createInterventionTrackingHandler,
  createJobCardHandlers,
  page,
  type InterventionHistoryEndpoint,
  type InterventionOperationsReportEndpoint,
  type InterventionQueueEndpoint,
  type InterventionTrackingEndpoint,
} from './handlers.js';
import { uuidString, validation } from './validation.js';
import type { createVisitHistoryReader, FollowUpPlanReader } from './follow-up-plans.js';
import { jobCardActor, securedJobCardRoutes } from './http-access.js';
import type { OutcomeService } from './outcome-service.js';
import type { JobCardService } from './service.js';

export type JobCardRoutesOptions = {
  admission?: import('../installation-modules/eng-rollout.js').EngAdmission;
  service: JobCardService;
  outcomes?: OutcomeService;
  followUpPlans?: FollowUpPlanReader;
  visitHistory?: ReturnType<typeof createVisitHistoryReader>;
  bringForwardEnabled?: boolean;
  independentRoutineEnabled?: boolean;
  routineStartV2Enabled?: boolean;
  draftFollowUpTimeEnabled?: boolean;
  draftTimePreferenceEnabled?: boolean;
  authenticate: preHandlerHookHandler;
  interventionQueue?: InterventionQueueEndpoint;
  interventionHistory?: InterventionHistoryEndpoint;
  interventionTracking?: InterventionTrackingEndpoint;
  interventionOperationsReport?: InterventionOperationsReportEndpoint;
};

export const jobCardRoutes: FastifyPluginAsync<JobCardRoutesOptions> = async (app, options) => {
  options.admission?.bindRoutes(app);
  const h = createJobCardHandlers(options.service);
  const secured = securedJobCardRoutes(options.authenticate, options.service);
  const outcomes = options.outcomes;
  const plans = options.followUpPlans;
  if (options.independentRoutineEnabled) {
    const path = '/customers/:customerId/routine-start';
    const v2 = options.routineStartV2Enabled === true;
    app.get<{ Params: { customerId: string } }>(path, { preHandler: options.authenticate }, async (request, reply) => {
      reply.header('cache-control', 'private, no-store');
      const review = await options.service.reviewRoutineStart(jobCardActor(request), request.params.customerId);
      return v2 && !options.service.engWritesPaused ? { ...review, routineStartVersion: 2 } : review;
    });
    app.post<{ Params: { customerId: string } }>(path, { preHandler: options.authenticate }, request =>
      options.service.startIndependentRoutine(jobCardActor(request), request.params.customerId, request.body, v2));
    app.post<{ Params: { customerId: string } }>(path + '/resolve', { preHandler: options.authenticate }, request =>
      options.service.startIndependentRoutine(jobCardActor(request), request.params.customerId, request.body, v2, 'resolve'));
  }
  const history = options.visitHistory;
  if (history) {
    app.get<{ Params: { customerId: string } }>('/customers/:customerId/visit-history',
      { preHandler: options.authenticate }, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        const customerId = uuidString(request.params.customerId, 'customerId');
        return history(jobCardActor(request), customerId, page(request.query, 25));
      });
  }
  if (plans) {
    app.get<{ Params: { customerId: string } }>('/customers/:customerId/follow-up-plans',
      { preHandler: options.authenticate }, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        const customerId = uuidString(request.params.customerId, 'customerId');
        const pagination = page(request.query, 25);
        const enabled = options.bringForwardEnabled === true && !options.service.engWritesPaused;
        const result = await plans(jobCardActor(request), customerId, pagination, enabled);
        // A manager can review timing even on a discovery-only installation.
        if (enabled) reply.header('x-bring-forward-enabled', 'true');
        return result;
      });
  }
  if (plans && options.bringForwardEnabled) {
    app.post<{ Params: { id: string } }>('/:id/bring-forward', { preHandler: options.authenticate },
      request => options.service.bringForward(jobCardActor(request), request.params.id, request.body));
  }
  const timeReceipts = options.draftFollowUpTimeEnabled && options.draftTimePreferenceEnabled;
  if (timeReceipts) {
    app.get<{ Params: { id: string; clientActionId: string } }>('/:id/meeting-details/follow-up-time/receipts/:clientActionId',
      { preHandler: options.authenticate }, (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        const { id, clientActionId } = request.params;
        return options.service.readTimePreferenceReceipt(jobCardActor(request), id, clientActionId);
      });
    app.post<{ Params: { id: string } }>('/:id/meeting-details/follow-up-time',
      { preHandler: options.authenticate }, (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        return options.service.saveDraftTimePreference(jobCardActor(request), request.params.id, request.body);
      });
  }
  if (options.draftFollowUpTimeEnabled) {
    app.get<{ Params: { id: string }; Querystring: Record<string, unknown> }>(
      '/:id/meeting-details/follow-up-time', { preHandler: options.authenticate }, async (request, reply) => {
        reply.header('cache-control', 'private, no-store');
        const raw = request.query.expectedVersion;
        if (Object.keys(request.query).length !== 1 || typeof raw !== 'string'
          || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw validation('expectedVersion');
        return options.service.previewDraftFollowUpTime(jobCardActor(request), request.params.id, Number(raw),
          options.draftTimePreferenceEnabled === true);
      });
  }
  const discover: preHandlerHookHandler = async (_request,reply) => {
    if (outcomes) reply.header('x-job-outcome-review','1');
  };
  app.get<{ Params: { id: string } }>('/:id/field-verification', secured, (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    return options.service.fieldVerification(request.currentUser!, request.params.id);
  });
  if (outcomes) {
    app.get<{ Querystring:{offset?:string} }>('/outcome-reviews',secured,(request,reply)=>{
      reply.header('cache-control','private, no-store');
      return outcomes.pending(request.currentUser!,request.query.offset ?? '0');
    });
    app.get<{ Params: { id: string } }>('/:id/outcome-review', secured, (request,reply) => {
      reply.header('cache-control','private, no-store');
      return outcomes.read(request.currentUser!,request.params.id);
    });
    app.post<{ Params: { id: string } }>('/:id/outcome-review', secured, (request,reply) => {
      reply.header('cache-control','private, no-store');
      return outcomes.execute(request.currentUser!,request.params.id,request.body);
    });
  }
  app.get('/', { ...secured, onRequest:discover }, h.list);
  app.post('/', secured, h.create);
  app.post('/product-deliveries', secured, h.createProductDelivery);
  // SALE-002 §6.1: standalone sale creation is a static one-segment path. It is
  // registered with the other collection creates, before the '/:id' readers.
  app.post('/sales', secured, h.createStandaloneSale);
  app.post('/customer-schedule/evaluate', secured, h.previewCustomerSchedule);
  app.post('/available-slots', secured, h.availableSlots);
  app.get('/board', { ...secured, onRequest:discover }, h.board);
  // OVR-6 §6.2: static two-segment path, registered before '/:id' so the
  // management unaccepted past-start list can never be shadowed by the
  // one-segment job detail route.
  app.get('/pending-acceptance/past-start', secured, h.listUnacceptedPastStart);
  if (options.interventionQueue) {
    app.get('/interventions', { onRequest:discover, preHandler: options.authenticate },
      createInterventionQueueHandler(options.interventionQueue));
  }
  // RESCUE-005/C1: static two-segment read, registered before '/:id' so the
  // read-only history collection can never be shadowed by the job detail route.
  if (options.interventionHistory) {
    app.get('/interventions/history', {
      onRequest: async (_request, reply) => { reply.header('cache-control', 'private, no-store'); },
      preHandler: options.authenticate,
    }, createInterventionHistoryHandler(options.interventionHistory));
  }
  if (options.interventionTracking) {
    app.get('/interventions/tracking', {
      onRequest: async (_request, reply) => { reply.header('cache-control', 'private, no-store'); },
      preHandler: options.authenticate,
    }, createInterventionTrackingHandler(options.interventionTracking));
  }
  if (options.interventionOperationsReport) {
    app.get('/interventions/operations-report', {
      onRequest: async (_request, reply) => { reply.header('cache-control', 'private, no-store'); },
      preHandler: options.authenticate,
    }, createInterventionOperationsReportHandler(options.interventionOperationsReport));
  }
  app.get<{ Params: { id: string } }>('/:id', secured, async (request,reply) => {
    // Discovery is separate from authorization. Disabled writers still serve history.
    if (outcomes) reply.header('x-job-outcome-review','1');
    const card = await h.detail(request);
    // An absent header means an older server with unknown reader support.
    reply.header('x-job-time-receipt', timeReceipts ? '1' : '0');
    // A manager's own commands cannot distinguish a historical offer after
    // rollback from one that still governs the assignee's acceptance.
    if (card.type === 'PRODUCT_DELIVERY' && card.status === 'NEW'
      && card.assignmentOffer?.state === 'WITHDRAWN' && card.assignmentOffer.closeReason === null) {
      reply.header('x-job-assignment-window',
        options.service.assignmentWindowApplies(card) ? '1' : '0');
    }
    return card;
  });
  app.get<{ Params: { id: string } }>('/:id/sale-create-context', secured, h.saleCreateContext);
  app.get<{ Params: { id: string } }>('/:id/sales', secured, h.relatedSales);
  app.post<{ Params: { id: string } }>('/:id/sales', secured, h.createSale);
  app.get<{ Params: { id: string } }>('/:id/sale-details', secured, h.saleDetails);
  // SALE-003.1B §5.2: a dedicated read surface; authentication only, because
  // the legacy sale guard would hide every sale behind `includeSaleCapability`.
  app.get<{ Params: { id: string } }>(
    '/:id/delivery-continuity', { preHandler: [options.authenticate] }, h.saleDeliveryContinuity,
  );
  // SALE-003.1C §4: the named delivery-attempt command. Authentication only
  // for the same reason as the continuity read; the service enforces the
  // current role, the organization and the feature flag.
  app.post<{ Params: { id: string } }>(
    '/:id/delivery-attempts', { preHandler: [options.authenticate] }, h.createSaleDeliveryAttempt,
  );
  app.patch<{ Params: { id: string } }>('/:id/sale-details', secured, h.patchSaleDetails);
  app.post<{ Params: { id: string } }>('/:id/sale-items', secured, h.addSaleItem);
  app.patch<{ Params: { id: string; itemId: string } }>('/:id/sale-items/:itemId', secured, h.patchSaleItem);
  app.delete<{ Params: { id: string; itemId: string } }>('/:id/sale-items/:itemId', secured, h.removeSaleItem);
  app.get<{ Params: { id: string } }>('/:id/follow-ups', secured, h.listFollowUps);
  app.post<{ Params: { id: string } }>('/:id/follow-ups', secured, h.createFollowUp);
  app.get<{ Params: { id: string } }>('/:id/follow-up-suggestion', secured, h.followUpSuggestion);
  app.patch<{ Params: { id: string } }>('/:id', secured, h.patch);
  app.get<{ Params: { id: string } }>('/:id/meeting-details', secured, h.meetingDetails);
  app.patch<{ Params: { id: string } }>('/:id/meeting-details', secured, h.patchMeetingDetails);
  app.get<{ Params: { id: string } }>('/:id/meeting-submissions', secured, h.meetingSubmissions);
  app.get<{ Params: { id: string; submissionId: string } }>(
    '/:id/meeting-submissions/:submissionId', secured, h.meetingSubmission,
  );
  app.get<{ Params: { id: string } }>('/:id/delivery-items', secured, h.listDeliveryItems);
  app.post<{ Params: { id: string } }>('/:id/delivery-items', secured, h.addDeliveryItem);
  app.patch<{ Params: { id: string; itemId: string } }>('/:id/delivery-items/:itemId', secured, h.patchDeliveryItem);
  app.delete<{ Params: { id: string; itemId: string } }>('/:id/delivery-items/:itemId', secured, h.removeDeliveryItem);
  app.post<{ Params: { id: string } }>('/:id/accept', secured, h.accept);
  // JOB-010 release 2b: Staff answers and the management recovery surface.
  app.post<{ Params: { id: string } }>('/:id/decline', secured, h.decline);
  app.post<{ Params: { id: string } }>('/:id/release', secured, h.release);
  app.post<{ Params: { id: string } }>(
    '/:id/assignment-offers/reoffer',
    secured,
    h.reofferAssignment,
  );
  // JOB-012: management confirms the time a declined/released answer proposed.
  app.post<{ Params: { id: string } }>(
    '/:id/assignment-offers/accept-proposal',
    secured,
    h.acceptAssignmentProposal,
  );
  // Static two-segment path: never collides with '/:id'.
  app.get('/assignment-offers/needs-action', secured, h.listAssignmentOffersNeedingAction);
  // RESCUE-004/B: read-only fixed-appointment Staff candidate preview.
  app.get<{ Params: { id: string } }>(
    '/:id/recovery-staff-candidates',
    secured,
    h.listRecoveryStaffCandidates,
  );
  app.post<{ Params: { id: string } }>('/:id/start', secured, h.start);
  app.post<{ Params: { id: string } }>('/:id/record-past-meeting', secured, h.recordPastMeeting);
  app.post<{ Params: { id: string } }>('/:id/submit-for-approval', secured, h.submit);
  app.post<{ Params: { id: string } }>('/:id/approve', secured, h.approve);
  app.post<{ Params: { id: string } }>('/:id/request-revision', secured, h.requestRevision);
  app.post<{ Params: { id: string } }>('/:id/withdraw-from-approval', secured, h.withdrawFromApproval);
  app.post<{ Params: { id: string } }>('/:id/resume', secured, h.resume);
  app.post<{ Params: { id: string } }>('/:id/cancel', secured, h.cancel);
  app.post<{ Params: { id: string } }>('/:id/invalidate', secured, h.invalidate);
  app.get<{ Params: { id: string } }>('/:id/activity', secured, h.activity);
  app.get<{ Params: { id: string } }>('/:id/overdue-incidents', secured, h.listOverdueIncidents);
  // OVR-4 operational closure (two-segment paths never collide with '/:id').
  app.get('/submission-late/open', secured, h.listOpenSubmissionLate);
  app.get<{ Params: { id: string } }>('/:id/submission-lateness', secured, h.submissionLateness);
  app.post<{ Params: { id: string } }>('/:id/submission-reminder', secured, h.sendSubmissionReminder);
  // JOB-010 §1a manager-only early-start authorization (release 1).
  app.post<{ Params: { id: string } }>(
    '/:id/early-start-authorization',
    secured,
    h.grantEarlyStartAuthorization,
  );
  // JOB-010 release 2a (D1): Staff change/termination request, the management
  // decision and its open list (two-segment static paths never collide with
  // '/:id').
  app.get('/change-requests/open', secured, h.listOpenChangeRequests);
  app.post<{ Params: { id: string } }>(
    '/:id/change-requests',
    secured,
    h.createChangeRequest,
  );
  app.post<{ Params: { id: string; requestId: string } }>(
    '/:id/change-requests/:requestId/resolve',
    secured,
    h.resolveChangeRequest,
  );
  app.get<{ Params: { id: string } }>('/:id/notes', secured, h.listNotes);
  app.post<{ Params: { id: string } }>('/:id/notes', secured, h.addNote);
};
