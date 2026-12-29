/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RealtimeProvider } from '../src/realtime/RealtimeProvider';
import { JobDetailScreen } from '../src/JobDetail';
import { deriveJobWorkflowPresentation } from '../src/jobs/job-workflow-presentation';
import type {
  AssignmentOffer,
  JobCard,
  JobCardChangeRequest,
  MeetingDetails,
} from '../src/jobs/jobs-api';
import {
  buildManagerRecoveryPlan,
  buildManagerRecoveryPreview,
  evaluateCorrectClosureEligibility,
  type ManagerRecoveryDecisionId,
} from '../src/jobs/manager-recovery-policy';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOW_MS = Date.parse('2026-11-28T09:00:00.000Z');
const FUTURE_START = '2026-11-30T10:00:00.000Z';
const FUTURE_END = '2026-11-30T11:00:00.000Z';
const PROPOSED_FUTURE_START = '2026-12-01T13:00:00.000Z';
const PROPOSED_FUTURE_END = '2026-12-01T14:00:00.000Z';
const EXPIRED_PROPOSED_START = '2026-11-28T08:00:00.000Z';
const EXPIRED_PROPOSED_END = '2026-11-28T09:00:00.000Z';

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

const staffUser: CurrentUser = {
  id: 'staff-1',
  organizationId: 'org-1',
  name: 'Ayşe Personel',
  email: 'ayse@servora.local',
  role: 'STAFF',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: false, calendar: true, messaging: false },
  support: { displayLabel: 'Destek', email: null, helpUrl: null },
};

const staffList: StaffMember[] = [
  {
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
  },
  {
    user: {
      id: 'staff-2',
      organizationId: 'org-1',
      name: 'Mehmet Personel',
      email: 'mehmet@servora.local',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-2', phone: null, jobTitle: 'Saha Uzmanı', notes: null },
  },
  {
    user: {
      id: 'manager-1',
      organizationId: 'org-1',
      name: 'Murat Yönetici',
      email: 'manager@servora.local',
      role: 'MANAGER',
      mustChangePassword: false,
      isActive: true,
      version: 1,
    },
    profile: { id: 'p-3', phone: null, jobTitle: 'Yönetici', notes: null },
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
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka randevu çakışıyor.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: PROPOSED_FUTURE_START,
    proposedScheduledEndsAt: PROPOSED_FUTURE_END,
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeChangeRequest(overrides: Partial<JobCardChangeRequest> = {}): JobCardChangeRequest {
  return {
    id: 'cr-1',
    reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Müşteri yarın öğleden sonra uygun.',
    requestedAt: '2026-11-28T08:15:00.000Z',
    requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  const status = overrides.status ?? 'NEW';
  const type = overrides.type ?? 'SALES_MEETING';
  const defaultCommands: JobCard['workflowContext']['allowedCommands'] =
    status === 'NEW'
      ? ['CANCEL']
      : status === 'ACCEPTED'
        ? ['START', 'CANCEL']
        : status === 'IN_PROGRESS'
          ? ['SUBMIT_FOR_APPROVAL', 'CANCEL']
          : status === 'WAITING_APPROVAL'
            ? ['APPROVE', 'REQUEST_REVISION', 'CANCEL']
            : status === 'REVISION_REQUESTED'
              ? ['SUBMIT_FOR_APPROVAL', 'CANCEL']
              : [];
  return {
    id: 'job-1',
    organizationId: 'org-1',
    title: 'Diş Kliniği İlk Ziyareti',
    description: 'İmplant tanıtım ziyareti.',
    type,
    engagementKind: type === 'SALES_MEETING' ? 'SALES_MEETING' : null,
    status,
    priority: 'normal',
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Özel Dent Klinik' },
    contact: null,
    dueDate: '2026-12-05',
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
    assignmentOffer: null,
    workflowContext: {
      ...workflowContext,
      allowedCommands: defaultCommands,
      allowedActions: ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
      ...(overrides.workflowContext ?? {}),
    },
    ...overrides,
  };
}

function present(job: JobCard, meetingDetails: MeetingDetails | null = null) {
  return deriveJobWorkflowPresentation({
    job,
    user: managerUser,
    workflowContext: job.workflowContext,
    deliveryItems: [],
    meetingDetails,
  });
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

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
  const eventName = element instanceof HTMLSelectElement ? 'change' : 'input';
  element.dispatchEvent(new Event(eventName, { bubbles: true }));
  if (element instanceof HTMLInputElement && (element.type === 'datetime-local' || element.type === 'date')) {
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

function decisionIds(job: JobCard): ManagerRecoveryDecisionId[] {
  return buildManagerRecoveryPlan({
    job,
    presentation: present(job),
  }).options.map((option) => option.id);
}

describe('RESCUE-003/B pure policy & preview (MF-02, MF-03, MF-05)', () => {
  it('RESCHEDULE_SELF with valid future proposal puts ACCEPT_PROPOSED_TIME first and defaults to it', () => {
    const job = makeJob({
      assignmentOffer: makeOffer({ suggestedSolution: 'RESCHEDULE_SELF' }),
      recoveryTiming: {
        evaluatedAt: '2026-11-28T09:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });

    expect(plan.defaultSelectedId).toBe('ACCEPT_PROPOSED_TIME');
    expect(plan.options[0]).toMatchObject({ id: 'ACCEPT_PROPOSED_TIME', suggestedByStaff: true });
    expect(plan.options.slice(1, 5).map((o) => o.id)).toEqual([
      'RESCHEDULE',
      'REASSIGN_AND_RESCHEDULE',
      'REASSIGN_KEEP_TIME',
      'REOFFER',
    ]);
  });

  it('RESCHEDULE_SELF with expired proposal omits ACCEPT_PROPOSED_TIME, explains why, and puts RESCHEDULE first', () => {
    const job = makeJob({
      assignmentOffer: makeOffer({
        suggestedSolution: 'RESCHEDULE_SELF',
        proposedScheduledAt: EXPIRED_PROPOSED_START,
        proposedScheduledEndsAt: EXPIRED_PROPOSED_END,
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-28T09:00:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });

    expect(plan.options.some((o) => o.id === 'ACCEPT_PROPOSED_TIME')).toBe(false);
    expect(plan.options[0]?.id).toBe('RESCHEDULE');
    expect(plan.defaultSelectedId).toBe('RESCHEDULE');
    expect(plan.unavailableNotes.some((note) => note.includes('geçmişte'))).toBe(true);
  });

  it('REASSIGN orders REASSIGN_AND_RESCHEDULE first when urgentReason is START_PASSED, else REASSIGN_KEEP_TIME', () => {
    const startPassed = makeJob({
      assignmentOffer: makeOffer({
        suggestedSolution: 'REASSIGN',
        urgentReason: 'START_PASSED',
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
    });
    const normalReassign = makeJob({
      assignmentOffer: makeOffer({
        suggestedSolution: 'REASSIGN',
        urgentReason: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
    });

    expect(decisionIds(startPassed).slice(0, 2)).toEqual(['REASSIGN_AND_RESCHEDULE', 'REASSIGN_KEEP_TIME']);
    expect(decisionIds(normalReassign).slice(0, 2)).toEqual(['REASSIGN_KEEP_TIME', 'REASSIGN_AND_RESCHEDULE']);
  });

  it('CORRECT_DETAILS puts CORRECT first on SALES_MEETING/GENERAL_TASK and explains PRODUCT_DELIVERY limit', () => {
    const visit = makeJob({
      type: 'SALES_MEETING',
      assignmentOffer: makeOffer({ suggestedSolution: 'CORRECT_DETAILS', proposedScheduledAt: null, proposedScheduledEndsAt: null }),
    });
    expect(decisionIds(visit)[0]).toBe('CORRECT');

    const delivery = makeJob({
      type: 'PRODUCT_DELIVERY',
      assignmentOffer: makeOffer({ suggestedSolution: 'CORRECT_DETAILS', proposedScheduledAt: null, proposedScheduledEndsAt: null }),
    });
    const deliveryPlan = buildManagerRecoveryPlan({ job: delivery, presentation: present(delivery) });
    expect(deliveryPlan.options.some((o) => o.id === 'CORRECT')).toBe(false);
    expect(deliveryPlan.unavailableNotes.some((n) => n.includes('Ürün teslim kalemleri'))).toBe(true);
  });

  it('CANCEL_REQUEST and CUSTOMER_CHANGED_MIND never pre-select destructive CANCEL and keep non-destructive options', () => {
    const cancelOfferJob = makeJob({
      assignmentOffer: makeOffer({
        suggestedSolution: 'CANCEL_REQUEST',
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
    });
    const plan1 = buildManagerRecoveryPlan({ job: cancelOfferJob, presentation: present(cancelOfferJob) });
    expect(plan1.defaultSelectedId).toBeNull();
    expect(plan1.options.find((o) => o.id === 'CANCEL')?.suggestedByStaff).toBe(true);
    expect(plan1.options.some((o) => o.id === 'RESCHEDULE')).toBe(true);

    const changedMindJob = makeJob({
      status: 'ACCEPTED',
      changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_CHANGED_MIND' }),
    });
    const plan2 = buildManagerRecoveryPlan({ job: changedMindJob, presentation: present(changedMindJob) });
    expect(plan2.defaultSelectedId).toBeNull();
    expect(plan2.options.find((o) => o.id === 'CANCEL')?.suggestedByStaff).toBe(true);
    expect(plan2.options.some((o) => o.id === 'RESCHEDULE')).toBe(true);
  });

  it('started cases (IN_PROGRESS / WAITING_APPROVAL / REVISION_REQUESTED) hide pre-start decisions with clear explanation', () => {
    for (const status of ['IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'] as const) {
      const started = makeJob({
        status,
        changeRequest: makeChangeRequest({ reasonCode: 'WRONG_PRODUCT' }),
        workflowContext: {
          ...workflowContext,
          allowedCommands: status === 'WAITING_APPROVAL' ? ['APPROVE', 'REQUEST_REVISION', 'CANCEL'] : ['CANCEL'],
          allowedActions: status === 'WAITING_APPROVAL'
            ? ['ADD_NOTE', 'RESOLVE_CHANGE_REQUEST']
            : ['EDIT_JOB_FIELDS', 'ADD_NOTE', 'RESOLVE_CHANGE_REQUEST'],
        },
      });
      const plan = buildManagerRecoveryPlan({ job: started, presentation: present(started) });
      expect(plan.isStartedCase).toBe(true);
      expect(plan.options.some((o) => o.id === 'RESCHEDULE')).toBe(false);
      expect(plan.options.some((o) => o.id === 'REASSIGN_KEEP_TIME')).toBe(false);
      expect(plan.options.some((o) => o.id === 'REASSIGN_AND_RESCHEDULE')).toBe(false);
      expect(plan.options.some((o) => o.id === 'REOFFER')).toBe(false);
      expect(plan.options.map((o) => o.id)).toContain('ACKNOWLEDGED_ONLY');
      expect(plan.options.map((o) => o.id)).toContain('REJECT_CHANGE_REQUEST');
      expect(plan.options.map((o) => o.id)).not.toContain('LINKED_JOB_CREATED');
      expect(plan.unavailableNotes.some((n) => n.includes('İş başlatıldığı için'))).toBe(true);
    }
  });

  it('MF-02 & P2 pure policy: clarifies server facts vs unknown risk and gates CORRECT opt-in closure strictly to open OTHER + qualifying edits', () => {
    const otherMeeting = makeJob({
      type: 'SALES_MEETING',
      engagementKind: 'SALES_MEETING',
      description: 'Mevcut açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
      recoveryTiming: {
        evaluatedAt: '2026-11-28T09:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    const plan = buildManagerRecoveryPlan({ job: otherMeeting, presentation: present(otherMeeting) });
    expect(plan.advisoryNote).not.toContain('tarayıcı saatine dayalı');
    expect(plan.advisoryNote).toContain('sunucu zaman değerlendirmesine');
    expect(plan.advisoryNote).toContain('bilinmiyor kabul edilir');
    expect(plan.advisoryNote).toContain('sunucu tarafından doğrulanır');
    expect(plan.options.some((o) => o.id === 'LINKED_JOB_CREATED')).toBe(false);

    const baseDraft = {
      title: otherMeeting.title,
      description: 'Mevcut açıklama',
      priority: otherMeeting.priority,
      engagementKind: 'SALES_MEETING' as const,
      customerId: 'cust-1',
    };

    // Title + priority + whitespace-only padding do NOT qualify
    expect(evaluateCorrectClosureEligibility(otherMeeting, {
      ...baseDraft,
      title: 'Yeni Başlık',
      priority: 'urgent',
      description: '  Mevcut açıklama  ',
    })).toMatchObject({
      hasAnyEdit: true,
      hasQualifyingChange: false,
      canOptInClosure: false,
    });

    // Normalized description qualifies
    expect(evaluateCorrectClosureEligibility(otherMeeting, {
      ...baseDraft,
      description: 'Güncellenmiş açıklama',
    })).toMatchObject({
      hasQualifyingChange: true,
      qualifyingFields: ['Açıklama'],
      canOptInClosure: true,
    });

    // SALES_MEETING engagementKind & non-follow-up customerId qualify; empty customerId does not
    expect(evaluateCorrectClosureEligibility(otherMeeting, {
      ...baseDraft,
      engagementKind: 'CUSTOMER_VISIT',
    })).toMatchObject({
      hasQualifyingChange: true,
      qualifyingFields: ['Görüşme / ziyaret türü'],
      canOptInClosure: true,
    });
    expect(evaluateCorrectClosureEligibility(otherMeeting, {
      ...baseDraft,
      customerId: 'cust-2',
    })).toMatchObject({
      hasQualifyingChange: true,
      qualifyingFields: ['Müşteri'],
      canOptInClosure: true,
    });
    expect(evaluateCorrectClosureEligibility(otherMeeting, {
      ...baseDraft,
      customerId: '',
    })).toMatchObject({
      hasQualifyingChange: false,
      canOptInClosure: false,
    });

    // Follow-up SALES_MEETING cannot change customerId
    const followUpMeeting = makeJob({
      ...otherMeeting,
      followUpContext: {
        sourceJobCardId: 'job-0',
        sourceTitle: 'İlk Ziyaret',
        sourceScheduledAt: '2026-11-20T10:00:00.000Z',
        sourceCompletedAt: '2026-11-20T11:00:00.000Z',
        sourceMeetingOutcome: 'FOLLOW_UP_NEEDED',
        sourceMeetingSummary: null,
        sourceCreatedBy: 'manager-1',
      },
    });
    expect(evaluateCorrectClosureEligibility(followUpMeeting, {
      ...baseDraft,
      customerId: 'cust-2',
    })).toMatchObject({
      hasQualifyingChange: false,
      canOptInClosure: false,
    });

    // Unsupported reason (WRONG_PRODUCT) never allows CORRECT opt-in closure
    const wrongProductMeeting = makeJob({
      ...otherMeeting,
      changeRequest: makeChangeRequest({ reasonCode: 'WRONG_PRODUCT' }),
    });
    expect(evaluateCorrectClosureEligibility(wrongProductMeeting, {
      ...baseDraft,
      description: 'Güncellenmiş açıklama',
      engagementKind: 'CUSTOMER_VISIT',
    })).toMatchObject({
      hasQualifyingChange: true,
      canOptInClosure: false,
      requestReasonCode: 'WRONG_PRODUCT',
    });
  });

  it('preview reports exact side effects and non-effects when offer and change request coexist', () => {
    const job = makeJob({
      assignmentOffer: makeOffer({ suggestedSolution: 'RESCHEDULE_SELF' }),
      changeRequest: makeChangeRequest(),
    });
    const reschedWithoutClosingCr = buildManagerRecoveryPreview({
      job,
      selectedDecisionId: 'RESCHEDULE',
      hasRecoveryOffer: true,
      hasOpenChangeRequest: true,
      scheduledTimeLabel: '01 Ara 2026 14:00',
      resolveChangeRequest: false,
    });
    expect(reschedWithoutClosingCr.effects.join(' ')).toContain('planlanan zaman aralığı (mevcut süre korunarak) güncellenir');
    expect(reschedWithoutClosingCr.nonEffects.join(' ')).toContain('Açık personel talebi işaretlenmezse açık kalır.');

    const ackOnly = buildManagerRecoveryPreview({
      job,
      selectedDecisionId: 'ACKNOWLEDGED_ONLY',
      hasRecoveryOffer: true,
      hasOpenChangeRequest: true,
    });
    expect(ackOnly.tone).toBe('info');
    expect(ackOnly.nonEffects.join(' ')).toContain('İş durumu, iş bilgileri, planlanan zaman ve sorumlu personel değişmez.');
    expect(ackOnly.nonEffects.join(' ')).toContain('Teslim son tarihi, atama teklifi ve mevcut gecikme sorumluluğu korunur.');
  });
});

describe('RESCUE-003/B ManagerRecoverySection & JobDetail UI integration', () => {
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

  it('MF-01: renders single recovery section and single CTA button when offer + change request coexist, with no <details class="job-recovery">', async () => {
    const job = makeJob({
      assignmentOffer: makeOffer(),
      changeRequest: makeChangeRequest(),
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
        />,
      );
    });
    await settle();

    expect(host.querySelectorAll('[data-manager-recovery="true"]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-manager-recovery-trigger="true"]')).toHaveLength(1);
    expect(host.querySelector('details.job-recovery')).toBeNull();
    expect(host.querySelector('[data-assignment-offer="DECLINED"]')).not.toBeNull();
    expect(host.querySelector('[data-change-request="management"]')).not.toBeNull();
    // No scattered buttons inside source summaries
    expect(host.querySelectorAll('section[data-manager-recovery="true"] button')).toHaveLength(1);
  });

  it('MF-04/MF-08: uses single <form> + <fieldset><legend>Kararınız</legend>, native radios not inside <ul>, preserves draft across decision switches, and validates with focus recovery', async () => {
    const job = makeJob({
      assignmentOffer: makeOffer({ suggestedSolution: 'CANCEL_REQUEST', proposedScheduledAt: null, proposedScheduledEndsAt: null }),
      changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_POSTPONED' }),
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
      if (url === '/api/job-cards/available-slots') return json({ slots: [] });
      throw new Error(`Unexpected request: ${url}`);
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

    const trigger = host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!;
    await act(async () => { trigger.click(); });
    await settle();

    const forms = host.querySelectorAll('form[data-manager-recovery-form="true"]');
    expect(forms).toHaveLength(1);
    const form = forms[0]!;
    expect(form.querySelector('form')).toBeNull();

    const footer = form.querySelector('.manager-recovery-footer');
    expect(footer?.classList.contains('review-buttons--dom-order')).toBe(true);
    const footerButtons = Array.from(form.querySelectorAll<HTMLButtonElement>('.manager-recovery-footer > button'));
    expect(footerButtons.map((button) => button.type)).toEqual(['button', 'submit']);
    expect(footerButtons[0]?.textContent?.trim()).toBe('Vazgeç');

    expect(form.querySelector('[data-recovery-decision="LINKED_JOB_CREATED"]')).toBeNull();
    const advisoryText = form.querySelector('[data-recovery-advisory-note="true"]')?.textContent ?? '';
    expect(advisoryText).not.toContain('tarayıcı saatine dayalı');
    expect(advisoryText).toContain('bilinmiyor kabul edilir');
    expect(advisoryText).toContain('sunucu tarafından doğrulanır');

    const fieldset = form.querySelector('fieldset.manager-recovery-decisions');
    expect(fieldset?.querySelector('legend')?.textContent).toBe('Kararınız');
    expect(fieldset?.querySelectorAll('ul, li')).toHaveLength(0);

    // CANCEL_REQUEST: nothing pre-selected
    const checked = form.querySelectorAll('input[name="manager-recovery-decision"]:checked');
    expect(checked).toHaveLength(0);

    // Submitting without selection shows error summary and focuses it
    await act(async () => { form.requestSubmit(); });
    await settle();
    const summary = form.querySelector<HTMLElement>('[data-recovery-submit-error="true"]');
    expect(summary?.textContent).toContain('Devam etmek için bir karar seçin.');
    expect(document.activeElement).toBe(summary);

    // Select REJECT_CHANGE_REQUEST, enter draft, switch away to ACKNOWLEDGED_ONLY, switch back -> draft preserved
    const rejectRadio = form.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')!;
    await act(async () => { rejectRadio.click(); });
    await settle();
    const rejectTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')!;
    await act(async () => { setNativeValue(rejectTextarea, 'Mevcut plan korunmalı.'); });

    const ackRadio = form.querySelector<HTMLInputElement>('input[value="ACKNOWLEDGED_ONLY"]')!;
    await act(async () => { ackRadio.click(); });
    await settle();
    expect(form.querySelector('textarea[name="rejectNote"]')).toBeNull();
    expect(form.querySelector('textarea[name="acknowledgeNote"]')).not.toBeNull();

    await act(async () => { rejectRadio.click(); });
    await settle();
    expect(form.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')?.value).toBe('Mevcut plan korunmalı.');
  });

  it('CORRECT hides closure opt-in for WRONG_PRODUCT and saves record changes independently without closing the request', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      changeRequest: makeChangeRequest({ reasonCode: 'WRONG_PRODUCT' }),
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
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
      if (url.startsWith('/api/customers')) return json({ items: [{ id: 'cust-1', name: 'Özel Dent Klinik', isActive: true }], total: 1, limit: 20, offset: 0 });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/meeting-details') return json(null, 404);
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        patchedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json({ ...job, description: 'Yeni ürün kapsamı', version: 4 });
      }
      if (url.split('?')[0] === '/api/job-cards/job-1') {
        return json(patchedBodies.length > 0 ? { ...job, description: 'Yeni ürün kapsamı', version: 4 } : job);
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />,
      );
    });
    await settle();

    expect(host.querySelector('details.job-recovery')).toBeNull();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    // P1: LINKED_JOB_CREATED must not be offered and no customer job list fetch happens
    expect(host.querySelector('[data-recovery-decision="LINKED_JOB_CREATED"]')).toBeNull();
    expect(fetchMock.mock.calls.some(([req]) => String(req).includes('/api/job-cards?'))).toBe(false);

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();

    // WRONG_PRODUCT never exposes opt-in closure even after editing description
    const descInput = host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!;
    await act(async () => { setNativeValue(descInput, 'Yeni ürün kapsamı'); });
    await settle();
    expect(host.querySelector('input[name="resolveChangeRequest"]')).toBeNull();
    expect(host.querySelector('[data-correct-closure-ineligible="unsupported-reason"]')).not.toBeNull();

    // Neutral decision stays available separately
    expect(host.querySelector('[data-recovery-decision="ACKNOWLEDGED_ONLY"]')).not.toBeNull();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(patchedBodies).toHaveLength(1);
    expect(patchedBodies[0]).toMatchObject({
      expectedVersion: 3,
      description: 'Yeni ürün kapsamı',
    });
    expect('changeRequestResolution' in patchedBodies[0]!).toBe(false);
    const feedback = host.querySelector('[data-job-detail-section="feedback"]');
    expect(feedback?.classList.contains('detail-feedback-confirmed')).toBe(true);
    expect(feedback?.textContent).toContain('Görüşme bilgileri güncellendi.');
    expect(feedback?.textContent).not.toContain('Düzeltildi');
    // Request remains open on the page
    expect(host.querySelector('[data-change-request="management"]')).not.toBeNull();
  });

  it('CORRECT on open OTHER request requires qualifying edit, clears stale opt-in when reverted, and uses ReasonDialog for attested note', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      description: 'İlk açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER', reasonText: 'Açıklama netleştirilmeli.' }),
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    let failFirstWithFieldError = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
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
      if (url.startsWith('/api/customers')) return json({ items: [{ id: 'cust-1', name: 'Özel Dent Klinik', isActive: true }], total: 1, limit: 20, offset: 0 });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
      if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/meeting-details') return json(null, 404);
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        patchedBodies.push(body);
        if (failFirstWithFieldError) {
          failFirstWithFieldError = false;
          return json({
            error: 'Talep kapatma notu sunucu tarafından reddedildi.',
            code: 'VALIDATION_ERROR',
            details: { fieldErrors: { changeRequestResolution: 'Açıklama notu geçersiz.' } },
          }, 400);
        }
        return json({ ...job, description: 'Netleştirilmiş açıklama', version: 4, changeRequest: null });
      }
      if (url.split('?')[0] === '/api/job-cards/job-1') {
        return json(
          patchedBodies.length > 1
            ? { ...job, description: 'Netleştirilmiş açıklama', version: 4, changeRequest: null }
            : job,
        );
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();

    // Initially hidden; title alone does NOT show opt-in closure
    expect(host.querySelector('input[name="resolveChangeRequest"]')).toBeNull();
    const titleInput = host.querySelector<HTMLInputElement>('input[name="title"]')!;
    await act(async () => { setNativeValue(titleInput, 'Başlık değişti'); });
    await settle();
    expect(host.querySelector('input[name="resolveChangeRequest"]')).toBeNull();

    // Editing normalized description shows opt-in attestation checkbox
    const descInput = host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!;
    await act(async () => { setNativeValue(descInput, 'Netleştirilmiş açıklama'); });
    await settle();
    const optInCheckbox = host.querySelector<HTMLInputElement>('input[name="resolveChangeRequest"]')!;
    expect(optInCheckbox).not.toBeNull();
    expect(optInCheckbox.checked).toBe(false);
    await act(async () => { optInCheckbox.click(); });
    await settle();
    expect(optInCheckbox.checked).toBe(true);
    expect(host.querySelector('[data-recovery-submit="true"]')?.textContent).toBe('Not ekleyip kaydet');

    // Reverting description clears stale opt-in and hides checkbox
    await act(async () => { setNativeValue(descInput, '  İlk açıklama  '); });
    await settle();
    expect(host.querySelector('input[name="resolveChangeRequest"]')).toBeNull();

    // Re-editing description keeps checkbox unchecked (stale opt-in was cleared!)
    await act(async () => { setNativeValue(descInput, 'Netleştirilmiş açıklama'); });
    await settle();
    const freshCheckbox = host.querySelector<HTMLInputElement>('input[name="resolveChangeRequest"]')!;
    expect(freshCheckbox.checked).toBe(false);
    await act(async () => { freshCheckbox.click(); });
    await settle();

    // Submitting with opt-in checked hands off to ReasonDialog without stacking two dialogs
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();
    const reasonDialog = host.querySelector('.reason-dialog[role="dialog"]')!;
    expect(reasonDialog).not.toBeNull();
    expect(reasonDialog.textContent).toContain('Nitelikli değişiklik: Açıklama');

    // Empty / whitespace note blocked with validation and focus on textarea
    const dialogSubmit = Array.from(reasonDialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent === 'Kaydet ve talebi kapat')!;
    await act(async () => { dialogSubmit.click(); });
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
    await settle();
    const noteTextarea = reasonDialog.querySelector('textarea')!;
    expect(noteTextarea.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(noteTextarea);
    expect(patchedBodies).toHaveLength(0);

    // Server fieldErrors.changeRequestResolution keeps ReasonDialog open, focuses textarea, and clears on input
    await act(async () => { setNativeValue(noteTextarea, '  Açıklamaya kapsam eklendi.  '); });
    await act(async () => { dialogSubmit.click(); });
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
    await settle();
    expect(patchedBodies).toHaveLength(1);
    expect(patchedBodies[0]).toMatchObject({
      changeRequestResolution: {
        changeRequestId: 'cr-1',
        resolution: 'CORRECTED',
        note: 'Açıklamaya kapsam eklendi.',
      },
    });
    expect(host.querySelector('.reason-dialog [role="alert"]')?.textContent).toContain('Talep kapatma notu sunucu tarafından reddedildi.');
    expect(document.activeElement).toBe(host.querySelector('.reason-dialog textarea'));

    // Retyping clears server error and second submit commits with confirmed receipt
    await act(async () => { setNativeValue(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')!, '  Kapsam talebe göre güncellendi.  '); });
    await settle();
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
        .find((b) => b.textContent === 'Kaydet ve talebi kapat')!.click();
    });
    await settle();

    expect(patchedBodies).toHaveLength(2);
    expect(patchedBodies[1]).toMatchObject({
      expectedVersion: 3,
      description: 'Netleştirilmiş açıklama',
      changeRequestResolution: {
        changeRequestId: 'cr-1',
        resolution: 'CORRECTED',
        note: 'Kapsam talebe göre güncellendi.',
      },
    });
    const feedback = host.querySelector('[data-job-detail-section="feedback"]');
    expect(feedback?.classList.contains('detail-feedback-confirmed')).toBe(true);
    expect(feedback?.textContent).toContain('Görüşme bilgileri güncellendi.');
    expect(feedback?.textContent).toContain('Personel önerisi “Düzeltildi” olarak kapatıldı.');
  });

  it('CORRECT on open OTHER request allows saving title/priority independently without closing the request', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER', reasonText: 'Görev detayı netleştirilmeli.' }),
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        patchedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json({ ...job, title: 'Güncel Görev Başlığı', version: 4 });
      }
      if (url.split('?')[0] === '/api/job-cards/job-1') {
        return json(patchedBodies.length > 0 ? { ...job, title: 'Güncel Görev Başlığı', version: 4 } : job);
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />,
      );
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();

    const titleInput = host.querySelector<HTMLInputElement>('input[name="title"]')!;
    const prioritySelect = host.querySelector<HTMLSelectElement>('select[name="priority"]')!;
    await act(async () => {
      setNativeValue(titleInput, 'Güncel Görev Başlığı');
      setNativeValue(prioritySelect, 'high');
    });
    await settle();

    expect(host.querySelector('input[name="resolveChangeRequest"]')).toBeNull();
    expect(host.querySelector('[data-correct-closure-ineligible="qualifying-field-required"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-submit="true"]')?.textContent).toBe('Değişiklikleri kaydet');

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(patchedBodies).toHaveLength(1);
    expect(patchedBodies[0]).toMatchObject({
      expectedVersion: 3,
      title: 'Güncel Görev Başlığı',
      priority: 'high',
    });
    expect('changeRequestResolution' in patchedBodies[0]!).toBe(false);
    const feedback = host.querySelector('[data-job-detail-section="feedback"]');
    expect(feedback?.textContent).toContain('Görev bilgileri güncellendi.');
    expect(feedback?.textContent).not.toContain('Düzeltildi');
    expect(host.querySelector('[data-change-request="management"]')).not.toBeNull();
  });

  it('ACKNOWLEDGED_ONLY and REJECT_CHANGE_REQUEST use non-green detail-feedback-info on JobDetailScreen', async () => {
    for (const mode of ['ACKNOWLEDGED_ONLY', 'REJECT_CHANGE_REQUEST'] as const) {
      const job = makeJob({ status: 'IN_PROGRESS', changeRequest: makeChangeRequest() });
      let resolvedBody: Record<string, unknown> | null = null;
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/notifications/read-by-entity')) return json({});
        if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
          return json({ items: [], total: 0, limit: 50, offset: 0 });
        }
        if (url.includes('/submission-lateness')) return json({ open: null });
        if (url.startsWith('/api/staff?')) return json(staffList);
        if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/sales') return json({ items: [], total: 0, limit: 20, offset: 0 });
        if ((url.split('?')[0] ?? url) === '/api/job-cards/job-1/meeting-details') return json(null, 404);
        if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
          resolvedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return json({
            jobCardId: 'job-1',
            changeRequestId: 'cr-1',
            resolution: mode === 'ACKNOWLEDGED_ONLY' ? 'ACKNOWLEDGED_ONLY' : 'REJECTED',
            resolvedAt: '2026-11-28T09:10:00.000Z',
          });
        }
        if (url.split('?')[0] === '/api/job-cards/job-1') {
          return json(resolvedBody ? { ...job, version: 4, changeRequest: null } : job);
        }
        throw new Error(`Unexpected ${method} ${url}`);
      });
      vi.stubGlobal('fetch', fetchMock);

      await act(async () => {
        root.render(<JobDetailScreen key={mode} jobId="job-1" user={managerUser} onBack={() => {}} onChanged={() => {}} />);
      });
      await settle();

      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
      });
      await settle();

      const radio = host.querySelector<HTMLInputElement>(`input[value="${mode}"]`)!;
      await act(async () => { radio.click(); });
      await settle();

      if (mode === 'REJECT_CHANGE_REQUEST') {
        const note = host.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')!;
        await act(async () => { setNativeValue(note, 'Ziyaret devam edecek.'); });
      } else {
        const note = host.querySelector<HTMLTextAreaElement>('textarea[name="acknowledgeNote"]')!;
        await act(async () => { setNativeValue(note, 'Talep incelendi, mevcut akış sürüyor.'); });
      }
      await act(async () => {
        host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
      });
      await settle();

      expect(resolvedBody).toMatchObject({
        resolution: mode === 'ACKNOWLEDGED_ONLY' ? 'ACKNOWLEDGED_ONLY' : 'REJECTED',
        note: mode === 'ACKNOWLEDGED_ONLY'
          ? 'Talep incelendi, mevcut akış sürüyor.'
          : 'Ziyaret devam edecek.',
      });
      const feedback = host.querySelector('[data-job-detail-section="feedback"]');
      expect(feedback?.classList.contains('detail-feedback-info')).toBe(true);
      expect(feedback?.classList.contains('detail-feedback-confirmed')).toBe(false);
    }
  });

  it.each(['refresh', 'realtime', 'uncommitted', '403', '404', 'read-403', 'read-404',
    '401', '401-uncommitted', '401-other', '401-logout', '401-transfer', '401-offline', 'opening-401', 'bad-receipt', 'wrong-organization',
    '401-stale', 'race-post-first', 'race-get-first', 'race-get-first-uncommitted', 'race-post-first-uncommitted',
    'race-get-first-logout', 'race-get-first-other', 'race-get-first-success',
    'race-get-first-late-success', 'race-get-first-forbidden', 'race-get-first-missing',
    'race-get-first-forbidden-success', 'race-get-first-missing-success'])(
    'keeps a lost replacement scoped to the authorized JobDetail after %s', async mode => {
      const job = makeJob({ status: 'ACCEPTED', engagementKind: 'FOLLOW_UP', oneOffFollowUp: true,
        changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_CHANGED_MIND' }) });
      const cancelled = makeJob({ ...job, status: 'CANCELLED', version: job.version + 1, changeRequest: null,
        workflowContext: { ...job.workflowContext, allowedCommands: [], allowedActions: [] } });
      const attempts: [string, string][] = [];
      let committed = false;
      let effects = 0;
      let terminalReads = 0;
      const source = new EventTarget();
      const revalidate = vi.fn();
      let sessionDenied = false;
      let identityReads = 0;
      const racing = mode.startsWith('race-');
      const changed = vi.fn();
      const forbidden = mode.includes('-forbidden');
      const missing = mode.includes('-missing');
      let releasePost: (() => void) | undefined;
      let releaseRead: (() => void) | undefined;
      let staleReturned = false;
      const replacement = '158627ca-2ecc-4a0f-9bff-75a603dcd675';
      const returnFromSessionLoss = async () => {
        expect(host.textContent).toContain('Oturum doğrulanamadı');
        expect(revalidate).toHaveBeenCalled();
        expect(host.textContent).not.toContain(job.title);
        expect(host.textContent).not.toContain('Private record');
        expect(host.querySelector('.reason-dialog')).toBeNull();
        const count = attempts.length;
        const reads = terminalReads;
        await act(async () => {
          source.dispatchEvent(new MessageEvent('servora.change', { data: JSON.stringify({
            id: '2', type: 'job.updated', entity: { type: 'job-card', id: job.id },
            resourceKeys: ['job-detail:'+job.id], occurredAt: '2026-11-12T10:00:01.000Z',
          }) }));
        });
        await settle();
        expect(terminalReads).toBe(reads);
        expect(host.textContent).not.toContain(job.title);
        const again = Array.from(host.querySelectorAll('button')).find(btn => btn.textContent === 'Tekrar dene')!;
        await act(async () => { again.click(); });
        await settle();
        expect(attempts).toHaveLength(count);
        expect(identityReads).toBe(1);
        if (mode === '401-stale') {
          expect(staleReturned).toBe(true);
          expect(host.textContent).not.toContain(job.title);
          expect(host.querySelector(trigger)).toBeNull();
          const retryRead = Array.from(host.querySelectorAll('button')).find(btn => btn.textContent === 'Tekrar dene')!;
          await act(async () => { retryRead.click(); });
          await settle();
        }
        if (mode === '401-offline') {
          expect(host.textContent).not.toContain(job.title);
          expect(terminalReads).toBe(reads);
          await act(async () => { again.click(); });
          await settle();
        }
        if (mode.endsWith('-other') || mode.endsWith('-logout') || mode === '401-transfer') {
          expect(terminalReads).toBe(reads);
          expect(host.textContent).not.toContain(job.title);
          expect(host.textContent).not.toContain('Klinik talebi');
          expect(host.querySelector(trigger)).toBeNull();
          // Even if the original identity returns later, the boundary cleared its request.
          await act(async () => { again.click(); });
          await settle();
          expect(identityReads).toBe(2);
          expect(host.textContent).toContain(job.title);
          expect(host.querySelector(trigger)).toBeNull();
          expect(attempts).toHaveLength(count);
          return;
        }
        if (mode === 'race-get-first-late-success') {
          await act(async () => { releasePost!(); });
          await settle();
          expect(host.textContent).not.toContain('Yeni takip ziyareti');
        }
        await click(trigger);
        expect(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')?.value).toBe('Klinik talebi');
        if (!committed) expect(host.textContent).toContain('kaydedilmemişse');
        expect(attempts).toHaveLength(count);
        await click(submit);
        expect(attempts).toHaveLength(count + 1);
        for (const attempt of attempts) expect(attempt).toEqual(attempts[0]);
        expect(effects).toBe(1);
        expect(host.textContent).toContain('Yeni takip ziyareti');
      };
      vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = withoutSaleCapability(String(input));
        const path = url.split('?')[0];
        if (path === '/api/auth/me') {
          identityReads++;
          if (identityReads === 1) {
            if (mode === '401-offline') throw new TypeError('Offline');
            if (mode.endsWith('-logout')) return json({ code: 'UNAUTHORIZED' }, 401);
            if (mode === '401-transfer') return json({ user: { ...managerUser, organizationId: 'new-org' } });
            if (mode.endsWith('-other')) return json({ user: { ...managerUser, id: 'someone-else' } });
          }
          return json({ user: managerUser });
        }
        if (path === '/api/job-cards/job-1/cancel') {
          attempts.push([String(input), String(init?.body)]);
          if (mode.startsWith('401') && attempts.length === 2) return json({ code: 'UNAUTHORIZED', error: 'Private record' }, 401);
          if (!committed && (!mode.endsWith('uncommitted') || attempts.length > 1)) {
            effects++;
            committed = true;
          }
          if (attempts.length === 1) {
            if (racing) await new Promise<void>(resolve => { releasePost = resolve; });
            if (!mode.endsWith('-success')) throw new TypeError('Lost response');
          }
          if (mode === '403' || mode === '404') return json({ code: 'FORBIDDEN', error: 'Private record' }, Number(mode));
          if (mode === 'bad-receipt' && attempts.length === 2) return json(cancelled);
          if (mode === 'wrong-organization' && attempts.length === 2) {
            return json({ ...cancelled, organizationId: 'org-2', followUpJobCardId: replacement });
          }
          return json({ ...cancelled, followUpJobCardId: replacement });
        }
        if (path === '/api/job-cards/job-1') {
          if (committed) terminalReads++;
          if (racing && attempts.length && !sessionDenied) {
            sessionDenied = true;
            await new Promise<void>(resolve => { releaseRead = resolve; });
            if (forbidden) return json({ code: 'FORBIDDEN' }, 403);
            if (missing) return json({ code: 'JOB_CARD_NOT_FOUND' }, 404);
            return json({ code: 'UNAUTHORIZED', error: 'Private record' }, 401);
          }
          if (mode === '401-stale' && identityReads && !staleReturned) {
            staleReturned = true;
            return json(job);
          }
          if (mode === 'opening-401' && terminalReads === 2 && !sessionDenied) {
            sessionDenied = true;
            return json({ code: 'UNAUTHORIZED', error: 'Private record' }, 401);
          }
          if (committed && mode.startsWith('read-')) {
            return json({ code: 'JOB_CARD_NOT_FOUND', error: 'Private record' }, Number(mode.slice(5)));
          }
          return json(committed ? cancelled : job);
        }
        if (path === '/api/notifications/read-by-entity') return json({});
        if (path === '/api/job-cards/job-1/meeting-details') return json(null, 404);
        if (url.includes('/submission-lateness')) return json({ open: null });
        if (url.startsWith('/api/staff?')) return json(staffList);
        return json({ items: [], total: 0, limit: 20, offset: 0 });
      }));
      await act(async () => {
        root.render(<RealtimeProvider eventSourceFactory={() => Object.assign(source, { close() {} })}>
          <JobDetailScreen jobId={job.id} user={managerUser} onRevalidate={revalidate} onChanged={changed} />
        </RealtimeProvider>);
      });
      await settle();
      const click = async (selector: string) => {
        const button = host.querySelector<HTMLElement>(selector);
        expect(button, selector).toBeTruthy();
        await act(async () => { button!.click(); });
        await settle();
      };
      const trigger = '[data-manager-recovery-trigger="true"]';
      await click(trigger);
      await click('input[value="CANCEL"]');
      await act(async () => { host.querySelector<HTMLFormElement>('[data-manager-recovery-form]')!.requestSubmit(); });
      await settle();
      await click('.reason-dialog input[value="RESCHEDULE"]');
      await act(async () => {
        setNativeValue(host.querySelector<HTMLInputElement>('#follow-up-cancel-scheduled-at')!, '2099-01-02T10:30');
        setNativeValue(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')!, 'Klinik talebi');
      });
      const submit = '.reason-dialog button[type=submit]';
      await click(submit);
      expect(attempts).toHaveLength(1);
      expect(attempts[0][0]).toContain('meetingContractVersion=2');
      expect(JSON.parse(attempts[0][1])).toMatchObject({ expectedVersion: job.version, cancelReason: 'Klinik talebi',
        clientActionId: expect.any(String), followUpContinuity: { decision: 'RESCHEDULE' } });
      if (mode === 'realtime' || racing) {
        await act(async () => {
          source.dispatchEvent(new MessageEvent('servora.change', { data: JSON.stringify({
            id: '1', type: 'job.updated', entity: { type: 'job-card', id: job.id },
            resourceKeys: ['job-detail:'+job.id], occurredAt: '2026-11-12T10:00:00.000Z',
          }) }));
        });
        await settle();
        if (racing) {
          expect(releasePost).toBeDefined();
          expect(releaseRead).toBeDefined();
          const postFirst = mode.startsWith('race-post-first');
          await act(async () => { (postFirst ? releasePost : releaseRead)!(); });
          await settle();
          if (forbidden || missing) {
            const readsBeforeRelease = terminalReads;
            await act(async () => { releasePost!(); });
            await settle();
            expect(terminalReads).toBe(readsBeforeRelease);
            expect(changed).not.toHaveBeenCalled();
            expect(host.textContent).not.toContain('Yeni takip ziyareti');
            expect(host.querySelector(trigger)).toBeNull();
            expect(host.querySelector('.reason-dialog')).toBeNull();
            expect(host.textContent).not.toContain(job.title);
            expect(attempts).toHaveLength(1);
            return;
          }
          if (mode === 'race-get-first-late-success') return returnFromSessionLoss();
          if (postFirst) expect(host.textContent).toContain('Sonucu doğrula');
          else expect(host.textContent).toContain('Oturum doğrulanamadı');
          await act(async () => { (postFirst ? releaseRead : releasePost)!(); });
          await settle();
          expect(attempts).toHaveLength(1);
          expect(host.textContent).not.toContain('Yeni takip ziyareti');
          return returnFromSessionLoss();
        }
      } else {
        await click('.reason-dialog button.secondary-button');
        await click('[data-job-detail-committed-refresh] button');
        if (mode.startsWith('read-')) {
          expect(terminalReads).toBeGreaterThan(0);
          expect(host.querySelector(trigger)).toBeNull();
          expect(host.textContent).not.toContain('Klinik talebi');
          expect(host.textContent).not.toContain(job.title);
          expect(attempts).toHaveLength(1);
          return;
        }
        await click(trigger);
      }
      if (mode === 'opening-401') {
        expect(sessionDenied).toBe(true);
        return returnFromSessionLoss();
      }
      if (committed) expect(terminalReads).toBeGreaterThan(0);
      if (mode === 'realtime') {
        await click('.reason-dialog button.secondary-button');
        expect(host.querySelector('[data-job-detail-committed-refresh]')).toBeNull();
        await click(trigger);
      }
      expect(attempts).toHaveLength(1);
      expect(host.querySelector(submit)?.textContent).toContain('Sonucu doğrula');
      expect(host.querySelector<HTMLButtonElement>(submit)?.disabled).toBe(false);
      await click(submit);
      expect(attempts).toEqual([attempts[0], attempts[0]]);
      if (mode.startsWith('401')) return returnFromSessionLoss();
      if (mode === 'bad-receipt' || mode === 'wrong-organization') {
        expect(changed).not.toHaveBeenCalled();
        expect(host.textContent).not.toContain('Yeni takip ziyareti');
        await click(submit);
        expect(attempts).toEqual([attempts[0], attempts[0], attempts[0]]);
      }
      expect(effects).toBe(1);
      expect(host.querySelector('.reason-dialog')).toBeNull();
      if (mode === '403' || mode === '404') {
        expect(host.textContent).not.toContain('Private record');
        expect(host.textContent).not.toContain('Klinik talebi');
        expect(host.textContent).not.toContain('Yeni takip ziyareti');
      } else expect(host.textContent).toContain('Yeni takip ziyareti');
    });

  it.each([false, true])('replays the exact one-off cancellation after losing the response (reopen %s)', async reopen => {
    const job = makeJob({
      status: 'ACCEPTED', engagementKind: 'FOLLOW_UP', oneOffFollowUp: true,
      assignmentOffer: null,
      changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_CHANGED_MIND' }),
    });
    const attempts: unknown[] = [];
    const committed = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/cancel?')) {
        attempts.push([String(input), JSON.parse(String(init?.body))]);
        if (attempts.length === 1) throw new TypeError('Lost response');
        return json({ ...job, status: 'CANCELLED', version: job.version + 1, changeRequest: null });
      }
      const url = withoutSaleCapability(String(input));
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
      throw new Error(`Unexpected ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={managerUser}
          onCommitted={committed}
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

    const cancelRadio = host.querySelector<HTMLInputElement>('input[value="CANCEL"]')!;
    await act(async () => { cancelRadio.click(); });
    await settle();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    // Never two active dialogs stacked at once: recovery form is hidden while ReasonDialog is active
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();
    const reasonDialog = host.querySelector('.reason-dialog');
    expect(reasonDialog).not.toBeNull();

    await act(async () => {
      reasonDialog!.querySelector<HTMLInputElement>('[value="CANCEL_ONCE"]')!.click();
      setNativeValue(reasonDialog!.querySelector('textarea')!, 'Müşteri talebi');
    });
    const submit = async () => {
      await act(async () => { host.querySelector<HTMLButtonElement>('.reason-dialog button[type=submit]')!.click(); });
      await settle();
    };
    await submit();
    expect(attempts).toEqual([[expect.stringContaining('meetingContractVersion=2'), expect.objectContaining({
      cancelReason: 'Müşteri talebi', clientActionId: expect.any(String), expectedVersion: job.version,
      followUpContinuity: { decision: 'CANCEL_ONCE' },
    })]]);
    if (reopen) {
      const close = Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
        .find(button => button.textContent === 'Kapat')!;
      await act(async () => { close.click(); });
      await settle();
      await act(async () => {
        host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
      });
      await settle();
      expect(attempts).toHaveLength(1);
      expect(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')?.value).toBe('Müşteri talebi');
      expect(host.querySelector('.reason-dialog')?.textContent).toContain('Yalnızca bu ziyareti iptal et');
      expect(host.querySelector('.reason-dialog input[type="radio"]')).toBeNull();
    }
    expect(host.textContent).toContain('Sonucu doğrula');
    expect(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')!.readOnly).toBe(true);
    await submit();
    expect(attempts).toEqual([attempts[0], attempts[0]]);
    expect(committed).toHaveBeenCalledTimes(1);
  });

  it('MF-13: CANCEL hands off to ReasonDialog without stacking two active overlays, and cancelling returns to recovery drawer', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      assignmentOffer: null,
      changeRequest: makeChangeRequest({ reasonCode: 'CUSTOMER_CHANGED_MIND' }),
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = withoutSaleCapability(String(input));
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (url.startsWith('/api/job-cards?')) return json({ items: [], total: 0, limit: 20, offset: 0 });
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

    const cancelRadio = host.querySelector<HTMLInputElement>('input[value="CANCEL"]')!;
    await act(async () => { cancelRadio.click(); });
    await settle();

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    // Never two active dialogs stacked at once: recovery form is hidden while ReasonDialog is active
    expect(host.querySelector('[data-manager-recovery-form="true"]')).toBeNull();
    const reasonDialog = host.querySelector('.reason-dialog');
    expect(reasonDialog).not.toBeNull();

    const backButton = Array.from(reasonDialog!.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('Vazgeç'),
    )!;
    await act(async () => { backButton.click(); });
    await settle();

    expect(host.querySelector('.reason-dialog')).toBeNull();
    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('input[value="CANCEL"]')?.checked).toBe(true);
  });

  it('MF-09 & MF-10: handles VERSION_CONFLICT while keeping draft, exposes refresh action, and Staff never sees management recovery', async () => {
    const job = makeJob({
      status: 'ACCEPTED',
      changeRequest: makeChangeRequest(),
    });
    const onRefresh = vi.fn().mockResolvedValue(true);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && url === '/api/job-cards/job-1/change-requests/cr-1/resolve') {
        return json({ error: 'İş güncellendi.', code: 'VERSION_CONFLICT' }, 409);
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
          onRefresh={onRefresh}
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

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="REJECT_CHANGE_REQUEST"]')!.click();
    });
    await settle();

    const rejectTextarea = host.querySelector<HTMLTextAreaElement>('textarea[name="rejectNote"]')!;
    await act(async () => { setNativeValue(rejectTextarea, 'Mevcut plan korunuyor.'); });

    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    // Draft preserved and explicit refresh button exposed
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
    expect(rejectTextarea.value).toBe('Mevcut plan korunuyor.');
    const reloadButton = Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('En güncel bilgileri yükle'),
    );
    expect(reloadButton).toBeDefined();
    await act(async () => { reloadButton!.click(); });
    await settle();
    // Opening read + the explicit conflict reload.
    expect(onRefresh).toHaveBeenCalledTimes(2);

    // Staff user never gets management recovery surface
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={job}
          user={staffUser}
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
    expect(host.querySelector('[data-manager-recovery="true"]')).toBeNull();
  });

  it('runCorrect ReasonDialog rechecks disabled/stale/conflict/unknown safely and never falls through to record-only PATCH', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      engagementKind: null,
      status: 'ACCEPTED',
      description: 'İlk açıklama',
      changeRequest: makeChangeRequest({ reasonCode: 'OTHER' }),
    });
    const patchedBodies: Array<Record<string, unknown>> = [];
    const onUnknownOutcome = vi.fn();
    let mode: 'definitive-error' | 'conflict' | 'unknown' = 'definitive-error';

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH' && url === '/api/job-cards/job-1') {
        patchedBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        if (mode === 'definitive-error') {
          return json({ error: 'İşlem doğrulanamadı.', code: 'VALIDATION_ERROR' }, 400);
        }
        if (mode === 'conflict') {
          return json({ error: 'İş güncellendi.', code: 'VERSION_CONFLICT' }, 409);
        }
        throw new TypeError('Failed to fetch');
      }
      throw new Error(`Unexpected ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    const renderSection = async (opts: { job?: JobCard; disabled?: boolean } = {}) => {
      await act(async () => {
        root.render(
          <ManagerRecoverySection
            job={opts.job ?? job}
            user={managerUser}
            disabled={opts.disabled ?? false}
            onCommitted={vi.fn().mockResolvedValue(undefined)}
            onActionStart={vi.fn()}
            onRefresh={vi.fn().mockResolvedValue(true)}
            onUnknownOutcome={onUnknownOutcome}
            onReassigned={vi.fn()}
            onChanged={vi.fn()}
            loadStaffFn={vi.fn().mockResolvedValue(staffList)}
          />,
        );
      });
      await settle();
    };

    await renderSection();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();
    await act(async () => {
      setNativeValue(host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!, 'Güncel açıklama');
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[name="resolveChangeRequest"]')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    const dialog = host.querySelector('.reason-dialog[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    await act(async () => {
      setNativeValue(dialog.querySelector('textarea')!, 'Kapsam güncellendi.');
    });

    // Disabled blocks confirm and never sends PATCH
    await renderSection({ disabled: true });
    const confirmBtn = Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
      .find((b) => b.textContent === 'Kaydet ve talebi kapat')!;
    expect(confirmBtn.disabled).toBe(true);
    await act(async () => {
      host.querySelector<HTMLFormElement>('.reason-dialog form')!.requestSubmit();
    });
    await settle();
    expect(patchedBodies).toHaveLength(0);

    // Re-enable -> definitive 400 stays inside modal with error (never leaves modal on non-stale/non-unknown)
    await renderSection({ disabled: false });
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
        .find((b) => b.textContent === 'Kaydet ve talebi kapat')!.click();
    });
    await settle();
    expect(patchedBodies).toHaveLength(1);
    expect(patchedBodies[0]?.changeRequestResolution).toEqual({
      changeRequestId: 'cr-1',
      resolution: 'CORRECTED',
      note: 'Kapsam güncellendi.',
    });
    expect(host.querySelector('.reason-dialog[role="dialog"]')).not.toBeNull();
    expect(host.querySelector('.reason-dialog [role="alert"]')?.textContent).toContain('İşlem doğrulanamadı.');

    // Unknown outcome leaves modal safely via onUnknownOutcome
    mode = 'unknown';
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
        .find((b) => b.textContent === 'Kaydet ve talebi kapat')!.click();
    });
    await settle();
    expect(host.querySelector('.reason-dialog[role="dialog"]')).toBeNull();
    expect(onUnknownOutcome).toHaveBeenCalledTimes(1);

    // Reopen and verify VERSION_CONFLICT leaves modal safely to recovery refresh banner
    mode = 'conflict';
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[value="CORRECT"]')!.click();
    });
    await settle();
    await act(async () => {
      setNativeValue(host.querySelector<HTMLTextAreaElement>('textarea[name="description"]')!, 'Güncel açıklama');
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLInputElement>('input[name="resolveChangeRequest"]')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();
    await act(async () => {
      setNativeValue(host.querySelector<HTMLTextAreaElement>('.reason-dialog textarea')!, 'Not tekrar.');
    });
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('.reason-dialog button'))
        .find((b) => b.textContent === 'Kaydet ve talebi kapat')!.click();
    });
    await settle();
    expect(host.querySelector('.reason-dialog[role="dialog"]')).toBeNull();
    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent).toContain('Bu iş başka bir işlemle güncellendi.');
  });
});
