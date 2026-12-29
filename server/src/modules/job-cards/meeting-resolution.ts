import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import type { JobCard, JobCardActor, JobCardMutationReceipt, MeetingDecision } from './types.js';
import type { MeetingLookup } from './meeting-submission.js';
import { meetingHistoryIntegrityViolation as corrupt, type EngHistoryProposalFields,
  type EngHistoryResolutionEvidence, type EngHistoryResolutionKind } from './meeting-history-evidence.js';
import { MeetingHistoryRestoreError, proposalChangeEvidenceProjection, sameJson, verifyMeetingCycle } from './meeting-history-restore.js';

export type ResolutionRequest = {
  actor: JobCardActor;
  job: JobCard;
  kind: EngHistoryResolutionKind;
  target?: string;
  decision?: MeetingDecision;
  cancelContinuity?: import('./follow-up-policy.js').FollowUpCancelContinuity | null;
  expectedVisitCycle?: import('./types.js').VisitCycleRef;
  v2?: boolean;
  reason?: string | null;
  correctionDueAt?: string | null;
  invalidationCode?: string;
  scheduledAt?: string;
  sale?: JobCard;
};

const conflict = () => new AppError('VERSION_CONFLICT', 409,
  'Güncel görüşme gönderimini ve karar bilgilerini yeniden inceleyin.');

async function verifyCycle(client: PoolClient, org: string, visit: string, id: string) {
  try {
    return await verifyMeetingCycle(client, org, visit, id);
  } catch (error) {
    if (error instanceof MeetingHistoryRestoreError) throw corrupt();
    throw error;
  }
}

// Writers already own the visit lock. Probe the installed row shape so
// pre-history databases and unmarked legacy cycles acquire no invented target.
async function verifiedOpen(client: PoolClient, org: string, visit: string, lock: boolean) {
  const { rows: [state] } = await client.query(`
    SELECT to_jsonb(d)->>'open_submission_id' AS submission,
      to_jsonb(d)->>'detail_format' AS format, a.id AS activity, a.metadata ? 'engHistory' AS marked,
      j.version, j.status, j.follow_up_proposed_at AS at, j.follow_up_proposed_type AS type,
      j.follow_up_proposed_assignee AS assignee, j.follow_up_proposal_instructions AS instructions,
      j.follow_up_proposal_origin AS origin, j.follow_up_proposed_by AS author
    FROM job_cards j JOIN job_card_meeting_details d
      ON d.organization_id=j.organization_id AND d.job_card_id=j.id
    LEFT JOIN LATERAL (SELECT id,metadata FROM job_card_activity_logs
      WHERE organization_id=j.organization_id AND job_card_id=j.id AND event_type='JOB_SUBMITTED_FOR_APPROVAL'
      ORDER BY created_at DESC,id DESC LIMIT 1) a ON true
    WHERE j.organization_id=$1 AND j.id=$2 ${lock ? 'FOR UPDATE OF d' : ''}`, [org, visit]);
  if (!state) {
    if ((await client.query(`SELECT 1 FROM job_card_activity_logs WHERE organization_id=$1 AND job_card_id=$2
      AND event_type='JOB_SUBMITTED_FOR_APPROVAL' AND metadata ? 'engHistory' LIMIT 1`, [org, visit])).rowCount) {
      throw corrupt();
    }
    return null;
  }
  if (!state.submission) {
    if (state.status === 'WAITING_APPROVAL' && (state.format || state.marked)) throw corrupt();
    return null;
  }
  const open = await verifyCycle(client, org, visit, state.submission);
  if (!open || state.status !== 'WAITING_APPROVAL' || open.row.submit_activity_id !== state.activity
    || (open.row.source === 'TYPED') !== (state.format === '1')) throw corrupt();
  const b: EngHistoryProposalFields | null = state.at ? {
    proposedAt: state.at.toISOString(), proposedType: state.type, proposedAssigneeId: state.assignee,
    instructions: state.instructions, origin: state.origin, proposedBy: state.author,
  } : null;
  const version = open.chain.at(-1)?.evidence.resultingJobVersion ?? Number(open.row.submitted_version);
  if (version > state.version || !sameJson(open.proposal, b)) throw corrupt();
  return { open, state, b };
}

// Only for the read-only repeatable-read snapshot.
export async function reviewOpenCycle(client: PoolClient, org: string, visit: string) {
  return (await verifiedOpen(client, org, visit, false))?.open;
}

export async function readOpenCycle(client: PoolClient, org: string, visit: string) {
  const result = await verifiedOpen(client, org, visit, true);
  if (!result) return null;
  const { open, state, b } = result;
  return { id: String(state.submission), version: Number(state.version), b,
    channel: open.row.requested_channel, confirmed: Boolean(open.row.confirmed_effect_signature),
    intent: open.row.follow_up_intent, endReason: open.row.end_request_reason,
    outcome: open.row.typed_outcome, meetingAt: (open.row.meeting_at as Date | null)?.toISOString() ?? null,
    typed: open.row.source === 'TYPED', tip: String(open.tip), changes: proposalChangeEvidenceProjection(open.chain) };
}

// The default application supplies no writer. The controlled binding shares the command transaction.
export type CyclePlan = { id: string; from: number; to: number };
export type StartVisitCycle = (client: PoolClient, input: {
  organizationId: string; rootId: string; childId: string; resolutionId: string; plan?: CyclePlan;
}) => Promise<void>;

export type CycleWriter = StartVisitCycle | {
  plan(client: PoolClient, job: JobCard, first: boolean): Promise<CyclePlan>;
  write: StartVisitCycle;
  supportsCancellation(client: PoolClient): Promise<boolean>;
  replace(client: PoolClient, job: JobCard, plan: CyclePlan, activityId: string, childId: string): Promise<void>;
  end(client: PoolClient, job: JobCard, plan: CyclePlan, activityId: string): Promise<void>;
};

export function routineTargetDays(intent: unknown, outcome: unknown) {
  return intent !== 'REQUEST_ROUTINE_END' && outcome === 'INTERESTED' ? 14 : 7;
}

export async function prepareResolution(client: PoolClient, request: ResolutionRequest, source: MeetingLookup,
  writer?: CycleWriter) {
  const startCycle = typeof writer === 'function' ? writer : writer?.write;
  const ledger = typeof writer === 'object' ? writer : undefined;
  const { actor, job, kind, target, decision } = request;
  const membership = await source(job);
  if (membership === 'HISTORICAL_MEMBER' && kind !== 'INVALIDATE') throw conflict();
  if (membership === 'ACTIVE_MEMBER' && (kind === 'INVALIDATE' || (kind === 'APPROVE' && !ledger))) throw conflict();
  const followUpCancel = kind === 'CANCEL' && job.engagementKind === 'FOLLOW_UP' && membership !== 'UNKNOWN_LEGACY';
  if (request.expectedVisitCycle && (membership !== 'ACTIVE_MEMBER' || !ledger)) throw conflict();
  // A legacy JOB-009 body still carries the explicit choice. Resolve its
  // identity under the card and cycle locks, never in the request hash.
  let cancellation;
  const oneOffCancel = followUpCancel && membership === 'NON_ROUTINE';
  if (oneOffCancel) {
    if (!request.v2 || !request.reason?.trim() || !request.cancelContinuity
      || request.cancelContinuity.decision === 'END_CYCLE' || !await source.oneOff?.()) throw conflict();
  } else if (request.cancelContinuity?.decision === 'CANCEL_ONCE') throw conflict();
  if (followUpCancel && !oneOffCancel) {
    if (!ledger || !request.cancelContinuity || !request.reason?.trim()
      || (membership !== 'ACTIVE_MEMBER' && membership !== 'ROUTINE_ROOT')
      || !await ledger.supportsCancellation(client)) throw conflict();
    const plan = await ledger.plan(client, job, membership === 'ROUTINE_ROOT');
    const expected = request.expectedVisitCycle;
    if (membership === 'ACTIVE_MEMBER' && request.v2 && !expected) throw conflict();
    if (expected && (expected.id !== plan.id || expected.version !== plan.from)) throw conflict();
    cancellation = { plan, ledger, decision: request.cancelContinuity.decision };
  }
  const firstApproval = kind === 'APPROVE' && membership === 'ROUTINE_ROOT';
  if (firstApproval && !startCycle) throw conflict();
  const open = await readOpenCycle(client, actor.organizationId, job.id);
  if (!open) {
    // Pre-writer approval has no immutable plan/decision to bind. Only
    // genuine legacy cards may keep using JOB-008 without that evidence.
    if (target || decision || (kind === 'APPROVE' && membership !== 'UNKNOWN_LEGACY')) throw conflict();
    if (!cancellation && !oneOffCancel) return;
    if (job.status === 'WAITING_APPROVAL') throw conflict();
    return { request, oneOffCancel, cancellation, plan: cancellation?.plan, open: null, evidence: null };
  }
  if (open.version !== job.version || (open.typed ? target !== open.id : target !== undefined)) throw conflict();
  const routine = membership === 'ROUTINE_ROOT' || membership === 'ACTIVE_MEMBER';
  const endRequest = open.intent === 'REQUEST_ROUTINE_END';
  const review = open.typed && routine && (endRequest || open.intent === 'NO_ADDITIONAL_FOLLOW_UP');
  if (review && kind !== 'INVALIDATE' && (!ledger || !request.v2 || !(await source.routineReview?.())
    || open.b || (endRequest && !String(open.endReason ?? '').trim()))) throw conflict();
  if (kind === 'APPROVE') {
    if (actor.role !== 'MANAGER' && actor.role !== 'ADMIN') throw conflict();
    if (open.typed) {
      if (review) {
        if (endRequest) {
          if (decision !== 'ROUTINE_END_ACCEPTED' && decision !== 'ROUTINE_END_REJECTED') throw conflict();
        } else if (decision !== (request.scheduledAt === undefined ? 'ROUTINE_CONTINUE' : 'ROUTINE_CONTINUE_RESCHEDULED')) {
          throw conflict();
        }
      } else if (open.b && membership === 'NON_ROUTINE') {
        if (!request.v2 || decision !== 'NON_ROUTINE_FOLLOW_UP' || !await source.oneOff?.()
          || (job.engagementKind !== 'TRAINING' && job.engagementKind !== 'PRODUCT_DEMO')
          || open.intent !== 'REQUEST_FOLLOW_UP' || open.channel !== 'ON_SITE' || !open.confirmed) throw conflict();
      } else if (open.b) {
        if (membership !== 'ROUTINE_ROOT' && membership !== 'ACTIVE_MEMBER') throw conflict();
        const changed = request.scheduledAt !== undefined
          && Date.parse(request.scheduledAt) !== Date.parse(open.b.proposedAt);
        const expected = changed ? 'ROUTINE_CONTINUE_RESCHEDULED' : 'ROUTINE_CONTINUE';
        if (decision !== expected) throw conflict();
      } else if (membership !== 'NON_ROUTINE' || decision !== 'NON_ROUTINE_NO_FOLLOW_UP') throw conflict();
    } else if (decision || (membership === 'NON_ROUTINE' && open.b)
      || ((membership === 'ACTIVE_MEMBER' || membership === 'ROUTINE_ROOT') && !open.b)) throw conflict();
  }
  const evidence: EngHistoryResolutionEvidence = {
    evidenceVersion: 1, kind: 'RESOLUTION', submissionId: open.id, resolutionId: randomUUID(),
    resolutionKind: kind, previousJobVersion: job.version, resultingJobVersion: job.version + 1,
  };
  const plan = cancellation?.plan ?? (kind === 'APPROVE' && ledger && (firstApproval || membership === 'ACTIVE_MEMBER')
    ? await ledger.plan(client, job, firstApproval) : undefined);
  if (plan && open.typed && !cancellation) {
    const expected = request.expectedVisitCycle;
    if (!request.v2 || (!firstApproval && (expected?.id !== plan.id || expected.version !== plan.from))) {
      throw conflict();
    }
  }
  const routineDecision = review && kind === 'APPROVE' ? {
    end: decision === 'ROUTINE_END_ACCEPTED', meetingAt: open.meetingAt,
    days: routineTargetDays(open.intent, open.outcome),
  } : undefined;
  return { request, open, evidence, plan, routineDecision, oneOffCancel, cancellation, endCycle: ledger?.end,
    startCycle: !cancellation && (firstApproval || plan) ? startCycle : undefined };
}

export type PendingResolution = NonNullable<Awaited<ReturnType<typeof prepareResolution>>> & { activityId?: string };

// 087 makes referenced operations immutable. Write only after completing the
// receipt and both intents, still on the same connection before COMMIT.
export async function finishResolution(client: PoolClient, pending: PendingResolution,
  receiptId: string, intents: string[], result: JobCardMutationReceipt) {
  const { request, open, evidence, activityId } = pending;
  const { actor, job, kind, sale } = request;
  if (!activityId || intents.length !== (sale ? 2 : kind === 'INVALIDATE' ? 0 : 1)) throw corrupt();
  if (pending.oneOffCancel) {
    if ((request.cancelContinuity?.decision === 'RESCHEDULE') !== Boolean(result.followUpJobCardId)
      || result.visitCycle) throw corrupt();
    if (!open) return;
  }
  if (pending.cancellation) {
    const { plan, ledger, decision } = pending.cancellation;
    const child = result.followUpJobCardId;
    if (decision === 'RESCHEDULE' && child) await ledger.replace(client, job, plan, activityId, child);
    else if (decision === 'END_CYCLE' && !child) await ledger.end(client, job, plan, activityId);
    else throw corrupt();
    // A cancellation outside WAITING_APPROVAL has no submission to close.
    if (!open) return;
  }
  if (!open || !evidence) throw corrupt();
  const approve = kind === 'APPROVE';
  const b = approve ? open.b : null;
  const childId = approve ? result.followUpJobCardId : undefined;
  const child = childId && (await client.query(`SELECT id, scheduled_at, scheduled_ends_at, type, assigned_to,
    follow_up_instructions, priority, due_date::text FROM job_cards
    WHERE organization_id=$1 AND id=$2 AND source_job_card_id=$3`,
  [actor.organizationId, childId, job.id])).rows[0];
  if (Boolean(childId) !== Boolean(child) || (approve && open.typed
    && (pending.routineDecision ? !pending.routineDecision.end : Boolean(b)) !== Boolean(child))) throw corrupt();
  const timeChanged = child && child.scheduled_at.toISOString() !== b?.proposedAt;
  const adjusted = !!child && (pending.routineDecision ? request.scheduledAt !== undefined
    : child.type !== b?.proposedType || child.assigned_to !== b?.proposedAssigneeId
    || child.follow_up_instructions !== b?.instructions || (request.scheduledAt !== undefined && timeChanged));
  const shifted = !pending.routineDecision && !!timeChanged && request.scheduledAt === undefined;
  if (shifted && b?.origin !== 'SYSTEM') throw conflict();
  const saleVersion = sale && (await client.query(
    'SELECT version FROM job_cards WHERE organization_id=$1 AND id=$2 AND sale_source_visit_id=$3',
    [actor.organizationId, sale.id, job.id])).rows[0]?.version;
  if (sale && saleVersion !== sale.version + Number(result.linkedSaleJobCardId === sale.id)) throw corrupt();
  if (result.deliveryJobCardId) {
    if (!approve || !sale || result.linkedSaleJobCardId !== sale.id) throw corrupt();
    const delivery = await client.query(`SELECT 1 FROM job_cards
      WHERE organization_id=$1 AND id=$2 AND delivery_source_sale_id=$3 AND type='PRODUCT_DELIVERY'`,
    [actor.organizationId, result.deliveryJobCardId, sale.id]);
    if (delivery.rowCount !== 1) throw corrupt();
  }
  await client.query(`INSERT INTO job_card_meeting_submission_resolutions (
    id, organization_id, job_card_id, submission_id, resolved_by, resolution_version, resolution_kind,
    resolved_at, resolver_role, previous_version, resolved_version, proposal_tip_activity_id,
    resolution_activity_id, resolution_receipt_id, resolution_intent_id, reason,
    invalidation_reason_code, revision_correction_due_at, decision_kind,
    b_proposed_at, b_proposed_type, b_proposed_assignee_id, b_instructions, b_origin, b_proposed_by,
    proposal_change_evidence, proposal_preserved, preapproval_operational_change, manager_adjusted, system_rescheduled,
    c_scheduled_at, c_scheduled_ends_at, c_type, c_assignee_id, c_instructions, c_priority, c_due_date,
    follow_up_job_card_id, sale_job_card_id, sale_previous_version, sale_resolved_version,
    sale_resolution_intent_id, sale_delivery_job_card_id
  ) VALUES ($1,$2,$3,$4,$5,1,$6,clock_timestamp(),$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
    $18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41)`,
  [evidence.resolutionId, actor.organizationId, job.id, open.id, actor.id, kind, actor.role,
    job.version, job.version + 1, open.tip, activityId, receiptId, intents[0], request.reason,
    request.invalidationCode, request.correctionDueAt, approve ? request.decision ?? 'LEGACY_APPROVAL' : null,
    b?.proposedAt, b?.proposedType, b?.proposedAssigneeId, b?.instructions, b?.origin, b?.proposedBy,
    approve ? JSON.stringify(open.changes) : null, approve ? !pending.routineDecision && !adjusted && !shifted : null,
    approve ? open.changes.length > 0 : null, approve ? adjusted : null, approve ? shifted : null,
    child?.scheduled_at, child?.scheduled_ends_at, child?.type, child?.assigned_to, child?.follow_up_instructions,
    child?.priority, child?.due_date, childId, sale?.id, sale?.version, saleVersion, intents[1], result.deliveryJobCardId]);
  if (await verifyCycle(client, actor.organizationId, job.id, open.id)) throw corrupt();
  if (pending.routineDecision?.end) {
    if (!pending.plan || !pending.endCycle) throw corrupt();
    await pending.endCycle(client, job, pending.plan, activityId);
  } else if (pending.startCycle) {
    if (!childId || child?.type !== 'SALES_MEETING') throw corrupt();
    await pending.startCycle(client, { organizationId: actor.organizationId, rootId: job.id,
      childId, resolutionId: evidence.resolutionId, plan: pending.plan });
  }
}
