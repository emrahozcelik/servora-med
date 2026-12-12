import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { OutcomeService } from '../src/modules/job-cards/outcome-service.js';
import { callJobRoute, buildPmService, databaseUrl, seedPmOrg, seedVisitJob, seedChangeRequest, withPmSchema } from './support/pm-harness.js';

const ago = (minutes: number) => new Date(Date.now()-minutes*60000);
const command = (v: Awaited<ReturnType<OutcomeService['read']>>,action:string) => ({
  action,clientActionId:randomUUID(),jobVersion:v.jobVersion,reviewId:v.reviewId,
  reviewVersion:v.reviewVersion,proof:v.proof,reason:'Verify physical delivery independently',
});

async function delivery(pool: Pool,scenario:'T1'|'T2'|'EXPIRED') {
  const org=await seedPmOrg(pool);
  const {staff,manager,customerId,organizationId,products}=org;
  const repo=new PostgresJobCardRepository(pool);
  const {service}=buildPmService(pool,{now:new Date(Date.now()+5000)},{assignmentWindowEnabled:true});
  const active=new OutcomeService(pool,true,repo,service);
  const disabled=new OutcomeService(pool,false,repo,service);
  const sale=(await pool.query(`INSERT INTO job_cards(organization_id,type,status,title,customer_id,assigned_to,
    created_by,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
    VALUES($1,'SALE','COMPLETED','Sale',$2,$3,$4,$5,$3,$5,$4) RETURNING id`,
    [organizationId,customerId,staff.id,manager.id,ago(800)])).rows[0].id;
  await pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
    VALUES($1,$2,$3,1,'Product',1)`,[organizationId,sale,products[0]]);
  const {id}=await seedVisitJob(pool,{organizationId,assignedTo:staff.id,createdBy:manager.id,customerId,
    type:'PRODUCT_DELIVERY',status:'NEW',scheduledAt:ago(120),scheduledEndsAt:ago(90),revisionCreatedAt:ago(750)});
  await pool.query('UPDATE job_cards SET delivery_source_sale_id=$1,created_at=$2 WHERE id=$3',[sale,ago(750),id]);
  const item=(await pool.query(`INSERT INTO job_card_delivery_items(organization_id,job_card_id,product_id,
    delivery_purpose,quantity,unit,product_name_snapshot) VALUES($1,$2,$3,'SALE',1,'pcs','Product') RETURNING id`,
    [organizationId,id,products[0]])).rows[0].id;
  await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,new_value)
    VALUES($1,$2,$3,'DELIVERY_ITEM_ADDED',$4)`,[organizationId,id,manager.id,{itemId:item,deliveredAt:null}]);
  if (scenario==='T2') await seedChangeRequest(pool,{organizationId,jobCardId:id,requestedBy:staff.id,
    requestedAt:ago(410),jobStatusAtRequest:'NEW',state:'CLOSED',resolution:'CORRECTED',resolvedBy:manager.id,resolvedAt:ago(390)});
  const count=scenario==='T1'?3:scenario==='T2'?2:1;
  for(let i=0;i<count;i++) {
    const open=scenario==='EXPIRED';
    await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
      opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
      VALUES($1,$2,$3,$4,'CREATE',$5,$6,$7,$8,$9,$10,$11)`,
      [organizationId,id,staff.id,ago(340-i*30),manager.id,ago(180),open?'OPEN':'DECLINED',open?null:ago(330-i*30),
        open?null:staff.id,open?null:'OTHER',open?null:scenario==='T2'?'Sale paid':'Delivered']);
  }
  return {...org,id,item,sale,active,disabled,service};
}

describe.skipIf(!databaseUrl)('Outcome review / real PostgreSQL',()=>{
  it.each(['T1','T2','EXPIRED'] as const)('%s requires an explicit operator result and ordinary approval',async scenario=>{
    await withPmSchema('or_positive',async pool=>{
      const {id,staff,manager,otherStaff,active,disabled,service,item}=await delivery(pool,scenario);
      const before=await active.read(manager,id);
      expect(before.actions).toEqual(['REQUEST']);
      expect((await disabled.read(manager,id)).actions).toEqual([]);
      await expect(active.read(otherStaff,id)).rejects.toMatchObject({statusCode:403});
      const request=command(before,'REQUEST');
      await active.execute(manager,id,request);
      const pending=await callJobRoute(staff,{method:'GET',url:'/api/job-cards/outcome-reviews?offset=0'},service,{pool,outcomes:disabled});
      expect(pending.json()).toEqual({items:[{id,title:expect.any(String),phase:'AWAITING_STAFF'}],more:false});
      expect((await active.pending(otherStaff,'0')).items).toEqual([]);
      expect((await active.pending({...manager,organizationId:randomUUID()},'0')).items).toEqual([]);
      await expect(active.pending(manager,'-1')).rejects.toMatchObject({statusCode:400});
      const view=await active.read(staff,id);
      expect(view.actions).toContain('APPLY');
      const proof={...command(view,'APPLY'),physicalDelivery:true,lines:[{id:item,quantity:'1.000',deliveredAt:ago(400).toISOString()}]};
      await expect(active.execute(staff,id,{...proof,physicalDelivery:false})).rejects.toMatchObject({statusCode:400});
      await expect(disabled.execute(staff,id,proof)).rejects.toMatchObject({statusCode:409});
      await expect(active.execute(staff,id,{...proof,clientActionId:randomUUID(),lines:[{...proof.lines[0],quantity:'0.500'}]})).rejects.toMatchObject({statusCode:409});
      const receipt=await active.execute(staff,id,proof);
      expect(receipt.phase).toBe('APPLIED');
      expect((await active.pending(manager,'0')).items).toEqual([]);
      expect(await disabled.execute(staff,id,proof)).toEqual(receipt);
      await expect(active.execute(staff,id,{...proof,reason:'new'})).rejects.toMatchObject({statusCode:409});
      const current=async()=> (await pool.query('SELECT status,accepted_at,started_at,delivery_evidence FROM job_cards WHERE id=$1',[id])).rows[0];
      expect(await current()).toMatchObject({status:'WAITING_APPROVAL',accepted_at:null,started_at:null,delivery_evidence:'DECLARED'});
      await service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:receipt.jobVersion});
      expect(await current()).toMatchObject({status:'COMPLETED',accepted_at:null,started_at:null});
      expect((await pool.query('SELECT fact_type FROM job_card_accountability_facts WHERE job_card_id=$1',[id])).rows).toEqual([{fact_type:'SUBMITTED'}]);
      expect((await pool.query('SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows.map(r=>r.state))
        .toEqual(scenario==='EXPIRED'?['EXPIRED']:Array(scenario==='T1'?3:2).fill('DECLINED'));
      if(scenario==='T2') expect((await pool.query('SELECT resolution FROM job_card_change_requests WHERE job_card_id=$1',[id])).rows).toEqual([{resolution:'CORRECTED'}]);
    });
  });
});

async function meeting(pool:Pool,kind:'S1'|'E1'|'G'|'EARLY',slotMinutes=200) {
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
  return {...org,id,active:new OutcomeService(pool,true,repo,service),service,disabled:new OutcomeService(pool,false,repo,service)};
}

describe.skipIf(!databaseUrl)('Historical meeting proof',()=>{
  it.each(['S1','E1','HOLD','REPLACE','NO_FOLLOW_UP','INDEPENDENT','EXISTING','E1_AGED','E1_FLOOR','E1_EXPIRED','S1_EXPIRED','G','EARLY'] as const)('%s keeps the actual time, preserves prior facts and does not start a session',async scenario=>{
    const independent=scenario==='INDEPENDENT'||scenario==='EXISTING';
    const kind=scenario==='HOLD'||scenario==='REPLACE'||scenario==='NO_FOLLOW_UP'||independent||scenario==='E1_AGED'||scenario==='E1_FLOOR'||scenario==='E1_EXPIRED'?'E1':scenario==='S1_EXPIRED'?'S1':scenario;
    await withPmSchema('or_visit',async pool=>{
      const {staff,manager,active,id,disabled,service}=await meeting(pool,kind,scenario==='E1_AGED'?15.05:200);
      if (scenario==='E1_AGED') {
        await pool.query("UPDATE job_cards SET version=7 WHERE id=$1",[id]);
        await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,old_value,new_value)
          VALUES($1,$2,$3,'JOB_FIELDS_UPDATED','{"priority":"NORMAL"}','{"priority":"HIGH"}')`,[staff.organizationId,id,manager.id]);
      }
      if (scenario==='E1_FLOOR') {
        await pool.query(`UPDATE job_card_activity_logs SET new_value=new_value-'acceptedAt'-'acceptedBy'
          WHERE job_card_id=$1 AND event_type='JOB_CREATED'`,[id]);
        // The wire clock is millisecond precision. Keep the request one microsecond past that tick.
        await pool.query(`UPDATE job_card_change_requests SET requested_at=requested_at+interval '1 microsecond'
          WHERE job_card_id=$1`,[id]);
      }
      if (scenario==='E1_EXPIRED'||scenario==='S1_EXPIRED') {
        const stale=command(await active.read(manager,id),'REQUEST');
        await pool.query(`UPDATE job_card_assignment_offers SET state='OPEN',closed_by=NULL,closed_at=NULL,
          close_reason=NULL,close_text=NULL,acceptance_due_at=$2 WHERE job_card_id=$1`,[id,ago(5)]);
        await expect(active.execute(manager,id,stale)).rejects.toMatchObject({statusCode:409});
        expect((await pool.query("SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1",[id])).rows)
          .toEqual([{state:'OPEN'}]);
      }
      const purpose='Independent equipment evaluation';
      if (scenario==='EXISTING') {
        const source=await service.detail(staff,id);
        const target=await seedVisitJob(pool,{organizationId:staff.organizationId,customerId:source.customerId!,
          assignedTo:staff.id,createdBy:manager.id,status:'ACCEPTED',
          scheduledAt:new Date(source.scheduledAt!),scheduledEndsAt:new Date(source.scheduledEndsAt!)});
        await pool.query('UPDATE job_cards SET title=$2 WHERE id=$1',[target.id,purpose]);
      }
      const read=()=>active.read(staff,id);
      if (kind==='EARLY') {
        const report=command(await read(),'RESULT_REPORTED');
        await active.execute(staff,id,report);
        expect((await pool.query('SELECT state,close_reason FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows)
          .toEqual([{state:'WITHDRAWN',close_reason:'OUTCOME_REVIEW'}]);
        await active.execute(manager,id,command(await active.read(manager,id),'CONFIRM'));
      } else if (kind!=='G') {
        const v=await active.read(manager,id);
        expect(v.actions).toContain('REQUEST');
        await active.execute(manager,id,command(v,'REQUEST'));
      }
      const v=await read();
      const action=kind==='G'?'DIRECT_REPORT':'DECLARE';
      expect(v.actions).toContain(action);
      const lower=scenario==='E1_FLOOR'?(await pool.query('SELECT requested_at FROM job_card_change_requests WHERE job_card_id=$1',[id])).rows[0].requested_at as Date:null;
      const at=lower?new Date(lower.getTime()+1).toISOString():ago(80).toISOString();
      const report={...command(v,action),meetingAt:at,channel:'PHONE',contact:'Customer'};
      await expect(active.execute(staff,id,{...report,clientActionId:randomUUID(),
        meetingAt:ago(kind==='E1'?10:800).toISOString()})).rejects.toMatchObject({statusCode:409});
      if (lower) {
        await expect(active.execute(staff,id,{...report,clientActionId:randomUUID(),
          meetingAt:lower.toISOString()})).rejects.toMatchObject({statusCode:409});
      }
      const receipt=await active.execute(staff,id,report);
      expect(await disabled.execute(staff,id,report)).toEqual(receipt);
      if (kind!=='G') {
        const confirm=command(await active.read(manager,id),'CONFIRM');
        if (kind==='E1') {
          await expect(active.execute(manager,id,confirm)).rejects.toMatchObject({statusCode:409});
          expect((await pool.query('SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows[0].state).toBe(scenario==='E1_EXPIRED'?'EXPIRED':'OPEN');
        }
        await active.execute(manager,id,{...confirm,...(independent?{plan:'INDEPENDENT',purpose}:kind==='E1'?{plan:['HOLD','REPLACE','NO_FOLLOW_UP','E1_AGED'].includes(scenario)?'FOLLOW_UP_HOLD':'RELEASE'}:{})});
        const apply=command(await read(),'APPLY');
        const result=await active.execute(staff,id,apply);
        expect(await active.execute(staff,id,apply)).toEqual(result);
        if (independent) {
          const targets=await pool.query(`SELECT t.title,t.source_job_card_id,t.status,o.state FROM job_outcome_plans p
            JOIN job_cards t ON t.id=p.target_job_id LEFT JOIN job_card_assignment_offers o ON o.job_card_id=t.id
            WHERE p.job_card_id=$1 AND p.kind='INDEPENDENT' AND p.state='LINKED' AND p.approval_intent_id IS NULL`,[id]);
          expect(targets.rows).toEqual([{title:purpose,source_job_card_id:null,status:scenario==='EXISTING'?'ACCEPTED':'NEW',
            state:scenario==='EXISTING'?null:'OPEN'}]);
        }
      }
      if (lower) {
        expect((await pool.query(`SELECT o.lower_at=q.requested_at AS exact FROM job_outcome_origins o
          JOIN job_card_change_requests q ON q.job_card_id=o.job_card_id
          WHERE o.job_card_id=$1`,[id])).rows).toEqual([{exact:true}]);
      }
      if (scenario.endsWith('EXPIRED')) {
        expect((await pool.query(`SELECT o.state,n.kind FROM job_card_assignment_offers o
          JOIN job_card_assignment_offer_notifications n ON n.offer_id=o.id WHERE o.job_card_id=$1`,[id])).rows)
          .toEqual([{state:'EXPIRED',kind:'ACCEPTANCE_EXPIRED'}]);
      }
      const {rows:[result]}=await pool.query(`SELECT status,accepted_at,started_at,retrospective_recorded_at,meeting_at
        FROM job_cards j JOIN job_card_meeting_details m ON j.id=m.job_card_id WHERE j.id=$1`,[id]);
      expect(result).toMatchObject({status:'IN_PROGRESS',started_at:null,retrospective_recorded_at:null,meeting_at:new Date(at)});
      expect(!!result.accepted_at).toBe(kind==='G');
      expect((await pool.query('SELECT 1 FROM job_cards WHERE source_job_card_id=$1 OR sale_source_visit_id=$1',[id])).rowCount).toBe(0);
      const details=await service.patchMeetingDetails(staff,id,{clientActionId:randomUUID(),
        expectedVersion:(await read()).jobVersion,meetingAt:at,outcome:scenario==='NO_FOLLOW_UP'?'NOT_INTERESTED':'POSITIVE',meetingSummary:'Confirmed result'});
      const slot=(await service.detail(staff,id)).scheduledAt!;
      const proposal={type:'SALES_MEETING' as const,assignedTo:staff.id,scheduledAt:slot,
        followUpInstructions:'Ayrılan zamanı kullan'};
      const submit=(version:number)=>service.submitForApproval(staff,id,{clientActionId:randomUUID(),
        expectedVersion:version,note:'Submit confirmed result',
        ...(scenario==='HOLD'?{followUpProposal:proposal}:{})});
      let submitted=await submit(details.jobCardVersion);
      if (scenario==='HOLD') {
        const checkHeld=async()=>{
          expect((await pool.query("SELECT state FROM job_outcome_plans WHERE job_card_id=$1",[id])).rows)
            .toEqual([{state:'HELD'}]);
          expect((await pool.query("SELECT 1 FROM job_cards WHERE source_job_card_id=$1",[id])).rowCount).toBe(0);
        };
        await checkHeld();
        const withdrawn=await service.withdrawFromApproval(staff,id,{clientActionId:randomUUID(),expectedVersion:submitted.version});
        await checkHeld();
        submitted=await submit(withdrawn.version);
        const revision=await service.requestRevision(manager,id,{clientActionId:randomUUID(),expectedVersion:submitted.version,
          revisionReason:'Please confirm the meeting summary'});
        await checkHeld();
        const resumed=await service.resume(staff,id,{clientActionId:randomUUID(),expectedVersion:revision.version});
        submitted=await submit(resumed.version);
        await expect(service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:submitted.version,
          followUp:{...proposal,scheduledAt:ago(-800).toISOString()}})).rejects.toMatchObject({statusCode:409});
        await checkHeld();
      }
      const children=async()=> (await pool.query('SELECT id FROM job_cards WHERE source_job_card_id=$1',[id])).rowCount;
      expect(await children()).toBe(0);
      if (scenario==='E1_AGED') {
        const stale={clientActionId:randomUUID(),expectedVersion:submitted.version,releaseHeldSlot:true as const,
          note:'Explicit later appointment',followUp:{...proposal,scheduledAt:ago(-800).toISOString()}};
        expect((await active.read(manager,id)).actions).not.toContain('EXPIRE_HOLD');
        await pool.query(`SELECT pg_sleep(greatest(0,extract(epoch FROM starts_at-interval '15 minutes'-clock_timestamp()))+0.01)
          FROM job_outcome_plans WHERE job_card_id=$1`,[id]);
        await expect(service.approve(manager,id,stale)).rejects.toMatchObject({statusCode:409});
        const expiry=command(await active.read(manager,id),'EXPIRE_HOLD');
        await expect(active.execute(staff,id,expiry)).rejects.toMatchObject({statusCode:409});
        expect((await disabled.read(manager,id)).actions).toEqual(['EXPIRE_HOLD']);
        const expired=await disabled.execute(manager,id,expiry);
        expect(expired.phase).toBe('EXPIRED');
        expect(await disabled.execute(manager,id,expiry)).toEqual(expired);
        await expect(service.approve(manager,id,{...stale,clientActionId:randomUUID()})).rejects.toMatchObject({statusCode:409});
        expect(await children()).toBe(0);
        const fresh={...stale,expectedVersion:expired.jobVersion,clientActionId:randomUUID()};
        await service.approve(manager,id,fresh);
        await service.approve(manager,id,fresh);
        expect(await children()).toBe(1);
        expect((await pool.query(`SELECT generation,state FROM job_outcome_plans WHERE job_card_id=$1 ORDER BY generation`,[id])).rows)
          .toEqual([{generation:1,state:'EXPIRED'},{generation:2,state:'LINKED'}]);
        return;
      }
      if (scenario==='REPLACE'||scenario==='NO_FOLLOW_UP') {
        const newPlan=scenario==='REPLACE'?{followUp:{...proposal,scheduledAt:ago(-780).toISOString()}}:{};
        const approval={...newPlan,clientActionId:randomUUID(),expectedVersion:submitted.version,releaseHeldSlot:true as const,
          note:'Manager explicitly releases the original appointment'};
        await expect(service.approve(manager,id,{...approval,note:' '})).rejects.toMatchObject({statusCode:400});
        const {releaseHeldSlot,...without}=approval;
        await expect(service.approve(manager,id,{...without,clientActionId:randomUUID()})).rejects.toMatchObject({statusCode:409});
        expect(await children()).toBe(0);
        expect((await service.approve(manager,id,approval)).status).toBe('COMPLETED');
        await service.approve(manager,id,approval);
        await expect(service.approve(manager,id,without)).rejects.toMatchObject({statusCode:409});
        expect(await children()).toBe(scenario==='REPLACE'?1:0);
        expect((await pool.query(`SELECT state,release_reason FROM job_outcome_plans WHERE job_card_id=$1
          AND approval_intent_id IS NOT NULL`,[id])).rows).toEqual([{state:'RELEASED',release_reason:approval.note}]);
        return;
      }
      let approval={clientActionId:randomUUID(),expectedVersion:submitted.version};
      if (scenario==='HOLD') {
        const choices=[approval,{...approval,clientActionId:randomUUID()}];
        const outcomes=await Promise.allSettled(choices.map(v=>service.approve(manager,id,v)));
        expect(outcomes.filter(o=>o.status==='fulfilled')).toHaveLength(1);
        const winner=outcomes.findIndex(o=>o.status==='fulfilled');
        expect(outcomes[1-winner]).toMatchObject({status:'rejected',reason:{statusCode:409}});
        approval=choices[winner]!;
      }
      expect((await service.approve(manager,id,approval)).status).toBe('COMPLETED');
      expect(await children()).toBe(1);
      await service.approve(manager,id,approval);
      expect(await children()).toBe(1);
      if(scenario==='HOLD') expect((await pool.query(`SELECT state FROM job_outcome_plans WHERE job_card_id=$1
        AND target_job_id IS NOT NULL AND approval_intent_id IS NOT NULL`,[id])).rows).toEqual([{state:'LINKED'}]);
      if (kind==='E1') expect((await pool.query('SELECT resolution FROM job_card_change_requests WHERE job_card_id=$1',[id])).rows)
        .toEqual([{resolution:'PREVIOUS_MEETING_RECORDED'}]);
    });
  },15_000);
});

// Opt-in when the pinned Git objects are available, including on a shallow CI checkout
// with that base fetched explicitly. The HTTP transport is Fastify injection only.
it.skipIf(!databaseUrl || process.env.OUTCOME_MIXED_VERSION!=='1')('d5ae4c7 web reads the actual V6 routes before, during and after shutdown',async()=>{
  const {execFileSync}=await import('node:child_process');
  const {mkdtemp,writeFile,mkdir,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {pathToFileURL}=await import('node:url');
  const dir=await mkdtemp(join(tmpdir(),'outcome-pinned-'));
  try {
    await mkdir(join(dir,'reports'));
    await mkdir(join(dir,'shell'));
    await mkdir(join(dir,'jobs'));
    await mkdir(join(dir,'services'));
    for(const file of ['jobs/jobs-api.ts','jobs/intervention-history-api.ts','services/api.ts',
      'services/calendar-api.ts','services/notifications-api.ts','services/web-push-api.ts',
      'reports/intervention-report-api.ts','jobs/intervention-filters.ts','paths.ts',
      'shell/context-return.ts','shell/route-identity.ts','shell/route-access.ts']) {
      const src=execFileSync('git',['show','d5ae4c7250d55da0f3b08b3af2cacc5218ce6a18:web/src/'+file]);
      await writeFile(join(dir,file),src);
    }
    const old=await import(/* @vite-ignore */ pathToFileURL(join(dir,'jobs/jobs-api.ts')).href);
    const history=await import(/* @vite-ignore */ pathToFileURL(join(dir,'jobs/intervention-history-api.ts')).href);
    await withPmSchema('or_mixed',async pool=>{
      const {manager,staff,service,active,disabled,id}=await meeting(pool,'EARLY');
      const {CalendarService}=await import('../src/modules/calendar/service.js');
      const {PostgresCalendarRepository}=await import('../src/modules/calendar/repository.js');
      const {NotificationService}=await import('../src/modules/notifications/service.js');
      const {PostgresNotificationRepository}=await import('../src/modules/notifications/repository.js');
      const {WebPushService}=await import('../src/modules/web-push/service.js');
      const {PostgresWebPushRepository}=await import('../src/modules/web-push/repository.js');
      const client=(file:string)=>import(/* @vite-ignore */ pathToFileURL(join(dir,file)).href);
      const calendar=await client('services/calendar-api.ts');
      const notifications=await client('services/notifications-api.ts');
      const push=await client('services/web-push-api.ts');
      const report=await client('reports/intervention-report-api.ts');
      const viewer={organizationId:staff.organizationId,userId:staff.id,sessionId:randomUUID()};
      // A pre-existing assignment notice must remain readable after the offer is withdrawn.
      await pool.query(`WITH a AS (
          INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type)
          VALUES ($1,$2,$3,'JOB_CREATED') RETURNING id
        ), r AS (
          INSERT INTO realtime_events(organization_id,source_activity_id,event_type,entity_type,entity_id,
            actor_user_id,audience_roles,audience_user_ids,resource_keys)
          SELECT $1,id,'job.created','job-card',$2,$3,ARRAY[]::VARCHAR(20)[],ARRAY[$4]::uuid[],ARRAY['notifications']
          FROM a RETURNING id
        )
        INSERT INTO in_app_notifications(organization_id,recipient_user_id,source_realtime_event_id,kind,
          entity_type,entity_id,created_at)
        SELECT $1,$4,id,'job.assigned','job-card',$2,now() FROM r`,[staff.organizationId,id,manager.id,staff.id]);
      let outcomes=disabled;
      vi.stubGlobal('fetch',async (url:string,init:RequestInit)=>{
        const res=await callJobRoute(manager,{method:'GET',url},service,{pool,outcomes});
        expect(init.method??'GET').toBe('GET');
        expect(res.statusCode,url).toBe(200);
        return new Response(res.body,{status:res.statusCode});
      });
      for(const mode of ['before','enabled','disabled','reopened']) {
        outcomes=mode==='enabled'||mode==='reopened'?active:disabled;
        const url='/api/job-cards/'+id+'/outcome-review?includeSaleCapability=true';
        const view=(await callJobRoute(staff,{method:'GET',url},service,{pool,outcomes})).json();
        if(mode==='enabled'){
          const result=await callJobRoute(staff,{method:'POST',url,payload:command(view,'RESULT_REPORTED')},service,{pool,outcomes});
          expect(result.statusCode).toBe(200);
        }
        if(mode==='before') expect(view.actions).toEqual([]);
        const job=await old.getJobCard(id);
        expect(job.assignmentOffer.state).toBe(mode==='before'?'OPEN':'WITHDRAWN');
        expect(job.assignmentOffer.closeReason).toBeNull();
        await old.listJobCards();
        await old.getJobCardBoard();
        await old.listJobCardActivity(id);
        await old.listAssignmentOffersNeedingAction();
        await history.getInterventionHistory({filter:'ALL'},null,new AbortController().signal);
        for(const metric of [null,...report.INTERVENTION_METRICS]) {
          await report.getInterventionReport({metric},null,new AbortController().signal);
        }
        // The old parsers consume the actual V6 service projections across the JSON boundary.
        const wire=(value:unknown)=>JSON.parse(JSON.stringify(value));
        const slots=await new CalendarService(true,new PostgresCalendarRepository(pool)).list(manager,{
          from:ago(1440).toISOString(),to:ago(-1440).toISOString(),assignedTo:null});
        expect(wire(slots.items).map(calendar.parseCalendarEvent)).toMatchObject([{jobCardId:id}]);
        const page=await new NotificationService(new PostgresNotificationRepository(pool)).list(viewer,{limit:10,cursor:null});
        expect(notifications.parseNotificationPage(wire(page)).items).toContainEqual(expect.objectContaining({kind:'job.assigned'}));
        const status=await new WebPushService({enabled:true,vapidPublicKey:'test-key',vapidPrivateKey:null,vapidSubject:null},
          new PostgresWebPushRepository(pool)).status(viewer);
        expect(push.parseWebPushStatus(wire(status))).toMatchObject({enabled:true,subscription:null});
      }
    });
  } finally {
    vi.unstubAllGlobals();
    await rm(dir,{recursive:true,force:true});
  }
},30_000);

describe.skipIf(!databaseUrl)('Evidence boundaries',()=>{
  it.each(['S1','E1','G'] as const)('%s supports one real linked sale and atomic paired approval',async kind=>{
    await withPmSchema('or_pair',async pool=>{
      const {manager,staff,active,service,id,metContactId,products}=await meeting(pool,kind);
      if (kind!=='G') await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const meetingAt=ago(80).toISOString();
      await active.execute(staff,id,{...command(await active.read(staff,id),kind==='G'?'DIRECT_REPORT':'DECLARE'),
        meetingAt,channel:'IN_PERSON',contact:'Customer representative'});
      if (kind!=='G') {
        await active.execute(manager,id,{...command(await active.read(manager,id),'CONFIRM'),...(kind==='E1'?{plan:'RELEASE'}:{})});
        await active.execute(staff,id,command(await active.read(staff,id),'APPLY'));
      }
      const route=async (actor:typeof staff,suffix:string,payload:Record<string,unknown>)=>
        callJobRoute(actor,{method:'POST',url:`/api/job-cards/${id}/${suffix}?includeSaleCapability=true`,payload},service);
      const details=await service.patchMeetingDetails(staff,id,{clientActionId:randomUUID(),meetingAt,
        expectedVersion:(await active.read(staff,id)).jobVersion,outcome:'NO_DECISION',meetingSummary:'In-person visit'});
      const sale={clientActionId:randomUUID(),expectedSourceVersion:details.jobCardVersion,title:'Explicit sale',
        soldAt:meetingAt,saleContactId:metContactId,items:[{productId:products[0],quantity:2}]};
      const created=await route(staff,'sales',sale);
      expect(created.statusCode,created.body).toBe(201);
      const saleId=created.json().jobCardId;
      expect((await route(staff,'sales',sale)).json().jobCardId).toBe(saleId);
      expect((await route(staff,'sales',{...sale,clientActionId:randomUUID()})).statusCode).toBe(409);
      const submitted=await route(staff,'submit-for-approval',{clientActionId:randomUUID(),expectedVersion:details.jobCardVersion,
        expectedSaleVersion:created.json().version,note:'Confirm the linked sale and visit'});
      expect(submitted.statusCode,submitted.body).toBe(200);
      const approval={clientActionId:randomUUID(),expectedVersion:submitted.json().version,
        expectedSaleVersion:(await pool.query('SELECT version FROM job_cards WHERE id=$1',[saleId])).rows[0].version};
      const approved=await route(manager,'approve',approval);
      expect(approved.statusCode,approved.body).toBe(200);
      expect((await route(manager,'approve',approval)).statusCode).toBe(200);
      const rows=await pool.query(`SELECT status,id FROM job_cards WHERE id=$1 OR sale_source_visit_id=$1`,[id]);
      expect(rows.rows).toHaveLength(2);
      expect(rows.rows).toEqual(expect.arrayContaining([{id,status:'COMPLETED'},{id:saleId,status:'COMPLETED'}]));
    });
  });

  it('G1 through G6 require an overdue current acceptance and never manufacture a request',async()=>{
    await withPmSchema('or_six',async pool=>{
      for(let i=1;i<=6;i++) {
        const {staff,manager,active,disabled,id,organizationId}=await meeting(pool,'G');
        expect((await disabled.read(staff,id)).actions).toEqual([]);
        expect((await active.read(manager,id)).actions).toEqual([]);
        const before=await active.read(staff,id);
        expect(before.actions).toEqual(['DIRECT_REPORT']);
        await active.execute(staff,id,{...command(before,'DIRECT_REPORT'),meetingAt:ago(i*10).toISOString(),
          channel:'IN_PERSON',contact:'Operator evidence '+i});
        expect((await pool.query('SELECT 1 FROM job_card_change_requests WHERE organization_id=$1',[organizationId])).rowCount).toBe(0);
        expect((await pool.query('SELECT status,started_at FROM job_cards WHERE id=$1',[id])).rows)
          .toEqual([{status:'IN_PROGRESS',started_at:null}]);
      }
    });
  });
  it('keeps PM exclusive with an existing request and stops an unacknowledged reset',async()=>{
    await withPmSchema('or_reset',async pool=>{
      const {staff,manager,active,id,organizationId}=await meeting(pool,'G');
      await seedChangeRequest(pool,{organizationId,jobCardId:id,requestedBy:staff.id,requestedAt:ago(125),jobStatusAtRequest:'ACCEPTED'});
      expect((await active.read(staff,id)).actions).toEqual([]);
      const {service}=buildPmService(pool,{now:new Date()},{assignmentWindowEnabled:true,outcomeReviewEnabled:true});
      expect((await service.detail(staff,id)).pastMeetingRecordAvailable).toBe(true);
      await expect(service.patch(manager,id,{expectedVersion:1,scheduledAt:ago(-150).toISOString()}))
        .rejects.toMatchObject({statusCode:409});
      expect((await service.detail(staff,id)).status).toBe('ACCEPTED');
    });
  });
  it('a different completed purpose is a relationship review and never authority to apply',async()=>{
    await withPmSchema('or_other',async pool=>{
      const {staff,manager,active,id}=await meeting(pool,'EARLY');
      const report={...command(await active.read(staff,id),'RESULT_REPORTED'),elsewhere:true};
      await active.execute(staff,id,report);
      const v=await active.read(manager,id);
      expect(v.elsewhere).toBe(true);
      expect(v.actions).toEqual(['RETURN']);
      await expect(active.execute(manager,id,command(v,'CONFIRM'))).rejects.toMatchObject({statusCode:409});
      expect((await active.read(staff,id)).actions).toEqual(['WITHDRAW']);
      expect((await pool.query('SELECT 1 FROM job_outcome_origins')).rowCount).toBe(0);
      expect((await pool.query('SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows)
        .toEqual([{state:'WITHDRAWN'}]);
    });
  });
  it('blocks old-tab reoffer and cancellation while a report awaits review, even with the writer off',async()=>{
    await withPmSchema('or_oldtab',async pool=>{
      const {staff,manager,active,disabled,service,id}=await meeting(pool,'EARLY');
      await active.execute(staff,id,command(await active.read(staff,id),'RESULT_REPORTED'));
      const attempt=()=>({expectedVersion:1,clientActionId:randomUUID()});
      await expect(service.reofferAssignment(manager,id,attempt())).rejects.toMatchObject({code:'VERSION_CONFLICT',statusCode:409});
      await expect(service.cancel(manager,id,{...attempt(),cancelReason:'Stale intent'})).rejects.toMatchObject({code:'VERSION_CONFLICT',statusCode:409});
      expect((await disabled.read(manager,id)).actions).toEqual(['RETURN']);
      await disabled.execute(manager,id,command(await disabled.read(manager,id),'RETURN'));
      expect((await disabled.pending(manager,'0')).items).toEqual([]);
      expect((await pool.query('SELECT status FROM job_cards WHERE id=$1',[id])).rows).toEqual([{status:'NEW'}]);
    });
  });
  it('rejects a stored timeout without the JOB-010 notice and a forged manager identity',async()=>{
    await withPmSchema('or_timeout',async pool=>{
      const {manager,staff,id,active}=await meeting(pool,'E1');
      await expect(active.read({...staff,role:'MANAGER'},id)).rejects.toMatchObject({statusCode:403});
      await expect(active.read({...manager,organizationId:randomUUID()},id)).rejects.toMatchObject({statusCode:403});
      await pool.query(`UPDATE job_card_assignment_offers SET state='EXPIRED',acceptance_due_at=$2,closed_at=$3
        WHERE job_card_id=$1`,[id,ago(5),ago(4)]);
      expect((await active.read(manager,id)).actions).toEqual([]);
    });
  });
  it('E1 with broken ancestry cannot become S1 and cannot release a future slot',async()=>{
    await withPmSchema('or_break',async pool=>{
      const {manager,id,active}=await meeting(pool,'E1');
      const request=command(await active.read(manager,id),'REQUEST');
      await pool.query("DELETE FROM job_card_activity_logs WHERE job_card_id=$1 AND event_type='JOB_FIELDS_UPDATED'",[id]);
      expect((await active.read(manager,id)).actions).toEqual([]);
      await expect(active.execute(manager,id,request)).rejects.toMatchObject({statusCode:409});
      expect((await pool.query('SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows[0].state).toBe('OPEN');
    });
  });
  it('T2 races only one request and preserves unknown delivery across shutdown',async()=>{
    await withPmSchema('or_race',async pool=>{
      const {manager,staff,active,id,disabled,item}=await delivery(pool,'T2');
      const before=await active.read(manager,id);
      const results=await Promise.allSettled([active.execute(manager,id,command(before,'REQUEST')),
        active.execute(manager,id,command(before,'REQUEST'))]);
      expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
      await expect(active.read({...manager,organizationId:randomUUID()},id)).rejects.toMatchObject({statusCode:403});
      await disabled.execute(staff,id,{...command(await disabled.read(staff,id),'WITHDRAW'),reason:'Teslim bilinmiyor'});
      expect((await pool.query('SELECT delivered_at FROM job_card_delivery_items WHERE id=$1',[item])).rows[0].delivered_at).toBeNull();
      expect((await pool.query('SELECT status,delivery_evidence FROM job_cards WHERE id=$1',[id])).rows[0])
        .toMatchObject({status:'NEW',delivery_evidence:null});
    });
  });
  it('T1 a deferred failure rolls the finalization back and consumes the same reservation',async()=>{
    await withPmSchema('or_rollback',async pool=>{
      const {staff,manager,active,id,item}=await delivery(pool,'T1');
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const apply={...command(await active.read(staff,id),'APPLY'),physicalDelivery:true,
        lines:[{id:item,quantity:'1.000',deliveredAt:ago(100).toISOString()}]};
      await pool.query(`CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'late failure'; END $$;
        CREATE CONSTRAINT TRIGGER late_failure AFTER INSERT ON job_outcome_origins
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit()`);
      await expect(active.execute(staff,id,apply)).rejects.toThrow('late failure');
      expect((await pool.query("SELECT state FROM job_card_lifecycle_intents WHERE job_card_id=$1",[id])).rows).toEqual([{state:'FAILED'}]);
      expect((await pool.query('SELECT 1 FROM processed_actions WHERE client_action_id=$1',[apply.clientActionId])).rowCount).toBe(0);
      expect((await pool.query('SELECT 1 FROM job_outcome_origins')).rowCount).toBe(0);
      expect((await pool.query('SELECT delivered_at FROM job_card_delivery_items WHERE id=$1',[item])).rows[0].delivered_at).toBeNull();
      await expect(active.execute(staff,id,apply)).rejects.toMatchObject({statusCode:409});
    });
  });
});

describe.skipIf(!databaseUrl)('Outcome lineage and subsequent changes',()=>{
  it.each(['T1','G'] as const)('%s retains the original time and appends a revision correction',async kind=>{
    await withPmSchema('or_amend',async pool=>{
      const sample=kind==='T1'?await delivery(pool,kind):await meeting(pool,kind);
      const {active,id,manager,staff,service}=sample;
      const original=ago(80).toISOString(),corrected=ago(95).toISOString();
      const version=async()=>(await active.read(staff,id)).jobVersion;
      if ('item' in sample) {
        await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
        await active.execute(staff,id,{...command(await active.read(staff,id),'APPLY'),physicalDelivery:true,
          lines:[{id:sample.item,quantity:'1.000',deliveredAt:original}]});
      } else {
        await active.execute(staff,id,{...command(await active.read(staff,id),'DIRECT_REPORT'),
          meetingAt:original,channel:'PHONE',contact:'Customer'});
        await service.patchMeetingDetails(staff,id,{clientActionId:randomUUID(),expectedVersion:await version(),
          outcome:'NOT_INTERESTED',meetingSummary:'Actual discussion'});
        await service.submitForApproval(staff,id,{clientActionId:randomUUID(),expectedVersion:await version(),note:'Please check'});
      }
      await service.requestRevision(manager,id,{clientActionId:randomUUID(),expectedVersion:await version(),revisionReason:'Verify the recorded time'});
      const change=async(time:string,actor:typeof staff|typeof manager=staff,expected?:number)=>'item' in sample
        ?service.patchDeliveryItem(actor,id,sample.item,{expectedVersion:expected??await version(),deliveredAt:time})
        :service.patchMeetingDetails(actor,id,{clientActionId:randomUUID(),expectedVersion:expected??await version(),meetingAt:time});
      const during=ago(90).toISOString();
      const before=await version();
      await expect(change(ago(900).toISOString())).rejects.toMatchObject({statusCode:409});
      await expect(change(during,manager)).rejects.toMatchObject({statusCode:409});
      expect(await version()).toBe(before);
      await change(during);
      await expect(change(corrected,staff,before)).rejects.toMatchObject({statusCode:409});
      await service.resume(staff,id,{clientActionId:randomUUID(),expectedVersion:await version()});
      await expect(change(ago(900).toISOString())).rejects.toMatchObject({statusCode:409});
      await change(corrected);
      await service.submitForApproval(staff,id,{clientActionId:randomUUID(),expectedVersion:await version(),note:'Time corrected'});
      await service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:await version()});
      expect((await pool.query(`SELECT c.prior_at,c.actual_at,e.actual_at AS first_at FROM job_outcome_corrections c
        JOIN job_outcome_origins o USING(organization_id,job_card_id,review_id)
        JOIN job_outcome_events e USING(organization_id,job_card_id,review_id,event_no) WHERE c.job_card_id=$1 ORDER BY c.job_version`,[id])).rows)
        .toEqual([{prior_at:new Date(original),actual_at:new Date(during),first_at:new Date(original)},
          {prior_at:new Date(during),actual_at:new Date(corrected),first_at:new Date(original)}]);
    });
  });
  it('binds two delivery time corrections to different versions during one revision',async()=>{
    await withPmSchema('or_multi',async pool=>{
      const {organizationId,staff,manager,active,service,id,item,sale,products}=await delivery(pool,'T1');
      await pool.query(`INSERT INTO job_card_sale_items
        (organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
        VALUES($1,$2,$3,1,'Second product',2)`,[organizationId,sale,products[1]]);
      const second=(await pool.query(`INSERT INTO job_card_delivery_items
        (organization_id,job_card_id,product_id,delivery_purpose,quantity,unit,product_name_snapshot)
        VALUES($1,$2,$3,'SALE',1,'pcs','Second product') RETURNING id`,[organizationId,id,products[1]])).rows[0].id;
      await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,new_value)
        VALUES($1,$2,$3,'DELIVERY_ITEM_ADDED',$4)`,[organizationId,id,manager.id,{itemId:second,deliveredAt:null}]);
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const at=ago(80).toISOString();
      await active.execute(staff,id,{...command(await active.read(staff,id),'APPLY'),physicalDelivery:true,
        lines:[item,second].map(id=>({id,quantity:'1.000',deliveredAt:at}))});
      const version=async()=>(await active.read(staff,id)).jobVersion;
      await service.requestRevision(manager,id,{clientActionId:randomUUID(),expectedVersion:await version(),revisionReason:'Check both times'});
      const v=await version();
      const patch={expectedVersion:v,deliveredAt:ago(90).toISOString()};
      await service.patchDeliveryItem(staff,id,item,patch);
      await expect(service.patchDeliveryItem(staff,id,second,patch)).rejects.toMatchObject({statusCode:409});
      await service.patchDeliveryItem(staff,id,second,{expectedVersion:v+1,deliveredAt:ago(92).toISOString()});
      expect((await pool.query(`SELECT item_id,job_version,prior_at FROM job_outcome_corrections
        WHERE job_card_id=$1 ORDER BY job_version`,[id])).rows).toEqual([
        {item_id:item,job_version:v+1,prior_at:new Date(at)},
        {item_id:second,job_version:v+2,prior_at:new Date(at)},
      ]);
    });
  });
  it.each(['S1','G'] as const)('%s preserves a prior linked sale and refuses another sale',async kind=>{
    await withPmSchema('or_existing',async pool=>{
      const {active,id,manager,staff,service,organizationId,products,customerId,metContactId}=await meeting(pool,kind);
      const at=ago(80).toISOString();
      const sale=(await pool.query(`INSERT INTO job_cards(organization_id,type,status,title,customer_id,assigned_to,created_by,
        sale_source_visit_id,accepted_at,accepted_by) VALUES($1,'SALE','ACCEPTED','Prior sale',$2,$3,$3,$4,$5,$3) RETURNING id`,
        [organizationId,customerId,staff.id,id,ago(90)])).rows[0].id;
      await pool.query(`INSERT INTO job_card_schedule_revisions
        (organization_id,job_card_id,revision_no,source,scheduled_at,scheduled_ends_at,created_by,created_at,organization_timezone)
        VALUES ($1,$2,1,'CREATE',NULL,NULL,$3,$4,'Europe/Istanbul')`,[organizationId,sale,staff.id,ago(90)]);
      await pool.query(`INSERT INTO job_card_sale_details(organization_id,job_card_id,sold_at,sale_contact_id,
        sale_contact_name_snapshot,source_visit_version,source_visit_title_snapshot,source_customer_name_snapshot)
        VALUES($1,$2,$3,$4,'Buyer',1,'Visit','Customer')`,[organizationId,sale,at,metContactId]);
      await pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
        VALUES($1,$2,$3,2,'Existing product',1)`,[organizationId,sale,products[0]]);
      const snapshot=async()=>(await pool.query(`SELECT to_jsonb(s) card,to_jsonb(d) details,to_jsonb(l) line
        FROM job_cards s JOIN job_card_sale_details d ON d.job_card_id=s.id JOIN job_card_sale_items l ON l.job_card_id=s.id
        WHERE s.sale_source_visit_id=$1`,[id])).rows;
      const before=await snapshot();
      expect(before).toHaveLength(1);
      if(kind==='S1') await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      await active.execute(staff,id,{...command(await active.read(staff,id),kind==='S1'?'DECLARE':'DIRECT_REPORT'),
        meetingAt:at,channel:'PHONE',contact:'Buyer'});
      if(kind==='S1') {
        await active.execute(manager,id,command(await active.read(manager,id),'CONFIRM'));
        await active.execute(staff,id,command(await active.read(staff,id),'APPLY'));
      }
      const details=await service.patchMeetingDetails(staff,id,{clientActionId:randomUUID(),
        meetingAt:at,expectedVersion:(await active.read(staff,id)).jobVersion,outcome:'NO_DECISION',meetingSummary:'Verified'});
      expect(await snapshot()).toEqual(before);
      const duplicate=await callJobRoute(staff,{method:'POST',url:`/api/job-cards/${id}/sales?includeSaleCapability=true`,
        payload:{clientActionId:randomUUID(),expectedSourceVersion:details.jobCardVersion,title:'Second sale',
          soldAt:at,saleContactId:metContactId,items:[{productId:products[0],quantity:2}]}},service);
      expect(duplicate.statusCode,duplicate.body).toBe(409);
      expect(await snapshot()).toEqual(before);
      const submitted=await service.submitForApproval(staff,id,{clientActionId:randomUUID(),expectedVersion:details.jobCardVersion,
        expectedSaleVersion:before[0].card.version,note:'Check existing sale'});
      await service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:submitted.version,
        expectedSaleVersion:(await snapshot())[0].card.version});
      expect((await snapshot()).map(s=>[s.card.id,s.card.status,s.line])).toEqual([[sale,'COMPLETED',before[0].line]]);
    });
  });
});


describe.skipIf(!databaseUrl)('Outcome review lifecycle interlocks',()=>{
  it('binds offboarding to the open review and supersedes staff authority atomically',async()=>{
    const {PostgresStaffOffboardingService}=await import('../src/modules/people/offboarding.js');
    await withPmSchema('or_transfer',async pool=>{
      const {staff,otherStaff,admin,active,id}=await meeting(pool,'EARLY');
      const times=[id,ago(-360),ago(-420)];
      await pool.query('UPDATE job_cards SET scheduled_at=$2,scheduled_ends_at=$3 WHERE id=$1',times);
      await pool.query('UPDATE job_card_schedule_revisions SET scheduled_at=$2,scheduled_ends_at=$3 WHERE job_card_id=$1',times);
      const offboard=new PostgresStaffOffboardingService(pool,undefined,()=>new Date(),{enabled:true});
      const owner={...admin,name:'Admin',email:'admin@example.invalid',isActive:true};
      const input=async()=>{
        const plan=await offboard.preview(owner,staff.id);
        return {planHash:plan.planHash,clientActionId:randomUUID(),reasonCode:'ACCESS_ENDED' as const,
          jobDecisions:plan.jobs.map(j=>({jobCardId:j.id,replacementUserId:otherStaff.id})),
          customerDecisions:plan.customers.map(c=>({customerId:c.id,action:'UNASSIGN' as const})),
          calendarDecisions:[],reminderDecisions:[],followUpDecisions:[]};
      };
      const stale=await input();
      const report=command(await active.read(staff,id),'RESULT_REPORTED');
      await active.execute(staff,id,report);
      await expect(offboard.execute(owner,staff.id,stale)).rejects.toMatchObject({code:'STALE_PLAN'});
      const confirmed=await input();
      const result=await offboard.execute(owner,staff.id,confirmed);
      expect(await offboard.execute(owner,staff.id,confirmed)).toEqual(result);
      expect((await pool.query(`SELECT r.phase,j.assigned_to,u.is_active FROM job_outcome_reviews r
        JOIN job_cards j ON j.id=r.job_card_id JOIN users u ON u.id=r.staff_id WHERE j.id=$1`,[id])).rows)
        .toEqual([{phase:'SUPERSEDED',assigned_to:otherStaff.id,is_active:false}]);
      await expect(active.execute(staff,id,report)).rejects.toMatchObject({statusCode:403});
      expect((await active.read(otherStaff,id)).reviewId).toBeNull();
    });
  });
  it('E1 does not reuse a decision made before effective offer expiry',async()=>{
    await withPmSchema('or_midexpiry',async pool=>{
      const {staff,manager,id,active}=await meeting(pool,'E1');
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const stale=command(await active.read(staff,id),'DECLARE');
      await pool.query(`UPDATE job_card_assignment_offers SET acceptance_due_at=$2 WHERE job_card_id=$1`,[id,ago(1)]);
      await expect(active.execute(staff,id,{...stale,meetingAt:ago(80).toISOString(),channel:'PHONE',contact:'Buyer'}))
        .rejects.toMatchObject({statusCode:409});
      await active.execute(manager,id,command(await active.read(manager,id),'RETURN'));
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      expect((await active.read(staff,id)).actions).toContain('DECLARE');
      expect((await pool.query(`SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1`,[id])).rows).toEqual([{state:'EXPIRED'}]);
      expect((await pool.query(`SELECT phase FROM job_outcome_reviews WHERE job_card_id=$1 ORDER BY opened_at`,[id])).rows)
        .toEqual([{phase:'RETURNED'},{phase:'AWAITING_STAFF'}]);
    });
  });
});

// Local opt-in browser contract. Requires the matching built web workspace and
// installed Playwright Chromium. Credentials never enter logs, argv or files.
if (databaseUrl && process.env.OUTCOME_BROWSER_DIR) it('real outcome HTTP sessions',async()=>{
  const {buildApp}=await import('../src/app.js');
  const {PostgresPeopleRepository}=await import('../src/modules/people/repository.js');
  const {PostgresCrmRepository}=await import('../src/modules/crm/repository.js');
  const {PostgresProductRepository}=await import('../src/modules/products/repository.js');
  const {PostgresWebPushRepository}=await import('../src/modules/web-push/repository.js');
  const {RealtimeService}=await import('../src/modules/realtime/service.js');
  const {PostgresRealtimeEventRepository}=await import('../src/modules/realtime/repository.js');
  const {InMemoryRealtimeEventBus}=await import('../src/modules/realtime/event-bus.js');
  const {loadConfig}=await import('../src/config.js');
  const {PostgresAuthRepository}=await import('../src/modules/auth/repository.js');
  const {PostgresNotificationRepository}=await import('../src/modules/notifications/repository.js');
  const {PostgresCalendarRepository}=await import('../src/modules/calendar/repository.js');
  const {createSessionToken}=await import('../src/modules/auth/crypto.js');
  const {staticModuleStateReader}=await import('../src/modules/installation-modules/state.js');
  const {spawn}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const url=new URL(databaseUrl);
  expect(url.hostname).toBe('127.0.0.1');
  expect(url.pathname).toMatch(/^\/servora_med_test_outcome_/);
  await withPmSchema('or_browser',async pool=>{
    const issue=async (id:string)=>{
      const token=createSessionToken();
      await pool.query(`INSERT INTO sessions(user_id,token_hash,expires_at)
        VALUES ($1,$2,now()+interval '30 minutes')`,[id,token.tokenHash]);
      return token.rawToken;
    };
    const cases=[];
    for(const k of ['T1','T2','E1','S1','G1','G2','G3','G4','G5','G6'] as const) {
      const sample=k==='T1'||k==='T2'?await delivery(pool,k):await meeting(pool,k==='E1'||k==='S1'?k:'G');
      cases.push({k,id:sample.id,staff:await issue(sample.staff.id),manager:await issue(sample.manager.id)});
    }
    const config=loadConfig({NODE_ENV:'test',DATABASE_URL:databaseUrl,LOG_LEVEL:'silent',
      JOB_OUTCOME_REVIEW_ENABLED:'true',JOB_ASSIGNMENT_WINDOW_ENABLED:'true',CALENDAR_ENABLED:'true',PAST_MEETING_RECOVERY_ENABLED:'true'});
    const {PostgresReportsRepository}=await import('../src/modules/reports/repository.js');
    const {AuthCredentialAdministration,PostgresSessionRevocationPort}=await import('../src/modules/auth/admin-ports.js');
    const bus=new InMemoryRealtimeEventBus();
    const app=await buildApp({...config,logLevel:'silent'},{pool,
      realtimeService:new RealtimeService(new PostgresRealtimeEventRepository(pool),bus),realtimePublisher:bus,
      reportsRepository:new PostgresReportsRepository(pool),
      peopleRepository:new PostgresPeopleRepository(pool,new AuthCredentialAdministration(),new PostgresSessionRevocationPort()),crmRepository:new PostgresCrmRepository(pool),
      productRepository:new PostgresProductRepository(pool),webPushRepository:new PostgresWebPushRepository(pool),
      authRepository:new PostgresAuthRepository(pool),
      jobCardRepository:new PostgresJobCardRepository(pool),notificationRepository:new PostgresNotificationRepository(pool),
      calendarRepository:new PostgresCalendarRepository(pool),moduleStateReader:staticModuleStateReader({CALENDAR:true})});
    try {
      const api=await app.listen({host:'127.0.0.1',port:0});
      const child=spawn(process.execPath,['scripts/outcome-browser.mjs'],{
        cwd:fileURLToPath(new URL('../../web/',import.meta.url)),stdio:['pipe','inherit','inherit'],
        env:{PATH:process.env.PATH,HOME:process.env.HOME,OUTCOME_OLD_WEB:process.env.OUTCOME_OLD_WEB,
          OUTCOME_BROWSER_DIR:process.env.OUTCOME_BROWSER_DIR,
          PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH}});
      const done=new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});
      child.stdin.end(JSON.stringify({api,cases}));
      expect(await done).toBe(0);
      for(const sample of cases) {
        const actual=await pool.query('SELECT status,started_at FROM job_cards WHERE id=$1',[sample.id]);
        expect(actual.rows).toEqual([{status:'COMPLETED',started_at:null}]);
      }
    } finally {await app.close();}
  });
},600_000);
