/** @vitest-environment jsdom */
/**
 * RESCUE-004/D3B / JOB-015 receipt freshness.
 *
 * An 049 receipt replay keeps the evaluation instant of its reservation, so a
 * detail-shaped mutation receipt can carry an *older* `recoveryTiming` and
 * `recoveryRisk` than the record the server now holds. D3B must perform its own
 * canonical read and present that risk; the historical receipt must never be
 * committed, scheduled or displayed locally.
 *
 * The exact 049 lifecycle command is not exercised here: its write receipt is
 * not detail-shaped for this screen. This case uses a real management
 * detail-shaped write (the CORRECT decision's PATCH /api/job-cards/:id, whose
 * result `patchJobCard` parses as a full `JobCard` including `recoveryTiming`
 * and `recoveryRisk`) with a deliberately historical receipt. It covers the
 * receipt-vs-canonical boundary for JOB-015 applicable NEW/SALES_MEETING risk,
 * not the lifecycle command's own reservation semantics.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import type {
  JobCard,
  JobChangeRequest,
  JobRecoveryRisk,
  JobRecoveryTiming,
  RecoveryRiskReason,
} from '../src/jobs/jobs-api';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { workflowContext, withoutSaleCapability } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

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

const staffList: StaffMember[] = [{
  user: {
    id: 'staff-1',
    organizationId: 'org-1',
    name: 'Ayşe Personel',
    email: 'ayse@servora.local',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    version: 1,
  },
  profile: { id: 'p-1', phone: null, jobTitle: 'Satış Temsilcisi', notes: null },
}];

const SCHEDULED_AT = '2026-11-30T11:00:00.000Z';
const SCHEDULED_ENDS_AT = '2026-11-30T12:00:00.000Z';
const REQUESTED_AT = '2026-11-29T09:15:00.000Z';

/** The evaluated canonical snapshot before the management write. */
const BEFORE_TIMING: JobRecoveryTiming = {
  evaluatedAt: '2026-11-30T08:00:00.000Z',
  proposalStatus: 'NONE',
  scheduledStartPassed: false,
  scheduledEndPassed: false,
  durations: {
    assignmentResponseDeadlineDeltaMs: null,
    scheduledStartDeltaMs: 10_800_000,
    scheduledEndDeltaMs: 14_400_000,
  },
};

/** The detail-shaped receipt's historical evaluation (049 replay instant). */
const RECEIPT_TIMING: JobRecoveryTiming = {
  evaluatedAt: '2026-11-30T07:00:00.000Z',
  proposalStatus: 'NONE',
  scheduledStartPassed: false,
  scheduledEndPassed: false,
  durations: {
    assignmentResponseDeadlineDeltaMs: null,
    scheduledStartDeltaMs: 14_400_000,
    scheduledEndDeltaMs: 18_000_000,
  },
};

/** The current record the canonical GET returns after the write. */
const CANONICAL_TIMING: JobRecoveryTiming = {
  evaluatedAt: '2026-11-30T08:30:00.000Z',
  proposalStatus: 'NONE',
  scheduledStartPassed: false,
  scheduledEndPassed: false,
  durations: {
    assignmentResponseDeadlineDeltaMs: null,
    scheduledStartDeltaMs: 9_000_000,
    scheduledEndDeltaMs: 12_600_000,
  },
};

const changeRequest: JobChangeRequest = {
  id: 'cr-1',
  reasonCode: 'OTHER',
  reasonText: 'Görüşme kapsamı netleştirilmeli.',
  requestedAt: REQUESTED_AT,
  requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
};

function changeRequestReason(): RecoveryRiskReason {
  return {
    code: 'OPEN_CHANGE_REQUEST',
    level: 'WATCH',
    source: 'CHANGE_REQUEST',
    sourceId: 'cr-1',
    facts: { requestedAt: REQUESTED_AT, boundaryAt: SCHEDULED_AT },
  };
}

function approachingReason(): RecoveryRiskReason {
  return {
    code: 'APPOINTMENT_APPROACHING_UNRESOLVED',
    level: 'HIGH',
    source: 'SCHEDULE',
    sourceId: 'job-1',
    facts: {
      scheduledAt: SCHEDULED_AT,
      scheduledEndsAt: SCHEDULED_ENDS_AT,
      boundaryAt: SCHEDULED_AT,
    },
  };
}

function endReachedReason(): RecoveryRiskReason {
  return {
    code: 'APPOINTMENT_END_REACHED_UNACCEPTED',
    level: 'CRITICAL',
    source: 'SCHEDULE',
    sourceId: 'job-1',
    facts: {
      scheduledAt: SCHEDULED_AT,
      scheduledEndsAt: SCHEDULED_ENDS_AT,
      boundaryAt: SCHEDULED_ENDS_AT,
    },
  };
}

function risk(
  evaluatedAt: string,
  nextEvaluationAt: string,
  overallLevel: JobRecoveryRisk['overallLevel'],
  reasons: RecoveryRiskReason[],
): JobRecoveryRisk {
  return { policyVersion: 1, evaluatedAt, nextEvaluationAt, overallLevel, reasons };
}

const BEFORE_RISK = risk(
  BEFORE_TIMING.evaluatedAt,
  '2026-11-30T08:45:00.000Z',
  'WATCH',
  [changeRequestReason()],
);

const RECEIPT_RISK = risk(
  RECEIPT_TIMING.evaluatedAt,
  '2026-11-30T07:30:00.000Z',
  'CRITICAL',
  [endReachedReason(), changeRequestReason()],
);

const CANONICAL_RISK = risk(
  CANONICAL_TIMING.evaluatedAt,
  '2026-11-30T09:30:00.000Z',
  'HIGH',
  [approachingReason(), changeRequestReason()],
);

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  return {
    id: 'job-1',
    organizationId: 'org-1',
    type: 'SALES_MEETING',
    engagementKind: 'SALES_MEETING',
    status: 'NEW',
    version: 3,
    title: 'Diş Kliniği İlk Ziyareti',
    description: 'İmplant tanıtım ziyareti.',
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Özel Dent Klinik' },
    contact: null,
    assignedTo: 'staff-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    createdBy: 'manager-1',
    priority: 'normal',
    dueDate: '2026-12-05',
    scheduledAt: SCHEDULED_AT,
    scheduledEndsAt: SCHEDULED_ENDS_AT,
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'RESOLVE_CHANGE_REQUEST', 'ADD_NOTE'],
    },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest,
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    recoveryTiming: BEFORE_TIMING,
    recoveryRisk: BEFORE_RISK,
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const emptyPage = { items: [], total: 0, limit: 50, offset: 0 };

async function settle() {
  for (let index = 0; index < 10; index += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('RESCUE-004/D3B receipt freshness', () => {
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
    vi.restoreAllMocks();
  });

  it('does not display or schedule a historical receipt risk over the canonical read', async () => {
    const before = makeJob();
    const canonicalAfterWrite = makeJob({
      version: 4,
      title: 'Diş Kliniği İlk Ziyareti (netleşti)',
      recoveryTiming: CANONICAL_TIMING,
      recoveryRisk: CANONICAL_RISK,
    });
    // The detail-shaped PATCH receipt keeps the 049 replay evaluation instant
    // and its historical CRITICAL assessment. It also keeps the request open,
    // which is why the receipt's risk still carries the request reason.
    const receiptAfterWrite = makeJob({
      version: 4,
      title: 'Diş Kliniği İlk Ziyareti (netleşti)',
      recoveryTiming: RECEIPT_TIMING,
      recoveryRisk: RECEIPT_RISK,
    });

    let written = false;
    let detailGets = 0;
    let detailGetsAtPatch = 0;
    let patchCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const path = url.split('?')[0] ?? url;
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?')) return json(emptyPage);
      if (url.includes('/activity?')) return json({ ...emptyPage, limit: 50 });
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.includes('/overdue-incidents')) return json(emptyPage);
      if (url.includes('/follow-ups')) return json(emptyPage);
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (url === '/api/customers/cust-1') {
        return json({
          id: 'cust-1',
          organizationId: 'org-1',
          name: 'Özel Dent Klinik',
          customerType: 'clinic',
          taxNumber: null,
          phone: null,
          email: null,
          city: 'İstanbul',
          district: null,
          address: null,
          assignedStaffUserId: 'staff-1',
          status: 'active',
          version: 1,
          assignedStaffName: 'Ayşe Personel',
          primaryContact: null,
          contacts: [],
          hasOperationHistory: false,
          openJobCount: 1,
          completedJobCount: 0,
        });
      }
      if (url.startsWith('/api/customers')) {
        return json({ items: [{ id: 'cust-1', name: 'Özel Dent Klinik', isActive: true }], total: 1, limit: 20, offset: 0 });
      }
      if (path === '/api/job-cards/job-1/sales') return json(emptyPage);
      if (path === '/api/job-cards/job-1/meeting-details') return json(null, 404);
      if (method === 'PATCH' && path === '/api/job-cards/job-1') {
        patchCalls += 1;
        detailGetsAtPatch = detailGets;
        written = true;
        return json(receiptAfterWrite);
      }
      if (method === 'GET' && path === '/api/job-cards/job-1') {
        detailGets += 1;
        return json(written ? canonicalAfterWrite : before);
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onChanged={vi.fn()} />,
      );
    });
    await settle();

    // Baseline: the page presents the canonical server risk, not a local guess.
    expect(host.querySelector('[data-recovery-risk-level="WATCH"]')).not.toBeNull();
    expect(host.querySelector<HTMLTimeElement>(
      '[data-recovery-risk-next-evaluation="true"]',
    )?.getAttribute('datetime')).toBe(BEFORE_RISK.nextEvaluationAt);

    // Open the existing manager recovery drawer and choose the CORRECT write.
    const trigger = host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]');
    expect(trigger).not.toBeNull();
    await act(async () => trigger!.click());
    await settle();
    const correct = host.querySelector<HTMLInputElement>('input[value="CORRECT"]');
    expect(correct).not.toBeNull();
    await act(async () => correct!.click());
    await settle();

    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]');
    expect(form).not.toBeNull();
    const titleInput = form!.querySelector<HTMLInputElement>('input[name="title"]');
    expect(titleInput).not.toBeNull();
    await act(async () => {
      setNativeValue(titleInput!, 'Diş Kliniği İlk Ziyareti (netleşti)');
    });
    await settle();

    await act(async () => form!.requestSubmit());
    await settle();

    expect(patchCalls).toBe(1);
    // The D3B refresh is the page's own canonical read after the commit; the
    // receipt alone could never settle the screen.
    expect(detailGets).toBeGreaterThan(detailGetsAtPatch);

    // The displayed risk is the canonical one. The historical receipt risk is
    // neither rendered nor able to arm the boundary from its earlier instant.
    expect(host.querySelector('[data-recovery-risk-level="HIGH"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-risk-level="CRITICAL"]')).toBeNull();
    expect(host.querySelector('[data-recovery-risk-reason="APPOINTMENT_APPROACHING_UNRESOLVED"]'))
      .not.toBeNull();
    expect(host.querySelector('[data-recovery-risk-reason="APPOINTMENT_END_REACHED_UNACCEPTED"]'))
      .toBeNull();
    expect(host.querySelector<HTMLTimeElement>(
      '[data-recovery-risk-next-evaluation="true"]',
    )?.getAttribute('datetime')).toBe(CANONICAL_RISK.nextEvaluationAt);
    expect(host.querySelector<HTMLTimeElement>(
      '[data-recovery-timing-evaluated-at="true"]',
    )?.getAttribute('datetime')).toBe(CANONICAL_TIMING.evaluatedAt);
    expect(host.querySelector('[data-recovery-risk-state="current"]')).not.toBeNull();
    expect(host.textContent).not.toContain('Randevu bitiş sınırına ulaşıldı');
  });
});
