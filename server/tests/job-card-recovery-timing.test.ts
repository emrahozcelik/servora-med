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
  });
});
