import {
  DELIVERY_PURPOSES,
  JOB_ASSIGNMENT_OFFER_ACK_CODES,
  JOB_CARD_ENGAGEMENT_KINDS,
  JOB_CARD_PRIORITIES,
  type CustomerSchedulePreviewInput,
  type AvailableSlotsInput,
  type DeliveryPurpose,
  type FollowUpCreateInput,
  type JobAssignmentOfferAckCode,
  type JobCardCreateInput,
  type JobCardEngagementKind,
  type JobCardPriority,
  type JobCardType,
  type NormalizedJobCardCreateInput,
  type PastStartAcknowledgementInput,
  type ProductDeliveryCreateInput,
} from './types.js';
import { AppError } from '../../errors/index.js';
import { parseDeliveryQuantity } from './delivery-input.js';
import {
  boundedTrimmedString,
  isoDate,
  isoInstant,
  requireActionId,
  uuidString,
  validation,
} from './validation.js';
import { canonicalScheduledEnd } from './job-card-duration.js';

const COMMON_CREATE_FIELDS = [
  'clientActionId', 'type', 'title', 'description', 'customerId', 'contactId',
  'assignedTo', 'priority', 'dueDate', 'scheduledAt', 'pastStartAcknowledgement',
] as const;

const CREATE_FIELDS_BY_TYPE = {
  PRODUCT_DELIVERY: [...COMMON_CREATE_FIELDS, 'scheduledEndsAt', 'overrideReason'] as const,
  GENERAL_TASK: COMMON_CREATE_FIELDS,
  SALES_MEETING: [...COMMON_CREATE_FIELDS, 'scheduledEndsAt', 'engagementKind', 'overrideReason'] as const,
} as const;

const PRODUCT_DELIVERY_CREATE_FIELDS = [
  ...CREATE_FIELDS_BY_TYPE.PRODUCT_DELIVERY,
  'deliveryPurpose', 'deliveryNote', 'items',
] as const;
const MAX_INITIAL_DELIVERY_ITEMS = 25;

type CreateType = keyof typeof CREATE_FIELDS_BY_TYPE;

function exactRecord(value: unknown): Record<string, unknown> & { type: CreateType } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (record.type !== 'PRODUCT_DELIVERY' && record.type !== 'GENERAL_TASK'
    && record.type !== 'SALES_MEETING') {
    throw validation('type');
  }
  const allowed = CREATE_FIELDS_BY_TYPE[record.type];
  if (Object.keys(record).some((key) => !allowed.includes(key as never))) {
    throw validation('body');
  }
  return record as Record<string, unknown> & { type: CreateType };
}

function nullableText(value: unknown, field: string) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validation(field);
  return value.trim() || null;
}

function optionalUuid(value: unknown, field: string) {
  return value === undefined || value === null ? null : uuidString(value, field);
}

export function priority(value: unknown): JobCardPriority {
  if (value === undefined) return 'normal';
  if (!JOB_CARD_PRIORITIES.includes(value as JobCardPriority)) throw validation('priority');
  return value as JobCardPriority;
}

function dueDate(value: unknown) {
  return value === undefined || value === null ? null : isoDate(value, 'dueDate');
}

/**
 * Single SSOT for follow-up child dueDate: optional (null) except that a
 * SALES_MEETING child must never carry a dueDate (scheduledAt/scheduledEndsAt
 * are the scheduling source of truth).
 */
export function normalizeFollowUpDueDate(value: unknown, type: JobCardType): string | null {
  const normalized = dueDate(value);
  if (type === 'SALES_MEETING' && normalized !== null) throw validation('dueDate');
  return normalized;
}

function optionalScheduledAt(value: unknown) {
  if (value === undefined || value === null) return null;
  return isoInstant(value, 'scheduledAt');
}

export function requiredScheduledAt(value: unknown) {
  if (value === undefined || value === null) throw validation('scheduledAt');
  return isoInstant(value, 'scheduledAt');
}

export function canonicalScheduledEndsAt(
  type: 'PRODUCT_DELIVERY' | 'SALES_MEETING',
  value: unknown,
  scheduledAt: string,
) {
  const canonicalEnd = canonicalScheduledEnd(type, scheduledAt)!;
  if (value === undefined) return canonicalEnd;
  if (value === null) throw validation('scheduledEndsAt');
  const endsAt = isoInstant(value, 'scheduledEndsAt');
  if (endsAt !== canonicalEnd) {
    throw new AppError(
      'VALIDATION_ERROR',
      400,
      'Planlanan bitiş zamanı bu iş türünün kanonik süresiyle eşleşmelidir.',
      { fieldErrors: { scheduledEndsAt: 'scheduledEndsAt geçersizdir.' } },
    );
  }
  return endsAt;
}

function optionalOverrideReason(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw validation('overrideReason');
  return value.trim() || null;
}

/**
 * JOB-010 release 2b: the past-start acknowledgement a direct management
 * producer must supply when the planned start already passed. It is parsed on
 * every direct producer path and ignored when no offer needs it.
 */
export function parsePastStartAcknowledgement(
  value: unknown,
): PastStartAcknowledgementInput | null {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw validation('pastStartAcknowledgement');
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !['code', 'text'].includes(key))) {
    throw validation('pastStartAcknowledgement');
  }
  if (!JOB_ASSIGNMENT_OFFER_ACK_CODES.includes(record.code as JobAssignmentOfferAckCode)) {
    throw validation('pastStartAcknowledgement.code');
  }
  return {
    code: record.code as JobAssignmentOfferAckCode,
    text: boundedTrimmedString(record.text, 'pastStartAcknowledgement.text', 1, 2_000),
  };
}

function parseEngagementKind(value: unknown): JobCardEngagementKind {
  if (value === undefined) return 'SALES_MEETING';
  if (!JOB_CARD_ENGAGEMENT_KINDS.includes(value as JobCardEngagementKind)) {
    throw validation('engagementKind');
  }
  return value as JobCardEngagementKind;
}

export function parseJobCardCreateInput(value: unknown): NormalizedJobCardCreateInput {
  const input = exactRecord(value);
  const contactId = optionalUuid(input.contactId, 'contactId');
  if (input.type === 'PRODUCT_DELIVERY' && contactId !== null) {
    throw validation('contactId');
  }
  // JOB-010 release 2b: only an explicitly supplied acknowledgement is
  // carried, so an existing create intent keeps its exact normalized shape.
  const pastStartAcknowledgement = parsePastStartAcknowledgement(
    input.pastStartAcknowledgement,
  );
  const common = {
    clientActionId: requireActionId(input.clientActionId),
    title: boundedTrimmedString(input.title, 'title', 1, 255),
    description: nullableText(input.description, 'description'),
    contactId,
    assignedTo: uuidString(input.assignedTo, 'assignedTo'),
    priority: priority(input.priority),
    dueDate: dueDate(input.dueDate),
    ...(pastStartAcknowledgement ? { pastStartAcknowledgement } : {}),
  };
  if (input.type === 'PRODUCT_DELIVERY') {
    const scheduledAt = requiredScheduledAt(input.scheduledAt);
    return {
      ...common,
      type: input.type,
      contactId: null,
      customerId: uuidString(input.customerId, 'customerId'),
      scheduledAt,
      scheduledEndsAt: canonicalScheduledEndsAt(input.type, input.scheduledEndsAt, scheduledAt),
      overrideReason: optionalOverrideReason(input.overrideReason),
    };
  }
  if (input.type === 'SALES_MEETING') {
    // Active planning SSOT is scheduledAt + scheduledEndsAt; dueDate is not written on create.
    const scheduledAt = requiredScheduledAt(input.scheduledAt);
    return {
      ...common,
      type: input.type,
      customerId: uuidString(input.customerId, 'customerId'),
      dueDate: null,
      scheduledAt,
      scheduledEndsAt: canonicalScheduledEndsAt(input.type, input.scheduledEndsAt, scheduledAt),
      engagementKind: parseEngagementKind(input.engagementKind),
      overrideReason: optionalOverrideReason(input.overrideReason),
    };
  }
  return {
    ...common,
    type: input.type,
    customerId: optionalUuid(input.customerId, 'customerId'),
    scheduledAt: optionalScheduledAt(input.scheduledAt),
  };
}

export function parseInitialDeliveryItems(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_INITIAL_DELIVERY_ITEMS) {
    throw validation('items');
  }
  const seen = new Set<string>();
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw validation('items');
    const record = entry as Record<string, unknown>;
    if (Object.keys(record).some((key) => !['productId', 'quantity'].includes(key))) {
      throw validation('items');
    }
    const productId = uuidString(record.productId, 'items.productId');
    if (seen.has(productId)) throw validation('items');
    seen.add(productId);
    return { productId, quantity: parseDeliveryQuantity(record.quantity, 'items.quantity') };
  });
}

export function parseDeliveryPurpose(value: unknown): DeliveryPurpose {
  if (!DELIVERY_PURPOSES.includes(value as DeliveryPurpose)) throw validation('deliveryPurpose');
  return value as DeliveryPurpose;
}

function parseDeliveryNote(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || value.trim().length > 4_000) throw validation('deliveryNote');
  return value.trim() || null;
}

export function parseProductDeliveryCreateInput(value: unknown): ProductDeliveryCreateInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (record.type !== 'PRODUCT_DELIVERY'
    || Object.keys(record).some((key) => !PRODUCT_DELIVERY_CREATE_FIELDS.includes(key as never))) {
    throw validation('body');
  }
  const { deliveryPurpose: rawPurpose, deliveryNote: rawNote, items: rawItems, ...jobCard } = record;
  // Delivery-only fields keep their original validation order ahead of the
  // shared JobCard create contract.
  const deliveryPurpose = parseDeliveryPurpose(rawPurpose);
  const deliveryNote = parseDeliveryNote(rawNote);
  const normalized = parseJobCardCreateInput(jobCard);
  if (normalized.type !== 'PRODUCT_DELIVERY') throw validation('type');
  return {
    ...normalized,
    deliveryPurpose,
    deliveryNote,
    items: parseInitialDeliveryItems(rawItems),
  };
}

const FOLLOW_UP_COMMON_FIELDS = [
  'clientActionId', 'type', 'title', 'followUpInstructions', 'scheduledAt',
  'assignedTo', 'priority', 'dueDate', 'contactId', 'overrideReason',
  'pastStartAcknowledgement',
] as const;

/** Initial delivery lines are created atomically with the child JobCard. */
const FOLLOW_UP_DELIVERY_FIELDS = ['deliveryPurpose', 'deliveryNote', 'items'] as const;

const FOLLOW_UP_FIELDS_BY_TYPE = {
  PRODUCT_DELIVERY: [...FOLLOW_UP_COMMON_FIELDS, ...FOLLOW_UP_DELIVERY_FIELDS] as const,
  GENERAL_TASK: FOLLOW_UP_COMMON_FIELDS,
  SALES_MEETING: [...FOLLOW_UP_COMMON_FIELDS, 'engagementKind'] as const,
} as const;

function exactFollowUpRecord(value: unknown): Record<string, unknown> & { type: CreateType } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (record.type !== 'PRODUCT_DELIVERY' && record.type !== 'GENERAL_TASK'
    && record.type !== 'SALES_MEETING') {
    throw validation('type');
  }
  const allowed = FOLLOW_UP_FIELDS_BY_TYPE[record.type];
  if (Object.keys(record).some((key) => !allowed.includes(key as never))) {
    throw validation('body');
  }
  return record as Record<string, unknown> & { type: CreateType };
}

function followUpInstructions(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(
      'FOLLOW_UP_INSTRUCTIONS_REQUIRED',
      400,
      'Takip talimatları zorunludur.',
    );
  }
  return boundedTrimmedString(value, 'followUpInstructions', 1, 4_000);
}

function requiredEngagementKind(value: unknown): JobCardEngagementKind {
  if (!JOB_CARD_ENGAGEMENT_KINDS.includes(value as JobCardEngagementKind)) {
    throw validation('engagementKind');
  }
  return value as JobCardEngagementKind;
}

export function parseFollowUpCreateInput(value: unknown): FollowUpCreateInput {
  const input = exactFollowUpRecord(value);
  const contactId = optionalUuid(input.contactId, 'contactId');
  if (input.type === 'PRODUCT_DELIVERY' && contactId !== null) {
    throw validation('contactId');
  }
  const pastStartAcknowledgement = parsePastStartAcknowledgement(
    input.pastStartAcknowledgement,
  );
  const common = {
    clientActionId: requireActionId(input.clientActionId),
    type: input.type,
    title: boundedTrimmedString(input.title, 'title', 1, 255),
    followUpInstructions: followUpInstructions(input.followUpInstructions),
    assignedTo: uuidString(input.assignedTo, 'assignedTo'),
    priority: priority(input.priority),
    dueDate: normalizeFollowUpDueDate(input.dueDate, input.type),
    contactId,
    overrideReason: optionalOverrideReason(input.overrideReason),
    ...(pastStartAcknowledgement ? { pastStartAcknowledgement } : {}),
  };
  if (input.type === 'PRODUCT_DELIVERY') {
    // PRODUCT_REQUIREMENTS.md: a Product Delivery cannot reach approval without
    // delivery lines, and the browser has no post-create line editor. The
    // follow-up create path therefore carries the same initial batch contract as
    // the normal delivery create (shared purpose/note/items parsers).
    return {
      ...common,
      type: input.type,
      contactId: null,
      scheduledAt: requiredScheduledAt(input.scheduledAt),
      engagementKind: null,
      deliveryPurpose: parseDeliveryPurpose(input.deliveryPurpose),
      deliveryNote: parseDeliveryNote(input.deliveryNote),
      items: parseInitialDeliveryItems(input.items),
    };
  }
  if (input.type === 'SALES_MEETING') {
    return {
      ...common,
      type: input.type,
      dueDate: null,
      scheduledAt: requiredScheduledAt(input.scheduledAt),
      engagementKind: requiredEngagementKind(input.engagementKind),
    };
  }
  return {
    ...common,
    type: input.type,
    scheduledAt: optionalScheduledAt(input.scheduledAt),
    engagementKind: null,
  };
}

export type { JobCardCreateInput };

const PREVIEW_FIELDS = ['engagementKind', 'type', 'customerId', 'scheduledAt', 'jobCardId'] as const;

/**
 * Types eligible for customer-schedule preview. WEEKLY_REPORT is deliberately
 * absent: it has no customer-schedule semantics and its public creation path
 * stays closed until the Weekly Report creation slice.
 */
const PREVIEWABLE_JOB_TYPES = ['PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING'] as const;

/** Parse the generic customer-schedule preview body. jobCardId is optional (edit preview). */
export function parseCustomerSchedulePreviewInput(value: unknown): CustomerSchedulePreviewInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !PREVIEW_FIELDS.includes(key as never))) {
    throw validation('body');
  }
  if (!PREVIEWABLE_JOB_TYPES.includes(record.type as (typeof PREVIEWABLE_JOB_TYPES)[number])) {
    throw validation('type');
  }
  return {
    type: record.type as JobCardType,
    engagementKind: record.engagementKind == null ? null : parseEngagementKind(record.engagementKind),
    customerId: optionalUuid(record.customerId, 'customerId'),
    scheduledAt: requiredScheduledAt(record.scheduledAt),
    jobCardId: record.jobCardId === undefined || record.jobCardId === null
      ? null
      : uuidString(record.jobCardId, 'jobCardId'),
  };
}

const AVAILABLE_SLOTS_FIELDS = [
  'type', 'customerId', 'assignedTo', 'scheduledAt', 'scheduledEndsAt', 'jobCardId',
  'expectedJobVersion',
] as const;

function expectedJobVersion(value: unknown) {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    throw validation('expectedJobVersion');
  }
  return value as number;
}

export function parseAvailableSlotsInput(value: unknown): AvailableSlotsInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw validation('body');
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => !AVAILABLE_SLOTS_FIELDS.includes(key as never))) {
    throw validation('body');
  }
  if (record.type !== 'SALES_MEETING' && record.type !== 'PRODUCT_DELIVERY') {
    throw validation('type');
  }
  const scheduledAt = requiredScheduledAt(record.scheduledAt);
  const scheduledEndsAt = record.scheduledEndsAt === undefined
    ? undefined
    : isoInstant(record.scheduledEndsAt, 'scheduledEndsAt');
  if (scheduledEndsAt !== undefined && Date.parse(scheduledEndsAt) <= Date.parse(scheduledAt)) {
    throw validation('scheduledEndsAt');
  }
  const jobCardId = record.jobCardId === undefined || record.jobCardId === null
    ? null
    : uuidString(record.jobCardId, 'jobCardId');
  const parsedExpectedJobVersion = record.expectedJobVersion === undefined
    ? undefined
    : expectedJobVersion(record.expectedJobVersion);
  if (parsedExpectedJobVersion !== undefined && jobCardId === null) {
    throw validation('expectedJobVersion');
  }
  return {
    type: record.type,
    customerId: uuidString(record.customerId, 'customerId'),
    assignedTo: uuidString(record.assignedTo, 'assignedTo'),
    scheduledAt,
    scheduledEndsAt,
    jobCardId,
    ...(parsedExpectedJobVersion === undefined
      ? {}
      : { expectedJobVersion: parsedExpectedJobVersion }),
  };
}
