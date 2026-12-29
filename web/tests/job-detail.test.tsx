import { withoutSaleCapability } from './fixtures/job-workflow';
import { meetingEffect, savedDeclaration } from './fixtures/meeting-declaration';
import { openMeetingDrawer } from './helpers/meeting-drawer';
/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  JobDetailPanel, JobDetailScreen, prepareMeetingEdit, runStaffJobCommand,
} from '../src/JobDetail';
import { getDeclaredMeeting } from '../src/jobs/jobs-api';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import { ApiError, type CurrentUser, type DeliveryItem } from '../src/services/api';
import type {
  JobCard, JobLifecycleFacts, JobWorkflowContext, LifecycleCommand, MeetingDetails,
} from '../src/jobs/jobs-api';
import { workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staffUser: CurrentUser = {
  id: 's1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'a@x',
  role: 'STAFF', mustChangePassword: false, isActive: true, version: 1,
};
const managerUser: CurrentUser = {
  ...staffUser, id: 'm1', name: 'Yönetici', role: 'MANAGER', email: 'm@x',
};
const adminUser: CurrentUser = {
  ...staffUser, id: 'a1', name: 'Sistem yöneticisi', role: 'ADMIN', email: 'admin@x',
};

const baseLifecycle: JobLifecycleFacts = {
  createdAt: '2026-07-17T08:00:00.000Z', acceptedAt: null, acceptedBy: null,
  startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
  approvedAt: null, approvedBy: null, approvalNote: null,
  revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
  cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
};

function contextWith(partial: Partial<JobWorkflowContext> = {}): JobWorkflowContext {
  return {
    ...workflowContext,
    ...partial,
    lifecycle: partial.lifecycle
      ? { ...baseLifecycle, ...partial.lifecycle }
      : (partial.lifecycle === undefined
        ? { ...workflowContext.lifecycle }
        : partial.lifecycle),
    submissionReadiness: partial.submissionReadiness === undefined
      ? workflowContext.submissionReadiness
      : partial.submissionReadiness,
    allowedCommands: partial.allowedCommands ?? workflowContext.allowedCommands,
    allowedActions: partial.allowedActions ?? workflowContext.allowedActions,
  };
}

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
  return contextWith({
    allowedCommands: extras.allowedCommands ?? commandsByStatus[status],
    allowedActions: extras.allowedActions ?? actionsByStatus[status],
    startLocationCaptureEnabled: extras.startLocationCaptureEnabled ?? false,
    submitLocationCaptureEnabled: extras.submitLocationCaptureEnabled ?? false,
    lifecycle: { ...baseLifecycle, ...lifecycle },
    submissionReadiness: extras.submissionReadiness === undefined
      ? (status === 'IN_PROGRESS'
        ? {
          evaluatedAt: '2026-07-17T12:00:00.000Z',
          ready: true,
          items: [
            { code: 'MEETING_TIME_VALID', state: 'met' },
            { code: 'MEETING_OUTCOME_VALID', state: 'met' },
            { code: 'MEETING_SUMMARY_PRESENT', state: 'met' },
          ],
        }
        : null)
      : extras.submissionReadiness,
  });
}

const job: JobCard = {
  id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'NEW', version: 2,
  engagementKind: null,
  title: 'ABC Klinik ürün teslimi', description: null, customerId: 'c1', contactId: null,
  assignedTo: 's1', createdBy: 's1', priority: 'normal', dueDate: null,
  scheduledAt: '2026-07-20T09:00:00.000Z',
  // R3 precondition for START flows: SM/PD rows carry a valid interval.
  scheduledEndsAt: '2026-07-20T09:30:00.000Z',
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
  workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
    allowedActions: [],
    submissionReadiness: null,
  }),
};
const item: DeliveryItem = {
  id: 'i1', organizationId: 'org-1', jobCardId: 'job-1', productId: 'p1',
  deliveryPurpose: 'SAMPLE', deliveredAt: '2026-07-11T10:00:00.000Z', quantity: 2, unit: 'adet',
  productNameSnapshot: 'İmplant Seti', productSkuSnapshot: 'S1', productModelSnapshot: null,
  lotNo: null, serialNo: null, expiryDate: null, deliveryNote: null,
};
const generalTask: JobCard = {
  ...job, type: 'GENERAL_TASK', title: 'Teklif dönüşünü takip et',
  engagementKind: null,
  description: 'Doktorun kararını öğren ve sonucu karta yaz.', priority: 'high',
  dueDate: '2026-07-20', customerId: 'c1', contactId: 'contact-1',
  assignee: { id: 's1', name: 'Ayşe Personel' },
  customer: { id: 'c1', name: 'Demo Dental Klinik' },
  contact: { id: 'contact-1', name: 'Dr. Deniz' },
};

const meetingCustomer = {
  id: 'c1', organizationId: 'org-1', name: 'ABC Klinik', customerType: 'clinic',
  taxNumber: null, phone: null, email: null, city: null, district: null, address: null,
  assignedStaffUserId: null, assignedStaffName: null, primaryContact: null,
  status: 'active', version: 1, contacts: [], hasOperationHistory: true,
  openJobCount: 1, completedJobCount: 0,
};

function inProgressMeeting(lifecycle: Partial<JobLifecycleFacts> = {}): JobCard {
  return {
    ...job,
    type: 'SALES_MEETING',
    engagementKind: 'SALES_MEETING',
    status: 'IN_PROGRESS',
    version: 3,
    title: 'Satış görüşmesi detayı',
    dueDate: '2026-07-20',
    workflowContext: staffContext('IN_PROGRESS', {
      startedAt: '2026-07-17T09:00:00.000Z',
      acceptedAt: null,
      acceptedBy: null,
      ...lifecycle,
    }),
  };
}

function revisionRequestedJob(opts: { revisionReason: string }): JobCard {
  return {
    ...job,
    type: 'SALES_MEETING',
    engagementKind: 'SALES_MEETING',
    status: 'REVISION_REQUESTED',
    version: 4,
    title: 'Düzeltme bekleyen görüşme',
    dueDate: '2026-07-20',
    workflowContext: staffContext('REVISION_REQUESTED', {
      startedAt: '2026-07-17T09:00:00.000Z',
      acceptedAt: '2026-07-17T08:30:00.000Z',
      acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      submittedAt: '2026-07-17T10:00:00.000Z',
      revisionRequestedAt: '2026-07-17T11:00:00.000Z',
      revisionRequestedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      revisionReason: opts.revisionReason,
    }),
  };
}

function cancelledJob(lifecycle: Partial<JobLifecycleFacts>): JobCard {
  return {
    ...job,
    status: 'CANCELLED',
    title: 'İptal edilen teslim',
    workflowContext: staffContext('CANCELLED', {
      startedAt: '2026-07-17T09:00:00.000Z',
      cancelledAt: '2026-07-17T12:00:00.000Z',
      cancelReason: 'Müşteri vazgeçti',
      cancelledFromStatus: 'IN_PROGRESS',
      ...lifecycle,
    }, { allowedActions: [] }),
  };
}

function invalidatedJob(): JobCard {
  return {
    ...job,
    status: 'INVALIDATED',
    invalidatedAt: '2026-07-17T12:00:00.000Z',
    invalidatedBy: 'a1',
    invalidationReasonCode: 'WRONG_CUSTOMER',
    workflowContext: contextWith({
      allowedCommands: [],
      allowedActions: ['VIEW_NOTES'],
      lifecycle: {
        ...baseLifecycle,
        invalidatedAt: '2026-07-17T12:00:00.000Z',
        invalidatedBy: { id: 'a1', name: 'Sistem yöneticisi' },
        invalidationReasonCode: 'WRONG_CUSTOMER',
        invalidatedFromStatus: 'NEW',
      },
    }),
  };
}

function waitingApprovalJob(): JobCard {
  return {
    ...job,
    status: 'WAITING_APPROVAL',
    title: 'Onay bekleyen teslim',
    workflowContext: staffContext('WAITING_APPROVAL', {
      acceptedAt: '2026-07-17T08:30:00.000Z',
      acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      startedAt: '2026-07-17T09:00:00.000Z',
      submittedAt: '2026-07-17T10:00:00.000Z',
      submittedBy: { id: 's1', name: 'Ayşe Personel' },
    }),
  };
}

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };
const meetingDetails: MeetingDetails = {
  jobCardId: 'job-1', meetingAt: '2026-07-16T10:00:00.000Z', outcome: 'POSITIVE',
  meetingSummary: 'Olumlu görüşme', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
};

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

function mockDetailFetch(card: JobCard, options: {
  meeting?: MeetingDetails | null;
  notes?: typeof emptyPage;
} = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = withoutSaleCapability(String(input));
    if (url.endsWith('/delivery-items')) return Response.json({ items: card.type === 'PRODUCT_DELIVERY' ? [item] : [] });
    if (url.includes('/meeting-details')) {
      if (options.meeting === null) throw new Error('unexpected meeting-details');
      return Response.json(options.meeting ?? { ...meetingDetails, jobCardVersion: card.version });
    }
    if (url.includes('/notes?')) {
      if (options.notes === undefined && !card.workflowContext.allowedActions.includes('VIEW_NOTES')) {
        throw new Error('unexpected notes');
      }
      return Response.json(options.notes ?? emptyPage);
    }
    if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
    if (detailUrlMatches(url, card.id) || detailUrlMatches(url, 'job-1')) {
      return Response.json(card);
    }
    throw new Error(`Unexpected request: ${url}`);
  });
}

/**
 * Detail-path matcher tolerant of the Slice 1 reader-gate query
 * (`?includeSubmitLocationCapability=true`). Plain endsWith matching would
 * reject the gated URL even though it addresses the same resource.
 */
function detailUrlMatches(url: string, id: string) {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}`);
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
    this.emitJobUpdateFor(id, 'job-1');
  }

  emitJobUpdateFor(id: string, jobCardId: string, resourceKey = `job-detail:${jobCardId}`) {
    const event = new MessageEvent('servora.change', {
      data: JSON.stringify({
        id,
        type: 'job.updated',
        entity: { type: 'job-card', id: jobCardId },
        resourceKeys: [resourceKey],
        occurredAt: '2026-07-20T10:00:00.000Z',
      }),
    });
    this.listeners.get('servora.change')?.forEach((listener) => listener(event));
  }
}

describe('Staff JobCard detail', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    // This suite describes the desktop job-detail structure: the 64rem shell
    // gate resolves to desktop so the work rail keeps the decision group.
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

  async function renderDetail(card: JobCard, user: CurrentUser = staffUser) {
    await act(async () => {
      root.render(<JobDetailPanel
        job={card}
        items={card.type === 'PRODUCT_DELIVERY' ? [item] : []}
        user={user}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
      />);
    });
  }

  async function renderScreen(card: JobCard, user: CurrentUser = staffUser, fetch = mockDetailFetch(card)) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={card.id} user={user} onBack={() => {}} onChanged={() => {}} />);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    if (card.type === 'SALES_MEETING') await act(async () => vi.dynamicImportSettled());
    return fetch;
  }

  it('reads Sale snapshots without meeting/delivery calls or create/edit controls', async () => {
    const card: JobCard = { ...job, type: 'SALE', title: 'Satış anlaşması', scheduledAt: null,
      scheduledEndsAt: null, status: 'ACCEPTED', workflowContext: staffContext('ACCEPTED') };
    const base = mockDetailFetch(card);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/sale-details')) return Response.json({
        jobCardId: card.id, jobCardVersion: card.version, soldAt: '2026-07-17T08:00:00.000Z',
        saleContact: { id: 'contact-sale', name: 'Satışta görüşülen doktor', title: 'Dr.' },
        sourceVisit: { access: 'RESTRICTED', kind: 'SALE_FROM_VISIT' },
        items: [{ id: 'line-1', productId: 'product-1', quantity: '15', name: 'Tarihsel ürün',
          sku: 'OLD-SKU', brand: 'Tarihsel marka', model: 'Eski model', unit: null }],
      });
      return base(input);
    });
    await renderScreen(card, staffUser, fetch);
    expect(host.textContent).toContain('Tarihsel ürün');
    expect(host.textContent).toContain('15 ürün');
    expect(host.textContent).toContain('Satışta görüşülen doktor');
    expect(host.textContent).toContain('Kaynak ziyarete erişiminiz yok');
    expect(fetch.mock.calls.some(([url]) => /meeting-details|delivery-items|follow-ups/.test(String(url)))).toBe(false);
    expect([...host.querySelectorAll('button')].some((button) => /düzenle|Satış oluştur|takip işi oluştur/i.test(button.textContent ?? ''))).toBe(false);
  });

  it('offers Sale creation and keeps Bağlı satışlar on a COMPLETED visit through server eligibility', async () => {
    const completed: JobCard = {
      ...inProgressMeeting(), status: 'COMPLETED', version: 5,
      workflowContext: staffContext('COMPLETED', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T12:00:00.000Z',
        approvedAt: '2026-07-17T13:00:00.000Z',
      }),
    };
    const base = mockDetailFetch(completed);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/sales?')) return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
      if (url.includes('/sale-create-context')) return Response.json({
        sourceVisitId: completed.id, sourceVersion: completed.version, eligible: true, blockedReason: null,
        customer: { id: 'c1', name: 'ABC Klinik' }, assignee: { id: 's1', name: 'Ayşe Personel' },
        plannedContact: null, metContact: null, activeSale: null,
      });
      return base(input);
    });
    await renderScreen(completed, staffUser, fetch);
    expect(host.textContent).toContain('Bağlı satışlar');
    expect(host.querySelector(`a[href="/jobs/${completed.id}/new-sale"]`)?.textContent)
      .toBe('Satış kaydı oluştur');
  });

  it('loads authorized JobCard detail via canonical REST and does not use push payload as job data', async () => {
    const fetch = await renderScreen(job);
    expect(host.textContent).toContain(job.title);
    expect(fetch.mock.calls.some(([input]) => detailUrlMatches(String(input), job.id))).toBe(true);
    expect(host.textContent).not.toContain('Size yeni bir iş atandı.');
  });

  it('revalidates Sale origins on the personal relation key and conceals old FULL data through a failed refresh', async () => {
    const card: JobCard = { ...job, type: 'SALE', title: 'Satış anlaşması', scheduledAt: null,
      scheduledEndsAt: null, status: 'ACCEPTED', workflowContext: staffContext('ACCEPTED') };
    const base = mockDetailFetch(card);
    let mode: 'full' | 'pending' | 'restricted' | 'restored' = 'full';
    let failRefresh!: (response: Response) => void;
    const source = new FakeRealtimeEventSource();
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (!String(input).includes('/sale-details')) return base(input);
      if (mode === 'pending') return new Promise<Response>((resolve) => { failRefresh = resolve; });
      return Response.json({ jobCardId: card.id, jobCardVersion: card.version,
        soldAt: '2026-07-17T08:00:00.000Z', saleContact: null,
        sourceVisit: mode === 'restricted' ? { access: 'RESTRICTED', kind: 'SALE_FROM_VISIT' } : {
          access: 'FULL', kind: 'SALE_FROM_VISIT', id: 'private-source',
          title: mode === 'restored' ? 'Güncel ziyaret' : 'Eski gizli ziyaret', status: 'ACCEPTED',
          versionAtCreation: 3, titleSnapshot: 'Tarihsel gizli ziyaret', customerNameSnapshot: 'Tarihsel klinik',
          plannedContact: { id: 'private-contact', name: 'Gizli doktor', title: null }, metContact: null,
        }, items: [{ id: 'line-1', productId: 'product-1', quantity: '15', name: 'Tarihsel ürün',
          sku: null, brand: null, model: null, unit: null }] });
    });
    await renderRealtimeScreen(card, source, fetch);
    expect(host.textContent).toContain('Eski gizli ziyaret');
    mode = 'pending';
    await act(async () => {
      source.emitJobUpdateFor('1', 'another-owned-historical-sale', 'sale-origin-context:' + staffUser.id);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).not.toContain('Eski gizli ziyaret');
    expect(host.textContent).not.toContain('Gizli doktor');
    expect(host.querySelector('a[href*="private-source"]')).toBeNull();
    expect(host.textContent).toContain('Kaynak ziyaret erişimi doğrulanıyor');
    expect(host.textContent).toContain('Tarihsel ürün');
    await act(async () => { failRefresh(Response.json({ error: 'Geçici hata', code: 'UNAVAILABLE' }, { status: 503 }));
      await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).not.toContain('Tarihsel gizli ziyaret');
    mode = 'restricted';
    await act(async () => { source.emitJobUpdateFor('2', card.id, 'sale-origin-context:' + staffUser.id);
      await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).toContain('Kaynak ziyarete erişiminiz yok');
    mode = 'restored';
    await act(async () => { source.emitJobUpdateFor('3', card.id, 'sale-origin-context:' + staffUser.id);
      await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).toContain('Güncel ziyaret');
  });

  it('clears an open Sale when current-access reconciliation returns 404 after reassignment', async () => {
    const card: JobCard = { ...job, type: 'SALE', title: 'Private agreement', scheduledAt: null,
      scheduledEndsAt: null, status: 'ACCEPTED', workflowContext: staffContext('ACCEPTED') };
    const base = mockDetailFetch(card);
    let revoked = false;
    const source = new FakeRealtimeEventSource();
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (revoked && detailUrlMatches(String(input), card.id)) {
        return Response.json({ code: 'JOB_CARD_NOT_FOUND', error: 'JobCard bulunamadı.' }, { status: 404 });
      }
      if (String(input).includes('/sale-details')) return Response.json({
        jobCardId: card.id, jobCardVersion: card.version, soldAt: '2026-07-17T08:00:00.000Z', saleContact: null,
        sourceVisit: { access: 'RESTRICTED', kind: 'SALE_FROM_VISIT' }, items: [],
      });
      return base(input);
    });
    await renderRealtimeScreen(card, source, fetch);
    expect(host.textContent).toContain('Private agreement');
    revoked = true;
    await act(async () => { source.emitJobUpdateFor('1', staffUser.id, 'sale-origin-context:' + staffUser.id);
      await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).not.toContain('Private agreement');
    expect(host.textContent).toContain('JobCard bulunamadı.');
  });

  it.each([404, 503])('stops concurrent realtime drain retries after HTTP %s', async (status) => {
    const card: JobCard = { ...job, type: 'SALE', title: 'Private agreement', scheduledAt: null,
      scheduledEndsAt: null, status: 'ACCEPTED', workflowContext: staffContext('ACCEPTED') };
    const base = mockDetailFetch(card);
    const source = new FakeRealtimeEventSource();
    let revoked = false, reads = 0;
    let resolve!: (value: Response) => void;
    const blocked = new Promise<Response>((done) => { resolve = done; });
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (revoked && detailUrlMatches(String(input), card.id)) {
        reads += 1;
        if (reads === 1) return blocked;
        if (reads > 5) return new Promise<Response>(() => {});
        return Response.json({code:'JOB_CARD_NOT_FOUND',error:'Read failed'}, {status});
      }
      if (String(input).includes('/sale-details')) return Response.json({
        jobCardId:card.id,jobCardVersion:card.version,soldAt:'2026-07-17T08:00:00.000Z',saleContact:null,
        sourceVisit:{access:'RESTRICTED',kind:'SALE_FROM_VISIT'},items:[],
      });
      return base(input);
    });
    await renderRealtimeScreen(card, source, fetch); revoked = true;
    await act(async () => { source.emitJobUpdateFor('1',card.id); await Promise.resolve(); });
    await act(async () => { source.emitJobUpdateFor('2',card.id); await Promise.resolve(); });
    await act(async () => { resolve(Response.json({code:'JOB_CARD_NOT_FOUND',error:'Read failed'}, {status}));
      await new Promise((done) => setTimeout(done,20)); });
    expect(reads).toBe(1);
    expect(host.textContent?.includes('Private agreement')).toBe(status !== 404);
  });

  it('clears an open visit when current-access reconciliation returns 404 after reassignment', async () => {
    const meeting = inProgressMeeting();
    const base = mockDetailFetch(meeting, { meeting: meetingDetails });
    let revoked = false;
    const source = new FakeRealtimeEventSource();
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (revoked && detailUrlMatches(String(input), meeting.id)) {
        return Response.json({ code: 'JOB_CARD_NOT_FOUND', error: 'JobCard bulunamadı.' }, { status: 404 });
      }
      return base(input);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    expect(host.textContent).toContain('Satış görüşmesi detayı');
    revoked = true;
    await act(async () => { source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(host.textContent).not.toContain('Satış görüşmesi detayı');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).toContain('JobCard bulunamadı.');
  });

  it('marks entity notifications read after successful job detail resolution', async () => {
    const base = mockDetailFetch(job);
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/notifications/read-by-entity')) {
        expect(String(init?.method ?? 'GET').toUpperCase()).toBe('POST');
        return new Response(null, { status: 204 });
      }
      return base(input);
    });
    await renderScreen(job, staffUser, fetch);
    expect(host.textContent).toContain(job.title);
    expect(fetch.mock.calls.some(([input]) => withoutSaleCapability(String(input)).endsWith('/api/notifications/read-by-entity'))).toBe(true);
  });

  it('does not reconcile when job detail resolution fails', async () => {
    const base = mockDetailFetch(job);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/notifications/read-by-entity')) return new Response(null, { status: 204 });
      if (detailUrlMatches(url, job.id)) {
        return new Response(JSON.stringify({ error: 'İş bulunamadı.', code: 'NOT_FOUND' }), {
          status: 404, headers: { 'content-type': 'application/json' },
        });
      }
      return base(input);
    });
    await renderScreen(job, staffUser, fetch);
    expect(host.textContent).not.toContain(job.title);
    expect(fetch.mock.calls.some(([input]) => withoutSaleCapability(String(input)).endsWith('/api/notifications/read-by-entity'))).toBe(false);
  });

  it('keeps the job usable when reconciliation fails', async () => {
    const base = mockDetailFetch(job);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/notifications/read-by-entity')) {
        return new Response(JSON.stringify({ error: 'Hata.', code: 'REQUEST_FAILED' }), {
          status: 500, headers: { 'content-type': 'application/json' },
        });
      }
      return base(input);
    });
    await renderScreen(job, staffUser, fetch);
    expect(host.textContent).toContain(job.title);
    expect(host.textContent).not.toContain('Hata.');
  });

  it('stale previous job resolution cannot reconcile', async () => {
    const card2 = { ...job, id: 'job-2', title: 'İkinci iş' };
    const base2 = mockDetailFetch(card2);
    let resolveFirst!: (value: Response) => void;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/notifications/read-by-entity')) return new Response(null, { status: 204 });
      if (detailUrlMatches(url, 'job-1')) {
        return new Promise<Response>((resolve) => { resolveFirst = resolve; });
      }
      return base2(input);
    });
    vi.stubGlobal('fetch', fetch);
    const screenProps = { user: staffUser, onBack: () => {}, onChanged: () => {} };
    await act(async () => {
      root.render(<JobDetailScreen jobId="job-1" {...screenProps} />);
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<JobDetailScreen jobId="job-2" {...screenProps} />);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('İkinci iş');
    await act(async () => { resolveFirst(Response.json(job)); });
    await act(async () => {});
    const reconciliations = fetch.mock.calls.filter(([input]) =>
      withoutSaleCapability(String(input)).endsWith('/api/notifications/read-by-entity'));
    expect(reconciliations).toHaveLength(1);
    expect(JSON.parse(String(reconciliations[0]![1]?.body))).toEqual({
      entityType: 'job-card', entityId: 'job-2',
    });
  });

  it('shows the invalidation action only to Admin on an operational JobCard', async () => {
    const baseFetch = mockDetailFetch(job);
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/follow-ups')) {
        return Response.json({ items: [], total: 0, limit: 100, offset: 0 });
      }
      return baseFetch(input);
    });
    await renderScreen(job, adminUser, fetch);
    expect(host.querySelector('[data-job-invalidation="true"]')).not.toBeNull();
    expect(host.textContent).toContain('Geçersiz olarak işaretle');
  });

  it('does not render the Admin invalidation action for Manager or Staff', async () => {
    await renderScreen(job, managerUser);
    expect(host.querySelector('[data-job-invalidation="true"]')).toBeNull();
  });

  it('shows canonical not-found error without rendering push title/body as job content', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/job-cards/')) {
        return new Response(JSON.stringify({
          code: 'JOB_CARD_NOT_FOUND',
          error: 'JobCard bulunamadı.',
        }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="22222222-2222-4222-8222-222222222222"
          user={staffUser}
          onBack={() => {}}
          onChanged={() => {}}
        />,
      );
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('İş yüklenemedi');
    expect(host.textContent).toContain('JobCard bulunamadı.');
    expect(host.textContent).not.toContain('Yeni iş atandı');
    expect(host.textContent).not.toContain('Size yeni bir iş atandı.');
    expect(host.querySelector('.job-detail-content')).toBeNull();
  });

  it('treats unauthorized/cross-tenant JobCard responses as opaque not-found without job data', async () => {
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/api/job-cards/')) {
        // Backend uses opaque not-found for unauthorized/cross-tenant access.
        return new Response(JSON.stringify({
          code: 'JOB_CARD_NOT_FOUND',
          error: 'JobCard bulunamadı.',
        }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="33333333-3333-4333-8333-333333333333"
          user={staffUser}
          onBack={() => {}}
          onChanged={() => {}}
        />,
      );
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('İş yüklenemedi');
    expect(host.textContent).not.toContain('ABC Klinik ürün teslimi');
    expect(host.querySelector('.job-detail-content')).toBeNull();
  });

  async function renderRealtimeScreen(card: JobCard, source: FakeRealtimeEventSource, fetch = mockDetailFetch(card), user: CurrentUser = staffUser) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId={card.id} user={user} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    if (card.type === 'SALES_MEETING') await act(async () => vi.dynamicImportSettled());
    return fetch;
  }

  it('renders missing acceptance and staff responsibility before structured records', async () => {
    const card = inProgressMeeting({ acceptedAt: null, startedAt: '2026-07-17T09:00:00.000Z' });
    await renderDetail(card);
    expect(host.querySelector('h1')?.textContent).toBe(card.title);
    const steps = host.querySelector('.servora-workflow-steps');
    expect(steps).not.toBeNull();
    const list = steps?.querySelector(
      'ol[aria-label="İş süreci"], [role="list"][aria-label="İş süreci"]',
    );
    expect(list).not.toBeNull();
    const listItems = list?.querySelectorAll('li, [role="listitem"]');
    expect((listItems?.length ?? 0) >= 1).toBe(true);
    expect(
      Array.from(listItems ?? []).filter(
        (item) => item.getAttribute('aria-current') === 'step',
      ),
    ).toHaveLength(1);
    expect(steps?.textContent).toContain('Kabul bilgisi kaydedilmemiş');
    expect(steps?.textContent).not.toContain('Planlama atlandı');
    const current = list?.querySelector('[aria-current="step"]');
    expect(current?.textContent).toContain('Uygulanıyor');
    expect(host.querySelector('h2')?.textContent === 'Şimdi sizden beklenen'
      || Array.from(host.querySelectorAll('h2')).some((el) => el.textContent === 'Şimdi sizden beklenen')).toBe(true);
    expect(host.textContent).toContain(
      'İş yönetici kontrolüne geçecek ve kontrol sona erene kadar kayıtlar düzenlenemeyecektir.',
    );
    expect(buttonByName(host, 'Kontrole gönder')).not.toBeNull();
    expect(host.querySelector('.servora-record-descriptions[aria-label="İş kayıt bilgileri"]'))
      .not.toBeNull();
    const stepsEl = host.querySelector('.servora-workflow-steps');
    const responsibilityEl = Array.from(host.querySelectorAll('h2'))
      .find((el) => el.textContent === 'Şimdi sizden beklenen');
    const deliveryOrMeeting = Array.from(host.querySelectorAll('h2'))
      .find((el) => el.textContent === 'Teslim bilgileri' || el.textContent === 'Görüşme sonucu');
    expect(stepsEl).not.toBeNull();
    expect(responsibilityEl).not.toBeNull();
    expect(
      (stepsEl?.compareDocumentPosition(responsibilityEl!) ?? 0)
        & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    if (deliveryOrMeeting) {
      expect(
        (responsibilityEl!.compareDocumentPosition(deliveryOrMeeting)
          & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      ).toBe(true);
    }
  });

  it('keeps record description labels, order, and fallbacks across job types in a narrow host', async () => {
    const longCustomer = 'Çok Uzun İsimli Demo Diş Hastanesi ve Polikliniği';
    const longStaff = 'Ayşe Çok Uzun Soyadlı Personel';

    const delivery: JobCard = {
      ...job,
      title: 'Ürün teslimi kayıt özeti',
      description: 'Teslim notu: iki kutu örnek ürün',
      priority: 'high',
      customer: { id: 'c1', name: longCustomer },
      assignee: { id: 's1', name: longStaff },
      contact: null,
    };
    const task: JobCard = {
      ...generalTask,
      description: 'Doktorun kararını öğren ve sonucu karta yaz.',
      customer: { id: 'c1', name: longCustomer },
      assignee: { id: 's1', name: longStaff },
      contact: { id: 'contact-1', name: 'Dr. Deniz Yılmaz Unvan Test' },
    };
    const meeting: JobCard = {
      ...inProgressMeeting(),
      engagementKind: 'CUSTOMER_VISIT',
      description: null,
      customer: { id: 'c1', name: longCustomer },
      assignee: { id: 's1', name: longStaff },
      contact: null,
      scheduledAt: '2026-07-20T09:00:00.000Z',
    };

    for (const card of [delivery, task, meeting]) {
      await renderDetail(card);
      const hostEl = host.querySelector('.servora-record-descriptions-host');
      const records = host.querySelector('.servora-record-descriptions[aria-label="İş kayıt bilgileri"]');
      expect(hostEl).not.toBeNull();
      expect(hostEl?.getAttribute('data-column-count')).toBe('1');
      expect(records).not.toBeNull();

      const text = records?.textContent ?? '';
      expect(text).toContain('Durum');
      expect(text).toContain('Sorumlu personel');
      expect(text).toContain(longStaff);
      expect(text).toContain('Öncelik');
      expect(text).toContain('Müşteri');
      expect(text).toContain(longCustomer);
      expect(text).toContain('Açıklama');

      expect(text.indexOf('Durum')).toBeLessThan(text.indexOf('Sorumlu personel'));
      expect(text.indexOf('Sorumlu personel')).toBeLessThan(text.indexOf('Öncelik'));
      expect(text.indexOf('Müşteri')).toBeLessThan(text.indexOf('Açıklama'));
    }

    await renderDetail(delivery);
    const deliveryRecords = host.querySelector('.servora-record-descriptions')?.textContent ?? '';
    expect(deliveryRecords).toContain('Teslim notu: iki kutu örnek ürün');
    expect(deliveryRecords).toContain('Yüksek');

    await renderDetail(task);
    const taskRecords = host.querySelector('.servora-record-descriptions')?.textContent ?? '';
    expect(taskRecords).toContain('Doktorun kararını öğren');
    expect(taskRecords).toContain('Dr. Deniz Yılmaz Unvan Test');
    expect(taskRecords).toContain('İlgili kişi');

    await renderDetail(meeting);
    const meetingRecords = host.querySelector('.servora-record-descriptions')?.textContent ?? '';
    expect(meetingRecords).toContain('Görüşme türü');
    expect(meetingRecords).toContain('Görüşülecek kişi');
    expect(meetingRecords).toContain('Belirtilmedi');
    expect(meetingRecords).toContain('Müşteri / kurum ziyareti');
  });

  it('refreshes an idle matching detail from canonical REST truth', async () => {
    const source = new FakeRealtimeEventSource();
    const fetch = await renderRealtimeScreen(job, source);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(jobRequests()).toHaveLength(2);
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('preserves an open meeting editor and offers an explicit realtime reload', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const fetch = await renderRealtimeScreen(meeting, source, mockDetailFetch(meeting, { meeting: meetingDetails }));
    const edit = buttonByName(host, 'Görüşmeyi düzenle');
    expect(edit).not.toBeNull();
    await act(async () => { edit?.click(); await Promise.resolve(); });
    expect(host.textContent).toContain('Görüşmeyi düzenle');
    const jobRequestsBeforeEvent = fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1')).length;

    await act(async () => { source.emitJobUpdate('1'); await Promise.resolve(); });

    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.');
    expect(host.textContent).toContain('En güncel bilgileri yükle');
    expect(fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'))).toHaveLength(jobRequestsBeforeEvent + 1);

    await act(async () => {
      buttonByName(host, 'En güncel bilgileri yükle')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1')))
      .toHaveLength(jobRequestsBeforeEvent + 2);
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi.');
  });

  it('does not show a remote-conflict banner when the originating lifecycle invalidation arrives before the accept response', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? job : accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);
    expect(buttonByName(host, 'İşi kabul et')).not.toBeNull();

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    expect(acceptBodies).toHaveLength(1);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });

    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Kabul edildi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).not.toContain('Açık düzenlemeniz korunuyor');
    expect(host.textContent).not.toContain('En güncel bilgileri yükle');
    expect(acceptBodies).toHaveLength(1);
    expect(jobRequests().length).toBeLessThanOrEqual(2);
  });

  it('does not refetch detail or show a banner after a successful accept without invalidation', async () => {
    const source = new FakeRealtimeEventSource();
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return Response.json(accepted);
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Kabul edildi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(1);
  });

  it('coalesces multiple invalidations during one mutation into a single reconciliation fetch', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? job : accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      source.emitJobUpdate('2');
      source.emitJobUpdate('3');
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(acceptBodies).toHaveLength(1);
    expect(jobRequests().length).toBeLessThanOrEqual(2);
  });

  it('applies newer canonical truth returned by the post-mutation reconciliation refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const newer: JobCard = {
      ...accepted,
      version: accepted.version + 1,
      title: 'Başka oturumda güncellenen teslim',
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? job : newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Başka oturumda güncellenen teslim');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('shows an unresolved banner when the post-mutation reconciliation refresh fails', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests > 1) throw new TypeError('network');
        return Response.json(job);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    // UI-010 P-2: a failed canonical read is reported as a failed update with
    // its retry action, never as a kept draft.
    expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
    expect(buttonByName(host, 'Tekrar dene')).not.toBeNull();
  });

  it('UI-FEEDBACK/A: an older realtime 403 during an in-flight command does not suppress its receipt', async () => {
    const source = new FakeRealtimeEventSource();
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let releaseRealtime: (value: Response) => void = () => {};
    const realtimeGate = new Promise<Response>((resolve) => { releaseRealtime = resolve; });
    let acceptPosts = 0;
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptPosts += 1;
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(job);
        // The realtime read started before the command answered fails with 403…
        if (jobCardRequests === 2) return realtimeGate;
        // …but the reconcile after the committed command succeeds.
        return Response.json(accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);

    // The realtime read starts before the command and is still in flight…
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(2);
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    // …and answers 403 while the command is pending.
    await act(async () => {
      releaseRealtime(Response.json({ error: 'Bu işe erişiminiz yok.', code: 'FORBIDDEN' }, { status: 403 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(acceptPosts).toBe(1);
    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('İşin güncel kaydına artık erişilemiyor.');
  });

  it('clears stale state after a mutation conflict with a deferred invalidation', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    const newer: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      title: 'Çakışma sonrası güncel teslim',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return Response.json({
          code: 'VERSION_CONFLICT',
          error: 'İş başka bir işlemle güncellendi.',
        }, { status: 409, headers: { 'Content-Type': 'application/json' } });
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? job : newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Çakışma sonrası güncel teslim');
    expect(host.textContent).toContain('İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.');
    expect(host.textContent).not.toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('keeps the retryable action id when a matching event arrives while the accept request is pending and the request fails', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let rejectAccept: (reason?: unknown) => void = () => {};
    const acceptGate = new Promise<Response>((_, reject) => { rejectAccept = reject; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        if (acceptBodies.length === 1) return acceptGate;
        return Response.json(accepted);
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? job : accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      rejectAccept(new TypeError('offline'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Sunucuya ulaşılamadı');
    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi');

    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(acceptBodies).toHaveLength(2);
    expect(acceptBodies[1]).toEqual(acceptBodies[0]);
    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('freezes an ambiguous reason attempt and replays its original fields after realtime refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const card: JobCard = {
      ...waitingApprovalJob(),
      workflowContext: contextWith({
        allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...baseLifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          submittedBy: { id: 's1', name: 'Ayşe Personel' },
        },
        submissionReadiness: null,
      }),
    };
    const refreshed = {
      ...card,
      title: 'Başka oturumda güncellenen düzeltme',
      version: card.version + 1,
    };
    const resumed = {
      ...refreshed,
      status: 'IN_PROGRESS' as const,
      version: refreshed.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const bodies: Array<Record<string, unknown>> = [];
    let detailRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/meeting-details')) return Response.json({ ...meetingDetails, jobCardVersion: refreshed.version });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/request-revision') && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) throw new TypeError('offline');
        return Response.json(resumed);
      }
      if (detailUrlMatches(url, 'job-1')) {
        detailRequests += 1;
        return Response.json(detailRequests === 1 ? card : refreshed);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(card, source, fetch, managerUser);

    await act(async () => {
      buttonByName(host, 'Düzeltme için personele geri gönder')?.click();
      await Promise.resolve();
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Yeni miktar notu');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      buttonByName(dialog, 'Düzeltme için geri gönder')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.textContent).toContain('İşlemin sonucu henüz doğrulanamadı');

    await act(async () => {
      source.emitJobUpdate('retryable-revision');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const retryDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const frozenReason = retryDialog.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(frozenReason.value).toBe('Yeni miktar notu');
    expect(frozenReason.disabled).toBe(true);
    const retry = buttonByName(retryDialog, 'Özgün isteği tekrar dene');
    expect(retry).not.toBeNull();

    await act(async () => {
      retry?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[0]).toMatchObject({
      expectedVersion: card.version,
      revisionReason: 'Yeni miktar notu',
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('İş düzeltme için personele geri gönderildi.');
  });

  it('keeps a non-dialog transport attempt retryable until the original command succeeds', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const started: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const bodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) throw new TypeError('offline');
        return Response.json(started);
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    const start = buttonByName(host, 'İşi başlat')!;
    await act(async () => {
      start.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('İşlemin sonucu henüz doğrulanamadı');
    expect(buttonByName(host, 'Özgün isteği tekrar dene')).not.toBeNull();
    expect(bodies).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(host.textContent).toContain('İş uygulanmaya başladı.');
    expect(host.textContent).not.toContain('İşlemin sonucu henüz doğrulanamadı');
  });

  it('replays a payload-bearing follow-up proposal unchanged after an ambiguous submit', async () => {
    const meeting = inProgressMeeting();
    const submission = {
      ...meeting,
      engagementKind: 'CUSTOMER_VISIT' as const,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const next = {
      ...submission,
      status: 'WAITING_APPROVAL' as const,
      version: submission.version + 1,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T12:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const bodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          outcome: 'FOLLOW_UP_REQUIRED',
          unsuccessfulReason: 'REQUESTED_LATER',
          meetingSummary: 'Takip gerekli',
          jobCardVersion: submission.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/follow-up-suggestion')) {
        return Response.json({
          scheduledAt: '2026-07-25T10:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: 's1',
          followUpInstructions: 'Takip görüşmesini planla',
          evaluation: {
            level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) throw new TypeError('offline');
        return Response.json(next);
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(submission);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(submission, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reasonTextareas = dialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const reason = reasonTextareas.item(reasonTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görüşme tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'Kontrole gönder')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      note: 'Görüşme tamamlandı',
      followUpProposal: {
        type: 'SALES_MEETING',
        assignedTo: 's1',
        followUpInstructions: 'Takip görüşmesini planla',
      },
    });
    expect(buttonByName(host, 'Özgün isteği tekrar dene')).not.toBeNull();

    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  it('follows up with a second canonical fetch when a new invalidation arrives while reconciliation is in flight', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const newer: JobCard = {
      ...accepted,
      version: accepted.version + 1,
      title: 'Drain sırasında gelen güncelleme',
    };
    let resolveDrainGet: (value: Response) => void = () => {};
    const drainGetGate = new Promise<Response>((resolve) => { resolveDrainGet = resolve; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(job);
        if (jobCardRequests === 2) return drainGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      source.emitJobUpdate('2');
      await Promise.resolve();
    });
    await act(async () => {
      resolveDrainGet(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Drain sırasında gelen güncelleme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests().length).toBe(3);
    expect(acceptBodies).toHaveLength(1);
  });

  it('does not let a stale idle refresh overwrite a completed mutation response and still reconciles pending generation', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let resolveIdleGet: (value: Response) => void = () => {};
    const idleGetGate = new Promise<Response>((resolve) => { resolveIdleGet = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(job);
        if (jobCardRequests === 2) return idleGetGate;
        return Response.json(accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(2);
    await act(async () => {
      resolveIdleGet(Response.json(job));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Kabul edildi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(acceptBodies).toHaveLength(1);
    expect(jobRequests()).toHaveLength(3);
  });

  it('follows up when an invalidation arrives during the delivered-at post-mutation refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const deliveredAt = '2026-07-18T10:30';
    const savedAt = new Date(deliveredAt).toISOString();
    const inProgress: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: job.version + 2,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, {
        allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    };
    const newer: JobCard = {
      ...inProgress,
      version: inProgress.version + 1,
      title: 'Teslim kaydı sonrası güncel teslim',
    };
    let resolvePatch: (value: Response) => void = () => {};
    const patchGate = new Promise<Response>((resolve) => { resolvePatch = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    const patchBodies: Array<Record<string, unknown>> = [];
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items/i1') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return patchGate;
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: [{ ...item, deliveredAt: jobCardRequests >= 3 ? savedAt : null }] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(inProgress);
        if (jobCardRequests === 2) return refreshGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(inProgress, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      const input = host.querySelector('#delivery-actual-at-i1') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(input, deliveredAt);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await Promise.resolve();
    });
    expect(patchBodies).toHaveLength(1);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolvePatch(Response.json({ item: { ...item, deliveredAt: savedAt }, jobCardVersion: inProgress.version + 1 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      source.emitJobUpdate('2');
      await Promise.resolve();
    });
    await act(async () => {
      resolveRefreshGet(Response.json(inProgress));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
    expect(host.textContent).toContain('Teslim kaydı sonrası güncel teslim');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(3);
    expect(patchBodies).toEqual([{ expectedVersion: inProgress.version, deliveredAt: savedAt }]);
    const current = host.querySelector<HTMLInputElement>('#delivery-actual-at-i1')!;
    const label = new Date(savedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    expect(current.closest('form')?.querySelector('.field-hint')?.textContent).toBe('Kaydedildi: ' + label);
    expect(current.value).toBe(deliveredAt);
    expect(current.disabled).toBe(false);
  });

  it('follows up when an invalidation arrives during the meeting-save refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Görüşme kaydı sonrası güncel görüşme',
    };
    let resolvePatch: (value: Response) => void = () => {};
    const patchGate = new Promise<Response>((resolve) => { resolvePatch = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    const patchBodies: Array<Record<string, unknown>> = [];
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return patchGate;
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 3 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(meeting);
        if (jobCardRequests === 2) return refreshGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));

    await openMeetingDrawer(host);
    await act(async () => {
      const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(summary, 'Güncel görüşme özeti');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Görüşme sonucunu kaydet')?.click();
      await Promise.resolve();
    });
    expect(patchBodies).toHaveLength(1);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolvePatch(Response.json({
        jobCardId: 'job-1', meetingAt: '2026-07-16T10:00:00.000Z', outcome: 'POSITIVE',
        meetingSummary: 'Güncel görüşme özeti', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: meeting.version,
      }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      source.emitJobUpdate('2');
      await Promise.resolve();
    });
    await act(async () => {
      resolveRefreshGet(Response.json(meeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Görüşme sonucu kaydedildi.');
    expect(host.textContent).toContain('Görüşme kaydı sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(3);
  });

  it('settles a matching invalidation after saving the delivered-at time without a phantom later refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const deliveredAt = '2026-07-18T10:30';
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    };
    let resolvePatch: (value: Response) => void = () => {};
    const patchGate = new Promise<Response>((resolve) => { resolvePatch = resolve; });
    const patchBodies: Array<Record<string, unknown>> = [];
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items/i1') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return patchGate;
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: [{ ...item, deliveredAt: null }] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? accepted : accepted);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(accepted, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      const input = host.querySelector('#delivery-actual-at-i1') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(input, deliveredAt);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await Promise.resolve();
    });
    expect(patchBodies).toHaveLength(1);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolvePatch(Response.json({ item: { ...item, deliveredAt: '2026-07-18T10:30:00.000Z' }, jobCardVersion: accepted.version + 1 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(2);
  });

  it.each(['manual', 'realtime'])('automatically reconciles a pending update and announces the newer record after a delivery response is lost · %s', async mode => {
    const source = new FakeRealtimeEventSource();
    const deliveredAt = '2026-07-18T10:30';
    const active: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: job.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T08:45:00.000Z',
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    };
    let rejectPatch: (reason?: unknown) => void = () => {};
    const patchGate = new Promise<Response>((_, reject) => { rejectPatch = reject; });
    const patchBodies: Array<Record<string, unknown>> = [];
    let detailReads = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items/i1') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return patchGate;
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: [{ ...item, deliveredAt: null }] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        detailReads += 1;
        if (detailReads === 3) return Response.json({}, { status: 503 });
        return Response.json(detailReads === 1 ? active : {
          ...active, version: active.version + 1, title: 'Güncel teslim başlığı',
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(active, source, fetch);

    await act(async () => {
      const input = host.querySelector('#delivery-actual-at-i1') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(input, deliveredAt);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await Promise.resolve();
    });
    expect(patchBodies).toHaveLength(1);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      rejectPatch(new TypeError('offline'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // A newer record does not tell us whether our PATCH committed.
    const notice = host.querySelector('[data-job-detail-committed-refresh="true"]');
    expect(notice?.getAttribute('role')).toBe('status');
    expect(notice?.textContent).toContain('Güncel bilgiler yüklendi. Teslim zamanının sonucu doğrulanamadı.');
    expect(host.querySelector<HTMLButtonElement>('.delivery-actual-time-form button[type=submit]')?.disabled).toBe(true);
    expect(detailReads).toBe(2);
    expect(patchBodies).toHaveLength(1);
    expect(host.querySelector('[data-job-detail-realtime-stale]')).toBeNull();

    expect(host.textContent).toContain('Güncel teslim başlığı');
    expect(host.querySelector('[data-job-detail-realtime-refreshed="true"]')).toBeNull();
    await act(async () => {
      if (mode === 'manual') notice!.querySelector('button')!.click();
      else source.emitJobUpdate('2');
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    expect(detailReads).toBe(3);
    expect(host.textContent).not.toContain('Güncel bilgiler yüklendi.');
    expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
    expect(host.textContent).toContain('Teslim zamanının sonucu doğrulanamadı.');
    expect(patchBodies).toHaveLength(1);
  });

  it('defers a pending update while the meeting write requires an exact retry', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    let rejectPatch: (reason?: unknown) => void = () => {};
    const patchGate = new Promise<Response>((_, reject) => { rejectPatch = reject; });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details') && init?.method === 'PATCH') return patchGate;
      if (url.includes('/meeting-details')) return Response.json(meetingDetails);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    await openMeetingDrawer(host);
    await act(async () => {
      const summary = host.querySelector('#meeting-summary') as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(summary, 'Güncel görüşme özeti');
      summary.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Görüşme sonucunu kaydet')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      rejectPatch(new TypeError('offline'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });


    const drawer = host.querySelector('[role="dialog"]')!;
    expect(drawer.querySelector('[role="status"]')?.textContent).toContain('özgün isteği tekrar deneyin.');
    expect(buttonByName(drawer, 'Özgün isteği tekrar dene')).not.toBeNull();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(1);
    expect(fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'))).toHaveLength(1);
  });

  it('applies newer canonical truth after withdraw-and-edit with a concurrent event', async () => {
    const source = new FakeRealtimeEventSource();
    const waiting = waitingApprovalJob();
    const meeting = {
      ...waiting,
      type: 'SALES_MEETING' as const,
      engagementKind: 'SALES_MEETING' as const,
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_MEETING_RESULT', 'VIEW_NOTES'],
        lifecycle: {
          ...baseLifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          submittedBy: { id: 's1', name: 'Ayşe Personel' },
        },
        submissionReadiness: null,
      }),
    };
    let resolveWithdraw: (value: Response) => void = () => {};
    const withdrawGate = new Promise<Response>((resolve) => { resolveWithdraw = resolve; });
    const withdrawBodies: Array<Record<string, unknown>> = [];
    const withdrawn: JobCard = {
      ...meeting,
      status: 'IN_PROGRESS',
      version: meeting.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: null,
        submittedBy: null,
      }),
    };
    const newer: JobCard = {
      ...withdrawn,
      version: withdrawn.version + 1,
      title: 'Geri çekme sonrası güncel görüşme',
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          jobCardVersion: jobCardRequests >= 2 ? newer.version : meeting.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/withdraw-from-approval') && init?.method === 'POST') {
        withdrawBodies.push(JSON.parse(String(init.body)));
        return withdrawGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests === 1 ? meeting : newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(meeting, source, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrolden geri çek ve düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Geri çek ve düzenle')?.click();
      await Promise.resolve();
    });
    expect(withdrawBodies).toHaveLength(1);
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveWithdraw(Response.json(withdrawn));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Geri çekme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('follows up when an invalidation arrives during the lifecycle START refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedMeeting: JobCard = {
      ...inProgressMeeting(),
      status: 'ACCEPTED',
      version: 3,
      title: 'Başlatılacak görüşme',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: false }),
    };
    const started: JobCard = {
      ...acceptedMeeting,
      status: 'IN_PROGRESS',
      version: acceptedMeeting.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const newer: JobCard = {
      ...started,
      version: started.version + 1,
      title: 'Başlatma sonrası güncel görüşme',
    };
    let resolveStart: (value: Response) => void = () => {};
    const startGate = new Promise<Response>((resolve) => { resolveStart = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    const startBodies: Array<Record<string, unknown>> = [];
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests === 2 ? started.version : newer.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return startGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(acceptedMeeting);
        if (jobCardRequests === 2) return refreshGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(acceptedMeeting, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
    });
    expect(startBodies).toHaveLength(1);
    await act(async () => {
      resolveStart(Response.json(started));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveRefreshGet(Response.json(started));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş uygulanmaya başladı');
    expect(host.textContent).toContain('Başlatma sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(3);
  });

  it('reconciles an invalidation that arrives during an explicit stale reload', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Yeniden yükleme sonrası güncel görüşme',
    };
    let resolveReloadGet: (value: Response) => void = () => {};
    const reloadGetGate = new Promise<Response>((resolve) => { resolveReloadGet = resolve; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 4 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests <= 2) return Response.json(meeting);
        if (jobCardRequests === 3) return reloadGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));

    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).toContain('En güncel bilgileri yükle');
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      buttonByName(host, 'En güncel bilgileri yükle')?.click();
      await Promise.resolve();
    });
    expect(jobRequests()).toHaveLength(3);

    await act(async () => {
      source.emitJobUpdate('2');
      await Promise.resolve();
    });
    await act(async () => {
      resolveReloadGet(Response.json(meeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Yeniden yükleme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobRequests()).toHaveLength(4);
  });

  it('waits for the active drain follow-up before completing the mutation success path', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptBodies: Array<Record<string, unknown>> = [];
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let resolveIdleGet: (value: Response) => void = () => {};
    const idleGetGate = new Promise<Response>((resolve) => { resolveIdleGet = resolve; });
    let resolveFollowUpGet: (value: Response) => void = () => {};
    const followUpGetGate = new Promise<Response>((resolve) => { resolveFollowUpGet = resolve; });
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(job);
        if (jobCardRequests === 2) return idleGetGate;
        return followUpGetGate;
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(jobRequests()).toHaveLength(2);

    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      resolveIdleGet(Response.json(job));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(3);
    expect(host.textContent).not.toContain('İş kabul edildi.');

    await act(async () => {
      resolveFollowUpGet(Response.json(accepted));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).toContain('Kabul edildi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(acceptBodies).toHaveLength(1);
  });

  it('bounds a continuous invalidation storm without losing the unresolved banner', async () => {
    const source = new FakeRealtimeEventSource();
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const gates: Array<{ resolve: (value: Response) => void }> = [];
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(job);
        const gate: { resolve: (value: Response) => void } = { resolve: () => {} };
        gates.push(gate);
        return new Promise<Response>((resolve) => { gate.resolve = resolve; });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(job, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(gates).toHaveLength(1);

    for (let i = 0; i < 4; i += 1) {
      await act(async () => {
        source.emitJobUpdate(String(i + 2));
        await Promise.resolve();
      });
      await act(async () => {
        gates[i]?.resolve(Response.json(accepted));
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    expect(gates.length).toBeLessThanOrEqual(4);
    // UI-010 P-1/P-2: a drain that cannot settle within its bounded rounds is
    // a failed update with its retry action, not a kept-draft notice.
    expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
    expect(buttonByName(host, 'Tekrar dene')).not.toBeNull();
    const settledCount = jobRequests().length;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobRequests()).toHaveLength(settledCount);
  });

  it.each([403, 404])('closes an open Staff schedule editor when realtime access returns %s', async (status) => {
    const source = new FakeRealtimeEventSource();
    const accepted = {
      ...job,
      status: 'ACCEPTED' as const,
      workflowContext: staffContext('ACCEPTED', {}, { allowedActions: ['EDIT_JOB_FIELDS'] }),
    };
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?') || url.includes('/activity?')) return Response.json(emptyPage);
      if (detailUrlMatches(url, 'job-1')) {
        if (!revoked) return Response.json(accepted);
        return Response.json({ code: 'JOB_CARD_NOT_FOUND', error: 'İş kaydına erişilemiyor.' }, { status });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    let revoked = false;
    await renderRealtimeScreen(accepted, source, fetch);
    await act(async () => { buttonByName(host, 'Değiştir')!.click(); });
    expect(host.querySelector('#job-scheduled-at')).not.toBeNull();

    revoked = true;
    await act(async () => {
      source.emitJobUpdate('1');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'))).toHaveLength(2);
    expect(host.textContent).toContain('İş kaydına erişilemiyor.');
    expect(host.querySelector('#job-scheduled-at')).toBeNull();
    expect(buttonByName(host, 'Tekrar dene')).toBeNull();
  });

  it.each(['explicit', 'version conflict', 'in-flight'] as const)(
    'adopts schedule changes after %s while keeping the draft until the next explicit save',
    async (mode) => {
      const source = new FakeRealtimeEventSource();
      const accepted: JobCard = {
        ...job,
        status: 'ACCEPTED',
        hasOpenOverdueIncident: true,
        scheduledAt: '2026-07-20T09:00:00.000Z',
        scheduledEndsAt: null,
        changeRequest: {
          id: 'request-1', reasonCode: 'VISIT_NOT_POSSIBLE', reasonText: 'Yeni plan gerekli',
          requestedAt: '2026-07-19T08:00:00.000Z', requestedBy: { id: 's1', name: 'Personel' },
        },
        workflowContext: staffContext('ACCEPTED', {}, { allowedActions: ['EDIT_JOB_FIELDS', 'RESOLVE_CHANGE_REQUEST'] }),
      };
      const intermediate = {
        ...accepted, version: accepted.version + 1,
        scheduledAt: '2026-07-22T09:00:00.000Z',
      };
      const newer = { ...intermediate, version: intermediate.version + 1, title: 'En yeni plan' };
      const committed = { ...newer, version: newer.version + 1, scheduledAt: '2026-07-21T10:00:00.000Z' };
      const patchBodies: Array<Record<string, unknown>> = [];
      let canonical: JobCard | Response = accepted;
      let gate: Promise<Response> | null = null;
      let resolveRead: (response: Response) => void = () => {};
      let detailReads = 0;
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
        if (url.includes('/notes?') || url.includes('/activity?')) return Response.json(emptyPage);
        if (url.endsWith('/api/job-cards/job-1') && init?.method === 'PATCH') {
          patchBodies.push(JSON.parse(String(init.body)));
          if (mode === 'version conflict' && patchBodies.length === 1) {
            canonical = newer;
            return Response.json({ code: 'VERSION_CONFLICT', error: 'Sürüm değişti.' }, { status: 409 });
          }
          canonical = committed;
          return Response.json(committed);
        }
        if (detailUrlMatches(url, 'job-1')) {
          detailReads += 1;
          if (gate !== null) {
            const response = gate;
            gate = null;
            return response;
          }
          return canonical instanceof Response ? canonical.clone() : Response.json(canonical);
        }
        throw new Error(`Unexpected request: ${url}`);
      });
      await renderRealtimeScreen(accepted, source, fetch, managerUser);

      if (mode === 'in-flight') {
        gate = new Promise((resolve) => { resolveRead = resolve; });
        await act(async () => source.emitJobUpdate('1'));
        expect(detailReads).toBe(2);
      }
      await act(async () => { buttonByName(host, 'Değiştir')!.click(); });
      function fill(id: string, value: string) {
        const input = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement;
        const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const draft = '2026-07-21T13:00';
      const reason = 'Personel ile plan yeniden doğrulandı.';
      await act(async () => fill('job-scheduled-at', draft));
      await act(async () => {
        fill('job-schedule-extension-reason', reason);
        host.querySelector<HTMLInputElement>('#job-schedule-resolve-change-request')!.click();
      });

      if (mode === 'explicit') {
        canonical = Response.json({ code: 'UNAVAILABLE', error: 'Okunamadı.' }, { status: 503 });
        await act(async () => {
          source.emitJobUpdate('1');
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        canonical = newer;
        await act(async () => {
          host.querySelector<HTMLButtonElement>('[data-job-detail-realtime-stale] button')!.click();
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      } else if (mode === 'version conflict') {
        await act(async () => { buttonByName(host, 'Planlanan zamanı kaydet')!.click(); });
      } else {
        canonical = newer;
        await act(async () => {
          source.emitJobUpdate('2');
          source.emitJobUpdate('3');
          resolveRead(Response.json(intermediate));
        });
        expect(detailReads).toBe(3);
      }

      expect(host.textContent).toContain(newer.title);
      expect(host.querySelector<HTMLInputElement>('#job-scheduled-at')?.value).toBe(draft);
      expect(host.querySelector<HTMLTextAreaElement>('#job-schedule-extension-reason')?.value).toBe(reason);
      expect(host.querySelector<HTMLInputElement>('#job-schedule-resolve-change-request')?.checked).toBe(false);
      expect(patchBodies).toHaveLength(mode === 'version conflict' ? 1 : 0);
      expect(host.querySelector('[data-schedule-draft-refresh="conflict"]')).not.toBeNull();

      await act(async () => { buttonByName(host, 'Planlanan zamanı kaydet')!.click(); });
      expect(patchBodies.at(-1)).toMatchObject({ expectedVersion: newer.version, deadlineExtensionReason: reason });
      expect(patchBodies.at(-1)).not.toHaveProperty('changeRequestResolution');
      expect(host.textContent).toContain('Planlanan zaman güncellendi.');
      expect(host.querySelector('[data-schedule-draft-refresh]')).toBeNull();

      await act(async () => fill('job-scheduled-at', '2026-07-24T13:00'));
      expect(host.querySelector<HTMLTextAreaElement>('#job-schedule-extension-reason')?.value).toBe('');
      expect(host.querySelector<HTMLInputElement>('#job-schedule-resolve-change-request')?.checked).toBe(true);
    },
  );

  it('reconciles access and canonical truth after a rejected save while preserving the open schedule draft', async () => {
    const source = new FakeRealtimeEventSource();
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    };
    let resolvePatch: (response: Response) => void = () => {};
    const patchGate = new Promise<Response>((resolve) => { resolvePatch = resolve; });
    const patchBodies: Array<Record<string, unknown>> = [];
    let detailReads = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(`/api/job-cards/${accepted.id}`) && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return patchGate;
      }
      if (detailUrlMatches(url, 'job-1')) {
        detailReads += 1;
        return Response.json(detailReads === 1 ? accepted : {
          ...accepted, version: accepted.version + 1, title: 'Başka oturumun planı',
        });
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderRealtimeScreen(accepted, source, fetch);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    const draft = '2026-07-21T13:00';
    await act(async () => {
      const input = document.getElementById('job-scheduled-at') as HTMLInputElement;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, draft);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      buttonByName(host, 'Planlanan zamanı kaydet')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolvePatch(Response.json({ error: 'Plan kaydı reddedildi.', code: 'VALIDATION_ERROR' }, { status: 422 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.querySelector('.job-schedule-edit [role="alert"]')?.textContent)
      .toContain('Plan kaydı reddedildi.');
    expect(patchBodies).toHaveLength(1);
    expect(detailReads).toBe(2);
    expect((document.getElementById('job-scheduled-at') as HTMLInputElement).value).toBe(draft);
    expect(host.textContent).toContain('Başka oturumun planı');
    expect(host.querySelector('[data-job-detail-realtime-stale]')).toBeNull();

    await act(async () => { buttonByName(host, 'Vazgeç')!.click(); });
    expect(detailReads).toBe(2);
    expect(host.querySelector('#job-scheduled-at')).toBeNull();
  });

  it('ignores invalidation events for unrelated JobCards', async () => {
    const source = new FakeRealtimeEventSource();
    const fetch = await renderRealtimeScreen(job, source);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));
    expect(jobRequests()).toHaveLength(1);

    await act(async () => {
      source.emitJobUpdateFor('1', 'other-job');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(jobRequests()).toHaveLength(1);
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('renders revision lifecycle context and expected owner in the panel structure', async () => {
    await renderDetail(revisionRequestedJob({ revisionReason: 'İkinci miktarı düzeltin' }));
    const revision = host.querySelector('.revision-loop')!;
    expect(revision).not.toBeNull();
    // Lifecycle context hook: shows the revision flow path
    const lifecycleHook = revision.querySelector('[data-revision-context="lifecycle"]');
    expect(lifecycleHook).not.toBeNull();
    expect(lifecycleHook?.textContent).toMatch(/Yönetici kontrolünden|Uygulama/);
    // Expected owner/role hook
    const roleHook = revision.querySelector('[data-revision-context="expected-role"]');
    expect(roleHook).not.toBeNull();
    // Next-action context hook
    const actionHook = revision.querySelector('[data-revision-context="next-action"]');
    expect(actionHook).not.toBeNull();
    // Long unwrappable reason is fully rendered and carries the CSS wrap hook.
    // This test verifies the value is present and the hook exists; actual wrapping
    // is a CSS contract verified in shared-visual-language-contract.test.ts.
    const longReason = 'REVISION_REASON_' + 'X'.repeat(200);
    await act(async () => root.unmount());
    host.remove();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<JobDetailPanel
        job={revisionRequestedJob({ revisionReason: longReason })}
        items={[]} user={staffUser}
        pending={false} message=""
        onBack={() => {}} onCommand={() => {}}
      />);
    });
    const valueEl = host.querySelector('.revision-loop-reason-value');
    expect(valueEl).not.toBeNull();
    expect(valueEl!.textContent).toBe(longReason);
  });

  it('shows revision reason and separates resuming from resubmitting', async () => {
    await renderDetail(revisionRequestedJob({ revisionReason: 'Miktarı düzeltin' }));
    expect(Array.from(host.querySelectorAll('h2'))
      .some((el) => el.textContent === 'Düzeltme gerekiyor')).toBe(true);
    expect(host.textContent).toContain('Miktarı düzeltin');
    expect(host.textContent).toContain('Mehmet Yönetici');
    expect(host.querySelector('time[datetime="2026-07-17T11:00:00.000Z"]')).not.toBeNull();
    expect(buttonByName(host, 'Düzeltmeye başla')).not.toBeNull();
    expect(buttonByName(host, 'Yeniden kontrole gönder')).toBeNull();
    expect(buttonByName(host, 'Kontrole gönder')).toBeNull();
    const revision = host.querySelector('.revision-loop')!;
    const lifecycle = host.querySelector('.servora-workflow-steps')!;
    const responsibility = host.querySelector('.workflow-responsibility')!;
    // Lifecycle first; revision context follows steps, then responsibility.
    expect(lifecycle.compareDocumentPosition(revision) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
    expect(revision.compareDocumentPosition(responsibility) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();
  });

  function section(name: string) {
    return host.querySelector(`[data-job-detail-section="${name}"]`);
  }

  function block(name: string) {
    return host.querySelector(`[data-job-detail-block="${name}"]`);
  }

  function precedes(earlier: Element, later: Element) {
    return Boolean(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  it('keeps requirements, decision, notes, then timeline in mobile-first DOM order', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={inProgressMeeting()}
        items={[]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const requirements = host.querySelector('.workflow-requirements')!;
    const action = host.querySelector('[data-job-decision-panel="true"]')!;
    const notes = host.querySelector('[data-test-notes]')!;
    const timeline = host.querySelector('[data-test-timeline]')!;
    expect(host.querySelector('.job-detail-workflow-layout')).not.toBeNull();
    expect(precedes(requirements, action)).toBe(true);
    expect(precedes(action, notes)).toBe(true);
    expect(precedes(notes, timeline)).toBe(true);
    expect(host.textContent).toContain('Eksik maddeleri tamamladığınızda');

    // Staff normal path: heading → lifecycle → responsibility → facts → actions → timeline
    const heading = section('heading')!;
    const lifecycle = section('lifecycle')!;
    const responsibility = section('responsibility')!;
    const facts = section('facts')!;
    const actions = section('actions')!;
    const timelineSection = section('timeline')!;
    expect(precedes(heading, lifecycle)).toBe(true);
    expect(precedes(lifecycle, responsibility)).toBe(true);
    expect(precedes(responsibility, facts)).toBe(true);
    expect(precedes(facts, actions)).toBe(true);
    expect(precedes(actions, timelineSection)).toBe(true);
    expect(heading.querySelector('.detail-heading-meta')?.textContent).toContain('Normal öncelik');
    expect(heading.querySelector('.detail-back-button')).toBeNull();
    expect(host.querySelector('.detail-summary.surface-flat')).not.toBeNull();
  });

  it('places actions and notes in the desktop work rail beside the main record area', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={inProgressMeeting()}
        items={[]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const content = host.querySelector('.job-detail-content')!;
    expect(content.classList.contains('job-detail-content--rail')).toBe(true);
    const main = host.querySelector('.job-detail-main')!;
    const rail = host.querySelector('.job-detail-work-rail')!;
    expect(rail.getAttribute('data-job-detail-rail')).toBe('true');
    expect(main.contains(section('facts'))).toBe(true);
    const actions = section('actions')!;
    const notes = host.querySelector('[data-test-notes]')!;
    expect(rail.contains(actions)).toBe(true);
    expect(rail.contains(notes)).toBe(true);
    const heading = actions.querySelector('.job-detail-rail-heading');
    expect(heading?.textContent).toBe('İşlemler');
    expect(host.querySelector('.job-detail-management-review')).toBeNull();
  });

  it('expands the record area to full width when no rail content exists', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={cancelledJob({})}
        items={[]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
      />);
    });
    expect(host.querySelector('.job-detail-work-rail')).toBeNull();
    expect(host.querySelector('.job-detail-content--rail')).toBeNull();
    expect(host.querySelector('.job-detail-content')?.classList.contains('job-detail-content--rail'))
      .toBe(false);
  });

  it('keeps notes in the rail without an actions heading for terminal jobs', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={cancelledJob({})}
        items={[]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const rail = host.querySelector('.job-detail-work-rail')!;
    expect(rail).not.toBeNull();
    expect(section('actions')).toBeNull();
    expect(host.querySelector('.job-detail-rail-heading')).toBeNull();
    expect(rail.contains(host.querySelector('[data-test-notes]'))).toBe(true);
  });

  it('places management review actions in the same rail as notes', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={waitingApprovalJob()}
        items={[]}
        user={managerUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
      />);
    });
    const rail = host.querySelector('.job-detail-work-rail')!;
    expect(rail).not.toBeNull();
    const review = section('management-review')!;
    expect(rail.contains(review)).toBe(true);
    expect(review.textContent).toContain('Yönetici kontrolü');
    const actions = section('actions')!;
    expect(rail.contains(actions)).toBe(true);
    expect(rail.contains(host.querySelector('[data-test-notes]'))).toBe(true);
    expect(host.querySelector('.job-detail-main')!.contains(section('facts'))).toBe(true);
  });

  it('places revision after lifecycle and before responsibility', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={revisionRequestedJob({ revisionReason: 'Miktarı düzeltin' })}
        items={[]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
      />);
    });
    const lifecycle = section('lifecycle')!;
    const revision = section('revision')!;
    const responsibility = section('responsibility')!;
    const facts = section('facts')!;
    expect(section('terminal')).toBeNull();
    expect(precedes(lifecycle, revision)).toBe(true);
    expect(precedes(revision, responsibility)).toBe(true);
    expect(precedes(responsibility, facts)).toBe(true);
  });

  it('places terminal banner after lifecycle without a responsibility panel', async () => {
    const completed: JobCard = {
      ...job,
      status: 'COMPLETED',
      workflowContext: staffContext('COMPLETED', {
        submittedAt: '2026-07-17T10:00:00.000Z',
        approvedAt: '2026-07-17T11:00:00.000Z',
        approvedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      }, { allowedCommands: [], allowedActions: ['VIEW_NOTES'], submissionReadiness: null }),
    };
    await act(async () => {
      root.render(<JobDetailPanel
        job={completed}
        items={[item]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
      />);
    });
    const lifecycle = section('lifecycle')!;
    const terminal = section('terminal')!;
    const facts = section('facts')!;
    expect(section('responsibility')).toBeNull();
    expect(section('revision')).toBeNull();
    expect(precedes(lifecycle, terminal)).toBe(true);
    expect(precedes(terminal, facts)).toBe(true);
  });

  it('orders manager waiting-approval: facts → type content → management review → actions → timeline', async () => {
    const waiting: JobCard = {
      ...job,
      status: 'WAITING_APPROVAL',
      type: 'PRODUCT_DELIVERY',
      workflowContext: contextWith({
        allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...baseLifecycle,
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          submittedBy: { id: 's1', name: 'Ayşe Personel' },
        },
        submissionReadiness: null,
      }),
    };
    await act(async () => {
      root.render(<JobDetailPanel
        job={waiting}
        items={[item]}
        user={managerUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const facts = section('facts')!;
    const delivery = block('delivery')!;
    const review = section('management-review')!;
    const actions = section('actions')!;
    const timelineSection = section('timeline')!;
    expect(host.querySelector('.approval-review')).not.toBeNull();
    expect(precedes(facts, delivery)).toBe(true);
    expect(precedes(delivery, review)).toBe(true);
    expect(precedes(review, actions)).toBe(true);
    expect(precedes(actions, timelineSection)).toBe(true);
    expect(section('responsibility')).not.toBeNull();
  });

  it('orders product delivery record-facts before delivery and optional records blocks', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={{ ...job, status: 'IN_PROGRESS', workflowContext: staffContext('IN_PROGRESS', {
          startedAt: '2026-07-17T09:00:00.000Z',
        }, {
          allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
          allowedActions: ['VIEW_NOTES'],
          submissionReadiness: null,
        }) }}
        items={[item]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        records={<section data-test-records>Kayıtlar</section>}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const recordFacts = block('record-facts')!;
    const delivery = block('delivery')!;
    const records = block('records')!;
    const actions = section('actions')!;
    const timelineSection = section('timeline')!;
    expect(precedes(recordFacts, delivery)).toBe(true);
    expect(precedes(delivery, records)).toBe(true);
    expect(precedes(records, actions)).toBe(true);
    expect(precedes(actions, timelineSection)).toBe(true);
  });

  it('keeps standalone notes before timeline when there is no decision panel', async () => {
    await act(async () => {
      root.render(<JobDetailPanel
        job={{
          ...job,
          status: 'COMPLETED',
          workflowContext: staffContext('COMPLETED', {
            approvedAt: '2026-07-17T11:00:00.000Z',
            approvedBy: { id: 'm1', name: 'Mehmet Yönetici' },
          }, { allowedCommands: [], allowedActions: ['VIEW_NOTES'], submissionReadiness: null }),
        }}
        items={[item]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
        notes={<section className="job-notes" data-test-notes>Notlar</section>}
        timeline={<section className="job-timeline" data-test-timeline>Timeline</section>}
      />);
    });
    const notesOnly = section('notes')!;
    const timelineSection = section('timeline')!;
    expect(section('actions')).toBeNull();
    expect(block('notes')).not.toBeNull();
    expect(precedes(notesOnly, timelineSection)).toBe(true);
  });

  it('does not mount meeting result resources in new and accepted states', async () => {
    for (const status of ['NEW', 'ACCEPTED'] as const) {
      await act(async () => root.unmount());
      host.remove();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);

      const newMeetingJob: JobCard = {
        ...job,
        type: 'SALES_MEETING',
        engagementKind: 'SALES_MEETING',
        status,
        title: `Planlanan görüşme ${status}`,
        dueDate: '2026-07-20',
        workflowContext: staffContext(status, status === 'ACCEPTED'
          ? {
            acceptedAt: '2026-07-17T08:30:00.000Z',
            acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          }
          : {}),
      };
      const fetch = await renderScreen(newMeetingJob);
      expect(host.textContent).toContain(newMeetingJob.title);
      expect(fetch.mock.calls.some(([url]) => String(url).includes('/meeting-details'))).toBe(false);
      expect(host.textContent).not.toContain('Görüşme sonucu');
    }
  });

  it('shows assignment-stage notes and schedule edit for assigned Staff in NEW and ACCEPTED', async () => {
    for (const status of ['NEW', 'ACCEPTED'] as const) {
      await act(async () => root.unmount());
      host.remove();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);

      const card: JobCard = {
        ...job,
        type: 'SALES_MEETING',
        engagementKind: 'SALES_MEETING',
        status,
        title: `Atama aşaması ${status}`,
        dueDate: '2026-07-20',
        scheduledAt: '2026-07-20T09:00:00.000Z',
        assignedTo: staffUser.id,
        workflowContext: staffContext(status, status === 'ACCEPTED'
          ? {
            acceptedAt: '2026-07-17T08:30:00.000Z',
            acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          }
          : {}),
      };
      await renderScreen(card);
      expect(Array.from(host.querySelectorAll('h2')).some((el) => el.textContent === 'Notlar')).toBe(true);
      expect(host.querySelector('.job-notes form')).not.toBeNull();
      await act(async () => {
        buttonByName(host, 'Değiştir')?.click();
        await Promise.resolve();
      });
      expect(host.querySelector('#job-scheduled-at')).not.toBeNull();
      expect(host.querySelector('label[for="job-scheduled-at"]')?.textContent)
        .toContain('Planlanan görüşme zamanı');
    }
  });

  it('hides schedule edit after START even when EDIT_JOB_FIELDS remains allowed', async () => {
    const card: JobCard = {
      ...job,
      type: 'PRODUCT_DELIVERY',
      engagementKind: null,
      status: 'IN_PROGRESS',
      assignedTo: staffUser.id,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: null,
      }),
    };
    await renderScreen(card);
    expect(host.querySelector('#job-scheduled-at')).toBeNull();
    expect(host.textContent).not.toContain('Planlanan zamanı düzenle');
  });

  it('hides notes and schedule edit when backend allowedActions omit them', async () => {
    const card: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'NEW',
      title: 'Başka personele kapalı iş',
      dueDate: '2026-07-20',
      assignedTo: 'other-staff',
      workflowContext: staffContext('NEW', {}, { allowedActions: [], allowedCommands: [] }),
    };
    const fetch = await renderScreen(card, { ...staffUser, id: 'other-staff-viewer' });
    expect(fetch.mock.calls.some(([url]) => String(url).includes('/notes'))).toBe(false);
    expect(host.querySelector('.job-notes')).toBeNull();
    expect(host.querySelector('#job-scheduled-at')).toBeNull();
  });

  it('shows read-only notes affordance for waiting and completed review states', async () => {
    for (const status of ['WAITING_APPROVAL', 'COMPLETED'] as const) {
      await act(async () => root.unmount());
      host.remove();
      host = document.createElement('div');
      document.body.append(host);
      root = createRoot(host);

      const card: JobCard = {
        ...inProgressMeeting(),
        status,
        version: 5,
        workflowContext: staffContext(status, {
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          ...(status === 'COMPLETED'
            ? { approvedAt: '2026-07-17T11:00:00.000Z' }
            : {}),
        }),
      };
      await renderScreen(card, staffUser, mockDetailFetch(card, {
        notes: {
          items: [{
            id: 'note-1', jobCardId: 'job-1', note: 'Kayıtlı not',
            author: { id: 's1', name: 'Ayşe' }, createdAt: '2026-07-17T09:30:00.000Z',
          }],
          limit: 25, nextCursor: null,
        },
      }));
      expect(host.textContent).toContain('Kayıtlı not');
      expect(host.querySelector('.job-notes form')).toBeNull();
    }
  });

  it('suppresses the empty notes section for cancelled jobs', async () => {
    const card: JobCard = {
      ...inProgressMeeting(),
      status: 'CANCELLED',
      workflowContext: staffContext('CANCELLED', {
        startedAt: '2026-07-17T09:00:00.000Z',
        cancelledAt: '2026-07-17T12:00:00.000Z',
        cancelReason: 'İptal',
        cancelledFromStatus: 'IN_PROGRESS',
      }),
    };
    await renderScreen(card, staffUser, mockDetailFetch(card, {
      notes: { items: [], limit: 25, nextCursor: null },
    }));
    expect(host.querySelector('.job-notes')).toBeNull();
    expect(host.textContent).not.toContain('Henüz iş notu yok');
  });

  it('renders terminal cancellation facts without inventing missing history', async () => {
    await renderDetail(cancelledJob({
      submittedAt: '2026-07-17T10:00:00.000Z',
      revisionRequestedAt: '2026-07-17T11:00:00.000Z',
      revisionRequestedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      revisionReason: 'Miktarı düzeltin',
      cancelledFromStatus: 'REVISION_REQUESTED',
      cancelledAt: '2026-07-17T12:00:00.000Z',
      cancelledBy: { id: 'm1', name: 'Mehmet Yönetici' },
      cancelReason: 'Müşteri vazgeçti',
    }));
    expect(host.textContent).toContain('İptal edildi');
    expect(host.textContent).toContain('Müşteri vazgeçti');
    expect(host.textContent).toContain('Mehmet Yönetici');
    expect(host.textContent).toContain('Düzeltme istendi');
    expect(host.querySelector('.revision-loop')).toBeNull();
    expect(host.querySelector('.workflow-requirements')).toBeNull();
    expect(host.querySelector('[data-job-decision-panel="true"]')).toBeNull();

    await act(async () => {
      root.render(<JobDetailPanel
        job={cancelledJob({
          cancelledFromStatus: null, cancelledAt: null, cancelledBy: null, cancelReason: null,
        })}
        items={[item]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={() => {}}
      />);
    });
    // source, actor, time, reason — all missing → no invented history
    expect(host.textContent?.match(/Bilgi kaydedilmemiş/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('renders completed approval facts without active requirements or actions', async () => {
    const completed: JobCard = {
      ...job,
      status: 'COMPLETED',
      workflowContext: staffContext('COMPLETED', {
        submittedAt: '2026-07-17T10:00:00.000Z',
        approvedAt: '2026-07-17T11:00:00.000Z',
        approvedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      }, { allowedCommands: [], allowedActions: ['VIEW_NOTES'], submissionReadiness: null }),
    };
    await renderDetail(completed);
    expect(host.querySelector('[data-terminal-state="COMPLETED"]')).not.toBeNull();
    expect(host.textContent).toContain('Mehmet Yönetici');
    expect(host.querySelector('time[datetime="2026-07-17T11:00:00.000Z"]')).not.toBeNull();
    expect(host.querySelector('.workflow-requirements')).toBeNull();
    expect(host.querySelector('.detail-action')).toBeNull();
  });

  it('renders terminal panel with final-state structure and metadata', async () => {
    const completed: JobCard = {
      ...job,
      status: 'COMPLETED',
      workflowContext: staffContext('COMPLETED', {
        submittedAt: '2026-07-17T10:00:00.000Z',
        approvedAt: '2026-07-17T11:00:00.000Z',
        approvedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      }, { allowedCommands: [], allowedActions: ['VIEW_NOTES'], submissionReadiness: null }),
    };
    await renderDetail(completed);
    const terminal = section('terminal')!;
    expect(terminal).not.toBeNull();
    // Terminal has final-state label
    expect(terminal.textContent).toContain('Tamamlandı');
    // Terminal has result/explanation text
    expect(terminal.textContent).toContain('İş yönetici kontrolünden geçerek tamamlandı');
    // Terminal has metadata when available
    expect(terminal.textContent).toContain('Mehmet Yönetici');
    expect(terminal.querySelector('time')).not.toBeNull();
    // No responsibility or revision when terminal
    expect(section('responsibility')).toBeNull();
    expect(section('revision')).toBeNull();
    // Terminal before facts
    const facts = section('facts')!;
    expect(terminal.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders cancelled panel without error-like presentation', async () => {
    await renderDetail(cancelledJob({
      cancelledAt: '2026-07-17T12:00:00.000Z',
      cancelledBy: { id: 'm1', name: 'Mehmet Yönetici' },
      cancelReason: 'Müşteri vazgeçti',
      cancelledFromStatus: 'IN_PROGRESS',
    }));
    const terminal = section('terminal')!;
    expect(terminal).not.toBeNull();
    // Terminal has final-state label
    expect(terminal.textContent).toContain('İptal edildi');
    // Terminal has result/explanation
    expect(terminal.textContent).toContain('İş iptal edildi ve yeniden açılamaz');
    // Terminal has metadata
    expect(terminal.textContent).toContain('Mehmet Yönetici');
    expect(terminal.textContent).toContain('Müşteri vazgeçti');
    // No responsibility or revision
    expect(section('responsibility')).toBeNull();
    expect(section('revision')).toBeNull();
    // Terminal before facts
    const facts = section('facts')!;
    expect(terminal.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders labeled invalidation facts without exposing the raw reason enum', async () => {
    await renderDetail(invalidatedJob(), adminUser);
    const terminal = section('terminal')!;
    expect(terminal).not.toBeNull();
    expect(terminal.textContent).toContain('Geçersiz');
    expect(terminal.textContent).toContain('Yanlış müşteriye bağlı');
    expect(terminal.textContent).not.toContain('WRONG_CUSTOMER');
    expect(terminal.textContent).toContain('Sistem yöneticisi');
    expect(host.querySelector('[data-job-invalidation="true"]')).toBeNull();
  });

  it('hides Staff primary lifecycle actions when the viewer is not the assignee', async () => {
    const card = {
      ...inProgressMeeting(),
      // Backend omits staff lifecycle commands for non-assignees; presentation never invents them.
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
        acceptedAt: null,
      }, {
        allowedCommands: [],
        allowedActions: ['VIEW_MEETING_RESULT', 'VIEW_NOTES'],
      }),
    };
    await renderDetail(card, { ...staffUser, id: 'other-staff' });
    expect(buttonByName(host, 'Kontrole gönder')).toBeNull();
    expect(buttonByName(host, 'İşi başlat')).toBeNull();
    expect(buttonByName(host, 'İşi kabul et')).toBeNull();
    expect(buttonByName(host, 'İşi iptal et')).toBeNull();
  });

  it('shows staff waiting submission actor and time without inventing missing facts', async () => {
    const waitingCtx = staffContext('WAITING_APPROVAL', {
      startedAt: '2026-07-17T09:00:00.000Z',
      submittedAt: '2026-07-17T10:00:00.000Z',
      submittedBy: { id: 's1', name: 'Ayşe Personel' },
    });
    await renderDetail({
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'WAITING_APPROVAL',
      workflowContext: waitingCtx,
    });
    expect(host.textContent).toContain('Yönetici kontrolünde');
    expect(host.textContent).toContain('Kontrole gönderen');
    expect(host.textContent).toContain('Ayşe Personel');
    expect(host.textContent).toContain('Gönderim zamanı');

    const missingCtx = staffContext('WAITING_APPROVAL', {
      startedAt: '2026-07-17T09:00:00.000Z',
      submittedAt: null,
      submittedBy: null,
    });
    await renderDetail({
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'WAITING_APPROVAL',
      workflowContext: missingCtx,
    });
    expect(host.textContent).toContain('Kontrole gönderen');
    expect(host.textContent).toContain('Bilgi kaydedilmemiş');
  });

  it('labels direct and waiting Sales Meeting editing explicitly', () => {
    const directCtx = staffContext('IN_PROGRESS', {
      startedAt: '2026-07-17T09:00:00.000Z',
    });
    const waitingCtx = staffContext('WAITING_APPROVAL', {
      startedAt: '2026-07-17T09:00:00.000Z',
      submittedAt: '2026-07-17T10:00:00.000Z',
    });
    const direct = renderToStaticMarkup(<JobDetailPanel
      job={{ ...job, type: 'SALES_MEETING', status: 'IN_PROGRESS', workflowContext: directCtx }}
      items={[]} user={staffUser} pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    const waiting = renderToStaticMarkup(<JobDetailPanel
      job={{ ...job, type: 'SALES_MEETING', status: 'WAITING_APPROVAL', workflowContext: waitingCtx }}
      items={[]} user={staffUser} pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    expect(direct).toContain('Görüşmeyi düzenle');
    expect(direct).toContain('İşi iptal et');
    expect(waiting).toContain('Kontrolden geri çek ve düzenle');
    expect(waiting).toContain('İşi iptal et');
  });

  it('withdraws a waiting Sales Meeting before edit mode opens', async () => {
    const waiting = {
      ...job, type: 'SALES_MEETING' as const, status: 'WAITING_APPROVAL' as const, version: 5,
      engagementKind: 'SALES_MEETING',
    };
    const withdraw = vi.fn().mockResolvedValue({ ...waiting, status: 'IN_PROGRESS', version: 6 });
    await expect(prepareMeetingEdit(waiting, 'edit-action-1', withdraw)).resolves.toMatchObject({
      status: 'IN_PROGRESS', version: 6,
    });
    expect(withdraw).toHaveBeenCalledWith(waiting.id, {
      clientActionId: 'edit-action-1', expectedVersion: 5,
    });
  });

  it('renders immutable delivery facts and the next valid command', () => {
    const html = renderToStaticMarkup(<JobDetailPanel
      job={job} items={[item]} user={staffUser} pending={false} message=""
      onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('ABC Klinik ürün teslimi');
    expect(html).not.toContain('Sürüm 2');
    expect(html).toContain('İmplant Seti');
    expect(html).toContain('Numune');
    expect(html).toContain('2 adet');
    expect(html).toContain('İşi kabul et');
    expect(html).toContain('Planlanan teslim zamanı');
    expect(html).toContain('Gerçekleşen teslim zamanı');
    expect(html).not.toMatch(/>Planla</);
    expect(html.match(/primary-button/g)?.length ?? 0).toBe(1);
  });

  it('exposes actual delivery time editor when EDIT_DELIVERY_ACTUAL_TIME is allowed', () => {
    const inProgress: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: null,
      }),
    };
    const plannedItem = { ...item, deliveredAt: null };
    const html = renderToStaticMarkup(<JobDetailPanel
      job={inProgress}
      items={[plannedItem]}
      user={staffUser}
      pending={false}
      message=""
      onBack={() => {}}
      onCommand={() => {}}
      onSaveDeliveredAt={async () => {}}
    />);
    expect(html).toContain('Planlanan teslim zamanı');
    expect(html).toContain('Gerçekleşen teslim zamanı');
    expect(html).toContain(`id="delivery-actual-at-${plannedItem.id}"`);
    expect(html).toContain('Gerçekleşen teslim zamanını kaydet');
    expect(html).not.toContain('Henüz kaydedilmedi');
  });

  it('renders a null deliveredAt as empty and explicitly unsaved, never as a saved value', () => {
    const inProgress: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-08-17T14:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: null,
      }),
    };
    const plannedItem = { ...item, id: 'i1', deliveredAt: null };
    const existingItem = { ...item, id: 'i2', deliveredAt: '2026-08-17T11:04:00.000Z' };
    const localParts = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
      + `T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
    const expectedExisting = localParts(new Date(existingItem.deliveredAt));
    const html = renderToStaticMarkup(<JobDetailPanel
      job={inProgress}
      items={[plannedItem, existingItem]}
      user={staffUser}
      pending={false}
      message=""
      onBack={() => {}}
      onCommand={() => {}}
      onSaveDeliveredAt={async () => {}}
    />);

    expect(html).toContain(`id="delivery-actual-at-${plannedItem.id}"`);
    expect(html).toContain(`id="delivery-actual-at-${existingItem.id}"`);
    // Persisted NULL starts empty: no synthesized current-time value.
    expect(html).toMatch(new RegExp(`id="delivery-actual-at-${plannedItem.id}"[^>]*value=""`));
    expect(html).toContain('Teslim zamanı kaydedilmedi');
    // Persisted timestamps still render and are marked saved.
    expect(html).toContain(`value="${expectedExisting}"`);
    expect(html).toContain('Kaydedildi');
    // Regression guard: the unsaved row must not look equivalent to the saved row.
    expect(html).not.toMatch(new RegExp(`id="delivery-actual-at-${plannedItem.id}"[^>]*value="${expectedExisting}"`));
  });

  it('keeps an unsaved deliveredAt draft local until explicit save, then shows the persisted value', async () => {
    const plannedItem = { ...item, deliveredAt: null };
    const savedItem = { ...item, deliveredAt: '2026-08-17T12:06:00.000Z' };
    const initialCard: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      assignedTo: staffUser.id,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-08-17T14:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: null,
      }),
    };
    let currentItems = [plannedItem];
    const patchBodies: unknown[] = [];
    const flush = async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const change = (element: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/delivery-items/') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        currentItems = [savedItem];
        return Response.json({ item: savedItem, jobCardVersion: 4 });
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: currentItems });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        return Response.json(patchBodies.length > 0
          ? { ...initialCard, version: 4 }
          : initialCard);
      }
      throw new Error(`Unexpected request: ${url}`);
    }));

    await act(async () => {
      root.render(<JobDetailScreen
        jobId={initialCard.id}
        user={staffUser}
        onBack={() => {}}
        onChanged={() => {}}
      />);
      await flush();
    });

    const actualInput = host.querySelector(`#delivery-actual-at-${plannedItem.id}`) as HTMLInputElement;
    expect(actualInput).not.toBeNull();
    expect(actualInput.value).toBe('');
    expect(host.textContent).toContain('Teslim zamanı kaydedilmedi');

    // Submitting an empty draft validates locally without any network call.
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Gerçekleşen teslim zamanını seçin.');
    expect(patchBodies).toHaveLength(0);

    // Draft-only edit: no network call without submit.
    await act(async () => {
      change(actualInput, '2026-08-17T18:00');
    });
    expect(patchBodies).toHaveLength(0);

    // Explicit "now" helper fills the draft but still does not persist.
    await act(async () => {
      buttonByName(host, 'Şimdi')?.click();
      await Promise.resolve();
    });
    expect(actualInput.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(patchBodies).toHaveLength(0);

    // Explicit submit persists through patchDeliveryItem with the job version.
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await flush();
      await flush();
    });
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toMatchObject({
      expectedVersion: 3,
      deliveredAt: expect.stringMatching(/Z$|[+-]\d{2}:\d{2}$/),
    });
    expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');

    // Canonical refresh shows the persisted timestamp as saved.
    const localParts = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
      + `T${String(value.getHours()).padStart(2, '0')}:${String(value.getMinutes()).padStart(2, '0')}`;
    await act(async () => {
      await flush();
    });
    expect(actualInput.value).toBe(localParts(new Date(savedItem.deliveredAt!)));
    expect(host.textContent).toContain('Kaydedildi');
  });

  it('hides actual delivery editor without EDIT_DELIVERY_ACTUAL_TIME even with EDIT_JOB_FIELDS', () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: 2,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: null,
      }),
    };
    const plannedItem = { ...item, deliveredAt: null };
    const html = renderToStaticMarkup(<JobDetailPanel
      job={accepted}
      items={[plannedItem]}
      user={staffUser}
      pending={false}
      message=""
      onBack={() => {}}
      onCommand={() => {}}
      onSaveDeliveredAt={async () => {}}
    />);
    expect(html).toContain('Henüz kaydedilmedi');
    expect(html).not.toContain(`id="delivery-actual-at-${plannedItem.id}"`);
  });

  it('shows start as primary after assignment acceptance', () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    const html = renderToStaticMarkup(<JobDetailPanel
      job={accepted} items={[item]} user={staffUser} pending={false} message=""
      onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('İşi başlat');
    expect(html).not.toContain('İşi kabul et');
    expect(html.match(/primary-button/g)?.length ?? 0).toBe(1);
  });

  it('keeps disabled capability on the legacy start payload without browser geolocation', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: false }),
    };
    const updated: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const getCurrentPosition = vi.fn();
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return Response.json(updated);
      }
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    expect(host.textContent).not.toContain('cihazınızdan bir kez yaklaşık konum');
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(startBodies).toHaveLength(1);
    expect(startBodies[0]).toEqual(expect.objectContaining({ expectedVersion: accepted.version }));
    expect(startBodies[0]).not.toHaveProperty('locationCapture');
  });

  it('captures once and reuses the same envelope and action id on transport retry', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const updated: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 24.5 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        if (startBodies.length === 1) throw new TypeError('offline');
        return Response.json(updated);
      }
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    expect(host.textContent).toContain('cihazınızdan bir kez yaklaşık konum');
    await act(async () => {
      const start = buttonByName(host, 'İşi başlat');
      start?.click();
      start?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('Sunucuya ulaşılamadı');
    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(startBodies).toHaveLength(2);
    expect(startBodies[1]).toEqual(startBodies[0]);
    expect(startBodies[0]).toMatchObject({
      expectedVersion: accepted.version,
      locationCapture: {
        outcome: 'captured', latitude: 39.92077, longitude: 32.85411,
        accuracyMeters: 24.5,
      },
    });
  });

  it('locks the start action synchronously and announces the capture phase', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    let succeed: PositionCallback | undefined;
    const getCurrentPosition = vi.fn((success: PositionCallback) => { succeed = success; });
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    await renderScreen(accepted);

    act(() => {
      const start = buttonByName(host, 'İşi başlat');
      start?.click();
      start?.click();
    });

    const pendingButton = buttonByName(host, 'Konum alınıyor…') as HTMLButtonElement;
    expect(pendingButton?.disabled).toBe(true);
    expect(getCurrentPosition).toHaveBeenCalledOnce();

    await act(async () => {
      succeed?.({ coords: { latitude: 39, longitude: 32, accuracy: 50 } } as GeolocationPosition);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it('resets the submit pending phase so later actions show the default pending label', async () => {
    const inProgress: JobCard = {
      ...generalTask,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [], submitLocationCaptureEnabled: true }),
    };
    const waiting: JobCard = {
      ...inProgress,
      status: 'WAITING_APPROVAL',
      version: 4,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
      }, { allowedActions: [] }),
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 18 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    let releaseCancel!: (value: unknown) => void;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        return Response.json(waiting);
      }
      if (url.split('?')[0]!.endsWith('/cancel') && init?.method === 'POST') {
        return new Promise((resolve) => { releaseCancel = resolve; });
      }
      if (detailUrlMatches(url, inProgress.id)) return Response.json(inProgress);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(inProgress, staffUser, fetch);

    // Complete a location-capturing SUBMIT.
    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const submitDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const submitTextareas = submitDialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const submitReason = submitTextareas.item(submitTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(submitReason, 'Görev tamamlandı');
      submitReason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(host.textContent).toContain('İş yönetici kontrolüne gönderildi');

    // A later CANCEL must not show the stale submit pending label.
    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const cancelDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const cancelTextareas = cancelDialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const cancelReason = cancelTextareas.item(cancelTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(cancelReason, 'Müşteri vazgeçti');
      cancelReason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    act(() => {
      buttonByName(cancelDialog, 'İşi iptal et')?.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(buttonByName(host, 'Kontrole gönderiliyor…')).toBeNull();
    const pendingCancel = buttonByName(host, 'İşleniyor…') as HTMLButtonElement | null;
    expect(pendingCancel?.disabled).toBe(true);
    await act(async () => {
      releaseCancel(Response.json({ ...waiting, status: 'CANCELLED', version: 5 }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  });

  it('D03-5 cancels one visit with one reason and no cycle fields', async () => {
    const job: JobCard = { ...inProgressMeeting(), engagementKind: 'FOLLOW_UP', oneOffFollowUp: true };
    const base = mockDetailFetch(job);
    const requests: unknown[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'https://local.test');
      if (!url.pathname.endsWith('/cancel') || init?.method !== 'POST') return base(input);
      requests.push({ version: url.searchParams.get('meetingContractVersion'), body: JSON.parse(String(init.body)) });
      return Response.json({ ...job, status: 'CANCELLED', version: 4,
        workflowContext: staffContext('CANCELLED', { startedAt: '2026-07-17T09:00:00.000Z',
          cancelledAt: '2026-07-17T12:00:00.000Z', cancelReason: 'Müşteri vazgeçti',
          cancelledFromStatus: 'IN_PROGRESS' }, { allowedActions: [] }) });
    });
    await renderScreen(job, staffUser, fetch);
    await act(async () => { buttonByName(host, 'İşi iptal et')!.click(); });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Tek seferlik takip');
    expect(dialog.querySelector('input[value="END_CYCLE"]')).toBeNull();
    await act(async () => {
      dialog.querySelector<HTMLInputElement>('input[value="CANCEL_ONCE"]')!.click();
      const reason = dialog.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(reason, 'Müşteri vazgeçti');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { buttonByName(dialog, 'İşi iptal et')!.click(); });
    expect(requests).toEqual([{ version: '2', body: { clientActionId: expect.any(String),
      expectedVersion: job.version, cancelReason: 'Müşteri vazgeçti', followUpContinuity: { decision: 'CANCEL_ONCE' } } }]);
  });

  it('JOB-009: cancelling a follow-up visit requires a continuity decision', async () => {
    const followUpVisit: JobCard = { ...inProgressMeeting(), engagementKind: 'FOLLOW_UP' };
    const cancelled: JobCard = {
      ...followUpVisit,
      status: 'CANCELLED',
      version: 4,
      workflowContext: staffContext('CANCELLED', {
        startedAt: '2026-07-17T09:00:00.000Z',
        cancelledAt: '2026-07-17T12:00:00.000Z',
        cancelReason: 'Müşteri başka firmayla çalışıyor',
        cancelledFromStatus: 'IN_PROGRESS',
        followUpCycleEndReason: 'WORKS_WITH_COMPETITOR',
      }, { allowedActions: [] }),
    };
    const base = mockDetailFetch(followUpVisit);
    const cancelBodies: unknown[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.split('?')[0]!.endsWith('/cancel') && init?.method === 'POST') {
        cancelBodies.push(JSON.parse(String(init.body)));
        return Response.json(cancelled);
      }
      return base(input);
    });
    await renderScreen(followUpVisit, staffUser, fetch);
    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.querySelector('legend')?.textContent).toBe('Takip döngüsü');
    const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Müşteri başka firmayla çalışıyor');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(cancelBodies).toHaveLength(0);
    expect(dialog.querySelector('[role="alert"]')?.textContent)
      .toBe('Yeniden planlamayı ya da döngüyü sonlandırmayı seçin.');

    await act(async () => {
      dialog.querySelector<HTMLInputElement>('input[value="END_CYCLE"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const select = dialog.querySelector<HTMLSelectElement>('#follow-up-cancel-end-reason')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
        ?.set?.call(select, 'WORKS_WITH_COMPETITOR');
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(dialog, 'İptal et ve döngüyü sonlandır')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(cancelBodies).toEqual([expect.objectContaining({
      expectedVersion: followUpVisit.version,
      cancelReason: 'Müşteri başka firmayla çalışıyor',
      followUpContinuity: { decision: 'END_CYCLE', endReason: 'WORKS_WITH_COMPETITOR' },
    })]);
    expect(host.textContent).toContain('İş iptal edildi ve takip döngüsü sonlandırıldı.');
    expect(host.textContent).toContain('Sonlandırıldı: Başka firmayla çalışıyor');
  });

  it('JOB-009: rescheduling a cancelled follow-up visit sends the new future time', async () => {
    const followUpVisit: JobCard = { ...inProgressMeeting(), engagementKind: 'FOLLOW_UP' };
    const base = mockDetailFetch(followUpVisit);
    const cancelBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.split('?')[0]!.endsWith('/cancel') && init?.method === 'POST') {
        cancelBodies.push(JSON.parse(String(init.body)));
        return Response.json({
          ...followUpVisit,
          status: 'CANCELLED',
          version: 4,
          followUpJobCardId: 'job-replacement',
          workflowContext: staffContext('CANCELLED', {
            startedAt: '2026-07-17T09:00:00.000Z',
            cancelledAt: '2026-07-17T12:00:00.000Z',
            cancelReason: 'Doktor kongrede',
            cancelledFromStatus: 'IN_PROGRESS',
          }, { allowedActions: [] }),
        });
      }
      return base(input);
    });
    await renderScreen(followUpVisit, staffUser, fetch);
    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    await act(async () => {
      dialog.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const when = dialog.querySelector<HTMLInputElement>('#follow-up-cancel-scheduled-at')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(when, '2099-01-02T10:30');
      when.dispatchEvent(new Event('input', { bubbles: true }));
      const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(reason, 'Doktor kongrede');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'İptal et ve yeniden planla')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(cancelBodies).toHaveLength(1);
    expect(cancelBodies[0]!.followUpContinuity).toEqual({
      decision: 'RESCHEDULE',
      scheduledAt: new Date(2099, 0, 2, 10, 30).toISOString(),
    });
    expect(host.textContent).toContain('Yeni takip ziyareti');
  });

  it('JOB-009: other JobCards cancel without the continuity choice', async () => {
    const visit: JobCard = { ...inProgressMeeting(), engagementKind: 'CUSTOMER_VISIT' };
    await renderScreen(visit);
    await act(async () => {
      buttonByName(host, 'İşi iptal et')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).not.toContain('Takip döngüsü');
    expect(buttonByName(dialog, 'İşi iptal et')).not.toBeNull();
  });

  it('retains the SUBMIT capability across START so the same-screen SUBMIT captures location', async () => {
    // P2 regression: the START response replaces local state. The mock below
    // models the server faithfully: without the reader gate the response
    // omits submitLocationCaptureEnabled (parses as false) and the
    // same-screen SUBMIT must then skip its capture.
    const accepted: JobCard = {
      ...generalTask,
      status: 'ACCEPTED',
      version: 2,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const startedBase: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [], submitLocationCaptureEnabled: true }),
    };
    const waiting: JobCard = {
      ...startedBase,
      status: 'WAITING_APPROVAL',
      version: 4,
      workflowContext: staffContext('WAITING_APPROVAL', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
      }, { allowedActions: [] }),
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 18 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        bodies.push({ url, body: JSON.parse(String(init.body)) });
        const gated = url.includes('includeSubmitLocationCapability=true');
        return Response.json(gated ? startedBase : {
          ...startedBase,
          workflowContext: { ...startedBase.workflowContext, submitLocationCaptureEnabled: undefined },
        });
      }
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        bodies.push({ url, body: JSON.parse(String(init.body)) });
        return Response.json(waiting);
      }
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    // No realtime connection and no refresh: the START response alone must
    // keep the next SUBMIT capturable.
    await renderScreen(accepted, staffUser, fetch);

    // START captures once.
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    const startCall = bodies.find((entry) => entry.url.includes('/start'))!;
    expect(startCall.url).toContain('includeSubmitLocationCapability=true');
    expect(startCall.body).toMatchObject({
      locationCapture: expect.objectContaining({ outcome: 'captured' }),
    });
    expect(host.textContent).toContain('İş uygulanmaya başladı.');

    // The same mounted instance submits: a second capture must occur and the
    // SUBMIT request must carry it.
    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const submitDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const submitTextareas = submitDialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const submitReason = submitTextareas.item(submitTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(submitReason, 'Görev tamamlandı');
      submitReason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
    const submitCall = bodies.find((entry) => entry.url.includes('/submit-for-approval'))!;
    expect(submitCall.body).toMatchObject({
      note: 'Görev tamamlandı',
      locationCapture: expect.objectContaining({ outcome: 'captured' }),
    });
    expect(host.textContent).toContain('İş yönetici kontrolüne gönderildi');
  });

  it.each([
    ['DIFFERENT', { outcome: 'DIFFERENT', distanceMeters: 1240.5 }, true],
    ['MATCH', { outcome: 'MATCH', distanceMeters: 42.5 }, false],
    ['UNRELIABLE', { outcome: 'UNRELIABLE', distanceMeters: 12.75 }, false],
  ] as const)('shows an advisory warning after submit only for %s comparison', async (_name, comparison, warns) => {
    const inProgress: JobCard = {
      ...generalTask,
      status: 'IN_PROGRESS',
      version: 3,
      submitLocationComparison: null,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [] }),
    };
    const waiting: JobCard = {
      ...inProgress,
      status: 'WAITING_APPROVAL',
      version: 4,
      submitLocationComparison: comparison,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
      }, { allowedActions: [] }),
    };
    const submitPosts: unknown[] = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        submitPosts.push(JSON.parse(String(init.body)));
        return Response.json(waiting);
      }
      if (detailUrlMatches(url, inProgress.id)) return Response.json(inProgress);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(inProgress, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const submitDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const submitTextareas = submitDialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const submitReason = submitTextareas.item(submitTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(submitReason, 'Görev tamamlandı');
      submitReason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // Exactly one SUBMIT: the warning never triggers a second request.
    expect(submitPosts).toHaveLength(1);
    if (warns) {
      expect(host.textContent).toContain('Başlangıç konumu ile onaya gönderme konumu arasında yaklaşık');
      expect(host.textContent).toContain('iş geçmişine kaydedildi');
      expect(host.textContent).toContain('yönetici tarafından görülebilir');
    } else {
      expect(host.textContent).toContain('İş yönetici kontrolüne gönderildi');
      expect(host.textContent).not.toContain('fark tespit edildi');
    }
  });

  it('explains the advisory SUBMIT capture before the submit action', async () => {
    const submittable: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { submitLocationCaptureEnabled: true }),
    };
    await renderDetail(submittable);
    const notice = host.querySelector('.submit-location-notice');
    expect(notice, 'submit notice').not.toBeNull();
    expect(notice!.textContent).toContain('Onaya gönderdiğinizde');
    expect(notice!.textContent).toContain('bir kez yaklaşık konum');
    expect(notice!.textContent).toContain('iş geçmişinde');
    expect(notice!.textContent).toContain('engellenmez');
    expect(notice!.textContent).not.toMatch(/sürekli|takip|mesafe|eşleş|MATCH|DIFFERENT/i);
  });

  it('hides the SUBMIT notice when the capability is off', async () => {
    const submittable: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { submitLocationCaptureEnabled: false }),
    };
    await renderDetail(submittable);
    expect(buttonByName(host, 'Kontrole gönder')).not.toBeNull();
    expect(host.querySelector('.submit-location-notice')).toBeNull();
  });

  it('does not show acceptance action for manager on NEW', () => {
    const managerNew: JobCard = {
      ...job,
      workflowContext: staffContext('NEW', {}, {
        allowedCommands: ['CANCEL'],
        allowedActions: [],
      }),
    };
    const html = renderToStaticMarkup(<JobDetailPanel
      job={managerNew} items={[item]} user={managerUser} pending={false} message=""
      onBack={() => {}} onCommand={() => {}} />);
    expect(html).not.toContain('İşi kabul et');
    expect(html).toContain('İşi iptal et');
  });

  it('renders quantity without a fabricated unit when the Product unit is null', () => {
    const html = renderToStaticMarkup(<JobDetailPanel
      job={job} items={[{ ...item, quantity: 3, unit: null }]} user={staffUser}
      pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('<dd>3</dd>');
    expect(html).not.toContain('3 adet');
    expect(html).not.toContain('3 null');
  });

  it('renders shared General Task facts and no Product Delivery section', () => {
    const html = renderToStaticMarkup(<JobDetailPanel job={generalTask} items={[]} user={staffUser}
      pending={false} message="" onBack={() => {}} onCommand={() => {}}>
      <section>Notlar ve zaman çizelgesi</section>
    </JobDetailPanel>);

    expect(html).toContain('Genel görev');
    expect(html).toContain('Teklif dönüşünü takip et');
    expect(html).toContain('Doktorun kararını öğren ve sonucu karta yaz.');
    expect(html).toContain('Ayşe Personel');
    expect(html).toContain('Demo Dental Klinik');
    expect(html).toContain('Dr. Deniz');
    expect(html).toContain('Yüksek');
    expect(html).toContain('2026-07-20');
    expect(html).toContain('Notlar ve zaman çizelgesi');
    expect(html).not.toContain('Teslim bilgileri');
    expect(html).not.toContain('Ürün teslimi');
  });

  it('patches deliveredAt and refreshes submission readiness for Product Delivery', async () => {
    const missingReadiness = {
      evaluatedAt: '2026-07-17T12:00:00.000Z',
      ready: false,
      items: [
        { code: 'DELIVERY_ITEM_PRESENT' as const, state: 'met' as const },
        { code: 'DELIVERY_ITEMS_VALID' as const, state: 'invalid' as const },
        { code: 'CUSTOMER_ELIGIBLE' as const, state: 'met' as const },
      ],
    };
    const metReadiness = {
      evaluatedAt: '2026-07-17T12:05:00.000Z',
      ready: true,
      items: [
        { code: 'DELIVERY_ITEM_PRESENT' as const, state: 'met' as const },
        { code: 'DELIVERY_ITEMS_VALID' as const, state: 'met' as const },
        { code: 'CUSTOMER_ELIGIBLE' as const, state: 'met' as const },
      ],
    };
    const plannedItem = { ...item, deliveredAt: null };
    const savedItem = { ...item, deliveredAt: '2026-07-17T14:00:00.000Z' };
    const initialCard: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      assignedTo: staffUser.id,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: missingReadiness,
      }),
    };
    const refreshedCard: JobCard = {
      ...initialCard,
      version: 4,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: metReadiness,
      }),
    };
    let currentCard = initialCard;
    let currentItems = [plannedItem];
    const patchBodies: unknown[] = [];
    const flush = async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const change = (element: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
        ?.set?.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/delivery-items/') && init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        currentItems = [savedItem];
        currentCard = refreshedCard;
        return Response.json({ item: savedItem, jobCardVersion: 4 });
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: currentItems });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) return Response.json(currentCard);
      throw new Error(`Unexpected request: ${url}`);
    }));

    await act(async () => {
      root.render(<JobDetailScreen
        jobId={initialCard.id}
        user={staffUser}
        onBack={() => {}}
        onChanged={() => {}}
      />);
      await flush();
    });

    const actualInput = host.querySelector(`#delivery-actual-at-${plannedItem.id}`) as HTMLInputElement;
    expect(actualInput).not.toBeNull();
    expect(host.textContent).toContain('Gerçekleşen teslim zamanı');
    const requirementLabel = 'Ürün, amaç, miktar ve teslim zamanı';
    const invalidItem = Array.from(host.querySelectorAll('.workflow-requirement'))
      .find((el) => el.querySelector('.workflow-requirement-label')?.textContent
        === requirementLabel);
    expect(invalidItem?.querySelector('.workflow-requirement-state')?.textContent)
      .toMatch(/Geçersiz|Eksik/);

    await act(async () => {
      change(actualInput, '2026-07-17T17:00');
    });
    await act(async () => {
      (host.querySelector('form.delivery-actual-time-form') as HTMLFormElement).requestSubmit();
      await flush();
      await flush();
    });

    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toMatchObject({
      expectedVersion: 3,
      deliveredAt: expect.stringMatching(/Z$|[+-]\d{2}:\d{2}$/),
    });
    expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
    const metItem = Array.from(host.querySelectorAll('.workflow-requirement'))
      .find((el) => el.querySelector('.workflow-requirement-label')?.textContent
        === requirementLabel);
    expect(metItem?.querySelector('.workflow-requirement-state')?.textContent).toBe('Tamam');
  });

  describe('AK-06 completed meeting compatibility', () => {
    it.each([null, { id: 'contact-1', name: 'Esra Örnek', title: 'Hekim' }])(
      'renders a flat V1 response from a pre-V2 server with contact %j', async metContact => {
        const card: JobCard = { ...inProgressMeeting(), status: 'COMPLETED', assignedTo: staffUser.id,
          workflowContext: staffContext('COMPLETED', { submittedAt: '2026-07-17T10:00:00.000Z',
            approvedAt: '2026-07-17T11:00:00.000Z' }) };
        const base = mockDetailFetch(card);
        const reads: URLSearchParams[] = [];
        const fetch = vi.fn(async (input: RequestInfo | URL) => {
          const url = new URL(String(input), 'https://example.invalid');
          if (!url.pathname.endsWith('/meeting-details')) return base(input);
          reads.push(url.searchParams);
          // 3810760a ignores the version and omits BOTH fields unless opted in.
          const { metContactId: _id, metContact: _contact, ...flat } = meetingDetails;
          return Response.json({ ...flat, jobCardVersion: card.version,
            ...(url.searchParams.get('includeMetContactCapability') === 'true' &&
              { metContact, metContactId: metContact?.id ?? null }) });
        });
        await renderScreen(card, staffUser, fetch);
        expect(reads).toHaveLength(1);
        expect(reads[0].get('meetingContractVersion')).toBe('2');
        expect(reads[0].get('includeMetContactCapability')).toBe('true');
        expect(host.textContent).toContain(meetingDetails.meetingSummary);
        const label = Array.from(host.querySelectorAll('dt')).find(node => node.textContent === 'Görüşülen kişi');
        expect(label?.nextElementSibling?.textContent).toBe(metContact?.name ?? 'Belirtilmedi');
      });

    it.each([403, 404, 503])('propagates HTTP %i without a second read', async status => {
      const fetch = vi.fn(async () => Response.json({ code: 'READ_FAILED' }, { status }));
      vi.stubGlobal('fetch', fetch);
      await expect(getDeclaredMeeting(job.id, true)).rejects.toMatchObject({ status, code: 'READ_FAILED' });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    const { jobCardId, jobCardVersion, ...legacy } = meetingDetails;
    const envelope = { contractVersion: 2, jobCardId, jobCardVersion, detailFormat: null, declaration: null, legacy };
    it.each(['NOT_ENTERED', 'LEGACY_HELD', 'LEGACY_NOT_HELD_2A', 'UNKNOWN_LEGACY'])(
      'accepts the documented V2 legacy class %s only in completed mode', async classification => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...envelope, classification })));
        await expect(getDeclaredMeeting(jobCardId, true)).resolves.toEqual({ ...meetingDetails, unsuccessfulReason: null });
        await expect(getDeclaredMeeting(jobCardId)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
      });

    it.each([undefined, null, 'TYPED', 'FUTURE_CLASS'])(
      'rejects an invalid legacy class %j without falling back', async classification => {
        const fetch = vi.fn(async () => Response.json({ ...envelope, classification }));
        vi.stubGlobal('fetch', fetch);
        await expect(getDeclaredMeeting(jobCardId, true)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
        expect(fetch).toHaveBeenCalledTimes(1);
      });
  });

  it.each(['enabled', 'no-view', 'paused', 'paused-ready', 'completed', 'cancelled'] as const)(
    'loads the saved declaration and respects the writer and reader capabilities (%s)', async mode => {
    const view = mode !== 'no-view';
    const terminal = mode === 'completed' || mode === 'cancelled';
    const enabled = mode === 'enabled';
    const card = { ...inProgressMeeting(), assignedTo: staffUser.id };
    if (terminal) {
      card.status = mode === 'completed' ? 'COMPLETED' : 'CANCELLED';
      card.workflowContext = staffContext(card.status);
    }
    if (!view) card.workflowContext.allowedActions = [];
    const submissionReadiness = {
      evaluatedAt: '2026-07-17T12:00:00.000Z', ready: false,
      items: [{ code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'confirmEffect' }],
      draftReadiness: {
        version: 3, policyVersion: 1, cell: 'G7', fields: ['confirmEffect'], confirmed: false,
        blocker: 'CONFIRMATION_REQUIRED', ready: false, preview: meetingEffect(3, staffUser.id, 7),
        projection: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null },
      },
    };
    if (mode === 'paused-ready') {
      Object.assign(submissionReadiness, { ready: true, items: [] });
      Object.assign(submissionReadiness.draftReadiness, { confirmed: true, ready: true, fields: [], blocker: null });
    }
    const reads: string[] = [];
    const writes: string[] = [];
    let cards = 0;
    let declaredReads = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url === '/api/notifications/read-by-entity' && init?.method === 'POST') {
        return Response.json({ markedCount: 0 });
      }
      if ((init?.method ?? 'GET') !== 'GET') writes.push(url);
      if (url.includes('/meeting-details/follow-up-time?')) {
        return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      }
      if (url.includes('/meeting-details')) {
        reads.push(url);
        if (!url.includes('meetingContractVersion=2')) {
          return Response.json({ code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' }, { status: 409 });
        }
        declaredReads++;
        const version = declaredReads === 1 ? 2 : 3;
        return Response.json({
          jobCardId: card.id, jobCardVersion: version,
          ...(enabled ? { draftReadiness: { ...submissionReadiness.draftReadiness, version,
            preview: meetingEffect(version, staffUser.id, 7) } } : {}),
          contractVersion: 2, classification: 'TYPED', detailFormat: 1,
          legacy: { meetingSummary: declaredReads === 1 ? 'Eski özet' : 'Teklif görüşüldü.',
            metContact: null, metContactId: null, outcome: null, unsuccessfulReason: null, nextFollowUpAt: null,
            meetingAt: '2026-07-17T10:00:00.000Z' },
          declaration: mode === 'cancelled' ? { ...savedDeclaration, occurrence: 'NOT_HELD', typedOutcome: null,
            notHeldReason: 'OTHER', otherExplanation: 'Klinik kapalıydı.' } : savedDeclaration,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, card.id)) {
        cards++;
        return Response.json({ ...card, workflowContext: { ...card.workflowContext, submissionReadiness: terminal ? null : submissionReadiness } });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));
    await act(async () => {
      root.render(<JobDetailScreen jobId={card.id} user={staffUser} onBack={() => {}} onChanged={() => {}} />);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(cards).toBe(view ? 2 : 1);
    expect(reads.map(url => url.includes('meetingContractVersion=2'))).toEqual(
      terminal ? [false, true, false, true] : view ? [true, true] : []);
    if (mode === 'cancelled') expect(host.textContent).toContain('Klinik kapalıydı.');
    expect(host.textContent?.includes('Teklif görüşüldü.')).toBe(view);
    expect(host.textContent).not.toContain('Eski özet');
    expect(host.textContent).not.toContain('a'.repeat(64));
    if (mode.startsWith('paused')) {
      expect(host.textContent).toContain('Görüşme kaydı salt okunur');
      expect(buttonByName(host, 'Kontrole gönder')?.disabled).toBe(true);
    } else if (!terminal) expect(host.textContent).toContain('Takip planı için teyit gerekiyor.');
    expect(host.textContent?.includes('Rutin planı teyit et')).toBe(enabled);
    if (enabled) {
      expect(host.textContent).not.toContain('Geçersiz');
      expect(host.textContent).not.toContain('Takip zamanı alınamadı');
    }
    expect(host.textContent?.includes('Yaklaşık 7 gün')).toBe(view && !terminal);
    expect(Boolean(host.querySelector('.meeting-summary-header button'))).toBe(enabled);
    expect(host.querySelector('.meeting-result-form')).toBeNull();
    expect(writes).toEqual([]);
  });

  function readyDraft(version: number) {
    return { version, policyVersion: 1, cell: 'G7', fields: [], confirmed: true,
      blocker: null, ready: true, preview: meetingEffect(version, staffUser.id, 7),
      projection: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null } };
  }

  it.each([401, 403, 404, 503, 'writer-off', 'route-off', 'not-committed',
    'advanced-empty', 'late', 'older-read', 'legacy', 'preview', 'legacy-waiting', 'legacy-no-route', 'legacy-fixed', 'legacy-denied',
    'waiting', 'fixed', 'missing', 'unavailable', 'mismatch', 'receipt401', 'receipt403', 'receipt404'] as const)(
    'preserves an uncertain visit preference when replay is denied (%s)', async mode => {
      const card = { ...inProgressMeeting(), assignedTo: staffUser.id };
      const fallback = mockDetailFetch(card);
      const contextId = 'e'.repeat(64);
      const selectedAt = '2099-04-10T09:00:00.000Z';
      const time = { selectedAt, reason: null, explanation: null, savedVersion: card.version + 1 };
      const bodies: string[] = [];
      const denied = String(mode).startsWith('receipt');
      const editable = ['advanced-empty', 'late', 'older-read', 'legacy', 'preview', 'legacy-fixed', 'legacy-denied'].includes(String(mode));
      const legacy = String(mode).startsWith('legacy') || mode === 'preview';
      const capability = legacy && mode !== 'preview' ? {}
        : { headers: { 'x-job-time-receipt': mode === 'preview' ? '0' : '1' } };
      const moved = legacy || editable || denied || ['waiting', 'fixed', 'missing', 'unavailable', 'mismatch'].includes(String(mode));
      let restored = false, reads = 0, checks = 0, rejectedPreviews = 0;
      await renderRealtimeScreen(card, new FakeRealtimeEventSource(), vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const version = mode === 'older-read' && restored ? card.version + (checks ? 2 : 3)
          : mode === 'late' && !checks ? card.version : moved && restored && mode !== 'fixed' ? card.version + 2
          : bodies.length && mode !== 'not-committed' ? time.savedVersion : card.version;
        if (url.includes('/follow-up-time/receipts/')) {
          checks++;
          expect(init?.method ?? 'GET').toBe('GET');
          const { clientActionId } = JSON.parse(bodies[0]);
          expect(url).toBe('/api/job-cards/' + card.id + '/meeting-details/follow-up-time/receipts/' + clientActionId);
          if (mode === 'legacy-no-route') return Response.json({}, { status: 404 });
          if (denied && checks === 1) return Response.json({}, { status: Number(String(mode).slice(-3)) });
          if (mode === 'unavailable' && checks === 1) return Response.json({}, { status: 503 });
          return Response.json({ clientActionId, jobCardId: card.id, ...(legacy || mode === 'missing' ? {} : { jobCardVersion: version }),
            preference: mode === 'missing' || mode === 'advanced-empty' || (mode === 'late' && checks === 1) ? null
            : { ...time, contextId: mode === 'mismatch' ? 'a'.repeat(64) : contextId } });
        }
        if (url.includes('/follow-up-time')) {
          if (init?.method === 'POST') {
            bodies.push(String(init.body));
            if (bodies.length === 1) throw new TypeError('response lost');
            if (!restored) {
              const status = mode === 401 || mode === 403 ? mode : 404;
              return Response.json(mode === 'route-off' ? {} : { code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'FORBIDDEN' }, { status });
            }
            if (mode === 'legacy') return Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 });
            if (mode === 'not-committed') return Response.json({ code: 'FOLLOW_UP_PROPOSAL_INVALID',
              error: 'Takip planı değişti.' }, { status: 409 });
            return Response.json({ jobCardId: card.id, jobCardVersion: time.savedVersion,
              preference: { ...time, suggestion: { contextId } } });
          }
          if (restored && mode === 'legacy-denied') return Response.json({}, { status: 403 });
          if (restored && (mode === 'fixed' || mode === 'legacy-fixed')) {
            rejectedPreviews++;
            return Response.json({ code: 'FOLLOW_UP_PROPOSAL_INVALID' }, { status: 409 });
          }
          if (bodies.length && !restored) return Response.json({}, { status: 404 });
          return Response.json({ jobCardId: card.id, jobCardVersion: version, assignedTo: staffUser.id,
            contextId, scheduledAt: selectedAt, ...(mode === 'preview' && restored ? {} : { lastPreference: version === time.savedVersion ? time : null }) });
        }
        if (detailUrlMatches(url, card.id)) {
          reads++;
          if (moved && !editable && restored && mode !== 'fixed') {
            const workflowContext = waitingApprovalJob().workflowContext;
            workflowContext.allowedActions = ['VIEW_MEETING_RESULT'];
            return Response.json({ ...card, status: 'WAITING_APPROVAL', version, workflowContext }, capability);
          }
          if (bodies.length >= 2 && !restored && typeof mode === 'number') return Response.json({}, { status: mode });
          return Response.json({ ...card, version, workflowContext: { ...card.workflowContext, submissionReadiness: {
            evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true, items: [], draftReadiness: readyDraft(version),
          } } }, capability);
        }
        if (url.includes('/meeting-details') && !url.includes('meetingContractVersion=2')) {
          return Response.json({ code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' }, { status: 409 });
        }
        if (url.includes('/meeting-details')) return Response.json({
          jobCardId: card.id, jobCardVersion: version, contractVersion: 2, classification: 'TYPED',
          detailFormat: 1, legacy: meetingDetails, declaration: savedDeclaration,
          ...(!bodies.length || restored || mode !== 'writer-off' ? { draftReadiness: readyDraft(version) } : {}),
        });
        return fallback(input, init);
      }));
      const click = (label: string) => act(async () => {
        buttonByName(document.body, label)!.click();
        await new Promise(resolve => setTimeout(resolve, 0));
      });
      await click('Farklı zaman seç');
      await click('Tercihi kaydet');
      expect(bodies).toHaveLength(1);
      const original = bodies[0];
      expect(JSON.parse(original)).toMatchObject({ clientActionId: expect.any(String), expectedVersion: card.version, contextId, selectedAt });
      await click('Kaydı incele');
      await click('Aynı işlemi tekrar dene');
      expect(bodies).toEqual([original, original]);
      expect(reads).toBe(2);
      expect(host.textContent).not.toContain('Zaman tercihi kaydedilemedi');
      expect(host.textContent).toContain('Zaman tercihinin kaydedilip kaydedilmediğini doğrulayamadık.');
      expect(host.textContent?.includes(card.title)).toBe(typeof mode !== 'number');
      expect(document.querySelector('#visit-preference')).toBeNull();
      expect(buttonByName(host, 'Kaydı incele')).toBeNull();
      expect(buttonByName(document.body, 'Aynı işlemi tekrar dene')).toBeNull();
      expect(buttonByName(host, 'Farklı zaman seç')).toBeNull();
      restored = true;
      await click(typeof mode === 'number' ? 'Erişimi tekrar kontrol et' : 'Güncel durumu yenile');
      expect(reads).toBe(3);
      expect(bodies).toHaveLength(2);
      expect(host.textContent).not.toContain('Takip zamanı tercihi kaydedildi.');
      if (moved) {
        if (mode === 'legacy-waiting' || mode === 'legacy-fixed' || mode === 'legacy-no-route') {
          expect(checks).toBe(0);
          expect(buttonByName(host, 'Aynı işlemi tekrar dene')).toBeNull();
          expect(buttonByName(host, 'Kaydı kontrol et')?.disabled).toBe(false);
          expect(buttonByName(host, 'Güncel planla devam et')?.disabled).toBe(false);
          expect(buttonByName(host, 'Güncel durumu yenile')?.disabled).toBe(false);
          await click('Kaydı kontrol et');
          if (mode === 'legacy-no-route') {
            expect(host.textContent).not.toContain(card.title);
            expect(buttonByName(host, 'Güncel planla devam et')).toBeNull();
            await click('Erişimi tekrar kontrol et');
            await click('Güncel planla devam et');
            expect(host.textContent).toContain('Önceki tercih doğrulanamadı.');
          } else {
            expect(host.textContent).toContain('Önceki zaman tercihiniz kaydedilmiş.');
          }
          expect(checks).toBe(1);
          expect(buttonByName(host, 'Kaydı kontrol et')).toBeNull();
          expect(bodies).toEqual([original, original]);
          return;
        }
        if (legacy) {
          expect(buttonByName(host, 'Kaydı kontrol et')).toBeNull();
          expect(checks).toBe(0);
          if (mode === 'legacy-denied') {
            expect(buttonByName(host, 'Aynı işlemi tekrar dene')).toBeNull();
            expect(buttonByName(host, 'Farklı zaman seç')).toBeNull();
            expect(host.textContent).not.toContain('Önceki tercih doğrulanamadı.');
            expect(bodies).toHaveLength(2);
            return;
          }
          if (mode === 'legacy') {
            await click('Aynı işlemi tekrar dene');
            expect(bodies).toEqual([original, original, original]);
          } else {
            expect(buttonByName(host, 'Aynı işlemi tekrar dene')).toBeNull();
            expect(bodies).toHaveLength(2);
          }
          expect(buttonByName(host, 'Görüşme sonucunu düzenle')?.disabled).toBe(false);
          expect(buttonByName(host, 'Kontrole gönder')?.disabled).toBe(false);
          return;
        }
        if (mode === 'fixed') expect(rejectedPreviews).toBe(1);
        expect(buttonByName(host, 'Kaydı kontrol et')).not.toBeNull();
        await click('Kaydı kontrol et');
        if (mode === 'advanced-empty') {
          expect(buttonByName(host, 'Kontrole gönder')?.disabled).toBe(false);
          expect(host.textContent).toContain('Önceki tercih doğrulanamadı. Güncel planla devam edebilirsiniz.');
          expect(buttonByName(host, 'Kaydı kontrol et')).toBeNull();
          expect(buttonByName(host, 'Farklı zaman seç')?.disabled).toBe(false);
          await click('Farklı zaman seç');
          expect(document.querySelector('#visit-preference')).not.toBeNull();
          expect(bodies).toEqual([original, original]);
          return;
        }
        if (mode === 'older-read') {
          expect(host.textContent).toContain('Önceki zaman tercihiniz kaydedilmiş.');
          expect(buttonByName(host, 'Farklı zaman seç')?.disabled).not.toBe(false);
          expect(buttonByName(host, 'Kontrole gönder')?.disabled).not.toBe(false);
          expect(buttonByName(host, 'Güncel durumu yenile')).not.toBeNull();
          expect(bodies).toHaveLength(2);
          return;
        }
        if (mode === 'late') {
          expect(buttonByName(host, 'Farklı zaman seç')).toBeNull();
          expect(host.textContent).toContain('henüz kayıt bulunamadı');
          await click('Kaydı kontrol et');
        }
        if (denied) {
          expect(host.textContent).not.toContain(card.title);
          expect(buttonByName(host, 'Kaydı kontrol et')).toBeNull();
          await click('Erişimi tekrar kontrol et');
          expect(checks).toBe(1);
          await click('Kaydı kontrol et');
        }
        if (mode === 'unavailable') {
          expect(host.textContent).toContain('Zaman tercihinin kaydedilip kaydedilmediğini doğrulayamadık.');
          await click('Kaydı kontrol et');
        }
        expect(checks).toBe(denied || mode === 'unavailable' || mode === 'late' ? 2 : 1);
        expect(bodies).toEqual([original, original]);
        if (mode === 'missing' || mode === 'mismatch') {
          expect(host.textContent).toContain('Zaman tercihinin kaydedilip kaydedilmediğini doğrulayamadık.');
          expect(host.textContent).not.toContain('Zaman tercihi kaydedilemedi');
          expect(host.textContent).not.toContain('Önceki zaman tercihiniz kaydedilmiş.');
          expect(buttonByName(host, 'Aynı işlemi tekrar dene')).toBeNull();
        } else {
          expect(host.textContent).toContain('Önceki zaman tercihiniz kaydedilmiş.');
          expect(buttonByName(host, 'Kaydı kontrol et')).toBeNull();
        }
        return;
      }
      await click('Aynı işlemi tekrar dene');
      expect(bodies).toEqual([original, original, original]);
      if (mode === 'not-committed') {
        expect(host.textContent).not.toContain('Takip zamanı tercihi kaydedildi.');
        expect(host.textContent).toContain('Takip planı değişti.');
        expect(buttonByName(host, 'Farklı zaman seç')?.disabled).toBe(false);
        await click('Farklı zaman seç');
        expect(bodies).toHaveLength(3);
        return;
      }
      expect(reads).toBe(4);
      expect(host.textContent).toContain('Takip zamanı tercihi kaydedildi.');
      expect(host.textContent).toContain('Kayıtlı tercih · ' + new Date(selectedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
      expect(buttonByName(host, 'Farklı zaman seç')?.disabled).toBe(false);
    });

  it.each([401, 403, 404, 503, 'disabled', 'lagging'] as const)('reconciles a visit preference after %s', async mode => {
    const card = { ...inProgressMeeting(), assignedTo: staffUser.id };
    const fallback = mockDetailFetch(card);
    const contextId = 'f'.repeat(64);
    const selectedAt = '2099-04-10T09:00:00.000Z';
    let posts = 0, reads = 0, version = card.version;
    const time = { selectedAt, reason: null, explanation: null, savedVersion: card.version + 1 };
    await renderRealtimeScreen(card, new FakeRealtimeEventSource(), vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/follow-up-time')) {
        if (init?.method === 'POST') {
          posts++;
          expect(JSON.parse(String(init.body))).toMatchObject({ contextId, selectedAt, expectedVersion: card.version });
          if (mode === 'lagging') return Response.json({ jobCardId: card.id, jobCardVersion: time.savedVersion,
            preference: { ...time, suggestion: { contextId } } });
          const status = mode === 'disabled' || mode === 503 ? 404 : mode;
          return Response.json(mode === 'disabled' ? {} : { code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'FORBIDDEN' }, { status });
        }
        if (posts && mode !== 'lagging') return Response.json({}, { status: 404 });
        return Response.json({ jobCardId: card.id, jobCardVersion: version, assignedTo: staffUser.id,
          contextId, scheduledAt: selectedAt, lastPreference: version === time.savedVersion ? time : null });
      }
      if (detailUrlMatches(url, card.id)) {
        reads++;
        if (posts && typeof mode === 'number' && reads === 2) return Response.json({}, { status: mode });
        if (mode === 'lagging' && reads >= 3) version = time.savedVersion;
        return Response.json({ ...card, version, workflowContext: { ...card.workflowContext, submissionReadiness: {
          evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true, items: [], draftReadiness: readyDraft(version),
        } } });
      }
      if (url.includes('/meeting-details')) return Response.json({
        jobCardId: card.id, jobCardVersion: version, contractVersion: 2, classification: 'TYPED',
        detailFormat: 1, legacy: meetingDetails, declaration: savedDeclaration, draftReadiness: readyDraft(version),
      });
      return fallback(input, init);
    }));
    const click = (label: string) => act(async () => {
      buttonByName(host, label)!.click();
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    await click('Farklı zaman seç');
    await click('Tercihi kaydet');
    expect(posts).toBe(1);
    expect(reads).toBe(2);
    expect(host.querySelector('#visit-preference')).toBeNull();
    expect(host.textContent).not.toContain('Önerilen zaman ·');
    expect(buttonByName(host, 'Farklı zaman seç')).toBeNull();
    if (mode === 'lagging') {
      await click('Güncel durumu yenile');
      expect(host.textContent).toContain('Kayıtlı tercih · ' + new Date(selectedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }));
      expect(buttonByName(host, 'Farklı zaman seç')?.disabled).toBe(false);
    } else {
      if (mode !== 'disabled') expect(host.textContent).not.toContain(card.title);
      if (mode === 503) await click('Erişimi tekrar kontrol et');
      if (mode === 503 || mode === 'disabled') {
        expect(host.textContent).toContain(card.title);
        expect(host.textContent).toContain('Zaman tercihi kaydedilemedi.');
      }
      expect(buttonByName(host, 'Farklı zaman seç')).toBeNull();
    }
    expect(posts).toBe(1);
  });

  it.each(['legacy', 'optional', 'missing-sale', 'missing-source', 'replay'])('checks optional note capability and frozen submission (%s)', async mode => {
    const optional = mode !== 'legacy';
    const source = new FakeRealtimeEventSource();
    const bodies: Record<string, unknown>[] = [];
    let unavailable = false;
    let reloads = 0;
    const card = { ...inProgressMeeting(), assignedTo: staffUser.id };
    const draftReadiness = readyDraft(card.version);
    const fallback = mockDetailFetch(card);
    await renderRealtimeScreen(card, source, vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) throw new TypeError('offline');
        return Response.json(waitingApprovalJob());
      }
      if (url.includes('/job-cards/sale-1')) return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      if (url.includes('/sale-create-context') && mode === 'missing-source') {
        return Response.json({ code: 'JOB_CARD_NOT_FOUND', error: 'İş bulunamadı.' }, { status: 404 });
      }
      if (url.includes('/sale-create-context') && unavailable) {
        reloads++;
        return Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
      }
      if (url.includes('/sale-create-context')) return Response.json({
        sourceVisitId: card.id, sourceVersion: card.version, eligible: true, blockedReason: null,
        customer: { id: 'c1', name: 'ABC Klinik' }, assignee: { id: staffUser.id, name: staffUser.name },
        plannedContact: null, metContact: null, activeSale: mode === 'missing-sale'
          ? { access: 'FULL', id: 'sale-1', title: 'Satış', status: 'IN_PROGRESS' } : null,
      });
      if (url.split('?')[0].endsWith('/sales')) return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
      if (url.includes('/follow-up-time?')) return Response.json({}, { status: 404 });
      if (url.includes('/meeting-details')) return Response.json({
        jobCardId: card.id, jobCardVersion: card.version, contractVersion: 2, classification: 'TYPED',
        detailFormat: 1, legacy: { ...meetingDetails, meetingSummary: 'Teklif görüşüldü.' },
        declaration: savedDeclaration, draftReadiness, ...(optional && { supportsOptionalUnpairedNote: true }),
      });
      if (detailUrlMatches(url, card.id)) return Response.json({ ...card, workflowContext: {
        ...card.workflowContext, submissionReadiness: {
          evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true, items: [], draftReadiness,
        } } });
      return fallback(input, init);
    }));
    await act(async () => buttonByName(host, 'Kontrole gönder')!.click());
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog?.textContent).toContain(optional && !mode.startsWith('missing-') ? 'Yöneticiye not (isteğe bağlı)' : 'Tamamlanma sonucu');
    expect(dialog.querySelector('textarea')?.value).toBe('');
    if (mode !== 'replay') return;
    await act(async () => buttonByName(dialog, 'Kontrole gönder')!.click());
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('note');
    unavailable = true;
    await act(async () => { source.emitJobUpdate('1'); await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(reloads).toBeGreaterThan(0);
    expect(dialog.querySelector('textarea')?.disabled).toBe(true);
    await act(async () => dialog.querySelector<HTMLButtonElement>('button[type=submit]')!.click());
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  describe('AK-05 revision access', () => {
    describe.each(['initial load', 'session retry'])('canonical read race during %s', opening => {
      it.each([
        [404, 'live first'], [404, 'opening first'],
        [200, 'live first'], [200, 'opening first'],
        [503, 'live first'], [503, 'opening first'],
      ] as const)('honors the newer realtime %i (%s)', async (status, order) => {
        const card = { ...inProgressMeeting(), assignedTo: staffUser.id };
        const fresh = { ...card, title: 'Güncel görüşme' };
        const source = new FakeRealtimeEventSource();
        const fallback = mockDetailFetch(fresh);
        const expired = () => Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
        let releaseOpening!: (response: Response) => void;
        let releaseLive!: (response: Response) => void;
        const openingMeeting = new Promise<Response>(resolve => { releaseOpening = resolve; });
        const liveCard = new Promise<Response>(resolve => { releaseLive = resolve; });
        const first = opening === 'session retry' ? 2 : 1;
        let reads = 0;
        let meetings = 0;
        let notifications = 0;
        const writes: string[] = [];
        const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = withoutSaleCapability(String(input));
          if (url.includes('/notifications/')) {
            notifications++;
            return Response.json({ markedCount: 0 });
          }
          if ((init?.method ?? 'GET') !== 'GET') writes.push(url);
          if (detailUrlMatches(url, card.id)) {
            reads++;
            if (reads < first) return expired();
            if (reads === first) return Response.json(card);
            if (reads === first + 1) return liveCard;
          }
          if (url.includes('/meeting-details') && ++meetings === 1) return openingMeeting;
          return fallback(input);
        });
        await renderRealtimeScreen(card, source, fetch);
        if (opening === 'session retry') {
          expect(host.textContent).toContain('Oturum doğrulanamadı');
          await act(async () => buttonByName(host, 'Tekrar dene')!.click());
        }
        expect(meetings).toBe(1);
        await act(async () => source.emitJobUpdate('1'));
        expect(reads).toBe(first + 1);

        // The old card and its meeting match in version, even after reassignment.
        const finishOpening = () => act(async () => releaseOpening(status === 200 ? expired()
          : Response.json({ ...meetingDetails, meetingSummary: 'Eski özel görüşme' })));
        const expectMasked = () => {
          expect(host.textContent).not.toContain(card.title);
          expect(host.textContent).not.toContain('Eski özel görüşme');
          expect(host.querySelector('.meeting-details, #meeting-summary')).toBeNull();
          expect(notifications).toBe(0);
        };
        if (order === 'opening first') {
          await finishOpening();
          expectMasked();
          expect(host.textContent).not.toContain('Oturum doğrulanamadı');
        }
        await act(async () => releaseLive(status === 200 ? Response.json(fresh)
          : Response.json({ code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'UNAVAILABLE' }, { status })));
        if (status === 200) {
          expect(host.textContent).toContain(fresh.title);
          await openMeetingDrawer(host);
          const input = host.querySelector<HTMLTextAreaElement>('#meeting-summary')!;
          await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Yeni taslak');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          });
          if (order === 'live first') await finishOpening();
          expect(host.querySelector('#meeting-summary')).toBe(input);
          expect(input.value).toBe('Yeni taslak');
          expect(notifications).toBe(1);
        } else {
          expect(host.textContent).toContain('İş yüklenemedi');
          expectMasked();
          if (order === 'live first') await finishOpening();
          expectMasked();
          expect(host.textContent).toContain('İş yüklenemedi');
          if (status === 503) await act(async () => buttonByName(host, 'Tekrar dene')!.click());
          else await act(async () => source.emitJobUpdate('2'));
        }
        expect(host.textContent).toContain(fresh.title);
        expect(host.textContent).not.toContain('Eski özel görüşme');
        expect(reads).toBe(first + (status === 200 ? 1 : 2));
        expect(writes).toEqual([]);
      });
    });

    it('joins an in-flight live read on session retry and drains a newer signal after a stale 401', async () => {
      const card = inProgressMeeting();
      const source = new FakeRealtimeEventSource();
      const fallback = mockDetailFetch(card);
      const expired = () => Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
      let release!: (response: Response) => void;
      const pending = new Promise<Response>(resolve => { release = resolve; });
      let reads = 0;
      const fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = withoutSaleCapability(String(input));
        if (detailUrlMatches(url, card.id)) {
          reads++;
          if (reads === 1) return expired();
          if (reads === 2) return pending;
        }
        return fallback(input);
      });
      await renderRealtimeScreen(card, source, fetch);
      await act(async () => source.emitJobUpdate('1'));
      expect(reads).toBe(2);
      await act(async () => buttonByName(host, 'Tekrar dene')!.click());
      await act(async () => source.emitJobUpdate('2'));
      expect(reads).toBe(2);
      await act(async () => release(expired()));
      expect(reads).toBe(3);
      expect(host.textContent).toContain(card.title);
      expect(host.textContent).toContain(meetingDetails.meetingSummary);
    });

    it.each(['realtime', 'session'] as const)(
      'blocks another history denial after a same-screen %s recovery', async recovery => {
        const reason = 'Özel iade açıklaması';
        const card = { ...revisionRequestedJob({ revisionReason: reason }), assignedTo: staffUser.id };
        const source = new FakeRealtimeEventSource();
        const fallback = mockDetailFetch(card);
        const draftReadiness = readyDraft(card.version);
        let reads = 0;
        let histories = 0;
        const writes: string[] = [];
        let rejectOld!: (r: Response) => void;
        let rejectCurrent!: (r: Response) => void;
        const oldHistory = new Promise<Response>(resolve => { rejectOld = resolve; });
        const currentHistory = new Promise<Response>(resolve => { rejectCurrent = resolve; });
        const denied = () => Response.json({ code: 'JOB_CARD_NOT_FOUND' }, { status: 404 });
        const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = withoutSaleCapability(String(input));
          if (url.includes('/notifications/')) return Response.json({ markedCount: 0 });
          if ((init?.method ?? 'GET') !== 'GET') writes.push(url);
          if (url.includes('/meeting-submissions')) {
            histories++;
            if (histories === 1) return recovery === 'realtime' ? oldHistory
              : Response.json({ code: 'FORBIDDEN' }, { status: 403 });
            return currentHistory;
          }
          if (url.includes('/meeting-details')) return Response.json({
            jobCardId: card.id, jobCardVersion: card.version, contractVersion: 2, classification: 'TYPED',
            detailFormat: 1, legacy: meetingDetails, declaration: savedDeclaration, draftReadiness,
          });
          if (detailUrlMatches(url, card.id)) {
            reads++;
            if (reads === 2) return recovery === 'realtime' ? denied()
              : Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 });
            if (reads === 4 || reads === 5) return Response.json({}, { status: 503 });
            return Response.json({ ...card, workflowContext: { ...card.workflowContext, submissionReadiness: {
              evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true, items: [], draftReadiness,
            } } });
          }
          return fallback(input);
        });
        await renderRealtimeScreen(card, source, fetch);
        if (recovery === 'realtime') await act(async () => source.emitJobUpdate('1'));
        expect(host.textContent).toContain(recovery === 'realtime' ? 'İş yüklenemedi' : 'Oturum doğrulanamadı');
        expect(host.textContent).not.toContain(reason);
        await act(async () => {
          if (recovery === 'realtime') source.emitJobUpdate('2');
          else buttonByName(host, 'Tekrar dene')!.click();
        });
        expect(histories).toBe(2);
        await openMeetingDrawer(host);
        const input = host.querySelector<HTMLTextAreaElement>('#meeting-summary')!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Özel taslak');
          input.dispatchEvent(new Event('input', { bubbles: true }));
          rejectOld(denied());
        });
        expect(host.querySelector('#meeting-summary')).toBe(input);
        expect(reads).toBe(3);
        await act(async () => rejectCurrent(denied()));
        expect(host.textContent).toContain('Erişim doğrulanamadı');
        expect(host.querySelector('.meeting-details, #meeting-summary')).toBeNull();
        for (const text of [reason, card.title, meetingDetails.meetingSummary!]) expect(host.textContent).not.toContain(text);
        const retry = buttonByName(host, 'Erişimi tekrar kontrol et')!;
        retry.focus();
        await act(async () => retry.click());
        expect(host.querySelector('.meeting-details')).toBeNull();
        expect(document.activeElement).toBe(buttonByName(host, 'Erişimi tekrar kontrol et'));
        await act(async () => buttonByName(host, 'Erişimi tekrar kontrol et')!.click());
        expect(host.querySelector('.meeting-revision')?.textContent).toContain(reason);
        expect([reads, histories]).toEqual([6, 2]);
        expect(writes).toEqual([]);
      });

    it.each([
      ['list', 404, 'JOB_CARD_NOT_FOUND', 404],
      ['detail', 403, 'FORBIDDEN', 403],
      ['detail', 401, 'SESSION_EXPIRED', 401],
      ['list', 401, 'UNAUTHENTICATED', 503],
      ['detail', 404, 'JOB_CARD_NOT_FOUND', 'other-assignee'],
      ['detail', 401, 'UNAUTHENTICATED', 'offline'],
      ['list', 404, 'JOB_CARD_NOT_FOUND', 'offline'],
      ['detail', 404, 'JOB_CARD_NOT_FOUND', 503],
      ['detail', 404, 'MEETING_SUBMISSION_NOT_FOUND', 0],
      ['list', 503, 'UNAVAILABLE', 0],
      ['list', 403, 'FORBIDDEN', 200],
      ['detail', 403, 'FORBIDDEN', 'no-view'],
    ] as const)('handles %s %s %s with card access %s', async (stage, status, code, access) => {
      const reason = 'Özette özel notu düzeltin.';
      const revised = revisionRequestedJob({ revisionReason: reason });
      const card = { ...revised, assignedTo: staffUser.id };
      const lifecycle = card.workflowContext.lifecycle;
      lifecycle.submittedBy = { id: staffUser.id, name: staffUser.name };
      const entry = { id: '741014bd-fc55-4226-b7cb-79674168a42b', source: 'TYPED', classification: 'TYPED',
        submittedAt: lifecycle.submittedAt, submittedBy: staffUser.id, submittedVersion: 3,
        resolution: { id: 'r1', resolvedVersion: 4, resolutionKind: 'REQUEST_REVISION' } };
      const draftReadiness = readyDraft(card.version);
      let cards = 0;
      let errors = 0;
      const interrupted = access === 503 || access === 'offline' || access === 'other-assignee';
      let finishRead!: () => void;
      const pendingRead = new Promise<void>(resolve => { finishRead = resolve; });
      let deny!: () => void;
      const blocked = new Promise<Response>(resolve => {
        deny = () => resolve(Response.json({ code, error: 'Okuma reddedildi.' }, { status }));
      });
      const writes: string[] = [];
      const fallback = mockDetailFetch(card);
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.includes('/notifications/')) return Response.json({ markedCount: 0 });
        if ((init?.method ?? 'GET') !== 'GET') writes.push(url);
        if (url.includes('/meeting-submissions')) {
          if (stage === 'detail' && url.includes('?limit=1')) return Response.json({ items: [entry] });
          errors++;
          return blocked;
        }
        if (url.includes('/meeting-details')) return Response.json({
          jobCardId: card.id, jobCardVersion: card.version, contractVersion: 2, classification: 'TYPED',
          detailFormat: 1, legacy: meetingDetails, declaration: savedDeclaration, draftReadiness,
        });
        if (detailUrlMatches(url, card.id)) {
          cards++;
          if (cards === 2 && interrupted) {
            await pendingRead;
            if (access === 'offline') throw new TypeError('offline');
            if (access === 'other-assignee') return Response.json({
              ...card, assignedTo: 's2', assignee: { id: 's2', name: 'Başka personel' },
              workflowContext: { ...card.workflowContext, allowedActions: [] },
            });
            return Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
          }
          if (cards > 1 && access === 'no-view') {
            return Response.json({ ...card, workflowContext: { ...card.workflowContext, allowedActions: [] } });
          }
          if (cards === 2 && !interrupted && access && access !== 200) {
            return Response.json({ code, error: 'Kart erişimi kaldırıldı.' }, { status: access });
          }
          return Response.json({ ...card, workflowContext: { ...card.workflowContext, submissionReadiness: {
            evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true, items: [], draftReadiness,
          } } });
        }
        return fallback(input);
      });
      await renderScreen(card, staffUser, fetch);
      expect(host.querySelector('.meeting-revision')?.textContent).toContain(reason);
      expect(errors).toBe(1);
      await openMeetingDrawer(host);
      const input = host.querySelector<HTMLTextAreaElement>('#meeting-summary')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, 'Gizli taslak');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { deny(); await new Promise(resolve => setTimeout(resolve, 0)); });
      if (interrupted) {
        const expectMasked = () => {
          expect(host.querySelector('.meeting-details, #meeting-summary, [data-job-decision-panel]')).toBeNull();
          for (const text of [card.title, reason, meetingDetails.meetingSummary!, 'Gizli taslak']) {
            expect(host.textContent).not.toContain(text);
          }
          expect(buttonByName(host, 'Taslağı kaydet')).toBeNull();
          expect(writes).toEqual([]);
        };
        expect(cards).toBe(2);
        expectMasked();
        expect(host.textContent).toContain('Erişim kontrol ediliyor');
        await act(async () => { finishRead(); await new Promise(resolve => setTimeout(resolve, 0)); });
        expectMasked();
        expect(host.textContent).toContain('Erişim doğrulanamadı');
        expect(cards).toBe(2);
        await act(async () => { buttonByName(host, 'Erişimi tekrar kontrol et')!.click(); });
        expect(host.textContent).toContain(card.title);
        expect(host.textContent).toContain(meetingDetails.meetingSummary);
        expect(host.querySelector('.meeting-revision')?.textContent).toContain(reason);
        expect(buttonByName(host, 'Karşılaştırmayı tekrar dene')).not.toBeNull();
        await openMeetingDrawer(host);
        expect(host.querySelector<HTMLTextAreaElement>('#meeting-summary')?.value).toBe(meetingDetails.meetingSummary);
      } else if (access && access !== 200) {
        expect(host.querySelector('.meeting-details')).toBeNull();
        expect(host.querySelector('#meeting-summary')).toBeNull();
        for (const text of [reason, meetingDetails.meetingSummary!, 'Gizli taslak']) {
          expect(host.textContent).not.toContain(text);
        }
        if (access === 'no-view') expect(host.textContent).toContain(card.title);
        else {
          expect(host.textContent).not.toContain(card.title);
          expect(host.textContent).toContain(access === 401 ? 'Oturum' : 'İş yüklenemedi');
        }
      } else {
        expect(host.querySelector<HTMLTextAreaElement>('#meeting-summary')?.value).toBe('Gizli taslak');
        expect(host.textContent).toContain(reason);
      }
      if (access === 401) {
        await act(async () => { buttonByName(host, 'Tekrar dene')!.click(); });
        expect(host.querySelector('.meeting-revision')?.textContent).toContain(reason);
        expect(host.querySelector('#meeting-summary')).toBeNull();
      }
      expect(cards).toBe(interrupted || access === 401 ? 3 : access ? 2 : 1);
      expect(errors).toBe(1);
      expect(writes).toEqual([]);
    });
  });

  it('refreshes backend submission readiness after meeting result save', async () => {
    const missingReadiness = {
      evaluatedAt: '2026-07-17T12:00:00.000Z',
      ready: false,
      items: [
        { code: 'MEETING_TIME_VALID' as const, state: 'missing' as const },
        { code: 'MEETING_OUTCOME_VALID' as const, state: 'missing' as const },
        { code: 'MEETING_SUMMARY_PRESENT' as const, state: 'missing' as const },
      ],
    };
    const metReadiness = {
      evaluatedAt: '2026-07-17T12:05:00.000Z',
      ready: true,
      items: [
        { code: 'MEETING_TIME_VALID' as const, state: 'met' as const },
        { code: 'MEETING_OUTCOME_VALID' as const, state: 'met' as const },
        { code: 'MEETING_SUMMARY_PRESENT' as const, state: 'met' as const },
      ],
    };
    const emptyMeeting: MeetingDetails = {
      jobCardId: 'job-1', meetingAt: null, outcome: null, meetingSummary: null,
      nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
    };
    const savedMeeting: MeetingDetails = {
      jobCardId: 'job-1', meetingAt: '2026-07-16T10:00:00.000Z', outcome: 'POSITIVE',
      meetingSummary: 'Olumlu görüşme', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 4,
    };
    const initialCard: JobCard = {
      ...inProgressMeeting(),
      version: 3,
      assignedTo: staffUser.id,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { submissionReadiness: missingReadiness }),
    };
    const refreshedCard: JobCard = {
      ...initialCard,
      version: 4,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { submissionReadiness: metReadiness }),
    };
    let currentCard = initialCard;
    let currentMeeting = emptyMeeting;
    const flush = async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const change = (
      element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
      value: string,
    ) => {
      const prototype = element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
      element.dispatchEvent(new Event(
        element instanceof HTMLSelectElement ? 'change' : 'input',
        { bubbles: true },
      ));
    };
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: vi.fn(() => 'meeting-save-1'),
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details') && init?.method === 'PATCH') {
        currentMeeting = savedMeeting;
        currentCard = refreshedCard;
        return Response.json(savedMeeting);
      }
      if (url.includes('/meeting-details')) return Response.json(currentMeeting);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) return Response.json(currentCard);
      throw new Error(`Unexpected request: ${url}`);
    }));

    await act(async () => {
      root.render(<JobDetailScreen
        jobId={initialCard.id}
        user={staffUser}
        onBack={() => {}}
        onChanged={() => {}}
      />);
      await flush();
    });

    for (const label of [
      'Gerçekleşen görüşme zamanı',
      'Görüşme sonucu',
      'Görüşme özeti',
    ]) {
      const item = Array.from(host.querySelectorAll('.workflow-requirement'))
        .find((el) => el.querySelector('.workflow-requirement-label')?.textContent === label);
      expect(item?.querySelector('.workflow-requirement-state')?.textContent).toBe('Eksik');
    }
    expect(buttonByName(host, 'Kontrole gönder')).not.toBeNull();

    await openMeetingDrawer(host);
    await act(async () => {
      change(host.querySelector('#meeting-actual-at') as HTMLInputElement, '2026-07-16T13:00');
      change(host.querySelector('#meeting-outcome') as HTMLSelectElement, 'POSITIVE');
      change(host.querySelector('#meeting-summary') as HTMLTextAreaElement, 'Olumlu görüşme');
    });
    await act(async () => {
      (host.querySelector('form.meeting-result-form') as HTMLFormElement).requestSubmit();
      await flush();
      await flush();
    });

    expect(host.textContent).toContain('Görüşme sonucu kaydedildi.');
    for (const label of [
      'Gerçekleşen görüşme zamanı',
      'Görüşme sonucu',
      'Görüşme özeti',
    ]) {
      const item = Array.from(host.querySelectorAll('.workflow-requirement'))
        .find((el) => el.querySelector('.workflow-requirement-label')?.textContent === label);
      expect(item?.querySelector('.workflow-requirement-state')?.textContent).toBe('Tamam');
    }
    expect(buttonByName(host, 'Kontrole gönder')).not.toBeNull();
  });

  it('uses exactly one structured subresource for each canonical type', () => {
    const source = readFileSync(`${process.cwd()}/src/JobDetail.tsx`, 'utf8');

    expect(source).toContain("if (job.type === 'PRODUCT_DELIVERY')");
    expect(source).toContain("if (job.type === 'GENERAL_TASK')");
    expect(source).toContain('VIEW_MEETING_RESULT');
    expect(source).toContain('listDeliveryItems');
    expect(source).toContain('getMeetingDetails');
    expect(source).toContain('className="delivery-lines"');
  });

  it('shows submit only after the backend status is IN_PROGRESS', () => {
    const inProgress = {
      ...job,
      status: 'IN_PROGRESS' as const,
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: [],
        submissionReadiness: {
          evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true,
          items: [{ code: 'DELIVERY_ITEM_PRESENT', state: 'met' }],
        },
      }),
    };
    const html = renderToStaticMarkup(<JobDetailPanel job={inProgress} items={[item]}
      user={staffUser} pending={false} message="" onBack={() => {}} onCommand={() => {}} />);
    expect(html).toContain('Kontrole gönder');
    expect(html).not.toContain('İşi başlat');
  });

  it('uses the current backend version for start and submit', async () => {
    const start = vi.fn().mockResolvedValue({ ...job, status: 'IN_PROGRESS', version: 3 });
    const submit = vi.fn().mockResolvedValue({ ...job, status: 'WAITING_APPROVAL', version: 4 });
    const refresh = vi.fn();
    await runStaffJobCommand(job, 'start', { start, submit, refresh, createActionId: () => 'action-1' });
    await runStaffJobCommand({ ...job, status: 'IN_PROGRESS', version: 3 }, 'submit', {
      start, submit, refresh, createActionId: () => 'action-2',
    }, 'Teslim tamamlandı');
    expect(start).toHaveBeenCalledWith('job-1', { clientActionId: 'action-1', expectedVersion: 2 });
    expect(submit).toHaveBeenCalledWith('job-1', {
      clientActionId: 'action-2', expectedVersion: 3, note: 'Teslim tamamlandı',
    });

    submit.mockClear();
    await runStaffJobCommand({
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'CUSTOMER_VISIT',
      status: 'IN_PROGRESS',
      version: 3,
    }, 'submit', {
      start, submit, refresh, createActionId: () => 'action-3',
    }, 'Ziyaret tamamlandı', {
      scheduledAt: '2026-07-24T10:00:00.000Z',
      type: 'SALES_MEETING',
      assignedTo: 's1',
      followUpInstructions: 'Takip: Ziyaret',
    }, {
      jobCardId: 'job-1', meetingAt: '2026-07-17T10:00:00.000Z',
      outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
      meetingSummary: 'Ziyaret tamamlandı', nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
    });
    expect(submit).toHaveBeenCalledWith('job-1', {
      clientActionId: 'action-3', expectedVersion: 3, note: 'Ziyaret tamamlandı',
      followUpProposal: expect.objectContaining({
        type: 'SALES_MEETING',
        assignedTo: 's1',
        followUpInstructions: expect.any(String),
      }),
    });
  });

  it('refetches and explains a stale-version conflict', async () => {
    const refreshed = { ...job, status: 'IN_PROGRESS' as const, version: 3 };
    const refresh = vi.fn().mockResolvedValue(refreshed);
    const result = await runStaffJobCommand(job, 'start', {
      start: vi.fn().mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Kart güncellendi.')),
      submit: vi.fn(), refresh, createActionId: () => 'action-1',
    });
    expect(result).toEqual({ kind: 'conflict', job: refreshed });
    expect(refresh).toHaveBeenCalledWith('job-1');
  });

  it('does not re-derive permissions from local capability helpers', () => {
    const source = readFileSync(`${process.cwd()}/src/JobDetail.tsx`, 'utf8');
    expect(source).not.toContain('jobCapabilities');
    expect(source).not.toContain('availableLifecycleCommands');
    expect(source).not.toContain('primaryLifecycleCommand');
    expect(source).toContain('deriveJobWorkflowPresentation');
  });

  it('uses presentation successMessage only — no generic command label concatenation', () => {
    const source = readFileSync(`${process.cwd()}/src/JobDetail.tsx`, 'utf8');
    expect(source).toContain('transition.successMessage');
    expect(source).not.toContain('işlemi tamamlandı');
    expect(source).not.toMatch(/\$\{transition\?\.label/);
  });

  it.each([
    {
      command: 'SUBMIT_FOR_APPROVAL' as const,
      expected: 'İş yönetici kontrolüne gönderildi. Kontrol tamamlanana veya iş geri çekilene kadar kayıtlar düzenlenemez.',
      setup: () => {
        const card = {
          ...job,
          status: 'IN_PROGRESS' as const,
          version: 3,
          workflowContext: staffContext('IN_PROGRESS', {
            startedAt: '2026-07-17T09:00:00.000Z',
          }, {
            allowedActions: [],
            submissionReadiness: {
              evaluatedAt: '2026-07-17T12:00:00.000Z', ready: true,
              items: [{ code: 'DELIVERY_ITEM_PRESENT' as const, state: 'met' as const }],
            },
          }),
        };
        return {
          card,
          user: staffUser,
          trigger: 'Kontrole gönder',
          endpoint: '/submit-for-approval?includeSubmitLocationCapability=true',
          next: {
            ...card,
            status: 'WAITING_APPROVAL' as const,
            version: 4,
            workflowContext: staffContext('WAITING_APPROVAL', {
              startedAt: '2026-07-17T09:00:00.000Z',
              submittedAt: '2026-07-17T12:00:00.000Z',
            }, { allowedActions: [] }),
          },
          confirm: 'Kontrole gönder',
          reason: 'Teslim tamamlandı',
          needsDialog: true as const,
        };
      },
    },
    {
      command: 'APPROVE' as const,
      expected: 'İş tamamlandı.',
      setup: () => {
        const card = {
          ...job,
          status: 'WAITING_APPROVAL' as const,
          version: 4,
          workflowContext: contextWith({
            allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
            allowedActions: ['VIEW_NOTES'],
            lifecycle: {
              ...baseLifecycle,
              startedAt: '2026-07-17T09:00:00.000Z',
              submittedAt: '2026-07-17T10:00:00.000Z',
              submittedBy: { id: 's1', name: 'Ayşe Personel' },
            },
            submissionReadiness: null,
          }),
        };
        return {
          card,
          user: managerUser,
          trigger: 'Kontrolü tamamla ve işi kapat',
          confirm: 'İşi onayla',
          endpoint: '/approve',
          next: {
            ...card,
            status: 'COMPLETED' as const,
            version: 5,
            workflowContext: contextWith({
              allowedCommands: [],
              allowedActions: ['VIEW_NOTES'],
              lifecycle: {
                ...baseLifecycle,
                startedAt: '2026-07-17T09:00:00.000Z',
                submittedAt: '2026-07-17T10:00:00.000Z',
                approvedAt: '2026-07-17T11:00:00.000Z',
              },
              submissionReadiness: null,
            }),
          },
          needsDialog: true as const,
        };
      },
    },
    {
      command: 'REQUEST_REVISION' as const,
      expected: 'İş düzeltme için personele geri gönderildi.',
      setup: () => {
        const card = {
          ...job,
          status: 'WAITING_APPROVAL' as const,
          version: 4,
          workflowContext: contextWith({
            allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
            allowedActions: ['VIEW_NOTES'],
            lifecycle: {
              ...baseLifecycle,
              startedAt: '2026-07-17T09:00:00.000Z',
              submittedAt: '2026-07-17T10:00:00.000Z',
              submittedBy: { id: 's1', name: 'Ayşe Personel' },
            },
            submissionReadiness: null,
          }),
        };
        return {
          card,
          user: managerUser,
          trigger: 'Düzeltme için personele geri gönder',
          confirm: 'Düzeltme için geri gönder',
          reason: 'Miktarı düzeltin',
          endpoint: '/request-revision',
          next: {
            ...card,
            status: 'REVISION_REQUESTED' as const,
            version: 5,
            workflowContext: contextWith({
              allowedCommands: [],
              allowedActions: ['VIEW_NOTES'],
              lifecycle: {
                ...baseLifecycle,
                startedAt: '2026-07-17T09:00:00.000Z',
                submittedAt: '2026-07-17T10:00:00.000Z',
                revisionRequestedAt: '2026-07-17T11:00:00.000Z',
                revisionReason: 'Miktarı düzeltin',
              },
              submissionReadiness: null,
            }),
          },
          needsDialog: true as const,
        };
      },
    },
    {
      command: 'RESUME' as const,
      expected: 'İş yeniden düzenlemeye açıldı. Tamamladığınızda tekrar kontrole gönderin.',
      setup: () => {
        const card = revisionRequestedJob({ revisionReason: 'Miktarı düzeltin' });
        return {
          card,
          user: staffUser,
          trigger: 'Düzeltmeye başla',
          endpoint: '/resume',
          next: {
            ...card,
            status: 'IN_PROGRESS' as const,
            version: card.version + 1,
            workflowContext: staffContext('IN_PROGRESS', {
              startedAt: '2026-07-17T09:00:00.000Z',
              acceptedAt: '2026-07-17T08:30:00.000Z',
              acceptedBy: { id: 's1', name: 'Ayşe Personel' },
              submittedAt: '2026-07-17T10:00:00.000Z',
              revisionRequestedAt: '2026-07-17T11:00:00.000Z',
              revisionReason: 'Miktarı düzeltin',
            }),
          },
          needsDialog: false as const,
        };
      },
    },
  ])('uses presentation success copy for $command', async ({ command, expected, setup }) => {
    const scenario = setup();
    const flush = async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) {
        return Response.json({ items: scenario.card.type === 'PRODUCT_DELIVERY' ? [item] : [] });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: scenario.card.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.endsWith(scenario.endpoint) && init?.method === 'POST') {
        return Response.json(scenario.next);
      }
      if (detailUrlMatches(url, scenario.card.id)) {
        return Response.json(scenario.card);
      }
      if (url.includes('/follow-up-suggestion')) {
        return Response.json({
          scheduledAt: '2026-07-24T10:00:00.000Z',
          type: scenario.card.type === 'GENERAL_TASK' ? 'GENERAL_TASK' : 'SALES_MEETING',
          assignedTo: scenario.card.assignedTo,
          followUpInstructions: 'Takip: Test takibi',
          evaluation: {
            level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (url.endsWith('/api/calendar/assignees')) {
        return Response.json({ items: [{ id: 's1', name: 'Ayşe Personel' }] });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));

    await act(async () => {
      root.render(<JobDetailScreen
        jobId={scenario.card.id}
        user={scenario.user}
        onBack={() => {}}
        onChanged={() => {}}
      />);
      await flush();
    });

    const trigger = buttonByName(host, scenario.trigger)!;
    expect(trigger).not.toBeNull();
    await act(async () => { trigger.click(); await flush(); });

    if (scenario.needsDialog) {
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(dialog).not.toBeNull();
      if (command === 'SUBMIT_FOR_APPROVAL') {
        expect(dialog.textContent).toContain('Tamamlanma sonucu');
        expect(dialog.textContent).toContain(
          'Bu açıklama, yönetici kontrolüne gönderilen iş kaydında saklanır.',
        );
        await act(async () => {
          buttonByName(dialog, scenario.confirm!)!.click();
          await flush();
        });
        expect(dialog.querySelector('[role="alert"]')?.textContent)
          .toContain('Tamamlanma sonucu zorunludur.');
        expect(vi.mocked(fetch).mock.calls.some(([url]) => withoutSaleCapability(String(url)).endsWith(scenario.endpoint)))
          .toBe(false);
      }
      if (command === 'APPROVE') expect(dialog.textContent).toContain('Onay notu');
      if ('reason' in scenario && scenario.reason) {
        const textarea = dialog.querySelector<HTMLTextAreaElement>('form textarea')!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
            ?.set?.call(textarea, scenario.reason);
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      await act(async () => {
        buttonByName(dialog, scenario.confirm!)!.click();
        await flush();
      });
    }

    const transitionCall = vi.mocked(fetch).mock.calls.find(([url, init]) =>
      withoutSaleCapability(String(url)).endsWith(scenario.endpoint) && (init as RequestInit | undefined)?.method === 'POST');
    const transitionBody = transitionCall
      ? JSON.parse(String((transitionCall[1] as RequestInit).body))
      : null;
    if (command === 'SUBMIT_FOR_APPROVAL') {
      expect(transitionBody).toMatchObject({ note: 'Teslim tamamlandı' });
      expect(Object.keys(transitionBody).filter((key) => key === 'note')).toHaveLength(1);
    }
    if (command === 'APPROVE') expect(transitionBody).not.toHaveProperty('note');

    const feedback = host.querySelector<HTMLElement>('[role="status"]');
    expect(feedback?.textContent).toBe(expected);
  });

  it('discards a pending Job A accept response after navigation to Job B', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
        allowedActions: [],
        submissionReadiness: null,
      }),
    };
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');

    await act(async () => {
      resolveAccept(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('ABC Klinik ürün teslimi');
    expect(host.textContent).not.toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('DurumKabul edildi');
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('discards an old Job A START refresh continuation after navigation to Job B', async () => {
    const source = new FakeRealtimeEventSource();
    const meetingA: JobCard = {
      ...inProgressMeeting(),
      status: 'ACCEPTED',
      version: 3,
      title: 'A Görüşmesi — Başlatılacak',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: false }),
    };
    const startedA: JobCard = {
      ...meetingA,
      status: 'IN_PROGRESS',
      version: meetingA.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
        allowedActions: [],
        submissionReadiness: null,
      }),
    };
    let resolveStart: (value: Response) => void = () => {};
    const startGate = new Promise<Response>((resolve) => { resolveStart = resolve; });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) return Response.json({ ...meetingDetails, jobCardVersion: 3 });
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') return startGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(meetingA);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
    });

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      resolveStart(Response.json(startedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('A Görüşmesi');
    expect(host.textContent).not.toContain('İş uygulanmaya başladı');
    expect(host.textContent).not.toContain('DurumUygulanıyor');
  });

  it('does not let an old Job A drain finally clear the new Job B drain owner', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
        allowedActions: [],
        submissionReadiness: null,
      }),
    };
    const newerB: JobCard = {
      ...jobB,
      version: jobB.version + 1,
      title: 'B İşi — Güncel durum',
    };
    const gates: Record<string, { resolve: (value: Response) => void }> = {};
    const jobGetCounts: Record<string, number> = { 'job-1': 0, 'job-2': 0 };
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobGetCounts['job-1'] += 1;
        if (jobGetCounts['job-1'] === 1) return Response.json(job);
        const gate: { resolve: (value: Response) => void } = { resolve: () => {} };
        gates['job-1-drain'] = gate;
        return new Promise<Response>((resolve) => { gate.resolve = resolve; });
      }
      if (detailUrlMatches(url, 'job-2')) {
        jobGetCounts['job-2'] += 1;
        if (jobGetCounts['job-2'] === 1) return Response.json(jobB);
        if (jobGetCounts['job-2'] === 2) {
          const gate: { resolve: (value: Response) => void } = { resolve: () => {} };
          gates['job-2-drain'] = gate;
          return new Promise<Response>((resolve) => { gate.resolve = resolve; });
        }
        return Response.json(newerB);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(gates['job-1-drain']).toBeDefined();

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      source.emitJobUpdateFor('2', 'job-2');
      await Promise.resolve();
    });
    expect(gates['job-2-drain']).toBeDefined();

    await act(async () => {
      gates['job-1-drain'].resolve(Response.json(job));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    await act(async () => {
      source.emitJobUpdateFor('3', 'job-2');
      await Promise.resolve();
    });
    expect(jobGetCounts['job-2']).toBe(2);

    await act(async () => {
      gates['job-2-drain'].resolve(Response.json(newerB));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('B İşi — Güncel durum');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('does not let an old Job A mutation finally clear the new Job B mutation', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
        allowedActions: [],
        submissionReadiness: null,
      }),
    };
    const acceptedB: JobCard = {
      ...jobB,
      status: 'ACCEPTED',
      version: jobB.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [] }),
    };
    let resolveAcceptA: (value: Response) => void = () => {};
    const acceptAGate = new Promise<Response>((resolve) => { resolveAcceptA = resolve; });
    let resolveAcceptB: (value: Response) => void = () => {};
    const acceptBGate = new Promise<Response>((resolve) => { resolveAcceptB = resolve; });
    const acceptBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptBodies.push(JSON.parse(String(init.body)));
        if (acceptBodies.length === 1) return acceptAGate;
        return acceptBGate;
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    expect(acceptBodies).toHaveLength(2);

    await act(async () => {
      resolveAcceptA(Response.json(acceptedB));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const pendingButton = buttonByName(host, 'İşleniyor…') as HTMLButtonElement | null;
    expect(pendingButton?.disabled).toBe(true);

    await act(async () => {
      resolveAcceptB(Response.json(acceptedB));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('clears dialog and editor state from Job A after navigation to Job B', async () => {
    const source = new FakeRealtimeEventSource();
    const waitingA: JobCard = {
      ...inProgressMeeting(),
      status: 'WAITING_APPROVAL',
      version: 4,
      title: 'A — Onay bekleyen görüşme',
      workflowContext: staffContext('WAITING_APPROVAL', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', { createdAt: '2026-07-17T08:00:00.000Z' }, {
        allowedActions: [],
        submissionReadiness: null,
      }),
    };
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) return Response.json({ ...meetingDetails, jobCardVersion: 4 });
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) return Response.json(waitingA);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Kontrolden çıkar ve kayıtları düzenle')?.click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Kontrolden çıkar ve düzenle');

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Kontrolden çıkar ve düzenle');
    expect(host.textContent).not.toContain('A — Onay bekleyen görüşme');
  });

  it('does not carry Job A start capture or action id into Job B', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const jobB: JobCard = {
      ...acceptedA,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const startedB: JobCard = {
      ...jobB,
      status: 'IN_PROGRESS',
      version: jobB.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 24.5 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return Response.json(startedB);
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(acceptedA);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(startBodies).toHaveLength(1);
    const captureA = startBodies[0].locationCapture;

    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(startBodies).toHaveLength(2);
    expect(startBodies[1]).not.toEqual(startBodies[0]);
    expect(startBodies[1]).toMatchObject({ expectedVersion: jobB.version });
    expect(startBodies[1].locationCapture).not.toEqual(captureA);
    expect(startBodies[1].locationCapture).toMatchObject({
      outcome: 'captured',
      latitude: 39.92077,
      longitude: 32.85411,
      accuracyMeters: 24.5,
    });
  });

  it('coalesces a double-click during the access check into one canonical reload', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Yeniden yükleme sonrası güncel görüşme',
    };
    let resolveReloadGet: (value: Response) => void = () => {};
    const reloadGetGate = new Promise<Response>((resolve) => { resolveReloadGet = resolve; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 3 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(meeting);
        if (jobCardRequests === 2) return reloadGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi');

    await act(async () => {
      const reload = buttonByName(host, 'En güncel bilgileri yükle');
      reload?.click();
      reload?.click();
      await Promise.resolve();
    });
    expect(jobCardRequests).toBe(2);

    await act(async () => {
      resolveReloadGet(Response.json(newer));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(3);
    expect(host.textContent).toContain('Yeniden yükleme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('lets three concurrent reload callers share one canonical drain', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Paylaşılan yeniden yükleme sonrası güncel görüşme',
    };
    let resolveReloadGet: (value: Response) => void = () => {};
    const reloadGetGate = new Promise<Response>((resolve) => { resolveReloadGet = resolve; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 3 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests <= 2) return Response.json(meeting);
        if (jobCardRequests === 3) return reloadGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    const reload = buttonByName(host, 'En güncel bilgileri yükle') as HTMLButtonElement;

    await act(async () => {
      reload.click();
      reload.click();
      reload.click();
      await Promise.resolve();
    });
    expect(jobCardRequests).toBe(3);

    await act(async () => {
      resolveReloadGet(Response.json(newer));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(3);
    expect(host.textContent).toContain('Paylaşılan yeniden yükleme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('only adds a generation-required follow-up when an event arrives during a reload fetch', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Etkinlik sonrası güncel görüşme',
    };
    let resolveReloadGet: (value: Response) => void = () => {};
    const reloadGetGate = new Promise<Response>((resolve) => { resolveReloadGet = resolve; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 4 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests <= 2) return Response.json(meeting);
        if (jobCardRequests === 3) return reloadGetGate;
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });

    await act(async () => {
      const reload = buttonByName(host, 'En güncel bilgileri yükle');
      reload?.click();
      reload?.click();
      await Promise.resolve();
    });
    expect(jobCardRequests).toBe(3);

    await act(async () => {
      source.emitJobUpdate('2');
      await Promise.resolve();
    });
    await act(async () => {
      resolveReloadGet(Response.json(meeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Etkinlik sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(jobCardRequests).toBe(4);
  });

  it('keeps the unresolved banner after a reload failure and allows a later retry', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Yeniden deneme sonrası güncel görüşme',
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: jobCardRequests >= 4 ? newer.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests <= 2) return Response.json(meeting);
        if (jobCardRequests === 3) throw new TypeError('network');
        return Response.json(newer);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });

    await act(async () => {
      const reload = buttonByName(host, 'En güncel bilgileri yükle');
      reload?.click();
      reload?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // UI-010 P-2/P-3: the failed read while the record editor is open leaves
    // the failed-update notice (the open draft is named), and no automatic
    // drain runs because the page is not clean.
    expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
    expect(host.textContent).toContain('Açık düzenlemeniz korunuyor.');
    expect(jobCardRequests).toBe(3);

    await act(async () => {
      buttonByName(host, 'Tekrar dene')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(4);
    expect(host.textContent).toContain('Yeniden deneme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).not.toContain('Güncel bilgiler yüklenemedi.');
  });

  it('discards a Job A response that resolves between Job B commit and passive reset', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    await act(async () => {
      resolveAccept(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('ABC Klinik ürün teslimi');
    expect(host.textContent).not.toContain('İş kabul edildi.');
    expect(onChanged).not.toHaveBeenCalled();
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('discards an old Job A generic lifecycle failure after navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let rejectAccept: (reason: unknown) => void = () => {};
    const acceptGate = new Promise<Response>((resolve, reject) => { rejectAccept = reject; });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      rejectAccept(new ApiError(502, 'GATEWAY', 'Sunucu hatası. Tekrar deneyin.', true));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Sunucu hatası');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('discards an old Job A conflict after navigation without a canonical refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let rejectAccept: (reason: unknown) => void = () => {};
    const acceptGate = new Promise<Response>((resolve, reject) => { rejectAccept = reject; });
    let job1Requests = 0;
    let job2Requests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        return Response.json(job);
      }
      if (detailUrlMatches(url, 'job-2')) {
        job2Requests += 1;
        return Response.json(jobB);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job2Requests).toBe(1);
    await act(async () => {
      rejectAccept(new ApiError(409, 'VERSION_CONFLICT', 'Kart güncellendi.', false));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('İş başka bir işlemle güncellendi');
    expect(job1Requests).toBe(1);
    expect(job2Requests).toBe(1);
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('discards an old Job A save-operation failure after navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const meetingB: JobCard = {
      ...meeting,
      id: 'job-2',
      title: 'B Görüşmesi',
    };
    let rejectSave: (reason: unknown) => void = () => {};
    const saveGate = new Promise<Response>((resolve, reject) => { rejectSave = reject; });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/customers/c1')) return Response.json(meetingCustomer);
      if (url.includes('/api/customers?')) {
        return Response.json({ items: [meetingCustomer], total: 1, limit: 20, offset: 0 });
      }
      if (url.includes('/contacts?')) {
        return Response.json({ items: [], total: 0, limit: 200, offset: 0 });
      }
      if (url.includes('/meeting-details')) return Response.json(meetingDetails);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1') && init?.method === 'PATCH') return saveGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(meeting);
      if (detailUrlMatches(url, 'job-2')) return Response.json(meetingB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      const titleInput = document.getElementById('meeting-edit-title') as HTMLInputElement;
      titleInput.value = 'Güncel başlık';
      titleInput.dispatchEvent(new Event('input', { bubbles: true }));
      const kindSelect = document.getElementById('meeting-edit-engagement-kind') as HTMLSelectElement;
      kindSelect.value = 'SALES_MEETING';
      kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const customerSelect = document.getElementById('meeting-edit-customer') as HTMLSelectElement;
      customerSelect.value = 'c1';
      customerSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Değişiklikleri kaydet')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      rejectSave(new ApiError(502, 'GATEWAY', 'Kayıt sunucusu hatası.', true));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B Görüşmesi');
    expect(host.textContent).not.toContain('Kayıt sunucusu hatası');
    expect(host.textContent).not.toContain('Görüşme güncellenemedi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('does not show a remote-conflict banner on Job B after an old Job A drain failure', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let rejectDrainGet: (reason: unknown) => void = () => {};
    const drainGetGate = new Promise<Response>((resolve, reject) => { rejectDrainGet = reject; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/meeting-details')) return Response.json(meetingDetails);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(meeting);
        return drainGetGate;
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(2);
    await act(async () => {
      root.render(      <RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      for (let i = 0; i < 5; i += 1) {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    await act(async () => {
      rejectDrainGet(new TypeError('network'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('does not submit an old Job A START command when the capture resolves after navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const acceptedB: JobCard = {
      ...acceptedA,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    const startedB: JobCard = {
      ...acceptedB,
      status: 'IN_PROGRESS',
      version: acceptedB.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    let resolveCapture: (position: GeolocationPosition) => void = () => {};
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      resolveCapture = (position) => success(position as GeolocationPosition);
    });
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return Response.json(startedB);
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(acceptedA);
      if (detailUrlMatches(url, 'job-2')) return Response.json(acceptedB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveCapture({ coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 24.5 } } as GeolocationPosition);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(startBodies).toHaveLength(0);
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Yükleniyor');
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveCapture({ coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 24.5 } } as GeolocationPosition);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(startBodies).toHaveLength(1);
    expect(startBodies[0]).toMatchObject({ expectedVersion: acceptedB.version });
  });

  it('does not submit an old Job A START command when the capture becomes unavailable after navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const acceptedB: JobCard = {
      ...acceptedA,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveCaptureError: (error: GeolocationPositionError) => void = () => {};
    const getCurrentPosition = vi.fn((success: PositionCallback, error: PositionErrorCallback) => {
      resolveCaptureError = (err) => error(err as GeolocationPositionError);
    });
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return Response.json({ ...acceptedB, status: 'IN_PROGRESS', version: acceptedB.version + 1 });
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(acceptedA);
      if (detailUrlMatches(url, 'job-2')) return Response.json(acceptedB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveCaptureError({ code: 1 } as GeolocationPositionError);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(startBodies).toHaveLength(0);
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Yükleniyor');
  });

  it('keeps a Job B reload pending state when an old Job A reload finishes', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const meetingB: JobCard = {
      ...meeting,
      id: 'job-2',
      title: 'B Görüşmesi',
    };
    const newerA: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'A yeniden yükleme sonrası güncel görüşme',
    };
    const newerB: JobCard = {
      ...meetingB,
      version: meetingB.version + 1,
      title: 'B yeniden yükleme sonrası güncel görüşme',
    };
    let resolveGetA: (value: Response) => void = () => {};
    const gateA = new Promise<Response>((resolve) => { resolveGetA = resolve; });
    let resolveGetB: (value: Response) => void = () => {};
    const gateB = new Promise<Response>((resolve) => { resolveGetB = resolve; });
    let requestsA = 0;
    let requestsB = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        if (url.includes('/job-1')) {
          return Response.json({ ...meetingDetails, jobCardVersion: requestsA >= 3 ? newerA.version : meeting.version });
        }
        return Response.json({ ...meetingDetails, jobCardVersion: requestsB >= 3 ? newerB.version : meetingB.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        requestsA += 1;
        if (requestsA === 1) return Response.json(meeting);
        if (requestsA === 2) return gateA;
        return Response.json(newerA);
      }
      if (detailUrlMatches(url, 'job-2')) {
        requestsB += 1;
        if (requestsB === 1) return Response.json(meetingB);
        if (requestsB === 2) return gateB;
        return Response.json(newerB);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'En güncel bilgileri yükle')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(requestsA).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdateFor('2', 'job-2');
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'En güncel bilgileri yükle')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(requestsB).toBe(2);
    await act(async () => {
      resolveGetA(Response.json(newerA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const reloadButtonB = buttonByName(host, 'Yükleniyor…');
    expect(reloadButtonB).not.toBeNull();
    expect((reloadButtonB as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain('Yükleniyor…');
    await act(async () => {
      resolveGetB(Response.json(newerB));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B yeniden yükleme sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('does not open a banner on Job B when an old Job A reload fails', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let rejectReloadGet: (reason: unknown) => void = () => {};
    const reloadGetGate = new Promise<Response>((resolve, reject) => { rejectReloadGet = reject; });
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/meeting-details')) return Response.json(meetingDetails);
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        if (jobCardRequests === 1) return Response.json(meeting);
        return reloadGetGate;
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'En güncel bilgileri yükle')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      rejectReloadGet(new TypeError('network'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('proves old-session results are no-ops for Job B across the error matrix', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let rejectAccept: (reason: unknown) => void = () => {};
    const acceptGate = new Promise<Response>((resolve, reject) => { rejectAccept = reject; });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    for (const failure of [
      new ApiError(502, 'GATEWAY', 'Sunucu hatası. Tekrar deneyin.', true),
      new ApiError(409, 'VERSION_CONFLICT', 'Kart güncellendi.', false),
      new TypeError('network'),
    ]) {
      rejectAccept(failure);
      await act(async () => {
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(host.textContent).toContain('B İşi — Klinik kontrolü');
      expect(host.textContent).not.toContain('Sunucu hatası');
      expect(host.textContent).not.toContain('İş başka bir işlemle güncellendi');
      expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
      const acceptB = buttonByName(host, 'İşi kabul et');
      expect(acceptB).not.toBeNull();
      expect((acceptB as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it('stops an old Job A success tail after navigation during the post-success drain', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let resolveDrainGet: (value: Response) => void = () => {};
    const drainGetGate = new Promise<Response>((resolve) => { resolveDrainGet = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(job);
        if (job1Requests === 2) return drainGetGate;
        return Response.json(acceptedA);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveDrainGet(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('ABC Klinik ürün teslimi');
    expect(host.textContent).not.toContain('İş kabul edildi.');
    expect(onChanged).not.toHaveBeenCalled();
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('stops an old Job A START success tail after navigation during the mandatory refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedMeetingA: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'ACCEPTED',
      version: 3,
      title: 'A Görüşmesi',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const startedA: JobCard = {
      ...acceptedMeetingA,
      status: 'IN_PROGRESS',
      version: acceptedMeetingA.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const meetingB: JobCard = {
      ...acceptedMeetingA,
      id: 'job-2',
      title: 'B Görüşmesi',
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 24.5 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    let resolveStart: (value: Response) => void = () => {};
    const startGate = new Promise<Response>((resolve) => { resolveStart = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          jobCardVersion: job1Requests >= 3 ? startedA.version : acceptedMeetingA.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') return startGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(acceptedMeetingA);
        if (job1Requests === 2) return refreshGetGate;
        return Response.json(startedA);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(meetingB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveStart(Response.json(startedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveRefreshGet(Response.json(startedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B Görüşmesi');
    expect(host.textContent).not.toContain('A Görüşmesi');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('stops an old Job A meeting-save tail after navigation during the refresh', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const updatedMeeting: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Güncel başlık',
    };
    const meetingB: JobCard = {
      ...meeting,
      id: 'job-2',
      title: 'B Görüşmesi',
    };
    let resolveSave: (value: Response) => void = () => {};
    const saveGate = new Promise<Response>((resolve) => { resolveSave = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/customers/c1')) return Response.json(meetingCustomer);
      if (url.includes('/api/customers?')) {
        return Response.json({ items: [meetingCustomer], total: 1, limit: 20, offset: 0 });
      }
      if (url.includes('/contacts?')) {
        return Response.json({ items: [], total: 0, limit: 200, offset: 0 });
      }
      if (url.includes('/meeting-details')) {
        if (url.includes('/job-1')) {
          return Response.json({
            ...meetingDetails,
            jobCardVersion: job1Requests >= 2 ? updatedMeeting.version : meeting.version,
          });
        }
        return Response.json({ ...meetingDetails, jobCardVersion: meetingB.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1') && init?.method === 'PATCH') return saveGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(meeting);
        if (job1Requests === 2) return refreshGetGate;
        return Response.json(updatedMeeting);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(meetingB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      const titleInput = document.getElementById('meeting-edit-title') as HTMLInputElement;
      titleInput.value = 'Güncel başlık';
      titleInput.dispatchEvent(new Event('input', { bubbles: true }));
      const kindSelect = document.getElementById('meeting-edit-engagement-kind') as HTMLSelectElement;
      kindSelect.value = 'SALES_MEETING';
      kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const customerSelect = document.getElementById('meeting-edit-customer') as HTMLSelectElement;
      customerSelect.value = 'c1';
      customerSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Değişiklikleri kaydet')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveSave(Response.json(updatedMeeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveRefreshGet(Response.json(updatedMeeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B Görüşmesi');
    expect(host.textContent).not.toContain('Görüşme bilgileri güncellendi');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('stops an old Job A schedule-save tail after navigation during the reconciliation', async () => {
    const source = new FakeRealtimeEventSource();
    const scheduleA: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      version: job.version + 1,
      scheduledAt: '2026-07-21T10:00:00.000Z',
      workflowContext: staffContext('NEW', {
        createdAt: '2026-07-17T08:00:00.000Z',
      }),
    };
    const meetingDetailsB: MeetingDetails = {
      ...meetingDetails,
      jobCardId: 'job-2',
      jobCardVersion: 3,
    };
    const jobB: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
      workflowContext: staffContext('NEW', {
        createdAt: '2026-07-17T08:00:00.000Z',
      }),
    };
    let resolveSave: (value: Response) => void = () => {};
    const saveGate = new Promise<Response>((resolve) => { resolveSave = resolve; });
    let resolveDrainGet: (value: Response) => void = () => {};
    const drainGetGate = new Promise<Response>((resolve) => { resolveDrainGet = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        if (url.includes('/job-1')) {
          return Response.json({
            ...meetingDetails,
            jobCardVersion: job1Requests >= 2 ? scheduleA.version : scheduleA.version - 1,
          });
        }
        return Response.json(meetingDetailsB);
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1') && init?.method === 'PATCH') return saveGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(scheduleA);
        if (job1Requests === 2) return drainGetGate;
        return Response.json(scheduleA);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      const input = document.getElementById('job-scheduled-at') as HTMLInputElement;
      expect(input).not.toBeNull();
      input.value = '2026-07-21T13:00';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Planlanan zamanı kaydet')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveSave(Response.json(scheduleA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveDrainGet(Response.json(scheduleA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Planlanan zaman güncellendi');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('keeps Job B clean when an old delivered-at conflict resolves during navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const editableJob: JobCard = {
      ...job,
      workflowContext: staffContext('NEW', {
        createdAt: '2026-07-17T08:00:00.000Z',
      }, { allowedActions: ['EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'], submissionReadiness: null }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveSave: (value: Response) => void = () => {};
    const saveGate = new Promise<Response>((resolve) => { resolveSave = resolve; });
    let resolveRefreshGet: (value: Response) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve) => { resolveRefreshGet = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/delivery-items/i1') && init?.method === 'PATCH') return saveGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(editableJob);
        if (job1Requests === 2) return refreshGetGate;
        return Response.json(editableJob);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      const input = document.getElementById('delivery-actual-at-i1') as HTMLInputElement;
      expect(input).not.toBeNull();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '2026-07-21T13:00');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Gerçekleşen teslim zamanını kaydet')?.click();
      await Promise.resolve();
    });
    const writes = fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(String(writes[0][1]?.body)).deliveredAt).toBe(new Date('2026-07-21T13:00').toISOString());
    await act(async () => {
      resolveSave(new Response(JSON.stringify({ error: 'Kart güncellendi.', code: 'VERSION_CONFLICT' }), { status: 409 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveRefreshGet(Response.json(editableJob));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('İş başka bir işlemle güncellendi');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('keeps Job B clean when an old lifecycle conflict refresh rejects after navigation', async () => {
    const source = new FakeRealtimeEventSource();
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let rejectRefreshGet: (reason: unknown) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve, reject) => { rejectRefreshGet = reject; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') return acceptGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(job);
        if (job1Requests === 2) return refreshGetGate;
        return Response.json(job);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveAccept(new Response(JSON.stringify({ error: 'Kart güncellendi.', code: 'VERSION_CONFLICT' }), { status: 409 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      rejectRefreshGet(new TypeError('network'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).not.toContain('Güncel iş bilgileri alınamadı');
    expect(onChanged).not.toHaveBeenCalled();
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('keeps Job B clean across a withdraw conflict refresh navigation race', async () => {
    const source = new FakeRealtimeEventSource();
    const waitingMeeting: JobCard = {
      ...job,
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      status: 'WAITING_APPROVAL',
      version: 3,
      title: 'Onay bekleyen görüşme',
      workflowContext: staffContext('WAITING_APPROVAL', {
        submittedAt: '2026-07-17T13:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const meetingB: JobCard = {
      ...waitingMeeting,
      id: 'job-2',
      title: 'B Görüşmesi',
    };
    let resolveWithdraw: (value: Response) => void = () => {};
    const withdrawGate = new Promise<Response>((resolve) => { resolveWithdraw = resolve; });
    let rejectRefreshGet: (reason: unknown) => void = () => {};
    const refreshGetGate = new Promise<Response>((resolve, reject) => { rejectRefreshGet = reject; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: waitingMeeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/withdraw-from-approval') && init?.method === 'POST') return withdrawGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        if (job1Requests === 1) return Response.json(waitingMeeting);
        if (job1Requests === 2) return refreshGetGate;
        return Response.json(waitingMeeting);
      }
      if (detailUrlMatches(url, 'job-2')) return Response.json(meetingB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Kontrolden çıkar ve kayıtları düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      buttonByName(host, 'Kontrolden çıkar ve düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      resolveWithdraw(new Response(JSON.stringify({ error: 'Kart güncellendi.', code: 'VERSION_CONFLICT' }), { status: 409 }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(job1Requests).toBe(2);
    await act(async () => {
      root.render(<RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={managerUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      rejectRefreshGet(new TypeError('network'));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B Görüşmesi');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).not.toContain('Güncel iş bilgileri alınamadı');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('keeps the current job session active across StrictMode effect replay on ACCEPT', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let acceptPosts = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptPosts += 1;
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<StrictMode><RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider></StrictMode>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    await act(async () => {
      const acceptButton = buttonByName(host, 'İşi kabul et');
      expect(acceptButton).not.toBeNull();
      acceptButton?.click();
      await Promise.resolve();
    });
    expect(acceptPosts).toBe(1);
    await act(async () => {
      resolveAccept(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('Kabul edildi');
    expect(host.textContent).toContain('İş kabul edildi.');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
    expect(host.textContent).not.toContain('Başka bir işlem devam ediyor');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('reconciles an idle realtime event as the current session under StrictMode', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const newer: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'StrictMode sonrası güncel görüşme',
    };
    let jobCardRequests = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          jobCardVersion: jobCardRequests >= 3 ? newer.version : meeting.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        jobCardRequests += 1;
        return Response.json(jobCardRequests >= 3 ? newer : meeting);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<StrictMode><RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={() => {}} />
      </RealtimeProvider></StrictMode>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const before = jobCardRequests;
    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(jobCardRequests - before).toBe(1);
    expect(host.textContent).toContain('StrictMode sonrası güncel görüşme');
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi');
  });

  it('discards an old Job A result after keyed navigation under StrictMode', async () => {
    const source = new FakeRealtimeEventSource();
    const acceptedA: JobCard = {
      ...job,
      status: 'ACCEPTED',
      version: job.version + 1,
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const jobB: JobCard = {
      ...job,
      id: 'job-2',
      title: 'B İşi — Klinik kontrolü',
    };
    let resolveAccept: (value: Response) => void = () => {};
    const acceptGate = new Promise<Response>((resolve) => { resolveAccept = resolve; });
    let acceptPosts = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.split('?')[0]!.endsWith('/accept') && init?.method === 'POST') {
        acceptPosts += 1;
        return acceptGate;
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(job);
      if (detailUrlMatches(url, 'job-2')) return Response.json(jobB);
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<StrictMode><RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider></StrictMode>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'İşi kabul et')?.click();
      await Promise.resolve();
    });
    expect(acceptPosts).toBe(1);
    await act(async () => {
      root.render(<StrictMode><RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-2" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider></StrictMode>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      resolveAccept(Response.json(acceptedA));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('B İşi — Klinik kontrolü');
    expect(host.textContent).not.toContain('İş kabul edildi.');
    expect(onChanged).not.toHaveBeenCalled();
    const acceptB = buttonByName(host, 'İşi kabul et');
    expect(acceptB).not.toBeNull();
    expect((acceptB as HTMLButtonElement).disabled).toBe(false);
  });

  it('starts a StrictMode child save without a false ACTION_IN_PROGRESS', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const updatedMeeting: JobCard = {
      ...meeting,
      version: meeting.version + 1,
      title: 'Güncel başlık',
    };
    let resolveSave: (value: Response) => void = () => {};
    const saveGate = new Promise<Response>((resolve) => { resolveSave = resolve; });
    let job1Requests = 0;
    const onChanged = vi.fn();
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/api/customers/c1')) return Response.json(meetingCustomer);
      if (url.includes('/api/customers?')) {
        return Response.json({ items: [meetingCustomer], total: 1, limit: 20, offset: 0 });
      }
      if (url.includes('/contacts?')) {
        return Response.json({ items: [], total: 0, limit: 200, offset: 0 });
      }
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          jobCardVersion: job1Requests >= 2 ? updatedMeeting.version : meeting.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1') && init?.method === 'PATCH') return saveGate;
      if (detailUrlMatches(url, 'job-1')) {
        job1Requests += 1;
        return Response.json(job1Requests >= 2 ? updatedMeeting : meeting);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(<StrictMode><RealtimeProvider eventSourceFactory={() => source}>
        <JobDetailScreen jobId="job-1" user={staffUser} onBack={() => {}} onChanged={onChanged} />
      </RealtimeProvider></StrictMode>);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    await act(async () => {
      const titleInput = document.getElementById('meeting-edit-title') as HTMLInputElement;
      titleInput.value = 'Güncel başlık';
      titleInput.dispatchEvent(new Event('input', { bubbles: true }));
      const kindSelect = document.getElementById('meeting-edit-engagement-kind') as HTMLSelectElement;
      kindSelect.value = 'SALES_MEETING';
      kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const customerSelect = document.getElementById('meeting-edit-customer') as HTMLSelectElement;
      customerSelect.value = 'c1';
      customerSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await act(async () => {
      buttonByName(host, 'Değişiklikleri kaydet')?.click();
      await Promise.resolve();
    });
    expect(fetch.mock.calls.some((call) => String(call[0]).split('?')[0]!.endsWith('/api/job-cards/job-1')
      && call[1]?.method === 'PATCH')).toBe(true);
    await act(async () => {
      resolveSave(Response.json(updatedMeeting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('Görüşme bilgileri güncellendi');
    expect(host.textContent).not.toContain('Başka bir işlem devam ediyor');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('does not narrate lifecycle actions inline while keeping the action row intact', async () => {
    await renderDetail(job);
    const panel = host.querySelector('[data-job-decision-panel="true"]');
    expect(panel).not.toBeNull();
    expect(panel!.querySelector('.detail-action-consequence')).toBeNull();
    expect(panel!.textContent).not.toContain('aşamasına alınacaktır');
    expect(panel!.textContent).not.toContain('düzenlenecektir');
    const actionRow = panel!.querySelector('.review-buttons');
    expect(actionRow).not.toBeNull();
    expect(panel!.textContent).toContain('İşi kabul et');
    expect(panel!.textContent).toContain('İşi iptal et');
  });

  it('freezes the lifecycle attempt when a committed success response body cannot be parsed', async () => {
    const meeting = inProgressMeeting();
    const submission = {
      ...meeting,
      engagementKind: 'CUSTOMER_VISIT' as const,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const next = {
      ...submission,
      status: 'WAITING_APPROVAL' as const,
      version: submission.version + 1,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T12:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const bodies: Array<Record<string, unknown>> = [];
    // First POST: backend returns HTTP 200 but a malformed body — the real
    // api parser raises ApiError(0, 'INVALID_RESPONSE', retryable=false).
    // The unresolved attempt must stay frozen; retry must resend exactly.
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/meeting-details')) {
        return Response.json({
          ...meetingDetails,
          outcome: 'FOLLOW_UP_REQUIRED',
          unsuccessfulReason: 'REQUESTED_LATER',
          meetingSummary: 'Takip gerekli',
          jobCardVersion: submission.version,
        });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/follow-up-suggestion')) {
        return Response.json({
          scheduledAt: '2026-07-25T10:00:00.000Z',
          type: 'SALES_MEETING',
          assignedTo: 's1',
          followUpInstructions: 'Takip görüşmesini planla',
          evaluation: {
            level: 'CLEAR', safeMessage: null, conflicts: [], recentVisit: null,
            suggestedAlternativeAt: null,
          },
        });
      }
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        bodies.push(JSON.parse(String(init.body)));
        if (bodies.length === 1) {
          return new Response('{"jobCardId":"截断', { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return Response.json(next);
      }
      if (detailUrlMatches(url, 'job-1')) return Response.json(submission);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(submission, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reasonTextareas = dialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const reason = reasonTextareas.item(reasonTextareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görüşme tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'Kontrole gönder')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(1);
    // status-0 must NOT resolve the attempt: dialog stays, confirm = exact retry.
    expect(buttonByName(host, 'Özgün isteği tekrar dene')).not.toBeNull();
    const dialogFrozen = host.querySelector<HTMLElement>('[role="dialog"]')!;
    // jsdom does not propagate fieldset disabled to descendants; assert the
    // explicit reason textarea plus the frozen fieldset and uncertain banner.
    const frozenReason = dialogFrozen.querySelectorAll<HTMLTextAreaElement>('textarea');
    expect(frozenReason.item(frozenReason.length - 1)!.disabled).toBe(true);
    expect(dialogFrozen.querySelector('fieldset')).toHaveProperty('disabled', true);
    expect(host.textContent).toContain('İşlemin sonucu henüz doğrulanamadı');

    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
  });

  describe('SCHED-3 schedule feedback', () => {
    function acceptedVariant(overrides: Partial<JobCard>): JobCard {
      return {
        ...job,
        status: 'ACCEPTED',
        type: 'SALES_MEETING',
        engagementKind: 'SALES_MEETING',
        title: 'Planlaması eksik görüşme',
        workflowContext: staffContext('ACCEPTED', {
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
        }, { allowedActions: ['VIEW_NOTES', 'ADD_NOTE'] }),
        ...overrides,
      };
    }

    it('C: disables START with a visible accessible reason when SM end is missing', async () => {
      await renderDetail(acceptedVariant({
        scheduledAt: '2026-09-09T09:00:00.000Z',
        scheduledEndsAt: null,
      }));
      const start = buttonByName(host, 'İşi başlat')!;
      expect(start).not.toBeNull();
      expect(start.disabled).toBe(true);
      const reason = host.querySelector('#start-schedule-reason');
      expect(reason).not.toBeNull();
      expect(reason!.getAttribute('role')).toBe('status');
      expect(reason!.getAttribute('aria-live')).toBe('polite');
      expect(start.getAttribute('aria-describedby')).toBe('start-schedule-reason');
      expect(host.textContent).toContain('geçerli bir planlama yapın');
      expect(host.textContent).toContain('bitiş saati eksik');
    });

    it('D: disables START with a visible reason when PD planning is entirely missing', async () => {
      await renderDetail(acceptedVariant({
        type: 'PRODUCT_DELIVERY',
        engagementKind: null,
        title: 'Planlanmamış teslim',
        scheduledAt: null,
        scheduledEndsAt: null,
      }));
      const start = buttonByName(host, 'İşi başlat')!;
      expect(start.disabled).toBe(true);
      expect(host.querySelector('#start-schedule-reason')).not.toBeNull();
      expect(host.textContent).toContain('geçerli bir planlama yapın');
      expect(host.textContent).toContain('Planlanmadı');
    });

    it('A/B/I/J: keeps START enabled for valid canonical and noncanonical SM/PD intervals', async () => {
      const cases: JobCard[] = [
        acceptedVariant({
          scheduledAt: '2026-09-09T09:00:00.000Z',
          scheduledEndsAt: '2026-09-09T10:00:00.000Z',
        }),
        acceptedVariant({
          scheduledAt: '2026-09-09T09:00:00.000Z',
          scheduledEndsAt: '2026-09-09T09:45:00.000Z',
        }),
        acceptedVariant({
          type: 'PRODUCT_DELIVERY',
          engagementKind: null,
          scheduledAt: '2026-09-09T10:00:00.000Z',
          scheduledEndsAt: '2026-09-09T10:30:00.000Z',
        }),
        acceptedVariant({
          type: 'PRODUCT_DELIVERY',
          engagementKind: null,
          scheduledAt: '2026-09-09T10:00:00.000Z',
          scheduledEndsAt: '2026-09-09T10:50:00.000Z',
        }),
      ];
      for (const card of cases) {
        await renderDetail(card);
        const start = buttonByName(host, 'İşi başlat')!;
        expect(start.disabled).toBe(false);
        expect(start.getAttribute('aria-describedby')).toBeNull();
        expect(host.querySelector('#start-schedule-reason')).toBeNull();
      }
    });

    it('E: keeps GT open-ended START enabled without a schedule warning', async () => {
      await renderDetail(acceptedVariant({
        type: 'GENERAL_TASK',
        engagementKind: null,
        title: 'Açık uçlu görev',
        scheduledAt: null,
        scheduledEndsAt: null,
      }));
      const start = buttonByName(host, 'İşi başlat')!;
      expect(start.disabled).toBe(false);
      expect(host.querySelector('#start-schedule-reason')).toBeNull();
      expect(host.textContent).not.toContain('Planlanmadı');
    });

    it('F/G/H: never shows START to Admin, Manager or unassigned Staff even when invalid', async () => {
      const invalid = acceptedVariant({
        scheduledAt: null,
        scheduledEndsAt: null,
      });
      const unassignedStaff: CurrentUser = { ...staffUser, id: 's2', name: 'Diğer Personel' };
      for (const viewer of [adminUser, managerUser, unassignedStaff]) {
        await renderDetail(invalid, viewer);
        expect(buttonByName(host, 'İşi başlat')).toBeNull();
        expect(host.querySelector('#start-schedule-reason')).toBeNull();
      }
    });

    it('K/L: recomputes advisory state from refreshed canonical truth (realtime invalid→valid→invalid)', async () => {
      const source = new FakeRealtimeEventSource();
      let current = acceptedVariant({
        scheduledAt: '2026-09-09T09:00:00.000Z',
        scheduledEndsAt: null,
      });
      const fetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = withoutSaleCapability(String(input));
        if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
        if (url.includes('/notes?')) return Response.json(emptyPage);
        if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
        if (url.includes('/meeting-details')) return Response.json({
          ...meetingDetails, jobCardVersion: current.version,
        });
        if (detailUrlMatches(url, 'job-1')) return Response.json(current);
        throw new Error(`Unexpected request: ${url}`);
      });
      await renderRealtimeScreen(current, source, fetch);
      expect(buttonByName(host, 'İşi başlat')!.disabled).toBe(true);

      current = { ...current, scheduledEndsAt: '2026-09-09T10:00:00.000Z', version: current.version + 1 };
      await act(async () => {
        source.emitJobUpdate('2');
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(buttonByName(host, 'İşi başlat')!.disabled).toBe(false);
      expect(host.querySelector('#start-schedule-reason')).toBeNull();

      current = { ...current, scheduledEndsAt: null, version: current.version + 1 };
      await act(async () => {
        source.emitJobUpdate('3');
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(buttonByName(host, 'İşi başlat')!.disabled).toBe(true);
      expect(host.querySelector('#start-schedule-reason')).not.toBeNull();
    });

    it('keeps the definitive SCHEDULED_INTERVAL_REQUIRED 400 rendering as a stale-truth fallback', async () => {
      const staleValid: JobCard = acceptedVariant({
        scheduledAt: '2026-09-09T09:00:00.000Z',
        scheduledEndsAt: '2026-09-09T10:00:00.000Z',
      });
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
        if (url.includes('/notes?')) return Response.json(emptyPage);
        if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
        if (url.includes('/meeting-details')) return Response.json({
          ...meetingDetails, jobCardVersion: staleValid.version,
        });
        if (url.includes('/start') && init?.method === 'POST') {
          return Response.json(
            { error: 'Bu iş türü başlatılmadan önce geçerli bir planlanan zaman aralığı gereklidir.', code: 'SCHEDULED_INTERVAL_REQUIRED' },
            { status: 400 },
          );
        }
        if (detailUrlMatches(url, 'job-1')) return Response.json(staleValid);
        throw new Error(`Unexpected request: ${url}`);
      });
      await renderScreen(staleValid, staffUser, fetch);
      await act(async () => {
        buttonByName(host, 'İşi başlat')?.click();
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(host.textContent).toContain('geçerli bir planlanan zaman aralığı gereklidir');
      expect(buttonByName(host, 'Özgün isteği tekrar dene')).toBeNull();
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
    });
  });

  it('starts successfully with an unavailable capture and shows the retry advisory', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const updated: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure?: PositionErrorCallback) =>
      failure?.({ code: 1, message: 'denied' } as GeolocationPositionError));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const startBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') {
        startBodies.push(JSON.parse(String(init.body)));
        return Response.json(updated);
      }
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(startBodies).toHaveLength(1);
    expect(startBodies[0]).toMatchObject({
      expectedVersion: accepted.version,
      locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' },
    });
    expect(host.textContent).toContain('İş başlatıldı ancak konum alınamadı');
    expect(host.textContent).toContain('Yönetici onayına gönderirken konum yeniden denenecek');
    // Advisory, not an error: announced through the non-error feedback region.
    const feedback = host.querySelector('.detail-feedback');
    expect(feedback?.getAttribute('role')).toBe('status');
    expect(host.querySelector('.detail-feedback-error')).toBeNull();
  });

  it('does not show the retry advisory when the START capture succeeds', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const updated: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    const getCurrentPosition = vi.fn((success: PositionCallback) => success({
      coords: { latitude: 39.92077, longitude: 32.85411, accuracy: 18 },
    } as GeolocationPosition));
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') return Response.json(updated);
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'İşi başlat')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(host.textContent).not.toContain('İş başlatıldı ancak konum alınamadı');
  });

  it('shows device guidance after a successful SUBMIT whose capture was unavailable', async () => {
    const inProgress: JobCard = {
      ...generalTask,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [], submitLocationCaptureEnabled: true }),
    };
    const waiting: JobCard = {
      ...inProgress,
      status: 'WAITING_APPROVAL',
      version: 4,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure?: PositionErrorCallback) =>
      failure?.({ code: 1, message: 'denied' } as GeolocationPositionError));
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
      geolocation: { getCurrentPosition },
    });
    const submitBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        submitBodies.push(JSON.parse(String(init.body)));
        return Response.json(waiting);
      }
      if (detailUrlMatches(url, inProgress.id)) return Response.json(inProgress);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(inProgress, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const textareas = dialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const reason = textareas.item(textareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görev tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(submitBodies).toHaveLength(1);
    expect(submitBodies[0]).toMatchObject({
      locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' },
    });
    expect(host.textContent).toContain('İş yönetici onayına gönderildi ancak konum alınamadı');
    expect(host.textContent).toContain('Tarayıcıda bu site için konum iznini etkinleştirin');
    expect(host.textContent).toContain('iPhone/iPad: Ayarlar > Gizlilik ve Güvenlik');
    expect(host.textContent).not.toContain('fark tespit edildi');
  });

  it('reuses the frozen unavailable SUBMIT capture on retry and shows guidance once', async () => {
    const inProgress: JobCard = {
      ...generalTask,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [], submitLocationCaptureEnabled: true }),
    };
    const waiting: JobCard = {
      ...inProgress,
      status: 'WAITING_APPROVAL',
      version: 4,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
        submittedBy: { id: 's1', name: 'Ayşe Personel' },
      }),
    };
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure?: PositionErrorCallback) =>
      failure?.({ code: 3, message: 'timeout' } as GeolocationPositionError));
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      geolocation: { getCurrentPosition },
    });
    const submitBodies: Array<Record<string, unknown>> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        submitBodies.push(JSON.parse(String(init.body)));
        if (submitBodies.length === 1) throw new TypeError('offline');
        return Response.json(waiting);
      }
      if (detailUrlMatches(url, inProgress.id)) return Response.json(inProgress);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(inProgress, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const textareas = dialog.querySelectorAll<HTMLTextAreaElement>('textarea');
    const reason = textareas.item(textareas.length - 1)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görev tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await act(async () => {
      buttonByName(dialog, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(submitBodies).toHaveLength(1);

    await act(async () => {
      buttonByName(host, 'Özgün isteği tekrar dene')?.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(getCurrentPosition).toHaveBeenCalledOnce();
    expect(submitBodies).toHaveLength(2);
    expect(submitBodies[1]).toEqual(submitBodies[0]);
    expect(host.textContent).toContain('İş yönetici onayına gönderildi ancak konum alınamadı');
    expect(host.textContent).toContain('Konum servislerini açık tutun ve daha net bir konum sinyaliyle');
    expect(host.textContent).toContain('Android: Ayarlar > Konum bölümünden konumu açın');
  });

  it('formats dueDate with formatCalendarDay and appends end interval + duration to valid scheduleFactContent', () => {
    const gtHtml = renderToStaticMarkup(
      <JobDetailPanel job={generalTask} items={[]} user={staffUser} pending={false} message="" onCommand={() => {}} />,
    );
    expect(gtHtml).toContain('<time dateTime="2026-07-20">20 Temmuz 2026</time>');

    const sameDayHtml = renderToStaticMarkup(
      <JobDetailPanel job={job} items={[]} user={staffUser} pending={false} message="" onCommand={() => {}} />,
    );
    const startDate = new Date(job.scheduledAt!);
    const endDate = new Date(job.scheduledEndsAt!);
    const endTime = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(endDate);
    expect(sameDayHtml).toContain(`dateTime="${job.scheduledAt}"`);
    expect(sameDayHtml).toContain(`–${endTime} (30 dk)`);
    expect(startDate.getDate()).toBe(endDate.getDate());

    const crossDayJob: JobCard = {
      ...job,
      scheduledAt: '2026-07-20T10:00:00.000Z',
      scheduledEndsAt: '2026-07-21T11:30:00.000Z',
    };
    const crossDayHtml = renderToStaticMarkup(
      <JobDetailPanel job={crossDayJob} items={[]} user={staffUser} pending={false} message="" onCommand={() => {}} />,
    );
    const fullEnd = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })
      .format(new Date(crossDayJob.scheduledEndsAt!));
    expect(crossDayHtml).toContain(`– ${fullEnd} (1530 dk)`);
  });

  it('opens the Staff change-request drawer when clicking Değişiklik önerisi gönder in the locked schedule form', async () => {
    const lockedOffered: JobCard = {
      ...job,
      status: 'ACCEPTED',
      assignmentOffer: {
        id: 'offer-1',
        state: 'ACCEPTED',
        openedAt: '2026-07-17T08:00:00.000Z',
        acceptanceDueAt: '2026-07-17T09:00:00.000Z',
        urgentReason: null,
        assignee: { id: staffUser.id, name: staffUser.name },
        closedAt: '2026-07-17T08:30:00.000Z',
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
        proposalAcceptedAt: null,
      },
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'REQUEST_CHANGE', 'VIEW_NOTES'],
      }),
    };
    await renderScreen(lockedOffered);

    await act(async () => {
      buttonByName(host, 'Değiştir')?.click();
      await Promise.resolve();
    });
    const requestBtn = buttonByName(host, 'Değişiklik önerisi gönder');
    expect(requestBtn).not.toBeNull();
    await act(async () => requestBtn!.click());
    expect(host.querySelector('[data-servora-form-drawer="true"]')).not.toBeNull();
  });

  it('keeps focus in place on saveDeliveredAt and sequentially saves all delivery items with version chaining', async () => {
    const item1: DeliveryItem = { ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null };
    const item2: DeliveryItem = { ...item, id: 'i2', productNameSnapshot: 'Abutment Seti', deliveredAt: null };
    const deliveryCard: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
        submissionReadiness: null,
      }),
    };
    let currentItems = [item1, item2];
    let currentCard = deliveryCard;
    const patchCalls: Array<{ url: string; body: { expectedVersion: number; deliveredAt: string } }> = [];
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/delivery-items/') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { expectedVersion: number; deliveredAt: string };
        patchCalls.push({ url, body });
        const targetId = url.split('/delivery-items/')[1]!;
        const updatedItem = {
          ...(currentItems.find((entry) => entry.id === targetId)!),
          deliveredAt: body.deliveredAt,
        };
        currentItems = currentItems.map((entry) => (entry.id === targetId ? updatedItem : entry));
        currentCard = { ...currentCard, version: body.expectedVersion + 1 };
        return Response.json({ item: updatedItem, jobCardVersion: currentCard.version });
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: currentItems });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, deliveryCard.id)) return Response.json(currentCard);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(deliveryCard, staffUser, fetch);

    // Single item save must not jump focus to top feedback banner.
    const firstInput = host.querySelector('#delivery-actual-at-i1') as HTMLInputElement;
    firstInput.focus();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(firstInput, '2026-07-20T12:00');
      firstInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      (host.querySelectorAll('form.delivery-actual-time-form')[0] as HTMLFormElement).requestSubmit();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('Gerçekleşen teslim zamanı kaydedildi.');
    expect(document.activeElement).not.toBe(host.querySelector('.detail-feedback'));

    // Bulk apply fills only the line without a recorded time; i1 keeps 12:00.
    const bulkBtn = buttonByName(host, 'Boş kalemlere şimdiki saati uygula') as HTMLButtonElement;
    expect(bulkBtn).not.toBeNull();
    expect(bulkBtn.classList.contains('delivery-bulk-action')).toBe(true);
    await act(async () => {
      bulkBtn.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(patchCalls).toHaveLength(2);
    expect(patchCalls[1]!.url).toContain('/delivery-items/i2');
    expect(patchCalls[1]!.body.expectedVersion).toBe(4);
    expect(patchCalls.filter((call) => call.url.endsWith('/delivery-items/i1'))).toHaveLength(1);
    expect(host.textContent).toContain('1 kalem için gerçekleşen teslim zamanı kaydedildi.');
    // Nothing is left empty, so the shortcut disappears.
    expect(buttonByName(host, 'Boş kalemlere şimdiki saati uygula')).toBeNull();
  });

  it('reports partial failure count and refreshes truth when bulk delivery save fails mid-chain', async () => {
    const item1: DeliveryItem = { ...item, id: 'i1', productNameSnapshot: 'İmplant Seti', deliveredAt: null };
    const item2: DeliveryItem = { ...item, id: 'i2', productNameSnapshot: 'Abutment Seti', deliveredAt: null };
    const deliveryCard: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES'],
        submissionReadiness: null,
      }),
    };
    let currentItems = [item1, item2];
    let currentCard = deliveryCard;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.includes('/delivery-items/') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { expectedVersion: number; deliveredAt: string };
        if (url.endsWith('/delivery-items/i1')) {
          const updatedItem = { ...item1, deliveredAt: body.deliveredAt };
          currentItems = [updatedItem, item2];
          currentCard = { ...currentCard, version: 4 };
          return Response.json({ item: updatedItem, jobCardVersion: 4 });
        }
        return Response.json({ error: 'Sürüm çakışması', code: 'VERSION_CONFLICT' }, { status: 409 });
      }
      if (url.endsWith('/delivery-items')) return Response.json({ items: currentItems });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, deliveryCard.id)) return Response.json(currentCard);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(deliveryCard, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Boş kalemlere şimdiki saati uygula')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('1/2 kalem kaydedildi');
    expect(host.querySelector('.detail-feedback-error')).not.toBeNull();
    expect(host.textContent).toContain('Kaydedildi:');
  });

  it('swaps only the active command button label and renders location-capture-status during START capture, plus OS guidance on unavailable START', async () => {
    const accepted: JobCard = {
      ...job,
      status: 'ACCEPTED',
      workflowContext: staffContext('ACCEPTED', {
        acceptedAt: '2026-07-17T08:30:00.000Z',
        acceptedBy: { id: 's1', name: 'Ayşe Personel' },
      }, { allowedActions: [], startLocationCaptureEnabled: true }),
    };
    const updated: JobCard = {
      ...accepted,
      status: 'IN_PROGRESS',
      version: accepted.version + 1,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }),
    };
    let failCapture: PositionErrorCallback | undefined;
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure?: PositionErrorCallback) => {
      failCapture = failure;
    });
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
      geolocation: { getCurrentPosition },
    });
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/start') && init?.method === 'POST') return Response.json(updated);
      if (detailUrlMatches(url, accepted.id)) return Response.json(accepted);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(accepted, staffUser, fetch);

    act(() => {
      buttonByName(host, 'İşi başlat')?.click();
    });

    const captureStatus = host.querySelector('.location-capture-status');
    expect(captureStatus?.textContent).toBe('Konum alınıyor…');
    expect(buttonByName(host, 'Konum alınıyor…')?.disabled).toBe(true);
    // Secondary CANCEL button keeps its own label while disabled.
    const cancelBtn = buttonByName(host, 'İşi iptal et') as HTMLButtonElement | null;
    expect(cancelBtn).not.toBeNull();
    expect(cancelBtn?.disabled).toBe(true);

    await act(async () => {
      failCapture?.({ code: 1, message: 'denied' } as GeolocationPositionError);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.textContent).toContain('İş başlatıldı ancak konum alınamadı');
    expect(host.textContent).toContain('Tarayıcıda bu site için konum iznini etkinleştirin');
    expect(host.textContent).toContain('iPhone/iPad: Ayarlar > Gizlilik ve Güvenlik');
  });

  it('passes pendingLabel to JobWorkflowDialog during SUBMIT location capture and dispatch', async () => {
    const inProgress: JobCard = {
      ...generalTask,
      status: 'IN_PROGRESS',
      version: 3,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-07-17T09:00:00.000Z',
      }, { allowedActions: [], submitLocationCaptureEnabled: true }),
    };
    const waiting: JobCard = {
      ...inProgress,
      status: 'WAITING_APPROVAL',
      version: 4,
      workflowContext: staffContext('WAITING_APPROVAL', {
        startedAt: '2026-07-17T09:00:00.000Z',
        submittedAt: '2026-07-17T10:00:00.000Z',
      }, { allowedActions: [] }),
    };
    let resolveCapture!: PositionErrorCallback;
    const getCurrentPosition = vi.fn((_s: PositionCallback, failure?: PositionErrorCallback) => {
      if (failure) resolveCapture = failure;
    });
    vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
    let resolveSubmit!: (value: Response) => void;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (url.includes('/submit-for-approval') && init?.method === 'POST') {
        return new Promise<Response>((resolve) => { resolveSubmit = resolve; });
      }
      if (detailUrlMatches(url, inProgress.id)) return Response.json(inProgress);
      throw new Error(`Unexpected request: ${url}`);
    });
    await renderScreen(inProgress, staffUser, fetch);

    await act(async () => {
      buttonByName(host, 'Kontrole gönder')?.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
    const reason = dialog.querySelectorAll<HTMLTextAreaElement>('textarea').item(0)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
        ?.set?.call(reason, 'Görev tamamlandı');
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      buttonByName(dialog, 'Kontrole gönder')?.click();
    });
    expect(buttonByName(dialog, 'Konum alınıyor…')?.disabled).toBe(true);

    await act(async () => {
      resolveCapture({ code: 2, message: 'unavailable' } as GeolocationPositionError);
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(buttonByName(dialog, 'Kontrole gönderiliyor…')?.disabled).toBe(true);

    await act(async () => {
      resolveSubmit(Response.json(waiting));
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it('R22.1 keeps Şimdi beside the datetime field, preserves item isolation, and keeps Kontrole gönder as the sole primary CTA', async () => {
    const inProgress: JobCard = {
      ...job,
      status: 'IN_PROGRESS',
      version: 3,
      assignedTo: staffUser.id,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-08-17T14:00:00.000Z',
      }, {
        allowedActions: ['EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'SUBMIT_FOR_APPROVAL', 'VIEW_NOTES', 'ADD_NOTE'],
        submissionReadiness: {
          ready: true,
          missingRequirements: [],
        },
      }),
    };
    const item1 = { ...item, id: 'i1', deliveredAt: null };
    const item2 = { ...item, id: 'i2', deliveredAt: '2026-08-17T11:04:00.000Z' };
    const onSave = vi.fn(async () => {});
    const onCommand = vi.fn();

    await act(async () => {
      root.render(<JobDetailPanel
        job={inProgress}
        items={[item1, item2]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={onCommand}
        onSaveDeliveredAt={onSave}
      />);
      await Promise.resolve();
    });

    const forms = Array.from(host.querySelectorAll<HTMLFormElement>('form.delivery-actual-time-form'));
    expect(forms).toHaveLength(2);

    // Record-level Kontrole gönder is the sole primary CTA; item forms have only secondary buttons.
    const primaryButtons = Array.from(host.querySelectorAll<HTMLButtonElement>('.primary-button'));
    expect(primaryButtons.map((b) => b.textContent?.trim())).toEqual(['Kontrole gönder']);
    expect(host.querySelectorAll('form.delivery-actual-time-form .primary-button')).toHaveLength(0);

    for (const form of forms) {
      const row = form.querySelector('.meeting-actual-at-row');
      expect(row).not.toBeNull();
      const rowNowBtn = row?.querySelector<HTMLButtonElement>('button[type="button"]');
      expect(rowNowBtn?.textContent?.trim()).toBe('Şimdi');
      expect(rowNowBtn?.className).toBe('secondary-button compact-button');
      const footerBtns = Array.from(form.querySelectorAll<HTMLButtonElement>('.review-buttons.inline-form-actions button'));
      expect(footerBtns).toHaveLength(1);
      expect(footerBtns[0].type).toBe('submit');
      expect(footerBtns[0].className).toBe('secondary-button');
      expect(footerBtns[0].textContent?.trim()).toBe('Gerçekleşen teslim zamanını kaydet');
    }

    const input1 = forms[0].querySelector<HTMLInputElement>('#delivery-actual-at-i1')!;
    const input2 = forms[1].querySelector<HTMLInputElement>('#delivery-actual-at-i2')!;
    const initialInput2Val = input2.value;
    expect(input1.value).toBe('');
    expect(initialInput2Val).not.toBe('');

    // Empty submit on item 1 shows validation error without touching item 2 or calling onSave.
    await act(async () => {
      forms[0].requestSubmit();
      await Promise.resolve();
    });
    expect(forms[0].textContent).toContain('Gerçekleşen teslim zamanını seçin.');
    expect(input1.getAttribute('aria-invalid')).toBe('true');
    expect(input1.getAttribute('aria-describedby')).toBe('delivery-actual-at-i1-error');
    expect(forms[1].textContent).not.toContain('Gerçekleşen teslim zamanını seçin.');
    expect(onSave).not.toHaveBeenCalled();

    // Clicking Şimdi on item 1 fills only item 1, clears validation error, and does not mutate.
    const now1 = forms[0].querySelector<HTMLButtonElement>('.meeting-actual-at-row button[type="button"]')!;
    await act(async () => {
      now1.click();
      await Promise.resolve();
    });
    expect(input1.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(input2.value).toBe(initialInput2Val);
    expect(forms[0].textContent).not.toContain('Gerçekleşen teslim zamanını seçin.');
    expect(onSave).not.toHaveBeenCalled();
    expect(onCommand).not.toHaveBeenCalled();

    // Submitting item 1 calls onSave only for item 1; server error stays scoped to item 1.
    const failingSave = vi.fn(async () => {
      throw new Error('Sunucu geçici olarak yanıt vermedi.');
    });
    await act(async () => {
      root.render(<JobDetailPanel
        job={inProgress}
        items={[item1, item2]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={onCommand}
        onSaveDeliveredAt={failingSave}
      />);
      await Promise.resolve();
    });
    await act(async () => {
      forms[0].requestSubmit();
      await Promise.resolve();
    });
    expect(failingSave).toHaveBeenCalledTimes(1);
    expect(failingSave.mock.calls[0][0]).toBe('i1');
    const alert1 = forms[0].querySelector('p.field-error[role="alert"]');
    expect(alert1?.textContent).toBe('Sunucu geçici olarak yanıt vermedi.');
    expect(forms[1].querySelector('p.field-error[role="alert"]')).toBeNull();
    expect(input1.value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    // Pending disables all controls on the item forms and blocks fillNow.
    await act(async () => {
      root.render(<JobDetailPanel
        job={inProgress}
        items={[item1, item2]}
        user={staffUser}
        pending={true}
        message=""
        onBack={() => {}}
        onCommand={onCommand}
        onSaveDeliveredAt={onSave}
      />);
      await Promise.resolve();
    });
    expect(input1.disabled).toBe(true);
    expect(now1.disabled).toBe(true);
    const submit1 = forms[0].querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submit1.disabled).toBe(true);
    expect(submit1.textContent?.trim()).toBe('Kaydediliyor…');

    // Permission boundary: without EDIT_DELIVERY_ACTUAL_TIME, no actual-time form is rendered.
    const readOnlyCard: JobCard = {
      ...inProgress,
      workflowContext: staffContext('IN_PROGRESS', {
        startedAt: '2026-08-17T14:00:00.000Z',
      }, {
        allowedActions: ['VIEW_NOTES'],
        submissionReadiness: null,
      }),
    };
    await act(async () => {
      root.render(<JobDetailPanel
        job={readOnlyCard}
        items={[item1, item2]}
        user={staffUser}
        pending={false}
        message=""
        onBack={() => {}}
        onCommand={onCommand}
        onSaveDeliveredAt={onSave}
      />);
      await Promise.resolve();
    });
    expect(host.querySelectorAll('form.delivery-actual-time-form')).toHaveLength(0);
  });

  describe('VISIT-SUBMIT-001 meeting submit gate', () => {
    const notReady: NonNullable<JobWorkflowContext['submissionReadiness']> = {
      evaluatedAt: '2026-12-15T10:00:00.000Z', ready: false,
      items: [
        { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
        { code: 'MEETING_TIME_VALID', state: 'missing', field: 'meetingAt' },
        { code: 'MEETING_OUTCOME_VALID', state: 'missing', field: 'outcome' },
        { code: 'MEETING_SUMMARY_PRESENT', state: 'missing', field: 'meetingSummary' },
      ],
    };
    const emptyMeeting: MeetingDetails = {
      jobCardId: 'job-1', meetingAt: null, outcome: null, meetingSummary: null,
      nextFollowUpAt: null, metContactId: null, metContact: null, jobCardVersion: 3,
    };
    function visit(readiness?: JobWorkflowContext['submissionReadiness']): JobCard {
      return {
        ...inProgressMeeting(),
        engagementKind: 'CUSTOMER_VISIT',
        workflowContext: staffContext('IN_PROGRESS', { startedAt: '2026-07-17T09:00:00.000Z' },
          readiness === undefined ? {} : { submissionReadiness: readiness }),
      };
    }
    function gateFetch(current: () => JobCard, meeting: () => MeetingDetails, writes: string[],
      onSubmit?: (body: Record<string, unknown>) => Promise<Response> | Response) {
      return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.includes('/api/notifications/')) return Response.json({ updated: 0 });
        if (init?.method && init.method !== 'GET') {
          writes.push(`${init.method} ${url.split('?')[0]}`);
          if (url.includes('/submit-for-approval') && onSubmit) {
            return onSubmit(JSON.parse(String(init.body)));
          }
          throw new Error(`Unexpected write: ${init.method} ${url}`);
        }
        if (url.includes('/meeting-details')) return Response.json({ ...meeting(), jobCardVersion: current().version });
        if (url.includes('/notes?')) return Response.json(emptyPage);
        if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
        if (url.includes('/follow-up-suggestion')) throw new Error('not needed');
        if (/\/api\/job-cards\/job-1\/sales(\?|$)/.test(url)) {
          return Response.json({ items: [], total: 0, limit: 20, offset: 0 });
        }
        if (detailUrlMatches(url, 'job-1')) return Response.json(current());
        throw new Error(`Unexpected request: ${url}`);
      });
    }
    const decision = () => host.querySelector<HTMLElement>('[data-job-decision-panel]')!;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    it('V01: offers the meeting result editor instead of an active Kontrole gönder', async () => {
      const writes: string[] = [];
      const card = visit(notReady);
      await renderScreen(card, staffUser, gateFetch(() => card, () => emptyMeeting, writes));
      const primary = decision().querySelector<HTMLButtonElement>('.primary-button')!;
      expect(primary.textContent?.trim()).toBe('Görüşme sonucunu gir');
      const submit = buttonByName(decision(), 'Kontrole gönder')!;
      expect(submit.disabled).toBe(true);
      expect(submit.classList.contains('primary-button')).toBe(false);
      expect(submit.getAttribute('aria-describedby')).toBe('submit-gate-reason');
      expect(host.querySelector('#submit-gate-reason')?.textContent)
        .toBe('Kontrole göndermek için önce görüşme sonucunu kaydedin.');
      await act(async () => { submit.click(); await settle(); });
      expect(host.querySelector('[role="dialog"]')).toBeNull();

      await act(async () => { primary.click(); await settle(); });
      expect(host.querySelector('.meeting-result-form')).not.toBeNull();
      await act(async () => {
        host.querySelector<HTMLButtonElement>('button.drawer-close')!.click();
        await settle();
        await Promise.resolve();
      });
      expect(document.activeElement).toBe(decision().querySelector('.primary-button'));
      expect(writes).toEqual([]);
    });

    it('V03: an unsaved draft blocks submission and leads back to the editor', async () => {
      const writes: string[] = [];
      const card = visit();
      await renderScreen(card, staffUser, gateFetch(() => card, () => meetingDetails, writes));
      expect(buttonByName(decision(), 'Kontrole gönder')?.disabled).toBe(false);
      await openMeetingDrawer(host);
      const summary = host.querySelector<HTMLTextAreaElement>('#meeting-summary')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
          ?.set?.call(summary, 'Kaydedilmemiş yerel değişiklik');
        summary.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        host.querySelector<HTMLButtonElement>('button.drawer-close')!.click();
        await settle();
      });
      expect(decision().querySelector('.primary-button')?.textContent?.trim()).toBe('Düzenlemeye devam et');
      expect(buttonByName(decision(), 'Kontrole gönder')?.disabled).toBe(true);
      expect(host.querySelector('#submit-gate-reason')?.textContent)
        .toBe('Kaydedilmemiş görüşme değişiklikleri var. Kontrole göndermeden önce kaydedin.');
      await act(async () => {
        decision().querySelector<HTMLButtonElement>('.primary-button')!.click();
        await settle();
      });
      expect(host.querySelector<HTMLTextAreaElement>('#meeting-summary')?.value)
        .toBe('Kaydedilmemiş yerel değişiklik');
      expect(writes).toEqual([]);
    });

    it('re-checks readiness in an open submit dialog before sending', async () => {
      const writes: string[] = [];
      let current: JobCard = { ...visit(), engagementKind: 'SALES_MEETING' };
      const source = new FakeRealtimeEventSource();
      await renderRealtimeScreen(current, source,
        gateFetch(() => current, () => meetingDetails, writes, () => Response.json(current)));
      await act(async () => {
        buttonByName(decision(), 'Kontrole gönder')!.click();
        await settle();
      });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
          ?.set?.call(reason, 'Görüşme tamamlandı');
        reason.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(buttonByName(dialog, 'Kontrole gönder')?.disabled).toBe(false);
      // Another session clears the saved result: the canonical refresh reaches
      // the open dialog, which must not send the stale intent.
      current = { ...visit(notReady), engagementKind: 'SALES_MEETING', version: current.version + 1 };
      await act(async () => {
        source.emitJobUpdate('1');
        for (let tick = 0; tick < 5; tick += 1) await settle();
      });
      const openDialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      expect(openDialog).not.toBeNull();
      expect(openDialog.textContent).toContain('Kontrole göndermek için önce görüşme sonucunu kaydedin.');
      const confirm = buttonByName(openDialog, 'Kontrole gönder')!;
      expect(confirm.disabled).toBe(true);
      await act(async () => { confirm.click(); await settle(); });
      expect(writes).toEqual([]);
    });

    it('AK-05 hides both old revision surfaces until the resubmission receipt is reconciled', async () => {
      const reason = 'Özette özel notu düzeltin.';
      const returned = revisionRequestedJob({ revisionReason: reason });
      const card = { ...inProgressMeeting({ ...returned.workflowContext.lifecycle,
        submittedBy: { id: staffUser.id, name: staffUser.name } }), assignedTo: staffUser.id, version: 5 };
      const waiting: JobCard = { ...card, version: 6, status: 'WAITING_APPROVAL',
        workflowContext: staffContext('WAITING_APPROVAL', { ...card.workflowContext.lifecycle,
          submittedAt: '2026-07-17T12:01:00.000Z' }) };
      const writes: string[] = [];
      const bodies: Record<string, unknown>[] = [];
      const fallback = gateFetch(() => bodies.length ? waiting : card, () => meetingDetails, writes, body => {
        bodies.push(body);
        if (bodies.length === 1) throw new TypeError('lost response');
        return Response.json(waiting);
      });
      let failed = false;
      const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        if (url.includes('/meeting-submissions')) return Response.json({ items: [] });
        if (detailUrlMatches(url, card.id)) {
          if (!bodies.length) return Response.json({ ...card, workflowContext: { ...card.workflowContext,
            submissionReadiness: { ...card.workflowContext.submissionReadiness, draftReadiness: readyDraft(5) } } });
          if (bodies.length === 2 && !failed) {
            failed = true;
            return Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
          }
        }
        if (url.includes('/meeting-details') && !bodies.length) return Response.json({
          jobCardId: card.id, jobCardVersion: 5, contractVersion: 2, classification: 'TYPED',
          detailFormat: 1, legacy: meetingDetails, declaration: savedDeclaration, draftReadiness: readyDraft(5),
        });
        return fallback(input, init);
      });
      await renderScreen(card, staffUser, fetch);
      expect(host.querySelector('.meeting-revision')?.textContent).toContain(reason);
      await act(async () => { buttonByName(decision(), 'Yeniden kontrole gönder')!.click(); await settle(); });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const note = dialog.querySelector('textarea')!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'Düzeltildi');
        note.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => { buttonByName(dialog, 'Kontrole gönder')!.click(); await settle(); });
      expect(host.querySelector('.meeting-revision')).toBeNull();
      await act(async () => { buttonByName(host, 'Özgün isteği tekrar dene')!.click(); await settle(); });
      expect(failed).toBe(true);
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toEqual(bodies[0]);
      expect(host.querySelector('[data-job-detail-committed-refresh]')?.textContent).toContain('İş yönetici kontrolüne gönderildi.');
      expect(host.querySelector('.meeting-revision')).toBeNull();
      expect(host.textContent).not.toContain(reason);
      expect(buttonByName(host, 'Özgün isteği tekrar dene')).toBeNull();
      await act(async () => { buttonByName(host, 'Güncel durumu yenile')!.click(); await settle(); });
      expect(host.textContent).toContain('Yönetici kontrolünde');
      expect(host.querySelector('[data-job-detail-committed-refresh], .meeting-revision')).toBeNull();
      expect(writes).toHaveLength(2);
    });

    it('never gates the exact replay of an uncertain submit', async () => {
      const writes: string[] = [];
      const bodies: Array<Record<string, unknown>> = [];
      const card = { ...visit(), engagementKind: 'SALES_MEETING' as const };
      const waiting: JobCard = {
        ...card, status: 'WAITING_APPROVAL', version: card.version + 1,
        workflowContext: staffContext('WAITING_APPROVAL', {
          startedAt: '2026-07-17T09:00:00.000Z', submittedAt: '2026-12-15T10:01:00.000Z',
        }),
      };
      await renderScreen(card, staffUser, gateFetch(() => card, () => meetingDetails, writes, (body) => {
        bodies.push(body);
        if (bodies.length === 1) throw new TypeError('offline');
        return Response.json(waiting);
      }));
      await act(async () => {
        buttonByName(decision(), 'Kontrole gönder')!.click();
        await settle();
      });
      const dialog = host.querySelector<HTMLElement>('[role="dialog"]')!;
      const reason = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>('textarea')).at(-1)!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
          ?.set?.call(reason, 'Görüşme tamamlandı');
        reason.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await act(async () => {
        buttonByName(dialog, 'Kontrole gönder')!.click();
        await settle();
      });
      expect(bodies).toHaveLength(1);
      await act(async () => {
        buttonByName(host, 'Özgün isteği tekrar dene')!.click();
        await settle();
      });
      expect(bodies).toHaveLength(2);
      expect(bodies[1]).toEqual(bodies[0]);
    });
  });
});
