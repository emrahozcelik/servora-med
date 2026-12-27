/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import type {
  JobCard,
  JobLifecycleFacts,
  JobWorkflowContext,
  LifecycleCommand,
  MeetingDetails,
} from '../src/jobs/jobs-api';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import type { CurrentUser, DeliveryItem } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const staffUser: CurrentUser = {
  id: 's1',
  organizationId: 'org-1',
  name: 'Ayşe Personel',
  email: 'a@x',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 1,
};

const baseLifecycle: JobLifecycleFacts = {
  createdAt: '2026-07-17T08:00:00.000Z',
  acceptedAt: null,
  acceptedBy: null,
  startedAt: null,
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
  id: 'job-1',
  organizationId: 'org-1',
  type: 'PRODUCT_DELIVERY',
  status: 'NEW',
  version: 2,
  engagementKind: null,
  title: 'ABC Klinik ürün teslimi',
  description: null,
  customerId: 'c1',
  contactId: null,
  assignedTo: 's1',
  createdBy: 's1',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-07-20T09:00:00.000Z',
  scheduledEndsAt: '2026-07-20T09:30:00.000Z',
  assignee: { id: 's1', name: 'Ayşe Personel' },
  customer: { id: 'c1', name: 'ABC Klinik' },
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
  id: 'i1',
  organizationId: 'org-1',
  jobCardId: 'job-1',
  productId: 'p1',
  deliveryPurpose: 'SAMPLE',
  deliveredAt: '2026-07-11T10:00:00.000Z',
  quantity: 2,
  unit: 'adet',
  productNameSnapshot: 'İmplant Seti',
  productSkuSnapshot: 'S1',
  productModelSnapshot: null,
  lotNo: null,
  serialNo: null,
  expiryDate: null,
  deliveryNote: null,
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

const emptyPage = { items: [], total: 0, limit: 25, offset: 0 };
const meetingDetails: MeetingDetails = {
  jobCardId: 'job-1',
  meetingAt: '2026-07-16T10:00:00.000Z',
  outcome: 'POSITIVE',
  meetingSummary: 'Olumlu görüşme',
  nextFollowUpAt: null,
  metContactId: null,
  metContact: null,
  jobCardVersion: 3,
};

function buttonByName(host: ParentNode, name: string) {
  return Array.from(host.querySelectorAll('button'))
    .find((button) => button.textContent?.trim() === name) ?? null;
}

function detailUrlMatches(url: string, id: string) {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}`);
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

describe('UI-010 JobDetail clean-state auto-refresh', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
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

  async function renderRealtimeScreen(
    card: JobCard,
    source: FakeRealtimeEventSource,
    fetch = mockDetailFetch(card),
    user: CurrentUser = staffUser,
  ) {
    vi.stubGlobal('fetch', fetch);
    await act(async () => {
      root.render(
        <RealtimeProvider eventSourceFactory={() => source}>
          <JobDetailScreen jobId={card.id} user={user} onBack={() => {}} onChanged={() => {}} />
        </RealtimeProvider>,
      );
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    if (card.type === 'SALES_MEETING') await act(async () => vi.dynamicImportSettled());
    return fetch;
  }

  it.each([403, 404])('terminates an open Staff record editor on realtime GET %s without manual reload', async (status) => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const read = mockDetailFetch(meeting, { meeting: meetingDetails });
    let revoked = false;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (revoked && (init?.method ?? 'GET') === 'GET' && detailUrlMatches(String(input), meeting.id)) {
        return Response.json({ error: 'İş kaydına erişilemiyor.', code: 'JOB_CARD_NOT_FOUND' }, { status });
      }
      return read(input);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    await act(async () => { buttonByName(host, 'Görüşmeyi düzenle')!.click(); });
    await act(async () => {
      const title = host.querySelector<HTMLInputElement>('#meeting-edit-title')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Yerel görüşme taslağı');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector<HTMLInputElement>('#meeting-edit-title')?.value).toBe('Yerel görüşme taslağı');

    revoked = true;
    await act(async () => {
      source.emitJobUpdate('1');
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), meeting.id))).toHaveLength(2);
    expect(host.textContent).toContain('İş kaydına erişilemiyor.');
    expect(host.querySelector('#meeting-edit-title')).toBeNull();
    expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
    expect(buttonByName(host, 'Tekrar dene')).toBeNull();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH')).toHaveLength(0);
  });

  it('G-a: drains deferred realtime update automatically when editor is cancelled and shows refreshed status', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const updatedMeeting: JobCard = { ...meeting, version: meeting.version + 1, title: 'Güncellenmiş görüşme' };
    let detailGets = 0;

    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [] });
      if (url.includes('/meeting-details')) {
        return Response.json({ ...meetingDetails, jobCardVersion: detailGets >= 2 ? updatedMeeting.version : meeting.version });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        detailGets += 1;
        return Response.json(detailGets >= 2 ? updatedMeeting : meeting);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    await renderRealtimeScreen(meeting, source, fetch);
    const jobRequests = () => fetch.mock.calls.filter(([input]) => detailUrlMatches(String(input), 'job-1'));

    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });
    const requestsBeforeEvent = jobRequests().length;
    const resultReads = () => fetch.mock.calls.filter(([input]) => String(input).includes('/meeting-details'));
    const resultReadsBeforeEvent = resultReads().length;
    await act(async () => {
      const title = host.querySelector<HTMLInputElement>('#meeting-edit-title')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Açık görüşme taslağı');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.');
    expect(jobRequests()).toHaveLength(requestsBeforeEvent + 1);
    expect(resultReads()).toHaveLength(resultReadsBeforeEvent);
    expect(host.textContent).not.toContain(updatedMeeting.title);
    expect(host.querySelector<HTMLInputElement>('#meeting-edit-title')?.value).toBe('Açık görüşme taslağı');

    await act(async () => {
      buttonByName(host, 'Vazgeç')?.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(jobRequests()).toHaveLength(requestsBeforeEvent + 2);
    expect(resultReads()).toHaveLength(resultReadsBeforeEvent + 1);
    expect(host.textContent).toContain(updatedMeeting.title);
    expect(host.textContent).not.toContain('Bu iş başka bir oturumda güncellendi.');
    expect(
      Array.from(host.querySelectorAll('[role="status"]')).some((el) =>
        el.textContent?.includes('Güncel bilgiler yüklendi.'),
      ),
    ).toBe(true);
  });


  it('does not hydrate a record editor that opens during a background read', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    const updated = { ...meeting, version: meeting.version + 1, title: 'İkinci oturumun görüşmesi' };
    const read = mockDetailFetch(meeting, { meeting: meetingDetails });
    let hasNewRecord = false;
    let detailReads = 0;
    let release: (response: Response) => void = () => {};
    const waiting = new Promise<Response>((resolve) => { release = resolve; });
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (detailUrlMatches(url, meeting.id)) {
        detailReads += 1;
        if (detailReads === 2) return waiting;
        return Response.json(hasNewRecord ? updated : meeting);
      }
      if (url.includes('/meeting-details') && hasNewRecord) {
        return Response.json({ ...meetingDetails, jobCardVersion: updated.version });
      }
      return read(input);
    });
    await renderRealtimeScreen(meeting, source, fetch);
    await act(async () => source.emitJobUpdate('1'));
    expect(detailReads).toBe(2);

    await act(async () => { buttonByName(host, 'Görüşmeyi düzenle')!.click(); });
    await act(async () => {
      const title = host.querySelector<HTMLInputElement>('#meeting-edit-title')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Korunan taslak');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      hasNewRecord = true;
      release(Response.json(updated));
    });
    expect(detailReads).toBe(2);
    expect(host.textContent).not.toContain(updated.title);
    expect(host.querySelector<HTMLInputElement>('#meeting-edit-title')?.value).toBe('Korunan taslak');
    expect(host.querySelector('[data-job-detail-realtime-stale="deferred"]')).not.toBeNull();

    await act(async () => { buttonByName(host, 'Vazgeç')!.click(); });
    expect(detailReads).toBe(3);
    expect(host.textContent).toContain(updated.title);
  });

  it('G-b: shows failed-update notice with Tekrar dene (without kept-draft claim) when detail GET fails, and clears on retry', async () => {
    const source = new FakeRealtimeEventSource();
    const updatedJob: JobCard = { ...job, version: job.version + 1, title: 'Güncellenmiş teslim' };
    let detailGets = 0;

    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        detailGets += 1;
        if (detailGets === 1) return Response.json(job);
        if (detailGets === 2) return Response.json({ error: 'Servis geçici olarak kullanılamıyor.' }, { status: 503 });
        return Response.json(updatedJob);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    await renderRealtimeScreen(job, source, fetch);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).toContain('Güncel bilgiler yüklenemedi.');
    expect(host.textContent).not.toContain('Açık düzenlemeniz korunuyor');
    const retryBtn = buttonByName(host, 'Tekrar dene');
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn!.click();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(host.textContent).not.toContain('Güncel bilgiler yüklenemedi.');
    expect(buttonByName(host, 'Tekrar dene')).toBeNull();
  });

  it('shows Güncel bilgiler yüklendi. as role="status" on clean auto-refresh to newer version without moving focus', async () => {
    const source = new FakeRealtimeEventSource();
    const updatedJob: JobCard = { ...job, version: job.version + 1, title: 'Güncellenmiş teslim' };
    let detailGets = 0;

    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/delivery-items')) return Response.json({ items: [item] });
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json({ ...emptyPage, limit: 50 });
      if (detailUrlMatches(url, 'job-1')) {
        detailGets += 1;
        return Response.json(detailGets === 1 ? job : updatedJob);
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    await renderRealtimeScreen(job, source, fetch);
    const focusTarget = buttonByName(host, 'İşi kabul et')!;
    focusTarget.focus();
    expect(document.activeElement).toBe(focusTarget);

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(
      Array.from(host.querySelectorAll('[role="status"]')).some((el) =>
        el.textContent?.includes('Güncel bilgiler yüklendi.'),
      ),
    ).toBe(true);
    expect(document.activeElement).toBe(focusTarget);
  });

  it('keeps deferred notice text and button unchanged while editing', async () => {
    const source = new FakeRealtimeEventSource();
    const meeting = inProgressMeeting();
    await renderRealtimeScreen(meeting, source, mockDetailFetch(meeting, { meeting: meetingDetails }));

    await act(async () => {
      buttonByName(host, 'Görüşmeyi düzenle')?.click();
      await Promise.resolve();
    });

    await act(async () => {
      source.emitJobUpdate('1');
      await Promise.resolve();
    });

    expect(host.textContent).toContain('Bu iş başka bir oturumda güncellendi. Açık düzenlemeniz korunuyor.');
    expect(buttonByName(host, 'En güncel bilgileri yükle')).not.toBeNull();
  });
});
