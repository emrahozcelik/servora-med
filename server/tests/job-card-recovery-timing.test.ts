import { describe, expect, it } from 'vitest';

import { JobCardService } from '../src/modules/job-cards/service.js';
import type {
  JobAssignmentOfferRecord,
  JobCardActor,
  PersistedJobCardDetail,
} from '../src/modules/job-cards/types.js';

/**
 * RESCUE-004/D1: server-derived recovery timing facts.
 *
 * The detail projection carries one top-level `recoveryTiming` object derived
 * from the request instant the detail already uses. Time only: `VALID` never
 * means "may accept" — permissions, eligibility and occupancy keep their own
 * authorities. The offer projection itself must stay byte-compatible for
 * already-open bundles, so the new fact lives outside `assignmentOffer` and
 * `workflowContext`.
 */

const NOW = new Date('2026-11-24T10:00:00.000Z');
const staff: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
const otherStaff: JobCardActor = { id: 'staff-2', organizationId: 'org-1', role: 'STAFF' };
const manager: JobCardActor = { id: 'manager-1', organizationId: 'org-1', role: 'MANAGER' };

function detail(overrides: Partial<PersistedJobCardDetail> = {}): PersistedJobCardDetail {
  return {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'NEW', version: 2,
    title: 'İmplant seti teslimi', description: null,
    customerId: 'customer-1', contactId: null,
    assignedTo: 'staff-1', createdBy: 'manager-1', priority: 'normal', dueDate: null,
    scheduledAt: '2026-11-24T12:00:00.000Z',
    scheduledEndsAt: '2026-11-24T13:00:00.000Z',
    engagementKind: null,
    sourceJobCardId: null,
    followUpInstructions: null,
    followUpProposedAt: null,
    followUpProposedType: null,
    followUpProposedAssignee: null,
    followUpProposalInstructions: null,
    followUpProposalOrigin: null,
    followUpProposedBy: null,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    organizationTimezone: 'Europe/Istanbul',
    assignee: { id: 'staff-1', name: 'Saha Personeli' },
    customer: { id: 'customer-1', name: 'Demo Dental Klinik' },
    contact: null,
    lifecycle: {
      createdAt: '2026-11-24T08:00:00.000Z',
      acceptedAt: null, acceptedBy: null,
      startedAt: null, submittedAt: null, submittedBy: null, submissionNote: null,
      approvedAt: null, approvedBy: null, approvalNote: null,
      revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
      cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
      followUpCycleEndReason: null,
      invalidatedAt: null, invalidatedBy: null,
      invalidationReasonCode: null, invalidatedFromStatus: null,
    },
    proposer: null,
    earlyStartAuthorization: null,
    changeRequest: null,
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    ...overrides,
  };
}

function offer(overrides: Partial<JobAssignmentOfferRecord> = {}): JobAssignmentOfferRecord {
  return {
    id: 'offer-1',
    state: 'DECLINED',
    openedAt: new Date('2026-11-24T09:00:00.000Z'),
    openedReason: 'DIRECT',
    acceptanceDueAt: new Date('2026-11-24T09:30:00.000Z'),
    urgentReason: null,
    assigneeUserId: 'staff-1',
    assigneeId: 'staff-1',
    assigneeName: 'Saha Personeli',
    closedAt: new Date('2026-11-24T09:10:00.000Z'),
    closeReason: 'SCHEDULE_CONFLICT',
    closeText: 'Aynı saatte başka bir klinik teslimi var.',
    proposedScheduledAt: new Date('2026-11-25T09:00:00.000Z'),
    suggestedSolution: null,
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function serviceWith(
  job: PersistedJobCardDetail,
  clock: () => Date = () => NOW,
): JobCardService {
  return new JobCardService(
    { findJobCardDetail: async () => job } as never,
    clock,
    undefined,
    { enabled: false },
    undefined,
    undefined,
    undefined,
    { enabled: true },
  );
}

describe('RESCUE-004/D1 proposal expiry on the detail projection', () => {
  it('keeps a visible pending proposal VALID strictly before its proposed start', async () => {
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposedScheduledAt: new Date('2026-11-24T10:00:00.001Z') }),
    })).detail(staff, 'job-1');

    expect(result.recoveryTiming).toEqual({
      evaluatedAt: '2026-11-24T10:00:00.000Z',
      proposalStatus: 'VALID',
      scheduledStartPassed: false,
      scheduledEndPassed: false,
      durations: {
        assignmentResponseDeadlineDeltaMs: null,
        scheduledStartDeltaMs: 7_200_000,
        scheduledEndDeltaMs: 10_800_000,
      },
    });
  });

  it('reports EXPIRED at exactly the proposed start, even before the request clock advances', async () => {
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposedScheduledAt: NOW }),
    })).detail(manager, 'job-1');

    expect(result.recoveryTiming.proposalStatus).toBe('EXPIRED');
    expect(result.recoveryTiming.evaluatedAt).toBe(NOW.toISOString());
  });

  it('reports EXPIRED for a proposal whose start already passed', async () => {
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposedScheduledAt: new Date('2026-11-24T09:59:59.999Z') }),
    })).detail(manager, 'job-1');

    expect(result.recoveryTiming.proposalStatus).toBe('EXPIRED');
  });

  it('reports NONE when the job has no offer at all', async () => {
    const result = await serviceWith(detail()).detail(staff, 'job-1');

    expect(result.recoveryTiming.proposalStatus).toBe('NONE');
  });

  it('reports NONE when the latest answer carries no proposal', async () => {
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposedScheduledAt: null }),
    })).detail(manager, 'job-1');

    expect(result.recoveryTiming.proposalStatus).toBe('NONE');
  });

  it('reports NONE once management confirmed the proposal', async () => {
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposalAcceptedAt: new Date('2026-11-24T09:30:00.000Z') }),
    })).detail(manager, 'job-1');

    expect(result.assignmentOffer?.proposedScheduledAt).toBe('2026-11-25T09:00:00.000Z');
    expect(result.recoveryTiming.proposalStatus).toBe('NONE');
  });

  it('reports NONE to a Staff viewer who did not answer the offer', async () => {
    const result = await serviceWith(detail({
      assignedTo: 'staff-2',
      assignee: { id: 'staff-2', name: 'Diğer Personel' },
      assignmentOffer: offer({ assigneeUserId: 'staff-1', assigneeId: 'staff-1' }),
    })).detail(otherStaff, 'job-1');

    // The offer view already hides the other member's answer; the top-level
    // timing fact must not become a side channel.
    expect(result.assignmentOffer?.proposedScheduledAt).toBeNull();
    expect(result.recoveryTiming.proposalStatus).toBe('NONE');
  });
});

describe('RESCUE-004/D1 appointment time facts', () => {
  it('keeps both facts false before the planned interval', async () => {
    const result = await serviceWith(detail()).detail(staff, 'job-1');

    expect(result.recoveryTiming).toMatchObject({
      scheduledStartPassed: false,
      scheduledEndPassed: false,
    });
  });

  it('counts the exact planned start as passed (inclusive boundary)', async () => {
    const result = await serviceWith(detail({
      scheduledAt: '2026-11-24T10:00:00.000Z',
      scheduledEndsAt: '2026-11-24T11:00:00.000Z',
    })).detail(staff, 'job-1');

    expect(result.recoveryTiming.scheduledStartPassed).toBe(true);
    expect(result.recoveryTiming.scheduledEndPassed).toBe(false);
  });

  it('counts the exact planned end as passed (inclusive boundary)', async () => {
    const result = await serviceWith(detail({
      scheduledAt: '2026-11-24T09:00:00.000Z',
      scheduledEndsAt: '2026-11-24T10:00:00.000Z',
    })).detail(staff, 'job-1');

    expect(result.recoveryTiming.scheduledStartPassed).toBe(true);
    expect(result.recoveryTiming.scheduledEndPassed).toBe(true);
  });

  it('leaves the end unknown for a START_ONLY schedule', async () => {
    const result = await serviceWith(detail({
      scheduledAt: '2026-11-24T09:00:00.000Z',
      scheduledEndsAt: null,
    })).detail(staff, 'job-1');

    expect(result.recoveryTiming.scheduledStartPassed).toBe(true);
    expect(result.recoveryTiming.scheduledEndPassed).toBeNull();
  });

  it('leaves both facts unknown for an unscheduled historical job', async () => {
    const result = await serviceWith(detail({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
    })).detail(staff, 'job-1');

    expect(result.recoveryTiming.scheduledStartPassed).toBeNull();
    expect(result.recoveryTiming.scheduledEndPassed).toBeNull();
  });
});

describe('RESCUE-004/D2 recovery timing durations', () => {
  it('reports a signed remaining delta on each side of the exact boundary', async () => {
    const plusOne = await serviceWith(detail({
      scheduledAt: '2026-11-24T10:00:00.001Z',
      scheduledEndsAt: '2026-11-24T11:00:00.000Z',
    })).detail(staff, 'job-1');
    expect(plusOne.recoveryTiming.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: null,
      scheduledStartDeltaMs: 1,
      scheduledEndDeltaMs: 3_600_000,
    });

    const exact = await serviceWith(detail({
      scheduledAt: '2026-11-24T10:00:00.000Z',
      scheduledEndsAt: '2026-11-24T11:00:00.000Z',
    })).detail(staff, 'job-1');
    expect(exact.recoveryTiming.durations.scheduledStartDeltaMs).toBe(0);
    expect(exact.recoveryTiming.durations.scheduledEndDeltaMs).toBe(3_600_000);

    const minusOne = await serviceWith(detail({
      scheduledAt: '2026-11-24T09:59:59.999Z',
      scheduledEndsAt: '2026-11-24T11:00:00.000Z',
    })).detail(staff, 'job-1');
    expect(minusOne.recoveryTiming.durations.scheduledStartDeltaMs).toBe(-1);
  });

  it('keeps start and end deltas independent across the appointment', async () => {
    const upcoming = await serviceWith(detail()).detail(staff, 'job-1');
    expect(upcoming.recoveryTiming.durations).toMatchObject({
      scheduledStartDeltaMs: 7_200_000,
      scheduledEndDeltaMs: 10_800_000,
    });

    const inWindow = await serviceWith(detail({
      scheduledAt: '2026-11-24T09:30:00.000Z',
      scheduledEndsAt: '2026-11-24T10:30:00.000Z',
    })).detail(staff, 'job-1');
    expect(inWindow.recoveryTiming.durations.scheduledStartDeltaMs).toBe(-1_800_000);
    expect(inWindow.recoveryTiming.durations.scheduledEndDeltaMs).toBe(1_800_000);
    expect(inWindow.recoveryTiming.scheduledStartPassed).toBe(true);
    expect(inWindow.recoveryTiming.scheduledEndPassed).toBe(false);

    const past = await serviceWith(detail({
      scheduledAt: '2026-11-24T08:00:00.000Z',
      scheduledEndsAt: '2026-11-24T09:00:00.000Z',
    })).detail(staff, 'job-1');
    expect(past.recoveryTiming.durations.scheduledStartDeltaMs).toBe(-7_200_000);
    expect(past.recoveryTiming.durations.scheduledEndDeltaMs).toBe(-3_600_000);
  });

  it('never guesses an absent or malformed boundary, and each side stays independent', async () => {
    const startOnly = await serviceWith(detail({
      scheduledAt: '2026-11-24T12:00:00.000Z',
      scheduledEndsAt: null,
    })).detail(staff, 'job-1');
    expect(startOnly.recoveryTiming.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: null,
      scheduledStartDeltaMs: 7_200_000,
      scheduledEndDeltaMs: null,
    });

    const unscheduled = await serviceWith(detail({
      type: 'GENERAL_TASK',
      scheduledAt: null,
      scheduledEndsAt: null,
    })).detail(staff, 'job-1');
    expect(unscheduled.recoveryTiming.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: null,
      scheduledStartDeltaMs: null,
      scheduledEndDeltaMs: null,
    });

    const malformedStart = await serviceWith(detail({
      scheduledAt: 'not-an-instant',
      scheduledEndsAt: '2026-11-24T13:00:00.000Z',
    })).detail(staff, 'job-1');
    expect(malformedStart.recoveryTiming.durations.scheduledStartDeltaMs).toBeNull();
    expect(malformedStart.recoveryTiming.durations.scheduledEndDeltaMs).toBe(10_800_000);
  });

  it('counts the response deadline only while the projected offer is OPEN or EXPIRED', async () => {
    const open = await serviceWith(detail({
      assignmentOffer: offer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        acceptanceDueAt: new Date('2026-11-24T10:05:00.000Z'),
      }),
    })).detail(staff, 'job-1');
    expect(open.assignmentOffer?.state).toBe('OPEN');
    expect(open.recoveryTiming.proposalStatus).toBe('NONE');
    expect(open.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs).toBe(300_000);

    const exact = await serviceWith(detail({
      assignmentOffer: offer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        acceptanceDueAt: NOW,
      }),
    })).detail(staff, 'job-1');
    expect(exact.assignmentOffer?.state).toBe('EXPIRED');
    expect(exact.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs).toBe(0);

    const readTimeExpired = await serviceWith(detail({
      assignmentOffer: offer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        acceptanceDueAt: new Date('2026-11-24T09:59:59.999Z'),
      }),
    })).detail(staff, 'job-1');
    expect(readTimeExpired.assignmentOffer?.state).toBe('EXPIRED');
    expect(readTimeExpired.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs).toBe(-1);

    const persistedExpired = await serviceWith(detail({
      assignmentOffer: offer({
        state: 'EXPIRED',
        closedAt: new Date('2026-11-24T09:30:00.000Z'),
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        acceptanceDueAt: new Date('2026-11-24T09:30:00.000Z'),
      }),
    })).detail(manager, 'job-1');
    expect(persistedExpired.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs)
      .toBe(-1_800_000);
  });

  it('leaves the response deadline null once the offer has an answer or is withdrawn', async () => {
    for (const state of ['DECLINED', 'RELEASED', 'ACCEPTED', 'WITHDRAWN'] as const) {
      const result = await serviceWith(detail({
        assignmentOffer: offer({
          state,
          proposedScheduledAt: null,
          acceptanceDueAt: new Date('2026-11-24T10:05:00.000Z'),
        }),
      })).detail(manager, 'job-1');

      expect({ state, deadline: result.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs })
        .toEqual({ state, deadline: null });
    }
  });

  it('derives the deadline from the role-filtered offer view', async () => {
    const result = await serviceWith(detail({
      assignedTo: 'staff-2',
      assignee: { id: 'staff-2', name: 'Diğer Personel' },
      assignmentOffer: offer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        acceptanceDueAt: new Date('2026-11-24T10:05:00.000Z'),
        proposedScheduledAt: new Date('2026-11-25T09:00:00.000Z'),
      }),
    })).detail(otherStaff, 'job-1');

    // The other member's answer stays hidden, while the deadline that is
    // already part of the visible offer projection is counted.
    expect(result.assignmentOffer?.proposedScheduledAt).toBeNull();
    expect(result.recoveryTiming.proposalStatus).toBe('NONE');
    expect(result.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs).toBe(300_000);
  });

  it('recomputes the deltas on a fresh read at a later request instant', async () => {
    let now = NOW;
    const service = serviceWith(detail({
      assignmentOffer: offer({
        state: 'OPEN',
        closedAt: null,
        closeReason: null,
        closeText: null,
        proposedScheduledAt: null,
        acceptanceDueAt: new Date('2026-11-24T10:05:00.000Z'),
      }),
    }), () => now);

    const first = await service.detail(staff, 'job-1');
    now = new Date('2026-11-24T10:04:00.000Z');
    const shifted = await service.detail(staff, 'job-1');

    expect(first.recoveryTiming.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: 300_000,
      scheduledStartDeltaMs: 7_200_000,
      scheduledEndDeltaMs: 10_800_000,
    });
    expect(shifted.recoveryTiming.durations).toEqual({
      assignmentResponseDeadlineDeltaMs: 60_000,
      scheduledStartDeltaMs: 6_960_000,
      scheduledEndDeltaMs: 10_560_000,
    });
    expect(shifted.recoveryTiming.evaluatedAt).toBe('2026-11-24T10:04:00.000Z');
  });

  it('reuses the detail read and never issues a second repository query', async () => {
    let reads = 0;
    const service = new JobCardService(
      {
        findJobCardDetail: async () => {
          reads += 1;
          return detail();
        },
      } as never,
      () => NOW,
      undefined,
      { enabled: false },
      undefined,
      undefined,
      undefined,
      { enabled: true },
    );

    await service.detail(staff, 'job-1');

    expect(reads).toBe(1);
  });
});

describe('RESCUE-004/D1 request clock and wire discipline', () => {
  it('uses the detail request instant and reads the clock exactly once', async () => {
    let calls = 0;
    const clock = () => {
      calls += 1;
      return NOW;
    };
    const result = await serviceWith(detail({
      assignmentOffer: offer({ proposedScheduledAt: NOW }),
    }), clock).detail(manager, 'job-1');

    expect(calls).toBe(1);
    expect(result.recoveryTiming.evaluatedAt).toBe(NOW.toISOString());
    expect(result.recoveryTiming.proposalStatus).toBe('EXPIRED');
  });

  it('keeps the strict nested offer and workflow objects unchanged', async () => {
    const result = await serviceWith(detail({ assignmentOffer: offer() }))
      .detail(manager, 'job-1');

    // Already-open bundles parse `assignmentOffer` and `workflowContext` with
    // exact-key objects; the additive fact must live at the top level only.
    expect(Object.keys(result.assignmentOffer ?? {}).sort()).toEqual([
      'acceptanceDueAt', 'assignee', 'closeReason', 'closeText', 'closedAt', 'id',
      'openedAt', 'proposalAcceptedAt', 'proposedScheduledAt',
      'proposedScheduledEndsAt', 'state', 'suggestedSolution', 'urgentReason',
    ]);
    expect(result.assignmentOffer).not.toHaveProperty('recoveryTiming');
    expect(result.workflowContext).not.toHaveProperty('recoveryTiming');
    expect(Object.keys(result.workflowContext).sort()).toEqual([
      'allowedActions', 'allowedCommands', 'lifecycle', 'startLocationCaptureEnabled',
      'submissionReadiness',
    ]);
    expect(result).toHaveProperty('recoveryTiming');
    // RESCUE-004/D2 stays a typed additive child: no new top-level timing
    // members and no new offer keys.
    expect(Object.keys(result.recoveryTiming).sort()).toEqual([
      'durations', 'evaluatedAt', 'proposalStatus', 'scheduledEndPassed', 'scheduledStartPassed',
    ]);
    expect(Object.keys(result.recoveryTiming.durations).sort()).toEqual([
      'assignmentResponseDeadlineDeltaMs', 'scheduledEndDeltaMs', 'scheduledStartDeltaMs',
    ]);
  });
});

describe('RESCUE-004/D3A risk detail projection', () => {
  it('exposes management risk at exactly the D2 evaluation instant with one clock read', async () => {
    let calls = 0;
    const service = serviceWith(detail(), () => { calls++; return NOW; });
    const result = await service.detail(manager, 'job-1');
    expect(calls).toBe(1);
    expect(result.recoveryRisk?.evaluatedAt).toBe(result.recoveryTiming.evaluatedAt);
    expect(result.recoveryRisk?.overallLevel).toBe('UNKNOWN');
    const admin = await service.detail({ ...manager, role: 'ADMIN' }, 'job-1');
    expect(admin.recoveryRisk).toEqual(result.recoveryRisk);
  });

  it('omits risk completely for staff, including JSON serialization', async () => {
    const result = await serviceWith(detail({ assignmentOffer: offer() })).detail(staff, 'job-1');
    expect(result).not.toHaveProperty('recoveryRisk');
    expect(JSON.parse(JSON.stringify(result))).not.toHaveProperty('recoveryRisk');
  });

  it('keeps D2 and risk aligned at exact offer expiry with the worker not run', async () => {
    const result = await serviceWith(detail({
      scheduledAt: '2026-11-24T11:00:00.000Z',
      scheduledEndsAt: '2026-11-24T12:00:00.000Z',
      assignmentOffer: offer({
        state: 'OPEN', openedAt: new Date('2026-11-24T09:00:00.000Z'),
        acceptanceDueAt: NOW, closedAt: null, closeReason: null,
        closeText: null, proposedScheduledAt: null,
      }),
    })).detail(manager, 'job-1');
    expect(result.assignmentOffer?.state).toBe('EXPIRED');
    expect(result.recoveryTiming.durations.assignmentResponseDeadlineDeltaMs).toBe(0);
    expect(result.recoveryRisk?.overallLevel).toBe('HIGH');
    expect(result.recoveryRisk?.reasons.map(r => r.code)).toContain('OFFER_EXPIRED');
  });
});
