import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import { parseEngHistoryEvidence } from '../src/modules/job-cards/meeting-history-evidence.js';

/**
 * ENG-2a §3 — V1 history evidence parser (`metadata.engHistory`).
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md §3.
 */

const SUBMISSION_ID = '11111111-1111-4111-8111-111111111111';
const RESOLUTION_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const MANAGER_ID = '44444444-4444-4444-8444-444444444444';

const before027 = {
  proposedAt: '2026-12-01T09:00:00.000Z',
  proposedType: 'GENERAL_TASK',
  proposedAssigneeId: USER_ID,
  instructions: 'Takip görevi oluştur.',
  origin: 'SYSTEM',
  proposedBy: MANAGER_ID,
};

const after027 = {
  proposedAt: '2026-12-01T09:05:00.000Z',
  proposedType: 'GENERAL_TASK',
  proposedAssigneeId: MANAGER_ID,
  instructions: 'Takip görevi güncellendi.',
  origin: 'STAFF_ADJUSTED',
  proposedBy: MANAGER_ID,
};

const validSubmit = {
  evidenceVersion: 1,
  kind: 'SUBMIT',
  submissionId: SUBMISSION_ID,
  previousJobVersion: 1,
  resultingJobVersion: 2,
  effectConfirmationUsed: false,
};

const validProposalChange = {
  evidenceVersion: 1,
  kind: 'PROPOSAL_CHANGE',
  source: 'STAFF_OFFBOARDING',
  previousJobVersion: 2,
  resultingJobVersion: 3,
  before: before027,
  after: after027,
};

const validResolution = {
  evidenceVersion: 1,
  kind: 'RESOLUTION',
  submissionId: SUBMISSION_ID,
  resolutionId: RESOLUTION_ID,
  resolutionKind: 'APPROVE',
  previousJobVersion: 2,
  resultingJobVersion: 3,
};

function expectIntegrityViolation(run: () => unknown) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect(caught).toMatchObject({
    code: 'MEETING_HISTORY_INTEGRITY_VIOLATION',
    statusCode: 500,
  });
}

function parseWith(engHistory: unknown) {
  return parseEngHistoryEvidence({ engHistory });
}

describe('parseEngHistoryEvidence — V1 history evidence (§3)', () => {
  it('returns null when metadata carries no engHistory key', () => {
    expect(parseEngHistoryEvidence(null)).toBeNull();
    expect(parseEngHistoryEvidence(undefined)).toBeNull();
    expect(parseEngHistoryEvidence({})).toBeNull();
    expect(parseEngHistoryEvidence({ changedFields: ['outcome'] })).toBeNull();
    expect(parseEngHistoryEvidence({ metadata: { engHistory: validSubmit } })).toBeNull();
  });

  it('accepts valid SUBMIT evidence and ignores sibling metadata keys', () => {
    expect(parseEngHistoryEvidence({ engHistory: validSubmit, extra: 'ignored' }))
      .toEqual(validSubmit);
    expect(parseEngHistoryEvidence({
      engHistory: { ...validSubmit, effectConfirmationUsed: true },
    })).toEqual({ ...validSubmit, effectConfirmationUsed: true });
  });

  it('accepts valid PROPOSAL_CHANGE evidence with exact 027 before/after keys', () => {
    expect(parseEngHistoryEvidence({ engHistory: validProposalChange }))
      .toEqual(validProposalChange);
  });

  it('accepts valid RESOLUTION evidence for every physical resolution kind', () => {
    for (const resolutionKind of [
      'APPROVE', 'REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL', 'INVALIDATE',
    ]) {
      const evidence = { ...validResolution, resolutionKind };
      expect(parseEngHistoryEvidence({ engHistory: evidence })).toEqual(evidence);
    }
  });

  it('treats a present engHistory value that is not a plain object as malformed', () => {
    for (const malformed of [null, undefined, [], 'SUBMIT', 1, true]) {
      expectIntegrityViolation(() => parseWith(malformed));
    }
  });

  it('rejects unknown, missing or mistyped evidenceVersion', () => {
    for (const evidenceVersion of [undefined, null, 0, 2, '1', 1.5]) {
      expectIntegrityViolation(() => parseWith({ ...validSubmit, evidenceVersion }));
      expectIntegrityViolation(() => parseWith({ ...validProposalChange, evidenceVersion }));
      expectIntegrityViolation(() => parseWith({ ...validResolution, evidenceVersion }));
    }
  });

  it('rejects missing, unknown or mistyped kind', () => {
    for (const kind of [undefined, null, 'APPROVE', 'SUBMIT_V2', 1]) {
      expectIntegrityViolation(() => parseWith({ ...validSubmit, kind }));
      expectIntegrityViolation(() => parseWith({ ...validProposalChange, kind }));
      expectIntegrityViolation(() => parseWith({ ...validResolution, kind }));
    }
  });

  it('rejects missing or extra top-level keys per evidence kind', () => {
    for (const kind of [validSubmit, validProposalChange, validResolution]) {
      for (const key of Object.keys(kind)) {
        const missing = { ...kind };
        delete (missing as Record<string, unknown>)[key];
        expectIntegrityViolation(() => parseWith(missing));
      }
      expectIntegrityViolation(() => parseWith({ ...kind, extra: true }));
    }
  });

  it('rejects malformed SUBMIT fields', () => {
    const invalid: Array<Record<string, unknown>> = [
      { submissionId: null },
      { submissionId: 123 },
      { previousJobVersion: '1' },
      { previousJobVersion: 0 },
      { previousJobVersion: -1 },
      { previousJobVersion: 1.5 },
      { resultingJobVersion: '2' },
      { resultingJobVersion: 0 },
      { resultingJobVersion: 2.5 },
      { effectConfirmationUsed: 'false' },
      { effectConfirmationUsed: 0 },
      { effectConfirmationUsed: null },
    ];
    for (const override of invalid) {
      expectIntegrityViolation(() => parseWith({ ...validSubmit, ...override }));
    }
  });

  it('rejects malformed PROPOSAL_CHANGE source and version fields', () => {
    for (const source of [undefined, null, 'OTHER', 'MANUAL', 1]) {
      expectIntegrityViolation(() => parseWith({ ...validProposalChange, source }));
    }
    for (const override of [
      { previousJobVersion: '2' }, { previousJobVersion: 0 },
      { resultingJobVersion: '3' }, { resultingJobVersion: -1 },
    ]) {
      expectIntegrityViolation(() => parseWith({ ...validProposalChange, ...override }));
    }
  });

  it('rejects malformed 027 before/after: missing key, extra key, null, array or wrong type', () => {
    for (const side of ['before', 'after'] as const) {
      const base = side === 'before' ? before027 : after027;
      for (const key of Object.keys(base)) {
        const missing = { ...base };
        delete (missing as Record<string, unknown>)[key];
        expectIntegrityViolation(() => parseWith({ ...validProposalChange, [side]: missing }));
      }
      expectIntegrityViolation(() => parseWith({
        ...validProposalChange,
        [side]: { ...base, extra: 'not-a-027-key' },
      }));
      for (const malformed of [null, undefined, [], 'value', 1]) {
        expectIntegrityViolation(() => parseWith({ ...validProposalChange, [side]: malformed }));
      }
      for (const override of [
        { proposedAt: 123 },
        { proposedAt: null },
        { proposedType: 'UNKNOWN_TYPE' },
        { proposedType: 5 },
        { proposedAssigneeId: 42 },
        { proposedAssigneeId: null },
        { instructions: 5 },
        { instructions: null },
        { origin: 'OTHER' },
        { origin: 1 },
        { proposedBy: 42 },
        { proposedBy: null },
      ]) {
        expectIntegrityViolation(() => parseWith({
          ...validProposalChange,
          [side]: { ...base, ...override },
        }));
      }
    }
  });

  it('rejects malformed RESOLUTION fields', () => {
    const invalid: Array<Record<string, unknown>> = [
      { submissionId: null },
      { submissionId: 123 },
      { resolutionId: null },
      { resolutionId: 123 },
      { resolutionKind: 'UNKNOWN' },
      { resolutionKind: 1 },
      { previousJobVersion: '2' },
      { previousJobVersion: 0 },
      { resultingJobVersion: '3' },
      { resultingJobVersion: 0 },
    ];
    for (const override of invalid) {
      expectIntegrityViolation(() => parseWith({ ...validResolution, ...override }));
    }
  });
});
