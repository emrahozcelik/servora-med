/** @vitest-environment jsdom */
import { unloadBlocked } from './unsaved-guard-router';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import type {
  JobCard,
  JobLifecycleFacts,
  JobWorkflowContext,
  LifecycleCommand,
  MeetingDetails,
} from '../src/jobs/jobs-api';
import { isoInstantToLocalDateTime, localDateTimeToIso } from '../src/jobs/scheduling';
import { RealtimeProvider, type RealtimeEventSource } from '../src/realtime/RealtimeProvider';
import type { CurrentUser } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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
  emitUpdate(id = '1', jobCardId = 'job-pm-1') {
    const event = new MessageEvent('servora.change', {
      data: JSON.stringify({
        id,
        type: 'job.updated',
        entity: { type: 'job-card', id: jobCardId },
        resourceKeys: [`job-detail:${jobCardId}`],
        occurredAt: '2026-12-01T12:05:00.000Z',
      }),
    });
    this.listeners.get('servora.change')?.forEach((listener) => listener(event));
  }
}

const staffUser: CurrentUser = {
  id: 's1',
  organizationId: 'org-1',
  name: 'Ayşe Personel',
  email: 'ayse@example.com',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 4,
};

const baseLifecycle: JobLifecycleFacts = {
  createdAt: '2026-12-01T07:00:00.000Z',
  acceptedAt: '2026-12-01T08:00:00.000Z',
  acceptedBy: { id: 's1', name: 'Ayşe Personel' },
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
  followUpCycleEndReason: null,
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  invalidatedFromStatus: null,
};

function acceptedMeetingContext(
  overrides: Partial<JobWorkflowContext> = {},
): JobWorkflowContext {
  return {
    ...workflowContext,
    allowedCommands: ['START'],
    allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
    startLocationCaptureEnabled: false,
    submitLocationCaptureEnabled: false,
    lifecycle: baseLifecycle,
    submissionReadiness: null,
    ...overrides,
  };
}

function makeAcceptedJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-pm-1',
    organizationId: 'org-1',
    organizationTimezone: 'Europe/Istanbul',
    type: 'SALES_MEETING',
    status: 'ACCEPTED',
    version: 4,
    engagementKind: 'CUSTOMER_VISIT',
    title: 'ABC Klinik ziyareti',
    description: null,
    customerId: 'c1',
    contactId: 'ct1',
    assignedTo: 's1',
    createdBy: 'm1',
    priority: 'normal',
    dueDate: null,
    scheduledAt: '2026-12-01T09:00:00.000Z',
    scheduledEndsAt: '2026-12-01T10:00:00.000Z',
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    assignee: { id: 's1', name: 'Ayşe Personel' },
    customer: { id: 'c1', name: 'ABC Klinik' },
    contact: { id: 'ct1', name: 'Dr. Deniz' },
    workflowContext: acceptedMeetingContext(),
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: true,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    ...overrides,
  };
}

function makeInProgressAfterRecord(meetingAt: string, version = 5): JobCard {
  return makeAcceptedJob({
    status: 'IN_PROGRESS',
    version,
    retrospectiveRecordedAt: '2026-12-01T12:00:00.000Z',
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: true,
    workflowContext: acceptedMeetingContext({
      allowedCommands: ['SUBMIT_FOR_APPROVAL'] satisfies LifecycleCommand[],
      allowedActions: ['VIEW_MEETING_RESULT', 'EDIT_MEETING_RESULT', 'VIEW_NOTES', 'ADD_NOTE'],
      submitLocationCaptureEnabled: true,
      submissionReadiness: {
        evaluatedAt: '2026-12-01T12:00:00.000Z',
        ready: false,
        items: [
          { code: 'MEETING_TIME_VALID', state: 'met' },
          { code: 'MEETING_OUTCOME_VALID', state: 'missing', field: 'outcome' },
          { code: 'MEETING_SUMMARY_PRESENT', state: 'missing', field: 'meetingSummary' },
        ],
      },
    }),
  });
}

function makeMeetingDetails(meetingAt: string | null, version = 5): MeetingDetails {
  return {
    jobCardId: 'job-pm-1',
    meetingAt,
    outcome: null,
    unsuccessfulReason: null,
    meetingSummary: null,
    nextFollowUpAt: null,
    metContactId: null,
    metContact: null,
    jobCardVersion: version,
  };
}

const emptyPage = { items: [], total: 0, limit: 50, offset: 0 };

function detailUrlMatches(url: string, id = 'job-pm-1') {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}`);
}

function recordUrlMatches(url: string, id = 'job-pm-1') {
  const path = url.split('?')[0] ?? url;
  return path.endsWith(`/api/job-cards/${id}/record-past-meeting`);
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('PM staff action: Görüşmeyi yaptım', () => {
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function renderScreen(
    fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
    source: FakeRealtimeEventSource | null = null,
    onChanged = vi.fn(),
  ) {
    const fetchMock = vi.fn(fetchImpl);
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <RealtimeProvider eventSourceFactory={() => source}>
            <JobDetailScreen jobId="job-pm-1" user={staffUser} onChanged={onChanged} />
          </RealtimeProvider>
        </MemoryRouter>,
      );
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return { fetchMock, onChanged };
  }

  function createBaseFetcher(getCurrentJob: () => JobCard, getMeetingDetails?: () => MeetingDetails) {
    return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = withoutSaleCapability(String(input));
      if (url.endsWith('/mark-read') || url.includes('/notifications/')) {
        return Response.json({ updated: 0 });
      }
      if (url.includes('/notes?')) return Response.json(emptyPage);
      if (url.includes('/activity?')) return Response.json(emptyPage);
      if (url.includes('/meeting-details')) {
        return Response.json(getMeetingDetails ? getMeetingDetails() : makeMeetingDetails(null, getCurrentJob().version));
      }
      if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET') {
        return Response.json(getCurrentJob());
      }
      throw new Error(`Unexpected request: ${init?.method ?? 'GET'} ${url}`);
    };
  }

  it('hides the button when pastMeetingRecordAvailable is false and keeps START primary when true', async () => {
    await renderScreen(createBaseFetcher(() => makeAcceptedJob({ pastMeetingRecordAvailable: false })));
    expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();
    expect(host.textContent).not.toContain('Görüşmeyi yaptım');

    await act(async () => root.unmount());
    root = createRoot(host);

    await renderScreen(createBaseFetcher(() => makeAcceptedJob({ pastMeetingRecordAvailable: true })));
    const panel = host.querySelector('[data-job-decision-panel="true"]')!;
    const buttons = Array.from(panel.querySelectorAll('.review-buttons button'));
    expect(buttons[0]?.textContent?.trim()).toBe('İşi başlat');
    expect(buttons[0]?.classList.contains('primary-button')).toBe(true);
    expect(buttons[1]?.textContent?.trim()).toBe('Görüşmeyi yaptım');
    expect(buttons[1]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[1]?.classList.contains('compact-button')).toBe(true);
    const hint = panel.querySelector('#past-meeting-record-hint');
    expect(hint?.textContent).toContain('Görüşme yapıldıysa gerçek zamanını kaydedin. Şimdi görüşecekseniz işi başlatın.');
    expect(buttons[1]?.getAttribute('aria-describedby')).toBe('past-meeting-record-hint');
    const reviewButtons = panel.querySelector('.review-buttons')!;
    expect(Boolean(hint!.compareDocumentPosition(reviewButtons) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  });

  it('opens the drawer with context, min/max bounds, preview, required validation, Şimdi shortcut, and cancels restoring focus', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:15:00.000Z'));

    await renderScreen(createBaseFetcher(() => makeAcceptedJob()));
    const trigger = host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!;
    await act(async () => {
      trigger.focus();
      trigger.click();
    });

    const drawer = document.querySelector('[data-servora-form-drawer="true"].past-meeting-record-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain('Görüşmeyi yaptım');
    expect(drawer?.textContent).toContain('ABC Klinik');
    expect(drawer?.textContent).toContain('Planlanan görüşme');
    expect(drawer?.textContent).toContain('İşlem sonucu');
    expect(drawer?.textContent).toContain('Uygulanıyor');
    expect(drawer?.textContent).toContain('Başlatma kaydı ve konum bilgisi oluşturulmaz.');

    const footer = drawer!.querySelector('.review-buttons');
    expect(footer?.classList.contains('review-buttons--dom-order')).toBe(true);
    expect(Array.from(footer?.querySelectorAll('button') ?? []).map((b) => b.textContent?.trim())).toEqual([
      'Vazgeç',
      'Zamanı kaydet ve sonuca geç',
    ]);

    const input = drawer!.querySelector<HTMLInputElement>('#past-meeting-at')!;
    expect(input.required).toBe(true);
    expect(input.min).toBe(isoInstantToLocalDateTime(baseLifecycle.acceptedAt!));
    expect(input.max).toBe(isoInstantToLocalDateTime('2026-12-01T12:15:00.000Z'));
    expect(input.value).toBe('');

    // Required field validation on empty submit
    const form = drawer!.querySelector<HTMLFormElement>('form[data-past-meeting-record-form="true"]')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(drawer?.querySelector('#past-meeting-at-error')?.textContent).toBe('Görüşmenin yapıldığı zaman zorunludur.');
    expect(input.getAttribute('aria-invalid')).toBe('true');

    // Şimdi shortcut sets current local time
    const nowButton = Array.from(drawer!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Şimdi')!;
    await act(async () => {
      nowButton.click();
    });
    expect(input.value).toBe(isoInstantToLocalDateTime('2026-12-01T12:15:00.000Z'));
    expect(drawer?.querySelector('#past-meeting-at-error')).toBeNull();

    expect(unloadBlocked()).toBe(true);
    // Vazgeç closes and returns focus to trigger
    const cancelButton = Array.from(footer!.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Vazgeç')!;
    await act(async () => {
      cancelButton.click();
    });
    await flush();
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(unloadBlocked()).toBe(false);
  });

  it('submits exact payload once, disables while pending, shows confirmed receipt, refreshes meeting details and timeline, and settles focus', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    let currentJob = makeAcceptedJob();
    let currentDetails = makeMeetingDetails(null, 4);
    const pendingPost = deferred<Response>();
    const baseFetch = createBaseFetcher(() => currentJob, () => currentDetails);
    const postBodies: Array<{ url: string; body: Record<string, unknown> }> = [];
    let activityLoads = 0;

    const { onChanged } = await renderScreen(async (input, init) => {
      const url = String(input);
      if (recordUrlMatches(url) && init?.method === 'POST') {
        postBodies.push({
          url,
          body: JSON.parse(String(init.body)) as Record<string, unknown>,
        });
        return pendingPost.promise;
      }
      if (url.includes('/activity?')) {
        activityLoads += 1;
      }
      return baseFetch(input, init);
    });

    const trigger = host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!;
    await act(async () => {
      trigger.click();
    });

    const drawer = document.querySelector('.past-meeting-record-drawer')!;
    const input = drawer.querySelector<HTMLInputElement>('#past-meeting-at')!;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    await act(async () => {
      setInputValue(input, chosenLocal);
    });

    const submitButton = drawer.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => {
      submitButton.click();
    });

    expect(postBodies).toHaveLength(1);
    expect(postBodies[0]!.url).toContain('includeSubmitLocationCapability=true');
    expect(postBodies[0]!.body).toEqual({
      clientActionId: expect.any(String),
      expectedVersion: 4,
      meetingAt: localDateTimeToIso(chosenLocal),
    });

    // Pending disables buttons and shows Kaydediliyor…
    expect(submitButton.disabled).toBe(true);
    expect(submitButton.textContent?.trim()).toBe('Kaydediliyor…');
    const cancelBtn = Array.from(drawer.querySelectorAll('.review-buttons button'))
      .find((b) => b.textContent?.trim() === 'Vazgeç') as HTMLButtonElement;
    expect(cancelBtn.disabled).toBe(true);

    const committedIso = localDateTimeToIso(chosenLocal);
    const updatedJob = makeInProgressAfterRecord(committedIso, 5);
    currentJob = updatedJob;
    currentDetails = makeMeetingDetails(committedIso, 5);
    const activityLoadsBeforeCommit = activityLoads;

    await act(async () => {
      pendingPost.resolve(Response.json({ ...updatedJob, linkedSaleJobCardId: null }));
      await Promise.resolve();
    });
    await flush();

    // Recording the visit first grants access to the meeting editor.
    await act(async () => vi.dynamicImportSettled());
    // Drawer closed, button disappeared, confirmed receipt and refreshed state shown
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
    expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();
    const feedback = host.querySelector('[data-job-detail-section="feedback"]')!;
    expect(feedback.textContent).toContain('Geçmiş görüşme kaydedildi. Görüşme sonucunu kaydedip kontrole gönderin.');
    expect(feedback.classList.contains('detail-feedback-confirmed')).toBe(true);
    expect(host.querySelector('[data-past-meeting-pending-badge="true"]')).not.toBeNull();
    expect(host.textContent).toContain('Görüşme sonucu');
    expect(activityLoads).toBeGreaterThan(activityLoadsBeforeCommit);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(feedback);
  });

  it('keeps user value and does not auto-resend on VERSION_CONFLICT, then allows manual resubmit with fresh version', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    let currentJob = makeAcceptedJob({ version: 4 });
    let currentDetails = makeMeetingDetails(null, 4);
    const baseFetch = createBaseFetcher(() => currentJob, () => currentDetails);
    const postBodies: Array<Record<string, unknown>> = [];
    let attempt = 0;

    await renderScreen(async (input, init) => {
      const url = String(input);
      if (recordUrlMatches(url) && init?.method === 'POST') {
        attempt += 1;
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postBodies.push(body);
        if (attempt === 1) {
          currentJob = makeAcceptedJob({ version: 5 });
          return Response.json(
            { code: 'VERSION_CONFLICT', message: 'Kayıt değişti.' },
            { status: 409 },
          );
        }
        const committed = makeInProgressAfterRecord(String(body.meetingAt), 6);
        currentJob = committed;
        currentDetails = makeMeetingDetails(String(body.meetingAt), 6);
        return Response.json({ ...committed, linkedSaleJobCardId: null });
      }
      return baseFetch(input, init);
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    await act(async () => {
      setInputValue(input, chosenLocal);
    });

    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();

    // Must not auto-retry; drawer stays open with user value kept and conflict message shown
    expect(postBodies).toHaveLength(1);
    const drawer = document.querySelector('.past-meeting-record-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.querySelector<HTMLInputElement>('#past-meeting-at')?.value).toBe(chosenLocal);
    expect(drawer?.textContent).toContain('İş başka bir işlemle güncellendi. En güncel durum gösteriliyor.');

    // User submits again -> uses fresh version 5 and new clientActionId
    await act(async () => {
      drawer!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    });
    await flush();

    expect(postBodies).toHaveLength(2);
    expect(postBodies[1]!.expectedVersion).toBe(5);
    expect(postBodies[1]!.clientActionId).not.toBe(postBodies[0]!.clientActionId);
    expect(postBodies[1]!.meetingAt).toBe(postBodies[0]!.meetingAt);
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
  });

  it('does not auto-retry on ambiguous network failure and replays with the exact same clientActionId', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    let currentJob = makeAcceptedJob({ version: 4 });
    let currentDetails = makeMeetingDetails(null, 4);
    const baseFetch = createBaseFetcher(() => currentJob, () => currentDetails);
    const postBodies: Array<Record<string, unknown>> = [];
    let attempt = 0;

    await renderScreen(async (input, init) => {
      const url = String(input);
      if (recordUrlMatches(url) && init?.method === 'POST') {
        attempt += 1;
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postBodies.push(body);
        if (attempt === 1) {
          throw new TypeError('Failed to fetch');
        }
        const committed = makeInProgressAfterRecord(String(body.meetingAt), 5);
        currentJob = committed;
        currentDetails = makeMeetingDetails(String(body.meetingAt), 5);
        return Response.json({ ...committed, linkedSaleJobCardId: null });
      }
      return baseFetch(input, init);
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    await act(async () => {
      setInputValue(input, chosenLocal);
    });

    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();

    expect(unloadBlocked()).toBe(true);
    // Only 1 request sent, unknown outcome shown, input disabled, retry button offered
    expect(postBodies).toHaveLength(1);
    const drawer = document.querySelector('.past-meeting-record-drawer')!;
    expect(drawer.textContent).toContain('Kaydın tamamlanıp tamamlanmadığı doğrulanamadı.');
    expect(input.disabled).toBe(true);
    const retryBtn = drawer.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(retryBtn.textContent?.trim()).toBe('Özgün isteği tekrar dene');

    await act(async () => {
      retryBtn.click();
    });
    await flush();

    expect(postBodies).toHaveLength(2);
    expect(postBodies[1]).toEqual(postBodies[0]);
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
    expect(host.querySelector('[data-job-detail-section="feedback"]')?.textContent)
      .toContain('Geçmiş görüşme kaydedildi.');
  });

  it('shows exact Turkish messages for NOT_ELIGIBLE, RECOVERY_DISABLED, and 400 VALIDATION_ERROR while keeping user value', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    let currentJob = makeAcceptedJob();
    const baseFetch = createBaseFetcher(() => currentJob);
    let nextError: { status: number; body: Record<string, unknown> } = {
      status: 400,
      body: { code: 'VALIDATION_ERROR', message: 'Invalid', details: { fieldErrors: { meetingAt: 'out of range' } } },
    };

    await renderScreen(async (input, init) => {
      const url = String(input);
      if (recordUrlMatches(url) && init?.method === 'POST') {
        if (nextError.body.code === 'PAST_MEETING_RECORD_NOT_ELIGIBLE') {
          currentJob = makeAcceptedJob({ pastMeetingRecordAvailable: false, version: 5 });
        }
        return Response.json(nextError.body, { status: nextError.status });
      }
      return baseFetch(input, init);
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
    await act(async () => {
      setInputValue(input, chosenLocal);
    });

    // 1. 400 VALIDATION_ERROR on meetingAt
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();
    expect(document.querySelector('#past-meeting-at-error')?.textContent)
      .toBe('Görüşme zamanı kabul zamanı ile şimdi arasında olmalı.');
    expect(input.value).toBe(chosenLocal);

    // 2. 409 PAST_MEETING_RECOVERY_DISABLED
    nextError = {
      status: 409,
      body: { code: 'PAST_MEETING_RECOVERY_DISABLED', message: 'Disabled' },
    };
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();
    expect(document.querySelector('.past-meeting-record-drawer')?.textContent)
      .toContain('Geçmiş görüşme kaydı şu an kullanılamıyor.');
    expect(input.value).toBe(chosenLocal);

    // 3. 409 PAST_MEETING_RECORD_NOT_ELIGIBLE (refreshes page and shows exact copy)
    nextError = {
      status: 409,
      body: { code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE', message: 'Not eligible' },
    };
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();
    expect(document.querySelector('.past-meeting-record-drawer')?.textContent)
      .toContain('Bu iş için geçmiş görüşme kaydı artık uygun değil. Sayfa güncellendi.');
    expect(input.value).toBe(chosenLocal);
    // Closing the drawer after the trigger disappeared moves focus to a sensible fallback inside JobDetail
    const cancelBtn = Array.from(document.querySelectorAll('.past-meeting-record-drawer .review-buttons button'))
      .find((b) => b.textContent?.trim() === 'Vazgeç') as HTMLButtonElement;
    await act(async () => {
      cancelBtn.click();
    });
    await flush();
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
    expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();
    expect(host.contains(document.activeElement)).toBe(true);
  });

  it('protects an open drawer draft from UI-010 background realtime auto-refresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    const source = new FakeRealtimeEventSource();
    let currentJob = makeAcceptedJob({ version: 4 });
    const baseFetch = createBaseFetcher(() => currentJob);

    await renderScreen(baseFetch, source);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
    const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:20:00.000Z');
    await act(async () => {
      setInputValue(input, chosenLocal);
    });

    // Background update arrives that would even remove eligibility on server
    currentJob = makeAcceptedJob({ version: 5, pastMeetingRecordAvailable: false });
    await act(async () => {
      source.emitUpdate('1');
    });
    await flush();

    // Open drawer and user value remain protected; deferred UI-010 notice is shown
    const drawer = document.querySelector('.past-meeting-record-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.querySelector<HTMLInputElement>('#past-meeting-at')?.value).toBe(chosenLocal);
    expect(drawer?.querySelector('[data-past-meeting-realtime-stale="deferred"]')).not.toBeNull();

    // Closing the drawer drains the deferred canonical refresh automatically
    const cancelBtn = Array.from(drawer!.querySelectorAll('.review-buttons button'))
      .find((b) => b.textContent?.trim() === 'Vazgeç') as HTMLButtonElement;
    await act(async () => {
      cancelBtn.click();
    });
    await flush();
    expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
    expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();
  });

  it('rounds acceptedAt min up to the next whole minute when seconds or milliseconds are non-zero', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:15:00.000Z'));

    const jobWithSubminuteAcceptedAt = makeAcceptedJob({
      workflowContext: acceptedMeetingContext({
        lifecycle: {
          ...baseLifecycle,
          acceptedAt: '2026-12-01T08:00:35.123Z',
        },
      }),
    });

    await renderScreen(createBaseFetcher(() => jobWithSubminuteAcceptedAt));
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
    expect(input.min).toBe(isoInstantToLocalDateTime('2026-12-01T08:01:00.000Z'));
  });

  it('explains disabled submission after in-place realtime reload removes eligibility', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    const source = new FakeRealtimeEventSource();
    let currentJob = makeAcceptedJob({ version: 4 });
    const baseFetch = createBaseFetcher(() => currentJob);

    await renderScreen(baseFetch, source);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });

    currentJob = makeAcceptedJob({ version: 5, pastMeetingRecordAvailable: false });
    await act(async () => {
      source.emitUpdate('1');
    });
    await flush();

    const drawer = document.querySelector('.past-meeting-record-drawer')!;
    const reloadBtn = Array.from(drawer.querySelectorAll<HTMLButtonElement>('[data-past-meeting-realtime-stale="deferred"] button'))
      .find((b) => b.textContent?.trim() === 'En güncel bilgileri yükle')!;
    await act(async () => {
      reloadBtn.click();
    });
    await flush();

    const submitBtn = drawer.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(submitBtn.disabled).toBe(true);
    const status = drawer.querySelector<HTMLElement>('p.field-status[role="status"]');
    expect(status?.textContent).toBe('Bu iş için geçmiş görüşme kaydı artık uygun değil.');
  });

  it('closes drawer and enters terminal access-lost state on 403/404 during VERSION_CONFLICT or NOT_ELIGIBLE refresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    for (const scenario of [
      { code: 'VERSION_CONFLICT', refreshStatus: 403, refreshMsg: 'Bu işe erişim yetkiniz kaldırıldı.' },
      { code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE', refreshStatus: 404, refreshMsg: 'İş kaydı bulunamadı.' },
    ]) {
      let currentJob = makeAcceptedJob({ version: 4 });
      let failDetailWithAccessLoss = false;
      const baseFetch = createBaseFetcher(() => currentJob);

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          failDetailWithAccessLoss = true;
          return Response.json(
            { code: scenario.code, message: 'Conflict or not eligible' },
            { status: 409 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET' && failDetailWithAccessLoss) {
          return Response.json(
            { code: scenario.refreshStatus === 403 ? 'FORBIDDEN' : 'NOT_FOUND', error: scenario.refreshMsg },
            { status: scenario.refreshStatus },
          );
        }
        return baseFetch(input, init);
      });

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });

      const input = document.querySelector<HTMLInputElement>('#past-meeting-at')!;
      await act(async () => {
        setInputValue(input, isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'));
      });

      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain(scenario.refreshMsg);
      expect(host.textContent).not.toContain('Tekrar dene');

      await act(async () => root.unmount());
      root = createRoot(host);
    }
  });

  it('keeps drawer, marks realtime stale failed, and shows error when conflict/NOT_ELIGIBLE refresh is non-fresh or fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

    // 1. VERSION_CONFLICT where refreshTruth() returns 'rejected' (older recoveryTiming snapshot)
    const initialJob = makeAcceptedJob({
      version: 4,
      recoveryTiming: {
        evaluatedAt: '2026-12-01T12:15:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: true,
      },
    });
    const olderSnapshotJob = makeAcceptedJob({
      version: 4,
      recoveryTiming: {
        evaluatedAt: '2026-12-01T12:10:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: true,
      },
    });
    let returnOlderSnapshot = false;
    const baseFetch = createBaseFetcher(() => (returnOlderSnapshot ? olderSnapshotJob : initialJob));

    await renderScreen(async (input, init) => {
      const url = withoutSaleCapability(String(input));
      if (recordUrlMatches(url) && init?.method === 'POST') {
        returnOlderSnapshot = true;
        return Response.json({ code: 'VERSION_CONFLICT', message: 'Stale' }, { status: 409 });
      }
      return baseFetch(input, init);
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });
    await act(async () => {
      setInputValue(
        document.querySelector<HTMLInputElement>('#past-meeting-at')!,
        isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
      );
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();

    let drawer = document.querySelector('.past-meeting-record-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.querySelector('[data-past-meeting-realtime-stale="failed"]')).not.toBeNull();
    expect(drawer?.textContent).toContain('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');

    await act(async () => root.unmount());
    root = createRoot(host);

    // 2. PAST_MEETING_RECORD_NOT_ELIGIBLE where refreshTruth() fails with 500 -> does NOT claim "Sayfa güncellendi"
    let failRefresh500 = false;
    const baseFetch2 = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
    await renderScreen(async (input, init) => {
      const url = withoutSaleCapability(String(input));
      if (recordUrlMatches(url) && init?.method === 'POST') {
        failRefresh500 = true;
        return Response.json({ code: 'PAST_MEETING_RECORD_NOT_ELIGIBLE', message: 'Not eligible' }, { status: 409 });
      }
      if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET' && failRefresh500) {
        return Response.json({ code: 'INTERNAL_ERROR', message: 'Sunucu hatası' }, { status: 500 });
      }
      return baseFetch2(input, init);
    });

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
    });
    await act(async () => {
      setInputValue(
        document.querySelector<HTMLInputElement>('#past-meeting-at')!,
        isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
      );
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
    });
    await flush();

    drawer = document.querySelector('.past-meeting-record-drawer');
    expect(drawer).not.toBeNull();
    expect(drawer?.querySelector('[data-past-meeting-realtime-stale="failed"]')).not.toBeNull();
    expect(drawer?.textContent).toContain('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
    expect(drawer?.textContent).not.toContain('Sayfa güncellendi.');
  });

  describe('403/404 rejection on record-past-meeting', () => {
    it('1. closes drawer, enters terminal access-lost state, and clears lifecycle attempt on POST 403 -> GET 403 without realtime', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      const baseFetch = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
      const postBodies: Array<Record<string, unknown>> = [];
      let accessLost = false;
      let detailGets = 0;

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          accessLost = true;
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' },
            { status: 403 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET') {
          detailGets += 1;
          if (accessLost) {
            return Response.json(
              { code: 'FORBIDDEN', error: 'Bu işe erişim yetkiniz kaldırıldı.' },
              { status: 403 },
            );
          }
        }
        return baseFetch(input, init);
      }, null);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      await act(async () => {
        setInputValue(
          document.querySelector<HTMLInputElement>('#past-meeting-at')!,
          isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
        );
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(detailGets).toBe(2);
      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain('Bu işe erişim yetkiniz kaldırıldı.');
      expect(host.textContent).not.toContain('Tekrar dene');
      expect(host.textContent).not.toContain('Özgün isteği tekrar dene');
      expect(host.querySelectorAll('button')).toHaveLength(0);
      expect(document.activeElement).toBe(host.querySelector('main.job-detail'));
    });

    it('2. closes drawer and enters terminal access-lost state on POST 404 -> GET 404', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      const baseFetch = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
      const postBodies: Array<Record<string, unknown>> = [];
      let notFound = false;
      let detailGets = 0;

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          notFound = true;
          return Response.json(
            { code: 'JOB_CARD_NOT_FOUND', error: 'İş kaydı bulunamadı.' },
            { status: 404 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET') {
          detailGets += 1;
          if (notFound) {
            return Response.json(
              { code: 'JOB_CARD_NOT_FOUND', error: 'İş kaydı bulunamadı.' },
              { status: 404 },
            );
          }
        }
        return baseFetch(input, init);
      }, null);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      await act(async () => {
        setInputValue(
          document.querySelector<HTMLInputElement>('#past-meeting-at')!,
          isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
        );
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(detailGets).toBe(2);
      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain('İş kaydı bulunamadı.');
      expect(host.textContent).not.toContain('Tekrar dene');
      expect(host.textContent).not.toContain('Özgün isteği tekrar dene');
      expect(host.querySelectorAll('button')).toHaveLength(0);
      expect(document.activeElement).toBe(host.querySelector('main.job-detail'));
    });

    it('3. keeps readable job detail, removes trigger, disables drawer submit, and shows permission error on POST 403 -> GET 200 with pastMeetingRecordAvailable false', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      let currentJob = makeAcceptedJob({ version: 4 });
      const baseFetch = createBaseFetcher(() => currentJob);
      const postBodies: Array<Record<string, unknown>> = [];

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          currentJob = makeAcceptedJob({
            version: 5,
            assignedTo: 's2',
            assignee: { id: 's2', name: 'Mehmet Diğer' },
            pastMeetingRecordAvailable: false,
            workflowContext: acceptedMeetingContext({
              allowedCommands: [],
            }),
          });
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' },
            { status: 403 },
          );
        }
        return baseFetch(input, init);
      }, null);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
      await act(async () => {
        setInputValue(document.querySelector<HTMLInputElement>('#past-meeting-at')!, chosenLocal);
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(host.querySelector('[data-job-detail="true"]')).not.toBeNull();
      expect(host.textContent).toContain('ABC Klinik ziyareti');
      expect(host.textContent).toContain('Mehmet Diğer');
      expect(host.textContent).not.toContain('İş yüklenemedi');
      expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();

      const drawer = document.querySelector('.past-meeting-record-drawer');
      expect(drawer).not.toBeNull();
      expect(drawer?.querySelector('[role="alert"]')?.textContent)
        .toBe('Bu işlem için yetkiniz artık bulunmuyor. Sayfa güncellendi.');
      expect(drawer?.querySelector<HTMLInputElement>('#past-meeting-at')?.disabled).toBe(true);
      expect(
        Array.from(drawer!.querySelectorAll<HTMLButtonElement>('button'))
          .find((b) => b.textContent?.trim() === 'Şimdi')?.disabled,
      ).toBe(true);
      expect(drawer?.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
      // PastMeetingRecordDrawer suppresses the separate field-status disabled explanation while activeFormError is shown.
      expect(drawer?.querySelector('p.field-status[role="status"]')).toBeNull();

      const cancelBtn = Array.from(drawer!.querySelectorAll<HTMLButtonElement>('.review-buttons button'))
        .find((b) => b.textContent?.trim() === 'Vazgeç')!;
      await act(async () => {
        cancelBtn.click();
      });
      await flush();

      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.querySelector('[data-job-detail="true"]')).not.toBeNull();
      expect(host.querySelector('[data-past-meeting-record-trigger="true"]')).toBeNull();
    });

    it('4. keeps drawer, marks realtime stale failed, and shows retry guidance when canonical GET fails with a network error after POST 403', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      const baseFetch = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
      const postBodies: Array<Record<string, unknown>> = [];
      let failDetailWithNetwork = false;

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          failDetailWithNetwork = true;
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' },
            { status: 403 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET' && failDetailWithNetwork) {
          throw new TypeError('Failed to fetch');
        }
        return baseFetch(input, init);
      }, null);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      const chosenLocal = isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z');
      await act(async () => {
        setInputValue(document.querySelector<HTMLInputElement>('#past-meeting-at')!, chosenLocal);
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(host.querySelector('[data-job-detail="true"]')).not.toBeNull();
      expect(host.textContent).not.toContain('İş yüklenemedi');

      const drawer = document.querySelector('.past-meeting-record-drawer');
      expect(drawer).not.toBeNull();
      expect(drawer?.querySelector('[data-past-meeting-realtime-stale="failed"]')).not.toBeNull();
      expect(drawer?.textContent).toContain('Güncel iş bilgileri alınamadı. Lütfen tekrar deneyin.');
      expect(drawer?.textContent).not.toContain('Sayfa güncellendi.');
      expect(drawer?.querySelector<HTMLInputElement>('#past-meeting-at')?.value).toBe(chosenLocal);
      expect(drawer?.textContent).not.toContain('Özgün isteği tekrar dene');
    });

    it('5. late 200 response from an earlier delayed canonical GET cannot reopen the terminal access-lost state', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      const source = new FakeRealtimeEventSource();
      const baseFetch = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
      const delayedEarlierGet = deferred<Response>();
      const postBodies: Array<Record<string, unknown>> = [];
      let detailGets = 0;
      let accessRevoked = false;

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          accessRevoked = true;
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' },
            { status: 403 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET') {
          detailGets += 1;
          if (detailGets === 2) {
            return delayedEarlierGet.promise;
          }
          if (accessRevoked) {
            return Response.json(
              { code: 'FORBIDDEN', error: 'Bu işe erişim yetkiniz kaldırıldı.' },
              { status: 403 },
            );
          }
        }
        return baseFetch(input, init);
      }, source);

      // Trigger a realtime canonical GET that stays in flight before access loss
      await act(async () => {
        source.emitUpdate('1');
        await Promise.resolve();
      });
      expect(detailGets).toBe(2);

      // Open drawer and submit -> POST 403 -> GET 403 enters terminal state
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      await act(async () => {
        setInputValue(
          document.querySelector<HTMLInputElement>('#past-meeting-at')!,
          isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
        );
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain('Bu işe erişim yetkiniz kaldırıldı.');

      const getsAtTerminal = detailGets;
      expect(document.activeElement).toBe(host.querySelector('main.job-detail'));

      // Resolve the delayed earlier GET with a 200 job -> terminal state must stay
      await act(async () => {
        delayedEarlierGet.resolve(Response.json(makeAcceptedJob({ version: 5 })));
        await Promise.resolve();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain('Bu işe erişim yetkiniz kaldırıldı.');
      expect(host.textContent).not.toContain('Tekrar dene');
      // The invalidation queued before the loss does not start another read.
      expect(detailGets).toBe(getsAtTerminal);
    });

    it('6. clears attempt and enters terminal state when manual replay after ambiguous failure gets POST 403 -> GET 403', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T12:30:00.000Z'));

      const baseFetch = createBaseFetcher(() => makeAcceptedJob({ version: 4 }));
      const postBodies: Array<Record<string, unknown>> = [];
      let attempt = 0;
      let accessLost = false;

      await renderScreen(async (input, init) => {
        const url = withoutSaleCapability(String(input));
        if (recordUrlMatches(url) && init?.method === 'POST') {
          attempt += 1;
          postBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          if (attempt === 1) {
            throw new TypeError('Failed to fetch');
          }
          accessLost = true;
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' },
            { status: 403 },
          );
        }
        if (detailUrlMatches(url) && (init?.method ?? 'GET') === 'GET' && accessLost) {
          return Response.json(
            { code: 'FORBIDDEN', error: 'Bu işe erişim yetkiniz kaldırıldı.' },
            { status: 403 },
          );
        }
        return baseFetch(input, init);
      }, null);

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-past-meeting-record-trigger="true"]')!.click();
      });
      await act(async () => {
        setInputValue(
          document.querySelector<HTMLInputElement>('#past-meeting-at')!,
          isoInstantToLocalDateTime('2026-12-01T10:15:00.000Z'),
        );
      });
      await act(async () => {
        document.querySelector<HTMLButtonElement>('.past-meeting-record-drawer button[type="submit"]')!.click();
      });
      await flush();

      expect(postBodies).toHaveLength(1);
      const drawer = document.querySelector('.past-meeting-record-drawer')!;
      expect(drawer.textContent).toContain('Kaydın tamamlanıp tamamlanmadığı doğrulanamadı.');
      const retryBtn = drawer.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      expect(retryBtn.textContent?.trim()).toBe('Özgün isteği tekrar dene');

      await act(async () => {
        retryBtn.click();
      });
      await flush();

      expect(postBodies).toHaveLength(2);
      expect(postBodies[1]).toEqual(postBodies[0]);
      expect(document.querySelector('.past-meeting-record-drawer')).toBeNull();
      expect(host.querySelector('[data-job-detail="true"]')).toBeNull();
      expect(host.textContent).toContain('İş yüklenemedi');
      expect(host.textContent).toContain('Bu işe erişim yetkiniz kaldırıldı.');
      expect(host.textContent).not.toContain('Tekrar dene');
      expect(host.textContent).not.toContain('Özgün isteği tekrar dene');
      expect(document.activeElement).toBe(host.querySelector('main.job-detail'));
    });
  });
});
