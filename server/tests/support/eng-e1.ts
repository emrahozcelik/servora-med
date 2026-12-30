import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import { OutcomeService } from '../../src/modules/job-cards/outcome-service.js';
import { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import { visitOrigin } from '../../src/modules/job-cards/visit-cycle.js';
import { effects } from './eng-accept-effects.js';
import { buildPmService, seedChangeRequest, seedPmOrg, seedVisitJob } from './pm-harness.js';

export const ago = (minutes: number) => new Date(Date.now()-minutes*60000);
export const command = (v: Awaited<ReturnType<OutcomeService['read']>>,action:string) => ({
  action,clientActionId:randomUUID(),jobVersion:v.jobVersion,reviewId:v.reviewId,
  reviewVersion:v.reviewVersion,proof:v.proof,reason:'Verify physical delivery independently',
});

export async function meeting(pool:Pool,kind:'S1'|'E1'|'G'|'EARLY',slotMinutes=200) {
  const org=await seedPmOrg(pool);
  const {organizationId,staff,manager,customerId}=org;
  const initial=ago(600), reset=ago(20), start=ago(200), end=ago(170);
  const {id}=await seedVisitJob(pool,{organizationId,assignedTo:staff.id,createdBy:manager.id,customerId,
    status:kind==='G'?'ACCEPTED':'NEW',scheduledAt:start,scheduledEndsAt:end,
    acceptedAt:kind==='G'?initial:null,revisionCreatedAt:initial});
  await pool.query('UPDATE job_cards SET created_at=$2 WHERE id=$1',[id,initial]);
  const scope=[organizationId,id,staff.id,manager.id];
  const future=ago(-slotMinutes),futureEnd=new Date(future.getTime()+3600000);
  if (kind==='E1') {
    const parent=await seedVisitJob(pool,{organizationId,customerId,assignedTo:staff.id,createdBy:manager.id,
      scheduledAt:ago(1000),scheduledEndsAt:ago(940),status:'ACCEPTED',acceptedAt:ago(1100)});
    await pool.query(`UPDATE job_cards SET status='COMPLETED',started_at=$2,staff_completed_at=$3,staff_completed_by=assigned_to,
      manager_approved_at=$4,manager_approved_by=created_by WHERE id=$1`,[parent.id,ago(1000),ago(940),ago(610)]);
    await pool.query(`UPDATE job_cards SET engagement_kind='FOLLOW_UP',source_job_card_id=$2,
      follow_up_instructions='Continue the previous visit' WHERE id=$1`,[id,parent.id]);
    await pool.query("UPDATE job_card_assignment_history SET source='FOLLOW_UP_CREATE' WHERE job_card_id=$1",[id]);
    await pool.query("UPDATE job_card_schedule_revisions SET source='FOLLOW_UP_CREATE' WHERE job_card_id=$1",[id]);
    const request=await seedChangeRequest(pool,{organizationId,jobCardId:id,requestedBy:staff.id,requestedAt:ago(130),jobStatusAtRequest:'ACCEPTED'});
    await pool.query("UPDATE job_card_change_requests SET reason_code='CUSTOMER_POSTPONED' WHERE id=$1",[request]);
    await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,old_value,new_value,created_at,metadata)
      VALUES($1,$2,$3,'JOB_CREATED',NULL,$5,$6,$10),($1,$2,$4,'JOB_FIELDS_UPDATED',$7,$8,$9,NULL)`,
      [...scope,{assignedTo:staff.id,version:1,status:'ACCEPTED',acceptedBy:staff.id,acceptedAt:initial,
        engagementKind:'FOLLOW_UP'},initial,{status:'ACCEPTED',scheduledAt:start,scheduledEndsAt:end},
        {status:'NEW',scheduledAt:future,scheduledEndsAt:futureEnd},reset,{sourceJobCardId:parent.id}]);
    await pool.query(`INSERT INTO job_card_schedule_revisions(organization_id,job_card_id,revision_no,source,
      scheduled_at,scheduled_ends_at,created_by,created_at,organization_timezone)
      VALUES($1,$2,2,'RESCHEDULE',$3,$4,$5,$6,'Europe/Istanbul')`,[organizationId,id,future,futureEnd,manager.id,reset]);
    await pool.query('UPDATE job_cards SET version=2,scheduled_at=$2,scheduled_ends_at=$3 WHERE id=$1',[id,future,futureEnd]);
  }
  if (kind!=='G') {
    const decline=kind==='S1';
    await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,
      opened_by,opened_reason,opened_at,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [...scope,kind==='E1'?'RESCHEDULE':'CREATE',kind==='E1'?reset:ago(500),decline?ago(260):ago(-80),
        decline?'DECLINED':'OPEN',decline?ago(450):null,decline?staff.id:null,decline?'OTHER':null,decline?'Done':null]);
  }
  const {service}=buildPmService(pool,{now:new Date(Date.now()+5000)},{assignmentWindowEnabled:true});
  const repo=new PostgresJobCardRepository(pool);
  return {...org,id,active:new OutcomeService(pool, true,repo,service),service,disabled:new OutcomeService(pool, false,repo,service)};
}

export async function exerciseE1(
  pool: Pool, profile: 'current' | '836', scenario: 'known' | 'late' | 'distinct' | 'existing',
  approveChild?: () => Promise<void>,
) {
  const { staff, manager, customerId, active, id } = await meeting(pool, 'E1');
  const ledger = new JobCardService(new PostgresJobCardRepository(pool, 'ledger'));
  const verifiedRoot = async (title: string, scheduledAt: Date, scheduledEndsAt: Date) => {
    const root = await seedVisitJob(pool, {
      organizationId: staff.organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
      scheduledAt, scheduledEndsAt,
    });
    await pool.query('UPDATE job_cards SET title=$2 WHERE id=$1', [root.id, title]);
    await pool.query(`INSERT INTO job_card_activity_logs
      (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
      VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`,
    [staff.organizationId, root.id, manager.id, visitOrigin('ROUTINE_START', customerId, 'CUSTOMER_VISIT'), randomUUID()]);
    return root.id;
  };
  const child = !!approveChild;
  const late = scenario === 'late';
  const duplicate = child ? ' RACE ' : 'ÖLÇÜ   SETİ'.normalize('NFD');
  const openRoutine = async () => {
    if (approveChild) {
      // The approval fixture selects the customer named Customer.
      await pool.query("UPDATE customers SET name='Customer' WHERE id=$1", [customerId]);
      await approveChild();
      return;
    }
    if (profile === '836') return verifiedRoot('Ölçü seti', ago(-7200), ago(-7260));
    return ledger.startIndependentRoutine(manager, customerId, {
      purpose: 'Ölçü seti', assignedTo: staff.id, clientActionId: randomUUID(),
      scheduledAt: ago(-7200).toISOString(), reviewId: (await ledger.reviewRoutineStart(manager, customerId)).reviewId,
      reason: 'Separate product', confirmIndependent: true,
    });
  };
  let existingId: string | undefined;
  if (scenario === 'existing') {
    const source = await ledger.detail(staff, id);
    existingId = await verifiedRoot('Cihaz kurulumu', new Date(source.scheduledAt!), new Date(source.scheduledEndsAt!));
    if (profile === 'current') expect((await ledger.reviewRoutineStart(manager, customerId)).plans)
      .toContainEqual(expect.objectContaining({ id: existingId, source: 'ROUTINE_ROOT' }));
  } else if (!late) await openRoutine();
  await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
  await active.execute(staff, id, { ...command(await active.read(staff, id), 'DECLARE'),
    meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Customer' });
  const pending = await active.read(manager, id);
  const confirm = (purpose: string) => active.execute(manager, id, {
    ...command(pending, 'CONFIRM'), plan: 'INDEPENDENT', purpose,
  });
  if (scenario === 'known') {
    const original = await effects(pool);
    await expect(confirm(duplicate)).rejects.toMatchObject({
      code: 'CUSTOMER_VISIT_DUPLICATE', statusCode: 409, details: { conflicts: [] },
    });
    expect(await effects(pool)).toEqual(original);
    expect(await active.read(manager, id)).toMatchObject({
      phase: 'AWAITING_MANAGER', reviewVersion: pending.reviewVersion, jobVersion: pending.jobVersion,
      actions: expect.arrayContaining(['CONFIRM']),
    });
    expect((await active.read(staff, id)).actions).not.toContain('APPLY');
  }
  const purpose = late ? duplicate : 'Cihaz kurulumu';
  await confirm(purpose);
  if (late) await openRoutine();
  const apply = command(await active.read(staff, id), 'APPLY');
  const applyOnce = () => active.execute(staff, id, apply);
  const before = await effects(pool, true);
  if (late) {
    await expect(applyOnce()).rejects.toMatchObject({
      message: expect.stringMatching(/yönetici/i),
      code: 'CUSTOMER_VISIT_DUPLICATE', statusCode: 409, details: { conflicts: [] },
    });
    expect(await effects(pool, true)).toEqual(before);
    expect((await pool.query(`SELECT state, client_action_id, failure_code
      FROM job_card_lifecycle_intents WHERE job_card_id=$1`, [id])).rows)
      .toEqual([{ state: 'FAILED', client_action_id: apply.clientActionId, failure_code: 'OUTCOME_ABORTED' }]);
    const failed = await effects(pool);
    await expect(applyOnce()).rejects.toMatchObject({ statusCode: 409 });
    expect(await effects(pool)).toEqual(failed);
    const resolution = await active.read(manager, id);
    expect(resolution.actions).toContain('RETURN');
    await expect(active.execute(manager, id, command(resolution, 'RETURN'))).resolves.toMatchObject({ phase: 'RETURNED' });
    const returned = await effects(pool);
    for (const table of ['job_cards', 'job_card_assignment_offers', 'job_card_change_requests',
      'job_card_schedule_revisions', 'job_card_lifecycle_intents', 'job_outcome_plans']) {
      expect(returned[table], table).toEqual(failed[table]);
    }
    const newReview = await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
    expect(newReview.reviewId).not.toBe(resolution.reviewId);
    await active.execute(staff, id, { ...command(await active.read(staff, id), 'DECLARE'),
      meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Customer' });
    await active.execute(manager, id, { ...command(await active.read(manager, id), 'CONFIRM'),
      plan: 'INDEPENDENT', purpose: 'Cihaz kurulumu' });
    const fresh = command(await active.read(staff, id), 'APPLY');
    const result = await active.execute(staff, id, fresh);
    expect(result).toMatchObject({ phase: 'APPLIED', reviewId: newReview.reviewId });
    const done = await effects(pool);
    expect(await active.execute(staff, id, fresh)).toEqual(result);
    expect(await effects(pool)).toEqual(done);
    expect(JSON.parse(done.job_cards)).toHaveLength(JSON.parse(failed.job_cards).length + 1);
    expect((await pool.query(`SELECT j.title,o.state FROM job_outcome_plans p
      JOIN job_cards j ON j.id=p.target_job_id JOIN job_card_assignment_offers o ON o.job_card_id=j.id
      WHERE p.job_card_id=$1 AND p.review_id=$2 AND p.state='LINKED'`, [id,newReview.reviewId])).rows)
      .toEqual([{ title: 'Cihaz kurulumu', state: 'OPEN' }]);
  } else {
    const receipt = await applyOnce();
    const after = await effects(pool);
    expect(await applyOnce()).toEqual(receipt);
    expect(await effects(pool)).toEqual(after);
    if (existingId) {
      expect((await pool.query(`SELECT target_job_id FROM job_outcome_plans
        WHERE job_card_id=$1 AND kind='INDEPENDENT' AND state='LINKED'`, [id])).rows)
        .toEqual([{ target_job_id: existingId }]);
      expect(JSON.parse(after.job_cards)).toHaveLength(JSON.parse(before.job_cards).length);
      for (const table of ['job_cards', 'job_card_assignment_offers', 'job_card_schedule_revisions']) {
        const key = table === 'job_cards' ? 'id' : 'job_card_id';
        const exactTarget = (data: string) => JSON.parse(data).filter((row: Record<string, string>) => row[key] === existingId);
        expect(exactTarget(after[table]), table).toEqual(exactTarget(before[table]));
      }
      return;
    }
    expect((await pool.query(`SELECT j.title,j.engagement_kind,o.state FROM job_outcome_plans p
      JOIN job_cards j ON j.id=p.target_job_id JOIN job_card_assignment_offers o ON o.job_card_id=j.id
      WHERE p.job_card_id=$1 AND p.kind='INDEPENDENT' AND p.state='LINKED'`, [id])).rows)
      .toEqual([{ title: purpose, engagement_kind: 'CUSTOMER_VISIT', state: 'OPEN' }]);
    expect(JSON.parse(after.job_cards)).toHaveLength(JSON.parse(before.job_cards).length + 1);
  }
}
