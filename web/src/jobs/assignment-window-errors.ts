import { ApiError } from '../services/api';

/**
 * JOB-010 release 2b: server codes the assignment window answers with. The
 * server owns every rule and every state check; the web only turns the code
 * into a sentence an operator can act on. Unknown codes keep the server text.
 */
const ASSIGNMENT_WINDOW_MESSAGES: Record<string, string> = {
  ACCEPTANCE_WINDOW_CLOSED:
    'Kabul süresi doldu. İş yöneticinin listesine düştü; yönetici yeni bir atama teklifi açabilir.',
  ASSIGNMENT_WINDOW_TOO_SHORT:
    'Planlanan zaman aralığı atama için çok kısa. Yöneticinin teslim veya görüşme zamanını ileri alması gerekir.',
  CUSTOMER_TIME_MANAGEMENT_ONLY:
    'Müşteri zamanını yalnızca yönetici değiştirebilir. Planlanan zaman için yöneticinizle görüşün.',
  ASSIGNMENT_OFFER_ALREADY_OPEN:
    'Bu iş için süresi geçmemiş bir atama teklifi var. Önce personelin yanıtı beklenir.',
  ASSIGNMENT_OFFER_NOT_OPEN:
    'Yanıtlanacak açık bir atama teklifi yok. İş güncellenmiş olabilir; en güncel durumu yükleyin.',
  ASSIGNMENT_WINDOW_DISABLED:
    'Atama kabul penceresi şu anda etkin değil.',
};

/**
 * A rejected answer means the offer moved on the server (deadline passed or
 * another actor acted), so the detail must reload instead of keeping a stale
 * offer and stale buttons on screen.
 */
const ASSIGNMENT_WINDOW_STALE_CODES: readonly string[] = [
  'ACCEPTANCE_WINDOW_CLOSED',
  'ASSIGNMENT_OFFER_NOT_OPEN',
  'ASSIGNMENT_OFFER_ALREADY_OPEN',
  'CUSTOMER_TIME_MANAGEMENT_ONLY',
];

export function isAssignmentWindowStaleError(caught: unknown): boolean {
  return caught instanceof ApiError && ASSIGNMENT_WINDOW_STALE_CODES.includes(caught.code);
}

export const STRUCTURED_VERSION_CONFLICT_REASONS = [
  'MEETING_EVIDENCE_EXISTS',
  'MEETING_RESET_CONFIRMATION_REQUIRED',
  'OUTCOME_REVIEW_OPEN',
  'OUTCOME_REVIEW_CONFLICT',
  'OUTCOME_CORRECTION_NOT_ALLOWED',
  'HELD_SLOT_CHANGED',
  'HELD_SLOT_ELAPSED',
  'HELD_SLOT_EXPIRED_DECISION_REQUIRED',
  'HELD_SLOT_REPLACEMENT_INVALID',
  'HELD_SLOT_RELEASE_MATCHES_HELD_TIME',
  'HELD_SLOT_MISMATCH',
] as const;

export type StructuredVersionConflictReason =
  (typeof STRUCTURED_VERSION_CONFLICT_REASONS)[number];

export function structuredVersionConflictReason(
  error: unknown,
): StructuredVersionConflictReason | null {
  if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') return null;
  const reason = error.details?.reason;
  return typeof reason === 'string'
    && (STRUCTURED_VERSION_CONFLICT_REASONS as readonly string[]).includes(reason)
    ? reason as StructuredVersionConflictReason
    : null;
}

export function versionConflictMessage(error: ApiError, fallback: string): string {
  return structuredVersionConflictReason(error) && error.message.trim()
    ? error.message
    : fallback;
}

export function meetingResetConflictReason(error: ApiError) {
  const reason = structuredVersionConflictReason(error);
  return reason === 'MEETING_EVIDENCE_EXISTS' || reason === 'MEETING_RESET_CONFIRMATION_REQUIRED'
    ? reason : null;
}

export function assignmentWindowErrorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    return ASSIGNMENT_WINDOW_MESSAGES[caught.code] ?? caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}
