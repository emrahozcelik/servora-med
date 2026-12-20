/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JobDetailScreen } from '../src/JobDetail';
import { AssignmentOfferSection } from '../src/jobs/AssignmentOffer';
import {
  parseRecoveryTiming,
  type AssignmentOffer,
  type JobCard,
  type JobRecoveryTiming,
} from '../src/jobs/jobs-api';
import {
  describeAppointmentDurationFacts,
  describeAppointmentTimeFact,
  describeOfferDeadlineDurationFact,
  resolveJobRecoveryTiming,
} from '../src/jobs/manager-recovery-policy';
import { ManagerRecoverySection } from '../src/jobs/ManagerRecoverySection';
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
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: 95_400_000,
        scheduledEndDeltaMs: 99_000_000,
      },
    },
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((next, fail) => {
    resolve = next;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe('RESCUE-004/D2 server-derived recovery durations', () => {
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
    vi.useRealTimers();
  });

  it('parses optional durations safely per field and preserves D1 on legacy or malformed payloads', () => {
    const legacy = parseRecoveryTiming({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'VALID',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    });
    expect(legacy).toEqual({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'VALID',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    });

    const malformedOuter = parseRecoveryTiming({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: true,
      scheduledEndPassed: false,
      durations: ['not-an-object'],
    });
    expect(malformedOuter).toEqual({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: true,
      scheduledEndPassed: false,
    });

    const mixedFields = parseRecoveryTiming({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'EXPIRED',
      scheduledStartPassed: true,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: -0,
        scheduledStartDeltaMs: 1.5,
        scheduledEndDeltaMs: Number.MAX_SAFE_INTEGER + 1,
      },
    });
    expect(mixedFields?.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: 0,
      scheduledStartDeltaMs: null,
      scheduledEndDeltaMs: null,
    });

    const stringAndInfinity = parseRecoveryTiming({
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: '120000',
        scheduledStartDeltaMs: Number.POSITIVE_INFINITY,
        scheduledEndDeltaMs: 7_200_000,
      },
    });
    expect(stringAndInfinity?.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: null,
      scheduledStartDeltaMs: null,
      scheduledEndDeltaMs: 7_200_000,
    });
  });

  it('resolves upcoming, in-window, elapsed, exact-zero, subminute, and START_ONLY appointment bounds without claiming started/completed', () => {
    // In-window: start elapsed 42s, end remaining 2 days 1 hour
    const inWindow = resolveJobRecoveryTiming(makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:42.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: -42_000,
          scheduledEndDeltaMs: 176_400_000,
        },
      },
    }));
    const inWindowFacts = describeAppointmentDurationFacts(inWindow)!;
    expect(inWindowFacts.startSign).toBe('elapsed');
    expect(inWindowFacts.startText).toBe('Planlanan başlangıç: 1 dakikadan az geçti');
    expect(inWindowFacts.endSign).toBe('remaining');
    expect(inWindowFacts.endText).toBe('Planlanan bitiş: 2 gün 1 saat kaldı');
    expect(inWindowFacts.startText).not.toContain('başladı');
    expect(inWindowFacts.endText).not.toContain('tamamlandı');

    // Exact zero start boundary + remaining end
    const zeroStart = resolveJobRecoveryTiming(makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 0,
          scheduledEndDeltaMs: 3_600_000,
        },
      },
    }));
    const zeroStartFacts = describeAppointmentDurationFacts(zeroStart)!;
    // The D1 chip owns the exact boundary sentence; the shared row keeps only
    // the end bound so one instant is not printed twice in the same group.
    expect(zeroStartFacts.startSign).toBeNull();
    expect(zeroStartFacts.startText).toBeNull();
    expect(zeroStartFacts.endText).toBe('Planlanan bitiş: 1 saat kaldı');
    expect(describeAppointmentTimeFact(zeroStart)?.label)
      .toBe('Planlanan başlangıç saati geldi · bitiş henüz geçmedi');

    // START_ONLY: missing end bound must never be guessed even if payload has stale end delta
    const startOnly = resolveJobRecoveryTiming(makeJob({
      scheduledEndsAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: null,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 1_800_000,
          scheduledEndDeltaMs: 5_400_000,
        },
      },
    }));
    expect(startOnly.scheduledStartDeltaMs).toBe(1_800_000);
    expect(startOnly.scheduledEndDeltaMs).toBeNull();
    expect(describeAppointmentDurationFacts(startOnly)).toEqual({
      startSign: 'remaining',
      startText: 'Planlanan başlangıç: 30 dakika kaldı',
      endSign: null,
      endText: null,
    });

    // END_ONLY: a present end bound shows independently and never invents a start
    const endOnly = resolveJobRecoveryTiming(makeJob({
      scheduledAt: null,
      scheduledEndsAt: '2026-11-27T14:30:00.000Z',
      recoveryTiming: {
        evaluatedAt: '2026-11-27T12:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 60_000,
          scheduledEndDeltaMs: 7_200_000,
        },
      },
    }));
    expect(endOnly.scheduledStartDeltaMs).toBeNull();
    expect(endOnly.scheduledEndDeltaMs).toBe(7_200_000);
    expect(describeAppointmentDurationFacts(endOnly)).toEqual({
      startSign: null,
      startText: null,
      endSign: 'remaining',
      endText: 'Planlanan bitiş: 2 saat kaldı',
    });
    expect(describeAppointmentTimeFact(endOnly)?.label).toBe('Planlanan başlangıç bilinmiyor');

    const endOnlyPassed = resolveJobRecoveryTiming(makeJob({
      scheduledAt: null,
      scheduledEndsAt: '2026-11-27T10:30:00.000Z',
      recoveryTiming: {
        evaluatedAt: '2026-11-27T11:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: true,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: null,
          scheduledEndDeltaMs: -3_600_000,
        },
      },
    }));
    expect(endOnlyPassed.scheduledStartDeltaMs).toBeNull();
    expect(endOnlyPassed.scheduledEndDeltaMs).toBe(-3_600_000);

    // Contradictory signs fail closed for D2 while preserving D1 appointmentStatus
    const contradictory = resolveJobRecoveryTiming(makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: -5_000,
          scheduledEndDeltaMs: 5_000,
        },
      },
    }));
    expect(contradictory.appointmentStatus).toBe('UPCOMING');
    expect(contradictory.scheduledStartDeltaMs).toBeNull();
    expect(contradictory.scheduledEndDeltaMs).toBe(5_000);

    // A D1 pair that claims the end passed before the start is contradictory:
    // both planned D2 durations fail closed while the D1 status stays UNKNOWN.
    const contradictoryPair = resolveJobRecoveryTiming(makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: true,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 1_800_000,
          scheduledEndDeltaMs: -1_800_000,
        },
      },
    }));
    expect(contradictoryPair.appointmentStatus).toBe('UNKNOWN');
    expect(contradictoryPair.scheduledStartDeltaMs).toBeNull();
    expect(contradictoryPair.scheduledEndDeltaMs).toBeNull();
  });

  it('suppresses offer deadline countdowns on answered, withdrawn, or terminal jobs', () => {
    for (const state of ['DECLINED', 'RELEASED', 'WITHDRAWN', 'ACCEPTED'] as const) {
      const resolved = resolveJobRecoveryTiming(makeJob({
        assignmentOffer: makeOffer({ state }),
        recoveryTiming: {
          evaluatedAt: '2026-11-26T09:00:00.000Z',
          proposalStatus: 'NONE',
          scheduledStartPassed: false,
          scheduledEndPassed: false,
          durations: {
            assignmentResponseDeadlineDeltaMs: 3_600_000,
            scheduledStartDeltaMs: 9_000_000,
            scheduledEndDeltaMs: 12_600_000,
          },
        },
      }));
      expect(resolved.assignmentResponseDeadlineDeltaMs).toBeNull();
      expect(describeOfferDeadlineDurationFact(resolved)).toBeNull();
    }

    for (const status of ['COMPLETED', 'CANCELLED', 'INVALIDATED'] as const) {
      const resolved = resolveJobRecoveryTiming(makeJob({
        status,
        assignmentOffer: makeOffer({ state: 'EXPIRED', closedAt: null, closeReason: null }),
        recoveryTiming: {
          evaluatedAt: '2026-11-26T10:15:00.000Z',
          proposalStatus: 'NONE',
          scheduledStartPassed: false,
          scheduledEndPassed: false,
          durations: {
            assignmentResponseDeadlineDeltaMs: -900_000,
            scheduledStartDeltaMs: 9_000_000,
            scheduledEndDeltaMs: 12_600_000,
          },
        },
      }));
      expect(resolved.assignmentResponseDeadlineDeltaMs).toBeNull();
      expect(resolved.scheduledStartDeltaMs).toBeNull();
      expect(resolved.scheduledEndDeltaMs).toBeNull();
    }
  });

  it('renders OPEN and EXPIRED acceptance durations with evaluatedAt in normal AssignmentOfferSection and hides them on terminal states or legacy payloads', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2035-01-01T00:00:00.000Z'));

    // OPEN waiting offer with subminute remaining
    await act(async () => {
      root.render(
        <AssignmentOfferSection
          job={makeJob({
            assignmentOffer: makeOffer({
              state: 'OPEN',
              closedAt: null,
              closeReason: null,
              closeText: null,
              suggestedSolution: null,
            }),
            recoveryTiming: {
              evaluatedAt: '2026-11-26T09:59:18.000Z',
              proposalStatus: 'NONE',
              scheduledStartPassed: false,
              scheduledEndPassed: false,
              durations: {
                assignmentResponseDeadlineDeltaMs: 42_000,
                scheduledStartDeltaMs: null,
                scheduledEndDeltaMs: null,
              },
            },
          })}
          user={staffUser}
        />,
      );
    });
    expect(host.textContent).toContain('Kabul için son');
    expect(host.textContent).toContain('Yanıt süresi');
    expect(host.textContent).not.toContain('Kalan süre');
    expect(host.querySelector('[data-assignment-offer-deadline-delta="remaining"]')?.textContent)
      .toBe('1 dakikadan az kaldı');
    expect(host.textContent).toContain('Son değerlendirme');
    expect(host.querySelector('[data-assignment-offer-evaluated-at="true"]')?.getAttribute('datetime'))
      .toBe('2026-11-26T09:59:18.000Z');

    // EXPIRED offer at exact zero boundary for Staff
    await act(async () => {
      root.render(
        <AssignmentOfferSection
          job={makeJob({
            assignmentOffer: makeOffer({
              state: 'EXPIRED',
              closedAt: null,
              closeReason: null,
              closeText: null,
              suggestedSolution: null,
            }),
            recoveryTiming: {
              evaluatedAt: '2026-11-26T10:00:00.000Z',
              proposalStatus: 'NONE',
              scheduledStartPassed: false,
              scheduledEndPassed: false,
              durations: {
                assignmentResponseDeadlineDeltaMs: 0,
                scheduledStartDeltaMs: null,
                scheduledEndDeltaMs: null,
              },
            },
          })}
          user={staffUser}
        />,
      );
    });
    // Exact zero: the dt already names the subject, so the value alone says
    // "doldu" and the row still reads "Yanıt süresi doldu" without repeating it.
    const boundaryRow = host
      .querySelector('[data-assignment-offer-deadline-delta="boundary"]')
      ?.closest('div');
    expect(boundaryRow?.querySelector('dt')?.textContent).toBe('Yanıt süresi');
    expect(boundaryRow?.querySelector('dd [data-assignment-offer-deadline-delta="boundary"]')?.textContent)
      .toBe('doldu');
    expect(
      `${boundaryRow?.querySelector('dt')?.textContent} ${boundaryRow?.querySelector('dd')?.textContent}`,
    ).toBe('Yanıt süresi doldu');

    // DECLINED offer -> no countdown
    await act(async () => {
      root.render(
        <AssignmentOfferSection
          job={makeJob({
            assignmentOffer: makeOffer({ state: 'DECLINED' }),
            recoveryTiming: {
              evaluatedAt: '2026-11-26T09:00:00.000Z',
              proposalStatus: 'NONE',
              scheduledStartPassed: false,
              scheduledEndPassed: false,
              durations: {
                assignmentResponseDeadlineDeltaMs: 3_600_000,
                scheduledStartDeltaMs: null,
                scheduledEndDeltaMs: null,
              },
            },
          })}
          user={staffUser}
        />,
      );
    });
    expect(host.querySelector('[data-assignment-offer-deadline-delta]')).toBeNull();
    expect(host.querySelector('[data-assignment-offer-evaluated-at]')).toBeNull();

    // Legacy OPEN snapshot without durations -> preserves deadline, renders no countdown
    await act(async () => {
      root.render(
        <AssignmentOfferSection
          job={makeJob({
            assignmentOffer: makeOffer({
              state: 'OPEN',
              closedAt: null,
              closeReason: null,
              closeText: null,
              suggestedSolution: null,
            }),
            recoveryTiming: {
              evaluatedAt: '2026-11-26T09:00:00.000Z',
              proposalStatus: 'NONE',
              scheduledStartPassed: false,
              scheduledEndPassed: false,
            },
          })}
          user={managerUser}
        />,
      );
    });
    expect(host.textContent).toContain('Kabul için son');
    expect(host.querySelector('[data-assignment-offer-deadline-delta]')).toBeNull();
  });

  it('shows shared planned durations + evaluatedAt for a change-request-only recovery and drops them on a legacy snapshot', async () => {
    const changeRequest = {
      id: 'request-1',
      reasonCode: 'CUSTOMER_POSTPONED' as const,
      reasonText: 'Klinik teslimatı daha geç bir saate almak istiyor.',
      requestedAt: '2026-11-26T10:30:00.000Z',
      requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    };
    const changeRequestJob = makeJob({
      assignmentOffer: null,
      changeRequest,
      workflowContext: {
        ...workflowContext,
        allowedActions: [...workflowContext.allowedActions, 'RESOLVE_CHANGE_REQUEST'],
      },
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 1_800_000,
          scheduledEndDeltaMs: 3_600_000,
        },
      },
    });

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={changeRequestJob}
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

    const section = host.querySelector('[data-manager-recovery="true"]')!;
    expect(section.querySelector('[data-assignment-offer-recovery]')).toBeNull();
    expect(section.querySelector('[data-change-request="management"]')).not.toBeNull();
    expect(section.querySelector('[data-recovery-start-delta="remaining"]')?.textContent)
      .toBe('Planlanan başlangıç: 30 dakika kaldı');
    expect(section.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 1 saat kaldı');
    expect(section.querySelector('[data-recovery-timing-evaluated-at="true"]')?.getAttribute('datetime'))
      .toBe('2026-11-27T13:00:00.000Z');
    expect(
      section.querySelector('[data-change-request="management"] [data-recovery-appointment-durations]'),
    ).toBeNull();

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={makeJob({
            assignmentOffer: null,
            changeRequest,
            workflowContext: changeRequestJob.workflowContext,
            recoveryTiming: {
              evaluatedAt: '2026-11-26T11:00:00.000Z',
              proposalStatus: 'NONE',
              scheduledStartPassed: false,
              scheduledEndPassed: false,
            },
          })}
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

    const legacy = host.querySelector('[data-manager-recovery="true"]')!;
    expect(legacy.querySelector('[data-change-request="management"]')).not.toBeNull();
    expect(legacy.querySelector('[data-recovery-appointment-durations]')).toBeNull();
    expect(legacy.querySelector('[data-recovery-timing-evaluated-at]')).toBeNull();
  });

  it('renders exactly one offer duration on JobDetail when an OPEN offer coexists with a change request', async () => {
    const changeRequest = {
      id: 'request-1',
      reasonCode: 'CUSTOMER_POSTPONED' as const,
      reasonText: 'Klinik teslimatı daha geç bir saate almak istiyor.',
      requestedAt: '2026-11-26T10:30:00.000Z',
      requestedBy: { id: 'staff-1', name: 'Ayşe Personel' },
    };
    const openOfferJob = makeJob({
      assignmentOffer: makeOffer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        suggestedSolution: null,
      }),
      changeRequest,
      workflowContext: {
        ...workflowContext,
        allowedActions: [...workflowContext.allowedActions, 'RESOLVE_CHANGE_REQUEST'],
      },
      recoveryTiming: {
        evaluatedAt: '2026-11-26T11:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: 1_800_000,
          scheduledStartDeltaMs: 9_000_000,
          scheduledEndDeltaMs: 12_600_000,
        },
      },
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.split('?')[0] === '/api/job-cards/job-1') return json(openOfferJob);
      if (url.startsWith('/api/staff')) return json({ items: staffList });
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="job-1"
          user={managerUser}
          onBack={vi.fn()}
          onOpenJob={vi.fn()}
        />,
      );
    });
    await settle();

    const recovery = host.querySelector('[data-manager-recovery="true"]');
    expect(recovery).not.toBeNull();
    expect(recovery!.querySelector('[data-change-request="management"]')).not.toBeNull();
    // OPEN is not a management recovery offer: the recovery section owns the
    // change request only, while the normal offer section owns the countdown.
    expect(recovery!.querySelector('[data-assignment-offer-recovery]')).toBeNull();
    expect(recovery!.querySelector('[data-assignment-offer-deadline-delta]')).toBeNull();

    const openOffer = host.querySelector(
      'section[data-assignment-offer="OPEN"]:not([data-assignment-offer-recovery])',
    );
    expect(openOffer).not.toBeNull();
    expect(openOffer!.textContent).toContain('Yanıt süresi');
    expect(host.querySelectorAll('[data-assignment-offer-deadline-delta]')).toHaveLength(1);
    expect(openOffer!.querySelector('[data-assignment-offer-deadline-delta="remaining"]')?.textContent)
      .toBe('30 dakika kaldı');

    // The change-request-only shared facts still render the planned durations.
    expect(recovery!.querySelector('[data-recovery-start-delta="remaining"]')?.textContent)
      .toBe('Planlanan başlangıç: 2 saat 30 dakika kaldı');
    expect(recovery!.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 3 saat 30 dakika kaldı');
  });

  it('shows non-redundant durations + evaluatedAt in ManagerRecoverySection and gates drawer durations on settled canonical reads', async () => {
    const firstJob = makeJob({
      assignmentOffer: makeOffer({
        state: 'EXPIRED',
        closedAt: '2026-11-26T10:00:00.000Z',
        closeReason: null,
        closeText: null,
        suggestedSolution: 'REASSIGN',
      }),
      recoveryTiming: {
        evaluatedAt: '2026-11-26T10:15:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: -900_000,
          scheduledStartDeltaMs: 98_100_000,
          scheduledEndDeltaMs: 101_700_000,
        },
      },
    });
    const gate = deferred<boolean>();
    let currentJob = firstJob;
    const onRefresh = vi.fn(() => gate.promise);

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
    await settle();

    const section = host.querySelector('[data-manager-recovery="true"]')!;
    expect(section.querySelector('[data-recovery-start-delta="remaining"]')?.textContent)
      .toBe('Planlanan başlangıç: 1 gün 3 saat kaldı');
    expect(section.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 1 gün 4 saat kaldı');
    expect(section.querySelector('[data-assignment-offer-deadline-delta="elapsed"]')?.textContent)
      .toBe('15 dakika geçti');
    expect(section.querySelector('[data-recovery-timing-evaluated-at="true"]')?.getAttribute('datetime'))
      .toBe('2026-11-26T10:15:00.000Z');

    // Open drawer: while pending, current durations MUST NOT render, while historical timestamp stays
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const pendingForm = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(pendingForm.querySelector('[data-recovery-appointment-durations]')).toBeNull();
    expect(pendingForm.querySelector('[data-assignment-offer-deadline-delta]')).toBeNull();
    const pendingEval = pendingForm.querySelector('[data-recovery-timing-evaluated-at="true"]');
    expect(pendingEval?.getAttribute('data-recovery-timing-current')).toBe('false');
    expect(pendingEval?.getAttribute('datetime')).toBe('2026-11-26T10:15:00.000Z');

    // Settle on same version with newer evaluatedAt & updated durations
    currentJob = makeJob({
      ...firstJob,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: -11_700_000,
          scheduledStartDeltaMs: 0,
          scheduledEndDeltaMs: 3_600_000,
        },
      },
    });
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
      gate.resolve(true);
    });
    await settle();

    const settledForm = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(settledForm.querySelector('[data-recovery-start-delta]')).toBeNull();
    expect(
      settledForm.querySelector('[data-recovery-appointment-timing="START_REACHED"]')?.textContent,
    ).toContain('Planlanan başlangıç saati geldi');
    expect(settledForm.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 1 saat kaldı');
    expect(settledForm.querySelector('[data-assignment-offer-deadline-delta="elapsed"]')?.textContent)
      .toBe('3 saat 15 dakika geçti');
    const settledEval = settledForm.querySelector('[data-recovery-timing-evaluated-at="true"]');
    expect(settledEval?.getAttribute('data-recovery-timing-current')).toBe('true');
    expect(settledEval?.getAttribute('datetime')).toBe('2026-11-27T13:30:00.000Z');
  });

  it('keeps JobDetailScreen drawer durations hidden on canonical read failure and refreshes to same-version latest on retry', async () => {
    const initialTiming: JobRecoveryTiming = {
      evaluatedAt: '2026-11-26T11:00:00.000Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: 95_400_000,
        scheduledEndDeltaMs: 99_000_000,
      },
    };
    const refreshedTiming: JobRecoveryTiming = {
      evaluatedAt: '2026-11-27T14:00:00.000Z',
      proposalStatus: 'NONE',
      scheduledStartPassed: true,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: -1_800_000,
        scheduledEndDeltaMs: 1_800_000,
      },
    };
    let detailCall = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.split('?')[0] === '/api/job-cards/job-1') {
        detailCall += 1;
        if (detailCall === 1) {
          return json(makeJob({ recoveryTiming: initialTiming }));
        }
        if (detailCall === 2) {
          return json({ error: 'Geçici hata' }, 500);
        }
        return json(makeJob({ recoveryTiming: refreshedTiming }));
      }
      if (url === '/api/staff?status=active') {
        return json({ items: staffList });
      }
      if (url === '/api/job-cards/job-1/recovery-staff-candidates?limit=25&offset=0') {
        return json({
          jobCardId: 'job-1',
          jobVersion: 3,
          scheduledAt: '2026-11-27T13:30:00.000Z',
          scheduledEndsAt: '2026-11-27T14:30:00.000Z',
          items: [{ id: 'staff-2', name: 'Mehmet Personel', availability: 'AVAILABLE' }],
          limit: 25,
          offset: 0,
          hasMore: false,
        });
      }
      return json({ items: [], total: 0, limit: 25, offset: 0 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        <JobDetailScreen
          jobId="job-1"
          user={managerUser}
          onBack={vi.fn()}
          onOpenJob={vi.fn()}
        />,
      );
    });
    await settle();

    // Open drawer -> detailCall === 2 fails with 500
    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-manager-recovery-trigger="true"]')!.click();
    });
    await settle();

    const failedDrawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(failedDrawer.querySelector('[data-recovery-canonical-state="error"]')).not.toBeNull();
    expect(failedDrawer.querySelector('[data-recovery-appointment-durations]')).toBeNull();
    const failedEval = failedDrawer.querySelector('[data-recovery-timing-evaluated-at="true"]');
    expect(failedEval?.getAttribute('data-recovery-timing-current')).toBe('false');
    expect(failedEval?.getAttribute('datetime')).toBe('2026-11-26T11:00:00.000Z');

    // Retry -> detailCall === 3 succeeds on same version with newer evaluatedAt and D2 durations
    await act(async () => {
      failedDrawer.querySelector<HTMLButtonElement>('[data-recovery-timing-refresh="true"]')!.click();
    });
    await settle();

    const readyDrawer = host.querySelector('[data-manager-recovery-form="true"]')!;
    expect(readyDrawer.querySelector('[data-recovery-start-delta="elapsed"]')?.textContent)
      .toBe('Planlanan başlangıç: 30 dakika geçti');
    expect(readyDrawer.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 30 dakika kaldı');
    const readyEval = readyDrawer.querySelector('[data-recovery-timing-evaluated-at="true"]');
    expect(readyEval?.getAttribute('data-recovery-timing-current')).toBe('true');
    expect(readyEval?.getAttribute('datetime')).toBe('2026-11-27T14:00:00.000Z');
  });

  it('uses contextual exact-zero copy and keeps the D1 chip phrase unique in the shared facts group', async () => {
    const startZeroJob = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 0,
          scheduledEndDeltaMs: 3_600_000,
        },
      },
    });
    const startZeroTiming = resolveJobRecoveryTiming(startZeroJob);
    const startZeroFacts = describeAppointmentDurationFacts(startZeroTiming)!;
    expect(startZeroFacts.startSign).toBeNull();
    expect(startZeroFacts.startText).toBeNull();
    expect(startZeroFacts.endText).toBe('Planlanan bitiş: 1 saat kaldı');
    expect(describeAppointmentTimeFact(startZeroTiming)?.label)
      .toBe('Planlanan başlangıç saati geldi · bitiş henüz geçmedi');

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={startZeroJob}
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

    const startZeroSection = host.querySelector('[data-manager-recovery="true"]')!;
    expect(
      startZeroSection.querySelector('[data-recovery-appointment-timing="START_REACHED"]')?.textContent,
    ).toContain('Planlanan başlangıç saati geldi');
    expect(
      (startZeroSection.textContent?.match(/Planlanan başlangıç saati geldi/g) ?? []).length,
    ).toBe(1);
    expect(startZeroSection.querySelector('[data-recovery-start-delta]')).toBeNull();
    expect(startZeroSection.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 1 saat kaldı');
    expect(startZeroSection.textContent).not.toContain('sınır geldi');

    const endZeroJob = makeJob({
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: true,
        scheduledEndPassed: true,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: -3_600_000,
          scheduledEndDeltaMs: 0,
        },
      },
    });
    const endZeroTiming = resolveJobRecoveryTiming(endZeroJob);
    const endZeroFacts = describeAppointmentDurationFacts(endZeroTiming)!;
    expect(endZeroFacts.endSign).toBeNull();
    expect(endZeroFacts.endText).toBeNull();
    expect(endZeroFacts.startText).toBe('Planlanan başlangıç: 1 saat geçti');
    expect(describeAppointmentTimeFact(endZeroTiming)?.label).toBe('Planlanan bitiş saati geldi');

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={endZeroJob}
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

    const endZeroSection = host.querySelector('[data-manager-recovery="true"]')!;
    expect(
      endZeroSection.querySelector('[data-recovery-appointment-timing="END_REACHED"]')?.textContent,
    ).toContain('Planlanan bitiş saati geldi');
    expect((endZeroSection.textContent?.match(/Planlanan bitiş saati geldi/g) ?? []).length).toBe(1);
    expect(endZeroSection.querySelector('[data-recovery-end-delta]')).toBeNull();
    expect(endZeroSection.querySelector('[data-recovery-start-delta="elapsed"]')?.textContent)
      .toBe('Planlanan başlangıç: 1 saat geçti');
    expect(endZeroSection.textContent).not.toContain('sınır geldi');
  });

  it('names the missing start in the D1 chip beside a known end and keeps the generic unknown when both bounds are unknown', async () => {
    const endOnlyJob = makeJob({
      scheduledAt: null,
      scheduledEndsAt: '2026-11-27T14:30:00.000Z',
      recoveryTiming: {
        evaluatedAt: '2026-11-27T12:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 60_000,
          scheduledEndDeltaMs: 7_200_000,
        },
      },
    });
    const endOnlyTiming = resolveJobRecoveryTiming(endOnlyJob);
    expect(describeAppointmentDurationFacts(endOnlyTiming)).toEqual({
      startSign: null,
      startText: null,
      endSign: 'remaining',
      endText: 'Planlanan bitiş: 2 saat kaldı',
    });
    expect(describeAppointmentTimeFact(endOnlyTiming)?.label).toBe('Planlanan başlangıç bilinmiyor');

    await act(async () => {
      root.render(
        <ManagerRecoverySection
          job={endOnlyJob}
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

    const endOnlySection = host.querySelector('[data-manager-recovery="true"]')!;
    expect(endOnlySection.querySelector('[data-recovery-appointment-timing="UNKNOWN"]')?.textContent)
      .toContain('Planlanan başlangıç bilinmiyor');
    expect(endOnlySection.querySelector('[data-recovery-start-delta]')).toBeNull();
    expect(endOnlySection.textContent).not.toContain('Planlanan zaman sınırı bilinmiyor');
    expect((endOnlySection.textContent?.match(/Planlanan başlangıç bilinmiyor/g) ?? []).length).toBe(1);
    expect(endOnlySection.querySelector('[data-recovery-end-delta="remaining"]')?.textContent)
      .toBe('Planlanan bitiş: 2 saat kaldı');

    const bothUnknownJob = makeJob({
      scheduledAt: null,
      scheduledEndsAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T12:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: null,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 60_000,
          scheduledEndDeltaMs: 120_000,
        },
      },
    });
    const bothUnknownTiming = resolveJobRecoveryTiming(bothUnknownJob);
    expect(describeAppointmentDurationFacts(bothUnknownTiming)).toBeNull();
    expect(describeAppointmentTimeFact(bothUnknownTiming)?.label).toBe('Planlanan zaman sınırı bilinmiyor');

    const generalTaskJob = makeJob({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
      dueDate: '2026-12-05',
      recoveryTiming: {
        evaluatedAt: '2026-11-27T12:30:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: null,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 60_000,
          scheduledEndDeltaMs: 120_000,
        },
      },
    });
    const generalTaskTiming = resolveJobRecoveryTiming(generalTaskJob);
    expect(describeAppointmentDurationFacts(generalTaskTiming)).toBeNull();
    expect(describeAppointmentTimeFact(generalTaskTiming, 'planned')?.label)
      .toBe('Planlanan zaman sınırı bilinmiyor');
    expect(describeAppointmentTimeFact(generalTaskTiming, 'planned')?.label)
      .not.toContain('Randevu');
  });

  it('fails both planned durations closed when their order contradicts the persisted positive interval', () => {
    const openOffer = makeOffer({
      state: 'OPEN',
      closedAt: null,
      closeReason: null,
      closeText: null,
      suggestedSolution: null,
    });
    const resolveOrderCase = (
      scheduledStartDeltaMs: number,
      scheduledEndDeltaMs: number,
      scheduledStartPassed: boolean,
      scheduledEndPassed: boolean,
    ) => resolveJobRecoveryTiming(makeJob({
      assignmentOffer: openOffer,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed,
        scheduledEndPassed,
        durations: {
          assignmentResponseDeadlineDeltaMs: 900_000,
          scheduledStartDeltaMs,
          scheduledEndDeltaMs,
        },
      },
    }));

    for (const testCase of [
      {
        name: 'both-positive reversed',
        start: 7_200_000,
        end: 3_600_000,
        startPassed: false,
        endPassed: false,
        status: 'UPCOMING',
      },
      {
        name: 'both-negative reversed',
        start: -3_600_000,
        end: -7_200_000,
        startPassed: true,
        endPassed: true,
        status: 'END_REACHED',
      },
      {
        name: 'positive equality',
        start: 3_600_000,
        end: 3_600_000,
        startPassed: false,
        endPassed: false,
        status: 'UPCOMING',
      },
      {
        name: 'zero equality',
        start: 0,
        end: 0,
        startPassed: true,
        endPassed: true,
        status: 'END_REACHED',
      },
    ] as const) {
      const timing = resolveOrderCase(
        testCase.start,
        testCase.end,
        testCase.startPassed,
        testCase.endPassed,
      );
      expect(timing.scheduledStartDeltaMs, testCase.name).toBeNull();
      expect(timing.scheduledEndDeltaMs, testCase.name).toBeNull();
      expect(timing.assignmentResponseDeadlineDeltaMs, testCase.name).toBe(900_000);
      expect(timing.appointmentStatus, testCase.name).toBe(testCase.status);
      expect(describeAppointmentDurationFacts(timing), testCase.name).toBeNull();
      expect(describeOfferDeadlineDurationFact(timing), testCase.name).toEqual({
        sign: 'remaining',
        label: '15 dakika kaldı',
      });
    }

    const validUpcoming = resolveOrderCase(3_600_000, 7_200_000, false, false);
    expect(validUpcoming.scheduledStartDeltaMs).toBe(3_600_000);
    expect(validUpcoming.scheduledEndDeltaMs).toBe(7_200_000);

    const validInWindow = resolveOrderCase(-600_000, 600_000, true, false);
    expect(validInWindow.scheduledStartDeltaMs).toBe(-600_000);
    expect(validInWindow.scheduledEndDeltaMs).toBe(600_000);

    const startOnly = resolveJobRecoveryTiming(makeJob({
      scheduledEndsAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: false,
        scheduledEndPassed: null,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: 1_800_000,
          scheduledEndDeltaMs: null,
        },
      },
    }));
    expect(startOnly.scheduledStartDeltaMs).toBe(1_800_000);
    expect(startOnly.scheduledEndDeltaMs).toBeNull();

    const endOnly = resolveJobRecoveryTiming(makeJob({
      scheduledAt: null,
      recoveryTiming: {
        evaluatedAt: '2026-11-27T13:00:00.000Z',
        proposalStatus: 'NONE',
        scheduledStartPassed: null,
        scheduledEndPassed: false,
        durations: {
          assignmentResponseDeadlineDeltaMs: null,
          scheduledStartDeltaMs: null,
          scheduledEndDeltaMs: 7_200_000,
        },
      },
    }));
    expect(endOnly.scheduledStartDeltaMs).toBeNull();
    expect(endOnly.scheduledEndDeltaMs).toBe(7_200_000);
  });
});
