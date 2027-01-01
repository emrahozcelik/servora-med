import type { DraftTimePreference } from './draft-time-preference.js';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import type { EngHistorySubmitEvidence } from './meeting-history-evidence.js';
import type { FollowUpProposalInput, JobCard, JobCardActor } from './types.js';
import type { StoredMeeting } from './meeting-draft.js';
import { defaultFollowUpInstructions, FOLLOW_UP_MIN_LEAD_MINUTES } from './follow-up-policy.js';

// Server-side evidence only. No production binding until membership and closure
// writers are available. A FOLLOW_UP label alone never supplies this proof.
export type MeetingSource = (job: JobCard) =>
  'NON_ROUTINE' | 'ROUTINE_ROOT' | 'ACTIVE_MEMBER' | 'HISTORICAL_MEMBER' | 'UNKNOWN_LEGACY';

export type MeetingLookup = ((job: JobCard) => ReturnType<MeetingSource> | Promise<ReturnType<MeetingSource>>) & {
  readonly paused?: boolean;
  readonly oneOff?: () => Promise<boolean>;
  readonly routineReview?: () => Promise<boolean>;
};

export type SubmissionProof = { canonicalInput: string | null; fixedAt: string | null };
export type PendingSubmission = {
  evidence: EngHistorySubmitEvidence;
  actor: JobCardActor;
  activityId: string;
  timePreference?: DraftTimePreference | null;
  canonicalInput: string | null;
  sale?: { id: string; previousVersion: number; submittedVersion: number };
};

export function submitEvidence(job: JobCard, proof: SubmissionProof): EngHistorySubmitEvidence {
  return {
    evidenceVersion: 1, kind: 'SUBMIT', submissionId: randomUUID(),
    previousJobVersion: job.version, resultingJobVersion: job.version + 1,
    effectConfirmationUsed: proof.canonicalInput !== null,
  };
}

export function meetingProposalInput(job: JobCard, details: StoredMeeting | null | undefined,
  input: FollowUpProposalInput | undefined, proof?: SubmissionProof) {
  if (!details?.draft) return input;
  const invalid = () => new AppError('FOLLOW_UP_PROPOSAL_INVALID', 400,
    'Takip önerisi kayıtlı görüşme beyanıyla uyuşmuyor.');
  if (!proof) throw invalid();
  if (!proof.canonicalInput) {
    if (input !== undefined) throw invalid();
    return undefined;
  }
  if (input && (input.type !== 'SALES_MEETING' || input.assignedTo !== job.assignedTo)) throw invalid();
  if (input?.scheduledAt !== undefined && (!proof.fixedAt
    || Date.parse(input.scheduledAt) !== Date.parse(proof.fixedAt))) throw invalid();
  if (!proof.fixedAt) return input;
  // A customer commitment is always a human choice, never a scheduling hint.
  return {
    type: 'SALES_MEETING' as const, scheduledAt: proof.fixedAt, assignedTo: job.assignedTo,
    followUpInstructions: input?.followUpInstructions ?? defaultFollowUpInstructions(job.title),
  };
}

// 087 protects completed intents/receipts once linked. Do this last on the
// finalizer's client. The trigger acquires the single open slot atomically.
export async function insertMeetingSubmission(client: PoolClient, pending: PendingSubmission,
  visitId: string, receiptId: string, intentIds: string[]) {
  const { evidence, actor, activityId, canonicalInput, sale } = pending;
  if (intentIds.length !== (sale ? 2 : 1)) throw new Error('ENG_SUBMIT_PARTICIPANTS');
  const choice = pending.timePreference;
  const result = await client.query(`
    INSERT INTO job_card_meeting_submissions (
      id, organization_id, job_card_id, submitted_by, assigned_to_at_submit,
      previous_version, submitted_version, submitted_at, submit_actor_role,
      submit_activity_id, submit_intent_id, submit_receipt_id,
      snapshot_version, source, validation_policy_version, validation_branch,
      customer_id, engagement_kind, planned_contact_id, meeting_at, legacy_next_follow_up_at,
      legacy_outcome, legacy_unsuccessful_reason_code, meeting_summary,
      met_contact_id, met_contact_name, met_contact_title, occurrence, typed_outcome,
      not_held_reason, other_explanation, follow_up_intent, requested_channel, end_request_reason,
      preferred_at, customer_confirmed_at, declaration_at, declaration_actor_id,
      declaration_customer_id, declaration_contact_id, declaration_engagement_kind,
      confirmed_effect_version, confirmed_effect_policy_version, confirmed_effect_signature,
      confirmed_effect_canonical_input, a_proposed_at, a_proposed_type, a_proposed_assignee_id,
      a_instructions, a_origin, a_proposed_by, sale_job_card_id, sale_previous_version,
      sale_submitted_version, sale_submit_intent_id${choice ? ', time_preference' : ''}
    )
    SELECT $1, j.organization_id, j.id, $4, j.assigned_to,
      $5, j.version, j.staff_completed_at, $6, $7, $8, $9,
      1, CASE WHEN m.detail_format=1 THEN 'TYPED' ELSE 'LEGACY' END, 1,
      CASE WHEN m.detail_format=1 THEN CASE WHEN m.occurrence='HELD' THEN 'TYPED_HELD' ELSE 'TYPED_NOT_HELD' END
           WHEN m.meeting_at IS NULL THEN 'LEGACY_JOB010_2A' ELSE 'LEGACY_WITH_TIME' END,
      j.customer_id, j.engagement_kind, j.contact_id, m.meeting_at, m.next_follow_up_at,
      m.outcome, m.unsuccessful_reason_code, m.meeting_summary,
      m.met_contact_id, c.name, c.title, m.occurrence, m.typed_outcome, m.not_held_reason,
      m.other_explanation, m.follow_up_intent, m.requested_channel, m.end_request_reason,
      m.preferred_at, m.customer_confirmed_at, m.declaration_at, m.declaration_actor_id,
      m.declaration_customer_id, m.declaration_contact_id, m.declaration_engagement_kind,
      m.confirmed_effect_version, m.confirmed_effect_policy_version, m.confirmed_effect_signature,
      $10, j.follow_up_proposed_at, j.follow_up_proposed_type, j.follow_up_proposed_assignee,
      j.follow_up_proposal_instructions, j.follow_up_proposal_origin, j.follow_up_proposed_by,
      $11, $12, $13, $14${choice ? ', $16::jsonb' : ''}
    FROM job_cards j JOIN job_card_meeting_details m
      ON m.organization_id=j.organization_id AND m.job_card_id=j.id
    LEFT JOIN contacts c ON c.organization_id=j.organization_id AND c.id=m.met_contact_id
      AND c.customer_id=j.customer_id
    WHERE j.organization_id=$2 AND j.id=$3 AND j.type='SALES_MEETING'
      AND (m.met_contact_id IS NULL OR c.id IS NOT NULL)
      AND (m.customer_confirmed_at IS NULL OR (m.customer_confirmed_at=j.follow_up_proposed_at
        AND m.customer_confirmed_at >= clock_timestamp() + interval '${FOLLOW_UP_MIN_LEAD_MINUTES} minutes'))
      AND j.status='WAITING_APPROVAL' AND j.version=$15 AND m.open_submission_id IS NULL`,
  [evidence.submissionId, actor.organizationId, visitId, actor.id, evidence.previousJobVersion,
    actor.role, activityId, intentIds[0], receiptId, canonicalInput,
    sale?.id ?? null, sale?.previousVersion ?? null, sale?.submittedVersion ?? null,
    intentIds[1] ?? null, evidence.resultingJobVersion, ...(choice ? [{ version: 1, ...choice }] : [])]);
  if (result.rowCount !== 1) {
    throw new AppError('VERSION_CONFLICT', 409, 'Görüşme ve takip bilgilerini yenileyin.');
  }
  if (choice) {
    const manifest = await client.query(`INSERT INTO submission_preference_manifest
      (organization_id,job_card_id,submission_id,saved_version,snapshot_digest)
      SELECT organization_id,job_card_id,id,preference_saved_version,
        sha256(convert_to(time_preference::text,'UTF8'))
      FROM job_card_meeting_submissions WHERE id=$1`, [evidence.submissionId]);
    if (manifest.rowCount !== 1) throw new Error('ENG_SUBMISSION_PREFERENCE_MANIFEST');
  }
}
