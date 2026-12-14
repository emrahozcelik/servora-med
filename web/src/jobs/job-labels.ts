import type {
  AssignmentOfferCloseReason,
  AssignmentOfferState,
  AssignmentOfferUrgentReason,
  AssignmentReasonCode,
  AssignmentSuggestedSolution,
  ChangeRequestReasonCode,
  DeliveryPurpose,
  JobCardActivityStatus,
  JobCardEngagementKind,
  JobCardInvalidationReasonCode,
  JobCardStatus,
  JobCardType,
  PastStartAcknowledgementCode,
} from './jobs-api';
import { activeWorkflowPresentation } from './job-status-presentation';

export const jobTypeLabels: Record<JobCardType, string> = {
  PRODUCT_DELIVERY: 'Ürün teslimi',
  GENERAL_TASK: 'Genel görev',
  SALES_MEETING: 'Satış görüşmesi',
  WEEKLY_REPORT: 'Haftalık rapor',
  SALE: 'Satış kaydı',
};

/** Display database decimals in Turkish without rounding or changing the submitted string. */
export function deliveryQuantityLabel(quantity: string): string {
  const match = /^(\d+)\.(\d+)$/.exec(quantity);
  if (!match) return quantity;
  const fraction = match[2].replace(/0+$/, '');
  return fraction ? match[1] + ',' + fraction : match[1];
}

/** Neutral label for a job type this client does not recognise. */
export const UNKNOWN_JOB_TYPE_LABEL = 'Diğer';

/**
 * The type labels above, viewed as a plain code -> label lookup so an
 * unvalidated string can be resolved without casting it to `JobCardType`.
 */
const JOB_TYPE_LABELS_BY_CODE: Readonly<Record<string, string>> = jobTypeLabels;

/**
 * Fail-soft label for a job type that arrives as an unvalidated string.
 *
 * `WeeklySourceWorkItem.type` is a tolerant `string`: a frozen submission
 * snapshot may carry values this client does not know. Unknown values degrade
 * to a neutral label instead of crashing or leaking the raw enum to the user.
 */
export function jobTypeLabel(type: string): string {
  return JOB_TYPE_LABELS_BY_CODE[type] ?? UNKNOWN_JOB_TYPE_LABEL;
}

export const JOB_CARD_ENGAGEMENT_LABELS = {
  SALES_MEETING: 'Satış görüşmesi',
  CUSTOMER_VISIT: 'Müşteri / kurum ziyareti',
  PRODUCT_DEMO: 'Ürün tanıtımı',
  TRAINING: 'Eğitim',
  FOLLOW_UP: 'Takip görüşmesi',
  OTHER: 'Diğer',
} satisfies Record<JobCardEngagementKind, string>;

export function jobEngagementLabel(kind: JobCardEngagementKind | null | undefined): string {
  if (!kind) return jobTypeLabels.SALES_MEETING;
  return JOB_CARD_ENGAGEMENT_LABELS[kind];
}

/** Canonical delivery purpose labels (DOM-001 vocabulary). */
export const DELIVERY_PURPOSE_LABELS: Record<DeliveryPurpose, string> = {
  SALE: 'Satış',
  SAMPLE: 'Numune',
  CONSIGNMENT: 'Konsinye',
  RETURN: 'İade',
  OTHER: 'Diğer',
};

/** Current JobCard presentation labels; PLANNED remains readable for legacy data only. */
export const jobStatusLabels: Record<JobCardActivityStatus, string> = {
  NEW: activeWorkflowPresentation.NEW.label,
  ACCEPTED: activeWorkflowPresentation.ACCEPTED.label,
  PLANNED: 'Planlandı',
  IN_PROGRESS: activeWorkflowPresentation.IN_PROGRESS.label,
  WAITING_APPROVAL: activeWorkflowPresentation.WAITING_APPROVAL.label,
  REVISION_REQUESTED: activeWorkflowPresentation.REVISION_REQUESTED.label,
  COMPLETED: 'Tamamlandı',
  CANCELLED: 'İptal edildi',
  INVALIDATED: 'Geçersiz',
};

/** Immutable wording for status transitions already recorded in the activity timeline. */
export const historicalJobStatusLabels: Record<JobCardActivityStatus, string> = {
  NEW: 'Atandı',
  ACCEPTED: 'Kabul edildi',
  PLANNED: 'Planlandı',
  IN_PROGRESS: 'Uygulanıyor',
  WAITING_APPROVAL: 'Yönetici kontrolünde',
  REVISION_REQUESTED: 'Düzeltme istendi',
  COMPLETED: 'Tamamlandı',
  CANCELLED: 'İptal edildi',
  INVALIDATED: 'Geçersiz',
};

export function jobCardStatusLabel(status: JobCardStatus): string {
  return jobStatusLabels[status];
}

export const jobCardInvalidationReasonLabels: Record<JobCardInvalidationReasonCode, string> = {
  DUPLICATE: 'Yinelenen kayıt',
  WRONG_CUSTOMER: 'Yanlış müşteriye bağlı',
  CREATED_BY_MISTAKE: 'Yanlışlıkla oluşturuldu',
  TRAINING_OR_TEST_RECORD: 'Eğitim / test kaydı',
  OTHER: 'Diğer',
};

export function jobCardInvalidationReasonLabel(
  code: JobCardInvalidationReasonCode | null | undefined,
): string {
  return code ? jobCardInvalidationReasonLabels[code] : 'Bilgi kaydedilmemiş';
}

/**
 * JOB-010 release 2a Staff change/termination request reasons. The code list
 * lives in `jobs-api`; labels stay here with the other presentation copy.
 */
export const changeRequestReasonLabels: Record<ChangeRequestReasonCode, string> = {
  CUSTOMER_CHANGED_MIND: 'Müşteri fikrini değiştirdi',
  CUSTOMER_POSTPONED: 'Müşteri erteledi',
  CUSTOMER_ABSENT: 'Müşteri / ilgili kişi yerinde değildi',
  WRONG_PRODUCT: 'Ürün veya kayıt bilgisi hatalı',
  MISSING_STOCK_OR_EQUIPMENT: 'Stok veya ekipman eksik',
  VISIT_NOT_POSSIBLE: 'Ziyaret / teslim gerçekleştirilemedi',
  OTHER: 'Diğer',
};

export function changeRequestReasonLabel(
  code: ChangeRequestReasonCode | null | undefined,
): string {
  return code ? changeRequestReasonLabels[code] : 'Neden belirtilmedi';
}

/** Recorded management decisions; historical rows may carry CANCELLED or SUPERSEDED. */
export const changeRequestResolutionLabels: Record<string, string> = {
  CORRECTED: 'Düzeltildi',
  RESCHEDULED: 'Yeniden planlandı',
  LINKED_JOB_CREATED: 'Bağlı yeni iş oluşturuldu',
  REJECTED: 'Reddedildi',
  ACKNOWLEDGED_ONLY: 'Kayda alındı ve kapatıldı',
  MEETING_HELD: 'Görüşme gerçekleşti',
  CANCELLED: 'İptal ile kapatıldı',
  SUPERSEDED: 'Sonraki işlemle kapatıldı',
};

export function changeRequestResolutionLabel(resolution: string): string {
  return changeRequestResolutionLabels[resolution] ?? 'İşlemle kapatıldı';
}

/**
 * JOB-010 release 2b assignment offer copy. The codes live in `jobs-api`; these
 * labels are the only place the offer vocabulary becomes Turkish.
 */
export const assignmentOfferStateLabels: Record<AssignmentOfferState, string> = {
  OPEN: 'Yanıt bekliyor',
  ACCEPTED: 'Kabul edildi',
  DECLINED: 'Reddedildi',
  RELEASED: 'Geri bırakıldı',
  EXPIRED: 'Yanıtlanmadı',
  WITHDRAWN: 'Geri çekildi',
};

export function assignmentOfferStateLabel(state: AssignmentOfferState): string {
  return assignmentOfferStateLabels[state];
}

/** Urgent reasons: the customer commitment is at risk. */
export const assignmentOfferUrgentReasonLabels: Record<AssignmentOfferUrgentReason, string> = {
  SHORT_NOTICE: 'Kısa süre',
  START_PASSED: 'Başlangıç geçti',
};

export function assignmentOfferUrgentReasonLabel(
  reason: AssignmentOfferUrgentReason | null | undefined,
): string | null {
  return reason ? assignmentOfferUrgentReasonLabels[reason] : null;
}

/** Staff decline/release reasons. */
export const assignmentReasonLabels: Record<AssignmentReasonCode, string> = {
  SCHEDULE_CONFLICT: 'Plan çakışması',
  ON_LEAVE: 'İzinli / müsait değilim',
  OUT_OF_TOWN: 'Şehir dışındayım',
  TOO_FAR: 'Konum çok uzak',
  CUSTOMER_POSTPONED: changeRequestReasonLabels.CUSTOMER_POSTPONED,
  WRONG_PRODUCT: changeRequestReasonLabels.WRONG_PRODUCT,
  MISSING_STOCK_OR_EQUIPMENT: 'Stok veya ekipman eksik',
  OTHER: 'Diğer',
};

export function assignmentReasonLabel(code: AssignmentReasonCode | null | undefined): string {
  return code ? assignmentReasonLabels[code] : 'Neden belirtilmedi';
}

/** RESCUE-002: the typed solution the Staff member proposes. */
export const assignmentSuggestedSolutionLabels: Record<AssignmentSuggestedSolution, string> = {
  RESCHEDULE_SELF: 'Başka bir zamanda kendim yapabilirim',
  REASSIGN: 'Başka bir personele verilsin',
  CORRECT_DETAILS: 'İş bilgileri düzeltilsin',
  CANCEL_REQUEST: 'İptal edilmesini öneriyorum',
  MANAGEMENT_DECIDES: 'Yönetici karar versin',
};

export function assignmentSuggestedSolutionLabel(
  code: AssignmentSuggestedSolution | null | undefined,
): string {
  return code ? assignmentSuggestedSolutionLabels[code] : 'Öneri belirtilmedi';
}

/**
 * Recorded offer close reasons: the Staff answers above plus every management
 * closer the server can store on a withdrawn offer.
 */
export const assignmentOfferCloseReasonLabels: Record<AssignmentOfferCloseReason, string> = {
  SCHEDULE_CONFLICT: 'Plan çakışması',
  ON_LEAVE: 'İzinli / müsait değil',
  OUT_OF_TOWN: 'Şehir dışında',
  TOO_FAR: 'Konum çok uzak',
  CUSTOMER_POSTPONED: changeRequestReasonLabels.CUSTOMER_POSTPONED,
  WRONG_PRODUCT: changeRequestReasonLabels.WRONG_PRODUCT,
  MISSING_STOCK_OR_EQUIPMENT: 'Stok veya ekipman eksik',
  OTHER: 'Diğer',
  REASSIGNED: 'Sorumlu personel değiştirildi',
  RESCHEDULED: 'Yeniden planlandı',
  CANCELLED: 'İş iptal edildi',
  INVALIDATED: 'İş geçersiz kılındı',
  OFFBOARDING_TRANSFER: 'Personel devri',
  PLANNED_WINDOW_PASSED: 'Planlanan zaman penceresi geçti',
};

export function assignmentOfferCloseReasonLabel(
  reason: AssignmentOfferCloseReason | null | undefined,
): string | null {
  return reason ? assignmentOfferCloseReasonLabels[reason] : null;
}

/** Management acknowledgement codes for an already-passed planned start. */
export const pastStartAcknowledgementLabels: Record<PastStartAcknowledgementCode, string> = {
  CUSTOMER_CONFIRMED_LATER_TIME: 'Müşteri daha ileri bir saati onayladı',
  CUSTOMER_WAITING: 'Müşteri bekliyor',
  OTHER: 'Diğer',
};

export function pastStartAcknowledgementLabel(
  code: PastStartAcknowledgementCode | null | undefined,
): string {
  return code ? pastStartAcknowledgementLabels[code] : 'Onay nedeni belirtilmedi';
}

export const JOB_CARD_ACTIVITY_EVENTS = [
  'WEEKLY_REPORT_REMOVED',
  'SALE_FROM_VISIT_CREATED', 'SALE_DETAILS_UPDATED', 'SALE_ITEM_ADDED', 'SALE_ITEM_UPDATED', 'SALE_ITEM_REMOVED', 'SALE_DELIVERY_CREATED',
  'JOB_CREATED', 'JOB_ASSIGNED', 'JOB_PLANNED', 'JOB_ACCEPTED', 'JOB_STARTED',
  'JOB_PAST_MEETING_RECORDED',
  'JOB_SUBMITTED_FOR_APPROVAL', 'JOB_APPROVED', 'JOB_REVISION_REQUESTED',
  'JOB_RESUMED', 'JOB_CANCELLED', 'JOB_INVALIDATED', 'JOB_FIELDS_UPDATED', 'DELIVERY_ITEM_ADDED',
  'DELIVERY_ITEM_UPDATED', 'DELIVERY_ITEM_REMOVED', 'NOTE_ADDED',
  'MEETING_DETAILS_UPDATED',
  'JOB_APPROVAL_WITHDRAWN',
  'JOB_SUBMISSION_REMINDER_SENT', 'JOB_SUBMISSION_AUTO_REMINDER_SENT',
  'JOB_SUBMISSION_AUTO_ESCALATION_SENT',
  'JOB_START_REMINDER_SENT', 'JOB_APPROVAL_WAIT_ALERT_SENT', 'JOB_PENDING_ACCEPTANCE_ALERT_SENT',
  'JOB_OVERDUE_ENDED_BY_EXTENSION',
  'JOB_EARLY_START_AUTHORIZED',
  'JOB_CHANGE_REQUESTED', 'JOB_CHANGE_REQUEST_RESOLVED',
  'JOB_ASSIGNMENT_OFFER_OPENED', 'JOB_ASSIGNMENT_DECLINED', 'JOB_ASSIGNMENT_RELEASED',
  'JOB_ASSIGNMENT_OFFER_EXPIRED', 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
  'JOB_ASSIGNMENT_REMINDER_SENT',
  'JOB_OUTCOME_REVIEW_REQUESTED', 'JOB_OUTCOME_REVIEW_ANSWERED', 'JOB_OUTCOME_REVIEW_CHANGED',
] as const;

export type KnownJobCardActivityEvent = (typeof JOB_CARD_ACTIVITY_EVENTS)[number];

const LABELS: Record<KnownJobCardActivityEvent, string> = {
  WEEKLY_REPORT_REMOVED: 'Haftalık rapor kaldırıldı',
  SALE_FROM_VISIT_CREATED: 'Ziyaretten satış kaydı oluşturuldu',
  SALE_DETAILS_UPDATED: 'Satış bilgileri düzeltildi',
  SALE_ITEM_ADDED: 'Satış ürünü eklendi',
  SALE_ITEM_UPDATED: 'Satış miktarı düzeltildi',
  SALE_ITEM_REMOVED: 'Satış ürünü kaldırıldı',
  SALE_DELIVERY_CREATED: 'Satıştan teslim işi açıldı',
  JOB_CREATED: 'İş oluşturuldu',
  JOB_ASSIGNED: 'Atanan personel değiştirildi',
  JOB_PLANNED: 'İş planlandı',
  JOB_ACCEPTED: 'İş kabul edildi',
  JOB_STARTED: 'İş başlatıldı',
  JOB_PAST_MEETING_RECORDED: 'Geçmiş görüşme kaydedildi',
  JOB_SUBMITTED_FOR_APPROVAL: 'Kontrole gönderildi',
  JOB_APPROVED: 'Kontrol tamamlandı',
  JOB_REVISION_REQUESTED: 'Düzeltme için geri gönderildi',
  JOB_RESUMED: 'İş yeniden başlatıldı',
  JOB_CANCELLED: 'İş iptal edildi',
  JOB_INVALIDATED: 'İş geçersiz kılındı',
  JOB_FIELDS_UPDATED: 'İş bilgileri güncellendi',
  DELIVERY_ITEM_ADDED: 'Teslim ürünü eklendi',
  DELIVERY_ITEM_UPDATED: 'Teslim ürünü güncellendi',
  DELIVERY_ITEM_REMOVED: 'Teslim ürünü kaldırıldı',
  NOTE_ADDED: 'Operasyon notu eklendi',
  MEETING_DETAILS_UPDATED: 'Görüşme sonucu güncellendi',
  JOB_APPROVAL_WITHDRAWN: 'Kontrolden geri çekildi',
  JOB_SUBMISSION_REMINDER_SENT: 'Onaya gönderme hatırlatması gönderildi',
  JOB_SUBMISSION_AUTO_REMINDER_SENT: 'Otomatik onaya gönderme hatırlatması',
  JOB_SUBMISSION_AUTO_ESCALATION_SENT: 'Yöneticiye gecikme bildirimi',
  JOB_START_REMINDER_SENT: 'Başlangıç hatırlatması gönderildi',
  JOB_APPROVAL_WAIT_ALERT_SENT: 'Onay beklemesi uyarısı gönderildi',
  JOB_PENDING_ACCEPTANCE_ALERT_SENT: 'Kabul bekleyen iş uyarısı gönderildi',
  JOB_OVERDUE_ENDED_BY_EXTENSION: 'Gecikme, tarih uzatılmasıyla sonlandırıldı',
  JOB_EARLY_START_AUTHORIZED: 'Erken başlama izni verildi',
  JOB_CHANGE_REQUESTED: 'Personel düzenleme / sonlandırma önerisi gönderdi',
  JOB_CHANGE_REQUEST_RESOLVED: 'Personel önerisi karara bağlandı',
  JOB_ASSIGNMENT_OFFER_OPENED: 'Görev için kabul teklifi açıldı',
  JOB_ASSIGNMENT_DECLINED: 'Personel görevi reddetti',
  JOB_ASSIGNMENT_RELEASED: 'Personel görevi geri bıraktı',
  JOB_ASSIGNMENT_OFFER_EXPIRED: 'Kabul süresi yanıtsız geçti',
  JOB_ASSIGNMENT_REMINDER_SENT: 'Personele kabul hatırlatması gönderildi',
  JOB_ASSIGNMENT_OFFER_WITHDRAWN: 'Kabul teklifi geri çekildi',
  JOB_OUTCOME_REVIEW_REQUESTED: 'Teslimat sonucu istendi',
  JOB_OUTCOME_REVIEW_ANSWERED: 'Personele sonuç bildirimi yanıtlandı',
  JOB_OUTCOME_REVIEW_CHANGED: 'Sonuçlandırma incelemesi güncellendi',
};

export function isKnownJobCardActivityEvent(value: string): value is KnownJobCardActivityEvent {
  return JOB_CARD_ACTIVITY_EVENTS.includes(value as KnownJobCardActivityEvent);
}

export function jobActivityLabel(eventType: string) {
  return isKnownJobCardActivityEvent(eventType)
    ? LABELS[eventType]
    : 'İş kaydında bir işlem yapıldı';
}
