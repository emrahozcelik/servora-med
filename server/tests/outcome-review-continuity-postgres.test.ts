import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresNotificationRepository } from '../src/modules/notifications/repository.js';
import { presentNotification } from '../src/modules/notifications/presenter.js';
import { buildPushPayload } from '../src/modules/web-push/payload.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { OutcomeService } from '../src/modules/job-cards/outcome-service.js';
import type { RealtimeEventRecord } from '../src/modules/realtime/types.js';
import { buildPmService, callJobRoute, seedChangeRequest, seedPmOrg, seedVisitJob, withPmSchema } from './support/pm-harness.js';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60000);
const command = (v: Awaited<ReturnType<OutcomeService['read']>>, action: string, extra: Record<string, unknown> = {}) => ({
  action, clientActionId: randomUUID(), jobVersion: v.jobVersion, reviewId: v.reviewId,
  reviewVersion: v.reviewVersion, proof: v.proof, reason: 'Operational explanation for this test fixture.', ...extra,
});

async function deliveryFixture(pool: Pool) {
  const org = await seedPmOrg(pool);
  const { staff, manager, otherStaff, organizationId, customerId, products } = org;
  const repo = new PostgresJobCardRepository(pool);
  const { service } = buildPmService(pool, { now: new Date(Date.now() + 5000) }, { assignmentWindowEnabled: true });
  const published: RealtimeEventRecord[] = [];
  const active = new OutcomeService(pool, true, repo, service,
    { publish: (event) => published.push(event) }, false);
  const disabled = new OutcomeService(pool, false, repo, service);

  const sale = (await pool.query(`INSERT INTO job_cards(organization_id,type,status,title,customer_id,assigned_to,
    created_by,staff_completed_at,staff_completed_by,manager_approved_at,manager_approved_by)
    VALUES($1,'SALE','COMPLETED','Sale',$2,$3,$4,$5,$3,$5,$4) RETURNING id`,
    [organizationId, customerId, staff.id, manager.id, ago(800)])).rows[0].id as string;
  await pool.query(`INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
    VALUES($1,$2,$3,1,'Product',1)`, [organizationId, sale, products[0]]);
  const { id } = await seedVisitJob(pool, { organizationId, assignedTo: staff.id, createdBy: manager.id,
    customerId, type: 'PRODUCT_DELIVERY', status: 'NEW', scheduledAt: ago(120), scheduledEndsAt: ago(90),
    revisionCreatedAt: ago(750) });
  await pool.query('UPDATE job_cards SET delivery_source_sale_id=$1,created_at=$2 WHERE id=$3', [sale, ago(750), id]);
  const item = (await pool.query(`INSERT INTO job_card_delivery_items(organization_id,job_card_id,product_id,
    delivery_purpose,quantity,unit,product_name_snapshot) VALUES($1,$2,$3,'SALE',1,'pcs','Product') RETURNING id`,
    [organizationId, id, products[0]])).rows[0].id as string;
  await pool.query(`INSERT INTO job_card_activity_logs(organization_id,job_card_id,actor_id,event_type,new_value)
    VALUES($1,$2,$3,'DELIVERY_ITEM_ADDED',$4)`, [organizationId, id, manager.id, { itemId: item, deliveredAt: null }]);
  for (let i = 0; i < 3; i += 1) {
    await pool.query(`INSERT INTO job_card_assignment_offers(organization_id,job_card_id,assignee_user_id,opened_at,
      opened_reason,opened_by,acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
      VALUES($1,$2,$3,$4,'CREATE',$5,$6,'DECLINED',$7,$3,'OTHER','Operational fixture')`,
      [organizationId, id, staff.id, ago(340 - i * 30), manager.id, ago(180), ago(330 - i * 30)]);
  }
  return { ...org, id, item, sale, active, disabled, published, service };
}

async function meetingFixture(pool:Pool,kind:'S1'|'E1'|'G'|'EARLY',slotMinutes=200) {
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
  const published: RealtimeEventRecord[] = [];
  return {...org,id,published,
    active:new OutcomeService(pool, true,repo,service,{publish:(event)=>published.push(event)}),
    service,disabled:new OutcomeService(pool, false,repo,service)};
}

async function expectRequest(pool: Pool, staff: { organizationId: string; id: string }, id: string, subject: string) {
  const repo = new PostgresNotificationRepository(pool);
  const viewer = { organizationId: staff.organizationId, userId: staff.id };
  const { items } = await repo.list(viewer, { limit: 10, cursor: null });
  const requests = items.filter(row => row.entityId === id && row.kind === 'job.outcome_review_requested');
  expect(requests).toHaveLength(1);
  const message = presentNotification(requests[0]!);
  expect(message.title).toBe(subject + ' sonucunuz bekleniyor');
  expect(message.body).toContain(subject.toLocaleLowerCase('tr-TR'));
  expect(buildPushPayload(message)).toMatchObject({ url: '/jobs/' + id, title: message.title, body: message.body });
  const read = await repo.markRead(viewer, message.id);
  expect(presentNotification(read!)).toMatchObject({ title: message.title, body: message.body });
}

const notificationCounts = async (pool: Pool, jobId: string) => {
  const rows = (await pool.query('SELECT kind, recipient_user_id FROM in_app_notifications WHERE entity_id=$1', [jobId])).rows;
  return rows.map((row) => ({ kind: row.kind, recipient: row.recipient_user_id })).sort((a, b) => a.kind.localeCompare(b.kind));
};
const eventCounts = async (pool: Pool, jobId: string) => {
  const rows = (await pool.query(`SELECT event_type, resource_keys FROM realtime_events WHERE entity_id=$1 ORDER BY id`, [jobId])).rows;
  return rows.map((row) => ({ eventType: row.event_type, resourceKeys: row.resource_keys }));
};

describe.skipIf(!process.env.TEST_DATABASE_URL)('Outcome review continuity / real PostgreSQL', () => {
  it('V3-FIX-01: a result request reaches the assignee once, with the accepted realtime key, and replays silently', async () => {
    await withPmSchema('oc_fix01', async (pool) => {
      const { id, staff, manager, otherStaff, organizationId, active, published, service } = await deliveryFixture(pool);
      const before = await active.read(manager, id);
      expect(before.actions).toEqual(['REQUEST']);
      expect(await notificationCounts(pool, id)).toEqual([]);

      const requestCommand = command(before, 'REQUEST', { reason: 'Please report the delivery result.' });
      const receipt = await active.execute(manager, id, requestCommand);
      expect(receipt.phase).toBe('AWAITING_STAFF');
      await expectRequest(pool, staff, id, 'Teslimat');
      expect(published).toHaveLength(1);
      expect(published[0].type).toBe('job.updated');
      expect(published[0].audience.userIds).toContain(staff.id);
      expect(published[0].audience.userIds).not.toContain(otherStaff.id);
      expect(published[0].resourceKeys).toContain('outcome-reviews');
      expect(published[0].resourceKeys).toContain(`job-detail:${id}`);
      expect(published[0].resourceKeys).toContain('notifications');
      expect(await notificationCounts(pool, id)).toEqual([{ kind: 'job.outcome_review_requested', recipient: staff.id }]);

      const readBack = await active.read(staff, id);
      expect(readBack.actions).toContain('APPLY');
      expect(readBack.actions).toContain('REPORT_NOT_DELIVERED');
      expect(readBack.actions).not.toContain('WITHDRAW');
      expect((await active.pending(staff, '0')).items.map((item) => item.id)).toContain(id);
      expect((await active.pending(otherStaff, '0')).items).toEqual([]);
      expect((await active.pending({ ...manager, organizationId: randomUUID() }, '0')).items).toEqual([]);
      expect((await pool.query('SELECT status,delivery_evidence FROM job_cards WHERE id=$1', [id])).rows[0])
        .toEqual({ status: 'NEW', delivery_evidence: null });

      // Same successful request replayed: no second notification, event or activity.
      expect(await active.execute(manager, id, requestCommand)).toEqual(receipt);
      expect(await notificationCounts(pool, id)).toHaveLength(1);
      expect(await eventCounts(pool, id)).toHaveLength(1);
      expect((await pool.query(`SELECT count(*)::int AS n FROM job_card_activity_logs
        WHERE job_card_id=$1 AND event_type='JOB_OUTCOME_REVIEW_REQUESTED'`, [id])).rows[0].n).toBe(1);
      expect((await service.detail(manager, id)).status).toBe('NEW');
    });
  });

  it('distinguishes a current PATCH blocked by review from a stale version, then allows transfer after RETURN', async () => {
    await withPmSchema('oc_patch', async (pool) => {
      const { id, staff, manager, otherStaff, active, service } = await deliveryFixture(pool);
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      await active.execute(staff, id, command(await active.read(staff, id), 'REPORT_NOT_DELIVERED'));
      const view = await active.read(manager, id);
      const start = ago(-90);
      start.setUTCSeconds(0, 0);
      const change = (expectedVersion: number, transfer: boolean) => callJobRoute(manager, {
        method: 'PATCH', url: '/api/job-cards/' + id,
        payload: {
          expectedVersion, scheduledAt: start.toISOString(),
          scheduledEndsAt: new Date(start.getTime() + 1_800_000).toISOString(),
          ...(transfer ? { assignedTo: otherStaff.id } : {}),
        },
      }, service, { pool, outcomes: active });
      const stale = await change(view.jobVersion + 1, true);
      expect(stale.statusCode).toBe(409);
      expect(stale.json().details?.reason).not.toBe('OUTCOME_REVIEW_OPEN');
      for (const transfer of [false, true]) {
        const blocked = await change(view.jobVersion, transfer);
        expect(blocked.statusCode).toBe(409);
        expect(blocked.json()).toMatchObject({ code: 'VERSION_CONFLICT', details: { reason: 'OUTCOME_REVIEW_OPEN' } });
      }
      await active.execute(manager, id, command(view, 'RETURN'));
      expect((await change(view.jobVersion, true)).statusCode).toBe(200);
      await expect(active.read(staff, id)).rejects.toMatchObject({ statusCode: 403 });
      expect((await active.read(otherStaff, id)).reason).toBeNull();
    });
  });

  it('V3-FIX-02: a negative delivery answer stays a manager decision, then closes on RETURN', async () => {
    await withPmSchema('oc_fix02', async (pool) => {
      const { id, staff, manager, admin, otherStaff, organizationId, active, disabled, published } = await deliveryFixture(pool);
      const request = await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      const staffView = await active.read(staff, id);
      const explanation = 'Ten of ten were ordered; only six were actually delivered. Four remain unconfirmed.';
      const negative = command(staffView, 'REPORT_NOT_DELIVERED', { reason: explanation });
      const receipt = await active.execute(staff, id, negative);
      expect(receipt.phase).toBe('AWAITING_MANAGER');
      expect(receipt.jobVersion).toBe(request.jobVersion);

      const stored = (await pool.query(`SELECT phase,closed_at,version FROM job_outcome_reviews WHERE job_card_id=$1`, [id])).rows[0];
      expect(stored.phase).toBe('AWAITING_MANAGER');
      expect(stored.closed_at).toBeNull();
      const job = (await pool.query(`SELECT status,delivery_evidence,started_at,staff_completed_at
        FROM job_cards WHERE id=$1`, [id])).rows[0];
      expect(job).toEqual({ status: 'NEW', delivery_evidence: null, started_at: null, staff_completed_at: null });
      expect((await pool.query(`SELECT reason,action,actual_at FROM job_outcome_events WHERE job_card_id=$1 ORDER BY event_no`, [id])).rows.at(-1))
        .toMatchObject({ reason: explanation, action: 'REPORT_NOT_DELIVERED', actual_at: null });
      expect((await pool.query('SELECT count(*)::int AS n FROM job_outcome_delivery_lines', [])).rows[0].n).toBe(0);

      expect(await notificationCounts(pool, id)).toEqual(expect.arrayContaining([
        { kind: 'job.outcome_review_requested', recipient: staff.id },
        { kind: 'job.outcome_review_answered', recipient: manager.id },
        { kind: 'job.outcome_review_answered', recipient: admin.id },
      ]));
      expect((await active.pending(manager, '0')).items).toEqual([{ id, title: expect.any(String), phase: 'AWAITING_MANAGER' }]);
      const managerView = await active.read(manager, id);
      expect(managerView.responseAt).toBeTruthy();
      expect(managerView.lastAction).toBe('REPORT_NOT_DELIVERED');
      expect(managerView.phase).toBe('AWAITING_MANAGER');
      // Delivery CONFIRM may only ask again; it never approves a negative report.
      expect(managerView.actions).toContain('CONFIRM');
      expect(managerView.actions).toContain('RETURN');

      // Other tenant / unassigned staff cannot read or answer.
      await expect(active.read(otherStaff, id)).rejects.toMatchObject({ statusCode: 403 });
      await expect(active.execute(otherStaff, id, negative)).rejects.toMatchObject({ statusCode: 403 });
      await expect(active.execute({ ...manager, organizationId: randomUUID() }, id, negative)).rejects.toMatchObject({ statusCode: 403 });

      // An exact replay produces the same receipt and no extra side effect.
      expect(await active.execute(staff, id, negative)).toEqual(receipt);
      expect(await notificationCounts(pool, id)).toHaveLength(3);
      expect((await pool.query('SELECT count(*)::int AS n FROM job_outcome_events WHERE job_card_id=$1', [id])).rows[0].n).toBe(2);

      // The manager closes the decision. History remains; the queue does not.
      await active.execute(manager, id, command(await active.read(manager, id), 'RETURN',
        { reason: 'Reviewed. The card stays open for a new plan.' }));
      expect((await active.pending(manager, '0')).items).toEqual([]);
      expect((await pool.query(`SELECT phase FROM job_outcome_reviews WHERE job_card_id=$1`, [id])).rows[0].phase).toBe('RETURNED');
      expect((await pool.query(`SELECT action,reason FROM job_outcome_events WHERE job_card_id=$1 ORDER BY event_no`, [id])).rows)
        .toMatchObject([{ action: 'REQUEST' }, { action: 'REPORT_NOT_DELIVERED', reason: explanation }, { action: 'RETURN' }]);
      expect(published.length).toBeGreaterThanOrEqual(3);
    });
  });

  it('V3-FIX-02: a negative meeting answer never opens the positive CONFIRM decision', async () => {
    await withPmSchema('oc_meeting', async (pool) => {
      for (const kind of ['S1', 'E1'] as const) {
        const { id, staff, manager, active } = await meetingFixture(pool, kind);
        await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
        await expectRequest(pool, staff, id, 'Görüşme');
        const staffView = await active.read(staff, id);
        expect(staffView.actions).toContain('REPORT_NOT_DELIVERED');
        await active.execute(staff, id, command(staffView, 'REPORT_NOT_DELIVERED',
          { reason: 'The meeting did not take place and I cannot verify it.' }));
        const managerView = await active.read(manager, id);
        expect(managerView.phase).toBe('AWAITING_MANAGER');
        expect(managerView.actions).not.toContain('CONFIRM');
        expect(managerView.actions).toContain('RETURN');
        expect(managerView.lastAction).toBe('REPORT_NOT_DELIVERED');
        expect((await pool.query('SELECT status,started_at FROM job_cards WHERE id=$1', [id])).rows[0])
          .toEqual({ status: 'NEW', started_at: null });
        await expect(active.execute(manager, id, command(managerView, 'CONFIRM', { plan: 'RELEASE' })))
          .rejects.toMatchObject({ statusCode: 409 });
      }
    });
  });

  it('keeps one manager decision after withdrawal, replays silently and allows a corrected response', async () => {
    await withPmSchema('withdraw_negative', async (pool) => {
      const { id, staff, manager, otherStaff, active, disabled, published } = await deliveryFixture(pool);
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      await active.execute(staff, id, command(await active.read(staff, id), 'REPORT_NOT_DELIVERED', { reason: 'Uncertain' }));
      const before = await active.read(manager, id);
      const withdraw = command(await active.read(staff, id), 'WITHDRAW', { reason: 'Correction needed' });
      await expect(active.execute(otherStaff, id, withdraw)).rejects.toMatchObject({ statusCode: 403 });
      await expect(active.execute(manager, id, withdraw)).rejects.toMatchObject({ statusCode: 409 });
      const receipt = await active.execute(staff, id, withdraw);
      expect(receipt).toMatchObject({ phase: 'AWAITING_MANAGER', reviewId: before.reviewId,
        reviewVersion: before.reviewVersion + 1, jobVersion: before.jobVersion });
      expect(await disabled.execute(staff, id, withdraw)).toEqual(receipt);
      await expect(active.execute(manager, id, command(before, 'RETURN'))).rejects.toMatchObject({ statusCode: 409 });
      expect((await disabled.read(staff, id)).actions).toEqual([]);
      expect((await active.read(staff, id)).actions).toEqual([]);
      const after = await active.read(manager, id);
      expect(after).toMatchObject({ lastAction: 'WITHDRAW', reason: 'Correction needed', responseAt: expect.any(String),
        withdrawnAnswer: { reason: 'Uncertain', recordedAt: expect.any(String) }, actions: ['CONFIRM','RETURN'] });
      expect((await disabled.read(manager, id)).actions).toEqual(['RETURN']);
      expect((await active.pending(manager, '0')).items).toEqual([{ id, title: expect.any(String), phase:'AWAITING_MANAGER', retracted:true }]);
      expect(published).toHaveLength(3);
      expect(await notificationCounts(pool, id)).toHaveLength(5);
      const repo = new PostgresNotificationRepository(pool);
      const viewer = { organizationId: manager.organizationId, userId: manager.id };
      const notices = (await repo.list(viewer, { limit: 10, cursor: null })).items.map(presentNotification);
      expect(notices.map(n => n.title)).toEqual(['Teslimat yanıtı geri çekildi','Teslimat yanıtı geldi']);
      expect(buildPushPayload(notices[0]!)).toMatchObject({ title:'Teslimat yanıtı geri çekildi', url:'/jobs/' + id });
      await repo.markRead(viewer, notices[0]!.id);
      expect((await disabled.pending(manager, '0')).items).toHaveLength(1);
      await active.execute(manager, id, command(after, 'CONFIRM'));
      const newView = await active.read(staff, id);
      expect(newView.phase).toBe('AWAITING_STAFF');
      expect(newView.withdrawnAnswer).toBeUndefined();
      await active.execute(staff, id, command(newView, 'REPORT_NOT_DELIVERED', { reason:'Corrected answer' }));
      await disabled.execute(manager, id, command(await disabled.read(manager, id), 'RETURN'));
      expect(await active.execute(staff, id, withdraw)).toEqual(receipt);
      expect((await active.pending(manager, '0')).items).toEqual([]);
      expect((await pool.query('SELECT action, reason FROM job_outcome_events WHERE job_card_id=$1 ORDER BY event_no', [id])).rows)
        .toMatchObject([{ action: 'REQUEST' }, { action: 'REPORT_NOT_DELIVERED', reason: 'Uncertain' },
          { action: 'WITHDRAW', reason: 'Correction needed' }, { action:'CONFIRM' },
          { action:'REPORT_NOT_DELIVERED', reason:'Corrected answer' }, { action:'RETURN' }]);
      expect((await pool.query('SELECT status,started_at FROM job_cards WHERE id=$1',[id])).rows)
        .toEqual([{status:'NEW',started_at:null}]);
    });
  });

  it('keeps a negative meeting retraction visible even without prerequisites and never confirms it', async () => {
    await withPmSchema('withdraw_meeting', async pool => {
      const { id, staff, manager, active, disabled } = await meetingFixture(pool, 'S1');
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      await active.execute(staff, id, command(await active.read(staff, id), 'REPORT_NOT_DELIVERED'));
      const withdraw = command(await disabled.read(staff, id), 'WITHDRAW');
      await disabled.execute(staff, id, withdraw);
      const pending = await active.read(manager, id);
      expect(pending.actions).toEqual(['RETURN']);
      await expect(active.execute(manager, id, command(pending, 'CONFIRM'))).rejects.toMatchObject({statusCode:409});
      expect((await disabled.pending(manager, '0')).items).toHaveLength(1);
      await disabled.execute(manager, id, command(pending, 'RETURN'));
      expect((await active.pending(manager, '0')).items).toHaveLength(0);
      expect((await active.read(manager, id)).actions).toContain('REQUEST');
    });
  });

  it('rolls back a late retraction failure and serializes competing decisions with no duplicate event', async () => {
    await withPmSchema('withdraw_race', async pool => {
      const { id, staff, manager, admin, active, service, published, otherStaff } = await deliveryFixture(pool);
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      await active.execute(staff, id, command(await active.read(staff, id), 'REPORT_NOT_DELIVERED'));
      const retract = command(await active.read(staff, id), 'WITHDRAW');
      await pool.query(`CREATE FUNCTION reject_withdraw() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'test late withdrawal rollback'; END $$;
        CREATE CONSTRAINT TRIGGER reject_withdraw AFTER INSERT ON job_outcome_events
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_withdraw()`);
      await expect(active.execute(staff, id, retract)).rejects.toThrow('test late withdrawal rollback');
      expect((await active.read(manager, id)).lastAction).toBe('REPORT_NOT_DELIVERED');
      expect(await notificationCounts(pool, id)).toHaveLength(3);
      expect(await eventCounts(pool, id)).toHaveLength(2);
      expect(published).toHaveLength(2);
      await pool.query('DROP TRIGGER reject_withdraw ON job_outcome_events');
      const [a,b] = await Promise.all([active.execute(staff, id, retract), active.execute(staff, id, retract)]);
      expect(a).toEqual(b);
      const view = await active.read(manager, id);
      expect(view.reviewVersion).toBe(3);
      const at = ago(-90);
      at.setUTCSeconds(0,0);
      const patch = await callJobRoute(manager, { method:'PATCH', url:'/api/job-cards/' + id, payload:{
        expectedVersion:view.jobVersion, assignedTo:otherStaff.id, scheduledAt:at.toISOString(),
        scheduledEndsAt:new Date(+at + 1800000).toISOString(),
      } }, service, {pool, outcomes:active});
      expect(patch.statusCode).toBe(409);
      expect(patch.json().details.reason).toBe('OUTCOME_REVIEW_OPEN');
      const decision = command(view, 'RETURN');
      await pool.query("UPDATE users SET role='STAFF' WHERE id=$1",[manager.id]);
      await expect(active.execute(manager, id, decision)).rejects.toMatchObject({statusCode:403});
      await pool.query("UPDATE users SET role='MANAGER' WHERE id=$1",[manager.id]);
      const results = await Promise.allSettled([active.execute(manager, id, decision),
        active.execute(admin, id, command(view,'RETURN'))]);
      expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
      expect(results.filter(r=>r.status==='rejected')).toMatchObject([{reason:{statusCode:409}}]);
      expect((await active.pending(admin,'0')).items).toEqual([]);
      expect(await notificationCounts(pool,id)).toHaveLength(5);
      expect(await eventCounts(pool,id)).toHaveLength(4);
      expect(published).toHaveLength(4);
      expect((await pool.query('SELECT action FROM job_outcome_events WHERE job_card_id=$1 ORDER BY event_no',[id])).rows
        .map(row=>row.action)).toEqual(['REQUEST','REPORT_NOT_DELIVERED','WITHDRAW','RETURN']);
    });
  });

  it.each([false,true])('returns a disabled follow-up withdrawal to management (prior withdrawal %s)', async first => {
    await withPmSchema('withdraw_followup', async pool => {
      const { id, staff, otherStaff, manager, active, disabled, published } = await deliveryFixture(pool);
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      await active.execute(staff,id,command(await active.read(staff,id),'REPORT_NOT_DELIVERED',
        {reason:'First report',deliveryResult:'UNKNOWN'}));
      if (first) await active.execute(staff,id,command(await active.read(staff,id),'WITHDRAW'));
      for (let cycle=0;cycle<2;cycle++) {
        await active.execute(manager,id,command(await active.read(manager,id),'CONFIRM'));
        const old = await active.read(manager,id);
        const view = await disabled.read(staff,id);
        expect(view).toMatchObject({actions:['WITHDRAW'],withdrawalKeepsReview:true});
        const request = command(view,'WITHDRAW');
        await expect(disabled.execute(otherStaff,id,request)).rejects.toMatchObject({statusCode:403});
        if (cycle===0) {
          const notifications = await notificationCounts(pool,id);
          const before = await eventCounts(pool,id);
          const count = published.length;
          await pool.query(`CREATE FUNCTION reject_followup() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN RAISE EXCEPTION 'late followup error'; END $$;
            CREATE CONSTRAINT TRIGGER reject_followup AFTER INSERT ON job_outcome_events
              DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_followup()`);
          await expect(disabled.execute(staff,id,request)).rejects.toThrow('late followup error');
          expect(await notificationCounts(pool,id)).toEqual(notifications);
          expect(await eventCounts(pool,id)).toEqual(before);
          expect(published).toHaveLength(count);
          await pool.query('DROP TRIGGER reject_followup ON job_outcome_events');
        }
        const [a,b] = await Promise.all([disabled.execute(staff,id,request),disabled.execute(staff,id,request)]);
        expect(a).toEqual(b);
        expect(a).toMatchObject({phase:'AWAITING_MANAGER',reviewId:old.reviewId,reviewVersion:old.reviewVersion+1});
        expect(await active.execute(staff,id,request)).toEqual(a);
        await expect(active.execute(manager,id,command(old,'RETURN'))).rejects.toMatchObject({statusCode:409});
        expect((await disabled.read(staff,id)).actions).toEqual([]);
        expect(await disabled.read(manager,id)).toMatchObject({actions:['RETURN'],
          withdrawnAnswer:{reason:'First report',deliveryResult:'UNKNOWN'}});
        expect((await disabled.pending(manager,'0')).items).toHaveLength(1);
      }
      await disabled.execute(manager,id,command(await disabled.read(manager,id),'RETURN'));
      expect((await active.pending(manager,'0')).items).toHaveLength(0);
    });
  });

  it('preserves the disabled escape from an unanswered first request', async () => {
    await withPmSchema('withdraw_first', async pool => {
      const { id, staff, manager, active, disabled } = await deliveryFixture(pool);
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const view = await disabled.read(staff,id);
      expect(view.withdrawalKeepsReview).toBeUndefined();
      expect(await disabled.execute(staff,id,command(view,'WITHDRAW'))).toMatchObject({phase:'WITHDRAWN'});
      expect((await active.pending(manager,'0')).items).toHaveLength(0);
    });
  });

  it.each([
    ['PARTIAL',true,'BLOCK'], ['PARTIAL',false,'BLOCK'], ['UNKNOWN',false,'CONFIRM'],
    ['PARTIAL',true,'CORRECTED'],
    [undefined,true,'CONFIRM'], ['ZERO',true,'CONFIRM'], ['ZERO',false,'NORMAL'],
  ] as const)('applies SALE-003 to %s with withdrawal %s (%s)',async (result,withdraw,scenario) => {
    const rule=scenario==='CORRECTED'?'BLOCK':scenario;
    await withPmSchema('sale_outcome', async pool => {
      const { id, sale, staff, otherStaff, products, manager, active } = await deliveryFixture(pool);
      const {service} = buildPmService(pool,{now:new Date()},{assignmentWindowEnabled:true,saleDeliveryAttemptsEnabled:true});
      await active.execute(manager,id,command(await active.read(manager,id),'REQUEST'));
      const view=await active.read(staff,id);
      await expect(active.execute(staff,id,command(view,'REPORT_NOT_DELIVERED',{deliveryResult:'FULL'})))
        .rejects.toMatchObject({statusCode:400});
      await active.execute(staff,id,command(view,'REPORT_NOT_DELIVERED',result?{deliveryResult:result}:{}));
      if(withdraw) await active.execute(staff,id,command(await active.read(staff,id),'WITHDRAW'));
      if(scenario==='CORRECTED') {
        await active.execute(manager,id,command(await active.read(manager,id),'CONFIRM'));
        await active.execute(staff,id,command(await active.read(staff,id),'REPORT_NOT_DELIVERED',{deliveryResult:'ZERO'}));
      }
      const m=await active.read(manager,id);
      await active.execute(manager,id,command(m,'RETURN'));
      const last=await service.cancel(manager,id,{clientActionId:randomUUID(),expectedVersion:m.jobVersion,cancelReason:'Retry'});
      const continuity=await service.getSaleDeliveryContinuity(manager,sale);
      expect(continuity).toMatchObject({evidenceClass:'NONE',confirmationRequired:rule==='CONFIRM',
        availableAction:rule==='BLOCK'?'NONE':'OPEN_REPLACEMENT',reconciliationRequired:rule==='BLOCK'});
      const at=ago(-90);
      at.setUTCSeconds(0,0);
      const payload={expectedVersion:continuity.saleVersion,previousDeliveryId:id,expectedPreviousVersion:last.version,
        reason:'Retry',delivery:{assignedTo:otherStaff.id,scheduledAt:at.toISOString(),deliveryPurpose:'SALE',
          items:[{productId:products[0],quantity:1}]}};
      const retry=(confirmed:boolean)=>callJobRoute(manager,{method:'POST',url:'/api/job-cards/'+sale+'/delivery-attempts',
        payload:{...payload,clientActionId:randomUUID(),...(confirmed?{notDeliveredConfirmed:true}:{})}},service,{pool,outcomes:active});
      const initial=await retry(false);
      if(rule==='NORMAL') {
        const successor=initial.json().deliveryId;
        const next=await active.read(otherStaff,successor);
        // SALE-003 replacement does not enable exceptional V3 completion.
        expect(next.actions).not.toContain('RESULT_REPORTED');
        expect(next.actions).not.toContain('APPLY');
        await expect(active.execute(otherStaff,successor,command(next,'RESULT_REPORTED'))).rejects.toMatchObject({statusCode:409});
      }
      expect(initial.statusCode).toBe(rule==='NORMAL'?201:409);
      if(rule==='BLOCK') {
        expect((await retry(true)).json().code).toBe('SALE_DELIVERY_RECONCILIATION_REQUIRED');
      } else if(rule==='CONFIRM') {
        expect(initial.json().code).toBe('SALE_DELIVERY_CONFIRMATION_REQUIRED');
        expect((await retry(true)).statusCode).toBe(201);
      }
      expect((await pool.query('SELECT delivery_evidence FROM job_cards WHERE id=$1',[id])).rows[0].delivery_evidence).toBeNull();
    });
  });

  it('keeps CONFIRM valid on a positive declaration after the new negative path', async () => {
    await withPmSchema('oc_positive', async (pool) => {
      const { id, staff, manager, active } = await meetingFixture(pool, 'E1');
      await active.execute(manager, id, command(await active.read(manager, id), 'REQUEST'));
      const view = await active.read(staff, id);
      await active.execute(staff, id, { ...command(view, 'DECLARE'), meetingAt: ago(80).toISOString(),
        channel: 'IN_PERSON', contact: 'Customer' });
      const managerView = await active.read(manager, id);
      expect(managerView.lastAction).toBe('DECLARE');
      expect(managerView.actions).toContain('CONFIRM');
      expect(managerView.actions).toContain('RETURN');
      // The staff member can still retract their own declaration.
      expect((await active.read(staff, id)).actions).toContain('WITHDRAW');
    });
  });
});
