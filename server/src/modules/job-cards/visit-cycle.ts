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
        AND b.job_card_id=j.id AND b.metadata ? 'engCycle') AS has_transition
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
  if (!first.marked && !first.cycle_id && rows.length === 1) return { source: 'UNKNOWN_LEGACY' as const };
  const marker = first.marker;
  if (!first.authorized || !first.marked || !marker || marker.customerId !== job.customerId
    || marker.engagementKind !== job.engagementKind || rows.some(row => row.activity !== first.activity)) invalid();
  const creation = { ...job, version: marker.version, activityId: first.activity, kind: marker.kind };
  if (!first.cycle_id) {
    return { source: classifyMeetingSource(job, { origin: 'MARKED', creation, cycleId: null, cycle: null }) };
  }
  if (rows.length !== first.version + (first.state === 'ENDED' ? 0 : 1) || rows.some((row, i) => !row.valid || row.position !== i)) invalid();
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
    ...(first.state === 'ENDED'
      ? { state: 'ENDED' as const, currentId: null, currentStatus: null, endActivityId: first.end_activity_id }
      : { state: 'ACTIVE' as const, currentId: first.current_id, currentStatus: rows.at(-1)!.status, endActivityId: null }),
  } });
  return { source, target: source === 'ACTIVE_MEMBER' ? { id: first.cycle_id as string, version: Number(first.version) } : undefined };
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

async function supportsCancellation(client: PoolClient) {
  if (!await supportsRoutineReview(client)) return false;
  const { rows: [row] } = await client.query(`SELECT EXISTS (
    SELECT FROM pg_attribute WHERE attrelid=to_regclass('visit_cycle_evidence')
      AND attname='cancellation_activity_id' AND NOT attisdropped
  ) AS enabled`);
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

// pg_restore installs constraint triggers after COPY. Validate the entire
// graph, including orphan evidence that reading only the active tips misses.
export async function assertRestoredVisitCycles(db: Pick<PoolClient, 'query'>, schema: PreferenceSchema) {
  await assertPreferenceSchema(db, schema);
  await assertRoutineStartEvidence(db);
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
