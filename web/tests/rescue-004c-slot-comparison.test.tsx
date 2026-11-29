/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AvailableSlot, AssignmentOffer, JobCard } from '../src/jobs/jobs-api';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import {
  deriveStaffSlotComparisonRowState,
  StaffSlotComparison,
} from '../src/jobs/StaffSlotComparison';
import { isoInstantToLocalDateTime, localDateTimeToIso } from '../src/jobs/scheduling';
import type { AvailableSlotSearchResult } from '../src/jobs/useAvailableSlotSearch';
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
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

function makeStaffMember(id: string, name: string, isActive = true): StaffMember {
  return {
    id: `profile-${id}`,
    version: 1,
    user: {
      id,
      organizationId: 'org-1',
      name,
      email: `${id}@servora.local`,
      role: 'STAFF',
      mustChangePassword: false,
      isActive,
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
  };
}

const staffList: StaffMember[] = [
  makeStaffMember('staff-1', 'Ayşe Personel', true),
  makeStaffMember('staff-2', 'Deniz Personel', true),
  makeStaffMember('staff-3', 'Kerem Personel', true),
  makeStaffMember('staff-inactive', 'Pasif Personel', false),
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
    title: 'Özel Dent Klinik Ürün Teslimi',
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
    version: 4,
    followUpContext: null,
    followUpProposal: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function setSelectValue(select: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

describe('RESCUE-004/C StaffSlotComparison pure state & rendering', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  it('derives independent loading, empty, error, unavailable, stale, and ready row states', () => {
    const scope = {
      type: 'PRODUCT_DELIVERY' as const,
      customerId: 'cust-1',
      assignedTo: 'staff-1',
      jobCardId: 'job-1',
      jobVersion: 4,
      scheduledAt: FUTURE_START,
    };
    const fullScope = {
      ...scope,
      scheduledStartLocal: isoInstantToLocalDateTime(FUTURE_START),
    };
    const baseResult: AvailableSlotSearchResult = {
      slots: [],
      searching: false,
      searched: true,
      error: null,
      featureDisabled: false,
      anchor: fullScope,
      resolvedScope: fullScope,
    };

    expect(deriveStaffSlotComparisonRowState({ ...baseResult, searching: true }, scope)).toEqual({
      kind: 'loading',
    });
    expect(deriveStaffSlotComparisonRowState({ ...baseResult, featureDisabled: true, error: new Error('404') }, scope)).toEqual({
      kind: 'unavailable',
    });
    expect(deriveStaffSlotComparisonRowState({ ...baseResult, error: new Error('500') }, scope)).toEqual({
      kind: 'error',
    });
    expect(deriveStaffSlotComparisonRowState(baseResult, scope)).toEqual({ kind: 'empty' });

    const earliest: AvailableSlot = {
      startsAt: '2026-11-30T12:00:00.000Z',
      endsAt: '2026-11-30T13:00:00.000Z',
    };
    expect(deriveStaffSlotComparisonRowState({ ...baseResult, slots: [earliest] }, scope)).toEqual({
      kind: 'ready',
      earliestSlot: earliest,
    });

    // Stale assignee, time, jobCardId, or jobVersion must never render as ready/available
    expect(
      deriveStaffSlotComparisonRowState(
        {
          ...baseResult,
          slots: [earliest],
          resolvedScope: { ...fullScope, assignedTo: 'staff-other' },
        },
        scope,
      ),
    ).toEqual({ kind: 'stale' });
    expect(
      deriveStaffSlotComparisonRowState(
        {
          ...baseResult,
          slots: [earliest],
          resolvedScope: { ...fullScope, scheduledAt: '2026-12-01T10:00:00.000Z' },
        },
        scope,
      ),
    ).toEqual({ kind: 'stale' });
    expect(
      deriveStaffSlotComparisonRowState(
        {
          ...baseResult,
          slots: [earliest],
          resolvedScope: { ...fullScope, jobVersion: 3 },
        },
        scope,
      ),
    ).toEqual({ kind: 'stale' });
  });

  it('renders no workload/risk/ranking claims and formats earliest slot using shared clock', async () => {
    const anchorLocal = isoInstantToLocalDateTime(FUTURE_START);
    const anchorIso = localDateTimeToIso(anchorLocal);
    const currentScope = {
      type: 'PRODUCT_DELIVERY' as const,
      customerId: 'cust-1',
      assignedTo: 'staff-1',
      jobCardId: 'job-1',
      jobVersion: 4,
      scheduledStartLocal: anchorLocal,
      scheduledAt: anchorIso,
    };
    const selectedScope = { ...currentScope, assignedTo: 'staff-2' };

    await act(async () => {
      root.render(
        <StaffSlotComparison
          anchorLocal={anchorLocal}
          anchorIso={anchorIso}
          expectedScope={{
            type: 'PRODUCT_DELIVERY',
            customerId: 'cust-1',
            jobCardId: 'job-1',
            jobVersion: 4,
            scheduledAt: anchorIso,
          }}
          currentStaff={{
            id: 'staff-1',
            name: 'Ayşe Personel',
            result: {
              slots: [],
              searching: false,
              searched: true,
              error: new Error('Sunucu hatası'),
              featureDisabled: false,
              anchor: currentScope,
              resolvedScope: currentScope,
            },
          }}
          selectedStaff={{
            id: 'staff-2',
            name: 'Deniz Personel',
            result: {
              slots: [
                { startsAt: '2026-11-30T12:00:00.000Z', endsAt: '2026-11-30T13:00:00.000Z' },
                { startsAt: '2026-11-30T14:00:00.000Z', endsAt: '2026-11-30T15:00:00.000Z' },
              ],
              searching: false,
              searched: true,
              error: null,
              featureDisabled: false,
              anchor: selectedScope,
              resolvedScope: selectedScope,
            },
          }}
        />,
      );
    });

    const comparisonRoot = host.querySelector('[data-recovery-slot-comparison="true"]')!;
    const currentRow = host.querySelector('[data-slot-comparison-role="current"]')!;
    const selectedRow = host.querySelector('[data-slot-comparison-role="selected"]')!;
    const statusRegion = host.querySelector('[data-slot-comparison-status="true"]')!;
    expect(comparisonRoot.classList.contains('field-group')).toBe(true);
    expect(host.querySelector('dl.job-row-facts')).not.toBeNull();
    expect(host.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0);
    expect(currentRow.getAttribute('data-slot-comparison-state')).toBe('error');
    expect(currentRow.textContent).toContain('Yüklenemedi');
    expect(currentRow.textContent).not.toContain('En erken öneri');
    expect(selectedRow.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(selectedRow.querySelector('time')?.getAttribute('dateTime')).toBe('2026-11-30T12:00:00.000Z');
    expect(selectedRow.textContent).not.toContain('En erken öneri');
    expect(statusRegion.getAttribute('role')).toBe('status');
    expect(statusRegion.textContent).toContain('Seçilen personel Deniz Personel: en erken');
    expect(statusRegion.textContent).toContain('uygun saatler yüklenemedi');
    expect(host.querySelectorAll('button')).toHaveLength(0);
    expect(host.querySelectorAll('.surface-flat, .detail-summary')).toHaveLength(0);
  });

  it('keeps the role="status" live region stably mounted while loading and announces once settled', async () => {
    const anchorLocal = isoInstantToLocalDateTime(FUTURE_START);
    const anchorIso = localDateTimeToIso(anchorLocal);
    const currentScope = {
      type: 'PRODUCT_DELIVERY' as const,
      customerId: 'cust-1',
      assignedTo: 'staff-1',
      jobCardId: 'job-1',
      jobVersion: 4,
      scheduledStartLocal: anchorLocal,
      scheduledAt: anchorIso,
    };
    const selectedScope = { ...currentScope, assignedTo: 'staff-2' };

    await act(async () => {
      root.render(
        <StaffSlotComparison
          anchorLocal={anchorLocal}
          anchorIso={anchorIso}
          expectedScope={{
            type: 'PRODUCT_DELIVERY',
            customerId: 'cust-1',
            jobCardId: 'job-1',
            jobVersion: 4,
            scheduledAt: anchorIso,
          }}
          currentStaff={{
            id: 'staff-1',
            name: 'Ayşe Personel',
            result: {
              slots: [],
              searching: true,
              searched: false,
              error: null,
              featureDisabled: false,
              anchor: currentScope,
              resolvedScope: null,
            },
          }}
          selectedStaff={{
            id: 'staff-2',
            name: 'Deniz Personel',
            result: {
              slots: [],
              searching: true,
              searched: false,
              error: null,
              featureDisabled: false,
              anchor: selectedScope,
              resolvedScope: null,
            },
          }}
        />,
      );
    });

    const statusNode = host.querySelector('[data-slot-comparison-status="true"]')!;
    expect(statusNode.getAttribute('role')).toBe('status');
    expect(statusNode.textContent).toBe('');

    await act(async () => {
      root.render(
        <StaffSlotComparison
          anchorLocal={anchorLocal}
          anchorIso={anchorIso}
          expectedScope={{
            type: 'PRODUCT_DELIVERY',
            customerId: 'cust-1',
            jobCardId: 'job-1',
            jobVersion: 4,
            scheduledAt: anchorIso,
          }}
          currentStaff={{
            id: 'staff-1',
            name: 'Ayşe Personel',
            result: {
              slots: [{ startsAt: '2026-12-01T09:00:00.000Z', endsAt: '2026-12-01T10:00:00.000Z' }],
              searching: false,
              searched: true,
              error: null,
              featureDisabled: false,
              anchor: currentScope,
              resolvedScope: currentScope,
            },
          }}
          selectedStaff={{
            id: 'staff-2',
            name: 'Deniz Personel',
            result: {
              slots: [],
              searching: false,
              searched: true,
              error: null,
              featureDisabled: false,
              anchor: selectedScope,
              resolvedScope: selectedScope,
            },
          }}
        />,
      );
    });

    expect(host.querySelector('[data-slot-comparison-status="true"]')).toBe(statusNode);
    expect(statusNode.textContent).toContain('Mevcut sorumlu Ayşe Personel: en erken');
    expect(statusNode.textContent).toContain('Seçilen personel Deniz Personel: uygun saat bulunamadı');
  });
});

describe('RESCUE-004/C ManagerRecoveryDrawer comparison integration', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('activates only with eligible active replacement Staff + valid schedule, shares anchor across chip selection, avoids duplicate current-staff request, and preserves PATCH', async () => {
    const job = makeJob();
    const slotRequests: Array<{ assignedTo: string; scheduledAt: string; type: string; customerId: string; jobCardId: string | null }> = [];
    const patchRequests: Array<Record<string, unknown>> = [];
    const onCommitted = vi.fn().mockResolvedValue(undefined);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        return json({
          jobCardId: 'job-1',
          jobVersion: 4,
          scheduledAt: FUTURE_START,
          scheduledEndsAt: FUTURE_END,
          items: [{ id: 'staff-2', name: 'Deniz Personel', availability: 'AVAILABLE' }],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (method === 'POST' && url === '/api/job-cards/available-slots') {
        const body = JSON.parse(String(init?.body)) as (typeof slotRequests)[number];
        slotRequests.push(body);
        if (body.assignedTo === 'staff-1') {
          return json({
            slots: [{ startsAt: '2026-12-01T09:00:00.000Z', endsAt: '2026-12-01T10:00:00.000Z' }],
          });
        }
        if (body.assignedTo === 'staff-2') {
          return json({
            slots: [
              { startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' },
              { startsAt: '2026-11-30T15:00:00.000Z', endsAt: '2026-11-30T16:00:00.000Z' },
            ],
          });
        }
        return json({
          slots: [{ startsAt: '2026-11-30T16:00:00.000Z', endsAt: '2026-11-30T17:00:00.000Z' }],
        });
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchRequests.push(body);
        return json({
          ...job,
          version: 5,
          assignedTo: String(body.assignedTo),
          assignee: { id: String(body.assignedTo), name: 'Kerem Personel' },
          scheduledAt: String(body.scheduledAt),
          assignmentOffer: makeOffer({ id: 'offer-2', state: 'OPEN', assignee: { id: String(body.assignedTo), name: 'Kerem Personel' } }),
        });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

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
        />,
      );
    });
    await flushMicrotasks();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await flushMicrotasks();

    // Switch to REASSIGN_AND_RESCHEDULE: no replacement selected yet -> comparison hidden & 0 slot requests
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(300); });
    await flushMicrotasks();

    expect(host.querySelector('[data-recovery-slot-comparison="true"]')).toBeNull();
    expect(slotRequests).toHaveLength(0);

    // Inactive and current Staff are excluded from select options
    const staffSelect = host.querySelector<HTMLSelectElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]',
    )!;
    const optionValues = Array.from(staffSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(['', 'staff-2', 'staff-3']);

    // Select staff-2 -> both staff-2 and staff-1 query ONCE with the exact same anchor
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await flushMicrotasks();
    expect(host.querySelector('[data-recovery-slot-comparison="true"]')).not.toBeNull();
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('loading');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('loading');

    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    const expectedAnchorIso = localDateTimeToIso(isoInstantToLocalDateTime(FUTURE_START));
    expect(slotRequests).toHaveLength(2);
    expect(slotRequests).toEqual(
      expect.arrayContaining([
        {
          type: 'PRODUCT_DELIVERY',
          customerId: 'cust-1',
          assignedTo: 'staff-2',
          scheduledAt: expectedAnchorIso,
          jobCardId: 'job-1',
        },
        {
          type: 'PRODUCT_DELIVERY',
          customerId: 'cust-1',
          assignedTo: 'staff-1',
          scheduledAt: expectedAnchorIso,
          jobCardId: 'job-1',
        },
      ]),
    );
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');

    // Selecting the second slot chip (15:00Z) in AvailableSlotsNotice updates transferLocal
    // WITHOUT re-querying either Staff and keeps both on the original anchor!
    const slotButtons = host.querySelectorAll<HTMLButtonElement>('[data-available-slot]');
    expect(slotButtons).toHaveLength(2);
    await act(async () => { slotButtons[1]!.click(); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(300); });
    await flushMicrotasks();

    expect(slotRequests).toHaveLength(2);
    expect(
      host.querySelector<HTMLInputElement>('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]')?.value,
    ).toBe(isoInstantToLocalDateTime('2026-11-30T15:00:00.000Z'));

    // Switching transferStaffId from staff-2 to staff-3 after chip selection updates anchor to 15:00Z
    // and fires 1 request for staff-3 + 1 for staff-1 on the new matching anchor.
    await act(async () => { setSelectValue(staffSelect, 'staff-3'); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(slotRequests).toHaveLength(4);
    expect(slotRequests.slice(2)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignedTo: 'staff-3', scheduledAt: '2026-11-30T15:00:00.000Z' }),
        expect.objectContaining({ assignedTo: 'staff-1', scheduledAt: '2026-11-30T15:00:00.000Z' }),
      ]),
    );

    // Switching staff back to staff-2 on the SAME anchor (15:00Z) must NOT send a duplicate request for staff-1!
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(slotRequests).toHaveLength(5);
    expect(slotRequests[4]).toMatchObject({ assignedTo: 'staff-2', scheduledAt: '2026-11-30T15:00:00.000Z' });

    // Clearing schedule input hides comparison and fires 0 requests
    const timeInput = host.querySelector<HTMLInputElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]',
    )!;
    await act(async () => { setInputValue(timeInput, ''); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(300); });
    expect(host.querySelector('[data-recovery-slot-comparison="true"]')).toBeNull();
    expect(slotRequests).toHaveLength(5);

    // Restoring valid future time and picking staff-3 submits atomic PATCH cleanly
    await act(async () => { setSelectValue(staffSelect, 'staff-3'); });
    await act(async () => { setInputValue(timeInput, '2026-12-01T11:00'); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    expect(patchRequests).toHaveLength(0);
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await flushMicrotasks();

    expect(patchRequests).toHaveLength(1);
    expect(patchRequests[0]).toEqual({
      expectedVersion: 4,
      assignedTo: 'staff-3',
      scheduledAt: localDateTimeToIso('2026-12-01T11:00'),
    });
    expect(onCommitted).toHaveBeenCalledTimes(1);
  });

  it('handles independent empty/error/unavailable states and discards stale assignee, time, and job responses', async () => {
    const job = makeJob();
    let resolveSlowStaff2: ((res: Response) => void) | undefined;
    let resolveSlowStaff1Time1: ((res: Response) => void) | undefined;
    let mode: 'stale-assignee' | 'stale-time' | 'independent-errors' = 'stale-assignee';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        return json({
          jobCardId: 'job-1',
          jobVersion: 4,
          scheduledAt: FUTURE_START,
          scheduledEndsAt: FUTURE_END,
          items: [],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (method === 'POST' && url === '/api/job-cards/available-slots') {
        const body = JSON.parse(String(init?.body)) as { assignedTo: string; scheduledAt: string };
        if (mode === 'stale-assignee') {
          if (body.assignedTo === 'staff-2') {
            return new Promise<Response>((resolve) => { resolveSlowStaff2 = resolve; });
          }
          if (body.assignedTo === 'staff-3') {
            return json({ slots: [] });
          }
          return json({ slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }] });
        }
        if (mode === 'stale-time') {
          if (body.assignedTo === 'staff-1' && body.scheduledAt === FUTURE_START) {
            return new Promise<Response>((resolve) => { resolveSlowStaff1Time1 = resolve; });
          }
          return json({ slots: [{ startsAt: '2026-12-02T09:00:00.000Z', endsAt: '2026-12-02T10:00:00.000Z' }] });
        }
        if (body.assignedTo === 'staff-1') {
          return json({ code: 'NOT_FOUND', error: 'Bulunamadı' }, 404);
        }
        return json({ code: 'INTERNAL_ERROR', error: 'Sunucu hatası' }, 500);
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const renderWithJob = async (currentJob: JobCard) => {
      await act(async () => {
        root.render(
          <ManagerRecoverySection
            job={currentJob}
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
      await flushMicrotasks();
    };

    await renderWithJob(job);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();

    const staffSelect = host.querySelector<HTMLSelectElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]',
    )!;
    // 1) Stale assignee response: staff-2 starts in-flight, user switches to staff-3 before staff-2 settles
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    await act(async () => { setSelectValue(staffSelect, 'staff-3'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    // Now resolve the stale staff-2 promise with a slot -> must NOT overwrite staff-3's empty result!
    await act(async () => {
      resolveSlowStaff2?.(json({
        slots: [{ startsAt: '2026-11-30T11:30:00.000Z', endsAt: '2026-11-30T12:30:00.000Z' }],
      }));
    });
    await flushMicrotasks();

    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('empty');
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');

    // 2) Stale time response: staff-1 request for FUTURE_START stays in-flight while user moves time to 2026-12-01T14:00
    mode = 'stale-time';
    const timeInput = host.querySelector<HTMLInputElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]',
    )!;
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await act(async () => { setInputValue(timeInput, isoInstantToLocalDateTime(FUTURE_START)); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    await act(async () => { setInputValue(timeInput, '2026-12-01T14:00'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    await act(async () => {
      resolveSlowStaff1Time1?.(json({
        slots: [{ startsAt: '2026-11-30T10:30:00.000Z', endsAt: '2026-11-30T11:30:00.000Z' }],
      }));
    });
    await flushMicrotasks();
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.textContent).not.toContain('30 Kas');

    // 3) Independent unavailable (404 NOT_FOUND) vs error (500)
    mode = 'independent-errors';
    await act(async () => { setInputValue(timeInput, '2026-12-01T16:00'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('unavailable');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('error');

    // 4) Stale job update (version 4 -> 5): comparison hides and never shows stale availability
    await renderWithJob({ ...job, version: 5 });
    expect(host.querySelector('[data-recovery-slot-comparison="true"]')).toBeNull();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('İş başka bir işlemle güncellendi.');
  });
});
