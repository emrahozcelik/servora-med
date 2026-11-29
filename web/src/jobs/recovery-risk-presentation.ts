import type { SignalGlyphName } from '../ui/signal-icons';
import { formatRecoveryInstant } from './assignment-transfer-helpers';
import { assignmentOfferStateLabel } from './job-labels';
import type {
  JobRecoveryRisk,
  RecoveryRiskLevel,
  RecoveryRiskReason,
  RecoveryRiskReasonCode,
} from './jobs-api';

/**
 * JOB-015 / RESCUE-004/D3B presentation only. Risk is an advisory management
 * read model: the server owns level, reasons, boundaries and the next
 * evaluation instant. This module never derives severity or a missing fact
 * locally, and it never turns an absent or unsupported payload into NORMAL.
 */

export const RECOVERY_RISK_LEVEL_LABELS: Record<RecoveryRiskLevel, string> = {
  CRITICAL: 'Kritik',
  HIGH: 'Yüksek',
  WATCH: 'İzlemede',
  UNKNOWN: 'Bilinmiyor',
  NORMAL: 'Normal',
  NOT_APPLICABLE: 'Uygulanamaz',
};

const LEVEL_TONES: Record<
  Exclude<RecoveryRiskLevel, 'NOT_APPLICABLE'>,
  { modifier: string; glyph: SignalGlyphName }
> = {
  CRITICAL: { modifier: 'critical', glyph: 'exclamation' },
  HIGH: { modifier: 'high', glyph: 'exclamation' },
  WATCH: { modifier: 'watch', glyph: 'clock' },
  UNKNOWN: { modifier: 'unknown', glyph: 'circle' },
  NORMAL: { modifier: 'normal', glyph: 'check' },
};

export const RECOVERY_RISK_REASON_LABELS: Record<RecoveryRiskReasonCode, string> = {
  APPOINTMENT_END_REACHED_UNACCEPTED:
    'Randevu bitiş sınırına ulaşıldı; atama henüz kabul edilmedi',
  LATE_START_BOUNDARY_REACHED: 'Planlanan bitiş sınırına ulaşıldı',
  APPOINTMENT_START_REACHED_UNACCEPTED:
    'Randevu başlangıç sınırına ulaşıldı; atama henüz kabul edilmedi',
  OFFER_START_PASSED: 'Atama teklifinin başlangıç saati geçti',
  APPOINTMENT_START_REACHED_REQUEST_OPEN:
    'Randevu başlangıç sınırına ulaşıldı; açık değişiklik talebi var',
  APPOINTMENT_APPROACHING_UNRESOLVED:
    'Randevu yaklaşıyor; çözülmemiş bir atama veya talep var',
  OFFER_SHORT_NOTICE: 'Kısa süreli atama teklifi yanıt bekliyor',
  OFFER_EXPIRED: 'Atama teklifinin yanıt süresi doldu',
  OFFER_PLANNED_WINDOW_PASSED:
    'Atama teklifi planlanan zaman penceresi geçtiği için kapandı',
  ACCEPTED_START_NOT_RECORDED:
    'Randevu başlangıç sınırına ulaşıldı; başlangıç kaydı yok',
  OFFER_RESPONSE_DUE_SOON: 'Atama teklifinin yanıt süresi dolmak üzere',
  OFFER_DECLINED: 'Atama teklifi reddedildi',
  OFFER_RELEASED: 'Atama teklifi serbest bırakıldı',
  OPEN_CHANGE_REQUEST: 'Açık personel değişiklik talebi var',
  MISSING_PLANNED_START: 'Planlanan başlangıç bilgisi eksik',
  MISSING_PLANNED_END: 'Planlanan bitiş bilgisi eksik',
  INVALID_PLANNED_INTERVAL: 'Planlanan zaman aralığı geçersiz',
  MISSING_OFFER: 'Geçerli atama teklifi yok',
  OFFER_NOT_ACTIONABLE: 'Atama teklifi mevcut atama için işlem uygun değil',
};

const SOURCE_LABELS: Record<RecoveryRiskReason['source'], string> = {
  SCHEDULE: 'Planlanan zaman',
  OFFER: 'Atama teklifi',
  CHANGE_REQUEST: 'Değişiklik talebi',
};

const LEVEL_SUMMARIES: Record<Exclude<RecoveryRiskLevel, 'NOT_APPLICABLE'>, string> = {
  CRITICAL: 'Doğrulanmış kritik bir müdahale sınırı var.',
  HIGH: 'Doğrulanmış, yaklaşan bir müdahale sınırı var.',
  WATCH: 'Doğrulanmış, izlenmesi gereken bir durum var.',
  UNKNOWN: 'Bazı zaman veya teklif bilgileri doğrulanamıyor.',
  NORMAL: 'Doğrulanmış risk nedeni yok.',
};

export type RecoveryRiskFact = {
  label: string;
  value: string;
  dateTime?: string;
};

export type RecoveryRiskReasonPresentation = {
  key: string;
  code: RecoveryRiskReasonCode;
  source: RecoveryRiskReason['source'];
  sourceId: string | null;
  sourceLabel: string;
  level: RecoveryRiskLevel;
  levelLabel: string;
  label: string;
  facts: RecoveryRiskFact[];
};

export type RecoveryRiskPresentation = {
  level: Exclude<RecoveryRiskLevel, 'NOT_APPLICABLE'>;
  levelLabel: string;
  summary: string;
  toneModifier: string;
  glyph: SignalGlyphName;
  evaluatedAt: string;
  nextEvaluationAt: string | null;
  reasons: RecoveryRiskReasonPresentation[];
};

function instantFact(label: string, value: string | null): RecoveryRiskFact | null {
  if (value === null) return null;
  return { label, value: formatRecoveryInstant(value), dateTime: value };
}

function scheduleFacts(reason: Extract<RecoveryRiskReason, { source: 'SCHEDULE' }>) {
  const facts: RecoveryRiskFact[] = [];
  const start = instantFact('Planlanan başlangıç', reason.facts.scheduledAt);
  const end = instantFact('Planlanan bitiş', reason.facts.scheduledEndsAt);
  const boundary = instantFact('İlgili müdahale sınırı', reason.facts.boundaryAt);
  if (start) facts.push(start);
  if (end) facts.push(end);
  // The boundary can equal the start or end the row already prints. Keep one
  // copy so a single instant is never repeated inside the same reason.
  if (boundary && boundary.dateTime !== start?.dateTime && boundary.dateTime !== end?.dateTime) {
    facts.push(boundary);
  }
  return facts;
}

function offerFacts(reason: Extract<RecoveryRiskReason, { source: 'OFFER' }>) {
  const facts: RecoveryRiskFact[] = [];
  const state = reason.facts.state;
  facts.push({
    label: 'Teklif durumu',
    value: state === null ? 'Geçerli teklif yok' : assignmentOfferStateLabel(state),
  });
  if (reason.facts.urgentReason !== null) {
    facts.push({
      label: 'Öncelik nedeni',
      value: reason.facts.urgentReason === 'START_PASSED'
        ? 'Başlangıç saati geçmiş'
        : 'Kısa süreli teklif',
    });
  }
  const due = instantFact('Yanıt için son', reason.facts.acceptanceDueAt);
  const decision = instantFact('Karar zamanı', reason.facts.decisionSinceAt);
  const boundary = instantFact('İlgili müdahale sınırı', reason.facts.boundaryAt);
  if (due) facts.push(due);
  if (decision && decision.dateTime !== due?.dateTime) facts.push(decision);
  if (boundary && boundary.dateTime !== due?.dateTime
    && boundary.dateTime !== decision?.dateTime) {
    facts.push(boundary);
  }
  return facts;
}

function changeRequestFacts(reason: Extract<RecoveryRiskReason, { source: 'CHANGE_REQUEST' }>) {
  const facts: RecoveryRiskFact[] = [];
  const requested = instantFact('Talep zamanı', reason.facts.requestedAt);
  const boundary = instantFact('İlgili müdahale sınırı', reason.facts.boundaryAt);
  if (requested) facts.push(requested);
  if (boundary && boundary.dateTime !== requested?.dateTime) facts.push(boundary);
  return facts;
}

function reasonFacts(reason: RecoveryRiskReason): RecoveryRiskFact[] {
  switch (reason.source) {
    case 'SCHEDULE':
      return scheduleFacts(reason);
    case 'OFFER':
      return offerFacts(reason);
    case 'CHANGE_REQUEST':
      return changeRequestFacts(reason);
  }
}

function reasonKey(reason: RecoveryRiskReason): string {
  return `${reason.source}:${reason.sourceId ?? 'none'}:${reason.code}`;
}

/**
 * Converts one validated server risk payload into display data. `null` means
 * the payload is absent, NOT_APPLICABLE, or (defensively) malformed: the
 * caller must not render a risk state or infer NORMAL from that absence.
 */
export function resolveRecoveryRiskPresentation(
  risk: JobRecoveryRisk | undefined,
): RecoveryRiskPresentation | null {
  if (risk === undefined) return null;
  if (risk.policyVersion !== 1) return null;
  if (risk.overallLevel === 'NOT_APPLICABLE') return null;
  const tone = LEVEL_TONES[risk.overallLevel];
  const reasons = risk.reasons.map((reason) => ({
    key: reasonKey(reason),
    code: reason.code,
    source: reason.source,
    sourceId: reason.sourceId,
    sourceLabel: SOURCE_LABELS[reason.source],
    level: reason.level,
    levelLabel: RECOVERY_RISK_LEVEL_LABELS[reason.level],
    label: RECOVERY_RISK_REASON_LABELS[reason.code],
    facts: reasonFacts(reason),
  }));
  return {
    level: risk.overallLevel,
    levelLabel: RECOVERY_RISK_LEVEL_LABELS[risk.overallLevel],
    summary: LEVEL_SUMMARIES[risk.overallLevel],
    toneModifier: tone.modifier,
    glyph: tone.glyph,
    evaluatedAt: risk.evaluatedAt,
    nextEvaluationAt: risk.nextEvaluationAt,
    reasons,
  };
}

/**
 * The recommendation can only speak about risk when the canonical snapshot is
 * current. A stale or failed refresh is exposed as unknown, never as the last
 * level carried forward into a new decision.
 */
export function recoveryRiskVerificationLabel(input: {
  hasRisk: boolean;
  stale: boolean;
  refreshing: boolean;
}): string | null {
  if (!input.hasRisk) return null;
  if (input.refreshing) return 'Risk bilgisi doğrulanıyor…';
  if (input.stale) {
    return 'Risk bilgisi güncel değil; son doğrulanmış değerlendirme gösteriliyor.';
  }
  return null;
}
