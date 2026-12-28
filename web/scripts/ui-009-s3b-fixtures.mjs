/**
 * UI-009 S3-B deterministic synthetic fixtures and fail-closed API router.
 *
 * All identities, clinics, contacts and products are fictional Turkish B2B
 * medical/dental records with example.test addresses.
 */

export const FIXED_CLOCK = '2026-11-05T06:00:00.000Z';
export const ORG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

export const DEFAULT_CAPABILITIES = Object.freeze({
  overviewDashboard: true,
  calendar: true,
  messaging: true,
  backup: true,
  duplicateCustomerComparison: true,
});

const STAMP = '2026-11-04T09:00:00.000Z';
const EVALUATION_AT = FIXED_CLOCK;

export const USER_IDS = Object.freeze({
  ADMIN: '11111111-1111-4111-8111-111111111101',
  MANAGER: '22222222-2222-4222-8222-222222222202',
  STAFF: '33333333-3333-4333-8333-333333333303',
  OTHER_STAFF: '44444444-4444-4444-8444-444444444404',
  INACTIVE_STAFF: '55555555-5555-4555-8555-555555555505',
});

const SUPPORT_INFO = Object.freeze({
  displayLabel: 'OPNEX Destek',
  email: 'destek@example.test',
  helpUrl: null,
});

export const USERS = Object.freeze({
  ADMIN: Object.freeze({
    id: USER_IDS.ADMIN,
    organizationId: ORG_ID,
    name: 'Selin Aksoy',
    email: 'selin.aksoy@example.test',
    role: 'ADMIN',
    mustChangePassword: false,
    isActive: true,
    version: 1,
    capabilities: { ...DEFAULT_CAPABILITIES },
    support: SUPPORT_INFO,
  }),
  MANAGER: Object.freeze({
    id: USER_IDS.MANAGER,
    organizationId: ORG_ID,
    name: 'Deniz Demir',
    email: 'deniz.demir@example.test',
    role: 'MANAGER',
    mustChangePassword: false,
    isActive: true,
    version: 1,
    capabilities: { ...DEFAULT_CAPABILITIES },
    support: SUPPORT_INFO,
  }),
  STAFF: Object.freeze({
    id: USER_IDS.STAFF,
    organizationId: ORG_ID,
    name: 'Ayşe Kaya',
    email: 'ayse.kaya@example.test',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: true,
    version: 1,
    capabilities: { ...DEFAULT_CAPABILITIES },
    support: SUPPORT_INFO,
  }),
});

export function buildUser(role, capabilityOverrides = {}) {
  const base = USERS[role];
  if (!base) throw new Error(`Unknown role: ${role}`);
  return {
    ...base,
    capabilities: { ...base.capabilities, ...capabilityOverrides },
    support: { ...base.support },
  };
}

const jobUuid = (n) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sourceUuid = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const customerUuid = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const contactUuid = (n) => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const AUDIT_ENTITY_IDS = Object.freeze({
  CUSTOMER_1: customerUuid(1),
  CUSTOMER_2: customerUuid(2),
  CUSTOMER_3: customerUuid(3),
  CONTACT_1: contactUuid(1),
  CONTACT_2: contactUuid(2),
  DUPLICATE_REVIEW_1: sourceUuid(801),
  CALENDAR_EVENT_1: sourceUuid(701),
  REMINDER_1: sourceUuid(702),
});

const CUSTOMERS = [
  { id: customerUuid(1), name: 'Anadolu Ağız ve Diş Sağlığı Polikliniği' },
  { id: customerUuid(2), name: 'Ege İmplant ve Protez Merkezi' },
  { id: customerUuid(3), name: 'Marmara Ortodonti Kliniği' },
];

const CONTACTS = [
  { id: contactUuid(1), name: 'Dr. Ece Aydın' },
  { id: contactUuid(2), name: 'Dt. Kemal Yıldız' },
];

const STAFF_ASSIGNEE = { id: USER_IDS.STAFF, name: USERS.STAFF.name };
const OTHER_ASSIGNEE = { id: USER_IDS.OTHER_STAFF, name: 'Emre Şahin' };

/**
 * 8 synthetic job cards:
 * - 7 assigned to STAFF (so STAFF sees >= 7 jobs covering all 5 types,
 *   WAITING_APPROVAL, REVISION_REQUESTED, overdue, and a very long title).
 * - 1 extra assigned to OTHER_STAFF (visible to ADMIN/MANAGER).
 */
export const POPULATED_JOBS = [
  {
    id: jobUuid(1),
    type: 'PRODUCT_DELIVERY',
    status: 'NEW',
    version: 1,
    title: 'Titanyum implant seti ve cerrahi frez teslimatı',
    priority: 'high',
    dueDate: '2026-11-06',
    scheduledAt: '2026-11-05T10:00:00.000Z',
    scheduledEndsAt: '2026-11-05T11:00:00.000Z',
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: null,
    customer: CUSTOMERS[0],
    contact: CONTACTS[0],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 3,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['ACCEPT_ASSIGNMENT', 'DECLINE_ASSIGNMENT', 'CANCEL'],
  },
  {
    id: jobUuid(2),
    type: 'GENERAL_TASK',
    status: 'ACCEPTED',
    version: 2,
    title: 'Klinik sterilizasyon cihazı yıllık bakım kontrolü',
    priority: 'normal',
    dueDate: '2026-11-05',
    scheduledAt: '2026-11-05T04:00:00.000Z',
    scheduledEndsAt: '2026-11-05T05:00:00.000Z',
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: null,
    customer: CUSTOMERS[1],
    contact: CONTACTS[1],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 0,
    overdueSince: '2026-11-05T04:00:00.000Z',
    latenessSeconds: 7200,
    allowedCommands: ['START', 'RELEASE_ASSIGNMENT', 'CANCEL'],
  },
  {
    id: jobUuid(3),
    type: 'SALES_MEETING',
    status: 'IN_PROGRESS',
    version: 3,
    title: 'Marmara Ortodonti Kliniği yıllık dijital tarayıcı ve implant sistemi yenileme görüşmesi ile çok aşamalı klinik eğitim planlaması — kapsamlı teknik sunum ve sözleşme değerlendirmesi',
    priority: 'urgent',
    dueDate: '2026-11-05',
    scheduledAt: '2026-11-05T08:30:00.000Z',
    scheduledEndsAt: '2026-11-05T09:30:00.000Z',
    engagementKind: 'CUSTOMER_VISIT',
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: null,
    customer: CUSTOMERS[2],
    contact: CONTACTS[0],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 0,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
  },
  {
    id: jobUuid(4),
    type: 'SALE',
    status: 'WAITING_APPROVAL',
    version: 4,
    title: 'ProSeal kollajen membran ve kemik grefti satış onayı',
    priority: 'high',
    dueDate: '2026-11-05',
    scheduledAt: '2026-11-04T13:00:00.000Z',
    scheduledEndsAt: '2026-11-04T14:00:00.000Z',
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: '2026-11-04T15:00:00.000Z',
    customer: CUSTOMERS[0],
    contact: CONTACTS[0],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 2,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['APPROVE', 'REQUEST_REVISION'],
  },
  {
    id: jobUuid(5),
    type: 'WEEKLY_REPORT',
    status: 'REVISION_REQUESTED',
    version: 5,
    title: 'Kasım 1. hafta İstanbul Anadolu saha ziyaret raporu',
    priority: 'normal',
    dueDate: '2026-11-05',
    scheduledAt: null,
    scheduledEndsAt: null,
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: '2026-11-04T17:00:00.000Z',
    customer: null,
    contact: null,
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 0,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['RESUME', 'SUBMIT_FOR_APPROVAL'],
  },
  {
    id: jobUuid(6),
    type: 'PRODUCT_DELIVERY',
    status: 'IN_PROGRESS',
    version: 2,
    title: 'Ölçü kaşığı ve aljinat sarf malzemesi teslimatı',
    priority: 'low',
    dueDate: '2026-11-07',
    scheduledAt: '2026-11-06T11:00:00.000Z',
    scheduledEndsAt: '2026-11-06T12:00:00.000Z',
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: null,
    customer: CUSTOMERS[1],
    contact: CONTACTS[1],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 1,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['SUBMIT_FOR_APPROVAL', 'CANCEL'],
  },
  {
    id: jobUuid(7),
    type: 'SALES_MEETING',
    status: 'WAITING_APPROVAL',
    version: 3,
    title: 'Endodontik mikromotor ürün demosu değerlendirmesi',
    priority: 'normal',
    dueDate: '2026-11-05',
    scheduledAt: '2026-11-04T10:00:00.000Z',
    scheduledEndsAt: '2026-11-04T11:00:00.000Z',
    engagementKind: 'PRODUCT_DEMO',
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: '2026-11-04T12:00:00.000Z',
    customer: CUSTOMERS[2],
    contact: CONTACTS[1],
    assignee: STAFF_ASSIGNEE,
    deliveryItemCount: 0,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['APPROVE', 'REQUEST_REVISION'],
  },
  {
    id: jobUuid(8),
    type: 'GENERAL_TASK',
    status: 'NEW',
    version: 1,
    title: 'Yeni klinik sözleşme evraklarının arşivlenmesi',
    priority: 'normal',
    dueDate: '2026-11-08',
    scheduledAt: '2026-11-07T09:00:00.000Z',
    scheduledEndsAt: '2026-11-07T10:00:00.000Z',
    engagementKind: null,
    createdAt: STAMP,
    updatedAt: STAMP,
    staffCompletedAt: null,
    customer: CUSTOMERS[0],
    contact: null,
    assignee: OTHER_ASSIGNEE,
    deliveryItemCount: 0,
    overdueSince: null,
    latenessSeconds: null,
    allowedCommands: ['ACCEPT_ASSIGNMENT', 'CANCEL'],
  },
];

function buildBoard(jobs) {
  const lanes = ['NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED'];
  const columns = Object.fromEntries(
    lanes.map((status) => {
      const matched = jobs.filter((job) => job.status === status);
      return [status, { items: matched.slice(0, 4), count: matched.length }];
    }),
  );
  return {
    columns,
    closedCounts: { COMPLETED: 2, CANCELLED: 1 },
  };
}

function buildEmptyBoard() {
  return {
    columns: {
      NEW: { items: [], count: 0 },
      ACCEPTED: { items: [], count: 0 },
      IN_PROGRESS: { items: [], count: 0 },
      WAITING_APPROVAL: { items: [], count: 0 },
      REVISION_REQUESTED: { items: [], count: 0 },
    },
    closedCounts: { COMPLETED: 0, CANCELLED: 0 },
  };
}

function filterJobs(jobs, searchParams) {
  let result = jobs;
  const type = searchParams.get('type');
  if (type) result = result.filter((job) => job.type === type);
  const status = searchParams.get('status');
  if (status && !['active', 'closed', 'all'].includes(status)) {
    result = result.filter((job) => job.status === status);
  }
  const priority = searchParams.get('priority');
  if (priority) result = result.filter((job) => job.priority === priority);
  const overdue = searchParams.get('overdue');
  if (overdue === 'true') result = result.filter((job) => Boolean(job.overdueSince));
  const q = searchParams.get('q')?.trim().toLowerCase();
  if (q) {
    result = result.filter((job) => (
      job.title.toLowerCase().includes(q)
      || (job.customer?.name.toLowerCase().includes(q) ?? false)
    ));
  }
  return result;
}

const INTERVENTION_ITEMS = [
  {
    jobCardId: jobUuid(101),
    jobPath: `/jobs/${jobUuid(101)}`,
    title: 'İmplant cerrahi seti acil klinik teslimatı',
    customer: CUSTOMERS[0],
    assignee: { id: USER_IDS.STAFF, name: USERS.STAFF.name, active: true },
    type: 'PRODUCT_DELIVERY',
    status: 'NEW',
    priority: 'high',
    scheduledAt: '2026-11-05T04:30:00.000Z',
    scheduledEndsAt: '2026-11-05T05:30:00.000Z',
    proposal: {
      offerId: sourceUuid(1),
      scheduledAt: '2026-11-06T10:00:00.000Z',
      scheduledEndsAt: '2026-11-06T11:00:00.000Z',
    },
    recoveryRisk: {
      policyVersion: 1,
      evaluatedAt: EVALUATION_AT,
      nextEvaluationAt: null,
      overallLevel: 'CRITICAL',
      reasons: [
        {
          code: 'APPOINTMENT_END_REACHED_UNACCEPTED',
          level: 'CRITICAL',
          source: 'SCHEDULE',
          sourceId: jobUuid(101),
          facts: {
            scheduledAt: '2026-11-05T04:30:00.000Z',
            scheduledEndsAt: '2026-11-05T05:30:00.000Z',
            boundaryAt: '2026-11-05T05:30:00.000Z',
          },
        },
      ],
    },
    decisionSinceAt: '2026-11-04T14:00:00.000Z',
    cases: [
      {
        kind: 'ASSIGNMENT_OFFER',
        sourceId: sourceUuid(1),
        decisionSinceAt: '2026-11-04T14:00:00.000Z',
        state: 'DECLINED',
        assigneeId: USER_IDS.STAFF,
        urgency: null,
        acceptanceDueAt: '2026-11-05T04:00:00.000Z',
        closeReason: 'SCHEDULE_CONFLICT',
      },
      {
        kind: 'CHANGE_REQUEST',
        sourceId: sourceUuid(101),
        decisionSinceAt: '2026-11-04T15:00:00.000Z',
        reasonCode: 'CUSTOMER_POSTPONED',
      },
    ],
  },
  {
    jobCardId: jobUuid(102),
    jobPath: `/jobs/${jobUuid(102)}`,
    title: 'Protez numunesi ve ölçü materyali teslimatı',
    customer: CUSTOMERS[1],
    assignee: { id: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, active: true },
    type: 'PRODUCT_DELIVERY',
    status: 'ACCEPTED',
    priority: 'normal',
    scheduledAt: '2026-11-05T06:30:00.000Z',
    scheduledEndsAt: '2026-11-05T07:30:00.000Z',
    proposal: null,
    recoveryRisk: {
      policyVersion: 1,
      evaluatedAt: EVALUATION_AT,
      nextEvaluationAt: null,
      overallLevel: 'HIGH',
      reasons: [
        {
          code: 'APPOINTMENT_APPROACHING_UNRESOLVED',
          level: 'HIGH',
          source: 'SCHEDULE',
          sourceId: jobUuid(102),
          facts: {
            scheduledAt: '2026-11-05T06:30:00.000Z',
            scheduledEndsAt: '2026-11-05T07:30:00.000Z',
            boundaryAt: '2026-11-05T06:30:00.000Z',
          },
        },
      ],
    },
    decisionSinceAt: '2026-11-04T16:00:00.000Z',
    cases: [
      {
        kind: 'CHANGE_REQUEST',
        sourceId: sourceUuid(102),
        decisionSinceAt: '2026-11-04T16:00:00.000Z',
        reasonCode: 'CUSTOMER_ABSENT',
      },
    ],
  },
  {
    jobCardId: jobUuid(103),
    jobPath: `/jobs/${jobUuid(103)}`,
    title: 'Ortodontik braket demo ziyareti',
    customer: CUSTOMERS[2],
    assignee: { id: USER_IDS.STAFF, name: USERS.STAFF.name, active: true },
    type: 'SALES_MEETING',
    status: 'NEW',
    priority: 'normal',
    scheduledAt: '2026-11-05T05:00:00.000Z',
    scheduledEndsAt: '2026-11-05T06:00:00.000Z',
    proposal: null,
    recoveryRisk: {
      policyVersion: 1,
      evaluatedAt: EVALUATION_AT,
      nextEvaluationAt: null,
      overallLevel: 'NOT_APPLICABLE',
      reasons: [],
    },
    decisionSinceAt: '2026-11-05T05:00:00.000Z',
    cases: [
      {
        kind: 'UNACCEPTED_PAST_START',
        sourceId: jobUuid(103),
        decisionSinceAt: '2026-11-05T05:00:00.000Z',
      },
    ],
  },
];

const INTERVENTION_TRACKING_ITEMS = [
  {
    jobCardId: jobUuid(201),
    jobType: 'PRODUCT_DELIVERY',
    title: 'İmplant bağlantı parçalarının teslimatı',
    priority: 'normal',
    customer: CUSTOMERS[0],
    assignee: { id: USER_IDS.STAFF, name: USERS.STAFF.name, active: true },
    scheduledAt: '2026-11-05T10:00:00.000Z',
    scheduledEndsAt: '2026-11-05T11:00:00.000Z',
    offer: {
      id: sourceUuid(201),
      openedAt: '2026-11-05T05:55:00.000Z',
      openedReason: 'REASSIGN',
      openedByUserId: USER_IDS.MANAGER,
      acceptanceDueAt: '2026-11-05T08:10:00.000Z',
    },
    recovery: {
      sources: [
        { kind: 'OFFER', role: 'INTERVENED', id: sourceUuid(211), state: 'DECLINED' },
        { kind: 'CHANGE_REQUEST', role: 'CONTEXT', id: sourceUuid(212), resolution: null },
      ],
      continuesOfferId: null,
    },
  },
  {
    jobCardId: jobUuid(202),
    jobType: 'SALES_MEETING',
    title: 'Dijital tarayıcı klinik tanıtım randevusu',
    priority: 'high',
    customer: CUSTOMERS[1],
    assignee: { id: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, active: true },
    scheduledAt: '2026-11-05T12:00:00.000Z',
    scheduledEndsAt: '2026-11-05T13:00:00.000Z',
    offer: {
      id: sourceUuid(202),
      openedAt: '2026-11-05T05:50:00.000Z',
      openedReason: 'RESCHEDULE',
      openedByUserId: USER_IDS.ADMIN,
      acceptanceDueAt: '2026-11-05T08:30:00.000Z',
    },
    recovery: {
      sources: [
        {
          kind: 'UNACCEPTED_PAST_START',
          role: 'INTERVENED',
          jobVersion: 1,
          previousScheduledAt: '2026-11-05T05:00:00.000Z',
        },
      ],
      continuesOfferId: sourceUuid(213),
    },
  },
];

const INTERVENTION_HISTORY_EPISODES = [
  {
    sourceKind: 'ASSIGNMENT_OFFER',
    sourceId: sourceUuid(301),
    jobCardId: jobUuid(101),
    jobType: 'PRODUCT_DELIVERY',
    eventAt: '2026-11-04T14:00:00.000Z',
    sourceCaseAt: '2026-11-04T12:00:00.000Z',
    physicalClosedAt: '2026-11-04T14:00:00.000Z',
    closedByUserId: USER_IDS.STAFF,
    outcomeCode: 'OFFER_DECLINED',
    managerResolution: {
      kind: 'PROPOSAL_ACCEPTED',
      at: '2026-11-04T15:00:00.000Z',
      actorUserId: USER_IDS.MANAGER,
      successorOfferId: null,
    },
    offer: {
      openedAt: '2026-11-04T12:00:00.000Z',
      openedByUserId: USER_IDS.MANAGER,
      closeReason: 'SCHEDULE_CONFLICT',
    },
    currentContext: {
      jobTitle: 'İmplant cerrahi seti acil klinik teslimatı',
      customer: { ...CUSTOMERS[0], status: 'active' },
      offerAssignee: { id: USER_IDS.STAFF, name: USERS.STAFF.name, active: true },
      closedBy: { id: USER_IDS.STAFF, name: USERS.STAFF.name, active: true },
      resolutionActor: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name, active: true },
      linkedJobAvailable: false,
    },
  },
  {
    sourceKind: 'CHANGE_REQUEST',
    sourceId: sourceUuid(302),
    jobCardId: jobUuid(102),
    jobType: 'PRODUCT_DELIVERY',
    eventAt: '2026-11-04T13:00:00.000Z',
    sourceCaseAt: '2026-11-04T09:00:00.000Z',
    physicalClosedAt: '2026-11-04T13:00:00.000Z',
    closedByUserId: USER_IDS.MANAGER,
    outcomeCode: 'REQUEST_ACKNOWLEDGED',
    managerResolution: {
      kind: 'ACKNOWLEDGED_ONLY',
      at: '2026-11-04T13:00:00.000Z',
      actorUserId: USER_IDS.MANAGER,
      successorOfferId: null,
    },
    request: {
      reasonCode: 'CUSTOMER_POSTPONED',
      linkedJobCardId: null,
    },
    currentContext: {
      jobTitle: 'Protez numunesi ve ölçü materyali teslimatı',
      customer: { ...CUSTOMERS[1], status: 'active' },
      offerAssignee: null,
      closedBy: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name, active: true },
      resolutionActor: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name, active: true },
      linkedJobAvailable: false,
    },
  },
];

function pageOf(items, searchParams, defaultLimit = 25) {
  const limit = Number(searchParams.get('limit') ?? defaultLimit);
  const offset = Number(searchParams.get('offset') ?? 0);
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
  };
}

function buildR22AllowedCommands(role, type, status) {
  if (status === 'COMPLETED' || status === 'CANCELLED' || status === 'INVALIDATED') {
    return [];
  }
  let commands = [];
  if (status === 'NEW') {
    commands = role === 'STAFF' ? ['ACCEPT_ASSIGNMENT', 'CANCEL'] : ['CANCEL'];
  } else if (status === 'ACCEPTED') {
    commands = role === 'STAFF'
      ? ['START', ...(type === 'SALE' ? ['SUBMIT_FOR_APPROVAL'] : []), 'CANCEL']
      : ['CANCEL'];
  } else if (status === 'IN_PROGRESS') {
    commands = ['SUBMIT_FOR_APPROVAL', 'CANCEL'];
  } else if (status === 'REVISION_REQUESTED') {
    commands = ['RESUME', 'CANCEL'];
  } else if (status === 'WAITING_APPROVAL') {
    commands = role === 'STAFF'
      ? ['WITHDRAW_FROM_APPROVAL', 'CANCEL']
      : ['APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL'];
  }
  if (role === 'STAFF' && type === 'WEEKLY_REPORT') {
    commands = commands.filter((cmd) => cmd !== 'CANCEL');
  }
  return commands;
}

function buildR22AllowedActions(role, type, status, allowedCommands) {
  const actions = [];
  const terminal = status === 'COMPLETED' || status === 'CANCELLED' || status === 'INVALIDATED';
  if (!terminal && status !== 'WAITING_APPROVAL') {
    actions.push('EDIT_JOB_FIELDS');
  }
  if (type === 'SALES_MEETING') {
    if (status === 'WAITING_APPROVAL' && allowedCommands.includes('WITHDRAW_FROM_APPROVAL')) {
      actions.push('WITHDRAW_AND_EDIT_JOB_FIELDS');
    }
    if (!['NEW', 'ACCEPTED'].includes(status)) {
      actions.push('VIEW_MEETING_RESULT');
    }
    if (status === 'IN_PROGRESS' || status === 'REVISION_REQUESTED') {
      actions.push('EDIT_MEETING_RESULT');
    }
  }
  actions.push('VIEW_NOTES');
  if (status !== 'INVALIDATED' && (role !== 'STAFF' || ['NEW', 'ACCEPTED', 'IN_PROGRESS', 'REVISION_REQUESTED'].includes(status))) {
    actions.push('ADD_NOTE');
  }
  if (type === 'PRODUCT_DELIVERY' && !terminal && (status === 'IN_PROGRESS' || status === 'REVISION_REQUESTED')) {
    actions.push('EDIT_DELIVERY_ACTUAL_TIME');
  }
  if (role === 'STAFF' && !terminal) {
    actions.push('REQUEST_CHANGE');
  }
  return actions;
}

function buildR22Lifecycle(status) {
  const accepted = status !== 'NEW';
  const started = !['NEW', 'ACCEPTED'].includes(status);
  const submitted = status === 'WAITING_APPROVAL' || status === 'REVISION_REQUESTED' || status === 'COMPLETED';
  const revised = status === 'REVISION_REQUESTED';
  const completed = status === 'COMPLETED';
  return {
    createdAt: '2026-11-03T08:00:00.000Z',
    acceptedAt: accepted ? '2026-11-03T09:15:00.000Z' : null,
    acceptedBy: accepted ? STAFF_ASSIGNEE : null,
    startedAt: started ? '2026-11-04T09:30:00.000Z' : null,
    submittedAt: submitted ? '2026-11-04T16:10:00.000Z' : null,
    submittedBy: submitted ? STAFF_ASSIGNEE : null,
    submissionNote: submitted ? 'Klinik kontrol ve evrak doğrulaması tamamlandı.' : null,
    approvedAt: completed ? '2026-11-05T05:30:00.000Z' : null,
    approvedBy: completed ? { id: USER_IDS.MANAGER, name: USERS.MANAGER.name } : null,
    approvalNote: completed ? 'Kayıt eksiksiz, onaylandı.' : null,
    revisionRequestedAt: revised ? '2026-11-04T17:20:00.000Z' : null,
    revisionRequestedBy: revised ? { id: USER_IDS.MANAGER, name: USERS.MANAGER.name } : null,
    revisionReason: revised ? 'Ürün seri/lot ve klinik teslim saati bilgisini netleştirin.' : null,
    cancelledAt: null,
    cancelledBy: null,
    cancelReason: null,
    cancelledFromStatus: null,
    followUpCycleEndReason: null,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    invalidatedFromStatus: null,
  };
}

function buildR22Readiness(type) {
  const codesByType = {
    PRODUCT_DELIVERY: ['DELIVERY_ITEM_PRESENT', 'DELIVERY_ITEMS_VALID', 'CUSTOMER_ELIGIBLE', 'ASSIGNEE_ELIGIBLE'],
    GENERAL_TASK: ['TASK_TITLE_VALID', 'ASSIGNEE_ELIGIBLE'],
    SALES_MEETING: ['MEETING_TIME_VALID', 'MEETING_OUTCOME_VALID', 'MEETING_SUMMARY_PRESENT', 'FOLLOW_UP_TIME_VALID', 'CUSTOMER_ELIGIBLE', 'ASSIGNEE_ELIGIBLE'],
    SALE: ['SALE_TIME_VALID', 'SALE_ITEM_PRESENT', 'SALE_ITEMS_VALID', 'CUSTOMER_ELIGIBLE', 'ASSIGNEE_ELIGIBLE'],
    WEEKLY_REPORT: ['WEEKLY_REPORT_FOUND', 'WEEKLY_DRAFT_VALID', 'WEEKLY_ANSWERS_COMPLETE', 'WEEKLY_SOURCE_WORK_READY', 'ASSIGNEE_ELIGIBLE'],
  };
  return {
    evaluatedAt: EVALUATION_AT,
    ready: true,
    items: codesByType[type].map((code) => ({ code, state: 'met' })),
  };
}

const R22_JOB_SPECS = Object.freeze({
  [jobUuid(501)]: {
    type: 'PRODUCT_DELIVERY',
    title: 'Titanyum implant ve abutment seti klinik teslimatı',
    description: 'Anadolu Polikliniği cerrahi seansı öncesi steril implant ve demo frez setinin teslim edilmesi.',
    priority: 'high',
    dueDate: '2026-11-06',
    scheduledAt: '2026-11-05T04:30:00.000Z',
    scheduledEndsAt: '2026-11-05T05:30:00.000Z',
    engagementKind: null,
    customer: CUSTOMERS[0],
    contact: CONTACTS[0],
    version: 3,
  },
  [jobUuid(502)]: {
    type: 'GENERAL_TASK',
    title: 'Otoklav sterilizasyon cihazı periyodik kalibrasyon takibi',
    description: 'Ege İmplant Merkezi sterilizasyon ünitesi yıllık kalibrasyon sertifikası ve bakım tutanağı kontrolü.',
    priority: 'normal',
    dueDate: '2026-11-06',
    scheduledAt: '2026-11-05T04:00:00.000Z',
    scheduledEndsAt: '2026-11-05T05:00:00.000Z',
    engagementKind: null,
    customer: CUSTOMERS[1],
    contact: CONTACTS[1],
    version: 3,
  },
  [jobUuid(503)]: {
    type: 'SALES_MEETING',
    title: '3D ağız içi tarayıcı klinik demo ve teklif görüşmesi',
    description: 'Marmara Ortodonti Kliniği hekim ekibine dijital tarayıcı iş akışı sunumu ve yıllık sarf planlaması.',
    priority: 'high',
    dueDate: '2026-11-06',
    scheduledAt: '2026-11-05T04:00:00.000Z',
    scheduledEndsAt: '2026-11-05T05:00:00.000Z',
    engagementKind: 'PRODUCT_DEMO',
    customer: CUSTOMERS[2],
    contact: CONTACTS[0],
    version: 3,
  },
  [jobUuid(504)]: {
    type: 'SALE',
    title: 'ProSeal kollajen membran ve kemik grefti satışı',
    description: 'Anadolu Polikliniği implant cerrahisi için biyomateryal paket satışı.',
    priority: 'high',
    dueDate: '2026-11-06',
    scheduledAt: '2026-11-04T13:00:00.000Z',
    scheduledEndsAt: '2026-11-04T14:00:00.000Z',
    engagementKind: null,
    customer: CUSTOMERS[0],
    contact: CONTACTS[0],
    version: 3,
  },
  [jobUuid(505)]: {
    type: 'WEEKLY_REPORT',
    title: 'Kasım 1. hafta İstanbul Anadolu saha ziyaret raporu',
    description: 'Haftalık klinik ziyaretleri, bekleyen demo talepleri ve rakip ürün gözlemlerini özetleyin.',
    priority: 'normal',
    dueDate: '2026-11-06',
    scheduledAt: null,
    scheduledEndsAt: null,
    engagementKind: null,
    customer: null,
    contact: null,
    version: 3,
  },
});

const R22_STATE_TO_STATUS = Object.freeze({
  accepted: 'ACCEPTED',
  'accepted-unscheduled': 'ACCEPTED',
  'in-progress': 'IN_PROGRESS',
  'in-progress-empty-delivery': 'IN_PROGRESS',
  'in-progress-empty-meeting': 'IN_PROGRESS',
  'weekly-removable': 'IN_PROGRESS',
  'in-progress-empty-weekly': 'IN_PROGRESS',
  'waiting-approval': 'WAITING_APPROVAL',
  'waiting-approval-completeness': 'WAITING_APPROVAL',
  'revision-requested': 'REVISION_REQUESTED',
  'recovery-offer-proposal': 'NEW',
  completed: 'COMPLETED',
  'completed-delivery-attempt': 'COMPLETED',
});

const PAST_MEETING_FLAG_OFF = {
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
};

function buildRecoveryTimingFor(job, evaluatedAt = EVALUATION_AT) {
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

function buildR22JobCard(jobId, role, state) {
  const spec = R22_JOB_SPECS[jobId];
  if (!spec) return null;
  if (state === 'recovery-offer-proposal') {
    const recoveryOffer = {
      id: sourceUuid(601),
      state: 'DECLINED',
      openedAt: '2026-11-04T14:00:00.000Z',
      acceptanceDueAt: '2026-11-06T09:00:00.000Z',
      urgentReason: null,
      assignee: STAFF_ASSIGNEE,
      closedAt: '2026-11-04T15:00:00.000Z',
      closeReason: 'SCHEDULE_CONFLICT',
      closeText: 'Aynı saatte başka klinik teslimatım var.',
      suggestedSolution: 'RESCHEDULE_SELF',
      proposedScheduledAt: '2026-11-06T14:00:00.000Z',
      proposedScheduledEndsAt: '2026-11-06T15:00:00.000Z',
      proposalAcceptedAt: null,
    };
    const changeRequest = {
      id: sourceUuid(602),
      reasonCode: 'CUSTOMER_POSTPONED',
      reasonText: 'Klinik teslim saatini öğleden sonraya almak istiyor.',
      requestedAt: '2026-11-04T16:00:00.000Z',
      requestedBy: STAFF_ASSIGNEE,
    };
    const allowedCommands = buildR22AllowedCommands(role, spec.type, 'NEW');
    const allowedActions = [
      ...buildR22AllowedActions(role, spec.type, 'NEW', allowedCommands),
      ...(role === 'STAFF' ? [] : ['RESOLVE_CHANGE_REQUEST']),
    ];
    const recoveryJob = {
      id: jobId,
      organizationId: ORG_ID,
      organizationTimezone: 'Europe/Istanbul',
      type: spec.type,
      status: 'NEW',
      version: spec.version,
      title: spec.title,
      description: spec.description,
      customerId: spec.customer?.id ?? null,
      contactId: spec.contact?.id ?? null,
      assignedTo: USER_IDS.STAFF,
      createdBy: USER_IDS.MANAGER,
      priority: spec.priority,
      dueDate: spec.dueDate,
      scheduledAt: '2026-11-06T10:00:00.000Z',
      scheduledEndsAt: '2026-11-06T11:00:00.000Z',
      engagementKind: spec.engagementKind,
      invalidatedAt: null,
      invalidatedBy: null,
      invalidationReasonCode: null,
      assignee: STAFF_ASSIGNEE,
      customer: spec.customer,
      contact: spec.contact,
      workflowContext: {
        allowedCommands,
        allowedActions,
        startLocationCaptureEnabled: false,
        submitLocationCaptureEnabled: false,
        lifecycle: buildR22Lifecycle('NEW'),
        submissionReadiness: buildR22Readiness(spec.type),
      },
      followUpContext: null,
      followUpProposal: null,
      earlyStartAuthorization: null,
      submitLocationComparison: null,
      changeRequest,
      assignmentOffer: recoveryOffer,
      recoveryRisk: INTERVENTION_ITEMS[0].recoveryRisk,
      hasOpenOverdueIncident: false,
      correctionDueAt: null,
      ...PAST_MEETING_FLAG_OFF,
      ...(spec.type === 'SALE' ? { linkedDelivery: null, deliverySourceSaleId: null } : {}),
    };
    recoveryJob.recoveryTiming = buildRecoveryTimingFor(recoveryJob);
    return recoveryJob;
  }
  const status = R22_STATE_TO_STATUS[state] ?? 'IN_PROGRESS';
  const allowedCommands = buildR22AllowedCommands(role, spec.type, status);
  const allowedActions = buildR22AllowedActions(role, spec.type, status, allowedCommands);
  const unscheduled = state === 'accepted-unscheduled';
  return {
    id: jobId,
    organizationId: ORG_ID,
    organizationTimezone: 'Europe/Istanbul',
    type: spec.type,
    status,
    version: spec.version,
    title: spec.title,
    description: spec.description,
    customerId: spec.customer?.id ?? null,
    contactId: spec.contact?.id ?? null,
    assignedTo: USER_IDS.STAFF,
    createdBy: USER_IDS.MANAGER,
    priority: spec.priority,
    dueDate: spec.dueDate,
    scheduledAt: unscheduled ? null : spec.scheduledAt,
    scheduledEndsAt: unscheduled ? null : spec.scheduledEndsAt,
    engagementKind: spec.engagementKind,
    invalidatedAt: null,
    invalidatedBy: null,
    invalidationReasonCode: null,
    assignee: STAFF_ASSIGNEE,
    customer: spec.customer,
    contact: spec.contact,
    workflowContext: {
      allowedCommands,
      allowedActions,
      startLocationCaptureEnabled: false,
      submitLocationCaptureEnabled: false,
      lifecycle: buildR22Lifecycle(status),
      submissionReadiness: buildR22Readiness(spec.type),
    },
    followUpContext: null,
    followUpProposal: null,
    earlyStartAuthorization: null,
    submitLocationComparison: null,
    changeRequest: null,
    assignmentOffer: null,
    hasOpenOverdueIncident: false,
    correctionDueAt: null,
    ...PAST_MEETING_FLAG_OFF,
    ...(spec.type === 'SALE' ? { linkedDelivery: null, deliverySourceSaleId: null } : {}),
  };
}

function buildR22DeliveryItems(jobId, state) {
  return [
    {
      id: sourceUuid(511),
      organizationId: ORG_ID,
      jobCardId: jobId,
      productId: sourceUuid(611),
      deliveryPurpose: 'SALE',
      deliveredAt: state === 'in-progress-empty-delivery' ? null : '2026-11-04T11:30:00.000Z',
      quantity: 4,
      unit: 'adet',
      productNameSnapshot: 'Straumann BLT Titanyum İmplant 4.1x10mm',
      productSkuSnapshot: 'STR-BLT-4110',
      productModelSnapshot: 'BLT Roxolid SLActive',
      lotNo: 'LOT-2026-4110',
      serialNo: null,
      expiryDate: '2029-06-30',
      deliveryNote: 'Soğuk zincir dışı steril kutu teslim edildi.',
    },
    {
      id: sourceUuid(512),
      organizationId: ORG_ID,
      jobCardId: jobId,
      productId: sourceUuid(612),
      deliveryPurpose: 'SAMPLE',
      deliveredAt: '2026-11-04T11:35:00.000Z',
      quantity: 1,
      unit: 'set',
      productNameSnapshot: 'Cerrahi Frez ve Tork Anahtarı Demo Seti',
      productSkuSnapshot: 'FRZ-DEMO-02',
      productModelSnapshot: 'ProSurg Kit v2',
      lotNo: null,
      serialNo: 'SN-FRZ-8842',
      expiryDate: null,
      deliveryNote: 'Hafta sonu geri alınacak.',
    },
  ];
}

function buildR22MeetingDetails(jobId, spec, state) {
  if (state === 'in-progress-empty-meeting') {
    return {
      jobCardId: jobId,
      meetingAt: null,
      outcome: null,
      unsuccessfulReason: null,
      meetingSummary: null,
      nextFollowUpAt: null,
      metContactId: null,
      metContact: null,
      jobCardVersion: spec.version,
    };
  }
  return {
    jobCardId: jobId,
    meetingAt: '2026-11-04T10:30:00.000Z',
    outcome: 'FOLLOW_UP_REQUIRED',
    unsuccessfulReason: null,
    meetingSummary: 'Klinik hekimleri tarayıcı hızını beğendi; iki haftalık deneme ve fiyat teklifi talep edildi.',
    nextFollowUpAt: '2026-11-12T10:00:00.000Z',
    metContactId: spec.contact.id,
    metContact: { id: spec.contact.id, name: spec.contact.name, title: 'Başhekim' },
    jobCardVersion: spec.version,
  };
}

function buildR22SaleDetails(jobId, spec) {
  return {
    jobCardId: jobId,
    jobCardVersion: spec.version,
    soldAt: '2026-11-04T13:45:00.000Z',
    saleContact: { id: spec.contact.id, name: spec.contact.name, title: 'Başhekim' },
    sourceVisit: { kind: 'STANDALONE' },
    items: [
      {
        id: sourceUuid(521),
        productId: sourceUuid(621),
        name: 'ProSeal Kollajen Membran 20x30mm',
        sku: 'PRS-MEM-2030',
        brand: 'ProSeal',
        model: 'Resorbable',
        unit: 'kutu',
        quantity: '3',
      },
      {
        id: sourceUuid(522),
        productId: sourceUuid(622),
        name: 'BioOss Spongiosa Kemik Grefti 0.5g',
        sku: 'BIO-GRF-05',
        brand: 'Geistlich',
        model: '0.25-1mm',
        unit: 'flakon',
        quantity: '2',
      },
    ],
    linkedDelivery: null,
  };
}

function buildR22WeeklyReport(jobId, spec, state, role) {
  const status = R22_STATE_TO_STATUS[state] ?? 'IN_PROGRESS';
  const hasSubmission = status === 'WAITING_APPROVAL' || status === 'REVISION_REQUESTED';
  const emptyDraft = state === 'in-progress-empty-weekly';
  return {
    canRemove: state === 'weekly-removable' && role === 'ADMIN',
    removal: null,
    id: sourceUuid(531),
    organizationId: ORG_ID,
    staffUserId: USER_IDS.STAFF,
    jobCardId: jobId,
    periodStart: '2026-11-02',
    periodEnd: '2026-11-06',
    draft: emptyDraft
      ? {
          summary: null,
          blockers: null,
          nextWeekPlan: null,
          highlights: null,
          fieldObservations: null,
          supportNeeded: null,
        }
      : {
          summary: 'Anadolu yakasında 14 klinik ziyareti tamamlandı, 3 yeni implant seti teklifi açıldı.',
          blockers: 'Bazı kliniklerde yıl sonu bütçe onayı bekleniyor.',
          nextWeekPlan: 'Marmara Ortodonti ile dijital tarayıcı demo anlaşması sonuçlandırılacak.',
          highlights: null,
          fieldObservations: null,
          supportNeeded: null,
        },
    questions: [
      { key: 'q_competitor', prompt: 'Sahada en sık karşılaşılan rakip kampanya hangisi?' },
      { key: 'q_stock', prompt: 'Önümüzdeki hafta acil stok desteği gereken ürün var mı?' },
    ],
    answers: emptyDraft
      ? []
      : [
          { questionKey: 'q_competitor', answer: 'Yerli implant markalarının 6 aylık vade kampanyaları öne çıkıyor.' },
          { questionKey: 'q_stock', answer: 'BLT 4.1x10mm implant ve 20x30mm kollajen membran stoğu artırılmalı.' },
        ],
    version: 2,
    jobStatus: status,
    jobVersion: spec.version,
    dueDate: spec.dueDate,
    assignedTo: USER_IDS.STAFF,
    instructions: spec.description,
    liveSourceWork: [
      {
        jobCardId: jobUuid(501),
        type: 'PRODUCT_DELIVERY',
        title: 'Titanyum implant ve abutment seti klinik teslimatı',
        customerName: CUSTOMERS[0].name,
        staffCompletedAt: '2026-11-04T15:00:00.000Z',
        statusAtSnapshot: 'WAITING_APPROVAL',
      },
    ],
    submissionSummaries: hasSubmission
      ? [{ seqNo: 1, submittedAt: '2026-11-04T16:10:00.000Z', submittedBy: USERS.STAFF.name }]
      : [],
    createdAt: '2026-11-02T07:00:00.000Z',
    updatedAt: '2026-11-04T16:10:00.000Z',
  };
}

function buildR22WeeklySubmissions(jobId, spec, state) {
  const status = R22_STATE_TO_STATUS[state] ?? 'IN_PROGRESS';
  if (status !== 'WAITING_APPROVAL' && status !== 'REVISION_REQUESTED') return [];
  return [
    {
      id: sourceUuid(532),
      organizationId: ORG_ID,
      weeklyReportId: sourceUuid(531),
      jobCardId: jobId,
      seqNo: 1,
      submittedBy: USER_IDS.STAFF,
      submittedAt: '2026-11-04T16:10:00.000Z',
      periodStart: '2026-11-02',
      periodEnd: '2026-11-06',
      body: {
        summary: 'Anadolu yakasında 14 klinik ziyareti tamamlandı, 3 yeni implant seti teklifi açıldı.',
        blockers: 'Bazı kliniklerde yıl sonu bütçe onayı bekleniyor.',
        nextWeekPlan: 'Marmara Ortodonti ile dijital tarayıcı demo anlaşması sonuçlandırılacak.',
        highlights: null,
        fieldObservations: null,
        supportNeeded: null,
      },
      questions: [
        { key: 'q_competitor', prompt: 'Sahada en sık karşılaşılan rakip kampanya hangisi?' },
        { key: 'q_stock', prompt: 'Önümüzdeki hafta acil stok desteği gereken ürün var mı?' },
      ],
      answers: [
        { questionKey: 'q_competitor', answer: 'Yerli implant markalarının 6 aylık vade kampanyaları öne çıkıyor.' },
        { questionKey: 'q_stock', answer: 'BLT 4.1x10mm implant ve 20x30mm kollajen membran stoğu artırılmalı.' },
      ],
      sourceWork: [
        {
          jobCardId: jobUuid(501),
          type: 'PRODUCT_DELIVERY',
          title: 'Titanyum implant ve abutment seti klinik teslimatı',
          customerName: CUSTOMERS[0].name,
          staffCompletedAt: '2026-11-04T15:00:00.000Z',
          statusAtSnapshot: 'WAITING_APPROVAL',
        },
      ],
      jobVersion: spec.version,
      sourceActivityId: sourceUuid(533),
      createdAt: '2026-11-04T16:10:00.000Z',
    },
  ];
}

function buildR22Notes(jobId) {
  return {
    items: [
      {
        id: sourceUuid(541),
        jobCardId: jobId,
        note: 'Klinik satın alma birimi ile teslimat saati teyit edildi.',
        invoiceNumber: null,
        createdAt: '2026-11-04T10:15:00.000Z',
        recordVersion: 1,
        author: {
          id: USER_IDS.STAFF,
          name: USERS.STAFF.name,
          role: 'STAFF',
          source: 'SNAPSHOT',
        },
        workflowStage: 'IN_PROGRESS',
        context: 'GENERAL',
        relatedActivityId: sourceUuid(551),
      },
    ],
    limit: 20,
    nextCursor: null,
  };
}

function buildR22Activity(jobId, state) {
  const status = R22_STATE_TO_STATUS[state] ?? 'IN_PROGRESS';
  const items = [
    {
      id: sourceUuid(551),
      jobCardId: jobId,
      eventType: 'JOB_STARTED',
      actor: STAFF_ASSIGNEE,
      details: { kind: 'STATUS_TRANSITION', fromStatus: 'ACCEPTED', toStatus: 'IN_PROGRESS', reason: null },
      createdAt: '2026-11-04T09:30:00.000Z',
    },
  ];
  if (status === 'WAITING_APPROVAL' || status === 'REVISION_REQUESTED' || status === 'COMPLETED') {
    items.unshift({
      id: sourceUuid(552),
      jobCardId: jobId,
      eventType: 'JOB_SUBMITTED_FOR_APPROVAL',
      actor: STAFF_ASSIGNEE,
      details: { kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL', reason: null },
      createdAt: '2026-11-04T16:10:00.000Z',
    });
  }
  if (status === 'REVISION_REQUESTED') {
    items.unshift({
      id: sourceUuid(553),
      jobCardId: jobId,
      eventType: 'JOB_REVISION_REQUESTED',
      actor: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
      details: {
        kind: 'STATUS_TRANSITION',
        fromStatus: 'WAITING_APPROVAL',
        toStatus: 'REVISION_REQUESTED',
        reason: 'Ürün seri/lot ve klinik teslim saati bilgisini netleştirin.',
      },
      createdAt: '2026-11-04T17:20:00.000Z',
    });
  }
  if (status === 'COMPLETED') {
    items.unshift({
      id: sourceUuid(554),
      jobCardId: jobId,
      eventType: 'JOB_APPROVED',
      actor: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
      details: { kind: 'STATUS_TRANSITION', fromStatus: 'WAITING_APPROVAL', toStatus: 'COMPLETED', reason: null },
      createdAt: '2026-11-05T05:30:00.000Z',
    });
  }
  return { items, total: items.length, limit: 20, offset: 0 };
}

/**
 * Creates a fail-closed API handler for a given case.
 * Returns `{ status, json } | { hold: true } | null`.
 * Returning `null` causes the audit harness to record an UNEXPECTED_FIXTURE_REQUEST (500).
 */
/**
 * List-item lifecycle commands per viewer, mirroring
 * server/src/modules/job-cards/policy.ts getAllowedLifecycleCommands (:98-169)
 * with the assignment window off and time eligibility ignored.
 */
function listCommandsFor(role, job) {
  const staff = role === 'STAFF';
  const assignee = staff && job.assignee?.id === USER_IDS.STAFF;
  let commands;
  if (job.status === 'NEW') commands = staff ? ['ACCEPT_ASSIGNMENT', 'CANCEL'] : ['CANCEL'];
  else if (job.status === 'ACCEPTED') {
    commands = assignee
      ? ['START', ...(job.type === 'SALE' ? ['SUBMIT_FOR_APPROVAL'] : []), 'CANCEL']
      : ['CANCEL'];
  } else commands = buildR22AllowedCommands(role, job.type, job.status);
  return staff && job.type === 'WEEKLY_REPORT' ? commands.filter((c) => c !== 'CANCEL') : commands;
}

const ACTIVE_STAFF_PROFILES = [
  {
    id: sourceUuid(701),
    user: {
      ...USERS.STAFF,
      lastLoginAt: '2026-11-05T05:30:00.000Z',
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    title: 'Saha Satış Temsilcisi',
    phone: '+905325550103',
    region: 'İstanbul Anadolu',
    managerUserId: USER_IDS.MANAGER,
    managerName: USERS.MANAGER.name,
    version: 1,
    counters: { open: 3, waitingApproval: 1, revisionRequested: 1, completedThisMonth: 4, overdue: 0 },
  },
  {
    id: sourceUuid(702),
    user: {
      id: USER_IDS.OTHER_STAFF,
      organizationId: ORG_ID,
      name: OTHER_ASSIGNEE.name,
      email: 'emre.sahin@example.test',
      role: 'STAFF',
      mustChangePassword: false,
      isActive: true,
      version: 1,
      lastLoginAt: '2026-11-05T05:10:00.000Z',
      createdAt: STAMP,
      updatedAt: STAMP,
    },
    title: 'Bölge Satış Uzmanı',
    phone: '+905325550104',
    region: 'İstanbul Avrupa',
    managerUserId: USER_IDS.MANAGER,
    managerName: USERS.MANAGER.name,
    version: 1,
    counters: { open: 1, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 2, overdue: 0 },
  },
];

const INACTIVE_STAFF_PROFILE = {
  id: sourceUuid(703),
  user: {
    id: USER_IDS.INACTIVE_STAFF,
    organizationId: ORG_ID,
    name: 'Burak Yılmaz',
    email: 'burak.yilmaz@example.test',
    role: 'STAFF',
    mustChangePassword: false,
    isActive: false,
    version: 2,
    lastLoginAt: '2026-10-15T09:00:00.000Z',
    createdAt: STAMP,
    updatedAt: STAMP,
  },
  title: 'Eski Saha Temsilcisi',
  phone: '+905325550105',
  region: 'Ankara',
  managerUserId: null,
  managerName: null,
  version: 2,
  counters: { open: 0, waitingApproval: 0, revisionRequested: 0, completedThisMonth: 0, overdue: 0 },
};

function buildStaffProfiles(status = 'active') {
  if (status === 'inactive') return [INACTIVE_STAFF_PROFILE];
  if (status === 'all') return [...ACTIVE_STAFF_PROFILES, INACTIVE_STAFF_PROFILE];
  return ACTIVE_STAFF_PROFILES;
}

function buildManagedUsers() {
  return [
    { ...USERS.ADMIN, lastLoginAt: '2026-11-05T05:45:00.000Z', createdAt: STAMP, updatedAt: STAMP },
    { ...USERS.MANAGER, lastLoginAt: '2026-11-05T05:40:00.000Z', createdAt: STAMP, updatedAt: STAMP },
    ...ACTIVE_STAFF_PROFILES.map((p) => p.user),
    INACTIVE_STAFF_PROFILE.user,
  ];
}

function buildStaffJobHistory(targetUserId, role, searchParams) {
  const statusFilter = searchParams.get('status') ?? 'all';
  const allItems = [
    {
      id: jobUuid(501),
      title: 'Titanyum implant ve abutment seti klinik teslimatı',
      type: 'PRODUCT_DELIVERY',
      status: 'IN_PROGRESS',
      priority: 'high',
      scheduledAt: '2026-11-05T04:30:00.000Z',
      dueDate: '2026-11-06',
      createdAt: STAMP,
      updatedAt: STAMP,
      completedAt: null,
      assignee: targetUserId === USER_IDS.OTHER_STAFF ? OTHER_ASSIGNEE : STAFF_ASSIGNEE,
      customer: CUSTOMERS[0],
      contact: CONTACTS[0],
      followUp: null,
      childCount: role === 'STAFF' ? null : 0,
    },
    {
      id: jobUuid(503),
      title: '3D ağız içi tarayıcı klinik demo ve teklif görüşmesi',
      type: 'SALES_MEETING',
      status: 'COMPLETED',
      priority: 'high',
      scheduledAt: '2026-11-03T10:00:00.000Z',
      dueDate: '2026-11-04',
      createdAt: '2026-11-02T08:00:00.000Z',
      updatedAt: '2026-11-03T12:00:00.000Z',
      completedAt: '2026-11-03T12:00:00.000Z',
      assignee: targetUserId === USER_IDS.OTHER_STAFF ? OTHER_ASSIGNEE : STAFF_ASSIGNEE,
      customer: CUSTOMERS[2],
      contact: CONTACTS[0],
      followUp: { sourceJobCardId: jobUuid(502) },
      childCount: role === 'STAFF' ? null : 1,
    },
  ];
  const openStatuses = new Set(['NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED']);
  const filtered = statusFilter === 'open'
    ? allItems.filter((item) => openStatuses.has(item.status))
    : statusFilter === 'completed'
      ? allItems.filter((item) => item.status === 'COMPLETED')
      : allItems;
  return pageOf(filtered, searchParams, 20);
}

function buildStaffWeeklyReportHistory(targetUserId, searchParams) {
  const items = [
    {
      reportId: sourceUuid(531),
      jobCardId: jobUuid(505),
      staffUserId: targetUserId,
      periodStart: '2026-11-02',
      periodEnd: '2026-11-06',
      status: 'REVISION_REQUESTED',
      dueDate: '2026-11-06',
      submissionCount: 1,
      latestSubmissionSeqNo: 1,
      latestSubmittedAt: '2026-11-04T16:10:00.000Z',
      createdAt: '2026-11-02T07:00:00.000Z',
      completedAt: null,
      removedAt: null,
    },
  ];
  return pageOf(items, searchParams, 20);
}

function buildStaffOperationalReport(targetUserId) {
  const profile = [...ACTIVE_STAFF_PROFILES, INACTIVE_STAFF_PROFILE].find((p) => p.user.id === targetUserId)
    ?? ACTIVE_STAFF_PROFILES[0];
  return {
    staff: { userId: profile.user.id, name: profile.user.name, isActive: profile.user.isActive },
    range: { from: '2026-10-27', to: '2026-11-05', timezone: 'Europe/Istanbul' },
    priorRange: { from: '2026-10-17', to: '2026-10-26', timezone: 'Europe/Istanbul' },
    performance: {
      completedJobs: 3,
      completionDays: 2,
      jobsPerCompletionDay: 1.5,
      correctionRequestEvents: 1,
      authoredOperationalNotes: 4,
    },
    priorPerformance: {
      available: true,
      performance: {
        completedJobs: 2,
        completionDays: 2,
        jobsPerCompletionDay: 1,
        correctionRequestEvents: 0,
        authoredOperationalNotes: 2,
      },
    },
    staffExecution: {
      staffCompletedJobs: 3,
      staffCompletionDays: 2,
      jobsPerStaffCompletionDay: 1.5,
      missingStaffCompletionTimestamp: 0,
    },
    staffSubmissionAttribution: {
      recordedSubmissionCount: 4,
      recordedSubmissionDays: 3,
    },
    onTime: {
      eligibleScheduledCompletedJobs: 3,
      onTimeCompletedJobs: 2,
      lateCompletedJobs: 1,
      ineligibleOrNoDeadlineCompletedJobs: 0,
      onTimeRate: 2 / 3,
    },
    completionWorkTypes: [
      { type: 'PRODUCT_DELIVERY', count: 1 },
      { type: 'GENERAL_TASK', count: 1 },
      { type: 'SALES_MEETING', count: 1 },
      { type: 'SALE', count: 0 },
    ],
    currentWorkloadByType: [
      { type: 'PRODUCT_DELIVERY', count: 1 },
      { type: 'GENERAL_TASK', count: 1 },
      { type: 'SALES_MEETING', count: 1 },
      { type: 'SALE', count: 0 },
    ],
    completedTrend: [
      { date: '2026-11-02', count: 1 },
      { date: '2026-11-03', count: 0 },
      { date: '2026-11-04', count: 2 },
      { date: '2026-11-05', count: 0 },
    ],
    deliveriesByPurpose: [
      { purpose: 'SALE', unit: 'adet', quantity: '4.000' },
    ],
    meetingsByOutcome: [
      { outcome: 'POSITIVE', count: 2 },
      { outcome: 'FOLLOW_UP_REQUIRED', count: 1 },
      { outcome: 'NO_DECISION', count: 0 },
      { outcome: 'NOT_INTERESTED', count: 0 },
    ],
    currentWorkload: {
      openJobCards: 3,
      overdueJobCards: 1,
      waitingApproval: 1,
      revisionRequested: 1,
    },
    lateness: {
      trackingStartedOn: '2026-10-01',
      generatedAt: FIXED_CLOCK,
      staffResponsibility: {
        delayedJobCount: 0,
        incidentCount: 0,
        byType: [
          {
            delayType: 'LATE_START',
            incidentCount: 0,
            recovered: { count: 0, medianSeconds: null, maxSeconds: null },
            extended: { count: 0, medianSeconds: null, maxSeconds: null },
            open: { count: 0, maxElapsedSeconds: null },
          },
          {
            delayType: 'LATE_SUBMISSION',
            incidentCount: 0,
            recovered: { count: 0, medianSeconds: null, maxSeconds: null },
            extended: { count: 0, medianSeconds: null, maxSeconds: null },
            open: { count: 0, maxElapsedSeconds: null },
          },
        ],
      },
      operational: {
        delayedJobCount: 0,
        incidentCount: 0,
        byReason: [],
      },
    },
  };
}

function buildConfidentialNotesPage(staffUserId, searchParams) {
  const items = [
    {
      id: sourceUuid(751),
      organizationId: ORG_ID,
      staffUserId,
      authorUserId: USER_IDS.MANAGER,
      authorName: USERS.MANAGER.name,
      body: 'Anadolu yakası yeni klinik portföy takibi düzenli ilerliyor; yıllık hedef değerlendirmesi olumlu.',
      createdAt: '2026-11-03T14:20:00.000Z',
    },
  ];
  return pageOf(items, searchParams, 10);
}

function buildCustomerContact(cid, contactId, idx = 0) {
  const ct = CONTACTS[idx] ?? CONTACTS[0];
  return {
    id: contactId ?? ct.id,
    organizationId: ORG_ID,
    customerId: cid,
    name: ct.name,
    title: idx === 0 ? 'Başhekim' : 'Klinik Sorumlusu',
    phone: `+90532555010${idx + 1}`,
    email: idx === 0 ? 'ece.aydin@example.test' : 'kemal.yildiz@example.test',
    isPrimary: idx === 0,
    isActive: true,
    version: 1,
    hasOperationHistory: true,
  };
}

function buildCustomerJobsPage(cid, role, searchParams) {
  const cust = CUSTOMERS.find((c) => c.id === cid) ?? CUSTOMERS[0];
  const statusFilter = searchParams.get('status') ?? 'all';
  const allItems = [
    {
      id: jobUuid(501),
      title: 'Titanyum implant ve abutment seti klinik teslimatı',
      type: 'PRODUCT_DELIVERY',
      status: 'IN_PROGRESS',
      priority: 'high',
      scheduledAt: '2026-11-05T04:30:00.000Z',
      dueDate: '2026-11-06',
      createdAt: STAMP,
      updatedAt: STAMP,
      completedAt: null,
      assignee: STAFF_ASSIGNEE,
      customer: cust,
      contact: CONTACTS[0],
      followUp: null,
      childCount: role === 'STAFF' ? null : 0,
    },
    {
      id: jobUuid(504),
      title: 'ProSeal kollajen membran ve kemik grefti satışı',
      type: 'SALE',
      status: 'COMPLETED',
      priority: 'high',
      scheduledAt: '2026-11-04T13:00:00.000Z',
      dueDate: '2026-11-05',
      createdAt: STAMP,
      updatedAt: '2026-11-04T16:00:00.000Z',
      completedAt: '2026-11-04T16:00:00.000Z',
      assignee: STAFF_ASSIGNEE,
      customer: cust,
      contact: CONTACTS[0],
      followUp: null,
      childCount: role === 'STAFF' ? null : 0,
    },
    ...(role === 'STAFF' ? [] : [{
      id: jobUuid(8),
      title: 'Yeni klinik sözleşme evraklarının arşivlenmesi',
      type: 'GENERAL_TASK',
      status: 'NEW',
      priority: 'normal',
      scheduledAt: '2026-11-07T09:00:00.000Z',
      dueDate: '2026-11-08',
      createdAt: STAMP,
      updatedAt: STAMP,
      completedAt: null,
      assignee: OTHER_ASSIGNEE,
      customer: cust,
      contact: null,
      followUp: null,
      childCount: 0,
    }]),
  ];
  const openStatuses = new Set(['NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED']);
  const filtered = statusFilter === 'open'
    ? allItems.filter((item) => openStatuses.has(item.status))
    : statusFilter === 'completed'
      ? allItems.filter((item) => item.status === 'COMPLETED')
      : allItems;
  return pageOf(filtered, searchParams, 20);
}

function buildCustomerOperationalSummary(role) {
  return {
    latestInteraction: {
      jobCardId: jobUuid(504),
      title: 'ProSeal kollajen membran ve kemik grefti satışı',
      type: 'SALE',
      completedAt: '2026-11-04T16:00:00.000Z',
      assignee: STAFF_ASSIGNEE,
    },
    nextPlannedWork: {
      jobCardId: jobUuid(501),
      title: 'Titanyum implant ve abutment seti klinik teslimatı',
      type: 'PRODUCT_DELIVERY',
      status: 'IN_PROGRESS',
      scheduledAt: '2026-11-05T04:30:00.000Z',
      assignee: STAFF_ASSIGNEE,
    },
    pendingReview: { waitingApprovalCount: 1, revisionRequestedCount: 0 },
    latestMeetingOutcome: {
      jobCardId: jobUuid(503),
      meetingAt: '2026-11-03T10:30:00.000Z',
      outcome: 'POSITIVE',
      unsuccessfulReason: null,
      meetingSummary: 'Klinik hekimleri dijital tarayıcı demosuna olumlu yaklaştı.',
      nextFollowUpAt: '2026-11-12T10:00:00.000Z',
    },
    followUp: role === 'STAFF' ? null : { jobCardId: jobUuid(2), kind: 'FOLLOW_UP_JOB' },
  };
}

function buildCalendarEvents(role, searchParams) {
  const allEvents = [
    {
      id: `job:${jobUuid(1)}`,
      source: 'JOB',
      title: 'Titanyum implant seti ve cerrahi frez teslimatı',
      startsAt: '2026-11-05T07:00:00.000Z',
      endsAt: '2026-11-05T08:30:00.000Z',
      timezone: 'Europe/Istanbul',
      assignedUser: STAFF_ASSIGNEE,
      version: 1,
      canEdit: role !== 'STAFF',
      canCancel: false,
      jobCardId: jobUuid(1),
      jobType: 'PRODUCT_DELIVERY',
      jobStatus: 'NEW',
      priority: 'high',
      customer: CUSTOMERS[0],
      relatedJobPath: `/jobs/${jobUuid(1)}`,
      followUpContext: null,
      staffReservationReleased: false,
    },
    {
      id: AUDIT_ENTITY_IDS.CALENDAR_EVENT_1,
      source: 'MANUAL',
      title: 'Klinik demo kurulum ve ekipman eğitimi',
      description: 'Anadolu Polikliniği kurulum randevusu.',
      startsAt: '2026-11-05T11:00:00.000Z',
      endsAt: '2026-11-05T12:00:00.000Z',
      timezone: 'Europe/Istanbul',
      assignedUser: STAFF_ASSIGNEE,
      version: 1,
      canEdit: true,
      canCancel: true,
      status: 'ACTIVE',
      createdBy: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
      updatedBy: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
    },
    {
      id: `job:${jobUuid(8)}`,
      source: 'JOB',
      title: 'Yeni klinik sözleşme evraklarının arşivlenmesi',
      startsAt: '2026-11-06T08:00:00.000Z',
      endsAt: '2026-11-06T09:00:00.000Z',
      timezone: 'Europe/Istanbul',
      assignedUser: OTHER_ASSIGNEE,
      version: 1,
      canEdit: role !== 'STAFF',
      canCancel: false,
      jobCardId: jobUuid(8),
      jobType: 'GENERAL_TASK',
      jobStatus: 'NEW',
      priority: 'normal',
      customer: CUSTOMERS[0],
      relatedJobPath: `/jobs/${jobUuid(8)}`,
      followUpContext: null,
      staffReservationReleased: false,
    },
    {
      id: sourceUuid(703),
      source: 'MANUAL',
      title: 'Sterilizasyon cihazı periyodik kontrol hazırlığı',
      description: 'Ege İmplant ve Protez Merkezi teknik hazırlık notu.',
      startsAt: '2026-11-09T09:00:00.000Z',
      endsAt: '2026-11-09T10:30:00.000Z',
      timezone: 'Europe/Istanbul',
      assignedUser: STAFF_ASSIGNEE,
      version: 1,
      canEdit: true,
      canCancel: true,
      status: 'ACTIVE',
      createdBy: STAFF_ASSIGNEE,
      updatedBy: STAFF_ASSIGNEE,
    },
  ];
  const assignedTo = role === 'STAFF'
    ? USER_IDS.STAFF
    : (searchParams.get('assignedTo') || '');
  const filtered = assignedTo
    ? allEvents.filter((event) => event.assignedUser.id === assignedTo)
    : allEvents;
  return { items: filtered };
}

function buildCalendarAssignees(role) {
  if (role === 'STAFF') {
    return { items: [STAFF_ASSIGNEE] };
  }
  return { items: [STAFF_ASSIGNEE, OTHER_ASSIGNEE] };
}

function buildDuplicateCandidatesPage(searchParams) {
  const anchorCustomerId = searchParams.get('anchorCustomerId') || null;
  const view = searchParams.get('view') === 'ALL' ? 'ALL' : 'ATTENTION';
  const allItems = [
    {
      pair: { customerAId: CUSTOMERS[0].id, customerBId: CUSTOMERS[1].id },
      customerA: {
        id: CUSTOMERS[0].id,
        name: CUSTOMERS[0].name,
        status: 'active',
        city: 'İstanbul',
        district: 'Kadıköy',
      },
      customerB: {
        id: CUSTOMERS[1].id,
        name: 'Anadolu Ağız ve Diş Polikliniği Şube',
        status: 'active',
        city: 'İstanbul',
        district: 'Ataşehir',
      },
      matchingCodes: ['SAME_NAME_AND_PHONE'],
      warnings: ['CONFLICTING_TAX_NUMBERS'],
      comparisonStatus: 'READY',
      review: {
        id: sourceUuid(801),
        version: 2,
        reviewStatus: 'PENDING_REVIEW',
        effectiveStatus: 'PENDING_REVIEW',
        freshness: 'CURRENT',
        freshnessReason: null,
        currentDecision: null,
        lastDecision: {
          eventId: sourceUuid(802),
          seq: 1,
          status: 'DISMISSED',
          reasonCode: 'INSUFFICIENT_EVIDENCE',
          actorUserId: USER_IDS.MANAGER,
          decidedAt: '2026-11-03T11:00:00.000Z',
        },
      },
    },
    {
      pair: { customerAId: CUSTOMERS[1].id, customerBId: CUSTOMERS[2].id },
      customerA: {
        id: CUSTOMERS[1].id,
        name: CUSTOMERS[1].name,
        status: 'active',
        city: 'İzmir',
        district: 'Konak',
      },
      customerB: {
        id: CUSTOMERS[2].id,
        name: 'Ege İmplant Kliniği',
        status: 'prospect',
        city: 'İzmir',
        district: 'Bornova',
      },
      matchingCodes: ['SAME_PHONE'],
      warnings: [],
      comparisonStatus: 'READY',
      review: {
        id: null,
        version: 0,
        reviewStatus: 'PENDING_REVIEW',
        effectiveStatus: 'PENDING_REVIEW',
        freshness: 'NOT_APPLICABLE',
        freshnessReason: null,
        currentDecision: null,
        lastDecision: null,
      },
    },
  ];
  const anchored = anchorCustomerId
    ? allItems.filter((item) => item.pair.customerAId === anchorCustomerId || item.pair.customerBId === anchorCustomerId)
    : allItems;
  const items = view === 'ALL'
    ? anchored
    : anchored.filter((item) => !(item.review.freshness === 'CURRENT'
      && (item.review.effectiveStatus === 'CONFIRMED_DUPLICATE' || item.review.effectiveStatus === 'DISMISSED')));
  return {
    scope: { includesInactive: true, anchorCustomerId },
    asOf: FIXED_CLOCK,
    matchingRuleVersion: 'crm-duplicate-v1',
    coverage: 'COMPLETE_SOURCE',
    rawPairCount: String(items.length),
    largestNameGroupSize: 2,
    largestPhoneGroupSize: 2,
    items,
    page: {
      nextCursor: null,
      exhausted: true,
      evaluatedPairs: items.length,
      returnedItems: items.length,
    },
  };
}

function buildDuplicateReviewsPage(searchParams) {
  const view = searchParams.get('view') === 'ALL' ? 'ALL' : 'ATTENTION';
  const allItems = [
    {
      reviewId: sourceUuid(801),
      pair: { customerAId: CUSTOMERS[0].id, customerBId: CUSTOMERS[1].id },
      sourceAvailability: 'AVAILABLE',
      customerA: {
        id: CUSTOMERS[0].id,
        name: CUSTOMERS[0].name,
        status: 'active',
        city: 'İstanbul',
        district: 'Kadıköy',
      },
      customerB: {
        id: CUSTOMERS[1].id,
        name: 'Anadolu Ağız ve Diş Polikliniği Şube',
        status: 'active',
        city: 'İstanbul',
        district: 'Ataşehir',
      },
      matchingCodes: ['SAME_NAME_AND_PHONE'],
      warnings: ['CONFLICTING_TAX_NUMBERS'],
      comparisonStatus: 'READY',
      review: {
        id: sourceUuid(801),
        version: 2,
        reviewStatus: 'PENDING_REVIEW',
        effectiveStatus: 'PENDING_REVIEW',
        freshness: 'CURRENT',
        freshnessReason: null,
        currentDecision: null,
        lastDecision: {
          eventId: sourceUuid(802),
          seq: 1,
          status: 'DISMISSED',
          reasonCode: 'INSUFFICIENT_EVIDENCE',
          actorUserId: USER_IDS.MANAGER,
          decidedAt: '2026-11-03T11:00:00.000Z',
        },
      },
    },
    {
      reviewId: sourceUuid(804),
      pair: { customerAId: CUSTOMERS[1].id, customerBId: CUSTOMERS[2].id },
      sourceAvailability: 'AVAILABLE',
      customerA: {
        id: CUSTOMERS[1].id,
        name: CUSTOMERS[1].name,
        status: 'active',
        city: 'İzmir',
        district: 'Konak',
      },
      customerB: {
        id: CUSTOMERS[2].id,
        name: CUSTOMERS[2].name,
        status: 'prospect',
        city: 'İstanbul',
        district: 'Beşiktaş',
      },
      matchingCodes: ['SAME_PHONE'],
      warnings: [],
      comparisonStatus: 'READY',
      review: {
        id: sourceUuid(804),
        version: 1,
        reviewStatus: 'CONFIRMED_DUPLICATE',
        effectiveStatus: 'REVIEW_REQUIRED',
        freshness: 'STALE',
        freshnessReason: 'SOURCE_CHANGED',
        currentDecision: {
          eventId: sourceUuid(805),
          seq: 1,
          status: 'CONFIRMED_DUPLICATE',
          reasonCode: 'SAME_OPERATIONAL_CUSTOMER_VERIFIED',
          actorUserId: USER_IDS.ADMIN,
          decidedAt: '2026-11-02T10:00:00.000Z',
        },
        lastDecision: {
          eventId: sourceUuid(805),
          seq: 1,
          status: 'CONFIRMED_DUPLICATE',
          reasonCode: 'SAME_OPERATIONAL_CUSTOMER_VERIFIED',
          actorUserId: USER_IDS.ADMIN,
          decidedAt: '2026-11-02T10:00:00.000Z',
        },
      },
    },
  ];
  const items = view === 'ALL'
    ? allItems
    : allItems.filter((item) => !(item.review.freshness === 'CURRENT'
      && (item.review.effectiveStatus === 'CONFIRMED_DUPLICATE' || item.review.effectiveStatus === 'DISMISSED')));
  return {
    asOf: FIXED_CLOCK,
    matchingRuleVersion: 'crm-duplicate-v1',
    items,
    page: {
      nextCursor: null,
      exhausted: true,
      evaluatedReviews: items.length,
      returnedItems: items.length,
    },
  };
}

function buildDuplicateComparison(aId, bId) {
  const custA = CUSTOMERS.find((c) => c.id === aId) ?? CUSTOMERS[0];
  const custB = CUSTOMERS.find((c) => c.id === bId) ?? CUSTOMERS[1];
  return {
    pair: { customerAId: custA.id, customerBId: custB.id },
    asOf: FIXED_CLOCK,
    customerA: {
      id: custA.id,
      name: custA.name,
      status: 'active',
      city: 'İstanbul',
      district: 'Kadıköy',
      customerType: 'clinic',
      taxNumber: '1234567890',
      phone: '+902165550101',
      email: 'info1@example.test',
      address: 'Bağdat Cad. No: 120',
      version: 1,
      assignedStaffUserId: USER_IDS.STAFF,
      contacts: [buildCustomerContact(custA.id, CONTACTS[0].id, 0)],
    },
    customerB: {
      id: custB.id,
      name: 'Anadolu Ağız ve Diş Polikliniği Şube',
      status: 'active',
      city: 'İstanbul',
      district: 'Ataşehir',
      customerType: 'clinic',
      taxNumber: '9876543210',
      phone: '+902165550101',
      email: 'info2@example.test',
      address: 'Atatürk Bulv. No: 45',
      version: 1,
      assignedStaffUserId: USER_IDS.OTHER_STAFF,
      contacts: [buildCustomerContact(custB.id, CONTACTS[1].id, 1)],
    },
    evidence: {
      schemaVersion: 1,
      revision: 'rev-s3b-1',
      matchingRuleVersion: 'v1',
      matchingCodes: ['SAME_NAME_AND_PHONE'],
      warnings: ['CONFLICTING_TAX_NUMBERS'],
    },
    review: {
      id: sourceUuid(801),
      version: 2,
      reviewStatus: 'PENDING_REVIEW',
      effectiveStatus: 'PENDING_REVIEW',
      freshness: 'CURRENT',
      freshnessReason: null,
      currentDecision: null,
      lastDecision: {
        eventId: sourceUuid(802),
        seq: 1,
        status: 'DISMISSED',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        actorUserId: USER_IDS.MANAGER,
        decidedAt: '2026-11-03T11:00:00.000Z',
      },
    },
    allowedActions: ['DECIDE'],
  };
}

function buildDuplicateHistoryPage(reviewId) {
  return {
    reviewId,
    upperSeq: 2,
    items: [
      {
        eventId: sourceUuid(803),
        seq: 2,
        eventKind: 'REVIEW_REOPENED',
        resultingStatus: 'PENDING_REVIEW',
        reasonCode: 'REOPENED_FOR_REVIEW',
        actorUserId: USER_IDS.ADMIN,
        occurredAt: '2026-11-04T09:00:00.000Z',
        matchingRuleVersion: 'v1',
        matchingCodes: ['SAME_NAME_AND_PHONE'],
        warnings: ['CONFLICTING_TAX_NUMBERS'],
      },
      {
        eventId: sourceUuid(802),
        seq: 1,
        eventKind: 'DECISION_RECORDED',
        resultingStatus: 'DISMISSED',
        reasonCode: 'INSUFFICIENT_EVIDENCE',
        actorUserId: USER_IDS.MANAGER,
        occurredAt: '2026-11-03T11:00:00.000Z',
        matchingRuleVersion: 'v1',
        matchingCodes: ['SAME_NAME_AND_PHONE'],
        warnings: ['CONFLICTING_TAX_NUMBERS'],
      },
    ],
    nextCursor: null,
  };
}

function buildCustomersPage(searchParams) {
  const q = searchParams.get('q')?.trim().toLowerCase() ?? '';
  const all = CUSTOMERS.map((cust, idx) => ({
    id: cust.id,
    organizationId: ORG_ID,
    name: cust.name,
    customerType: 'clinic',
    taxNumber: `123456789${idx}`,
    phone: `+90216555010${idx + 1}`,
    email: `info${idx + 1}@example.test`,
    city: 'İstanbul',
    district: 'Kadıköy',
    address: `Bağdat Cad. No: ${120 + idx}`,
    assignedStaffUserId: USER_IDS.STAFF,
    status: 'active',
    version: 1,
    assignedStaffName: USERS.STAFF.name,
    primaryContact: {
      id: CONTACTS[idx % CONTACTS.length].id,
      name: CONTACTS[idx % CONTACTS.length].name,
      title: 'Başhekim',
    },
  }));
  const filtered = q ? all.filter((item) => item.name.toLowerCase().includes(q)) : all;
  return pageOf(filtered, searchParams, 20);
}

const PRODUCTS = [
  {
    id: sourceUuid(621),
    organizationId: ORG_ID,
    name: 'ProSeal Kollajen Membran 20x30mm',
    sku: 'PRS-MEM-2030',
    brand: 'ProSeal',
    category: 'Biyomateryal',
    model: 'Resorbable',
    unit: 'kutu',
    referencePrice: 2450,
    isActive: true,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    hasOperationHistory: true,
  },
  {
    id: sourceUuid(622),
    organizationId: ORG_ID,
    name: 'BioOss Spongiosa Kemik Grefti 0.5g',
    sku: 'BIO-GRF-05',
    brand: 'Geistlich',
    category: 'Biyomateryal',
    model: '0.25-1mm',
    unit: 'flakon',
    referencePrice: 3800,
    isActive: true,
    version: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    hasOperationHistory: true,
  },
];

function buildProductsPage(searchParams) {
  const q = searchParams.get('q')?.trim().toLowerCase() ?? '';
  const filtered = q
    ? PRODUCTS.filter((p) => p.name.toLowerCase().includes(q) || (p.sku?.toLowerCase().includes(q) ?? false))
    : PRODUCTS;
  return pageOf(filtered, searchParams, 25);
}

function buildReportRange(searchParams, defaultFrom = '2026-10-30', defaultTo = '2026-11-05') {
  const from = searchParams?.get('from') || defaultFrom;
  const to = searchParams?.get('to') || defaultTo;
  return { from, to, timezone: 'Europe/Istanbul' };
}

function listReportDays(from, to) {
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return [from];
  }
  const days = [];
  for (let ms = startMs; ms <= endMs && days.length < 366; ms += 86_400_000) {
    days.push(new Date(ms).toISOString().slice(0, 10));
  }
  return days;
}

function emptyWorkTypes() {
  return [
    { type: 'PRODUCT_DELIVERY', count: 0 },
    { type: 'GENERAL_TASK', count: 0 },
    { type: 'SALES_MEETING', count: 0 },
    { type: 'SALE', count: 0 },
  ];
}

function emptyLatenessSummary(generatedAt = FIXED_CLOCK) {
  return {
    trackingStartedOn: '2026-10-01',
    generatedAt,
    staffResponsibility: {
      delayedJobCount: 0,
      incidentCount: 0,
      byType: [
        {
          delayType: 'LATE_START',
          incidentCount: 0,
          recovered: { count: 0, medianSeconds: null, maxSeconds: null },
          extended: { count: 0, medianSeconds: null, maxSeconds: null },
          open: { count: 0, maxElapsedSeconds: null },
        },
        {
          delayType: 'LATE_SUBMISSION',
          incidentCount: 0,
          recovered: { count: 0, medianSeconds: null, maxSeconds: null },
          extended: { count: 0, medianSeconds: null, maxSeconds: null },
          open: { count: 0, maxElapsedSeconds: null },
        },
      ],
    },
    operational: {
      delayedJobCount: 0,
      incidentCount: 0,
      byReason: [],
    },
  };
}

function buildR28StaffOperationalReport(targetUserId, searchParams, emptyPeriod = false) {
  const profile = [...ACTIVE_STAFF_PROFILES, INACTIVE_STAFF_PROFILE].find((p) => p.user.id === targetUserId)
    ?? ACTIVE_STAFF_PROFILES[0];
  const range = buildReportRange(searchParams);
  const priorRange = { from: '2026-10-23', to: '2026-10-29', timezone: 'Europe/Istanbul' };
  const days = listReportDays(range.from, range.to);
  if (emptyPeriod) {
    return {
      staff: { userId: profile.user.id, name: profile.user.name, isActive: profile.user.isActive },
      range,
      priorRange,
      performance: {
        completedJobs: 0,
        completionDays: 0,
        jobsPerCompletionDay: 0,
        correctionRequestEvents: 0,
        authoredOperationalNotes: 0,
      },
      priorPerformance: { available: false, performance: null },
      staffExecution: {
        staffCompletedJobs: 0,
        staffCompletionDays: 0,
        jobsPerStaffCompletionDay: 0,
        missingStaffCompletionTimestamp: 0,
      },
      staffSubmissionAttribution: { recordedSubmissionCount: 0, recordedSubmissionDays: 0 },
      onTime: {
        eligibleScheduledCompletedJobs: 0,
        onTimeCompletedJobs: 0,
        lateCompletedJobs: 0,
        ineligibleOrNoDeadlineCompletedJobs: 0,
        onTimeRate: null,
      },
      completionWorkTypes: emptyWorkTypes(),
      currentWorkloadByType: [
        { type: 'PRODUCT_DELIVERY', count: 2 },
        { type: 'GENERAL_TASK', count: 1 },
        { type: 'SALES_MEETING', count: 2 },
        { type: 'SALE', count: 1 },
      ],
      completedTrend: days.map((date) => ({ date, count: 0 })),
      deliveriesByPurpose: [],
      meetingsByOutcome: [
        { outcome: 'POSITIVE', count: 0 },
        { outcome: 'FOLLOW_UP_REQUIRED', count: 0 },
        { outcome: 'NO_DECISION', count: 0 },
        { outcome: 'NOT_INTERESTED', count: 0 },
      ],
      currentWorkload: {
        openJobCards: 6,
        overdueJobCards: 1,
        waitingApproval: 2,
        revisionRequested: 1,
      },
      lateness: emptyLatenessSummary(),
    };
  }
  const counts = [0, 0, 1, 0, 1, 2, 0];
  return {
    staff: { userId: profile.user.id, name: profile.user.name, isActive: profile.user.isActive },
    range,
    priorRange,
    performance: {
      completedJobs: 4,
      completionDays: 3,
      jobsPerCompletionDay: 4 / 3,
      correctionRequestEvents: 1,
      authoredOperationalNotes: 5,
    },
    priorPerformance: {
      available: true,
      performance: {
        completedJobs: 3,
        completionDays: 2,
        jobsPerCompletionDay: 1.5,
        correctionRequestEvents: 0,
        authoredOperationalNotes: 3,
      },
    },
    staffExecution: {
      staffCompletedJobs: 4,
      staffCompletionDays: 3,
      jobsPerStaffCompletionDay: 4 / 3,
      missingStaffCompletionTimestamp: 0,
    },
    staffSubmissionAttribution: { recordedSubmissionCount: 5, recordedSubmissionDays: 3 },
    onTime: {
      eligibleScheduledCompletedJobs: 4,
      onTimeCompletedJobs: 3,
      lateCompletedJobs: 1,
      ineligibleOrNoDeadlineCompletedJobs: 0,
      onTimeRate: 0.75,
    },
    completionWorkTypes: [
      { type: 'PRODUCT_DELIVERY', count: 1 },
      { type: 'GENERAL_TASK', count: 1 },
      { type: 'SALES_MEETING', count: 1 },
      { type: 'SALE', count: 1 },
    ],
    currentWorkloadByType: [
      { type: 'PRODUCT_DELIVERY', count: 2 },
      { type: 'GENERAL_TASK', count: 1 },
      { type: 'SALES_MEETING', count: 2 },
      { type: 'SALE', count: 1 },
    ],
    completedTrend: days.map((date, idx) => ({ date, count: counts[idx] ?? 0 })),
    deliveriesByPurpose: [
      { purpose: 'SALE', unit: 'kutu', quantity: '4.000' },
      { purpose: 'SAMPLE', unit: 'flakon', quantity: '2.000' },
    ],
    meetingsByOutcome: [
      { outcome: 'POSITIVE', count: 1 },
      { outcome: 'FOLLOW_UP_REQUIRED', count: 0 },
      { outcome: 'NO_DECISION', count: 0 },
      { outcome: 'NOT_INTERESTED', count: 0 },
    ],
    currentWorkload: {
      openJobCards: 6,
      overdueJobCards: 1,
      waitingApproval: 2,
      revisionRequested: 1,
    },
    lateness: {
      trackingStartedOn: '2026-10-01',
      generatedAt: FIXED_CLOCK,
      staffResponsibility: {
        delayedJobCount: 1,
        incidentCount: 1,
        byType: [
          {
            delayType: 'LATE_START',
            incidentCount: 1,
            recovered: { count: 1, medianSeconds: 1800, maxSeconds: 1800 },
            extended: { count: 0, medianSeconds: null, maxSeconds: null },
            open: { count: 0, maxElapsedSeconds: null },
          },
          {
            delayType: 'LATE_SUBMISSION',
            incidentCount: 0,
            recovered: { count: 0, medianSeconds: null, maxSeconds: null },
            extended: { count: 0, medianSeconds: null, maxSeconds: null },
            open: { count: 0, maxElapsedSeconds: null },
          },
        ],
      },
      operational: {
        delayedJobCount: 1,
        incidentCount: 1,
        byReason: [{ reasonCode: 'CUSTOMER_POSTPONED', incidentCount: 1 }],
      },
    },
  };
}

function buildStaffLatenessIncidents(searchParams) {
  const range = buildReportRange(searchParams);
  const items = [
    {
      incidentId: sourceUuid(911),
      delayType: 'LATE_START',
      episodeNo: 1,
      scheduleRevisionNo: 1,
      deadlineAt: '2026-11-03T07:00:00.000Z',
      breachedAt: '2026-11-03T07:15:00.000Z',
      outcome: 'RECOVERED',
      closedAt: '2026-11-03T07:45:00.000Z',
      durationSeconds: 1800,
      operationalReason: null,
      job: {
        id: jobUuid(501),
        title: 'Titanyum implant ve abutment seti klinik teslimatı',
        type: 'PRODUCT_DELIVERY',
        jobPath: `/jobs/${jobUuid(501)}`,
      },
    },
    {
      incidentId: sourceUuid(912),
      delayType: 'LATE_START',
      episodeNo: 1,
      scheduleRevisionNo: 2,
      deadlineAt: '2026-11-04T08:00:00.000Z',
      breachedAt: '2026-11-04T08:10:00.000Z',
      outcome: 'EXTENDED',
      closedAt: '2026-11-04T09:00:00.000Z',
      durationSeconds: 3000,
      operationalReason: {
        reasonCode: 'CUSTOMER_POSTPONED',
        resolution: 'RESCHEDULED',
        resolvedAt: '2026-11-04T09:00:00.000Z',
      },
      job: {
        id: jobUuid(101),
        title: INTERVENTION_ITEMS[0].title,
        type: 'PRODUCT_DELIVERY',
        jobPath: `/jobs/${jobUuid(101)}`,
      },
    },
  ];
  return { range, ...pageOf(items, searchParams, 20) };
}

function buildInterventionOperationsReport(searchParams, emptyPeriod = false) {
  const fromDate = searchParams.get('fromDate') || '2026-10-30';
  const toDate = searchParams.get('toDate') || '2026-11-05';
  const metric = searchParams.get('metric') || null;
  const range = {
    fromDate,
    toDate,
    timeZone: 'Europe/Istanbul',
    startAt: new Date(Date.parse(`${fromDate}T00:00:00+03:00`)).toISOString(),
    endExclusiveAt: new Date(Date.parse(`${toDate}T00:00:00+03:00`) + 86_400_000).toISOString(),
  };

  if (emptyPeriod) {
    return {
      evaluatedAt: EVALUATION_AT,
      range,
      summary: {
        reasons: { totalCases: 0, totalJobs: 0, invalidatedCases: 0, groups: [] },
        decisions: {
          totalCases: 0,
          measurableCases: 0,
          totalDecisions: 0,
          actions: [],
          medianSeconds: null,
          meanSeconds: null,
          notMeasurable: { noVerifiedDecision: 0, inconsistentTime: 0 },
        },
        acceptance: {
          totalOffers: 0,
          numerator: 0,
          denominator: 0,
          rate: null,
          declined: 0,
          expired: 0,
          open: 0,
          withdrawn: 0,
          unknownOutcome: 0,
          unverifiedCandidates: 0,
          released: 0,
          proposalAccepted: 0,
        },
        repeat: {
          totalOffers: 0,
          declined: 0,
          released: 0,
          expired: 0,
          liveReenteredJobs: 0,
        },
        waiting: {
          totalCases: 0,
          totalJobs: 0,
          appointmentRiskJobs: 0,
          cases: { medianSeconds: null, longestSeconds: null, unknownStart: 0 },
          jobs: { medianSeconds: null, longestSeconds: null, unknownStart: 0 },
        },
        tracking: {
          medianSeconds: null,
          longestSeconds: null,
          unknownStart: 0,
          totalOffers: 0,
        },
        continuity: { actions: [], heldVisits: 0 },
      },
      detail: metric ? { metric, total: 0, items: [], nextCursor: null } : null,
    };
  }

  const summary = {
    reasons: {
      totalCases: 5,
      totalJobs: 4,
      invalidatedCases: 0,
      groups: [
        { sourceKind: 'ASSIGNMENT_OFFER', outcomeCode: 'OFFER_DECLINED', reasonCode: 'SCHEDULE_CONFLICT', count: 2, denominator: 3 },
        { sourceKind: 'ASSIGNMENT_OFFER', outcomeCode: 'OFFER_EXPIRED', reasonCode: null, count: 1, denominator: 3 },
        { sourceKind: 'CHANGE_REQUEST', outcomeCode: 'REQUEST_RESCHEDULE_RECORDED', reasonCode: 'CUSTOMER_POSTPONED', count: 1, denominator: 2 },
        { sourceKind: 'CHANGE_REQUEST', outcomeCode: 'REQUEST_ACKNOWLEDGED', reasonCode: 'CUSTOMER_ABSENT', count: 1, denominator: 2 },
      ],
    },
    decisions: {
      totalCases: 5,
      measurableCases: 4,
      totalDecisions: 4,
      actions: [
        { action: 'REASSIGN', count: 2 },
        { action: 'RESCHEDULED', count: 1 },
        { action: 'ACKNOWLEDGED_ONLY', count: 1 },
      ],
      medianSeconds: 2400,
      meanSeconds: 3150,
      notMeasurable: { noVerifiedDecision: 1, inconsistentTime: 0 },
    },
    acceptance: {
      totalOffers: 4,
      numerator: 2,
      denominator: 3,
      rate: 2 / 3,
      declined: 1,
      expired: 0,
      open: 1,
      withdrawn: 0,
      unknownOutcome: 0,
      unverifiedCandidates: 0,
      released: 0,
      proposalAccepted: 1,
    },
    repeat: {
      totalOffers: 2,
      declined: 1,
      released: 0,
      expired: 1,
      liveReenteredJobs: 1,
    },
    waiting: {
      totalCases: 4,
      totalJobs: 3,
      appointmentRiskJobs: 2,
      cases: { medianSeconds: 3600, longestSeconds: 7200, unknownStart: 0 },
      jobs: { medianSeconds: 3600, longestSeconds: 7200, unknownStart: 0 },
    },
    tracking: {
      medianSeconds: 1800,
      longestSeconds: 3600,
      unknownStart: 0,
      totalOffers: 2,
    },
    continuity: {
      actions: [
        { action: 'STAFF_CHANGED', count: 2 },
        { action: 'PROPOSAL_ACCEPTED', count: 1 },
      ],
      heldVisits: 1,
    },
  };

  let detail = null;
  if (metric === 'REASONS') {
    const items = [
      {
        metric: 'REASONS',
        sourceId: sourceUuid(1),
        jobCardId: jobUuid(101),
        jobType: 'PRODUCT_DELIVERY',
        at: '2026-11-04T14:00:00.000Z',
        sourceKind: 'ASSIGNMENT_OFFER',
        outcomeCode: 'OFFER_DECLINED',
        reasonCode: 'SCHEDULE_CONFLICT',
        invalidated: false,
      },
      {
        metric: 'REASONS',
        sourceId: sourceUuid(101),
        jobCardId: jobUuid(101),
        jobType: 'PRODUCT_DELIVERY',
        at: '2026-11-04T15:00:00.000Z',
        sourceKind: 'CHANGE_REQUEST',
        outcomeCode: 'REQUEST_RESCHEDULE_RECORDED',
        reasonCode: 'CUSTOMER_POSTPONED',
        invalidated: false,
      },
      {
        metric: 'REASONS',
        sourceId: sourceUuid(102),
        jobCardId: jobUuid(102),
        jobType: 'PRODUCT_DELIVERY',
        at: '2026-11-04T16:00:00.000Z',
        sourceKind: 'CHANGE_REQUEST',
        outcomeCode: 'REQUEST_ACKNOWLEDGED',
        reasonCode: 'CUSTOMER_ABSENT',
        invalidated: false,
      },
      {
        metric: 'REASONS',
        sourceId: sourceUuid(201),
        jobCardId: jobUuid(201),
        jobType: 'PRODUCT_DELIVERY',
        at: '2026-11-02T11:00:00.000Z',
        sourceKind: 'ASSIGNMENT_OFFER',
        outcomeCode: 'OFFER_DECLINED',
        reasonCode: 'SCHEDULE_CONFLICT',
        invalidated: false,
      },
      {
        metric: 'REASONS',
        sourceId: sourceUuid(202),
        jobCardId: jobUuid(202),
        jobType: 'SALES_MEETING',
        at: '2026-11-01T09:30:00.000Z',
        sourceKind: 'ASSIGNMENT_OFFER',
        outcomeCode: 'OFFER_EXPIRED',
        reasonCode: null,
        invalidated: false,
      },
    ];
    detail = { metric: 'REASONS', total: items.length, items, nextCursor: null };
  } else if (metric) {
    detail = { metric, total: 0, items: [], nextCursor: null };
  }

  return { evaluatedAt: EVALUATION_AT, range, summary, detail };
}

function buildDashboardReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const days = listReportDays(range.from, range.to);
  if (emptyPeriod) {
    return {
      range,
      counters: {
        activeJobCards: 8,
        overdueJobCards: 1,
        waitingApproval: 2,
        revisionRequested: 1,
        completedInPeriod: 0,
        cancelledInPeriod: 0,
      },
      completedTrend: days.map((date) => ({ date, count: 0 })),
      dailyCreatedTrend: days.map((date) => ({ date, count: 0 })),
      activeStatusDistribution: [
        { status: 'NEW', count: 2 },
        { status: 'ACCEPTED', count: 1 },
        { status: 'IN_PROGRESS', count: 2 },
        { status: 'WAITING_APPROVAL', count: 2 },
        { status: 'REVISION_REQUESTED', count: 1 },
      ],
      createdWorkTypeDistribution: emptyWorkTypes(),
    };
  }
  const completedCounts = [1, 0, 1, 1, 2, 1, 1];
  const createdCounts = [2, 1, 1, 2, 1, 2, 1];
  const completedTrend = days.map((date, idx) => ({ date, count: completedCounts[idx] ?? 0 }));
  const dailyCreatedTrend = days.map((date, idx) => ({ date, count: createdCounts[idx] ?? 0 }));
  const completedInPeriod = completedTrend.reduce((sum, p) => sum + p.count, 0);
  return {
    range,
    counters: {
      activeJobCards: 8,
      overdueJobCards: 1,
      waitingApproval: 2,
      revisionRequested: 1,
      completedInPeriod,
      cancelledInPeriod: 1,
    },
    completedTrend,
    dailyCreatedTrend,
    activeStatusDistribution: [
      { status: 'NEW', count: 2 },
      { status: 'ACCEPTED', count: 1 },
      { status: 'IN_PROGRESS', count: 2 },
      { status: 'WAITING_APPROVAL', count: 2 },
      { status: 'REVISION_REQUESTED', count: 1 },
    ],
    createdWorkTypeDistribution: [
      { type: 'PRODUCT_DELIVERY', count: 3 },
      { type: 'GENERAL_TASK', count: 2 },
      { type: 'SALES_MEETING', count: 3 },
      { type: 'SALE', count: 2 },
    ],
  };
}

function buildBusinessTrendReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const days = listReportDays(range.from, range.to);
  if (emptyPeriod) {
    return {
      range,
      asOf: FIXED_CLOCK,
      observedThrough: range.to,
      partialDay: false,
      totals: { visits: 0, followUps: 0, sales: 0 },
      points: days.map((date) => ({ date, visits: 0, followUps: 0, sales: 0 })),
      comparison: null,
      relationships: { visitsWithFollowUp: 0, visitsWithSale: 0, followUpsWithSale: 0 },
    };
  }
  const visitSeries = [1, 0, 1, 1, 2, 1, 0];
  const followUpSeries = [0, 0, 1, 0, 1, 0, 0];
  const saleSeries = [0, 0, 0, 1, 0, 1, 0];
  const points = days.map((date, idx) => ({
    date,
    visits: visitSeries[idx] ?? 0,
    followUps: followUpSeries[idx] ?? 0,
    sales: saleSeries[idx] ?? 0,
  }));
  const totals = points.reduce(
    (acc, p) => ({
      visits: acc.visits + p.visits,
      followUps: acc.followUps + p.followUps,
      sales: acc.sales + p.sales,
    }),
    { visits: 0, followUps: 0, sales: 0 },
  );
  return {
    range,
    asOf: FIXED_CLOCK,
    observedThrough: range.to,
    partialDay: true,
    totals,
    points,
    comparison: {
      range: { from: '2026-10-23', to: '2026-10-29', timezone: 'Europe/Istanbul' },
      totals: { visits: 5, followUps: 1, sales: 1 },
    },
    relationships: { visitsWithFollowUp: 2, visitsWithSale: 2, followUpsWithSale: 1 },
  };
}

function buildOrganizationLatenessSummary(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  if (emptyPeriod) {
    return {
      range,
      trackingStartedOn: '2026-10-01',
      generatedAt: FIXED_CLOCK,
      totalIncidentCount: 0,
      staffResponsibility: { delayedJobCount: 0, incidentCount: 0 },
      operational: { delayedJobCount: 0, incidentCount: 0 },
      unknownAccountability: { delayedJobCount: 0, incidentCount: 0 },
      managementApprovalWait: {
        delayedJobCount: 0,
        incidentCount: 0,
        recovered: { count: 0, medianSeconds: null, maxSeconds: null },
        open: { count: 0, maxElapsedSeconds: null },
      },
    };
  }
  return {
    range,
    trackingStartedOn: '2026-10-01',
    generatedAt: FIXED_CLOCK,
    totalIncidentCount: 4,
    staffResponsibility: { delayedJobCount: 2, incidentCount: 2 },
    operational: { delayedJobCount: 1, incidentCount: 1 },
    unknownAccountability: { delayedJobCount: 0, incidentCount: 0 },
    managementApprovalWait: {
      delayedJobCount: 1,
      incidentCount: 1,
      recovered: { count: 1, medianSeconds: 5400, maxSeconds: 5400 },
      open: { count: 0, maxElapsedSeconds: null },
    },
  };
}

function buildStaffPerformanceReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const priorRange = { from: '2026-10-23', to: '2026-10-29', timezone: 'Europe/Istanbul' };
  if (emptyPeriod) {
    return { range, priorRange, items: [] };
  }
  return {
    range,
    priorRange,
    items: [
      {
        staff: { userId: USER_IDS.STAFF, name: USERS.STAFF.name, isActive: true },
        performance: {
          completedJobs: 4,
          completionDays: 3,
          jobsPerCompletionDay: 4 / 3,
          correctionRequestEvents: 1,
          authoredOperationalNotes: 5,
        },
        priorPerformance: {
          available: true,
          performance: {
            completedJobs: 3,
            completionDays: 2,
            jobsPerCompletionDay: 1.5,
            correctionRequestEvents: 0,
            authoredOperationalNotes: 3,
          },
        },
        staffExecution: {
          staffCompletedJobs: 4,
          staffCompletionDays: 3,
          jobsPerStaffCompletionDay: 4 / 3,
          missingStaffCompletionTimestamp: 0,
        },
        staffSubmissionAttribution: { recordedSubmissionCount: 5, recordedSubmissionDays: 3 },
        onTime: {
          eligibleScheduledCompletedJobs: 4,
          onTimeCompletedJobs: 3,
          lateCompletedJobs: 1,
          ineligibleOrNoDeadlineCompletedJobs: 0,
          onTimeRate: 0.75,
        },
        completionWorkTypes: [
          { type: 'PRODUCT_DELIVERY', count: 1 },
          { type: 'GENERAL_TASK', count: 1 },
          { type: 'SALES_MEETING', count: 1 },
          { type: 'SALE', count: 1 },
        ],
        currentWorkloadByType: [
          { type: 'PRODUCT_DELIVERY', count: 2 },
          { type: 'GENERAL_TASK', count: 1 },
          { type: 'SALES_MEETING', count: 2 },
          { type: 'SALE', count: 1 },
        ],
        currentWorkload: {
          openJobCards: 6,
          overdueJobCards: 1,
          waitingApproval: 2,
          revisionRequested: 1,
        },
      },
      {
        staff: { userId: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, isActive: true },
        performance: {
          completedJobs: 3,
          completionDays: 2,
          jobsPerCompletionDay: 1.5,
          correctionRequestEvents: 0,
          authoredOperationalNotes: 2,
        },
        priorPerformance: {
          available: true,
          performance: {
            completedJobs: 2,
            completionDays: 2,
            jobsPerCompletionDay: 1,
            correctionRequestEvents: 1,
            authoredOperationalNotes: 2,
          },
        },
        staffExecution: {
          staffCompletedJobs: 3,
          staffCompletionDays: 2,
          jobsPerStaffCompletionDay: 1.5,
          missingStaffCompletionTimestamp: 0,
        },
        staffSubmissionAttribution: { recordedSubmissionCount: 3, recordedSubmissionDays: 2 },
        onTime: {
          eligibleScheduledCompletedJobs: 3,
          onTimeCompletedJobs: 3,
          lateCompletedJobs: 0,
          ineligibleOrNoDeadlineCompletedJobs: 0,
          onTimeRate: 1,
        },
        completionWorkTypes: [
          { type: 'PRODUCT_DELIVERY', count: 1 },
          { type: 'GENERAL_TASK', count: 1 },
          { type: 'SALES_MEETING', count: 1 },
          { type: 'SALE', count: 0 },
        ],
        currentWorkloadByType: [
          { type: 'PRODUCT_DELIVERY', count: 1 },
          { type: 'GENERAL_TASK', count: 1 },
          { type: 'SALES_MEETING', count: 0 },
          { type: 'SALE', count: 0 },
        ],
        currentWorkload: {
          openJobCards: 2,
          overdueJobCards: 0,
          waitingApproval: 0,
          revisionRequested: 0,
        },
      },
      {
        staff: { userId: USER_IDS.INACTIVE_STAFF, name: INACTIVE_STAFF_PROFILE.user.name, isActive: false },
        performance: {
          completedJobs: 0,
          completionDays: 0,
          jobsPerCompletionDay: 0,
          correctionRequestEvents: 0,
          authoredOperationalNotes: 0,
        },
        priorPerformance: { available: false, performance: null },
        staffExecution: {
          staffCompletedJobs: 0,
          staffCompletionDays: 0,
          jobsPerStaffCompletionDay: 0,
          missingStaffCompletionTimestamp: 0,
        },
        staffSubmissionAttribution: { recordedSubmissionCount: 0, recordedSubmissionDays: 0 },
        onTime: {
          eligibleScheduledCompletedJobs: 0,
          onTimeCompletedJobs: 0,
          lateCompletedJobs: 0,
          ineligibleOrNoDeadlineCompletedJobs: 0,
          onTimeRate: null,
        },
        completionWorkTypes: emptyWorkTypes(),
        currentWorkloadByType: emptyWorkTypes(),
        currentWorkload: {
          openJobCards: 0,
          overdueJobCards: 0,
          waitingApproval: 0,
          revisionRequested: 0,
        },
      },
    ],
  };
}

function buildDeliveryReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const groupBy = searchParams.get('groupBy') || 'day';
  if (emptyPeriod) {
    return { groupBy, range, ...pageOf([], searchParams, 50) };
  }
  const itemsByGroup = {
    day: [
      { date: '2026-11-03', unit: 'kutu', quantity: '4.000' },
      { date: '2026-11-04', unit: 'kutu', quantity: '2.000' },
      { date: '2026-11-05', unit: 'flakon', quantity: '2.000' },
    ],
    purpose: [
      { purpose: 'SALE', unit: 'kutu', quantity: '6.000' },
      { purpose: 'SAMPLE', unit: 'flakon', quantity: '2.000' },
    ],
    product: [
      {
        productId: PRODUCTS[0].id,
        productNameSnapshot: PRODUCTS[0].name,
        productSkuSnapshot: PRODUCTS[0].sku,
        productModelSnapshot: PRODUCTS[0].model,
        unit: PRODUCTS[0].unit,
        quantity: '6.000',
      },
      {
        productId: PRODUCTS[1].id,
        productNameSnapshot: PRODUCTS[1].name,
        productSkuSnapshot: PRODUCTS[1].sku,
        productModelSnapshot: PRODUCTS[1].model,
        unit: PRODUCTS[1].unit,
        quantity: '2.000',
      },
    ],
    staff: [
      { staff: { userId: USER_IDS.STAFF, name: USERS.STAFF.name, isActive: true }, unit: 'kutu', quantity: '4.000' },
      { staff: { userId: USER_IDS.STAFF, name: USERS.STAFF.name, isActive: true }, unit: 'flakon', quantity: '2.000' },
      { staff: { userId: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, isActive: true }, unit: 'kutu', quantity: '2.000' },
    ],
  };
  const items = itemsByGroup[groupBy] ?? itemsByGroup.day;
  return { groupBy, range, ...pageOf(items, searchParams, 50) };
}

function buildCustomerReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const zeroPeriod = {
    created: 0,
    createdWorkTypes: { PRODUCT_DELIVERY: 0, GENERAL_TASK: 0, SALES_MEETING: 0, SALE: 0 },
    managerApproved: 0,
    followUpChildren: 0,
  };
  const zeroSnapshot = { active: 0, actionable: 0, waitingApproval: 0, revisionRequested: 0, overdue: 0 };

  if (emptyPeriod) {
    const items = CUSTOMERS.map((cust) => ({
      customer: { id: cust.id, name: cust.name, customerType: 'clinic', status: 'active' },
      activity: { snapshot: zeroSnapshot, period: zeroPeriod },
    }));
    return {
      range,
      ...pageOf(items, searchParams, 20),
      unassigned: { snapshot: zeroSnapshot, period: zeroPeriod },
    };
  }

  const items = [
    {
      customer: { id: CUSTOMERS[0].id, name: CUSTOMERS[0].name, customerType: 'clinic', status: 'active' },
      activity: {
        snapshot: { active: 3, actionable: 2, waitingApproval: 1, revisionRequested: 0, overdue: 0 },
        period: {
          created: 4,
          createdWorkTypes: { PRODUCT_DELIVERY: 2, GENERAL_TASK: 0, SALES_MEETING: 1, SALE: 1 },
          managerApproved: 3,
          followUpChildren: 1,
        },
      },
    },
    {
      customer: { id: CUSTOMERS[1].id, name: CUSTOMERS[1].name, customerType: 'clinic', status: 'active' },
      activity: {
        snapshot: { active: 2, actionable: 2, waitingApproval: 0, revisionRequested: 0, overdue: 1 },
        period: {
          created: 3,
          createdWorkTypes: { PRODUCT_DELIVERY: 1, GENERAL_TASK: 1, SALES_MEETING: 1, SALE: 0 },
          managerApproved: 2,
          followUpChildren: 0,
        },
      },
    },
    {
      customer: { id: CUSTOMERS[2].id, name: CUSTOMERS[2].name, customerType: 'clinic', status: 'active' },
      activity: {
        snapshot: { active: 2, actionable: 1, waitingApproval: 1, revisionRequested: 0, overdue: 0 },
        period: {
          created: 2,
          createdWorkTypes: { PRODUCT_DELIVERY: 0, GENERAL_TASK: 0, SALES_MEETING: 1, SALE: 1 },
          managerApproved: 1,
          followUpChildren: 1,
        },
      },
    },
  ];
  return {
    range,
    ...pageOf(items, searchParams, 20),
    unassigned: {
      snapshot: { active: 1, actionable: 0, waitingApproval: 0, revisionRequested: 1, overdue: 0 },
      period: {
        created: 1,
        createdWorkTypes: { PRODUCT_DELIVERY: 0, GENERAL_TASK: 1, SALES_MEETING: 0, SALE: 0 },
        managerApproved: 1,
        followUpChildren: 0,
      },
    },
  };
}

function buildApprovalReport(searchParams, empty = false) {
  if (empty) {
    return {
      summary: {
        pendingCount: 0,
        oldestWaitingMinutes: null,
        averageWaitingMinutes: null,
        under2Hours: 0,
        between2And8Hours: 0,
        between8And24Hours: 0,
        over24Hours: 0,
      },
      ...pageOf([], searchParams, 50),
    };
  }
  const waitingJobs = POPULATED_JOBS.filter((job) => job.status === 'WAITING_APPROVAL');
  const waitingById = { [jobUuid(4)]: 900, [jobUuid(7)]: 1080 };
  const items = waitingJobs.map((job) => ({
    id: job.id,
    type: job.type,
    status: job.status,
    version: job.version,
    title: job.title,
    priority: job.priority,
    dueDate: job.dueDate,
    scheduledAt: job.scheduledAt,
    scheduledEndsAt: job.scheduledEndsAt,
    engagementKind: job.engagementKind,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    staffCompletedAt: job.staffCompletedAt,
    customer: job.customer,
    contact: job.contact,
    assignee: job.assignee,
    deliveryItemCount: job.deliveryItemCount,
    waitingMinutes: waitingById[job.id] ?? 120,
  }));
  return {
    summary: {
      pendingCount: items.length,
      oldestWaitingMinutes: 1080,
      averageWaitingMinutes: 990,
      under2Hours: 0,
      between2And8Hours: 0,
      between8And24Hours: items.length,
      over24Hours: 0,
    },
    ...pageOf(items, searchParams, 50),
  };
}

function buildSalesFollowUpReport(searchParams, emptyPeriod = false) {
  const range = buildReportRange(searchParams);
  const limit = Number(searchParams.get('limit') ?? 10);
  const offset = Number(searchParams.get('offset') ?? 0);
  const proposalLimit = Number(searchParams.get('proposalLimit') ?? 10);
  const proposalOffset = Number(searchParams.get('proposalOffset') ?? 0);

  if (emptyPeriod) {
    return {
      range,
      current: {
        salesMeetings: {
          total: 0,
          statusDistribution: [
            { status: 'NEW', count: 0 },
            { status: 'ACCEPTED', count: 0 },
            { status: 'IN_PROGRESS', count: 0 },
            { status: 'WAITING_APPROVAL', count: 0 },
            { status: 'REVISION_REQUESTED', count: 0 },
          ],
          items: [],
          limit,
          offset,
        },
        proposalQueue: {
          total: 0,
          limit: proposalLimit,
          offset: proposalOffset,
          items: [],
        },
        followUpChildren: {
          total: 0,
          statusDistribution: [
            { status: 'NEW', count: 0 },
            { status: 'ACCEPTED', count: 0 },
            { status: 'IN_PROGRESS', count: 0 },
            { status: 'WAITING_APPROVAL', count: 0 },
            { status: 'REVISION_REQUESTED', count: 0 },
          ],
          typeDistribution: [
            { type: 'PRODUCT_DELIVERY', count: 0 },
            { type: 'GENERAL_TASK', count: 0 },
            { type: 'SALES_MEETING', count: 0 },
          ],
          overdueDueDatedFollowUpChildren: 0,
        },
      },
      period: {
        salesMeetingsCreated: 0,
        salesMeetingsManagerApproved: 0,
        meetingOutcomeDistribution: [
          { outcome: 'POSITIVE', count: 0 },
          { outcome: 'FOLLOW_UP_REQUIRED', count: 0 },
          { outcome: 'NO_DECISION', count: 0 },
          { outcome: 'NOT_INTERESTED', count: 0 },
        ],
        followUpChildrenCreated: 0,
        followUpChildrenCreatedByType: [
          { type: 'PRODUCT_DELIVERY', count: 0 },
          { type: 'GENERAL_TASK', count: 0 },
          { type: 'SALES_MEETING', count: 0 },
        ],
      },
      relationships: { directFollowUpLinks: 0, currentCustomerDivergence: 0 },
    };
  }

  const salesMeetingItems = [
    {
      id: jobUuid(3),
      status: 'IN_PROGRESS',
      scheduledAt: '2026-11-05T08:30:00.000Z',
      customer: CUSTOMERS[2],
      assignee: { userId: USER_IDS.STAFF, name: USERS.STAFF.name },
    },
    {
      id: jobUuid(7),
      status: 'WAITING_APPROVAL',
      scheduledAt: '2026-11-04T10:00:00.000Z',
      customer: CUSTOMERS[2],
      assignee: { userId: USER_IDS.STAFF, name: USERS.STAFF.name },
    },
  ];
  const proposalItems = [
    {
      id: jobUuid(7),
      status: 'WAITING_APPROVAL',
      customer: CUSTOMERS[2],
      assignee: { userId: USER_IDS.STAFF, name: USERS.STAFF.name },
      followUpProposedType: 'PRODUCT_DELIVERY',
      followUpProposedAssignee: { userId: USER_IDS.STAFF, name: USERS.STAFF.name },
      followUpProposalInstructions: 'Demo sonrası klinik satın alma ekibine numune teslimi planlanacak.',
      proposedFollowUpAt: '2026-11-12T10:00:00.000Z',
      followUpProposalOrigin: 'STAFF_ADJUSTED',
    },
  ];

  return {
    range,
    current: {
      salesMeetings: {
        total: salesMeetingItems.length,
        statusDistribution: [
          { status: 'NEW', count: 0 },
          { status: 'ACCEPTED', count: 0 },
          { status: 'IN_PROGRESS', count: 1 },
          { status: 'WAITING_APPROVAL', count: 1 },
          { status: 'REVISION_REQUESTED', count: 0 },
        ],
        items: salesMeetingItems.slice(offset, offset + limit),
        limit,
        offset,
      },
      proposalQueue: {
        total: proposalItems.length,
        limit: proposalLimit,
        offset: proposalOffset,
        items: proposalItems.slice(proposalOffset, proposalOffset + proposalLimit),
      },
      followUpChildren: {
        total: 2,
        statusDistribution: [
          { status: 'NEW', count: 1 },
          { status: 'ACCEPTED', count: 1 },
          { status: 'IN_PROGRESS', count: 0 },
          { status: 'WAITING_APPROVAL', count: 0 },
          { status: 'REVISION_REQUESTED', count: 0 },
        ],
        typeDistribution: [
          { type: 'PRODUCT_DELIVERY', count: 1 },
          { type: 'GENERAL_TASK', count: 0 },
          { type: 'SALES_MEETING', count: 1 },
        ],
        overdueDueDatedFollowUpChildren: 1,
      },
    },
    period: {
      salesMeetingsCreated: 3,
      salesMeetingsManagerApproved: 2,
      meetingOutcomeDistribution: [
        { outcome: 'POSITIVE', count: 1 },
        { outcome: 'FOLLOW_UP_REQUIRED', count: 1 },
        { outcome: 'NO_DECISION', count: 0 },
        { outcome: 'NOT_INTERESTED', count: 0 },
      ],
      followUpChildrenCreated: 2,
      followUpChildrenCreatedByType: [
        { type: 'PRODUCT_DELIVERY', count: 1 },
        { type: 'GENERAL_TASK', count: 0 },
        { type: 'SALES_MEETING', count: 1 },
      ],
    },
    relationships: { directFollowUpLinks: 2, currentCustomerDivergence: 0 },
  };
}

export function createApi({ role, state, row = '', capabilities = {}, caseHandler = null }) {
  const roleJobs = (role === 'STAFF'
    ? POPULATED_JOBS.filter((job) => job.assignee.id === USER_IDS.STAFF)
    : POPULATED_JOBS).map((job) => ({ ...job, allowedCommands: listCommandsFor(role, job) }));

  return (method, pathname, searchParams, request = null) => {
    if (caseHandler) {
      const custom = caseHandler(method, pathname, searchParams, request);
      if (custom !== undefined) return custom;
    }
    if (method === 'GET' && pathname === '/api/auth/me') {
      return { status: 200, json: { user: buildUser(role, capabilities) } };
    }
    if (method === 'POST' && pathname === '/api/notifications/read-by-entity') {
      return { status: 200, json: { ok: true } };
    }
    if (method === 'PATCH' && /^\/api\/messaging\/conversations\/[^/]+\/read$/.test(pathname)) {
      return { status: 200, json: { ok: true } };
    }
    if (method !== 'GET') return null;

    if (pathname === '/api/notifications/unread-count') {
      return { status: 200, json: { unreadCount: 0 } };
    }
    if (pathname === '/api/web-push/status') {
      if (row.startsWith('R09') && state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Cihaz bildirimi durumu yüklenemedi.' },
        };
      }
      return {
        status: 200,
        json: { enabled: false, vapidPublicKey: null, renewalRequired: false, subscription: null },
      };
    }

    // R13 /jobs endpoints
    if (pathname === '/api/job-cards') {
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'İşler geçici olarak yüklenemedi.' },
        };
      }
      if (state === 'empty') {
        return { status: 200, json: pageOf([], searchParams, 25) };
      }
      const filtered = filterJobs(roleJobs, searchParams);
      return { status: 200, json: pageOf(filtered, searchParams, 25) };
    }

    if (pathname === '/api/job-cards/board') {
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'İş panosu geçici olarak yüklenemedi.' },
        };
      }
      if (state === 'empty') {
        return { status: 200, json: buildEmptyBoard() };
      }
      const filtered = filterJobs(roleJobs, searchParams);
      return { status: 200, json: buildBoard(filtered) };
    }

    // Management intervention panel on /jobs (ADMIN/MANAGER active membership)
    if (pathname === '/api/job-cards/change-requests/open') {
      if (state === 'empty' || state === 'error' || state === 'loading') {
        return { status: 200, json: { items: [], total: 0, limit: 3, offset: 0 } };
      }
      const items = [
        {
          changeRequestId: sourceUuid(101),
          jobCardId: jobUuid(101),
          jobTitle: 'İmplant cerrahi seti acil klinik teslimatı',
          jobType: 'PRODUCT_DELIVERY',
          jobStatus: 'NEW',
          reasonCode: 'CUSTOMER_POSTPONED',
          reasonText: 'Klinik teslim saatini öğleden sonraya almak istiyor.',
          requestedAt: '2026-11-04T15:00:00.000Z',
          requestedBy: STAFF_ASSIGNEE,
          customer: CUSTOMERS[0],
          jobPath: `/jobs/${jobUuid(101)}`,
        },
      ];
      return { status: 200, json: { items, total: items.length, limit: 3, offset: 0 } };
    }
    if (pathname === '/api/job-cards/assignment-offers/needs-action') {
      if (state === 'empty' || state === 'error' || state === 'loading') {
        return { status: 200, json: { items: [], total: 0, limit: 3, offset: 0 } };
      }
      const items = [
        {
          jobCardId: jobUuid(101),
          jobTitle: 'İmplant cerrahi seti acil klinik teslimatı',
          jobType: 'PRODUCT_DELIVERY',
          offerId: sourceUuid(1),
          state: 'DECLINED',
          closeReason: 'SCHEDULE_CONFLICT',
          closeText: 'Aynı saatte başka klinik ziyareti mevcut.',
          acceptanceDueAt: '2026-11-05T04:00:00.000Z',
          urgentReason: null,
          scheduledAt: '2026-11-05T04:30:00.000Z',
          proposedScheduledAt: '2026-11-06T10:00:00.000Z',
          assignee: STAFF_ASSIGNEE,
          customer: CUSTOMERS[0],
          jobPath: `/jobs/${jobUuid(101)}`,
        },
      ];
      return { status: 200, json: { items, total: items.length, limit: 3, offset: 0 } };
    }
    if (pathname === '/api/job-cards/pending-acceptance/past-start') {
      if (state === 'empty' || state === 'error' || state === 'loading') {
        return { status: 200, json: { items: [], total: 0, limit: 3, offset: 0 } };
      }
      const items = [
        {
          jobCardId: jobUuid(103),
          title: 'Ortodontik braket demo ziyareti',
          type: 'SALES_MEETING',
          jobPath: `/jobs/${jobUuid(103)}`,
          assignee: { ...STAFF_ASSIGNEE, active: true },
          scheduledAt: '2026-11-05T05:00:00.000Z',
          elapsedSeconds: 3600,
          hasOpenChangeRequest: false,
        },
      ];
      return { status: 200, json: { items, total: items.length, limit: 3, offset: 0 } };
    }

    // R14 /jobs/interventions endpoints
    if (pathname === '/api/job-cards/interventions') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Müdahale listesi geçici olarak yüklenemedi.' },
        };
      }
      if (state === 'empty') {
        return {
          status: 200,
          json: {
            evaluatedAt: EVALUATION_AT,
            nextRefreshAt: null,
            policyVersion: 1,
            items: [],
            nextCursor: null,
            totals: { jobs: 0, cases: 0 },
            filterCounts: {
              ALL: 0,
              APPOINTMENT_RISK: 0,
              CHANGE_REQUEST: 0,
              ASSIGNMENT_OFFER: 0,
              UNACCEPTED_PAST_START: 0,
            },
          },
        };
      }
      const filter = searchParams.get('filter') ?? 'ALL';
      const filtered = filter === 'ALL'
        ? INTERVENTION_ITEMS
        : filter === 'APPOINTMENT_RISK'
          ? INTERVENTION_ITEMS.filter((item) => ['WATCH', 'HIGH', 'CRITICAL'].includes(item.recoveryRisk.overallLevel))
          : INTERVENTION_ITEMS.filter((item) => item.cases.some((c) => c.kind === filter));
      return {
        status: 200,
        json: {
          evaluatedAt: EVALUATION_AT,
          nextRefreshAt: '2026-11-05T06:30:00.000Z',
          policyVersion: 1,
          items: filtered,
          nextCursor: null,
          totals: {
            jobs: INTERVENTION_ITEMS.length,
            cases: INTERVENTION_ITEMS.reduce((sum, item) => sum + item.cases.length, 0),
          },
          filterCounts: {
            ALL: INTERVENTION_ITEMS.length,
            APPOINTMENT_RISK: INTERVENTION_ITEMS.filter((item) => ['WATCH', 'HIGH', 'CRITICAL'].includes(item.recoveryRisk.overallLevel)).length,
            CHANGE_REQUEST: INTERVENTION_ITEMS.filter((item) => item.cases.some((c) => c.kind === 'CHANGE_REQUEST')).length,
            ASSIGNMENT_OFFER: INTERVENTION_ITEMS.filter((item) => item.cases.some((c) => c.kind === 'ASSIGNMENT_OFFER')).length,
            UNACCEPTED_PAST_START: INTERVENTION_ITEMS.filter((item) => item.cases.some((c) => c.kind === 'UNACCEPTED_PAST_START')).length,
          },
        },
      };
    }

    if (pathname === '/api/job-cards/interventions/tracking') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Yanıt beklenen işler yüklenemedi.' },
        };
      }
      if (state === 'empty') {
        return {
          status: 200,
          json: {
            evaluatedAt: EVALUATION_AT,
            totalJobs: 0,
            items: [],
            nextCursor: null,
            nextRefreshAt: null,
          },
        };
      }
      return {
        status: 200,
        json: {
          evaluatedAt: EVALUATION_AT,
          totalJobs: INTERVENTION_TRACKING_ITEMS.length,
          items: INTERVENTION_TRACKING_ITEMS,
          nextCursor: null,
          nextRefreshAt: '2026-11-05T08:10:00.000Z',
        },
      };
    }

    if (pathname === '/api/job-cards/interventions/history') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return {
          status: 503,
          json: { code: 'SERVICE_UNAVAILABLE', error: 'Müdahale geçmişi yüklenemedi.' },
        };
      }
      if (state === 'empty') {
        return {
          status: 200,
          json: {
            evaluatedAt: EVALUATION_AT,
            range: { fromDate: '2026-10-30', toDate: '2026-11-05', timeZone: 'Europe/Istanbul' },
            filter: searchParams.get('filter') ?? 'ALL',
            totalEpisodes: 0,
            items: [],
            nextCursor: null,
          },
        };
      }
      const filter = searchParams.get('filter') ?? 'ALL';
      const fromDate = searchParams.get('fromDate') ?? '2026-10-30';
      const toDate = searchParams.get('toDate') ?? '2026-11-05';
      const matched = INTERVENTION_HISTORY_EPISODES.filter((ep) => filter === 'ALL' || ep.sourceKind === filter);
      return {
        status: 200,
        json: {
          evaluatedAt: EVALUATION_AT,
          range: { fromDate, toDate, timeZone: 'Europe/Istanbul' },
          filter,
          totalEpisodes: matched.length,
          items: matched,
          nextCursor: null,
        },
      };
    }

    // R22 /jobs/:jobCardId detail endpoints (and R14 intervention card jobUuid(101) detail)
    const jobMatch = /^\/api\/job-cards\/([^/]+)(?:\/(.+))?$/.exec(pathname);
    if (jobMatch && (R22_JOB_SPECS[jobMatch[1]] || jobMatch[1] === jobUuid(101))) {
      const jobId = jobMatch[1];
      const sub = jobMatch[2] || '';
      const spec = R22_JOB_SPECS[jobId] ?? {
        type: 'PRODUCT_DELIVERY',
        title: INTERVENTION_ITEMS[0].title,
        description: 'Acil implant cerrahi seti teslimat planlaması ve müşteri koordinasyonu.',
        priority: 'high',
        dueDate: '2026-11-06',
        scheduledAt: '2026-11-06T10:00:00.000Z',
        scheduledEndsAt: '2026-11-06T11:00:00.000Z',
        engagementKind: null,
        customer: INTERVENTION_ITEMS[0].customer,
        contact: CONTACTS[0],
        version: 3,
      };
      const effectiveState = jobId === jobUuid(101) ? 'recovery-offer-proposal' : state;
      if (sub === '') {
        if (effectiveState === 'record-not-found') {
          return { status: 404, json: { code: 'NOT_FOUND', error: 'İş kartı bulunamadı.' } };
        }
        if (effectiveState === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'İş detayı geçici olarak yüklenemedi.' } };
        }
        if (jobId === jobUuid(101)) {
          const recoveryOffer = {
            id: sourceUuid(1),
            state: 'DECLINED',
            openedAt: '2026-11-04T14:00:00.000Z',
            acceptanceDueAt: '2026-11-06T09:00:00.000Z',
            urgentReason: null,
            assignee: STAFF_ASSIGNEE,
            closedAt: '2026-11-04T15:00:00.000Z',
            closeReason: 'SCHEDULE_CONFLICT',
            closeText: 'Aynı saatte başka klinik ziyareti mevcut.',
            suggestedSolution: 'RESCHEDULE_SELF',
            proposedScheduledAt: '2026-11-06T10:00:00.000Z',
            proposedScheduledEndsAt: '2026-11-06T11:00:00.000Z',
            proposalAcceptedAt: null,
          };
          const changeRequest = {
            id: sourceUuid(101),
            reasonCode: 'CUSTOMER_POSTPONED',
            reasonText: 'Klinik teslim saatini öğleden sonraya almak istiyor.',
            requestedAt: '2026-11-04T15:00:00.000Z',
            requestedBy: STAFF_ASSIGNEE,
          };
          const allowedCommands = buildR22AllowedCommands(role, spec.type, 'NEW');
          const allowedActions = [
            ...buildR22AllowedActions(role, spec.type, 'NEW', allowedCommands),
            ...(role === 'STAFF' ? [] : ['RESOLVE_CHANGE_REQUEST']),
          ];
          const recoveryJob = {
            id: jobId,
            organizationId: ORG_ID,
            organizationTimezone: 'Europe/Istanbul',
            type: spec.type,
            status: 'NEW',
            version: spec.version,
            title: spec.title,
            description: spec.description,
            customerId: spec.customer.id,
            contactId: spec.contact.id,
            assignedTo: USER_IDS.STAFF,
            createdBy: USER_IDS.MANAGER,
            priority: spec.priority,
            dueDate: spec.dueDate,
            scheduledAt: spec.scheduledAt,
            scheduledEndsAt: spec.scheduledEndsAt,
            engagementKind: null,
            invalidatedAt: null,
            invalidatedBy: null,
            invalidationReasonCode: null,
            assignee: STAFF_ASSIGNEE,
            customer: spec.customer,
            contact: spec.contact,
            workflowContext: {
              allowedCommands,
              allowedActions,
              startLocationCaptureEnabled: false,
              submitLocationCaptureEnabled: false,
              lifecycle: buildR22Lifecycle('NEW'),
              submissionReadiness: buildR22Readiness(spec.type),
            },
            followUpContext: null,
            followUpProposal: null,
            earlyStartAuthorization: null,
            submitLocationComparison: null,
            changeRequest,
            assignmentOffer: recoveryOffer,
            recoveryRisk: INTERVENTION_ITEMS[0].recoveryRisk,
            hasOpenOverdueIncident: false,
            correctionDueAt: null,
            ...PAST_MEETING_FLAG_OFF,
          };
          recoveryJob.recoveryTiming = buildRecoveryTimingFor(recoveryJob);
          return { status: 200, json: recoveryJob };
        }
        return { status: 200, json: buildR22JobCard(jobId, role, state) };
      }
      if (sub === 'delivery-items') {
        return { status: 200, json: { items: buildR22DeliveryItems(jobId, state) } };
      }
      if (sub === 'meeting-details') {
        return { status: 200, json: buildR22MeetingDetails(jobId, spec, state) };
      }
      if (sub === 'sale-details') {
        return { status: 200, json: buildR22SaleDetails(jobId, spec) };
      }
      if (sub === 'sales') {
        return { status: 200, json: { items: [], total: 0, limit: 20, offset: 0 } };
      }
      if (sub === 'delivery-continuity') {
        if (state === 'completed-delivery-attempt' && role !== 'STAFF') {
          return {
            status: 200,
            json: {
              saleId: jobId,
              saleVersion: spec.version,
              chainStatus: 'VALID',
              current: null,
              previous: [],
              evidenceClass: 'NONE',
              reconciliationRequired: false,
              availableAction: 'OPEN_FIRST',
              blockedReason: null,
              confirmationRequired: false,
            },
          };
        }
        return {
          status: 200,
          json: {
            saleId: jobId,
            saleVersion: spec.version,
            chainStatus: 'VALID',
            current: null,
            previous: [],
            evidenceClass: 'NONE',
            reconciliationRequired: false,
            availableAction: 'NONE',
            blockedReason: role === 'STAFF' ? null : 'SALE_NOT_ELIGIBLE',
            confirmationRequired: false,
          },
        };
      }
      if (sub === 'recovery-staff-candidates') {
        return {
          status: 200,
          json: {
            jobCardId: jobId,
            jobVersion: spec.version,
            scheduledAt: '2026-11-06T10:00:00.000Z',
            scheduledEndsAt: '2026-11-06T11:00:00.000Z',
            items: [
              { id: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, availability: 'AVAILABLE' },
            ],
            limit: Number(searchParams.get('limit') ?? 25),
            offset: Number(searchParams.get('offset') ?? 0),
            hasMore: false,
          },
        };
      }
      if (sub === 'weekly-report') {
        return { status: 200, json: buildR22WeeklyReport(jobId, spec, state, role) };
      }
      if (sub === 'weekly-report/removal-preview') {
        return {
          status: 200,
          json: {
            jobCardId: jobId,
            reportId: sourceUuid(531),
            staffUserId: USER_IDS.STAFF,
            staffName: USERS.STAFF.name,
            periodStart: '2026-11-02',
            periodEnd: '2026-11-06',
            status: R22_STATE_TO_STATUS[state] ?? 'IN_PROGRESS',
            expectedVersion: spec.version,
            expectedReportVersion: 2,
            submissionCount: 0,
            canRemove: state === 'weekly-removable' && role === 'ADMIN',
            removalBlocker: null,
            removal: null,
          },
        };
      }
      if (sub === 'weekly-report/submissions') {
        return { status: 200, json: buildR22WeeklySubmissions(jobId, spec, state) };
      }
      if (sub === 'notes') {
        return { status: 200, json: buildR22Notes(jobId) };
      }
      if (sub === 'activity') {
        return { status: 200, json: buildR22Activity(jobId, state) };
      }
      if (sub === 'follow-ups') {
        return { status: 200, json: { items: [], total: 0, limit: 20, offset: 0 } };
      }
      if (sub === 'submission-lateness') {
        return { status: 200, json: { open: null } };
      }
      if (sub === 'overdue-incidents') {
        return { status: 200, json: { items: [], total: 0, limit: 20, offset: 0 } };
      }
      if (sub === 'sale-create-context') {
        const contact = spec.contact
          ? { id: spec.contact.id, name: spec.contact.name, title: 'Başhekim' }
          : null;
        if (row.startsWith('R20') && state === 'not-eligible') {
          return {
            status: 200,
            json: {
              sourceVisitId: jobId,
              sourceVersion: spec.version,
              eligible: false,
              blockedReason: 'ACTIVE_SALE_EXISTS',
              customer: spec.customer,
              assignee: STAFF_ASSIGNEE,
              plannedContact: contact,
              metContact: contact,
              activeSale: {
                access: 'FULL',
                id: jobUuid(4),
                title: 'ProSeal kollajen membran ve kemik grefti satış onayı',
                status: 'WAITING_APPROVAL',
              },
            },
          };
        }
        return {
          status: 200,
          json: {
            sourceVisitId: jobId,
            sourceVersion: spec.version,
            eligible: true,
            blockedReason: null,
            customer: spec.customer,
            assignee: STAFF_ASSIGNEE,
            plannedContact: contact,
            metContact: contact,
            activeSale: null,
          },
        };
      }
    }

    if (pathname === '/api/users') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R26') && state === 'loading') return { hold: true };
      if (row.startsWith('R26') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Kullanıcı listesi yüklenemedi.' } };
      }
      return { status: 200, json: buildManagedUsers() };
    }

    const userDetailMatch = /^\/api\/users\/([^/]+)$/.exec(pathname);
    if (userDetailMatch) {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R25')) {
        if (state === 'record-not-found') {
          return { status: 404, json: { code: 'USER_NOT_FOUND', error: 'Kullanıcı bulunamadı.' } };
        }
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Kullanıcı bilgileri geçici olarak yüklenemedi.' } };
        }
      }
      const targetUser = buildManagedUsers().find((u) => u.id === userDetailMatch[1]);
      if (!targetUser) {
        return { status: 404, json: { code: 'USER_NOT_FOUND', error: 'Kullanıcı bulunamadı.' } };
      }
      return {
        status: 200,
        json: {
          ...targetUser,
          canPermanentlyDelete: false,
          permanentDeleteBlockers: ['HAS_BUSINESS_HISTORY', 'HAS_ACTIVE_RESPONSIBILITIES'],
        },
      };
    }

    if (pathname === '/api/calendar') {
      return { status: 200, json: buildCalendarEvents(role, searchParams) };
    }

    if (pathname === '/api/calendar/assignees') {
      return { status: 200, json: buildCalendarAssignees(role) };
    }

    const calendarEventMatch = /^\/api\/calendar\/events\/([^/]+)$/.exec(pathname);
    if (calendarEventMatch) {
      return {
        status: 200,
        json: {
          id: calendarEventMatch[1],
          source: 'MANUAL',
          title: 'Klinik demo kurulum ve ekipman eğitimi',
          description: 'Anadolu Polikliniği kurulum randevusu.',
          startsAt: '2026-11-06T09:00:00.000Z',
          endsAt: '2026-11-06T10:30:00.000Z',
          timezone: 'Europe/Istanbul',
          assignedUser: STAFF_ASSIGNEE,
          version: 1,
          canEdit: true,
          canCancel: true,
          status: 'ACTIVE',
          createdBy: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
          updatedBy: { id: USER_IDS.MANAGER, name: USERS.MANAGER.name },
        },
      };
    }

    if (pathname === '/api/staff') {
      const statusParam = searchParams.get('status') ?? 'active';
      if (role === 'STAFF' || (role === 'MANAGER' && statusParam !== 'active')) {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R26')) {
        if (state === 'loading') return { hold: true };
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel listesi geçici olarak yüklenemedi.' } };
        }
        if (state === 'empty') {
          return { status: 200, json: [] };
        }
      }
      return { status: 200, json: buildStaffProfiles(statusParam) };
    }

    if (pathname === '/api/staff/me') {
      if (role !== 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if ((row.startsWith('R26') || row.startsWith('R27')) && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel profili geçici olarak yüklenemedi.' } };
      }
      return { status: 200, json: ACTIVE_STAFF_PROFILES[0] };
    }

    if (pathname === '/api/staff/me/jobs') {
      if (role !== 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      return { status: 200, json: buildStaffJobHistory(USER_IDS.STAFF, role, searchParams) };
    }

    if (pathname === '/api/staff/me/weekly-reports') {
      if (role !== 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      return { status: 200, json: buildStaffWeeklyReportHistory(USER_IDS.STAFF, searchParams) };
    }

    if (pathname === '/api/reports/staff/me') {
      return { status: 200, json: buildStaffOperationalReport(USER_IDS.STAFF) };
    }

    const staffSubMatch = /^\/api\/staff\/([^/]+)(?:\/(.+))?$/.exec(pathname);
    if (staffSubMatch) {
      const targetUserId = staffSubMatch[1];
      const sub = staffSubMatch[2] || '';
      if (role === 'STAFF') {
        if (sub === 'jobs' || sub === 'weekly-reports') {
          return { status: 404, json: { code: 'STAFF_PROFILE_NOT_FOUND', error: 'Personel profili bulunamadı.' } };
        }
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (sub === '') {
        if (row.startsWith('R27') && state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel profili geçici olarak yüklenemedi.' } };
        }
        const profile = [...ACTIVE_STAFF_PROFILES, INACTIVE_STAFF_PROFILE].find((p) => p.user.id === targetUserId);
        if (!profile) {
          return { status: 404, json: { code: 'STAFF_PROFILE_NOT_FOUND', error: 'Personel profili bulunamadı.' } };
        }
        return { status: 200, json: profile };
      }
      if (sub === 'confidential-notes') {
        return { status: 200, json: buildConfidentialNotesPage(targetUserId, searchParams) };
      }
      if (sub === 'jobs') {
        return { status: 200, json: buildStaffJobHistory(targetUserId, role, searchParams) };
      }
      if (sub === 'weekly-reports') {
        return { status: 200, json: buildStaffWeeklyReportHistory(targetUserId, searchParams) };
      }
    }

    const staffReportLatenessMatch = /^\/api\/reports\/staff\/([^/]+)\/lateness-incidents$/.exec(pathname);
    if (staffReportLatenessMatch) {
      if (role === 'STAFF' && staffReportLatenessMatch[1] !== 'me') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      return { status: 200, json: buildStaffLatenessIncidents(searchParams) };
    }

    const staffReportMatch = /^\/api\/reports\/staff\/([^/]+)$/.exec(pathname);
    if (staffReportMatch) {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R28')) {
        if (state === 'loading') return { hold: true };
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel operasyon raporu geçici olarak yüklenemedi.' } };
        }
        return {
          status: 200,
          json: buildR28StaffOperationalReport(staffReportMatch[1], searchParams, state === 'empty-period'),
        };
      }
      return { status: 200, json: buildStaffOperationalReport(staffReportMatch[1]) };
    }

    if (pathname === '/api/job-cards/interventions/operations-report') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu rapora erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Müdahale operasyon analizi geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildInterventionOperationsReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/dashboard') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Rapor özeti geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildDashboardReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/business-trend') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      return {
        status: 200,
        json: buildBusinessTrendReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/lateness') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      return {
        status: 200,
        json: buildOrganizationLatenessSummary(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/staff') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Personel operasyon analizi geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildStaffPerformanceReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/deliveries') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Teslim raporu geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildDeliveryReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/customers') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Müşteri operasyon aktivitesi raporu geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildCustomerReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/reports/approvals') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Onay raporu geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildApprovalReport(searchParams, state === 'empty'),
      };
    }

    if (pathname === '/api/reports/sales-follow-up') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu alana erişim yetkiniz yok.' } };
      }
      if (state === 'loading') return { hold: true };
      if (state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Satış ve takip raporu geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: buildSalesFollowUpReport(searchParams, state === 'empty-period'),
      };
    }

    if (pathname === '/api/products') {
      return { status: 200, json: buildProductsPage(searchParams) };
    }

    if (pathname === '/api/customers') {
      return { status: 200, json: buildCustomersPage(searchParams) };
    }

    if (pathname === '/api/customers/duplicate-candidates') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu ekranı yalnız yöneticiler kullanabilir.' } };
      }
      return { status: 200, json: buildDuplicateCandidatesPage(searchParams) };
    }

    if (pathname === '/api/customers/duplicate-reviews') {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu ekranı yalnız yöneticiler kullanabilir.' } };
      }
      return { status: 200, json: buildDuplicateReviewsPage(searchParams) };
    }

    const dupPairMatch = /^\/api\/customers\/duplicate-review-pairs\/([^/]+)\/([^/]+)$/.exec(pathname);
    if (dupPairMatch) {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu ekranı yalnız yöneticiler kullanabilir.' } };
      }
      if (row.startsWith('R39')) {
        if (state === 'record-not-found') {
          return { status: 404, json: { code: 'DUPLICATE_PAIR_NOT_FOUND', error: 'Karşılaştırılabilir müşteri çifti bulunamadı.' } };
        }
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Karşılaştırma geçici olarak yüklenemedi.' } };
        }
      }
      return { status: 200, json: buildDuplicateComparison(dupPairMatch[1], dupPairMatch[2]) };
    }

    const dupHistoryMatch = /^\/api\/customers\/duplicate-reviews\/([^/]+)\/history$/.exec(pathname);
    if (dupHistoryMatch) {
      if (role === 'STAFF') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu ekranı yalnız yöneticiler kullanabilir.' } };
      }
      return { status: 200, json: buildDuplicateHistoryPage(dupHistoryMatch[1]) };
    }

    const customerDetailMatch = /^\/api\/customers\/([^/]+)$/.exec(pathname);
    if (customerDetailMatch) {
      if (row.startsWith('R41')) {
        if (state === 'record-not-found') {
          return { status: 404, json: { code: 'CUSTOMER_NOT_FOUND', error: 'Müşteri bulunamadı.' } };
        }
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Müşteri detayı geçici olarak yüklenemedi.' } };
        }
      }
      const cid = customerDetailMatch[1];
      const cust = CUSTOMERS.find((c) => c.id === cid) ?? CUSTOMERS[0];
      const contactObj1 = buildCustomerContact(cust.id, CONTACTS[0].id, 0);
      const contactObj2 = buildCustomerContact(cust.id, CONTACTS[1].id, 1);
      const includeSecondContact = row.startsWith('R41') || row.startsWith('R42')
        || row.startsWith('F20') || row.startsWith('F21') || row.startsWith('F22');
      return {
        status: 200,
        json: {
          id: cust.id,
          organizationId: ORG_ID,
          name: cust.name,
          customerType: 'clinic',
          taxNumber: '1234567890',
          phone: '+902165550101',
          email: 'info@example.test',
          city: 'İstanbul',
          district: 'Kadıköy',
          address: 'Bağdat Cad. No: 120',
          assignedStaffUserId: USER_IDS.STAFF,
          status: 'active',
          version: 1,
          assignedStaffName: USERS.STAFF.name,
          primaryContact: { id: contactObj1.id, name: contactObj1.name, title: contactObj1.title },
          contacts: includeSecondContact ? [contactObj1, contactObj2] : [contactObj1],
          hasOperationHistory: true,
          openJobCount: role === 'STAFF' ? 1 : 2,
          completedJobCount: 1,
        },
      };
    }

    const customerJobsMatch = /^\/api\/customers\/([^/]+)\/jobs$/.exec(pathname);
    if (customerJobsMatch) {
      return { status: 200, json: buildCustomerJobsPage(customerJobsMatch[1], role, searchParams) };
    }

    const customerSummaryMatch = /^\/api\/customers\/([^/]+)\/operational-summary$/.exec(pathname);
    if (customerSummaryMatch) {
      return { status: 200, json: buildCustomerOperationalSummary(role) };
    }

    const customerContactDetailMatch = /^\/api\/customers\/([^/]+)\/contacts\/([^/]+)$/.exec(pathname);
    if (customerContactDetailMatch) {
      if (row.startsWith('R42')) {
        if (state === 'record-not-found') {
          return { status: 404, json: { code: 'CONTACT_NOT_FOUND', error: 'İlgili kişi bulunamadı.' } };
        }
        if (state === 'error') {
          return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'İlgili kişi geçici olarak yüklenemedi.' } };
        }
      }
      const [, cid, contactId] = customerContactDetailMatch;
      const idx = CONTACTS.findIndex((c) => c.id === contactId);
      return { status: 200, json: buildCustomerContact(cid, contactId, idx >= 0 ? idx : 0) };
    }

    const customerContactsMatch = /^\/api\/customers\/([^/]+)\/contacts$/.exec(pathname);
    if (customerContactsMatch) {
      const cid = customerContactsMatch[1];
      const items = CONTACTS.map((ct, idx) => ({
        id: ct.id,
        organizationId: ORG_ID,
        customerId: cid,
        name: ct.name,
        title: idx === 0 ? 'Başhekim' : 'Klinik Sorumlusu',
        phone: `+90532555010${idx + 1}`,
        email: `iletisim${idx + 1}@example.test`,
        isPrimary: idx === 0,
        isActive: true,
        version: 1,
      }));
      return { status: 200, json: pageOf(items, searchParams, 25) };
    }

    const customerEnrichmentMatch = /^\/api\/customers\/([^/]+)\/(enrichment|completeness)$/.exec(pathname);
    if (customerEnrichmentMatch) {
      if (customerEnrichmentMatch[2] === 'enrichment') {
        const allowStaffEnrich = row.startsWith('R41') || row.startsWith('F20')
          || row.startsWith('F21') || row.startsWith('F22');
        return {
          status: 200,
          json: {
            canEnrich: allowStaffEnrich ? role === 'STAFF' : role !== 'STAFF',
            canCreateContact: true,
          },
        };
      }
      return {
        status: 200,
        json: {
          missingInfo: state === 'waiting-approval-completeness' ? ['ACTIVE_CONTACT_MISSING'] : [],
        },
      };
    }

    if (/^\/api\/messaging\/conversations\/job\/[^/]+$/.test(pathname)) {
      return { status: 404, json: { code: 'NOT_FOUND', error: 'Konuşma bulunamadı.' } };
    }

    // R11 /settings/data-management
    if (pathname === '/api/admin/data-management/summary') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R11') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Veri yönetimi özeti geçici olarak yüklenemedi.' } };
      }
      return {
        status: 200,
        json: {
          customers: { total: 128, active: 102, prospect: 14, inactive: 12 },
          contacts: { total: 241, active: 230, inactive: 11 },
          products: { total: 86, active: 79, inactive: 7 },
          staff: { total: 9, active: 8, inactive: 1 },
        },
      };
    }

    // R12 /settings/data-management/backup-recovery (F15, F23)
    if (pathname === '/api/admin/backup-overview') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R12') && state === 'loading') return { hold: true };
      if (row.startsWith('R12') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Yedekleme yönetim bilgileri alınamadı.' } };
      }
      return { status: 200, json: buildBackupOverview(state) };
    }
    if (pathname === '/api/admin/backup-policy') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R12') && state === 'loading') return { hold: true };
      if (row.startsWith('R12') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Yedekleme politikası alınamadı.' } };
      }
      return { status: 200, json: buildBackupPolicy() };
    }
    if (pathname === '/api/admin/backup-storage') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R12') && state === 'loading') return { hold: true };
      if (row.startsWith('R12') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Depolama durumu alınamadı.' } };
      }
      return { status: 200, json: buildBackupStorage() };
    }
    if (pathname === '/api/health/backup') {
      if (row.startsWith('R12') && state === 'loading') return { hold: true };
      if (row.startsWith('R12') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Yedekleme sağlığı alınamadı.' } };
      }
      return { status: 200, json: buildBackupHealth(state) };
    }
    if (pathname === '/api/admin/backups') {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      if (row.startsWith('R12') && state === 'loading') return { hold: true };
      if (row.startsWith('R12') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Yedek geçmişi alınamadı.' } };
      }
      return { status: 200, json: buildBackupsPage(state) };
    }
    const backupDetailMatch = /^\/api\/admin\/backups\/([^/]+)$/.exec(pathname);
    if (backupDetailMatch) {
      if (role !== 'ADMIN') {
        return { status: 403, json: { code: 'FORBIDDEN', error: 'Bu işlem için yetkiniz yok.' } };
      }
      const run = BACKUP_RUNS.find((entry) => entry.id === backupDetailMatch[1]) ?? BACKUP_RUNS[0];
      return { status: 200, json: run };
    }

    // R03 /messages (and F19)
    if (pathname === '/api/messaging/conversations') {
      if (row.startsWith('R03') && state === 'loading') return { hold: true };
      if (row.startsWith('R03') && state === 'error') {
        return { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Konuşmalar geçici olarak yüklenemedi.' } };
      }
      if (row.startsWith('R03') && state === 'empty') {
        return { status: 200, json: { items: [], nextCursor: null } };
      }
      return { status: 200, json: { items: buildMessagingConversations(role), nextCursor: null } };
    }
    if (pathname === '/api/messaging/unread-count') {
      if (row.startsWith('R03') && state === 'loading') return { hold: true };
      return { status: 200, json: { unreadCount: state === 'empty' ? 0 : 2 } };
    }
    if (pathname === '/api/messaging/recipients') {
      return { status: 200, json: { items: buildMessagingRecipients() } };
    }
    const msgListMatch = /^\/api\/messaging\/conversations\/([^/]+)\/messages$/.exec(pathname);
    if (msgListMatch) {
      return { status: 200, json: { items: buildMessagingMessages(msgListMatch[1]), nextCursor: null } };
    }

    return null;
  };
}

const BACKUP_RUNS = [
  {
    id: '91000000-0000-4000-8000-000000000001',
    status: 'SUCCESS',
    phase: 'CLEANUP',
    origin: 'SCHEDULED',
    scope: 'FULL_DATA',
    retentionClass: 'DAILY',
    createdBy: null,
    createdAt: '2026-11-05T00:00:00.000Z',
    startedAt: '2026-11-05T00:00:12.000Z',
    completedAt: '2026-11-05T00:08:00.000Z',
    formatVersion: 1,
    remoteKey: 'org-a/backups/2026-11-05T00-00-00Z.tar.enc',
    sizeBytes: 18_452_000,
    sha256: 'a'.repeat(64),
    verifiedAt: '2026-11-05T00:07:30.000Z',
    warningCode: null,
    warningSummary: null,
    failureCode: null,
    failureSummary: null,
  },
  {
    id: '91000000-0000-4000-8000-000000000002',
    status: 'SUCCESS',
    phase: 'CLEANUP',
    origin: 'MANUAL',
    scope: 'DATABASE',
    retentionClass: 'MANUAL',
    createdBy: USER_IDS.ADMIN,
    createdAt: '2026-11-04T14:15:00.000Z',
    startedAt: '2026-11-04T14:15:05.000Z',
    completedAt: '2026-11-04T14:17:40.000Z',
    formatVersion: 1,
    remoteKey: 'org-a/backups/2026-11-04T14-15-00Z.tar.enc',
    sizeBytes: 6_291_456,
    sha256: 'b'.repeat(64),
    verifiedAt: '2026-11-04T14:17:20.000Z',
    warningCode: null,
    warningSummary: null,
    failureCode: null,
    failureSummary: null,
  },
];

function buildBackupOverview(state) {
  const verified = state === 'empty'
    ? null
    : (() => {
        const { remoteKey: _rk, sha256: _sha, ...summary } = BACKUP_RUNS[0];
        return summary;
      })();
  return {
    lastVerifiedBackup: verified,
    activeRun: null,
    nextScheduledAt: '2026-11-06T00:00:00.000Z',
    scheduleTimezone: 'Europe/Istanbul',
    worker: {
      workerHeartbeatAt: '2026-11-05T05:55:00.000Z',
      schedulerLastTickAt: '2026-11-05T05:50:00.000Z',
      lastScheduledFor: '2026-11-05T00:00:00.000Z',
    },
  };
}

function buildBackupPolicy() {
  return {
    id: '90000000-0000-4000-8000-000000000001',
    enabled: true,
    scheduleTimeLocal: '03:00',
    timezone: 'Europe/Istanbul',
    dailyRetention: 7,
    weeklyRetention: 4,
    monthlyRetention: 6,
    defaultScope: 'FULL_DATA',
    updatedAt: '2026-11-04T09:00:00.000Z',
    updatedBy: USER_IDS.ADMIN,
  };
}

function buildBackupStorage() {
  return {
    provider: 'CLOUDFLARE_R2',
    bucketAlias: 'opnex-prod-backup',
    prefix: 'org-a/backups',
    enabled: true,
    lastConnectionTestAt: '2026-11-05T05:00:00.000Z',
    lastConnectionTestOk: true,
  };
}

function buildBackupHealth(state) {
  return {
    status: 'ok',
    latestVerifiedAt: state === 'empty' ? null : '2026-11-05T00:07:30.000Z',
    latestScheduledVerifiedAt: state === 'empty' ? null : '2026-11-05T00:07:30.000Z',
    latestRunStatus: state === 'empty' ? null : 'SUCCESS',
    latestScheduledRunStatus: state === 'empty' ? null : 'SUCCESS',
    workerHeartbeatAt: '2026-11-05T05:55:00.000Z',
    schedulerLastTickAt: '2026-11-05T05:50:00.000Z',
  };
}

function buildBackupsPage(state) {
  if (state === 'empty') {
    return { items: [], nextCursor: null };
  }
  return { items: BACKUP_RUNS, nextCursor: null };
}

function buildMessagingRecipients() {
  return [
    { id: USER_IDS.ADMIN, name: USERS.ADMIN.name, role: 'ADMIN', isActive: true },
    { id: USER_IDS.MANAGER, name: USERS.MANAGER.name, role: 'MANAGER', isActive: true },
    { id: USER_IDS.STAFF, name: USERS.STAFF.name, role: 'STAFF', isActive: true },
    { id: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, role: 'STAFF', isActive: true },
  ];
}

function buildMessagingConversations(role) {
  const selfUser = USERS[role];
  const managerParticipant = { userId: USER_IDS.MANAGER, name: USERS.MANAGER.name, isActive: true };
  const adminParticipant = { userId: USER_IDS.ADMIN, name: USERS.ADMIN.name, isActive: true };
  const staffParticipant = { userId: USER_IDS.STAFF, name: USERS.STAFF.name, isActive: true };
  const otherParticipant = { userId: USER_IDS.OTHER_STAFF, name: OTHER_ASSIGNEE.name, isActive: true };
  const counterparty = role === 'STAFF' ? managerParticipant : staffParticipant;
  return [
    {
      id: '92000000-0000-4000-8000-000000000001',
      directKey: `job:${jobUuid(1)}`,
      contextType: 'JOB',
      jobId: jobUuid(1),
      jobTitle: 'Titanyum implant seti ve cerrahi frez teslimatı',
      customerId: CUSTOMERS[0].id,
      customerName: CUSTOMERS[0].name,
      title: null,
      participantName: counterparty.name,
      participantId: counterparty.userId,
      participantIsActive: true,
      participants: [managerParticipant, staffParticipant],
      unreadCount: 0,
      lastActivityAt: '2026-11-05T05:45:00.000Z',
      updatedAt: '2026-11-05T05:45:00.000Z',
    },
    {
      id: '92000000-0000-4000-8000-000000000002',
      directKey: `customer:${CUSTOMERS[1].id}`,
      contextType: 'CUSTOMER',
      jobId: null,
      jobTitle: null,
      customerId: CUSTOMERS[1].id,
      customerName: CUSTOMERS[1].name,
      title: 'İmplant konsinye stok yenileme planı',
      participantName: counterparty.name,
      participantId: counterparty.userId,
      participantIsActive: true,
      participants: [adminParticipant, managerParticipant, staffParticipant],
      unreadCount: 2,
      lastActivityAt: '2026-11-05T04:20:00.000Z',
      updatedAt: '2026-11-05T04:20:00.000Z',
    },
    {
      id: '92000000-0000-4000-8000-000000000003',
      directKey: 'context:GENERAL:92000000-0000-4000-8000-000000000003',
      contextType: 'GENERAL',
      jobId: null,
      jobTitle: null,
      customerId: null,
      customerName: null,
      title: 'Anadolu yakası haftalık klinik ziyaret koordinasyonu',
      participantName: selfUser.id === USER_IDS.ADMIN ? managerParticipant.name : adminParticipant.name,
      participantId: selfUser.id === USER_IDS.ADMIN ? managerParticipant.userId : adminParticipant.userId,
      participantIsActive: true,
      participants: [adminParticipant, managerParticipant, staffParticipant, otherParticipant],
      unreadCount: 0,
      lastActivityAt: '2026-11-04T16:30:00.000Z',
      updatedAt: '2026-11-04T16:30:00.000Z',
    },
  ];
}

function buildMessagingMessages(conversationId) {
  return [
    {
      id: '93000000-0000-4000-8000-000000000001',
      conversationId,
      organizationId: ORG_ID,
      senderUserId: USER_IDS.STAFF,
      senderName: USERS.STAFF.name,
      clientActionId: 'seed-msg-action-1',
      body: 'Anadolu Polikliniği teslimatı için cerrahi frez seti ve lot evrakları araçta hazır.',
      createdAt: '2026-11-05T05:15:00.000Z',
    },
    {
      id: '93000000-0000-4000-8000-000000000002',
      conversationId,
      organizationId: ORG_ID,
      senderUserId: USER_IDS.MANAGER,
      senderName: USERS.MANAGER.name,
      clientActionId: 'seed-msg-action-2',
      body: 'Teşekkürler, Dr. Ece Aydın saat 13:00 öncesi teslim teyidi istedi. Teslim sonrası irsaliyeyi sisteme işleyelim.',
      createdAt: '2026-11-05T05:45:00.000Z',
    },
  ];
}
