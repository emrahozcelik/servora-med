/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import {
  getRecoveryStaffCandidates,
  type AssignmentOffer,
  type JobCard,
  type RecoveryStaffCandidate,
  type RecoveryStaffCandidatesResponse,
} from '../src/jobs/jobs-api';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import type { CurrentUser } from '../src/services/api';
import type { StaffMember } from '../src/services/people-api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FUTURE_START = '2026-11-30T10:00:00.000Z';
const FUTURE_END = '2026-11-30T11:00:00.000Z';

const managerUser: CurrentUser = {
  id: 'manager-1',
  organizationId: 'org-1',
  name: 'Murat Yönetici',
  email: 'manager@servora.local',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: true, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffList: StaffMember[] = [
  {
    id: 'profile-1',
    version: 1,
    user: {
      id: 'staff-1',
      organizationId: 'org-1',
      name: 'Ayşe Personel',
      email: 'ayse@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
      lastLoginAt: null,
      createdAt: '2026-11-01T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    title: 'Satış Temsilcisi',
    phone: null,
    region: null,
    managerUserId: null,
    managerName: null,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  },
  {
    id: 'profile-2',
    version: 1,
    user: {
      id: 'staff-2',
      organizationId: 'org-1',
      name: 'Mehmet Personel',
      email: 'mehmet@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
      lastLoginAt: null,
      createdAt: '2026-11-01T08:00:00.000Z',
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    title: 'Saha Uzmanı',
    phone: null,
    region: null,
    managerUserId: null,
    managerName: null,
    counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
  },
];

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-11-28T07:00:00.000Z',
    acceptanceDueAt: '2026-11-28T08:00:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-11-28T07:20:00.000Z',
    closeReason: 'ON_LEAVE',
    closeText: 'İzinliyim.',
    suggestedSolution: 'REASSIGN',
    proposedScheduledAt: null,
    proposedScheduledEndsAt: null,
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-1',
    organizationId: 'org-1',
    title: 'Diş Kliniği Ürün Teslimi',
    description: null,
    type: 'PRODUCT_DELIVERY',
    engagementKind: null,
    status: 'NEW',
    priority: 'normal',
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Özel Dent Klinik' },
    contact: null,
    dueDate: null,
    scheduledAt: FUTURE_START,
    scheduledEndsAt: FUTURE_END,
    version: 3,
    followUpContext: null,
    followUpProposal: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: makeOffer(),
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: {
        ...workflowContext.lifecycle,
        acceptedAt: null,
        acceptedBy: null,
        startedAt: null,
      },
      submissionReadiness: null,
    },
    ...overrides,
  };
}

function makeCandidatePage(
  items: RecoveryStaffCandidate[],
  overrides: Partial<RecoveryStaffCandidatesResponse> = {},
): RecoveryStaffCandidatesResponse {
  return {
    jobCardId: 'job-1',
    jobVersion: 3,
    scheduledAt: FUTURE_START,
    scheduledEndsAt: FUTURE_END,
    items,
    limit: 25,
    offset: 0,
    hasMore: false,
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function selectValue(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('RESCUE-004/B candidate API client contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requests limit=25&offset=0 by default and parses valid candidate payload', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toBe('/api/job-cards/job-1/recovery-staff-candidates?limit=25&offset=0');
      return json(
        makeCandidatePage([
          { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
          { id: 'staff-3', name: 'Can Personel', availability: 'CALENDAR_CONFLICT' },
        ]),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const parsed = await getRecoveryStaffCandidates('job-1');
    expect(parsed).toEqual({
      jobCardId: 'job-1',
      jobVersion: 3,
      scheduledAt: FUTURE_START,
      scheduledEndsAt: FUTURE_END,
      items: [
        { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
        { id: 'staff-3', name: 'Can Personel', availability: 'CALENDAR_CONFLICT' },
      ],
      limit: 25,
      offset: 0,
      hasMore: false,
    });
  });

  it('supports nullable scheduledAt/scheduledEndsAt and rejects malformed or mismatched payloads', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        json(
          makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }], {
            scheduledAt: null,
            scheduledEndsAt: null,
            limit: 25,
            offset: 25,
            hasMore: true,
          }),
        ),
      )
      .mockResolvedValueOnce(
        json(
          makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }], {
            jobCardId: 'other-job',
          }),
        ),
      )
      .mockResolvedValueOnce(
        json({
          ...makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'UNKNOWN' as 'AVAILABLE' }]),
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const unscheduled = await getRecoveryStaffCandidates('job-1', { limit: 25, offset: 25 });
    expect(unscheduled.scheduledAt).toBeNull();
    expect(unscheduled.scheduledEndsAt).toBeNull();
    expect(unscheduled.offset).toBe(25);
    expect(unscheduled.hasMore).toBe(true);

    await expect(getRecoveryStaffCandidates('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(getRecoveryStaffCandidates('job-1')).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});

describe('RESCUE-004/B ManagerRecoveryDrawer REASSIGN_KEEP_TIME candidate flow', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('min-width'),
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads candidates with loading state, skips /api/staff and available-slots, disables CALENDAR_CONFLICT with textual reason, and commits PATCH', async () => {
    const job = makeJob();
    const onCommitted = vi.fn().mockResolvedValue(undefined);
    const onReassigned = vi.fn();
    let resolveCandidates: ((res: Response) => void) | null = null;
    const patchedBodies: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?')) return json({ items: [], total: 0, limit: 25, offset: 0, nextCursor: null });
      if (url.includes('/activity?')) return json({ items: [], total: 0, limit: 50, offset: 0 });
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.includes('/overdue-incidents')) return json({ items: [], total: 0, limit: 25, offset: 0 });
      if (url.includes('/follow-ups')) return json({ items: [], total: 0, limit: 25, offset: 0 });
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') {
        return json({ items: [], total: 0, limit: 20, offset: 0 });
      }
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sale-create-context') {
        return json({
          sourceVisitId: 'job-1',
          sourceVersion: job.version,
          eligible: false,
          blockedReason: 'SOURCE_NOT_ELIGIBLE',
          customer: job.customer,
          assignee: job.assignee,
          plannedContact: null,
          metContact: null,
          activeSale: null,
        });
      }
      if (url.startsWith('/api/customers')) {
        return json({ items: [], total: 0, limit: 20, offset: 0 });
      }
      if (url.startsWith('/api/staff?') || url === '/api/job-cards/available-slots') {
        throw new Error(`Forbidden lookup in REASSIGN_KEEP_TIME: ${url}`);
      }
      if (method === 'GET' && url === '/api/job-cards/job-1/recovery-staff-candidates?limit=25&offset=0') {
        return new Promise<Response>((resolve) => {
          resolveCandidates = resolve;
        });
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchedBodies.push(body);
        return json({
          ...job,
          version: 4,
          assignedTo: 'staff-2',
          assignee: { id: 'staff-2', name: 'Mehmet Personel' },
          assignmentOffer: {
            ...makeOffer(),
            id: 'offer-2',
            state: 'OPEN',
            assignee: { id: 'staff-2', name: 'Mehmet Personel' },
            closedAt: null,
            closeReason: null,
            closeText: null,
            suggestedSolution: null,
          },
        });
      }
      if (method === 'GET' && (url.split('?')[0] ?? url) === '/api/job-cards/job-1') {
        return json(
          patchedBodies.length > 0
            ? {
                ...job,
                version: 4,
                assignedTo: 'staff-2',
                assignee: { id: 'staff-2', name: 'Mehmet Personel' },
                assignmentOffer: null,
              }
            : job,
        );
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="job-1"
          user={managerUser}
          onBack={() => {}}
          onChanged={() => {}}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    // Loading state while candidate GET is pending
    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.textContent).toContain('Uygun personel adayları yükleniyor…');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
    expect(host.querySelector('.available-slots-notice')).toBeNull();

    // Resolve candidates: 1 conflicted (disabled + textual reason), 1 available
    await act(async () => {
      resolveCandidates!(
        json(
          makeCandidatePage([
            { id: 'staff-3', name: 'Bora Çakışan', availability: 'CALENDAR_CONFLICT' },
            { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
          ]),
        ),
      );
    });
    await settle();

    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select).not.toBeNull();
    expect(select.required).toBe(true);
    expect(select.getAttribute('aria-invalid')).toBe('false');
    expect(select.getAttribute('aria-describedby')).toBeNull();

    const options = Array.from(select.querySelectorAll('option'));
    expect(options.map((opt) => ({ value: opt.value, text: opt.textContent, disabled: opt.disabled }))).toEqual([
      { value: '', text: 'Personel seçin', disabled: false },
      { value: 'staff-3', text: 'Bora Çakışan (Takvim çakışması)', disabled: true },
      { value: 'staff-2', text: 'Mehmet Personel', disabled: false },
    ]);

    // No alternative slots rendered
    expect(host.querySelector('.available-slots-notice')).toBeNull();

    // Focus + blur without changing value does NOT expose premature error
    await act(async () => {
      select.focus();
      select.blur();
    });
    await settle();
    expect(select.getAttribute('aria-invalid')).toBe('false');
    expect(select.getAttribute('aria-describedby')).toBeNull();
    expect(fields.querySelector('.field-error')).toBeNull();

    // Submitting without selection marks error, sets active error aria-describedby, and focuses select
    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(patchedBodies).toHaveLength(0);
    expect(select.getAttribute('aria-invalid')).toBe('true');
    const errorId = select.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)?.textContent).toBe('Yeni sorumlu personel seçin.');
    expect(document.activeElement).toBe(select);

    // Selecting available candidate clears error and updates preview
    await act(async () => {
      selectValue(select, 'staff-2');
    });
    await settle();
    expect(select.getAttribute('aria-invalid')).toBe('false');
    expect(select.getAttribute('aria-describedby')).toBeNull();
    expect(host.querySelector('[data-recovery-preview="REASSIGN_KEEP_TIME"]')?.textContent).toContain(
      'Mehmet Personel kişisine devredilecek.',
    );
    expect(host.querySelector('[data-recovery-preview="REASSIGN_KEEP_TIME"]')?.textContent).toContain(
      'Planlanan zaman aralığı ve süresi değişmez.',
    );

    // Primary atomic PATCH sends only expectedVersion + assignedTo
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(patchedBodies).toHaveLength(1);
    expect(patchedBodies[0]).toEqual({
      expectedVersion: 3,
      assignedTo: 'staff-2',
    });
    const feedback = host.querySelector('[data-job-detail-section="feedback"]');
    expect(feedback?.classList.contains('detail-feedback-confirmed')).toBe(true);
    expect(feedback?.textContent).toContain('Sorumlu personel güncellendi.');
    expect(feedback?.textContent).toContain('Mehmet Personel için yeni atama teklifi açıldı.');
    void onCommitted;
    void onReassigned;
  });

  it('handles initial error + retry, empty list, no-availability, and paging with load-more error recovery', async () => {
    const job = makeJob();
    const page1ConflictItems: RecoveryStaffCandidate[] = Array.from({ length: 25 }, (_, i) => ({
      id: `conflict-${i + 1}`,
      name: `Çakışan Personel ${i + 1}`,
      availability: 'CALENDAR_CONFLICT',
    }));

    let phase:
      | 'initial-fail'
      | 'page1-all-conflict'
      | 'page2-fail'
      | 'page2-success' = 'initial-fail';
    const requestedOffsets: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        const parsed = new URL(url, 'http://localhost');
        requestedOffsets.push(`${parsed.searchParams.get('limit')}:${parsed.searchParams.get('offset')}`);
        if (phase === 'initial-fail') {
          return json({ error: 'Geçici hata.' }, 500);
        }
        if (phase === 'page1-all-conflict') {
          return json(makeCandidatePage(page1ConflictItems, { limit: 25, offset: 0, hasMore: true }));
        }
        if (phase === 'page2-fail') {
          return json({ error: 'Sayfa 2 hatası.' }, 500);
        }
        return json(
          makeCandidatePage(
            [{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }],
            { limit: 25, offset: 25, hasMore: false },
          ),
        );
      }
      throw new Error(`Unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Personel adayları yüklenemedi.');
    const retryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    expect(retryBtn).toBeDefined();

    // Retry succeeds with page 1 all-conflict + hasMore=true
    phase = 'page1-all-conflict';
    await act(async () => {
      retryBtn.click();
    });
    await settle();

    expect(fields.querySelector('[data-recovery-no-availability="true"]')).not.toBeNull();
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
    const moreBtn = fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-more="true"]')!;
    expect(moreBtn).not.toBeNull();

    // Load more fails -> preserves page 1 items and exposes retry
    phase = 'page2-fail';
    await act(async () => {
      moreBtn.click();
    });
    await settle();

    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select.querySelectorAll('option')).toHaveLength(26); // placeholder + 25 page 1 items
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Diğer personel adayları yüklenemedi.');

    // Retry load more succeeds -> appends page 2, reveals AVAILABLE candidate, hides Daha fazla
    phase = 'page2-success';
    const moreRetryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    await act(async () => {
      moreRetryBtn.click();
    });
    await settle();

    expect(select.querySelectorAll('option')).toHaveLength(27);
    expect(fields.querySelector('[data-recovery-candidates-more="true"]')).toBeNull();
    expect(fields.querySelector('[data-recovery-no-availability="true"]')).toBeNull();
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(false);
    expect(requestedOffsets).toEqual(['25:0', '25:0', '25:25', '25:25']);
  });

  it('shows empty and terminal no-availability states with submit blocked', async () => {
    const job = makeJob();
    const loadCandidatesFn = vi
      .fn()
      .mockResolvedValueOnce(makeCandidatePage([], { hasMore: false }))
      .mockResolvedValueOnce(
        makeCandidatePage([{ id: 'staff-3', name: 'Bora Çakışan', availability: 'CALENDAR_CONFLICT' }], {
          hasMore: false,
        }),
      );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    // 1. Empty candidates
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    let fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.querySelector('select[name="assignedTo"]')).not.toBeNull();
    expect(fields.textContent).toContain('Aktif başka personel bulunmuyor.');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);

    // Close and reopen for terminal no-availability
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((b) => b.textContent?.trim() === 'Vazgeç')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.querySelector('[data-recovery-no-availability="true"]')?.textContent).toContain(
      'Bu zaman aralığı için uygun personel bulunmuyor',
    );
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
  });


  it('reloads ready candidates when adopting a new schedule and version', async () => {
    const job = makeJob({ version: 3 });
    const newerJob = makeJob({
      version: 4,
      scheduledAt: '2026-11-30T12:00:00.000Z',
      scheduledEndsAt: '2026-11-30T13:00:00.000Z',
    });
    const onRefresh = vi.fn().mockResolvedValue(true);
    const loadStaffFn = vi.fn().mockResolvedValue(staffList);
    const loadCandidatesFn = vi.fn()
      .mockResolvedValueOnce(makeCandidatePage([
        { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
      ]))
      .mockResolvedValue(makeCandidatePage([
        { id: 'staff-2', name: 'Mehmet Personel', availability: 'CALENDAR_CONFLICT' },
      ], {
        jobVersion: newerJob.version,
        scheduledAt: newerJob.scheduledAt,
        scheduledEndsAt: newerJob.scheduledEndsAt,
      }));
    async function render(card: JobCard) {
      await act(async () => {
        root.render(
          <ManagerRecoverySection
            job={card}
            user={managerUser}
            onCommitted={vi.fn().mockResolvedValue(undefined)}
            onActionStart={vi.fn()}
            onRefresh={onRefresh}
            onUnknownOutcome={vi.fn()}
            onReassigned={vi.fn()}
            onChanged={vi.fn()}
            loadStaffFn={loadStaffFn}
            loadCandidatesFn={loadCandidatesFn}
          />,
        );
      });
      await settle();
    }
    await render(job);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(loadCandidatesFn).toHaveBeenCalledTimes(1);
    await render(newerJob);
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent?.trim() === 'En güncel bilgileri yükle')!.click();
    });
    await settle();
    expect(host.querySelector('[data-recovery-adopted="true"]')).not.toBeNull();
    expect(loadCandidatesFn).toHaveBeenCalledTimes(2);
    expect(host.querySelector<HTMLOptionElement>('select[name="assignedTo"] option[value="staff-2"]')?.disabled).toBe(true);
  });

  it.each(['available', 'conflict', 'missing', 'retry'] as const)(
    'revalidates a page-two selection after adoption when the new lookup is %s',
    async (outcome) => {
      const job = makeJob();
      const newerJob = makeJob({ version: 4 });
      const onRefresh = vi.fn().mockResolvedValue(true);
      const first = { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' } as const;
      const chosen = { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' } as const;
      let latest = job;
      let failed = false;
      const loadCandidatesFn = vi.fn(async (_id: string, { offset }: { offset: number }) => {
        const options = { jobVersion: latest.version, offset };
        if (offset === 0) return makeCandidatePage([first], { ...options, hasMore: true });
        if (latest.version === 4 && outcome === 'retry' && !failed) {
          failed = true;
          throw new Error('candidate page unavailable');
        }
        if (latest.version === 4 && outcome === 'missing') return makeCandidatePage([], options);
        return makeCandidatePage([
          latest.version === 4 && outcome === 'conflict'
            ? { ...chosen, availability: 'CALENDAR_CONFLICT' }
            : chosen,
        ], options);
      });
      const loadStaffFn = vi.fn().mockResolvedValue(staffList);
      async function render(card: JobCard) {
        latest = card;
        await act(async () => {
          root.render(
            <ManagerRecoverySection
              job={card}
              user={managerUser}
              onCommitted={vi.fn().mockResolvedValue(undefined)}
              onActionStart={vi.fn()}
              onRefresh={onRefresh}
              onUnknownOutcome={vi.fn()}
              onReassigned={vi.fn()}
              onChanged={vi.fn()}
              loadStaffFn={loadStaffFn}
              loadCandidatesFn={loadCandidatesFn}
            />,
          );
        });
        await settle();
      }
      const findButton = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent?.trim() === label)!;
      const selection = () => host.querySelector<HTMLSelectElement>('select[name="assignedTo"]');

      await render(job);
      await act(async () => host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger]')!.click());
      await settle();
      await act(async () => findButton('Daha fazla personel göster').click());
      await settle();
      await act(async () => selectValue(selection()!, chosen.id));
      expect(selection()?.value).toBe(chosen.id);

      await render(newerJob);
      await act(async () => findButton('En güncel bilgileri yükle').click());
      await settle();
      expect(loadCandidatesFn.mock.calls.map(([, request]) => request.offset)).toEqual([0, 1, 0, 1]);
      if (outcome === 'retry') {
        expect(host.textContent).toContain('Seçili personelin uygunluğu doğrulanamadı.');
        expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit]')?.disabled).toBe(true);
        await act(async () => findButton('Tekrar dene').click());
        await settle();
      }
      if (outcome === 'conflict' || outcome === 'missing') {
        expect(host.textContent).toContain('Seçili personel artık uygun değil.');
        expect(selection()?.value).toBe('');
      } else {
        expect(selection()?.value).toBe(chosen.id);
        expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit]')?.disabled).toBe(false);
      }
    },
  );

  it('rejects stale jobVersion or changed scheduledAt/scheduledEndsAt from candidate response and exposes refresh action', async () => {
    const job = makeJob({ version: 3 });
    const onRefresh = vi.fn().mockResolvedValue(true);
    const loadCandidatesFn = vi
      .fn()
      .mockResolvedValueOnce(
        makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }], {
          jobVersion: 4,
        }),
      )
      // Every later page reports the same version with a different interval:
      // the adoption reload re-requests candidates, and a close/reopen does too.
      .mockResolvedValue(
        makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }], {
          jobVersion: 3,
          scheduledAt: '2026-11-30T12:00:00.000Z',
          scheduledEndsAt: '2026-11-30T13:00:00.000Z',
        }),
      );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={onRefresh}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    // Version drift
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Bu iş başka bir işlemle güncellendi.',
    );
    const reloadBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('En güncel bilgileri yükle'),
    )!;
    expect(reloadBtn).toBeDefined();
    await act(async () => {
      reloadBtn.click();
    });
    await settle();
    // Opening read + the explicit conflict reload.
    expect(onRefresh).toHaveBeenCalledTimes(2);

    // UI-010 D-3: the reload keeps the drawer open; the adopted record triggers
    // a candidate reload, and the drift page locks it again for the next check.
    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((b) => b.textContent?.trim() === 'Vazgeç')!.click();
    });
    await settle();

    // Interval drift with same version
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Bu iş başka bir işlemle güncellendi.',
    );
  });

  it('syncs error on interacted blur back to empty, catches stale version on load-more, and supports ACCEPTED pre-start scheduled SALES_MEETING candidates', async () => {
    const job = makeJob({
      type: 'SALES_MEETING',
      engagementKind: 'CUSTOMER_VISIT',
      status: 'ACCEPTED',
      scheduledAt: FUTURE_START,
      scheduledEndsAt: FUTURE_END,
      assignmentOffer: null,
      changeRequest: {
        id: 'cr-1',
        reasonCode: 'OTHER',
        reasonText: 'Başka personel devralsın.',
        requestedAt: '2026-11-28T08:00:00.000Z',
        requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
      },
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-11-28T07:30:00.000Z',
          acceptedBy: { id: 'staff-1', name: 'Ayşe Personel' },
          startedAt: null,
        },
        submissionReadiness: null,
      },
    });
    const loadCandidatesFn = vi
      .fn()
      .mockResolvedValueOnce(
        makeCandidatePage(
          [{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }],
          { scheduledAt: FUTURE_START, scheduledEndsAt: FUTURE_END, hasMore: true },
        ),
      )
      .mockResolvedValueOnce(
        makeCandidatePage(
          [{ id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' }],
          {
            jobVersion: 4,
            scheduledAt: FUTURE_START,
            scheduledEndsAt: FUTURE_END,
            offset: 25,
            hasMore: false,
          },
        ),
      );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;

    // Select a candidate, then reset to "" and blur -> shows error & active error aria-describedby
    await act(async () => {
      selectValue(select, 'staff-2');
    });
    await settle();
    await act(async () => {
      select.focus();
      selectValue(select, '');
      select.blur();
    });
    await settle();

    expect(select.getAttribute('aria-invalid')).toBe('true');
    const errId = select.getAttribute('aria-describedby');
    expect(errId).toBeTruthy();
    expect(document.getElementById(errId!)?.textContent).toBe('Yeni sorumlu personel seçin.');

    // Re-selecting clears error
    await act(async () => {
      selectValue(select, 'staff-2');
    });
    await settle();
    expect(select.getAttribute('aria-invalid')).toBe('false');
    expect(select.getAttribute('aria-describedby')).toBeNull();

    // Load-more with stale jobVersion -> blocks form and displays stale message
    const moreBtn = fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-more="true"]')!;
    await act(async () => {
      moreBtn.click();
    });
    await settle();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Bu iş başka bir işlemle güncellendi.',
    );
    expect(host.textContent).toContain('En güncel bilgileri yükle');
  });

  it('does not fall back to listStaff when eligible candidate endpoint errors even after REASSIGN_AND_RESCHEDULE loaded staff', async () => {
    const job = makeJob();
    const loadStaffFn = vi.fn().mockResolvedValue(staffList);
    const loadCandidatesFn = vi
      .fn()
      .mockRejectedValueOnce(new Error('Sunucu geçici hatası'))
      .mockResolvedValueOnce(
        makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }]),
      );

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={loadStaffFn}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    // Initial error on candidate endpoint -> never calls listStaff, submit stays disabled
    expect(loadCandidatesFn).toHaveBeenCalledTimes(1);
    expect(loadStaffFn).not.toHaveBeenCalled();
    expect(host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"] [role="alert"]')?.textContent).toContain(
      'Personel adayları yüklenemedi.',
    );
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);

    // Switch to REASSIGN_AND_RESCHEDULE (populates staffLoad), then switch back to REASSIGN_KEEP_TIME
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await settle();
    expect(loadStaffFn).toHaveBeenCalledTimes(1);

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_KEEP_TIME"]')!.click();
    });
    await settle();

    // Still shows candidate error (never falls back to populated staffLoad) and retries candidate endpoint
    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.querySelector('select[name="assignedTo"]')).toBeNull();
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Personel adayları yüklenemedi.');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);

    const retryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    await act(async () => {
      retryBtn.click();
    });
    await settle();
    expect(loadCandidatesFn).toHaveBeenCalledTimes(2);
    expect(loadStaffFn).toHaveBeenCalledTimes(1);
    expect(fields.querySelector('select[name="assignedTo"]')).not.toBeNull();
  });

  it('preserves listStaff -> PATCH flow with no candidate call and no availability claim for GENERAL_TASK', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      title: 'Klinik Evrak Takibi',
      customerId: null,
      customer: null,
      scheduledAt: null,
      scheduledEndsAt: null,
      dueDate: '2026-12-05',
      assignmentOffer: null,
      changeRequest: {
        id: 'cr-gt',
        reasonCode: 'OTHER',
        reasonText: 'Başka arkadaş takip edebilir.',
        requestedAt: '2026-11-28T08:00:00.000Z',
        requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
      },
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null,
          acceptedBy: null,
          startedAt: null,
        },
        submissionReadiness: null,
      },
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    let staffCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/notes?')) return json({ items: [], total: 0, limit: 25, offset: 0, nextCursor: null });
      if (url.includes('/activity?')) return json({ items: [], total: 0, limit: 50, offset: 0 });
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.includes('/overdue-incidents')) return json({ items: [], total: 0, limit: 25, offset: 0 });
      if (url.includes('/follow-ups')) return json({ items: [], total: 0, limit: 25, offset: 0 });
      if (url.includes('/recovery-staff-candidates') || url === '/api/job-cards/available-slots') {
        throw new Error(`Forbidden availability lookup for GENERAL_TASK: ${url}`);
      }
      if (method === 'GET' && url.startsWith('/api/staff?')) {
        staffCalls += 1;
        return json(staffList);
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchedBodies.push(body);
        return json({
          ...job,
          version: 4,
          assignedTo: 'staff-2',
          assignee: { id: 'staff-2', name: 'Mehmet Personel' },
          assignmentOffer: null,
        });
      }
      if (method === 'GET' && (url.split('?')[0] ?? url) === '/api/job-cards/job-1') {
        return json(
          patchedBodies.length > 0
            ? {
                ...job,
                version: 4,
                assignedTo: 'staff-2',
                assignee: { id: 'staff-2', name: 'Mehmet Personel' },
                assignmentOffer: null,
              }
            : job,
        );
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="job-1"
          user={managerUser}
          onBack={() => {}}
          onChanged={() => {}}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(staffCalls).toBe(1);
    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select).not.toBeNull();
    expect(fields.querySelector('[data-recovery-candidates-refresh="true"]')).toBeNull();
    expect(host.querySelector('.available-slots-notice')).toBeNull();
    expect(fields.querySelector('[data-recovery-conflict-note="true"]')).toBeNull();
    expect(fields.querySelector('[data-recovery-no-availability="true"]')).toBeNull();
    expect(fields.textContent).not.toContain('Takvim çakışması');
    expect(fields.textContent).toContain('Planlanmadı');

    expect(Array.from(select.querySelectorAll('option')).map((o) => ({
      value: o.value,
      text: o.textContent,
      disabled: o.disabled,
    }))).toEqual([
      { value: '', text: 'Personel seçin', disabled: false },
      { value: 'staff-2', text: 'Mehmet Personel', disabled: false },
    ]);

    // Invalid submit focuses legacy select and sets aria-invalid + aria-describedby
    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(select);
    expect(patchedBodies).toHaveLength(0);

    await act(async () => {
      selectValue(select, 'staff-2');
    });
    await settle();
    expect(select.getAttribute('aria-invalid')).toBe('false');
    expect(host.querySelector('[data-recovery-preview="REASSIGN_KEEP_TIME"]')?.textContent).toContain(
      'Mehmet Personel kişisine devredilecek.',
    );

    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(patchedBodies).toEqual([{ expectedVersion: 3, assignedTo: 'staff-2' }]);
    const feedback = host.querySelector('[data-job-detail-section="feedback"]');
    expect(feedback?.classList.contains('detail-feedback-confirmed')).toBe(true);
    expect(feedback?.textContent?.trim()).toBe('Sorumlu personel güncellendi.');
  });

  it('preserves listStaff -> PATCH flow with no candidate call and no availability claim for historical START_ONLY and unscheduled on-site jobs', async () => {
    const startOnlyJob = makeJob({
      type: 'PRODUCT_DELIVERY',
      status: 'NEW',
      scheduledAt: FUTURE_START,
      scheduledEndsAt: null,
      assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    const loadCandidatesFn = vi.fn();
    let staffAttempt = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/recovery-staff-candidates') || url === '/api/job-cards/available-slots') {
        throw new Error(`Forbidden availability lookup for START_ONLY: ${url}`);
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchedBodies.push(body);
        if (patchedBodies.length === 1) {
          return json({ error: 'Seçilen personelin bu saatte başka randevusu var.', code: 'CALENDAR_CONFLICT' }, 409);
        }
        return json({
          ...startOnlyJob,
          version: 4,
          assignedTo: 'staff-2',
          assignee: { id: 'staff-2', name: 'Mehmet Personel' },
          assignmentOffer: {
            ...makeOffer(),
            id: 'offer-2',
            state: 'OPEN',
            assignee: { id: 'staff-2', name: 'Mehmet Personel' },
            closedAt: null,
            closeReason: null,
            closeText: null,
            suggestedSolution: null,
          },
        });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const loadStaffFn = vi.fn(async () => {
      staffAttempt += 1;
      if (staffAttempt === 1) throw new Error('Staff listesi geçici hatası');
      return staffList;
    });
    const onCommitted = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={startOnlyJob}
          user={managerUser}
          onCommitted={onCommitted}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={loadStaffFn}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(loadCandidatesFn).not.toHaveBeenCalled();
    expect(loadStaffFn).toHaveBeenCalledTimes(1);
    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Personel listesi yüklenemedi.');

    const retryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    await act(async () => {
      retryBtn.click();
    });
    await settle();

    expect(loadStaffFn).toHaveBeenCalledTimes(2);
    expect(loadCandidatesFn).not.toHaveBeenCalled();
    expect(fields.querySelector('[data-recovery-candidates-refresh="true"]')).toBeNull();
    expect(host.querySelector('.available-slots-notice')).toBeNull();
    expect(fields.textContent).not.toContain('Takvim çakışması');

    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    await act(async () => {
      selectValue(select, 'staff-2');
    });
    await settle();

    // 409 CALENDAR_CONFLICT on PATCH preserves draft in legacy lane
    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    await act(async () => {
      form.requestSubmit();
    });
    await settle();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Seçilen personelin bu saatte başka randevusu var.',
    );
    expect(select.value).toBe('staff-2');

    // Retry submit succeeds with same PATCH shape and conditional offer receipt
    await act(async () => {
      form.requestSubmit();
    });
    await settle();

    expect(patchedBodies).toEqual([
      { expectedVersion: 3, assignedTo: 'staff-2' },
      { expectedVersion: 3, assignedTo: 'staff-2' },
    ]);
    expect(onCommitted).toHaveBeenCalledWith(
      'Sorumlu personel güncellendi. Mehmet Personel için yeni atama teklifi açıldı. Personelin yanıtı bekleniyor.',
    );
    expect(loadCandidatesFn).not.toHaveBeenCalled();

    // Unscheduled on-site SALES_MEETING (plannedIntervalShape === 'MISSING') also stays on legacy listStaff lane
    const unscheduledMeeting = makeJob({
      type: 'SALES_MEETING',
      engagementKind: 'CUSTOMER_VISIT',
      status: 'NEW',
      scheduledAt: null,
      scheduledEndsAt: null,
      assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
    });
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={unscheduledMeeting}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={loadStaffFn}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_KEEP_TIME"]')!.click();
    });
    await settle();
    expect(loadCandidatesFn).not.toHaveBeenCalled();
    expect(loadStaffFn).toHaveBeenCalledTimes(3);
  });

  it('clears rejected selection and restarts candidates at offset 0 on 409 CALENDAR_CONFLICT, keeps REASSIGN_AND_RESCHEDULE on listStaff + AvailableSlotsNotice', async () => {
    const job = makeJob();
    let candidateCall = 0;
    const requestedCandidateUrls: string[] = [];
    const patchedBodies: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        requestedCandidateUrls.push(url);
        candidateCall += 1;
        if (candidateCall === 1) {
          return json(
            makeCandidatePage([
              { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
              { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' },
            ]),
          );
        }
        return json(
          makeCandidatePage([
            { id: 'staff-2', name: 'Mehmet Personel', availability: 'CALENDAR_CONFLICT' },
            { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' },
          ]),
        );
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchedBodies.push(body);
        if (patchedBodies.length === 1) {
          return json({ error: 'Seçilen personelin bu saatte başka randevusu var.', code: 'CALENDAR_CONFLICT' }, 409);
        }
        return json({
          ...job,
          version: 4,
          assignedTo: 'staff-4',
          assignee: { id: 'staff-4', name: 'Zeynep Personel' },
          assignmentOffer: null,
        });
      }
      if (url === '/api/job-cards/available-slots') {
        return json({ slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }] });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const loadStaffFn = vi.fn().mockResolvedValue(staffList);
    const onCommitted = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={onCommitted}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={loadStaffFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(loadStaffFn).not.toHaveBeenCalled();

    let keepSelect = host.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    await act(async () => {
      selectValue(keepSelect, 'staff-2');
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    // 409 CALENDAR_CONFLICT keeps form & action, keeps conflict feedback, clears rejected selection, reloads offset 0
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Seçilen personelin bu saatte başka randevusu var.',
    );
    expect(host.querySelector('[data-recovery-submit="true"]')?.textContent).toContain('Personeli değiştir');
    keepSelect = host.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(keepSelect.value).toBe('');
    expect(requestedCandidateUrls).toEqual([
      '/api/job-cards/job-1/recovery-staff-candidates?limit=25&offset=0',
      '/api/job-cards/job-1/recovery-staff-candidates?limit=25&offset=0',
    ]);
    expect(
      Array.from(keepSelect.querySelectorAll('option')).map((o) => ({
        value: o.value,
        disabled: o.disabled,
      })),
    ).toEqual([
      { value: '', disabled: false },
      { value: 'staff-2', disabled: true },
      { value: 'staff-4', disabled: false },
    ]);

    // Submitting without choosing a new non-conflicting selection fails validation and focuses select
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    expect(patchedBodies).toHaveLength(1);
    expect(keepSelect.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(keepSelect);

    // Switch to REASSIGN_AND_RESCHEDULE -> still uses loadStaffFn + WheelDateTimeField + AvailableSlotsNotice
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await settle();
    expect(loadStaffFn).toHaveBeenCalledWith('active');
    expect(host.querySelector('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]')).not.toBeNull();

    // Switch back to REASSIGN_KEEP_TIME, select new non-conflicting candidate, and commit
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_KEEP_TIME"]')!.click();
    });
    await settle();
    keepSelect = host.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    await act(async () => {
      selectValue(keepSelect, 'staff-4');
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    expect(patchedBodies).toEqual([
      { expectedVersion: 3, assignedTo: 'staff-2' },
      { expectedVersion: 3, assignedTo: 'staff-4' },
    ]);
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });

  it('supports manual Adayları yenile after empty/only-conflicts, handles cross-page reorder, preserves AVAILABLE selection or clears, keeps keyboard focus and single status announcement', async () => {
    const job = makeJob();
    const page1ConflictItems: RecoveryStaffCandidate[] = Array.from({ length: 25 }, (_, i) => ({
      id: `conflict-${i + 1}`,
      name: `Çakışan Personel ${i + 1}`,
      availability: 'CALENDAR_CONFLICT',
    }));

    let resolveManualRefresh: ((res: RecoveryStaffCandidatesResponse) => void) | null = null;
    const requestedOffsets: Array<{ limit?: number; offset?: number }> = [];
    let step = 0;

    const loadCandidatesFn = vi.fn(async (_jobId: string, page?: { limit?: number; offset?: number }) => {
      requestedOffsets.push(page ?? {});
      step += 1;
      // 1: empty
      if (step === 1) return makeCandidatePage([], { limit: 25, offset: 0, hasMore: false });
      // 2: manual refresh -> only conflicts (no availability)
      if (step === 2) {
        return makeCandidatePage(
          [{ id: 'conflict-only', name: 'Bora Çakışan', availability: 'CALENDAR_CONFLICT' }],
          { limit: 25, offset: 0, hasMore: false },
        );
      }
      // 3: manual refresh -> page 1 all conflict with hasMore=true
      if (step === 3) return makeCandidatePage(page1ConflictItems, { limit: 25, offset: 0, hasMore: true });
      // 4: load more -> page 2 with staff-4 AVAILABLE
      if (step === 4) {
        return makeCandidatePage(
          [
            { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
            { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' },
          ],
          { limit: 25, offset: 25, hasMore: false },
        );
      }
      // 5: manual refresh (deferred) -> reordered page 1 where staff-4 stays AVAILABLE
      if (step === 5) {
        return new Promise<RecoveryStaffCandidatesResponse>((resolve) => {
          resolveManualRefresh = resolve;
        });
      }
      // 6: manual refresh -> staff-4 is now CALENDAR_CONFLICT, staff-2 is AVAILABLE
      return makeCandidatePage(
        [
          { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
          { id: 'staff-4', name: 'Zeynep Personel', availability: 'CALENDAR_CONFLICT' },
        ],
        { limit: 25, offset: 0, hasMore: false },
      );
    });

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    // Empty state still exposes Adayları yenile
    expect(fields.querySelector('[data-recovery-candidates-empty="true"]')).not.toBeNull();
    let refreshBtn = fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!;
    expect(refreshBtn).not.toBeNull();
    expect(refreshBtn.textContent?.trim()).toBe('Adayları yenile');
    expect(refreshBtn.classList.contains('secondary-button')).toBe(true);

    // Refresh from empty -> only-conflicts (Adayları yenile stays visible)
    await act(async () => {
      refreshBtn.focus();
      refreshBtn.click();
    });
    await settle();
    expect(fields.querySelector('[data-recovery-no-availability="true"]')).not.toBeNull();
    expect(document.activeElement).toBe(fields.querySelector('[data-recovery-candidates-refresh="true"]'));
    expect(fields.querySelectorAll('[role="status"]')).toHaveLength(1);

    // Refresh -> page 1 hasMore=true, then load page 2 and select staff-4
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!.click();
    });
    await settle();
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-more="true"]')!.click();
    });
    await settle();
    let select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select.querySelectorAll('option')).toHaveLength(28);
    await act(async () => {
      selectValue(select, 'staff-4');
    });
    await settle();
    expect(select.value).toBe('staff-4');

    // Focus Adayları yenile and trigger deferred refresh -> blocks submit and keeps focus on refresh button
    refreshBtn = fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!;
    await act(async () => {
      refreshBtn.focus();
      refreshBtn.click();
    });
    await settle();
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
    expect(refreshBtn.getAttribute('aria-disabled')).toBe('true');
    expect(refreshBtn.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(refreshBtn);

    // Resolve reordered page 1 where staff-4 moved to page 1 as AVAILABLE -> list replaced, selection preserved, focus kept, 1 status announcement
    await act(async () => {
      resolveManualRefresh!(
        makeCandidatePage(
          [
            { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' },
            { id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' },
          ],
          { limit: 25, offset: 0, hasMore: false },
        ),
      );
    });
    await settle();
    select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select.querySelectorAll('option')).toHaveLength(3);
    expect(select.value).toBe('staff-4');
    expect(fields.querySelector('[data-recovery-candidates-more="true"]')).toBeNull();
    expect(document.activeElement).toBe(fields.querySelector('[data-recovery-candidates-refresh="true"]'));
    const statusRegion = fields.querySelector('[data-recovery-candidates-status="true"]');
    expect(statusRegion?.getAttribute('role')).toBe('status');
    expect(statusRegion?.classList.contains('sr-only')).toBe(true);
    expect(statusRegion?.textContent).toContain('2 aday');
    expect(fields.querySelectorAll('[role="status"]')).toHaveLength(1);

    // Second manual refresh where staff-4 turns CALENDAR_CONFLICT -> clears selection
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!.click();
    });
    await settle();
    select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select.value).toBe('');
    expect(requestedOffsets).toEqual([
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
      { limit: 25, offset: 25 },
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
    ]);
  });

  it('invalidates pending load-more when Adayları yenile restarts at offset 0 so stale/failed/extra load-more responses cannot corrupt state', async () => {
    const job = makeJob();
    let resolveLoadMore: ((res: RecoveryStaffCandidatesResponse) => void) | null = null;
    let rejectLoadMore: ((err: unknown) => void) | null = null;
    let resolveRefresh: ((res: RecoveryStaffCandidatesResponse) => void) | null = null;
    let callNum = 0;

    const loadCandidatesFn = vi.fn(async (_jobId: string, page?: { limit?: number; offset?: number }) => {
      callNum += 1;
      // 1: initial page 1 with hasMore=true
      if (callNum === 1) {
        return makeCandidatePage(
          [{ id: 'conflict-1', name: 'Bora Çakışan', availability: 'CALENDAR_CONFLICT' }],
          { limit: 25, offset: 0, hasMore: true },
        );
      }
      // 2: first load-more (deferred, will return stale version AFTER refresh)
      if (callNum === 2 && page?.offset === 1) {
        return new Promise<RecoveryStaffCandidatesResponse>((resolve) => {
          resolveLoadMore = resolve;
        });
      }
      // 3: manual refresh while load-more in flight
      if (callNum === 3 && page?.offset === 0) {
        return new Promise<RecoveryStaffCandidatesResponse>((resolve) => {
          resolveRefresh = resolve;
        });
      }
      // 4: second load-more (will reject AFTER second refresh)
      if (callNum === 4 && page?.offset === 1) {
        return new Promise<RecoveryStaffCandidatesResponse>((_resolve, reject) => {
          rejectLoadMore = reject;
        });
      }
      // 5: second manual refresh
      return makeCandidatePage(
        [{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }],
        { limit: 25, offset: 0, hasMore: false },
      );
    });

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    // Start load-more (offset 1), then click Adayları yenile before it settles
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-more="true"]')!.click();
    });
    await settle();
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!.click();
    });
    await settle();

    // Older load-more resolves with stale jobVersion=99 AND extra items -> must be ignored!
    await act(async () => {
      resolveLoadMore!(
        makeCandidatePage(
          [{ id: 'stale-extra', name: 'Eski Sayfa', availability: 'AVAILABLE' }],
          { jobVersion: 99, offset: 1, hasMore: false },
        ),
      );
    });
    await settle();
    expect(host.querySelector('[data-recovery-submit-error="true"]')).toBeNull();
    // Only the blocked/stale footer reload is disallowed here; the explicit
    // UNKNOWN timing reload may still be offered as a secondary action.
    expect(
      Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
        .some((button) => button.textContent?.includes('En güncel bilgileri yükle')),
    ).toBe(false);

    // Refresh resolves with hasMore=true
    await act(async () => {
      resolveRefresh!(
        makeCandidatePage(
          [{ id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' }],
          { limit: 25, offset: 0, hasMore: true },
        ),
      );
    });
    await settle();
    let select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.value)).toEqual(['', 'staff-4']);

    // Start another load-more, then trigger another refresh, then reject the older load-more -> no loadMoreError
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-more="true"]')!.click();
    });
    await settle();
    await act(async () => {
      fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!.click();
    });
    await settle();
    await act(async () => {
      rejectLoadMore!(new Error('Eski sayfa hatası'));
    });
    await settle();

    select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.value)).toEqual(['', 'staff-2']);
    expect(fields.querySelector('[role="alert"]')).toBeNull();
  });

  it('offers retry without restoring stale candidates when 409-triggered reload or manual refresh fails', async () => {
    const job = makeJob();
    let candidateAttempt = 0;
    const loadCandidatesFn = vi.fn(async () => {
      candidateAttempt += 1;
      // 1: initial succeeds
      if (candidateAttempt === 1) {
        return makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }]);
      }
      // 2: manual refresh fails
      if (candidateAttempt === 2) {
        throw new Error('Yenileme geçici hatası');
      }
      // 3: retry after manual refresh failure succeeds
      if (candidateAttempt === 3) {
        return makeCandidatePage([{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }]);
      }
      // 4: 409-triggered reload fails
      if (candidateAttempt === 4) {
        throw new Error('409 sonrası yenileme hatası');
      }
      // 5: retry after 409 reload failure succeeds with new candidate
      return makeCandidatePage([
        { id: 'staff-2', name: 'Mehmet Personel', availability: 'CALENDAR_CONFLICT' },
        { id: 'staff-4', name: 'Zeynep Personel', availability: 'AVAILABLE' },
      ]);
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        if (body.assignedTo === 'staff-2') {
          return json({ error: 'Seçilen personelin bu saatte başka randevusu var.', code: 'CALENDAR_CONFLICT' }, 409);
        }
        return json({
          ...job,
          version: 4,
          assignedTo: 'staff-4',
          assignee: { id: 'staff-4', name: 'Zeynep Personel' },
          assignmentOffer: null,
        });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onCommitted = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={onCommitted}
          onActionStart={vi.fn()}
          onRefresh={vi.fn().mockResolvedValue(true)}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          loadCandidatesFn={loadCandidatesFn}
        />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const fields = host.querySelector('[data-recovery-fields="REASSIGN_KEEP_TIME"]')!;
    // Select staff-2, then manual refresh fails -> must NOT restore stale candidates, offers Tekrar dene, moves focus to retry
    await act(async () => {
      selectValue(fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!, 'staff-2');
    });
    await settle();
    const refreshBtn = fields.querySelector<HTMLButtonElement>('[data-recovery-candidates-refresh="true"]')!;
    await act(async () => {
      refreshBtn.focus();
      refreshBtn.click();
    });
    await settle();

    expect(fields.querySelector('select[name="assignedTo"]')).toBeNull();
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Personel adayları yüklenemedi.');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);
    let retryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    expect(retryBtn).toBeDefined();
    expect(document.activeElement).toBe(retryBtn);

    // Retry manual refresh -> succeeds and returns focus to Adayları yenile
    await act(async () => {
      retryBtn.click();
    });
    await settle();
    expect(document.activeElement).toBe(fields.querySelector('[data-recovery-candidates-refresh="true"]'));

    // Select staff-2 and submit -> 409 -> auto-reload fails -> must NOT restore stale candidates, keeps 409 alert, offers retry
    await act(async () => {
      selectValue(fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!, 'staff-2');
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain(
      'Seçilen personelin bu saatte başka randevusu var.',
    );
    expect(fields.querySelector('select[name="assignedTo"]')).toBeNull();
    expect(fields.querySelector('[role="alert"]')?.textContent).toContain('Personel adayları yüklenemedi.');
    expect(host.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')?.disabled).toBe(true);

    // Retry 409 reload -> succeeds with fresh list and empty selection, then pick staff-4 and commit
    retryBtn = Array.from(fields.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Tekrar dene'),
    )!;
    await act(async () => {
      retryBtn.click();
    });
    await settle();

    const select = fields.querySelector<HTMLSelectElement>('select[name="assignedTo"]')!;
    expect(select.value).toBe('');
    await act(async () => {
      selectValue(select, 'staff-4');
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });
});
