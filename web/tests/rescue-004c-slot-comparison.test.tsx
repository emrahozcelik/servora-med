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
    expect(
      deriveStaffSlotComparisonRowState(
        {
          ...baseResult,
          slots: [earliest],
          resolvedScope: { ...fullScope, jobVersion: null },
        },
        scope,
      ),
    ).toEqual({ kind: 'stale' });
    expect(
      deriveStaffSlotComparisonRowState(
        {
          ...baseResult,
          slots: [earliest],
          versionConflict: true,
        },
        scope,
      ),
    ).toEqual({ kind: 'stale' });
    expect(
      deriveStaffSlotComparisonRowState(
        { ...baseResult, slots: [earliest] },
        { ...scope, jobVersion: 0 },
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
    const anchorNote = host.querySelector('[data-slot-comparison-anchor="true"]')!;
    expect(comparisonRoot.classList.contains('field-group')).toBe(true);
    expect(host.querySelector('dl.job-row-facts')).not.toBeNull();
    expect(host.querySelectorAll('h1, h2, h3, h4, h5, h6')).toHaveLength(0);
    expect(anchorNote.textContent).toContain('En erken uygun saat önerisi');
    expect(anchorNote.textContent).not.toContain('En erken uygun saat (');
    expect(currentRow.getAttribute('data-slot-comparison-state')).toBe('error');
    expect(currentRow.textContent).toContain('Yüklenemedi');
    expect(currentRow.textContent).not.toContain('En erken öneri');
    expect(selectedRow.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(selectedRow.querySelector('time')?.getAttribute('dateTime')).toBe('2026-11-30T12:00:00.000Z');
    expect(selectedRow.textContent).not.toContain('En erken öneri');
    expect(statusRegion.getAttribute('role')).toBe('status');
    expect(statusRegion.textContent).toContain('Seçilen personel Deniz Personel: en erken öneri');
    expect(statusRegion.textContent).toContain('uygun saat önerileri yüklenemedi');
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
              slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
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
    expect(host.querySelector('[data-slot-comparison-chip="empty"]')?.textContent?.trim()).toBe(
      'Uygun saat önerisi bulunamadı',
    );
    expect(statusNode.textContent).toContain('Mevcut sorumlu Ayşe Personel: en erken öneri');
    expect(statusNode.textContent).toContain('Seçilen personel Deniz Personel: uygun saat önerisi bulunamadı');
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
    const slotRequests: Array<{
      assignedTo: string;
      scheduledAt: string;
      type: string;
      customerId: string;
      jobCardId: string | null;
      expectedJobVersion?: number;
    }> = [];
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
        const versionPayload = body.expectedJobVersion !== undefined
          ? { jobVersion: body.expectedJobVersion }
          : {};
        if (body.assignedTo === 'staff-1') {
          return json({
            slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
            ...versionPayload,
          });
        }
        if (body.assignedTo === 'staff-2') {
          return json({
            slots: [
              { startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' },
              { startsAt: '2026-11-30T15:00:00.000Z', endsAt: '2026-11-30T16:00:00.000Z' },
            ],
            ...versionPayload,
          });
        }
        return json({
          slots: [{ startsAt: '2026-11-30T16:00:00.000Z', endsAt: '2026-11-30T17:00:00.000Z' }],
          ...versionPayload,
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
          expectedJobVersion: 4,
        },
        {
          type: 'PRODUCT_DELIVERY',
          customerId: 'cust-1',
          assignedTo: 'staff-1',
          scheduledAt: expectedAnchorIso,
          jobCardId: 'job-1',
          expectedJobVersion: 4,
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

  it('keeps the server-confirmed shared anchor and issues no new current lookup after choosing a returned slot', async () => {
    const job = makeJob();
    const slotRequests: Array<{ assignedTo: string; scheduledAt: string; expectedJobVersion?: number }> = [];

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
        const body = JSON.parse(String(init?.body)) as {
          assignedTo: string;
          scheduledAt: string;
          expectedJobVersion?: number;
        };
        slotRequests.push(body);
        const receipt = body.expectedJobVersion !== undefined
          ? { jobVersion: body.expectedJobVersion }
          : {};
        if (body.assignedTo === 'staff-2') {
          return json({
            slots: [
              { startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' },
              { startsAt: '2026-11-30T15:00:00.000Z', endsAt: '2026-11-30T16:00:00.000Z' },
            ],
            ...receipt,
          });
        }
        return json({
          slots: [{ startsAt: '2026-11-30T12:00:00.000Z', endsAt: '2026-11-30T13:00:00.000Z' }],
          ...receipt,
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
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    const originalAnchorIso = localDateTimeToIso(isoInstantToLocalDateTime(FUTURE_START));
    expect(slotRequests).toHaveLength(2);
    expect(slotRequests).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignedTo: 'staff-2', scheduledAt: originalAnchorIso, expectedJobVersion: 4 }),
        expect.objectContaining({ assignedTo: 'staff-1', scheduledAt: originalAnchorIso, expectedJobVersion: 4 }),
      ]),
    );
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');

    const anchorNode = host.querySelector('[data-slot-comparison-anchor="true"] time')!;
    expect(anchorNode.getAttribute('dateTime')).toBe(originalAnchorIso);

    // Choosing the earliest returned slot (13:00Z, not the requested anchor) must
    // preserve the verified shared anchor: no re-query for either Staff.
    const slotButtons = host.querySelectorAll<HTMLButtonElement>('[data-available-slot]');
    expect(slotButtons).toHaveLength(2);
    await act(async () => { slotButtons[0]!.click(); });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(300); });
    await flushMicrotasks();

    expect(slotRequests).toHaveLength(2);
    expect(host.querySelector('[data-slot-comparison-anchor="true"] time')?.getAttribute('dateTime')).toBe(originalAnchorIso);
    expect(
      host.querySelector<HTMLInputElement>('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]')?.value,
    ).toBe(isoInstantToLocalDateTime('2026-11-30T13:00:00.000Z'));
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-status="true"]')?.textContent).toContain('en erken öneri');
    expect(host.querySelector('[data-slot-comparison-status="true"]')?.textContent).not.toContain('eşleşmiyor');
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
        const body = JSON.parse(String(init?.body)) as {
          assignedTo: string;
          scheduledAt: string;
          expectedJobVersion?: number;
        };
        const versionPayload = body.expectedJobVersion !== undefined
          ? { jobVersion: body.expectedJobVersion }
          : {};
        if (mode === 'stale-assignee') {
          if (body.assignedTo === 'staff-2') {
            return new Promise<Response>((resolve) => { resolveSlowStaff2 = resolve; });
          }
          if (body.assignedTo === 'staff-3') {
            return json({ slots: [], ...versionPayload });
          }
          return json({
            slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
            ...versionPayload,
          });
        }
        if (mode === 'stale-time') {
          if (body.assignedTo === 'staff-1' && body.scheduledAt === FUTURE_START) {
            return new Promise<Response>((resolve) => { resolveSlowStaff1Time1 = resolve; });
          }
          return json({
            slots: [{ startsAt: '2026-12-01T14:30:00.000Z', endsAt: '2026-12-01T15:30:00.000Z' }],
            ...versionPayload,
          });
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
        jobVersion: 4,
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
        jobVersion: 4,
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
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
  });

  it('invalidates both comparison sides and selectable suggestions on mixed-version race (both arrival orders) and recovers via shared reload', async () => {
    let currentJob = makeJob({ version: 4 });
    let phase: 'order1-ready-then-conflict' | 'order2-conflict-then-late-ready' | 'recovered-v5' =
      'order1-ready-then-conflict';
    let resolveCurrentOrder1: ((res: Response) => void) | undefined;
    let resolveSelectedOrder2: ((res: Response) => void) | undefined;
    const slotRequests: Array<{ assignedTo: string; expectedJobVersion?: number }> = [];
    const patchRequests: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        return json({
          jobCardId: 'job-1',
          jobVersion: currentJob.version,
          scheduledAt: FUTURE_START,
          scheduledEndsAt: FUTURE_END,
          items: [],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (method === 'POST' && url === '/api/job-cards/available-slots') {
        const body = JSON.parse(String(init?.body)) as { assignedTo: string; expectedJobVersion?: number };
        slotRequests.push(body);
        if (phase === 'order1-ready-then-conflict') {
          if (body.assignedTo === 'staff-2') {
            return json({
              slots: [{ startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' }],
              jobVersion: 4,
            });
          }
          return new Promise<Response>((resolve) => { resolveCurrentOrder1 = resolve; });
        }
        if (phase === 'order2-conflict-then-late-ready') {
          if (body.assignedTo === 'staff-1') {
            return json({ code: 'VERSION_CONFLICT', error: 'JobCard güncellendi.' }, 409);
          }
          return new Promise<Response>((resolve) => { resolveSelectedOrder2 = resolve; });
        }
        return json({
          slots: [{ startsAt: '2026-11-30T14:00:00.000Z', endsAt: '2026-11-30T15:00:00.000Z' }],
          jobVersion: currentJob.version,
        });
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchRequests.push(body);
        return json({ ...currentJob, version: 6, assignedTo: String(body.assignedTo) });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const drawSection = (jobProp: JobCard, onRefresh: () => Promise<boolean>) => {
      root.render(
        <ManagerRecoverySection
          job={jobProp}
          user={managerUser}
          onCommitted={vi.fn().mockResolvedValue(undefined)}
          onActionStart={vi.fn()}
          onRefresh={onRefresh}
          onUnknownOutcome={vi.fn()}
          onReassigned={vi.fn()}
          onChanged={vi.fn()}
          loadStaffFn={vi.fn().mockResolvedValue(staffList)}
        />,
      );
    };
    const renderSection = async (jobProp: JobCard, onRefresh: () => Promise<boolean>) => {
      await act(async () => { drawSection(jobProp, onRefresh); });
      await flushMicrotasks();
    };

    let order1RefreshCount = 0;
    const onRefreshOrder1 = vi.fn(async () => {
      order1RefreshCount += 1;
      // The opening read must not silently advance the record; only the
      // explicit conflict reload models a server-side advancement.
      if (order1RefreshCount > 1) {
        currentJob = makeJob({ version: 5 });
        phase = 'recovered-v5';
        drawSection(currentJob, onRefreshOrder1);
      }
      return true;
    });

    // Arrival order 1: selected returns 200 { slots, jobVersion: 4 } first, then current returns 409 VERSION_CONFLICT.
    await renderSection(currentJob, onRefreshOrder1);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();

    const staffSelect = () => host.querySelector<HTMLSelectElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]',
    )!;
    await act(async () => { setSelectValue(staffSelect(), 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    const statusNode = host.querySelector('[data-slot-comparison-status="true"]')!;
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('loading');
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(1);

    await act(async () => {
      resolveCurrentOrder1?.(json({ code: 'VERSION_CONFLICT', error: 'JobCard güncellendi.' }, 409));
    });
    await flushMicrotasks();

    expect(host.querySelector('[data-slot-comparison-status="true"]')).toBe(statusNode);
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(statusNode.textContent).toContain('öneri sonucu güncel seçimle eşleşmiyor');
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(0);
    expect(host.querySelector<HTMLFieldSetElement>('.manager-recovery-fieldset')?.disabled).toBe(true);
    expect(host.querySelector('[data-recovery-submit="true"]')).toBeNull();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
    expect(patchRequests).toHaveLength(0);

    const recoveryForm = host.querySelector('[data-manager-recovery-form="true"]');
    const reloadBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
      .find((btn) => btn.textContent?.includes('En güncel bilgileri yükle'))!;
    expect(reloadBtn).toBeDefined();
    await act(async () => { reloadBtn.click(); });
    await flushMicrotasks();
    expect(onRefreshOrder1).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBe(recoveryForm);
    expect(staffSelect().value).toBe('staff-2');
    expect(host.querySelector('[data-recovery-adopted="true"]')).not.toBeNull();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    expect(slotRequests.slice(-2)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ assignedTo: 'staff-2', expectedJobVersion: 5 }),
        expect.objectContaining({ assignedTo: 'staff-1', expectedJobVersion: 5 }),
      ]),
    );
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('ready');

    const timeInput = host.querySelector<HTMLInputElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]',
    )!;
    await act(async () => { setInputValue(timeInput, '2026-12-01T11:00'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await flushMicrotasks();
    expect(patchRequests).toHaveLength(1);
    expect(patchRequests[0]?.expectedVersion).toBe(5);

    // Arrival order 2: current returns 409 VERSION_CONFLICT first, then selected's late v4 200 arrives and is discarded.
    currentJob = makeJob({ version: 4 });
    phase = 'order2-conflict-then-late-ready';
    const onRefreshOrder2 = vi.fn().mockResolvedValue(true);
    await renderSection(currentJob, onRefreshOrder2);
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => { setSelectValue(staffSelect(), 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');

    await act(async () => {
      resolveSelectedOrder2?.(json({
        slots: [{ startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' }],
        jobVersion: 4,
      }));
    });
    await flushMicrotasks();

    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(0);
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
    expect(patchRequests).toHaveLength(1);
  });

  it('invalidates both rows for absent/wrong receipts on either side and ignores late valid replies', async () => {
    let currentJob = makeJob({ version: 4 });
    let phase: 'missing-selected-late-current' | 'wrong-current-late-selected' =
      'missing-selected-late-current';
    let resolveLateCurrent: ((res: Response) => void) | undefined;
    let resolveLateSelected: ((res: Response) => void) | undefined;
    const slotRequests: Array<{ assignedTo: string; expectedJobVersion?: number }> = [];
    const patchRequests: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.startsWith('/api/job-cards/job-1/recovery-staff-candidates')) {
        return json({
          jobCardId: 'job-1',
          jobVersion: currentJob.version,
          scheduledAt: FUTURE_START,
          scheduledEndsAt: FUTURE_END,
          items: [],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      if (method === 'POST' && url === '/api/job-cards/available-slots') {
        const body = JSON.parse(String(init?.body)) as { assignedTo: string; expectedJobVersion?: number };
        slotRequests.push(body);
        if (phase === 'missing-selected-late-current') {
          if (body.assignedTo === 'staff-2') {
            // Missing receipt on the selected side.
            return json({
              slots: [{ startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' }],
            });
          }
          return new Promise<Response>((resolve) => { resolveLateCurrent = resolve; });
        }
        if (body.assignedTo === 'staff-1') {
          // Wrong receipt on the current side.
          return json({
            slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
            jobVersion: 3,
          });
        }
        return new Promise<Response>((resolve) => { resolveLateSelected = resolve; });
      }
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchRequests.push(body);
        return json({ ...currentJob, version: currentJob.version + 1, assignedTo: String(body.assignedTo) });
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const renderSection = async (onRefresh: () => Promise<boolean>) => {
      await act(async () => {
        root.render(
          <ManagerRecoverySection
            job={currentJob}
            user={managerUser}
            onCommitted={vi.fn().mockResolvedValue(undefined)}
            onActionStart={vi.fn()}
            onRefresh={onRefresh}
            onUnknownOutcome={vi.fn()}
            onReassigned={vi.fn()}
            onChanged={vi.fn()}
            loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          />,
        );
      });
      await flushMicrotasks();
    };

    const openComparison = async () => {
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
      });
      await flushMicrotasks();
      await act(async () => {
        host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
      });
      await flushMicrotasks();
    };

    const assertWholeComparisonStale = () => {
      expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
      expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
      expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(0);
      expect(host.querySelector<HTMLFieldSetElement>('.manager-recovery-fieldset')?.disabled).toBe(true);
      expect(host.querySelector('[data-recovery-submit="true"]')).toBeNull();
      expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
    };

    // Phase 1: selected returns an absent receipt first; a late valid current
    // reply must not resurrect a selectable row.
    const onRefresh1 = vi.fn().mockResolvedValue(true);
    await renderSection(onRefresh1);
    await openComparison();
    const staffSelect = () => host.querySelector<HTMLSelectElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]',
    )!;
    await act(async () => { setSelectValue(staffSelect(), 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(slotRequests).toHaveLength(2);
    assertWholeComparisonStale();
    expect(
      Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
        .some((btn) => btn.textContent?.includes('En güncel bilgileri yükle')),
    ).toBe(true);

    await act(async () => {
      resolveLateCurrent?.(json({
        slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
        jobVersion: 4,
      }));
    });
    await flushMicrotasks();
    assertWholeComparisonStale();

    const reloadBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
      .find((btn) => btn.textContent?.includes('En güncel bilgileri yükle'))!;
    await act(async () => { reloadBtn.click(); });
    await flushMicrotasks();
    expect(onRefresh1).toHaveBeenCalledTimes(2);
    expect(patchRequests).toHaveLength(0);
    // UI-010 D-3: the reload stays in place; the close/reopen below is what
    // re-reads the next canonical version for phase 2.
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
        .find((btn) => btn.textContent?.trim() === 'Vazgeç')!.click();
    });
    await flushMicrotasks();

    // Phase 2: current returns a wrong receipt while the selected request is
    // still in flight; its late valid reply must also stay stale.
    currentJob = makeJob({ version: 4 });
    phase = 'wrong-current-late-selected';
    const onRefresh2 = vi.fn().mockResolvedValue(true);
    await renderSection(onRefresh2);
    await openComparison();
    await act(async () => { setSelectValue(staffSelect(), 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(slotRequests).toHaveLength(4);
    assertWholeComparisonStale();

    await act(async () => {
      resolveLateSelected?.(json({
        slots: [{ startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' }],
        jobVersion: 4,
      }));
    });
    await flushMicrotasks();
    assertWholeComparisonStale();
    expect(patchRequests).toHaveLength(0);
  });

  it('fails closed on missing or wrong jobVersion receipts and preserves unversioned normal RESCHEDULE', async () => {
    const job = makeJob({ version: 4 });
    const slotRequests: Array<Record<string, unknown>> = [];
    let receiptMode: 'missing-on-selected' | 'wrong-on-current-empty-on-selected' = 'missing-on-selected';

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
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        slotRequests.push(body);
        if (body.expectedJobVersion === undefined) {
          return json({
            slots: [{ startsAt: '2026-11-30T12:00:00.000Z', endsAt: '2026-11-30T13:00:00.000Z' }],
          });
        }
        if (receiptMode === 'missing-on-selected') {
          if (body.assignedTo === 'staff-2') {
            return json({
              slots: [{ startsAt: '2026-11-30T13:00:00.000Z', endsAt: '2026-11-30T14:00:00.000Z' }],
            });
          }
          return json({
            slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
            jobVersion: 4,
          });
        }
        if (body.assignedTo === 'staff-1') {
          return json({
            slots: [{ startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' }],
            jobVersion: 3,
          });
        }
        return json({ slots: [], jobVersion: 4 });
      }
      throw new Error(`Unexpected ${method} ${url}`);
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
    await flushMicrotasks();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await flushMicrotasks();

    // Normal RESCHEDULE caller remains unversioned and accepts { slots } without jobVersion.
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();
    expect(slotRequests).toHaveLength(1);
    expect('expectedJobVersion' in slotRequests[0]!).toBe(false);
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(1);

    // Switch to REASSIGN_AND_RESCHEDULE: missing jobVersion on selected fails closed (no chips, row stale).
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REASSIGN_AND_RESCHEDULE"]')!.click();
    });
    await flushMicrotasks();
    const staffSelect = host.querySelector<HTMLSelectElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]',
    )!;
    await act(async () => { setSelectValue(staffSelect, 'staff-2'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    // A missing receipt fails the whole comparison closed: neither row may look valid.
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(0);
    expect(host.querySelector<HTMLFieldSetElement>('.manager-recovery-fieldset')?.disabled).toBe(true);
    expect(host.querySelector('[data-recovery-submit="true"]')).toBeNull();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
    expect(
      Array.from(host.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer button'))
        .some((btn) => btn.textContent?.includes('En güncel bilgileri yükle')),
    ).toBe(true);

    // Wrong jobVersion on current also invalidates both rows instead of leaving
    // the selected side as a valid-looking empty result.
    receiptMode = 'wrong-on-current-empty-on-selected';
    const timeInput = host.querySelector<HTMLInputElement>(
      '[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] input[name="scheduledAt"]',
    )!;
    await act(async () => { setSelectValue(staffSelect, 'staff-3'); });
    await act(async () => { setInputValue(timeInput, '2026-12-01T15:00'); });
    await act(async () => { vi.advanceTimersByTime(250); });
    await flushMicrotasks();

    expect(host.querySelector('[data-slot-comparison-role="current"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-role="selected"]')?.getAttribute('data-slot-comparison-state')).toBe('stale');
    expect(host.querySelector('[data-slot-comparison-chip="empty"]')).toBeNull();
    expect(host.querySelectorAll('[data-available-slot]')).toHaveLength(0);
    expect(host.querySelector<HTMLFieldSetElement>('.manager-recovery-fieldset')?.disabled).toBe(true);
    expect(host.querySelector('[data-recovery-submit="true"]')).toBeNull();
  });
});
