import type { JobCard, LifecycleCommand, SubmissionReadiness } from './jobs-api';

/**
 * VISIT-SUBMIT-001: client-side UX guard for submitting a SALES_MEETING.
 *
 * `allowedCommands` answers "may this viewer submit?"; `submissionReadiness`
 * answers "is the saved record ready?". A new submission needs both, plus a
 * clean, confirmed meeting draft. The server stays the only validation
 * authority (MEETING_NOT_READY is unchanged); this guard only keeps the UI
 * from inviting a submission the server will reject. Missing or unknown
 * readiness fails safe (blocked).
 */
export type MeetingSubmitGateKind =
  | 'WRITE_UNCERTAIN'
  | 'DRAFT_DIRTY'
  | 'READINESS_UNKNOWN'
  | 'MEETING_RESULT_MISSING'
  | 'REQUIREMENTS_MISSING';

export type MeetingSubmitGate = {
  kind: MeetingSubmitGateKind;
  message: string;
  /** Opens the existing meeting result editor; null when it cannot help. */
  action: { label: string } | null;
};

const MEETING_FIELDS = new Set([
  'meetingAt', 'outcome', 'meetingSummary', 'unsuccessfulReason', 'nextFollowUpAt',
]);

export function deriveMeetingSubmitGate(input: {
  type: JobCard['type'];
  status: JobCard['status'];
  allowedCommands: readonly LifecycleCommand[];
  readiness: SubmissionReadiness | null | undefined;
  draftDirty: boolean;
  writeUncertain: boolean;
  canEditMeeting: boolean;
}): MeetingSubmitGate | null {
  if (input.type !== 'SALES_MEETING' || input.status !== 'IN_PROGRESS'
    || !input.allowedCommands.includes('SUBMIT_FOR_APPROVAL')) return null;
  const action = (label: string) => (input.canEditMeeting ? { label } : null);
  if (input.writeUncertain) {
    return {
      kind: 'WRITE_UNCERTAIN',
      message: 'Görüşme kaydının sonucu doğrulanamadı. Kontrole göndermeden önce kaydı inceleyin.',
      action: action('Kaydı incele'),
    };
  }
  if (input.draftDirty) {
    return {
      kind: 'DRAFT_DIRTY',
      message: 'Kaydedilmemiş görüşme değişiklikleri var. Kontrole göndermeden önce kaydedin.',
      action: action('Düzenlemeye devam et'),
    };
  }
  const readiness = input.readiness ?? null;
  if (readiness === null) {
    return {
      kind: 'READINESS_UNKNOWN',
      message: 'Kontrole hazırlık durumu doğrulanamadı. Güncel bilgiler yüklendiğinde tekrar deneyin.',
      action: null,
    };
  }
  if (readiness.ready === true) return null;
  const meetingMissing = readiness.items.some((item) => item.state !== 'met'
    && item.field !== undefined && MEETING_FIELDS.has(item.field));
  if (meetingMissing) {
    return {
      kind: 'MEETING_RESULT_MISSING',
      message: 'Kontrole göndermek için önce görüşme sonucunu kaydedin.',
      action: action('Görüşme sonucunu gir'),
    };
  }
  return {
    kind: 'REQUIREMENTS_MISSING',
    message: 'Kontrole hazırlık maddeleri tamamlanmadan gönderilemez.',
    action: null,
  };
}
