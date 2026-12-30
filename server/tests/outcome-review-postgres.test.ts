import { effects } from './support/eng-accept-effects.js';
import { readFile } from 'node:fs/promises';
import { visitOrigin } from '../src/modules/job-cards/visit-cycle.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { gatePoolStatements } from './support/lifecycle-intent-harness.js';
import { assertCoreBridgeReady } from '../src/modules/installation-modules/core-bridge.js';
import { PostgresOperatorRepository } from '../src/modules/operator/repository.js';
import { legacyModuleValues, takeOverInstallationModules } from '../src/modules/installation-modules/takeover.js';
import { outcomePrerequisites } from '../src/modules/job-cards/outcome-admission.js';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { bindFixture, restoreLogin } from './support/outcome-restore.js';
import { validateRestoredDatabase } from '../src/modules/backup/restore/postgres.js';
import type { FieldVerificationInput } from '../src/modules/job-cards/field-verification.js';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { assertRestoredCallbackApprovals } from '../src/modules/job-cards/callback-approval-restore.js';
import { OutcomeService } from '../src/modules/job-cards/outcome-service.js';
import { currentWeeklyReportPeriod } from '../src/modules/weekly-reports/reference.js';
import { weekInstants } from '../src/modules/weekly-reports/source-work.js';
import type { WeeklyReportDetail } from '../src/modules/weekly-reports/types.js';
import { MINUTE_MS, readDbBaseline } from './support/db-clock-baseline.js';
import { MIGRATIONS_DIRECTORY, customerCallback, callJobRoute, buildPmService, databaseUrl, seedPmOrg, seedVisitJob, seedChangeRequest, withPmSchema } from './support/pm-harness.js';

async function checkCallbackArchive(pool: Pool) {
  const { rows: [row] } = await pool.query('SELECT current_schema() AS name');
  await assertRestoredCallbackApprovals(pool, row.name);
}

const ago = (minutes: number) => new Date(Date.now()-minutes*60000);
const command = (v: Awaited<ReturnType<OutcomeService['read']>>,action:string) => ({
  action,clientActionId:randomUUID(),jobVersion:v.jobVersion,reviewId:v.reviewId,
  reviewVersion:v.reviewVersion,proof:v.proof,reason:'Verify physical delivery independently',
});

async function delivery(pool: Pool,scenario:'T1'|'T2'|'EXPIRED'|'EARLY',timezone?:string) {
  const org=await seedPmOrg(pool,undefined,timezone);
  const {staff,manager,customerId,organizationId,products}=org;
  const repo=new PostgresJobCardRepository(pool);
  const {service}=buildPmService(pool,{now:new Date(Date.now()+5000)},{assignmentWindowEnabled:true});
  const active=new OutcomeService(pool, true,repo,service);
  const disabled=new OutcomeService(pool, false,repo,service);
  const sale=(await pool.query(`INSERT INTO job_cards(organization_id,type,status,title,customer_id,assigned_to,
    created_by,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
    VALUES($1,'SALE','COMPLETED','Sale',$2,$3,$4,$5,$3,$5,$4) RETURNING id`,
    [organizationId,customerId,staff.id,manager.id,ago(800)])).rows[0].id;
  await pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
    VALUES($1,$2,$3,1,'Product',1)`,[organizationId,sale,products[0]]);
  const {id}=await seedVisitJob(pool,{organizationId,assignedTo:staff.id,createdBy:manager.id,customerId,
    type:'PRODUCT_DELIVERY',status:'NEW',scheduledAt:ago(scenario==='EARLY'?-120:120),scheduledEndsAt:ago(scenario==='EARLY'?-150:90),revisionCreatedAt:ago(750)});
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
    const open=scenario==='EXPIRED'||scenario==='EARLY';
    await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
      opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
      VALUES($1,$2,$3,$4,'CREATE',$5,$6,$7,$8,$9,$10,$11)`,
      [organizationId,id,staff.id,ago(340-i*30),manager.id,scenario==='EARLY'?ago(-60):ago(180),open?'OPEN':'DECLINED',open?null:ago(330-i*30),
        open?null:staff.id,open?null:'OTHER',open?null:scenario==='T2'?'Sale paid':'Delivered']);
  }
  return {...org,id,item,sale,active,disabled,service};
}

describe.skipIf(!databaseUrl)('Outcome review / real PostgreSQL',()=>{
  it('uses the current window after return and accepts a fresh offer', async () => {
    await withPmSchema('or_return_delivery', async pool => {
      const { id, staff, manager, admin, active, service } = await delivery(pool, 'EARLY');
      expect((await service.detail(staff, id)).workflowContext.allowedCommands).toContain('ACCEPT_ASSIGNMENT');
      await active.execute(staff, id, command(await active.read(staff, id), 'RESULT_REPORTED'));
      const pending = await active.read(manager, id);
      expect(pending.phase).toBe('AWAITING_MANAGER');
      await active.execute(manager, id, command(pending, 'RETURN'));
      const rollback = buildPmService(pool, { now: new Date() }, { assignmentWindowEnabled: false });
      for (const actor of [staff, manager, admin]) {
        expect((await active.read(actor, id)).reviewId).toBeNull();
        for (const [reader, hint] of [[service, '1'], [rollback.service, '0']] as const) {
          const response = await callJobRoute(actor, {
            method: 'GET', url: `/api/job-cards/${id}?includeSaleCapability=true`,
          }, reader);
          expect(response.statusCode).toBe(200);
          expect(response.headers['x-job-assignment-window']).toBe(hint);
          const card = response.json();
          expect(card).toMatchObject({
            status: 'NEW',
            assignmentOffer: { state: 'WITHDRAWN', closeReason: null, assignee: { id: staff.id } },
          });
          expect(card.workflowContext.allowedCommands.includes('ACCEPT_ASSIGNMENT'))
            .toBe(actor === staff && hint === '0');
        }
      }
      const returned = await service.detail(manager, id);
      const receipt = await service.reofferAssignment(manager, id, {
        clientActionId: randomUUID(), expectedVersion: returned.version,
      });
      const renewed = await service.detail(staff, id);
      expect(renewed.assignmentOffer).toMatchObject({ id: receipt.offerId, state: 'OPEN' });
      expect(receipt.offerId).not.toBe(returned.assignmentOffer?.id);
      expect(renewed.workflowContext.allowedCommands).toContain('ACCEPT_ASSIGNMENT');
      const accepted = await service.acceptAssignment(staff, id, {
        clientActionId: randomUUID(), expectedVersion: renewed.version,
      });
      expect(accepted.status).toBe('ACCEPTED');
    });
  });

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
      const approval={clientActionId:randomUUID(),expectedVersion:receipt.jobVersion};
      await expect(service.approve(manager,id,approval)).rejects.toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
      await service.approve(manager,id,{...approval,clientActionId:randomUUID(),
        fieldVerification:await customerCallback(service,manager,id)});
      expect(await current()).toMatchObject({status:'COMPLETED',accepted_at:null,started_at:null});
      expect((await pool.query('SELECT fact_type FROM job_card_accountability_facts WHERE job_card_id=$1',[id])).rows).toEqual([{fact_type:'SUBMITTED'}]);
      expect((await pool.query('SELECT state FROM job_card_assignment_offers WHERE job_card_id=$1',[id])).rows.map(r=>r.state))
        .toEqual(scenario==='EXPIRED'?['EXPIRED']:Array(scenario==='T1'?3:2).fill('DECLINED'));
      if(scenario==='T2') expect((await pool.query('SELECT resolution FROM job_card_change_requests WHERE job_card_id=$1',[id])).rows).toEqual([{resolution:'CORRECTED'}]);
    });
  });

  it('lists a V3-applied delivery in the current weekly report before manager approval', async () => {
    await withPmSchema('or_weekly_source', async pool => {
      const baseline = await readDbBaseline(pool);
      // Pick a real working-week window even when the runner is already in a local Sunday.
      const fixture = ['Europe/Istanbul', 'UTC', 'Etc/GMT+12', 'Pacific/Kiritimati'].map(zone => {
        const period = currentWeeklyReportPeriod(baseline, zone);
        return { zone, period, ...weekInstants(period.periodStart, period.periodEnd, zone) };
      }).find(({ weekStart, weekEnd }) => baseline >= weekStart
        && baseline.getTime() < weekEnd.getTime() - 15 * MINUTE_MS);
      if (!fixture) throw new Error('No working-week fixture window for the DB baseline');

      const { organizationId, id, item, staff, manager, service, active } = await delivery(pool, 'T1', fixture.zone);
      const report = await callJobRoute(staff, {
        method: 'POST',
        url: '/api/job-cards/weekly-reports',
        payload: { clientActionId: randomUUID(), periodStart: fixture.period.periodStart },
      }, service);
      expect(report.statusCode, report.body).toBe(201);
      const reportJobId: string = report.json().jobCardId;
      const sourcesForDelivery = async () => {
        const response = await callJobRoute(staff, {
          method: 'GET',
          url: '/api/job-cards/' + reportJobId + '/weekly-report?includeSaleCapability=true',
        }, service);
        expect(response.statusCode, response.body).toBe(200);
        const detail: WeeklyReportDetail = response.json();
        return detail.liveSourceWork.filter(row => row.jobCardId === id);
      };

      const outcomeUrl = '/api/job-cards/' + id + '/outcome-review';
      const requested = await callJobRoute(manager, {
        method: 'POST', url: outcomeUrl,
        payload: command(await active.read(manager, id), 'REQUEST'),
      }, service, { pool, outcomes: active });
      expect(requested.statusCode, requested.body).toBe(200);
      expect(requested.json().phase).toBe('AWAITING_STAFF');
      expect(await sourcesForDelivery()).toEqual([]);

      const deliveredAt = ago(400).toISOString();
      const applied = await callJobRoute(staff, {
        method: 'POST', url: outcomeUrl,
        payload: {
          ...command(await active.read(staff, id), 'APPLY'),
          physicalDelivery: true,
          lines: [{ id: item, quantity: '1.000', deliveredAt }],
        },
      }, service, { pool, outcomes: active });
      expect(applied.statusCode, applied.body).toBe(200);
      expect(applied.json().phase).toBe('APPLIED');

      const { rows: [job] } = await pool.query<{
        staffCompletedAt: Date;
        deliveredAt: Date;
        usesApplyTime: boolean;
        managerApprovedAt: Date | null;
      }>(
        'SELECT j.staff_completed_at AS "staffCompletedAt", d.delivered_at AS "deliveredAt", ' +
          'j.staff_completed_at = o.applied_at AS "usesApplyTime", j.manager_approved_at AS "managerApprovedAt" ' +
          'FROM job_cards j JOIN job_outcome_origins o ON o.organization_id = j.organization_id AND o.job_card_id = j.id ' +
          'JOIN job_card_delivery_items d ON d.organization_id = j.organization_id AND d.job_card_id = j.id ' +
          'WHERE j.organization_id = $1 AND j.id = $2 AND d.id = $3',
        [organizationId, id, item],
      );
      expect(job).toMatchObject({
        staffCompletedAt: expect.any(Date), deliveredAt: new Date(deliveredAt),
        usesApplyTime: true, managerApprovedAt: null,
      });
      expect(+job!.staffCompletedAt).toBeGreaterThan(+job!.deliveredAt);
      expect(+job!.staffCompletedAt).toBeGreaterThanOrEqual(+fixture.weekStart);
      expect(+job!.staffCompletedAt).toBeLessThan(+fixture.weekEnd);
      expect(await sourcesForDelivery()).toEqual([expect.objectContaining({
        jobCardId: id, type: 'PRODUCT_DELIVERY', statusAtSnapshot: 'WAITING_APPROVAL',
        staffCompletedAt: job!.staffCompletedAt.toISOString(),
      })]);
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
  return {...org,id,active:new OutcomeService(pool, true,repo,service),service,disabled:new OutcomeService(pool, false,repo,service)};
}

describe.skipIf(!databaseUrl)('Historical meeting proof',()=>{
  it.each(['known', 'late', 'distinct', 'existing'] as const)('E1 ledger independent create %s', async scenario => {
    await withPmSchema('or_eng', async pool => {
      const { rows: [{ schema }] } = await pool.query('SELECT current_schema() AS schema');
      const sql = await readFile(new URL('../pending/eng-b1.sql', import.meta.url), 'utf8');
      await pool.query(sql.replaceAll('search_path=pg_catalog,public', 'search_path=pg_catalog,' + schema + ',public'));
      const { staff, manager, customerId, active, id } = await meeting(pool, 'E1');
      const ledger = new JobCardService(new PostgresJobCardRepository(pool, 'ledger'));
      const openRoutine = async () => ledger.startIndependentRoutine(manager, customerId, {
        purpose: 'Ölçü seti', assignedTo: staff.id, clientActionId: randomUUID(),
        scheduledAt: ago(-7200).toISOString(), reviewId: (await ledger.reviewRoutineStart(manager, customerId)).reviewId,
        reason: 'Separate product', confirmIndependent: true,
      });
      let existingId: string | undefined;
      if (scenario === 'existing') {
        const source = await ledger.detail(staff, id);
        const existing = await seedVisitJob(pool, {
          organizationId: staff.organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
          scheduledAt: new Date(source.scheduledAt!), scheduledEndsAt: new Date(source.scheduledEndsAt!),
        });
        existingId = existing.id;
        await pool.query('UPDATE job_cards SET title=$2 WHERE id=$1', [existing.id, 'Cihaz kurulumu']);
        await pool.query(`INSERT INTO job_card_activity_logs
          (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
          VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`,
        [staff.organizationId, existing.id, manager.id, visitOrigin('ROUTINE_START', customerId, 'CUSTOMER_VISIT'), randomUUID()]);
        expect((await ledger.reviewRoutineStart(manager, customerId)).plans)
          .toContainEqual(expect.objectContaining({ id: existing.id, source: 'ROUTINE_ROOT' }));
      } else if (scenario !== 'late') await openRoutine();
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      await active.execute(staff, id, { ...command(await active.read(staff, id), 'DECLARE'),
        meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Customer' });
      const pending = await active.read(manager, id);
      const confirm = (purpose: string) => active.execute(manager, id, {
        ...command(pending, 'CONFIRM'), plan: 'INDEPENDENT', purpose,
      });
      if (scenario === 'known') {
        const original = await effects(pool);
        await expect(confirm('ÖLÇÜ   SETİ'.normalize('NFD'))).rejects.toMatchObject({
          code: 'CUSTOMER_VISIT_DUPLICATE', statusCode: 409, details: { conflicts: [] },
        });
        expect(await effects(pool)).toEqual(original);
        expect(await active.read(manager, id)).toMatchObject({
          phase: 'AWAITING_MANAGER', reviewVersion: pending.reviewVersion, jobVersion: pending.jobVersion,
          actions: expect.arrayContaining(['CONFIRM']),
        });
        expect((await active.read(staff, id)).actions).not.toContain('APPLY');
      }
      const purpose = scenario === 'late' ? 'ÖLÇÜ SETİ' : 'Cihaz kurulumu';
      await confirm(purpose);
      if (scenario === 'late') await openRoutine();
      const apply = command(await active.read(staff, id), 'APPLY');
      const applyOnce = () => active.execute(staff, id, apply);
      const before = await effects(pool, true);
      if (scenario === 'late') {
        await expect(applyOnce()).rejects.toMatchObject({
          message: expect.stringMatching(/yönetici/i),
          code: 'CUSTOMER_VISIT_DUPLICATE', statusCode: 409, details: { conflicts: [] },
        });
        expect(await effects(pool, true)).toEqual(before);
        expect((await pool.query('SELECT state FROM job_card_lifecycle_intents WHERE job_card_id=$1', [id])).rows)
          .toEqual([{ state: 'FAILED' }]);
        const failed = await effects(pool);
        await expect(applyOnce()).rejects.toMatchObject({ statusCode: 409 });
        expect(await effects(pool)).toEqual(failed);
        const resolution = await active.read(manager, id);
        expect(resolution.actions).toContain('RETURN');
        await expect(active.execute(manager, id, command(resolution, 'RETURN'))).resolves.toMatchObject({ phase: 'RETURNED' });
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
          return;
        }
        expect((await pool.query(`SELECT j.title,j.engagement_kind,o.state FROM job_outcome_plans p
          JOIN job_cards j ON j.id=p.target_job_id JOIN job_card_assignment_offers o ON o.job_card_id=j.id
          WHERE p.job_card_id=$1 AND p.kind='INDEPENDENT' AND p.state='LINKED'`, [id])).rows)
          .toEqual([{ title: purpose, engagement_kind: 'CUSTOMER_VISIT', state: 'OPEN' }]);
        expect(JSON.parse(after.job_cards)).toHaveLength(JSON.parse(before.job_cards).length + 1);
      }
    });
  }, 30000);

  it.each(['S1','E1','HOLD','REPLACE','NO_FOLLOW_UP','INDEPENDENT','EXISTING','E1_AGED','E1_FLOOR','E1_EXPIRED','S1_EXPIRED','G','EARLY'] as const)('%s keeps the actual time, preserves prior facts and does not start a session',async scenario=>{
    const independent=scenario==='INDEPENDENT'||scenario==='EXISTING';
    const kind=scenario==='HOLD'||scenario==='REPLACE'||scenario==='NO_FOLLOW_UP'||independent||scenario==='E1_AGED'||scenario==='E1_FLOOR'||scenario==='E1_EXPIRED'?'E1':scenario==='S1_EXPIRED'?'S1':scenario;
    await withPmSchema('or_visit',async pool=>{
      const {staff,manager,customerId,active,id,disabled,service}=await meeting(pool,kind,scenario==='E1_AGED'?15.05:200);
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
      const report={...command(v,action),meetingAt:at,channel:'IN_PERSON',contact:'Customer'};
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
          fieldVerification:await customerCallback(service,manager,id),
          followUp:{...proposal,scheduledAt:ago(-800).toISOString()}})).rejects.toMatchObject({
          statusCode:409,code:'VERSION_CONFLICT',details:{reason:'HELD_SLOT_MISMATCH'},
        });
        await expect(service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:submitted.version,
          releaseHeldSlot:true as const,note:'Same slot release should be rejected',
          fieldVerification:await customerCallback(service,manager,id)})).rejects.toMatchObject({
          statusCode:409,code:'VERSION_CONFLICT',details:{reason:'HELD_SLOT_RELEASE_MATCHES_HELD_TIME'},
        });
        await checkHeld();
      }
      const children=async()=> (await pool.query('SELECT id FROM job_cards WHERE source_job_card_id=$1',[id])).rowCount;
      expect(await children()).toBe(0);
      if (scenario==='E1_AGED') {
        const stale={clientActionId:randomUUID(),expectedVersion:submitted.version,releaseHeldSlot:true as const,
          fieldVerification:await customerCallback(service,manager,id),
          note:'Explicit later appointment',followUp:{...proposal,scheduledAt:ago(-800).toISOString()}};
        expect((await active.read(manager,id)).actions).not.toContain('EXPIRE_HOLD');
        await pool.query(`SELECT pg_sleep(greatest(0,extract(epoch FROM starts_at-interval '15 minutes'-clock_timestamp()))+0.01)
          FROM job_outcome_plans WHERE job_card_id=$1`,[id]);
        await expect(service.approve(manager,id,stale)).rejects.toMatchObject({
          statusCode:409,code:'VERSION_CONFLICT',details:{reason:'HELD_SLOT_ELAPSED'},
        });
        const expiry=command(await active.read(manager,id),'EXPIRE_HOLD');
        await expect(active.execute(staff,id,expiry)).rejects.toMatchObject({statusCode:409});
        expect((await disabled.read(manager,id)).actions).toEqual(['EXPIRE_HOLD']);
        const expired=await disabled.execute(manager,id,expiry);
        expect(expired.phase).toBe('EXPIRED');
        expect(await disabled.execute(manager,id,expiry)).toEqual(expired);
        await expect(service.approve(manager,id,{...stale,clientActionId:randomUUID()})).rejects.toMatchObject({statusCode:409});
        const {releaseHeldSlot:_drop,...withoutRelease}=stale;
        await expect(service.approve(manager,id,{...withoutRelease,expectedVersion:expired.jobVersion,
          clientActionId:randomUUID(),fieldVerification:await customerCallback(service,manager,id)})).rejects.toMatchObject({
          statusCode:409,code:'VERSION_CONFLICT',details:{reason:'HELD_SLOT_EXPIRED_DECISION_REQUIRED'},
        });
        expect(await children()).toBe(0);
        const fresh={...stale,expectedVersion:expired.jobVersion,clientActionId:randomUUID(),
          fieldVerification:await customerCallback(service,manager,id)};
        await service.approve(manager,id,fresh);
        await service.approve(manager,id,fresh);
        expect(await children()).toBe(1);
        expect((await pool.query(`SELECT generation,state FROM job_outcome_plans WHERE job_card_id=$1 ORDER BY generation`,[id])).rows)
          .toEqual([{generation:1,state:'EXPIRED'},{generation:2,state:'LINKED'}]);
        return;
      }
      if (scenario==='REPLACE'||scenario==='NO_FOLLOW_UP') {
        const newPlan=scenario==='REPLACE'?{followUp:{...proposal,scheduledAt:ago(-780).toISOString()}}:{};
        let fieldVerification: FieldVerificationInput = await customerCallback(service, manager, id);
        if (scenario === 'REPLACE') {
          const { CrmService } = await import('../src/modules/crm/service.js');
          const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
          const own = await new CrmService(new PostgresCrmRepository(pool)).createContact(manager, customerId, {
            name: 'Appointment desk', title: null, phone: '+902120000009', email: null,
          });
          fieldVerification = { ...await customerCallback(service, manager, id), contactId: own.id,
            source: { kind: 'SWITCHBOARD', description: 'Klinik santrali' } };
        }
        const approval={...newPlan,clientActionId:randomUUID(),expectedVersion:submitted.version,releaseHeldSlot:true as const,
          fieldVerification,
          note:'Manager explicitly releases the original appointment'};
        await expect(service.approve(manager,id,{...approval,note:' '})).rejects.toMatchObject({statusCode:400});
        const {releaseHeldSlot,...without}=approval;
        await expect(service.approve(manager,id,{...without,clientActionId:randomUUID()})).rejects.toMatchObject({
          statusCode:409,code:'VERSION_CONFLICT',details:{reason:'HELD_SLOT_MISMATCH'},
        });
        expect(await children()).toBe(0);
        expect((await service.approve(manager,id,approval)).status).toBe('COMPLETED');
        await service.approve(manager,id,approval);
        await expect(service.approve(manager,id,without)).rejects.toMatchObject({statusCode:409});
        await checkCallbackArchive(pool);
        expect(await children()).toBe(scenario==='REPLACE'?1:0);
        expect((await pool.query(`SELECT state,release_reason FROM job_outcome_plans WHERE job_card_id=$1
          AND approval_intent_id IS NOT NULL`,[id])).rows).toEqual([{state:'RELEASED',release_reason:approval.note}]);
        return;
      }
      let approval={clientActionId:randomUUID(),expectedVersion:submitted.version,
        fieldVerification:await customerCallback(service,manager,id)};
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
      const denied=await route(manager,'approve',approval);
      expect(denied.statusCode,denied.body).toBe(409);
      expect(denied.json()).toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
      const verified={...approval,clientActionId:randomUUID(),
        fieldVerification:await customerCallback(service,manager,id)};
      const approved=await route(manager,'approve',verified);
      expect(approved.statusCode,approved.body).toBe(200);
      expect((await route(manager,'approve',verified)).statusCode).toBe(200);
      expect((await route(manager,'approve',{...verified,
        fieldVerification:{...verified.fieldVerification,findings:'Changed confirmation after approval'}})).statusCode).toBe(409);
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
      const {service}=buildPmService(pool,{now:new Date()},{assignmentWindowEnabled:true,outcomePrerequisitesReady:true});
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
          meetingAt:original,channel:'IN_PERSON',contact:'Customer'});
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
      await expect(change(ago(900).toISOString())).rejects.toMatchObject({
        statusCode:409,code:'VERSION_CONFLICT',details:{reason:'OUTCOME_CORRECTION_NOT_ALLOWED'},
      });
      await expect(change(during,manager)).rejects.toMatchObject({
        statusCode:409,code:'VERSION_CONFLICT',details:{reason:'OUTCOME_CORRECTION_NOT_ALLOWED'},
      });
      expect(await version()).toBe(before);
      await change(during);
      await expect(change(corrected,staff,before)).rejects.toMatchObject({
        statusCode:409,code:'VERSION_CONFLICT',details:null,
      });
      await service.resume(staff,id,{clientActionId:randomUUID(),expectedVersion:await version()});
      await expect(change(ago(900).toISOString())).rejects.toMatchObject({
        statusCode:409,code:'VERSION_CONFLICT',details:{reason:'OUTCOME_CORRECTION_NOT_ALLOWED'},
      });
      await change(corrected);
      await service.submitForApproval(staff,id,{clientActionId:randomUUID(),expectedVersion:await version(),note:'Time corrected'});
      await service.approve(manager,id,{clientActionId:randomUUID(),expectedVersion:await version(),
        fieldVerification:await customerCallback(service,manager,id)});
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
        meetingAt:at,channel:'IN_PERSON',contact:'Buyer'});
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
        fieldVerification:await customerCallback(service,manager,id),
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
      await expect(active.execute(staff,id,{...stale,meetingAt:ago(80).toISOString(),channel:'IN_PERSON',contact:'Buyer'}))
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

async function submitDelivery(pool: Pool, kind: 'T1' | 'T2' = 'T1') {
  const sample = await delivery(pool, kind);
  const { manager, staff, id, active, item } = sample;
  await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
  const apply = command(await active.read(staff, id), 'APPLY');
  const receipt = await active.execute(staff, id, { ...apply, physicalDelivery:true,
    lines:[{ id:item, quantity:'1.000', deliveredAt:ago(80).toISOString() }] });
  return { ...sample, approval:{ clientActionId:randomUUID(), expectedVersion:receipt.jobVersion } };
}

describe.skipIf(!databaseUrl)('Historical field verification safety', () => {
  it.each([87, 88])('JOB-019 upgrades 0%i and approves the same pending visit once without resubmission', async head => {
    const prefix = await mkdtemp(join(tmpdir(), 'callback-'));
    onTestFinished(() => rm(prefix, { recursive: true, force: true }));
    const catalog = await loadMigrationCatalog(MIGRATIONS_DIRECTORY);
    for (const entry of catalog.entries.slice(0, head)) await copyFile(entry.path, join(prefix, entry.filename));
    await withPmSchema('callback_open', async pool => {
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const crm = new CrmService(new PostgresCrmRepository(pool));
      const { staff, manager, admin, organizationId, customerId, active, id, service } = await meeting(pool, 'G');
      await pool.query('UPDATE contacts SET is_active=false WHERE customer_id=$1', [customerId]);
      await pool.query('UPDATE users SET is_active=false WHERE id=$1', [admin.id]);
      const recorded = await active.execute(staff, id, {
        ...command(await active.read(staff, id), 'DIRECT_REPORT'),
        meetingAt: ago(120).toISOString(), channel: 'IN_PERSON', contact: 'Clinic reception',
      });
      const details = await service.patchMeetingDetails(staff, id, {
        clientActionId: randomUUID(), expectedVersion: recorded.jobVersion,
        outcome: 'POSITIVE', meetingSummary: 'Visited the clinic and discussed a follow-up',
      });
      const submitted = await service.submitForApproval(staff, id, {
        clientActionId: randomUUID(), expectedVersion: details.jobCardVersion, note: 'Visit complete',
      });
      const before = (await service.fieldVerification(manager, id)).review!;
      expect(before).toMatchObject({ kind: 'CURRENT_CYCLE', contacts: [], callbackAction: 'ADD_CONTACT', jobVersion: submitted.version });
      const createContact = () => crm.createContact(manager, customerId, {
        name: 'Clinic reception', title: null, phone: '+902120000006', email: null,
      });
      const previousContact = head === 88 ? await createContact() : null;
      const legacy = await submitDelivery(pool);
      const legacyInput = { ...legacy.approval,
        fieldVerification: await customerCallback(legacy.service, legacy.manager, legacy.id) };
      await legacy.service.approve(legacy.manager, legacy.id, legacyInput);
      const legacySnapshot = async () => (await pool.query(
        'SELECT to_jsonb(v)::text AS evidence FROM job_field_verifications v WHERE job_card_id=$1', [legacy.id],
      )).rows;
      const originalEvidence = await legacySnapshot();
      expect(originalEvidence).toHaveLength(1);
      // Compare every stored column, including all proposal fields. PostgreSQL
      // text keeps timestamp microseconds that a JavaScript Date would lose.
      const snapshot = async () => (await pool.query(
        `SELECT to_jsonb(j)::text AS card, j.status, j.version, j.follow_up_proposed_at IS NOT NULL AS proposed,
          EXISTS (SELECT FROM job_cards WHERE source_job_card_id=j.id) AS child,
          EXISTS (SELECT FROM job_field_verifications WHERE job_card_id=j.id) AS verified
         FROM job_cards j WHERE j.organization_id=$1 AND j.id=$2`, [organizationId, id],
      )).rows;
      const pending = await snapshot();
      expect(pending).toEqual([{
        card: expect.any(String), status: 'WAITING_APPROVAL', version: submitted.version,
        proposed: true, child: false, verified: false,
      }]);
      const store = new PostgresMigrationStore(pool);
      expect((await store.getAppliedVersions()).at(-1)).toBe(catalog.entries[head - 1]!.version);
      const upgrade = await runMigrations({ migrationsDirectory: MIGRATIONS_DIRECTORY, store, requireOrderedPrefix: true });
      expect(upgrade.appliedVersions).toEqual(catalog.entries.slice(head).map(entry => entry.version));
      expect(await snapshot()).toEqual(pending);
      expect(await legacySnapshot()).toEqual(originalEvidence);
      const contact = previousContact ?? await createContact();
      const current = (await service.fieldVerification(manager, id)).review!;
      expect(current.callbackAction).toBe('SELECT_CONTACT');
      expect(current.contacts).toEqual([expect.objectContaining({ id: contact.id, sourceRequired: true })]);
      const callback = await customerCallback(service, manager, id);
      const source = { kind: 'SWITCHBOARD', description: '  Clinic directory  ' };
      const clientActionId = randomUUID();
      const approve = (fieldVerification: object, key = randomUUID()) => callJobRoute(manager, {
        method: 'POST', url: '/api/job-cards/' + id + '/approve',
        payload: { clientActionId: key, expectedVersion: submitted.version, fieldVerification },
      }, service, { pool, outcomes: active });
      const response = await approve(callback);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
      expect((await approve({ ...callback, source, proof: before.proof })).statusCode).toBe(409);
      expect((await approve({ ...callback, source: { ...source, createdBy: manager.id } })).statusCode).toBe(400);
      expect(await snapshot()).toEqual(pending);

      const verified = { ...callback, source };
      const accepted = await approve(verified, clientActionId);
      expect(accepted.statusCode, accepted.body).toBe(200);
      expect((await approve(verified, clientActionId)).statusCode).toBe(200);
      expect((await approve({ ...callback, source: { ...source, description: 'Changed source' } }, clientActionId)).statusCode).toBe(409);
      const checkHistory = async () => {
        expect((await legacy.service.approve(legacy.manager, legacy.id, legacyInput)).status).toBe('COMPLETED');
        expect(await legacySnapshot()).toEqual(originalEvidence);
        expect((await snapshot())[0]).toMatchObject({ status: 'COMPLETED', verified: true, child: true });
        expect((await pool.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [id])).rowCount).toBe(1);
        expect((await pool.query(`SELECT event_type FROM job_card_activity_logs
          WHERE job_card_id=$1 AND event_type IN ('JOB_APPROVED','JOB_SUBMITTED_FOR_APPROVAL') ORDER BY event_type`, [id])).rows)
          .toEqual([{ event_type: 'JOB_APPROVED' }, { event_type: 'JOB_SUBMITTED_FOR_APPROVAL' }]);
        const history = (await service.fieldVerification(manager, id)).review;
        expect(history?.approval).not.toHaveProperty('callbackBaseHash');
        expect(history).toMatchObject({
          contacts: [], callbackAction: null,
          approval: {
            manager: manager.id, contactName: 'Clinic reception',
            callbackSource: { version: 1, kind: 'SWITCHBOARD', description: 'Clinic directory', createdBy: manager.id },
          },
        });
      };
      await checkHistory();
      // CRM edits must not invalidate evidence when the archive is loaded.
      await pool.query('UPDATE contacts SET version=version+1,is_active=false WHERE id=$1', [contact.id]);
      const schema = (await pool.query('SELECT current_schema() AS name')).rows[0].name;
      expect(schema).toMatch(/^callback_open_[0-9a-f]{32}$/);
      const url = new URL(databaseUrl!);
      const env = { ...process.env, PGHOST: url.hostname, PGPORT: url.port || '5432',
        PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password) };
      const archive = join(prefix, 'callback.dump');
      execFileSync(process.env.PG_DUMP_BIN || 'pg_dump', ['-Fc', '-n', schema, '-f', archive, url.pathname.slice(1)], { env });
      // Replace only the generated test schema. Replay the same trigger as the restore verifier.
      await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
      execFileSync(process.env.PG_RESTORE_BIN || 'pg_restore',
        ['--exit-on-error', '--no-owner', '--no-acl', '-d', url.pathname.slice(1), archive], { env });
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`CREATE TEMP TABLE outcome_restore_keys(organization_id uuid,job_card_id uuid) ON COMMIT DROP;
          CREATE TRIGGER restored_proof AFTER INSERT ON pg_temp.outcome_restore_keys
            FOR EACH ROW EXECUTE FUNCTION outcome_commit_guard()`);
        const replay = async () => {
          await client.query('INSERT INTO pg_temp.outcome_restore_keys VALUES ($1,$2)', [organizationId, id]);
          await assertRestoredCallbackApprovals(client, schema);
        };
        await replay();
        await client.query('INSERT INTO pg_temp.outcome_restore_keys VALUES ($1,$2)', [legacy.organizationId, legacy.id]);
        await client.query('ALTER TABLE job_field_verifications DISABLE TRIGGER USER');
        // The 089 trigger accepts either replacement as structurally valid.
        for (const [key, value] of [
          ['description', 'Another valid clinic directory'],
          ['kind', 'OFFICIAL_WEBSITE'],
        ]) {
          await client.query('SAVEPOINT altered');
          const changed = await client.query(`UPDATE job_field_verifications
            SET evidence=jsonb_set(evidence,ARRAY['callbackSource',$2::text],to_jsonb($3::text))
            WHERE job_card_id=$1 AND evidence#>>ARRAY['callbackSource',$2::text]<>$3`, [id, key, value]);
          expect(changed.rowCount).toBe(1);
          await expect(replay()).rejects.toThrow('CALLBACK_APPROVAL_INCONSISTENT');
          await client.query('ROLLBACK TO altered');
        }
        // Both original anchors must agree. A pre-fix source with no basis
        // cannot be treated as ordinary source-free legacy evidence.
        for (const change of [
          "UPDATE job_field_verifications SET evidence=evidence-'callbackBaseHash' WHERE job_card_id=$1",
          `UPDATE job_field_verifications SET evidence=jsonb_set(evidence,'{callbackBaseHash}',to_jsonb(repeat('0',64)))
             WHERE job_card_id=$1`,
          `UPDATE job_card_lifecycle_intents SET request_hash=repeat('1',64)
             WHERE id=(SELECT intent_id FROM job_field_verifications WHERE job_card_id=$1)`,
          `UPDATE processed_actions p SET request_hash=repeat('2',64)
             FROM job_card_lifecycle_intents i JOIN job_field_verifications v ON v.intent_id=i.id
             WHERE v.job_card_id=$1 AND (p.organization_id,p.user_id,p.client_action_id,p.operation_key)=
               (i.organization_id,i.user_id,i.client_action_id,i.operation_key)`,
        ]) {
          await client.query('SAVEPOINT broken_binding');
          expect((await client.query(change, [id])).rowCount).toBe(1);
          await expect(replay()).rejects.toThrow('CALLBACK_APPROVAL_INCONSISTENT');
          await client.query('ROLLBACK TO broken_binding');
        }
        await replay();
        await client.query("UPDATE job_field_verifications SET evidence=evidence-'callbackSource' WHERE job_card_id=$1", [id]);
        await expect(replay()).rejects.toMatchObject({ code: '23514', message: 'FIELD_VERIFICATION_REQUIRED' });
      } finally {
        await client.query('ROLLBACK');
        client.release();
      }
      expect((await approve(verified, clientActionId)).statusCode).toBe(200);
      await checkHistory();
    }, prefix);
  }, 30000);

  it('JOB-019 rejects a valid replacement source through the bound database restore gate', async () => {
    const runner = new Pool({ connectionString: databaseUrl, max: 1 });
    const database = 'servora_med_test_recovery_' + randomUUID().replaceAll('-', '');
    const loader = restoreLogin(databaseUrl!);
    const url = new URL(loader.url);
    url.pathname = '/' + database;
    const pool = new Pool({ connectionString: url.toString() });
    let createdLoader = false;
    let createdDatabase = false;
    try {
      await loader.create(runner);
      createdLoader = true;
      await runner.query('CREATE DATABASE ' + database + ' OWNER ' + loader.role);
      createdDatabase = true;
      await runMigrations({ migrationsDirectory: MIGRATIONS_DIRECTORY, store: new PostgresMigrationStore(pool) });
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const { manager, customerId, id, service, approval } = await submitDelivery(pool);
      const own = await new CrmService(new PostgresCrmRepository(pool)).createContact(manager, customerId, {
        name: 'Delivery office', title: null, phone: '+902120000009', email: null,
      });
      const source = { kind: 'OTHER_INDEPENDENT', description: 'Confirmed office directory' };
      await service.approve(manager, id, { ...approval, fieldVerification: {
        ...await customerCallback(service, manager, id), contactId: own.id, source,
      } });
      const catalog = await loadMigrationCatalog(MIGRATIONS_DIRECTORY);
      const binding = await bindFixture(pool, database);
      const manifest = { database: { engine: 'postgresql' as const, serverVersion: '17',
        dumpVersion: '17', dumpToolVersion: '17', schemaVersion: catalog.head!.version } };
      const validate = () => validateRestoredDatabase(url.toString(), manifest, catalog, binding);
      await expect(validate()).resolves.toMatchObject({ schemaVersion: catalog.head!.version });
      // Simulate COPY before triggers exist. Restore the full trigger inventory
      // before validation so the rejection cannot come from a disabled guard.
      const replace = async (description: string) => {
        await pool.query('ALTER TABLE job_field_verifications DISABLE TRIGGER USER');
        expect((await pool.query(`UPDATE job_field_verifications
          SET evidence=jsonb_set(evidence,'{callbackSource,description}',to_jsonb($2::text))
          WHERE job_card_id=$1`, [id, description])).rowCount).toBe(1);
        await pool.query('ALTER TABLE job_field_verifications ENABLE TRIGGER USER');
      };
      await replace('Different office directory');
      await expect(validate()).rejects.toMatchObject({ code: 'RESTORE_INTEGRITY_FAILED' });
      await replace(source.description);
      await expect(validate()).resolves.toMatchObject({ schemaVersion: catalog.head!.version });
    } finally {
      await pool.end();
      if (createdDatabase) await runner.query('DROP DATABASE ' + database);
      if (createdLoader) await loader.end(runner);
      await runner.end();
    }
  }, 30_000);

  it('JOB-019 excludes a contact with duplicate creation audits and rejects approval even with fresh proof', async () => {
    await withPmSchema('callback_duplicate', async pool => {
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const { manager, organizationId, customerId, id, service, approval } = await submitDelivery(pool);
      const contact = await new CrmService(new PostgresCrmRepository(pool)).createContact(manager, customerId, {
        name: 'Receiving desk', title: null, phone: '+902120000008', email: null,
      });
      const review = async () => (await service.fieldVerification(manager, id)).review!;
      const before = await review();
      expect(before.contacts.find(c => c.id === contact.id)).toMatchObject({ sourceRequired: true });

      // Both events are independently valid, even for the same creator and customer.
      const duplicate = await pool.query(`INSERT INTO audit_events
          (organization_id, actor_user_id, subject_type, subject_id, event_type, new_value, metadata)
        SELECT organization_id, actor_user_id, subject_type, subject_id, event_type, new_value, metadata
        FROM audit_events WHERE organization_id=$1 AND subject_type='CONTACT'
          AND subject_id=$2 AND event_type='CONTACT_CREATED'`, [organizationId, contact.id]);
      expect(duplicate.rowCount).toBe(1);
      const after = await review();
      expect(after.contacts).toEqual(before.contacts.filter(c => c.id !== contact.id));
      expect(after.proof).not.toBe(before.proof);

      const callback = await customerCallback(service, manager, id);
      for (const proof of [before.proof, after.proof]) {
        await expect(service.approve(manager, id, {
          ...approval, clientActionId: randomUUID(),
          fieldVerification: { ...callback, contactId: contact.id, proof,
            source: { kind: 'SWITCHBOARD', description: 'Clinic switchboard' } },
        })).rejects.toMatchObject({ statusCode: 409, code: 'FIELD_VERIFICATION_REQUIRED' });
      }
      expect(await review()).toMatchObject({ jobVersion: approval.expectedVersion, approval: null });
      expect((await service.approve(manager, id, { ...approval, fieldVerification: callback })).status).toBe('COMPLETED');
    });
  });

  it('JOB-019 revalidates ADMIN delivery contacts and rolls back malformed source evidence at commit', async () => {
    await withPmSchema('callback_admin', async pool => {
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const crm = new CrmService(new PostgresCrmRepository(pool));
      const { admin, customerId, id, service, approval } = await submitDelivery(pool);
      const source = { kind: 'ORGANIZATION_DOCUMENT' as const, description: 'Signed receiving directory' };
      const original = await customerCallback(service, admin, id);
      const approve = (fieldVerification: typeof original & { source: typeof source }) =>
        service.approve(admin, id, { ...approval, clientActionId: randomUUID(), fieldVerification });
      await expect(approve({ ...original, source })).rejects.toMatchObject({ statusCode: 400 });
      const create = async (name: string, phone: string) => {
        const contact = await crm.createContact(admin, customerId, { name, phone, title: null, email: null });
        return { ...await customerCallback(service, admin, id), contactId: contact.id, source };
      };
      const stale = await create('Receiving desk', '+902120000008');
      await pool.query("UPDATE contacts SET phone='+902120000003',version=2 WHERE id=$1", [stale.contactId]);
      await expect(approve(stale)).rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
      expect((await service.fieldVerification(admin, id)).review?.contacts.map(c => c.id)).not.toContain(stale.contactId);
      const current = await create('Receiving office', '0 (212) 000 00 09');
      await pool.query(`CREATE FUNCTION corrupt_source() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            NEW.evidence := jsonb_set(NEW.evidence, '{callbackSource,createdBy}', to_jsonb(NEW.declarant_id));
            RETURN NEW;
          END $$;
        CREATE TRIGGER corrupt_source BEFORE INSERT ON job_field_verifications
          FOR EACH ROW EXECUTE FUNCTION corrupt_source()`);
      await expect(approve(current)).rejects.toThrow();
      expect((await pool.query('SELECT status FROM job_cards WHERE id=$1', [id])).rows).toEqual([{ status: 'WAITING_APPROVAL' }]);
      expect((await pool.query('SELECT FROM job_field_verifications WHERE job_card_id=$1', [id])).rowCount).toBe(0);
      await pool.query('DROP TRIGGER corrupt_source ON job_field_verifications');
      expect((await approve(current)).status).toBe('COMPLETED');
      await checkCallbackArchive(pool);
    });
  });

  it('serializes flagged management contact creation so one concurrent duplicate phone conflicts and unflagged creation stays free-form', async () => {
    await withPmSchema('contact_phone_dup', async pool => {
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const crm = new CrmService(new PostgresCrmRepository(pool));
      const { organizationId, customerId, manager, admin } = await seedPmOrg(pool);
      const attempts = await Promise.allSettled([
        crm.createContact(manager, customerId, {
          name: 'Manager duplicate attempt', title: null, phone: '0532 123 45 67', email: null,
          rejectDuplicatePhone: true,
        }),
        crm.createContact(admin, customerId, {
          name: 'Admin duplicate attempt', title: null, phone: '+90 (532) 123 45 67', email: null,
          rejectDuplicatePhone: true,
        }),
      ]);
      expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(attempts.filter((result) => result.status === 'rejected')).toHaveLength(1);
      const winner = attempts.find((result) => result.status === 'fulfilled');
      const conflict = attempts.find((result) => result.status === 'rejected');
      if (winner === undefined || conflict === undefined
        || winner.status !== 'fulfilled' || conflict.status !== 'rejected') {
        throw new Error('Expected one winning and one conflicting management contact create');
      }
      expect(conflict.reason).toMatchObject({ statusCode: 409, code: 'CONTACT_PHONE_EXISTS' });
      expect(conflict.reason.message).toBe('Bu telefon numarası bu müşterinin aktif bir ilgili kişisinde zaten kayıtlı.');
      expect(conflict.reason.message).not.toMatch(/\d/);
      for (const identifier of [customerId, winner.value.id, manager.id, admin.id]) {
        expect(conflict.reason.message).not.toContain(identifier);
      }
      expect(winner.value.phone).toBe('+905321234567');
      const stored = await pool.query<{ id: string; phone: string | null; is_active: boolean }>(
        `SELECT id, phone, is_active FROM contacts
          WHERE organization_id=$1 AND customer_id=$2 AND phone=$3`,
        [organizationId, customerId, '+905321234567'],
      );
      expect(stored.rows).toEqual([{ id: winner.value.id, phone: '+905321234567', is_active: true }]);
      const audits = await pool.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM audit_events
          WHERE organization_id=$1 AND subject_type='CONTACT' AND subject_id=$2 AND event_type='CONTACT_CREATED'`,
        [organizationId, winner.value.id],
      );
      expect(audits.rows[0]!.count).toBe(1);

      const unflaggedDuplicate = await crm.createContact(manager, customerId, {
        name: 'Unflagged duplicate', title: null, phone: '0532 123 45 67', email: null,
      });
      expect(unflaggedDuplicate.phone).toBe('0532 123 45 67');
      const freeForm = await crm.createContact(admin, customerId, {
        name: 'Free-form extension', title: null, phone: 'dahili 12', email: null,
      });
      expect(freeForm.phone).toBe('dahili 12');
    });
  });

  it('K01 rejects note-only HTTP approval on all 11 historical paths (PM, T1, T2, E1, S1, G1-G6) and approves each with callback proof', async () => {
    await withPmSchema('field_k01_all11', async pool => {
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const crm = new CrmService(new PostgresCrmRepository(pool));
      const org = await seedPmOrg(pool);
      const { organizationId, customerId, staff, manager, products } = org;
      const repo = new PostgresJobCardRepository(pool);
      const { service } = buildPmService(pool, { now: new Date(Date.now() + 5000) }, { assignmentWindowEnabled: true });
      const active = new OutcomeService(pool, true, repo, service);
      const version = (await pool.query('SELECT version FROM customers WHERE id=$1',[customerId])).rows[0].version;
      await pool.query('UPDATE customers SET assigned_staff_user_id=$2 WHERE id=$1',[customerId,staff.id]);
      const added = await crm.createEnrichmentContact(staff,customerId,{
        expectedVersion:version,name:'Staff proposed contact',title:null,phone:'+902120000003',email:null,
      });
      await expect(crm.updateContact(staff,customerId,org.metContactId,{
        expectedVersion:1,name:'Altered independent contact',title:null,phone:'+902120000004',email:null,
      })).rejects.toMatchObject({statusCode:403});
      const unaudited = (await pool.query(`INSERT INTO contacts(organization_id,customer_id,name,phone)
        VALUES($1,$2,'Unattributed legacy contact','+902120000005') RETURNING id`,[organizationId,customerId])).rows[0].id;

      const makeDeliverySubmitted = async (kind: 'T1' | 'T2') => {
        const sale = (await pool.query(`INSERT INTO job_cards(organization_id,type,status,title,customer_id,assigned_to,
          created_by,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
          VALUES($1,'SALE','COMPLETED','Sale',$2,$3,$4,$5,$3,$5,$4) RETURNING id`,
          [organizationId, customerId, staff.id, manager.id, ago(800)])).rows[0].id;
        await pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
          VALUES($1,$2,$3,1,'Product',1)`, [organizationId, sale, products[0]]);
        const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
          type: 'PRODUCT_DELIVERY', status: 'NEW', scheduledAt: ago(120), scheduledEndsAt: ago(90), revisionCreatedAt: ago(750) });
        await pool.query('UPDATE job_cards SET delivery_source_sale_id=$1,created_at=$2 WHERE id=$3', [sale, ago(750), id]);
        const item = (await pool.query(`INSERT INTO job_card_delivery_items(organization_id,job_card_id,product_id,
          delivery_purpose,quantity,unit,product_name_snapshot) VALUES($1,$2,$3,'SALE',1,'pcs','Product') RETURNING id`,
          [organizationId, id, products[0]])).rows[0].id;
        await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,new_value)
          VALUES($1,$2,$3,'DELIVERY_ITEM_ADDED',$4)`, [organizationId, id, manager.id, { itemId: item, deliveredAt: null }]);
        if (kind === 'T2') {
          await seedChangeRequest(pool, { organizationId, jobCardId: id, requestedBy: staff.id,
            requestedAt: ago(410), jobStatusAtRequest: 'NEW', state: 'CLOSED', resolution: 'CORRECTED', resolvedBy: manager.id, resolvedAt: ago(390) });
        }
        await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
          opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
          VALUES($1,$2,$3,$4,'CREATE',$5,$6,'DECLINED',$7,$8,'OTHER',$9)`,
          [organizationId, id, staff.id, ago(340), manager.id, ago(180), ago(330), staff.id, kind === 'T2' ? 'Sale paid' : 'Delivered']);
        await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
        const rec = await active.execute(staff, id, {
          ...command(await active.read(staff, id), 'APPLY'), physicalDelivery: true,
          lines: [{ id: item, quantity: '1.000', deliveredAt: ago(80).toISOString() }],
        });
        return { label: kind, id, version: rec.jobVersion };
      };

      const makeMeetingSubmitted = async (label: string, kind: 'PM' | 'E1' | 'S1' | 'G') => {
        if (kind === 'PM') {
          const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
            status: 'ACCEPTED', acceptedAt: ago(500), scheduledAt: ago(200), scheduledEndsAt: ago(170) });
          await seedChangeRequest(pool, { organizationId, jobCardId: id, requestedBy: staff.id,
            requestedAt: ago(150), jobStatusAtRequest: 'ACCEPTED', state: 'OPEN' });
          const rec = await service.recordPastMeeting(staff, id, { clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString() });
          const det = await service.patchMeetingDetails(staff, id, { clientActionId: randomUUID(), expectedVersion: rec.version,
            outcome: 'NOT_INTERESTED', meetingSummary: 'PM meeting completed in clinic' });
          const sub = await service.submitForApproval(staff, id, { clientActionId: randomUUID(), expectedVersion: det.jobCardVersion, note: 'PM submit' });
          return { label, id, version: sub.version };
        }
        if (kind === 'G') {
          const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
            status: 'ACCEPTED', acceptedAt: ago(500), scheduledAt: ago(180), scheduledEndsAt: ago(150) });
          const report = command(await active.read(staff, id), 'DIRECT_REPORT');
          for (const channel of ['PHONE','ONLINE']) {
            const bad = await callJobRoute(staff, {method:'POST',url:'/api/job-cards/'+id+'/outcome-review',
              payload:{...report,meetingAt:ago(120).toISOString(),channel,contact:'Clinic contact'}},service,{pool,outcomes:active});
            expect(bad.statusCode).toBe(400);
          }
          expect((await active.read(staff,id)).jobVersion).toBe(report.jobVersion);
          const rec = await active.execute(staff, id, {
            ...report,
            meetingAt: ago(120).toISOString(), channel: 'IN_PERSON', contact: 'Clinic contact',
          });
          const det = await service.patchMeetingDetails(staff, id, { clientActionId: randomUUID(), expectedVersion: rec.jobVersion,
            outcome: 'NOT_INTERESTED', meetingSummary: `${label} summary` });
          const sub = await service.submitForApproval(staff, id, { clientActionId: randomUUID(), expectedVersion: det.jobCardVersion, note: `${label} submit` });
          return { label, id, version: sub.version };
        }
        if (kind === 'S1') {
          const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
            status: 'NEW', scheduledAt: ago(200), scheduledEndsAt: ago(170), revisionCreatedAt: ago(600) });
          await pool.query('UPDATE job_cards SET created_at=$2 WHERE id=$1', [id, ago(600)]);
          await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
            opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
            VALUES($1,$2,$3,$4,'CREATE',$5,$6,'DECLINED',$7,$8,'OTHER','Declined after talk')`,
            [organizationId, id, staff.id, ago(500), manager.id, ago(260), ago(450), staff.id]);
          await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
          const declaration = command(await active.read(staff, id), 'DECLARE');
          for (const channel of ['PHONE','ONLINE']) {
            const bad = await callJobRoute(staff, {method:'POST',url:'/api/job-cards/'+id+'/outcome-review',
              payload:{...declaration,meetingAt:ago(80).toISOString(),channel,contact:'Clinic contact'}},service,{pool,outcomes:active});
            expect(bad.statusCode).toBe(400);
          }
          expect((await active.read(staff,id)).jobVersion).toBe(declaration.jobVersion);
          await active.execute(staff, id, {
            ...declaration, meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Clinic contact',
          });
          await active.execute(manager, id, command(await active.read(manager, id), 'CONFIRM'));
          const rec = await active.execute(staff, id, command(await active.read(staff, id), 'APPLY'));
          const det = await service.patchMeetingDetails(staff, id, { clientActionId: randomUUID(), expectedVersion: rec.jobVersion,
            outcome: 'NOT_INTERESTED', meetingSummary: 'S1 meeting done' });
          const sub = await service.submitForApproval(staff, id, { clientActionId: randomUUID(), expectedVersion: det.jobCardVersion, note: 'S1 submit' });
          return { label, id, version: sub.version };
        }
        // E1
        const start = ago(200), end = ago(170), initial = ago(600), reset = ago(20), future = ago(-200), futureEnd = new Date(future.getTime() + 3600000);
        const parent = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
          status: 'ACCEPTED', acceptedAt: ago(1100), scheduledAt: ago(1000), scheduledEndsAt: ago(940) });
        await pool.query(`UPDATE job_cards SET status='COMPLETED',started_at=$2,staff_completed_at=$3,staff_completed_by=assigned_to,
          manager_approved_at=$4,manager_approved_by=created_by WHERE id=$1`, [parent.id, ago(1000), ago(940), ago(610)]);
        const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id, customerId,
          status: 'NEW', scheduledAt: start, scheduledEndsAt: end, revisionCreatedAt: initial });
        await pool.query('UPDATE job_cards SET created_at=$2 WHERE id=$1', [id, initial]);
        await pool.query(`UPDATE job_cards SET engagement_kind='FOLLOW_UP',source_job_card_id=$2,
          follow_up_instructions='Continue the previous visit' WHERE id=$1`, [id, parent.id]);
        await pool.query("UPDATE job_card_assignment_history SET source='FOLLOW_UP_CREATE' WHERE job_card_id=$1", [id]);
        await pool.query("UPDATE job_card_schedule_revisions SET source='FOLLOW_UP_CREATE' WHERE job_card_id=$1", [id]);
        const reqId = await seedChangeRequest(pool, { organizationId, jobCardId: id, requestedBy: staff.id,
          requestedAt: ago(130), jobStatusAtRequest: 'ACCEPTED' });
        await pool.query("UPDATE job_card_change_requests SET reason_code='CUSTOMER_POSTPONED' WHERE id=$1", [reqId]);
        await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,old_value,new_value,created_at,metadata)
          VALUES($1,$2,$3,'JOB_CREATED',NULL,$5,$6,$10),($1,$2,$4,'JOB_FIELDS_UPDATED',$7,$8,$9,NULL)`,
          [organizationId, id, staff.id, manager.id,
            { assignedTo: staff.id, version: 1, status: 'ACCEPTED', acceptedBy: staff.id, acceptedAt: initial, engagementKind: 'FOLLOW_UP' },
            initial, { status: 'ACCEPTED', scheduledAt: start, scheduledEndsAt: end },
            { status: 'NEW', scheduledAt: future, scheduledEndsAt: futureEnd }, reset, { sourceJobCardId: parent.id }]);
        await pool.query(`INSERT INTO job_card_schedule_revisions(organization_id,job_card_id,revision_no,source,
          scheduled_at,scheduled_ends_at,created_by,created_at,organization_timezone)
          VALUES($1,$2,2,'RESCHEDULE',$3,$4,$5,$6,'Europe/Istanbul')`, [organizationId, id, future, futureEnd, manager.id, reset]);
        await pool.query('UPDATE job_cards SET version=2,scheduled_at=$2,scheduled_ends_at=$3 WHERE id=$1', [id, future, futureEnd]);
        await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,
          opened_by,opened_reason,opened_at,acceptance_due_at,state)
          VALUES($1,$2,$3,$4,'RESCHEDULE',$5,$6,'OPEN')`,
          [organizationId, id, staff.id, manager.id, reset, ago(-80)]);
        await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
        await active.execute(staff, id, {
          ...command(await active.read(staff, id), 'DECLARE'),
          meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Clinic contact',
        });
        await active.execute(manager, id, { ...command(await active.read(manager, id), 'CONFIRM'), plan: 'RELEASE' });
        const rec = await active.execute(staff, id, command(await active.read(staff, id), 'APPLY'));
        const det = await service.patchMeetingDetails(staff, id, { clientActionId: randomUUID(), expectedVersion: rec.jobVersion,
          outcome: 'NOT_INTERESTED', meetingSummary: 'E1 earlier meeting' });
        const sub = await service.submitForApproval(staff, id, { clientActionId: randomUUID(), expectedVersion: det.jobCardVersion, note: 'E1 submit' });
        return { label, id, version: sub.version };
      };

      const cards = [
        await makeMeetingSubmitted('PM', 'PM'),
        await makeDeliverySubmitted('T1'),
        await makeDeliverySubmitted('T2'),
        await makeMeetingSubmitted('E1', 'E1'),
        await makeMeetingSubmitted('S1', 'S1'),
        await makeMeetingSubmitted('G1', 'G'),
        await makeMeetingSubmitted('G2', 'G'),
        await makeMeetingSubmitted('G3', 'G'),
        await makeMeetingSubmitted('G4', 'G'),
        await makeMeetingSubmitted('G5', 'G'),
        await makeMeetingSubmitted('G6', 'G'),
      ];
      expect(cards).toHaveLength(11);
      const late = await crm.createContact(org.admin, customerId,{
        name:'Independently sourced after report',title:null,phone:'+902120000006',email:null,
      });
      const sample = cards.at(-1)!;
      expect((await service.fieldVerification(org.admin,sample.id)).review?.contacts.find(c=>c.id===late.id)).toMatchObject({ sourceRequired: true });
      expect((await service.fieldVerification(manager,sample.id)).review?.contacts.some(c=>c.id===late.id)).toBe(true);

      for (const card of cards) {
        const denied = await callJobRoute(manager, {
          method: 'POST', url: `/api/job-cards/${card.id}/approve`,
          payload: { clientActionId: randomUUID(), expectedVersion: card.version, note: `Only note for ${card.label}` },
        }, service, { pool, outcomes: active });
        expect(denied.statusCode, card.label).toBe(409);
        expect(denied.json(), card.label).toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
        expect((await pool.query('SELECT status FROM job_cards WHERE id=$1', [card.id])).rows).toEqual([{ status: 'WAITING_APPROVAL' }]);
      }
      expect((await pool.query('SELECT count(*)::int AS n FROM job_field_verifications')).rows).toEqual([{ n: 0 }]);

      for (const card of cards) {
        const fv = await customerCallback(service, manager, card.id);
        const view = (await service.fieldVerification(manager, card.id)).review!;
        expect(view.contacts.map(contact=>contact.id).sort()).toEqual([org.metContactId,org.plannedContactId,late.id].sort());
        const {confirmedInPerson, ...withoutPhysical} = fv;
        for (const fake of [
          {...fv,contactId:added.contact.id},
          {...fv,contactId:unaudited},
          ...(confirmedInPerson ? [withoutPhysical] : []),
        ]) {
          const rejected = await callJobRoute(manager,{
            method:'POST',url:'/api/job-cards/'+card.id+'/approve',
            payload:{clientActionId:randomUUID(),expectedVersion:card.version,fieldVerification:fake},
          },service,{pool,outcomes:active});
          expect(rejected.json(),card.label).toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
        }
        const ok = await callJobRoute(manager, {
          method: 'POST', url: `/api/job-cards/${card.id}/approve`,
          payload: { clientActionId: randomUUID(), expectedVersion: card.version,
            fieldVerification: card.id===sample.id ? {...fv,contactId:late.id} : fv },
        }, service, { pool, outcomes: active });
        expect(ok.statusCode, card.label).toBe(200);
        const after = (await service.fieldVerification(manager, card.id)).review;
        expect(after?.approval).toMatchObject({ manager: manager.id, method: 'CUSTOMER_CALLBACK' });
      }
    });
  }, 20_000);

  it('K02 K03 K07 K10 K12 rejects unauthorized, self-approved, stale-role, incomplete and unbound evidence on HTTP', async () => {
    await withPmSchema('field_api', async pool => {
      const { id, manager, staff, otherStaff, service, active, approval, organizationId } = await submitDelivery(pool, 'T2');
      const foreign = await seedPmOrg(pool);
      const route = async (actor:typeof staff|typeof manager, payload:Record<string,unknown>) =>
        callJobRoute(actor,{ method:'POST',url:'/api/job-cards/'+id+'/approve',payload },service,{pool,outcomes:active});
      const fieldVerification = await customerCallback(service, manager, id);
      const before = (await pool.query('SELECT version,status FROM job_cards WHERE id=$1',[id])).rows;
      const attempt = { ...approval, fieldVerification };
      // K02: staff, otherStaff, and foreign org rejected without disclosing details
      expect((await route(staff, attempt)).statusCode).toBe(403);
      expect((await route(otherStaff, attempt)).statusCode).toBe(403);
      expect((await route(foreign.manager, attempt)).statusCode).toBe(404);
      expect((await callJobRoute(staff,{method:'GET',url:'/api/job-cards/'+id+'/field-verification'},
        service,{pool,outcomes:active})).statusCode).toBe(403);
      expect((await callJobRoute(otherStaff,{method:'GET',url:'/api/job-cards/'+id+'/field-verification'},
        service,{pool,outcomes:active})).statusCode).toBe(403);
      expect((await callJobRoute(foreign.manager,{method:'GET',url:'/api/job-cards/'+id+'/field-verification'},
        service,{pool,outcomes:active})).statusCode).toBe(404);

      // K03: declarant promoted to MANAGER still cannot self-approve; demoted manager with stale token fails both with & without fieldVerification
      const secondMgrId = (await pool.query<{ id: string }>(
        `INSERT INTO users(organization_id,name,email,password_hash,role)
         VALUES($1,'Stale Manager','stale@example.test','x','MANAGER') RETURNING id`,
        [organizationId],
      )).rows[0]!.id;
      const staleManager = { id: secondMgrId, organizationId, role: 'MANAGER' as const };
      const staleFv = await customerCallback(service, staleManager, id);
      await pool.query(`UPDATE users SET role='STAFF' WHERE organization_id=$1 AND id=$2`, [organizationId, secondMgrId]);
      await expect(service.approve(staleManager, id, { ...approval, clientActionId: randomUUID(), fieldVerification: staleFv }))
        .rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
      await expect(service.approve(staleManager, id, { ...approval, clientActionId: randomUUID() }))
        .rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
      await pool.query(`UPDATE users SET role='MANAGER' WHERE organization_id=$1 AND id=$2`, [organizationId, staff.id]);
      const selfAsManager = { ...staff, role: 'MANAGER' as const };
      const selfView = (await service.fieldVerification(selfAsManager, id)).review!;
      expect(selfView.callbackAction).toBe('OTHER_APPROVER');
      expect(selfView.contacts).toEqual([]);
      const selfFv = { ...fieldVerification, proof: selfView.proof };
      await expect(service.approve(selfAsManager, id, { ...approval, clientActionId: randomUUID(), fieldVerification: selfFv }))
        .rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
      await pool.query(`UPDATE users SET role='STAFF' WHERE organization_id=$1 AND id=$2`, [organizationId, staff.id]);

      // K07 / K12: unbound contact, bad proof, future time, pre-delivery time, malformed inputs, URL, note-only
      for (const bad of [
        { ...fieldVerification, contactId:foreign.metContactId },
        { ...fieldVerification, contactId:randomUUID() },
        { ...fieldVerification, proof:'0'.repeat(64) },
        { ...fieldVerification, verifiedAt:ago(-10).toISOString() },
        { ...fieldVerification, verifiedAt:ago(120).toISOString() },
      ]) {
        expect((await route(manager,{...attempt,fieldVerification:bad,clientActionId:randomUUID()})).json())
          .toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
      }
      for (const malformed of [
        { ...fieldVerification, findings:'   ' },
        { ...fieldVerification, findings:'short' },
        { ...fieldVerification, method:'PAYMENT' },
        { ...fieldVerification, findings:'https://invalid.test/record' },
        { ...fieldVerification, location:{latitude:0,longitude:0} },
      ]) expect((await route(manager,{...attempt,fieldVerification:malformed,clientActionId:randomUUID()})).statusCode).toBe(400);
      expect((await route(manager,{...approval,note:'Paid in full'})).json()).toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
      expect((await pool.query('SELECT version,status FROM job_cards WHERE id=$1',[id])).rows).toEqual(before);
      expect((await pool.query('SELECT 1 FROM job_field_verifications WHERE job_card_id=$1',[id])).rowCount).toBe(0);

      // Positive approval succeeds
      expect((await route(manager, {...attempt,clientActionId:randomUUID()})).statusCode).toBe(200);
      // Deactivated manager rejected with 403 on fieldVerification read
      await pool.query('UPDATE users SET is_active=false WHERE organization_id=$1 AND id=$2',[organizationId,manager.id]);
      await expect(service.fieldVerification(manager,id)).rejects.toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    });
  });

  it('K05 K06 K08 K10 keeps submit location distinct from START, blocks post-hoc contact tampering & declaration copies, and guards paired sale approvals', async () => {
    await withPmSchema('field_loc_tamper', async pool => {
      const org = await seedPmOrg(pool);
      const { organizationId, customerId, staff, manager, products } = org;
      const { service } = buildPmService(pool, { now: new Date(Date.now() + 5000) }, {
        assignmentWindowEnabled: true,
        reverseGeocoder: { reverseGeocode: async () => ({ status: 'failed' }) },
      });

      // K06: Normal START -> SUBMIT -> APPROVE works without fieldVerification and rejects unexpected fieldVerification
      const normalJob = await seedVisitJob(pool, { organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
        status: 'ACCEPTED', acceptedAt: ago(120), scheduledAt: ago(30), scheduledEndsAt: ago(-30) });
      const started = await service.start(staff, normalJob.id, {
        clientActionId: randomUUID(), expectedVersion: 1,
        locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' },
      });
      const normalDet = await service.patchMeetingDetails(staff, normalJob.id, { clientActionId: randomUUID(),
        expectedVersion: started.version, meetingAt: ago(15).toISOString(), metContactId: org.metContactId,
        outcome: 'NOT_INTERESTED', meetingSummary: 'Normal visit completed on time' });
      const normalSub = await service.submitForApproval(staff, normalJob.id, { clientActionId: randomUUID(),
        expectedVersion: normalDet.jobCardVersion, note: 'Normal submit' });
      expect((await service.fieldVerification(manager, normalJob.id)).review).toBeNull();
      await expect(service.approve(manager, normalJob.id, {
        clientActionId: randomUUID(), expectedVersion: normalSub.version,
        fieldVerification: { method: 'CUSTOMER_CALLBACK', contactId: org.metContactId, verifiedAt: new Date().toISOString(),
          findings: 'Unexpected verification on a normal started job card', proof: 'a'.repeat(64) },
      })).rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
      expect((await service.approve(manager, normalJob.id, { clientActionId: randomUUID(), expectedVersion: normalSub.version })).status).toBe('COMPLETED');

      // K05 + K08 + K10: PM with today's submit location + linked sale pair
      const pmJob = await seedVisitJob(pool, { organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
        status: 'ACCEPTED', acceptedAt: ago(500), scheduledAt: ago(200), scheduledEndsAt: ago(170) });
      await seedChangeRequest(pool, { organizationId, jobCardId: pmJob.id, requestedBy: staff.id,
        requestedAt: ago(160), jobStatusAtRequest: 'ACCEPTED', state: 'OPEN' });
      // K04 on PM endpoint: extra locationCapture/startedAt/fieldVerification rejected with 400
      for (const badPm of [
        { clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString(), locationCapture: { outcome: 'CAPTURED' } },
        { clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString(), startedAt: ago(180).toISOString() },
        { clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString(), verified: true },
      ]) {
        expect((await callJobRoute(staff, { method: 'POST', url: `/api/job-cards/${pmJob.id}/record-past-meeting`, payload: badPm }, service, { pool })).statusCode).toBe(400);
      }
      const pmRec = await service.recordPastMeeting(staff, pmJob.id, { clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString() });
      // Create a post-hoc contact AFTER recordedAt (K08: staff-added phone must not qualify)
      const postHocContactId = (await pool.query<{ id: string }>(
        `INSERT INTO contacts(organization_id,customer_id,name,title,phone,updated_at)
         VALUES($1,$2,'Staff Added Phone','Dr.','+905551112233',clock_timestamp()+interval '2 seconds') RETURNING id`,
        [organizationId, customerId],
      )).rows[0]!.id;
      // Another customer's contact in the same org (K08)
      const otherCustId = (await pool.query<{ id: string }>(
        `INSERT INTO customers(organization_id,name,customer_type,status) VALUES($1,'Other Clinic','clinic','active') RETURNING id`, [organizationId],
      )).rows[0]!.id;
      const otherCustContactId = (await pool.query<{ id: string }>(
        `INSERT INTO contacts(organization_id,customer_id,name,title,phone,updated_at)
         VALUES($1,$2,'Other Clinic Contact','Dr.','+905550000001',$3) RETURNING id`,
        [organizationId, otherCustId, ago(600)],
      )).rows[0]!.id;

      // Link a paired SALE to the PM visit (K10)
      const pmSummaryText = 'Customer discussed implant set pricing at clinic.';
      const pmDet = await service.patchMeetingDetails(staff, pmJob.id, { clientActionId: randomUUID(),
        expectedVersion: pmRec.version, outcome: 'NO_DECISION', metContactId: org.metContactId, meetingSummary: pmSummaryText });
      const saleCreated = await callJobRoute(staff, {
        method: 'POST',
        url: `/api/job-cards/${pmJob.id}/sales?includeSaleCapability=true`,
        payload: {
          clientActionId: randomUUID(),
          expectedSourceVersion: pmDet.jobCardVersion,
          title: 'Paired Sale',
          soldAt: ago(180).toISOString(),
          saleContactId: org.metContactId,
          items: [{ productId: products[0]!, quantity: 1 }],
        },
      }, service, { pool });
      expect(saleCreated.statusCode, saleCreated.body).toBe(201);
      const sale = { id: saleCreated.json().jobCardId as string, version: saleCreated.json().version as number };
      const visitVerAfterSale = (await pool.query('SELECT version FROM job_cards WHERE id=$1', [pmJob.id])).rows[0].version as number;
      // K05: submit WITH today's GPS locationCapture
      const pmSub = await service.submitForApproval(staff, pmJob.id, {
        clientActionId: randomUUID(), expectedVersion: visitVerAfterSale, expectedSaleVersion: sale.version,
        note: 'Submitting with today location',
        locationCapture: { outcome: 'captured', latitude: 41.01, longitude: 28.97, accuracyMeters: 15, capturedAt: new Date().toISOString() },
      });
      expect(pmSub.submitLocationComparison ?? null).toBeNull();
      const review = (await service.fieldVerification(manager, pmJob.id)).review!;
      expect(review.submitLocation).toBe('CAPTURED');
      expect(review.contacts.map(c => c.id)).not.toContain(postHocContactId);
      expect(review.contacts.map(c => c.id)).not.toContain(otherCustContactId);

      // K10: approving from the SALE side redirects to the visit; approving the pair without fieldVerification fails atomically
      const saleSideAttempt = await callJobRoute(manager, {
        method: 'POST', url: `/api/job-cards/${sale.id}/approve?includeSaleCapability=true`,
        payload: { clientActionId: randomUUID(), expectedVersion: sale.version + 1, note: 'Approve from sale side' },
      }, service, { pool });
      expect(saleSideAttempt.statusCode).toBe(409);
      const saleVerNow = (await pool.query('SELECT version FROM job_cards WHERE id=$1', [sale.id])).rows[0].version;
      await expect(service.approve(manager, pmJob.id, {
        clientActionId: randomUUID(), expectedVersion: pmSub.version, expectedSaleVersion: saleVerNow, note: 'No verification',
      })).rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });

      // K08: post-hoc contact, other-customer contact, and copied meeting summary are all rejected
      const validFv = await customerCallback(service, manager, pmJob.id);
      for (const badFv of [
        { ...validFv, contactId: postHocContactId },
        { ...validFv, contactId: otherCustContactId },
        { ...validFv, findings: '  CUSTOMER discussed   implant set pricing at clinic. ' },
      ]) {
        await expect(service.approve(manager, pmJob.id, {
          clientActionId: randomUUID(), expectedVersion: pmSub.version, expectedSaleVersion: saleVerNow, fieldVerification: badFv,
        })).rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
      }
      const { CrmService } = await import('../src/modules/crm/service.js');
      const { PostgresCrmRepository } = await import('../src/modules/crm/repository.js');
      const own = await new CrmService(new PostgresCrmRepository(pool)).createContact(manager, customerId, {
        name: 'Office directory', title: null, phone: '+902120000009', email: null,
      });
      const paired = { ...await customerCallback(service, manager, pmJob.id), contactId: own.id };
      await expect(service.approve(manager, pmJob.id, {
        clientActionId: randomUUID(), expectedVersion: pmSub.version, expectedSaleVersion: saleVerNow, fieldVerification: paired,
      })).rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });
      // Positive paired approval succeeds atomically
      const approved = await service.approve(manager, pmJob.id, {
        clientActionId: randomUUID(), expectedVersion: pmSub.version, expectedSaleVersion: saleVerNow,
        fieldVerification: { ...paired, source: { kind: 'OFFICIAL_WEBSITE', description: 'Office contact page' } },
      });
      expect(approved.status).toBe('COMPLETED');
      await checkCallbackArchive(pool);
      expect((await pool.query('SELECT status FROM job_cards WHERE id=$1', [sale.id])).rows).toEqual([{ status: 'COMPLETED' }]);
    });
  });

  it('K13 K14 K15 records one immutable proof with rollback, concurrent managers, linked-sale/contact proof binding', async () => {
    await withPmSchema('field_integrity', async pool => {
      const { id, sale, manager, organizationId, service, approval } = await submitDelivery(pool);
      const secondManagerId = (await pool.query<{ id: string }>(
        `INSERT INTO users(organization_id,name,email,password_hash,role)
         VALUES($1,'Second Manager','mgr2@example.test','x','MANAGER') RETURNING id`,
        [organizationId],
      )).rows[0]!.id;
      const manager2 = { id: secondManagerId, organizationId, role: 'MANAGER' as const };

      // K13: contact deactivation invalidates prior proof
      const fieldVerification = await customerCallback(service, manager, id);
      await pool.query(`UPDATE contacts SET is_active=false WHERE id=$1`,[fieldVerification.contactId]);
      await expect(service.approve(manager,id,{ ...approval,fieldVerification })).rejects.toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});

      // K13: source sale mutation invalidates prior proof
      const beforeSaleBump = await customerCallback(service, manager, id);
      await pool.query(`UPDATE job_cards SET version=version+1 WHERE id=$1`, [sale]);
      await expect(service.approve(manager, id, { ...approval, clientActionId: randomUUID(), fieldVerification: beforeSaleBump }))
        .rejects.toMatchObject({ code: 'FIELD_VERIFICATION_REQUIRED' });

      const current = await customerCallback(service, manager, id);
      const current2 = await customerCallback(service, manager2, id);
      expect(current.contactId).not.toBe(fieldVerification.contactId);

      // K15: direct status update without verification rejected by deferred trigger; late failure rolls back atomically
      await expect(pool.query(`UPDATE job_cards SET status='COMPLETED',manager_approved_at=clock_timestamp(),
        manager_approved_by=$2,version=version+1 WHERE id=$1`,[id,manager.id])).rejects.toMatchObject({code:'23514'});
      await pool.query(`CREATE FUNCTION fail_field_completion() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'fixture late failure'; END $$;
        CREATE CONSTRAINT TRIGGER field_late_failure AFTER INSERT ON job_field_verifications
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_field_completion()`);
      await expect(service.approve(manager,id,{ ...approval,clientActionId:randomUUID(),fieldVerification:current })).rejects.toThrow();
      expect((await pool.query('SELECT status FROM job_cards WHERE id=$1',[id])).rows).toEqual([{status:'WAITING_APPROVAL'}]);
      expect((await pool.query('SELECT 1 FROM job_field_verifications WHERE job_card_id=$1',[id])).rowCount).toBe(0);
      await pool.query('DROP TRIGGER field_late_failure ON job_field_verifications');

      // K14: two distinct managers race concurrently; at most one succeeds and one immutable proof is written
      const m1Input = { ...approval, clientActionId: randomUUID(), fieldVerification: current };
      const m2Input = { ...approval, clientActionId: randomUUID(), fieldVerification: current2 };
      const results = await Promise.allSettled([
        service.approve(manager, id, m1Input),
        service.approve(manager2, id, m2Input),
      ]);
      const winnerIdx = results.findIndex(result => result.status === 'fulfilled');
      expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
      const winnerActor = winnerIdx === 0 ? manager : manager2;
      const winnerInput = winnerIdx === 0 ? m1Input : m2Input;
      // Exact replay succeeds; mutated findings under same clientActionId rejected with 409
      expect((await service.approve(winnerActor, id, winnerInput)).status).toBe('COMPLETED');
      await expect(service.approve(winnerActor, id, {
        ...winnerInput, fieldVerification: { ...winnerInput.fieldVerification, findings: 'Another claimant states a different time' },
      })).rejects.toMatchObject({ statusCode: 409 });
      expect((await pool.query('SELECT manager_id,contact_id,proof FROM job_field_verifications WHERE job_card_id=$1',[id])).rows)
        .toEqual([{ manager_id: winnerActor.id, contact_id: winnerInput.fieldVerification.contactId, proof: winnerInput.fieldVerification.proof }]);
      await expect(pool.query("UPDATE job_field_verifications SET findings='Changed after the approval' WHERE job_card_id=$1",[id]))
        .rejects.toMatchObject({code:'23514'});
      await expect(pool.query('DELETE FROM job_field_verifications WHERE job_card_id=$1', [id]))
        .rejects.toMatchObject({ code: '23514' });
    });
  });

  it('K04 K08 K11 K16 preserves source identity, exact flag-off GET/POST/replay, and distinct 30-day counts without double counting', async () => {
    await withPmSchema('field_repeat', async pool => {
      const sample = await meeting(pool,'G');
      const { id, active, disabled, service, manager, staff, otherStaff, customerId, organizationId } = sample;
      const foreign = await seedPmOrg(pool);
      const second = await seedVisitJob(pool,{ organizationId,customerId,assignedTo:staff.id,createdBy:manager.id,
        status:'ACCEPTED',acceptedAt:ago(600),scheduledAt:ago(180),scheduledEndsAt:ago(150) });
      // Manager-only REQUEST on a third card must NOT increment staff's 30-day count (K16)
      const requestOnly = await seedVisitJob(pool, { organizationId, customerId, assignedTo: staff.id, createdBy: manager.id,
        status: 'NEW', scheduledAt: ago(200), scheduledEndsAt: ago(170), revisionCreatedAt: ago(500) });
      await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
        opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
        VALUES($1,$2,$3,$4,'CREATE',$5,$6,'DECLINED',$7,$8,'OTHER','Declined')`,
        [organizationId, requestOnly.id, staff.id, ago(480), manager.id, ago(400), ago(420), staff.id]);
      await active.execute(manager, requestOnly.id, command(await active.read(manager, requestOnly.id), 'REQUEST'));
      // Another staff member's historical card on the same customer must NOT increment staff's count (K16)
      const otherStaffCard = await seedVisitJob(pool, { organizationId, customerId, assignedTo: otherStaff.id, createdBy: manager.id,
        status: 'ACCEPTED', acceptedAt: ago(500), scheduledAt: ago(180), scheduledEndsAt: ago(150) });
      await active.execute(otherStaff, otherStaffCard.id, {
        ...command(await active.read(otherStaff, otherStaffCard.id), 'DIRECT_REPORT'),
        meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Clinic contact',
      });
      // Foreign org historical card must NOT increment staff's count (K16)
      const foreignCard = await seedVisitJob(pool, { organizationId: foreign.organizationId, customerId: foreign.customerId,
        assignedTo: foreign.staff.id, createdBy: foreign.manager.id, status: 'ACCEPTED', acceptedAt: ago(500),
        scheduledAt: ago(180), scheduledEndsAt: ago(150) });
      await active.execute(foreign.staff, foreignCard.id, {
        ...command(await active.read(foreign.staff, foreignCard.id), 'DIRECT_REPORT'),
        meetingAt: ago(80).toISOString(), channel: 'IN_PERSON', contact: 'Foreign contact',
      });

      const forJob = async (jobId:string) => ({
        ...command(await active.read(staff,jobId),'DIRECT_REPORT'),
        meetingAt:ago(80).toISOString(),channel:'IN_PERSON',contact:'Customer contact',
      });
      const first = await forJob(id);
      for (const invalid of [
        {...first,channel:'UNVERIFIED'},
        {...first,locationCapture:{outcome:'captured'}},
        {...first,verified:true},
        {...first,startedAt:ago(80).toISOString()},
      ]) await expect(active.execute(staff,id,invalid)).rejects.toMatchObject({statusCode:400});
      const original = await active.execute(staff,id,first);
      expect(await active.execute(staff,id,first)).toEqual(original);
      // Even with requestOnly, otherStaffCard, and foreignCard present, staff has 0 prior cards!
      expect((await service.fieldVerification(manager,id)).review).toMatchObject({priorCards:0, priorByPath:[]});

      // Revision & resubmit on the first card must NOT double-count it
      const firstDet = await service.patchMeetingDetails(staff, id, { clientActionId: randomUUID(),
        expectedVersion: original.jobVersion, outcome: 'NOT_INTERESTED', meetingSummary: 'Initial summary' });
      const firstSub = await service.submitForApproval(staff, id, { clientActionId: randomUUID(),
        expectedVersion: firstDet.jobCardVersion, note: 'First submit' });
      const firstRev = await service.requestRevision(manager, id, { clientActionId: randomUUID(),
        expectedVersion: firstSub.version, revisionReason: 'Check details' });
      const firstRes = await service.resume(staff, id, { clientActionId: randomUUID(), expectedVersion: firstRev.version });
      await service.submitForApproval(staff, id, { clientActionId: randomUUID(), expectedVersion: firstRes.version, note: 'Second submit' });

      const other = await active.execute(staff,second.id,await forJob(second.id));
      const { review } = await service.fieldVerification(manager,second.id);
      expect(review).toMatchObject({priorCards:1,priorByPath:[{kind:'CURRENT_CYCLE',status:'WAITING_APPROVAL',count:1}]});
      expect((await callJobRoute(staff,{method:'GET',url:'/api/job-cards/'+second.id+'/field-verification'},
        service,{pool,outcomes:active})).statusCode).toBe(403);

      // K11: even with outcomes disabled (or omitted from routes), GET /field-verification and POST /approve still enforce verification & preserve replay!
      const details = await service.patchMeetingDetails(staff,second.id,{clientActionId:randomUUID(),
        expectedVersion:other.jobVersion,outcome:'NOT_INTERESTED',meetingSummary:'Discussion was not successful'});
      const submitted = await service.submitForApproval(staff,second.id,{clientActionId:randomUUID(),
        expectedVersion:details.jobCardVersion,note:'Please verify details'});
      const flagOffRead = await callJobRoute(manager, { method: 'GET', url: `/api/job-cards/${second.id}/field-verification` },
        service, { pool, outcomes: disabled });
      expect(flagOffRead.statusCode).toBe(200);
      expect(flagOffRead.json().review).toMatchObject({ priorCards: 1 });
      const url='/api/job-cards/'+second.id+'/approve';
      const denied = await callJobRoute(manager,{method:'POST',url,payload:{clientActionId:randomUUID(),
        expectedVersion:submitted.version,note:'Old approval request'}},service,{pool,outcomes:disabled});
      expect(denied.json()).toMatchObject({code:'FIELD_VERIFICATION_REQUIRED'});
      const fieldVerification = await customerCallback(service,manager,second.id);
      const approvePayload = { clientActionId: randomUUID(), expectedVersion: submitted.version, fieldVerification };
      expect((await callJobRoute(manager,{method:'POST',url,payload:approvePayload},service,{pool,outcomes:disabled})).statusCode).toBe(200);
      // Exact replay with flag off and flag on both return 200
      expect((await callJobRoute(manager,{method:'POST',url,payload:approvePayload},service,{pool,outcomes:disabled})).statusCode).toBe(200);
      expect((await callJobRoute(manager,{method:'POST',url,payload:approvePayload},service,{pool,outcomes:active})).statusCode).toBe(200);
      expect((await pool.query(`SELECT count(*)::int AS n FROM job_card_accountability_facts
        WHERE job_card_id=ANY($1::uuid[]) AND fact_type='STARTED'`,[[id,second.id]])).rows).toEqual([{n:0}]);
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
    const callbacks = process.env.JOB019_BROWSER === '1';
    if (callbacks) {
      for (const engine of ['chromium', 'webkit']) {
        const { id, staff, manager, customerId, active, service } = await meeting(pool, 'G');
        await pool.query('UPDATE contacts SET is_active=false WHERE customer_id=$1', [customerId]);
        await pool.query("UPDATE job_cards SET title='Klinik ziyareti' WHERE id=$1", [id]);
        await pool.query("UPDATE users SET name='Deniz Kaya' WHERE id=$1", [staff.id]);
        const report = await active.execute(staff, id, {
          ...command(await active.read(staff, id), 'DIRECT_REPORT'), reason: 'Sahada bağlantı kurulamadı.',
          meetingAt: ago(120).toISOString(), channel: 'IN_PERSON', contact: 'Klinik danışması',
        });
        const details = await service.patchMeetingDetails(staff, id, {
          clientActionId: randomUUID(), expectedVersion: report.jobVersion,
          outcome: 'POSITIVE', meetingSummary: 'Yeni tarayıcının tanıtımı için randevu istendi.',
        });
        await service.submitForApproval(staff, id, {
          clientActionId: randomUUID(), expectedVersion: details.jobCardVersion, note: 'Ziyaret tamamlandı.',
        });
        cases.push({ k: 'visit', engine, id, manager: await issue(manager.id) });
        const receipt = await submitDelivery(pool);
        cases.push({ k: 'delivery', engine, id: receipt.id, manager: await issue(receipt.admin.id) });

        // An existing historical visit and sale await one manager decision.
        const pm = await meeting(pool, 'G');
        await seedChangeRequest(pool, { organizationId: pm.organizationId, jobCardId: pm.id, requestedBy: pm.staff.id,
          requestedAt: ago(160), jobStatusAtRequest: 'ACCEPTED', state: 'OPEN' });
        const recorded = await pm.service.recordPastMeeting(pm.staff, pm.id, {
          clientActionId: randomUUID(), expectedVersion: 1, meetingAt: ago(180).toISOString(),
        });
        const pmDetails = await pm.service.patchMeetingDetails(pm.staff, pm.id, {
          clientActionId: randomUUID(), expectedVersion: recorded.version, outcome: 'POSITIVE',
          metContactId: pm.metContactId, meetingSummary: 'Klinik ürünleri aldı ve tanıtım istedi.',
        });
        const created = await callJobRoute(pm.staff, {
          method: 'POST', url: `/api/job-cards/${pm.id}/sales?includeSaleCapability=true`,
          payload: { clientActionId: randomUUID(), expectedSourceVersion: pmDetails.jobCardVersion,
            title: 'Klinik ürün satışı', soldAt: ago(180).toISOString(), saleContactId: pm.metContactId,
            items: [{ productId: pm.products[0]!, quantity: 1 }] },
        }, pm.service, { pool });
        expect(created.statusCode).toBe(201);
        const saleId = created.json().jobCardId as string;
        const version = async (jobId: string) => (await pool.query<{ version: number }>(
          'SELECT version FROM job_cards WHERE id=$1', [jobId])).rows[0]!.version;
        await pm.service.submitForApproval(pm.staff, pm.id, {
          clientActionId: randomUUID(), expectedVersion: await version(pm.id),
          expectedSaleVersion: await version(saleId), note: 'Klinik ziyareti ve satışı.',
        });
        expect((await pool.query(`SELECT id FROM job_cards WHERE id IN ($1,$2)
          AND assigned_to=$3 AND status='WAITING_APPROVAL'`, [pm.id, saleId, pm.staff.id])).rowCount).toBe(2);
        cases.push({ k: 'paired', engine, id: pm.id, manager: await issue(pm.manager.id),
          saleId, saleVersion: await version(saleId) });

        for (const k of ['normal', 'race-receipt', 'race-denied', 'race-allowed']) {
          const normal = await seedPmOrg(pool);
          const regular = await seedVisitJob(pool, { organizationId: normal.organizationId, customerId: normal.customerId,
            assignedTo: normal.staff.id, createdBy: normal.manager.id, status: 'ACCEPTED',
            acceptedAt: ago(120), scheduledAt: ago(30), scheduledEndsAt: ago(-30) });
          const started = await service.start(normal.staff, regular.id, {
            clientActionId: randomUUID(), expectedVersion: 1,
            locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' },
          });
          const meetingDetails = await service.patchMeetingDetails(normal.staff, regular.id, {
            clientActionId: randomUUID(), expectedVersion: started.version, meetingAt: ago(15).toISOString(),
            metContactId: normal.metContactId, outcome: 'NOT_INTERESTED', meetingSummary: 'Görüşme tamamlandı.',
          });
          await service.submitForApproval(normal.staff, regular.id, {
            clientActionId: randomUUID(), expectedVersion: meetingDetails.jobCardVersion, note: 'Kontrole gönderildi.',
          });
          cases.push({ k, engine, id: regular.id, manager: await issue(normal.manager.id) });
        }
      }
    } else for(const k of ['T1','T2','E1','S1','G1','G2','G3','G4','G5','G6'] as const) {
      const sample=k==='T1'||k==='T2'?await delivery(pool,k):await meeting(pool,k==='E1'||k==='S1'?k:'G');
      cases.push({k,id:sample.id,staff:await issue(sample.staff.id),manager:await issue(sample.manager.id)});
    }
    const config=loadConfig({NODE_ENV:'test',DATABASE_URL:databaseUrl,LOG_LEVEL:'silent',
      LATENESS_ALERTS_ENABLED:'true',JOB_ASSIGNMENT_WINDOW_ENABLED:'true',CALENDAR_ENABLED:'true',PAST_MEETING_RECOVERY_ENABLED:'true'});
    await takeOverInstallationModules(pool, legacyModuleValues(config.capabilities, {
      ...config, outcomeReview: { enabled: true },
    }));
    await assertCoreBridgeReady(pool, true);
    const operator = new PostgresOperatorRepository(pool);
    const now = new Date();
    const passwordHash = 'synthetic';
    const grant = await operator.grantOperator({ email: 'browser@example.test', name: 'Operator', passwordHash, now });
    if (grant.kind !== 'CREATED') throw new Error('operator was not created');
    const token = createSessionToken();
    await operator.createLoginSession({ operatorId: grant.operatorId, expectedPasswordHash: passwordHash,
      tokenHash: token.tokenHash, expiresAt: new Date(now.getTime() + 600000), now });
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
      calendarRepository:new PostgresCalendarRepository(pool)});
    try {
      const api=await app.listen({host:'127.0.0.1',port:0});
      const staleSwitch = await app.inject({ method: 'PUT', url: '/api/operator/modules/JOB_OUTCOME_REVIEW',
        headers: { origin: config.corsOrigin, cookie: 'servora_operator_session=' + token.rawToken },
        payload: { enabled: false, expectedVersion: 1 } });
      expect(staleSwitch.statusCode).toBe(404);
      const child=spawn(process.execPath,[callbacks ? 'scripts/callback-approval-browser.mjs' : 'scripts/outcome-browser.mjs'],{
        cwd:fileURLToPath(new URL('../../web/',import.meta.url)),stdio:['pipe','inherit','inherit'],
        env:{PATH:process.env.PATH,HOME:process.env.HOME,OUTCOME_OLD_WEB:process.env.OUTCOME_OLD_WEB,
          OUTCOME_BROWSER_DIR:process.env.OUTCOME_BROWSER_DIR,
          PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH}});
      const done=new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});
      child.stdin.end(JSON.stringify({api,cases}));
      expect(await done).toBe(0);
      await assertCoreBridgeReady(pool, true);
      for(const sample of cases) {
        const actual=await pool.query('SELECT status,started_at FROM job_cards WHERE id=$1',[sample.id]);
        expect(actual.rows).toEqual([{ status: 'COMPLETED', started_at: sample.k === 'normal' || sample.k.startsWith('race-') ? expect.any(Date) : null }]);
        if ('saleId' in sample) {
          expect((await pool.query('SELECT status FROM job_cards WHERE id=$1', [sample.saleId])).rows)
            .toEqual([{ status: 'COMPLETED' }]);
          expect((await pool.query('SELECT follow_up_instructions FROM job_cards WHERE source_job_card_id=$1', [sample.id])).rows)
            .toEqual([{ follow_up_instructions: 'Klinik tanıtımını planlayın.' }]);
          expect((await pool.query('SELECT id FROM job_cards WHERE delivery_source_sale_id=$1', [sample.saleId])).rowCount).toBe(1);
          expect((await pool.query('SELECT 1 FROM job_field_verifications WHERE job_card_id=$1', [sample.id])).rowCount).toBe(1);
        }
        if (callbacks && sample.k === 'visit') {
          expect((await pool.query(`SELECT c.name, c.is_primary FROM contacts c JOIN job_cards j
            ON j.customer_id=c.customer_id WHERE j.id=$1 AND c.is_active`, [sample.id])).rows)
            .toEqual([{ name: 'Selin Akın', is_primary: true }]);
          expect((await pool.query('SELECT follow_up_instructions FROM job_cards WHERE source_job_card_id=$1', [sample.id])).rows)
            .toEqual([{ follow_up_instructions: 'Tanıtım için kliniği arayın.' }]);
          expect((await pool.query(`SELECT evidence->'callbackSource'->>'kind' AS source
            FROM job_field_verifications WHERE job_card_id=$1`, [sample.id])).rows).toEqual([{ source: 'SWITCHBOARD' }]);
        }
      }
    } finally {await app.close();}
  });
},600_000);

describe.skipIf(!databaseUrl)('MOD-011 reservation boundary', () => {
  it('rejects a late finalizer across expiry and replays only the successful retry', async () => {
    await withPmSchema('bridge_late', async pool => {
      const { id, staff, service } = await meeting(pool, 'G');
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        outcomeReview: { enabled: true }, pastMeetingRecovery: { enabled: true },
      }));
      const repo = new PostgresJobCardRepository(pool);
      const gate = gatePoolStatements(pool, 'SELECT 1 FROM job_card_lifecycle_intents WHERE id=');
      const old = new OutcomeService(gate.pool, true, repo, service);
      const input = { ...command(await old.read(staff, id), 'DIRECT_REPORT'),
        meetingAt: ago(10).toISOString(), channel: 'IN_PERSON', contact: 'Test contact' };
      const writing = old.execute(staff, id, input);
      try {
        await Promise.race([gate.arrived, writing.then(() => { throw new Error('Missing finalizer'); })]);
        await expect(assertCoreBridgeReady(pool, true)).rejects.toThrow(/reservation/);
        // Advance only this disposable fixture past its existing deadline.
        await pool.query(`UPDATE job_card_lifecycle_intents
          SET reserved_at=reserved_at-interval '1 day', expires_at=expires_at-interval '1 day'
          WHERE job_card_id=$1 AND state='PENDING'`, [id]);
        await assertCoreBridgeReady(pool, true);
      } finally {
        gate.release();
      }
      await expect(writing).rejects.toMatchObject({ statusCode: 409 });
      const bridge = new OutcomeService(pool, true, repo, service);
      await expect(bridge.execute(staff, id, input)).rejects.toMatchObject({ statusCode: 409 });
      expect((await pool.query('SELECT 1 FROM job_outcome_events WHERE job_card_id=$1', [id])).rowCount).toBe(0);
      const retry = { ...input, clientActionId: randomUUID() };
      const receipt = await bridge.execute(staff, id, retry);
      await assertCoreBridgeReady(pool, true);
      expect(await bridge.execute(staff, id, retry)).toEqual(receipt);
      expect((await pool.query('SELECT 1 FROM processed_actions WHERE client_action_id=$1',
        [retry.clientActionId])).rowCount).toBe(1);
    });
  }, 30000);
});

describe.skipIf(!databaseUrl)('MOD-011 Core outcome admission', () => {
  it('rejects a finalizer that no longer owns the reservation', async () => {
    await withPmSchema('or_generation', async pool => {
      const { id, staff, service } = await meeting(pool, 'G');
      const gate = gatePoolStatements(pool, 'SELECT 1 FROM job_card_lifecycle_intents WHERE id=');
      const writer = new OutcomeService(gate.pool, true, new PostgresJobCardRepository(pool), service);
      const pending = writer.execute(staff, id, { ...command(await writer.read(staff, id), 'DIRECT_REPORT'),
        meetingAt: ago(10).toISOString(), channel: 'IN_PERSON', contact: 'Test contact' });
      const other = randomUUID();
      try {
        await Promise.race([gate.arrived, pending.then(() => { throw new Error('Missing finalizer'); })]);
        await pool.query(`UPDATE job_card_lifecycle_intents SET writer_generation_id=$2
          WHERE job_card_id=$1 AND state='PENDING'`, [id, other]);
      } finally {
        gate.release();
      }
      await expect(pending).rejects.toMatchObject({ statusCode: 409 });
      expect((await pool.query('SELECT state, writer_generation_id FROM job_card_lifecycle_intents WHERE job_card_id=$1', [id])).rows)
        .toEqual([{ state: 'PENDING', writer_generation_id: other }]);
      expect((await pool.query('SELECT 1 FROM job_outcome_events WHERE job_card_id=$1', [id])).rowCount).toBe(0);
    });
  }, 30000);

  it('uses both technical prerequisites and keeps exact replay without module reads', async () => {
    await withPmSchema('or_core', async pool => {
      const { id, manager, staff, service, item } = await delivery(pool, 'T1');
      await takeOverInstallationModules(pool, legacyModuleValues(undefined, {
        pastMeetingRecovery: { enabled: true }, outcomeReview: { enabled: true },
      }));
      await assertCoreBridgeReady(pool, true);
      const queries = gatePoolStatements(pool, 'installation_module_state');
      queries.release();
      const repo = new PostgresJobCardRepository(queries.pool);
      const { loadConfig } = await import('../src/config.js');
      const reader = (assignment: boolean, lateness: boolean) => {
        const config = loadConfig({
          NODE_ENV: 'test', DATABASE_URL: databaseUrl, LOG_LEVEL: 'silent',
          LATENESS_ALERTS_ENABLED: String(lateness), JOB_ASSIGNMENT_WINDOW_ENABLED: String(assignment),
          PAST_MEETING_RECOVERY_ENABLED: 'false', JOB_OUTCOME_REVIEW_ENABLED: 'false',
        });
        return new OutcomeService(queries.pool, outcomePrerequisites(config), repo, service);
      };
      const live = reader(true, true);
      const view = await live.read(manager, id);
      expect(view.actions).toEqual(['REQUEST']);
      const request = command(view, 'REQUEST');
      for (const closed of [reader(true, false), reader(false, true), reader(false, false)]) {
        expect((await closed.read(manager, id)).actions).toEqual([]);
        await expect(closed.execute(manager, id, request)).rejects.toMatchObject({ statusCode: 409 });
      }
      await live.execute(manager, id, request);
      const proof = { ...command(await live.read(staff, id), 'APPLY'), physicalDelivery: true,
        lines: [{ id: item, quantity: '1.000', deliveredAt: ago(400).toISOString() }] };
      const result = await live.execute(staff, id, proof);
      expect(result.phase).toBe('APPLIED');
      await assertCoreBridgeReady(pool, true);
      expect(await reader(true, true).execute(staff, id, proof)).toEqual(result);
      expect(await reader(false, true).execute(staff, id, proof)).toEqual(result);
      await expect(live.execute(staff, id, { ...proof, jobVersion: proof.jobVersion + 1 }))
        .rejects.toMatchObject({ statusCode: 409 });
      expect(queries.arrivalCount()).toBe(0);
    });
  }, 30000);
});
