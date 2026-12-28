/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { AssignmentOfferSection } from '../src/jobs/AssignmentOffer';
import { deriveJobWorkflowPresentation } from '../src/jobs/job-workflow-presentation';
import type { AssignmentOffer, JobCard, JobRecoveryTiming } from '../src/jobs/jobs-api';
import {
  buildManagerRecoveryPlan,
  describeAppointmentTimeFact,
  resolveJobRecoveryTiming,
} from '../src/jobs/manager-recovery-policy';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
import type { CurrentUser, StaffMember } from '../src/services/api';
import { withoutSaleCapability, workflowContext } from './fixtures/job-workflow';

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

const staffUser: CurrentUser = {
  ...managerUser,
  id: 'staff-1',
  name: 'Ayşe Personel',
  email: 'ayse@servora.local',
  role: 'STAFF',
  capabilities: { overviewDashboard: false, calendar: true, messaging: false },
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
];

function makeOffer(overrides: Partial<AssignmentOffer> = {}): AssignmentOffer {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: '2026-11-26T08:00:00.000Z',
    acceptanceDueAt: '2026-11-26T10:00:00.000Z',
    urgentReason: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    closedAt: '2026-11-26T08:30:00.000Z',
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Başka ziyaret çakışıyor.',
    suggestedSolution: 'RESCHEDULE_SELF',
    proposedScheduledAt: '2026-11-27T11:00:00.000Z',
    proposedScheduledEndsAt: '2026-11-27T12:00:00.000Z',
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function makeJob(overrides: Partial<JobCard> = {}): JobCard {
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
    scheduledAt: '2026-11-27T13:30:00.000Z',
    scheduledEndsAt: '2026-11-27T14:30:00.000Z',
    engagementKind: null,
    assignee: { id: 'staff-1', name: 'Ayşe Personel' },
    workflowContext: {
      ...workflowContext,
      allowedCommands: ['CANCEL'],
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: {
        ...workflowContext.lifecycle,
        startedAt: null,
      },
    },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: makeOffer(),
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    retrospectiveRecordedAt: null,
    pastMeetingRecordAvailable: false,
    pastMeetingResultPending: false,
    meetingHeldDecisionAvailable: false,
    meetingHeldDeclaration: null,
    recoveryTiming: {
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'VALID',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    },
    ...overrides,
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

function json(body: unknown, status = 200) {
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

describe('RESCUE-004/D1 server-derived recovery timing', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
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
    vi.useRealTimers();
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('contradictory browser clock far in the future still honors server VALID and UPCOMING across policy, Section, Drawer, and AssignmentOffer', async () => {
    // Browser thinks it is year 2035, while server evaluatedAt confirms proposal VALID and appointment UPCOMING.
    vi.setSystemTime(new Date('2035-01-01T00:00:00.000Z'));

    const job = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });

    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });
    expect(plan.proposalStatus).toBe('VALID');
    expect(plan.recommendedId).toBe('ACCEPT_PROPOSED_TIME');
    expect(plan.defaultSelectedId).toBe('ACCEPT_PROPOSED_TIME');

    // AssignmentOfferSection honors server VALID even in year 2035
    await act(async () => {
      root.render(<AssignmentOfferSection job={job} user={managerUser} onReassign={vi.fn()} />);
    });
    expect(host.querySelector('[data-assignment-offer-action="accept-proposal"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal="PENDING"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-appointment-timing="UPCOMING"]')?.textContent)
      .toContain('Planlanan zaman henüz gelmedi');

    // ManagerRecoverySection + Drawer honor server VALID & UPCOMING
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

    expect(host.querySelector('[data-assignment-offer-proposal="PENDING"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-valid="true"]')?.textContent)
      .toContain('Önerilen zaman henüz geçmedi');
    expect(host.querySelector('[data-recovery-appointment-timing="UPCOMING"]')?.textContent)
      .toContain('Planlanan zaman henüz gelmedi');

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const drawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(drawer.querySelector<HTMLInputElement>('input[value="ACCEPT_PROPOSED_TIME"]')?.checked).toBe(true);
    expect(drawer.querySelector('[data-recovery-appointment-timing="UPCOMING"]')?.textContent)
      .toContain('Planlanan zaman henüz gelmedi');
  });

  it('contradictory browser clock far in the past still honors server EXPIRED and END_REACHED', async () => {
    // Browser thinks it is year 2020, while server evaluatedAt says EXPIRED and END_REACHED.
    vi.setSystemTime(new Date('2020-01-01T00:00:00.000Z'));

    const job = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-28T16:00:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: true,
        scheduledEndPassed: true,
      },
    });

    const plan = buildManagerRecoveryPlan({ job, presentation: present(job) });
    expect(plan.proposalStatus).toBe('EXPIRED');
    expect(plan.options.some((o) => o.id === 'ACCEPT_PROPOSED_TIME')).toBe(false);
    expect(plan.defaultSelectedId).toBe('RESCHEDULE');

    await act(async () => {
      root.render(<AssignmentOfferSection job={job} user={managerUser} onReassign={vi.fn()} />);
    });
    expect(host.querySelector('[data-assignment-offer-action="accept-proposal"]')).toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal="EXPIRED"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-expired="true"]')?.textContent)
      .toContain('Önerilen zaman geçti');
    expect(host.querySelector('[data-recovery-appointment-timing="END_REACHED"]')?.textContent)
      .toContain('Planlanan bitiş saati geldi');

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

    expect(host.querySelector('[data-assignment-offer-proposal="EXPIRED"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-appointment-timing="END_REACHED"]')?.textContent)
      .toContain('Planlanan bitiş saati geldi');

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const drawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(drawer.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(drawer.querySelector('[data-recovery-appointment-timing="END_REACHED"]')?.textContent)
      .toContain('Planlanan bitiş saati geldi');
  });

  it('surfaces all appointment boundary states without ever claiming the job has started', () => {
    const startReachedJob = makeJob({
      status: 'NEW',
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
      },
    });
    const startFact = describeAppointmentTimeFact(resolveJobRecoveryTiming(startReachedJob))!;
    expect(startFact.status).toBe('START_REACHED');
    expect(startFact.label).toBe('Planlanan başlangıç saati geldi · bitiş henüz geçmedi');
    expect(startFact.label).not.toContain('başladı');

    const startOnlyReachedJob = makeJob({
      scheduledEndsAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: true,
        scheduledEndPassed: null,
      },
    });
    const startOnlyFact = describeAppointmentTimeFact(resolveJobRecoveryTiming(startOnlyReachedJob))!;
    expect(startOnlyFact.status).toBe('START_REACHED');
    expect(startOnlyFact.label).toBe('Planlanan başlangıç saati geldi · bitiş sınırı bilinmiyor');
    expect(startOnlyFact.label).not.toContain('başladı');

    const startOnlyUpcomingJob = makeJob({
      scheduledEndsAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: null,
      },
    });
    const startOnlyUpcomingFact = describeAppointmentTimeFact(resolveJobRecoveryTiming(startOnlyUpcomingJob))!;
    expect(startOnlyUpcomingFact.status).toBe('UPCOMING');
    expect(startOnlyUpcomingFact.label).toBe('Planlanan zaman henüz gelmedi · bitiş sınırı belirtilmedi');

    const unscheduledGeneralTask = makeJob({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
      dueDate: '2026-12-05',
      assignmentOffer: makeOffer({
        suggestedSolution: 'REASSIGN',
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: null,
      },
    });
    const unscheduledFact = describeAppointmentTimeFact(resolveJobRecoveryTiming(unscheduledGeneralTask))!;
    expect(unscheduledFact.status).toBe('UNKNOWN');
    expect(unscheduledFact.label).toBe('Planlanan zaman sınırı bilinmiyor');

    const contradictoryBoundsJob = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: true,
      },
    });
    const contradictoryFact = describeAppointmentTimeFact(resolveJobRecoveryTiming(contradictoryBoundsJob))!;
    expect(contradictoryFact.status).toBe('UNKNOWN');
    expect(contradictoryFact.label).toBe('Randevu zaman durumu bilinmiyor');
    const plannedUnknownFact = describeAppointmentTimeFact(
      resolveJobRecoveryTiming(contradictoryBoundsJob),
      'planned',
    )!;
    expect(plannedUnknownFact.label).toBe('Planlanan zaman durumu bilinmiyor');
  });

  it('keeps management-only proposal expiry guidance out of the assigned STAFF member view', async () => {
    for (const proposalStatus of ['EXPIRED', 'UNKNOWN'] as const) {
      const job = makeJob({
        recoveryTiming: {
          evaluatedAt: '2026-11-28T16:00:00.000Z',
          proposalStatus,
          scheduledStartPassed: proposalStatus === 'EXPIRED',
          scheduledEndPassed: proposalStatus === 'EXPIRED',
        },
      });
      await act(async () => {
        root.render(<AssignmentOfferSection job={job} user={staffUser} />);
      });
      expect(host.querySelector('[data-assignment-offer-proposal-expired="true"]')).toBeNull();
      expect(host.querySelector('[data-assignment-offer-proposal-unknown="true"]')).toBeNull();
      expect(host.textContent).not.toContain('personelden yeni bir zaman isteyin');
      // Staff-visible offer facts remain rendered.
      expect(host.querySelector('[data-assignment-offer-state="DECLINED"]')?.textContent)
        .toBe('Reddedildi');
    }
  });

  it('clears an unsafe ACCEPT selection after a same-version canonical timing refresh and requires an explicit choice', async () => {
    // Browser clock is far in the future; only server EXPIRED may drive the UI.
    vi.setSystemTime(new Date('2035-01-01T00:00:00.000Z'));
    const sharedProps = {
      user: managerUser,
      onCommitted: vi.fn().mockResolvedValue(undefined),
      onActionStart: vi.fn(),
      onRefresh: vi.fn().mockResolvedValue(true),
      onUnknownOutcome: vi.fn(),
      onReassigned: vi.fn(),
      onChanged: vi.fn(),
      loadStaffFn: vi.fn().mockResolvedValue(staffList),
    };
    const validJob = makeJob();
    await act(async () => {
      root.render(<ManagerRecoverySection job={validJob} {...sharedProps} />);
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    expect(host.querySelector<HTMLInputElement>('input[value="ACCEPT_PROPOSED_TIME"]')?.checked)
      .toBe(true);

    const expiredJob = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-27T14:00:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
      },
    });
    await act(async () => {
      root.render(<ManagerRecoverySection job={expiredJob} {...sharedProps} />);
    });
    await settle();

    const drawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(drawer.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(drawer.querySelector<HTMLInputElement>(
      'input[name="manager-recovery-decision"]:checked',
    )).toBeNull();
    expect(drawer.querySelector('[data-recovery-fields]')).toBeNull();
    expect(drawer.querySelector(
      '[data-recovery-decision="RESCHEDULE"] .manager-recovery-tag--recommended',
    )?.textContent).toContain('Önerilen');
    expect(drawer.querySelector('[data-assignment-offer-proposal-expired="true"]')?.textContent)
      .toContain('Önerilen zaman geçti');

    await act(async () => {
      drawer.querySelector<HTMLButtonElement>('[data-recovery-submit="true"]')!.click();
    });
    await settle();
    expect(drawer.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toContain('Devam etmek için bir karar seçin.');
  });

  it('uses planned-time wording instead of appointment wording for an unscheduled GENERAL_TASK', async () => {
    const job = makeJob({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
      dueDate: '2026-12-05',
      assignmentOffer: makeOffer({
        suggestedSolution: 'REASSIGN',
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
        proposalAcceptedAt: null,
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: null,
      },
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
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const drawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(drawer.textContent).not.toContain('Randevu zaman durumu');
    expect(drawer.textContent).toContain('Planlanan zaman durumu');
    expect(drawer.querySelector('[data-recovery-appointment-timing="UNKNOWN"]')?.textContent)
      .toContain('Planlanan zaman sınırı bilinmiyor');

    await act(async () => {
      root.render(<AssignmentOfferSection job={job} user={managerUser} onReassign={vi.fn()} />);
    });
    expect(host.textContent).not.toContain('Randevu zaman durumu');
    expect(host.textContent).toContain('Planlanan zaman durumu');
  });

  it('legacy/absent/malformed timing keeps pending proposal visible with UNKNOWN cue, omits ACCEPT_PROPOSED_TIME, and recovers when VALID arrives', async () => {
    const legacyJob = makeJob({
      recoveryTiming: undefined,
    });
    const malformedJob = makeJob({
      recoveryTiming: { evaluatedAt: 'not-canonical' } as unknown as JobRecoveryTiming,
    });

    for (const candidateJob of [legacyJob, malformedJob]) {
      const plan = buildManagerRecoveryPlan({ job: candidateJob, presentation: present(candidateJob) });
      expect(plan.proposalStatus).toBe('UNKNOWN');
      expect(plan.options.some((o) => o.id === 'ACCEPT_PROPOSED_TIME')).toBe(false);
      expect(plan.recommendedId).not.toBe('ACCEPT_PROPOSED_TIME');
      expect(plan.defaultSelectedId).toBe('RESCHEDULE');
      expect(plan.unavailableNotes.some((n) => n.includes('doğrulanamadığı için'))).toBe(true);
    }

    await act(async () => {
      root.render(<AssignmentOfferSection job={legacyJob} user={managerUser} onReassign={vi.fn()} />);
    });
    expect(host.querySelector('[data-assignment-offer-action="accept-proposal"]')).toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal="UNKNOWN"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-unknown="true"]')?.textContent)
      .toContain('Önerilen zaman durumu bilinmiyor');

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={legacyJob}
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

    expect(host.querySelector('[data-assignment-offer-proposal="UNKNOWN"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-unknown="true"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-appointment-timing="UNKNOWN"]')).not.toBeNull();

    // Once a server snapshot confirms VALID, ACCEPT_PROPOSED_TIME becomes offered & recommended again.
    const confirmedJob = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:05:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={confirmedJob}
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
    expect(host.querySelector('[data-assignment-offer-proposal="PENDING"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-unknown="true"]')).toBeNull();
  });

  it('preserves JOB-010 OPEN/EXPIRED offer projection regardless of browser clock', async () => {
    vi.setSystemTime(new Date('2035-01-01T00:00:00.000Z'));

    const openOfferJob = makeJob({
      assignmentOffer: makeOffer({
        state: 'OPEN',
        acceptanceDueAt: '2026-11-26T12:00:00.000Z',
        closedAt: null,
        closeReason: null,
        closeText: null,
        suggestedSolution: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
    });

    await act(async () => {
      root.render(<AssignmentOfferSection job={openOfferJob} user={staffUser} />);
    });
    expect(host.querySelector('[data-assignment-offer-state="OPEN"]')?.textContent)
      .toBe('Yanıt bekliyor');

    vi.setSystemTime(new Date('2020-01-01T00:00:00.000Z'));
    const expiredOfferJob = makeJob({
      assignmentOffer: makeOffer({
        state: 'EXPIRED',
        acceptanceDueAt: '2026-11-26T12:00:00.000Z',
        closedAt: null,
        closeReason: null,
        closeText: null,
        suggestedSolution: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
    });

    await act(async () => {
      root.render(<AssignmentOfferSection job={expiredOfferJob} user={staffUser} />);
    });
    expect(host.querySelector('[data-assignment-offer-state="EXPIRED"]')?.textContent)
      .toBe('Yanıtlanmadı');
  });

  it('preserves existing REASSIGN ranking heuristics without re-weighting from scheduledStartPassed', () => {
    const jobWithoutUrgentReason = makeJob({
      assignmentOffer: makeOffer({
        suggestedSolution: 'REASSIGN',
        urgentReason: null,
        proposedScheduledAt: null,
        proposedScheduledEndsAt: null,
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-27T14:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
      },
    });
    const plan = buildManagerRecoveryPlan({
      job: jobWithoutUrgentReason,
      presentation: present(jobWithoutUrgentReason),
    });
    expect(plan.options.slice(0, 2).map((o) => o.id)).toEqual([
      'REASSIGN_KEEP_TIME',
      'REASSIGN_AND_RESCHEDULE',
    ]);
  });

  it('409 ASSIGNMENT_PROPOSAL_EXPIRED triggers shared canonical reload in JobDetailScreen and flips recovery UI to EXPIRED', async () => {
    const initialJob = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'VALID',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    const reloadedExpiredJob = makeJob({
      version: 3,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T11:05:00.000Z',
        proposalStatus: 'EXPIRED',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
      },
    });
    let expiredOnServer = false;
    let detailGetCount = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = withoutSaleCapability(String(input));
      const path = url.split('?')[0] ?? url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/notifications/read-by-entity')) return json({});
      if (url.includes('/delivery-items')) return json({ items: [] });
      if (url.includes('/notes?') || url.includes('/activity?') || url.includes('/overdue-incidents') || url.includes('/follow-ups')) {
        return json({ items: [], total: 0, limit: 50, offset: 0 });
      }
      if (url.includes('/submission-lateness')) return json({ open: null });
      if (url.startsWith('/api/staff?')) return json(staffList);
      if (method === 'POST' && path === '/api/job-cards/job-1/assignment-offers/accept-proposal') {
        expiredOnServer = true;
        return json({
          error: 'Önerilen zaman geçti.',
          code: 'ASSIGNMENT_PROPOSAL_EXPIRED',
        }, 409);
      }
      if (method === 'GET' && path === '/api/job-cards/job-1') {
        detailGetCount += 1;
        return json(expiredOnServer ? reloadedExpiredJob : initialJob);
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

    expect(detailGetCount).toBe(1);
    expect(host.querySelector('[data-assignment-offer-proposal="PENDING"]')).not.toBeNull();

    // Open drawer (one serialized canonical read) and submit ACCEPT_PROPOSED_TIME
    // while the stale client still shows VALID.
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(detailGetCount).toBe(2);
    await act(async () => {
      host.querySelector<HTMLFormElement>('[data-manager-recovery-form="true"]')!.requestSubmit();
    });
    await settle();

    expect(host.querySelector('[data-recovery-submit-error="true"]')?.textContent)
      .toContain('Önerilen zaman geçti.');
    const reloadButton = Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('En güncel bilgileri yükle'));
    expect(reloadButton).toBeDefined();

    // UI-010 D-3: the shared reload fetches canonical truth in place; the drawer
    // stays open, adopts the latest record and drops the no-longer-valid
    // ACCEPT_PROPOSED_TIME selection without choosing another (R-7).
    await act(async () => { reloadButton!.click(); });
    await settle();

    expect(detailGetCount).toBe(3);
    expect(host.querySelector('[data-manager-recovery-form="true"]')).not.toBeNull();
    expect(host.querySelector('[data-recovery-adopted="true"]')?.textContent)
      .toContain('Güncel bilgiler yüklendi.');
    expect(host.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
    expect(host.querySelector('[data-recovery-adopted-decision-removed="true"]')?.textContent)
      .toContain('Seçili karar artık geçerli değil.');
    expect(host.querySelector('[data-assignment-offer-proposal="EXPIRED"]')).not.toBeNull();
    expect(host.querySelector('[data-assignment-offer-proposal-expired="true"]')?.textContent)
      .toContain('Önerilen zaman geçti');

    // Closing and reopening still shows the EXPIRED proposal and never offers
    // ACCEPT_PROPOSED_TIME again.
    await act(async () => {
      Array.from(host.querySelectorAll<HTMLButtonElement>('button'))
        .find((b) => b.textContent?.trim() === 'Vazgeç')!.click();
    });
    await settle();
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();
    expect(detailGetCount).toBe(4);
    expect(host.querySelector('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]')).toBeNull();
  });
});
