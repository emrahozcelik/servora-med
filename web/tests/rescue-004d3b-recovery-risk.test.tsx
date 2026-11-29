/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deriveJobWorkflowPresentation } from '../src/jobs/job-workflow-presentation';
import type {
  AssignmentOffer,
  JobCard,
  JobRecoveryRisk,
  RecoveryRiskReason,
} from '../src/jobs/jobs-api';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import {
  buildManagerRecoveryPlan,
  recommendRecoveryDecision,
  type ManagerRecoveryDecisionOption,
} from '../src/jobs/manager-recovery-policy';
import {
  recoveryRiskVerificationLabel,
  resolveRecoveryRiskPresentation,
} from '../src/jobs/recovery-risk-presentation';
import type { RecoveryRiskRefreshView } from '../src/jobs/recovery-risk-refresh';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { workflowContext } from './fixtures/job-workflow';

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

const adminUser: CurrentUser = { ...managerUser, id: 'admin-1', role: 'ADMIN' };

const staffUser: CurrentUser = {
  ...managerUser,
  id: 'staff-1',
  name: 'Ayşe Personel',
  email: 'ayse@servora.local',
  role: 'STAFF',
  capabilities: { overviewDashboard: false, calendar: true, messaging: false },
};

const staffList: StaffMember[] = [{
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
}];

const EVALUATED_AT = '2026-11-29T10:00:00.000Z';
const NEXT_EVALUATION_AT = '2026-11-29T10:30:00.000Z';
const SCHEDULED_AT = '2026-11-29T11:00:00.000Z';
const SCHEDULED_ENDS_AT = '2026-11-29T12:00:00.000Z';

function changeRequestReason(requestedAt = '2026-11-29T09:00:00.000Z'): RecoveryRiskReason {
  return {
    code: 'OPEN_CHANGE_REQUEST',
    level: 'WATCH',
    source: 'CHANGE_REQUEST',
    sourceId: 'req-1',
    facts: { requestedAt, boundaryAt: null },
  };
}

function declinedOfferReason(): RecoveryRiskReason {
  return {
    code: 'OFFER_DECLINED',
    level: 'WATCH',
    source: 'OFFER',
    sourceId: 'offer-1',
    facts: {
      state: 'DECLINED',
      urgentReason: null,
      acceptanceDueAt: '2026-11-29T09:30:00.000Z',
      decisionSinceAt: '2026-11-29T09:10:00.000Z',
      boundaryAt: SCHEDULED_AT,
    },
  };
}

function appointmentEndReachedReason(): RecoveryRiskReason {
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

function missingOfferReason(): RecoveryRiskReason {
  return {
    code: 'MISSING_OFFER',
    level: 'UNKNOWN',
    source: 'OFFER',
    sourceId: null,
    facts: {
      state: null,
      urgentReason: null,
      acceptanceDueAt: null,
      decisionSinceAt: null,
      boundaryAt: null,
    },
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

function risk(
  overallLevel: JobRecoveryRisk['overallLevel'],
  reasons: RecoveryRiskReason[] = [],
  overrides: Partial<JobRecoveryRisk> = {},
): JobRecoveryRisk {
  return {
    policyVersion: 1,
    evaluatedAt: EVALUATED_AT,
    nextEvaluationAt: NEXT_EVALUATION_AT,
    overallLevel,
    reasons,
    ...overrides,
  };
}

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-11-29T08:00:00.000Z',
    acceptanceDueAt: '2026-11-29T09:30:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-11-29T09:10:00.000Z',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka ziyaret çakışıyor.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-11-30T11:00:00.000Z',
    proposedScheduledEndsAt: '2026-11-30T12:00:00.000Z',
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
  const currentRisk = overrides.recoveryRisk;
  return {
    id: 'job-1',
    organizationId: 'org-1',
    organizationTimezone: 'Europe/Istanbul',
    type: 'PRODUCT_DELIVERY',
    status: 'NEW',
    version: 3,
    title: 'Anadolu Dental ürün teslimi',
    description: null,
    customerId: 'cust-1',
    contactId: null,
    customer: { id: 'cust-1', name: 'Anadolu Dental Polikliniği' },
    contact: null,
    assignedTo: 'staff-1',
    createdBy: 'manager-1',
    priority: 'normal',
    dueDate: null,
    scheduledAt: SCHEDULED_AT,
    scheduledEndsAt: SCHEDULED_ENDS_AT,
    engagementKind: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: { ...workflowContext.lifecycle, startedAt: null },
    },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    recoveryTiming: {
      evaluatedAt: currentRisk?.evaluatedAt ?? EVALUATED_AT,
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    },
    ...overrides,
    recoveryRisk: currentRisk,
  };
}

function present(job: JobCard) {
  return deriveJobWorkflowPresentation({
    job,
    user: managerUser,
    workflowContext: job.workflowContext,
    deliveryItems: [],
    meetingDetails: null,
  });
}

function openProps(overrides: Record<string, unknown> = {}) {
  return {
    user: managerUser,
    onCommitted: vi.fn().mockResolvedValue(undefined),
    onActionStart: vi.fn(),
    onRefresh: vi.fn().mockResolvedValue(true),
    onUnknownOutcome: vi.fn(),
    onReassigned: vi.fn(),
    onChanged: vi.fn(),
    loadStaffFn: vi.fn().mockResolvedValue(staffList),
    ...overrides,
  };
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function riskRefresh(
  overrides: Partial<Pick<RecoveryRiskRefreshView, 'stale' | 'refreshing' | 'nextEvaluationAt' | 'retry'>> = {},
): Pick<RecoveryRiskRefreshView, 'stale' | 'refreshing' | 'nextEvaluationAt' | 'retry'> {
  return {
    stale: false,
    refreshing: false,
    nextEvaluationAt: NEXT_EVALUATION_AT,
    retry: vi.fn(),
    ...overrides,
  };
}

describe('RESCUE-004/D3B risk presentation', () => {
  it('presents every level without turning absence or NOT_APPLICABLE into NORMAL', () => {
    expect(resolveRecoveryRiskPresentation(undefined)).toBeNull();
    expect(resolveRecoveryRiskPresentation(risk('NOT_APPLICABLE', [], { nextEvaluationAt: null })))
      .toBeNull();
    expect(resolveRecoveryRiskPresentation(risk('NORMAL', []))?.levelLabel).toBe('Normal');
    expect(resolveRecoveryRiskPresentation(risk('WATCH', [changeRequestReason()]))?.levelLabel)
      .toBe('İzlemede');
    expect(resolveRecoveryRiskPresentation(risk('HIGH', [declinedOfferReason()]))?.levelLabel)
      .toBe('Yüksek');
    expect(resolveRecoveryRiskPresentation(risk('CRITICAL', [appointmentEndReachedReason()]))?.levelLabel)
      .toBe('Kritik');
    expect(resolveRecoveryRiskPresentation(risk('UNKNOWN', [missingOfferReason()]))?.levelLabel)
      .toBe('Bilinmiyor');
  });

  it('keeps stable reason identity, coexisting offer and change-request facts and no duration rows', () => {
    const presentation = resolveRecoveryRiskPresentation(risk('WATCH', [
      declinedOfferReason(),
      changeRequestReason(),
    ]));
    expect(presentation).not.toBeNull();
    expect(presentation!.reasons.map((reason) => reason.code)).toEqual([
      'OFFER_DECLINED',
      'OPEN_CHANGE_REQUEST',
    ]);
    expect(new Set(presentation!.reasons.map((reason) => reason.key)).size)
      .toBe(presentation!.reasons.length);
    expect(presentation!.reasons[0]?.facts.map((fact) => fact.label)).toContain('Teklif durumu');
    expect(presentation!.reasons[0]?.facts.map((fact) => fact.label)).not.toContain('Kalan süre');
    expect(presentation!.reasons[1]?.facts.map((fact) => fact.label)).toContain('Talep zamanı');
  });

  it('keeps stale verification distinct from a server UNKNOWN level', () => {
    expect(recoveryRiskVerificationLabel({ hasRisk: true, stale: true, refreshing: false }))
      .toContain('güncel değil');
    expect(recoveryRiskVerificationLabel({ hasRisk: true, stale: false, refreshing: true }))
      .toContain('doğrulanıyor');
    expect(recoveryRiskVerificationLabel({ hasRisk: true, stale: false, refreshing: false }))
      .toBeNull();
    const unknown = resolveRecoveryRiskPresentation(risk('UNKNOWN', [missingOfferReason()]));
    expect(unknown?.levelLabel).toBe('Bilinmiyor');
    expect(unknown?.summary).toContain('doğrulanamıyor');
  });
});

describe('RESCUE-004/D3B risk-aware recommendation', () => {
  function option(id: ManagerRecoveryDecisionOption['id']): ManagerRecoveryDecisionOption {
    return {
      id,
      label: id,
      description: '',
      recommended: false,
      suggestedByStaff: false,
      destructive: id === 'CANCEL',
    };
  }
  const baseOptions = [
    option('RESCHEDULE'),
    option('REASSIGN_KEEP_TIME'),
    option('REOFFER'),
    option('CANCEL'),
  ];

  function recommend(overrides: Partial<Parameters<typeof recommendRecoveryDecision>[0]> = {}) {
    return recommendRecoveryDecision({
      options: baseOptions,
      recommendedId: 'RESCHEDULE',
      risk: risk('WATCH', [declinedOfferReason()]),
      riskStatus: 'verified',
      appointmentStatus: 'UPCOMING',
      suggestedSolution: null,
      changeRequestReason: null,
      hasOpenChangeRequest: false,
      verifiedSameTimeCandidateAvailable: true,
      ...overrides,
    });
  }

  it('prefers a verified same-time candidate over movement for a declined offer', () => {
    const result = recommend();
    expect(result.recommendedId).toBe('REASSIGN_KEEP_TIME');
    expect(result.sameTimeCandidatePreferred).toBe(true);
    expect(result.note).toContain('zamanı değiştirmeden');
  });

  it('does not override an accepted valid proposal or a staff reschedule suggestion', () => {
    expect(recommend({
      recommendedId: 'ACCEPT_PROPOSED_TIME',
      risk: risk('NORMAL', []),
    }).recommendedId).toBe('ACCEPT_PROPOSED_TIME');
    expect(recommend({ suggestedSolution: 'RESCHEDULE_SELF' }).recommendedId).toBe('RESCHEDULE');
    expect(recommend({ suggestedSolution: 'CANCEL_REQUEST' }).recommendedId).toBe('RESCHEDULE');
  });

  it('respects a started or already-ended appointment and open request', () => {
    expect(recommend({ appointmentStatus: 'END_REACHED' }).recommendedId).toBe('RESCHEDULE');
    expect(recommend({ appointmentStatus: 'START_REACHED' }).recommendedId).toBe('RESCHEDULE');
    expect(recommend({ hasOpenChangeRequest: true }).recommendedId).toBe('RESCHEDULE');
    expect(recommend({ changeRequestReason: 'CUSTOMER_POSTPONED' }).recommendedId)
      .toBe('RESCHEDULE');
  });

  it('does not treat unknown or partial availability as a verified candidate', () => {
    expect(recommend({ verifiedSameTimeCandidateAvailable: false }).recommendedId)
      .toBe('RESCHEDULE');
    expect(recommend({ risk: undefined }).recommendedId).toBe('RESCHEDULE');
    expect(recommend({ riskStatus: 'stale' }).recommendedId).toBe('RESCHEDULE');
  });

  it('never invents a mandatory CANCEL from critical risk', () => {
    const result = recommend({
      recommendedId: 'CANCEL',
      risk: risk('CRITICAL', [appointmentEndReachedReason()]),
    });
    expect(result.recommendedId).toBe('CANCEL');
    const noCandidate = recommend({
      risk: risk('CRITICAL', [appointmentEndReachedReason()]),
      verifiedSameTimeCandidateAvailable: false,
    });
    expect(noCandidate.recommendedId).toBe('RESCHEDULE');
  });

  it('adds a risk note to the plan but keeps admission unchanged', () => {
    const job = makeJob({ recoveryRisk: risk('WATCH', [changeRequestReason()]) });
    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });
    expect(plan.riskLevel).toBe('WATCH');
    expect(plan.riskNote).toContain('Sunucu risk değerlendirmesi');
    expect(plan.riskNote).toContain('tek başına bir komutu zorunlu kılmaz');
    expect(plan.options.map((option) => option.id)).toContain('CANCEL');
    expect(plan.recommendedId).not.toBe('CANCEL');
    const stale = buildManagerRecoveryPlan({
      job,
      presentation: present(job),
      riskStatus: 'stale',
    });
    expect(stale.riskLevel).toBeNull();
    expect(stale.riskNote).toContain('güncel değil');
  });
});

describe('RESCUE-004/D3B manager risk surface', () => {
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

  it('shows the risk panel to management only and hides NOT_APPLICABLE', async () => {
    const job = makeJob({ recoveryRisk: risk('NORMAL', []) });
    await act(async () => {
      root.render(<ManagerRecoverySection job={job} {...openProps()} />);
    });
    expect(host.querySelector('[data-recovery-risk-panel="true"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-risk-level="NORMAL"]')).not.toBeNull();
    expect(host.textContent).toContain('Randevu riski');

    await act(async () => {
      root.render(<ManagerRecoverySection job={job} {...openProps({ user: staffUser })} />);
    });
    expect(host.querySelector('[data-recovery-risk-panel="true"]')).toBeNull();
    expect(host.querySelector('[data-manager-recovery="true"]')).toBeNull();

    await act(async () => {
      root.render(<ManagerRecoverySection
        job={makeJob({ recoveryRisk: risk('NOT_APPLICABLE', [], { nextEvaluationAt: null }) })}
        {...openProps({ user: adminUser })}
      />);
    });
    expect(host.querySelector('[data-recovery-risk-panel="true"]')).toBeNull();
  });

  it('renders stale risk explicitly and exposes the canonical retry control', async () => {
    const retry = vi.fn();
    const job = makeJob({
      recoveryRisk: risk('WATCH', [declinedOfferReason(), changeRequestReason()]),
      assignmentOffer: makeOffer(),
      changeRequest: {
        id: 'req-1',
        reasonCode: 'OTHER',
        reasonText: 'Saat uygun değil.',
        requestedAt: '2026-11-29T09:00:00.000Z',
        requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
      },
      workflowContext: {
        ...workflowContext,
        allowedCommands: ['CANCEL'],
        allowedActions: ['RESOLVE_CHANGE_REQUEST'],
        lifecycle: { ...workflowContext.lifecycle, startedAt: null },
      },
    });
    await act(async () => {
      root.render(<ManagerRecoverySection
        job={job}
        {...openProps()}
        riskRefresh={riskRefresh({ stale: true, retry })}
      />);
    });
    const panel = host.querySelector('[data-recovery-risk-panel="true"]');
    expect(panel?.getAttribute('data-recovery-risk-stale')).toBe('true');
    expect(panel?.querySelector('[data-recovery-risk-stale-note="true"]')).not.toBeNull();
    expect(panel?.textContent).toContain('Risk bilgisi güncel değil');
    const reasons = panel?.querySelectorAll('[data-recovery-risk-reason]') ?? [];
    expect(reasons).toHaveLength(2);
    expect(panel?.querySelector('[data-recovery-risk-reason="OFFER_DECLINED"]')).not.toBeNull();
    expect(panel?.querySelector('[data-recovery-risk-reason="OPEN_CHANGE_REQUEST"]')).not.toBeNull();

    await act(async () => {
      panel?.querySelector<HTMLButtonElement>('[data-recovery-risk-refresh="true"]')?.click();
    });
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('keeps the manager selection when a newer risk snapshot arrives', async () => {
    const offer = makeOffer();
    const oldJob = makeJob({
      assignmentOffer: offer,
      recoveryRisk: risk('WATCH', [declinedOfferReason()]),
    });
    await act(async () => {
      root.render(<ManagerRecoverySection job={oldJob} {...openProps()} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    const form = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    const reschedule = form.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]');
    expect(reschedule).not.toBeNull();
    await act(async () => {
      reschedule!.click();
    });
    expect(form.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')?.checked).toBe(true);

    const newJob = {
      ...oldJob,
      recoveryRisk: risk('HIGH', [declinedOfferReason(), approachingReason()], {
        evaluatedAt: '2026-11-29T10:05:00.000Z',
        nextEvaluationAt: '2026-11-29T10:35:00.000Z',
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-29T10:05:00.000Z',
        proposalStatus: 'VALID' as const,
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    };
    await act(async () => {
      root.render(<ManagerRecoverySection job={newJob} {...openProps()} />);
    });
    await settle();
    const currentForm = host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!;
    expect(currentForm.querySelector<HTMLInputElement>('input[value="RESCHEDULE"]')?.checked)
      .toBe(true);
    expect(currentForm.querySelector('[data-recovery-risk-level="HIGH"]')).not.toBeNull();
    expect(currentForm.querySelector<HTMLInputElement>('input[value="CANCEL"]:checked')).toBeNull();
  });

  it('keeps an UNKNOWN risk distinct from a stale refresh and preserves all reasons', async () => {
    const unknownJob = makeJob({
      recoveryRisk: risk('UNKNOWN', [missingOfferReason()], { nextEvaluationAt: null }),
    });
    await act(async () => {
      root.render(<ManagerRecoverySection job={unknownJob} {...openProps()} />);
    });
    const unknownPanel = host.querySelector('[data-recovery-risk-panel="true"]');
    expect(unknownPanel?.getAttribute('data-recovery-risk-level')).toBe('UNKNOWN');
    expect(unknownPanel?.querySelector('[data-recovery-risk-stale-note="true"]')).toBeNull();
    expect(unknownPanel?.textContent).toContain('Bilinmiyor');
    expect(unknownPanel?.querySelector('[data-recovery-risk-reason="MISSING_OFFER"]')).not.toBeNull();

    await act(async () => {
      root.render(<ManagerRecoverySection
        job={unknownJob}
        {...openProps()}
        riskRefresh={riskRefresh({ stale: true, nextEvaluationAt: null })}
      />);
    });
    const stalePanel = host.querySelector('[data-recovery-risk-panel="true"]');
    expect(stalePanel?.getAttribute('data-recovery-risk-level')).toBe('UNKNOWN');
    expect(stalePanel?.querySelector('[data-recovery-risk-stale-note="true"]')).not.toBeNull();
  });
});
