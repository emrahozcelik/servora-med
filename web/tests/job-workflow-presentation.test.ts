import { describe, expect, it } from 'vitest';

import {
  deriveCompactWorkflowSummary,
  deriveJobWorkflowPresentation,
  requirementLabels,
  requiresMandatoryFollowUpProposal,
} from '../src/jobs/job-workflow-presentation';
import { jobStatusLabels } from '../src/jobs/job-labels';
import type {
  JobCard,
  JobCardStatus,
  JobLifecycleFacts,
  MeetingDetails,
  JobWorkflowContext,
  LifecycleCommand,
  SubmissionRequirement,
} from '../src/jobs/jobs-api';
import type { CurrentUser } from '../src/services/api';
import { workflowContext } from './fixtures/job-workflow';

const staff: CurrentUser = {
  id: 's1', organizationId: 'org-1', name: 'Ayşe Personel', email: 'ayse@example.com',
  role: 'STAFF', mustChangePassword: false, isActive: true, version: 1,
};
const manager: CurrentUser = {
  id: 'm1', organizationId: 'org-1', name: 'Mehmet Yönetici', email: 'mehmet@example.com',
  role: 'MANAGER', mustChangePassword: false, isActive: true, version: 1,
};
const admin: CurrentUser = { ...manager, id: 'a1', name: 'Admin', role: 'ADMIN' };

const baseJob: JobCard = {
  id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'IN_PROGRESS',
  version: 1, title: 'ABC Klinik teslimi', description: null, customerId: 'c1',
  contactId: null, assignedTo: 's1', createdBy: 's1', priority: 'normal', dueDate: null,
  assignee: { id: 's1', name: 'Ayşe Personel' }, customer: { id: 'c1', name: 'ABC Klinik' },
  contact: null, workflowContext,
  followUpContext: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
};

function contextWith(partial: Partial<JobWorkflowContext>): JobWorkflowContext {
  return {
    ...workflowContext,
    ...partial,
    lifecycle: partial.lifecycle
      ? { ...workflowContext.lifecycle, ...partial.lifecycle }
      : workflowContext.lifecycle,
    submissionReadiness: partial.submissionReadiness === undefined
      ? workflowContext.submissionReadiness
      : partial.submissionReadiness,
  };
}

function jobWith(partial: Partial<JobCard> & {
  workflowContext?: JobWorkflowContext;
}): JobCard {
  return {
    ...baseJob,
    ...partial,
    workflowContext: partial.workflowContext ?? baseJob.workflowContext,
  };
}

function derive(job: JobCard, user: CurrentUser = staff, meetingDetails: MeetingDetails | null = null) {
  return deriveJobWorkflowPresentation({
    job,
    user,
    workflowContext: job.workflowContext,
    deliveryItems: [],
    meetingDetails,
  });
}

function jobAt(status: JobCardStatus, lifecycle: JobLifecycleFacts) {
  return jobWith({ status, workflowContext: contextWith({ lifecycle }) });
}

describe('deriveJobWorkflowPresentation', () => {
  it('requires a proposal for POSITIVE or unsuccessful visit-cycle sales meetings (JOB-008)', () => {
    for (const engagementKind of ['CUSTOMER_VISIT', 'FOLLOW_UP'] as const) {
      const job = { type: 'SALES_MEETING' as const, engagementKind };
      expect(requiresMandatoryFollowUpProposal(job, {
        outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
      })).toBe(true);
      expect(requiresMandatoryFollowUpProposal(job, {
        outcome: 'POSITIVE', unsuccessfulReason: null,
      })).toBe(true);
      expect(requiresMandatoryFollowUpProposal(job, {
        outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: null,
      })).toBe(false);
      for (const outcome of ['NO_DECISION', 'NOT_INTERESTED'] as const) {
        expect(requiresMandatoryFollowUpProposal(job, { outcome, unsuccessfulReason: null })).toBe(false);
      }
      expect(requiresMandatoryFollowUpProposal(job)).toBe(false);
    }
    for (const input of [
      { type: 'SALES_MEETING' as const, engagementKind: 'TRAINING' as const },
      { type: 'SALES_MEETING' as const, engagementKind: 'PRODUCT_DEMO' as const },
      { type: 'SALES_MEETING' as const, engagementKind: 'SALES_MEETING' as const },
      { type: 'SALES_MEETING' as const, engagementKind: 'OTHER' as const },
      { type: 'GENERAL_TASK' as const, engagementKind: null },
      { type: 'PRODUCT_DELIVERY' as const, engagementKind: null },
    ]) {
      expect(requiresMandatoryFollowUpProposal(input)).toBe(false);
      expect(requiresMandatoryFollowUpProposal(input, {
        outcome: 'POSITIVE', unsuccessfulReason: null,
      })).toBe(false);
    }
  });

  it('marks acceptance missing only when execution exists without an accepted timestamp', () => {
    const model = derive(jobWith({
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null,
          acceptedBy: null,
          startedAt: '2026-07-17T09:00:00.000Z',
        },
      }),
    }));
    expect(model.phaseItems.map(({ label, state }) => [label, state])).toEqual([
      ['Atandı', 'complete'], ['Kabul bilgisi kaydedilmemiş', 'skipped'],
      ['Uygulanıyor', 'current'], ['Yönetici kontrolü', 'upcoming'],
      ['Tamamlandı', 'upcoming'],
    ]);
    expect(model.currentPhase).toBe('EXECUTION');
    expect(model.phaseItems.map(({ label }) => label).join(' ')).not.toContain('Planlama atlandı');
  });

  it('shows acceptance complete when an accepted timestamp exists', () => {
    const model = derive(jobWith({
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: '2026-07-17T09:00:00.000Z',
        },
      }),
    }));
    expect(model.phaseItems.map(({ phase, label, state }) => [phase, label, state])).toEqual([
      ['CREATED', 'Atandı', 'complete'],
      ['ACCEPTANCE', 'Kabul edildi', 'complete'],
      ['EXECUTION', 'Uygulanıyor', 'current'],
      ['REVIEW', 'Yönetici kontrolü', 'upcoming'],
      ['COMPLETION', 'Tamamlandı', 'upcoming'],
    ]);
  });

  it('maps NEW and ACCEPTED to the correct current phases', () => {
    const created = derive(jobWith({
      status: 'NEW',
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null, acceptedBy: null, startedAt: null,
        },
        submissionReadiness: null,
      }),
    }));
    expect(created.currentPhase).toBe('CREATED');
    expect(created.phaseItems.map(({ label, state }) => [label, state])).toEqual([
      ['Atandı', 'current'], ['Kabul edildi', 'upcoming'],
      ['Uygulanıyor', 'upcoming'], ['Yönetici kontrolü', 'upcoming'],
      ['Tamamlandı', 'upcoming'],
    ]);
    expect(created.terminalState).toBeNull();

    const accepted = derive(jobWith({
      status: 'ACCEPTED',
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: null,
        },
        submissionReadiness: null,
      }),
    }));
    expect(accepted.currentPhase).toBe('ACCEPTANCE');
    expect(accepted.phaseItems.map(({ state }) => state)).toEqual([
      'complete', 'current', 'upcoming', 'upcoming', 'upcoming',
    ]);
  });

  it('uses server allowedCommands as the only acceptance/start visibility authority', () => {
    const scheduledInThePast = '2020-01-01T00:00:00.000Z';
    const serverHidesAcceptance = derive(jobWith({
      status: 'NEW',
      scheduledAt: scheduledInThePast,
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        submissionReadiness: null,
      }),
    }));
    expect(serverHidesAcceptance.primaryTransition).toBeNull();
    expect(serverHidesAcceptance.secondaryTransitions.map(({ command }) => command))
      .toEqual(['CANCEL']);

    const serverAllowsAcceptance = derive(jobWith({
      status: 'NEW',
      scheduledAt: scheduledInThePast,
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        submissionReadiness: null,
      }),
    }));
    expect(serverAllowsAcceptance.primaryTransition?.command).toBe('ACCEPT_ASSIGNMENT');
    expect(serverAllowsAcceptance.secondaryTransitions.map(({ command }) => command))
      .toEqual(['CANCEL']);

    const serverHidesStart = derive(jobWith({
      status: 'ACCEPTED',
      scheduledAt: scheduledInThePast,
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        lifecycle: {
          acceptedAt: '2020-01-01T00:00:00.000Z',
          acceptedBy: { id: staff.id, name: staff.name },
          startedAt: null,
        },
        submissionReadiness: null,
      }),
    }));
    expect(serverHidesStart.primaryTransition).toBeNull();
    expect(serverHidesStart.secondaryTransitions.map(({ command }) => command))
      .toEqual(['CANCEL']);
  });

  it.each([
    ['ADMIN', admin],
    ['MANAGER', manager],
    ['unassigned STAFF', { ...staff, id: 's2' }],
  ] as const)('hides START from %s on an ACCEPTED JobCard', (_label, user) => {
    const accepted = jobWith({
      status: 'ACCEPTED',
      assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: null,
        },
        submissionReadiness: null,
      }),
    });

    const model = derive(accepted, user);

    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map(({ command }) => command)).toEqual(['CANCEL']);
  });

  it('keeps START as the primary action for the assigned eligible STAFF user', () => {
    const accepted = jobWith({
      status: 'ACCEPTED',
      assignedTo: staff.id,
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: staff.id, name: staff.name },
          startedAt: null,
        },
        submissionReadiness: null,
      }),
    });

    const model = derive(accepted, staff);

    expect(model.primaryTransition?.command).toBe('START');
    expect(model.secondaryTransitions.map(({ command }) => command)).toEqual(['CANCEL']);
  });

  it('shows a revision loop until the work is submitted again', () => {
    const lifecycle = {
      ...workflowContext.lifecycle,
      submittedAt: '2026-07-17T10:00:00.000Z',
      revisionRequestedAt: '2026-07-17T10:30:00.000Z',
      revisionRequestedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      revisionReason: 'İkinci miktarı düzeltin',
    };
    expect(derive(jobAt('REVISION_REQUESTED', lifecycle)).revisionLoop)
      .toEqual({
        active: true, returnedFrom: 'REVIEW', returnedTo: 'EXECUTION',
        reason: 'İkinci miktarı düzeltin',
        actorName: 'Mehmet Yönetici',
        at: '2026-07-17T10:30:00.000Z',
      });
    expect(derive(jobAt('IN_PROGRESS', lifecycle)).revisionLoop?.active).toBe(true);
    expect(derive(jobAt('WAITING_APPROVAL', {
      ...lifecycle, submittedAt: '2026-07-17T11:00:00.000Z',
    })).revisionLoop).toBeNull();
  });

  it('suppresses an active revision loop after cancellation', () => {
    const lifecycle = {
      ...workflowContext.lifecycle,
      submittedAt: '2026-07-17T10:00:00.000Z',
      revisionRequestedAt: '2026-07-17T10:30:00.000Z',
      revisionRequestedBy: { id: 'm1', name: 'Mehmet Yönetici' },
      revisionReason: 'Miktarı düzeltin',
      cancelledAt: '2026-07-17T11:00:00.000Z',
      cancelledBy: { id: 'm1', name: 'Mehmet Yönetici' },
      cancelReason: 'Teslimat iptal edildi',
      cancelledFromStatus: 'REVISION_REQUESTED' as const,
    };
    const model = derive(jobAt('CANCELLED', lifecycle));

    expect(model.revisionLoop).toBeNull();
    expect(model.terminalDetails).toMatchObject({
      kind: 'CANCELLED',
      actorName: 'Mehmet Yönetici',
      at: '2026-07-17T11:00:00.000Z',
      reason: 'Teslimat iptal edildi',
      sourceStatus: 'REVISION_REQUESTED',
      sourceLabel: 'Düzeltme istendi',
    });
    expect(model.primaryTransition).toBeNull();
    expect(model.requirements).toEqual([]);
  });

  it('marks execution as attention while revision is requested', () => {
    const model = derive(jobWith({
      status: 'REVISION_REQUESTED',
      workflowContext: contextWith({
        allowedCommands: ['RESUME', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null,
          acceptedBy: null,
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          revisionRequestedAt: '2026-07-17T10:30:00.000Z',
          revisionReason: 'Miktarı düzeltin',
        },
      }),
    }));
    expect(model.currentPhase).toBe('EXECUTION');
    expect(model.phaseItems.find((item) => item.phase === 'EXECUTION')?.state).toBe('attention');
  });

  it('uses exact consequence-led manager transitions without changing permissions', () => {
    const managerWaitingJob = jobWith({
      type: 'GENERAL_TASK', status: 'WAITING_APPROVAL',
      workflowContext: contextWith({
        allowedCommands: [
          'APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL',
        ],
        allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
      }),
    });
    const model = derive(managerWaitingJob, manager);
    expect(model.primaryTransition).toMatchObject({
      command: 'APPROVE', label: 'Kontrolü tamamla ve işi kapat',
      successMessage: 'İş tamamlandı.',
      confirmation: {
        title: 'İşi tamamlamak üzeresiniz',
        confirmLabel: 'İşi onayla',
      },
    });
    expect(model.primaryTransition?.confirmation?.details).toEqual([
      'Yönetici kontrolünü tamamlar',
      'İşi “Tamamlandı” durumuna geçirir',
      'Aktif iş listesinden kaldırır',
      'İş geçmişine onay kaydı ekler',
    ]);
    expect(model.secondaryTransitions.map(({ command, label }) => [command, label])).toEqual([
      ['REQUEST_REVISION', 'Düzeltme için personele geri gönder'],
      ['WITHDRAW_FROM_APPROVAL', 'Kontrolden geri çek'],
      ['CANCEL', 'İşi iptal et'],
    ]);
    expect(model.responsibility.role).toBe('MANAGEMENT');
  });

  it('shows mandatory follow-up copy only for CUSTOMER_VISIT completion', () => {
    const visit = derive(jobWith({
      type: 'SALES_MEETING',
      engagementKind: 'CUSTOMER_VISIT',
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL'],
      }),
    }), staff, {
      jobCardId: 'job-1', meetingAt: '2026-07-17T10:00:00.000Z',
      outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'REQUESTED_LATER',
      meetingSummary: 'Daha sonra görüşülecek.', nextFollowUpAt: null, jobCardVersion: 1,
    });
    expect(visit.primaryTransition?.consequence).toContain('Takip işi planı zorunludur.');
    expect(visit.primaryTransition?.confirmation?.details).toContain(
      'Takip işi planı işle birlikte yöneticiye iletilir',
    );
    const positiveFollowUp = derive(jobWith({
      type: 'SALES_MEETING',
      engagementKind: 'FOLLOW_UP',
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL'],
      }),
    }), staff, {
      jobCardId: 'job-1', meetingAt: '2026-07-17T10:00:00.000Z',
      outcome: 'POSITIVE', unsuccessfulReason: null,
      meetingSummary: 'Olumlu görüşme.', nextFollowUpAt: null, jobCardVersion: 1,
    });
    expect(positiveFollowUp.primaryTransition?.consequence).toContain('Takip işi planı zorunludur.');

    for (const job of [
      jobWith({ type: 'PRODUCT_DELIVERY', engagementKind: null }),
      jobWith({ type: 'GENERAL_TASK', engagementKind: null }),
      jobWith({ type: 'SALES_MEETING', engagementKind: 'TRAINING' }),
      jobWith({ type: 'SALES_MEETING', engagementKind: 'PRODUCT_DEMO' }),
      jobWith({ type: 'SALES_MEETING', engagementKind: 'SALES_MEETING' }),
      jobWith({ type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP' }),
      jobWith({ type: 'SALES_MEETING', engagementKind: 'OTHER' }),
    ]) {
      const model = derive(job);
      expect(model.primaryTransition?.consequence).not.toContain('Takip işi planı zorunludur.');
      expect(model.primaryTransition?.confirmation?.details).not.toContain(
        'Takip işi planı işle birlikte yöneticiye iletilir',
      );
    }
  });

  it('keeps management interventions secondary outside the management review phase', () => {
    const managerInProgressJob = jobWith({
      type: 'GENERAL_TASK', status: 'IN_PROGRESS',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    });
    const model = derive(managerInProgressJob, manager);
    expect(model.responsibility.role).toBe('STAFF');
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map((item) => item.command)).toEqual([
      'SUBMIT_FOR_APPROVAL', 'CANCEL',
    ]);
  });

  it('gives assigned Staff the exact primary transitions by phase', () => {
    const newJob = jobWith({
      status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
        lifecycle: {
          ...workflowContext.lifecycle, acceptedAt: null, acceptedBy: null, startedAt: null,
        },
        submissionReadiness: null,
      }),
    });
    expect(derive(newJob, staff).primaryTransition).toMatchObject({
      command: 'ACCEPT_ASSIGNMENT',
      label: 'İşi kabul et',
    });
    expect(derive(newJob, staff).secondaryTransitions.map((t) => t.command))
      .toEqual(['CANCEL']);

    const acceptedJob = jobWith({
      status: 'ACCEPTED', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: null,
        },
        submissionReadiness: null,
      }),
    });
    expect(derive(acceptedJob, staff).primaryTransition).toMatchObject({
      command: 'START',
      label: 'İşi başlat',
    });
    expect(derive(acceptedJob, staff).secondaryTransitions.map((t) => t.command))
      .toEqual(['CANCEL']);

    const inProgress = jobWith({
      status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    });
    expect(derive(inProgress, staff).primaryTransition).toMatchObject({
      command: 'SUBMIT_FOR_APPROVAL',
      label: 'Kontrole gönder',
    });

    const revision = jobWith({
      status: 'REVISION_REQUESTED', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['RESUME', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          submittedAt: '2026-07-17T10:00:00.000Z',
          revisionRequestedAt: '2026-07-17T10:30:00.000Z',
          revisionReason: 'Düzeltin',
        },
      }),
    });
    expect(derive(revision, staff).primaryTransition).toMatchObject({
      command: 'RESUME',
      label: 'Düzeltmeye başla',
    });
  });

  it('does not fabricate acceptance for management viewing NEW', () => {
    const managerNewJob = jobWith({
      status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle, acceptedAt: null, acceptedBy: null, startedAt: null,
        },
        submissionReadiness: null,
      }),
    });
    const model = derive(managerNewJob, manager);
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual(['CANCEL']);
    expect(model.secondaryTransitions.some((t) => t.command === 'ACCEPT_ASSIGNMENT')).toBe(false);
  });

  it('does not give unassigned Staff a primary transition', () => {
    const model = derive(jobWith({
      status: 'IN_PROGRESS', assignedTo: 'other-staff',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
      }),
    }), staff);
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual([
      'SUBMIT_FOR_APPROVAL', 'CANCEL',
    ]);
  });

  it('does not give Staff a primary transition while management owns review', () => {
    const model = derive(jobWith({
      status: 'WAITING_APPROVAL', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), staff);
    expect(model.responsibility.role).toBe('MANAGEMENT');
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map(({ command, label }) => [command, label])).toEqual([
      ['WITHDRAW_FROM_APPROVAL', 'Kontrolden geri çek ve düzenle'],
      ['CANCEL', 'İşi iptal et'],
    ]);
  });

  it('uses the revised submit label while the revision loop is active', () => {
    const model = derive(jobWith({
      status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        lifecycle: {
          ...workflowContext.lifecycle,
          submittedAt: '2026-07-17T10:00:00.000Z',
          revisionRequestedAt: '2026-07-17T10:30:00.000Z',
          revisionReason: 'Düzeltin',
        },
      }),
    }), staff);
    expect(model.primaryTransition?.label).toBe('Yeniden kontrole gönder');
  });

  it('presents WITHDRAW_AND_EDIT as a record action and hides duplicate withdraw', () => {
    const model = derive(jobWith({
      type: 'SALES_MEETING', status: 'WAITING_APPROVAL', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), staff);
    expect(model.recordEditAction).toEqual({
      action: 'WITHDRAW_AND_EDIT_JOB_FIELDS',
      label: 'Kontrolden geri çek ve düzenle',
      consequence: 'Kontrol sona erecek ve iş yeniden “Uygulanıyor” aşamasına alınacaktır. '
        + 'Değişiklikler işi onaylamaz veya tamamlamaz; işin tekrar kontrole gönderilmesi gerekir.',
      confirmation: {
        title: 'Kontrolden geri çek ve düzenle',
        details: [
          'Yönetici kontrolünü sona erdirir',
          'İşi yeniden “Uygulanıyor” aşamasına alır',
          'İşi onaylamaz veya tamamlamaz',
          'Değişikliklerden sonra yeniden kontrole gönderim gerektirir',
        ],
        confirmLabel: 'Geri çek ve düzenle',
      },
    });
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual(['CANCEL']);
  });

  it('presents management withdraw-and-edit with management wording', () => {
    const model = derive(jobWith({
      type: 'SALES_MEETING', status: 'WAITING_APPROVAL',
      workflowContext: contextWith({
        allowedCommands: [
          'APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL',
        ],
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), manager);
    expect(model.recordEditAction).toMatchObject({
      action: 'WITHDRAW_AND_EDIT_JOB_FIELDS',
      label: 'Kontrolden çıkar ve kayıtları düzenle',
      confirmation: {
        title: 'Kontrolden çıkar ve kayıtları düzenle',
        confirmLabel: 'Kontrolden çıkar ve düzenle',
      },
    });
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual([
      'REQUEST_REVISION', 'CANCEL',
    ]);
  });

  it.each(['PRODUCT_DELIVERY', 'GENERAL_TASK'] as const)(
    'does not expose a dead withdraw-and-edit record action for %s',
    (type) => {
      const model = derive(jobWith({
        type, status: 'WAITING_APPROVAL', assignedTo: 's1',
        workflowContext: contextWith({
          allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
          allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES'],
        }),
      }), staff);

      expect(model.recordEditAction).toBeNull();
      expect(model.secondaryTransitions.map((transition) => transition.command)).toEqual([
        'WITHDRAW_FROM_APPROVAL', 'CANCEL',
      ]);
    },
  );

  it('presents Sales Meeting field edit without confirmation', () => {
    const model = derive(jobWith({
      type: 'SALES_MEETING', status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE', 'EDIT_MEETING_RESULT'],
      }),
    }), staff);
    expect(model.recordEditAction).toEqual({
      action: 'EDIT_JOB_FIELDS',
      label: 'Görüşmeyi düzenle',
      consequence: 'Görüşme bilgileri düzenlenecektir.',
    });
  });

  it('presents Product Delivery assignee change to management in NEW', () => {
    const model = derive(jobWith({
      type: 'PRODUCT_DELIVERY', status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), manager);
    expect(model.recordEditAction).toEqual({
      action: 'EDIT_JOB_FIELDS',
      label: 'Sorumlu personeli değiştir',
      consequence: 'Teslimin sorumlu personeli değiştirilecektir.',
    });
  });

  it('presents Product Delivery assignee change to Admin in ACCEPTED', () => {
    const model = derive(jobWith({
      type: 'PRODUCT_DELIVERY', status: 'ACCEPTED', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), admin);
    expect(model.recordEditAction).toMatchObject({
      action: 'EDIT_JOB_FIELDS',
      label: 'Sorumlu personeli değiştir',
    });
  });

  it('does not present Product Delivery assignee change after work started', () => {
    const model = derive(jobWith({
      type: 'PRODUCT_DELIVERY', status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: [
          'EDIT_JOB_FIELDS', 'EDIT_DELIVERY_ACTUAL_TIME', 'VIEW_NOTES', 'ADD_NOTE',
        ],
      }),
    }), manager);
    expect(model.recordEditAction).toBeNull();
  });

  it('does not present Product Delivery assignee change to Staff', () => {
    const model = derive(jobWith({
      type: 'PRODUCT_DELIVERY', status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), staff);
    expect(model.recordEditAction).toBeNull();
  });

  it('does not present Product Delivery assignee change while waiting for approval', () => {
    const model = derive(jobWith({
      type: 'PRODUCT_DELIVERY', status: 'WAITING_APPROVAL', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['VIEW_NOTES'],
      }),
    }), manager);
    expect(model.recordEditAction).toBeNull();
  });

  it('offers schedule edit only in NEW and ACCEPTED when EDIT_JOB_FIELDS is allowed', () => {
    const actions = ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'] as const;
    const newModel = derive(jobWith({
      status: 'NEW',
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        allowedActions: [...actions],
      }),
    }));
    expect(newModel.scheduleEdit).toEqual({
      label: 'Planlanan teslim zamanı',
      optional: false,
    });

    const acceptedModel = derive(jobWith({
      status: 'ACCEPTED',
      workflowContext: contextWith({
        allowedCommands: ['START', 'CANCEL'],
        allowedActions: [...actions],
      }),
    }));
    expect(acceptedModel.scheduleEdit).toEqual({
      label: 'Planlanan teslim zamanı',
      optional: false,
    });

    const inProgressModel = derive(jobWith({
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: [...actions],
      }),
    }));
    expect(inProgressModel.scheduleEdit).toBeNull();

    const revisionModel = derive(jobWith({
      status: 'REVISION_REQUESTED',
      workflowContext: contextWith({
        allowedCommands: ['RESUME', 'CANCEL'],
        allowedActions: [...actions],
      }),
    }));
    expect(revisionModel.scheduleEdit).toBeNull();
  });

  it('labels every submission requirement code from the SSOT', () => {
    const items: SubmissionRequirement[] = (Object.keys(requirementLabels) as Array<
      SubmissionRequirement['code']
    >).map((code, index) => ({
      code,
      state: index % 3 === 0 ? 'met' : index % 3 === 1 ? 'missing' : 'invalid',
      field: `field-${code}`,
    }));
    const model = derive(jobWith({
      status: 'IN_PROGRESS',
      workflowContext: contextWith({
        submissionReadiness: {
          evaluatedAt: '2026-07-17T12:00:00.000Z',
          ready: false,
          items,
        },
      }),
    }));
    expect(model.requirements).toEqual(items.map((item) => ({
      ...item,
      label: requirementLabels[item.code],
    })));
    expect(Object.keys(requirementLabels).sort()).toEqual([
      'ASSIGNEE_ELIGIBLE',
      'CUSTOMER_ELIGIBLE',
      'DELIVERY_ITEMS_VALID',
      'DELIVERY_ITEM_PRESENT',
      'FOLLOW_UP_TIME_VALID',
      'MEETING_OUTCOME_VALID',
      'MEETING_SUMMARY_PRESENT',
      'MEETING_TIME_VALID',
      'SALE_ITEMS_VALID', 'SALE_ITEM_PRESENT', 'SALE_ORIGIN_VALID', 'SALE_TIME_VALID',
      'TASK_TITLE_VALID',
      'TYPED_SUBMISSION_DISABLED',
      'UNSUCCESSFUL_REASON_PRESENT',
      'WEEKLY_ANSWERS_COMPLETE',
      'WEEKLY_DRAFT_VALID',
      'WEEKLY_REPORT_FOUND',
      'WEEKLY_SOURCE_WORK_READY',
    ]);
  });

  it('returns empty requirements when readiness is null', () => {
    const model = derive(jobWith({
      status: 'NEW',
      workflowContext: contextWith({
        submissionReadiness: null,
        lifecycle: {
          ...workflowContext.lifecycle, acceptedAt: null, acceptedBy: null, startedAt: null,
        },
      }),
    }));
    expect(model.requirements).toEqual([]);
  });

  it('never invents commands that the backend did not allow', () => {
    const model = derive(jobWith({
      status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        allowedActions: ['VIEW_NOTES'],
      }),
    }), staff);
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual(['CANCEL']);
    expect(model.recordEditAction).toBeNull();
  });

  it('always places CANCEL last among secondary transitions', () => {
    const model = derive(jobWith({
      status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['CANCEL', 'ACCEPT_ASSIGNMENT'] as LifecycleCommand[],
        submissionReadiness: null,
        lifecycle: {
          ...workflowContext.lifecycle, acceptedAt: null, acceptedBy: null, startedAt: null,
        },
      }),
    }), staff);
    expect(model.primaryTransition?.command).toBe('ACCEPT_ASSIGNMENT');
    expect(model.secondaryTransitions.map((t) => t.command)).toEqual(['CANCEL']);
  });

  it('exposes completed terminal presentation with full phase progress', () => {
    const model = derive(jobWith({
      status: 'COMPLETED',
      workflowContext: contextWith({
        allowedCommands: [],
        allowedActions: ['VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: '2026-07-17T08:30:00.000Z',
          acceptedBy: { id: 's1', name: 'Ayşe Personel' },
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          approvedAt: '2026-07-17T11:00:00.000Z',
          approvedBy: { id: 'm1', name: 'Mehmet Yönetici' },
        },
        submissionReadiness: null,
      }),
    }));
    expect(model.terminalState).toBe('COMPLETED');
    expect(model.terminalDetails).toEqual({
      kind: 'COMPLETED', actorName: 'Mehmet Yönetici', at: '2026-07-17T11:00:00.000Z',
    });
    expect(model.currentPhase).toBe('COMPLETION');
    expect(model.primaryTransition).toBeNull();
    expect(model.secondaryTransitions).toEqual([]);
    expect(model.responsibility.role).toBeNull();
    expect(model.phaseItems.map(({ state }) => state)).toEqual([
      'complete', 'complete', 'complete', 'complete', 'current',
    ]);
  });

  it('freezes cancelled detail at the cancelled-from phase with attention', () => {
    const model = derive(jobWith({
      status: 'CANCELLED',
      workflowContext: contextWith({
        allowedCommands: [],
        allowedActions: [],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null,
          acceptedBy: null,
          startedAt: '2026-07-17T09:00:00.000Z',
          cancelledAt: '2026-07-17T12:00:00.000Z',
          cancelledBy: { id: 'm1', name: 'Mehmet Yönetici' },
          cancelReason: 'Müşteri erteledi',
          cancelledFromStatus: 'IN_PROGRESS',
        },
        submissionReadiness: null,
      }),
    }));
    expect(model.terminalState).toBe('CANCELLED');
    expect(model.terminalDetails).toEqual({
      kind: 'CANCELLED', actorName: 'Mehmet Yönetici', at: '2026-07-17T12:00:00.000Z',
      cycleEndReasonLabel: null,
      reason: 'Müşteri erteledi', sourceStatus: 'IN_PROGRESS', sourceLabel: 'Uygulanıyor',
    });
    expect(model.currentPhase).toBe('EXECUTION');
    expect(model.phaseItems.map(({ label, state }) => [label, state])).toEqual([
      ['Atandı', 'complete'],
      ['Kabul bilgisi kaydedilmemiş', 'skipped'],
      ['Uygulanıyor', 'attention'],
      ['Yönetici kontrolü', 'upcoming'],
      ['Tamamlandı', 'upcoming'],
    ]);
  });

  it('handles cancelled jobs without a safe source phase', () => {
    const model = derive(jobWith({
      status: 'CANCELLED',
      workflowContext: contextWith({
        allowedCommands: [],
        allowedActions: [],
        lifecycle: {
          ...workflowContext.lifecycle,
          acceptedAt: null,
          acceptedBy: null,
          startedAt: null,
          cancelledAt: '2026-07-17T12:00:00.000Z',
          cancelReason: 'İptal',
          cancelledFromStatus: null,
        },
        submissionReadiness: null,
      }),
    }));
    expect(model.terminalState).toBe('CANCELLED');
    expect(model.terminalDetails).toEqual({
      kind: 'CANCELLED', actorName: null, at: '2026-07-17T12:00:00.000Z',
      cycleEndReasonLabel: null,
      reason: 'İptal', sourceStatus: null, sourceLabel: null,
    });
    expect(model.currentPhase).toBeNull();
    expect(model.phaseItems.map(({ state }) => state)).toEqual([
      'complete', 'upcoming', 'upcoming', 'upcoming', 'upcoming',
    ]);
  });

  it('shares job status labels for chip and presentation consumers', () => {
    expect(jobStatusLabels).toMatchObject({
      NEW: 'Atandı',
      ACCEPTED: 'Kabul edildi',
      PLANNED: 'Planlandı',
      IN_PROGRESS: 'Uygulanıyor',
      WAITING_APPROVAL: 'Yönetici kontrolünde',
      REVISION_REQUESTED: 'Düzeltme istendi',
      COMPLETED: 'Tamamlandı',
      CANCELLED: 'İptal edildi',
    });
  });
});


  it('surfaces staff waiting-state submission facts from lifecycle', () => {
    const model = derive(jobWith({
      status: 'WAITING_APPROVAL',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle,
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          submittedBy: { id: 's1', name: 'Ayşe Personel' },
        },
        submissionReadiness: { ready: true, items: [] },
      }),
    }), staff);
    expect(model.responsibility.title).toBe('Yönetici kontrolünde');
    expect(model.responsibility.submission).toEqual({
      actorName: 'Ayşe Personel',
      at: '2026-07-17T10:00:00.000Z',
    });
    const managerModel = derive(jobWith({
      status: 'WAITING_APPROVAL',
      workflowContext: contextWith({
        allowedCommands: ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['WITHDRAW_AND_EDIT_JOB_FIELDS', 'VIEW_NOTES'],
        lifecycle: {
          ...workflowContext.lifecycle,
          startedAt: '2026-07-17T09:00:00.000Z',
          submittedAt: '2026-07-17T10:00:00.000Z',
          submittedBy: { id: 's1', name: 'Ayşe Personel' },
        },
        submissionReadiness: { ready: true, items: [] },
      }),
    }), manager);
    expect(managerModel.responsibility.title).toBe('Yönetici kontrolü');
    expect(managerModel.responsibility.submission?.actorName).toBe('Ayşe Personel');
  });

describe('deriveCompactWorkflowSummary', () => {
  it('returns ordinal, label, attention, and expected role by status', () => {
    expect(deriveCompactWorkflowSummary({
      job: { status: 'NEW' }, user: staff,
    })).toEqual({
      ordinal: 1, total: 5, label: 'Atandı', attention: false, expectedRole: 'STAFF',
    });
    expect(deriveCompactWorkflowSummary({
      job: { status: 'ACCEPTED' }, user: staff,
    })).toEqual({
      ordinal: 2, total: 5, label: 'Kabul edildi', attention: false, expectedRole: 'STAFF',
    });
    expect(deriveCompactWorkflowSummary({
      job: { status: 'IN_PROGRESS' }, user: staff,
    })).toEqual({
      ordinal: 3, total: 5, label: 'Uygulanıyor', attention: false, expectedRole: 'STAFF',
    });
    expect(deriveCompactWorkflowSummary({
      job: { status: 'REVISION_REQUESTED' }, user: staff,
    })).toEqual({
      ordinal: 3, total: 5, label: 'Düzeltme istendi', attention: true, expectedRole: 'STAFF',
    });
    expect(deriveCompactWorkflowSummary({
      job: { status: 'WAITING_APPROVAL' }, user: manager,
    })).toEqual({
      ordinal: 4, total: 5, label: 'Yönetici kontrolünde', attention: false,
      expectedRole: 'MANAGEMENT',
    });
    expect(deriveCompactWorkflowSummary({
      job: { status: 'COMPLETED' }, user: staff,
    })).toEqual({
      ordinal: 5, total: 5, label: 'Tamamlandı', attention: false, expectedRole: null,
    });
  });

  it('uses null ordinal for cancelled compact rows', () => {
    expect(deriveCompactWorkflowSummary({
      job: { status: 'CANCELLED' }, user: staff,
    })).toEqual({
      ordinal: null, total: 5, label: 'İptal edildi', attention: false, expectedRole: null,
    });
  });

  it('presents General Task edit to Manager when EDIT_JOB_FIELDS is available', () => {
    const model = derive(jobWith({
      type: 'GENERAL_TASK', status: 'IN_PROGRESS', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), manager);
    expect(model.recordEditAction).toEqual({
      action: 'EDIT_JOB_FIELDS',
      label: 'Görevi düzenle',
      consequence: 'Görev bilgileri düzenlenecektir.',
    });
  });

  it('presents General Task edit to Admin in NEW', () => {
    const model = derive(jobWith({
      type: 'GENERAL_TASK', status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), admin);
    expect(model.recordEditAction).toMatchObject({
      action: 'EDIT_JOB_FIELDS',
      label: 'Görevi düzenle',
    });
  });

  it('does not present General Task edit when EDIT_JOB_FIELDS is absent', () => {
    const model = derive(jobWith({
      type: 'GENERAL_TASK', status: 'WAITING_APPROVAL', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['VIEW_NOTES'],
      }),
    }), manager);
    expect(model.recordEditAction).toBeNull();
  });

  it('presents General Task edit to Staff on own eligible task', () => {
    const model = derive(jobWith({
      type: 'GENERAL_TASK', status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
        allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'ADD_NOTE'],
      }),
    }), staff);
    expect(model.recordEditAction).toEqual({
      action: 'EDIT_JOB_FIELDS',
      label: 'Görevi düzenle',
      consequence: 'Görev bilgileri düzenlenecektir.',
    });
  });

  it('does not present General Task edit to Staff without capability', () => {
    const model = derive(jobWith({
      type: 'GENERAL_TASK', status: 'WAITING_APPROVAL', assignedTo: 's1',
      workflowContext: contextWith({
        allowedCommands: ['WITHDRAW_FROM_APPROVAL', 'CANCEL'],
        allowedActions: ['VIEW_NOTES'],
      }),
    }), staff);
    expect(model.recordEditAction).toBeNull();
  });
});

describe('JOB-010 release 2b assignment answers', () => {
  it('presents decline to the assigned Staff member only when the server allows it', () => {
    const model = derive(jobWith({
      status: 'NEW', assignedTo: 's1',
      workflowContext: contextWith({ allowedCommands: ['ACCEPT_ASSIGNMENT', 'DECLINE_ASSIGNMENT'] }),
    }), staff);
    const decline = model.secondaryTransitions.find((entry) => entry.command === 'DECLINE_ASSIGNMENT');
    expect(decline).toMatchObject({
      label: 'Görevi reddet',
      successMessage: 'Görev reddedildi. Yönetici bilgilendirildi.',
    });
    expect(decline?.consequence).toContain('“Atandı” durumunda kalacak');
  });

  it('presents release to the assigned Staff member only when the server allows it', () => {
    const model = derive(jobWith({
      status: 'ACCEPTED', assignedTo: 's1',
      workflowContext: contextWith({ allowedCommands: ['START', 'RELEASE_ASSIGNMENT'] }),
    }), staff);
    expect(model.secondaryTransitions.find((entry) => entry.command === 'RELEASE_ASSIGNMENT'))
      .toMatchObject({
        label: 'Görevi geri bırak',
        successMessage: 'Görev geri bırakıldı. Yönetici bilgilendirildi.',
      });
  });

  it('never presents an assignment answer to management or another Staff member', () => {
    const context = contextWith({ allowedCommands: ['DECLINE_ASSIGNMENT', 'RELEASE_ASSIGNMENT'] });
    for (const user of [manager, admin, { ...staff, id: 's2' }]) {
      const model = derive(jobWith({ status: 'NEW', assignedTo: 's1', workflowContext: context }), user);
      expect(model.secondaryTransitions.some((entry) =>
        entry.command === 'DECLINE_ASSIGNMENT' || entry.command === 'RELEASE_ASSIGNMENT')).toBe(false);
    }
  });
  describe('pair-managed sale next step (SALE-002 S2)', () => {
    const saleJob = (status: JobCardStatus) => jobWith({ type: 'SALE', status });
    const withPair = (job: JobCard, user: CurrentUser, command: LifecycleCommand | null) =>
      deriveJobWorkflowPresentation({
        job, user, workflowContext: job.workflowContext, deliveryItems: [], meetingDetails: null,
        pairManagedCommand: command,
      }).responsibility;

    it('names the visit card for a withheld submit, approve and resume', () => {
      expect(withPair(saleJob('IN_PROGRESS'), staff, 'SUBMIT_FOR_APPROVAL').description).toBe(
        'Bu satış kaydı bağlı ziyaretle birlikte gönderilir. '
        + 'Ziyaret kartını açıp ziyareti kontrole gönderin.');
      expect(withPair(saleJob('WAITING_APPROVAL'), manager, 'APPROVE')).toMatchObject({
        title: 'Yönetici kontrolü',
        description: 'Bu satış kaydı bağlı ziyaretle birlikte onaylanır. Onayı ziyaret kartından verin.',
      });
      expect(withPair(saleJob('REVISION_REQUESTED'), staff, 'RESUME').description)
        .toContain('Ziyaret kartını açıp düzeltmeye başlayın.');
    });

    it('keeps the staff waiting-approval copy and the default copy without a pair', () => {
      expect(withPair(saleJob('WAITING_APPROVAL'), staff, 'APPROVE').description)
        .toBe('İş yönetici kontrolüne gönderildi. Yönetici karar verene kadar bekleyin.');
      expect(withPair(saleJob('IN_PROGRESS'), staff, null).description)
        .toBe('Gerekli kayıtları tamamlayıp işi yönetici kontrolüne gönderin.');
      expect(withPair(saleJob('WAITING_APPROVAL'), manager, null).description)
        .toBe('Kayıtları inceleyip işi onaylayın veya düzeltme isteyin.');
    });
  });

  describe('UI/UX Dilim 3 workflow copy and role-aware responsibility', () => {
    it('uses consequence-led submit confirm label, clean requirement label, and clean cancel consequence', () => {
      const inProgress = derive(jobWith({
        status: 'IN_PROGRESS',
        assignedTo: 's1',
        workflowContext: contextWith({ allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] }),
      }), staff);
      expect(inProgress.primaryTransition?.confirmation?.confirmLabel).toBe('Kontrole gönder');
      expect(inProgress.secondaryTransitions.find((t) => t.command === 'CANCEL')?.consequence)
        .toBe('İptal edilen iş yeniden açılamaz.');
      expect(requirementLabels.SALE_ITEMS_VALID).toBe('Geçerli ürün ve miktar kayıtları');
    });

    it('renders 2nd-person responsibility for the assigned staff and 3rd-person for others', () => {
      const newJob = jobWith({
        status: 'NEW',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        workflowContext: contextWith({ allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'] }),
      });
      expect(derive(newJob, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Şimdi sizden beklenen',
        description: 'Atanan işi kabul ederek sorumluluğu alın.',
      });
      expect(derive(newJob, manager).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Personel kabulü bekleniyor',
        description: 'Atanan personelin işi kabul etmesi bekleniyor.',
      });

      const expiredNewJob = jobWith({
        ...newJob,
        assignmentOffer: {
          id: 'offer-1',
          state: 'EXPIRED',
          openedAt: '2026-07-17T08:00:00.000Z',
          acceptanceDueAt: '2026-07-17T08:30:00.000Z',
          urgentReason: null,
          assignee: { id: 's1', name: 'Ayşe Personel' },
          closedAt: '2026-07-17T08:30:00.000Z',
          closeReason: 'PLANNED_WINDOW_PASSED',
          closeText: null,
          proposedScheduledAt: null,
          proposedScheduledEndsAt: null,
          proposalAcceptedAt: null,
        },
      });
      expect(derive(expiredNewJob, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Atama teklifi süresi doldu',
        description: 'Atama teklifinin süresi doldu. Yöneticinin yeniden atama yapması bekleniyor.',
      });
      expect(derive(expiredNewJob, manager).responsibility).toMatchObject({
        role: 'MANAGEMENT',
        title: 'Karar sizde',
        description: 'Personel teklifi süresinde yanıtlamadı; yeni zaman belirleyin veya sorumlu personeli değiştirin.',
      });

      const acceptedStartable = jobWith({
        status: 'ACCEPTED',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        scheduledAt: '2026-07-17T10:00:00.000Z',
        earlyStartAuthorization: null,
        workflowContext: contextWith({ allowedCommands: ['START', 'CANCEL'] }),
      });
      expect(derive(acceptedStartable, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Şimdi sizden beklenen',
        description: 'Kabul ettiğiniz işi uygulamak için başlatın.',
      });
      expect(derive(acceptedStartable, manager).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Personelin başlatması bekleniyor',
        description: 'Atanan personelin işi başlatması bekleniyor.',
      });

      const acceptedTooEarly = jobWith({
        ...acceptedStartable,
        workflowContext: contextWith({ allowedCommands: ['CANCEL'] }),
      });
      expect(derive(acceptedTooEarly, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Şimdi sizden beklenen',
        description: 'Kabul ettiğiniz iş, planlanan başlangıç saatine yaklaştığında başlatılabilir.',
      });

      const inProgress = jobWith({
        status: 'IN_PROGRESS',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        workflowContext: contextWith({ allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'] }),
      });
      expect(derive(inProgress, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Şimdi sizden beklenen',
        description: 'Gerekli kayıtları tamamlayıp işi yönetici kontrolüne gönderin.',
      });
      expect(derive(inProgress, manager).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Uygulama devam ediyor',
        description: 'Atanan personel kayıtları tamamlayıp yönetici kontrolüne gönderecek.',
      });

      const revision = jobWith({
        status: 'REVISION_REQUESTED',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        workflowContext: contextWith({ allowedCommands: ['RESUME', 'CANCEL'] }),
      });
      expect(derive(revision, staff).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Düzeltme gerekiyor',
        description: 'Yönetici düzeltme istedi. Düzeltmeye başlayıp kayıtları güncelleyin.',
      });
      expect(derive(revision, manager).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Düzeltme gerekiyor',
        description: 'Düzeltme istendi. Atanan personelin düzeltmeye başlaması bekleniyor.',
      });

      const waiting = jobWith({
        status: 'WAITING_APPROVAL',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        workflowContext: contextWith({ allowedCommands: ['APPROVE', 'REQUEST_REVISION'] }),
      });
      expect(derive(waiting, manager).responsibility).toMatchObject({
        role: 'MANAGEMENT',
        title: 'Yönetici kontrolü',
        description: 'Kayıtları inceleyip işi onaylayın veya düzeltme isteyin.',
      });
      expect(derive(waiting, admin).responsibility).toMatchObject({
        role: 'MANAGEMENT',
        title: 'Yönetici kontrolü',
        description: 'Kayıtları inceleyip işi onaylayın veya düzeltme isteyin.',
      });
      expect(derive(waiting, staff).responsibility).toMatchObject({
        role: 'MANAGEMENT',
        title: 'Yönetici kontrolünde',
        description: 'İş yönetici kontrolüne gönderildi. Yönetici karar verene kadar bekleyin.',
      });
    });

    it('hands a closed assignment offer back to management with a state-specific description', () => {
      const base = jobWith({
        status: 'NEW',
        assignedTo: 's1',
        assignee: { id: 's1', name: 'Ayşe Personel' },
        workflowContext: contextWith({ allowedCommands: ['CANCEL'] }),
      });
      const closed = (offer: Partial<NonNullable<typeof base.assignmentOffer>>) => jobWith({
        ...base,
        assignmentOffer: {
          id: 'offer-1',
          state: 'DECLINED',
          openedAt: '2026-07-17T08:00:00.000Z',
          acceptanceDueAt: '2026-07-17T08:30:00.000Z',
          urgentReason: null,
          assignee: { id: 's1', name: 'Ayşe Personel' },
          closedAt: '2026-07-17T08:20:00.000Z',
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Önümüzdeki haftaya ziyaret sağlanacak',
          proposedScheduledAt: null,
          proposedScheduledEndsAt: null,
          proposalAcceptedAt: null,
          ...offer,
        },
      });

      expect(derive(closed({}), manager).responsibility).toMatchObject({
        role: 'MANAGEMENT',
        title: 'Karar sizde',
        description: 'Personel görevi reddetti; yeni zaman belirleyin veya sorumlu personeli değiştirin.',
      });
      expect(derive(closed({ state: 'RELEASED' }), manager).responsibility).toMatchObject({
        title: 'Karar sizde',
        description: 'Personel görevi geri bıraktı; yeni zaman belirleyin veya sorumlu personeli değiştirin.',
      });
      expect(derive(closed({ state: 'EXPIRED' }), manager).responsibility).toMatchObject({
        title: 'Karar sizde',
        description: 'Personel teklifi süresinde yanıtlamadı; yeni zaman belirleyin veya sorumlu personeli değiştirin.',
      });
      expect(derive(closed({
        state: 'WITHDRAWN', closeReason: 'PLANNED_WINDOW_PASSED',
      }), manager).responsibility).toMatchObject({
        title: 'Karar sizde',
        description: 'Planlanan zaman geçti; yeni zaman belirleyin veya sorumlu personeli değiştirin.',
      });

      // A withdrawal from acting already opened a newer offer: the plain copy stays.
      expect(derive(closed({ state: 'WITHDRAWN', closeReason: 'RESCHEDULED' }), manager)
        .responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Personel kabulü bekleniyor',
      });
      // An open offer still waits for the Staff answer.
      expect(derive(closed({ state: 'OPEN', closedAt: null, closeReason: null, closeText: null }), manager)
        .responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Personel kabulü bekleniyor',
      });
      // The accepted answer keeps its own branch.
      expect(derive(closed({ state: 'ACCEPTED' }), manager).responsibility).toMatchObject({
        role: 'STAFF',
        title: 'Personel kabulü bekleniyor',
      });
    });
  });

  describe('withdrawn delivery offer responsibility', () => {
    const withdrawnOffer: NonNullable<JobCard['assignmentOffer']> = {
      id: 'offer-1',
      state: 'WITHDRAWN',
      openedAt: '2026-07-17T08:00:00.000Z',
      acceptanceDueAt: '2026-07-17T08:30:00.000Z',
      urgentReason: null,
      assignee: { id: 's1', name: 'Ayşe Personel' },
      closedAt: '2026-07-17T08:10:00.000Z',
      closeReason: null,
      closeText: null,
      suggestedSolution: null,
      proposedScheduledAt: null,
      proposedScheduledEndsAt: null,
      proposalAcceptedAt: null,
    };
    const deliveryJob = (
      overrides: Partial<JobCard> = {},
      allowedCommands: LifecycleCommand[] = [],
    ) => jobWith({
      type: 'PRODUCT_DELIVERY',
      status: 'NEW',
      assignedTo: 's1',
      assignee: { id: 's1', name: 'Ayşe Personel' },
      assignmentOffer: withdrawnOffer,
      assignmentWindowApplies: true,
      workflowContext: contextWith({ allowedCommands }),
      ...overrides,
    });

    it('shows the hidden withdrawal wait to the matching Staff assignee without an accept command', () => {
      const job = deliveryJob();
      const model = derive(job, staff);
      expect(model.responsibility).toEqual({
        role: 'STAFF',
        title: 'Yönetici kararı bekleniyor',
        description: 'Teklif geri çekildi. Yeni teklif gelene kadar bu işi kabul edemezsiniz.',
        consequence: null,
        submission: null,
      });
      // P-14 lifecycle signature keeps the unchanged NEW journey.
      expect(model.currentPhase).toBe('CREATED');
      expect(model.phaseItems.map(({ phase, label, state }) => [phase, label, state])).toEqual([
        ['CREATED', 'Atandı', 'current'],
        ['ACCEPTANCE', 'Kabul edildi', 'upcoming'],
        ['EXECUTION', 'Uygulanıyor', 'upcoming'],
        ['REVIEW', 'Yönetici kontrolü', 'upcoming'],
        ['COMPLETION', 'Tamamlandı', 'upcoming'],
      ]);
    });

    it('guides management from the matching latest offer without cause inference', () => {
      const job = deliveryJob({}, ['CANCEL']);
      const expected = {
        role: 'MANAGEMENT',
        title: 'Karar sizde',
        description: 'Teklif geri çekildi. Teslimat planını gözden geçirin.',
        consequence: null,
        submission: null,
      };
      expect(derive(job, manager).responsibility).toEqual(expected);
      expect(derive(job, admin).responsibility).toEqual(expected);
    });

    it('defers to Staff when the offer is historical and stays neutral without a hint', () => {
      const rollback = deliveryJob({ assignmentWindowApplies: false }, ['CANCEL']);
      for (const viewer of [manager, admin]) {
        expect(derive(rollback, viewer).responsibility.title).toBe('Personel kabulü bekleniyor');
        expect(derive(deliveryJob({ assignmentWindowApplies: undefined }), viewer).responsibility.title)
          .toBe('Teklif geri çekildi');
      }
    });

    it('preserves actual acceptance commands, including the window-off case', () => {
      for (const assignmentOffer of [null, withdrawnOffer, {
        ...withdrawnOffer, state: 'OPEN' as const, closedAt: null,
      }]) {
        const card = deliveryJob({ assignmentOffer }, ['ACCEPT_ASSIGNMENT']);
        expect(derive(card, staff).primaryTransition?.command).toBe('ACCEPT_ASSIGNMENT');
        expect(derive(card, staff).responsibility.title).toBe('Şimdi sizden beklenen');
      }
    });

    it('leaves planned-window recovery and unrelated offers with their original owners', () => {
      const passed = deliveryJob({
        assignmentOffer: { ...withdrawnOffer, closeReason: 'PLANNED_WINDOW_PASSED' },
      });
      expect(derive(passed, manager).responsibility.description).toContain('Planlanan zaman geçti');
      for (const card of [
        deliveryJob({ assignmentOffer: null }),
        deliveryJob({ assignmentOffer: { ...withdrawnOffer, assignee: { id: 's2', name: 'Bora' } } }),
        deliveryJob({ type: 'SALES_MEETING' }),
      ]) {
        expect(derive(card, manager).responsibility.title).toBe('Personel kabulü bekleniyor');
      }
    });
  });
});
