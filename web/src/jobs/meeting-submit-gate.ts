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
  | 'TYPED_FORM_REQUIRED'
  | 'DRAFT_READ_ONLY'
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

export function requiresTypedMeetingForm(readiness: SubmissionReadiness | null | undefined) {
  return !!readiness?.draftReadiness
    || !!readiness?.items.some((item) => item.code === 'TYPED_SUBMISSION_DISABLED');
}

export function deriveMeetingSubmitGate(input: {
  type: JobCard['type'];
  status: JobCard['status'];
  allowedCommands: readonly LifecycleCommand[];
  readiness: SubmissionReadiness | null | undefined;
  draftDirty: boolean;
  writeUncertain: boolean;
  canEditMeeting: boolean;
  savedDeclaration?: boolean;
  draftReadOnly?: boolean;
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
  if (input.draftReadOnly) {
    return {
      kind: 'DRAFT_READ_ONLY',
      message: 'Görüşme kaydı salt okunur. Şu anda düzenleme, teyit ve kontrole gönderme yapılamıyor.',
      action: null,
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
  if (requiresTypedMeetingForm(readiness)) {
    const draft = readiness.draftReadiness;
    if (input.savedDeclaration && draft?.ready && readiness.ready) return null;
    if (draft?.blocker === 'CONFIRMATION_REQUIRED' || (draft?.cell === 'T' && draft.preview
      && draft.fields.length === 1 && draft.fields[0] === 'followUpIntent')) {
      return {
        kind: 'TYPED_FORM_REQUIRED',
        message: draft.fields[0] === 'followUpIntent' ? 'Görüşme sonucunda takip kararınızı seçin.'
          : 'Takip planı için teyit gerekiyor. Görüşme sonucundaki planı inceleyin.',
        action: null,
      };
    }
    if (!draft || draft.fields.length || !input.savedDeclaration) {
      return {
        kind: 'TYPED_FORM_REQUIRED',
        message: 'Kontrole göndermek için görüşme sonucunu ve takip kararını kaydedin.',
        action: action(draft ? 'Görüşme taslağını düzenle' : 'Görüşme sonucunu gir'),
      };
    }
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
