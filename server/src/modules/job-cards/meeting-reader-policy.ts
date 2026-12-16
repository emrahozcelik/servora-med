import { meetingHistoryIntegrityViolation } from './meeting-history-evidence.js';

/**
 * ENG-2a pure reader policy.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md
 * §4.1.1 (K3 V1 lossless rule) and §4.3 (K2 classification). The reader never
 * re-derives a legacy value; it only compares the stored projection with K3.
 */

export type K3LegacyProjectionInput = {
  /** declaration_engagement_kind, falling back to the card engagement_kind. */
  engagementKind: string | null;
  occurrence: string | null;
  typedOutcome: string | null;
  notHeldReason: string | null;
  otherExplanation: string | null;
  followUpIntent: string | null;
  requestedChannel: string | null;
  endRequestReason: string | null;
  preferredAt: Date | string | null;
  customerConfirmedAt: Date | string | null;
  legacyOutcome: string | null;
  legacyUnsuccessfulReason: string | null;
};

export type K3LegacyProjection = 'LOSSLESS' | 'UPGRADE_REQUIRED' | 'INTEGRITY_VIOLATION';

export type K2Class = 'TYPED' | 'NOT_ENTERED' | 'LEGACY_HELD' | 'LEGACY_NOT_HELD_2A' | 'UNKNOWN_LEGACY';

const R_GROUP = new Set(['CUSTOMER_VISIT', 'FOLLOW_UP']);
const G0_GROUPS = new Set(['PRODUCT_DEMO', 'TRAINING', 'SALES_MEETING', 'OTHER']);
const NOT_HELD_REASONS = new Set([
  'CONTACT_NOT_AVAILABLE', 'CONTACT_BUSY', 'CUSTOMER_UNREACHABLE', 'REQUESTED_LATER', 'OTHER',
]);
const HELD_LEGACY: Record<string, string> = {
  INTERESTED: 'POSITIVE',
  DECISION_PENDING: 'NO_DECISION',
  NOT_INTERESTED: 'NOT_INTERESTED',
};
const HELD_WITHOUT_EQUIVALENT = new Set(['NONCOMMERCIAL_COMPLETED', 'OTHER']);

/** Fifteen-minute meeting-time tolerance of the legacy submit rule. */
const MEETING_TIME_TOLERANCE_MS = 15 * 60_000;

type K3Row =
  | { kind: 'MAPPED'; outcome: string; reason: string | null; representable: boolean }
  | { kind: 'NO_EQUIVALENT' }
  | { kind: 'INCOMPLETE' };

function k3Row(input: K3LegacyProjectionInput): K3Row {
  const { occurrence, typedOutcome, notHeldReason } = input;
  if (occurrence === 'HELD') {
    if (notHeldReason !== null || typedOutcome === null) return { kind: 'INCOMPLETE' };
    if (HELD_WITHOUT_EQUIVALENT.has(typedOutcome)) return { kind: 'NO_EQUIVALENT' };
    const outcome = HELD_LEGACY[typedOutcome];
    return outcome ? { kind: 'MAPPED', outcome, reason: null, representable: true } : { kind: 'INCOMPLETE' };
  }
  if (occurrence === 'NOT_HELD') {
    if (typedOutcome !== null || notHeldReason === null || !NOT_HELD_REASONS.has(notHeldReason)) {
      return { kind: 'INCOMPLETE' };
    }
    // NOT_HELD/OTHER carries a mandatory explanation that V1 cannot show.
    return {
      kind: 'MAPPED', outcome: 'FOLLOW_UP_REQUIRED', reason: notHeldReason,
      representable: notHeldReason !== 'OTHER',
    };
  }
  return { kind: 'INCOMPLETE' };
}

export function k3LegacyProjection(input: K3LegacyProjectionInput): K3LegacyProjection {
  const semantic = [
    input.occurrence, input.typedOutcome, input.notHeldReason, input.otherExplanation,
    input.followUpIntent, input.requestedChannel, input.endRequestReason, input.preferredAt,
    input.customerConfirmedAt,
  ];
  if (semantic.every((value) => value === null)) return 'LOSSLESS';

  const row = k3Row(input);
  const storedOutcome = input.legacyOutcome;
  const storedReason = input.legacyUnsuccessfulReason;
  if (row.kind === 'NO_EQUIVALENT') {
    return storedOutcome !== null || storedReason !== null ? 'INTEGRITY_VIOLATION' : 'UPGRADE_REQUIRED';
  }
  if (row.kind === 'INCOMPLETE') return 'UPGRADE_REQUIRED';

  if (storedOutcome === null && storedReason === null) return 'UPGRADE_REQUIRED';
  if (storedOutcome !== row.outcome || storedReason !== row.reason) return 'INTEGRITY_VIOLATION';
  if (!row.representable) return 'UPGRADE_REQUIRED';

  const extras = [
    input.otherExplanation, input.requestedChannel, input.endRequestReason, input.preferredAt,
    input.customerConfirmedAt,
  ];
  if (extras.some((value) => value !== null)) return 'UPGRADE_REQUIRED';
  if (input.followUpIntent === null) return 'LOSSLESS';
  if (input.followUpIntent !== 'NO_ADDITIONAL_FOLLOW_UP') return 'UPGRADE_REQUIRED';
  const kind = input.engagementKind;
  return kind !== null && G0_GROUPS.has(kind) && !R_GROUP.has(kind) ? 'LOSSLESS' : 'UPGRADE_REQUIRED';
}

export type CurrentMeetingClassificationInput = {
  detailFormat: number | null;
  hasSubmitActivity: boolean;
  approvedAfterLastSubmit: boolean;
  meetingAt: Date | null;
  lastSubmitAt: Date | null;
};

export function classifyCurrentMeeting(input: CurrentMeetingClassificationInput): K2Class {
  if (input.detailFormat !== null) return 'TYPED';
  if (!input.hasSubmitActivity) return 'NOT_ENTERED';
  if (
    input.approvedAfterLastSubmit
    && input.meetingAt !== null
    && input.lastSubmitAt !== null
    && input.meetingAt.getTime() <= input.lastSubmitAt.getTime() + MEETING_TIME_TOLERANCE_MS
  ) {
    return 'LEGACY_HELD';
  }
  return 'UNKNOWN_LEGACY';
}

export type SnapshotClassificationInput = {
  source: 'LEGACY' | 'TYPED';
  validationBranch: string;
  meetingAt: Date | null;
  submittedAt: Date;
  /** Frozen JOB-010 2a evidence of this snapshot (veri ve okuma §3 step 4). */
  metContactId: string | null;
  metContactName: string | null;
  legacyNextFollowUpAt: Date | null;
  legacyOutcome: string | null;
  legacyUnsuccessfulReason: string | null;
  meetingSummary: string | null;
};

/**
 * Step 4 needs every 2a fact of the snapshot together: no meeting time, no
 * met contact, no legacy follow-up time, FOLLOW_UP_REQUIRED with a valid reason
 * and a summary. Anything else is contradictory evidence (step 5).
 */
function hasJob010TwoAEvidence(input: SnapshotClassificationInput): boolean {
  return input.meetingAt === null
    && input.metContactId === null
    && input.metContactName === null
    && input.legacyNextFollowUpAt === null
    && input.legacyOutcome === 'FOLLOW_UP_REQUIRED'
    && input.legacyUnsuccessfulReason !== null
    && NOT_HELD_REASONS.has(input.legacyUnsuccessfulReason)
    && input.meetingSummary !== null
    && input.meetingSummary.trim() !== '';
}

export function classifySnapshot(input: SnapshotClassificationInput): K2Class {
  if (input.source === 'TYPED') {
    if (input.validationBranch !== 'TYPED_HELD' && input.validationBranch !== 'TYPED_NOT_HELD') {
      throw meetingHistoryIntegrityViolation();
    }
    return 'TYPED';
  }
  if (input.validationBranch === 'LEGACY_WITH_TIME') {
    if (
      input.meetingAt === null
      || input.meetingAt.getTime() > input.submittedAt.getTime() + MEETING_TIME_TOLERANCE_MS
    ) {
      throw meetingHistoryIntegrityViolation();
    }
    return 'LEGACY_HELD';
  }
  if (input.validationBranch === 'LEGACY_JOB010_2A') {
    return hasJob010TwoAEvidence(input) ? 'LEGACY_NOT_HELD_2A' : 'UNKNOWN_LEGACY';
  }
  throw meetingHistoryIntegrityViolation();
}
