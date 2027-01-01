import { requiresMandatoryFollowUpProposal } from './follow-up-policy.js';
import { k3LegacyProjection } from './meeting-reader-policy.js';
import type { SubmissionProof } from './meeting-submission.js';
import { evaluateDraft, routineEffect, type StoredMeeting } from './meeting-draft.js';
import { AppError } from '../../errors/index.js';
import { isRetrospectiveMeetingTimeValid } from './policy.js';
import { MAX_SALE_ITEMS, saleQuantity } from './sale-input.js';
import { isSaleTimeValid } from './sale-policy.js';
import type { SubmissionReader } from './repository.js';
import { evaluateWeeklyReport } from '../weekly-reports/submission.js';
import {
  DELIVERY_PURPOSES,
  MEETING_OUTCOMES,
  UNSUCCESSFUL_VISIT_REASON_CODES,
  type JobCard,
  type JobCardActor,
  type MeetingDetailField,
  type SubmissionReadiness,
  type SubmissionRequirement,
} from './types.js';

export type SubmissionEvaluation = {
  meetingProof?: SubmissionProof;
  readiness: SubmissionReadiness;
  failure: AppError | null;
  meetingDetails?: StoredMeeting | null;
};

function readiness(
  evaluatedAt: Date,
  items: SubmissionRequirement[],
  failure: AppError | null,
  meetingDetails?: StoredMeeting | null,
): SubmissionEvaluation {
  return {
    readiness: {
      evaluatedAt: evaluatedAt.toISOString(),
      ready: items.every((item) => item.state === 'met'),
      items,
    },
    failure,
    ...(meetingDetails !== undefined ? { meetingDetails } : {}),
  };
}

function assigneeFailure(assigneeRequirement: SubmissionRequirement): AppError | null {
  if (assigneeRequirement.state === 'met') return null;
  return new AppError(
    'ASSIGNEE_NOT_ELIGIBLE',
    400,
    'Atanan personel aktif ve uygun olmalıdır.',
  );
}

async function evaluateDelivery(
  reader: SubmissionReader,
  actor: JobCardActor,
  jobCard: JobCard,
  evaluatedAt: Date,
  assigneeRequirement: SubmissionRequirement,
): Promise<SubmissionEvaluation> {
  const customer = jobCard.customerId === null ? null
    : await reader.getSubmissionCustomer(actor.organizationId, jobCard.customerId);
  const customerState = jobCard.customerId === null ? 'missing'
    : !customer || customer.organizationId !== actor.organizationId
      || customer.status === 'inactive' ? 'invalid' : 'met';
  const deliveryItems = await reader.getSubmissionDeliveryItems(
    actor.organizationId,
    jobCard.id,
  );
  const deliveryItemsValid = deliveryItems.length > 0 && deliveryItems.every((item) =>
    Boolean(item.productId)
    && DELIVERY_PURPOSES.includes(item.deliveryPurpose)
    && item.deliveredAt instanceof Date
    && !Number.isNaN(item.deliveredAt.valueOf())
    && Number.isFinite(item.quantity)
    && item.quantity > 0);
  const items: SubmissionRequirement[] = [
    { code: 'CUSTOMER_ELIGIBLE', state: customerState, field: 'customerId' },
    assigneeRequirement,
    { code: 'DELIVERY_ITEM_PRESENT', state: deliveryItems.length ? 'met' : 'missing',
      field: 'deliveryItems' },
    { code: 'DELIVERY_ITEMS_VALID', state: deliveryItems.length === 0 ? 'missing'
      : deliveryItemsValid ? 'met' : 'invalid', field: 'deliveryItems' },
  ];
  const failure = customerState !== 'met'
    ? new AppError('DELIVERY_NOT_READY', 400,
      'Ürün teslimi için geçerli müşteri zorunludur.')
    : assigneeFailure(assigneeRequirement)
      ?? (!deliveryItemsValid
        ? new AppError('DELIVERY_NOT_READY', 400,
          'Ürün teslimi onaya gönderilmek için gerekli bilgileri içermiyor.')
        : null);
  return readiness(evaluatedAt, items, failure);
}

async function evaluateMeeting(
  reader: SubmissionReader,
  actor: JobCardActor,
  jobCard: JobCard,
  evaluatedAt: Date,
  assigneeRequirement: SubmissionRequirement,
): Promise<SubmissionEvaluation> {
  const customer = jobCard.customerId === null ? null
    : await reader.getSubmissionCustomer(actor.organizationId, jobCard.customerId);
  const customerRequirement: SubmissionRequirement = {
    code: 'CUSTOMER_ELIGIBLE',
    state: jobCard.customerId === null ? 'missing'
      : !customer || customer.organizationId !== actor.organizationId
        || customer.status === 'inactive' ? 'invalid' : 'met',
    field: 'customerId',
  };
  const details = await reader.getSubmissionMeetingDetails(
    actor.organizationId,
    jobCard.id,
  );
  let draftReadiness: ReturnType<typeof evaluateDraft> | undefined;
  let meetingProof: SubmissionProof | undefined;
  if (reader.meetingSource) {
    const sender = await reader.getAssignee(actor.organizationId, actor.id);
    if (!sender?.isActive || sender.role !== actor.role || sender.organizationId !== actor.organizationId) {
      throw new AppError('FORBIDDEN', 403, 'Gönderen yetkisi doğrulanamadı.');
    }
    if (!details?.draft) {
      const source = await reader.meetingSource(jobCard);
      if ((reader.meetingSource.paused && source !== 'UNKNOWN_LEGACY') || source === 'ROUTINE_ROOT' || source === 'ACTIVE_MEMBER' || source === 'HISTORICAL_MEMBER'
        || (source === 'NON_ROUTINE' && (await reader.meetingSource.oneOff?.()
          || requiresMandatoryFollowUpProposal({ ...jobCard, ...details })))) {
        return readiness(evaluatedAt, [assigneeRequirement, customerRequirement,
          { code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'draft' }],
        assigneeFailure(assigneeRequirement) ?? new AppError('MEETING_NOT_READY', 400,
          'Görüşmenin takip sınıfını tipli beyanla doğrulayın.'));
      }
    }
    if (details?.draft || !reader.meetingSource.paused) meetingProof = { canonicalInput: null, fixedAt: null };
  }
  if (details?.draft) {
    const source = await reader.meetingSource?.(jobCard);
    const oneOff = source === 'NON_ROUTINE' && await reader.meetingSource?.oneOff?.();
    draftReadiness = evaluateDraft({ ...jobCard, meetingSource: source, oneOff, routineReview: await reader.meetingSource?.routineReview?.() }, details, details.draft, details.timezone!,
      evaluatedAt, details.confirmation);
    const { cell, projection, confirmed } = draftReadiness;
    const permitted = cell === 'GY' ? !details.confirmation : cell === 'G0'
      ? source === 'NON_ROUTINE' && !details.confirmation && (oneOff || k3LegacyProjection({
        ...details.draft, engagementKind: details.declarationEngagementKind ?? null,
        legacyOutcome: details.outcome, legacyUnsuccessfulReason: details.unsuccessfulReason ?? null,
      }) === 'LOSSLESS')
      : (cell === 'G7' || cell === 'G14') && confirmed
        && (oneOff || source === 'ROUTINE_ROOT' || source === 'ACTIVE_MEMBER');
    if (!permitted || !projection || projection.outcome !== details.outcome
      || projection.unsuccessfulReason !== details.unsuccessfulReason
      || details.declarationEngagementKind !== jobCard.engagementKind || jobCard.status !== 'IN_PROGRESS') {
      const result = readiness(evaluatedAt, [assigneeRequirement, customerRequirement,
        { code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: draftReadiness.fields[0] }],
      assigneeFailure(assigneeRequirement) ?? new AppError('MEETING_NOT_READY', 400,
        'Tipli görüşme henüz gönderilemez.', { blocker: draftReadiness.blocker, fields: draftReadiness.fields }));
      return { ...result, readiness: { ...result.readiness, draftReadiness } };
    }
    if (cell === 'G7' || cell === 'G14') {
      const effect = routineEffect(jobCard, details.draft, details.meetingAt,
        details.timezone!, cell === 'G7' ? 7 : 14);
      meetingProof = { canonicalInput: effect.canonicalInput, fixedAt: effect.plan.fixedAt };
    }
  }
  const isRetrospective = (jobCard.retrospectiveRecordedAt ?? null) !== null;
  const acceptedAt = isRetrospective
    ? ((jobCard as { lifecycle?: { acceptedAt?: string | null } }).lifecycle?.acceptedAt
      ?? (await reader.getSubmissionLifecycleInstants?.(actor.organizationId, jobCard.id))?.acceptedAt
      ?? null)
    : null;
  const meetingAt = details?.meetingAt ? new Date(details.meetingAt) : null;
  const meetingAtValid = meetingAt !== null && !Number.isNaN(meetingAt.valueOf())
    && (isRetrospective
      ? isRetrospectiveMeetingTimeValid(meetingAt, { acceptedAt, requestTime: evaluatedAt })
      : meetingAt.valueOf() <= evaluatedAt.valueOf() + 15 * 60_000);
  // Do not invent a commercial outcome for a typed-only observation.
  const typedWithoutLegacyOutcome = (draftReadiness?.cell === 'GY' || draftReadiness?.cell === 'G7' || draftReadiness?.cell === 'G0')
    && (details?.draft?.typedOutcome === 'OTHER' || details?.draft?.typedOutcome === 'NONCOMMERCIAL_COMPLETED');
  const outcomeValid = details?.outcome !== null
    && details?.outcome !== undefined
    && MEETING_OUTCOMES.includes(details.outcome);
  const summaryPresent = Boolean(details?.meetingSummary?.trim());
  const unsuccessfulReasonPresent = details?.outcome !== 'FOLLOW_UP_REQUIRED'
    || UNSUCCESSFUL_VISIT_REASON_CODES.includes(details.unsuccessfulReason as (typeof UNSUCCESSFUL_VISIT_REASON_CODES)[number]);
  /**
   * JOB-010 release 2a (decision D1 §4): a visit that did not take place is
   * submitted with the existing `FOLLOW_UP_REQUIRED` outcome, a structured
   * unsuccessful reason and an EMPTY `meetingAt`. No meeting time is ever
   * fabricated; every other outcome still requires a valid one.
   * PM contract §6: a retrospective card records a meeting that took place,
   * so this exception never applies when `retrospectiveRecordedAt` is set.
   */
  const notHeldVisit = !isRetrospective
    && details?.outcome === 'FOLLOW_UP_REQUIRED'
    && unsuccessfulReasonPresent
    && details.meetingAt === null;
  const followUpValid = details?.nextFollowUpAt === null
    || (meetingAt !== null
      && !Number.isNaN(new Date(details!.nextFollowUpAt!).valueOf())
      && new Date(details!.nextFollowUpAt!).valueOf() > meetingAt.valueOf());

  const items: SubmissionRequirement[] = [
    customerRequirement,
    assigneeRequirement,
    { code: 'MEETING_TIME_VALID', state: notHeldVisit ? 'met'
      : details?.meetingAt === null || !details ? 'missing' : meetingAtValid ? 'met' : 'invalid',
    field: 'meetingAt' },
    { code: 'MEETING_OUTCOME_VALID', state: typedWithoutLegacyOutcome ? 'met' : details?.outcome === null || !details
      ? 'missing' : outcomeValid ? 'met' : 'invalid', field: 'outcome' },
    { code: 'MEETING_SUMMARY_PRESENT', state: summaryPresent ? 'met' : 'missing',
      field: 'meetingSummary' },
    ...(details?.outcome === 'FOLLOW_UP_REQUIRED' ? [{
      code: 'UNSUCCESSFUL_REASON_PRESENT' as const,
      state: unsuccessfulReasonPresent ? 'met' as const : 'missing' as const,
      field: 'unsuccessfulReason' as const,
    }] : []),
    { code: 'FOLLOW_UP_TIME_VALID', state: followUpValid ? 'met' : 'invalid',
      field: 'nextFollowUpAt' },
  ];

  let failure: AppError | null = null;
  if (
    jobCard.customerId === null
    || !customer
    || customer.organizationId !== actor.organizationId
  ) {
    failure = new AppError('CUSTOMER_NOT_FOUND', 404, 'Müşteri bulunamadı.');
  } else if (customer.status === 'inactive') {
    failure = new AppError('CUSTOMER_INACTIVE', 409, 'Pasif müşteri onaya gönderilemez.');
  } else if (assigneeRequirement.state !== 'met') {
    failure = assigneeFailure(assigneeRequirement);
  } else if (!details) {
    failure = new AppError(
      'INVARIANT_VIOLATION',
      500,
      'İş kaydının yapılandırılmış görüşme bilgileri bulunamadı.',
    );
  } else {
    const fieldErrors: Partial<Record<MeetingDetailField, string>> = {};
    if (!notHeldVisit) {
      if (meetingAt === null || Number.isNaN(meetingAt.valueOf())) {
        fieldErrors.meetingAt = 'Gerçekleşen görüşme zamanı zorunludur.';
      } else if (isRetrospective) {
        const acceptedDate = acceptedAt === null ? null : new Date(acceptedAt);
        if (acceptedDate === null || Number.isNaN(acceptedDate.valueOf())
          || meetingAt.valueOf() < acceptedDate.valueOf()) {
          fieldErrors.meetingAt = 'Görüşme zamanı kabul zamanından önce olamaz.';
        } else if (meetingAt.valueOf() > evaluatedAt.valueOf()) {
          fieldErrors.meetingAt = 'Görüşme zamanı şimdiki zamandan ileri olamaz.';
        }
      } else if (meetingAt.valueOf() > evaluatedAt.valueOf() + 15 * 60_000) {
        fieldErrors.meetingAt = 'Görüşme zamanı izin verilen gelecek toleransını aşıyor.';
      }
    }
    if (!typedWithoutLegacyOutcome && !outcomeValid) {
      fieldErrors.outcome = 'Görüşme sonucu zorunludur.';
    }
    if (details.meetingSummary === null || !details.meetingSummary.trim()) {
      fieldErrors.meetingSummary = 'Görüşme özeti zorunludur.';
    }
    if (details.outcome === 'FOLLOW_UP_REQUIRED' && !unsuccessfulReasonPresent) {
      fieldErrors.unsuccessfulReason = 'Takip gereken başarısız görüşme nedeni zorunludur.';
    }
    if (details.nextFollowUpAt !== null) {
      const followUp = new Date(details.nextFollowUpAt);
      if (meetingAt === null || Number.isNaN(followUp.valueOf())
        || followUp.valueOf() <= meetingAt.valueOf()) {
        fieldErrors.nextFollowUpAt = 'Takip zamanı görüşme zamanından sonra olmalıdır.';
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      failure = new AppError(
        'MEETING_NOT_READY',
        400,
        'Satış görüşmesi yapılandırılmış sonuç bilgileri tamamlanmalıdır.',
        { fieldErrors },
      );
    }
  }

  if (draftReadiness && reader.meetingSource?.paused) {
    items.push({ code: 'TYPED_SUBMISSION_DISABLED', state: 'invalid', field: 'draft' });
    failure ??= new AppError('MEETING_NOT_READY', 409, 'Yeni görüşme gönderimleri durduruldu.');
  }
  const result = readiness(evaluatedAt, items, failure, details);
  if (draftReadiness) {
    result.readiness.draftReadiness = { ...draftReadiness, ready: !failure, blocker: failure?.code ?? null };
  }
  return { ...result, meetingProof };
}

async function evaluateSale(
  reader: SubmissionReader, actor: JobCardActor, job: JobCard, time: Date,
  assigneeRequirement: SubmissionRequirement,
): Promise<SubmissionEvaluation> {
  const customer = job.customerId ? await reader.getSubmissionCustomer(actor.organizationId, job.customerId) : null;
  const customerState = !job.customerId ? 'missing'
    : !customer || customer.organizationId !== actor.organizationId || customer.status === 'inactive' ? 'invalid' : 'met';
  const sale = await reader.getSubmissionSale(actor.organizationId, job.id);
  const items = sale?.items ?? [];
  // SALE-002 R4: a details row exists (sale !== null) and its origin is either
  // genuinely standalone (no source) or the recorded source still exists.
  const originValid = Boolean(sale && (sale.sourceVisitId === null || sale.originValid));
  const timeValid = Boolean(sale && isSaleTimeValid(sale.soldAt, time));
  const itemsValid = items.length > 0 && items.length <= MAX_SALE_ITEMS
    && new Set(items.map((item) => item.productId)).size === items.length
    && items.every((item) => {
      try {
        return Boolean(item.productId && item.productNameSnapshot.trim())
          && saleQuantity(Number(item.quantity)) === item.quantity;
      } catch { return false; }
    });
  const requirements: SubmissionRequirement[] = [
    { code: 'CUSTOMER_ELIGIBLE', state: customerState, field: 'customerId' }, assigneeRequirement,
    { code: 'SALE_ORIGIN_VALID', state: originValid ? 'met' : 'invalid', field: 'saleOrigin' },
    { code: 'SALE_TIME_VALID', state: timeValid ? 'met' : 'invalid', field: 'soldAt' },
    { code: 'SALE_ITEM_PRESENT', state: items.length ? 'met' : 'missing', field: 'saleItems' },
    { code: 'SALE_ITEMS_VALID', state: items.length === 0 ? 'missing' : itemsValid ? 'met' : 'invalid', field: 'saleItems' },
  ];
  // SALE-002 §4.3 step 2: the error carries the same readiness items the
  // submission-readiness read model exposes, so a pair submission names what
  // the linked sale is still missing.
  const evaluation = readiness(time, requirements, null);
  return evaluation.readiness.ready ? evaluation : {
    ...evaluation,
    failure: new AppError(
      'SALE_NOT_READY',
      400,
      'Satış kaydı yönetici kontrolüne gönderilmek için hazır değil.',
      { readiness: evaluation.readiness },
    ),
  };
}

export async function evaluateSubmission(
  reader: SubmissionReader,
  actor: JobCardActor,
  jobCard: JobCard,
  evaluatedAt: Date,
): Promise<SubmissionEvaluation> {
  const assignee = await reader.getAssignee(actor.organizationId, jobCard.assignedTo);
  const assigneeRequirement: SubmissionRequirement = {
    code: 'ASSIGNEE_ELIGIBLE',
    state: assignee && assignee.organizationId === actor.organizationId
      && assignee.isActive && assignee.role === 'STAFF' ? 'met' : 'invalid',
    field: 'assignedTo',
  };
  if (jobCard.type === 'GENERAL_TASK') {    const titleLength = Array.from(jobCard.title.trim()).length;
    const items: SubmissionRequirement[] = [
      { code: 'TASK_TITLE_VALID', state: titleLength < 1 ? 'missing'
        : titleLength > 255 ? 'invalid' : 'met', field: 'title' },
      assigneeRequirement,
    ];
    const failure = items[0]!.state !== 'met'
      ? new AppError('VALIDATION_ERROR', 400, 'JobCard başlığı geçersiz.')
      : assigneeRequirement.state !== 'met'
        ? new AppError('ASSIGNEE_NOT_ELIGIBLE', 400, 'Atanan personel aktif ve uygun olmalıdır.')
        : null;
    return readiness(evaluatedAt, items, failure);
  }
  if (jobCard.type === 'WEEKLY_REPORT') {
    const { items, failure } = await evaluateWeeklyReport(
      reader, actor, jobCard, assigneeRequirement, assigneeFailure(assigneeRequirement),
    );
    return readiness(evaluatedAt, items, failure);
  }
  if (jobCard.type === 'SALE') return evaluateSale(reader, actor, jobCard, evaluatedAt, assigneeRequirement);
  if (jobCard.type === 'PRODUCT_DELIVERY') {
    return evaluateDelivery(reader, actor, jobCard, evaluatedAt, assigneeRequirement);
  }
  if (jobCard.type === 'SALES_MEETING') {
    return evaluateMeeting(reader, actor, jobCard, evaluatedAt, assigneeRequirement);
  }
  // A new JobCard type fails this assignment until it is handled explicitly.
  const unhandledType: never = jobCard.type;
  throw new Error(`Unhandled JobCard type: ${String(unhandledType)}`);
}

export function assertSubmissionReady(evaluation: SubmissionEvaluation) {
  if (evaluation.failure) throw evaluation.failure;
}

export async function validateSubmission(
  reader: SubmissionReader,
  actor: JobCardActor,
  jobCard: JobCard,
  requestTime: Date,
) {
  const evaluation = await evaluateSubmission(reader, actor, jobCard, requestTime);
  assertSubmissionReady(evaluation);
  return evaluation;
}
