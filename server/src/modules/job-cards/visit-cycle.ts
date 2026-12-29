import { assertRoutineStartEvidence } from './routine-start-command.js';
import { assertPreferenceSchema, type PreferenceSchema } from './preference-schema.js';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient, QueryResultRow } from 'pg';
import { AppError } from '../../errors/index.js';
import type { JobCard } from './types.js';
import { classifyMeetingSource, type Visit } from './meeting-source.js';
import type { CyclePlan, StartVisitCycle } from './meeting-resolution.js';

function invalid(): never {
  throw new AppError('MEETING_SOURCE_INTEGRITY_VIOLATION', 500, 'Görüşme kaynağı doğrulanamadı.');
}

// The previous controlled ledger has the same table columns but an ACTIVE-only
// constraint, a shorter evidence view and no permission to write a terminal tip.
export async function supportsRoutineReview(db: Pick<PoolClient, 'query'>) {
  const result = await db.query(`SELECT EXISTS (
    SELECT FROM pg_constraint WHERE conrelid=to_regclass('visit_cycles')
      AND conname='visit_cycles_review_end_unique' AND contype='u'
  ) AND (SELECT count(*)=2 FROM pg_attribute WHERE attrelid=to_regclass($1)
      AND attname IN ('state','end_activity_id') AND NOT attisdropped)
    AND has_column_privilege(to_regclass('visit_cycles'),'state','UPDATE')
    AND has_column_privilege(to_regclass('visit_cycles'),'end_activity_id','UPDATE')
    AND has_column_privilege(to_regclass('visit_cycles'),'current_id','UPDATE')
    AND has_column_privilege(to_regclass('visit_cycles'),'version','UPDATE') AS enabled`, ['visit_cycle_evidence']);
  return result.rows[0]?.enabled === true;
}

export async function supportsOneOff(db: Pick<PoolClient, 'query'>) {
  const result = await db.query(`SELECT EXISTS (SELECT FROM pg_constraint
    WHERE conrelid=to_regclass('job_card_meeting_submission_resolutions')
      AND conname='eng_one_off_plan_check' AND contype='c' AND convalidated) AS enabled`);
  return result.rows[0]?.enabled === true;
}

// Only the server creation command may supply this part of JOB_CREATED.
export function visitOrigin(kind: 'ROUTINE_START' | 'NON_ROUTINE' | 'APPROVAL_CHILD' | 'REPLACEMENT',
  customerId: string | null, engagementKind: JobCard['engagementKind']) {
  return { engSource: { version: 1, kind, customerId, engagementKind } };
}

// Lifecycle callers already hold the card lock. Immutable membership and
// creation evidence cannot move while the cycle row is locked.
export async function readVisitSource(db: PoolClient | Pool, job: Visit, lock: boolean) {
  const key = [job.organizationId, job.id];
  if (lock) {
    await db.query(`SELECT c.id FROM visit_cycle_members m JOIN visit_cycles c ON c.id=m.cycle_id
      WHERE m.organization_id=$1 AND m.job_card_id=$2 FOR UPDATE OF c`, key);
  }
  return (await readVisitSources(db, job.organizationId, [job]))[0]!;
}

// Load the complete chains for one authorized page in one query. Group by
// requested card, not by cycle, so distinct unmarked jobs never share proof.
export async function readVisitSources(db: PoolClient | Pool, organizationId: string, jobs: readonly Visit[]) {
  if (!jobs.length) return [];
  if (jobs.some(job => job.organizationId !== organizationId)) invalid();
  const { rows } = await db.query(`SELECT j.id AS requested_id, a.id AS activity,a.metadata->'engSource' AS marker,
      a.metadata ? 'engSource' AS marked,origin.valid AS authorized,
      m.cycle_id AS membership_id, e.*,
      EXISTS (SELECT 1 FROM job_card_activity_logs b WHERE b.organization_id=j.organization_id
        AND b.job_card_id=j.id AND b.metadata ? 'engCycle') AS has_transition,
      CASE WHEN a.metadata ? 'engSource' THEN false ELSE
        a.metadata ? 'manualFollowUp' OR EXISTS (
          SELECT FROM job_card_meeting_submission_resolutions r
          WHERE r.organization_id=j.organization_id AND r.follow_up_job_card_id=j.id
            AND r.decision_kind='NON_ROUTINE_FOLLOW_UP'
        ) OR EXISTS (
          SELECT FROM job_card_activity_logs x WHERE x.organization_id=j.organization_id
            AND x.metadata ? 'engOneOff' AND (x.job_card_id=j.id OR
              (x.job_card_id::text=a.metadata->>'replacesJobCardId' AND x.client_action_id=a.client_action_id))
        ) END AS has_one_off
    FROM job_cards j
    LEFT JOIN job_card_activity_logs a ON a.organization_id=j.organization_id
      AND a.job_card_id=j.id AND a.event_type='JOB_CREATED'
    LEFT JOIN visit_origin_evidence origin ON origin.id=a.id
    LEFT JOIN visit_cycle_members m ON m.organization_id=j.organization_id AND m.job_card_id=j.id
    LEFT JOIN visit_cycle_evidence e ON e.cycle_id=m.cycle_id
    WHERE j.organization_id=$1 AND j.id=ANY($2::uuid[]) ORDER BY j.id, e.position`,
  [organizationId, jobs.map(job => job.id)]);
  const evidence = new Map<string, QueryResultRow[]>();
  for (const row of rows) {
    const chain = evidence.get(row.requested_id);
    if (chain) chain.push(row);
    else evidence.set(row.requested_id, [row]);
  }
  return jobs.map(job => resolveVisitSource(job, evidence.get(job.id) ?? []));
}

function resolveVisitSource(job: Visit, rows: QueryResultRow[]) {
  const first = rows[0];
  if (!first || job.type !== 'SALES_MEETING') invalid();
  if (first.membership_id !== first.cycle_id || (first.has_transition && !first.membership_id)) invalid();
  if (!first.marked && !first.cycle_id && rows.length === 1) {
    if (first.authorized === false || first.has_one_off) invalid();
    return { source: 'UNKNOWN_LEGACY' as const };
  }
  const marker = first.marker;
  if (!first.authorized || !first.marked || !marker || marker.customerId !== job.customerId
    || marker.engagementKind !== job.engagementKind || rows.some(row => row.activity !== first.activity)) invalid();
  const creation = { ...job, version: marker.version, activityId: first.activity, kind: marker.kind };
  if (!first.cycle_id) {
    return { source: classifyMeetingSource(job, { origin: 'MARKED', creation, cycleId: null, cycle: null }) };
  }
  // The pre-review ledger had only active cycles and no state column.
  const state: unknown = first.state === undefined ? 'ACTIVE' : first.state;
  if (state !== 'ACTIVE' && state !== 'ENDED') invalid();
  if (rows.length !== first.version + (state === 'ENDED' ? 0 : 1) || rows.some((row, i) => !row.valid || row.position !== i)) invalid();
  const members = rows.map(row => ({
    cycleId: row.cycle_id, previousId: row.previous_id,
    creation: { id: row.job_card_id, activityId: row.creation_activity_id, version: 1 as const,
      organizationId: row.organization_id, customerId: row.customer_id, type: 'SALES_MEETING' as const,
      engagementKind: row.engagement_kind, sourceJobCardId: row.source_job_card_id, kind: row.entry_kind },
    transition: row.previous_id ? { kind: row.entry_kind === 'REPLACEMENT' ? 'CANCEL' as const : 'APPROVE' as const,
      activityId: row.resolution_activity_id,
      from: row.previous_id, to: row.job_card_id } : null,
  }));
  const source = classifyMeetingSource(job, { origin: 'MARKED', creation, cycleId: first.cycle_id, cycle: {
    id: first.cycle_id, rootId: first.root_id, organizationId: first.organization_id,
    customerId: first.customer_id, version: first.version, members,
    ...(state === 'ENDED'
      ? { state: 'ENDED' as const, currentId: null, currentStatus: null, endActivityId: first.end_activity_id }
      : { state: 'ACTIVE' as const, currentId: first.current_id, currentStatus: rows.at(-1)!.status, endActivityId: null }),
  } });
  const current = source === 'ACTIVE_MEMBER';
  const id: string = first.cycle_id;
  return { source, target: current ? { id, version: Number(first.version) } : undefined,
    cycle: { id, state, current } };
}

async function planContinuation(client: PoolClient, job: JobCard, first: boolean) {
  if (first) return { id: randomUUID(), from: 0, to: 1 };
  const { rows: [cycle] } = await client.query(`SELECT c.id,c.version FROM visit_cycles c
    JOIN visit_cycle_members m ON m.cycle_id=c.id AND m.job_card_id=c.current_id
    WHERE c.organization_id=$1 AND c.current_id=$2 AND c.state='ACTIVE' FOR UPDATE OF c`,
  [job.organizationId, job.id]);
  if (!cycle) invalid();
  return { id: cycle.id as string, from: Number(cycle.version), to: Number(cycle.version) + 1 };
}

const writeVisitCycle: StartVisitCycle = async (client, input) => {
  const { organizationId, rootId: previous, childId, resolutionId, plan } = input;
  if (!plan) invalid();
  const { rows } = await client.query(`SELECT r.resolution_activity_id,j.customer_id,a.id AS parent,b.id AS child
    FROM job_card_meeting_submission_resolutions r
    JOIN job_cards j ON j.id=r.job_card_id
    JOIN job_card_activity_logs a ON a.job_card_id=j.id AND a.event_type='JOB_CREATED'
    JOIN job_card_activity_logs b ON b.job_card_id=r.follow_up_job_card_id AND b.event_type='JOB_CREATED'
    WHERE r.organization_id=$1 AND r.job_card_id=$2 AND r.follow_up_job_card_id=$3 AND r.id=$4
      AND r.resolution_kind='APPROVE' AND j.status='COMPLETED'`,
  [organizationId, previous, childId, resolutionId]);
  if (rows.length !== 1) invalid();
  const proof = rows[0]!;
  await appendSuccessor(client, organizationId, previous, childId, plan, proof, resolutionId);
};

export async function supportsCancellation(client: PoolClient) {
  if (!await supportsRoutineReview(client)) return false;
  const { rows: [row] } = await client.query(`SELECT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid=to_regclass('visit_cycle_evidence')
      AND attname='cancellation_activity_id' AND NOT attisdropped
  ) AND has_function_privilege(
    to_regprocedure('valid_visit_cancellation(uuid,uuid,uuid,uuid)'), 'EXECUTE') AS enabled`);
  return row.enabled === true;
}

async function replaceVisit(client: PoolClient, job: JobCard, plan: CyclePlan, activityId: string, childId: string) {
  const { rows } = await client.query(`SELECT j.customer_id,a.id AS parent,b.id AS child,c.id AS resolution_activity_id
    FROM job_cards j
    JOIN job_card_activity_logs a ON a.job_card_id=j.id AND a.event_type='JOB_CREATED'
    JOIN job_card_activity_logs c ON c.job_card_id=j.id AND c.event_type='JOB_CANCELLED' AND c.id=$3
    JOIN job_card_activity_logs b ON b.job_card_id=$4 AND b.event_type='JOB_CREATED'
      AND b.organization_id=j.organization_id AND b.metadata->>'replacesJobCardId'=j.id::text
    WHERE j.organization_id=$1 AND j.id=$2 AND j.status='CANCELLED'`,
  [job.organizationId, job.id, activityId, childId]);
  if (rows.length !== 1) invalid();
  await appendSuccessor(client, job.organizationId, job.id, childId, plan, rows[0]!, null);
}

async function appendSuccessor(client: PoolClient, organizationId: string, previous: string, childId: string,
  plan: CyclePlan, proof: QueryResultRow, resolutionId: string | null) {
  const scope = [organizationId, plan.id, proof.customer_id];
  if (plan.from === 0) {
    await client.query(`INSERT INTO visit_cycles
      (organization_id,id,customer_id,root_id,founding_activity_id,version,state,current_id)
      VALUES ($1,$2,$3,$4,$5,1,'ACTIVE',$6)`, [...scope, previous, proof.resolution_activity_id, childId]);
    await client.query(`INSERT INTO visit_cycle_members
      (organization_id,cycle_id,customer_id,job_card_id,position,entry_kind,creation_activity_id)
      VALUES ($1,$2,$3,$4,0,'ROUTINE_START',$5)`, [...scope, previous, proof.parent]);
  } else {
    const result = await client.query(`UPDATE visit_cycles SET current_id=$6,version=version+1
      WHERE organization_id=$1 AND id=$2 AND customer_id=$3 AND current_id=$4 AND version=$5 AND state='ACTIVE'`,
    [...scope, previous, plan.from, childId]);
    if (result.rowCount !== 1) invalid();
  }
  // Pre-JOB-009 installations still support the existing approval INSERT.
  const evidenceColumn = resolutionId ? 'resolution_id' : 'cancellation_activity_id';
  await client.query(`INSERT INTO visit_cycle_members
    (organization_id,cycle_id,customer_id,job_card_id,position,entry_kind,creation_activity_id,previous_id,${evidenceColumn})
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
  [...scope, childId, plan.to, resolutionId ? 'APPROVAL_CHILD' : 'REPLACEMENT', proof.child, previous,
    resolutionId ?? proof.resolution_activity_id]);
}

async function endVisitCycle(client: PoolClient, job: JobCard, plan: CyclePlan,
  activityId: string) {
  const scope = [job.organizationId, plan.id, job.customerId, job.id, activityId];
  if (plan.from === 0) {
    await client.query(`INSERT INTO visit_cycles
      (organization_id,id,customer_id,root_id,founding_activity_id,version,state,end_activity_id)
      VALUES ($1,$2,$3,$4,$5,1,'ENDED',$5)`, scope);
    const root = await client.query(`INSERT INTO visit_cycle_members
      (organization_id,cycle_id,customer_id,job_card_id,position,entry_kind,creation_activity_id)
      SELECT $1,$2,$3,$4,0,'ROUTINE_START',id FROM job_card_activity_logs
      WHERE organization_id=$1 AND job_card_id=$4 AND event_type='JOB_CREATED'`, scope.slice(0, 4));
    if (root.rowCount !== 1) invalid();
  } else {
    const ended = await client.query(`UPDATE visit_cycles SET state='ENDED',current_id=NULL,
      end_activity_id=$5,version=version+1 WHERE organization_id=$1 AND id=$2 AND customer_id=$3
      AND current_id=$4 AND version=$6 AND state='ACTIVE'`, [...scope, plan.from]);
    if (ended.rowCount !== 1) invalid();
  }
}

export const visitCycleWriter = { plan: planContinuation, write: writeVisitCycle, end: endVisitCycle,
  supportsCancellation, replace: replaceVisit };

// The restore image supplies both evidence views and the SQL function.
// Reconstruct the graph from the base tables before trusting those objects.
async function assertRestoredCancellations(db: Pick<PoolClient, 'query'>) {
  const bad = await db.query(`WITH cancellations AS (
    SELECT j.id, j.organization_id, j.customer_id, j.source_job_card_id, j.cancel_reason,
      j.cancelled_by, j.cancelled_at, j.follow_up_cycle_end_reason AS reason, j.status,
      m.position, m.cycle_id, m.entry_kind, m.previous_id, m.creation_activity_id
    FROM visit_cycle_members m JOIN job_cards j ON j.id=m.job_card_id AND j.organization_id=m.organization_id
    WHERE j.cancelled_at IS NOT NULL OR j.status='CANCELLED'
      OR EXISTS (SELECT FROM job_card_activity_logs x WHERE x.job_card_id=j.id
        AND x.event_type='JOB_CANCELLED' AND x.metadata ? 'engCycle')
  )
  SELECT 1 FROM cancellations j
  LEFT JOIN visit_cycles c ON c.id=j.cycle_id AND c.organization_id=j.organization_id
  LEFT JOIN visit_cycle_members next ON next.cycle_id=c.id AND next.previous_id=j.id
  LEFT JOIN job_card_activity_logs x ON x.job_card_id=j.id AND x.organization_id=j.organization_id
    AND x.event_type='JOB_CANCELLED'
  LEFT JOIN job_card_notes n ON n.related_activity_id=x.id AND n.id::text=x.metadata->>'noteId'
  LEFT JOIN job_card_lifecycle_intents i ON i.job_card_id=j.id AND i.organization_id=j.organization_id
    AND i.client_action_id=x.client_action_id AND i.user_id=x.actor_id AND i.operation_key='JOB_CANCEL:'||j.id::text
  LEFT JOIN processed_actions r ON r.organization_id=i.organization_id AND r.user_id=i.user_id
    AND r.client_action_id=i.client_action_id AND r.operation_key=i.operation_key
  LEFT JOIN job_card_meeting_submission_resolutions h ON h.resolution_activity_id=x.id
  WHERE (
    c.customer_id=j.customer_id AND j.status IN ('CANCELLED','INVALIDATED')
    AND j.cancelled_by=x.actor_id AND j.cancelled_at=i.reserved_at
    AND n.job_card_id=j.id AND n.author_id=x.actor_id AND n.note=j.cancel_reason
    AND i.command='CANCEL' AND i.state='COMPLETED' AND i.request_hash=r.request_hash
    AND r.status='completed' AND r.status_code=200 AND r.response_body->>'jobCardId'=j.id::text
    AND x.old_value->'version'=to_jsonb(i.expected_version)
    AND x.new_value=jsonb_build_object('status','CANCELLED','version',i.expected_version+1)
    AND x.metadata->'engCycle'=jsonb_build_object('id',c.id,'from',j.position,'to',j.position+1)
    AND r.response_body->'visitCycle'=jsonb_build_object('id',c.id,'version',j.position+1)
    AND (j.position>0 OR (c.root_id=j.id AND c.founding_activity_id=x.id
      AND j.entry_kind='ROUTINE_START' AND j.previous_id IS NULL))
    AND CASE WHEN x.old_value->>'status'='WAITING_APPROVAL' THEN
      h.job_card_id=j.id AND h.resolution_kind='CANCEL' AND h.resolved_by=x.actor_id
      AND h.resolution_receipt_id=r.id AND h.resolution_intent_id=i.id
      AND h.submission_id::text=r.response_body->>'meetingSubmissionId'
      AND h.id::text=r.response_body->>'meetingResolutionId' AND h.sale_job_card_id IS NULL
      ELSE h.id IS NULL AND NOT (r.response_body ?| ARRAY['meetingSubmissionId','meetingResolutionId']) END
    AND CASE WHEN j.reason IS NOT NULL THEN
      c.state='ENDED' AND c.version=j.position+1 AND c.end_activity_id=x.id AND c.current_id IS NULL
      AND next.job_card_id IS NULL AND NOT (r.response_body ? 'followUpJobCardId')
      AND x.metadata->'followUpContinuity'=jsonb_build_object('decision','END_CYCLE','endReason',j.reason)
    ELSE next.entry_kind='REPLACEMENT' AND next.position=j.position+1 AND next.organization_id=j.organization_id
      AND to_jsonb(next)->>'cancellation_activity_id'=x.id::text AND next.resolution_id IS NULL
      AND next.job_card_id::text=r.response_body->>'followUpJobCardId'
      AND x.metadata#>>'{followUpContinuity,decision}'='RESCHEDULE' AND EXISTS (
        SELECT FROM job_cards child
        JOIN job_card_activity_logs a ON a.job_card_id=child.id AND a.id=next.creation_activity_id
        JOIN job_card_schedule_revisions initial ON initial.job_card_id=child.id AND initial.revision_no=1
        WHERE child.id=next.job_card_id AND child.organization_id=j.organization_id
          AND child.customer_id=j.customer_id AND child.engagement_kind='FOLLOW_UP'
          AND child.source_job_card_id IS NOT DISTINCT FROM j.source_job_card_id
          AND a.event_type='JOB_CREATED' AND a.actor_id=x.actor_id AND a.client_action_id=x.client_action_id
          AND a.metadata->>'replacesJobCardId'=j.id::text AND a.metadata#>>'{engSource,kind}'='REPLACEMENT'
          AND initial.source='FOLLOW_UP_CREATE'
          AND initial.scheduled_at=(x.metadata#>>'{followUpContinuity,scheduledAt}')::timestamptz)
    END
  ) IS NOT TRUE
  UNION ALL
  SELECT 1 FROM job_card_activity_logs a
    WHERE a.event_type='JOB_CANCELLED' AND a.metadata ? 'engCycle'
      AND NOT EXISTS (SELECT FROM cancellations j
        WHERE j.organization_id=a.organization_id AND j.id=a.job_card_id)
  LIMIT 1`);
  if (bad.rowCount) invalid();
}

// One-off visits have no cycle row. Reconstruct approval and replacement edges
// from the archived facts, independently of the installed views and live time.
async function assertRestoredOneOffs(db: Pick<PoolClient, 'query'>) {
  const bad = await db.query(`WITH origins AS (
    SELECT j.id, j.organization_id, j.customer_id, j.source_job_card_id, j.engagement_kind, j.status,
      j.cancelled_at, j.cancelled_by, j.cancel_reason, j.follow_up_cycle_end_reason,
      a.actor_id, a.client_action_id, a.metadata, j.created_by, a.metadata->>'replacesJobCardId' AS replaces
    FROM job_cards j JOIN job_card_activity_logs a ON a.organization_id=j.organization_id
      AND a.job_card_id=j.id AND a.event_type='JOB_CREATED'
    WHERE (a.metadata#>>'{engSource,kind}'='NON_ROUTINE' AND j.engagement_kind='FOLLOW_UP')
      OR a.metadata ? 'manualFollowUp'
  ), cancellations AS (
    SELECT x.job_card_id, x.actor_id, x.client_action_id, x.metadata, x.old_value, x.new_value,
      i.expected_version, i.reserved_at, n.note, p.response_body AS receipt
    FROM job_card_activity_logs x
    LEFT JOIN job_card_lifecycle_intents i ON i.organization_id=x.organization_id AND i.job_card_id=x.job_card_id
      AND i.command='CANCEL' AND i.state='COMPLETED' AND i.operation_key='JOB_CANCEL:'||x.job_card_id::text
      AND i.user_id=x.actor_id AND i.client_action_id=x.client_action_id
    LEFT JOIN processed_actions p ON p.organization_id=i.organization_id AND p.user_id=i.user_id
      AND p.client_action_id=i.client_action_id AND p.operation_key=i.operation_key AND p.request_hash=i.request_hash
      AND p.status='completed' AND p.status_code=200
    LEFT JOIN job_card_notes n ON n.related_activity_id=x.id AND n.id::text=x.metadata->>'noteId'
      AND n.author_id=x.actor_id AND n.job_card_id=x.job_card_id
    WHERE x.event_type='JOB_CANCELLED' AND x.metadata ? 'engOneOff'
  )
  SELECT 1 WHERE EXISTS (
    SELECT FROM origins j WHERE (
      j.engagement_kind='FOLLOW_UP' AND j.source_job_card_id IS NOT NULL AND j.metadata->>'sourceJobCardId'=j.source_job_card_id::text
      AND j.actor_id=j.created_by AND j.metadata->'engSource'=jsonb_build_object('version',1,
        'kind','NON_ROUTINE','customerId',j.customer_id,'engagementKind','FOLLOW_UP')
      AND NOT EXISTS (SELECT FROM visit_cycle_members m WHERE m.job_card_id=j.id)
      AND CASE WHEN j.metadata ? 'manualFollowUp' THEN
        j.metadata->'manualFollowUp'='true'::jsonb AND NOT (j.metadata ? 'replacesJobCardId') AND EXISTS (
          SELECT FROM processed_actions p WHERE p.organization_id=j.organization_id AND p.user_id=j.actor_id
            AND p.client_action_id=j.client_action_id AND p.operation_key='JOB_FOLLOW_UP_CREATE:'||j.source_job_card_id::text
            AND p.status='completed' AND p.status_code=200 AND p.response_body=jsonb_build_object('jobCardId',j.id))
        WHEN j.replaces IS NOT NULL THEN EXISTS (SELECT FROM cancellations x WHERE x.job_card_id::text=j.replaces)
        ELSE EXISTS (SELECT FROM job_card_meeting_submission_resolutions r
          WHERE r.follow_up_job_card_id=j.id AND r.decision_kind='NON_ROUTINE_FOLLOW_UP') END
    ) IS NOT TRUE
  ) OR EXISTS (
    SELECT FROM job_card_meeting_submission_resolutions r
    LEFT JOIN job_card_meeting_submissions s ON s.id=r.submission_id
    LEFT JOIN origins child ON child.id=r.follow_up_job_card_id
    LEFT JOIN job_card_activity_logs x ON x.id=r.resolution_activity_id
    LEFT JOIN job_card_schedule_revisions initial ON initial.job_card_id=child.id AND initial.revision_no=1
    LEFT JOIN processed_actions p ON p.id=r.resolution_receipt_id
    WHERE r.decision_kind='NON_ROUTINE_FOLLOW_UP' AND (
      s.source='TYPED' AND s.follow_up_intent='REQUEST_FOLLOW_UP' AND s.requested_channel='ON_SITE'
      AND s.engagement_kind IN ('PRODUCT_DEMO','TRAINING') AND s.confirmed_effect_signature IS NOT NULL
      AND r.job_card_id=s.job_card_id AND r.organization_id=child.organization_id
      AND child.source_job_card_id=r.job_card_id AND child.replaces IS NULL
      AND child.actor_id=x.actor_id AND child.client_action_id=x.client_action_id
      AND initial.source='FOLLOW_UP_CREATE' AND initial.scheduled_at=r.c_scheduled_at
      AND initial.scheduled_ends_at=r.c_scheduled_ends_at
      AND p.response_body->>'followUpJobCardId'=child.id::text AND NOT (p.response_body ? 'visitCycle')
    ) IS NOT TRUE
  ) OR EXISTS (
    SELECT FROM origins j FULL JOIN cancellations x ON x.job_card_id=j.id
    LEFT JOIN origins child ON child.replaces=j.id::text
    LEFT JOIN job_card_schedule_revisions initial ON initial.job_card_id=child.id AND initial.revision_no=1
    WHERE (j.cancelled_at IS NOT NULL OR j.status='CANCELLED' OR x.job_card_id IS NOT NULL OR child.id IS NOT NULL)
      AND (x.metadata->'engOneOff'='true'::jsonb AND NOT (x.metadata ? 'engCycle')
        AND j.status IN ('CANCELLED','INVALIDATED') AND j.cancelled_by=x.actor_id AND j.cancelled_at=x.reserved_at
        AND j.cancel_reason=x.note AND j.follow_up_cycle_end_reason IS NULL
        AND x.old_value->'version'=to_jsonb(x.expected_version)
        AND x.new_value=jsonb_build_object('status','CANCELLED','version',x.expected_version+1)
        AND x.receipt->>'jobCardId'=j.id::text AND NOT (x.receipt ? 'visitCycle')
        AND CASE x.metadata#>>'{followUpContinuity,decision}'
          WHEN 'CANCEL_ONCE' THEN child.id IS NULL AND NOT (x.receipt ? 'followUpJobCardId')
          WHEN 'RESCHEDULE' THEN child.id::text=x.receipt->>'followUpJobCardId'
            AND child.source_job_card_id IS NOT DISTINCT FROM j.source_job_card_id
            AND child.customer_id=j.customer_id AND child.organization_id=j.organization_id
            AND child.actor_id=x.actor_id AND child.client_action_id=x.client_action_id
            AND initial.source='FOLLOW_UP_CREATE'
            AND initial.scheduled_at=(x.metadata#>>'{followUpContinuity,scheduledAt}')::timestamptz
          ELSE false END) IS NOT TRUE
  )`);
  if (bad.rowCount) invalid();
}

// pg_restore installs constraint triggers after COPY. Validate the entire
// graph, including orphan evidence that reading only the active tips misses.
export async function assertRestoredVisitCycles(db: Pick<PoolClient, 'query'>, schema: PreferenceSchema) {
  await assertPreferenceSchema(db, schema);
  await assertRoutineStartEvidence(db);
  await assertRestoredCancellations(db);
  await assertRestoredOneOffs(db);
  if (schema === 'snapshot-v1') {
    const mismatch = await db.query(`SELECT 1 FROM job_card_meeting_submissions s
      FULL JOIN submission_preference_manifest m ON m.submission_id=s.id
        AND m.organization_id=s.organization_id AND m.job_card_id=s.job_card_id
      LEFT JOIN draft_time_preferences p ON p.organization_id=s.organization_id
        AND p.job_card_id=s.job_card_id AND p.saved_version=s.preference_saved_version
      WHERE m.saved_version IS DISTINCT FROM s.preference_saved_version
        OR m.snapshot_digest IS DISTINCT FROM sha256(convert_to(s.time_preference::text,'UTF8'))
        OR (s.time_preference IS NOT NULL AND (
          p.staff_id IS DISTINCT FROM s.assigned_to_at_submit
          OR p.suggestion IS DISTINCT FROM s.time_preference->'suggestion'
          OR p.selected_at IS DISTINCT FROM s.a_proposed_at
          OR p.reason IS DISTINCT FROM s.time_preference->>'reason'
          OR p.explanation IS DISTINCT FROM s.time_preference->>'explanation'))
      LIMIT 1`);
    if (mismatch.rowCount !== 0) invalid();

    // Compare the frozen submission (A), approval input (B) and created plan (C).
    // The live child may already have been brought forward or reassigned.
    const inconsistentApproval = await db.query(`SELECT 1 FROM job_card_meeting_submissions s
      JOIN job_card_meeting_submission_resolutions r ON r.submission_id=s.id
      WHERE s.time_preference IS NOT NULL AND r.resolution_kind='APPROVE' AND (
        EXISTS (SELECT 1 FROM job_card_schedule_revisions initial
          WHERE initial.organization_id=r.organization_id AND initial.job_card_id=r.follow_up_job_card_id
            AND initial.revision_no=1 AND initial.source='FOLLOW_UP_CREATE'
            AND initial.scheduled_at IS NOT DISTINCT FROM r.c_scheduled_at
            AND initial.scheduled_ends_at IS NOT DISTINCT FROM r.c_scheduled_ends_at)
        AND r.decision_kind IN ('ROUTINE_CONTINUE','ROUTINE_CONTINUE_RESCHEDULED')
        AND r.preapproval_operational_change = (jsonb_array_length(r.proposal_change_evidence)>0)
        AND (r.preapproval_operational_change OR
          (r.b_proposed_at=s.a_proposed_at AND r.b_origin=s.a_origin))
        AND (r.decision_kind <> 'ROUTINE_CONTINUE_RESCHEDULED' OR r.b_proposed_at <> r.c_scheduled_at)
        AND r.system_rescheduled = (r.decision_kind='ROUTINE_CONTINUE' AND r.b_proposed_at <> r.c_scheduled_at)
        AND (NOT r.system_rescheduled OR r.b_origin='SYSTEM')
        AND r.manager_adjusted = (r.decision_kind='ROUTINE_CONTINUE_RESCHEDULED'
          OR r.b_proposed_type IS DISTINCT FROM r.c_type
          OR r.b_proposed_assignee_id IS DISTINCT FROM r.c_assignee_id
          OR r.b_instructions IS DISTINCT FROM r.c_instructions)
        AND r.proposal_preserved = (NOT r.manager_adjusted AND NOT r.system_rescheduled)
      ) IS NOT TRUE LIMIT 1`);
    if (inconsistentApproval.rowCount !== 0) invalid();
  }
  const result = await db.query(`SELECT 1 WHERE
    EXISTS (SELECT 1 FROM visit_cycle_evidence WHERE NOT valid)
    -- An archive carries its own view definition. Recheck GY flags and creation
    -- times independently. A rejected end can use an automatic or manual plan.
    OR EXISTS (SELECT 1 FROM job_card_meeting_submission_resolutions r
      JOIN job_card_meeting_submissions s ON s.id=r.submission_id
      WHERE r.resolution_kind='APPROVE'
        AND s.follow_up_intent IN ('REQUEST_ROUTINE_END','NO_ADDITIONAL_FOLLOW_UP')
        AND r.decision_kind IN ('ROUTINE_CONTINUE','ROUTINE_CONTINUE_RESCHEDULED','ROUTINE_END_REJECTED','ROUTINE_END_ACCEPTED')
        AND (
          r.b_proposed_at IS NULL AND NOT r.proposal_preserved AND NOT r.system_rescheduled
          AND r.preapproval_operational_change=(jsonb_array_length(r.proposal_change_evidence)>0)
          AND (r.decision_kind='ROUTINE_END_REJECTED'
            OR r.manager_adjusted=(r.decision_kind='ROUTINE_CONTINUE_RESCHEDULED'))
          AND (r.decision_kind='ROUTINE_END_ACCEPTED' OR EXISTS (
            SELECT 1 FROM job_card_schedule_revisions initial
            WHERE initial.organization_id=r.organization_id AND initial.job_card_id=r.follow_up_job_card_id
              AND initial.revision_no=1 AND initial.source='FOLLOW_UP_CREATE'
              AND initial.scheduled_at=r.c_scheduled_at AND initial.scheduled_ends_at=r.c_scheduled_ends_at))
        ) IS NOT TRUE)
    OR EXISTS (SELECT 1 FROM visit_cycles c LEFT JOIN visit_cycle_members m ON m.cycle_id=c.id
      GROUP BY c.id HAVING count(m.job_card_id)<>c.version+(c.state='ACTIVE')::int)
    OR EXISTS (SELECT 1 FROM job_card_meeting_submission_resolutions r
      WHERE (r.decision_kind='ROUTINE_END_ACCEPTED' AND NOT EXISTS (
        SELECT 1 FROM visit_cycles c WHERE c.end_activity_id=r.resolution_activity_id))
      OR (r.decision_kind='ROUTINE_END_REJECTED' AND NOT EXISTS (
        SELECT 1 FROM visit_cycle_members m WHERE m.resolution_id=r.id)))
    OR EXISTS (SELECT 1 FROM visit_origin_evidence WHERE NOT valid)
    OR EXISTS (SELECT 1 FROM job_card_activity_logs a
      WHERE a.metadata ? 'engCycle' AND NOT EXISTS (
        SELECT 1 FROM visit_cycle_evidence e WHERE e.resolution_activity_id=a.id
          OR to_jsonb(e)->>'end_activity_id'=a.id::text))`);
  if (result.rowCount !== 0) invalid();
}
