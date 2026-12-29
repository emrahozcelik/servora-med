/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { act } from 'react';
import { openMeetingDrawer } from './helpers/meeting-drawer';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import { ApiError, type CurrentUser, type DeliveryItem } from '../src/services/api';
import type {
  JobCard, JobLifecycleFacts, JobWorkflowContext, LifecycleCommand, MeetingDetails,
} from '../src/jobs/jobs-api';
import { withoutSaleCapability } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

const staffUser: CurrentUser = {
  id: 's1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'a@x',
  role: 'STAFF', mustChangePassword: false, isActive: true, version: 1,
};
const managerUser: CurrentUser = {
  ...staffUser, id: 'm1', name: 'Murat Yönetici', email: 'm@x', role: 'MANAGER',
};
const adminUser: CurrentUser = {
  ...staffUser, id: 'a1', name: 'Aylin Yönetici', email: 'admin@x', role: 'ADMIN',
};

const baseLifecycle: JobLifecycleFacts = {
  createdAt: '2026-11-12T06:00:00.000Z', acceptedAt: null, acceptedBy: null,
  startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
  approvedAt: null, approvedBy: null, approvalNote: null,
  revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
  cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
};

const workflowContext: JobWorkflowContext = {
  allowedCommands: [],
  allowedActions: [],
  startLocationCaptureEnabled: false,
  submitLocationCaptureEnabled: false,
  lifecycle: baseLifecycle,
  submissionReadiness: null,
};

function staffContext(
  status: JobCard['status'],
  lifecycle: Partial<JobLifecycleFacts> = {},
  extras: Partial<JobWorkflowContext> = {},
): JobWorkflowContext {
  const commandsByStatus: Record<JobCard['status'], LifecycleCommand[]> = {
    NEW: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
    ACCEPTED: ['START', 'CANCEL'],
    IN_PROGRESS: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
    REVISION_REQUESTED: ['RESUME', 'CANCEL'],
    WAITING_APPROVAL: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
    COMPLETED: [],
    CANCELLED: [],
  };
  const actionsByStatus: Record<JobCard['status'], JobWorkflowContext['allowedActions']> = {
    NEW: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
    ACCEPTED: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
    IN_PROGRESS: [
      'EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE',
    ],
    REVISION_REQUESTED: [
      'EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE',
    ],
    WAITING_APPROVAL: [
      'WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'VIEW_NOTES',
    ],
    COMPLETED: ['VIEW_MEETING_RESULT', 'VIEW_NOTES'],
    CANCELLED: ['VIEW_MEETING_RESULT', 'VIEW_NOTES'],
  };
  return {
    ...workflowContext,
    ...extras,
    lifecycle: { ...baseLifecycle, ...lifecycle },
    submissionReadiness: extras.submissionReadiness === undefined
      ? (status === 'IN_PROGRESS'
        ? {
          evaluatedAt: '2026-11-12T12:00:00.000Z',
          ready: true,
          items: [
            { code: 'MEETING_TIME_VALID', state: 'met' },
            { code: 'MEETING_OUTCOME_VALID', state: 'met' },
            { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
          ],
        }
        : null)
      : extras.submissionReadiness,
    allowedCommands: extras.allowedCommands ?? commandsByStatus[status],
    allowedActions: extras.allowedActions ?? actionsByStatus[status],
  };
}

const item: DeliveryItem = {
  id: 'i1', organizationId: 'org-1', jobCardId: 'job-1', productId: 'p1',
  deliveryPurpose: 'SAMPLE', deliveredAt: '2026-11-11T10:00:00.000Z', quantity: 2, unit: 'adet',
  productNameSnapshot: 'İmplant Seti', productSkuSnapshot: 'S1', productModelSnapshot: null,
  lotNo: null, serialNo: null, expiryDate: null, deliveryNote: null,
};

function deliveryJob(): JobCard {
  return {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'NEW', version: 2,
    engagementKind: null,
    title: 'ABC Klinik ürün teslimi', description: null, customerId: 'c1', contactId: null,
    assignedTo: 's1', createdBy: 's1', priority: 'normal', dueDate: null,
    scheduledAt: '2026-11-20T09:00:00.000Z',
    scheduledEndsAt: '2026-11-20T09:30:00.000Z',
    assignee: { id: 's1', name: 'Ayşe Personel' }, customer: { id: 'c1', name: 'ABC Klinik' },
    contact: null,
    followUpContext: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    workflowContext: staffContext('NEW', {}, {
      allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
    }),
  };
}

function meetingJob(): JobCard {
  return {
    ...deliveryJob(),
    type: 'SALES_MEETING',
    engagementKind: 'SALES_MEETING',
    status: 'IN_PROGRESS',
    version: 3,
    title: 'Satış görüşmesi detayı',
    dueDate: '2026-11-20',
    workflowContext: staffContext('IN_PROGRESS', {
      startedAt: '2026-11-12T09:00:00.000Z',
    }),
  };
}

function generalTask(): JobCard {
  return {
    ...deliveryJob(),
    type: 'GENERAL_TASK',
    engagementKind: null,
    status: 'NEW',
    version: 2,
    title: 'Teklif dönüşünü takip et',
    description: 'Doktorun kararını öğren ve sonucu karta yaz.',
    scheduledAt: null,
    scheduledEndsAt: null,
    workflowContext: staffContext('NEW', {}, {
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
    }),
  };
}

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };
const customerPayload = {
  id: 'c1', organizationId: 'org-1', name: 'ABC Klinik', customerType: 'clinic',
  taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
  assignedStaffUserId: null, status: 'active', version: 1, assignedStaffName: null,
  primaryContact: null, contacts: [], hasOperationHistory: false,
  openJobCount: 0, completedJobCount: 0,
};
const meetingDetails: MeetingDetails = {
  jobCardId: 'job-1', meetingAt: '2026-11-12T10:00:00.000Z', outcome: 'POSITIVE',
  meetingSummary: 'Olumlu görüşme', nextFollowUpAt: null, metContactId: null, metContact: null,
  jobCardVersion: 3,
};

function detailUrlMatches(url: string, id: string) {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}`);
}

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

function committedNotice(host: ParentNode) {
  return host.querySelector<HTMLElement>('[data-job-detail-committed-refresh="true"]');
}

class FakeRealtimeEventSource implements RealtimeEventSource {
  private readonly listeners = new Map<string, Set<EventListener>>();

  addEventListener(type: string, listener: EventListener) {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: EventListener) {
    this.listeners.get(type)?.delete(listener);
  }

  close() {}

  emitJobUpdate(id: string) {
    const event = new MessageEvent('servora.change', {
      data: JSON.stringify({
        id,
        type: 'job.updated',
        entity: { type: 'job-card', id: 'job-1' },
        resourceKeys: ['job-detail:job-1'],
        occurredAt: '2026-11-12T10:00:00.000Z',
      }),
    });
    this.listeners.get('servora.change')?.forEach((listener) => listener(event));
  }
}

describe('JobDetail committed mutation with a failed canonical read', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function renderScreen(
    card: JobCard,
    source: FakeRealtimeEventSource,
    fetch: ReturnType<typeof vi.fn>,
    user: CurrentUser = staffUser,
    onRevalidate?: () => void,
    onChanged: () => void = () => {},
  ) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen onRevalidate={onRevalidate} jobId={card.id} user={user} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    if (card.type === 'SALES_MEETING') await act(async () => vi.dynamicImportSettled());
  }

  async function settle() {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  /**
   * Shared routing for the detail screens. `onDetailGet` receives the 1-based
   * detail GET ordinal, so each test can fail only its post-mutation read.
   */
  function detailFetch(
    card: JobCard,
    onDetailGet: (ordinal: number) => Promise<Response> | Response,
    patches: Array<{ url: string; body: Record<string, unknown> }> = [],
  ) {
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/meeting-details') && method === 'PATCH') {
        return Response.json({ ...meetingDetails, jobCardVersion: card.version + 1 });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: card.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/api/staff?')) return Response.json([]);
      if (url.endsWith(`/api/job-cards/${card.id}`) && method === 'PATCH') {
        patches.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
        return Response.json({ ...card, version: card.version + 1 });
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        return onDetailGet(detailGets);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    return { fetch, detailGets: () => detailGets, patches };
  }

  it('saveJobPatch (page): shows a committed notice and closes the editor', async () => {
    const card = meetingJob();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Görüşme bilgileri güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(notice?.textContent).toContain('Gösterilen bilgiler eski olabilir');
    expect(buttonByName(notice!, 'Güncel durumu yenile')).not.toBeNull();
    expect(host.querySelector('#meeting-edit-title')).toBeNull();
    expect(host.textContent).not.toContain('İş güncellenemedi.');
    expect(document.activeElement).toBe(notice);
    // A committed receipt never retries the mutation by itself.
    expect(patches).toHaveLength(1);
    expect(detailGets()).toBe(2);
  });

  it('saveJobPatch (errorOwner form): notice replaces the inline form error and owns focus', async () => {
    const card = generalTask();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('Görev bilgileri güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.querySelector('form.task-form')).toBeNull();
    expect(host.querySelector('.detail-feedback-error')).toBeNull();
    expect(host.querySelector('.general-task-edit-form')).toBeNull();
    expect(host.textContent).not.toContain('Görev güncellenemedi.');
    expect(document.activeElement).toBe(notice);
  });

  it('schedule save: shows the action-specific committed notice without an inline failure', async () => {
    const card = deliveryJob();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Planlanan zamanı kaydet')?.click();
      await settle();
    });

    expect(patches).toHaveLength(1);
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('Planlanan zaman güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Planlanan zaman kaydedilemedi.');
    expect(document.activeElement).toBe(notice);
    // The success path keeps the schedule editor open; the stale path does too.
    expect(host.querySelector('form #job-scheduled-at')).not.toBeNull();
  });

  it('past-start acknowledgement retry clears the old form error and focuses the notice', async () => {
    const card = deliveryJob();
    const scheduled: JobCard = { ...card, version: card.version + 1 };
    let patches = 0;
    let detailGets = 0;
    const patchBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${card.id}`) && method === 'PATCH') {
        patches += 1;
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchBodies.push(body);
        if (patches === 1) {
          return Response.json({
            error: 'Başlangıç saati geçti. Kaydetmek için müşteri onayı gerekiyor.',
            code: 'PAST_START_ACKNOWLEDGEMENT_REQUIRED',
          }, { status: 409 });
        }
        return Response.json(scheduled);
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch, managerUser);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    const saveButton = buttonByName(host, 'Planlanan zamanı kaydet') as HTMLButtonElement;
    await act(async () => {
      saveButton.focus();
      saveButton.click();
      await settle();
    });

    expect(patches).toBe(1);
    expect(host.textContent).toContain('Kaydetmek için müşteri onayı gerekiyor.');
    const drawer = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(drawer).not.toBeNull();
    const reasonCode = drawer.querySelector<HTMLSelectElement>('#past-start-ack-code')!;
    const reasonText = drawer.querySelector<HTMLTextAreaElement>('#past-start-ack-text')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
        ?.set?.call(reasonCode, 'CUSTOMER_WAITING');
      reasonCode.dispatchEvent(new Event('change', { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reasonText, 'Müşteri güncel durumu onayladı.');
      reasonText.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(drawer, 'Onayla ve devam et')?.click();
      await settle();
    });

    expect(patches).toBe(2);
    expect(patchBodies[0]!.pastStartAcknowledgement).toBeUndefined();
    expect(patchBodies[1]!.pastStartAcknowledgement).toEqual({
      code: 'CUSTOMER_WAITING',
      text: 'Müşteri güncel durumu onayladı.',
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).not.toContain('Kaydetmek için müşteri onayı gerekiyor.');
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('Planlanan zaman güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(document.activeElement).toBe(notice);
  });

  it('a location-difference submit keeps the approval receipt in the stale heading', async () => {
    const base = deliveryJob();
    const card: JobCard = {
      ...base,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-11-12T09:00:00.000Z',
      }, {
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
        submissionReadiness: null,
      }),
    };
    const submitted: JobCard = {
      ...card,
      status: 'WAITING_APPROVAL',
      version: card.version + 1,
      workflowContext: staffContext('WAITING_APPROVAL', {
        submittedAt: '2026-11-12T10:30:00.000Z',
        submittedBy: { id: staffUser.id, name: staffUser.name },
      }),
      submitLocationComparison: { outcome: 'DIFFERENT', distanceMeters: 1_250 },
    };
    let submits = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith(`/api/job-cards/${card.id}/submit-for-approval`) && method === 'POST') {
        submits += 1;
        if (submits === 1) throw new TypeError('network');
        return Response.json(submitted);
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) throw new TypeError('network');
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görüşme tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      (dialog.querySelector('form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(submits).toBe(1);
    const retryDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => {
      buttonByName(retryDialog, 'Özgün isteği tekrar dene')?.click();
      await settle();
    });

    expect(submits).toBe(2);
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('İş yönetici kontrolüne gönderildi.');
    expect(notice?.textContent).toContain('fark tespit edildi');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(notice?.textContent?.startsWith('İş yönetici kontrolüne gönderildi.')).toBe(true);
    expect(document.activeElement).toBe(notice);
  });

  it('lifecycle dialog command: retained retry commits, closes the dialog and shows the notice', async () => {
    const card = deliveryJob();
    const cancelled: JobCard = {
      ...card,
      status: 'CANCELLED',
      version: card.version + 1,
      workflowContext: staffContext('CANCELLED', {
        cancelledAt: '2026-11-12T12:00:00.000Z',
        cancelReason: 'Müşteri vazgeçti',
        cancelledFromStatus: 'NEW',
      }, { allowedActions: [] }),
    };
    const cancelBodies: Array<Record<string, unknown>> = [];
    let cancelCalls = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${card.id}/cancel`) && method === 'POST') {
        cancelCalls += 1;
        cancelBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (cancelCalls === 1) throw new TypeError('network');
        return Response.json(cancelled);
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) throw new TypeError('network');
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Müşteri vazgeçti');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'İşi iptal et')?.click();
      await settle();
    });

    // The ambiguous transport loss keeps the frozen attempt for an identical retry.
    expect(cancelCalls).toBe(1);
    const retryDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(buttonByName(retryDialog, 'Özgün isteği tekrar dene')).not.toBeNull();
    await act(async () => {
      buttonByName(retryDialog, 'Özgün isteği tekrar dene')?.click();
      await settle();
    });

    expect(cancelCalls).toBe(2);
    expect(cancelBodies[1]!.clientActionId).toBe(cancelBodies[0]!.clientActionId);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('İş iptal edildi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('İşlem tamamlanamadı');
    expect(document.activeElement).toBe(notice);
    expect(detailGets).toBe(2);
  });

  function meetingSessionFixture() {
    const card = meetingJob();
    const source = new FakeRealtimeEventSource();
    const writes: Array<Record<string, unknown>> = [];
    let canonical = card;
    let canonicalMeeting = meetingDetails;
    let accessLost = false;
    let submits = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url === '/api/customers/c1') return Response.json(customerPayload);
      if (url === '/api/customers/c1/enrichment') return Response.json({ canEnrich: false, canCreateContact: false });
      if (url.includes('/submit-for-approval')) { submits += 1; throw new Error('Unexpected submit'); }
      if (url.includes('/meeting-details') && method === 'PATCH') {
        writes.push(JSON.parse(String(init?.body)));
        if (writes.length === 1) throw new TypeError('meeting response lost');
        canonical = { ...canonical, version: canonical.version + 1 };
        canonicalMeeting = { ...canonicalMeeting, meetingSummary: 'Yerel görüşme taslağı', jobCardVersion: canonical.version };
        return Response.json(canonicalMeeting);
      }
      if (url.includes('/meeting-details')) return Response.json(canonicalMeeting);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        if (accessLost) return Response.json({ code: 'JOB_CARD_NOT_FOUND', error: 'İş bulunamadı.' }, { status: 404 });
        return Response.json(canonical);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    return {
      card, source, fetch, writes, submitCount: () => submits,
      goReadOnly() {
        canonical = { ...card, version: card.version + 1, status: 'WAITING_APPROVAL',
          workflowContext: staffContext('WAITING_APPROVAL', {}, {
            allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES'],
          }) };
        canonicalMeeting = { ...meetingDetails, jobCardVersion: canonical.version };
      },
      revokeAccess() { accessLost = true; },
    };
  }

  async function enterLocalMeetingDraft() {
    await openMeetingDrawer(host);
    const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(summary, 'Yerel görüşme taslağı');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  async function closeMeetingDrawer() {
    await act(async () => host.querySelector<HTMLButtonElement>('.form-drawer button[aria-label="Formu kapat"]')!.click());
  }

  it('locks submit and other lifecycle commands after closing an unknown meeting write until the exact replay settles', async () => {
    const fixture = meetingSessionFixture();
    await renderScreen(fixture.card, fixture.source, fixture.fetch);
    await enterLocalMeetingDraft();
    await act(async () => buttonByName(host, 'Görüşme sonucunu kaydet')!.click());
    await settle();
    await closeMeetingDrawer();

    expect(host.querySelector('.meeting-result-unknown')?.textContent).toContain('Görüşme kaydının sonucu doğrulanamadı.');
    const submit = buttonByName(host, 'Kontrole gönder')!;
    expect(submit).toHaveProperty('disabled', true);
    expect(buttonByName(host, 'İşi iptal et')).toHaveProperty('disabled', true);
    await act(async () => submit.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.submitCount()).toBe(0);

    await act(async () => buttonByName(host, 'Kaydı incele')!.click());
    await act(async () => buttonByName(host, 'Özgün isteği tekrar dene')!.click());
    await settle();
    expect(fixture.writes).toHaveLength(2);
    expect(fixture.writes[1]).toEqual(fixture.writes[0]);
    expect(host.querySelector('.meeting-result-unknown')).toBeNull();
    expect(host.textContent).toContain('Görüşme sonucu kaydedildi.');
    expect(buttonByName(host, 'Kontrole gönder')).toHaveProperty('disabled', false);
  });

  it.each(['read-only', 'access-lost'] as const)(
    'handles the %s canonical read without confusing it with the unknown meeting write',
    async (mode) => {
      const fixture = meetingSessionFixture();
      await renderScreen(fixture.card, fixture.source, fixture.fetch);
      await enterLocalMeetingDraft();
      await act(async () => buttonByName(host, 'Görüşme sonucunu kaydet')!.click());
      await settle();
      await closeMeetingDrawer();
      if (mode === 'read-only') fixture.goReadOnly();
      else fixture.revokeAccess();
      await act(async () => fixture.source.emitJobUpdate('1'));
      await settle();
      expect(fixture.writes).toHaveLength(1);
      expect(host.textContent).not.toContain('Yerel görüşme taslağı');
      expect(host.querySelector('#meeting-summary')).toBeNull();
      if (mode === 'access-lost') {
        expect(host.textContent).toContain('İş bulunamadı.');
        expect(buttonByName(host, 'Özgün isteği tekrar dene')).toBeNull();
        expect(host.querySelector('.meeting-result-unknown')).toBeNull();
      } else {
        expect(buttonByName(host, 'Kaydı incele')).toBeNull();
        expect(host.querySelectorAll('.meeting-result-unknown')).toHaveLength(1);
        await act(async () => buttonByName(host, 'Özgün isteği tekrar dene')!.click());
        await settle();
        expect(fixture.writes).toHaveLength(2);
        expect(fixture.writes[1]).toEqual(fixture.writes[0]);
        expect(host.querySelector('.meeting-result-unknown')).toBeNull();
      }
    },
  );

  it('shows an unsaved meeting draft on the page, blocks submit until it is resolved, then clears the notices on discard', async () => {
    const fixture = meetingSessionFixture();
    await renderScreen(fixture.card, fixture.source, fixture.fetch);
    await enterLocalMeetingDraft();
    await closeMeetingDrawer();

    expect(host.querySelector('.meeting-draft-status')?.textContent).toBe('Kaydedilmemiş değişiklikler var.');
    expect(host.querySelector('.meeting-details .meeting-result-more')?.textContent).toContain(meetingDetails.meetingSummary);
    expect(host.textContent).not.toContain('Yerel görüşme taslağı');
    // VISIT-SUBMIT-001: an unsaved draft no longer reaches the submit dialog.
    const submit = buttonByName(host, 'Kontrole gönder')!;
    expect(submit).toHaveProperty('disabled', true);
    expect(submit.getAttribute('aria-describedby')).toBe('submit-gate-reason');
    expect(document.getElementById('submit-gate-reason')?.textContent)
      .toBe('Kaydedilmemiş görüşme değişiklikleri var. Kontrole göndermeden önce kaydedin.');
    await act(async () => submit.click());
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => buttonByName(host, 'Düzenlemeye devam et')!.click());
    expect(host.querySelector('#meeting-summary')).toHaveProperty('value', 'Yerel görüşme taslağı');
    await act(async () => buttonByName(host.querySelector('.form-drawer')!, 'Vazgeç')!.click());

    expect(host.querySelector('.meeting-draft-status')).toBeNull();
    expect(buttonByName(host, 'Düzenlemeye devam et')).toBeNull();
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.submitCount()).toBe(0);
    await act(async () => buttonByName(host, 'Kontrole gönder')!.click());
    expect(host.querySelector('[role="dialog"]')?.textContent).not.toContain('Kaydedilmemiş görüşme değişiklikleri var.');
  });

  describe('VISIT-SUBMIT-001 C: unsaved meeting input asks before the page unloads', () => {
    function unloadPrevented() {
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      return unload.defaultPrevented;
    }

    it('protects a dirty draft and releases it on discard', async () => {
      const fixture = meetingSessionFixture();
      await renderScreen(fixture.card, fixture.source, fixture.fetch);
      expect(unloadPrevented()).toBe(false);
      await enterLocalMeetingDraft();
      expect(unloadPrevented()).toBe(true);
      await closeMeetingDrawer();
      expect(unloadPrevented()).toBe(true);
      await act(async () => buttonByName(host, 'Düzenlemeye devam et')!.click());
      await act(async () => buttonByName(host.querySelector('.form-drawer')!, 'Vazgeç')!.click());
      expect(host.querySelector('.meeting-draft-status')).toBeNull();
      expect(unloadPrevented()).toBe(false);
      expect(fixture.writes).toHaveLength(0);
    });

    it('keeps protecting an unconfirmed save until its exact replay settles', async () => {
      const fixture = meetingSessionFixture();
      await renderScreen(fixture.card, fixture.source, fixture.fetch);
      await enterLocalMeetingDraft();
      await act(async () => buttonByName(host, 'Görüşme sonucunu kaydet')!.click());
      await settle();
      await closeMeetingDrawer();
      expect(host.querySelector('.meeting-result-unknown')).not.toBeNull();
      expect(unloadPrevented()).toBe(true);
      await act(async () => buttonByName(host, 'Kaydı incele')!.click());
      await act(async () => buttonByName(host, 'Özgün isteği tekrar dene')!.click());
      await settle();
      expect(host.textContent).toContain('Görüşme sonucu kaydedildi.');
      expect(fixture.writes).toHaveLength(2);
      expect(unloadPrevented()).toBe(false);
    });

    it('releases the guard when the screen unmounts', async () => {
      const fixture = meetingSessionFixture();
      await renderScreen(fixture.card, fixture.source, fixture.fetch);
      await enterLocalMeetingDraft();
      expect(unloadPrevented()).toBe(true);
      await act(async () => root.unmount());
      expect(unloadPrevented()).toBe(false);
    });
  });

  it('saveMeeting: a failed read after a version conflict retries only the read and preserves the draft', async () => {
    const card = meetingJob();
    const calls: Array<Record<string, unknown>> = [];
    let gets = 0;
    let version = card.version;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url === '/api/customers/c1') return Response.json(customerPayload);
      if (url === '/api/customers/c1/enrichment') return Response.json({ canEnrich: false, canCreateContact: false });
      if (url.includes('/meeting-details') && method === 'PATCH') {
        calls.push(JSON.parse(String(init?.body)));
        if (calls.length === 1) {
          version += 1;
          return Response.json({ error: 'Kart güncellendi', code: 'VERSION_CONFLICT' }, { status: 409 });
        }
        version += 1;
        return Response.json({ ...meetingDetails, meetingSummary: 'Yerel taslak', outcome: 'NO_DECISION', jobCardVersion: version });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: version,
          outcome: version > card.version ? 'NO_DECISION' : meetingDetails.outcome,
          meetingSummary: version > card.version ? 'Sunucu özeti' : meetingDetails.meetingSummary });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        gets += 1;
        if (gets === 2 || gets === 3) throw new TypeError('network unavailable for GET');
        return Response.json({ ...card, version });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);
    await openMeetingDrawer(host);
    const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(summary, 'Yerel taslak');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => buttonByName(host, 'Görüşme sonucunu kaydet')?.click());
    await settle();
    expect(calls).toHaveLength(1);
    expect((host.querySelector('#meeting-summary') as HTMLTextAreaElement).value).toBe('Yerel taslak');
    expect(gets).toBe(2);
    expect(host.querySelector('[data-original-retry]')).toBeNull();
    expect(host.querySelector('form.meeting-result-form fieldset')).toHaveProperty('disabled', true);
    const notice = committedNotice(host);
    expect(notice?.textContent).toContain('Görüşme taslağınız korundu.');
    expect(document.activeElement).toBe(notice);
    expect(notice?.closest('[role="dialog"]')).toBeTruthy();

    await act(async () => buttonByName(notice!, 'Güncel durumu yenile')?.click());
    await settle();
    expect(calls).toHaveLength(1);
    expect(gets).toBe(3);
    expect(summary.value).toBe('Yerel taslak');
    expect(committedNotice(host)).toBe(notice);
    expect(host.querySelector('[data-original-retry]')).toBeNull();

    await act(async () => buttonByName(notice!, 'Güncel durumu yenile')?.click());
    await settle();
    expect(calls).toHaveLength(1);
    expect(gets).toBe(4);
    expect(committedNotice(host)).toBeNull();
    expect(summary.value).toBe('Yerel taslak');
    expect(host.querySelector('.meeting-details details')?.textContent).toContain('Sunucu özeti');
    expect(host.querySelector('#meeting-outcome')).toHaveProperty('value', 'NO_DECISION');
    expect(host.querySelector('form.meeting-result-form fieldset')).toHaveProperty('disabled', false);

    await act(async () => buttonByName(host, 'Görüşme sonucunu kaydet')?.click());
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ expectedVersion: card.version + 1, meetingSummary: 'Yerel taslak', outcome: 'NO_DECISION' });
    expect(calls[1]?.clientActionId).not.toBe(calls[0]?.clientActionId);
  });

  it('saveMeeting: puts the stale receipt on the page and locks the drawer entry', async () => {
    const card = meetingJob();
    let meetingPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url === '/api/customers/c1') return Response.json(customerPayload);
      if (url === '/api/customers/c1/enrichment') {
        return Response.json({ canEnrich: false, canCreateContact: false });
      }
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/meeting-details') && method === 'PATCH') {
        meetingPatches += 1;
        return Response.json({ ...meetingDetails, jobCardVersion: card.version + 1 });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: card.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    // The contact request is satisfied, so the section has no unrelated alert.
    expect(host.querySelectorAll('.meeting-details [role="alert"]')).toHaveLength(0);
    await openMeetingDrawer(host);
    const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(summary, 'Güncel görüşme özeti');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Görüşme sonucunu kaydet')?.click();
      await settle();
    });

    expect(meetingPatches).toBe(1);
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Görüşme sonucu kaydedildi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Görüşme sonucu kaydedilemedi.');
    expect(document.activeElement).toBe(notice);
    // The page notice owns this receipt, so the meeting section skips its own
    // success note: the result is announced in exactly one status region.
    expect(host.querySelector('.meeting-details > .detail-feedback')).toBeNull();
    expect(Array.from(host.querySelectorAll('[role="status"]'))
      .filter((region) => region.textContent?.includes('Görüşme sonucu kaydedildi.'))).toHaveLength(1);
    expect(styles).not.toMatch(/\.meeting-details > \.detail-feedback \{[^}]*display: none/);

    // A committed write dismisses the form. Only a canonical read unlocks the entry.
    expect(host.querySelector('.meeting-result-form')).toBeNull();
    expect(buttonByName(host, 'Görüşme sonucunu düzenle')).toHaveProperty('disabled', true);
    expect(host.querySelectorAll('.meeting-details [role="alert"]')).toHaveLength(0);
    expect(host.textContent).not.toContain('İlgili kişiler yüklenemedi');

    await act(async () => {
      buttonByName(notice!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    expect(committedNotice(host)).toBeNull();
    await openMeetingDrawer(host);
    const enabledSave = buttonByName(host, 'Görüşme sonucunu kaydet') as HTMLButtonElement;
    expect(enabledSave).not.toBeNull();
    expect(enabledSave.disabled).toBe(false);

    // A later local validation error in the section stays visible and is the
    // only section alert: the exact summary bound owns the message.
    const reloadedSummary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reloadedSummary, 'x'.repeat(4001));
      reloadedSummary.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Görüşme sonucunu kaydet')?.click();
      await settle();
    });
    expect(meetingPatches).toBe(1);
    const alerts = host.querySelectorAll<HTMLElement>('.meeting-details [role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.textContent).toBe('Görüşme sonucunu kaydetmeden önce işaretli alanı düzeltin.');
    expect(host.querySelector('.meeting-details #meeting-summary-error')?.textContent)
      .toBe('Görüşme özeti en fazla 4.000 karakter olabilir.');
    expect(host.textContent).not.toContain('İlgili kişiler yüklenemedi');
    expect(host.querySelector('.meeting-result-drawer .detail-feedback')?.textContent)
      .toContain('Görüşme sonucunu kaydetmeden önce işaretli alanı düzeltin.');
  });

  it.each([2, 3])('revalidates identity on a committed read 401 at GET %i without repeating the patch', async ordinal401 => {
    const card = meetingJob();
    const revalidate = vi.fn();
    const { fetch, patches } = detailFetch(card, ordinal => {
      if (ordinal === ordinal401) return Response.json({ error: 'Expired', code: 'UNAUTHORIZED' }, { status: 401 });
      if (ordinal === 2) return Response.json({}, { status: 503 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch, staffUser, revalidate);
    await act(async () => { buttonByName(host, 'Görüşmeyi düzenle')!.click(); });
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.task-form')!.requestSubmit();
      await settle();
    });
    if (ordinal401 === 3) await act(async () => {
      buttonByName(host, 'Güncel durumu yenile')!.click();
      await settle();
    });
    expect(patches).toHaveLength(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('Oturum doğrulanamadı');
    expect(host.textContent).not.toContain(card.title);
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it('saveJobPatch (page): a 403 on the post-commit read ends in the access-lost state, not a mutation failure', async () => {
    const card = meetingJob();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('Görüşme bilgileri güncellendi.');
    expect(host.textContent).not.toContain('İş güncellenemedi.');
    expect(host.textContent).not.toContain('Güncel kayıt henüz yüklenemedi.');
    // The stale record must not stay on screen and the mutation is not retried.
    expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
    expect(host.querySelector('[data-job-decision-panel="true"]')).toBeNull();
    expect(host.querySelector('#meeting-edit-title')).toBeNull();
    expect(buttonByName(host, 'Tekrar dene')).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it('saveJobPatch (errorOwner form): a 404 on the post-commit read never reaches the form as a field error', async () => {
    const card = generalTask();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'İş bulunamadı.', code: 'NOT_FOUND' }, { status: 404 });
      return Response.json(card);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.querySelector('.general-task-edit-form')).toBeNull();
    expect(host.querySelector('form.task-form')).toBeNull();
    expect(host.textContent).not.toContain('İş bulunamadı.');
    expect(host.textContent).not.toContain('İş güncellenemedi.');
  });

  it('lifecycle dialog command: a 403 on the post-commit read ends in the access-lost state', async () => {
    const card = deliveryJob();
    const cancelled: JobCard = {
      ...card,
      status: 'CANCELLED',
      version: card.version + 1,
      workflowContext: staffContext('CANCELLED', {
        cancelledAt: '2026-11-12T12:00:00.000Z',
        cancelReason: 'Müşteri vazgeçti',
        cancelledFromStatus: 'NEW',
      }, { allowedActions: [] }),
    };
    let cancelCalls = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${card.id}/cancel`) && method === 'POST') {
        cancelCalls += 1;
        if (cancelCalls === 1) throw new TypeError('network');
        return Response.json(cancelled);
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Müşteri vazgeçti');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'İşi iptal et')?.click();
      await settle();
    });
    const retryDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => {
      buttonByName(retryDialog, 'Özgün isteği tekrar dene')?.click();
      await settle();
    });

    // The exact retained attempt was replayed once; the failed read never
    // re-sends it and never renders the old record as a live one.
    expect(cancelCalls).toBe(2);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('İş iptal edildi.');
    expect(host.textContent).not.toContain('İşlem tamamlanamadı');
    expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
  });

  it('saveMeeting: a 404 on the post-commit read ends in the access-lost state without a section error', async () => {
    const card = meetingJob();
    let meetingPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/meeting-details') && method === 'PATCH') {
        meetingPatches += 1;
        return Response.json({ ...meetingDetails, jobCardVersion: card.version + 1 });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: card.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) return Response.json({ error: 'İş bulunamadı.', code: 'NOT_FOUND' }, { status: 404 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await openMeetingDrawer(host);
    const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(summary, 'Güncel görüşme özeti');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Görüşme sonucunu kaydet')?.click();
      await settle();
    });

    expect(meetingPatches).toBe(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('Görüşme sonucu kaydedildi.');
    expect(host.textContent).not.toContain('Görüşme sonucu kaydedilemedi.');
    expect(host.querySelector('.meeting-details')).toBeNull();
  });

  it('a 403 on the post-commit realtime drain ends in the access-lost state', async () => {
    const card = generalTask();
    const source = new FakeRealtimeEventSource();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) {
        // The invalidation arrives while the canonical read is in flight, so
        // the drain owns the next post-commit read.
        source.emitJobUpdate('1');
        return Response.json(card);
      }
      if (ordinal === 3) {
        return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
      }
      return Response.json(card);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    expect(detailGets()).toBe(3);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('Görev bilgileri güncellendi.');
    expect(host.textContent).not.toContain('Güncel kayıt henüz yüklenemedi.');
    // The stale record is never left on screen and nothing is retried.
    expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
    expect(buttonByName(host, 'Tekrar dene')).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it('a 404 on the post-commit realtime drain keeps the committed access-lost message', async () => {
    const card = generalTask();
    const source = new FakeRealtimeEventSource();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) {
        source.emitJobUpdate('1');
        return Response.json(card);
      }
      if (ordinal === 3) {
        return Response.json({ error: 'İş bulunamadı.', code: 'NOT_FOUND' }, { status: 404 });
      }
      return Response.json(card);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('İş bulunamadı.');
    expect(host.textContent).not.toContain('Güncel kayıt henüz yüklenemedi.');
  });

  it('an access-lost read after a committed lifecycle retry clears the retained attempt and dialog', async () => {
    const card = deliveryJob();
    const cancelled: JobCard = {
      ...card,
      status: 'CANCELLED',
      version: card.version + 1,
      workflowContext: staffContext('CANCELLED', {
        cancelledAt: '2026-11-12T12:00:00.000Z',
        cancelReason: 'Müşteri vazgeçti',
        cancelledFromStatus: 'NEW',
      }, { allowedActions: [] }),
    };
    const source = new FakeRealtimeEventSource();
    let cancelCalls = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${card.id}/cancel`) && method === 'POST') {
        cancelCalls += 1;
        if (cancelCalls === 1) throw new TypeError('network');
        return Response.json(cancelled);
      }
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) {
          return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
        }
        return Response.json(detailGets === 1 ? card : cancelled);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Müşteri vazgeçti');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'İşi iptal et')?.click();
      await settle();
    });
    const retryDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => {
      buttonByName(retryDialog, 'Özgün isteği tekrar dene')?.click();
      await settle();
    });

    // The exact retained attempt was replayed once; the lost read closes it.
    expect(cancelCalls).toBe(2);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(buttonByName(host, 'Özgün isteği tekrar dene')).toBeNull();
    expect(host.querySelector('[data-original-retry]')).toBeNull();
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');

    // A later successful realtime read cannot resurrect the dialog or the
    // retained "retry the original request" control.
    await act(async () => {
      source.emitJobUpdate('2');
      await settle();
    });
    expect(cancelCalls).toBe(2);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(buttonByName(host, 'Özgün isteği tekrar dene')).toBeNull();
    expect(host.querySelector('[data-original-retry]')).toBeNull();
    expect(host.textContent).not.toContain('İşlem tamamlanamadı');
  });

  it('the committed-stale notice locks invalidation and early-start actions', async () => {
    const card: JobCard = {
      ...deliveryJob(),
      scheduledAt: '2999-01-01T09:00:00.000Z',
      scheduledEndsAt: '2999-01-01T09:30:00.000Z',
    };
    const newest: JobCard = { ...card, version: card.version + 1 };
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 1) return Response.json(card);
      if (ordinal === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(newest);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch, adminUser);

    // Open both surfaces before the save so their disabled state is visible.
    await act(async () => {
      buttonByName(host, 'Geçersiz olarak işaretle')?.click();
      await Promise.resolve();
    });
    const reasonSelect = host.querySelector<HTMLSelectElement>('#job-invalidation-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
        ?.set?.call(reasonSelect, 'DUPLICATE');
      reasonSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Erken başlamaya izin ver')?.click();
      await Promise.resolve();
    });
    expect((buttonByName(host, 'Devam et') as HTMLButtonElement).disabled).toBe(false);
    expect((buttonByName(host, 'Erken başlama iznini kaydet') as HTMLButtonElement).disabled).toBe(false);

    // The confirmation's submit is the invalidation dialog's final action.
    await act(async () => {
      buttonByName(host, 'Devam et')?.click();
      await Promise.resolve();
    });
    const confirmation = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(confirmation).not.toBeNull();
    expect((buttonByName(confirmation, 'Geçersiz olarak işaretle') as HTMLButtonElement).disabled).toBe(false);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Planlanan zamanı kaydet')?.click();
      await settle();
    });

    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Planlanan zaman güncellendi.');
    expect(patches).toHaveLength(1);
    const invalidationTrigger = buttonByName(host, 'Formu kapat') as HTMLButtonElement;
    expect(invalidationTrigger).not.toBeNull();
    expect(invalidationTrigger.disabled).toBe(true);
    expect((buttonByName(host, 'Devam et') as HTMLButtonElement).disabled).toBe(true);
    const staleConfirm = buttonByName(
      host.querySelector<HTMLElement>('[role="dialog"]')!, 'Geçersiz olarak işaretle',
    ) as HTMLButtonElement;
    expect(staleConfirm).not.toBeNull();
    expect(staleConfirm.disabled).toBe(true);
    const reveal = buttonByName(host, 'Erken başlamaya izin ver') as HTMLButtonElement;
    expect(reveal).not.toBeNull();
    expect(reveal.disabled).toBe(true);
    expect((buttonByName(host, 'Erken başlama iznini kaydet') as HTMLButtonElement).disabled).toBe(true);

    await act(async () => {
      buttonByName(notice!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('Planlanan zaman güncellendi.');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect((buttonByName(host, 'Geçersiz olarak işaretle') as HTMLButtonElement).disabled).toBe(false);
    const unlockedReveal = buttonByName(host, 'Erken başlamaya izin ver') as HTMLButtonElement;
    expect(unlockedReveal).not.toBeNull();
    expect(unlockedReveal.disabled).toBe(false);
    expect(patches).toHaveLength(1);
  });

  it('mutation 400 and 403 still fail inline without a committed notice', async () => {
    for (const [status, code, message] of [
      [400, 'VALIDATION_ERROR', 'Görev başlığı geçersiz.'],
      [403, 'FORBIDDEN', 'Bu işlem için yetkiniz bulunmuyor.'],
    ] as const) {
      const card = generalTask();
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
        if (url.includes('/notes?')) return Response.json(emptyPage);
        if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
        if (url.endsWith(`/api/job-cards/${card.id}`) && method === 'PATCH') {
          return Response.json({ error: message, code }, { status });
        }
        if (detailUrlMatches(url, card.id)) return Response.json(card);
        throw new Error(`Unexpected request: ${method} ${url}`);
      });
      const source = new FakeRealtimeEventSource();
      await renderScreen(card, source, fetch);
      await act(async () => {
        buttonByName(host, 'Görevi düzenle')?.click();
        await Promise.resolve();
      });
      await act(async () => {
        (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
        await settle();
      });
      expect(committedNotice(host)).toBeNull();
      expect(host.querySelector('.general-task-edit-form')).not.toBeNull();
      expect(host.querySelector('.general-task-edit-form')?.textContent).toContain(message);
      await act(async () => root.unmount());
      root = createRoot(host);
      host.replaceChildren();
    }
  });

  it('mutation 409 keeps the existing conflict resolution path', async () => {
    const card = generalTask();
    const newer: JobCard = { ...card, version: 4, title: 'Başka işlemle güncellenen görev' };
    let patches = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${card.id}`) && method === 'PATCH') {
        patches += 1;
        return Response.json({ error: 'İş başka bir işlemle güncellendi.', code: 'VERSION_CONFLICT' }, { status: 409 });
      }
      if (detailUrlMatches(url, card.id)) return Response.json(newer);
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);
    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toBe(1);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.');
    expect(host.textContent).toContain('Başka işlemle güncellenen görev');
  });

  it('retry uses the serialized reload, performs no mutation and clears the notice', async () => {
    const card = generalTask();
    const newest: JobCard = { ...card, version: 5, title: 'Yenilemeden sonraki güncel görev' };
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) throw new TypeError('network');
      return Response.json(newest);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(committedNotice(host)).not.toBeNull();
    const patchesBeforeRetry = patches.length;

    await act(async () => {
      buttonByName(committedNotice(host)!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('Yenilemeden sonraki güncel görev');
    expect(patches).toHaveLength(patchesBeforeRetry);
    expect(detailGets()).toBe(3);
  });

  it('a 403 on the notice reload keeps the committed access-lost wording', async () => {
    const card = generalTask();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 1) return Response.json(card);
      if (ordinal === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(committedNotice(host)).not.toBeNull();

    await act(async () => {
      buttonByName(committedNotice(host)!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');
    expect(host.textContent).not.toContain('Bu işe erişiminiz yok.');
    expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
    expect(patches).toHaveLength(1);
  });

  it('an earlier access loss does not mark a later successful save as access-lost', async () => {
    const card = generalTask();
    const restored: JobCard = { ...card, version: card.version + 1, title: 'Erişim geri geldi' };
    const source = new FakeRealtimeEventSource();
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) return Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 });
      return Response.json(restored);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(host.textContent).toContain('İşlem kaydedildi. İşin güncel kaydına artık erişilemiyor.');

    // A realtime update restores the record, then a second save succeeds normally.
    await act(async () => {
      source.emitJobUpdate('2');
      await settle();
    });
    expect(host.textContent).toContain('Erişim geri geldi');
    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(2);
    expect(committedNotice(host)).toBeNull();
    expect(host.querySelector('[data-job-detail="true"]')).not.toBeNull();
    expect(host.textContent).not.toContain('İşin güncel kaydına artık erişilemiyor.');
  });

  it('a failed retry keeps the committed notice as the only status region', async () => {
    const card = generalTask();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 1) return Response.json(card);
      if (ordinal === 2) throw new TypeError('network');
      return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(committedNotice(host)).not.toBeNull();

    await act(async () => {
      buttonByName(committedNotice(host)!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(patches).toHaveLength(1);
  });

  it('a realtime invalidation during the retry cannot roll the record back', async () => {
    const card = generalTask();
    const older: JobCard = { ...card, version: 4, title: 'Ara kayıt' };
    const newest: JobCard = { ...card, version: 5, title: 'En güncel kayıt' };
    const source = new FakeRealtimeEventSource();
    let retryGateOpened = false;
    let releaseRetryGet: (value: Response) => void = () => {};
    const retryGet = new Promise<Response>((resolve) => { releaseRetryGet = resolve; });
    let detailGets = 0;
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      detailGets = ordinal;
      if (ordinal === 2) throw new TypeError('network');
      if (ordinal === 3) {
        retryGateOpened = true;
        return retryGet;
      }
      return Response.json(newest);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });
    expect(committedNotice(host)).not.toBeNull();

    await act(async () => {
      buttonByName(committedNotice(host)!, 'Güncel durumu yenile')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(retryGateOpened).toBe(true);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      releaseRetryGet(Response.json(older));
      await settle();
    });

    expect(host.textContent).toContain('En güncel kayıt');
    expect(host.textContent).not.toContain('Ara kayıt');
    expect(committedNotice(host)).toBeNull();
    expect(patches).toHaveLength(1);
    expect(detailGets).toBe(4);
  });

  it('a late realtime invalidation resolves the committed notice into the normal success message', async () => {
    const card = generalTask();
    const newest: JobCard = { ...card, version: 6, title: 'Yenilenen güncel görev' };
    const source = new FakeRealtimeEventSource();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) {
        source.emitJobUpdate('1');
        return Response.json(card);
      }
      if (ordinal === 3) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(newest);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    // The drain failed and, right after it, another invalidation arrived.
    expect(committedNotice(host)).not.toBeNull();
    await act(async () => {
      source.emitJobUpdate('2');
      await settle();
    });

    // The next serialized re-read reconciles both invalidations: the temporary
    // notice becomes the ordinary confirmation, once, with no stale heading.
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('Yenilenen güncel görev');
    expect(host.textContent).not.toContain('Güncel kayıt henüz yüklenemedi.');
    expect(Array.from(host.querySelectorAll('[role="status"]'))
      .filter((region) => region.textContent?.includes('Görev bilgileri güncellendi.'))).toHaveLength(1);
    expect(patches).toHaveLength(1);
    expect(detailGets()).toBe(4);
  });

  it('a committed-stale record cannot start new critical actions until the reload clears it', async () => {
    const card = generalTask();
    const newest: JobCard = { ...card, version: 6, title: 'Yenilemeden sonraki güncel görev' };
    const { fetch, patches } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) throw new TypeError('network');
      return Response.json(newest);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(patches).toHaveLength(1);
    const lockedActions = Array.from(
      host.querySelectorAll<HTMLButtonElement>('[data-job-decision-panel="true"] button'),
    );
    expect(lockedActions.length).toBeGreaterThan(0);
    expect(lockedActions.every((button) => button.disabled)).toBe(true);
    const editButton = host.querySelector<HTMLButtonElement>('.detail-action-record-edit button');
    expect(editButton).not.toBeNull();
    expect(editButton!.disabled).toBe(true);
    const reload = buttonByName(notice!, 'Güncel durumu yenile') as HTMLButtonElement;
    expect(reload).not.toBeNull();
    expect(reload.disabled).toBe(false);

    await act(async () => {
      reload.click();
      await settle();
    });

    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('Yenilemeden sonraki güncel görev');
    const unlockedEdit = host.querySelector<HTMLButtonElement>('.detail-action-record-edit button');
    expect(unlockedEdit).not.toBeNull();
    expect(unlockedEdit!.disabled).toBe(false);
    expect(unlockedEdit!.textContent).toContain('Görevi düzenle');
    expect(Array.from(host.querySelectorAll<HTMLButtonElement>('[data-job-decision-panel="true"] button'))
      .every((button) => !button.disabled)).toBe(true);
    expect(patches).toHaveLength(1);
  });

  it('saveJobPatch: a failed realtime drain after a fresh read keeps the committed receipt', async () => {
    const card = generalTask();
    const source = new FakeRealtimeEventSource();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) {
        // The invalidation arrives while the canonical issued re-read is in
        // flight, so that read cannot reconcile it; the drain must.
        source.emitJobUpdate('1');
        return Response.json(card);
      }
      if (ordinal === 3) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(card);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Görevi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.task-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(patches).toHaveLength(1);
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Görev bilgileri güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(patches).toHaveLength(1);
    expect(detailGets()).toBe(3);
  });

  it('schedule save: a failed realtime drain after a fresh read keeps the committed receipt', async () => {
    const card = deliveryJob();
    const source = new FakeRealtimeEventSource();
    const { fetch, patches, detailGets } = detailFetch(card, (ordinal) => {
      if (ordinal === 2) {
        source.emitJobUpdate('1');
        return Response.json(card);
      }
      if (ordinal === 3) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
      return Response.json(card);
    });
    await renderScreen(card, source, fetch);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Planlanan zamanı kaydet')?.click();
      await settle();
    });

    expect(patches).toHaveLength(1);
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Planlanan zaman güncellendi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Planlanan zaman kaydedilemedi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(patches).toHaveLength(1);
    expect(detailGets()).toBe(3);
  });

  it.each(['committed', 'parent', 'child', 'conflict', 'lost', 'older', 'olderConflict', 'lagging'] as const)('single delivered-at save: %s', async mode => {
    const localTime = '2026-11-20T12:00';
    const savedAt = new Date(localTime).toISOString();
    const card: JobCard = { ...deliveryJob(), status: 'IN_PROGRESS',
      recoveryTiming: { evaluatedAt: '2026-11-24T11:05:00.000Z', proposalStatus: 'VALID',
        scheduledStartPassed: false, scheduledEndPassed: false },
      workflowContext: staffContext('IN_PROGRESS', {}, { allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'] }) };
    const pendingItem: DeliveryItem = {
      ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null,
    };
    let itemPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.endsWith('/delivery-items/i1') && method === 'PATCH') {
        itemPatches += 1;
        if (mode === 'lagging') expect(JSON.parse(String(init?.body))).toMatchObject({ deliveredAt: savedAt, expectedVersion: card.version });
        if (mode === 'parent' || mode === 'child') return Response.json({
          code: mode === 'parent' ? 'JOB_CARD_NOT_FOUND' : 'DELIVERY_ITEM_NOT_FOUND', error: 'Bulunamadı.',
        }, { status: 404 });
        if (mode === 'lost' || mode === 'older') throw new TypeError('network');
        if ((mode === 'conflict' || mode === 'olderConflict') && itemPatches === 1) return Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 });
        if (mode === 'conflict') expect(JSON.parse(String(init?.body)).expectedVersion).toBe(card.version + 1);
        return Response.json({
          item: { ...pendingItem, deliveredAt: savedAt },
          jobCardVersion: card.version + 1,
        });
      }
      if (url.endsWith('/delivery-items')) {
        if (detailGets > 1 && mode === 'child') return Response.json({ items: [] });
        const saved = itemPatches > 1 || (itemPatches && mode === 'lost') || (mode === 'lagging' && detailGets >= 3);
        return Response.json({ items: [saved ? { ...pendingItem, deliveredAt: savedAt } : pendingItem] });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (mode === 'lagging' && detailGets === 2) return Response.json(card);
        if (detailGets === 2 && (mode === 'committed' || mode === 'conflict')) return Response.json({}, { status: 503 });
        if (detailGets === 2 && mode.startsWith('older')) return Response.json({ ...card, recoveryTiming: {
          ...card.recoveryTiming, evaluatedAt: '2026-11-24T10:00:00.000Z' } });
        if (detailGets > 1) return Response.json({ ...card, version: card.version + 1 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    const input = host.querySelector('#delivery-actual-at-i1') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(input, localTime);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await settle();
    });

    expect(itemPatches).toBe(1);
    if (mode === 'parent') {
      expect(host.textContent).not.toContain(card.title);
      expect(host.textContent).not.toContain('İmplant Seti');
      expect(host.querySelector('form.delivery-actual-time-form')).toBeNull();
      return;
    }
    expect(detailGets).toBe(2);
    if (mode === 'child') {
      expect(host.textContent).toContain(card.title);
      expect(host.textContent).not.toContain('İmplant Seti');
      return;
    }
    if (mode === 'conflict' || mode === 'olderConflict') {
      expect(input.disabled).toBe(true);
      expect(input.value).toBe(localTime);
      await act(async () => { buttonByName(host, 'Tekrar dene')!.click(); await settle(); });
      expect(input.disabled).toBe(false);
      expect(itemPatches).toBe(1);
      await act(async () => { input.closest('form')!.requestSubmit(); await settle(); });
      expect(itemPatches).toBe(2);
      expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
      return;
    }
    const notice = committedNotice(host);
    if (mode === 'lost' || mode === 'older') {
      expect(notice?.textContent).toContain('Teslim zamanının sonucu doğrulanamadı.');
      expect(input.disabled).toBe(true);
      expect(host.textContent).not.toContain('kaydedilemedi');
      return;
    }
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('Gerçekleşen teslim zamanı kaydedilemedi.');
    expect(document.activeElement).toBe(notice);
    if (mode === 'lagging') {
      expect(input.disabled).toBe(true);
      await act(async () => { buttonByName(host, 'Güncel durumu yenile')!.click(); await settle(); });
      expect(detailGets).toBe(3);
      expect(itemPatches).toBe(1);
      expect(committedNotice(host)).toBeNull();
      const current = host.querySelector<HTMLInputElement>('#delivery-actual-at-i1')!;
      const label = new Date(savedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
      expect(current.closest('form')?.querySelector('.field-hint')?.textContent).toBe('Kaydedildi: ' + label);
      expect(current.value).toBe(localTime);
      expect(current.disabled).toBe(false);
    }
  });

  it.each([
    ['single', '2026-10-25T00:30:00.000Z'], ['single', '2026-10-25T01:30:00.000Z'],
    ['bulk', '2026-10-25T00:30:00.000Z'], ['bulk', '2026-10-25T01:30:00.000Z'],
  ])('preserves the click instant and skips unchanged single saves after %s at %s', async (mode, minute) => {
      const card: JobCard = { ...deliveryJob(), status: 'IN_PROGRESS',
        workflowContext: staffContext('IN_PROGRESS', {}, { allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'] }) };
      const precise = new Date(Date.parse(minute) + 27_456).toISOString();
      const writes: string[] = [];
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
        if (url.endsWith('/delivery-items/i1') && init?.method === 'PATCH') {
          const time = JSON.parse(String(init.body)).deliveredAt;
          writes.push(time);
          return Response.json({ item: { ...item, id: 'i1', deliveredAt: time }, jobCardVersion: card.version + writes.length });
        }
        if (url.endsWith('/delivery-items')) return Response.json({ items: [
          { ...item, id: 'i1', deliveredAt: writes.at(-1) ?? null }, { ...item, id: 'i2', deliveredAt: precise },
        ] });
        if (url.includes('/notes?')) return Response.json(emptyPage);
        if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
        if (detailUrlMatches(url, card.id)) return Response.json({ ...card, version: card.version + writes.length });
        throw new Error('Unexpected request: ' + url);
      });
      await renderScreen(card, new FakeRealtimeEventSource(), fetch);
      const field = () => host.querySelector<HTMLInputElement>('#delivery-actual-at-i1')!;
      const save = async () => act(async () => { field().form!.requestSubmit(); await settle(); });
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        vi.setSystemTime(Date.parse(minute) + 37_000);
        const saved = host.querySelector<HTMLInputElement>('#delivery-actual-at-i2')!.form!;
        const savedSubmit = saved.querySelector<HTMLButtonElement>('button[type="submit"]')!;
        await act(async () => buttonByName(saved, 'Şimdi')!.click());
        expect(savedSubmit.disabled).toBe(true);
        if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Berlin') {
          const occurrences = saved.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
          const original = minute.includes('T01:') ? 1 : 0;
          await act(async () => occurrences[1 - original].click());
          expect(savedSubmit.disabled).toBe(false);
          await act(async () => occurrences[original].click());
          expect(savedSubmit.disabled).toBe(true);
        }
        await act(async () => saved.requestSubmit());
        expect(fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
        await act(async () => {
          if (mode === 'single') buttonByName(field().form!, 'Şimdi')!.click();
          else buttonByName(host, 'Boş kalemlere şimdiki saati uygula')!.click();
          await settle();
        });
      } finally {
        vi.useRealTimers();
      }
      if (mode === 'single') await save();
      expect(writes).toEqual([minute]);
      await save();
      expect(writes).toEqual([minute]);
      if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Berlin') {
        const options = field().form!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
        expect(options).toHaveLength(2);
        const selected = minute.includes('T01:') ? 1 : 0;
        expect(options[selected].getAttribute('aria-pressed')).toBe('true');
        expect(options[0].textContent).not.toBe(options[1].textContent);
        await act(async () => options[1 - selected].click());
        expect(field().form!.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
        await act(async () => options[selected].click());
        await save();
        expect(writes).toEqual([minute]);
      }
      const edit = (value: string) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
      await edit('2026-10-25T08:15');
      await save();
      expect(writes).toEqual([minute, new Date('2026-10-25T08:15').toISOString()]);
      if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Berlin') {
        await edit('2026-03-29T02:30');
        await save();
        expect(writes).toHaveLength(2);
        expect(field().form!.textContent).toContain('bu saat geçerli değil');
        await edit('2026-10-25T02:30');
        await save();
        expect(writes).toHaveLength(2);
        const options = field().form!.querySelectorAll<HTMLButtonElement>('button[aria-pressed]');
        expect(options).toHaveLength(2);
        await act(async () => options[minute.includes('T01:') ? 1 : 0].click());
        await save();
        expect(writes[2]).toBe(minute);
      }
    });

  const batchDeliveredAt = '2026-11-20T12:00:00.000Z';

  async function applyBatchTime(version: number, count: 1 | 2 = 2, minute = batchDeliveredAt) {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse(minute) + 37_000);
      await act(async () => {
        buttonByName(host, 'Boş kalemlere şimdiki saati uygula')?.click();
        await settle();
      });
    } finally {
      vi.useRealTimers();
    }

    const patches = vi.mocked(globalThis.fetch).mock.calls.filter(([url, init]) =>
      init?.method === 'PATCH' && String(url).includes('/delivery-items/'));
    expect(patches).toHaveLength(count);
    patches.forEach(([url, init], index) => {
      expect(withoutSaleCapability(String(url)).endsWith('/delivery-items/i' + (index + 1))).toBe(true);
      expect(JSON.parse(String(init?.body))).toMatchObject({
        expectedVersion: version + index,
        deliveredAt: minute,
      });
    });
  }

  function expectBatchTime(id: 'i1' | 'i2', saved: boolean) {
    const field = host.querySelector<HTMLInputElement>('#delivery-actual-at-' + id)!;
    const form = field.closest('form')!;
    expect(form.getAttribute('aria-label')).toBe(id === 'i1' ? 'İmplant Seti' : 'Abutment Seti');
    const label = new Date(batchDeliveredAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    expect(form.querySelector('.field-hint')?.textContent)
      .toBe(saved ? 'Kaydedildi: ' + label : 'Teslim zamanı kaydedilmedi');
    if (saved) expect(new Date(field.value).toISOString()).toBe(batchDeliveredAt);
    else expect(field.value).toBe('');
    expect(field.disabled).toBe(false);
  }

  it.each([
    batchDeliveredAt,
    // Both instants display as 02:30 in Europe/Berlin when daylight saving ends.
    '2026-10-25T00:30:00.000Z',
    '2026-10-25T01:30:00.000Z',
  ])('batch delivered-at save: all items saved with a failed read keep the receipt and click minute %s', async minute => {
    const card: JobCard = { ...deliveryJob(), status: 'IN_PROGRESS',
      workflowContext: staffContext('IN_PROGRESS', { startedAt: new Date(Date.parse(minute) - 3_600_000).toISOString() }, {
        allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
      }) };
    const pendingItems: DeliveryItem[] = [
      { ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null },
      { ...item, id: 'i2', productNameSnapshot: 'Abutment Seti', deliveredAt: null },
    ];
    let itemPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.includes('/delivery-items/i') && method === 'PATCH') {
        itemPatches += 1;
        // The first acknowledgement arrives in the next minute.
        if (itemPatches === 1) vi.setSystemTime(Date.parse(minute) + 61_000);
        const target = pendingItems[itemPatches - 1]!;
        return Response.json({
          item: { ...target, deliveredAt: minute },
          jobCardVersion: card.version + itemPatches,
        });
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: pendingItems });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets === 2) return Response.json({ error: 'Sunucu hatası.' }, { status: 500 });
        return Response.json(card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    await renderScreen(card, new FakeRealtimeEventSource(), fetch);

    await applyBatchTime(card.version, 2, minute);

    expect(itemPatches).toBe(2);
    expect(detailGets).toBe(2);
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('2 kalem için gerçekleşen teslim zamanı kaydedildi.');
    expect(notice?.textContent).toContain('Güncel kayıt henüz yüklenemedi.');
    expect(host.textContent).not.toContain('kalem kaydedilemedi');
  });

  it.each([200, 401, 403, 404, 'child403', 'child404', 'retry', 'firstUnknown', 'drain403', 'drain404', 'offline', 'firstDrain', 'olderFirst', 'olderPartial', 'parentDenied', 'missingItem'] as const)('parent %s after batch delivered-at save: a definitive per-item error keeps the partial count message', async status => {
    const source = new FakeRealtimeEventSource();
    const card: JobCard = { ...deliveryJob(), status: 'IN_PROGRESS',
      recoveryTiming: { evaluatedAt: '2026-11-24T11:05:00.000Z', proposalStatus: 'VALID',
        scheduledStartPassed: false, scheduledEndPassed: false },
      workflowContext: staffContext('IN_PROGRESS', {}, {
        allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
      }) };
    const pendingItems: DeliveryItem[] = [
      { ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null },
      { ...item, id: 'i2', productNameSnapshot: 'Abutment Seti', deliveredAt: null },
    ];
    let itemPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.endsWith('/delivery-items/i1') && method === 'PATCH') {
        itemPatches += 1;
        if (status === 'firstUnknown' || status === 'firstDrain' || status === 'olderFirst') throw new TypeError('network');
        return Response.json({
          item: { ...pendingItems[0], deliveredAt: batchDeliveredAt },
          jobCardVersion: card.version + 1,
        });
      }
      if (url.endsWith('/delivery-items/i2') && method === 'PATCH') {
        itemPatches += 1;
        if (status === 'parentDenied' || status === 'missingItem') return Response.json({
          code: status === 'parentDenied' ? 'JOB_CARD_NOT_FOUND' : 'DELIVERY_ITEM_NOT_FOUND', error: 'Bulunamadı.',
        }, { status: 404 });
        return Response.json({ error: 'İş başka bir işlemle güncellendi.', code: 'VERSION_CONFLICT' }, { status: 409 });
      }
      if (url.endsWith('/delivery-items') && detailGets === 2 && ['child403', 'child404', 'retry'].includes(String(status))) {
        return Response.json({}, { status: 404 });
      }
      if (url.endsWith('/delivery-items')) {
        const saved = { ...pendingItems[0], deliveredAt: batchDeliveredAt };
        if (status === 'missingItem' && detailGets > 1) return Response.json({ items: [saved] });
        return Response.json({ items: ((status === 'olderPartial' && detailGets >= 4) || (status === 200 && detailGets >= 2))
          ? [saved, pendingItems[1]] : pendingItems });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (detailGets > 1 && status === 'parentDenied') return Response.json({}, { status: 503 });
        if (detailGets > 1 && status === 'missingItem' || detailGets >= 4 && status === 'olderPartial') {
          return Response.json({ ...card, version: card.version + 1 });
        }
        if (status === 'olderFirst' || status === 'olderPartial') {
          return Response.json(detailGets === 2 ? { ...card, recoveryTiming: {
            ...card.recoveryTiming, evaluatedAt: '2026-11-24T10:00:00.000Z' } } : card);
        }
        if (detailGets === 2 && status === 'offline') return Response.json({}, { status: 503 });
        if (detailGets === 2 && ['firstDrain', 'drain403', 'drain404'].includes(String(status))) {
          source.emitJobUpdate('1');
        }
        if (detailGets === 3 && typeof status === 'string') {
          return Response.json({}, { status: status === 'retry' ? 503 : status === 'child403' || status === 'drain403' ? 403 : 404 });
        }
        if (detailGets === 2 && status === 'firstUnknown') return Response.json({}, { status: 403 });
        if (detailGets > 1 && typeof status === 'number' && status !== 200) return Response.json({}, { status });
        return Response.json(itemPatches === 2 ? { ...card, version: card.version + 1 } : card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    const changed = vi.fn();
    await renderScreen(card, source, fetch, staffUser, undefined, changed);
    if (status === 'offline') {
      await act(async () => {
        const field = host.querySelector<HTMLInputElement>('#delivery-actual-at-i2')!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '2026-11-20T12:00');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }

    await applyBatchTime(card.version, ['firstUnknown', 'firstDrain', 'olderFirst'].includes(String(status)) ? 1 : 2);

    if (status === 'parentDenied' || status === 'missingItem') {
      expect(itemPatches).toBe(2);
      expect(changed).toHaveBeenCalledTimes(1);
      expect(host.textContent).toContain('1/2 kalem kaydedildi');
      expect(host.textContent).not.toContain('Abutment Seti');
      if (status === 'parentDenied') {
        expect(detailGets).toBe(1);
        expect(host.textContent).not.toContain(card.title);
        expect(host.textContent).not.toContain('İmplant Seti');
        expect(host.querySelector('.delivery-actual-time-form')).toBeNull();
      } else {
        expect(detailGets).toBe(2);
        expect(host.textContent).toContain(card.title);
        expect(host.textContent).toContain('İmplant Seti');
      }
      return;
    }
    if (status === 'olderFirst' || status === 'olderPartial') {
      const bulk = host.querySelector<HTMLButtonElement>('.delivery-bulk-action')!;
      expect(detailGets).toBe(2);
      expect(bulk.disabled).toBe(true);
      expect(host.textContent).toContain(status === 'olderFirst' ? 'sonucu doğrulanamadı' : '1/2 kalem kaydedildi');
      await act(async () => {
        buttonByName(host, status === 'olderFirst' ? 'Güncel durumu yenile' : 'Tekrar dene')!.click();
        await settle();
      });
      expect(detailGets).toBe(3);
      if (status === 'olderPartial') {
        expect(bulk.disabled).toBe(true);
        await act(async () => { buttonByName(host, 'Tekrar dene')!.click(); await settle(); });
        expect(detailGets).toBe(4);
        expectBatchTime('i1', true);
        expectBatchTime('i2', false);
      }
      expect(bulk.disabled).toBe(false);
      expect(itemPatches).toBe(status === 'olderFirst' ? 1 : 2);
      return;
    }
    if (status === 'offline') {
      expect(host.textContent).toContain('1/2 kalem kaydedildi');
      expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
      expect(host.textContent).not.toContain('En güncel durum gösteriliyor.');
      expect(buttonByName(host, 'Tekrar dene')).toBeTruthy();
      const bulk = host.querySelector<HTMLButtonElement>('.delivery-bulk-action')!;
      expect(bulk.disabled).toBe(true);
      const field = host.querySelector<HTMLInputElement>('#delivery-actual-at-i2')!;
      const form = field.closest('form')!;
      expect(field.value).toBe('2026-11-20T12:00');
      expect(field.disabled).toBe(true);
      expect(buttonByName(form, 'Şimdi')?.disabled).toBe(true);
      expect(form.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
      await act(async () => { bulk.click(); form.requestSubmit(); await settle(); });
      expect(itemPatches).toBe(2);
      await act(async () => { source.emitJobUpdate('2'); await settle(); });
    }
    if (status === 'firstUnknown' || status === 'firstDrain') {
      expect(itemPatches).toBe(1);
      expect(host.textContent).toContain('Teslim zamanının sonucu doğrulanamadı.');
      expect(host.textContent).not.toContain('/2 kalem');
      return;
    }
    expect(itemPatches).toBe(2);
    expect(detailGets).toBe(typeof status === 'string' ? 3 : 2);
    expect(changed).toHaveBeenCalledTimes(1);
    if (status !== 200) {
      expect(host.textContent).toContain('1/2 kalem kaydedildi. Sonraki kalem kaydedilemedi.');
      expect(host.textContent).not.toContain('İmplant Seti');
      expect(host.textContent).not.toContain('Abutment Seti');
      expect(host.textContent).not.toContain(card.title);
      expect(host.querySelector('.delivery-bulk-action')).toBeNull();
      if (status === 'retry') {
        await act(async () => { buttonByName(host, 'Erişimi tekrar kontrol et')!.click(); await settle(); });
        expect(detailGets).toBe(4);
        expect(host.textContent).toContain('1/2 kalem kaydedildi.');
        expect(itemPatches).toBe(2);
        expect(changed).toHaveBeenCalledTimes(1);
      }
      return;
    }
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).toContain('1/2 kalem kaydedildi; sonraki adımda hata oluştu:');
    expect(host.textContent).toContain('İş başka bir işlemle güncellendi.');
    expect(host.textContent).not.toContain('doğrulanamadı');
  });

  it.each([200, 'bothSaved', 'lagging', 401, 403, 404, 'child403', 'child404', 'retry', 'firstUnknown', 'drain403', 'drain404', 'offline', 'firstDrain'] as const)('parent %s after batch delivered-at save: an ambiguous per-item error reports an unknown outcome without a retry', async status => {
    const source = new FakeRealtimeEventSource();
    const card: JobCard = { ...deliveryJob(), status: 'IN_PROGRESS',
      workflowContext: staffContext('IN_PROGRESS', {}, {
        allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
      }) };
    const pendingItems: DeliveryItem[] = [
      { ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null },
      { ...item, id: 'i2', productNameSnapshot: 'Abutment Seti', deliveredAt: null },
    ];
    let itemPatches = 0;
    let detailGets = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = init?.method ?? 'GET';
      if (url.endsWith('/api/notifications/read-by-entity')) return Response.json({});
      if (url.endsWith('/delivery-items/i1') && method === 'PATCH') {
        itemPatches += 1;
        if (status === 'firstUnknown' || status === 'firstDrain') throw new TypeError('network');
        return Response.json({
          item: { ...pendingItems[0], deliveredAt: batchDeliveredAt },
          jobCardVersion: card.version + 1,
        });
      }
      if (url.endsWith('/delivery-items/i2') && method === 'PATCH') {
        itemPatches += 1;
        throw new TypeError('network');
      }
      if (url.endsWith('/delivery-items') && detailGets === 2 && ['child403', 'child404', 'retry'].includes(String(status))) {
        return Response.json({}, { status: 404 });
      }
      if (url.endsWith('/delivery-items')) {
        const items = ((status === 200 || status === 'bothSaved') && detailGets >= 2) || (status === 'lagging' && detailGets >= 4)
          ? [{ ...pendingItems[0], deliveredAt: batchDeliveredAt },
            status === 'bothSaved' && detailGets >= 3 ? { ...pendingItems[1], deliveredAt: batchDeliveredAt } : pendingItems[1]]
          : pendingItems;
        return Response.json({ items });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        detailGets += 1;
        if (status === 'lagging') return Response.json(detailGets < 4 ? card : { ...card, version: card.version + 1 });
        if (detailGets === 2 && status === 'offline') return Response.json({}, { status: 503 });
        if (detailGets === 2 && ['firstDrain', 'drain403', 'drain404'].includes(String(status))) {
          source.emitJobUpdate('1');
        }
        if (detailGets === 3 && typeof status === 'string' && status !== 'bothSaved') {
          return Response.json({}, { status: status === 'retry' ? 503 : status === 'child403' || status === 'drain403' ? 403 : 404 });
        }
        if (detailGets === 2 && status === 'firstUnknown') return Response.json({}, { status: 403 });
        if (detailGets > 1 && typeof status === 'number' && status !== 200) return Response.json({}, { status });
        const savedCount = status === 'bothSaved' && detailGets >= 3 ? 2 : 1;
        return Response.json(itemPatches === 2 ? { ...card, version: card.version + savedCount } : card);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    const changed = vi.fn();
    await renderScreen(card, source, fetch, staffUser, undefined, changed);

    await applyBatchTime(card.version, status === 'firstUnknown' || status === 'firstDrain' ? 1 : 2);

    // The ambiguous attempt is never retried automatically, and the unknown
    // outcome locks the batch surface until a successful reload.
    if (status === 'lagging') {
      const bulk = host.querySelector<HTMLButtonElement>('.delivery-bulk-action')!;
      for (const count of [2, 3]) {
        expect(detailGets).toBe(count);
        expect(bulk.disabled).toBe(true);
        await act(async () => { buttonByName(host, 'Güncel durumu yenile')!.click(); await settle(); });
      }
      expect(detailGets).toBe(4);
      expect(bulk.disabled).toBe(false);
      expect(itemPatches).toBe(2);
      expectBatchTime('i1', true);
      expectBatchTime('i2', false);
      return;
    }
    if (status === 'offline') {
      await act(async () => { source.emitJobUpdate('2'); await settle(); });
    }
    if (status === 'firstUnknown' || status === 'firstDrain') {
      expect(itemPatches).toBe(1);
      expect(host.textContent).toContain('Teslim zamanının sonucu doğrulanamadı.');
      expect(host.textContent).not.toContain('/2 kalem');
      return;
    }
    expect(itemPatches).toBe(2);
    expect(detailGets).toBe(typeof status === 'string' && status !== 'bothSaved' ? 3 : 2);
    expect(changed).toHaveBeenCalledTimes(1);
    if (status !== 200 && status !== 'bothSaved') {
      expect(host.textContent).toContain('1/2 kalem kaydedildi. Sonraki kalemin sonucu doğrulanamadı.');
      expect(host.textContent).not.toContain('İmplant Seti');
      expect(host.textContent).not.toContain('Abutment Seti');
      expect(host.textContent).not.toContain(card.title);
      expect(host.querySelector('.delivery-bulk-action')).toBeNull();
      if (status === 'retry') {
        await act(async () => { buttonByName(host, 'Erişimi tekrar kontrol et')!.click(); await settle(); });
        expect(detailGets).toBe(4);
        expect(host.textContent).toContain('1/2 kalem kaydedildi.');
        expect(itemPatches).toBe(2);
        expect(changed).toHaveBeenCalledTimes(1);
      }
      return;
    }
    const notice = committedNotice(host);
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain(
      '1/2 kalem kaydedildi; sonraki kalemin sonucu doğrulanamadı.',
    );
    // The canonical read succeeded here: an unknown outcome must not claim it failed.
    expect(notice?.textContent).not.toContain('Güncel kayıt henüz yüklenemedi.');
    expect(notice?.textContent).toContain('sonucu kontrol etmek için yenileyin');
    expect(host.textContent).not.toContain('Gerçekleşen teslim zamanı kaydedilemedi.');
    const batchButton = host.querySelector<HTMLButtonElement>('.delivery-bulk-action');
    expect(batchButton).not.toBeNull();
    expect(batchButton!.disabled).toBe(true);

    await act(async () => {
      buttonByName(notice!, 'Güncel durumu yenile')?.click();
      await settle();
    });

    // The newly read rows and the previous attempt have different meanings.
    expectBatchTime('i1', true);
    expectBatchTime('i2', status === 'bothSaved');
    const history = host.querySelector('[data-job-detail-section="feedback"]');
    expect(history?.textContent).toBe('Önceki işlemde 1/2 kalem kaydedildi. Sonraki kalemin sonucu doğrulanamadı.');
    expect(history?.classList.contains('detail-feedback-info')).toBe(true);
    expect(committedNotice(host)).toBeNull();
    expect(host.textContent).not.toContain('için gerçekleşen teslim zamanı kaydedildi.');
    expect(itemPatches).toBe(2);
    const action = host.querySelector<HTMLButtonElement>('.delivery-bulk-action');
    if (status === 'bothSaved') expect(action).toBeNull();
    else expect(action?.disabled).toBe(false);
  });

  it('styles the notice with warning tokens, rem type and a 44px-class action', () => {
    const match = /\.detail-feedback\.detail-feedback-stale \{([^}]*)\}/.exec(styles);
    expect(match).not.toBeNull();
    expect(match![1]).toContain('var(--border-warning)');
    expect(match![1]).toContain('var(--warning-wash)');
    expect(match![1]).toContain('max-width: 48rem');
    expect(match![1]).toContain('gap: 0.45rem');
    const paragraph = /\.detail-feedback-stale > p \{([^}]*)\}/.exec(styles);
    expect(paragraph?.[1]).toContain('margin: 0');
    expect(paragraph?.[1]).toContain('font-size: 0.95rem');
    const button = /\.detail-feedback-stale > button \{([^}]*)\}/.exec(styles);
    expect(button?.[1]).toContain('font-size: 0.95rem');
    expect(button?.[1]).toContain('min-height: var(--control-height)');
    const icon = /\.detail-feedback-stale \.detail-feedback-stale-icon \{([^}]*)\}/.exec(styles);
    expect(icon?.[1]).toContain('width: 1em');
    expect(icon?.[1]).toContain('height: 1em');
  });
});
