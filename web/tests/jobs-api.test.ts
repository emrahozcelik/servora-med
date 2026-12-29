import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  acceptJobCard, addJobCardNote, approveJobCard, cancelJobCard, createFollowUp, createJobCard, getJobCard,
  createProductDelivery,
  getJobCardBoard, getMeetingDetails, getDeclaredMeeting, listActivity, listDeliveryItems, listJobCardNotes,
  listFollowUps, listJobCards, findAvailableSlots, invalidateJobCard, patchJobCard, patchMeetingDetails,
  requestJobCardRevision, resumeJobCard, startJobCard, submitJobCardForApproval,
  withdrawJobCardFromApproval,
  getSubmissionLateness, listOverdueIncidents, sendSubmissionReminder,
  grantEarlyStartAuthorization,
} from '../src/jobs/jobs-api';
import { jobActivityLabel } from '../src/jobs/job-labels';
import { meetingEffect, savedDeclaration } from './fixtures/meeting-declaration';
import { workflowContext } from './fixtures/job-workflow';

afterEach(() => vi.unstubAllGlobals());

const related = (id: string, name: string) => ({ id, name });
const listItem = {
  id: 'job-1', type: 'PRODUCT_DELIVERY', status: 'WAITING_APPROVAL', version: 7,
  engagementKind: null,
  title: 'Klinik teslimi', priority: 'urgent', dueDate: '2026-07-20',
  scheduledAt: '2026-07-20T09:00:00.000Z',
  createdAt: '2026-07-10T10:00:00.000Z', updatedAt: '2026-07-13T10:00:00.000Z',
  staffCompletedAt: '2026-07-12T10:00:00.000Z', customer: related('c1', 'ABC Klinik'),
  contact: related('ct1', 'Dr. Deniz'), assignee: related('s1', 'Ayşe Personel'), deliveryItemCount: 2,
  allowedCommands: ['APPROVE', 'CANCEL'],
};
const job = {
  id: 'job-1', organizationId: 'org-1', organizationTimezone: 'America/New_York',
  type: 'PRODUCT_DELIVERY', status: 'NEW', version: 7,
  engagementKind: null,
  title: 'Klinik teslimi', description: null, customerId: 'c1', contactId: 'ct1',
  assignedTo: 's1', createdBy: 's1', priority: 'normal', dueDate: null,
  invalidatedAt: null, invalidatedBy: null, invalidationReasonCode: null,
  scheduledAt: '2026-07-20T09:00:00.000Z',
  assignee: related('s1', 'Ayşe Personel'), customer: related('c1', 'ABC Klinik'),
  contact: related('ct1', 'Dr. Deniz'),
  workflowContext,
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  // OVR-5 detail DTO: no open lateness and no correction deadline.
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
};
const note = {
  id: 'note-1', jobCardId: 'job-1', note: 'Klinik arandı',
  invoiceNumber: null,
  author: {
    ...related('s1', 'Ayşe Personel'),
    role: 'STAFF',
    source: 'SNAPSHOT',
  },
  workflowStage: 'IN_PROGRESS',
  context: 'GENERAL',
  relatedActivityId: 'activity-1',
  recordVersion: 1,
  createdAt: '2026-07-13T10:00:00.000Z',
};

describe('meeting readiness contract', () => {
  const meeting = { ...job, type: 'SALES_MEETING', engagementKind: 'SALES_MEETING', status: 'IN_PROGRESS' };
  const blocked = {
    evaluatedAt: '2026-07-17T12:00:00.000Z', ready: false,
    items: [{ code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'draft' }],
  };
  const draft = {
    version: 7, policyVersion: 1, cell: 'G14', fields: [], ready: true, confirmed: true, blocker: null,
    preview: meetingEffect(7, job.assignedTo, 14),
    projection: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null },
  };
  function read(submissionReadiness: unknown, card: typeof meeting | typeof job = meeting) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...card, workflowContext: { ...workflowContext, submissionReadiness },
    })));
    return getJobCard(card.id);
  }

  it('accepts the pre-draft blocker and binds the plan to the current assignee and version', async () => {
    expect((await read(blocked)).workflowContext.submissionReadiness).toEqual(blocked);
    const ready = await read({ ...blocked, items: [], ready: true, draftReadiness: draft });
    expect(ready.workflowContext.submissionReadiness?.draftReadiness).toEqual({
      version: 7, cell: 'G14', fields: [], ready: true, confirmed: true, blocker: null,
      preview: draft.preview,
    });
  });

  it.each([
    [403, 'MEETING_CONTRACT_UPGRADE_REQUIRED'], [404, 'MEETING_CONTRACT_UPGRADE_REQUIRED'],
    [409, 'VERSION_CONFLICT'], [409, 'MEETING_HISTORY_INTEGRITY_VIOLATION'],
  ] as const)('never negotiates V2 on %s %s', async (status, code) => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ code }, { status }));
    vi.stubGlobal('fetch', fetch);
    await expect(getMeetingDetails(job.id)).rejects.toMatchObject({ status, code });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('opts in to the completed one-off projection on the V2 reader', async () => {
    const scheduledAt = '2099-05-06T09:00:00.000Z';
    const approvedPlan = { decision: 'NON_ROUTINE_FOLLOW_UP', scheduledAt, assignedTo: 'staff',
      proposedAt: scheduledAt, reviewedAt: scheduledAt, managerAdjusted: false,
      systemRescheduled: false, preapprovalOperationalChange: false };
    const fetch = vi.fn().mockResolvedValue(json({
      jobCardId: job.id, contractVersion: 2, jobCardVersion: 7, classification: 'TYPED', detailFormat: 1,
      legacy: { meetingSummary: 'Eğitim tamamlandı.', meetingAt: null, metContact: null, metContactId: null,
        outcome: null, nextFollowUpAt: null }, declaration: savedDeclaration, approvedPlan,
    }));
    vi.stubGlobal('fetch', fetch);
    expect((await getDeclaredMeeting(job.id, true)).approvedPlan).toEqual(approvedPlan);
    const params = new URL(fetch.mock.calls[0][0], 'https://example.invalid').searchParams;
    expect(params.get('meetingContractVersion')).toBe('2');
    expect(params.get('includeOneOffPlan')).toBe('true');
  });

  it('never displays a different card or an unrecognized declaration as the saved summary', async () => {
    const summary = {
      jobCardId: job.id, contractVersion: 2, jobCardVersion: 7, classification: 'TYPED', detailFormat: 1,
      legacy: { meetingSummary: 'Görüşme bekleniyor.', meetingAt: null, metContact: null, metContactId: null,
        outcome: null, nextFollowUpAt: null }, declaration: savedDeclaration,
    };
    for (const change of [{ jobCardId: 'other' }, { contractVersion: 1 }, { classification: 'UNKNOWN_LEGACY' },
      { detailFormat: 2 }, { declaration: { occurrence: 'UNKNOWN' } },
      { draftReadiness: { ...draft, version: 6 } }, { draftReadiness: {} }]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...summary, ...change })));
      await expect(getDeclaredMeeting(job.id)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });

  it('rejects stale, unsupported, contradictory or misplaced readiness', async () => {
    for (const change of [{ version: 6 }, { policyVersion: 2 }, { cell: 'UNKNOWN' }, { ready: false },
      { preview: meetingEffect(6, job.assignedTo, 14) }, { preview: meetingEffect(7, 'other', 14) },
      { preview: meetingEffect(7, job.assignedTo, 7) }, { preview: null },
      { confirmed: false }, { fields: [42] }, { blocker: 'CONFIRMATION_REQUIRED' }]) {
      await expect(read({ ...blocked, items: [], ready: true, draftReadiness: { ...draft, ...change } }))
        .rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
    await expect(read({ ...blocked, ready: true })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(read(blocked, job))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('JobCard workspace transport', () => {
  it('opts into Sale visibility on operational subresources without changing their DTOs', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ items: [], limit: 25, nextCursor: null }))
      .mockResolvedValueOnce(json({ ...note, jobCardId: 'sale-1' }, 201))
      .mockResolvedValueOnce(json({ open: null }))
      .mockResolvedValueOnce(json({ items: [], total: 0, limit: 25, offset: 0 }))
      .mockResolvedValueOnce(json({ jobCardId: 'sale-1', reminderId: 'reminder-1', sentAt: '2026-10-15T08:00:00.000Z' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(listJobCardNotes('sale-1')).resolves.toEqual({ items: [], limit: 25, nextCursor: null });
    await expect(addJobCardNote('sale-1', { clientActionId: 'sale-note', note: 'Agreed' })).resolves.toMatchObject({ jobCardId: 'sale-1' });
    await expect(getSubmissionLateness('sale-1')).resolves.toEqual({ open: null });
    await expect(listOverdueIncidents('sale-1')).resolves.toEqual({ items: [], total: 0, limit: 25, offset: 0 });
    await expect(sendSubmissionReminder('sale-1', { clientActionId: 'sale-reminder', expectedVersion: 1 })).resolves.toMatchObject({ jobCardId: 'sale-1' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/job-cards/sale-1/notes?includeSaleCapability=true',
      '/api/job-cards/sale-1/notes?includeSaleCapability=true',
      '/api/job-cards/sale-1/submission-lateness?includeSaleCapability=true',
      '/api/job-cards/sale-1/overdue-incidents?includeSaleCapability=true',
      '/api/job-cards/sale-1/submission-reminder?includeSaleCapability=true',
    ]);
  });
  it('posts invalidation with the exact body and validates the authoritative mutation response', async () => {
    const invalidatedAt = '2026-08-18T08:00:00.000Z';
    const fetchMock = vi.fn().mockResolvedValue(json({
      ...job,
      status: 'INVALIDATED',
      version: 8,
      invalidatedAt,
      invalidatedBy: 'admin-1',
      invalidationReasonCode: 'OTHER',
      workflowContext: {
        ...workflowContext,
        allowedCommands: [],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle,
          invalidatedAt,
          invalidatedBy: { id: 'admin-1', name: 'Yönetici' },
          invalidationReasonCode: 'OTHER',
          invalidatedFromStatus: 'NEW',
        },
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(invalidateJobCard('job-1', {
      clientActionId: 'invalidate-1', expectedVersion: 7, reasonCode: 'OTHER', note: 'Demo kayıt',
    }, 'NEW')).resolves.toMatchObject({
      id: 'job-1', status: 'INVALIDATED', version: 8,
      invalidationReasonCode: 'OTHER', invalidatedAt,
      invalidatedBy: 'admin-1',
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/job-1/invalidate?includeSaleCapability=true', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        clientActionId: 'invalidate-1', expectedVersion: 7, reasonCode: 'OTHER', note: 'Demo kayıt',
      }),
    }));
  });

  it('rejects an invalidation response whose lifecycle reason disagrees with the mutation request', async () => {
    const invalidatedAt = '2026-08-18T08:00:00.000Z';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...job,
      status: 'INVALIDATED',
      version: 8,
      invalidatedAt,
      invalidatedBy: 'admin-1',
      invalidationReasonCode: 'OTHER',
      workflowContext: {
        ...workflowContext,
        allowedCommands: [],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle,
          invalidatedAt,
          invalidatedBy: { id: 'admin-1', name: 'Yönetici' },
          invalidationReasonCode: 'DUPLICATE',
          invalidatedFromStatus: 'NEW',
        },
      },
    })));

    await expect(invalidateJobCard('job-1', {
      clientActionId: 'invalidate-1', expectedVersion: 7, reasonCode: 'OTHER', note: 'Demo kayıt',
    }, 'NEW')).rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 0 });
  });

  it('posts the atomic multi-product delivery create and parses its final version', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ jobCardId: 'job-1', version: 4 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createProductDelivery({
      clientActionId: 'delivery-batch-1', type: 'PRODUCT_DELIVERY', title: 'Klinik teslimi',
      customerId: 'customer-1', assignedTo: 'staff-1', scheduledAt: '2026-08-18T07:00:00.000Z',
      deliveryPurpose: 'SALE', deliveryNote: 'Ortak not',
      items: [{ productId: 'product-1', quantity: 2 }, { productId: 'product-2', quantity: 1 }],
    })).resolves.toEqual({ jobCardId: 'job-1', version: 4 });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/job-cards/product-deliveries');
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toMatchObject({
      type: 'PRODUCT_DELIVERY', deliveryPurpose: 'SALE',
      items: [{ productId: 'product-1', quantity: 2 }, { productId: 'product-2', quantity: 1 }],
    });
  });

  it('requests and strictly parses the minimal joint available-slot response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({
      slots: [
        { startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' },
      ],
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(findAvailableSlots({
      type: 'SALES_MEETING',
      customerId: 'customer-1',
      assignedTo: 'staff-1',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      scheduledEndsAt: '2026-08-16T11:00:00.000Z',
      jobCardId: null,
    })).resolves.toEqual({
      slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/available-slots', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        type: 'SALES_MEETING',
        customerId: 'customer-1',
        assignedTo: 'staff-1',
        scheduledAt: '2026-08-16T10:00:00.000Z',
        scheduledEndsAt: '2026-08-16T11:00:00.000Z',
        jobCardId: null,
      }),
    }));
  });

  it('enforces versioned available-slots receipts (fail closed) and leaves unversioned callers strict', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({
        slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
        jobVersion: 4,
      }))
      .mockResolvedValueOnce(json({ slots: [], jobVersion: 4 }))
      .mockResolvedValueOnce(json({
        slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
      }))
      .mockResolvedValueOnce(json({
        slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
        jobVersion: 3,
      }))
      .mockResolvedValueOnce(json({ code: 'VERSION_CONFLICT', error: 'JobCard güncellendi.' }, 409))
      .mockResolvedValueOnce(json({ slots: [], jobVersion: 4 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    })).resolves.toEqual({
      slots: [{ startsAt: '2026-08-17T10:00:00.000Z', endsAt: '2026-08-17T11:00:00.000Z' }],
      jobVersion: 4,
    });
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    });

    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    })).resolves.toEqual({ slots: [], jobVersion: 4 });

    // Missing or mismatched jobVersion receipt fails closed.
    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    // 409 VERSION_CONFLICT surfaces ApiError cleanly.
    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 4,
    })).rejects.toMatchObject({ status: 409, code: 'VERSION_CONFLICT' });

    // Unversioned caller still rejects unexpected extra keys such as jobVersion.
    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    // Invalid expectedJobVersion or missing jobCardId fails closed without fetch.
    const callsBeforeValidation = fetchMock.mock.calls.length;
    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: null,
      expectedJobVersion: 4,
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(findAvailableSlots({
      type: 'PRODUCT_DELIVERY',
      customerId: 'customer-1',
      assignedTo: 'staff-2',
      scheduledAt: '2026-08-16T10:00:00.000Z',
      jobCardId: 'job-1',
      expectedJobVersion: 0,
    })).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeValidation);
  });

  it('strictly parses workflow context and actor-scoped list commands', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ ...job, workflowContext }))
      .mockResolvedValueOnce(json({
        items: [{ ...listItem, allowedCommands: ['APPROVE', 'CANCEL'] }],
        total: 1, limit: 25, offset: 0,
      })));
    await expect(getJobCard('job-1')).resolves.toMatchObject({
      workflowContext,
      organizationTimezone: 'America/New_York',
    });
    await expect(listJobCards()).resolves.toMatchObject({
      items: [{ allowedCommands: ['APPROVE', 'CANCEL'] }],
    });
  });

  it('accepts a canonical follow-up proposal with a proposer identity', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...job,
      status: 'COMPLETED',
      followUpProposal: {
        scheduledAt: '2026-08-01T10:00:00.000Z',
        type: 'SALES_MEETING',
        assignedTo: 's1',
        followUpInstructions: 'Klinik ile takip görüşmesi planla.',
        origin: 'SYSTEM',
        proposedBy: {
          id: 'c488b5fa-8bea-4b96-9a41-272355e62201',
          name: 'Ayşe Personel',
        },
      },
    })));

    await expect(getJobCard('job-1')).resolves.toMatchObject({
      followUpProposal: {
        proposedBy: {
          id: 'c488b5fa-8bea-4b96-9a41-272355e62201',
          name: 'Ayşe Personel',
        },
      },
    });
  });

  it('rejects a proposal that is missing its required proposer identity', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...job,
      status: 'COMPLETED',
      followUpProposal: {
        scheduledAt: '2026-08-01T10:00:00.000Z',
        type: 'SALES_MEETING',
        assignedTo: 's1',
        followUpInstructions: 'Klinik ile takip görüşmesi planla.',
        origin: 'SYSTEM',
        proposedBy: null,
      },
    })));

    await expect(getJobCard('job-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: 'Sunucudan geçersiz yanıt alındı.',
    });
  });

  it('rejects the malformed empty proposer object from the original contract failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      ...job,
      status: 'COMPLETED',
      followUpProposal: {
        scheduledAt: '2026-08-01T10:00:00.000Z',
        type: 'SALES_MEETING',
        assignedTo: 's1',
        followUpInstructions: 'Klinik ile takip görüşmesi planla.',
        origin: 'SYSTEM',
        proposedBy: {},
      },
    })));

    await expect(getJobCard('job-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: 'Yanıtta followUpProposal.proposedBy.id alanı geçersiz.',
    });
  });

  it('normalizes an absent submit location capability to false and preserves server true', async () => {
    const { submitLocationCaptureEnabled: _omitted, ...legacyContext } = workflowContext;
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ ...job, workflowContext: legacyContext }))
      .mockResolvedValueOnce(json({
        ...job,
        workflowContext: { ...workflowContext, submitLocationCaptureEnabled: true },
      })));

    await expect(getJobCard('job-1')).resolves.toMatchObject({
      workflowContext: { submitLocationCaptureEnabled: false },
    });
    await expect(getJobCard('job-1')).resolves.toMatchObject({
      workflowContext: { submitLocationCaptureEnabled: true },
    });
  });

  it('requests the submit capability gate only when the reader opts in', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(job))
      .mockResolvedValueOnce(json(job));
    vi.stubGlobal('fetch', fetchMock);

    await getJobCard('job-1');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/job-cards/job-1?includeSaleCapability=true', expect.anything());
    await getJobCard('job-1', { includeSubmitLocationCapability: true });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/job-cards/job-1?includeSubmitLocationCapability=true&includeSaleCapability=true', expect.anything(),
    );
  });

  it('parses the gated SUBMIT comparison, defaults it to null, and rejects malformed evidence', async () => {
    const comparison = { outcome: 'DIFFERENT', distanceMeters: 1240.5 };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(job))
      .mockResolvedValueOnce(json({ ...job, submitLocationComparison: comparison }))
      .mockResolvedValueOnce(json({ ...job, submitLocationComparison: { outcome: 'DIFFERENT' } }))
      .mockResolvedValueOnce(json({ ...job, submitLocationComparison: { outcome: 'MATCH', distanceMeters: -5 } })));

    await expect(getJobCard('job-1')).resolves.toMatchObject({ submitLocationComparison: null });
    await expect(submitJobCardForApproval('job-1', { clientActionId: 'a', expectedVersion: 7, note: 'Bitti' }))
      .resolves.toMatchObject({ submitLocationComparison: comparison });
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('parses the early-start authorization strictly and defaults it to null', async () => {
    const authorization = {
      grantedAt: '2026-07-20T08:00:00.000Z',
      grantedBy: related('m1', 'Müdür'),
    };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(job))
      .mockResolvedValueOnce(json({ ...job, earlyStartAuthorization: authorization }))
      .mockResolvedValueOnce(json({ ...job, earlyStartAuthorization: { grantedAt: authorization.grantedAt } }))
      .mockResolvedValueOnce(json({
        ...job,
        earlyStartAuthorization: { ...authorization, grantedBy: { id: 'm1' } },
      })));

    await expect(getJobCard('job-1')).resolves.toMatchObject({ earlyStartAuthorization: null });
    await expect(getJobCard('job-1')).resolves.toMatchObject({ earlyStartAuthorization: authorization });
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('posts the early-start authorization and returns the strict receipt', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({
      jobCardId: 'job-1', authorizationId: 'auth-1', grantedAt: '2026-07-20T08:00:00.000Z',
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(grantEarlyStartAuthorization('job-1', {
      clientActionId: 'early-1', expectedVersion: 7,
    })).resolves.toEqual({
      jobCardId: 'job-1', authorizationId: 'auth-1', grantedAt: '2026-07-20T08:00:00.000Z',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/job-cards/job-1/early-start-authorization',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('requests gated activity evidence and parses the SUBMIT comparison tolerantly', async () => {
    const activity = (details: unknown) => ({
      items: [{
        id: 'a1', jobCardId: 'job-1', eventType: 'JOB_SUBMITTED_FOR_APPROVAL',
        actor: related('s1', 'Ayşe'), details,
        createdAt: '2026-07-21T08:37:02.000Z',
      }],
      total: 1, limit: 50, offset: 0,
    });
    const base = {
      kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL', reason: null,
      submitLocation: {
        outcome: 'CAPTURED', approximateLabel: 'Kızılay', accuracyMeters: 18,
        capturedAt: '2026-07-21T08:37:00.000Z', geocodingProvider: 'GOOGLE',
      },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(activity(base)))
      .mockResolvedValueOnce(json(activity({ ...base, submitComparison: { outcome: 'MATCH', distanceMeters: 42.5 } })));
    vi.stubGlobal('fetch', fetchMock);

    const plain = await listActivity('job-1');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/job-cards/job-1/activity?includeSubmitLocationCapability=true&includeMetContactCapability=true&includeSaleCapability=true',
      expect.anything(),
    );
    expect(plain.items[0]!.details).not.toHaveProperty('submitComparison');
    const gated = await listActivity('job-1');
    expect(gated.items[0]!.details).toMatchObject({
      submitComparison: { outcome: 'MATCH', distanceMeters: 42.5 },
    });
  });
  it('normalizes an absent start location capability to false and preserves server true', async () => {
    const { startLocationCaptureEnabled: _omitted, ...legacyContext } = workflowContext;
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ ...job, workflowContext: legacyContext }))
      .mockResolvedValueOnce(json({
        ...job,
        workflowContext: { ...workflowContext, startLocationCaptureEnabled: true },
      })));

    await expect(getJobCard('job-1')).resolves.toMatchObject({
      workflowContext: { startLocationCaptureEnabled: false },
    });
    await expect(getJobCard('job-1')).resolves.toMatchObject({
      workflowContext: { startLocationCaptureEnabled: true },
    });
  });

  it.each([
    ['unknown command', { ...workflowContext, allowedCommands: ['DELETE'] }],
    ['legacy PLAN command', { ...workflowContext, allowedCommands: ['PLAN'] }],
    ['unknown action', { ...workflowContext, allowedActions: ['EDIT_ANYTHING'] }],
    ['bad instant', { ...workflowContext, lifecycle: { ...workflowContext.lifecycle, createdAt: 'x' } }],
    ['legacy plannedAt lifecycle field', {
      ...workflowContext,
      lifecycle: {
        createdAt: '2026-07-17T08:00:00.000Z', plannedAt: null, startedAt: null,
        submittedAt: null, submittedBy: null, submissionNote: null, approvedAt: null,
        approvedBy: null, approvalNote: null, revisionRequestedAt: null,
        revisionRequestedBy: null, revisionReason: null, cancelledAt: null,
        cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
      },
    }],
    ['bad requirement', { ...workflowContext, submissionReadiness: {
      ...workflowContext.submissionReadiness!, items: [{ code: 'UNKNOWN', state: 'met' }],
    } }],
  ])('rejects malformed %s', async (_name, candidate) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...job, workflowContext: candidate })));
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rejects active PLANNED status and accepts ACCEPTED with acceptance facts', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...job, status: 'PLANNED' })));
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    const accepted = {
      ...job,
      status: 'ACCEPTED',
      scheduledAt: '2026-07-20T09:00:00.000Z',
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['START', 'CANCEL'],
        submissionReadiness: null,
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: related('s1', 'Ayşe Personel'),
          startedAt: null,
        },
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(accepted)));
    await expect(getJobCard('job-1')).resolves.toEqual(accepted);
  });

  it('accepts scheduledAt on list items and null scheduledAt on detail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...listItem, scheduledAt: '2026-07-21T11:00:00.000Z' }],
      total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards()).resolves.toMatchObject({
      items: [{ scheduledAt: '2026-07-21T11:00:00.000Z' }],
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...job, scheduledAt: null })));
    await expect(getJobCard('job-1')).resolves.toMatchObject({ scheduledAt: null });
  });

  it('runtime-validates the paginated list including related names and technical version', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ items: [listItem], total: 9, limit: 25, offset: 0 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(listJobCards({ status: 'WAITING_APPROVAL', limit: 25, offset: 0 })).resolves.toEqual({
      items: [listItem], total: 9, limit: 25, offset: 0,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/job-cards?status=WAITING_APPROVAL&limit=25&offset=0&includeSaleCapability=true',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('accepts GENERAL_TASK and SALES_MEETING in canonical list and detail projections', async () => {
    const generalTask = { ...listItem, type: 'GENERAL_TASK', deliveryItemCount: 0 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [generalTask], total: 1, limit: 25, offset: 0,
    })));

    await expect(listJobCards()).resolves.toMatchObject({ items: [generalTask] });

    const generalTaskDetail = {
      ...job, type: 'GENERAL_TASK', customerId: null, contactId: null,
      engagementKind: null,
      customer: null, contact: null,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(generalTaskDetail)));
    await expect(getJobCard('job-1')).resolves.toEqual(generalTaskDetail);

    const meeting = { ...listItem, type: 'SALES_MEETING', engagementKind: 'SALES_MEETING', deliveryItemCount: 0 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [meeting], total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards()).resolves.toMatchObject({ items: [meeting] });

    const meetingDetail = { ...job, type: 'SALES_MEETING', engagementKind: 'SALES_MEETING', dueDate: '2026-07-20' };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(meetingDetail)));
    await expect(getJobCard('job-1')).resolves.toEqual(meetingDetail);
  });

  it('parses exact meeting details and sends an exact patch body', async () => {
    const details = {
      jobCardId: 'job-1', meetingAt: '2026-07-20T09:15:00.000Z', outcome: 'POSITIVE',
      unsuccessfulReason: null,
      meetingSummary: 'Yeni ürün grubu görüşüldü.', nextFollowUpAt: null,
      metContactId: null, metContact: null,
      jobCardVersion: 8,
    };
    const input = {
      clientActionId: 'meeting-result-1', expectedVersion: 7,
      meetingAt: details.meetingAt, outcome: 'POSITIVE' as const,
      unsuccessfulReason: null,
      meetingSummary: details.meetingSummary, nextFollowUpAt: null,
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(json(details)).mockResolvedValueOnce(json(details));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getMeetingDetails('job-1')).resolves.toEqual(details);
    await expect(patchMeetingDetails('job-1', input)).resolves.toEqual(details);
    expect(fetchMock).toHaveBeenNthCalledWith(1,
      '/api/job-cards/job-1/meeting-details?includeMetContactCapability=true', expect.anything());
    expect(fetchMock).toHaveBeenNthCalledWith(2,
      '/api/job-cards/job-1/meeting-details?includeMetContactCapability=true',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(input) }));

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ ...details, unexpected: true })));
    await expect(getMeetingDetails('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    for (const invalidDetails of [
      { ...details, meetingAt: '2026-07-20T09:15:00Z' },
      { ...details, meetingAt: '2026-07-20T12:15:00.000+03:00' },
      { ...details, outcome: 'FUTURE_OUTCOME' },
      { ...details, jobCardVersion: 0 },
      { ...details, metContactId: 42 },
      { ...details, metContact: { id: 'ct1', name: 'Dr. Deniz' } },
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(invalidDetails)));
      await expect(getMeetingDetails('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });

  it('parses a met-contact reference with identity and sends it in the patch body', async () => {
    const details = {
      jobCardId: 'job-1', meetingAt: '2026-07-20T09:15:00.000Z', outcome: 'POSITIVE',
      unsuccessfulReason: null, meetingSummary: 'Görüşüldü.', nextFollowUpAt: null,
      metContactId: 'ct-9', metContact: { id: 'ct-9', name: 'Dr. Deniz', title: 'Başhekim' },
      jobCardVersion: 9,
    };
    const fetchMock = vi.fn().mockResolvedValueOnce(json(details)).mockResolvedValueOnce(json(details))
      .mockResolvedValueOnce(json(details));
    vi.stubGlobal('fetch', fetchMock);
    await expect(getMeetingDetails('job-1')).resolves.toEqual(details);
    const input = { clientActionId: 'met-save', expectedVersion: 9, metContactId: 'ct-9' };
    await expect(patchMeetingDetails('job-1', input)).resolves.toEqual(details);
    expect(fetchMock).toHaveBeenNthCalledWith(2,
      '/api/job-cards/job-1/meeting-details?includeMetContactCapability=true',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(input) }));
    const cleared = { clientActionId: 'met-clear', expectedVersion: 9, metContactId: null };
    await expect(patchMeetingDetails('job-1', cleared)).resolves.toEqual(details);
    expect(fetchMock).toHaveBeenNthCalledWith(3,
      '/api/job-cards/job-1/meeting-details?includeMetContactCapability=true',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify(cleared) }));
  });

  it('sends the complete existing JobCard patch contract', async () => {
    const input = {
      expectedVersion: 7,
      title: 'Yeni görüşme başlığı',
      description: 'Yeni açıklama',
      customerId: 'customer-2',
      contactId: 'contact-2',
      assignedTo: 'staff-2',
      priority: 'high' as const,
      dueDate: '2026-07-22',
    };
    const fetchMock = vi.fn().mockResolvedValue(json({
      ...job, ...input, version: 8,
      customer: related('customer-2', 'Yeni Klinik'),
      contact: related('contact-2', 'Dr. Yeni'),
      assignee: related('staff-2', 'Yeni Personel'),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await patchJobCard('job-1', input);

    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/job-1?includeSaleCapability=true', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify(input),
    }));
  });

  it('runtime-validates all board columns and closed counts', async () => {
    const board = {
      columns: {
        NEW: { items: [listItem], count: 4 }, ACCEPTED: { items: [], count: 0 },
        IN_PROGRESS: { items: [], count: 2 }, WAITING_APPROVAL: { items: [], count: 1 },
        REVISION_REQUESTED: { items: [], count: 0 },
      },
      closedCounts: { COMPLETED: 8, CANCELLED: 3 },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(board)));
    await expect(getJobCardBoard({ priority: 'urgent', limit: 10 })).resolves.toEqual(board);
  });

  it('runtime-validates cursor-paged operational notes and the fixed 201 response', async () => {
    const nextCursor = {
      createdAt: '2026-07-13T10:00:00.123900Z',
      id: '00000000-0000-4000-8000-000000000001',
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ items: [note], limit: 25, nextCursor }))
      .mockResolvedValueOnce(json(note, 201));
    vi.stubGlobal('fetch', fetchMock);
    await expect(listJobCardNotes('job-1')).resolves.toEqual({
      items: [note], limit: 25, nextCursor,
    });
    const input = { clientActionId: 'note-action', note: 'Klinik arandı' };
    await expect(addJobCardNote('job-1', input)).resolves.toEqual(note);
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/job-cards/job-1/notes?includeSaleCapability=true', expect.objectContaining({
      method: 'POST', body: JSON.stringify(input), credentials: 'include',
    }));
  });

  it.each([
    'GENERAL', 'SUBMIT_FOR_APPROVAL', 'APPROVE', 'REQUEST_REVISION', 'CANCEL',
  ] as const)('accepts the canonical %s operational note context', async (context) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...note, context }], limit: 25, nextCursor: null,
    })));
    await expect(listJobCardNotes('job-1')).resolves.toMatchObject({
      items: [{ context }],
    });
  });

  it('rejects an unknown operational note context', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...note, context: 'START' }], limit: 25, nextCursor: null,
    })));
    await expect(listJobCardNotes('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('accepts unknown activity event strings, validates known details, and exposes no raw JSONB', async () => {
    const activities = [
      { id: 'a2', jobCardId: 'job-1', eventType: 'FUTURE_EVENT', actor: null,
        details: { kind: 'NONE' }, createdAt: '2026-07-13T11:00:00.000Z' },
      { id: 'a1', jobCardId: 'job-1', eventType: 'JOB_STARTED', actor: related('s1', 'Ayşe Personel'),
        details: {
          kind: 'STATUS_TRANSITION', fromStatus: 'PLANNED', toStatus: 'IN_PROGRESS', reason: null,
        },
        createdAt: '2026-07-13T10:00:00.000Z' },
      { id: 'a0', jobCardId: 'job-1', eventType: 'JOB_PLANNED', actor: related('m1', 'Yönetici'),
        details: {
          kind: 'STATUS_TRANSITION', fromStatus: 'NEW', toStatus: 'PLANNED', reason: null,
        },
        createdAt: '2026-07-13T09:00:00.000Z' },
      { id: 'a3', jobCardId: 'job-1', eventType: 'JOB_ACCEPTED', actor: related('s1', 'Ayşe Personel'),
        details: {
          kind: 'STATUS_TRANSITION', fromStatus: 'NEW', toStatus: 'ACCEPTED', reason: null,
        },
        createdAt: '2026-07-13T09:30:00.000Z' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ items: activities, total: 4, limit: 50, offset: 0 })));
    const page = await listActivity('job-1');
    expect(page.items).toEqual(activities);
    expect(page.items[0]!.eventType).toBe('FUTURE_EVENT');
    expect(page.items[0]).not.toHaveProperty('oldValue');
    expect(jobActivityLabel('FUTURE_EVENT')).toBe('İş kaydında bir işlem yapıldı');
    expect(jobActivityLabel('JOB_STARTED')).toBe('İş başlatıldı');
    expect(jobActivityLabel('JOB_PLANNED')).toBe('İş planlandı');
    expect(jobActivityLabel('JOB_ACCEPTED')).toBe('İş kabul edildi');
  });

  it('requires reason on STATUS_TRANSITION and rejects additional raw fields', async () => {
    const withReason = {
      id: 'a1', jobCardId: 'job-1', eventType: 'JOB_CANCELLED', actor: related('m1', 'Yönetici'),
      details: {
        kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'CANCELLED',
        reason: 'Müşteri iptal etti',
      },
      createdAt: '2026-07-13T10:00:00.000Z',
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [withReason], total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).resolves.toMatchObject({ items: [withReason] });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{
        ...withReason,
        details: { kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'CANCELLED' },
      }], total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{
        ...withReason,
        details: {
          kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'CANCELLED',
          reason: 'Müşteri iptal etti', secret: true,
        },
      }], total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('parses only the safe start location activity presentation', async () => {
    const captured = {
      id: 'a1', jobCardId: 'job-1', eventType: 'JOB_STARTED', actor: related('s1', 'Ayşe'),
      details: {
        kind: 'STATUS_TRANSITION', fromStatus: 'ACCEPTED', toStatus: 'IN_PROGRESS', reason: null,
        startLocation: {
          outcome: 'CAPTURED', approximateLabel: 'Kızılay, Çankaya / Ankara',
          accuracyMeters: 24.5, capturedAt: '2026-07-21T06:15:30.123Z',
          geocodingProvider: 'GOOGLE',
        },
      },
      createdAt: '2026-07-21T06:15:32.000Z',
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [captured], total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).resolves.toMatchObject({ items: [captured] });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{
        ...captured,
        details: {
          ...captured.details,
          startLocation: { ...captured.details.startLocation, latitude: 39.92077 },
        },
      }],
      total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('sends the exact captured envelope on the existing start endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(job));
    vi.stubGlobal('fetch', fetchMock);
    const input = {
      clientActionId: 'start-location-1', expectedVersion: 7,
      locationCapture: {
        outcome: 'captured' as const, latitude: 39.92077, longitude: 32.85411,
        accuracyMeters: 24.5, capturedAt: '2026-07-21T06:15:30.123Z',
      },
    };

    await startJobCard('job-1', input);

    // #347/P2: START opts into the reader-gated SUBMIT capability so the
    // response replacing local state keeps the next SUBMIT capturable.
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/job-cards/job-1/start?includeSubmitLocationCapability=true&includeSaleCapability=true',
      expect.objectContaining({
        method: 'POST', body: JSON.stringify(input), credentials: 'include',
      }),
    );
  });

  it('sends the SUBMIT locationCapture on the existing submit endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(job));
    vi.stubGlobal('fetch', fetchMock);
    const input = {
      clientActionId: 'submit-location-1', expectedVersion: 7, note: 'Bitti',
      locationCapture: {
        outcome: 'captured' as const, latitude: 39.92077, longitude: 32.85411,
        accuracyMeters: 18, capturedAt: '2026-07-21T08:37:00.000Z',
      },
    };

    await submitJobCardForApproval('job-1', input);

    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/job-1/submit-for-approval?includeSubmitLocationCapability=true&includeSaleCapability=true', expect.objectContaining({
      method: 'POST', body: JSON.stringify(input), credentials: 'include',
    }));
  });

  it('parses only the safe submit location activity presentation', async () => {
    const captured = {
      id: 'a9', jobCardId: 'job-1', eventType: 'JOB_SUBMITTED_FOR_APPROVAL', actor: related('s1', 'Ayşe'),
      details: {
        kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL', reason: null,
        submitLocation: {
          outcome: 'CAPTURED', approximateLabel: 'Kızılay, Çankaya / Ankara',
          accuracyMeters: 18, capturedAt: '2026-07-21T08:37:00.000Z',
          geocodingProvider: 'GOOGLE',
        },
      },
      createdAt: '2026-07-21T08:37:02.000Z',
    };
    const unavailable = {
      ...captured,
      id: 'a10',
      details: {
        ...captured.details,
        submitLocation: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
      },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [captured, unavailable], total: 2, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).resolves.toMatchObject({ items: [captured, unavailable] });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{
        ...captured,
        details: {
          ...captured.details,
          submitLocation: { ...captured.details.submitLocation, latitude: 39.92077 },
        },
      }],
      total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rejects raw activity JSONB fields rather than exposing them', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ id: 'a1', jobCardId: 'job-1', eventType: 'JOB_CREATED', actor: null,
        details: { kind: 'NONE' }, createdAt: '2026-07-13T10:00:00Z', oldValue: { secret: true } }],
      total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('parses only canonical ordered meeting changed fields without values', async () => {
    const activity = (changedFields: unknown) => ({
      id: 'a1', jobCardId: 'job-1', eventType: 'MEETING_DETAILS_UPDATED', actor: null,
      details: { kind: 'MEETING_DETAILS', changedFields }, createdAt: '2026-07-20T10:00:00Z',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ items: [activity([
      'meetingAt', 'outcome', 'meetingSummary', 'nextFollowUpAt',
    ])], total: 1, limit: 50, offset: 0 })));
    await expect(listActivity('job-1')).resolves.toMatchObject({ items: [{ details: {
      kind: 'MEETING_DETAILS',
      changedFields: ['meetingAt', 'outcome', 'meetingSummary', 'nextFollowUpAt'],
    } }] });

    for (const fields of [['meetingSummary', 'outcome'], ['outcome', 'outcome'], ['secret']]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
        items: [activity(fields)], total: 1, limit: 50, offset: 0,
      })));
      await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...activity(['outcome']), details: {
        kind: 'MEETING_DETAILS', changedFields: ['outcome'], meetingSummary: 'gizli',
      } }], total: 1, limit: 50, offset: 0,
    })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('parses D4 schedule and D5 delivery mutation field activity without dropping strict validation', async () => {
    const activities = [
      {
        id: 'created', jobCardId: 'job-1', eventType: 'JOB_CREATED', actor: null,
        details: { kind: 'NONE' }, createdAt: '2026-07-20T09:00:00Z',
      },
      {
        id: 'schedule', jobCardId: 'job-1', eventType: 'JOB_FIELDS_UPDATED', actor: null,
        details: { kind: 'FIELDS_UPDATED', changedFields: ['scheduledAt', 'scheduledEndsAt'] },
        createdAt: '2026-07-20T09:01:00Z',
      },
      {
        id: 'assigned', jobCardId: 'job-1', eventType: 'JOB_ASSIGNED', actor: null,
        details: { kind: 'FIELDS_UPDATED', changedFields: ['assignee'] },
        createdAt: '2026-07-20T09:02:00Z',
      },
      {
        id: 'delivery', jobCardId: 'job-1', eventType: 'DELIVERY_ITEM_UPDATED', actor: null,
        details: {
          kind: 'DELIVERY_ITEM', operation: 'UPDATED', itemId: 'item-1', purpose: 'SALE', quantity: 2,
        },
        createdAt: '2026-07-20T09:03:00Z',
      },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: activities, total: activities.length, limit: 50, offset: 0,
    })));

    await expect(listActivity('job-1')).resolves.toMatchObject({
      items: [
        { id: 'created', details: { kind: 'NONE' } },
        { id: 'schedule', details: { kind: 'FIELDS_UPDATED', changedFields: ['scheduledAt', 'scheduledEndsAt'] } },
        { id: 'assigned', details: { kind: 'FIELDS_UPDATED', changedFields: ['assignee'] } },
        { id: 'delivery', details: { kind: 'DELIVERY_ITEM', operation: 'UPDATED' } },
      ],
    });
  });

  it.each([0, -1])('rejects delivery item quantity %s', async (quantity) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ items: [{
      id: 'i1', organizationId: 'org-1', jobCardId: 'job-1', productId: 'p1',
      deliveryPurpose: 'SALE', deliveredAt: '2026-07-13T10:00:00Z', quantity, unit: 'adet',
      productNameSnapshot: 'Set', productSkuSnapshot: null, productModelSnapshot: null,
      lotNo: null, serialNo: null, expiryDate: null, deliveryNote: null,
    }] })));
    await expect(listDeliveryItems('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each([0, -1])('rejects DELIVERY_ITEM activity detail quantity %s', async (quantity) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ items: [{
      id: 'a1', jobCardId: 'job-1', eventType: 'DELIVERY_ITEM_ADDED', actor: null,
      details: { kind: 'DELIVERY_ITEM', operation: 'ADDED', itemId: 'i1', purpose: 'SALE', quantity },
      createdAt: '2026-07-13T10:00:00Z',
    }], total: 1, limit: 50, offset: 0 })));
    await expect(listActivity('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each([
    { id: 'other' }, { version: 7 }, { status: 'NEW' }, { followUpJobCardId: null },
    { followUpJobCardId: '  ' }, { followUpJobCardId: 'job-1' }, { followUpJobCardId: 'malformed' },
    { status: 'INVALIDATED', version: 8 },
  ])('rejects an unrelated or incomplete replacement receipt %o', async patch => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ ...job, status: 'CANCELLED',
      version: 8, followUpJobCardId: '158627ca-2ecc-4a0f-9bff-75a603dcd675', ...patch })));
    await expect(cancelJobCard(job.id, { clientActionId: 'key', expectedVersion: 7, cancelReason: 'Talep',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-01-01T00:00:00Z' } }, { expectedOrganizationId: job.organizationId }))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 0 });
  });

  it.each(['same UUID', 'wrong organization'])('rejects a replacement with %s', async mismatch => {
    const id = '5161443a-cc37-43ee-b3d2-45ba51de283e';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...job, id, status: 'CANCELLED', version: 8,
      organizationId: mismatch === 'wrong organization' ? 'org-2' : job.organizationId,
      followUpJobCardId: mismatch === 'same UUID' ? id : '158627ca-2ecc-4a0f-9bff-75a603dcd675',
    })));
    await expect(cancelJobCard(id, { clientActionId: 'key', expectedVersion: 7, cancelReason: 'Talep',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-01-01T00:00:00Z' } },
      { expectedOrganizationId: job.organizationId }))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 0 });
  });

  it('accepts a replacement receipt after subsequent invalidation of the cancelled card', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ ...job, status: 'INVALIDATED', version: 9,
      workflowContext: { ...workflowContext, lifecycle: { ...workflowContext.lifecycle, invalidatedFromStatus: 'CANCELLED' } },
      followUpJobCardId: '158627ca-2ecc-4a0f-9bff-75a603dcd675' })));
    await expect(cancelJobCard(job.id, { clientActionId: 'key', expectedVersion: 7, cancelReason: 'Talep',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-01-01T00:00:00Z' } }, { expectedOrganizationId: job.organizationId }))
      .resolves.toMatchObject({ followUpJobCardId: '158627ca-2ecc-4a0f-9bff-75a603dcd675' });
  });

  it.each([
    { decision: 'CANCEL_ONCE' as const },
    { decision: 'END_CYCLE' as const, endReason: 'OTHER' as const },
  ])('checks the cancellation receipt for $decision', async followUpContinuity => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const cancel = () => cancelJobCard(job.id, { clientActionId: 'key', expectedVersion: 7,
      cancelReason: 'Talep', followUpContinuity }, { expectedOrganizationId: job.organizationId });
    const cancelled = { ...job, status: 'CANCELLED', version: 8 };
    for (const patch of [{ id: 'other' }, { version: 7 }, { status: 'NEW' },
      { followUpJobCardId: '158627ca-2ecc-4a0f-9bff-75a603dcd675' }]) {
      fetch.mockResolvedValueOnce(json({ ...cancelled, ...patch }));
      await expect(cancel()).rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 0 });
    }
    fetch.mockResolvedValueOnce(json(cancelled));
    await expect(cancel()).resolves.toMatchObject({ id: job.id, status: 'CANCELLED' });
  });

  it('cancels the exact typed submission without sending query or approval fields in the body', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json(job));
    vi.stubGlobal('fetch', fetchMock);
    const body = { clientActionId: 'action', expectedVersion: 7, cancelReason: 'Talep',
      meetingSubmissionId: 'submission', expectedVisitCycle: { id: 'cycle', version: 3 },
      followUpContinuity: { decision: 'END_CYCLE' as const, endReason: 'OTHER' as const } };
    await cancelJobCard('job-1', { ...body, meetingContractVersion: 2 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/job-cards/job-1/cancel?meetingContractVersion=2&includeSaleCapability=true');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(body);
  });

  it('supports all eight lifecycle commands and validates every returned JobCard', async () => {
    const fetchMock = vi.fn();
    for (let index = 0; index < 8; index += 1) fetchMock.mockResolvedValueOnce(json({ ...job, version: 8 + index }));
    vi.stubGlobal('fetch', fetchMock);
    const versioned = { clientActionId: 'action', expectedVersion: 7 };
    await acceptJobCard('job-1', versioned); await startJobCard('job-1', versioned);
    await submitJobCardForApproval('job-1', { ...versioned, note: 'Bitti' });
    await approveJobCard('job-1', { ...versioned, note: 'Uygun' });
    await requestJobCardRevision('job-1', { ...versioned, revisionReason: 'Düzeltin' });
    await withdrawJobCardFromApproval('job-1', versioned);
    await resumeJobCard('job-1', versioned);
    await cancelJobCard('job-1', { ...versioned, cancelReason: 'Müşteri iptal etti' });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/job-cards/job-1/accept?includeSaleCapability=true', '/api/job-cards/job-1/start?includeSubmitLocationCapability=true&includeSaleCapability=true',
      '/api/job-cards/job-1/submit-for-approval?includeSubmitLocationCapability=true&includeSaleCapability=true', '/api/job-cards/job-1/approve?includeSaleCapability=true',
      '/api/job-cards/job-1/request-revision?includeSaleCapability=true', '/api/job-cards/job-1/withdraw-from-approval?includeSaleCapability=true',
      '/api/job-cards/job-1/resume?includeSaleCapability=true',
      '/api/job-cards/job-1/cancel?includeSaleCapability=true',
    ]);
    expect(JSON.parse(String((fetchMock.mock.calls[2]?.[1] as RequestInit).body))).toEqual({
      ...versioned, note: 'Bitti',
    });
    expect(JSON.parse(String((fetchMock.mock.calls[3]?.[1] as RequestInit).body))).toEqual({
      ...versioned, note: 'Uygun',
    });
  });

  it.each([
    ['detail enum', { ...job, status: 'UNKNOWN' }, () => getJobCard('job-1')],
    ['detail zero version', { ...job, version: 0 }, () => getJobCard('job-1')],
    ['page zero limit', { items: [], total: 0, limit: 0, offset: 0 }, () => listJobCards()],
    ['list relationship', { items: [{ ...listItem, customer: { id: 'c1' } }], total: 1, limit: 25, offset: 0 }, () => listJobCards()],
    ['board count', { columns: { NEW: { items: [], count: -1 } }, closedCounts: { COMPLETED: 0, CANCELLED: 0 } }, () => getJobCardBoard()],
    ['note author', { items: [{ ...note, author: null }], total: 1, limit: 25, offset: 0 }, () => listJobCardNotes('job-1')],
    ['activity details', { items: [{ id: 'a1', jobCardId: 'job-1', eventType: 'JOB_STARTED', actor: null, details: { kind: 'STATUS_TRANSITION', fromStatus: 'BAD', toStatus: 'IN_PROGRESS', reason: null }, createdAt: 'x' }], total: 1, limit: 50, offset: 0 }, () => listActivity('job-1')],
    ['detail assignee', { ...job, assignee: null }, () => getJobCard('job-1')],
    ['detail customer', { ...job, customer: { id: 'c1' } }, () => getJobCard('job-1')],
    ['detail contact', { ...job, contact: { name: 'Dr. Deniz' } }, () => getJobCard('job-1')],
    ['detail type', { ...job, type: 'UNKNOWN' }, () => getJobCard('job-1')],
  ])('rejects malformed successful %s responses', async (_name, body, call) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(body)));
    await expect(call()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('validates create and detail responses rather than casting them', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json(job, 201)).mockResolvedValueOnce(json(job)));
    await expect(createJobCard({ clientActionId: 'a1', type: 'PRODUCT_DELIVERY', title: 'Teslim', customerId: 'c1', assignedTo: 's1' }))
      .resolves.toEqual(job);
    await expect(getJobCard('job-1')).resolves.toEqual(job);
  });

  it.each([
    [{
      clientActionId: 'delivery-create', type: 'PRODUCT_DELIVERY' as const, title: 'Teslim',
      customerId: 'customer-1', assignedTo: 'staff-1',
      scheduledAt: '2026-07-20T09:00:00.000Z',
    }],
    [{
      clientActionId: 'task-create', type: 'GENERAL_TASK' as const, title: 'Doktoru ara',
      assignedTo: 'staff-1', description: 'Randevu durumunu sor', customerId: null,
      contactId: null, priority: 'normal' as const, dueDate: null,
    }],
    [{
      clientActionId: 'meeting-create', type: 'SALES_MEETING' as const,
      engagementKind: 'SALES_MEETING' as const,
      title: 'Yeni ürün görüşmesi', customerId: 'customer-1', assignedTo: 'staff-1',
      contactId: 'contact-1', priority: 'high' as const, dueDate: '2026-07-20',
      scheduledAt: '2026-07-20T10:00:00.000Z',
    }],
  ])('sends an exact discriminated create body %#', async (input) => {
    const response = input.type === 'GENERAL_TASK'
      ? { ...job, type: 'GENERAL_TASK', engagementKind: null, title: input.title, customerId: null, contactId: null }
      : input.type === 'SALES_MEETING'
        ? {
          ...job, type: 'SALES_MEETING', engagementKind: 'SALES_MEETING',
          title: input.title, dueDate: input.dueDate,
        }
        : job;
    const fetch = vi.fn().mockResolvedValue(json(response, 201));
    vi.stubGlobal('fetch', fetch);

    await createJobCard(input);

    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual(input);
  });
});

describe('Linked follow-up transport', () => {
  const sourceSummary = {
    sourceType: 'SALES_MEETING',
    sourcePlannedAt: '2026-07-20T09:00:00.000Z',
    sourceOccurredAt: '2026-07-20T09:15:00.000Z',
    sourceCompletedAt: '2026-07-20T10:00:00.000Z',
    customer: related('customer-1', 'Uzun İsimli Klinik'),
    contact: related('contact-1', 'Dr. Deniz'),
    outcome: 'FOLLOW_UP_REQUIRED',
  };
  const fullContext = {
    sourceJobCardId: 'source-1',
    followUpInstructions: 'Yeni ürün ailesini görüş ve sonucu kaydet.',
    sourceAccess: 'FULL',
    sourceJobPath: '/jobs/source-1',
    sourceSummary,
  };

  it('requires the nullable envelope and parses root, FULL, and RESTRICTED details', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(job))
      .mockResolvedValueOnce(json({ ...job, followUpContext: fullContext }))
      .mockResolvedValueOnce(json({
        ...job,
        followUpContext: { ...fullContext, sourceAccess: 'RESTRICTED', sourceJobPath: null },
      })));

    await expect(getJobCard('root')).resolves.toMatchObject({ followUpContext: null });
    await expect(getJobCard('full')).resolves.toMatchObject({ followUpContext: fullContext });
    await expect(getJobCard('restricted')).resolves.toMatchObject({
      followUpContext: { sourceAccess: 'RESTRICTED', sourceJobPath: null, sourceSummary },
    });
  });

  it.each([
    ['missing envelope', { ...job, followUpContext: undefined }],
    ['FULL without path', { ...job, followUpContext: { ...fullContext, sourceJobPath: null } }],
    ['RESTRICTED with path', { ...job, followUpContext: { ...fullContext, sourceAccess: 'RESTRICTED' } }],
    ['unknown access', { ...job, followUpContext: { ...fullContext, sourceAccess: 'PARTIAL' } }],
    ['missing summary', { ...job, followUpContext: { ...fullContext, sourceSummary: undefined } }],
    ['invalid source date', { ...job, followUpContext: {
      ...fullContext, sourceSummary: { ...sourceSummary, sourceCompletedAt: '2026-07-20' },
    } }],
    ['invalid outcome', { ...job, followUpContext: {
      ...fullContext, sourceSummary: { ...sourceSummary, outcome: 'PRIVATE_RESULT' },
    } }],
    ['duplicate envelope field in summary', { ...job, followUpContext: {
      ...fullContext, sourceSummary: { ...sourceSummary, sourceJobCardId: 'source-1' },
    } }],
    ['raw top-level source id', { ...job, sourceJobCardId: 'source-1' }],
    ['raw top-level instructions', { ...job, followUpInstructions: 'private duplicate' }],
  ])('rejects malformed %s', async (_label, body) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(body)));
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('submits the exact linked request and excludes inherited or prohibited fields', async () => {
    const input = {
      clientActionId: 'action-1',
      type: 'SALES_MEETING' as const,
      title: 'Yeni görüşme',
      followUpInstructions: 'Doktorla tekrar görüş.',
      scheduledAt: '2026-08-10T09:00:00.000Z',
      assignedTo: 'staff-2',
      priority: 'normal' as const,
      dueDate: null,
      contactId: 'contact-1',
      engagementKind: 'FOLLOW_UP' as const,
    };
    const fetchMock = vi.fn().mockResolvedValue(json({ ...job, followUpContext: fullContext }, 201));
    vi.stubGlobal('fetch', fetchMock);

    await createFollowUp('source/encoded', input);

    expect(fetchMock).toHaveBeenCalledWith('/api/job-cards/source%2Fencoded/follow-ups', expect.objectContaining({
      method: 'POST', body: JSON.stringify(input),
    }));
    const submitted = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(submitted).not.toHaveProperty('customerId');
    expect(submitted).not.toHaveProperty('scheduledEndsAt');
    expect(submitted).not.toHaveProperty('sourceJobCardId');
    expect(Object.keys(submitted).filter((key) => key === 'followUpInstructions')).toHaveLength(1);
  });

  it('parses the management children page with narrow follow-up metadata', async () => {
    const child = {
      ...listItem,
      followUp: { sourceJobCardId: 'source-1' },
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [child], total: 1, limit: 100, offset: 0,
    })));
    await expect(listFollowUps('source-1', { limit: 100, offset: 0 })).resolves.toMatchObject({
      items: [{ id: 'job-1', followUp: { sourceJobCardId: 'source-1' } }], total: 1,
    });
  });
});

describe('OVR-1 overdue snapshot transport', () => {
  it('parses the derived overdue snapshot when the server sends it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...listItem, overdueSince: '2026-07-13T21:00:00.000Z', latenessSeconds: 54_000 }],
      total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards({ overdue: true })).resolves.toMatchObject({
      items: [{ overdueSince: '2026-07-13T21:00:00.000Z', latenessSeconds: 54_000 }],
    });
  });

  it('accepts a null snapshot without inventing a lateness value', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...listItem, overdueSince: null, latenessSeconds: null }],
      total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards({ overdue: true })).resolves.toMatchObject({
      items: [{ overdueSince: null, latenessSeconds: null }],
    });
  });

  it('leaves the snapshot absent on a surface that does not evaluate lateness', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [listItem], total: 1, limit: 25, offset: 0,
    })));
    const page = await listJobCards({});
    expect(page.items[0]).not.toHaveProperty('overdueSince');
    expect(page.items[0]).not.toHaveProperty('latenessSeconds');
  });

  it('rejects a fractional lateness instead of silently rounding it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...listItem, latenessSeconds: 1.5 }], total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards({})).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('rejects a non-canonical overdue instant', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...listItem, overdueSince: '2026-07-13T21:00:00Z' }], total: 1, limit: 25, offset: 0,
    })));
    await expect(listJobCards({})).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

describe('OVR-5a overdue incident history ending transport', () => {
  const historyItem = {
    id: 'incident-1',
    delayType: 'LATE_SUBMISSION',
    episodeNo: 2,
    scheduleRevisionNo: 3,
    deadlineAt: '2026-11-20T09:00:00.000Z',
    breachedAt: '2026-11-20T10:00:00.000Z',
    accountableRole: 'STAFF',
    accountableSource: 'ASSIGNMENT_AT_BREACH',
    accountableUser: related('s1', 'Ayşe Personel'),
    source: 'MUTATION',
    recordedAt: '2026-11-20T10:00:01.000Z',
    recoveredAt: null,
    recoveryActor: null,
    endedAt: '2026-11-21T08:30:00.000Z',
    endedBy: { id: 'm1', name: 'Dr. Mert Yönetici' },
    endReason: 'DEADLINE_EXTENDED',
    endNote: 'Müşteri yeni tarihi onayladı',
    endedByScheduleRevisionNo: 4,
    endedDurationSeconds: 81_000,
    totalDelaySeconds: null,
    manualReminderSentAt: '2026-11-21T08:00:00.000Z',
    manualReminderCount: 1,
    postReminderDelaySeconds: null,
  };

  it('accepts the ended-row fields next to the untouched breach evidence', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [historyItem], total: 1, limit: 25, offset: 0,
    })));
    await expect(listOverdueIncidents('job-1')).resolves.toEqual({
      items: [historyItem], total: 1, limit: 25, offset: 0,
    });
  });

  it('accepts recovered rows that carry the ending fields as explicit nulls', async () => {
    const recovered = {
      ...historyItem,
      recoveredAt: '2026-11-21T09:00:00.000Z',
      recoveryActor: related('s1', 'Ayşe Personel'),
      endedAt: null,
      endedBy: null,
      endReason: null,
      endNote: null,
      endedByScheduleRevisionNo: null,
      endedDurationSeconds: null,
      totalDelaySeconds: 3600,
      postReminderDelaySeconds: 1800,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [recovered], total: 1, limit: 25, offset: 0,
    })));
    await expect(listOverdueIncidents('job-1')).resolves.toEqual({
      items: [recovered], total: 1, limit: 25, offset: 0,
    });
  });

  it('accepts a card-invalidated ending with no schedule revision', async () => {
    const invalidated = {
      ...historyItem,
      endedBy: { id: 'a1', name: 'Sistem Yöneticisi' },
      endReason: 'CARD_INVALIDATED',
      endNote: null,
      endedByScheduleRevisionNo: null,
      manualReminderSentAt: null,
      manualReminderCount: 0,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [invalidated], total: 1, limit: 25, offset: 0,
    })));
    await expect(listOverdueIncidents('job-1')).resolves.toEqual({
      items: [invalidated], total: 1, limit: 25, offset: 0,
    });
  });

  it('still rejects unknown keys and unknown end reasons on an incident row', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...historyItem, rawEndNote: 'gizli' }], total: 1, limit: 25, offset: 0,
    })));
    await expect(listOverdueIncidents('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({
      items: [{ ...historyItem, endReason: 'MANUAL' }], total: 1, limit: 25, offset: 0,
    })));
    await expect(listOverdueIncidents('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});


it('parses Sale activity quantities with the integer detail contract', async () => {
  const activity = {
    id: 'sale-audit', jobCardId: 'sale', eventType: 'SALE_ITEM_UPDATED', actor: null,
    createdAt: '2026-10-15T08:00:00.000Z',
    details: { kind: 'SALE_ITEM', operation: 'UPDATED', itemId: 'line',
      productName: 'Bonding liquid', quantity: '2', previousQuantity: '1' },
  };
  const fetch = vi.fn().mockResolvedValue(Response.json({ items: [activity], total: 1, limit: 50, offset: 0 }));
  vi.stubGlobal('fetch', fetch);
  expect((await listActivity('sale')).items[0]?.details).toEqual(activity.details);
  expect(String(fetch.mock.calls[0]?.[0])).toContain('includeSaleCapability=true');
  for (const field of ['quantity', 'previousQuantity']) {
    for (const value of ['0.5', '1.000', '0', '-1', '1000000000', 2]) {
      fetch.mockResolvedValueOnce(Response.json({ items: [{ ...activity, details: { ...activity.details, [field]: value } }], total: 1, limit: 50, offset: 0 }));
      await expect(listActivity('sale')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  }
});

it('parses the SALE-002 S3 sale-delivery activity and rejects drift', async () => {
  const activity = {
    id: 'sale-delivery-audit', jobCardId: 'sale', eventType: 'SALE_DELIVERY_CREATED', actor: null,
    createdAt: '2026-11-23T08:00:00.000Z',
    details: { kind: 'SALE_DELIVERY', deliveryJobCardId: 'delivery-1', assignedTo: 'staff-1',
      scheduledAt: '2026-11-24T07:00:00.000Z', itemCount: 2,
      items: [{ productId: 'p1', quantity: 2 }, { productId: 'p2', quantity: 4 }] },
  };
  const fetch = vi.fn().mockResolvedValue(Response.json({ items: [activity], total: 1, limit: 50, offset: 0 }));
  vi.stubGlobal('fetch', fetch);
  expect((await listActivity('sale')).items[0]?.details).toEqual(activity.details);
  for (const details of [
    { ...activity.details, raw: 'x' },
    { ...activity.details, itemCount: 0 },
    { ...activity.details, items: [{ productId: 'p1', quantity: 0.5 }] },
    { ...activity.details, scheduledAt: 'yarın' },
  ]) {
    fetch.mockResolvedValueOnce(Response.json({ items: [{ ...activity, details }], total: 1, limit: 50, offset: 0 }));
    await expect(listActivity('sale')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  }
});

describe('RESCUE-004/D1 recoveryTiming wire parsing', () => {
  it('parses valid top-level recoveryTiming and preserves absent/legacy payloads', async () => {
    const timing = {
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'VALID' as const,
      scheduledStartPassed: false,
      scheduledEndPassed: null,
    };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json(job))
      .mockResolvedValueOnce(json({ ...job, recoveryTiming: null }))
      .mockResolvedValueOnce(json({ ...job, recoveryTiming: timing })));

    const legacy = await getJobCard('job-1');
    expect('recoveryTiming' in legacy).toBe(false);

    const nulled = await getJobCard('job-1');
    expect(nulled.recoveryTiming).toBeUndefined();

    const withTiming = await getJobCard('job-1');
    expect(withTiming.recoveryTiming).toEqual(timing);
  });

  it('safely maps malformed top-level recoveryTiming to undefined without loosening nested exactObjects', async () => {
    const malformedPayloads = [
      'bad',
      [],
      {},
      { evaluatedAt: '2026-11-26T11:00:00Z', proposalStatus: 'VALID', scheduledStartPassed: false, scheduledEndPassed: false },
      { evaluatedAt: '2026-11-26T11:00:00.000Z', proposalStatus: 'UNKNOWN', scheduledStartPassed: false, scheduledEndPassed: false },
      { evaluatedAt: '2026-11-26T11:00:00.000Z', proposalStatus: 'VALID', scheduledStartPassed: 'false', scheduledEndPassed: false },
      { evaluatedAt: '2026-11-26T11:00:00.000Z', proposalStatus: 'VALID', scheduledStartPassed: false, scheduledEndPassed: 1 },
    ];
    for (const badTiming of malformedPayloads) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ ...job, recoveryTiming: badTiming })));
      const parsed = await getJobCard('job-1');
      expect(parsed.recoveryTiming).toBeUndefined();
    }

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...job,
      workflowContext: { ...workflowContext, unexpectedKey: true },
    })));
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...job,
      assignmentOffer: {
        id: 'offer-1',
        state: 'OPEN',
        openedAt: '2026-11-26T09:00:00.000Z',
        acceptanceDueAt: '2026-11-26T12:00:00.000Z',
        urgentReason: null,
        assignee: related('s1', 'Ayşe'),
        closedAt: null,
        closeReason: null,
        closeText: null,
        suggestedSolution: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
        proposalAcceptedAt: null,
        unexpectedKey: true,
      },
    })));
    await expect(getJobCard('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
