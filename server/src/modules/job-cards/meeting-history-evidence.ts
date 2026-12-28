import { AppError } from '../../errors/index.js';

/**
 * ENG history evidence V1 (`job_card_activity_logs.metadata.engHistory`).
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md §3.
 * The ENG-2 reader, the BR7 restore checks and the ENG-A2.2 writer share this
 * parser; physical identity links stay in the 087 columns and FKs.
 */

export const ENG_HISTORY_EVIDENCE_VERSION = 1;

export const ENG_HISTORY_RESOLUTION_KINDS = [
  'APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL', 'INVALIDATE',
] as const;
export type EngHistoryResolutionKind = (typeof ENG_HISTORY_RESOLUTION_KINDS)[number];

export const ENG_HISTORY_PROPOSAL_CHANGE_SOURCES = ['STAFF_OFFBOARDING'] as const;
export type EngHistoryProposalChangeSource = (typeof ENG_HISTORY_PROPOSAL_CHANGE_SOURCES)[number];

const PROPOSAL_TYPES = ['PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING'] as const;
const PROPOSAL_ORIGINS = ['SYSTEM', 'STAFF_ADJUSTED'] as const;

/** The six 027 follow-up proposal fields, all present (027 full group). */
export type EngHistoryProposalFields = {
  proposedAt: string;
  proposedType: (typeof PROPOSAL_TYPES)[number];
  proposedAssigneeId: string;
  instructions: string;
  origin: (typeof PROPOSAL_ORIGINS)[number];
  proposedBy: string;
};

export type EngHistorySubmitEvidence = {
  evidenceVersion: 1;
  kind: 'SUBMIT';
  submissionId: string;
  previousJobVersion: number;
  resultingJobVersion: number;
  effectConfirmationUsed: boolean;
};

export type EngHistoryProposalChangeEvidence = {
  evidenceVersion: 1;
  kind: 'PROPOSAL_CHANGE';
  source: EngHistoryProposalChangeSource;
  previousJobVersion: number;
  resultingJobVersion: number;
  before: EngHistoryProposalFields;
  after: EngHistoryProposalFields;
};

export type EngHistoryResolutionEvidence = {
  evidenceVersion: 1;
  kind: 'RESOLUTION';
  submissionId: string;
  resolutionId: string;
  resolutionKind: EngHistoryResolutionKind;
  previousJobVersion: number;
  resultingJobVersion: number;
};

export type EngHistoryEvidence =
  | EngHistorySubmitEvidence
  | EngHistoryProposalChangeEvidence
  | EngHistoryResolutionEvidence;

export function meetingHistoryIntegrityViolation(): AppError {
  return new AppError(
    'MEETING_HISTORY_INTEGRITY_VIOLATION',
    500,
    'Görüşme geçmişi kaydı tutarsız.',
  );
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Plain = Record<string, unknown>;

function isPlain(value: unknown): value is Plain {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: Plain, keys: readonly string[]) {
  const actual = Object.keys(value);
  if (actual.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) {
    throw meetingHistoryIntegrityViolation();
  }
}

function uuid(value: unknown): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) throw meetingHistoryIntegrityViolation();
  return value;
}

function positiveVersion(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw meetingHistoryIntegrityViolation();
  }
  return value;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw meetingHistoryIntegrityViolation();
  }
  return value as T;
}

function proposalFields(value: unknown): EngHistoryProposalFields {
  if (!isPlain(value)) throw meetingHistoryIntegrityViolation();
  exactKeys(value, ['proposedAt', 'proposedType', 'proposedAssigneeId', 'instructions', 'origin', 'proposedBy']);
  const { proposedAt, instructions } = value;
  if (typeof proposedAt !== 'string' || !INSTANT_PATTERN.test(proposedAt)
    || Number.isNaN(Date.parse(proposedAt)) || new Date(proposedAt).toISOString() !== proposedAt) {
    throw meetingHistoryIntegrityViolation();
  }
  if (typeof instructions !== 'string' || instructions.trim() === '') throw meetingHistoryIntegrityViolation();
  return {
    proposedAt,
    proposedType: oneOf(value.proposedType, PROPOSAL_TYPES),
    proposedAssigneeId: uuid(value.proposedAssigneeId),
    instructions,
    origin: oneOf(value.origin, PROPOSAL_ORIGINS),
    proposedBy: uuid(value.proposedBy),
  };
}

/** One element of a stored APPROVE `proposal_change_evidence` array (restore keeps the receipt id). */
export type EngHistoryStoredProposalChange = {
  activityId: string;
  previousActivityId: string;
  receiptId: string;
  actorId: string;
  previousJobVersion: number;
  resultingJobVersion: number;
  source: EngHistoryProposalChangeSource;
  before: EngHistoryProposalFields;
  after: EngHistoryProposalFields;
};

/** Exact keys, types and vocabularies; anything else is an integrity violation. */
export function parseStoredProposalChange(value: unknown): EngHistoryStoredProposalChange {
  if (!isPlain(value)) throw meetingHistoryIntegrityViolation();
  exactKeys(value, [
    'activityId', 'previousActivityId', 'receiptId', 'actorId', 'previousJobVersion', 'resultingJobVersion',
    'source', 'before', 'after',
  ]);
  return {
    activityId: uuid(value.activityId),
    previousActivityId: uuid(value.previousActivityId),
    receiptId: uuid(value.receiptId),
    actorId: uuid(value.actorId),
    previousJobVersion: positiveVersion(value.previousJobVersion),
    resultingJobVersion: positiveVersion(value.resultingJobVersion),
    source: oneOf(value.source, ENG_HISTORY_PROPOSAL_CHANGE_SOURCES),
    before: proposalFields(value.before),
    after: proposalFields(value.after),
  };
}

/**
 * Returns null when the activity carries no `engHistory` key (pre-history
 * legacy activity). Any present but malformed evidence is an integrity
 * violation, never a legacy fallback.
 */
export function parseEngHistoryEvidence(metadata: unknown): EngHistoryEvidence | null {
  if (!isPlain(metadata) || !Object.hasOwn(metadata, 'engHistory')) return null;
  const evidence = metadata.engHistory;
  if (!isPlain(evidence)) throw meetingHistoryIntegrityViolation();
  if (evidence.evidenceVersion !== ENG_HISTORY_EVIDENCE_VERSION) throw meetingHistoryIntegrityViolation();
  switch (evidence.kind) {
    case 'SUBMIT': {
      exactKeys(evidence, [
        'evidenceVersion', 'kind', 'submissionId', 'previousJobVersion', 'resultingJobVersion',
        'effectConfirmationUsed',
      ]);
      if (typeof evidence.effectConfirmationUsed !== 'boolean') throw meetingHistoryIntegrityViolation();
      return {
        evidenceVersion: 1,
        kind: 'SUBMIT',
        submissionId: uuid(evidence.submissionId),
        previousJobVersion: positiveVersion(evidence.previousJobVersion),
        resultingJobVersion: positiveVersion(evidence.resultingJobVersion),
        effectConfirmationUsed: evidence.effectConfirmationUsed,
      };
    }
    case 'PROPOSAL_CHANGE':
      exactKeys(evidence, [
        'evidenceVersion', 'kind', 'source', 'previousJobVersion', 'resultingJobVersion', 'before', 'after',
      ]);
      return {
        evidenceVersion: 1,
        kind: 'PROPOSAL_CHANGE',
        source: oneOf(evidence.source, ENG_HISTORY_PROPOSAL_CHANGE_SOURCES),
        previousJobVersion: positiveVersion(evidence.previousJobVersion),
        resultingJobVersion: positiveVersion(evidence.resultingJobVersion),
        before: proposalFields(evidence.before),
        after: proposalFields(evidence.after),
      };
    case 'RESOLUTION':
      exactKeys(evidence, [
        'evidenceVersion', 'kind', 'submissionId', 'resolutionId', 'resolutionKind',
        'previousJobVersion', 'resultingJobVersion',
      ]);
      return {
        evidenceVersion: 1,
        kind: 'RESOLUTION',
        submissionId: uuid(evidence.submissionId),
        resolutionId: uuid(evidence.resolutionId),
        resolutionKind: oneOf(evidence.resolutionKind, ENG_HISTORY_RESOLUTION_KINDS),
        previousJobVersion: positiveVersion(evidence.previousJobVersion),
        resultingJobVersion: positiveVersion(evidence.resultingJobVersion),
      };
    default:
      throw meetingHistoryIntegrityViolation();
  }
}
