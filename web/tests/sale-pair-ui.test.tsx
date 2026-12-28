/** @vitest-environment jsdom */
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import type { CurrentUser } from '../src/services/api';
import type {
  JobCard, JobCardStatus, JobLifecycleFacts, JobWorkflowContext, LifecycleCommand,
  SubmissionReadiness,
} from '../src/jobs/jobs-api';
import type { SaleDetails } from '../src/jobs/sale-api';

let invalidatePair: () => void;
const visitListeners = new Set<() => void>();
vi.mock('../src/realtime/RealtimeProvider', async importOriginal => ({
  ...await importOriginal<typeof import('../src/realtime/RealtimeProvider')>(),
  useRealtimeInvalidation(keys: string[], reload: () => void) {
    useEffect(() => {
      if (!keys.includes('job-detail:visit-1')) return;
      visitListeners.add(reload);
      return () => { visitListeners.delete(reload); };
    }, [keys, reload]);
    if (keys.includes('job-detail:sale-1') && keys.length === 2) invalidatePair = reload;
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staff: CurrentUser = {
  id: 'staff-1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'a@x',
  role: 'STAFF', mustChangePassword: false, isActive: true, version: 1,
};
const manager: CurrentUser = {
  ...staff, id: 'manager-1', name: 'Mehmet Yönetici', email: 'm@x', role: 'MANAGER',
};

const lifecycle: JobLifecycleFacts = {
  createdAt: '2026-11-20T08:00:00.000Z', acceptedAt: null, acceptedBy: null,
  startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
  approvedAt: null, approvedBy: null, approvalNote: null,
  revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
  cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
};

function workflowContext(input: {
  commands: LifecycleCommand[];
  actions?: JobWorkflowContext['allowedActions'];
  lifecycle?: Partial<JobLifecycleFacts>;
  readiness?: SubmissionReadiness | null;
}): JobWorkflowContext {
  return {
    allowedCommands: input.commands,
    allowedActions: input.actions ?? ['VIEW_NOTES', 'ADD_NOTE'],
    startLocationCaptureEnabled: false,
    submitLocationCaptureEnabled: false,
    lifecycle: { ...lifecycle, ...input.lifecycle },
    submissionReadiness: input.readiness ?? null,
  };
}

/** VISIT-SUBMIT-001: the server always evaluates an IN_PROGRESS visit's readiness. */
const READY_VISIT: SubmissionReadiness = {
  evaluatedAt: '2026-11-23T09:00:00.000Z', ready: true,
  items: [
    { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
    { code: 'MEETING_TIME_VALID', state: 'met', field: 'meetingAt' },
    { code: 'MEETING_OUTCOME_VALID', state: 'met', field: 'outcome' },
    { code: 'MEETING_SUMMARY_PRESENT', state: 'met', field: 'meetingSummary' },
  ],
};

const READY_SALE: SubmissionReadiness = {
  evaluatedAt: '2026-11-23T09:00:00.000Z', ready: true,
  items: [
    { code: 'CUSTOMER_ELIGIBLE', state: 'met', field: 'customerId' },
    { code: 'SALE_ITEM_PRESENT', state: 'met', field: 'saleItems' },
  ],
};

const NOT_READY_SALE: SubmissionReadiness = {
  evaluatedAt: '2026-11-23T09:00:00.000Z', ready: false,
  items: [
    { code: 'SALE_ITEM_PRESENT', state: 'missing', field: 'saleItems' },
    { code: 'SALE_TIME_VALID', state: 'met', field: 'soldAt' },
  ],
};

function visitCard(input: {
  status: JobCardStatus;
  version?: number;
  commands: LifecycleCommand[];
  lifecycle?: Partial<JobLifecycleFacts>;
  assignedTo?: string;
}): JobCard {
  return {
    id: 'visit-1', organizationId: 'org-1', type: 'SALES_MEETING',
    engagementKind: 'SALES_MEETING',
    status: input.status, version: input.version ?? 4, title: 'ABC Klinik ziyareti',
    description: null, customerId: 'c1', contactId: null,
    assignedTo: input.assignedTo ?? staff.id, createdBy: manager.id,
    priority: 'normal', dueDate: null,
    scheduledAt: '2026-11-23T09:00:00.000Z', scheduledEndsAt: null,
    assignee: { id: input.assignedTo ?? staff.id, name: 'Ayşe Personel' },
    customer: { id: 'c1', name: 'ABC Klinik' }, contact: null,
    followUpContext: null, followUpProposal: null,
    earlyStartAuthorization: null, submitLocationComparison: null,
    changeRequest: null, assignmentOffer: null,
    hasOpenOverdueIncident: false, correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    workflowContext: workflowContext({
      commands: input.commands,
      lifecycle: input.lifecycle ?? {},
      readiness: input.status === 'IN_PROGRESS' ? READY_VISIT : null,
    }),
  };
}

function saleCard(input: {
  status: JobCardStatus;
  version?: number;
  commands: LifecycleCommand[];
  readiness?: SubmissionReadiness | null;
  assignedTo?: string;
  title?: string;
}): JobCard {
  return {
    id: 'sale-1', organizationId: 'org-1', type: 'SALE', engagementKind: null,
    status: input.status, version: input.version ?? 7,
    title: input.title ?? 'Kasım anlaşması',
    description: null, customerId: 'c1', contactId: null,
    assignedTo: input.assignedTo ?? staff.id, createdBy: manager.id,
    priority: 'normal', dueDate: null, scheduledAt: null, scheduledEndsAt: null,
    assignee: { id: input.assignedTo ?? staff.id, name: 'Ayşe Personel' },
    customer: { id: 'c1', name: 'ABC Klinik' }, contact: null,
    followUpContext: null, followUpProposal: null,
    earlyStartAuthorization: null, submitLocationComparison: null,
    changeRequest: null, assignmentOffer: null,
    hasOpenOverdueIncident: false, correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    workflowContext: workflowContext({
      commands: input.commands,
      readiness: input.readiness === undefined ? READY_SALE : input.readiness,
    }),
  };
}

const saleItems: SaleDetails['items'] = [{
  id: 'line-1', productId: 'product-1', name: 'Dental implant seti', sku: 'IMP-01',
  brand: 'Servora', model: 'S1', unit: 'set', quantity: '3',
}];

type Scenario = {
  visit: JobCard;
  sale: JobCard | null;
  items?: SaleDetails['items'];
  activeSale?: 'full' | 'restricted' | 'none';
  /** SALE-002: the sale's own origin projection. */
  saleOrigin?: 'visit' | 'standalone';
  onLifecycle?: (path: string, body: Record<string, unknown>) => Response | Promise<Response> | null;
  onRead?: (path: string) => Response | Promise<Response> | undefined;
  /** Holds the pair discovery requests until resolved, to observe the loading pair. */
  pairGate?: Promise<void>;
  readSale?: () => Response | null;
  deliveryStaff?: boolean;
};

function saleDetailsFor(s: Scenario) {
  const sale = s.sale!;
  return {
    jobCardId: sale.id, jobCardVersion: sale.version, soldAt: '2026-11-20T09:30:00.000Z',
    saleContact: null,
    sourceVisit: s.saleOrigin === 'standalone'
      ? { kind: 'STANDALONE' }
      : {
          access: 'FULL', kind: 'SALE_FROM_VISIT', id: s.visit.id, title: s.visit.title,
          status: s.visit.status, versionAtCreation: 2, titleSnapshot: s.visit.title,
          customerNameSnapshot: 'ABC Klinik', plannedContact: null, metContact: null,
        },
    items: s.items ?? saleItems,
  };
}

function saleCreateContextFor(s: Scenario) {
  const mode = s.activeSale ?? (s.sale ? 'full' : 'none');
  return {
    sourceVisitId: s.visit.id, sourceVersion: s.visit.version,
    eligible: mode === 'none',
    blockedReason: mode === 'none' ? null : 'ACTIVE_SALE_EXISTS',
    customer: { id: 'c1', name: 'ABC Klinik' },
    assignee: { id: s.visit.assignedTo, name: s.visit.assignee.name },
    plannedContact: null, metContact: null,
    activeSale: mode === 'none' || s.sale === null
      ? null
      : mode === 'restricted'
        ? { access: 'RESTRICTED' }
        : { access: 'FULL', id: s.sale.id, title: s.sale.title, status: s.sale.status },
  };
}

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };

function mockFetch(s: Scenario) {
  const posts: Array<{ path: string; body: Record<string, unknown> }> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://test.invalid');
    const path = url.pathname;
    const method = init?.method ?? 'GET';
    if (method === 'POST') {
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
      posts.push({ path, body });
      const handled = s.onLifecycle?.(path, body);
      if (handled) return handled;
      throw new Error(`Unexpected POST ${path}`);
    }
    const read = s.onRead?.(path);
    if (read) return read;
    if (path.endsWith('/sale-create-context')) {
      if (s.pairGate) await s.pairGate;
      return Response.json(saleCreateContextFor(s));
    }
    if (path.endsWith('/sale-details')) return s.readSale?.() ?? Response.json(saleDetailsFor(s));
    if (path.endsWith('/sales')) return Response.json({ ...emptyPage, limit: 20, offset: 0 });
    if (path.endsWith('/activity')) return Response.json({ ...emptyPage, limit: 50 });
    if (path === '/api/notifications/read-by-entity') return Response.json({ updated: 0 });
    if (path.endsWith('/notes')) return Response.json({ ...emptyPage, nextCursor: null });
    if (path.endsWith('/overdue-incidents')) return Response.json(emptyPage);
    if (path.endsWith('/follow-ups')) return Response.json({ ...emptyPage, limit: 100 });
    if (path === '/api/calendar/assignees') return Response.json({ items: [] });
    // SALE-002 S3: the approve dialog's delivery section loads the active staff;
    // an empty list keeps these S2 pair tests about the pair, not the delivery.
    if (path === '/api/staff') return Response.json(s.deliveryStaff ? [{
      id: 'staff-profile', user: { ...staff, lastLoginAt: null, createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z' }, title: null, phone: null, region: null,
      managerUserId: null, managerName: null, version: 1,
      counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
    }] : []);
    if (s.sale && path === `/api/job-cards/${s.sale.id}`) {
      if (s.pairGate) await s.pairGate;
      return Response.json(s.sale);
    }
    if (path === `/api/job-cards/${s.visit.id}`) return Response.json(s.visit);
    throw new Error(`Unexpected GET ${path}`);
  });
  return { fetch, posts };
}

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

async function flush() {
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function typeInto(element: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
      ?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('SALE-002 S2 pair UI', () => {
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

  async function render(jobId: string, user: CurrentUser, s: Scenario) {
    const mock = mockFetch(s);
    vi.stubGlobal('fetch', mock.fetch);
    await act(async () => {
      root.render(<JobDetailScreen jobId={jobId} user={user} onChanged={() => {}} />);
      await flush(); await flush(); await flush();
    });
    return mock;
  }

  function dialog() {
    return host.querySelector<HTMLElement>('[role="dialog"]')!;
  }

  it('submits the visit with the linked sale version and says the sale goes with it', async () => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const sale = saleCard({ status: 'ACCEPTED', commands: ['START', 'CANCEL'] });
    const submitted = {
      ...visit, status: 'WAITING_APPROVAL' as const, version: 5,
      workflowContext: workflowContext({ commands: [], lifecycle: { submittedAt: '2026-11-23T12:00:00.000Z' } }),
    };
    const mock = await render(visit.id, staff, {
      visit, sale,
      onLifecycle: (path) => (path.endsWith('/submit-for-approval')
        ? Response.json({ ...submitted, linkedSaleJobCardId: 'sale-1' })
        : null),
    });

    expect(responsibilityText()).toContain('Yönetici kontrolüne gönderin');
    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    const submitDialog = dialog();
    expect(submitDialog.textContent).toContain('Bu gönderim bağlı satış kaydını da onaya gönderir');
    expect(submitDialog.querySelector('a[href="/jobs/sale-1"]')).not.toBeNull();

    await typeInto(submitDialog.querySelector('textarea')!, 'Görüşme tamamlandı');
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')!.click();
      await flush(); await flush();
    });

    const submit = mock.posts.find((post) => post.path.endsWith('/submit-for-approval'));
    expect(submit?.body).toMatchObject({
      expectedVersion: 4,
      expectedSaleVersion: 7,
      note: 'Görüşme tamamlandı',
    });
    expect(host.textContent).toContain('Bağlı satış kaydı da onaya gönderildi.');
  });

  it('blocks the joint submit with the sale readiness panel and links the sale', async () => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const sale = saleCard({
      status: 'ACCEPTED', commands: ['START', 'CANCEL'], readiness: NOT_READY_SALE,
    });
    await render(visit.id, staff, { visit, sale });

    expect(responsibilityText()).not.toContain('Yönetici kontrolüne gönderin');
    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    const submitDialog = dialog();
    const alert = submitDialog.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    expect(alert?.textContent).toContain('Bağlı satış kaydı hazır değil');
    expect(alert?.textContent).toContain('En az bir satış ürünü');
    expect(alert?.querySelector('a[href="/jobs/sale-1"]')?.textContent).toBe('Satış kaydını aç');
  });

  it('names the acceptance step before a joint submit of a management-created sale', async () => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const sale = saleCard({ status: 'NEW', commands: ['ACCEPT_ASSIGNMENT', 'CANCEL'], readiness: null });
    await render(visit.id, staff, { visit, sale });

    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    expect(dialog().textContent).toContain('Bağlı satış kaydı önce kabul edilmeli');
    expect(dialog().querySelector('a[href="/jobs/sale-1"]')).not.toBeNull();
  });

  it('approves the pair with one action and shows the linked sale products for review', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
        submittedBy: { id: staff.id, name: staff.name },
      },
    });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: [] });
    const completed = {
      ...visit, status: 'COMPLETED' as const, version: 5,
      workflowContext: workflowContext({
        commands: [],
        lifecycle: {
          startedAt: '2026-11-23T09:05:00.000Z',
          submittedAt: '2026-11-23T12:00:00.000Z',
          approvedAt: '2026-11-23T13:00:00.000Z',
          approvedBy: { id: manager.id, name: manager.name },
        },
      }),
    };
    const mock = await render(visit.id, manager, {
      visit, sale,
      onLifecycle: (path) => (path.endsWith('/approve')
        ? Response.json({ ...completed, linkedSaleJobCardId: 'sale-1', followUpJobCardId: null })
        : null),
    });

    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    const approveDialog = dialog();
    expect(approveDialog.textContent).toContain('Bu onay bağlı satış kaydını da tamamlar');
    expect(approveDialog.textContent).toContain('Dental implant seti');
    expect(approveDialog.textContent).toContain('3 ürün');
    expect(approveDialog.querySelector('a[href="/jobs/sale-1"]')).not.toBeNull();

    await act(async () => {
      buttonByName(approveDialog, 'İşi onayla')!.click();
      await flush(); await flush();
    });
    const approve = mock.posts.find((post) => post.path.endsWith('/approve'));
    expect(approve?.body).toMatchObject({ expectedVersion: 4, expectedSaleVersion: 7 });
    expect(approve?.body).not.toHaveProperty('delivery');
    expect(host.textContent).toContain('Bağlı satış kaydı da tamamlandı.');
  });

  it('locks the approve confirm while the pair loads without reporting it as a follow-up error', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
        submittedBy: { id: staff.id, name: staff.name },
      },
    });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: [] });
    let releasePair!: () => void;
    const pairGate = new Promise<void>((resolve) => { releasePair = resolve; });
    const mock = await render(visit.id, manager, { visit, sale, pairGate });

    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    const approveDialog = dialog();
    expect(approveDialog.textContent).toContain('Bağlı satış bilgisi yükleniyor…');
    const confirm = buttonByName(approveDialog, 'İşi onayla')!;
    expect(confirm.disabled).toBe(true);
    expect(approveDialog.querySelector('.form-error')).toBeNull();

    await act(async () => { releasePair(); await flush(); await flush(); await flush(); });
    expect(buttonByName(dialog(), 'İşi onayla')!.disabled).toBe(false);
    expect(dialog().querySelector('.form-error')).toBeNull();
    expect(dialog().textContent).not.toContain('Bağlı satış kaydı yükleniyor');
    expect(mock.posts.some((post) => post.path.endsWith('/approve'))).toBe(false);
  });

  function waitingPair() {
    const visit = visitCard({
      status: 'WAITING_APPROVAL', commands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z', submittedAt: '2026-11-23T12:00:00.000Z' },
    });
    return { visit, sale: saleCard({ status: 'WAITING_APPROVAL', commands: [] }) };
  }

  const missingCard = () => Response.json({ code: 'JOB_CARD_NOT_FOUND' }, { status: 404 });
  const withReview = (job: JobCard) => Response.json(job, { headers: { 'x-job-outcome-review': '1' } });

  async function openApproval() {
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
  }

  it.each([503, 'offline'] as const)('masks a missing card before and after a failed recheck (%s) and restores only a fresh GET', async fault => {
    const { visit } = waitingPair();
    let reads = 0;
    let finish!: () => void;
    const held = new Promise<void>(resolve => { finish = resolve; });
    const mock = await render(visit.id, manager, {
      visit, sale: null,
      onRead: path => {
        if (path.endsWith('/field-verification')) return missingCard();
        if (path !== '/api/job-cards/' + visit.id) return;
        reads++;
        if (reads === 1) return withReview(visit);
        if (reads === 2) return held.then(() => {
          if (fault === 'offline') throw new TypeError('offline');
          return Response.json({}, { status: 503 });
        });
        if (reads === 3) return withReview({ ...visit, id: 'other-visit' });
        return withReview({ ...visit, title: 'Yenilenen kayıt' });
      },
    });
    const masked = () => {
      expect(host.textContent).not.toContain(visit.title);
      expect(dialog()).toBeNull();
      expect(buttonByName(host, 'Kontrolü tamamla ve işi kapat')).toBeNull();
    };
    await openApproval();
    expect(reads).toBe(2);
    masked();
    await act(async () => { finish(); await flush(); });
    masked();
    for (let i = 0; i < 2; i++) {
      masked();
      await act(async () => { buttonByName(host, 'Erişimi tekrar kontrol et')!.click(); await flush(); });
    }
    expect(reads).toBe(4);
    expect(host.textContent).toContain('Yenilenen kayıt');
    expect(dialog()).toBeNull();
    expect(mock.posts.filter(p => !p.path.includes('/notifications/'))).toEqual([]);
  });

  it.each([403, 404])('discards a live read started before a late typed denial, then honors card %i', async status => {
    const { visit } = waitingPair();
    let deny!: (value: Response) => void;
    let finish!: (value: Response) => void;
    const child = new Promise<Response>(resolve => { deny = resolve; });
    const stale = new Promise<Response>(resolve => { finish = resolve; });
    let reads = 0;
    const mock = await render(visit.id, manager, {
      visit, sale: null, onRead: path => {
        if (path.endsWith('/field-verification')) return child;
        if (path !== '/api/job-cards/' + visit.id) return;
        reads++;
        if (reads === 1) return withReview(visit);
        if (reads === 2) return stale;
        return Response.json({}, { status });
      },
    });
    await openApproval();
    await act(async () => { buttonByName(dialog(), 'Vazgeç')!.click(); });
    await act(async () => { visitListeners.forEach(reload => reload()); await flush(); });
    expect(reads).toBe(2);
    await act(async () => { deny(missingCard()); await flush(); });
    expect(host.textContent).not.toContain(visit.title);
    await act(async () => { finish(withReview(visit)); await flush(); await flush(); });
    expect(reads).toBe(3);
    expect(host.textContent).toContain('İş yüklenemedi');
    expect(host.textContent).not.toContain(visit.title);
    expect(mock.posts.filter(p => !p.path.includes('/notifications/'))).toEqual([]);
  });

  it.each([403, 503])('keeps an authorized card for a child-only %i', async status => {
    const { visit } = waitingPair();
    let reads = 0;
    await render(visit.id, manager, { visit, sale: null, onRead: path => {
      if (path.endsWith('/field-verification')) return Response.json({}, { status });
      if (path === '/api/job-cards/' + visit.id) { reads++; return withReview(visit); }
    } });
    await openApproval();
    expect(reads).toBe(status === 403 ? 2 : 1);
    expect(host.textContent).toContain(visit.title);
    expect(dialog()).not.toBeNull();
  });

  it.each(['id', 'version', 'card'] as const)('blocks fresh approval for mismatched linked sale %s', async mismatch => {
    const pair = waitingPair();
    const mock = await render(pair.visit.id, manager, {
      ...pair, deliveryStaff: true,
      onRead: path => {
        if (path.endsWith('/sale-details')) return Response.json({ ...saleDetailsFor(pair),
          jobCardId: mismatch === 'id' ? 'other' : pair.sale.id,
          jobCardVersion: mismatch === 'version' ? 6 : pair.sale.version });
        if (mismatch === 'card' && path.endsWith('/sale-1')) return Response.json({ ...pair.sale, id: 'other' });
      },
    });
    await openApproval();
    expect(buttonByName(dialog(), 'Bağlı satış bilgisini yeniden dene')).not.toBeNull();
    expect(dialog().querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
    expect(mock.posts.some(post => post.path.endsWith('/approve'))).toBe(false);
  });

  it.each([false, true])('requires delivery review after concurrent sale changes (manual=%s)', async manual => {
    const pair = waitingPair();
    const scenario: Scenario = { ...pair, deliveryStaff: true, onLifecycle: () => Response.json({}, { status: 409 }) };
    const mock = await render(pair.visit.id, manager, scenario);
    await openApproval();
    const qty = () => dialog().querySelector<HTMLInputElement>('[data-delivery-quantity]')!;
    const submit = () => dialog().querySelector<HTMLButtonElement>('button[type=submit]')!;
    expect(qty().value).toBe('3');
    await typeInto(dialog().querySelector('.sale-delivery textarea')!, 'Teslim notu');
    if (manual) await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(qty(), '2');
      qty().dispatchEvent(new Event('input', { bubbles: true }));
    });
    let finish!: (value: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    scenario.onRead = path => path.endsWith('/sale-details') ? pending : undefined;
    await act(async () => { invalidatePair(); await flush(); });
    expect(submit().disabled).toBe(true);
    scenario.onRead = undefined;
    scenario.sale = { ...pair.sale, version: 8 };
    scenario.items = [{ ...saleItems[0], quantity: '6' }];
    await act(async () => { invalidatePair(); await flush(); });
    await act(async () => { finish(Response.json(saleDetailsFor(pair))); await flush(); });
    expect(qty().value).toBe(manual ? '2' : '6');
    expect(submit().disabled).toBe(true);
    await act(async () => { submit().form!.requestSubmit(); await flush(); });
    const approvals = () => mock.posts.filter(post => post.path.endsWith('/approve'));
    expect(approvals()).toHaveLength(0);
    expect(dialog().querySelector('.sale-delivery-review')?.textContent).toContain('6 set');
    const check = dialog().querySelector<HTMLInputElement>('.sale-delivery-review input')!;
    await act(async () => { check.click(); await flush(); });
    expect(submit().disabled).toBe(false);
    await act(async () => { submit().click(); await flush(); });
    expect(approvals()).toHaveLength(1);
    expect(approvals()[0].body).toMatchObject({ expectedSaleVersion: 8,
      delivery: { note: 'Teslim notu', items: [{ productId: 'product-1', quantity: manual ? 2 : 6 }] } });
  });

  it('recovers the card after a typed audit denial without automatically retrying the denied child', async () => {
    const visit = visitCard({ status: 'COMPLETED', commands: [] });
    let audits = 0;
    let reads = 0;
    const mock = await render(visit.id, manager, { visit, sale: null, onRead: path => {
      if (path.endsWith('/field-verification')) {
        audits++;
        return audits === 1 ? missingCard() : Response.json({ review: null });
      }
      if (path === '/api/job-cards/' + visit.id) {
        reads++;
        return reads === 2 ? Response.json({}, { status: 503 }) : withReview(visit);
      }
    } });
    expect(host.textContent).not.toContain(visit.title);
    await act(async () => { buttonByName(host, 'Erişimi tekrar kontrol et')!.click(); await flush(); });
    expect(host.textContent).toContain(visit.title);
    expect([reads, audits]).toEqual([3, 1]);
    await act(async () => { buttonByName(host, 'Teyit geçmişini yeniden yükle')!.click(); await flush(); });
    expect([reads, audits]).toEqual([3, 2]);
    expect(mock.posts.filter(p => !p.path.includes('/notifications/'))).toEqual([]);
  });

  it('blocks approval in the same turn as invalidation and keeps the original uncertain body after a line change', async () => {
    const pair = waitingPair();
    const scenario: Scenario = { ...pair, deliveryStaff: true, onLifecycle: () => { throw new TypeError('offline'); } };
    const mock = await render(pair.visit.id, manager, scenario);
    await openApproval();
    const submit = () => dialog().querySelector<HTMLButtonElement>('button[type=submit]')!;
    const approvals = () => mock.posts.filter(post => post.path.endsWith('/approve'));
    await act(async () => { invalidatePair(); submit().click(); await flush(); });
    expect(approvals()).toHaveLength(0);
    await act(async () => { submit().click(); await flush(); });
    expect(approvals()[0].body).toMatchObject({ expectedSaleVersion: 7, delivery: { items: [{ quantity: 3 }] } });
    scenario.sale = { ...pair.sale, version: 8 };
    scenario.items = [{ ...saleItems[0], quantity: '6' }];
    await act(async () => { invalidatePair(); await flush(); });
    await act(async () => { buttonByName(dialog(), 'Özgün isteği tekrar dene')!.click(); await flush(); });
    expect(approvals()).toEqual([approvals()[0], approvals()[0]]);
  });

  it.each([503, 404])('blocks a fresh approval after sale GET %i until the sale can be reviewed', async status => {
    const pair = waitingPair();
    const mock = await render(pair.visit.id, manager, {
      ...pair, readSale: vi.fn().mockReturnValueOnce(Response.json({}, { status })),
    });
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    expect(dialog().textContent).toContain('hangi kayıtları kapsayacağı henüz belli değil');
    expect(dialog().textContent).not.toMatch(/Gönderim,|İş kapanacak/);
    expect(buttonByName(dialog(), 'Vazgeç')!.disabled).toBe(false);
    const confirm = buttonByName(dialog(), 'İşi onayla')!;
    expect(confirm.disabled).toBe(true);
    await act(async () => {
      confirm.click();
      confirm.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await flush();
    });
    expect(mock.posts.filter(post => post.path.endsWith('/approve'))).toHaveLength(0);
    await act(async () => {
      buttonByName(dialog(), 'Bağlı satış bilgisini yeniden dene')!.click();
      await flush(); await flush();
    });
    expect(dialog().textContent).toContain('Bu onay bağlı satış kaydını da tamamlar');
    expect(dialog().textContent).toContain('Teslim işi aç');
    expect(buttonByName(dialog(), 'İşi onayla')!.disabled).toBe(false);
  });

  it.each(['restricted', 'none'] as const)('allows approval for a confirmed %s pair', async activeSale => {
    const pair = waitingPair();
    const mock = await render(pair.visit.id, manager, {
      ...pair, activeSale, onLifecycle: () => Response.json({}, { status: 409 }),
    });
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    expect(buttonByName(dialog(), 'İşi onayla')!.disabled).toBe(false);
    expect(dialog().querySelector('[data-sale-pair]')).toBeNull();
    await act(async () => { buttonByName(dialog(), 'İşi onayla')!.click(); await flush(); });
    const approvals = mock.posts.filter(post => post.path.endsWith('/approve'));
    expect(approvals).toHaveLength(1);
    expect(approvals[0].body).not.toHaveProperty('expectedSaleVersion');
  });

  it.each([true, false])('binds recovered delivery edits to the sale (replacement=%s)', async replaced => {
    const pair = waitingPair();
    let fail = false;
    const scenario: Scenario = {
      ...pair, deliveryStaff: true, onLifecycle: () => Response.json({}, { status: 409 }), readSale: () => fail ? Response.json({}, { status: 503 }) : null,
    };
    const mock = await render(pair.visit.id, manager, scenario);
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    const note = () => dialog().querySelector<HTMLTextAreaElement>('.sale-delivery textarea')!;
    await typeInto(note(), 'İlk satışa ait not.');
    fail = true;
    await act(async () => { invalidatePair(); await flush(); });
    fail = false;
    scenario.sale = { ...pair.sale, version: 8, id: replaced ? 'sale-2' : pair.sale.id };
    await act(async () => { buttonByName(dialog(), 'Bağlı satış bilgisini yeniden dene')!.click(); await flush(); });
    expect(note().value).toBe(replaced ? '' : 'İlk satışa ait not.');
    await act(async () => { dialog().querySelector<HTMLButtonElement>('button[type=submit]')!.click(); await flush(); });
    const approvals = mock.posts.filter(post => post.path.endsWith('/approve'));
    expect(approvals).toHaveLength(1);
    expect(approvals[0].body.expectedSaleVersion).toBe(8);
    if (replaced) expect(approvals[0].body.delivery).not.toHaveProperty('note');
    else expect(approvals[0].body.delivery).toMatchObject({ note: 'İlk satışa ait not.' });
  });

  it('replays only the original uncertain approval during a failed or pending pair refresh', async () => {
    const pair = waitingPair();
    let fail = false;
    const scenario: Scenario = {
      ...pair, readSale: () => fail ? Response.json({}, { status: 503 }) : null,
      onLifecycle: () => { throw new TypeError('lost response'); },
    };
    const mock = await render(pair.visit.id, manager, scenario);
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    await act(async () => { buttonByName(dialog(), 'İşi onayla')!.click(); await flush(); });
    const approvals = () => mock.posts.filter(post => post.path.endsWith('/approve'));
    expect(approvals()[0].body).toMatchObject({ expectedSaleVersion: 7 });
    fail = true;
    await act(async () => { invalidatePair(); await flush(); await flush(); });
    expect(dialog().textContent).toContain('Satış bilgisini yeniden yükleyin');
    const replay = () => buttonByName(dialog(), 'Özgün isteği tekrar dene')!;
    expect(replay().disabled).toBe(false);
    await act(async () => { replay().click(); await flush(); });
    scenario.pairGate = new Promise<void>(() => {});
    await act(async () => { invalidatePair(); await flush(); });
    expect(dialog().textContent).toContain('Bağlı satış bilgisi yükleniyor');
    expect(replay().disabled).toBe(false);
    await act(async () => { replay().click(); await flush(); });
    expect(approvals()).toEqual([approvals()[0], approvals()[0], approvals()[0]]);
  });

  it('warns that a legacy unsubmitted sale stays open when the visit is approved', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
      },
    });
    const sale = saleCard({ status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] });
    await render(visit.id, manager, { visit, sale });

    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    const approveDialog = dialog();
    expect(approveDialog.textContent).toContain('Bağlı satış kaydı onaylanmadan kalacak');
    expect(approveDialog.textContent).not.toContain('Bu onay bağlı satış kaydını da tamamlar');
    expect(approveDialog.textContent).toContain('satış kaydı kendi kartından yürütülür');
  });

  // A callback GET can outlive its dialog. Drive a different command while
  // that GET is pending, then control the order of the actual HTTP responses.
  async function revisionRace() {
    const { visit } = waitingPair();
    const revised = { ...visit, title: 'Yeni sürüm', status: 'REVISION_REQUESTED' as const, version: 5,
      workflowContext: workflowContext({ commands: [], lifecycle: { revisionRequestedAt: '2026-11-23T13:00:00.000Z' } }) };
    let resolveChild!: (value: Response) => void;
    let resolvePost!: (value: Response) => void;
    const child = new Promise<Response>(resolve => { resolveChild = resolve; });
    const post = new Promise<Response>(resolve => { resolvePost = resolve; });
    const reads: Array<() => Response | Promise<Response>> = [];
    const mock = await render(visit.id, manager, {
      visit, sale: null,
      onRead: path => {
        if (path.endsWith('/field-verification')) return child;
        if (path !== '/api/job-cards/' + visit.id) return;
        return reads.shift()?.() ?? Response.json(visit, { headers: { 'x-job-outcome-review': '1' } });
      },
      onLifecycle: path => path.endsWith('/request-revision') ? post : null,
    });
    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    expect(dialog().textContent).toContain('doğrulama bilgileri yükleniyor');
    await act(async () => { buttonByName(dialog(), 'Vazgeç')!.click(); await flush(); });
    await act(async () => { buttonByName(host, 'Düzeltme için personele geri gönder')!.click(); await flush(); });
    await typeInto(dialog().querySelector('textarea')!, 'Ürün miktarı düzeltilmeli');
    await act(async () => { buttonByName(dialog(), 'Düzeltme için geri gönder')!.click(); await flush(); });
    expect(mock.posts.filter(row => row.path.endsWith('/request-revision'))).toHaveLength(1);
    return {
      reads, revised,
      receipt: () => act(async () => { resolvePost(Response.json(revised)); await flush(); await flush(); }),
      deny: (status: number) => act(async () => {
        resolveChild(Response.json({}, { status })); await flush(); await flush();
      }),
    };
  }

  it.each([401, 403, 404])('does not reopen the card on a late POST receipt after terminal %i', async status => {
    const race = await revisionRace();
    if (status !== 401) race.reads.push(() => Response.json({}, { status }));
    await race.deny(status);
    const terminal = status === 401 ? 'Oturum doğrulanamadı' : 'İş yüklenemedi';
    expect(host.textContent).toContain(terminal);
    await race.receipt();
    expect(host.textContent).toContain(terminal);
    expect(host.textContent).not.toMatch(/Yeni sürüm|ABC Klinik/);
    expect(dialog()).toBeNull();
  });

  it.each([200, 404])('rechecks stale child denial after a newer receipt with current GET %i', async status => {
    const race = await revisionRace();
    await race.receipt();
    expect(host.textContent).toContain('Yeni sürüm');
    const latest = vi.fn(() => status === 200 ? Response.json(race.revised) : Response.json({}, { status }));
    race.reads.push(() => Response.json({}, { status: 403 }), latest);
    await race.deny(403);
    expect(latest).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain(status === 200 ? 'Yeni sürüm' : 'İş yüklenemedi');
  });

  it('rechecks a denial that crossed a receipt and keeps the authorized current read', async () => {
    const race = await revisionRace();
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    race.reads.push(() => pending, () => Response.json(race.revised));
    await race.deny(403);
    await race.receipt();
    await act(async () => { finish(Response.json({}, { status: 404 })); await flush(); await flush(); });
    expect(race.reads).toHaveLength(0);
    expect(host.textContent).toContain('Yeni sürüm');
  });

  it('sends the pair version on a revision request and states the pair moves together', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
      },
    });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: [] });
    const revised = {
      ...visit, status: 'REVISION_REQUESTED' as const, version: 5,
      workflowContext: workflowContext({ commands: [], lifecycle: { revisionRequestedAt: '2026-11-23T13:00:00.000Z' } }),
    };
    const mock = await render(visit.id, manager, {
      visit, sale,
      onLifecycle: (path) => (path.endsWith('/request-revision')
        ? Response.json({ ...revised, linkedSaleJobCardId: 'sale-1' })
        : null),
    });

    await act(async () => {
      buttonByName(host, 'Düzeltme için personele geri gönder')!.click();
      await flush();
    });
    const revisionDialog = dialog();
    expect(revisionDialog.textContent).toContain('Bağlı satış kaydı da birlikte düzeltmeye gönderilir');

    await typeInto(revisionDialog.querySelector('textarea')!, 'Ürün miktarı düzeltilmeli');
    await act(async () => {
      buttonByName(revisionDialog, 'Düzeltme için geri gönder')!.click();
      await flush(); await flush();
    });
    const revision = mock.posts.find((post) => post.path.endsWith('/request-revision'));
    expect(revision?.body).toMatchObject({ expectedVersion: 4, expectedSaleVersion: 7 });
  });

  it('sends the pair version on a single-card visit withdraw and states the pair moves together', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
      },
    });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: [] });
    const withdrawn = {
      ...visit, status: 'IN_PROGRESS' as const, version: 5,
      workflowContext: workflowContext({ commands: [], lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' } }),
    };
    const mock = await render(visit.id, manager, {
      visit, sale,
      onLifecycle: (path) => (path.endsWith('/withdraw-from-approval')
        ? Response.json({ ...withdrawn, linkedSaleJobCardId: 'sale-1' })
        : null),
    });

    await act(async () => { buttonByName(host, 'Kontrolden geri çek')!.click(); await flush(); await flush(); });
    const withdraw = mock.posts.find((post) => post.path.endsWith('/withdraw-from-approval'));
    expect(withdraw?.body).toMatchObject({ expectedVersion: 4, expectedSaleVersion: 7 });
    expect(host.textContent).toContain('Bağlı satış kaydı da yeniden düzenlemeye açıldı.');
  });

  it('states the pair outcome in the withdraw-and-edit confirmation and sends the sale version', async () => {
    const visit = visitCard({
      status: 'WAITING_APPROVAL',
      commands: ['APPROVE', 'CANCEL'],
      lifecycle: {
        startedAt: '2026-11-23T09:05:00.000Z',
        submittedAt: '2026-11-23T12:00:00.000Z',
      },
    });
    const visitWithEdit = {
      ...visit,
      workflowContext: {
        ...visit.workflowContext,
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES'] as JobWorkflowContext['allowedActions'],
      },
    };
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: [] });
    const mock = await render(visit.id, manager, {
      visit: visitWithEdit, sale,
      onLifecycle: (path) => (path.endsWith('/withdraw-from-approval')
        ? Response.json({ ...visitWithEdit, status: 'IN_PROGRESS', version: 5 })
        : null),
    });

    await act(async () => {
      buttonByName(host, 'Kontrolden çıkar ve kayıtları düzenle')!.click();
      await flush();
    });
    const confirmation = dialog();
    expect(confirmation.textContent).toContain('Bağlı satış kaydı da birlikte yeniden düzenlemeye açılır');
    expect(confirmation.textContent).toContain('Kasım anlaşması');
    await act(async () => {
      buttonByName(confirmation, 'Kontrolden çıkar ve düzenle')!.click();
      await flush(); await flush();
    });
    const withdraw = mock.posts.find((post) => post.path.endsWith('/withdraw-from-approval'));
    expect(withdraw?.body).toMatchObject({ expectedSaleVersion: 7 });
  });

  it('omits expectedSaleVersion when the visit has no active linked sale', async () => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const mock = await render(visit.id, staff, { visit, sale: null });

    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    const submitDialog = dialog();
    expect(submitDialog.textContent).not.toContain('Bu gönderim bağlı satış kaydını da');
    expect(submitDialog.querySelector('[data-sale-pair="submit"]')).toBeNull();

    await typeInto(submitDialog.querySelector('textarea')!, 'Ziyaret tamamlandı');
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')!.click();
      await flush(); await flush();
    });
    const submit = mock.posts.find((post) => post.path.endsWith('/submit-for-approval'));
    expect(submit?.body).toMatchObject({ expectedVersion: 4 });
    expect(submit?.body).not.toHaveProperty('expectedSaleVersion');
  });

  it('shows the sale pair state and the withheld submit command on the sale card', async () => {
    const visit = visitCard({ status: 'IN_PROGRESS', commands: [] });
    const sale = saleCard({ status: 'ACCEPTED', commands: ['START', 'CANCEL'] });
    await render(sale.id, staff, { visit, sale });

    const panel = host.querySelector('[data-sale-pair="sale"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Bağlı ziyaret');
    expect(panel?.querySelector('a[href="/jobs/visit-1"]')?.textContent).toBe('ABC Klinik ziyareti');
    expect(panel?.textContent).toContain('gönderimi bağlı ziyaret kaydıyla birlikte yapılır');
    expect(panel?.querySelector('a[href="/jobs/visit-1"]')).not.toBeNull();
  });

  function responsibilityText() {
    return host.querySelector('[data-job-workflow-panel="responsibility"]')?.textContent ?? '';
  }

  it('points the staff next-step panel at the visit card while the pair coordinates the sale', async () => {
    const visit = visitCard({ status: 'IN_PROGRESS', commands: [] });
    const sale = saleCard({ status: 'IN_PROGRESS', commands: ['CANCEL'] });
    await render(sale.id, staff, { visit, sale });

    const text = responsibilityText();
    expect(text).toContain('Şimdi sizden beklenen');
    expect(text).toContain('Bu satış kaydı bağlı ziyaretle birlikte gönderilir. '
      + 'Ziyaret kartını açıp ziyareti kontrole gönderin.');
    expect(text).not.toContain('işi yönetici kontrolüne gönderin');
  });

  it('points the management next-step panel at the visit card for a coordinated sale approval', async () => {
    const visit = visitCard({ status: 'WAITING_APPROVAL', commands: [] });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: ['CANCEL'] });
    await render(sale.id, manager, { visit, sale });

    const text = responsibilityText();
    expect(text).toContain('Bu satış kaydı bağlı ziyaretle birlikte onaylanır. '
      + 'Onayı ziyaret kartından verin.');
    expect(text).not.toContain('tamamlar veya düzeltme ister');
  });

  it('shows direct submission guidance for a standalone sale and a sale of a completed visit', async () => {
    const standaloneVisit = visitCard({ status: 'COMPLETED', commands: [] });
    const standalone = saleCard({ status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] });
    await render(standalone.id, staff, {
      visit: standaloneVisit, sale: standalone, activeSale: 'none', saleOrigin: 'standalone',
    });
    expect(responsibilityText())
      .toContain('Yönetici kontrolüne gönderin');

    await act(async () => root.unmount());
    root = createRoot(host);
    const completedVisit = visitCard({ status: 'COMPLETED', commands: [] });
    const fromCompleted = saleCard({ status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] });
    await render(fromCompleted.id, staff, {
      visit: completedVisit, sale: fromCompleted, activeSale: 'none',
    });
    expect(responsibilityText())
      .toContain('Yönetici kontrolüne gönderin');
    expect(responsibilityText()).not.toContain('Ziyaret kartını açıp');
  });

  it('offers SUBMIT from ACCEPTED for a standalone sale without a START step (Q1)', async () => {
    const visit = visitCard({ status: 'COMPLETED', commands: [] });
    const sale = saleCard({
      status: 'ACCEPTED', commands: ['START', 'SUBMIT_FOR_APPROVAL', 'CANCEL'],
    });
    await render(sale.id, staff, { visit, sale, activeSale: 'none', saleOrigin: 'standalone' });

    expect(responsibilityText()).toContain('Yönetici kontrolüne gönderin');
    const decision = host.querySelector('[data-job-decision-panel="true"]')!;
    const first = decision.querySelector('button');
    expect(first?.textContent?.trim()).toBe('Kontrole gönder');
    expect(buttonByName(decision, 'İşi başlat')).not.toBeNull();
    expect(host.querySelector('[data-sale-pair="sale"]')).toBeNull();
  });

  it.each([200, 401, 403, 404, 503, 'completed', 'waiting'] as const)('turns a redirected sale approval into the exact next action (parent %s)', async status => {
    const visit = visitCard({ status: status === 'waiting' ? 'IN_PROGRESS' : 'WAITING_APPROVAL', commands: [] });
    const sale = saleCard({ status: 'WAITING_APPROVAL', commands: ['APPROVE', 'REQUEST_REVISION', 'CANCEL'] });
    let rejected = false;
    const mock = await render(sale.id, manager, {
      visit, sale,
      onRead: path => {
        if (status === 'completed' || status === 'waiting') {
          if (rejected && path.endsWith('/sale-details')) {
            return Response.json(saleDetailsFor({ visit: { ...visit, status: status === 'waiting' ? 'WAITING_APPROVAL' : 'COMPLETED' }, sale }));
          }
          return;
        }
        if (!rejected || status === 200 || path !== '/api/job-cards/' + sale.id) return;
        return Response.json({ code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'UNAVAILABLE', error: 'Kart okunamadı.' }, { status });
      },
      onLifecycle: (path) => {
        if (path.startsWith('/api/job-cards/')) rejected = true;
        return path.endsWith('/approve')
        ? Response.json({
            code: 'SALE_APPROVE_VIA_VISIT_REQUIRED',
            error: 'Satış kaydı bağlı ziyaret üzerinden onaylanır.',
            details: {
              visitId: 'visit-1', saleId: 'sale-1', saleStatus: 'WAITING_APPROVAL',
              allowedSaleCommand: 'APPROVE',
            },
          }, { status: 409 })
        : null;
      },
    });

    await act(async () => { buttonByName(host, 'Kontrolü tamamla ve işi kapat')!.click(); await flush(); });
    await act(async () => {
      buttonByName(dialog(), 'İşi onayla')!.click();
      await flush(); await flush();
    });

    const guidance = host.querySelector('[data-sale-pair="guidance"]');
    expect(mock.posts.filter(post => post.path.startsWith('/api/job-cards/'))).toHaveLength(1);
    if (status === 'completed') {
      expect(guidance).toBeNull();
      return;
    }
    if (typeof status === 'number' && [401, 403, 404].includes(status)) {
      expect(guidance).toBeNull();
      expect(host.textContent).not.toContain(sale.title);
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      return;
    }
    if (status === 503) {
      expect(guidance).toBeNull();
      return;
    }
    expect(guidance).not.toBeNull();
    expect(guidance?.getAttribute('role')).toBe('alert');
    expect(guidance?.textContent).toContain('bağlı ziyaret kaydıyla birlikte verilir');
    expect(guidance?.querySelector('a[href="/jobs/visit-1"]')?.textContent).toBe('Ziyaret kartını aç');
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).not.toContain('İşlem tamamlanamadı');
  });

  it.each([200, 401, 403, 404, 503, 'accepted', 'restricted', 'none'] as const)('turns a pair state conflict into the named next step on the visit card (parent %s)', async status => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const sale = saleCard({ status: 'NEW', commands: ['ACCEPT_ASSIGNMENT', 'CANCEL'], readiness: null });
    let rejected = false;
    const mock = await render(visit.id, staff, {
      visit, sale,
      onRead: path => {
        if (status === 'none') {
          if (rejected && path.endsWith('/sale-create-context')) {
            return Response.json(saleCreateContextFor({ visit, sale: null }));
          }
          return;
        }
        if (status === 'accepted' || status === 'restricted') {
          if (rejected && path.endsWith('/sale-create-context')) {
            return Response.json(saleCreateContextFor({ visit, sale: { ...sale, status: 'ACCEPTED' },
              activeSale: status === 'restricted' ? 'restricted' : 'full' }));
          }
          if (rejected && path === '/api/job-cards/' + sale.id) return withReview({ ...sale, status: 'ACCEPTED' });
          return;
        }
        if (!rejected || status === 200 || path !== '/api/job-cards/' + visit.id) return;
        return Response.json({ code: status === 404 ? 'JOB_CARD_NOT_FOUND' : 'UNAVAILABLE', error: 'Kart okunamadı.' }, { status });
      },
      onLifecycle: (path) => {
        if (path.startsWith('/api/job-cards/')) rejected = true;
        return path.endsWith('/submit-for-approval')
        ? Response.json({
            code: 'SALE_PAIR_STATE_CONFLICT',
            error: 'Bağlı satış kaydı kabul edilmeden gönderilemez.',
            details: status === 'none' ? { reason: 'NO_COORDINATED_PAIR' }
              : { allowedSaleCommand: 'ACCEPT_ASSIGNMENT', saleId: 'sale-1' },
          }, { status: 409 })
        : null;
      },
    });

    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    await typeInto(dialog().querySelector('textarea')!, 'Ziyaret tamamlandı');
    await act(async () => {
      buttonByName(dialog(), 'Kontrole gönder')!.click();
      await flush(); await flush();
    });

    expect(mock.posts.some((post) => post.path.endsWith('/submit-for-approval'))).toBe(true);
    const guidance = host.querySelector('[data-sale-pair="guidance"]');
    expect(mock.posts.filter(post => post.path.startsWith('/api/job-cards/'))).toHaveLength(1);
    if (status === 'none') {
      expect(guidance?.textContent).toContain('Satış bağlantısı artık geçerli değil. İşlem yapılmadı.');
      expect(guidance?.querySelector('a')).toBeNull();
      return;
    }
    if (status === 'accepted' || status === 'restricted' || status === 503) {
      expect(guidance).toBeNull();
      return;
    }
    if ([401, 403, 404].includes(status)) {
      expect(guidance).toBeNull();
      expect(host.textContent).not.toContain(visit.title);
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      return;
    }
    expect(guidance).not.toBeNull();
    expect(guidance?.textContent).toContain('“Satış kaydını kabul et”');
    expect(guidance?.querySelector('a[href="/jobs/sale-1"]')?.textContent).toBe('Satış kaydını aç');
  });

  it('never shows a restricted pair: an unreadable active sale is not coordinated', async () => {
    const visit = visitCard({
      status: 'IN_PROGRESS', commands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      lifecycle: { startedAt: '2026-11-23T09:05:00.000Z' },
    });
    const sale = saleCard({ status: 'ACCEPTED', commands: ['START'] });
    const mock = await render(visit.id, staff, { visit, sale, activeSale: 'restricted' });

    await act(async () => { buttonByName(host, 'Kontrole gönder')!.click(); await flush(); });
    const submitDialog = dialog();
    expect(submitDialog.querySelector('[data-sale-pair="submit"]')).toBeNull();
    expect(submitDialog.textContent).not.toContain('Kasım anlaşması');

    await typeInto(submitDialog.querySelector('textarea')!, 'Ziyaret tamamlandı');
    await act(async () => {
      buttonByName(submitDialog, 'Kontrole gönder')!.click();
      await flush(); await flush();
    });
    const submit = mock.posts.find((post) => post.path.endsWith('/submit-for-approval'));
    expect(submit?.body).not.toHaveProperty('expectedSaleVersion');
  });
});
