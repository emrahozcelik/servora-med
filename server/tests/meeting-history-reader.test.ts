import { describe, expect, it } from 'vitest';

import {
  assertCurrentCycleIntegrity,
  projectSubmissionDetail,
  projectSubmissionListItem,
  type MeetingReadModel,
  type MeetingSubmissionRaw,
} from '../src/modules/job-cards/meeting-history-reader.js';

/** ENG-2a independent review regressions (P1-01, P1-02, P1-05). */

const SUBMISSION = '11111111-1111-4111-8111-111111111111';
const CARD = '22222222-2222-4222-8222-222222222222';
const STAFF = '33333333-3333-4333-8333-333333333333';
const MANAGER = '44444444-4444-4444-8444-444444444444';
const CONTACT = '55555555-5555-4555-8555-555555555555';
const SUBMIT_ACTIVITY = '66666666-6666-4666-8666-666666666666';
const CHANGE_ACTIVITY = '77777777-7777-4777-8777-777777777777';
const CHANGE_RECEIPT = '88888888-8888-4888-8888-888888888888';
const RESOLUTION = '99999999-9999-4999-8999-999999999999';
const RESOLUTION_INTENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RESOLUTION_RECEIPT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SUBMIT_INTENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SUBMIT_RECEIPT = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function legacy2a(overrides: Record<string, unknown> = {}): MeetingSubmissionRaw {
  return {
    submission: {
      id: SUBMISSION, job_card_id: CARD, submitted_by: STAFF, assigned_to_at_submit: STAFF,
      previous_version: 1, submitted_version: 2, submitted_at: '2026-12-01T10:00:00.000Z',
      submit_actor_role: 'STAFF', submit_activity_id: SUBMIT_ACTIVITY, submit_intent_id: SUBMIT_INTENT,
      submit_receipt_id: SUBMIT_RECEIPT, snapshot_version: 1, source: 'LEGACY', validation_policy_version: 1,
      validation_branch: 'LEGACY_JOB010_2A', customer_id: CARD, engagement_kind: 'CUSTOMER_VISIT',
      planned_contact_id: CONTACT, meeting_at: null, legacy_next_follow_up_at: null,
      legacy_outcome: 'FOLLOW_UP_REQUIRED', legacy_unsuccessful_reason_code: 'CONTACT_BUSY',
      meeting_summary: 'Görüşülemedi.', met_contact_id: null, met_contact_name: null, met_contact_title: null,
      occurrence: null, typed_outcome: null, not_held_reason: null, other_explanation: null,
      follow_up_intent: null, requested_channel: null, end_request_reason: null, preferred_at: null,
      customer_confirmed_at: null, declaration_at: null, declaration_actor_id: null,
      declaration_customer_id: null, declaration_contact_id: null, declaration_engagement_kind: null,
      confirmed_effect_version: null, confirmed_effect_policy_version: null, confirmed_effect_signature: null,
      confirmed_effect_canonical_input: null, a_proposed_at: null, a_proposed_type: null,
      a_proposed_assignee_id: null, a_instructions: null, a_origin: null, a_proposed_by: null,
      sale_job_card_id: null, ...overrides,
    },
    submitMetadata: { engHistory: {
      evidenceVersion: 1, kind: 'SUBMIT', submissionId: SUBMISSION, previousJobVersion: 1,
      resultingJobVersion: 2, effectConfirmationUsed: false,
    } },
    resolution: null,
    resolutionMetadata: null,
  };
}

const access = { canReadSale: () => true, canReadDelivery: () => true };
const GROUP_A = {
  proposedAt: '2026-12-08T09:00:00.000Z', proposedType: 'SALES_MEETING', proposedAssigneeId: STAFF,
  instructions: 'Rutin ziyaret.', origin: 'SYSTEM', proposedBy: MANAGER,
};
const GROUP_B = { ...GROUP_A, proposedAssigneeId: CONTACT };

function approvalWith(item: Record<string, unknown>): MeetingSubmissionRaw {
  const raw = legacy2a();
  raw.resolution = {
    id: RESOLUTION, resolution_kind: 'APPROVE', previous_version: 3, resolved_version: 4,
    resolved_at: '2026-12-01T12:00:00.000Z', proposal_change_evidence: [item],
  };
  raw.resolutionMetadata = { engHistory: {
    evidenceVersion: 1, kind: 'RESOLUTION', submissionId: SUBMISSION, resolutionId: RESOLUTION,
    resolutionKind: 'APPROVE', previousJobVersion: 3, resultingJobVersion: 4,
  } };
  return raw;
}
const VALID_ITEM = {
  activityId: CHANGE_ACTIVITY, previousActivityId: SUBMIT_ACTIVITY, receiptId: CHANGE_RECEIPT, actorId: MANAGER,
  previousJobVersion: 2, resultingJobVersion: 3, source: 'STAFF_OFFBOARDING', before: GROUP_A, after: GROUP_B,
};

describe('P1-01 — LEGACY_JOB010_2A needs the full frozen 2a evidence', () => {
  it('keeps LEGACY_NOT_HELD_2A for a complete 2a snapshot', () => {
    expect(projectSubmissionListItem(legacy2a()).classification).toBe('LEGACY_NOT_HELD_2A');
    expect(projectSubmissionDetail(legacy2a(), access).classification).toBe('LEGACY_NOT_HELD_2A');
  });

  it('classifies contradictory 2a evidence as UNKNOWN_LEGACY in list and detail', () => {
    for (const overrides of [
      { met_contact_id: CONTACT, met_contact_name: 'Dr. Ayşe', met_contact_title: 'Başhekim' },
      { meeting_summary: '   ' },
      { legacy_unsuccessful_reason_code: 'NOT_A_REASON' },
    ]) {
      expect(projectSubmissionListItem(legacy2a(overrides)).classification).toBe('UNKNOWN_LEGACY');
      expect(projectSubmissionDetail(legacy2a(overrides), access).classification).toBe('UNKNOWN_LEGACY');
    }
  });
});

describe('P1-02 — no internal intent or receipt id reaches the API', () => {
  it('projects proposalChangeEvidence with an explicit field list', () => {
    const raw = legacy2a();
    raw.resolution = {
      id: RESOLUTION, resolution_version: 1, resolution_kind: 'APPROVE', resolved_by: MANAGER,
      resolved_at: '2026-12-01T12:00:00.000Z', resolver_role: 'MANAGER', previous_version: 3,
      resolved_version: 4, proposal_tip_activity_id: CHANGE_ACTIVITY, resolution_activity_id: SUBMIT_ACTIVITY,
      resolution_intent_id: RESOLUTION_INTENT, resolution_receipt_id: RESOLUTION_RECEIPT,
      decision_kind: 'LEGACY_APPROVAL', proposal_preserved: false, preapproval_operational_change: true,
      manager_adjusted: false, system_rescheduled: false,
      proposal_change_evidence: [{
        activityId: CHANGE_ACTIVITY, previousActivityId: SUBMIT_ACTIVITY, receiptId: CHANGE_RECEIPT,
        actorId: MANAGER, previousJobVersion: 2, resultingJobVersion: 3, source: 'STAFF_OFFBOARDING',
        before: GROUP_A,
        after: GROUP_B,
      }],
    };
    raw.resolutionMetadata = { engHistory: {
      evidenceVersion: 1, kind: 'RESOLUTION', submissionId: SUBMISSION, resolutionId: RESOLUTION,
      resolutionKind: 'APPROVE', previousJobVersion: 3, resultingJobVersion: 4,
    } };
    const body = JSON.stringify(projectSubmissionDetail(raw, access));
    for (const internal of [CHANGE_RECEIPT, RESOLUTION_INTENT, RESOLUTION_RECEIPT, SUBMIT_INTENT, SUBMIT_RECEIPT]) {
      expect(body).not.toContain(internal);
    }
    expect(body).not.toContain('receiptId');
    const detail = JSON.parse(body) as { resolution: { proposalChangeEvidence: unknown[] } };
    expect(detail.resolution.proposalChangeEvidence).toEqual([{
      activityId: CHANGE_ACTIVITY, previousActivityId: SUBMIT_ACTIVITY, actorId: MANAGER,
      previousJobVersion: 2, resultingJobVersion: 3, source: 'STAFF_OFFBOARDING',
      before: GROUP_A,
      after: GROUP_B,
    }]);
  });

  it('rejects a malformed stored evidence array instead of passing it through', () => {
    const raw = legacy2a();
    raw.resolution = {
      id: RESOLUTION, resolution_kind: 'APPROVE', previous_version: 3, resolved_version: 4,
      resolved_at: '2026-12-01T12:00:00.000Z', proposal_change_evidence: [{ activityId: CHANGE_ACTIVITY }],
    };
    raw.resolutionMetadata = { engHistory: {
      evidenceVersion: 1, kind: 'RESOLUTION', submissionId: SUBMISSION, resolutionId: RESOLUTION,
      resolutionKind: 'APPROVE', previousJobVersion: 3, resultingJobVersion: 4,
    } };
    expect(() => projectSubmissionDetail(raw, access)).toThrow(expect.objectContaining({
      code: 'MEETING_HISTORY_INTEGRITY_VIOLATION',
    }));
  });
});

describe('P1-02 re-review — nested proposal fields are typed, not only named', () => {
  it('accepts the valid stored item', () => {
    expect(() => projectSubmissionDetail(approvalWith(VALID_ITEM), access)).not.toThrow();
  });

  it('rejects wrong types or vocabularies instead of passing them to the API', () => {
    for (const before of [
      { ...GROUP_A, instructions: { receiptId: CHANGE_RECEIPT } },
      { ...GROUP_A, instructions: [CHANGE_RECEIPT] },
      { ...GROUP_A, proposedAssigneeId: { id: RESOLUTION_INTENT } },
      { ...GROUP_A, proposedAt: '2026-02-30T09:00:00.000Z' },
      { ...GROUP_A, proposedType: 'WAREHOUSE' },
      { ...GROUP_A, origin: 'MANUAL' },
      { ...GROUP_A, extra: CHANGE_RECEIPT },
    ]) {
      expect(() => projectSubmissionDetail(approvalWith({ ...VALID_ITEM, before }), access))
        .toThrow(expect.objectContaining({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION' }));
    }
    for (const item of [
      { ...VALID_ITEM, actorId: { id: CHANGE_RECEIPT } },
      { ...VALID_ITEM, source: 'MANUAL' },
      { ...VALID_ITEM, previousJobVersion: 0 },
      { ...VALID_ITEM, extra: CHANGE_RECEIPT },
    ]) {
      expect(() => projectSubmissionDetail(approvalWith(item), access))
        .toThrow(expect.objectContaining({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION' }));
    }
  });
});

describe('P1-05 — a physically bound submit without its marker is not legacy', () => {
  const model = (overrides: Partial<MeetingReadModel>): MeetingReadModel => ({
    status: 'WAITING_APPROVAL', lastSubmitMetadata: { changedFields: [] }, lastSubmitSubmissionId: null,
    lastSubmitSubmissionResolved: false, openSubmissionId: null,
    ...overrides,
  } as MeetingReadModel);

  it('rejects an unmarked latest submit that owns a snapshot, resolved or open', () => {
    expect(() => assertCurrentCycleIntegrity(model({
      lastSubmitSubmissionId: SUBMISSION, lastSubmitSubmissionResolved: true,
    }))).toThrow(expect.objectContaining({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION' }));
    expect(() => assertCurrentCycleIntegrity(model({
      lastSubmitSubmissionId: SUBMISSION, openSubmissionId: SUBMISSION,
    }))).toThrow(expect.objectContaining({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION' }));
    expect(() => assertCurrentCycleIntegrity(model({ openSubmissionId: SUBMISSION })))
      .toThrow(expect.objectContaining({ code: 'MEETING_HISTORY_INTEGRITY_VIOLATION' }));
  });

  it('keeps the pre-writer legacy cycle readable', () => {
    expect(() => assertCurrentCycleIntegrity(model({}))).not.toThrow();
    expect(() => assertCurrentCycleIntegrity(model({ lastSubmitMetadata: null }))).not.toThrow();
  });
});
