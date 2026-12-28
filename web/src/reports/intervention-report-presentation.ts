import { assignmentReasonLabels, changeRequestReasonLabels } from '../jobs/job-labels';
import type { HistoryOutcome } from '../jobs/intervention-history-api';
import { formatDurationSeconds } from '../ui/duration';
import type { InterventionMetric, InterventionReportRow } from './intervention-report-api';

export const METRIC_LABELS: Record<InterventionMetric, string> = {
  REASONS: 'Müdahale nedenleri',
  DECISIONS: 'Yönetici karar süresi',
  ACCEPTANCE: 'Müdahale sonrası kabul',
  REPEAT: 'Tekrarlanan olumsuz teklif sonuçları',
  WAITING: 'Yönetici kararı bekleyenler',
  TRACKING: 'Personel yanıtı bekleyenler',
  CONTINUITY: 'Müdahale sonuçları ve süreklilik işlemleri',
};

export const CASE_LABELS = {
  ASSIGNMENT_OFFER: 'Atama teklifi',
  CHANGE_REQUEST: 'Personel talebi',
  UNACCEPTED_PAST_START: 'Başlangıcı geçmiş, kabul edilmemiş iş',
};

export const HISTORY_OUTCOME_LABELS: Record<HistoryOutcome, string> = {
  OFFER_DECLINED: 'Teklif reddedildi',
  OFFER_RELEASED: 'İş geri bırakıldı',
  OFFER_EXPIRED: 'Yanıt süresi doldu',
  OFFER_PLANNED_WINDOW_PASSED: 'Planlanan zaman geçti',
  OFFER_WITHDRAWN_AFTER_DEADLINE: 'Süre dolduktan sonra teklif geri çekildi',
  OFFER_URGENT_WITHDRAWN: 'Acil teklif geri çekildi',
  REQUEST_CLOSED_BY_CANCELLATION: 'Talep, iş iptal edilince kapandı',
  REQUEST_CORRECTION_RECORDED: 'Düzeltme kaydedildi',
  REQUEST_RESCHEDULE_RECORDED: 'Yeni zaman kaydedildi',
  REQUEST_LINK_RECORDED: 'Bağlantılı iş kaydedildi',
  REQUEST_REJECTED: 'Talep reddedildi',
  REQUEST_SUPERSEDED: 'Talep geçersiz kaldı',
  REQUEST_ACKNOWLEDGED: 'Talep alındı (düzeltme yok)',
  REQUEST_MEETING_HELD: 'Görüşme gerçekleşti beyanı',
};

export const DECISION_LABELS = {
  REASSIGN: 'Personel değiştirildi',
  RESCHEDULE: 'Yeniden planlandı (aynı personel)',
  REOFFER: 'Tekrar teklif edildi',
  PROPOSAL_ACCEPTED: 'Personelin zaman önerisi kabul edildi',
  CORRECTED: 'Düzeltme kaydedildi',
  RESCHEDULED: 'Yeni zaman kaydedildi',
  LINKED_JOB_CREATED: 'Bağlantılı iş oluşturuldu',
  REJECTED: 'Talep reddedildi',
  ACKNOWLEDGED_ONLY: 'Talep alındı (düzeltme yok)',
  MEETING_HELD: 'Görüşme gerçekleşti',
};

export const CONTINUITY_LABELS = {
  STAFF_CHANGED: DECISION_LABELS.REASSIGN,
  RESCHEDULED_SAME_STAFF: DECISION_LABELS.RESCHEDULE,
  REOFFERED: DECISION_LABELS.REOFFER,
  PROPOSAL_ACCEPTED: DECISION_LABELS.PROPOSAL_ACCEPTED,
  REPLACEMENT_VISIT_CREATED: 'Yerine ziyaret oluşturuldu',
  JOB_CANCELLED: 'İş iptal edildi',
  FOLLOW_UP_CYCLE_ENDED: 'Takip döngüsü sonlandırıldı',
};

export const ACCEPTANCE_LABELS = {
  ACCEPTED: 'Kabul edildi',
  DECLINED: 'Reddedildi',
  EXPIRED: 'Süresi doldu',
  OPEN: 'Yanıt bekleniyor',
  WITHDRAWN: 'Geri çekildi',
  UNKNOWN: 'Sonuç doğrulanamadı',
  PROPOSAL_ACCEPTED: 'Personelin zaman önerisi kabul edildi',
  UNVERIFIED: 'Müdahale ilişkisi doğrulanamadı',
};

export const NOT_MEASURABLE_LABELS = {
  NO_VERIFIED_DECISION: 'Doğrulanmış karar yok',
  INCONSISTENT_TIME: 'Zaman bilgisi tutarsız',
};

export function reasonLabel(source: 'ASSIGNMENT_OFFER' | 'CHANGE_REQUEST', code: string | null) {
  if (code === null) return null;
  const labels: Readonly<Record<string, string>> = source === 'ASSIGNMENT_OFFER' ? assignmentReasonLabels : changeRequestReasonLabels;
  return Object.hasOwn(labels, code) ? labels[code] : 'Neden doğrulanamadı';
}

export function reportRowKey(row: InterventionReportRow) {
  // A cancellation can contribute several actions for the same source/job.
  if (row.metric === 'CONTINUITY') return [row.sourceId, row.jobCardId, row.action, row.visitJobId].join(':');
  if ('sourceKind' in row) return `${row.sourceKind}:${row.sourceId}`;
  return row.sourceId;
}

const NUMBER = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const PERCENT = new Intl.NumberFormat('tr-TR', { style: 'percent', maximumFractionDigits: 1 });
export const formatReportNumber = (value: number) => NUMBER.format(value);
export function formatReportRate(rate: number | null) {
  if (rate === null) return 'Hesaplanamadı';
  if (rate > 0 && rate < 0.001) return `${PERCENT.format(0.001)}'den az`;
  return PERCENT.format(rate);
}

export function formatReportDuration(value: number | null) {
  if (value === null) return 'Hesaplanamadı';
  if (value < 60) return `${NUMBER.format(value)} saniye`;
  return formatDurationSeconds(value);
}

export function reportClock(timeZone: string) {
  return new Intl.DateTimeFormat('tr-TR', { timeZone, dateStyle: 'medium', timeStyle: 'short' });
}

export const REPORT_DAYS = new Intl.DateTimeFormat('tr-TR', { timeZone: 'UTC', dateStyle: 'medium' });
