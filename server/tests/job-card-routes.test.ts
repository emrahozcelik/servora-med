import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppError, toErrorResponse } from '../src/errors/index.js';
import { jobCardRoutes, type JobCardRoutesOptions } from '../src/modules/job-cards/routes.js';
import { weeklyReportRoutes } from '../src/modules/weekly-reports/routes.js';
import type { JobCardActor } from '../src/modules/job-cards/types.js';

const actor: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
const apps: FastifyInstance[] = [];

function serviceDouble() {
  const result = { id: 'job-1', version: 1 };
  const page = { items: [result], total: 1, limit: 25, offset: 0 };
  return {
    previewDraftFollowUpTime: vi.fn().mockResolvedValue({ targetDays: 7 }),
    readTimePreferenceReceipt: vi.fn().mockResolvedValue({ preference: null }),
    saveDraftTimePreference: vi.fn().mockResolvedValue({ jobCardVersion: 2 }),
    assertSaleCapability: vi.fn().mockResolvedValue(undefined),
    create: vi.fn().mockResolvedValue(result), list: vi.fn().mockResolvedValue(page),
    createProductDelivery: vi.fn().mockResolvedValue({ jobCardId: 'job-1', version: 4 }),
    createWeeklyReport: vi.fn().mockResolvedValue({
      jobCardId: 'job-1', reportId: 'report-1', staffUserId: 'staff-1',
      periodStart: '2026-08-03', periodEnd: '2026-08-08', status: 'ACCEPTED',
      dueDate: '2026-08-10',
    }),
    bulkRequestWeeklyReports: vi.fn().mockResolvedValue({
      periodStart: '2026-08-03', periodEnd: '2026-08-08', dueDate: '2026-08-10',
      items: [{
        staffUserId: '11111111-1111-4111-8111-111111111111',
        jobCardId: 'job-1', reportId: 'report-1', outcome: 'created',
      }],
    }),
    availableSlots: vi.fn().mockResolvedValue({ slots: [{ startsAt: '2026-07-17T11:00:00.000Z', endsAt: '2026-07-17T12:00:00.000Z' }] }),
    createFollowUp: vi.fn().mockResolvedValue(result),
    listFollowUps: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 20, offset: 0 }),
    board: vi.fn().mockResolvedValue({
      columns: {
        NEW: { items: [], count: 0 }, ACCEPTED: { items: [], count: 0 },
        IN_PROGRESS: { items: [], count: 0 }, WAITING_APPROVAL: { items: [], count: 0 },
        REVISION_REQUESTED: { items: [], count: 0 },
      },
      closedCounts: { COMPLETED: 0, CANCELLED: 0 },
    }),
    detail: vi.fn().mockResolvedValue(result), patch: vi.fn().mockResolvedValue({ ...result, version: 2 }),
    getMeetingDetails: vi.fn().mockResolvedValue({
      jobCardId: '11111111-1111-4111-8111-111111111111', meetingAt: null,
      outcome: null, meetingSummary: null, nextFollowUpAt: null, jobCardVersion: 1,
    }),
    patchMeetingDetails: vi.fn().mockResolvedValue({
      jobCardId: '11111111-1111-4111-8111-111111111111',
      meetingAt: '2026-07-15T10:00:00.000Z', outcome: 'POSITIVE',
      meetingSummary: 'Olumlu görüşme', nextFollowUpAt: null, jobCardVersion: 2,
    }),
    listDeliveryItems: vi.fn().mockResolvedValue([]), addDeliveryItem: vi.fn().mockResolvedValue({ item: { id: 'item-1' }, jobCardVersion: 2 }),
    patchDeliveryItem: vi.fn().mockResolvedValue({ item: { id: 'item-1' }, jobCardVersion: 3 }),
    removeDeliveryItem: vi.fn().mockResolvedValue({ id: 'item-1', jobCardVersion: 4 }),
    acceptAssignment: vi.fn().mockResolvedValue({ ...result, status: 'ACCEPTED' }),
    start: vi.fn().mockResolvedValue({ ...result, status: 'IN_PROGRESS' }),
    recordPastMeeting: vi.fn().mockResolvedValue({ ...result, status: 'IN_PROGRESS' }),
    submitForApproval: vi.fn().mockResolvedValue({ ...result, status: 'WAITING_APPROVAL' }),
    approve: vi.fn().mockResolvedValue({ ...result, status: 'COMPLETED' }),
    requestRevision: vi.fn().mockResolvedValue({ ...result, status: 'REVISION_REQUESTED' }),
    withdrawFromApproval: vi.fn().mockResolvedValue({ ...result, status: 'IN_PROGRESS' }),
    resume: vi.fn().mockResolvedValue({ ...result, status: 'IN_PROGRESS' }),
    cancel: vi.fn().mockResolvedValue({ ...result, status: 'CANCELLED' }),
    invalidate: vi.fn().mockResolvedValue({ ...result, status: 'INVALIDATED' }),
    getWeeklyReport: vi.fn().mockResolvedValue({ id: 'report-1' }),
    weeklyReportReference: vi.fn().mockResolvedValue({
      timezone: 'Europe/Istanbul', today: '2026-08-05', periodStart: '2026-08-03',
      periodEnd: '2026-08-08', dueDate: '2026-08-10',
    }),
    updateWeeklyReportDraft: vi.fn().mockResolvedValue({ id: 'report-1', version: 2 }),
    listWeeklyReportSubmissions: vi.fn().mockResolvedValue([]),
    listActivity: vi.fn().mockResolvedValue({ items: [], total: 0, limit: 50, offset: 0 }),
    listNotes: vi.fn().mockResolvedValue({ items: [], limit: 25, nextCursor: null }),
    addNote: vi.fn().mockResolvedValue({
      id: 'note-1', jobCardId: 'job-1', note: 'Klinik arandı',
      author: { id: 'staff-1', name: 'Staff' }, createdAt: '2026-07-13T12:00:00.000Z',
    }),
    listRecoveryStaffCandidates: vi.fn().mockResolvedValue({
      jobCardId: 'job-1', jobVersion: 3,
      scheduledAt: '2026-07-20T08:00:00.000Z', scheduledEndsAt: '2026-07-20T09:00:00.000Z',
      items: [{ id: 'staff-2', name: 'Personel B', availability: 'AVAILABLE' }],
      limit: 25, offset: 0, hasMore: false,
    }),
  };
}

async function createApp(authenticated = true, role: JobCardActor['role'] = 'STAFF',
  followUpPlans?: JobCardRoutesOptions['followUpPlans'],
  timing: Pick<JobCardRoutesOptions, 'draftFollowUpTimeEnabled' | 'draftTimePreferenceEnabled' | 'bringForwardEnabled' | 'visitHistory'> = {}) {
  const app = Fastify({ logger: false }); const service = serviceDouble();
  app.setErrorHandler((error, _request, reply) => { const response = toErrorResponse(error); reply.code(response.statusCode).send(response.body); });
  const authenticate = async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!authenticated) throw new AppError('UNAUTHENTICATED', 401, 'Oturum açmanız gerekiyor.');
    request.currentUser = {
      ...actor, role, name: 'Staff', email: 'staff@example.com', mustChangePassword: false, isActive: true, version: 1,
    };
  };
  await app.register(jobCardRoutes, { prefix: '/api/job-cards', service: service as never, authenticate, followUpPlans, ...timing });
  await app.register(weeklyReportRoutes, {
    prefix: '/api/job-cards',
    service: service as never,
    authenticate,
  });
  apps.push(app); return { app, service };
}

afterEach(async () => { await Promise.all(apps.splice(0).map((app) => app.close())); });

describe('JobCard routes', () => {
  it('requires authentication', async () => {
    const { app } = await createApp(false);
    expect((await app.inject({ method: 'GET', url: '/api/job-cards' })).statusCode).toBe(401);
  });

  it('dispatches create, list, detail, and patch with the authenticated actor', async () => {
    const { app, service } = await createApp();
    const body = {
      clientActionId: 'c1', type: 'PRODUCT_DELIVERY', title: 'Teslim',
      customerId: '22222222-2222-4222-8222-222222222222',
      assignedTo: '11111111-1111-4111-8111-111111111111',
      scheduledAt: '2026-07-16T14:30:00+03:00',
      scheduledEndsAt: '2026-07-16T15:00:00+03:00',
    };
    expect((await app.inject({ method: 'POST', url: '/api/job-cards', payload: body })).statusCode).toBe(201);
    await app.inject({ method: 'GET', url: '/api/job-cards' });
    await app.inject({ method: 'GET', url: '/api/job-cards/job-1' });
    await app.inject({ method: 'PATCH', url: '/api/job-cards/job-1', payload: { expectedVersion: 1, title: 'Yeni' } });
    expect(service.create).toHaveBeenCalledWith(expect.objectContaining({ id: 'staff-1' }), {
      ...body, description: null, contactId: null, priority: 'normal', dueDate: null,
      scheduledAt: '2026-07-16T11:30:00.000Z',
      scheduledEndsAt: '2026-07-16T12:00:00.000Z',
      overrideReason: null,
    });
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1' }),
      expect.objectContaining({ status: 'active', limit: 25, offset: 0 }),
    );
    expect(service.detail).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { includeSubmitLocationCapability: false },
    );
    expect(service.patch).toHaveBeenCalledWith(expect.anything(), 'job-1', { expectedVersion: 1, title: 'Yeni' });
  });

  it('accepts the past-start acknowledgement on PATCH through the body allowlist', async () => {
    const { app, service } = await createApp();
    const acknowledgement = {
      code: 'CUSTOMER_WAITING',
      text: 'Müşteri teslimi bekliyor.',
    };
    const response = await app.inject({
      method: 'PATCH',
      url: '/api/job-cards/job-1',
      payload: {
        expectedVersion: 1,
        scheduledAt: '2026-07-16T14:30:00+03:00',
        pastStartAcknowledgement: acknowledgement,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(service.patch).toHaveBeenCalledWith(expect.anything(), 'job-1', {
      expectedVersion: 1,
      scheduledAt: '2026-07-16T14:30:00+03:00',
      pastStartAcknowledgement: acknowledgement,
    });
  });

  it('lists recovery staff candidates for management with the shared page contract', async () => {
    const { app, service } = await createApp(true, 'MANAGER');
    const jobCardId = '66666666-6666-4666-8666-666666666666';
    const response = await app.inject({
      method: 'GET', url: `/api/job-cards/${jobCardId}/recovery-staff-candidates?limit=25&offset=0`,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      jobCardId: 'job-1', jobVersion: 3,
      scheduledAt: '2026-07-20T08:00:00.000Z', scheduledEndsAt: '2026-07-20T09:00:00.000Z',
      items: [{ id: 'staff-2', name: 'Personel B', availability: 'AVAILABLE' }],
      limit: 25, offset: 0, hasMore: false,
    });
    expect(service.listRecoveryStaffCandidates).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1', role: 'MANAGER' }),
      jobCardId,
      { limit: 25, offset: 0 },
    );

    const unauthenticated = await createApp(false, 'MANAGER');
    expect((await unauthenticated.app.inject({
      method: 'GET', url: `/api/job-cards/${jobCardId}/recovery-staff-candidates`,
    })).statusCode).toBe(401);
  });

  it('rejects malformed recovery-candidate paging and unknown query keys', async () => {
    const { app } = await createApp(true, 'MANAGER');
    for (const query of ['limit=0', 'limit=101', 'limit=abc', 'offset=-1', 'unknown=1']) {
      const response = await app.inject({
        method: 'GET', url: `/api/job-cards/job-1/recovery-staff-candidates?${query}`,
      });
      expect(response.statusCode).toBe(400);
    }
    const malformedId = await app.inject({
      method: 'GET', url: '/api/job-cards/not-a-uuid/recovery-staff-candidates',
    });
    expect(malformedId.statusCode).toBe(400);
  });

  it('forwards a safe-integer offset above int32 through the shared page contract', async () => {
    const { app, service } = await createApp(true, 'MANAGER');
    const jobCardId = '66666666-6666-4666-8666-666666666666';
    const response = await app.inject({
      method: 'GET',
      url: `/api/job-cards/${jobCardId}/recovery-staff-candidates?offset=2147483648`,
    });

    expect(response.statusCode).toBe(200);
    expect(service.listRecoveryStaffCandidates).toHaveBeenLastCalledWith(
      expect.objectContaining({ role: 'MANAGER' }),
      jobCardId,
      { limit: 25, offset: 2_147_483_648 },
    );
  });

  it('gates the SUBMIT capability flag behind an explicit reader opt-in', async () => {
    const { app, service } = await createApp();
    await app.inject({ method: 'GET', url: '/api/job-cards/job-1?includeSubmitLocationCapability=true' });
    expect(service.detail).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { includeSubmitLocationCapability: true },
    );
  });

  it('passes the SUBMIT capability opt-in to RECORD_PAST_MEETING like START', async () => {
    const { app, service } = await createApp();
    const payload = {
      clientActionId: 'record-1', expectedVersion: 3, meetingAt: '2026-07-15T10:00:00.000Z',
    };
    await app.inject({
      method: 'POST', url: '/api/job-cards/job-1/record-past-meeting?includeSubmitLocationCapability=true', payload,
    });
    expect(service.recordPastMeeting).toHaveBeenLastCalledWith(
      expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: true },
    );
    await app.inject({ method: 'POST', url: '/api/job-cards/job-1/record-past-meeting', payload });
    expect(service.recordPastMeeting).toHaveBeenLastCalledWith(
      expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: false },
    );
  });

  it('dispatches the atomic Product Delivery create-with-items boundary', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/product-deliveries',
      payload: {
        clientActionId: 'delivery-batch-1', type: 'PRODUCT_DELIVERY', title: 'Klinik teslimi',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-16T14:30:00+03:00', deliveryPurpose: 'SALE',
        deliveryNote: 'Ortak not', items: [
          { productId: '44444444-4444-4444-8444-444444444444', quantity: 2 },
          { productId: '55555555-5555-4555-8555-555555555555', quantity: 5 },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    expect(service.createProductDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      expect.objectContaining({
        type: 'PRODUCT_DELIVERY', deliveryPurpose: 'SALE', deliveryNote: 'Ortak not',
        items: [
          { productId: '44444444-4444-4444-8444-444444444444', quantity: 2 },
          { productId: '55555555-5555-4555-8555-555555555555', quantity: 5 },
        ],
        scheduledAt: '2026-07-16T11:30:00.000Z',
        scheduledEndsAt: '2026-07-16T12:00:00.000Z',
      }),
    );
  });

  it('dispatches the joint available-slot request with a strict normalized body', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/available-slots',
      payload: {
        type: 'SALES_MEETING',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-17T14:00:00+03:00',
        scheduledEndsAt: '2026-07-17T15:00:00+03:00',
        jobCardId: null,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      slots: [{ startsAt: '2026-07-17T11:00:00.000Z', endsAt: '2026-07-17T12:00:00.000Z' }],
    });
    expect(service.availableSlots).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      {
        type: 'SALES_MEETING',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-17T11:00:00.000Z',
        scheduledEndsAt: '2026-07-17T12:00:00.000Z',
        jobCardId: null,
      },
    );
  });

  it('dispatches the additive expectedJobVersion and its versioned receipt', async () => {
    const { app, service } = await createApp();
    service.availableSlots.mockResolvedValueOnce({ slots: [], jobVersion: 7 });
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/available-slots',
      payload: {
        type: 'SALES_MEETING',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-17T14:00:00+03:00',
        jobCardId: '33333333-3333-4333-8333-333333333333',
        expectedJobVersion: 7,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ slots: [], jobVersion: 7 });
    expect(service.availableSlots).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      {
        type: 'SALES_MEETING',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-17T11:00:00.000Z',
        scheduledEndsAt: undefined,
        jobCardId: '33333333-3333-4333-8333-333333333333',
        expectedJobVersion: 7,
      },
    );

    const rejected = await app.inject({
      method: 'POST',
      url: '/api/job-cards/available-slots',
      payload: {
        type: 'SALES_MEETING',
        customerId: '22222222-2222-4222-8222-222222222222',
        assignedTo: '11111111-1111-4111-8111-111111111111',
        scheduledAt: '2026-07-17T14:00:00+03:00',
        expectedJobVersion: 7,
      },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { fieldErrors: { expectedJobVersion: expect.any(String) } },
    });
  });

  it('dispatches patch with an override reason for frequency-exceeded reschedules', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'PATCH', url: '/api/job-cards/job-1',
      payload: {
        expectedVersion: 1, scheduledAt: '2026-08-23T10:00:00.000Z',
        overrideReason: 'Yönetici onayı: yoğun dönem',
      },
    });
    expect(response.statusCode).toBe(200);
    expect(service.patch).toHaveBeenCalledWith(expect.anything(), 'job-1', {
      expectedVersion: 1, scheduledAt: '2026-08-23T10:00:00.000Z',
      overrideReason: 'Yönetici onayı: yoğun dönem',
    });
  });

  it('dispatches the exact normalized General Task create body', async () => {
    const { app, service } = await createApp();
    const body = {
      clientActionId: 'task-create-1', type: 'GENERAL_TASK', title: 'Doktoru ara',
      assignedTo: '11111111-1111-4111-8111-111111111111',
    };

    const response = await app.inject({ method: 'POST', url: '/api/job-cards', payload: body });

    expect(response.statusCode).toBe(201);
    expect(service.create).toHaveBeenCalledWith(expect.objectContaining({ id: 'staff-1' }), {
      ...body, description: null, customerId: null, contactId: null,
      priority: 'normal', dueDate: null, scheduledAt: null,
    });
  });

  it('registers exactly the create and management children follow-up routes', async () => {
    const { app, service } = await createApp();
    const sourceId = '44444444-4444-4444-8444-444444444444';
    const payload = {
      clientActionId: 'follow-up-route-1',
      type: 'SALES_MEETING',
      title: 'Kontrol görüşmesi',
      followUpInstructions: 'Karar durumunu teyit edin.',
      scheduledAt: '2026-08-03T12:00:00+03:00',
      assignedTo: '11111111-1111-4111-8111-111111111111',
      engagementKind: 'FOLLOW_UP',
    };

    const created = await app.inject({
      method: 'POST',
      url: `/api/job-cards/${sourceId}/follow-ups`,
      payload,
    });
    const children = await app.inject({
      method: 'GET',
      url: `/api/job-cards/${sourceId}/follow-ups?limit=10&offset=2`,
    });

    expect(created.statusCode).toBe(201);
    expect(children.statusCode).toBe(200);
    expect(service.createFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1' }),
      sourceId,
      {
        ...payload,
        scheduledAt: '2026-08-03T09:00:00.000Z',
        priority: 'normal',
        dueDate: null,
        contactId: null,
        overrideReason: null,
      },
    );
    expect(service.listFollowUps).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1' }),
      sourceId,
      { limit: 10, offset: 2 },
    );
    expect((await app.inject({
      method: 'GET',
      url: `/api/job-cards/${sourceId}/source-context`,
    })).statusCode).toBe(404);
  });

  it('rejects forbidden follow-up create fields before calling the service', async () => {
    const { app, service } = await createApp();
    const sourceId = '44444444-4444-4444-8444-444444444444';
    for (const field of ['customerId', 'scheduledEndsAt', 'sourceJobCardId']) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/job-cards/${sourceId}/follow-ups`,
        payload: {
          clientActionId: 'follow-up-route-invalid',
          type: 'GENERAL_TASK',
          title: 'Takip',
          followUpInstructions: 'Arayın.',
          assignedTo: '11111111-1111-4111-8111-111111111111',
          [field]: '55555555-5555-4555-8555-555555555555',
        },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(service.createFollowUp).not.toHaveBeenCalled();
  });

  it('returns the canonical page and forwards the parsed list query', async () => {
    const { app, service } = await createApp();
    const page = { items: [{ id: 'job-2' }], total: 9, limit: 1, offset: 2 };
    service.list.mockResolvedValueOnce(page);

    const response = await app.inject({
      method: 'GET',
      url: '/api/job-cards?status=closed&type=SALES_MEETING&priority=urgent&dueAfter=2026-07-01&dueBefore=2026-07-31&limit=1&offset=2',
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(page);
    expect(service.list).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      expect.objectContaining({
        status: 'closed', type: 'SALES_MEETING', priority: 'urgent',
        dueAfter: '2026-07-01', dueBefore: '2026-07-31', limit: 1, offset: 2,
      }),
    );
  });

  it('dispatches exact Sales Meeting detail GET and normalized PATCH', async () => {
    const { app, service } = await createApp();
    const jobCardId = '11111111-1111-4111-8111-111111111111';

    const getResponse = await app.inject({
      method: 'GET', url: `/api/job-cards/${jobCardId}/meeting-details`,
    });
    const patchResponse = await app.inject({
      method: 'PATCH',
      url: `/api/job-cards/${jobCardId}/meeting-details`,
      payload: {
        clientActionId: 'meeting-save-1', expectedVersion: 1,
        meetingAt: '2026-07-15T12:00:00+02:00',
        outcome: 'POSITIVE', meetingSummary: '  Olumlu görüşme  ',
      },
    });

    expect(getResponse.statusCode).toBe(200);
    expect(patchResponse.statusCode).toBe(200);
    expect(service.getMeetingDetails).toHaveBeenCalledWith(
      expect.anything(), jobCardId, { includeMetContactCapability: false, includeOneOffPlan: false },
    );
    expect(service.patchMeetingDetails).toHaveBeenCalledWith(expect.anything(), jobCardId, {
      clientActionId: 'meeting-save-1', expectedVersion: 1,
      meetingAt: '2026-07-15T10:00:00.000Z',
      outcome: 'POSITIVE', meetingSummary: 'Olumlu görüşme',
    }, { includeMetContactCapability: false });

    const optInGet = await app.inject({
      method: 'GET',
      url: `/api/job-cards/${jobCardId}/meeting-details?includeMetContactCapability=true`,
    });
    const optInPatch = await app.inject({
      method: 'PATCH',
      url: `/api/job-cards/${jobCardId}/meeting-details?includeMetContactCapability=true`,
      payload: { clientActionId: 'meeting-save-optin', expectedVersion: 1, outcome: 'POSITIVE' },
    });
    expect(optInGet.statusCode).toBe(200);
    expect(optInPatch.statusCode).toBe(200);
    expect(service.getMeetingDetails).toHaveBeenLastCalledWith(
      expect.anything(), jobCardId, { includeMetContactCapability: true, includeOneOffPlan: false },
    );
    await app.inject({ method: 'GET',
      url: `/api/job-cards/${jobCardId}/meeting-details?meetingContractVersion=2&includeOneOffPlan=true`,
    });
    expect(service.getMeetingDetails).toHaveBeenLastCalledWith(expect.anything(), jobCardId, {
      meetingContractVersion: '2', includeMetContactCapability: false, includeOneOffPlan: true,
    });
    expect(service.patchMeetingDetails).toHaveBeenLastCalledWith(
      expect.anything(), jobCardId,
      { clientActionId: 'meeting-save-optin', expectedVersion: 1, outcome: 'POSITIVE' },
      { includeMetContactCapability: true },
    );
  });

  it('rejects malformed meeting paths before service and exact-body violations', async () => {
    const { app, service } = await createApp();
    const validId = '11111111-1111-4111-8111-111111111111';

    const malformedPath = await app.inject({
      method: 'GET', url: '/api/job-cards/not-a-uuid/meeting-details',
    });
    const unknownBody = await app.inject({
      method: 'PATCH', url: `/api/job-cards/${validId}/meeting-details`,
      payload: {
        clientActionId: 'meeting-save-2', expectedVersion: 1,
        outcome: 'POSITIVE', hidden: true,
      },
    });

    expect(malformedPath.statusCode).toBe(404);
    expect(malformedPath.json()).toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
    expect(unknownBody.statusCode).toBe(400);
    expect(unknownBody.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.getMeetingDetails).not.toHaveBeenCalled();
    expect(service.patchMeetingDetails).not.toHaveBeenCalled();
  });

  it.each([
    '/api/job-cards?unknown=value',
    '/api/job-cards?status=active&status=closed',
    '/api/job-cards?dueBefore=2026-02-30',
    '/api/job-cards?limit=101',
  ])('rejects invalid list query %s', async (url) => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.list).not.toHaveBeenCalled();
  });

  it('keeps visit plan discovery unregistered without the controlled reader', async () => {
    const { app } = await createApp();
    const response = await app.inject({ method: 'GET',
      url: '/api/job-cards/customers/11111111-1111-4111-8111-111111111111/follow-up-plans' });
    expect(response.statusCode).toBe(404);
    expect((await app.inject({ method: 'GET',
      url: '/api/job-cards/11111111-1111-4111-8111-111111111111/meeting-details/follow-up-time?expectedVersion=1',
    })).statusCode).toBe(404);
  });

  it.each([
    [false, false], [false, true], [true, false], [true, true],
  ])('gates time preview=%s and preference writer=%s independently', async (preview, writer) => {
    const { app, service } = await createApp(true, 'STAFF', undefined, {
      draftFollowUpTimeEnabled: preview, draftTimePreferenceEnabled: writer,
    });
    const id = '11111111-1111-4111-8111-111111111111';
    const url = `/api/job-cards/${id}/meeting-details/follow-up-time`;
    const get = await app.inject({ method: 'GET', url: url + '?expectedVersion=1' });
    const post = await app.inject({ method: 'POST', url, payload: { expectedVersion: 1 } });
    const detail = await app.inject({ method: 'GET', url: '/api/job-cards/' + id });
    expect(detail.headers['x-job-time-receipt']).toBe(preview && writer ? '1' : '0');
    const receipt = await app.inject({ method: 'GET', url: url + '/receipts/action-1' });
    expect(receipt.statusCode).toBe(preview && writer ? 200 : 404);
    expect(service.readTimePreferenceReceipt).toHaveBeenCalledTimes(preview && writer ? 1 : 0);
    if (preview && writer) {
      expect(service.readTimePreferenceReceipt).toHaveBeenCalledWith(actor, id, 'action-1');
      expect(receipt.headers['cache-control']).toBe('private, no-store');
    }
    expect(get.statusCode).toBe(preview ? 200 : 404);
    expect(post.statusCode).toBe(preview && writer ? 200 : 404);
    expect(service.previewDraftFollowUpTime).toHaveBeenCalledTimes(preview ? 1 : 0);
    if (preview) expect(service.previewDraftFollowUpTime).toHaveBeenCalledWith(actor, id, 1, writer);
    expect(service.saveDraftTimePreference).toHaveBeenCalledTimes(preview && writer ? 1 : 0);
  });

  it('gates customer visit history independently and never caches a scoped page', async () => {
    const visitHistory = vi.fn().mockResolvedValue({ items: [], total: 0, limit: 1, offset: 2 });
    const customer = '11111111-1111-4111-8111-111111111111';
    const url = `/api/job-cards/customers/${customer}/visit-history?limit=1&offset=2`;
    const disabled = await createApp(true, 'STAFF', vi.fn());
    expect((await disabled.app.inject({ method: 'GET', url })).statusCode).toBe(404);
    const anonymous = await createApp(false, 'STAFF', undefined, { visitHistory });
    expect((await anonymous.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    const { app } = await createApp(true, 'STAFF', undefined, { visitHistory });
    expect((await app.inject({ method: 'GET', url: url+'&role=ADMIN' })).statusCode).toBe(400);
    expect(visitHistory).not.toHaveBeenCalled();
    const result = await app.inject({ method: 'GET', url });
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(visitHistory).toHaveBeenCalledWith(actor, customer, { limit: 1, offset: 2 });
  });

  it('authenticates before plan discovery and prevents caching the scoped page', async () => {
    const read = vi.fn().mockResolvedValue({ items: [], total: 0, limit: 25, offset: 0 });
    const customer = '11111111-1111-4111-8111-111111111111';
    const url = `/api/job-cards/customers/${customer}/follow-up-plans`;
    const anonymous = await createApp(false, 'STAFF', read);
    expect((await anonymous.app.inject({ method: 'GET', url })).statusCode).toBe(401);
    expect(read).not.toHaveBeenCalled();
    const { app } = await createApp(true, 'STAFF', read);
    const result = await app.inject({ method: 'GET', url });
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(result.headers['x-bring-forward-enabled']).toBeUndefined();
    expect(read).toHaveBeenCalledWith(actor, customer, { limit: 25, offset: 0 }, false);
    const enabled = await createApp(true, 'STAFF', read, { bringForwardEnabled: true });
    const page = await enabled.app.inject({ method: 'GET', url: url + '?limit=6&offset=6' });
    expect(page.headers['x-bring-forward-enabled']).toBe('true');
    expect(read).toHaveBeenLastCalledWith(actor, customer, { limit: 6, offset: 6 }, true);
    expect((await app.inject({ method: 'POST', url: `/api/job-cards/${customer}/bring-forward`,
      payload: {} })).statusCode).toBe(404);
  });

  it('dispatches the static board route with parsed defaults and Staff actor', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url: '/api/job-cards/board' });

    expect(response.statusCode).toBe(200);
    expect(service.board).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      expect.objectContaining({ limit: 25, q: null, assignedTo: null }),
    );
    expect(service.detail).not.toHaveBeenCalled();
  });

  it.each([
    '/api/job-cards/board?status=active',
    '/api/job-cards/board?offset=0',
    '/api/job-cards/board?unknown=value',
    '/api/job-cards/board?limit=25&limit=50',
  ])('rejects invalid board query %s', async (url) => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.board).not.toHaveBeenCalled();
  });

  it('dispatches delivery item CRUD and rejects unknown financial fields', async () => {
    const { app, service } = await createApp();
    const valid = { clientActionId: 'd1', expectedVersion: 1, productId: 'product-1', deliveryPurpose: 'SALE', deliveredAt: '2026-07-11T10:00:00Z', quantity: 2 };
    expect((await app.inject({ method: 'POST', url: '/api/job-cards/job-1/delivery-items', payload: valid })).statusCode).toBe(201);
    expect((await app.inject({ method: 'POST', url: '/api/job-cards/job-1/delivery-items', payload: { ...valid, unitPrice: 10 } })).statusCode).toBe(400);
    await app.inject({ method: 'GET', url: '/api/job-cards/job-1/delivery-items' });
    await app.inject({ method: 'PATCH', url: '/api/job-cards/job-1/delivery-items/item-1', payload: { expectedVersion: 2, quantity: 3 } });
    await app.inject({ method: 'DELETE', url: '/api/job-cards/job-1/delivery-items/item-1', payload: { expectedVersion: 3 } });
    expect(service.addDeliveryItem).toHaveBeenCalledOnce();
    expect(service.listDeliveryItems).toHaveBeenCalled();
    expect(service.patchDeliveryItem).toHaveBeenCalled();
    expect(service.removeDeliveryItem).toHaveBeenCalled();
  });

  it('returns the canonical General Task delivery-resource error on all four paths', async () => {
    const { app, service } = await createApp();
    const error = new AppError(
      'INVALID_JOB_TYPE', 409,
      'Teslim kalemleri yalnız ürün teslimi işlerinde kullanılabilir.',
    );
    service.listDeliveryItems.mockRejectedValueOnce(error);
    service.addDeliveryItem.mockRejectedValueOnce(error);
    service.patchDeliveryItem.mockRejectedValueOnce(error);
    service.removeDeliveryItem.mockRejectedValueOnce(error);
    const addBody = {
      clientActionId: 'delivery-add', expectedVersion: 1, productId: 'product-1',
      deliveryPurpose: 'SALE', deliveredAt: '2026-07-15T08:00:00.000Z', quantity: 1,
    };

    for (const request of [
      { method: 'GET' as const, url: '/api/job-cards/job-1/delivery-items' },
      { method: 'POST' as const, url: '/api/job-cards/job-1/delivery-items', payload: addBody },
      { method: 'PATCH' as const, url: '/api/job-cards/job-1/delivery-items/item-1', payload: { expectedVersion: 1, quantity: 2 } },
      { method: 'DELETE' as const, url: '/api/job-cards/job-1/delivery-items/item-1', payload: { expectedVersion: 1 } },
    ]) {
      const response = await app.inject(request);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({
        code: 'INVALID_JOB_TYPE',
        error: 'Teslim kalemleri yalnız ürün teslimi işlerinde kullanılabilir.',
      });
    }
  });

  it('serializes nullable delivery snapshots without fallback values', async () => {
    const { app, service } = await createApp();
    service.listDeliveryItems.mockResolvedValueOnce([{ id: 'item-1', unit: null, productSkuSnapshot: null, productModelSnapshot: null }]);

    const response = await app.inject({ method: 'GET', url: '/api/job-cards/job-1/delivery-items' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      items: [{ id: 'item-1', unit: null, productSkuSnapshot: null, productModelSnapshot: null }],
    });
  });

  it.each([
    ['accept', 'acceptAssignment', { clientActionId: 'a0', expectedVersion: 1 }],
    ['start', 'start', { clientActionId: 'a1', expectedVersion: 1 }],
    ['submit-for-approval', 'submitForApproval', { clientActionId: 'a2', expectedVersion: 2, note: 'Bitti' }],
    ['approve', 'approve', { clientActionId: 'a3', expectedVersion: 3, note: 'Uygun' }],
    ['request-revision', 'requestRevision', { clientActionId: 'a4', expectedVersion: 3, revisionReason: 'Düzeltin' }],
    ['withdraw-from-approval', 'withdrawFromApproval', { clientActionId: 'a4w', expectedVersion: 3 }],
    ['resume', 'resume', { clientActionId: 'a5', expectedVersion: 4 }],
    ['cancel', 'cancel', { clientActionId: 'a6', expectedVersion: 2, cancelReason: 'Müşteri iptal etti' }],
  ])('dispatches %s lifecycle command', async (path, method, payload) => {
    const { app, service } = await createApp();
    expect((await app.inject({ method: 'POST', url: `/api/job-cards/job-1/${path}`, payload })).statusCode).toBe(200);
    if (method === 'submitForApproval' || method === 'start') {
      // Slice 2 / #347 reader gates default to the ungated previous-bundle shape.
      expect(service[method as 'submitForApproval']).toHaveBeenCalledWith(
        expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: false },
      );
    } else {
      expect(service[method as 'submitForApproval']).toHaveBeenCalledWith(expect.anything(), 'job-1', payload);
    }
  });

  it('forwards the START capability gate to the service', async () => {
    const { app, service } = await createApp();
    const payload = { clientActionId: 'start-gate-1', expectedVersion: 1 };
    expect((await app.inject({
      method: 'POST', url: '/api/job-cards/job-1/start?includeSubmitLocationCapability=true', payload,
    })).statusCode).toBe(200);
    expect(service.start).toHaveBeenCalledWith(
      expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: true },
    );
  });

  it('forwards the SUBMIT locationCapture to the service and still rejects unknown fields', async () => {
    const { app, service } = await createApp();
    const captured = {
      outcome: 'captured',
      latitude: 39.92077,
      longitude: 32.85411,
      accuracyMeters: 18,
      capturedAt: '2026-07-21T11:37:00.000Z',
    };
    const payload = {
      clientActionId: 'submit-loc-1', expectedVersion: 2, note: 'Bitti', locationCapture: captured,
    };
    expect((await app.inject({
      method: 'POST', url: '/api/job-cards/job-1/submit-for-approval', payload,
    })).statusCode).toBe(200);
    expect(service.submitForApproval).toHaveBeenCalledWith(
      expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: false },
    );

    const unavailable = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/submit-for-approval',
      payload: {
        clientActionId: 'submit-loc-2', expectedVersion: 2, note: 'Bitti',
        locationCapture: { outcome: 'unavailable', reason: 'TIMEOUT' },
      },
    });
    expect(unavailable.statusCode).toBe(200);

    const unknownField = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/submit-for-approval',
      payload: {
        clientActionId: 'submit-loc-3', expectedVersion: 2, note: 'Bitti', distanceMeters: 50,
      },
    });
    expect(unknownField.statusCode).toBe(400);
    expect(service.submitForApproval).toHaveBeenCalledTimes(2);
  });

  it('parses the Admin invalidation contract and rejects client-owned fields', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/invalidate',
      payload: {
        clientActionId: 'invalidate-route-1', expectedVersion: 4,
        reasonCode: 'DUPLICATE', note: '  Tekrarlı kayıt.  ',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(service.invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1', organizationId: 'org-1' }),
      'job-1',
      {
        clientActionId: 'invalidate-route-1', expectedVersion: 4,
        reasonCode: 'DUPLICATE', note: 'Tekrarlı kayıt.',
      },
    );

    const unknownField = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/invalidate',
      payload: {
        clientActionId: 'invalidate-route-2', expectedVersion: 4,
        reasonCode: 'DUPLICATE', organizationId: 'org-2',
      },
    });
    expect(unknownField.statusCode).toBe(400);
    expect(unknownField.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('forwards the exact location capture envelope only on start', async () => {
    const { app, service } = await createApp();
    const payload = {
      clientActionId: 'start-location-1',
      expectedVersion: 1,
      locationCapture: {
        outcome: 'captured',
        latitude: 39.92077,
        longitude: 32.85411,
        accuracyMeters: 24,
        capturedAt: '2026-07-21T06:15:30.000Z',
      },
    };

    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/start',
      payload,
    });

    expect(response.statusCode).toBe(200);
    // The START reader gate defaults to the ungated previous-bundle shape.
    expect(service.start).toHaveBeenCalledWith(
      expect.anything(), 'job-1', payload, { includeSubmitLocationCapability: false },
    );
  });

  it.each([
    ['accept', { clientActionId: 'x1', expectedVersion: 1, note: 'forbidden' }],
    ['start', { clientActionId: 'x2', expectedVersion: 1, revisionReason: 'forbidden' }],
    ['resume', { clientActionId: 'x3', expectedVersion: 1, cancelReason: 'forbidden' }],
    ['submit-for-approval', { clientActionId: 'x4', expectedVersion: 1, cancelReason: 'forbidden' }],
    ['approve', { clientActionId: 'x5', expectedVersion: 1, revisionReason: 'forbidden' }],
    ['request-revision', { clientActionId: 'x6', expectedVersion: 1, revisionReason: 'Düzelt', note: 'forbidden' }],
    ['withdraw-from-approval', { clientActionId: 'x6w', expectedVersion: 1, note: 'forbidden' }],
    ['cancel', { clientActionId: 'x7', expectedVersion: 1, cancelReason: 'İptal', note: 'forbidden' }],
  ])('rejects unknown fields for %s lifecycle command', async (path, payload) => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'POST', url: `/api/job-cards/job-1/${path}`, payload });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(Object.entries(service).filter(([key]) => key !== 'assertSaleCapability').map(([, value]) => value).filter((value) => typeof value === 'function')
      .every((mock) => !(mock as ReturnType<typeof vi.fn>).mock?.calls.length)).toBe(true);
  });

  it('exposes scoped immutable activity with parsed default page', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url: '/api/job-cards/job-1/activity' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ items: [], total: 0, limit: 50, offset: 0 });
    expect(service.listActivity).toHaveBeenCalledWith(expect.anything(), 'job-1', { limit: 50, offset: 0 }, { includeSubmitLocationCapability: false, includeMetContactCapability: false, includeSaleCapability: false });
  });

  it('forwards an explicit activity page', async () => {
    const { app, service } = await createApp();
    const page = { items: [{ id: 'activity-1' }], total: 9, limit: 10, offset: 20 };
    service.listActivity.mockResolvedValueOnce(page);
    const response = await app.inject({
      method: 'GET', url: '/api/job-cards/job-1/activity?limit=10&offset=20',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(page);
    expect(service.listActivity).toHaveBeenCalledWith(expect.anything(), 'job-1', { limit: 10, offset: 20 }, { includeSubmitLocationCapability: false, includeMetContactCapability: false, includeSaleCapability: false });
  });

  it('gates SUBMIT comparison evidence on activity behind the reader opt-in', async () => {
    const { app, service } = await createApp();
    await app.inject({ method: 'GET', url: '/api/job-cards/job-1/activity?includeSubmitLocationCapability=true' });
    expect(service.listActivity).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { limit: 50, offset: 0 },
      { includeSubmitLocationCapability: true, includeMetContactCapability: false, includeSaleCapability: false },
    );
  });

  it('gates the met-contact activity chip behind its reader opt-in', async () => {
    const { app, service } = await createApp();
    await app.inject({ method: 'GET', url: '/api/job-cards/job-1/activity?includeMetContactCapability=true' });
    expect(service.listActivity).toHaveBeenCalledWith(
      expect.anything(), 'job-1', { limit: 50, offset: 0 },
      { includeSubmitLocationCapability: false, includeMetContactCapability: true, includeSaleCapability: false },
    );
  });

  it('rejects client-supplied comparison evidence on submit', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/submit-for-approval',
      payload: {
        clientActionId: 'cmp-evil', expectedVersion: 2, note: 'Bitti',
        distanceMeters: 12,
        comparisonOutcome: 'MATCH',
        referenceActivityId: 'activity-1',
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.submitForApproval).not.toHaveBeenCalled();
  });

  it('gates the SUBMIT comparison projection on the mutation response', async () => {
    const { app, service } = await createApp();
    await app.inject({
      method: 'POST',
      url: '/api/job-cards/job-1/submit-for-approval?includeSubmitLocationCapability=true',
      payload: { clientActionId: 'cmp-gated', expectedVersion: 2, note: 'Bitti' },
    });
    expect(service.submitForApproval).toHaveBeenCalledWith(
      expect.anything(), 'job-1',
      { clientActionId: 'cmp-gated', expectedVersion: 2, note: 'Bitti' },
      { includeSubmitLocationCapability: true },
    );
  });

  it.each([
    '/api/job-cards/job-1/activity?unknown=value',
    '/api/job-cards/job-1/activity?limit=1&limit=2',
    '/api/job-cards/job-1/activity?limit=0',
    '/api/job-cards/job-1/activity?limit=101',
    '/api/job-cards/job-1/activity?offset=-1',
    '/api/job-cards/job-1/activity?offset=1.5',
  ])('rejects invalid activity query %s', async (url) => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.listActivity).not.toHaveBeenCalled();
  });

  it('lists notes with the default and compound older cursor page', async () => {
    const { app, service } = await createApp();
    const first = await app.inject({ method: 'GET', url: '/api/job-cards/job-1/notes' });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ items: [], limit: 25, nextCursor: null });
    expect(service.listNotes).toHaveBeenNthCalledWith(1, expect.anything(), 'job-1', {
      limit: 25, before: null,
    });

    const beforeCreatedAt = '2026-07-29T12:00:00.123900Z';
    const beforeId = '00000000-0000-4000-8000-000000000002';
    const page = {
      items: [{ id: 'note-1' }],
      limit: 2,
      nextCursor: {
        createdAt: '2026-07-29T11:00:00.000Z',
        id: '00000000-0000-4000-8000-000000000001',
      },
    };
    service.listNotes.mockResolvedValueOnce(page);
    const second = await app.inject({
      method: 'GET',
      url: `/api/job-cards/job-1/notes?limit=2&beforeCreatedAt=${encodeURIComponent(beforeCreatedAt)}&beforeId=${beforeId}`,
    });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(page);
    expect(service.listNotes).toHaveBeenNthCalledWith(2, expect.anything(), 'job-1', {
      limit: 2,
      before: { createdAt: beforeCreatedAt, id: beforeId },
    });
  });

  it.each([
    '/api/job-cards/job-1/notes?unknown=value',
    '/api/job-cards/job-1/notes?limit=1&limit=2',
    '/api/job-cards/job-1/notes?limit=0',
    '/api/job-cards/job-1/notes?limit=101',
    '/api/job-cards/job-1/notes?offset=0',
    '/api/job-cards/job-1/notes?beforeCreatedAt=2026-07-29T12%3A00%3A00.000Z',
    '/api/job-cards/job-1/notes?beforeId=00000000-0000-4000-8000-000000000001',
    '/api/job-cards/job-1/notes?beforeCreatedAt=not-a-date&beforeId=00000000-0000-4000-8000-000000000001',
    '/api/job-cards/job-1/notes?beforeCreatedAt=2026-07-29T12%3A00%3A00.000Z&beforeId=00000000-0000-4000-8000-000000000001',
    '/api/job-cards/job-1/notes?beforeCreatedAt=2026-07-29T12%3A00%3A00.000Z&beforeId=not-a-uuid',
  ])('rejects invalid notes query %s', async (url) => {
    const { app, service } = await createApp();
    const response = await app.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(service.listNotes).not.toHaveBeenCalled();
  });

  it('appends with the exact body and returns 201 for first completion and replay', async () => {
    const { app, service } = await createApp();
    const payload = { clientActionId: 'note-action', note: 'Klinik arandı' };
    const first = await app.inject({ method: 'POST', url: '/api/job-cards/job-1/notes', payload });
    const replay = await app.inject({ method: 'POST', url: '/api/job-cards/job-1/notes', payload });
    expect(first.statusCode).toBe(201); expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(first.json());
    expect(service.addNote).toHaveBeenNthCalledWith(1, expect.anything(), 'job-1', payload);
  });

  it('rejects unknown note body keys and maps an in-progress append to 409', async () => {
    const { app, service } = await createApp();
    for (const payload of [
      { clientActionId: 'n1', note: 'Not', expectedVersion: 1 },
      { clientActionId: 'n1', note: 'Not', extra: true },
    ]) {
      const response = await app.inject({ method: 'POST', url: '/api/job-cards/job-1/notes', payload });
      expect(response.statusCode).toBe(400);
    }
    expect(service.addNote).not.toHaveBeenCalled();

    service.addNote.mockRejectedValueOnce(new AppError('ACTION_IN_PROGRESS', 409, 'İşlem devam ediyor.'));
    const response = await app.inject({
      method: 'POST', url: '/api/job-cards/job-1/notes', payload: { clientActionId: 'busy', note: 'Not' },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'ACTION_IN_PROGRESS' });
  });

  it('exposes no note update or delete route', async () => {
    const { app } = await createApp();
    expect((await app.inject({ method: 'PATCH', url: '/api/job-cards/job-1/notes/note-1', payload: { note: 'X' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/job-cards/job-1/notes/note-1' })).statusCode).toBe(404);
  });

  it('dispatches weekly report creation with the authenticated actor', async () => {
    const { app, service } = await createApp();
    const payload = { clientActionId: 'wr1', periodStart: '2026-08-03' };
    const response = await app.inject({ method: 'POST', url: '/api/job-cards/weekly-reports', payload });
    expect(response.statusCode).toBe(201);
    expect(service.createWeeklyReport).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1' }),
      expect.objectContaining({ clientActionId: 'wr1', periodStart: '2026-08-03' }),
    );
  });

  it('dispatches the weekly report bulk request with the authenticated actor', async () => {
    const { app, service } = await createApp();
    const staffUserId = '11111111-1111-4111-8111-111111111111';
    const response = await app.inject({
      method: 'POST',
      url: '/api/job-cards/weekly-reports/bulk-request',
      payload: {
        clientActionId: 'wrbulk1', periodStart: '2026-08-03', staffUserIds: [staffUserId],
      },
    });
    expect(response.statusCode).toBe(201);
    expect(service.bulkRequestWeeklyReports).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'staff-1' }),
      expect.objectContaining({
        clientActionId: 'wrbulk1', periodStart: '2026-08-03', staffUserIds: [staffUserId],
      }),
    );
    // A malformed target list is rejected at the boundary, never dispatched.
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/job-cards/weekly-reports/bulk-request',
      payload: { clientActionId: 'wrbulk2', periodStart: '2026-08-03', staffUserIds: [] },
    });
    expect(invalid.statusCode).toBe(400);
    expect(service.bulkRequestWeeklyReports).toHaveBeenCalledTimes(1);
  });

  it('dispatches weekly report read, draft patch and history with the job id', async () => {    const { app, service } = await createApp();
    expect((await app.inject({ method: 'GET', url: '/api/job-cards/job-1/weekly-report' })).statusCode).toBe(200);
    expect((await app.inject({
      method: 'PATCH', url: '/api/job-cards/job-1/weekly-report',
      payload: { expectedVersion: 1, draft: {}, answers: [] },
    })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/job-cards/job-1/weekly-report/submissions' })).statusCode).toBe(200);
    expect(service.getWeeklyReport).toHaveBeenCalledWith(expect.anything(), 'job-1', false);
    expect(service.updateWeeklyReportDraft).toHaveBeenCalledWith(expect.anything(), 'job-1', {
      expectedVersion: 1, draft: {}, answers: [],
    }, false);
    expect(service.listWeeklyReportSubmissions).toHaveBeenCalledWith(expect.anything(), 'job-1', false);
  });

  it('serves the canonical weekly report reference with the authenticated actor', async () => {
    const { app, service } = await createApp();
    const response = await app.inject({
      method: 'GET', url: '/api/job-cards/weekly-reports/reference',
    });
    expect(response.statusCode).toBe(200);
    expect(service.weeklyReportReference).toHaveBeenCalledExactlyOnceWith(actor);
    expect(service.assertSaleCapability).not.toHaveBeenCalled();
    // The job-scoped route's second segment is the literal `weekly-report`, so it
    // cannot match `reference`; this pins the reference handler to the path and
    // guards against a future wildcard route swallowing it.
    expect(service.getWeeklyReport).not.toHaveBeenCalled();
    expect(response.json()).toEqual({
      timezone: 'Europe/Istanbul', today: '2026-08-05', periodStart: '2026-08-03',
      periodEnd: '2026-08-08', dueDate: '2026-08-10',
    });
  });

  it('rejects client-supplied submission authority fields on submit', async () => {
    const { app, service } = await createApp();
    // No sourceActivityId / submittedAt input exists: unknown keys fail closed
    // before reaching the service, so linkage and clock stay server-owned.
    for (const payload of [
      { clientActionId: 's1', expectedVersion: 2, note: 'Not', sourceActivityId: 'x' },
      { clientActionId: 's1', expectedVersion: 2, note: 'Not', submittedAt: '2026-08-05T12:00:00.000Z' },
    ]) {
      const response = await app.inject({ method: 'POST', url: '/api/job-cards/job-1/submit-for-approval', payload });
      expect(response.statusCode).toBe(400);
    }
    expect(service.submitForApproval).not.toHaveBeenCalled();
  });
});
