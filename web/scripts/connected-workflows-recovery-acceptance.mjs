/**
 * UI-003 / MF-11 / MF-12 acceptance for RESCUE-003/B unified manager recovery form,
 * using the real entry, AppShell, production CSS, and deterministic mock API boundary.
 *
 * Run from web/:
 *   FLEET_EVIDENCE_DIR=/absolute/output CONNECTED_VISUAL_SOURCE=<sha> \
 *   node scripts/connected-workflows-recovery-acceptance.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, '../..');
const baselineEvidenceMeasurements = resolve(
  repoRoot,
  'docs/evidence/rescue-003-connected-workflows/measurements.json',
);

const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/connected-workflows-recovery');
const screenshotsDir = resolve(evidence, 'screenshots');
mkdirSync(screenshotsDir, { recursive: true });

const jobId = '11111111-1111-4111-8111-111111111111';
const requestId = '22222222-2222-4222-8222-222222222222';
const offerId = '77777777-7777-4777-8777-777777777777';
const customerId = '55555555-5555-4555-8555-555555555555';
const jobPath = '/api/job-cards/' + jobId;
const staff = { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Personel' };
const successor = { id: '66666666-6666-4666-8666-666666666666', name: 'Deniz Personel' };
const backupSuccessor = { id: '99999999-9999-4999-8999-888888888888', name: 'Kerem Personel' };
const conflictStaff = { id: '88888888-8888-4888-8888-888888888888', name: 'Bora Çakışan' };
const manager = {
  id: '44444444-4444-4444-8444-444444444444',
  organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Murat Yönetici',
  email: 'murat@example.invalid',
  role: 'MANAGER',
  mustChangePassword: false,
  isActive: true,
  version: 1,
  capabilities: { overviewDashboard: false, calendar: false, messaging: false },
};

const fixedClock = '2026-11-26T11:00:00.000Z';
const customerRecord = {
  id: customerId,
  organizationId: manager.organizationId,
  name: 'Anadolu Dental Polikliniği',
  customerType: 'clinic',
  taxNumber: null,
  phone: '+905551112233',
  email: null,
  city: 'İstanbul',
  district: 'Kadıköy',
  address: null,
  assignedStaffUserId: staff.id,
  status: 'active',
  version: 1,
  assignedStaffName: staff.name,
  primaryContact: null,
  contacts: [],
  hasOperationHistory: false,
  openJobCount: 2,
  completedJobCount: 0,
};

const baseLifecycle = {
  createdAt: '2026-11-25T08:00:00.000Z',
  acceptedAt: '2026-11-26T09:15:00.000Z',
  acceptedBy: staff,
  startedAt: null,
  submittedAt: null,
  submittedBy: null,
  submissionNote: null,
  approvedAt: null,
  approvedBy: null,
  approvalNote: null,
  revisionRequestedAt: null,
  revisionRequestedBy: null,
  revisionReason: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  cancelledFromStatus: null,
};

const changeRequestFixture = {
  id: requestId,
  reasonCode: 'CUSTOMER_POSTPONED',
  reasonText: 'Klinik teslimatı daha geç bir saate almak istiyor.',
  requestedAt: '2026-11-26T10:30:00.000Z',
  requestedBy: staff,
};

const baseJob = {
  id: jobId,
  organizationId: manager.organizationId,
  organizationTimezone: 'Europe/Istanbul',
  type: 'PRODUCT_DELIVERY',
  status: 'ACCEPTED',
  version: 4,
  engagementKind: null,
  title: 'Anadolu Dental Polikliniği ürün teslimi',
  description: null,
  customerId,
  contactId: null,
  customer: { id: customerId, name: 'Anadolu Dental Polikliniği' },
  contact: null,
  assignedTo: staff.id,
  assignee: staff,
  createdBy: manager.id,
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-11-27T13:30:00.000Z',
  scheduledEndsAt: '2026-11-27T14:30:00.000Z',
  followUpContext: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
  assignmentOffer: null,
  changeRequest: changeRequestFixture,
  workflowContext: {
    allowedCommands: ['CANCEL'],
    allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
    lifecycle: baseLifecycle,
    submissionReadiness: null,
  },
};

function makeOffer(overrides = {}) {
  return {
    id: offerId,
    state: 'DECLINED',
    openedAt: '2026-11-26T09:00:00.000Z',
    acceptanceDueAt: '2026-11-26T12:00:00.000Z',
    urgentReason: null,
    assignee: staff,
    closedAt: '2026-11-26T10:30:00.000Z',
    closeReason: 'OUT_OF_TOWN',
    closeText: 'Şehir dışındayım.',
    suggestedSolution: 'REASSIGN',
    proposedScheduledAt: null,
    proposedScheduledEndsAt: null,
    proposalAcceptedAt: null,
    ...overrides,
  };
}

function computeRecoveryTiming(job, evaluatedAt = fixedClock) {
  const evalMs = Date.parse(evaluatedAt);
  const offer = job.assignmentOffer ?? null;
  const recoveryOffer =
    job.status === 'NEW'
    && offer !== null
    && (['DECLINED', 'RELEASED', 'EXPIRED'].includes(offer.state)
      || (offer.state === 'WITHDRAWN' && offer.closeReason === 'PLANNED_WINDOW_PASSED'));
  let proposalStatus = 'NONE';
  if (recoveryOffer && offer.proposedScheduledAt !== null && offer.proposalAcceptedAt === null) {
    proposalStatus = Date.parse(offer.proposedScheduledAt) <= evalMs ? 'EXPIRED' : 'VALID';
  }
  const offerCountdown =
    offer !== null && (offer.state === 'OPEN' || offer.state === 'EXPIRED')
      ? Date.parse(offer.acceptanceDueAt) - evalMs
      : null;
  return {
    evaluatedAt,
    proposalStatus,
    scheduledStartPassed: job.scheduledAt === null ? null : Date.parse(job.scheduledAt) <= evalMs,
    scheduledEndPassed: job.scheduledEndsAt === null ? null : Date.parse(job.scheduledEndsAt) <= evalMs,
    durations: {
      assignmentResponseDeadlineDeltaMs: offerCountdown,
      scheduledStartDeltaMs: job.scheduledAt === null ? null : Date.parse(job.scheduledAt) - evalMs,
      scheduledEndDeltaMs: job.scheduledEndsAt === null ? null : Date.parse(job.scheduledEndsAt) - evalMs,
    },
  };
}

function withRecoveryTiming(job, evaluatedAt = fixedClock) {
  return {
    ...job,
    recoveryTiming: computeRecoveryTiming(job, evaluatedAt),
  };
}

function buildScenarioJob(scenario = 'change-request') {
  switch (scenario) {
    case 'change-request':
      return withRecoveryTiming(baseJob);
    case 'assignment':
    case 'assignment-reassign':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'assignment-proposal-valid':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Aynı saatte başka klinik ziyaretim var.',
          suggestedSolution: 'RESCHEDULE_SELF',
          proposedScheduledAt: '2026-11-27T11:00:00.000Z',
          proposedScheduledEndsAt: '2026-11-27T12:00:00.000Z',
        }),
      });
    case 'assignment-proposal-legacy-unknown':
      return {
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Aynı saatte başka klinik ziyaretim var.',
          suggestedSolution: 'RESCHEDULE_SELF',
          proposedScheduledAt: '2026-11-27T11:00:00.000Z',
          proposedScheduledEndsAt: '2026-11-27T12:00:00.000Z',
        }),
      };
    case 'assignment-proposal-expired':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Sabah saatinde uygun olabilirim.',
          suggestedSolution: 'RESCHEDULE_SELF',
          proposedScheduledAt: '2026-11-26T09:00:00.000Z',
          proposedScheduledEndsAt: '2026-11-26T10:00:00.000Z',
        }),
      });
    case 'appointment-start-reached':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        scheduledAt: '2026-11-26T10:30:00.000Z',
        scheduledEndsAt: '2026-11-26T12:30:00.000Z',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'appointment-end-reached':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        scheduledAt: '2026-11-26T08:30:00.000Z',
        scheduledEndsAt: '2026-11-26T10:30:00.000Z',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Sabah saatinde uygun olabilirim.',
          suggestedSolution: 'RESCHEDULE_SELF',
          proposedScheduledAt: '2026-11-26T09:00:00.000Z',
          proposedScheduledEndsAt: '2026-11-26T10:00:00.000Z',
        }),
      });
    case 'assignment-cancel-request':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'OTHER',
          closeText: 'Klinik bu siparişi tamamen iptal etmek istediğini iletti.',
          suggestedSolution: 'CANCEL_REQUEST',
        }),
      });
    case 'coexisting':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Öğleden sonra başka teslimatım var; ertesi gün sabah yapabilirim.',
          suggestedSolution: 'RESCHEDULE_SELF',
          proposedScheduledAt: '2026-11-27T11:00:00.000Z',
          proposedScheduledEndsAt: '2026-11-27T12:00:00.000Z',
        }),
        changeRequest: changeRequestFixture,
      });
    case 'started-change-request':
      return withRecoveryTiming({
        ...baseJob,
        type: 'SALES_MEETING',
        engagementKind: 'CUSTOMER_VISIT',
        title: 'Anadolu Dental Polikliniği ürün sunumu',
        status: 'IN_PROGRESS',
        workflowContext: {
          allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
          lifecycle: { ...baseLifecycle, startedAt: '2026-11-26T10:00:00.000Z' },
          submissionReadiness: null,
        },
      });
    case 'sales-meeting-change-request':
      return withRecoveryTiming({
        ...baseJob,
        type: 'SALES_MEETING',
        engagementKind: 'CUSTOMER_VISIT',
        title: 'Anadolu Dental Polikliniği cihaz görüşmesi',
        description: 'Demo ünitesi görüşmesi.',
        status: 'ACCEPTED',
        changeRequest: {
          ...changeRequestFixture,
          reasonCode: 'WRONG_PRODUCT',
          reasonText: 'Görüşme başlığı ve ürün kapsamı güncellenmeli.',
        },
      });
    case 'sales-meeting-other-change-request':
      return withRecoveryTiming({
        ...baseJob,
        type: 'SALES_MEETING',
        engagementKind: 'CUSTOMER_VISIT',
        title: 'Anadolu Dental Polikliniği cihaz görüşmesi',
        description: 'Demo ünitesi görüşmesi.',
        status: 'ACCEPTED',
        changeRequest: {
          ...changeRequestFixture,
          reasonCode: 'OTHER',
          reasonText: 'Klinik ek cihaz kapsamının açıklamasını istedi.',
        },
      });
    case 'general-task-reassign':
      return withRecoveryTiming({
        ...baseJob,
        type: 'GENERAL_TASK',
        title: 'Anadolu Dental Polikliniği evrak takibi',
        customerId: null,
        customer: null,
        scheduledAt: null,
        scheduledEndsAt: null,
        dueDate: '2026-12-05',
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'start-only-reassign':
      return withRecoveryTiming({
        ...baseJob,
        type: 'PRODUCT_DELIVERY',
        status: 'NEW',
        scheduledAt: '2026-11-27T13:30:00.000Z',
        scheduledEndsAt: null,
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'end-only-reassign':
      return withRecoveryTiming({
        ...baseJob,
        type: 'PRODUCT_DELIVERY',
        status: 'NEW',
        scheduledAt: null,
        scheduledEndsAt: '2026-11-27T14:30:00.000Z',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'appointment-start-zero':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        scheduledAt: fixedClock,
        scheduledEndsAt: '2026-11-26T12:00:00.000Z',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'appointment-end-zero':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        scheduledAt: '2026-11-26T10:00:00.000Z',
        scheduledEndsAt: fixedClock,
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'end-only-zero':
      return withRecoveryTiming({
        ...baseJob,
        type: 'PRODUCT_DELIVERY',
        status: 'NEW',
        scheduledAt: null,
        scheduledEndsAt: fixedClock,
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
    case 'offer-open-future':
      return withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        assignmentOffer: makeOffer({
          state: 'OPEN',
          acceptanceDueAt: '2026-11-26T11:30:00.000Z',
          closedAt: null,
          closeReason: null,
          closeText: null,
          suggestedSolution: null,
        }),
      });
    case 'offer-expired-past':
      return withRecoveryTiming({
        ...baseJob,
        assignmentOffer: makeOffer({
          state: 'EXPIRED',
          acceptanceDueAt: '2026-11-26T10:00:00.000Z',
          closedAt: null,
          closeReason: null,
          closeText: null,
          suggestedSolution: null,
        }),
      });
    case 'offer-expired-zero':
      return withRecoveryTiming({
        ...baseJob,
        assignmentOffer: makeOffer({
          state: 'EXPIRED',
          acceptanceDueAt: fixedClock,
          closedAt: null,
          closeReason: null,
          closeText: null,
          suggestedSolution: null,
        }),
      });
    case 'appointment-legacy-durations': {
      const job = {
        ...baseJob,
        status: 'NEW',
        scheduledAt: '2026-11-26T10:30:00.000Z',
        scheduledEndsAt: '2026-11-26T12:30:00.000Z',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      };
      return {
        ...job,
        recoveryTiming: {
          evaluatedAt: fixedClock,
          proposalStatus: 'NONE',
          scheduledStartPassed: true,
          scheduledEndPassed: false,
        },
      };
    }
    case 'appointment-clock-skew': {
      const job = withRecoveryTiming({
        ...baseJob,
        status: 'NEW',
        changeRequest: null,
        workflowContext: {
          ...baseJob.workflowContext,
          allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
          lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
        },
        assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
      });
      return {
        ...job,
        recoveryTiming: {
          ...job.recoveryTiming,
          durations: {
            assignmentResponseDeadlineDeltaMs: null,
            scheduledStartDeltaMs: 300_000,
            scheduledEndDeltaMs: 600_000,
          },
        },
      };
    }
    default:
      throw new Error(`Unknown scenario: ${scenario}`);
  }
}

// ---------------------------------------------------------------------------
// RESCUE-004 / D3B (JOB-015) scenario preparation.
//
// The production D3B presentation is a separate slice. These fixtures and the
// opt-in browser block below prepare the real-AppShell evidence now, so final
// integration only maps the proposed semantic attributes to the shipped UI and
// runs this exact source with CONNECTED_VISUAL_D3B=1. Default runs keep the
// existing D1/D2 scenarios byte-for-byte in behaviour.
//
// Shipped selector contract:
//   [data-recovery-risk-panel]            the read-only management panel
//   [data-recovery-risk-level]            overallLevel on the risk container
//   [data-recovery-risk-state]            current | stale | unknown
//   [data-recovery-risk-reason]           one row per retained reason, value=code
//   [data-recovery-risk-source]           SCHEDULE | OFFER | CHANGE_REQUEST
//   [data-recovery-risk-source-id]        canonical job/offer/request identity
//   [data-recovery-risk-reason-level]     severity of that single reason
//   [data-recovery-risk-next-evaluation]  <time datetime=...> client read hint
// The active drawer has one canonical refresh control,
// [data-recovery-timing-refresh], shown only after a failed/withheld read.
// All browser assertions read server-provided instants; no exact Turkish copy
// is asserted except the stable D1 refresh path.
// ---------------------------------------------------------------------------
const d3bEnabled = process.env.CONNECTED_VISUAL_D3B === '1';
const D3B_SELECTORS = Object.freeze({
  level: '[data-recovery-risk-level]',
  state: '[data-recovery-risk-state]',
  reason: '[data-recovery-risk-reason]',
  nextEvaluationAt: '[data-recovery-risk-next-evaluation]',
});
const D3B_POLICY_VERSION = 1;
const D3B_REASON_STATES = ['current', 'stale', 'error', 'unknown'];
// JOB-015 catalogue order; the wire array is stable in this order.
const D3B_CATALOGUE = Object.freeze({
  APPOINTMENT_END_REACHED_UNACCEPTED: { level: 'CRITICAL', source: 'SCHEDULE' },
  LATE_START_BOUNDARY_REACHED: { level: 'CRITICAL', source: 'SCHEDULE' },
  APPOINTMENT_START_REACHED_UNACCEPTED: { level: 'CRITICAL', source: 'SCHEDULE' },
  OFFER_START_PASSED: { level: 'CRITICAL', source: 'OFFER' },
  APPOINTMENT_START_REACHED_REQUEST_OPEN: { level: 'HIGH', source: 'SCHEDULE' },
  APPOINTMENT_APPROACHING_UNRESOLVED: { level: 'HIGH', source: 'SCHEDULE' },
  OFFER_SHORT_NOTICE: { level: 'HIGH', source: 'OFFER' },
  OFFER_EXPIRED: { level: 'HIGH', source: 'OFFER' },
  OFFER_PLANNED_WINDOW_PASSED: { level: 'HIGH', source: 'OFFER' },
  ACCEPTED_START_NOT_RECORDED: { level: 'WATCH', source: 'SCHEDULE' },
  OFFER_RESPONSE_DUE_SOON: { level: 'WATCH', source: 'OFFER' },
  OFFER_DECLINED: { level: 'WATCH', source: 'OFFER' },
  OFFER_RELEASED: { level: 'WATCH', source: 'OFFER' },
  OPEN_CHANGE_REQUEST: { level: 'WATCH', source: 'CHANGE_REQUEST' },
  MISSING_PLANNED_START: { level: 'UNKNOWN', source: 'SCHEDULE' },
  MISSING_PLANNED_END: { level: 'UNKNOWN', source: 'SCHEDULE' },
  INVALID_PLANNED_INTERVAL: { level: 'UNKNOWN', source: 'SCHEDULE' },
  MISSING_OFFER: { level: 'UNKNOWN', source: 'OFFER' },
  OFFER_NOT_ACTIONABLE: { level: 'UNKNOWN', source: 'OFFER' },
});
const D3B_SECOND = 1_000;
const D3B_MINUTE = 60 * D3B_SECOND;
const D3B_HOUR = 60 * D3B_MINUTE;

const d3bAt = (offsetMs) => new Date(Date.parse(fixedClock) + offsetMs).toISOString();

function d3bNewJob(overrides = {}) {
  return {
    ...baseJob,
    status: 'NEW',
    changeRequest: null,
    scheduledAt: d3bAt(26.5 * D3B_HOUR),
    scheduledEndsAt: d3bAt(27.5 * D3B_HOUR),
    assignmentOffer: null,
    workflowContext: {
      ...baseJob.workflowContext,
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
    },
    ...overrides,
  };
}

function d3bOpenOffer(overrides = {}) {
  return makeOffer({
    state: 'OPEN',
    acceptanceDueAt: d3bAt(D3B_HOUR),
    closedAt: null,
    closeReason: null,
    closeText: null,
    suggestedSolution: null,
    ...overrides,
  });
}

function d3bScheduleReason(job, code, boundaryAt) {
  const rule = D3B_CATALOGUE[code];
  assert.equal(rule.source, 'SCHEDULE', `${code} is not a SCHEDULE reason`);
  return {
    code,
    level: rule.level,
    source: 'SCHEDULE',
    sourceId: job.id,
    facts: {
      scheduledAt: job.scheduledAt,
      scheduledEndsAt: job.scheduledEndsAt,
      boundaryAt,
    },
  };
}

function d3bOfferReason(job, code, boundaryAt) {
  const rule = D3B_CATALOGUE[code];
  assert.equal(rule.source, 'OFFER', `${code} is not an OFFER reason`);
  const offer = job.assignmentOffer ?? null;
  const state = offer?.state ?? null;
  const decisionSinceAt =
    state === 'EXPIRED'
      ? offer.acceptanceDueAt
      : state === 'OPEN' && offer?.urgentReason != null
        ? offer.openedAt
        : offer?.closedAt ?? null;
  return {
    code,
    level: rule.level,
    source: 'OFFER',
    sourceId: offer?.id ?? null,
    facts: {
      state,
      urgentReason: offer?.urgentReason ?? null,
      acceptanceDueAt: offer?.acceptanceDueAt ?? null,
      decisionSinceAt,
      boundaryAt,
    },
  };
}

function d3bRequestReason(job, code, boundaryAt) {
  const rule = D3B_CATALOGUE[code];
  assert.equal(rule.source, 'CHANGE_REQUEST', `${code} is not a CHANGE_REQUEST reason`);
  assert.ok(job.changeRequest, `${code} requires a canonical open change request`);
  return {
    code,
    level: rule.level,
    source: 'CHANGE_REQUEST',
    sourceId: job.changeRequest.id,
    facts: { requestedAt: job.changeRequest.requestedAt, boundaryAt },
  };
}

function d3bRisk(overallLevel, reasons, nextEvaluationAt, evaluatedAt = fixedClock) {
  return {
    policyVersion: D3B_POLICY_VERSION,
    evaluatedAt,
    nextEvaluationAt,
    overallLevel,
    reasons,
  };
}

function withD3BRisk(job, risk) {
  const detail = withRecoveryTiming(job, risk.evaluatedAt);
  return { ...detail, recoveryRisk: risk };
}

function buildD3BRiskCases() {
  const normalJob = d3bNewJob({ assignmentOffer: d3bOpenOffer() });
  const normalRisk = d3bRisk(
    'NORMAL',
    [],
    d3bAt(D3B_HOUR - 10 * D3B_MINUTE),
  );

  const watchJob = d3bNewJob({ assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }) });
  const watchRisk = d3bRisk(
    'WATCH',
    [d3bOfferReason(watchJob, 'OFFER_DECLINED', watchJob.scheduledAt)],
    d3bAt(26.5 * D3B_HOUR - D3B_HOUR),
  );

  const highJob = d3bNewJob({
    scheduledAt: d3bAt(30 * D3B_MINUTE),
    scheduledEndsAt: d3bAt(90 * D3B_MINUTE),
    assignmentOffer: makeOffer({ closedAt: d3bAt(-30 * D3B_MINUTE), suggestedSolution: 'REASSIGN' }),
    changeRequest: changeRequestFixture,
    workflowContext: {
      ...baseJob.workflowContext,
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
      lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
    },
  });
  const highRiskAt = (evaluatedAt) => {
    const startReached = Date.parse(evaluatedAt) >= Date.parse(highJob.scheduledAt);
    return d3bRisk(
      'HIGH',
      [
        d3bScheduleReason(
          highJob,
          startReached ? 'APPOINTMENT_START_REACHED_REQUEST_OPEN' : 'APPOINTMENT_APPROACHING_UNRESOLVED',
          highJob.scheduledAt,
        ),
        d3bOfferReason(highJob, 'OFFER_DECLINED', highJob.scheduledAt),
        d3bRequestReason(highJob, 'OPEN_CHANGE_REQUEST', highJob.scheduledAt),
      ],
      startReached ? highJob.scheduledEndsAt : highJob.scheduledAt,
      evaluatedAt,
    );
  };
  const highRisk = highRiskAt(fixedClock);

  const criticalJob = d3bNewJob({
    scheduledAt: d3bAt(-2.5 * D3B_HOUR),
    scheduledEndsAt: d3bAt(-0.5 * D3B_HOUR),
    assignmentOffer: makeOffer({ closedAt: d3bAt(-30 * D3B_MINUTE), suggestedSolution: 'REASSIGN' }),
  });
  const criticalRisk = d3bRisk(
    'CRITICAL',
    [
      d3bScheduleReason(criticalJob, 'APPOINTMENT_END_REACHED_UNACCEPTED', criticalJob.scheduledEndsAt),
      d3bOfferReason(criticalJob, 'OFFER_DECLINED', criticalJob.scheduledAt),
    ],
    null,
  );

  const coexistingJob = d3bNewJob({
    assignmentOffer: makeOffer({ suggestedSolution: 'REASSIGN' }),
    changeRequest: changeRequestFixture,
    workflowContext: {
      ...baseJob.workflowContext,
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
      lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
    },
  });
  const coexistingRisk = d3bRisk(
    'WATCH',
    [
      d3bOfferReason(coexistingJob, 'OFFER_DECLINED', coexistingJob.scheduledAt),
      d3bRequestReason(coexistingJob, 'OPEN_CHANGE_REQUEST', coexistingJob.scheduledAt),
    ],
    d3bAt(26.5 * D3B_HOUR - D3B_HOUR),
  );

  const unknownJob = d3bNewJob({ scheduledAt: null, scheduledEndsAt: null });
  const unknownRisk = d3bRisk(
    'UNKNOWN',
    [
      d3bScheduleReason(unknownJob, 'MISSING_PLANNED_START', null),
      d3bScheduleReason(unknownJob, 'MISSING_PLANNED_END', null),
      d3bOfferReason(unknownJob, 'MISSING_OFFER', null),
    ],
    null,
  );

  const notApplicableJob = {
    ...baseJob,
    type: 'GENERAL_TASK',
    customerId: null,
    customer: null,
    status: 'NEW',
    scheduledAt: null,
    scheduledEndsAt: null,
    assignmentOffer: null,
    changeRequest: null,
    workflowContext: {
      ...baseJob.workflowContext,
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES'],
      lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
    },
  };
  const notApplicableRisk = d3bRisk('NOT_APPLICABLE', [], null);

  const cases = [
    { id: 'NORMAL', job: normalJob, risk: normalRisk, expectedReasons: [] },
    { id: 'WATCH', job: watchJob, risk: watchRisk, expectedReasons: ['OFFER_DECLINED'] },
    {
      id: 'COEXISTING',
      job: coexistingJob,
      risk: coexistingRisk,
      expectedReasons: ['OFFER_DECLINED', 'OPEN_CHANGE_REQUEST'],
    },
    {
      id: 'HIGH',
      job: highJob,
      risk: highRisk,
      expectedReasons: [
        'APPOINTMENT_APPROACHING_UNRESOLVED',
        'OFFER_DECLINED',
        'OPEN_CHANGE_REQUEST',
      ],
    },
    {
      id: 'CRITICAL',
      job: criticalJob,
      risk: criticalRisk,
      expectedReasons: ['APPOINTMENT_END_REACHED_UNACCEPTED', 'OFFER_DECLINED'],
    },
    {
      id: 'UNKNOWN',
      job: unknownJob,
      risk: unknownRisk,
      expectedReasons: ['MISSING_PLANNED_START', 'MISSING_PLANNED_END', 'MISSING_OFFER'],
    },
    {
      id: 'NOT_APPLICABLE',
      job: notApplicableJob,
      risk: notApplicableRisk,
      expectedReasons: [],
    },
  ].map((entry) => ({ ...entry, job: withD3BRisk(entry.job, entry.risk) }));
  return {
    cases,
    highRiskAt,
    legacyDetail: withRecoveryTiming(highJob, fixedClock),
    highJob,
  };
}

function buildD3BRefreshCase() {
  // A dedicated fixture whose next server boundary is 20 seconds after the
  // browser clock, so the real timer can be observed without waiting 30
  // minutes. The server instants (not the browser) define the duration.
  const refreshJob = d3bNewJob({
    scheduledAt: d3bAt(20 * D3B_SECOND),
    scheduledEndsAt: d3bAt(60 * D3B_MINUTE),
    assignmentOffer: makeOffer({ closedAt: d3bAt(-30 * D3B_MINUTE), suggestedSolution: 'REASSIGN' }),
    changeRequest: changeRequestFixture,
    workflowContext: {
      ...baseJob.workflowContext,
      allowedActions: ['EDIT_JOB_FIELDS', 'VIEW_NOTES', 'RESOLVE_CHANGE_REQUEST'],
      lifecycle: { ...baseLifecycle, acceptedAt: null, acceptedBy: null },
    },
  });
  const initialRisk = d3bRisk(
    'HIGH',
    [
      d3bScheduleReason(refreshJob, 'APPOINTMENT_APPROACHING_UNRESOLVED', refreshJob.scheduledAt),
      d3bOfferReason(refreshJob, 'OFFER_DECLINED', refreshJob.scheduledAt),
      d3bRequestReason(refreshJob, 'OPEN_CHANGE_REQUEST', refreshJob.scheduledAt),
    ],
    refreshJob.scheduledAt,
  );
  const updatedRisk = d3bRisk(
    'HIGH',
    [
      d3bScheduleReason(refreshJob, 'APPOINTMENT_START_REACHED_REQUEST_OPEN', refreshJob.scheduledAt),
      d3bOfferReason(refreshJob, 'OFFER_DECLINED', refreshJob.scheduledAt),
      d3bRequestReason(refreshJob, 'OPEN_CHANGE_REQUEST', refreshJob.scheduledAt),
    ],
    refreshJob.scheduledEndsAt,
    refreshJob.scheduledAt,
  );
  return {
    initialJob: withD3BRisk(refreshJob, initialRisk),
    updatedJob: withD3BRisk(refreshJob, updatedRisk),
    initialRisk,
    updatedRisk,
    initialEvaluatedAt: initialRisk.evaluatedAt,
    nextEvaluationAt: initialRisk.nextEvaluationAt,
  };
}

function buildD3BStaffDetail(detail) {
  const { recoveryRisk: _omitted, ...staffDetail } = detail;
  return staffDetail;
}

function runD3BFixtureSelfCheck() {
  // Fixture invariants only. The production parser in web/src/jobs/jobs-api.ts
  // is the real DTO validator; do not duplicate its drift-prone rules here.
  const { cases, legacyDetail } = buildD3BRiskCases();
  const summary = [];
  for (const entry of cases) {
    assert.equal(entry.job.recoveryRisk, entry.risk, `${entry.id}: fixture risk identity`);
    assert.equal(
      entry.job.recoveryTiming.evaluatedAt,
      entry.risk.evaluatedAt,
      `${entry.id}: D1 evaluatedAt must match the supplied server risk instant`,
    );
    assert.deepEqual(
      entry.risk.reasons.map((reason) => reason.code),
      entry.expectedReasons,
      `${entry.id}: expected reason identity`,
    );
    summary.push({
      level: entry.id,
      evaluatedAt: entry.risk.evaluatedAt,
      nextEvaluationAt: entry.risk.nextEvaluationAt,
      reasonCodes: entry.risk.reasons.map((reason) => reason.code),
      sourceIds: [...new Set(entry.risk.reasons.map((reason) => reason.sourceId))],
    });
  }

  const high = cases.find((entry) => entry.id === 'HIGH');
  const offerReason = high.risk.reasons.find((reason) => reason.source === 'OFFER');
  const requestReason = high.risk.reasons.find((reason) => reason.source === 'CHANGE_REQUEST');
  assert.ok(offerReason && requestReason, 'HIGH must retain coexisting offer and request reasons');
  assert.notEqual(offerReason.sourceId, requestReason.sourceId, 'offer/request reason identity must stay distinct');
  assert.equal(offerReason.sourceId, offerId);
  assert.equal(requestReason.sourceId, requestId);

  assert.equal(Object.hasOwn(legacyDetail, 'recoveryRisk'), false, 'legacy detail omits recoveryRisk');
  assert.equal(Object.hasOwn(buildD3BStaffDetail(high.job), 'recoveryRisk'), false, 'STAFF detail omits recoveryRisk');

  const refresh = buildD3BRefreshCase();
  assert.equal(refresh.initialRisk.overallLevel, 'HIGH');
  assert.equal(refresh.updatedRisk.overallLevel, 'HIGH');
  assert.notDeepEqual(
    refresh.initialRisk.reasons.map((reason) => reason.code),
    refresh.updatedRisk.reasons.map((reason) => reason.code),
    'the boundary refresh must change the server reason set',
  );
  assert.ok(
    refresh.updatedRisk.reasons.some((reason) => reason.code === 'APPOINTMENT_START_REACHED_REQUEST_OPEN'),
    'the boundary refresh must expose the start-reached reason',
  );

  return {
    policyVersion: D3B_POLICY_VERSION,
    cases: summary,
    managementOnly: true,
    legacyOmission: true,
    coexistingOfferAndRequestIdentity: true,
    boundaryRefreshChangesServerReasons: true,
  };
}

const empty = { items: [], total: 0, limit: 25, offset: 0, nextCursor: null };

const matrixSamples = [
  { name: 'small-mobile', width: 320, height: 800 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'text-200', width: 390, height: 844, textScale: 200 },
  { name: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4 },
  { name: 'reduced-motion', width: 390, height: 844, motion: 'reduce' },
];

const entrySamples = [
  { name: 'declined-assignment-phone', width: 390, height: 844, scenario: 'assignment-reassign' },
  { name: 'declined-assignment-desktop', width: 1440, height: 900, scenario: 'assignment-reassign' },
  { name: 'coexisting-sources-phone', width: 390, height: 844, scenario: 'coexisting' },
  { name: 'coexisting-sources-desktop', width: 1440, height: 900, scenario: 'coexisting' },
  { name: 'started-job-phone', width: 390, height: 844, scenario: 'started-change-request' },
  { name: 'started-job-desktop', width: 1440, height: 900, scenario: 'started-change-request' },
];

const baseline = process.env.CONNECTED_VISUAL_BASELINE === '1';
const report = {
  fixedClock,
  timezone: 'Europe/Istanbul',
  source: process.env.CONNECTED_VISUAL_SOURCE ?? 'working tree',
  baseline,
  samples: [],
  keepTimeMatrix: [],
  slotComparisonMatrix: [],
  slotComparisonSnapChecks: [],
  entryCases: [],
  interactions: {},
  d3b: {
    enabled: d3bEnabled,
    selectors: D3B_SELECTORS,
    policyVersion: D3B_POLICY_VERSION,
    assumptionNotes: [
      '[data-recovery-risk-level] carries overallLevel exactly once on the risk container.',
      '[data-recovery-risk-state] carries current|stale|unknown; a missing payload never renders a panel.',
      '[data-recovery-risk-reason] repeats per retained reason; its value is the catalogue code.',
      '[data-recovery-risk-source] and [data-recovery-risk-source-id] carry the canonical identity.',
      '[data-recovery-risk-reason-level] carries the single reason severity for accessible text.',
      '[data-recovery-risk-next-evaluation] is a <time datetime> with the client read hint.',
      'Manual retry reuses the active drawer [data-recovery-timing-refresh] control.',
    ],
    fixtureSelfCheck: null,
    levels: [],
    matrix: [],
    refresh: null,
    legacy: null,
    roleScope: null,
    coexisting: null,
  },
};
const issues = [];

function requireMetric(condition, message) {
  if (!condition) issues.push(message);
}

const ISTANBUL_OFFSET_MS = 3 * 3_600_000;
const JOB_011_DURATION_MS = 60 * 60_000;
const JOB_011_HORIZON_DAYS = 7;

function generateJob011SyntheticSlots(scheduledAtIso, blockers = []) {
  const startsAtMs = Date.parse(scheduledAtIso);
  const notBeforeMs = Date.parse(fixedClock);
  const localAnchor = new Date(startsAtMs + ISTANBUL_OFFSET_MS);
  const year = localAnchor.getUTCFullYear();
  const month = localAnchor.getUTCMonth();
  const day = localAnchor.getUTCDate();
  const hour = localAnchor.getUTCHours();
  const minute = localAnchor.getUTCMinutes();
  const second = localAnchor.getUTCSeconds();

  const touchesSunday = (startMs, endMs) => {
    const startLocal = new Date(startMs + ISTANBUL_OFFSET_MS);
    const endInclusiveLocal = new Date(endMs - 1 + ISTANBUL_OFFSET_MS);
    return startLocal.getUTCDay() === 0 || endInclusiveLocal.getUTCDay() === 0;
  };

  const candidates = [];
  const firstSameDayMinute = Math.max(480, Math.floor((hour * 60 + minute) / 30) * 30 + 30);
  for (let m = firstSameDayMinute; m < 1140; m += 30) {
    const cHour = Math.floor(m / 60);
    const cMinute = m % 60;
    const cStartMs = Date.UTC(year, month, day, cHour, cMinute, 0) - ISTANBUL_OFFSET_MS;
    const cEndMs = cStartMs + JOB_011_DURATION_MS;
    if (cStartMs <= startsAtMs || cStartMs <= notBeforeMs) continue;
    const endLocal = new Date(cEndMs + ISTANBUL_OFFSET_MS);
    const endMinute = endLocal.getUTCHours() * 60 + endLocal.getUTCMinutes();
    if (
      endLocal.getUTCFullYear() !== year
      || endLocal.getUTCMonth() !== month
      || endLocal.getUTCDate() !== day
      || !(endMinute < 1140 || (endMinute === 1140 && endLocal.getUTCSeconds() === 0))
    ) {
      continue;
    }
    if (touchesSunday(cStartMs, cEndMs)) continue;
    candidates.push({ startsAtMs: cStartMs, endsAtMs: cEndMs });
  }

  for (let d = 1; d <= JOB_011_HORIZON_DAYS; d += 1) {
    const cStartMs = Date.UTC(year, month, day + d, hour, minute, second) - ISTANBUL_OFFSET_MS;
    const cEndMs = cStartMs + JOB_011_DURATION_MS;
    if (cStartMs <= notBeforeMs) continue;
    if (touchesSunday(cStartMs, cEndMs)) continue;
    candidates.push({ startsAtMs: cStartMs, endsAtMs: cEndMs });
  }

  const parsedBlockers = blockers.map((b) => ({
    startsAtMs: Date.parse(b.startsAt),
    endsAtMs: Date.parse(b.endsAt),
  }));
  return candidates
    .filter((candidate) => !parsedBlockers.some(
      (b) => b.startsAtMs < candidate.endsAtMs && candidate.startsAtMs < b.endsAtMs,
    ))
    .map((candidate) => ({
      startsAt: new Date(candidate.startsAtMs).toISOString(),
      endsAt: new Date(candidate.endsAtMs).toISOString(),
    }));
}

async function openCase(browser, url, options) {
  const currentJob = options.jobOverride
    ? structuredClone(options.jobOverride)
    : buildScenarioJob(options.scenario ?? 'change-request');
  const actor = options.actor ?? manager;
  const context = await browser.newContext({
    viewport: { width: options.width, height: options.height },
    deviceScaleFactor: options.dpr ?? 1,
    locale: 'tr-TR',
    timezoneId: report.timezone,
    reducedMotion: options.motion ?? 'no-preference',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  const unexpected = [];
  const mutations = [];
  const jobDetailRequests = [];
  const candidateRequests = [];
  const staffRequests = [];
  const availableSlotRequests = [];
  let jobDetailCallCount = 0;
  let candidateCallCount = 0;
  let jobDetailGateArmed = false;
  // One-shot server failure for the next job-detail read. Armed by the caller
  // at the moment the boundary refresh is due, so the opening canonical read
  // is never the request that fails. The optional payload replaces the stored
  // server job before the failure, so the retry observes the later snapshot.
  let jobDetailFailureJob = null;
  let slotComparisonGateArmed = false;
  let currentSlotGatedCount = 0;
  let releasePending;
  const pendingGate = () => new Promise((complete) => {
    releasePending = complete;
  });
  let currentGate = pendingGate();
  let releaseJobDetail;
  const jobDetailPendingGate = () => new Promise((complete) => {
    releaseJobDetail = complete;
  });
  let currentJobDetailGate = jobDetailPendingGate();
  let releaseCurrentSlot;
  const currentSlotPendingGate = () => new Promise((complete) => {
    releaseCurrentSlot = complete;
  });
  let currentSlotGate = currentSlotPendingGate();
  let serverJob = structuredClone(currentJob);

  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
  });
  await page.clock.setFixedTime(new Date(options.browserClock ?? fixedClock));

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const method = request.method();
    const parsedUrl = new URL(request.url());
    const path = parsedUrl.pathname;
    const send = (json, status = 200) => route.fulfill({ json, status });

    if (method === 'GET' && path === '/api/auth/me') return send({ user: actor });
    if (method === 'GET' && path === jobPath) {
      jobDetailCallCount += 1;
      const sequenced = Array.isArray(options.jobDetailSequence)
        ? options.jobDetailSequence[jobDetailCallCount - 1]
        : undefined;
      const planned = typeof options.jobDetailPlan === 'function'
        ? options.jobDetailPlan({ call: jobDetailCallCount, serverJob })
        : undefined;
      const seqEntry = planned ?? sequenced;
      if (jobDetailFailureJob !== null) {
        serverJob = structuredClone(jobDetailFailureJob);
        jobDetailFailureJob = null;
        jobDetailRequests.push({
          call: jobDetailCallCount,
          version: serverJob.version,
          evaluatedAt: null,
          proposalStatus: null,
          riskLevel: null,
          riskEvaluatedAt: null,
          status: 500,
        });
        return send({ error: 'Güncel iş bilgileri alınamadı.' }, 500);
      }
      const shouldGate = Boolean(seqEntry?.gate) || (jobDetailGateArmed && jobDetailCallCount > 1);
      if (shouldGate) {
        await currentJobDetailGate;
        currentJobDetailGate = jobDetailPendingGate();
        jobDetailGateArmed = false;
      }
      if (seqEntry?.status && seqEntry.status >= 400) {
        jobDetailRequests.push({
          call: jobDetailCallCount,
          version: serverJob.version,
          evaluatedAt: null,
          proposalStatus: null,
          riskLevel: null,
          riskEvaluatedAt: null,
          status: seqEntry.status,
        });
        return send(seqEntry.errorBody ?? { error: 'Güncel iş bilgileri alınamadı.' }, seqEntry.status);
      }
      let payload = serverJob;
      if (seqEntry) {
        const nextBase = {
          ...serverJob,
          ...(seqEntry.jobOverrides ?? {}),
        };
        if (seqEntry.omitRecoveryTiming) {
          const { recoveryTiming: _omitted, ...withoutTiming } = nextBase;
          payload = withoutTiming;
        } else if (seqEntry.recoveryTiming !== undefined) {
          payload = { ...nextBase, recoveryTiming: seqEntry.recoveryTiming };
        } else if (seqEntry.evaluatedAt !== undefined) {
          payload = withRecoveryTiming(nextBase, seqEntry.evaluatedAt);
        } else {
          payload = nextBase;
        }
        if (seqEntry.omitRecoveryRisk) {
          const { recoveryRisk: _omittedRisk, ...withoutRisk } = payload;
          payload = withoutRisk;
        } else if (seqEntry.recoveryRisk !== undefined) {
          payload = {
            ...withRecoveryTiming(nextBase, seqEntry.recoveryRisk.evaluatedAt),
            recoveryRisk: seqEntry.recoveryRisk,
          };
        }
        if (seqEntry.persistToServer !== false) {
          serverJob = payload;
        }
      }
      jobDetailRequests.push({
        call: jobDetailCallCount,
        version: payload.version,
        evaluatedAt: payload.recoveryTiming?.evaluatedAt ?? null,
        proposalStatus: payload.recoveryTiming?.proposalStatus ?? null,
        riskLevel: payload.recoveryRisk?.overallLevel ?? null,
        riskEvaluatedAt: payload.recoveryRisk?.evaluatedAt ?? null,
      });
      return send(payload);
    }
    if (method === 'GET' && path === '/api/notifications/unread-count') return send({ unreadCount: 0 });
    if (method === 'GET' && path === '/api/web-push/status') {
      return send({ enabled: false, subscribed: false, vapidPublicKey: null });
    }
    if (method === 'POST' && path === '/api/notifications/read-by-entity') return send({ markedCount: 0 });
    if (method === 'POST' && path === '/api/job-cards/available-slots') {
      const slotBody = request.postDataJSON();
      availableSlotRequests.push(slotBody);
      const slotMode = options.slotComparisonMode ?? 'default';
      const isVersioned = slotBody.expectedJobVersion !== undefined;
      const finishVersioned = (slots) => {
        if (!isVersioned) return send({ slots });
        if (slotBody.jobCardId !== serverJob.id) {
          return send({ code: 'JOB_CARD_NOT_FOUND', error: 'JobCard bulunamadı.' }, 404);
        }
        if (slotBody.expectedJobVersion !== serverJob.version) {
          return send({ code: 'VERSION_CONFLICT', error: 'JobCard başka bir işlem tarafından güncellendi.' }, 409);
        }
        return send({ slots, jobVersion: serverJob.version });
      };

      const currentStaffFriBusy = [
        { startsAt: '2026-11-27T12:30:00.000Z', endsAt: '2026-11-27T16:00:00.000Z' },
      ];
      const fullHorizonBlocked = [
        { startsAt: '2026-11-26T00:00:00.000Z', endsAt: '2026-12-10T00:00:00.000Z' },
      ];

      if (slotMode === 'version-conflict' && slotComparisonGateArmed && slotBody.assignedTo === staff.id) {
        currentSlotGatedCount += 1;
        if (currentSlotGatedCount === 1) {
          await currentSlotGate;
          currentSlotGate = currentSlotPendingGate();
          serverJob = { ...serverJob, version: serverJob.version + 1 };
          return finishVersioned(generateJob011SyntheticSlots(slotBody.scheduledAt, currentStaffFriBusy));
        }
      }
      if (slotMode === 'loading-and-error' && slotComparisonGateArmed && slotBody.assignedTo === staff.id) {
        currentSlotGatedCount += 1;
        if (currentSlotGatedCount === 1) {
          await currentSlotGate;
          currentSlotGate = currentSlotPendingGate();
          return send({ code: 'INTERNAL_ERROR', error: 'Uygun saatler yüklenemedi.' }, 500);
        }
        return finishVersioned(generateJob011SyntheticSlots(slotBody.scheduledAt, currentStaffFriBusy));
      }
      if (slotMode === 'empty-replacement' && slotBody.assignedTo === backupSuccessor.id) {
        return finishVersioned(generateJob011SyntheticSlots(slotBody.scheduledAt, fullHorizonBlocked));
      }
      if (
        (slotMode === 'distinct-staff'
          || slotMode === 'empty-replacement'
          || slotMode === 'loading-and-error'
          || slotMode === 'version-conflict')
        && slotBody.assignedTo === staff.id
      ) {
        return finishVersioned(generateJob011SyntheticSlots(slotBody.scheduledAt, currentStaffFriBusy));
      }
      return finishVersioned(generateJob011SyntheticSlots(slotBody.scheduledAt));
    }
    if (method === 'GET' && path === jobPath + '/recovery-staff-candidates') {
      const limit = Number(parsedUrl.searchParams.get('limit') ?? '25');
      const offset = Number(parsedUrl.searchParams.get('offset') ?? '0');
      candidateCallCount += 1;
      candidateRequests.push({ limit, offset });

      const mode = options.candidatesMode ?? 'default';
      if (mode === 'manual-refresh') {
        if (candidateCallCount === 1) {
          return send({
            jobCardId: serverJob.id,
            jobVersion: serverJob.version,
            scheduledAt: serverJob.scheduledAt,
            scheduledEndsAt: serverJob.scheduledEndsAt,
            items: [{ id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' }],
            limit,
            offset,
            hasMore: false,
          });
        }
        await currentGate;
        currentGate = pendingGate();
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [
            { id: successor.id, name: successor.name, availability: 'AVAILABLE' },
            { id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' },
          ],
          limit,
          offset,
          hasMore: false,
        });
      }
      if (options.keepTimeConflict) {
        if (candidateCallCount === 1) {
          return send({
            jobCardId: serverJob.id,
            jobVersion: serverJob.version,
            scheduledAt: serverJob.scheduledAt,
            scheduledEndsAt: serverJob.scheduledEndsAt,
            items: [
              { id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' },
              { id: successor.id, name: successor.name, availability: 'AVAILABLE' },
              { id: backupSuccessor.id, name: backupSuccessor.name, availability: 'AVAILABLE' },
            ],
            limit,
            offset,
            hasMore: false,
          });
        }
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [
            { id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' },
            { id: successor.id, name: successor.name, availability: 'CALENDAR_CONFLICT' },
            { id: backupSuccessor.id, name: backupSuccessor.name, availability: 'AVAILABLE' },
          ],
          limit,
          offset,
          hasMore: false,
        });
      }
      if (mode === 'error-no-fallback') {
        return send({ error: 'Aday listesi geçici olarak alınamadı.' }, 500);
      }
      if (mode === 'loading-error-retry') {
        if (candidateCallCount === 1) {
          await currentGate;
          currentGate = pendingGate();
          return send({ error: 'Geçici ağ hatası.' }, 500);
        }
        if (candidateCallCount === 2) {
          const page1 = Array.from({ length: 25 }, (_, i) => ({
            id: `99990000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
            name: `Çakışan Personel ${i + 1}`,
            availability: 'CALENDAR_CONFLICT',
          }));
          return send({
            jobCardId: serverJob.id,
            jobVersion: serverJob.version,
            scheduledAt: serverJob.scheduledAt,
            scheduledEndsAt: serverJob.scheduledEndsAt,
            items: page1,
            limit: 25,
            offset: 0,
            hasMore: true,
          });
        }
        if (candidateCallCount === 3) {
          return send({ error: 'Sayfa yüklenemedi.' }, 500);
        }
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [{ id: successor.id, name: successor.name, availability: 'AVAILABLE' }],
          limit: 25,
          offset: 25,
          hasMore: false,
        });
      }
      if (mode === 'empty') {
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [],
          limit,
          offset,
          hasMore: false,
        });
      }
      if (mode === 'no-availability') {
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [{ id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' }],
          limit,
          offset,
          hasMore: false,
        });
      }
      if (mode === 'stale-version') {
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version + 1,
          scheduledAt: serverJob.scheduledAt,
          scheduledEndsAt: serverJob.scheduledEndsAt,
          items: [{ id: successor.id, name: successor.name, availability: 'AVAILABLE' }],
          limit,
          offset,
          hasMore: false,
        });
      }
      if (mode === 'stale-interval') {
        return send({
          jobCardId: serverJob.id,
          jobVersion: serverJob.version,
          scheduledAt: '2026-11-28T09:00:00.000Z',
          scheduledEndsAt: '2026-11-28T10:00:00.000Z',
          items: [{ id: successor.id, name: successor.name, availability: 'AVAILABLE' }],
          limit,
          offset,
          hasMore: false,
        });
      }
      return send({
        jobCardId: serverJob.id,
        jobVersion: serverJob.version,
        scheduledAt: serverJob.scheduledAt,
        scheduledEndsAt: serverJob.scheduledEndsAt,
        items: [
          { id: conflictStaff.id, name: conflictStaff.name, availability: 'CALENDAR_CONFLICT' },
          { id: successor.id, name: successor.name, availability: 'AVAILABLE' },
        ],
        limit,
        offset,
        hasMore: false,
      });
    }
    if (method === 'POST' && path === '/api/job-cards/customer-schedule/evaluate') {
      return send({
        level: 'CLEAR',
        safeMessage: null,
        conflicts: [],
        recentVisit: null,
        suggestedAlternativeAt: null,
      });
    }
    if (method === 'GET' && path === '/api/staff') {
      staffRequests.push(parsedUrl.search);
      const staffPool = options.includeBackupStaff ? [staff, successor, backupSuccessor] : [staff, successor];
      return send(
        staffPool.map((person) => ({
          id: person.id,
          version: 1,
          user: {
            ...manager,
            ...person,
            email: person.id + '@example.invalid',
            role: 'STAFF',
            lastLoginAt: null,
            createdAt: fixedClock,
            updatedAt: fixedClock,
          },
          title: null,
          phone: null,
          region: null,
          managerUserId: null,
          managerName: null,
          counters: {
            open: 0,
            waitingApproval: 0,
            revisionRequested: 0,
            completedThisMonth: 0,
            overdue: 0,
          },
        })),
      );
    }
    if (method === 'GET' && path === '/api/customers') {
      return send({ items: [customerRecord], total: 1, limit: 20, offset: 0, nextCursor: null });
    }
    if (method === 'GET' && path === `/api/customers/${customerId}`) {
      return send(customerRecord);
    }
    if (method === 'GET' && path === jobPath + '/submission-lateness') return send({ open: null });
    if (method === 'GET' && path === jobPath + '/sales') {
      return send({ items: [], total: 0, limit: 20, offset: 0 });
    }
    if (method === 'GET' && path === jobPath + '/sale-create-context') {
      return send({
        sourceVisitId: jobId,
        sourceVersion: serverJob.version,
        eligible: false,
        blockedReason: 'SOURCE_NOT_ELIGIBLE',
        customer: serverJob.customer,
        assignee: serverJob.assignee,
        plannedContact: null,
        metContact: null,
        activeSale: null,
      });
    }
    if (
      method === 'GET'
      && ['/delivery-items', '/notes', '/activity', '/follow-ups', '/overdue-incidents'].some(
        (endpoint) => path === jobPath + endpoint,
      )
    ) {
      return send(empty);
    }
    if (
      method === 'GET'
      && (path === '/api/notifications'
        || path === '/api/job-cards/change-requests/open'
        || path.endsWith('/assignment-offers/needs-action')
        || path === '/api/job-cards/pending-acceptance/past-start'
        || path.endsWith('/unaccepted-past-start'))
    ) {
      return send(empty);
    }

    if (method === 'POST' && path === jobPath + '/assignment-offers/accept-proposal') {
      const body = request.postDataJSON();
      mutations.push({ type: 'ACCEPT_PROPOSAL', body });
      if (options.proposalExpiredOnSubmit) {
        serverJob = withRecoveryTiming(serverJob, '2026-11-27T11:05:00.000Z');
        return send({
          code: 'ASSIGNMENT_PROPOSAL_EXPIRED',
          error: 'Önerilen zaman geçti.',
        }, 409);
      }
      if (options.holdPending) {
        await currentGate;
        currentGate = pendingGate();
      }
      const proposedAt = serverJob.assignmentOffer?.proposedScheduledAt ?? '2026-11-27T11:00:00.000Z';
      const proposedEnd = serverJob.assignmentOffer?.proposedScheduledEndsAt ?? '2026-11-27T12:00:00.000Z';
      serverJob = withRecoveryTiming({
        ...serverJob,
        status: 'ACCEPTED',
        version: serverJob.version + 1,
        scheduledAt: proposedAt,
        scheduledEndsAt: proposedEnd,
        assignmentOffer: {
          ...serverJob.assignmentOffer,
          state: 'ACCEPTED',
          proposalAcceptedAt: fixedClock,
        },
        workflowContext: {
          ...serverJob.workflowContext,
          allowedCommands: ['START', 'CANCEL'],
          lifecycle: {
            ...serverJob.workflowContext.lifecycle,
            acceptedAt: fixedClock,
            acceptedBy: serverJob.assignee,
          },
        },
      });
      return send({
        jobCardId: jobId,
        offerId: body.offerId,
        scheduledAt: proposedAt,
        scheduledEndsAt: proposedEnd,
      });
    }

    if (method === 'POST' && path === jobPath + '/assignment-offers/reoffer') {
      const body = request.postDataJSON();
      mutations.push({ type: 'REOFFER', body });
      if (options.holdPending) {
        await currentGate;
        currentGate = pendingGate();
      }
      const newOfferId = '99999999-9999-4999-8999-999999999999';
      serverJob = withRecoveryTiming({
        ...serverJob,
        version: serverJob.version + 1,
        assignmentOffer: {
          ...makeOffer(),
          id: newOfferId,
          state: 'OPEN',
          openedAt: fixedClock,
          acceptanceDueAt: '2026-11-27T12:00:00.000Z',
          closedAt: null,
          closeReason: null,
          closeText: null,
          suggestedSolution: null,
        },
      });
      return send({
        jobCardId: jobId,
        offerId: newOfferId,
        acceptanceDueAt: '2026-11-27T12:00:00.000Z',
        urgentReason: null,
      });
    }

    if (method === 'POST' && path === jobPath + '/change-requests/' + requestId + '/resolve') {
      const body = request.postDataJSON();
      mutations.push({ type: 'RESOLVE_CHANGE_REQUEST', body });
      if (options.holdPending) {
        await currentGate;
        currentGate = pendingGate();
      }
      serverJob = withRecoveryTiming({
        ...serverJob,
        version: serverJob.version + 1,
        changeRequest: null,
      });
      return send({
        jobCardId: jobId,
        changeRequestId: requestId,
        resolution: body.resolution,
        resolvedAt: fixedClock,
      });
    }

    if (method === 'POST' && path === jobPath + '/cancel') {
      const body = request.postDataJSON();
      mutations.push({ type: 'CANCEL', body });
      if (options.holdPending) {
        await currentGate;
        currentGate = pendingGate();
      }
      serverJob = withRecoveryTiming({
        ...serverJob,
        status: 'CANCELLED',
        version: serverJob.version + 1,
        changeRequest: null,
        assignmentOffer: null,
        workflowContext: {
          ...serverJob.workflowContext,
          allowedCommands: [],
          allowedActions: ['VIEW_NOTES'],
          lifecycle: {
            ...serverJob.workflowContext.lifecycle,
            cancelledAt: fixedClock,
            cancelledBy: manager,
            cancelReason: body.cancelReason,
            cancelledFromStatus: serverJob.status,
          },
        },
      });
      return send(serverJob);
    }

    if (method === 'PATCH' && path === jobPath) {
      const mutation = request.postDataJSON();
      mutations.push({ type: 'PATCH', body: mutation });
      if ((options.transferConflict || options.keepTimeConflict) && mutations.filter((m) => m.type === 'PATCH').length === 1) {
        return send(
          options.keepTimeConflict
            ? { code: 'CALENDAR_CONFLICT', error: 'Seçilen personelin bu saatte başka randevusu var.' }
            : { code: 'OCCUPANCY_LIMIT_REACHED', error: 'Bu saat için personel takvimi dolu.' },
          409,
        );
      }
      if (options.holdPending) {
        await currentGate;
        currentGate = pendingGate();
      }
      const nextAssignee =
        mutation.assignedTo === successor.id
          ? successor
          : mutation.assignedTo === backupSuccessor.id
            ? backupSuccessor
            : mutation.assignedTo === staff.id
              ? staff
              : serverJob.assignee;
      const duration =
        serverJob.scheduledEndsAt && serverJob.scheduledAt
          ? Date.parse(serverJob.scheduledEndsAt) - Date.parse(serverJob.scheduledAt)
          : 3_600_000;
      const nextScheduledAt = mutation.scheduledAt !== undefined ? mutation.scheduledAt : serverJob.scheduledAt;
      const nextEndsAt = nextScheduledAt
        ? new Date(Date.parse(nextScheduledAt) + duration).toISOString()
        : serverJob.scheduledEndsAt;
      const offerChanged = Boolean(mutation.assignedTo || mutation.scheduledAt);
      serverJob = withRecoveryTiming({
        ...serverJob,
        status: offerChanged ? 'NEW' : serverJob.status,
        version: serverJob.version + 1,
        title: mutation.title ?? serverJob.title,
        description: mutation.description !== undefined ? mutation.description : serverJob.description,
        priority: mutation.priority ?? serverJob.priority,
        engagementKind: mutation.engagementKind ?? serverJob.engagementKind,
        customerId: mutation.customerId ?? serverJob.customerId,
        assignedTo: nextAssignee.id,
        assignee: nextAssignee,
        scheduledAt: nextScheduledAt,
        scheduledEndsAt: nextEndsAt,
        changeRequest: mutation.changeRequestResolution ? null : serverJob.changeRequest,
        workflowContext: {
          ...serverJob.workflowContext,
          lifecycle: offerChanged
            ? { ...serverJob.workflowContext.lifecycle, acceptedAt: null, acceptedBy: null }
            : serverJob.workflowContext.lifecycle,
        },
        assignmentOffer: offerChanged
          ? {
              ...makeOffer(),
              id: '77777777-7777-4777-8777-777777777778',
              state: 'OPEN',
              assignee: nextAssignee,
              openedAt: fixedClock,
              acceptanceDueAt: '2026-11-27T12:00:00.000Z',
              closedAt: null,
              closeReason: null,
              closeText: null,
              suggestedSolution: null,
            }
          : serverJob.assignmentOffer,
      });
      if (options.transferLostResponse) return route.abort('connectionreset');
      return send(serverJob);
    }

    unexpected.push(method + ' ' + path);
    return send({ error: 'Unexpected test request' }, 404);
  });

  if (options.waitForPageSlotSearch) {
    // This fixture has a scheduled interval. The page's own advisory search
    // runs on a debounce even with the recovery drawer closed. Observe that
    // exact response before callers take the drawer-only request snapshot.
    const pageSlotSearch = page.waitForEvent('requestfinished', {
      predicate: (request) => {
        if (request.method() !== 'POST' || new URL(request.url()).pathname !== '/api/job-cards/available-slots') {
          return false;
        }
        const body = request.postDataJSON();
        return body.jobCardId === currentJob.id
          && body.assignedTo === currentJob.assignedTo
          && body.scheduledAt === currentJob.scheduledAt
          && body.expectedJobVersion === undefined;
      },
    });
    await Promise.all([pageSlotSearch, page.goto(url + '/jobs/' + jobId)]);
    assert.equal(availableSlotRequests.length, 1, 'Expected one page slot search before opening the drawer');
  } else {
    await page.goto(url + '/jobs/' + jobId);
  }
  if (options.textScale) {
    await page.addStyleTag({ content: `html { font-size: ${options.textScale}%; }` });
  }
  if (options.expectRecovery === false) {
    await page.locator('[data-job-detail="true"]').waitFor();
  } else {
    await page.locator('[data-manager-recovery="true"]').waitFor();
  }
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => {
    const loadedFaces = [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => ({ family: face.family, weight: face.weight, style: face.style }));
    const sourceSansFaces = loadedFaces.filter((face) => face.family.includes('Source Sans 3'));
    return {
      bodyFontFamily: getComputedStyle(document.body).fontFamily,
      loadedCount: loadedFaces.length,
      sourceSansLoadedCount: sourceSansFaces.length,
      sourceSansFamilies: [...new Set(sourceSansFaces.map((face) => face.family))],
    };
  });
  return {
    page,
    context,
    fonts,
    errors,
    unexpected,
    mutations,
    jobDetailRequests,
    candidateRequests,
    staffRequests,
    availableSlotRequests,
    release: () => releasePending?.(),
    armJobDetailGate: () => { jobDetailGateArmed = true; },
    armJobDetailFailure: (nextJob) => { jobDetailFailureJob = structuredClone(nextJob); },
    releaseJobDetail: () => releaseJobDetail?.(),
    armSlotComparisonGate: () => { slotComparisonGateArmed = true; },
    releaseCurrentSlot: () => releaseCurrentSlot?.(),
  };
}

async function capture(page, name) {
  await page.screenshot({ path: resolve(screenshotsDir, name + '.png'), animations: 'disabled' });
}

async function pageGeometry(page) {
  return page.evaluate(() => {
    const box = (element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom };
    };
    const detail = document.querySelector('[data-job-detail="true"]');
    const recovery = detail.querySelector('[data-manager-recovery="true"]');
    const triggerButtons = [...detail.querySelectorAll('[data-manager-recovery-trigger]')];
    const siblingRecoveryTriggers = [
      ...detail.querySelectorAll('button'),
    ].filter((btn) => btn.textContent.trim() === 'Görevi çözüme ulaştır');
    const targets = [...recovery.querySelectorAll('button')]
      .filter((element) => element.getClientRects().length)
      .map((element) => ({ label: element.textContent.trim(), ...box(element) }));
    const sections = [...detail.querySelectorAll('[data-job-detail-section]')]
      .filter((element) => element.getClientRects().length)
      .map((element) => element.dataset.jobDetailSection);
    const responsibility = detail.querySelector('[data-job-detail-section="responsibility"]');
    const fixedNav = document.querySelector('.mobile-bottom-nav, .bottom-nav');

    const header = recovery.querySelector('.job-recovery-header');
    const sources = recovery.querySelector('.job-recovery-sources');
    const actions = recovery.querySelector('.review-buttons');
    const gapBetween = (a, b) =>
      a && b ? Math.round((b.getBoundingClientRect().top - a.getBoundingClientRect().bottom) * 100) / 100 : null;

    return {
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
      documentWidth: document.documentElement.scrollWidth,
      rootFont: getComputedStyle(document.documentElement).fontSize,
      motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      triggerCount: triggerButtons.length,
      duplicateTriggerCount: siblingRecoveryTriggers.length,
      hasOfferSource: Boolean(recovery.querySelector('[data-assignment-offer-recovery]')),
      hasChangeRequestSource: Boolean(recovery.querySelector('[data-change-request="management"]')),
      hasTimingRefresh: Boolean(recovery.querySelector('[data-recovery-timing-refresh]')),
      timingEvaluatedAtText: recovery.querySelector('[data-recovery-timing-evaluated-at]')?.textContent?.trim() ?? null,
      targets,
      sections,
      responsibilityNested: recovery.contains(responsibility),
      navigationLinks: [...document.querySelectorAll('nav a')].map((anchor) => anchor.getAttribute('href')),
      bottomNavigation: fixedNav ? box(fixedNav) : null,
      summaryGaps: {
        headerToSources: gapBetween(header, sources),
        sourcesToButton: gapBetween(sources, actions),
      },
    };
  });
}

async function overlayTargets(overlay) {
  const controls = await overlay
    .locator(
      'button:visible, select:visible, textarea:visible, [role="spinbutton"]:visible, input[type="datetime-local"]:not(.wheel-field-proxy):visible, input[type="date"]:not(.wheel-field-proxy):visible, input[type="text"]:visible',
    )
    .evaluateAll((elements) =>
      elements.map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return {
          label: element.getAttribute('aria-label') ?? element.textContent.trim() ?? element.name ?? element.tagName,
          width,
          height,
        };
      }),
    );
  const checkboxLabels = await overlay
    .locator('.form-checkbox-row label:visible')
    .evaluateAll((labels) =>
      labels.map((label) => {
        const { width, height } = label.getBoundingClientRect();
        return { label: label.textContent.trim(), width, height };
      }),
    );
  return [...controls, ...checkboxLabels];
}

async function drawerGeometry(page) {
  return page.evaluate(() => {
    const root = document.querySelector('[data-servora-form-drawer]');
    const dialog = root.querySelector('[role="dialog"]');
    const header = dialog.querySelector('.form-drawer-header');
    const title = header.querySelector('h2').getBoundingClientRect();
    const close = header.querySelector('.drawer-close').getBoundingClientRect();
    const form = dialog.querySelector('[data-manager-recovery-form]');
    const grid = form.querySelector('.manager-recovery-grid');
    const contextEl = form.querySelector('.manager-recovery-context');
    const mainEl = form.querySelector('.manager-recovery-main');
    const decisions = form.querySelector('.manager-recovery-decisions');
    const unavailable = form.querySelector('.manager-recovery-unavailable');
    const fields = form.querySelector('.manager-recovery-fields');
    const preview = form.querySelector('.manager-recovery-preview');
    const footer = form.querySelector('.manager-recovery-footer');
    const primaryBtn = footer.querySelector('button[type="submit"], button.primary-button');

    const radioRows = [...form.querySelectorAll('.manager-recovery-decision-row')].map((row) => {
      const r = row.getBoundingClientRect();
      return {
        decision: row.dataset.recoveryDecision,
        label: row.querySelector('.manager-recovery-decision-title')?.textContent?.trim() ?? '',
        width: r.width,
        height: r.height,
      };
    });
    const footerButtons = [...footer.querySelectorAll('button')].map((btn) => {
      const r = btn.getBoundingClientRect();
      return { label: btn.textContent.trim(), width: r.width, height: r.height };
    });
    const nestedPermanentCards = form.querySelectorAll('.surface-flat, .detail-summary').length;

    const gridStyle = getComputedStyle(grid);
    const gridColCount = gridStyle.gridTemplateColumns.trim().split(/\s+/).length;
    const contextRect = contextEl.getBoundingClientRect();
    const mainRect = mainEl.getBoundingClientRect();
    const vGap = (a, b) =>
      a && b ? Math.round((b.getBoundingClientRect().top - a.getBoundingClientRect().bottom) * 100) / 100 : null;
    const hGap = (a, b) =>
      a && b ? Math.round((b.getBoundingClientRect().left - a.getBoundingClientRect().right) * 100) / 100 : null;

    const afterDecisions = unavailable ?? fields ?? preview;
    const afterFields = fields ? preview : null;
    const comparisonEl = form.querySelector('[data-recovery-slot-comparison="true"]');
    const comparisonStyle = comparisonEl ? getComputedStyle(comparisonEl) : null;
    const comparisonListEl = comparisonEl?.querySelector('.manager-recovery-slot-comparison-list') ?? null;
    const comparisonListStyle = comparisonListEl ? getComputedStyle(comparisonListEl) : null;
    const readyChipTexts = comparisonEl
      ? [...comparisonEl.querySelectorAll('[data-slot-comparison-chip="ready"]')].map((el) => el.textContent?.trim() ?? '')
      : [];

    const slotComparison = comparisonEl && comparisonStyle
      ? {
          clientWidth: comparisonEl.clientWidth,
          scrollWidth: comparisonEl.scrollWidth,
          overflow: comparisonEl.scrollWidth > comparisonEl.clientWidth + 1,
          paddingZero:
            parseFloat(comparisonStyle.paddingTop) === 0
            && parseFloat(comparisonStyle.paddingRight) === 0
            && parseFloat(comparisonStyle.paddingBottom) === 0
            && parseFloat(comparisonStyle.paddingLeft) === 0,
          borderZero:
            parseFloat(comparisonStyle.borderTopWidth) === 0
            && parseFloat(comparisonStyle.borderRightWidth) === 0
            && parseFloat(comparisonStyle.borderBottomWidth) === 0
            && parseFloat(comparisonStyle.borderLeftWidth) === 0,
          backgroundTransparent: comparisonStyle.backgroundColor === 'rgba(0, 0, 0, 0)',
          headingCount: comparisonEl.querySelectorAll('h1, h2, h3, h4, h5, h6').length,
          statusRegionMounted: Boolean(comparisonEl.querySelector('[data-slot-comparison-status="true"][role="status"]')),
          anchorText: comparisonEl.querySelector('[data-slot-comparison-anchor="true"]')?.textContent?.trim() ?? '',
          statusText: comparisonEl.querySelector('[data-slot-comparison-status="true"]')?.textContent?.trim() ?? '',
          listTag: comparisonListEl?.tagName ?? null,
          gridColumns: comparisonListStyle ? comparisonListStyle.gridTemplateColumns.trim().split(/\s+/).length : null,
          readyChipTexts,
          noRedundantReadyLabel: readyChipTexts.every((text) => !text.includes('En erken öneri')),
          currentSlotDateTime:
            comparisonEl.querySelector('[data-slot-comparison-role="current"] time')?.getAttribute('dateTime') ?? null,
          currentSlotText:
            comparisonEl.querySelector('[data-slot-comparison-role="current"] [data-slot-comparison-chip]')?.textContent?.trim() ?? '',
        }
      : null;

    return {
      drawerWidth: dialog.getBoundingClientRect().width,
      header: {
        width: header.clientWidth,
        titleWidth: title.width,
        titleHeight: title.height,
        closeWidth: close.width,
        closeHeight: close.height,
      },
      scroller: {
        clientWidth: dialog.clientWidth,
        scrollWidth: dialog.scrollWidth,
      },
      formOverflow: {
        clientWidth: form.clientWidth,
        scrollWidth: form.scrollWidth,
      },
      gridColumns: gridColCount,
      twoColumnSideBySide:
        gridColCount === 2 && contextRect.right <= mainRect.left + 1 && Math.abs(contextRect.top - mainRect.top) < 4,
      nestedPermanentCards,
      slotComparison,
      hasTimingRefresh: Boolean(form.querySelector('[data-recovery-timing-refresh]')),
      timingEvaluatedAtDateTime: form.querySelector('[data-recovery-timing-evaluated-at]')?.getAttribute('datetime') ?? null,
      timingEvaluatedAtText: form.querySelector('[data-recovery-timing-evaluated-at]')?.textContent?.trim() ?? null,
      primaryFont: primaryBtn ? parseFloat(getComputedStyle(primaryBtn).fontSize) : null,
      radioRows,
      footerButtons,
      sectionGaps: {
        contextToMainHorizontal: gridColCount === 2 ? hGap(contextEl, mainEl) : null,
        contextToMainVertical: gridColCount === 1 ? vGap(contextEl, mainEl) : null,
        decisionsToNext: vGap(decisions, afterDecisions),
        unavailableToNext: unavailable ? vGap(unavailable, fields ?? preview) : null,
        fieldsToPreview: afterFields ? vGap(fields, preview) : null,
        previewToFooter: vGap(preview, footer),
      },
    };
  });
}

async function recoveryRiskDom(scope) {
  return scope.evaluate((root, selectors) => {
    const levelElement = root.querySelector(selectors.level);
    const stateElement = root.querySelector(selectors.state);
    const nextElement = root.querySelector(selectors.nextEvaluationAt);
    const reasons = [...root.querySelectorAll(selectors.reason)].map((element) => ({
      code: element.getAttribute('data-recovery-risk-reason'),
      level: element.getAttribute('data-recovery-risk-reason-level'),
      source: element.getAttribute('data-recovery-risk-source'),
      sourceId: element.getAttribute('data-recovery-risk-source-id'),
      hasText: (element.textContent ?? '').trim().length > 0,
      width: Math.round(element.getBoundingClientRect().width * 100) / 100,
      height: Math.round(element.getBoundingClientRect().height * 100) / 100,
    }));
    const nextIsTime = nextElement ? nextElement.tagName === 'TIME' : null;
    return {
      level: levelElement?.getAttribute('data-recovery-risk-level') ?? null,
      levelText: (levelElement?.textContent ?? '').trim(),
      state: stateElement?.getAttribute('data-recovery-risk-state') ?? null,
      reasons,
      nextEvaluationAt: nextElement?.getAttribute('datetime') ?? null,
      nextEvaluationAtIsTime: nextIsTime,
      manualRefreshCount: root.querySelectorAll('[data-recovery-timing-refresh]').length,
    };
  }, D3B_SELECTORS);
}

function assertD3BRiskDom(dom, expected, label) {
  assert.equal(dom.level, expected.level, `${label}: overall risk level`);
  assert.equal(dom.state, expected.state ?? 'current', `${label}: risk state`);
  assert.ok(D3B_REASON_STATES.includes(dom.state), `${label}: unknown risk state ${dom.state}`);
  assert.deepEqual(
    dom.reasons.map((reason) => reason.code),
    expected.reasonCodes,
    `${label}: retained reason identity and order`,
  );
  for (const reason of dom.reasons) {
    assert.ok(reason.source, `${label}: ${reason.code} source`);
    assert.ok(reason.level, `${label}: ${reason.code} severity`);
    assert.ok(reason.hasText, `${label}: ${reason.code} must expose accessible text`);
  }
  if (expected.nextEvaluationAt !== undefined) {
    assert.equal(dom.nextEvaluationAt, expected.nextEvaluationAt, `${label}: server nextEvaluationAt`);
    assert.equal(dom.nextEvaluationAtIsTime, expected.nextEvaluationAt === null ? null : true, `${label}: nextEvaluationAt <time>`);
  }
  if (expected.sourceIds) {
    for (const [source, sourceId] of Object.entries(expected.sourceIds)) {
      const reason = dom.reasons.find((entry) => entry.source === source);
      assert.ok(reason, `${label}: missing ${source} reason`);
      assert.equal(reason.sourceId, sourceId, `${label}: ${source} canonical identity`);
    }
  }
}

async function assertNoPollingStorm(page, detailRequests, quietMs = 1200) {
  const before = detailRequests.length;
  await page.waitForTimeout(quietMs);
  assert.equal(detailRequests.length, before, 'risk refresh must not poll the canonical detail endpoint');
}

async function waitForRiskState(page, acceptedStates, timeout = 30_000) {
  await page.waitForFunction(
    ({ selector, states }) => {
      const element = document.querySelector(selector);
      return element !== null && states.includes(element.getAttribute('data-recovery-risk-state'));
    },
    { selector: D3B_SELECTORS.state, states: acceptedStates },
    { timeout },
  );
}

async function verifyFooterReachable(page) {
  const footer = page.locator('.manager-recovery-footer');
  const submit = footer.locator('button[type="submit"], button.primary-button').last();
  await submit.scrollIntoViewIfNeeded();
  return submit.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const cx = bounds.left + bounds.width / 2;
    const cy = bounds.top + bounds.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    const nav = document.querySelector('.mobile-bottom-nav, .bottom-nav');
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const inViewport = bounds.top >= 0 && bounds.bottom <= innerHeight && bounds.left >= 0 && bounds.right <= innerWidth;
    // Drawer sits above mobile nav in z-order (101 vs 20), and hit-test proves elementFromPoint hits the button itself.
    return {
      hitTargetOk: Boolean(hit && (element === hit || element.contains(hit))),
      inViewport,
      navTop: navRect ? navRect.top : null,
      buttonBottom: bounds.bottom,
    };
  });
}

async function openDrawer(page, { expectSubmitButton = true, waitForTimingSettle = true } = {}) {
  const trigger = page.locator('[data-manager-recovery-trigger="true"]');
  assert.equal(await trigger.count(), 1);
  await trigger.click();
  const drawer = page.locator('[data-servora-form-drawer] [role="dialog"]');
  await drawer.locator('[data-manager-recovery-form="true"]').waitFor();
  if (waitForTimingSettle) {
    await drawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
  }
  if (expectSubmitButton) {
    assert.equal(await drawer.locator('button[type="submit"]').count(), 1);
  }
  return drawer;
}

function formatIstanbulInstant(iso) {
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: report.timezone,
  }).format(new Date(iso));
}

async function assertTimingEvaluatedAt(scope, expectedIso) {
  const container = scope.locator('[data-recovery-timing-evaluated-at]').first();
  await container.waitFor();
  const tagName = await container.evaluate((el) => el.tagName);
  const timeEl = tagName === 'TIME' ? container : container.locator('time').first();
  assert.equal(await timeEl.count(), 1, 'evaluatedAt must render a semantic <time> element');
  assert.equal(await timeEl.getAttribute('datetime'), expectedIso);
  assert.equal(await timeEl.isVisible(), true);
  const text = ((await container.textContent()) ?? '').trim();
  assert.ok(text.length > 0, 'evaluatedAt container must render visible text');
  const expectedDisplay = formatIstanbulInstant(expectedIso);
  assert.ok(
    text.includes(expectedDisplay),
    `expected evaluatedAt "${text}" to include "${expectedDisplay}" (${expectedIso})`,
  );
}

async function expectOutOfDateDrawer(drawer) {
  const alert = drawer.locator('[data-recovery-submit-error="true"][role="alert"]');
  await alert.getByText(
    'Bu iş başka bir işlemle güncellendi. Seçimleriniz korunuyor; devam etmek için en güncel bilgileri yükleyin.',
    { exact: true },
  ).waitFor();
  assert.equal(await drawer.locator('button[type="submit"]').count(), 0);
  const reload = drawer.getByRole('button', { name: 'En güncel bilgileri yükle', exact: true });
  await reload.waitFor();
  return reload;
}

async function expectAdoptedDrawer(drawer) {
  await drawer.locator('[data-recovery-adopted="true"][role="status"]').getByText(
    'Güncel bilgiler yüklendi. Seçimlerinizi kontrol edip yeniden onaylayın.',
    { exact: true },
  ).waitFor();
  assert.equal(await drawer.locator('[data-recovery-submit-error="true"]').count(), 0);
}

async function runDecisionInteractions(browser, url) {
  const results = {};

  // 1. Standard phone (390x844): Change request -> Keyboard radio navigation + RESCHEDULE wheel Escape/Confirm + slots + REASSIGN_KEEP_TIME preview
  {
    const test = await openCase(browser, url, { width: 390, height: 844, scenario: 'change-request' });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);

    // Keyboard radio navigation: RESCHEDULE is default, ArrowDown moves to REASSIGN_AND_RESCHEDULE, ArrowUp returns to RESCHEDULE
    const firstRadio = drawer.locator('input[type="radio"][name="manager-recovery-decision"]').first();
    await firstRadio.focus();
    const initialDecision = await drawer.locator('[data-recovery-fields]').getAttribute('data-recovery-fields');
    assert.equal(initialDecision, 'RESCHEDULE');

    await page.keyboard.press('ArrowDown');
    const secondDecision = await drawer.locator('[data-recovery-fields]').getAttribute('data-recovery-fields');
    assert.notEqual(secondDecision, initialDecision);
    assert.equal(await drawer.locator('[data-recovery-fields]').count(), 1);

    await page.keyboard.press('ArrowUp');
    assert.equal(await drawer.locator('[data-recovery-fields]').getAttribute('data-recovery-fields'), 'RESCHEDULE');

    // Quick preset rail + fade gradient + AvailableSlotsNotice
    await drawer.locator('.schedule-quick-chips-shell[data-overflow="true"]').waitFor();
    const presetCheck = await drawer.locator('.schedule-quick-chips').evaluate((element) => {
      const last = element.lastElementChild;
      last.scrollIntoView({ block: 'nearest', inline: 'end', behavior: 'instant' });
      const visibleEnd = last.getBoundingClientRect().right <= element.getBoundingClientRect().right + 2;
      const fade = getComputedStyle(element.parentElement, '::after').backgroundImage;
      const canScroll = element.scrollWidth > element.clientWidth && element.scrollLeft > 0;
      element.scrollTo({ left: 0, behavior: 'instant' });
      return { canScroll, visibleEnd, fade };
    });
    assert.equal(presetCheck.canScroll && presetCheck.visibleEnd, true);
    assert.match(presetCheck.fade, /linear-gradient/);

    const slots = drawer.locator('.available-slots-notice');
    const slotBtn = slots.getByRole('button', { name: /17:00–18:00/ });
    await slotBtn.scrollIntoViewIfNeeded();
    const slotTargets = await overlayTargets(slots);
    await slotBtn.click();
    await capture(page, 'decision-reschedule-slots');

    // WheelDateTimeField open -> capture -> Escape restores focus to trigger -> reopen -> Tamam confirms & restores focus
    const wheelTrigger = drawer.locator('.wheel-field-trigger').first();
    await wheelTrigger.click();
    const wheel = page.locator('[data-servora-wheel-sheet]');
    await wheel.waitFor();
    const wheelTargets = await overlayTargets(wheel);
    await capture(page, 'decision-reschedule-wheel-open');
    await page.keyboard.press('Escape');
    await wheel.waitFor({ state: 'hidden' });
    assert.equal(await drawer.isVisible(), true);
    assert.equal(await wheelTrigger.evaluate((el) => el === document.activeElement), true);

    await wheelTrigger.click();
    await wheel.getByRole('button', { name: 'Tamam', exact: true }).click();
    await wheel.waitFor({ state: 'hidden' });
    assert.equal(await wheelTrigger.evaluate((el) => el === document.activeElement), true);

    for (const t of [...wheelTargets, ...slotTargets]) {
      requireMetric(t.width >= 44 && t.height >= 44, 'reschedule wheel/slot target below 44 CSS px: ' + t.label);
    }

    // REASSIGN_KEEP_TIME candidate list, validation, preview + submit (no alternative slots)
    const staffBeforeKeepTime = test.staffRequests.length;
    await drawer.locator('[data-recovery-decision="REASSIGN_KEEP_TIME"]').click();
    await drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]').waitFor();
    assert.equal(await drawer.locator('.available-slots-notice').count(), 0);
    const keepSelect = drawer.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    await keepSelect.waitFor();
    assert.equal(await keepSelect.getAttribute('aria-invalid'), 'false');
    assert.equal(await keepSelect.getAttribute('aria-describedby'), null);
    const keepOptions = await keepSelect.locator('option').evaluateAll((opts) =>
      opts.map((o) => ({ value: o.value, text: o.textContent, disabled: o.disabled })),
    );
    assert.deepEqual(keepOptions, [
      { value: '', text: 'Personel seçin', disabled: false },
      { value: conflictStaff.id, text: `${conflictStaff.name} (Takvim çakışması)`, disabled: true },
      { value: successor.id, text: successor.name, disabled: false },
    ]);

    // Focus + blur without changing keeps neutral ARIA state
    await keepSelect.focus();
    await keepSelect.evaluate((el) => el.blur());
    assert.equal(await keepSelect.getAttribute('aria-invalid'), 'false');
    assert.equal(await keepSelect.getAttribute('aria-describedby'), null);

    // Invalid submit focuses the native select and links active error in aria-describedby
    await drawer.locator('[data-recovery-submit="true"]').click();
    await drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]').getByText('Yeni sorumlu personel seçin.').waitFor();
    assert.equal(await keepSelect.getAttribute('aria-invalid'), 'true');
    const keepErrorId = await keepSelect.getAttribute('aria-describedby');
    assert.ok(keepErrorId);
    assert.equal(await keepSelect.evaluate((el) => el === document.activeElement), true);
    await capture(page, 'recovery-keep-time-validation-390');

    await keepSelect.selectOption(successor.id);
    assert.equal(await keepSelect.getAttribute('aria-invalid'), 'false');
    assert.equal(await keepSelect.getAttribute('aria-describedby'), null);
    await capture(page, 'decision-reassign-keep-time-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();
    const feedback = page.locator('[data-job-detail-section="feedback"]');
    await feedback.getByText(/Sorumlu personel güncellendi\./).waitFor();
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].type, 'PATCH');
    assert.equal(mutations[0].body.assignedTo, successor.id);
    assert.equal('scheduledAt' in mutations[0].body, false);
    assert.equal(test.staffRequests.length, staffBeforeKeepTime);
    assert.equal(test.candidateRequests.length, 1);
    assert.deepEqual(test.candidateRequests[0], { limit: 25, offset: 0 });

    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.keyboardAndRescheduleAndKeepTime = {
      keyboardRadioSwitch: true,
      wheelEscapeRestoredFocus: true,
      wheelTamamRestoredFocus: true,
      presetCheck,
      wheelTargets,
      slotTargets,
    };
    await context.close();
  }

  // 2. Desktop (1440x900) RESCHEDULE native datetime-local view
  {
    const test = await openCase(browser, url, { width: 1440, height: 900, scenario: 'change-request' });
    const { page, context, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('input[type="datetime-local"]').waitFor();
    await capture(page, 'decision-reschedule-desktop-drawer');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    await context.close();
  }

  // 3. REASSIGN_AND_RESCHEDULE full flow: validation, 409 conflict preserving draft, pending, committed receipt
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'change-request',
      transferConflict: true,
      holdPending: true,
    });
    const { page, context, mutations, release, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
    const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    const submit = drawer.locator('[data-recovery-submit="true"]');

    await submit.click();
    await fields.getByText('Yeni sorumlu personel seçin.').waitFor();
    assert.equal(mutations.length, 0);
    assert.equal(await person.getAttribute('aria-invalid'), 'true');
    assert.equal(await person.evaluate((el) => el === document.activeElement), true);
    await capture(page, 'decision-transfer-validation');

    await person.selectOption(successor.id);
    await fields.getByRole('button', { name: /17:00–18:00/ }).click();
    const closeCrCheckbox = fields.getByRole('checkbox', { name: /Yeniden planlandı/i });
    await closeCrCheckbox.check();
    await submit.click();

    await drawer.locator('[data-recovery-submit-error="true"]').getByText('Bu saat için personel takvimi dolu.').waitFor();
    assert.equal(await person.inputValue(), successor.id);
    assert.equal(await closeCrCheckbox.isChecked(), true);
    await capture(page, 'decision-transfer-calendar-conflict');

    await submit.click();
    const pendingBtn = drawer.getByRole('button', { name: 'Kaydediliyor…' });
    await pendingBtn.waitFor();
    assert.equal(await pendingBtn.isDisabled(), true);
    assert.equal(await pendingBtn.locator('svg[aria-hidden="true"]').count(), 1);
    await capture(page, 'decision-transfer-pending');

    release();
    const receipt = page.locator('[data-job-detail-section="feedback"]');
    await receipt.getByText(/Personel ve plan güncellendi/).waitFor();
    const outcome = await receipt.evaluate((element) => ({
      role: element.getAttribute('role'),
      icon: Boolean(element.querySelector('svg')),
      confirmed: element.classList.contains('detail-feedback-confirmed'),
      color: getComputedStyle(element).color,
      background: getComputedStyle(element).backgroundColor,
    }));
    assert.equal(outcome.icon && outcome.confirmed, true);
    await capture(page, 'decision-transfer-success');
    assert.equal(mutations.length, 2);
    assert.deepEqual(mutations[1].body, {
      expectedVersion: 4,
      assignedTo: successor.id,
      scheduledAt: '2026-11-27T14:00:00.000Z',
      changeRequestResolution: { changeRequestId: requestId, resolution: 'RESCHEDULED' },
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.transferFlow = {
      validation: true,
      conflictPreservedDraft: true,
      pending: true,
      outcome,
      patch: mutations[1].body,
    };
    await context.close();
  }

  // 4. Lost response unknown lock + refresh recovery
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'change-request',
      transferLostResponse: true,
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
    await fields.getByRole('combobox', { name: 'Yeni sorumlu personel' }).selectOption(successor.id);
    await fields.getByRole('button', { name: /17:00–18:00/ }).click();
    await drawer.locator('[data-recovery-submit="true"]').click();

    const notice = page.locator('[data-job-detail-committed-refresh]');
    await notice.getByText(/sonucu doğrulanamadı/).waitFor();
    const recoveryTrigger = page.locator('[data-manager-recovery-trigger="true"]');
    assert.equal(await recoveryTrigger.isDisabled(), true);
    await capture(page, 'decision-transfer-outcome-unknown');

    await notice.getByRole('button', { name: 'Güncel durumu yenile' }).click();
    await notice.waitFor({ state: 'hidden' });
    assert.equal(mutations.length, 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.uncertainTransfer = { lockedUntilRefresh: true, refreshed: true };
    await context.close();
  }

  // 5. ACCEPT_PROPOSED_TIME (valid proposal), plus expired proposal & CANCEL_REQUEST non-preselect checks
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-submit="true"]:not([disabled])').waitFor();
    assert.equal(await drawer.locator('input[type="radio"]:checked').inputValue(), 'ACCEPT_PROPOSED_TIME');
    await drawer.locator('[data-recovery-fields="ACCEPT_PROPOSED_TIME"]').waitFor();
    await capture(page, 'decision-accept-proposed-time-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();
    const receipt = page.locator('[data-job-detail-section="feedback"]');
    await receipt.getByText('Önerilen zaman onaylandı; iş Ayşe Personel için kabul edildi.').waitFor();
    assert.equal(await receipt.evaluate((el) => el.classList.contains('detail-feedback-confirmed')), true);
    await capture(page, 'decision-accept-proposed-time-success');
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].type, 'ACCEPT_PROPOSAL');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.acceptProposedTime = { defaultSelected: true, committed: true };
    await context.close();
  }

  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-expired',
    });
    const { page, context, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    assert.equal(await drawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    await drawer.locator('[data-recovery-unavailable="true"]').getByText(/geçmişte kaldığı için/).waitFor();
    await capture(page, 'entry-expired-proposal-drawer');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.expiredProposal = { acceptOptionHidden: true, explained: true };
    await context.close();
  }

  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-cancel-request',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    assert.equal(await drawer.locator('input[type="radio"]:checked').count(), 0);
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').textContent(), 'Kararı uygula');
    await drawer.locator('[data-recovery-submit="true"]').click();
    await drawer.locator('[data-recovery-submit-error="true"]').getByText('Devam etmek için bir karar seçin.').waitFor();
    assert.equal(mutations.length, 0);
    await capture(page, 'entry-cancel-request-no-preselect');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.cancelRequestNoPreselect = { checkedCount: 0, validationBlockedSubmit: true };
    await context.close();
  }

  // 6. REOFFER
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REOFFER"]').click();
    await drawer.locator('[data-recovery-fields="REOFFER"]').waitFor();
    await capture(page, 'decision-reoffer-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();
    await page.locator('[data-job-detail-section="feedback"]')
      .getByText('Yeni atama teklifi açıldı; personelin yanıtı bekleniyor.').waitFor();
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].type, 'REOFFER');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.reoffer = { committed: true };
    await context.close();
  }

  // 7. CORRECT (WRONG_PRODUCT independent save & OTHER opt-in ReasonDialog closure), ACKNOWLEDGED_ONLY, REJECT_CHANGE_REQUEST, CANCEL
  {
    // P1 + P2 unsupported reason (WRONG_PRODUCT): no LINKED_JOB_CREATED, no opt-in closure, record edit saves independently
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'sales-meeting-change-request',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    assert.equal(await drawer.locator('[data-recovery-decision="LINKED_JOB_CREATED"]').count(), 0);
    await drawer.locator('[data-recovery-advisory-note="true"]').waitFor();
    assert.equal(await drawer.locator('input[type="radio"]:checked').inputValue(), 'CORRECT');
    const fields = drawer.locator('[data-recovery-fields="CORRECT"]');
    await fields.getByLabel('Açıklama').fill('Güncellenen ürün kapsamı açıklaması.');
    assert.equal(await fields.locator('input[name="resolveChangeRequest"]').count(), 0);
    await fields.locator('[data-correct-closure-ineligible="unsupported-reason"]').waitFor();
    await capture(page, 'decision-correct-wrong-product-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();
    await page.locator('[data-job-detail-section="feedback"]')
      .getByText(/Görüşme bilgileri güncellendi\./).waitFor();
    assert.equal(mutations.length, 1);
    assert.equal('changeRequestResolution' in mutations[0].body, false);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.correctWrongProduct = { linkedOptionAbsent: true, closureHidden: true, recordSavedIndependently: true };
    await context.close();
  }

  {
    // P2 eligible opt-in closure (OTHER): title alone blocked, description qualifies, stale opt-in cleared on revert, ReasonDialog note required
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'sales-meeting-other-change-request',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    assert.equal(await drawer.locator('[data-recovery-decision="LINKED_JOB_CREATED"]').count(), 0);
    await drawer.locator('[data-recovery-decision="CORRECT"]').click();
    const fields = drawer.locator('[data-recovery-fields="CORRECT"]');

    // Title alone does not qualify
    await fields.getByLabel('Başlık').fill('Anadolu Dental Polikliniği güncellenen başlık');
    assert.equal(await fields.locator('input[name="resolveChangeRequest"]').count(), 0);

    // Normalized description change qualifies and shows attestation opt-in
    const descField = fields.getByLabel('Açıklama');
    await descField.fill('Ek cihaz kapsamı ve teknik demo adımları eklendi.');
    const optIn = fields.locator('input[name="resolveChangeRequest"]');
    await optIn.waitFor();
    await optIn.check();

    // Reverting description clears stale opt-in
    await descField.fill('  Demo ünitesi görüşmesi.  ');
    assert.equal(await fields.locator('input[name="resolveChangeRequest"]').count(), 0);

    // Re-editing description keeps opt-in cleared until re-checked
    await descField.fill('Ek cihaz kapsamı ve teknik demo adımları eklendi.');
    await optIn.waitFor();
    assert.equal(await optIn.isChecked(), false);
    await optIn.check();
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').textContent(), 'Not ekleyip kaydet');
    await capture(page, 'decision-correct-drawer');

    // Submit opens ReasonDialog without stacking
    await drawer.locator('[data-recovery-submit="true"]').click();
    const dialog = page.locator('.reason-dialog[role="dialog"]');
    await dialog.waitFor();
    assert.equal(await page.locator('[data-servora-form-drawer]').count(), 0);

    // Empty note validation inside ReasonDialog
    await dialog.getByRole('button', { name: 'Kaydet ve talebi kapat' }).click();
    await dialog.getByText('Talebi “Düzeltildi” olarak kapatmak için açıklama notu zorunludur.').waitFor();
    const dialogTextarea = dialog.getByLabel('Düzeltme açıklaması');
    assert.equal(await dialogTextarea.getAttribute('aria-invalid'), 'true');
    await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA');
    assert.equal(await dialogTextarea.evaluate((el) => el === document.activeElement), true);
    assert.equal(mutations.length, 0);

    await dialogTextarea.fill('Ek cihaz kapsamı açıklamaya eklendi, personelin talebi karşılandı.');
    const dialogTargets = await overlayTargets(dialog);
    for (const t of dialogTargets) {
      requireMetric(t.width >= 44 && t.height >= 44, 'correct-resolve ReasonDialog target below 44 CSS px: ' + t.label);
    }
    await capture(page, 'decision-correct-reason-dialog');

    await dialog.getByRole('button', { name: 'Kaydet ve talebi kapat' }).click();
    const feedback = page.locator('[data-job-detail-section="feedback"]');
    await feedback.getByText(/Personel önerisi “Düzeltildi” olarak kapatıldı\./).waitFor();
    assert.equal(await feedback.evaluate((el) => el.classList.contains('detail-feedback-confirmed')), true);
    assert.equal(mutations.length, 1);
    assert.deepEqual(mutations[0].body.changeRequestResolution, {
      changeRequestId: requestId,
      resolution: 'CORRECTED',
      note: 'Ek cihaz kapsamı açıklamaya eklendi, personelin talebi karşılandı.',
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.correct = {
      titleAloneIneligible: true,
      staleOptInClearedOnRevert: true,
      reasonDialogValidationAndFocus: true,
      committedWithAttestedNote: true,
    };
    await context.close();
  }

  {
    // ACKNOWLEDGED_ONLY (neutral non-green preview and receipt!)
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'change-request',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="ACKNOWLEDGED_ONLY"]').click();
    const fields = drawer.locator('[data-recovery-fields="ACKNOWLEDGED_ONLY"]');
    const previewEl = drawer.locator('[data-recovery-preview="ACKNOWLEDGED_ONLY"]');
    const previewHasInfo = await previewEl.evaluate((el) => el.classList.contains('manager-recovery-preview--info'));
    assert.equal(previewHasInfo, true);

    await drawer.locator('[data-recovery-submit="true"]').click();
    await fields.getByText('Kayda almak için not yazmanız zorunludur.').waitFor();
    assert.equal(mutations.length, 0);
    await capture(page, 'decision-acknowledged-validation');

    await fields.getByLabel('Kapanış notu').fill('Klinik bilgisi not alındı, mevcut teslim saati ve sorumlusu korunuyor.');
    await capture(page, 'decision-acknowledged-filled-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();

    const receipt = page.locator('[data-job-detail-section="feedback"]');
    await receipt.getByText(/Öneri kayda alındı ve kapatıldı\./).waitFor();
    const receiptTone = await receipt.evaluate((el) => ({
      isInfo: el.classList.contains('detail-feedback-info'),
      isConfirmed: el.classList.contains('detail-feedback-confirmed'),
      icon: Boolean(el.querySelector('svg')),
      color: getComputedStyle(el).color,
      background: getComputedStyle(el).backgroundColor,
    }));
    assert.equal(receiptTone.isInfo && !receiptTone.isConfirmed && receiptTone.icon, true);
    await capture(page, 'decision-acknowledged-receipt');
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].body.resolution, 'ACKNOWLEDGED_ONLY');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.acknowledgedOnly = {
      validationOnEmpty: true,
      nonGreenPreview: true,
      receiptTone,
    };
    await context.close();
  }

  {
    // REJECT_CHANGE_REQUEST
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'change-request',
      holdPending: true,
    });
    const { page, context, mutations, release, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REJECT_CHANGE_REQUEST"]').click();
    const fields = drawer.locator('[data-recovery-fields="REJECT_CHANGE_REQUEST"]');
    await drawer.locator('[data-recovery-submit="true"]').click();
    await fields.getByText('Reddetmek için açıklama zorunludur.').waitFor();
    assert.equal(mutations.length, 0);
    await fields.getByLabel('Reddetme açıklaması').fill('Müşteri mevcut teslimat saatini onayladı.');
    await capture(page, 'decision-reject-drawer');
    await drawer.locator('[data-recovery-submit="true"]').click();
    await drawer.getByRole('button', { name: 'Kaydediliyor…' }).waitFor();
    release();
    const receipt = page.locator('[data-job-detail-section="feedback"]');
    await receipt.getByText('Öneri reddedildi. İş bilgileri değişmedi.').waitFor();
    await capture(page, 'decision-reject-success');
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].body.resolution, 'REJECTED');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.rejectChangeRequest = { validationOnEmpty: true, committed: true };
    await context.close();
  }

  {
    // CANCEL destructive ReasonDialog replacing drawer without stacking + Vazgeç restoring draft
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'change-request',
    });
    const { page, context, mutations, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="CANCEL"]').click();
    await drawer.locator('[data-recovery-cancel-note="true"]').waitFor();
    await capture(page, 'decision-cancel-selected-drawer');

    await drawer.locator('[data-recovery-submit="true"]').click();
    const dialog = page.locator('.reason-dialog[role="dialog"]');
    await dialog.waitFor();
    // Drawer must be hidden/replaced (no stacked form drawers!)
    assert.equal(await page.locator('[data-servora-form-drawer]').count(), 0);
    await capture(page, 'decision-cancel-confirm-dialog');

    await dialog.getByRole('button', { name: 'Vazgeç' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('[data-servora-form-drawer] [role="dialog"]').waitFor();
    assert.equal(
      await page.locator('[data-servora-form-drawer] input[type="radio"]:checked').inputValue(),
      'CANCEL',
    );

    await page.locator('[data-recovery-submit="true"]').click();
    await dialog.waitFor();
    await dialog.getByLabel('İptal nedeni').fill('Müşteri siparişi telefonla iptal etti.');
    await dialog.getByRole('button', { name: 'İşi iptal et' }).click();
    await page.locator('[data-job-detail-section="feedback"]').getByText('İş iptal edildi.').waitFor();
    assert.equal(mutations.length, 1);
    assert.equal(mutations[0].type, 'CANCEL');
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.cancelFlow = { replacedWithoutStacking: true, draftRestoredOnCancel: true, committed: true };
    await context.close();
  }

  // 8. Mobile bottom nav /jobs link works
  {
    const test = await openCase(browser, url, { width: 390, height: 844, scenario: 'change-request' });
    const { page, context, errors, unexpected } = test;
    await page.locator('nav.mobile-bottom-nav a[href="/jobs"]').click();
    await page.waitForURL(url + '/jobs');
    await page.locator('nav.mobile-bottom-nav a[aria-current="page"][href="/jobs"]').waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.navigation = true;
    await context.close();
  }

  // 9. RESCUE-004/B REASSIGN_KEEP_TIME loading, error/retry, paging (limit=25, offset=25) & no-availability
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      candidatesMode: 'loading-error-retry',
      waitForPageSlotSearch: true,
    });
    const { page, context, release, errors, unexpected } = test;
    const slotsBeforeKeepTime = test.availableSlotRequests.length;
    const drawer = await openDrawer(page);
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]');

    await fields.getByText('Uygun personel adayları yükleniyor…').waitFor();
    await fields.scrollIntoViewIfNeeded();
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(await drawer.locator('.available-slots-notice').count(), 0);
    await capture(page, 'recovery-keep-time-loading-390');

    release();
    await fields.getByText('Personel adayları yüklenemedi.').waitFor();
    await fields.scrollIntoViewIfNeeded();
    const retryBtn = fields.getByRole('button', { name: 'Tekrar dene' });
    const retryBox = await retryBtn.boundingBox();
    requireMetric(retryBox && retryBox.height >= 44 && retryBox.width >= 44, 'keep-time retry button below 44 CSS px');
    await capture(page, 'recovery-keep-time-error-390');

    await retryBtn.click();
    await fields.locator('[data-recovery-no-availability="true"]').waitFor();
    const moreBtn = fields.locator('[data-recovery-candidates-more="true"]');
    await moreBtn.waitFor();
    const moreBox = await moreBtn.boundingBox();
    requireMetric(moreBox && moreBox.height >= 44 && moreBox.width >= 44, 'keep-time load-more button below 44 CSS px');
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    await capture(page, 'recovery-keep-time-paging-390');

    // Page 2 fails once, preserving page 1 items -> retry succeeds and reveals successor
    await moreBtn.click();
    await fields.getByText('Diğer personel adayları yüklenemedi.').waitFor();
    const select = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    assert.equal(await select.locator('option').count(), 26);
    await fields.getByRole('button', { name: 'Tekrar dene' }).click();
    await moreBtn.waitFor({ state: 'hidden' });
    assert.equal(await select.locator('option').count(), 27);
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), false);
    assert.deepEqual(test.candidateRequests, [
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
      { limit: 25, offset: 25 },
      { limit: 25, offset: 25 },
    ]);
    assert.equal(test.staffRequests.length, 0);
    assert.equal(test.availableSlotRequests.length, slotsBeforeKeepTime);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.keepTimeLoadingErrorRetryPaging = {
      requests: test.candidateRequests,
      retryHeightPx: retryBox?.height ?? null,
      moreHeightPx: moreBox?.height ?? null,
    };
    await context.close();
  }

  // 10. RESCUE-004/B empty and terminal no-availability states
  {
    const emptyTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      candidatesMode: 'empty',
    });
    const emptyDrawer = await openDrawer(emptyTest.page);
    await emptyDrawer.locator('[data-recovery-candidates-empty="true"]').waitFor();
    assert.equal(await emptyDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.deepEqual(emptyTest.errors, []);
    assert.deepEqual(emptyTest.unexpected, []);
    await emptyTest.context.close();

    const noAvailTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      candidatesMode: 'no-availability',
    });
    const noAvailDrawer = await openDrawer(noAvailTest.page);
    await noAvailDrawer.locator('[data-recovery-no-availability="true"]').waitFor();
    await noAvailDrawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]').scrollIntoViewIfNeeded();
    assert.equal(await noAvailDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    await capture(noAvailTest.page, 'recovery-keep-time-no-availability-390');
    assert.deepEqual(noAvailTest.errors, []);
    assert.deepEqual(noAvailTest.unexpected, []);
    await noAvailTest.context.close();
    results.keepTimeEmptyAndNoAvailability = true;
  }

  // 11. RESCUE-004/B jobVersion / interval freshness checks
  {
    for (const mode of ['stale-version', 'stale-interval']) {
      const test = await openCase(browser, url, {
        width: 390,
        height: 844,
        scenario: 'assignment-reassign',
        candidatesMode: mode,
      });
      const drawer = await openDrawer(test.page, { expectSubmitButton: false });
      await expectOutOfDateDrawer(drawer);
      assert.deepEqual(test.mutations, []);
      if (mode === 'stale-version') {
        await capture(test.page, 'recovery-keep-time-stale-390');
      }
      assert.deepEqual(test.errors, []);
      assert.deepEqual(test.unexpected, []);
      await test.context.close();
    }
    results.keepTimeFreshness = true;
  }

  // 12. RESCUE-004/B 409 conflict clearing rejected selection and reloading offset 0 -> pending -> confirmed receipt
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      keepTimeConflict: true,
      holdPending: true,
    });
    const { page, context, mutations, release, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    const select = drawer.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    await select.selectOption(successor.id);

    await drawer.locator('[data-recovery-submit="true"]').click();
    await drawer.locator('[data-recovery-submit-error="true"]')
      .getByText('Seçilen personelin bu saatte başka randevusu var.')
      .waitFor();
    await select.locator(`option[value="${successor.id}"][disabled]`).waitFor({ state: 'attached' });
    assert.equal(await select.inputValue(), '');
    assert.deepEqual(test.candidateRequests, [
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
    ]);
    await capture(page, 'recovery-keep-time-conflict-390');

    await select.selectOption(backupSuccessor.id);
    await drawer.locator('[data-recovery-submit="true"]').click();
    const pendingBtn = drawer.getByRole('button', { name: 'Kaydediliyor…' });
    await pendingBtn.waitFor();
    assert.equal(await pendingBtn.isDisabled(), true);
    await capture(page, 'recovery-keep-time-pending-390');

    release();
    const feedback = page.locator('[data-job-detail-section="feedback"]');
    await feedback.getByText(/Sorumlu personel güncellendi\./).waitFor();
    assert.equal(await feedback.evaluate((el) => el.classList.contains('detail-feedback-confirmed')), true);
    await capture(page, 'recovery-keep-time-success-390');
    assert.equal(mutations.length, 2);
    assert.deepEqual(mutations[1].body, { expectedVersion: 4, assignedTo: backupSuccessor.id });
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.keepTimeConflictPendingSuccess = {
      conflictClearedSelection: true,
      reloadedOffsets: test.candidateRequests,
      pending: true,
      committed: true,
      patch: mutations[1].body,
    };
    await context.close();
  }

  // 13. RESCUE-004/B legacy listStaff -> PATCH lane (GENERAL_TASK, historical START_ONLY) and error non-fallback
  {
    for (const [key, scenario, captureName] of [
      ['generalTask', 'general-task-reassign', 'recovery-keep-time-general-task-390'],
      ['startOnly', 'start-only-reassign', 'recovery-keep-time-start-only-390'],
    ]) {
      const test = await openCase(browser, url, {
        width: 390, height: 844, scenario, waitForPageSlotSearch: key === 'startOnly',
      });
      const { page, context, mutations, errors, unexpected } = test;
      const slotsBeforeDrawer = test.availableSlotRequests.length;
      const drawer = await openDrawer(page);
      if (key === 'generalTask') {
        // GENERAL_TASK without an appointment must not use customer-appointment wording.
        const drawerText = await drawer.textContent();
        assert.equal(drawerText?.includes('Randevu zaman durumu'), false);
        assert.ok(drawerText?.includes('Planlanan zaman durumu'));
      }
      const fields = drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]');
      const select = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
      await select.waitFor();
      assert.equal(test.candidateRequests.length, 0);
      assert.equal(test.availableSlotRequests.length, slotsBeforeDrawer);
      assert.equal(test.staffRequests.length, 1);
      assert.equal(await drawer.locator('.available-slots-notice').count(), 0);
      assert.equal(await fields.locator('[data-recovery-conflict-note="true"]').count(), 0);
      assert.equal(await fields.locator('[data-recovery-no-availability="true"]').count(), 0);
      const opts = await select.locator('option').evaluateAll((list) =>
        list.map((o) => ({ value: o.value, text: o.textContent, disabled: o.disabled })),
      );
      assert.deepEqual(opts, [
        { value: '', text: 'Personel seçin', disabled: false },
        { value: successor.id, text: successor.name, disabled: false },
      ]);

      await drawer.locator('[data-recovery-submit="true"]').click();
      await fields.getByText('Yeni sorumlu personel seçin.').waitFor();
      assert.equal(await select.getAttribute('aria-invalid'), 'true');
      assert.equal(await select.evaluate((el) => el === document.activeElement), true);

      await select.selectOption(successor.id);
      assert.equal(await select.getAttribute('aria-invalid'), 'false');
      await capture(page, captureName);

      await drawer.locator('[data-recovery-submit="true"]').click();
      await page.locator('[data-job-detail-section="feedback"]').getByText(/Sorumlu personel güncellendi\./).waitFor();
      assert.equal(test.candidateRequests.length, 0);
      assert.equal(test.availableSlotRequests.length, slotsBeforeDrawer);
      assert.equal(mutations.length, 1);
      assert.deepEqual(mutations[0].body, { expectedVersion: 4, assignedTo: successor.id });
      assert.deepEqual(errors, []);
      assert.deepEqual(unexpected, []);
      results[`legacyKeepTime_${key}`] = {
        candidateRequests: test.candidateRequests.length,
        staffRequests: test.staffRequests.length,
        drawerAvailableSlotRequests: test.availableSlotRequests.length - slotsBeforeDrawer,
        patch: mutations[0].body,
      };
      await context.close();
    }

    // Eligible scheduled endpoint error must NOT fall back to listStaff even after visiting REASSIGN_AND_RESCHEDULE
    const noFallbackTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      candidatesMode: 'error-no-fallback',
    });
    const drawer = await openDrawer(noFallbackTest.page);
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]');
    await fields.getByText('Personel adayları yüklenemedi.').waitFor();
    assert.equal(noFallbackTest.staffRequests.length, 0);
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), true);

    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    await drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"] select[name="assignedTo"]').waitFor();
    assert.equal(noFallbackTest.staffRequests.length, 1);

    await drawer.locator('[data-recovery-decision="REASSIGN_KEEP_TIME"]').click();
    await fields.getByText('Personel adayları yüklenemedi.').waitFor();
    assert.equal(await fields.locator('select[name="assignedTo"]').count(), 0);
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(noFallbackTest.staffRequests.length, 1);
    assert.deepEqual(noFallbackTest.errors, []);
    assert.deepEqual(noFallbackTest.unexpected, []);
    results.eligibleErrorNoFallback = {
      candidateRequests: noFallbackTest.candidateRequests.length,
      staffRequestsBeforeSwitch: 0,
      staffRequestsAfterSwitchBack: noFallbackTest.staffRequests.length,
      submitDisabled: true,
    };
    await noFallbackTest.context.close();
  }

  // 14. RESCUE-004/B manual Adayları yenile keeps keyboard focus and reloads offset 0
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      candidatesMode: 'manual-refresh',
    });
    const { page, context, release, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]');
    await fields.locator('[data-recovery-no-availability="true"]').waitFor();
    const refreshBtn = fields.locator('[data-recovery-candidates-refresh="true"]');
    await refreshBtn.waitFor();
    const refreshBox = await refreshBtn.boundingBox();
    requireMetric(refreshBox && refreshBox.height >= 44 && refreshBox.width >= 44, 'keep-time manual refresh button below 44 CSS px');

    await refreshBtn.focus();
    await page.keyboard.press('Enter');
    await fields.getByText('Aday listesi yenileniyor…').waitFor();
    assert.equal(await refreshBtn.getAttribute('aria-disabled'), 'true');
    assert.equal(await refreshBtn.getAttribute('aria-busy'), 'true');
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(await refreshBtn.evaluate((el) => el === document.activeElement), true);

    release();
    const select = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    await select.locator(`option[value="${successor.id}"]:not([disabled])`).waitFor({ state: 'attached' });
    assert.equal(await refreshBtn.evaluate((el) => el === document.activeElement), true);
    assert.equal(
      await fields.locator('[data-recovery-candidates-status="true"]').textContent(),
      'Aday listesi yenilendi: 2 aday, 1 uygun personel.',
    );
    assert.equal(await fields.locator('[role="status"]').count(), 1);
    assert.deepEqual(test.candidateRequests, [
      { limit: 25, offset: 0 },
      { limit: 25, offset: 0 },
    ]);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.keepTimeManualRefresh = {
      requests: test.candidateRequests,
      refreshHeightPx: refreshBox?.height ?? null,
      keptFocusWhileRefreshing: true,
      keptFocusAfterReady: true,
    };
    await context.close();
  }

  // 15. RESCUE-004/C REASSIGN_AND_RESCHEDULE slot comparison: independent loading & error, open wheel, anchor reuse, pending/save & success
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      slotComparisonMode: 'loading-and-error',
      holdPending: true,
    });
    const { page, context, mutations, release, armSlotComparisonGate, releaseCurrentSlot, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
    assert.equal(await fields.locator('[data-recovery-slot-comparison="true"]').count(), 0);

    const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    await person.waitFor();
    const slotsBeforeSelect = test.availableSlotRequests.length;
    armSlotComparisonGate();
    await person.selectOption(successor.id);
    const comparison = fields.locator('[data-recovery-slot-comparison="true"]');
    await comparison.waitFor();
    await comparison.scrollIntoViewIfNeeded();

    // Independent loading: selected staff finishes while current staff is still loading
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
    assert.equal(
      await comparison.locator('[data-slot-comparison-role="current"]').getAttribute('data-slot-comparison-state'),
      'loading',
    );
    await capture(page, 'recovery-slot-comparison-loading-390');

    // Independent error: current staff errors (500) without hiding selected staff's earliest slot or blocking submit
    releaseCurrentSlot();
    await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="error"]').waitFor();
    assert.equal(
      await comparison.locator('[data-slot-comparison-role="selected"]').getAttribute('data-slot-comparison-state'),
      'ready',
    );
    const errorStatusText = await comparison.locator('[data-slot-comparison-status="true"]').textContent();
    assert.equal(errorStatusText?.includes('en erken öneri'), true);
    assert.equal(errorStatusText?.includes('uygun saat önerileri yüklenemedi'), true);
    assert.equal(await drawer.locator('[data-recovery-submit="true"]').isDisabled(), false);
    await capture(page, 'recovery-slot-comparison-error-390');

    // Open wheel inside REASSIGN_AND_RESCHEDULE -> change hour -> confirm -> current staff recovers on new anchor
    const wheelTrigger = fields.locator('.wheel-field-trigger').first();
    await wheelTrigger.scrollIntoViewIfNeeded();
    await wheelTrigger.click();
    const wheel = page.locator('[data-servora-wheel-sheet]');
    await wheel.waitFor();
    const hourSpin = wheel.getByRole('spinbutton', { name: 'Saat' });
    await hourSpin.focus();
    await page.keyboard.press('ArrowDown');
    await capture(page, 'recovery-slot-comparison-wheel-390');
    await wheel.getByRole('button', { name: 'Tamam', exact: true }).click();
    await wheel.waitFor({ state: 'hidden' });

    await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="ready"]').waitFor();
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
    const comparisonRequestsBeforeChip = test.availableSlotRequests
      .slice(slotsBeforeSelect)
      .filter((req) => req.expectedJobVersion !== undefined).length;
    assert.equal(comparisonRequestsBeforeChip, 4);

    // Selecting a JOB-011 30-min grid slot chip (18:00-19:00) updates transfer time WITHOUT firing extra /available-slots requests
    const totalSlotsBeforeChip = test.availableSlotRequests.length;
    await fields.getByRole('button', { name: /18:00–19:00/ }).click();
    await page.waitForTimeout(350);
    assert.equal(test.availableSlotRequests.length, totalSlotsBeforeChip);

    await drawer.locator('[data-recovery-submit="true"]').click();
    const pendingBtn = drawer.getByRole('button', { name: 'Kaydediliyor…' });
    await pendingBtn.waitFor();
    assert.equal(await pendingBtn.isDisabled(), true);
    await capture(page, 'recovery-slot-comparison-pending-390');

    release();
    const feedback = page.locator('[data-job-detail-section="feedback"]');
    await feedback.getByText(/Personel ve plan güncellendi\./).waitFor();
    assert.equal(await feedback.evaluate((el) => el.classList.contains('detail-feedback-confirmed')), true);
    await capture(page, 'recovery-slot-comparison-success-390');

    assert.equal(mutations.length, 1);
    assert.deepEqual(mutations[0].body, {
      expectedVersion: 4,
      assignedTo: successor.id,
      scheduledAt: '2026-11-27T15:00:00.000Z',
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.slotComparisonFlows = {
      independentLoadingCaptured: true,
      independentErrorCaptured: true,
      wheelAnchorUpdatedAndRecovered: true,
      chipClickPreservedAnchorZeroExtraFetches: true,
      pendingAndSuccessCommitted: true,
      availableSlotRequestCount: test.availableSlotRequests.length,
    };
    await context.close();
  }

  // 15b. RESCUE-004/C switching replacement Staff on same anchor avoids duplicate request for current Staff & handles empty state
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      slotComparisonMode: 'empty-replacement',
      includeBackupStaff: true,
    });
    const { page, context, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
    const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    const comparison = fields.locator('[data-recovery-slot-comparison="true"]');

    await person.waitFor();
    const slotsBeforeSelect = test.availableSlotRequests.length;
    await person.selectOption(successor.id);
    await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="ready"]').waitFor();
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
    let comparisonRequests = test.availableSlotRequests
      .slice(slotsBeforeSelect)
      .filter((req) => req.expectedJobVersion !== undefined);
    assert.equal(comparisonRequests.length, 2);
    assert.equal(comparisonRequests[0].scheduledAt, comparisonRequests[1].scheduledAt);
    assert.equal(comparisonRequests[0].expectedJobVersion, 4);
    assert.equal(comparisonRequests[1].expectedJobVersion, 4);

    // Switch to backupSuccessor (empty slots) on same anchor -> only 1 new request (no duplicate for staff.id!)
    await person.selectOption(backupSuccessor.id);
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="empty"]').waitFor();
    assert.equal(
      await comparison.locator('[data-slot-comparison-chip="empty"]').textContent(),
      'Uygun saat önerisi bulunamadı',
    );
    const emptyStatusText = await comparison.locator('[data-slot-comparison-status="true"]').textContent();
    assert.equal(emptyStatusText?.includes('en erken öneri'), true);
    assert.equal(emptyStatusText?.includes('uygun saat önerisi bulunamadı'), true);
    comparisonRequests = test.availableSlotRequests
      .slice(slotsBeforeSelect)
      .filter((req) => req.expectedJobVersion !== undefined);
    assert.equal(comparisonRequests.length, 3);
    assert.equal(comparisonRequests[2].assignedTo, backupSuccessor.id);
    assert.equal(comparisonRequests[2].scheduledAt, comparisonRequests[0].scheduledAt);
    assert.equal(comparisonRequests[2].expectedJobVersion, 4);
    assert.equal(
      await comparison.locator('[data-slot-comparison-role="current"]').getAttribute('data-slot-comparison-state'),
      'ready',
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.slotComparisonNoDuplicateAndEmpty = {
      requests: comparisonRequests,
      emptyStateRendered: true,
    };
    await context.close();
  }

  // 15c. RESCUE-004/C version conflict proof: mixed-version race invalidates both sides & stale suggestions, recovers via shared reload
  {
    const test = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-reassign',
      slotComparisonMode: 'version-conflict',
    });
    const { page, context, mutations, armSlotComparisonGate, releaseCurrentSlot, errors, unexpected } = test;
    const drawer = await openDrawer(page);
    await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
    const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
    const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
    const comparison = fields.locator('[data-recovery-slot-comparison="true"]');

    await person.waitFor();
    const slotsBeforeSelect = test.availableSlotRequests.length;
    armSlotComparisonGate();
    await person.selectOption(successor.id);
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
    assert.equal(await fields.locator('[data-available-slot]').count() > 0, true);

    // Server advances to v5 before current-staff request finishes -> 409 VERSION_CONFLICT
    releaseCurrentSlot();
    await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="stale"]').waitFor();
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="stale"]').waitFor();
    assert.equal(await fields.locator('[data-available-slot]').count(), 0);
    assert.equal(await person.isDisabled(), true);
    assert.equal(await fields.locator('.manager-recovery-fieldset').evaluate((el) => el.disabled), true);
    const reloadBtn = await expectOutOfDateDrawer(drawer);
    const reloadBox = await reloadBtn.boundingBox();
    requireMetric(reloadBox && reloadBox.height >= 44 && reloadBox.width >= 44, 'slotComparison conflict reload button below 44 CSS px');
    assert.equal(mutations.length, 0);
    await comparison.scrollIntoViewIfNeeded();
    await capture(page, 'recovery-slot-comparison-conflict-390');

    // Reload in place, keeping the transfer decision and the selected staff.
    const readsBeforeReload = test.jobDetailRequests.length;
    await reloadBtn.click();
    await expectAdoptedDrawer(drawer);
    await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="ready"]').waitFor();
    await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
    assert.equal(test.jobDetailRequests.length - readsBeforeReload, 1);
    assert.equal(test.jobDetailRequests.at(-1).version, 5);
    assert.equal(await drawer.locator('input[type="radio"]:checked').inputValue(), 'REASSIGN_AND_RESCHEDULE');
    assert.equal(await person.inputValue(), successor.id);
    assert.deepEqual(mutations, []);

    const conflictRequests = test.availableSlotRequests
      .slice(slotsBeforeSelect)
      .filter((req) => req.expectedJobVersion !== undefined);
    assert.equal(conflictRequests.length, 4);
    assert.equal(conflictRequests[0].expectedJobVersion, 4);
    assert.equal(conflictRequests[1].expectedJobVersion, 4);
    assert.equal(conflictRequests[2].expectedJobVersion, 5);
    assert.equal(conflictRequests[3].expectedJobVersion, 5);
    assert.deepEqual(conflictRequests.slice(2).map((request) => request.assignedTo).sort(), [staff.id, successor.id].sort());
    assert.equal(conflictRequests[2].scheduledAt, conflictRequests[3].scheduledAt);

    // A new explicit choice can issue one PATCH against the adopted version.
    const newSlot = fields.getByRole('button', { name: /17:00–18:00/ });
    await newSlot.click();
    assert.deepEqual(mutations, []);
    await drawer.locator('[data-recovery-submit="true"]').click();
    await page.locator('[data-job-detail-section="feedback"]')
      .getByText(/Personel ve plan güncellendi\./).waitFor();
    assert.deepEqual(mutations, [{
      type: 'PATCH',
      body: { expectedVersion: 5, assignedTo: successor.id, scheduledAt: '2026-11-27T14:00:00.000Z' },
    }]);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    results.slotComparisonVersionConflictProof = {
      invalidatedBothSides: true,
      clearedSelectableSuggestions: true,
      sharedReloadRecoveredAtVersion5: true,
      explicitAdoptedVersionCommit: mutations[0].body,
      requests: conflictRequests,
    };
    await context.close();
  }

  // 16. RESCUE-004/D1 server-derived timing scenes: contradictory browser clocks, start/end boundaries, unknown legacy timing, fresh open/manual reload, monotonicity, and 409 reload
  {
    // 16a. Contradictory future browser clock (2035) with server VALID + UPCOMING + drawer Son değerlendirme
    const validFutureClockTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
      browserClock: '2035-01-01T00:00:00.000Z',
    });
    const validSection = validFutureClockTest.page.locator('[data-manager-recovery="true"]');
    const validSectionTiming = await validSection
      .locator('[data-recovery-appointment-timing="UPCOMING"]')
      .textContent();
    assert.ok(validSectionTiming?.includes('Planlanan zaman henüz gelmedi'));
    await validSection.locator('[data-assignment-offer-proposal="PENDING"]').waitFor();
    assert.equal(
      (await validSection.locator('[data-recovery-start-delta="remaining"]').textContent())?.trim(),
      'Planlanan başlangıç: 1 gün 2 saat kaldı',
    );
    assert.equal(
      (await validSection.locator('[data-recovery-end-delta="remaining"]').textContent())?.trim(),
      'Planlanan bitiş: 1 gün 3 saat kaldı',
    );
    const validDrawer = await openDrawer(validFutureClockTest.page);
    await validDrawer.locator('[data-recovery-submit="true"]:not([disabled])').waitFor();
    assert.equal(await validDrawer.locator('input[type="radio"]:checked').inputValue(), 'ACCEPT_PROPOSED_TIME');
    assert.ok(
      (await validDrawer.locator('[data-recovery-appointment-timing="UPCOMING"]').textContent())
        ?.includes('Planlanan zaman henüz gelmedi'),
    );
    await assertTimingEvaluatedAt(validDrawer, fixedClock);
    await capture(validFutureClockTest.page, 'recovery-timing-valid-upcoming-390');
    assert.deepEqual(validFutureClockTest.errors, []);
    assert.deepEqual(validFutureClockTest.unexpected, []);
    await validFutureClockTest.context.close();

    // 16b. Contradictory past browser clock (2020) with server EXPIRED + END_REACHED + drawer Son değerlendirme
    const expiredPastClockTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'appointment-end-reached',
      browserClock: '2020-01-01T00:00:00.000Z',
    });
    const expiredSection = expiredPastClockTest.page.locator('[data-manager-recovery="true"]');
    const endReachedText = await expiredSection
      .locator('[data-recovery-appointment-timing="END_REACHED"]')
      .textContent();
    assert.ok(endReachedText?.includes('Planlanan bitiş saati geldi'));
    await expiredSection.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    assert.equal(
      (await expiredSection.locator('[data-recovery-start-delta="elapsed"]').textContent())?.trim(),
      'Planlanan başlangıç: 2 saat 30 dakika geçti',
    );
    assert.equal(
      (await expiredSection.locator('[data-recovery-end-delta="elapsed"]').textContent())?.trim(),
      'Planlanan bitiş: 30 dakika geçti',
    );
    const expiredDrawer = await openDrawer(expiredPastClockTest.page);
    assert.equal(await expiredDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.ok(
      (await expiredDrawer.locator('[data-recovery-appointment-timing="END_REACHED"]').textContent())
        ?.includes('Planlanan bitiş saati geldi'),
    );
    await assertTimingEvaluatedAt(expiredDrawer, fixedClock);
    await capture(expiredPastClockTest.page, 'recovery-timing-end-reached-390');
    assert.deepEqual(expiredPastClockTest.errors, []);
    assert.deepEqual(expiredPastClockTest.unexpected, []);
    await expiredPastClockTest.context.close();

    // 16c. Start reached (scheduledStartPassed=true, scheduledEndPassed=false) never claims job started
    const startReachedTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'appointment-start-reached',
    });
    const startReachedSectionText = await startReachedTest.page
      .locator('[data-manager-recovery="true"] [data-recovery-appointment-timing="START_REACHED"]')
      .textContent();
    assert.ok(startReachedSectionText?.includes('Planlanan başlangıç saati geldi'));
    assert.equal(startReachedSectionText?.includes('başladı'), false);
    assert.equal(
      (await startReachedTest.page
        .locator('[data-manager-recovery="true"] [data-recovery-start-delta="elapsed"]')
        .textContent())?.trim(),
      'Planlanan başlangıç: 30 dakika geçti',
    );
    assert.equal(
      (await startReachedTest.page
        .locator('[data-manager-recovery="true"] [data-recovery-end-delta="remaining"]')
        .textContent())?.trim(),
      'Planlanan bitiş: 1 saat 30 dakika kaldı',
    );
    const startGeom = await pageGeometry(startReachedTest.page);
    requireMetric(startGeom.documentWidth <= 391, 'start-reached 390: page horizontal overflow');
    await capture(startReachedTest.page, 'recovery-timing-start-reached-390');
    const startDrawer = await openDrawer(startReachedTest.page);
    const startDrawerGeom = await drawerGeometry(startReachedTest.page);
    requireMetric(
      startDrawerGeom.scroller.scrollWidth <= startDrawerGeom.scroller.clientWidth + 1,
      'start-reached 390: drawer horizontal overflow',
    );
    await startDrawer.locator('[data-recovery-appointment-timing="START_REACHED"]').waitFor();
    await capture(startReachedTest.page, 'recovery-timing-start-reached-drawer-390');
    assert.deepEqual(startReachedTest.errors, []);
    assert.deepEqual(startReachedTest.unexpected, []);
    await startReachedTest.context.close();

    // 16d. Unknown / legacy timing (absent recoveryTiming) at phone, small phone, desktop, and 200% text
    for (const sample of [
      { name: 'unknown-phone', width: 390, height: 844 },
      { name: 'unknown-small-mobile', width: 320, height: 800 },
      { name: 'unknown-desktop', width: 1440, height: 900 },
      { name: 'unknown-text-200', width: 390, height: 844, textScale: 200 },
    ]) {
      const unknownTest = await openCase(browser, url, {
        ...sample,
        scenario: 'assignment-proposal-legacy-unknown',
      });
      await unknownTest.page
        .locator('[data-manager-recovery="true"] [data-assignment-offer-proposal="UNKNOWN"]')
        .waitFor();
      await unknownTest.page
        .locator('[data-manager-recovery="true"] [data-assignment-offer-proposal-unknown="true"]')
        .waitFor();
      await unknownTest.page
        .locator('[data-manager-recovery="true"] [data-recovery-appointment-timing="UNKNOWN"]')
        .waitFor();
      const uGeom = await pageGeometry(unknownTest.page);
      requireMetric(uGeom.documentWidth <= sample.width + 1, `${sample.name}: page horizontal overflow`);
      for (const target of uGeom.targets) {
        requireMetric(target.width >= 44 && target.height >= 44, `${sample.name}: page target < 44px: ${target.label}`);
      }
      await capture(unknownTest.page, `recovery-timing-${sample.name}-${sample.width}`);

      const uDrawer = await openDrawer(unknownTest.page);
      assert.equal(await uDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
      assert.equal(await uDrawer.locator('input[type="radio"]:checked').inputValue(), 'RESCHEDULE');
      await uDrawer.locator('[data-assignment-offer-proposal="UNKNOWN"]').waitFor();
      await uDrawer.locator('[data-assignment-offer-proposal-unknown="true"]').waitFor();
      await uDrawer.locator('[data-recovery-appointment-timing="UNKNOWN"]').waitFor();
      const uDrawerGeom = await drawerGeometry(unknownTest.page);
      const uTargets = await overlayTargets(uDrawer);
      requireMetric(
        uDrawerGeom.scroller.scrollWidth <= uDrawerGeom.scroller.clientWidth + 1
          && uDrawerGeom.formOverflow.scrollWidth <= uDrawerGeom.formOverflow.clientWidth + 1,
        `${sample.name}: drawer horizontal overflow`,
      );
      for (const t of [...uTargets, ...uDrawerGeom.radioRows, ...uDrawerGeom.footerButtons]) {
        requireMetric(t.width >= 44 && t.height >= 44, `${sample.name}: drawer target < 44px: ${t.label}`);
      }
      await capture(unknownTest.page, `recovery-timing-${sample.name}-drawer-${sample.width}`);
      assert.deepEqual(unknownTest.errors, []);
      assert.deepEqual(unknownTest.unexpected, []);
      await unknownTest.context.close();
    }

    // 16e. Adopt EXPIRED in the same drawer after 409 ASSIGNMENT_PROPOSAL_EXPIRED.
    const conflictReloadTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
      proposalExpiredOnSubmit: true,
      jobDetailSequence: [
        { evaluatedAt: fixedClock },
        { evaluatedAt: '2026-11-26T11:01:00.000Z' },
      ],
    });
    const getsBefore409Drawer = conflictReloadTest.jobDetailRequests.length;
    const cDrawer = await openDrawer(conflictReloadTest.page);
    await cDrawer.locator('[data-recovery-submit="true"]:not([disabled])').waitFor();
    const getsAfter409Open = conflictReloadTest.jobDetailRequests.length;
    assert.ok(getsAfter409Open > getsBefore409Drawer, '16e: opening drawer must trigger fresh canonical GET');
    assert.equal(await cDrawer.locator('input[type="radio"]:checked').inputValue(), 'ACCEPT_PROPOSED_TIME');
    await cDrawer.locator('[data-recovery-submit="true"]').click();
    await cDrawer.locator('[data-recovery-submit-error="true"]').getByText(/Önerilen zaman geçti\./).waitFor();
    const cReloadBtn = cDrawer.getByRole('button', { name: 'En güncel bilgileri yükle' });
    await cReloadBtn.waitFor();
    await capture(conflictReloadTest.page, 'recovery-timing-409-reload-390');
    await cReloadBtn.click();
    await expectAdoptedDrawer(cDrawer);
    await cDrawer.locator('[data-recovery-adopted-decision-removed="true"][role="alert"]').getByText(
      'Seçili karar artık geçerli değil. Güncel bilgileri inceleyip kararı yeniden seçin.',
      { exact: true },
    ).waitFor();
    const getsAfter409Reload = conflictReloadTest.jobDetailRequests.length;
    assert.equal(getsAfter409Reload - getsAfter409Open, 1, '16e: 409 reload must trigger 1 canonical GET');
    const cSection = conflictReloadTest.page.locator('[data-manager-recovery="true"]');
    await cSection.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    await cSection.locator('[data-assignment-offer-proposal-expired="true"]').waitFor();
    await capture(conflictReloadTest.page, 'recovery-timing-409-reloaded-expired-390');

    assert.equal(await cDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.equal(await cDrawer.locator('input[type="radio"]:checked').count(), 0);
    assert.equal(await cDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    const firstEnabledDecision = cDrawer.locator('input[name="manager-recovery-decision"]:enabled').first();
    assert.equal(await firstEnabledDecision.evaluate((input) => input === document.activeElement), true);
    await cDrawer.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    await assertTimingEvaluatedAt(cDrawer, '2026-11-27T11:05:00.000Z');
    assert.equal(conflictReloadTest.mutations.length, 1);
    assert.equal(conflictReloadTest.mutations[0].type, 'ACCEPT_PROPOSAL');
    assert.equal(conflictReloadTest.mutations[0].body.expectedVersion, 4);
    assert.ok(conflictReloadTest.mutations[0].body.clientActionId);
    await conflictReloadTest.page.keyboard.press('Escape');
    await cDrawer.waitFor({ state: 'hidden' });
    assert.deepEqual(conflictReloadTest.errors, []);
    assert.deepEqual(conflictReloadTest.unexpected, []);
    await conflictReloadTest.context.close();

    // 16f. Automatic canonical reload on open: [data-recovery-canonical-state="pending"] blocks old VALID snapshot -> same-version EXPIRED invalidates & requires explicit choice
    const openReloadInvalidationTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
      browserClock: '2035-01-01T00:00:00.000Z',
      jobDetailSequence: [
        { evaluatedAt: fixedClock },
        { evaluatedAt: fixedClock },
        { gate: true, evaluatedAt: '2026-11-27T11:05:00.000Z' },
      ],
    });
    const getsBeforeOpenReload = openReloadInvalidationTest.jobDetailRequests.length;
    const invDrawer = await openDrawer(openReloadInvalidationTest.page, { waitForTimingSettle: false });
    await invDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
    assert.equal(await invDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.equal(
      await invDrawer.locator('[data-recovery-appointment-durations]').count(),
      0,
      '16f: pending canonical read must mask D2 durations',
    );
    assert.equal(
      await invDrawer.locator('[data-recovery-submit="true"]').isDisabled(),
      true,
      '16f: pending open reload must prevent accepting old VALID snapshot',
    );
    assert.equal(
      await invDrawer.locator('[data-recovery-preview="NONE"]').count(),
      1,
      '16f: pending open reload must not preview the old ACCEPT plan',
    );
    assert.equal(
      await invDrawer.locator('[data-recovery-preview="ACCEPT_PROPOSED_TIME"]').count(),
      0,
    );
    assert.equal(openReloadInvalidationTest.mutations.length, 0);
    await invDrawer.locator('[data-recovery-canonical-state="pending"]').scrollIntoViewIfNeeded();
    await capture(openReloadInvalidationTest.page, 'recovery-timing-open-pending-390');

    openReloadInvalidationTest.releaseJobDetail();
    await invDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
    await invDrawer.locator('[data-assignment-offer-proposal-expired="true"]').waitFor();
    assert.ok(
      openReloadInvalidationTest.jobDetailRequests.length > getsBeforeOpenReload,
      '16f: open reload must issue canonical GET',
    );
    assert.equal(await invDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    await invDrawer.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    await assertTimingEvaluatedAt(invDrawer, '2026-11-27T11:05:00.000Z');
    assert.equal(await invDrawer.locator('[data-recovery-appointment-durations]').count(), 1);
    await openReloadInvalidationTest.page.waitForFunction(
      () => document.querySelectorAll('input[type="radio"][name="manager-recovery-decision"]:checked').length === 0,
    );
    await invDrawer.locator('[data-recovery-submit="true"]').click();
    await invDrawer.locator('[data-recovery-submit-error="true"]').getByText('Devam etmek için bir karar seçin.').waitFor();
    assert.equal(openReloadInvalidationTest.mutations.length, 0);
    await capture(openReloadInvalidationTest.page, 'recovery-timing-open-expired-invalidated-390');

    // Explicit choice after invalidation -> RESCHEDULE succeeds
    await invDrawer.locator('[data-recovery-decision="RESCHEDULE"]').click();
    const invFields = invDrawer.locator('[data-recovery-fields="RESCHEDULE"]');
    await invFields.waitFor();
    await invFields.getByRole('button', { name: /17:00–18:00/ }).click();
    await invDrawer.locator('[data-recovery-submit="true"]').click();
    await openReloadInvalidationTest.page
      .locator('[data-job-detail-section="feedback"]')
      .getByText(/Planlanan zaman güncellendi\./)
      .waitFor();
    assert.equal(openReloadInvalidationTest.mutations.length, 1);
    assert.equal(openReloadInvalidationTest.mutations[0].type, 'PATCH');
    assert.deepEqual(openReloadInvalidationTest.mutations[0].body, {
      expectedVersion: 4,
      scheduledAt: '2026-11-27T14:00:00.000Z',
    });
    await capture(openReloadInvalidationTest.page, 'recovery-timing-invalidated-reschedule-success-390');
    assert.deepEqual(openReloadInvalidationTest.errors, []);
    assert.deepEqual(openReloadInvalidationTest.unexpected, []);
    await openReloadInvalidationTest.context.close();

    // 16g. UNKNOWN timing with actual manual reload [data-recovery-timing-refresh] -> preserves draft -> pending disappears -> VALID -> explicit accept
    const unknownManualReloadTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-legacy-unknown',
      jobDetailSequence: [
        { omitRecoveryTiming: true },
        { omitRecoveryTiming: true },
        { omitRecoveryTiming: true },
        { gate: true, evaluatedAt: '2026-11-26T11:05:00.000Z' },
      ],
    });
    const uReloadDrawer = await openDrawer(unknownManualReloadTest.page);
    await uReloadDrawer.locator('[data-assignment-offer-proposal="UNKNOWN"]').waitFor();
    await uReloadDrawer.locator('[data-assignment-offer-proposal-unknown="true"]').waitFor();
    assert.equal(await uReloadDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    const manualTimingBtn = uReloadDrawer.locator('[data-recovery-timing-refresh]').first();
    await manualTimingBtn.waitFor();
    assert.equal(
      await manualTimingBtn.evaluate((el) => el.tagName === 'BUTTON' || el.getAttribute('role') === 'button'),
      true,
    );
    const manualTimingBox = await manualTimingBtn.boundingBox();
    requireMetric(
      manualTimingBox && manualTimingBox.width >= 44 && manualTimingBox.height >= 44,
      '16g: [data-recovery-timing-refresh] below 44 CSS px',
    );

    const uFields = uReloadDrawer.locator('[data-recovery-fields="RESCHEDULE"]');
    await uFields.waitFor();
    await uFields.getByRole('button', { name: /17:00–18:00/ }).click();
    const uWheelTriggerTextBefore = (await uFields.locator('.wheel-field-trigger').first().textContent())?.trim() ?? '';
    await capture(unknownManualReloadTest.page, 'recovery-timing-unknown-refresh-ready-390');

    const getsBeforeManualUnknown = unknownManualReloadTest.jobDetailRequests.length;
    await manualTimingBtn.click();
    await uReloadDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
    assert.equal(await uReloadDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(unknownManualReloadTest.mutations.length, 0);
    unknownManualReloadTest.releaseJobDetail();

    await uReloadDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
    await uReloadDrawer.locator('[data-assignment-offer-proposal="PENDING"]').waitFor();
    assert.equal(await uReloadDrawer.locator('[data-assignment-offer-proposal-unknown="true"]').count(), 0);
    assert.equal(unknownManualReloadTest.jobDetailRequests.length - getsBeforeManualUnknown, 1);
    await assertTimingEvaluatedAt(uReloadDrawer, '2026-11-26T11:05:00.000Z');
    assert.equal(
      await uReloadDrawer.locator('input[type="radio"][name="manager-recovery-decision"]:checked').inputValue(),
      'RESCHEDULE',
    );
    assert.equal(
      (await uFields.locator('.wheel-field-trigger').first().textContent())?.trim() ?? '',
      uWheelTriggerTextBefore,
    );
    await uReloadDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').waitFor();
    await uReloadDrawer.locator('[data-recovery-timing-evaluated-at="true"]').scrollIntoViewIfNeeded();
    await capture(unknownManualReloadTest.page, 'recovery-timing-unknown-reloaded-valid-390');

    await uReloadDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').click();
    await uReloadDrawer.locator('[data-recovery-submit="true"]:not([disabled])').waitFor();
    await uReloadDrawer.locator('[data-recovery-submit="true"]').click();
    await unknownManualReloadTest.page
      .locator('[data-job-detail-section="feedback"]')
      .getByText('Önerilen zaman onaylandı; iş Ayşe Personel için kabul edildi.')
      .waitFor();
    assert.equal(unknownManualReloadTest.mutations.length, 1);
    assert.equal(unknownManualReloadTest.mutations[0].type, 'ACCEPT_PROPOSAL');
    assert.deepEqual(unknownManualReloadTest.errors, []);
    assert.deepEqual(unknownManualReloadTest.unexpected, []);
    await unknownManualReloadTest.context.close();

    // 16h. Monotonicity / out-of-order: newer EXPIRED detail on page, then an older VALID snapshot arrives on drawer open -> the older read is rejected as canonical error, EXPIRED stays on the page, the last verified instant remains visible as a snapshot (current=false), ACCEPT stays absent, and retry recovers to the current EXPIRED fact
    const monotonicTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
      browserClock: '2035-01-01T00:00:00.000Z',
      jobDetailSequence: [
        { evaluatedAt: '2026-11-27T11:10:00.000Z' },
        { evaluatedAt: '2026-11-27T11:10:00.000Z' },
        { gate: true, evaluatedAt: '2026-11-26T11:02:00.000Z', persistToServer: false },
        { gate: true },
      ],
    });
    const mSection = monotonicTest.page.locator('[data-manager-recovery="true"]');
    await mSection.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    await mSection.locator('[data-assignment-offer-proposal-expired="true"]').waitFor();

    const getsBeforeOlderOnOpen = monotonicTest.jobDetailRequests.length;
    const mDrawer = await openDrawer(monotonicTest.page, { waitForTimingSettle: false });
    await mDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
    assert.equal(await mDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(monotonicTest.mutations.length, 0);

    monotonicTest.releaseJobDetail();
    await mDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
    assert.equal(monotonicTest.jobDetailRequests.length - getsBeforeOlderOnOpen, 1);
    // The older VALID payload is not committed: the drawer stays in the
    // canonical error state instead of certifying the old snapshot.
    const mCanonicalError = mDrawer.locator('[data-recovery-canonical-state="error"]');
    await mCanonicalError.waitFor();
    await mCanonicalError.getByText(/Güncel iş bilgileri yüklenemedi/).waitFor();
    assert.equal(await mDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.equal(await mDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(monotonicTest.mutations.length, 0);
    // The page keeps the newer EXPIRED server fact; the drawer does not
    // certify a proposal fact until a read succeeds.
    await mSection.locator('[data-assignment-offer-proposal="EXPIRED"]').waitFor();
    await mSection.locator('[data-assignment-offer-proposal-expired="true"]').waitFor();
    assert.equal(await mDrawer.locator('[data-assignment-offer-proposal="EXPIRED"]').count(), 0);
    assert.equal(await mDrawer.locator('[data-assignment-offer-proposal-valid="true"]').count(), 0);
    await mDrawer.locator('[data-assignment-offer-proposal="UNKNOWN"]').waitFor();
    // The last verified instant stays readable, but only as a snapshot.
    const mLastVerified = mDrawer.locator('[data-recovery-timing-evaluated-at="true"]');
    await mLastVerified.waitFor();
    assert.equal(await mLastVerified.getAttribute('datetime'), '2026-11-27T11:10:00.000Z');
    assert.equal(await mLastVerified.getAttribute('data-recovery-timing-current'), 'false');
    assert.equal(await mLastVerified.evaluate((el) => el.tagName), 'TIME');
    assert.ok((await mDrawer.textContent())?.includes('Son doğrulanmış değerlendirme'));
    assert.equal((await mDrawer.textContent())?.includes('Son değerlendirme'), false);
    // Retry becomes available at the shared 44px control height.
    const mRetry = mDrawer.locator('[data-recovery-timing-refresh="true"]');
    await mRetry.waitFor();
    const mRetryBox = await mRetry.boundingBox();
    requireMetric(
      mRetryBox && mRetryBox.width >= 44 && mRetryBox.height >= 44,
      '16h: rejected older read retry [data-recovery-timing-refresh] below 44 CSS px',
    );
    await mCanonicalError.scrollIntoViewIfNeeded();
    await capture(monotonicTest.page, 'recovery-timing-monotonic-old-reply-rejected-390');

    // The retry performs a real canonical GET and settles a current EXPIRED
    // fact; no ACCEPT option appears and no mutation is sent.
    const getsBeforeRejectedRetry = monotonicTest.jobDetailRequests.length;
    await mRetry.click();
    await mDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
    assert.equal(await mDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    monotonicTest.releaseJobDetail();
    await mDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
    assert.equal(monotonicTest.jobDetailRequests.length - getsBeforeRejectedRetry, 1);
    await mDrawer.locator('[data-recovery-canonical-state="error"]').waitFor({ state: 'detached' });
    assert.equal(await mDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.equal(await mDrawer.locator('[data-recovery-submit="true"]').isDisabled(), false);
    assert.equal(await mDrawer.locator('[data-assignment-offer-proposal="EXPIRED"]').count(), 1);
    const mCurrentTime = mDrawer.locator('[data-recovery-timing-evaluated-at="true"]');
    await mCurrentTime.waitFor();
    assert.equal(await mCurrentTime.getAttribute('datetime'), '2026-11-27T11:10:00.000Z');
    assert.equal(await mCurrentTime.getAttribute('data-recovery-timing-current'), 'true');
    assert.ok((await mDrawer.textContent())?.includes('Son değerlendirme'));
    assert.equal((await mDrawer.textContent())?.includes('Son doğrulanmış değerlendirme'), false);
    assert.equal(await mDrawer.locator('[data-recovery-timing-refresh="true"]').count(), 0);
    assert.equal(monotonicTest.mutations.length, 0);
    await capture(monotonicTest.page, 'recovery-timing-monotonic-expired-current-390');
    await mCurrentTime.scrollIntoViewIfNeeded();
    await capture(monotonicTest.page, 'recovery-timing-monotonic-expired-fact-390');
    // A settled current EXPIRED fact never certifies an ACCEPT option. The
    // initial already-eligible RESCHEDULE may stay selected through the timing
    // retry, so this case asserts a stable decision scope instead of the
    // no-selection rule that 16f owns; nothing is submitted here.
    const mCheckedDecision = mDrawer.locator('input[type="radio"][name="manager-recovery-decision"]:checked');
    if (await mCheckedDecision.count()) {
      assert.equal(await mCheckedDecision.inputValue(), 'RESCHEDULE');
    }
    assert.equal(monotonicTest.mutations.length, 0);
    assert.deepEqual(monotonicTest.errors, []);
    assert.deepEqual(monotonicTest.unexpected, []);
    await monotonicTest.context.close();

    // 16i. Transient opening canonical read failure -> [data-recovery-canonical-state="error"] blocks submit -> retry via [data-recovery-timing-refresh] -> VALID
    const openErrorRetryTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'assignment-proposal-valid',
      jobDetailSequence: [
        { evaluatedAt: fixedClock },
        { evaluatedAt: fixedClock },
        { status: 500 },
        { gate: true, evaluatedAt: '2026-11-26T11:05:00.000Z' },
      ],
    });
    const errDrawer = await openDrawer(openErrorRetryTest.page);
    await errDrawer.locator('[data-recovery-canonical-state="error"]').waitFor();
    await errDrawer.locator('[data-recovery-canonical-state="error"]').getByText(/Güncel iş bilgileri yüklenemedi/).waitFor();
    assert.equal(await errDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
    assert.equal(await errDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    assert.equal(
      await errDrawer.locator('[data-recovery-appointment-durations]').count(),
      0,
      '16i: failed canonical read must mask D2 durations',
    );
    assert.equal(
      await errDrawer.locator('[data-recovery-preview="NONE"]').count(),
      1,
      '16i: failed opening read must not preview the old ACCEPT plan',
    );
    assert.equal(
      await errDrawer.locator('[data-recovery-preview="ACCEPT_PROPOSED_TIME"]').count(),
      0,
    );
    assert.equal(openErrorRetryTest.mutations.length, 0);
    const errRetryBtn = errDrawer.locator('[data-recovery-timing-refresh]').first();
    await errRetryBtn.waitFor();
    const errRetryBox = await errRetryBtn.boundingBox();
    requireMetric(
      errRetryBox && errRetryBox.width >= 44 && errRetryBox.height >= 44,
      '16i: opening error retry [data-recovery-timing-refresh] below 44 CSS px',
    );
    await errDrawer.locator('[data-recovery-canonical-state="error"]').scrollIntoViewIfNeeded();
    await capture(openErrorRetryTest.page, 'recovery-timing-open-error-390');

    const getsBeforeRetry = openErrorRetryTest.jobDetailRequests.length;
    await errRetryBtn.click();
    await errDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
    assert.equal(await errDrawer.locator('[data-recovery-submit="true"]').isDisabled(), true);
    openErrorRetryTest.releaseJobDetail();

    await errDrawer.locator('[data-recovery-canonical-state="pending"]').waitFor({ state: 'detached' });
    await errDrawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').waitFor();
    assert.equal(openErrorRetryTest.jobDetailRequests.length - getsBeforeRetry, 1);
    assert.equal(await errDrawer.locator('[data-recovery-appointment-durations]').count(), 1);
    await assertTimingEvaluatedAt(errDrawer, '2026-11-26T11:05:00.000Z');
    await errDrawer.locator('[data-recovery-submit="true"]:not([disabled])').waitFor();
    await errDrawer.locator('[data-recovery-submit="true"]').click();
    await openErrorRetryTest.page
      .locator('[data-job-detail-section="feedback"]')
      .getByText('Önerilen zaman onaylandı; iş Ayşe Personel için kabul edildi.')
      .waitFor();
    assert.equal(openErrorRetryTest.mutations.length, 1);
    assert.equal(openErrorRetryTest.mutations[0].type, 'ACCEPT_PROPOSAL');
    assert.deepEqual(openErrorRetryTest.errors, []);
    assert.deepEqual(openErrorRetryTest.unexpected, []);
    await openErrorRetryTest.context.close();

    // 16j. RESCUE-004/D2 durations: normal OPEN/EXPIRED offer rows, legacy
    // payloads, and deltas that disagree with the persisted ISO boundary
    for (const sample of [
      { name: 'offer-open-future', expectSign: 'remaining', expectText: '30 dakika kaldı', capture: 'recovery-durations-offer-open' },
      { name: 'offer-expired-past', expectSign: 'elapsed', expectText: '1 saat geçti', capture: 'recovery-durations-offer-expired-past' },
      { name: 'offer-expired-zero', expectSign: 'boundary', expectText: 'doldu', expectRowCopy: 'Yanıt süresi doldu', capture: 'recovery-durations-offer-expired-zero' },
    ]) {
      const offerTest = await openCase(browser, url, { width: 390, height: 844, scenario: sample.name });
      assert.equal(
        await offerTest.page.locator('[data-manager-recovery="true"] [data-assignment-offer-recovery]').count(),
        0,
        `${sample.name}: an OPEN/EXPIRED normal offer must not open the recovery branch`,
      );
      const delta = offerTest.page.locator(`[data-assignment-offer-deadline-delta="${sample.expectSign}"]`);
      assert.equal(
        await delta.count(),
        1,
        `${sample.name}: exactly one offer duration belongs to the normal offer section`,
      );
      await delta.waitFor();
      await delta.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      assert.equal((await delta.textContent())?.trim(), sample.expectText);
      if (sample.expectRowCopy) {
        // The normal offer row's dt already names the subject, so the exact
        // zero value is only "doldu"; together the row reads the requested
        // copy without repeating "Yanıt süresi".
        const deltaRow = delta.locator('xpath=ancestor::div[1]');
        assert.equal((await deltaRow.locator('dt').innerText()).trim(), 'Yanıt süresi');
        const rowCopy = `${(await deltaRow.locator('dt').innerText()).trim()} ${(await delta.innerText()).trim()}`;
        assert.equal(rowCopy, sample.expectRowCopy);
      }
      const offerEval = offerTest.page.locator('[data-assignment-offer-evaluated-at="true"]');
      assert.equal(await offerEval.getAttribute('datetime'), fixedClock);
      await capture(offerTest.page, `${sample.capture}-390`);
      assert.deepEqual(offerTest.errors, []);
      assert.deepEqual(offerTest.unexpected, []);
      await offerTest.context.close();
    }

    // 16j-2. Exact-zero planned bounds: the contextual sentence is announced
    // once, by the D1 chip that owns it, and the shared row keeps the remaining
    // independent bound.
    for (const sample of [
      {
        name: 'appointment-start-zero',
        capture: 'recovery-durations-start-zero',
        chipStatus: 'START_REACHED',
        chipCopy: 'Planlanan başlangıç saati geldi',
        startDelta: null,
        endDelta: ['remaining', 'Planlanan bitiş: 1 saat kaldı'],
      },
      {
        name: 'appointment-end-zero',
        capture: 'recovery-durations-end-zero',
        chipStatus: 'END_REACHED',
        chipCopy: 'Planlanan bitiş saati geldi',
        startDelta: ['elapsed', 'Planlanan başlangıç: 1 saat geçti'],
        endDelta: null,
      },
    ]) {
      const zeroTest = await openCase(browser, url, { width: 390, height: 844, scenario: sample.name });
      const zeroSection = zeroTest.page.locator('[data-manager-recovery="true"]');
      const zeroChip = zeroSection.locator(`[data-recovery-appointment-timing="${sample.chipStatus}"]`);
      await zeroChip.waitFor();
      assert.ok(
        (await zeroChip.textContent())?.includes(sample.chipCopy),
        `${sample.name}: D1 chip must announce the exact boundary`,
      );
      assert.equal(
        ((await zeroSection.textContent())?.match(new RegExp(sample.chipCopy, 'g')) ?? []).length,
        1,
        `${sample.name}: the contextual exact-zero copy must not be duplicated by the shared row`,
      );
      for (const [attr, expected] of [
        ['start', sample.startDelta],
        ['end', sample.endDelta],
      ]) {
        const locator = zeroSection.locator(`[data-recovery-${attr}-delta]`);
        if (expected === null) {
          assert.equal(await locator.count(), 0, `${sample.name}: ${attr} boundary belongs to the chip only`);
        } else {
          assert.equal(await locator.count(), 1, `${sample.name}: independent ${attr} bound must stay`);
          assert.equal(
            (await zeroSection.locator(`[data-recovery-${attr}-delta="${expected[0]}"]`).textContent())?.trim(),
            expected[1],
          );
        }
      }
      assert.equal((await zeroSection.textContent())?.includes('sınır geldi'), false);
      await zeroChip.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      await capture(zeroTest.page, `${sample.capture}-390`);
      assert.deepEqual(zeroTest.errors, []);
      assert.deepEqual(zeroTest.unexpected, []);
      await zeroTest.context.close();
    }

    const endOnlyZeroTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'end-only-zero',
    });
    const endOnlyZeroSection = endOnlyZeroTest.page.locator('[data-manager-recovery="true"]');
    const endOnlyZeroChip = endOnlyZeroSection.locator('[data-recovery-appointment-timing="UNKNOWN"]');
    await endOnlyZeroChip.waitFor();
    assert.equal((await endOnlyZeroChip.textContent())?.includes('Planlanan başlangıç bilinmiyor'), true);
    assert.equal(
      (await endOnlyZeroSection.textContent())?.includes('Planlanan zaman sınırı bilinmiyor'),
      false,
      '16j-2: an end-only schedule must name the missing start instead of a generic unknown limit',
    );
    assert.equal(
      await endOnlyZeroSection.locator('[data-recovery-start-delta]').count(),
      0,
      '16j-2: an end-only schedule must not invent a start duration',
    );
    assert.equal(
      (await endOnlyZeroSection.locator('[data-recovery-end-delta="boundary"]').textContent())?.trim(),
      'Planlanan bitiş saati geldi',
    );
    await endOnlyZeroChip.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await capture(endOnlyZeroTest.page, 'recovery-durations-end-only-zero-390');
    assert.deepEqual(endOnlyZeroTest.errors, []);
    assert.deepEqual(endOnlyZeroTest.unexpected, []);
    await endOnlyZeroTest.context.close();

    const legacyDurationTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'appointment-legacy-durations',
    });
    await legacyDurationTest.page
      .locator('[data-manager-recovery="true"] [data-recovery-appointment-timing="START_REACHED"]')
      .waitFor();
    assert.equal(
      await legacyDurationTest.page.locator('[data-manager-recovery="true"] [data-recovery-appointment-durations]').count(),
      0,
      '16j: legacy timing without durations must not invent a countdown',
    );
    const legacyDurationDrawer = await openDrawer(legacyDurationTest.page);
    assert.equal(await legacyDurationDrawer.locator('[data-recovery-appointment-durations]').count(), 0);
    await assertTimingEvaluatedAt(legacyDurationDrawer, fixedClock);
    await capture(legacyDurationTest.page, 'recovery-durations-legacy-390');
    assert.deepEqual(legacyDurationTest.errors, []);
    assert.deepEqual(legacyDurationTest.unexpected, []);
    await legacyDurationTest.context.close();

    const skewTest = await openCase(browser, url, { width: 390, height: 844, scenario: 'appointment-clock-skew' });
    assert.equal(
      (await skewTest.page
        .locator('[data-manager-recovery="true"] [data-recovery-start-delta="remaining"]')
        .textContent())?.trim(),
      'Planlanan başlangıç: 5 dakika kaldı',
    );
    assert.equal(
      (await skewTest.page
        .locator('[data-manager-recovery="true"] [data-recovery-end-delta="remaining"]')
        .textContent())?.trim(),
      'Planlanan bitiş: 10 dakika kaldı',
    );
    await capture(skewTest.page, 'recovery-durations-clock-skew-390');
    assert.deepEqual(skewTest.errors, []);
    assert.deepEqual(skewTest.unexpected, []);
    await skewTest.context.close();

    // 16k. A change request without any offer still shows the shared planned
    // durations and as-of at 320, 390 and desktop widths. An end-only schedule
    // shows the end without inventing a start.
    for (const sample of [
      { width: 320, height: 800 },
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
    ]) {
      const changeRequestDurationTest = await openCase(browser, url, {
        width: sample.width,
        height: sample.height,
        scenario: 'change-request',
      });
      const changeRequestSection = changeRequestDurationTest.page.locator('[data-manager-recovery="true"]');
      await changeRequestSection.locator('[data-change-request="management"]').waitFor();
      assert.equal(await changeRequestSection.locator('[data-assignment-offer-recovery]').count(), 0);
      assert.equal(
        (await changeRequestSection.locator('[data-recovery-start-delta="remaining"]').textContent())?.trim(),
        'Planlanan başlangıç: 1 gün 2 saat kaldı',
      );
      assert.equal(
        (await changeRequestSection.locator('[data-recovery-end-delta="remaining"]').textContent())?.trim(),
        'Planlanan bitiş: 1 gün 3 saat kaldı',
      );
      await assertTimingEvaluatedAt(changeRequestSection, fixedClock);
      const changeRequestGeometry = await changeRequestDurationTest.page.evaluate(() => {
        const section = document.querySelector('[data-manager-recovery="true"]');
        const rect = section.getBoundingClientRect();
        return {
          innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          left: rect.left,
          right: rect.right,
        };
      });
      requireMetric(
        changeRequestGeometry.documentWidth <= changeRequestGeometry.innerWidth + 1,
        `${sample.width}: change-request D2 section horizontal overflow`,
      );
      requireMetric(
        changeRequestGeometry.left >= -1 && changeRequestGeometry.right <= changeRequestGeometry.innerWidth + 1,
        `${sample.width}: change-request D2 section outside viewport`,
      );
      await changeRequestSection.locator('[data-recovery-start-delta]').evaluate(
        (node) => node.scrollIntoView({ block: 'center' }),
      );
      await capture(changeRequestDurationTest.page, `recovery-durations-change-request-${sample.width}`);
      assert.deepEqual(changeRequestDurationTest.errors, []);
      assert.deepEqual(changeRequestDurationTest.unexpected, []);
      await changeRequestDurationTest.context.close();
    }

    const endOnlyDurationTest = await openCase(browser, url, {
      width: 390,
      height: 844,
      scenario: 'end-only-reassign',
    });
    const endOnlySection = endOnlyDurationTest.page.locator('[data-manager-recovery="true"]');
    await endOnlySection.locator('[data-recovery-end-delta="remaining"]').waitFor();
    assert.equal(
      (await endOnlySection.locator('[data-recovery-appointment-timing="UNKNOWN"]').textContent())
        ?.includes('Planlanan başlangıç bilinmiyor'),
      true,
      '16k: an end-only schedule names the missing start in the D1 chip',
    );
    assert.equal(
      (await endOnlySection.textContent())?.includes('Planlanan zaman sınırı bilinmiyor'),
      false,
      '16k: the generic unknown limit must not shadow the end-only schedule',
    );
    assert.equal(
      await endOnlySection.locator('[data-recovery-start-delta]').count(),
      0,
      '16k: end-only schedule must not invent a start duration',
    );
    assert.equal(
      (await endOnlySection.locator('[data-recovery-end-delta="remaining"]').textContent())?.trim(),
      'Planlanan bitiş: 1 gün 3 saat kaldı',
    );
    await endOnlySection.locator('[data-recovery-end-delta]').evaluate(
      (node) => node.scrollIntoView({ block: 'center' }),
    );
    await capture(endOnlyDurationTest.page, 'recovery-durations-end-only-390');
    assert.deepEqual(endOnlyDurationTest.errors, []);
    assert.deepEqual(endOnlyDurationTest.unexpected, []);
    await endOnlyDurationTest.context.close();

    results.recoveryTimingD1 = {
      contradictoryFutureClockValid: true,
      contradictoryPastClockExpiredAndEndReached: true,
      startReachedVerifiedWithoutClaimingStarted: true,
      unknownLegacyMatrixChecked: true,
      proposal409AfterFreshReadAndReloadVerified: true,
      openReloadPendingBlockedAndExpiredInvalidatedWithExplicitChoice: true,
      unknownManualRefreshPreservedDraftToValidAndAccepted: true,
      monotonicNewerExpiredBeatOlderValidOnOpen: true,
      rejectedOlderReplyLeftCanonicalErrorAndLastVerifiedSnapshot: true,
      rejectedOlderReplyRetrySettledCurrentExpiredWithoutAccept: true,
      openingCanonicalErrorBlockedAndRetriedToValid: true,
    };
    results.recoveryTimingD2 = {
      appointmentUpcomingDeltas: true,
      appointmentInWindowElapsedAndRemaining: true,
      startReachedElapsedWithoutEventClaim: true,
      offerOpenFutureRemaining: true,
      offerExpiredPastAndExactZeroWithoutRepeatingDt: true,
      exactZeroStartCopyOwnedByD1Chip: true,
      exactZeroEndCopyOwnedByD1Chip: true,
      legacyWithoutDurationsMasked: true,
      pendingAndErrorCanonicalReadsMaskDrawerDurations: true,
      persistedBoundaryIsoOutvotedByServerDelta: true,
      changeRequestOnlySharedDurationsAt320to1440: true,
      endOnlyScheduleShowsEndWithoutStart: true,
      endOnlyChipNamesMissingStart: true,
      endOnlyZeroChipNamesMissingStartWithBoundaryEnd: true,
    };
  }

  return results;
}

function buildComparisonVsA(bReport) {
  if (!existsSync(baselineEvidenceMeasurements)) return null;
  const aReport = JSON.parse(readFileSync(baselineEvidenceMeasurements, 'utf8'));
  const comparisons = [];
  for (const sampleName of matrixSamples.map((s) => s.name)) {
    const a = aReport.samples?.find((s) => s.name === sampleName);
    const b = bReport.samples?.find((s) => s.name === sampleName);
    if (!a || !b) continue;
    const aMinTarget = Math.min(...a.targets.map((t) => Math.min(t.width, t.height)));
    const bAllTargets = [
      ...b.targets,
      ...(b.drawerTargets ?? []),
      ...(b.drawer?.radioRows ?? []),
      ...(b.drawer?.footerButtons ?? []),
    ];
    const bMinTarget = Math.min(...bAllTargets.map((t) => Math.min(t.width, t.height)));
    comparisons.push({
      name: sampleName,
      viewport: b.viewport,
      baselineA: {
        source: aReport.source,
        documentWidth: a.documentWidth,
        pageActionCount: a.targets.length,
        minTargetPx: aMinTarget,
        transferScrollOverflow: a.transferForm ? a.transferForm.scrollWidth > a.transferForm.clientWidth + 1 : null,
      },
      candidateB: {
        source: bReport.source,
        documentWidth: b.documentWidth,
        pageActionCount: b.targets.length,
        drawerDecisionCount: b.drawer?.radioRows?.length ?? 0,
        minTargetPx: bMinTarget,
        drawerScrollOverflow: b.drawer ? b.drawer.scroller.scrollWidth > b.drawer.scroller.clientWidth + 1 : null,
        gridColumns: b.drawer?.gridColumns ?? null,
      },
      delta: {
        pageActionButtonsReducedFrom: a.targets.length,
        pageActionButtonsTo: b.targets.length,
        overflowMaintainedZero: b.documentWidth <= b.viewport[0] + 1,
        allTargetsAtLeast44Px: bMinTarget >= 44,
        lifecycleOrderPreserved:
          JSON.stringify(a.sections.filter((s) => ['heading', 'lifecycle', 'facts'].includes(s)))
          === JSON.stringify(b.sections.filter((s) => ['heading', 'lifecycle', 'facts'].includes(s))),
      },
    });
  }
  return {
    baselineSource: aReport.source,
    candidateSource: bReport.source,
    comparedAt: new Date().toISOString(),
    comparisons,
  };
}

// JOB-015 fixture invariants always run, independent of browser availability.
// They prove the prepared payloads are exact and that legacy/STAFF omissions
// are explicit, without touching production source.
report.d3b.fixtureSelfCheck = runD3BFixtureSelfCheck();

const viteAllowDirs = [repoRoot];
const webNodeModules = resolve(scriptDir, '../node_modules');
if (existsSync(webNodeModules)) {
  viteAllowDirs.push(realpathSync(webNodeModules));
}
const vite = await createServer({
  server: { host: '127.0.0.1', port: 0, fs: { allow: viteAllowDirs } },
  logLevel: 'error',
});
let browser;
try {
  await vite.listen();
  const url = 'http://127.0.0.1:' + vite.httpServer.address().port;
  browser = await chromium.launch();
  report.browser = browser.version();

  // 1. All 7 MF-11 matrix settings
  for (const sample of matrixSamples) {
    const test = await openCase(browser, url, sample);
    const { page, context } = test;
    await capture(page, sample.name);
    const metrics = await pageGeometry(page);
    const sampleReport = { ...sample, ...metrics };
    report.samples.push(sampleReport);

    requireMetric(metrics.documentWidth <= sample.width + 1, sample.name + ': page horizontal overflow');
    requireMetric(
      metrics.sections.indexOf('heading') < metrics.sections.indexOf('lifecycle')
        && metrics.sections.indexOf('lifecycle') < metrics.sections.indexOf('facts'),
      sample.name + ': lifecycle order',
    );
    requireMetric(metrics.navigationLinks.includes('/jobs'), sample.name + ': missing Jobs navigation');
    requireMetric(!metrics.responsibilityNested, sample.name + ': responsibility is nested inside recovery');
    requireMetric(metrics.triggerCount === 1 && metrics.duplicateTriggerCount === 1, sample.name + ': expected single recovery trigger');
    requireMetric(metrics.summaryGaps.headerToSources >= 8 && metrics.summaryGaps.sourcesToButton >= 8, sample.name + ': recovery summary section gaps below 8px');
    for (const target of metrics.targets) {
      requireMetric(target.width >= 44 && target.height >= 44, sample.name + ': page target below 44 CSS px: ' + target.label);
    }

    if (!baseline) {
      const drawer = await openDrawer(page);
      // The slot results change the form height. Measure and scroll the settled form.
      await drawer.locator('.available-slots-notice').getByRole('button', { name: /17:00–18:00/ }).waitFor();
      const dGeom = await drawerGeometry(page);
      const dTargets = await overlayTargets(drawer);
      sampleReport.drawer = dGeom;
      sampleReport.drawerTargets = dTargets;

      requireMetric(
        dGeom.header.titleWidth >= 120 && dGeom.header.closeWidth <= dGeom.header.width / 2,
        sample.name + ': drawer close control crowds the title',
      );
      requireMetric(
        dGeom.scroller.scrollWidth <= dGeom.scroller.clientWidth + 1
          && dGeom.formOverflow.scrollWidth <= dGeom.formOverflow.clientWidth + 1,
        sample.name + ': drawer horizontal overflow',
      );
      requireMetric(dGeom.nestedPermanentCards === 0, sample.name + ': repeated nested permanent cards inside drawer');

      if (sample.name === 'desktop') {
        requireMetric(dGeom.drawerWidth > 600, 'desktop: wider drawer expected, got ' + dGeom.drawerWidth);
        requireMetric(dGeom.twoColumnSideBySide, 'desktop: 2-column .manager-recovery-grid not side-by-side');
        requireMetric(
          dGeom.sectionGaps.contextToMainHorizontal !== null && dGeom.sectionGaps.contextToMainHorizontal >= 16,
          'desktop: column gap below 16px',
        );
      } else {
        requireMetric(
          dGeom.sectionGaps.contextToMainVertical !== null && dGeom.sectionGaps.contextToMainVertical >= 12,
          sample.name + ': context-to-main vertical gap below 12px',
        );
      }
      requireMetric(
        dGeom.sectionGaps.decisionsToNext !== null && dGeom.sectionGaps.decisionsToNext >= 12,
        sample.name + ': decisions gap below 12px',
      );
      requireMetric(
        dGeom.sectionGaps.fieldsToPreview !== null && dGeom.sectionGaps.fieldsToPreview >= 12,
        sample.name + ': fields-to-preview gap below 12px',
      );
      requireMetric(
        dGeom.sectionGaps.previewToFooter !== null && dGeom.sectionGaps.previewToFooter >= 12,
        sample.name + ': preview-to-footer gap below 12px',
      );

      if (sample.textScale) {
        const phonePrimaryFont = report.samples.find(({ name }) => name === 'phone')?.drawer?.primaryFont ?? 14;
        requireMetric(
          dGeom.primaryFont >= phonePrimaryFont * 2,
          sample.name + ': primary button text did not scale to 200%',
        );
      }

      for (const t of [...dTargets, ...dGeom.radioRows, ...dGeom.footerButtons]) {
        requireMetric(t.width >= 44 && t.height >= 44, sample.name + ': drawer target below 44 CSS px: ' + t.label);
      }

      await capture(page, sample.name + '-drawer');

      const footerReach = await verifyFooterReachable(page);
      sampleReport.footerReachable = footerReach;
      requireMetric(
        footerReach.hitTargetOk && footerReach.inViewport,
        sample.name + ': drawer footer submit not reachable or obscured',
      );
      if (sample.textScale || sample.dpr) {
        await capture(page, sample.name + '-drawer-footer');
      }

      await drawer.getByRole('button', { name: 'Vazgeç' }).click();
    }

    requireMetric(test.errors.length === 0, sample.name + ': ' + test.errors.join(', '));
    requireMetric(test.unexpected.length === 0, sample.name + ': ' + test.unexpected.join(', '));
    await context.close();
  }

  // 2. Entry cases on phone & desktop (declined offer, coexisting sources, started job)
  if (!baseline) {
    for (const entry of entrySamples) {
      const test = await openCase(browser, url, entry);
      const { page, context } = test;
      await capture(page, entry.name);
      const metrics = await pageGeometry(page);
      const entryReport = { ...entry, ...metrics };
      report.entryCases.push(entryReport);

      requireMetric(metrics.documentWidth <= entry.width + 1, entry.name + ': page overflow');
      requireMetric(metrics.triggerCount === 1 && metrics.duplicateTriggerCount === 1, entry.name + ': duplicate recovery CTA');
      if (entry.scenario === 'coexisting') {
        requireMetric(
          metrics.hasOfferSource && metrics.hasChangeRequestSource,
          entry.name + ': missing coexisting offer/change-request source block',
        );
      }

      const drawer = await openDrawer(page);
      if (entry.scenario === 'coexisting') {
        assert.equal(await drawer.locator('[data-recovery-source="offer"]').count(), 1);
        assert.equal(await drawer.locator('[data-recovery-source="change-request"]').count(), 1);
      }
      if (entry.scenario === 'started-change-request') {
        assert.equal(await drawer.locator('[data-recovery-decision="ACCEPT_PROPOSED_TIME"]').count(), 0);
        assert.equal(await drawer.locator('[data-recovery-decision="REASSIGN_KEEP_TIME"]').count(), 0);
        assert.equal(await drawer.locator('[data-recovery-decision="REOFFER"]').count(), 0);
        await drawer.locator('[data-recovery-unavailable="true"]').getByText(/İş başlatıldığı için/).waitFor();
      }
      const dGeom = await drawerGeometry(page);
      entryReport.drawer = dGeom;
      requireMetric(
        dGeom.scroller.scrollWidth <= dGeom.scroller.clientWidth + 1,
        entry.name + ': drawer overflow',
      );
      await capture(page, entry.name + '-drawer');
      requireMetric(test.errors.length === 0, entry.name + ': ' + test.errors.join(', '));
      requireMetric(test.unexpected.length === 0, entry.name + ': ' + test.unexpected.join(', '));
      await context.close();
    }

    // 2b. RESCUE-004/B REASSIGN_KEEP_TIME candidate list across all 7 MF-11 matrix settings
    for (const sample of matrixSamples) {
      const test = await openCase(browser, url, {
        ...sample, scenario: 'assignment-reassign', waitForPageSlotSearch: true,
      });
      const { page, context } = test;
      const slotsBeforeDrawer = test.availableSlotRequests.length;
      const drawer = await openDrawer(page);
      await drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"] select[name="assignedTo"]').waitFor();
      assert.equal(await drawer.locator('.available-slots-notice').count(), 0);
      assert.equal(test.staffRequests.length, 0);
      assert.equal(test.availableSlotRequests.length, slotsBeforeDrawer);

      const dGeom = await drawerGeometry(page);
      const dTargets = await overlayTargets(drawer);
      const footerReach = await verifyFooterReachable(page);
      const keepTimeReport = {
        ...sample,
        drawer: dGeom,
        drawerTargets: dTargets,
        footerReachable: footerReach,
      };
      report.keepTimeMatrix.push(keepTimeReport);

      requireMetric(
        dGeom.scroller.scrollWidth <= dGeom.scroller.clientWidth + 1
          && dGeom.formOverflow.scrollWidth <= dGeom.formOverflow.clientWidth + 1,
        'keepTime ' + sample.name + ': drawer horizontal overflow',
      );
      requireMetric(dGeom.nestedPermanentCards === 0, 'keepTime ' + sample.name + ': nested permanent cards');
      requireMetric(
        footerReach.hitTargetOk && footerReach.inViewport,
        'keepTime ' + sample.name + ': drawer footer submit not reachable or obscured',
      );
      for (const t of [...dTargets, ...dGeom.radioRows, ...dGeom.footerButtons]) {
        requireMetric(t.width >= 44 && t.height >= 44, 'keepTime ' + sample.name + ': target below 44 CSS px: ' + t.label);
      }
      await capture(page, `recovery-keep-time-${sample.name}-${sample.width}`);
      requireMetric(test.errors.length === 0, 'keepTime ' + sample.name + ': ' + test.errors.join(', '));
      requireMetric(test.unexpected.length === 0, 'keepTime ' + sample.name + ': ' + test.unexpected.join(', '));
      await context.close();
    }

    // 2c. RESCUE-004/C REASSIGN_AND_RESCHEDULE slot comparison across all 7 MF-11 matrix settings
    for (const sample of matrixSamples) {
      const test = await openCase(browser, url, {
        ...sample,
        scenario: 'assignment-reassign',
        slotComparisonMode: 'distinct-staff',
      });
      const { page, context } = test;
      const drawer = await openDrawer(page);
      await drawer.locator('[data-recovery-decision="REASSIGN_AND_RESCHEDULE"]').click();
      const fields = drawer.locator('[data-recovery-fields="REASSIGN_AND_RESCHEDULE"]');
      await fields.waitFor();
      assert.equal(await fields.locator('[data-recovery-slot-comparison="true"]').count(), 0);
      const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
      await person.waitFor();
      const slotsBeforeSelect = test.availableSlotRequests.length;

      await person.selectOption(successor.id);
      const comparison = fields.locator('[data-recovery-slot-comparison="true"]');
      await comparison.locator('[data-slot-comparison-role="current"][data-slot-comparison-state="ready"]').waitFor();
      await comparison.locator('[data-slot-comparison-role="selected"][data-slot-comparison-state="ready"]').waitFor();
      await fields.getByRole('button', { name: /17:00–18:00/ }).waitFor();

      const comparisonSlotRequests = test.availableSlotRequests
        .slice(slotsBeforeSelect)
        .filter((req) => req.expectedJobVersion !== undefined);
      assert.equal(
        comparisonSlotRequests.length,
        2,
        `${sample.name}: expected 2 versioned slot requests, got ${comparisonSlotRequests.length}: ${JSON.stringify(comparisonSlotRequests)}`,
      );
      assert.equal(comparisonSlotRequests[0].scheduledAt, comparisonSlotRequests[1].scheduledAt);
      assert.equal(comparisonSlotRequests[0].expectedJobVersion, 4);
      assert.equal(comparisonSlotRequests[1].expectedJobVersion, 4);

      const dGeom = await drawerGeometry(page);
      const dTargets = await overlayTargets(drawer);
      const footerReach = await verifyFooterReachable(page);
      const allTargets = [...dTargets, ...dGeom.radioRows, ...dGeom.footerButtons];
      const minTargetPx = Math.min(...allTargets.map((t) => Math.min(t.width, t.height)));
      const comparisonReport = {
        ...sample,
        fonts: test.fonts,
        drawer: dGeom,
        drawerTargets: dTargets,
        footerReachable: footerReach,
        slotRequests: comparisonSlotRequests,
      };
      report.slotComparisonMatrix.push(comparisonReport);

      requireMetric(
        test.fonts.sourceSansLoadedCount > 0 && test.fonts.bodyFontFamily.includes('Source Sans 3'),
        'slotComparison ' + sample.name + ': Source Sans 3 font did not load',
      );
      requireMetric(
        dGeom.scroller.scrollWidth <= dGeom.scroller.clientWidth + 1
          && dGeom.formOverflow.scrollWidth <= dGeom.formOverflow.clientWidth + 1
          && dGeom.slotComparison !== null
          && !dGeom.slotComparison.overflow,
        'slotComparison ' + sample.name + ': drawer or comparison horizontal overflow',
      );
      requireMetric(dGeom.nestedPermanentCards === 0, 'slotComparison ' + sample.name + ': nested permanent cards');
      requireMetric(
        dGeom.slotComparison !== null
          && dGeom.slotComparison.paddingZero
          && dGeom.slotComparison.borderZero
          && dGeom.slotComparison.backgroundTransparent
          && dGeom.slotComparison.headingCount === 0
          && dGeom.slotComparison.statusRegionMounted
          && dGeom.slotComparison.noRedundantReadyLabel
          && dGeom.slotComparison.anchorText.startsWith('En erken uygun saat önerisi (aynı başlangıç:')
          && dGeom.slotComparison.statusText.includes('en erken öneri')
          && dGeom.slotComparison.currentSlotDateTime === '2026-11-28T13:30:00.000Z'
          && dGeom.slotComparison.currentSlotText.includes('16:30–17:30'),
        'slotComparison ' + sample.name + ': flattened layout / heading / label / JOB-011 / status gate failed',
      );
      requireMetric(
        footerReach.hitTargetOk && footerReach.inViewport,
        'slotComparison ' + sample.name + ': drawer footer submit not reachable or obscured',
      );
      for (const t of allTargets) {
        requireMetric(t.width >= 44 && t.height >= 44, 'slotComparison ' + sample.name + ': target below 44 CSS px: ' + t.label);
      }
      await comparison.scrollIntoViewIfNeeded();
      const screenshotName = `recovery-slot-comparison-${sample.name}-${sample.width}`;
      await capture(page, screenshotName);
      report.slotComparisonSnapChecks.push({
        mode: sample.name,
        width: sample.width,
        height: sample.height,
        textScale: sample.textScale ?? 100,
        dpr: sample.dpr ?? 1,
        motion: sample.motion ?? 'no-preference',
        snapTag:
          sample.name === 'small-mobile'
            ? '320'
            : sample.name === 'text-200'
              ? '200%'
              : sample.name,
        screenshot: `screenshots/${screenshotName}.png`,
        sourceSansLoaded: test.fonts.sourceSansLoadedCount > 0,
        overflow:
          dGeom.scroller.scrollWidth > dGeom.scroller.clientWidth + 1
          || dGeom.formOverflow.scrollWidth > dGeom.formOverflow.clientWidth + 1
          || Boolean(dGeom.slotComparison?.overflow),
        minTargetPx: Math.round(minTargetPx * 100) / 100,
        flattenedNoCard: Boolean(
          dGeom.slotComparison?.paddingZero
            && dGeom.slotComparison?.borderZero
            && dGeom.slotComparison?.backgroundTransparent,
        ),
        noDuplicateHeading: dGeom.slotComparison?.headingCount === 0,
        statusRegionMounted: Boolean(dGeom.slotComparison?.statusRegionMounted),
      });
      requireMetric(test.errors.length === 0, 'slotComparison ' + sample.name + ': ' + test.errors.join(', '));
      requireMetric(test.unexpected.length === 0, 'slotComparison ' + sample.name + ': ' + test.unexpected.join(', '));
      await context.close();
    }

    // 2d. RESCUE-004/D3B (JOB-015) management risk presentation. Opt-in until
    // the D3B UI lands: final integration maps the proposed semantic attributes
    // to the shipped UI and runs this exact source with CONNECTED_VISUAL_D3B=1.
    if (d3bEnabled) {
      const d3bCases = buildD3BRiskCases();
      const caseById = (id) => d3bCases.cases.find((entry) => entry.id === id);

      // 2d-1. Independent real AppShell levels. WATCH/HIGH/CRITICAL carry a
      // recovery branch and are read inside the real drawer; NORMAL and UNKNOWN
      // have no offer/request branch and must still expose the management risk
      // instead of being silently dropped. NOT_APPLICABLE has no panel.
      for (const level of ['NORMAL', 'WATCH', 'HIGH', 'CRITICAL', 'UNKNOWN']) {
        const entry = caseById(level);
        for (const sample of [
          { name: 'phone', width: 390, height: 844 },
          { name: 'desktop', width: 1440, height: 900 },
        ]) {
          const drawerLevel = ['WATCH', 'HIGH', 'CRITICAL'].includes(level);
          const test = await openCase(browser, url, {
            ...sample,
            jobOverride: entry.job,
            expectRecovery: drawerLevel,
          });
          const detail = test.page.locator('[data-job-detail="true"]');
          let scope = detail;
          if (drawerLevel) {
            scope = await openDrawer(test.page);
          } else {
            // NORMAL and UNKNOWN are risk-only jobs: readable panel, no
            // decision action and no drawer.
            assert.equal(
              await detail.locator('[data-manager-recovery-trigger="true"]').count(),
              0,
              `levels ${level} ${sample.name}: risk-only job mounted a decision trigger`,
            );
          }
          await scope.locator(D3B_SELECTORS.level).waitFor();
          const dom = await recoveryRiskDom(scope);
          assertD3BRiskDom(dom, {
            level,
            reasonCodes: entry.expectedReasons,
            nextEvaluationAt: entry.risk.nextEvaluationAt,
            sourceIds:
              level === 'HIGH'
                ? { SCHEDULE: jobId, OFFER: offerId, CHANGE_REQUEST: requestId }
                : level === 'CRITICAL'
                  ? { SCHEDULE: jobId, OFFER: offerId }
                  : level === 'WATCH'
                    ? { OFFER: offerId }
                    : undefined,
          }, `levels ${level} ${sample.name}`);
          const levelBox = await scope.locator(D3B_SELECTORS.level).first().boundingBox();
          requireMetric(
            levelBox !== null && levelBox.x >= -1 && levelBox.x + levelBox.width <= sample.width + 1,
            `levels ${level} ${sample.name}: risk level outside the viewport`,
          );
          const screenshot = `recovery-risk-level-${level.toLowerCase()}-${sample.width}`;
          await capture(test.page, screenshot);
          report.d3b.levels.push({
            level,
            sample: sample.name,
            width: sample.width,
            surface: drawerLevel ? 'drawer' : 'detail',
            dom,
            screenshot: `screenshots/${screenshot}.png`,
          });
          requireMetric(test.errors.length === 0, `levels ${level} ${sample.name}: ` + test.errors.join(', '));
          requireMetric(test.unexpected.length === 0, `levels ${level} ${sample.name}: ` + test.unexpected.join(', '));
          assert.equal(test.mutations.length, 0, `levels ${level} ${sample.name}: hidden mutation`);
          await test.context.close();
        }
      }

      // 2d-2. NOT_APPLICABLE must not invent a risk panel.
      {
        const entry = caseById('NOT_APPLICABLE');
        const test = await openCase(browser, url, {
          width: 390,
          height: 844,
          jobOverride: entry.job,
          expectRecovery: false,
        });
        const detail = test.page.locator('[data-job-detail="true"]');
        assert.equal(await detail.locator(D3B_SELECTORS.level).count(), 0);
        assert.equal(await detail.locator(D3B_SELECTORS.state).count(), 0);
        assert.equal(await detail.locator('[data-manager-recovery="true"]').count(), 0);
        assert.equal(await detail.locator('[data-manager-recovery-trigger="true"]').count(), 0);
        await capture(test.page, 'recovery-risk-not-applicable-390');
        report.d3b.levels.push({
          level: 'NOT_APPLICABLE',
          sample: 'phone',
          width: 390,
          surface: 'none',
          screenshot: 'screenshots/recovery-risk-not-applicable-390.png',
        });
        requireMetric(test.errors.length === 0, 'notApplicable: ' + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, 'notApplicable: ' + test.unexpected.join(', '));
        assert.equal(test.mutations.length, 0, 'notApplicable: hidden mutation');
        await test.context.close();
      }

      // 2d-2b. Two independent reasons with distinct canonical identities are
      // both retained and readable on the detail surface.
      {
        const entry = caseById('COEXISTING');
        const test = await openCase(browser, url, {
          width: 390,
          height: 844,
          jobOverride: entry.job,
        });
        const detail = test.page.locator('[data-job-detail="true"]');
        assert.equal(await detail.locator('[data-manager-recovery-trigger="true"]').count(), 1);
        await detail.locator(D3B_SELECTORS.level).waitFor();
        const dom = await recoveryRiskDom(detail);
        assertD3BRiskDom(dom, {
          level: 'WATCH',
          reasonCodes: ['OFFER_DECLINED', 'OPEN_CHANGE_REQUEST'],
          nextEvaluationAt: entry.risk.nextEvaluationAt,
          sourceIds: { OFFER: offerId, CHANGE_REQUEST: requestId },
        }, 'coexisting reasons');
        await capture(test.page, 'recovery-risk-coexisting-reasons-390');
        report.d3b.coexisting = {
          level: 'WATCH',
          dom,
          screenshot: 'screenshots/recovery-risk-coexisting-reasons-390.png',
        };
        requireMetric(test.errors.length === 0, 'coexisting: ' + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, 'coexisting: ' + test.unexpected.join(', '));
        assert.equal(test.mutations.length, 0, 'coexisting: hidden mutation');
        await test.context.close();
      }

      // 2d-3. Legacy bundle without recoveryRisk: never NORMAL, never a
      // fabricated level. The manual refresh path stays available.
      {
        const test = await openCase(browser, url, {
          width: 390,
          height: 844,
          jobOverride: d3bCases.legacyDetail,
        });
        const drawer = await openDrawer(test.page);
        assert.equal(await drawer.locator(D3B_SELECTORS.level).count(), 0);
        const legacyState = drawer.locator(D3B_SELECTORS.state);
        if (await legacyState.count()) {
          const state = await legacyState.first().getAttribute('data-recovery-risk-state');
          assert.notEqual(state, 'current');
          assert.ok(['unknown', 'stale', 'error'].includes(state), `legacy state ${state}`);
        }
        await capture(test.page, 'recovery-risk-legacy-unknown-390');
        report.d3b.legacy = {
          hasLevel: false,
          state: (await legacyState.count())
            ? await legacyState.first().getAttribute('data-recovery-risk-state')
            : null,
          screenshot: 'screenshots/recovery-risk-legacy-unknown-390.png',
        };
        requireMetric(test.errors.length === 0, 'legacy: ' + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, 'legacy: ' + test.unexpected.join(', '));
        assert.equal(test.mutations.length, 0, 'legacy: hidden mutation');
        await test.context.close();
      }

      // 2d-4. Management-only: a STAFF session never renders the risk surface
      // even if a leaked detail payload contained it.
      {
        const test = await openCase(browser, url, {
          width: 390,
          height: 844,
          jobOverride: caseById('HIGH').job,
          actor: { ...manager, id: staff.id, name: staff.name, role: 'STAFF', capabilities: {} },
          expectRecovery: false,
        });
        const detail = test.page.locator('[data-job-detail="true"]');
        assert.equal(await detail.locator('[data-manager-recovery="true"]').count(), 0);
        assert.equal(await detail.locator(D3B_SELECTORS.level).count(), 0);
        assert.equal(await detail.locator(D3B_SELECTORS.state).count(), 0);
        await capture(test.page, 'recovery-risk-staff-hidden-390');
        report.d3b.roleScope = {
          actorRole: 'STAFF',
          recoverySection: 0,
          riskLevel: 0,
          screenshot: 'screenshots/recovery-risk-staff-hidden-390.png',
        };
        requireMetric(test.errors.length === 0, 'staff: ' + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, 'staff: ' + test.unexpected.join(', '));
        assert.equal(test.mutations.length, 0, 'staff: hidden mutation');
        await test.context.close();
      }

      // 2d-5. New risk drawer geometry and captures across the full 7-mode
      // MF-11 matrix with verified coexisting offer + request risk.
      for (const sample of matrixSamples) {
        const test = await openCase(browser, url, { ...sample, jobOverride: caseById('HIGH').job });
        const { page, context } = test;
        const drawer = await openDrawer(page);
        await drawer.locator(D3B_SELECTORS.level).waitFor();
        const dom = await recoveryRiskDom(drawer);
        assertD3BRiskDom(dom, {
          level: 'HIGH',
          reasonCodes: [
            'APPOINTMENT_APPROACHING_UNRESOLVED',
            'OFFER_DECLINED',
            'OPEN_CHANGE_REQUEST',
          ],
          nextEvaluationAt: caseById('HIGH').risk.nextEvaluationAt,
          sourceIds: { SCHEDULE: jobId, OFFER: offerId, CHANGE_REQUEST: requestId },
        }, `riskDrawer ${sample.name}`);

        const dGeom = await drawerGeometry(page);
        const dTargets = await overlayTargets(drawer);
        const footerReach = await verifyFooterReachable(page);
        const allTargets = [...dTargets, ...dGeom.radioRows, ...dGeom.footerButtons];
        const minTargetPx = allTargets.length
          ? Math.min(...allTargets.map((t) => Math.min(t.width, t.height)))
          : 0;
        requireMetric(
          dGeom.scroller.scrollWidth <= dGeom.scroller.clientWidth + 1
            && dGeom.formOverflow.scrollWidth <= dGeom.formOverflow.clientWidth + 1,
          `riskDrawer ${sample.name}: drawer horizontal overflow`,
        );
        for (const reason of dom.reasons) {
          requireMetric(
            reason.width <= dGeom.scroller.clientWidth + 1,
            `riskDrawer ${sample.name}: ${reason.code} reason row overflows`,
          );
        }
        requireMetric(
          footerReach.hitTargetOk && footerReach.inViewport,
          `riskDrawer ${sample.name}: drawer footer submit not reachable or obscured`,
        );
        for (const t of allTargets) {
          requireMetric(t.width >= 44 && t.height >= 44, `riskDrawer ${sample.name}: target below 44 CSS px: ` + t.label);
        }
        // Footer reach, target sizes and geometry were measured above. Only
        // then scroll the drawer to the first retained reason so the 320px and
        // 200% captures picture the risk itself instead of the drawer top.
        const riskAnchor = (await drawer.locator(D3B_SELECTORS.reason).count())
          ? drawer.locator(D3B_SELECTORS.reason).first()
          : drawer.locator(D3B_SELECTORS.level).first();
        await riskAnchor.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
        const screenshot = `recovery-risk-${sample.name}-${sample.width}`;
        await capture(page, screenshot);
        report.d3b.matrix.push({
          ...sample,
          drawer: dGeom,
          drawerTargets: dTargets,
          footerReachable: footerReach,
          risk: dom,
          minTargetPx: Math.round(minTargetPx * 100) / 100,
          screenshot: `screenshots/${screenshot}.png`,
        });
        requireMetric(test.errors.length === 0, `riskDrawer ${sample.name}: ` + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, `riskDrawer ${sample.name}: ` + test.unexpected.join(', '));
        assert.equal(test.mutations.length, 0, `riskDrawer ${sample.name}: hidden mutation`);
        await context.close();
      }

      // 2d-6. Timed one-shot refresh at the server boundary fails once, marks
      // the risk stale/error, then the existing manual refresh path settles the
      // new server reason set without losing the selected decision or field and
      // without any mutation. No polling before, between or after the refresh.
      {
        const refreshCase = buildD3BRefreshCase();
        const test = await openCase(browser, url, {
          width: 390,
          height: 844,
          jobOverride: refreshCase.initialJob,
          browserClock: refreshCase.initialEvaluatedAt,
        });
        const { page, context } = test;
        const drawer = await openDrawer(page);
        await drawer.locator(D3B_SELECTORS.level).waitFor();
        await drawer.locator('[data-recovery-decision="REASSIGN_KEEP_TIME"]').click();
        const fields = drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]');
        const person = fields.getByRole('combobox', { name: 'Yeni sorumlu personel' });
        await person.selectOption(successor.id);
        const decisionBefore = await drawer
          .locator('input[type="radio"][name="manager-recovery-decision"]:checked')
          .inputValue();
        assert.equal(decisionBefore, 'REASSIGN_KEEP_TIME');
        const requestsBeforeRefresh = test.jobDetailRequests.length;
        // The one-shot failure must belong to the timed boundary attempt, not
        // to an arbitrary ordinal, so arm it after the drawer is settled.
        test.armJobDetailFailure(refreshCase.updatedJob);
        await assertNoPollingStorm(page, test.jobDetailRequests, 1200);

        await waitForRiskState(page, ['stale', 'error']);
        const autoAttempts = test.jobDetailRequests.length - requestsBeforeRefresh;
        assert.equal(autoAttempts, 1, 'expected exactly one bounded boundary refresh attempt');
        const staleDom = await recoveryRiskDom(drawer);
        assert.equal(staleDom.level, 'HIGH');
        assert.notEqual(staleDom.state, 'current');
        assert.ok(['stale', 'error'].includes(staleDom.state));
        assert.ok(staleDom.manualRefreshCount >= 1, 'stale risk must expose the manual refresh path');
        const staleRefreshBox = await drawer
          .locator('[data-recovery-timing-refresh]')
          .first()
          .boundingBox();
        requireMetric(
          staleRefreshBox !== null
            && staleRefreshBox.width >= 44
            && staleRefreshBox.height >= 44,
          'refresh stale: canonical refresh target below 44 CSS px',
        );
        await capture(page, 'recovery-risk-refresh-stale-390');
        await assertNoPollingStorm(page, test.jobDetailRequests, 1200);

        test.armJobDetailGate();
        await drawer.locator('[data-recovery-timing-refresh]').first().click();
        await drawer.locator('[data-recovery-canonical-state="pending"]').waitFor();
        await capture(page, 'recovery-risk-refresh-pending-390');
        test.releaseJobDetail();
        await page.waitForFunction(
          ({ levelSelector, stateSelector, reasonSelector }) => {
            const level = document.querySelector(levelSelector);
            const state = document.querySelector(stateSelector);
            return level?.getAttribute('data-recovery-risk-level') === 'HIGH'
              && state?.getAttribute('data-recovery-risk-state') === 'current'
              && document.querySelector(reasonSelector) !== null;
          },
          {
            levelSelector: D3B_SELECTORS.level,
            stateSelector: D3B_SELECTORS.state,
            reasonSelector:
              '[data-recovery-risk-reason="APPOINTMENT_START_REACHED_REQUEST_OPEN"]',
          },
          { timeout: 20_000 },
        );
        const refreshedDom = await recoveryRiskDom(drawer);
        assertD3BRiskDom(refreshedDom, {
          level: 'HIGH',
          state: 'current',
          reasonCodes: [
            'APPOINTMENT_START_REACHED_REQUEST_OPEN',
            'OFFER_DECLINED',
            'OPEN_CHANGE_REQUEST',
          ],
          nextEvaluationAt: refreshCase.updatedRisk.nextEvaluationAt,
          sourceIds: { SCHEDULE: jobId, OFFER: offerId, CHANGE_REQUEST: requestId },
        }, 'refresh current');
        assert.equal(
          await drawer.locator('input[type="radio"][name="manager-recovery-decision"]:checked').inputValue(),
          decisionBefore,
          'server risk refresh must preserve the selected decision',
        );
        assert.equal(await person.inputValue(), successor.id, 'server risk refresh must preserve the chosen successor');
        assert.equal(test.mutations.length, 0, 'risk refresh must not mutate');
        await capture(page, 'recovery-risk-refresh-current-390');
        await drawer.locator('[data-recovery-fields="REASSIGN_KEEP_TIME"]').scrollIntoViewIfNeeded();
        await capture(page, 'recovery-risk-refresh-selected-field-390');
        await assertNoPollingStorm(page, test.jobDetailRequests, 1200);
        report.d3b.refresh = {
          initialEvaluatedAt: refreshCase.initialEvaluatedAt,
          initialNextEvaluationAt: refreshCase.nextEvaluationAt,
          refreshedEvaluatedAt: refreshCase.updatedRisk.evaluatedAt,
          refreshedNextEvaluationAt: refreshCase.updatedRisk.nextEvaluationAt,
          autoAttempts,
          staleState: staleDom.state,
          manualRetryState: refreshedDom.state,
          selectedDecisionPreserved: decisionBefore,
          selectedFieldPreserved: successor.id,
          mutations: test.mutations.length,
          jobDetailCalls: test.jobDetailRequests.map((entry) => ({
            call: entry.call,
            status: entry.status ?? 200,
            evaluatedAt: entry.evaluatedAt,
            riskLevel: entry.riskLevel,
          })),
          screenshots: [
            'screenshots/recovery-risk-refresh-stale-390.png',
            'screenshots/recovery-risk-refresh-pending-390.png',
            'screenshots/recovery-risk-refresh-current-390.png',
            'screenshots/recovery-risk-refresh-selected-field-390.png',
          ],
        };
        requireMetric(test.errors.length === 0, 'refresh: ' + test.errors.join(', '));
        requireMetric(test.unexpected.length === 0, 'refresh: ' + test.unexpected.join(', '));
        await context.close();
      }
    }

    // 3. Conditional fields & full interactive flows
    report.interactions = await runDecisionInteractions(browser, url);
  }

  report.completed = true;
} finally {
  report.issues = issues;
  writeFileSync(resolve(evidence, 'measurements.json'), JSON.stringify(report, null, 2) + '\n');
  if (!baseline) {
    const comparison = buildComparisonVsA(report);
    if (comparison) {
      writeFileSync(resolve(evidence, 'comparison-vs-a.json'), JSON.stringify(comparison, null, 2) + '\n');
    }
  }
  await browser?.close();
  await vite.close();
}

assert.deepEqual(issues, []);
