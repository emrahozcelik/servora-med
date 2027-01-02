// Three compiled server entries, one disposable PG17 database.
import { PostgresOperatorRepository } from '../../server/dist/modules/operator/repository.js';
import { hashPassword } from '../../server/dist/modules/auth/crypto.js';
import { assertCoreBridgeReady } from '../../server/dist/modules/installation-modules/core-bridge.js';
import { EngAdmission, readEngDecision } from '../../server/dist/modules/installation-modules/eng-rollout.js';
import { JobCardService } from '../../server/dist/modules/job-cards/service.js';
import { PostgresJobCardRepository } from '../../server/dist/modules/job-cards/repository.js';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preview } from 'vite';
import { launchBrowser } from './eng-accept-browser.mjs';
import { assertRestoredMeetingHistory } from '../../server/dist/modules/job-cards/meeting-history-restore.js';
import { assertRestoredVisitCycles } from '../../server/dist/modules/job-cards/visit-cycle.js';
import { checkLedgerAccess } from './eng-accept-access.mjs';
const env = process.env;
const uri = new URL(env.TEST_DATABASE_URL);
assert.equal(env.NODE_ENV, 'test');
assert.equal(uri.href, env.DATABASE_URL);
assert.equal(uri.host, '127.0.0.1:55419');
assert.equal(uri.username, 'eng_runtime');
assert.equal(uri.pathname, '/servora_med_test_eng_accept856');
assert(!uri.search && !uri.hash && uri.password);
assert.match(env.FAIL_RECEIPT_ID, /^[a-f0-9-]{36}$/);
const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const { Pool, Client } = requireServer('pg');
const db = new Pool({ connectionString: uri.href });
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const seed = JSON.parse(await readFile(env.SEED_FILE, 'utf8'));
const org = seed.organizationId;
const normal = 'http://127.0.0.1:55411';
const baseURL = 'http://127.0.0.1:55412';
const cards = '/api/job-cards/';
const target = 'http://127.0.0.1:55414';
const paused = 'http://127.0.0.1:55415';
let web, pausedWeb, browser;

async function login(email, role, id) {
  const context = await browser.newContext({baseURL, locale:'tr-TR', timezoneId:'Europe/Istanbul', serviceWorkers:'block'});
  const page = await context.newPage();
  page.setDefaultTimeout(18000);
  await page.goto('/');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(env.F4_SEED_PASSWORD);
  const loginResult = page.waitForResponse(r => r.url().endsWith('/api/auth/login'));
  await page.getByRole('button', {name:'Giriş yap',exact:true}).click();
  assert.equal((await loginResult).status(),200);
  await page.locator('input[type=password]').waitFor({state:'detached'});
  const me = (await (await context.request.get('/api/auth/me')).json()).user;
  assert.equal(me.role, role);
  assert.equal(me.id, id);
  return {page, id, request:context.request};
}

async function send(actor, method, path, data, status=200) {
  const res = await actor.request[method](path, {data});
  const result = await res.json();
  if (res.status() !== status) {
    console.error(method, path.split('/').at(-1), res.status(), result.code, result.error, result.details?.reason);
    assert.equal(res.status(), status);
  }
  return result;
}
const get = (actor,path) => send(actor,'get',path);
const action = (version,extra={}) => ({clientActionId:uuid(),expectedVersion:version,...extra});
const v2 = '?meetingContractVersion=2';
const patch = v2 + '&meetingWriteCapability=true';
const tables = ['job_cards','processed_actions','job_card_meeting_details','job_card_activity_logs',
  'job_card_schedule_revisions','job_card_assignment_offers','visit_cycles','visit_cycle_members',
  'job_card_lifecycle_intents','job_card_meeting_submissions','job_card_meeting_submission_resolutions',
  'draft_time_preferences','submission_preference_manifest','job_card_sale_items','job_card_sale_details','job_card_delivery_items','job_card_notes','job_card_change_requests','job_card_overdue_incidents',
  'job_card_lateness_alert_deliveries','job_card_accountability_facts','job_card_overdue_notification_deliveries',
  'calendar_reminders','realtime_events','in_app_notifications','audit_events','submission_schema_retries'];
const snapshot = async (pool=db, excludedIntents=[]) => (await pool.query('SELECT ' + tables.map(t =>
  '(SELECT encode(sha256(convert_to(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text,\'UTF8\')),\'hex\') FROM '+t+' r'
  +(t==='job_card_lifecycle_intents'?' WHERE NOT (id=ANY($1::uuid[]))':'')+') AS '+t).join(','),[excludedIntents])).rows;
async function replay(call, expected) {
  const before = await snapshot();
  assert.deepEqual(await call(),expected);
  assert.deepEqual(await snapshot(),before);
}

async function run() {
  await checkLedgerAccess(db,env.FAIL_RECEIPT_ID);
  web = await preview({configFile:false,envDir:false,preview:{host:'127.0.0.1',port:55412,strictPort:true,
    proxy:{'/api':{target,changeOrigin:true}}}});
  browser = await launchBrowser();
  const email = 'rollout@f4.synthetic';
  const password = env.F4_SEED_PASSWORD;
  await new PostgresOperatorRepository(db).grantOperator({email,name:'Rollout',
    passwordHash:await hashPassword(password),now:new Date()});
  const operator = await browser.newContext({extraHTTPHeaders:{origin:baseURL}});
  await send(operator,'post',target+'/api/operator/login',{email,password});
  const control = '/api/operator/eng-rollout';
  let decision = await get(operator,target+control);
  assert.deepEqual(decision,{version:0,enabled:false});
  async function writing(enabled) {
    const expectedVersion = decision.version;
    decision = await send(operator,'put',target+control,{expectedVersion,enabled});
    assert.deepEqual(decision,{enabled,version:expectedVersion+1});
    assert.deepEqual(await get(operator,paused+control),decision);
  }
  const second = uuid();
  const secondMail = 'reviewer-' + second + '@f4.synthetic';
  await rows(`INSERT INTO users(id,organization_id,name,email,password_hash,role,must_change_password,is_active)
    SELECT $1,organization_id,'F4 Second Manager',$2,password_hash,role,false,true FROM users
    WHERE id=$3 AND organization_id=$4 AND role='MANAGER'`,[second,secondMail,seed.users.manager.id,org]);
  const manager = await login(seed.users.manager.email,'MANAGER',seed.users.manager.id);
  const other = await login(secondMail,'MANAGER',second);
  const staff = await login(seed.users.staffA.email,'STAFF',seed.users.staffA.id);
  console.log('Three authenticated accounts, two distinct managers');
  async function start(worker, title) {
    const customerId = uuid();
    await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
      VALUES ($1,$2,$3,'clinic','active',$4)`,[customerId,org,title,worker.id]);
    const scheduledAt = new Date(Math.floor(Date.now()/60000)*60000+600000).toISOString();
    let id, version;
    {
      const url = cards+'customers/'+customerId+'/routine-start';
      const review = await get(manager,url);
      assert.equal(review.routineStartVersion,2);
      assert.equal((await manager.request.get(normal+url)).status(),404);
      const data = {commandVersion:2,clientActionId:uuid(),reviewId:review.reviewId,purpose:title,
        assignedTo:worker.id,scheduledAt};
      await writing(false);
      assert.equal((await get(manager,paused+url)).routineStartVersion,undefined);
      const before = await snapshot();
      const {commandVersion,...legacy} = data;
      const old = await send(manager,'post',paused+url,{...legacy,confirmIndependent:true,reason:'Bağımsız kapsam'},409);
      assert.equal(old.details.reason,'ROUTINE_START_PAUSED');
      const blocked = await send(manager,'post',paused+url,data,409);
      assert.deepEqual(await snapshot(),before);
      assert.equal(blocked.details.reason,'ROUTINE_START_PAUSED');
      const create = () => send(manager,'post',url,data);
      await writing(true);
      const root = await create();
      await replay(create,root);
      await writing(false);
      await replay(() => send(manager,'post',paused+url,data),root);
      const history = cards+'customers/'+customerId+'/visit-history';
      assert.equal((await manager.request.get(normal+history)).status(),404);
      assert.deepEqual(await get(manager,paused+history),await get(manager,history));
      await writing(true);
      const actor = {id:manager.id,organizationId:org,role:'MANAGER'};
      const stale = new JobCardService(new PostgresJobCardRepository(db,'ledger'));
      await rows("UPDATE users SET role='STAFF' WHERE id=$1",[manager.id]);
      try {
        await assert.rejects(stale.reviewRoutineStart(actor,customerId),{statusCode:403});
        await assert.rejects(stale.startIndependentRoutine(actor,customerId,data,true),{statusCode:403});
      } finally { await rows("UPDATE users SET role='MANAGER' WHERE id=$1",[manager.id]); }
      id = root.jobCardId;
      const card = await get(worker,cards+id);
      version = (await send(worker,'post',cards+id+'/accept',action(card.version))).version;
    }
    const path = cards+id+'/';
    const started = await send(worker,'post',path+'start',action(version));
    return {worker,id,path,version:started.version,details:path+'meeting-details',customerId};
  }
  await send(manager,'get',target+control,undefined,401);
  const admin = await login(seed.users.admin.email,'ADMIN',seed.users.admin.id);
  async function checkWeekly(periodStart) {
    const report = await send(staff,'post',cards+'weekly-reports',{clientActionId:uuid(),periodStart},201);
    await send(manager,'post',paused+cards+'weekly-reports/bulk-request',{
      clientActionId:uuid(),periodStart,staffUserIds:[staff.id,seed.users.staffB.id]},201);
    const path = cards+report.jobCardId+'/weekly-report/';
    const preview = await get(admin,path+'removal-preview');
    await send(admin,'post',path+'remove',action(preview.expectedVersion,{
      expectedReportVersion:preview.expectedReportVersion,reason:'Test raporu kaldırıldı.'}));
    console.log('Weekly create, bulk and remove',decision);
  }
  await checkWeekly('2026-12-07');
  // Start with no operator state. Neither classic path may leave evidence
  // that prevents a preparation build from serving this installation.
  const future = days => new Date(Date.now()+days*86400000).toISOString().slice(0,10)+'T10:00:00.000Z';
  async function syntheticWorker(name) {
    const id = uuid(), mail = id+'@f4.synthetic';
    await rows(`INSERT INTO users(id,organization_id,name,email,password_hash,role,must_change_password,is_active)
      SELECT $1,organization_id,$4,$2,password_hash,role,false,true FROM users WHERE id=$3`,
    [id,mail,staff.id,name]);
    return login(mail,'STAFF',id);
  }
  for (const paired of [false,true]) {
    const worker = await syntheticWorker('Classic Staff');
    const id = worker.id, customerId = uuid(), contact = uuid();
    await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
      VALUES ($1,$2,'Classic clinic','clinic','active',$3)`,[customerId,org,id]);
    await rows(`INSERT INTO contacts(id,organization_id,customer_id,name,title)
      VALUES ($1,$2,$3,'Klinik yetkilisi','Dr.')`,[contact,org,customerId]);
    const create = (engagementKind,scheduledAt) => send(worker,'post',cards,{clientActionId:uuid(),
      type:'SALES_MEETING',assignedTo:id,title:'Klinik ziyareti',customerId,contactId:contact,
      engagementKind,scheduledAt},201);
    const visit = await create('CUSTOMER_VISIT',new Date(Math.floor(Date.now()/60000)*60000+600000).toISOString());
    const path = cards+visit.id+'/';
    const cap = '?includeSaleCapability=true';
    const started = await send(worker,'post',path+'start',action(visit.version));
    const met = await send(worker,'patch',path+'meeting-details'+cap,action(started.version,{metContactId:contact}));
    const [{productId}] = await rows(`SELECT id AS "productId" FROM products WHERE organization_id=$1 AND sku='F4-001'`,[org]);
    const items = [{productId,quantity:2}];
    const at = new Date().toISOString();
    const sale = paired && await send(worker,'post',path+'sales'+cap,{clientActionId:uuid(),
      expectedSourceVersion:met.jobCardVersion,title:'Klinik seti',soldAt:at,saleContactId:contact,items},201);
    const details = await send(worker,'patch',path+'meeting-details'+cap,action(met.jobCardVersion,{
      meetingAt:at,outcome:'FOLLOW_UP_REQUIRED',unsuccessfulReason:'REQUESTED_LATER',
      meetingSummary:'Klinik için takip planlandı.',nextFollowUpAt:null}));
    const submit = action(details.jobCardVersion,{note:'Görüşme tamamlandı.',
      ...(paired && {expectedSaleVersion:sale.version})});
    const sent = await send(worker,'post',path+'submit-for-approval'+cap,submit);
    assert.equal(sent.status,'WAITING_APPROVAL');
    const approval = action(sent.version,{note:'Kontrol edildi.',...(paired && {
      expectedSaleVersion:sale.version+1,delivery:{scheduledAt:future(35),assignedTo:id,items}})});
    const finish = () => send(manager,'post',paused+path+'approve'+cap,approval);
    const done = await finish();
    assert.equal(done.status,'COMPLETED');
    if (paired) assert.equal(done.linkedSaleJobCardId,sale.jobCardId);
    await replay(finish,done);
    await send(manager,'post',path+'follow-ups',{clientActionId:uuid(),type:'SALES_MEETING',
      title:'Yeni kontrol',followUpInstructions:'Durumu teyit edin.',scheduledAt:future(42),
      assignedTo:id,engagementKind:'FOLLOW_UP'},201);
    await create('TRAINING',future(43));
    await create('PRODUCT_DEMO',future(44));
    assert.deepEqual(await rows('SELECT 1 FROM visit_origin_evidence'),[]);
    assert.deepEqual(await rows('SELECT 1 FROM job_card_meeting_submissions'),[]);
    assert.deepEqual(await get(operator,paused+control),decision);
    console.log('Paused V1 submit, approve and replay, paired:',paired,'no ENG origin or submission');
  }
  await assertCoreBridgeReady(db,true,false);
  await assertCoreBridgeReady(db,true,true);
  async function waitForLock(sql, params, message) {
    const deadline = Date.now()+5000;
    while (!(await rows(sql,params)).length) {
      assert(Date.now()<deadline,message);
      await new Promise(resolve=>setTimeout(resolve,25));
    }
  }
  // Hold a Core row so startup has begun but cannot complete its first read.
  // The very first operator write must queue behind startup even with no state row.
  const hold = new Client({connectionString:uri.href});
  await hold.connect();
  try {
    const blockedByHold = async () => waitForLock(
      'SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))',
      [hold.processID],'expected a blocked transaction');
    const exclusiveWaiting = () => waitForLock(`SELECT 1 FROM pg_locks WHERE locktype='advisory'
      AND objid=872014012 AND NOT granted AND mode='ExclusiveLock'`,[],'expected queued rollout');
    const admission = new EngAdmission(db);
    await admission.run(async () => {
      await hold.query('BEGIN');
      await hold.query("SELECT 1 FROM installation_module_state WHERE module_key='OVERVIEW' FOR UPDATE");
      const startup = assertCoreBridgeReady(db,true,true);
      let activate;
      try {
        await blockedByHold();
        activate = writing(true);
        await exclusiveWaiting();
      } finally {
        await hold.query('COMMIT');
        await Promise.all([startup,activate]);
      }
      console.log('First activation waited for startup');
      await send(operator,'put',paused+control,{enabled:false,expectedVersion:0},409);
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        await assert.rejects(admission.check(client),{code:'VERSION_CONFLICT'});
      } finally { await client.query('ROLLBACK'); client.release(); }
    });
    await assertCoreBridgeReady(db,true,true);
    await assert.rejects(assertCoreBridgeReady(db,true,false),/unknown key/);
    const customerId = uuid();
    await rows(`INSERT INTO customers(id,organization_id,name,customer_type,status,assigned_staff_user_id)
      VALUES ($1,$2,'Patch clinic','clinic','active',$3)`,[customerId,org,staff.id]);
    const training = await send(staff,'post',cards,{clientActionId:uuid(),type:'SALES_MEETING',
      assignedTo:staff.id,title:'Klinik eğitimi',customerId,engagementKind:'TRAINING',scheduledAt:future(55)},201);
    const cardPath = cards+training.id;
    const [{id:otherCustomer}] = await rows(`SELECT id FROM customers WHERE organization_id=$1
      AND id<>$2 AND status='active' ORDER BY id LIMIT 1`,[org,customerId]);
    const intact = await snapshot();
    for (const change of [{engagementKind:'PRODUCT_DEMO'},{customerId:otherCustomer}]) {
      const edit = {expectedVersion:training.version,...change};
      await send(manager,'patch',cardPath,edit,400);
      const stalePatch = await send(manager,'patch',normal+cardPath,edit,409);
      assert.equal(stalePatch.code,'VERSION_CONFLICT');
    }
    assert.deepEqual(await snapshot(),intact);
    assert.equal((await get(manager,cardPath)).engagementKind,'TRAINING');
    console.log('Marked and stale unmarked PATCH protected training origin');
    await admission.run(async () => {
      await hold.query('BEGIN');
      await hold.query('SELECT 1 FROM job_cards WHERE id=$1 FOR UPDATE',[training.id]);
      const update = send(manager,'patch',cardPath,{expectedVersion:training.version,title:'Klinik eğitim planı'});
      let pause;
      try {
        await blockedByHold();
        pause = writing(false);
        await exclusiveWaiting();
        assert.equal((await get(operator,paused+control)).enabled,true);
      } finally {
        await hold.query('COMMIT');
        await Promise.all([update,pause]);
      }
      assert.equal((await get(manager,paused+cardPath)).title,'Klinik eğitim planı');
      await hold.query('BEGIN');
      try { await assert.rejects(admission.check(hold),{code:'VERSION_CONFLICT'}); }
      finally { await hold.query('ROLLBACK'); }
    });
  } finally { await hold.end(); }
  console.log('Operator pause waited for actual HTTP PATCH');
  await writing(true);
  console.log('Cross-process activation, stale operator and stale writer rejected');
  await checkWeekly('2026-12-14');
  const job = await start(staff,'İmplant kontrolü');
  const draft = action(job.version,{meetingSummary:'Klinik ziyareti tamamlandı.',meetingAt:new Date().toISOString(),
    draft:{occurrence:'HELD',typedOutcome:'INTERESTED',requestedChannel:'ON_SITE',followUpIntent:'CONFIRM_ROUTINE_PLAN'}});
  const write = () => send(staff,'patch',job.details+patch,draft);
  const saved = await write();
  await replay(write,saved);
  console.log('V2 draft',saved.draftReadiness.cell,saved.jobCardVersion);
  const timing = job.details+'/follow-up-time';
  const previewAt = version => get(staff,timing+'?expectedVersion='+version);
  const initial = await previewAt(saved.jobCardVersion);
  assert.equal(initial.targetDays,14);
  const requested = await send(staff,'post',timing,action(saved.jobCardVersion,{
    contextId:initial.contextId,selectedAt:new Date(Date.parse(initial.scheduledAt)+2*86400000).toISOString(),
    reason:'CUSTOMER_REQUEST'}));
  assert.equal(requested.preference.reason,'CUSTOMER_REQUEST');
  assert(!(await get(staff,job.details+v2)).declaration.customerConfirmedAt);
  const beforeFixed = await previewAt(requested.jobCardVersion);
  assert.notEqual(beforeFixed.contextId,initial.contextId);
  assert.deepEqual(beforeFixed.lastPreference,requested.preference);
  const fixed = await send(staff,'patch',job.details+patch,action(requested.jobCardVersion,{
    draft:{customerConfirmedAt:requested.preference.selectedAt}}));
  const appointment = await get(staff,job.details+v2);
  assert.equal(appointment.declaration.customerConfirmedAt,requested.preference.selectedAt);
  assert.equal(appointment.draftReadiness.preview.plan.fixedAt,requested.preference.selectedAt);
  const invalid = await send(staff,'get',timing+'?expectedVersion='+fixed.jobCardVersion,undefined,409);
  assert.equal(invalid.code,'FOLLOW_UP_PROPOSAL_INVALID');
  const flexible = await send(staff,'patch',job.details+patch,action(fixed.jobCardVersion,{
    draft:{customerConfirmedAt:null}}));
  const updated = await previewAt(flexible.jobCardVersion);
  const staleTime = await send(staff,'post',timing,action(flexible.jobCardVersion,{
    contextId:beforeFixed.contextId,selectedAt:updated.scheduledAt}),409);
  assert.equal(staleTime.code,'VERSION_CONFLICT');
  const refreshed = await previewAt(flexible.jobCardVersion);
  assert.equal(refreshed.contextId,updated.contextId);
  assert.deepEqual(refreshed.lastPreference,requested.preference);
  console.log('FP-07/08 same instant explicit appointment invalidated flexible context, prior preference retained');
  assert.deepEqual(updated.lastPreference,requested.preference);
  assert.notEqual(updated.contextId,beforeFixed.contextId);
  const reverted = await send(staff,'post',timing,action(flexible.jobCardVersion,{
    contextId:updated.contextId,selectedAt:updated.scheduledAt}));
  assert.equal(reverted.preference.reason,null);
  assert.equal(reverted.preference.explanation,null);
  const suggestion = await previewAt(reverted.jobCardVersion);
  assert.deepEqual(suggestion.lastPreference,reverted.preference);
  const selectedAt = new Date(Date.parse(suggestion.scheduledAt)+86400000).toISOString();
  const select = action(reverted.jobCardVersion,{contextId:suggestion.contextId,selectedAt,reason:'OTHER'});
  const before = await snapshot();
  await send(staff,'post',timing,select,400);
  assert.deepEqual(await snapshot(),before);
  const choice = {...select,clientActionId:uuid(),explanation:'Klinik çalışma saatleri'};
  const choose = () => send(staff,'post',timing,choice);
  const chosen = await choose();
  assert.equal(chosen.preference.selectedAt,selectedAt);
  await replay(choose,chosen);
  const receiptRead = await staff.request.get(timing+'/receipts/'+choice.clientActionId);
  assert.equal(receiptRead.status(),200);
  assert.equal(receiptRead.headers()['cache-control'],'private, no-store');
  const recorded = await receiptRead.json();
  assert.equal(recorded.preference.contextId,suggestion.contextId);
  assert.equal(recorded.preference.selectedAt,selectedAt);
  assert.equal(recorded.preference.savedVersion,chosen.preference.savedVersion);
  const readPath = timing+'/receipts/'+choice.clientActionId;

  await writing(false);
  await checkWeekly('2026-12-21');
  const duringPause = await snapshot();
  const pausedReceipt = await staff.request.get(paused+readPath);
  assert.equal(pausedReceipt.status(),200);
  assert.equal(pausedReceipt.headers()['cache-control'],'private, no-store');
  assert.deepEqual(await pausedReceipt.json(),recorded);
  await send(manager,'get',paused+readPath,undefined,403);
  await send(staff,'get',paused+timing+'?expectedVersion='+chosen.jobCardVersion,undefined,404);
  await send(staff,'post',paused+timing,{...choice,clientActionId:uuid()},404);
  assert.deepEqual(await snapshot(),duringPause);
  console.log('Paused receipt matched, access scoped to staff, new preference and preview denied');
  await writing(true);
  const review = await get(staff,job.details+v2);
  assert(!review.declaration.customerConfirmedAt);
  const confirm = action(review.jobCardVersion,{draft:{confirmEffect:review.draftReadiness.preview.confirmation}});
  const ready = await send(staff,'patch',job.details+patch,confirm);
  assert(ready.draftReadiness.ready);
  const submitPath = job.path+'submit-for-approval'+v2;
  const submission = action(ready.jobCardVersion,{note:'Görüşme notları kontrol için hazır.'});
  await writing(false);
  const readiness = async origin => (await get(staff,origin+cards+job.id)).workflowContext.submissionReadiness;
  const unavailable = await readiness(paused);
  assert.equal(unavailable.ready,false);
  assert(unavailable.items.some(item=>item.code==='TYPED_SUBMISSION_DISABLED' && item.state==='invalid'));
  const blocked = await snapshot();
  await replay(() => send(staff,'patch',paused+job.details+patch,confirm),ready);
  const fresh = action(ready.jobCardVersion,{draft:{typedOutcome:'INTERESTED'},meetingSummary:'Yeni not'});
  for (const origin of [normal,paused]) {
    const denied = await send(staff,'patch',origin+job.details+patch,fresh,400);
    assert.equal(denied.code,'VALIDATION_ERROR');
  }
  const pausedSubmit = await send(staff,'post',paused+submitPath,submission,409);
  assert.equal(pausedSubmit.code,'MEETING_NOT_READY');
  assert.deepEqual(await snapshot(),blocked);
  console.log('FP-07/08 preference stored separately, OTHER validation, writer pause rejected new commands');
  const submit = () => send(staff,'post',submitPath,submission);
  await writing(true);
  assert.equal((await readiness(target)).ready,true);
  console.log('Typed submission readiness tracks pause and resume');
  const sent = await submit();
  assert.equal(sent.status,'WAITING_APPROVAL');
  await replay(submit,sent);
  await writing(false);
  await replay(() => send(staff,'post',paused+submitPath,submission),sent);
  const children = id => rows('SELECT id,scheduled_at FROM job_cards WHERE source_job_card_id=$1',[id]);
  assert.deepEqual(await children(job.id),[]);
  for (const actor of [manager,other]) {
    const pending = await get(actor,paused+job.details+v2);
    assert.equal(pending.history.openSubmissionId,sent.meetingSubmissionId);
    assert.equal(pending.managerReview.submission.id,sent.meetingSubmissionId);
    assert.equal(pending.draftReadiness,undefined);
    assert.deepEqual(pending.managerReview,(await get(actor,job.details+v2)).managerReview);
  }
  async function openReview(page,visit,name,origin=baseURL) {
    await page.goto(origin+'/jobs/'+visit.id);
    await page.getByRole('button',{name:'Kontrolü tamamla ve işi kapat',exact:true}).click();
    const decision = page.locator('.meeting-decision');
    await decision.waitFor();
    assert.equal(await decision.locator('input:checked').count(),0);
    assert(await decision.getByRole('radio',{name,exact:true}).isVisible());
    await page.screenshot({path:join(env.ENG_UI_OUTPUT,visit.id+'-review.png')});
    return decision;
  }
  await openReview(manager.page,job,'İncelenen öneriyle onayla');
  console.log('AK-06 manager dialog has no preselected decision');
  pausedWeb = await preview({configFile:false,envDir:false,preview:{host:'127.0.0.1',port:55413,strictPort:true,
    proxy:{'/api':{target:paused,changeOrigin:true}}}});
  await other.page.goto('http://127.0.0.1:55413/jobs/'+job.id);
  await other.page.getByRole('button',{name:'Kontrolü tamamla ve işi kapat',exact:true}).click();
  const pausedDialog = other.page.getByRole('dialog');
  await pausedDialog.waitFor();
  const radios = await pausedDialog.getByRole('radio').count();
  console.log('Paused UI choices',radios,'alert',await pausedDialog.getByRole('alert').allTextContents());
  if (radios) await pausedDialog.getByRole('radio').last().scrollIntoViewIfNeeded();
  await other.page.screenshot({path:join(env.ENG_UI_OUTPUT,'paused-review.png')});
  assert.equal(radios,2,'An existing submission must still be reviewable during a writer pause');
  assert.equal(await pausedDialog.locator('input[type=radio]:checked').count(),0);
  assert.equal((await get(staff,paused+job.details+v2)).managerReview,undefined);
  const command = () => action(sent.version,{meetingSubmissionId:sent.meetingSubmissionId,meetingDecision:'ROUTINE_CONTINUE'});
  const attempts = [manager,other].map(actor=>({actor,data:command()}));
  const approve = paused+job.path+'approve'+v2;
  const blocker = await db.connect();
  await blocker.query('BEGIN');
  await blocker.query('SELECT id FROM job_cards WHERE id=$1 FOR UPDATE',[job.id]);
  const pendingRace = Promise.all(attempts.map(async ({actor,data})=>{
    const res = await actor.request.post(approve,{data});
    return {actor,data,status:res.status(),result:await res.json()};
  }));
  // Observe both real HTTP transactions queued on this row or on each other.
  let overlapping = false;
  try {
    const deadline = Date.now()+8000;
    do {
      const {rows:[locks]} = await blocker.query(`WITH RECURSIVE blocked(pid) AS (
        SELECT pg_backend_pid()
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid=ANY(pg_blocking_pids(a.pid))
        WHERE a.datname=current_database() AND a.usename=current_user
      ) SELECT count(*)>=3 AS overlapping FROM blocked`);
      overlapping = locks.overlapping;
      if (!overlapping) await new Promise(resolve=>setTimeout(resolve,35));
    } while (!overlapping && Date.now()<deadline);
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }
  const results = await pendingRace;
  assert(overlapping,'Both decision transactions must overlap on PG17');
  console.log('Two managers blocked concurrently',results.map(r=>[r.status,r.result.code]));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const winner = results.find(r=>r.status===200);
  assert.equal(results.find(r=>r.status===409).result.code,'VERSION_CONFLICT');
  const loser = results.find(r=>r.status===409);
  // A failed intent preserves its code. Its replay explains that a new key is needed.
  const afterRace = await snapshot();
  const refused = await send(loser.actor,'post',approve,loser.data,409);
  assert.equal(refused.code,loser.result.code);
  assert(!refused.meetingResolutionId && !refused.followUpJobCardId);
  assert.deepEqual(await snapshot(),afterRace);
  const receipt = winner.result;
  assert.equal(receipt.status,'COMPLETED');
  assert.equal(receipt.meetingSubmissionId,sent.meetingSubmissionId);
  assert.deepEqual(await children(job.id),[{id:receipt.followUpJobCardId,scheduled_at:new Date(selectedAt)}]);
  assert.deepEqual(await rows('SELECT state,current_id FROM visit_cycles WHERE root_id=$1',[job.id]),
    [{state:'ACTIVE',current_id:receipt.followUpJobCardId}]);
  assert.deepEqual(await rows('SELECT resolved_by,decision_kind FROM job_card_meeting_submission_resolutions WHERE submission_id=$1',[sent.meetingSubmissionId]),
    [{resolved_by:winner.actor.id,decision_kind:'ROUTINE_CONTINUE'}]);
  await replay(()=>send(winner.actor,'post',job.path+'approve'+v2,winner.data),receipt);
  await manager.page.reload();
  await manager.page.locator('[data-job-detail-section="heading"] [data-status="COMPLETED"]').waitFor();
  for (const actor of [manager,staff]) {
    const done = await get(actor,paused+job.details+v2);
    assert.equal(done.approvedPlan.scheduledAt,selectedAt);
    assert(!done.managerReview);
  }
  console.log('FP-10/AK-06 paused completion, one resolution, one child, persisted reload and replay');
  await writing(true);
  const routine = cards+'customers/'+job.customerId+'/routine-start';
  const current = await get(manager,routine);
  assert.equal(current.plans.length,1);
  const purpose = '  İMPLANT   KONTROLÜ  '.normalize('NFD');
  const scheduledAt = new Date(Date.parse(selectedAt)+7*86400000).toISOString();
  const untouched = await snapshot();
  const duplicate = await send(manager,'post',routine,{commandVersion:2,clientActionId:uuid(),
    reviewId:current.reviewId,purpose,assignedTo:staff.id,scheduledAt},409);
  assert.equal(duplicate.code,'VERSION_CONFLICT');
  assert.match(duplicate.error,/Bu amaçla açık bir ziyaret/);
  const visit = {type:'SALES_MEETING',assignedTo:staff.id,customerId:job.customerId,scheduledAt};
  for (const actor of [staff,manager]) {
    for (const engagementKind of ['FOLLOW_UP','CUSTOMER_VISIT']) {
      const result = await send(actor,'post',cards,{...visit,engagementKind,title:purpose,clientActionId:uuid()},409);
      assert.equal(result.code,'CUSTOMER_VISIT_DUPLICATE');
      assert.deepEqual(result.details,{conflicts:[]});
    }
  }
  assert.deepEqual(await snapshot(),untouched);
  const distinct = {...visit,engagementKind:'CUSTOMER_VISIT',title:'Cihaz kurulumu',clientActionId:uuid()};
  const createVisit = () => send(manager,'post',cards,distinct,201);
  const created = await createVisit();
  // Relative durations in the card projection are evaluated at each HTTP response.
  function absoluteTiming(card) {
    const {recoveryTiming,recoveryRisk,...rest} = card;
    const {evaluatedAt,durations,...timing} = recoveryTiming;
    const {evaluatedAt:riskAt,...risk} = recoveryRisk;
    assert.equal(riskAt,evaluatedAt);
    const instants = Object.fromEntries(Object.entries(durations).map(([name,delta]) =>
      [name,delta===null ? null : Date.parse(evaluatedAt)+delta]));
    return {...rest,timing,risk,instants};
  }
  await replay(async()=>absoluteTiming(await createVisit()),absoluteTiming(created));
  assert.notEqual(created.id,receipt.followUpJobCardId);
  assert.deepEqual(await rows('SELECT state,current_id FROM visit_cycles WHERE root_id=$1',[job.id]),
    [{state:'ACTIVE',current_id:receipt.followUpJobCardId}]);
  console.log('AK-03 V2 active member, normalized duplicates rejected for both roles, distinct visit replayed');
  const loginWorker = user => login(user.email,'STAFF',user.id);
  const unrelated = await loginWorker(seed.users.staffB);
  await send(unrelated,'get',paused+readPath,undefined,404);
  const plans = root => cards+'customers/'+root.customerId+'/follow-up-plans';
  async function separateTraining(root,path,data) {
    const [{id:otherCustomer}] = await rows(`SELECT id FROM customers WHERE organization_id=$1
      AND id<>$2 AND status='active' ORDER BY id LIMIT 1`,[org,root.customerId]);
    const baseline = await snapshot();
    for (const actor of [root.worker,manager]) {
      const mismatch = await send(actor,'post',path+'bring-forward',
        {...data,clientActionId:uuid(),customerId:otherCustomer},409);
      assert.equal(mismatch.code,'VERSION_CONFLICT');
      for (const engagementKind of ['TRAINING','PRODUCT_DEMO','CUSTOMER_VISIT']) {
        const result = await send(actor,'post',path+'bring-forward',
          {...data,clientActionId:uuid(),engagementKind},400);
        assert.equal(result.code,'INCOMPATIBLE_FOLLOW_UP_TYPE');
        assert.match(result.error,/ayrı iş/i);
      }
    }
    assert.deepEqual(await snapshot(),baseline);
    const currentPlans = () => get(root.worker,plans(root));
    const original = await currentPlans();
    const trainer = await loginWorker(seed.users.staffC);
    const planner = await manager.page.context().newPage();
    planner.setDefaultTimeout(12000);
    await planner.goto('/jobs/new-meeting?customerId='+root.customerId);
    await planner.getByRole('button',{name:'Ayrı iş oluştur',exact:true}).click();
    await planner.locator('#meeting-engagement-kind').selectOption('TRAINING');
    await planner.locator('#meeting-title').fill('Ürün eğitimi');
    await planner.locator('#meeting-assignee').selectOption(trainer.id);
    const local = await planner.evaluate(() => {
      const instant = new Date(Date.now()+10*60000);
      return new Date(instant.getTime()-instant.getTimezoneOffset()*60000).toISOString().slice(0,16);
    });
    await planner.locator('#meeting-scheduled-at').fill(local);
    const [created] = await Promise.all([
      planner.waitForResponse(r=>r.request().method()==='POST' && ['/api/job-cards',cards].includes(new URL(r.url()).pathname)),
      planner.getByRole('button',{name:'Görüşme / ziyareti planla',exact:true}).click(),
    ]);
    assert.equal(created.status(),201,await created.text());
    const body = created.request().postDataJSON();
    assert.equal(body.customerId,root.customerId);
    assert.equal(body.engagementKind,'TRAINING');
    const card = await created.json();
    await planner.close();
    await replay(async()=>absoluteTiming(await send(manager,'post',cards,body,201)),absoluteTiming(card));
    const prefix = cards+card.id+'/';
    assert.notEqual(prefix,path);
    const accepted = await send(trainer,'post',prefix+'accept',action(card.version));
    const running = await send(trainer,'post',prefix+'start',action(accepted.version));
    const details = prefix+'meeting-details'+patch;
    const content = {meetingSummary:'Klinikte eğitim tamamlandı.',meetingAt:new Date().toISOString()};
    const held = {occurrence:'HELD',typedOutcome:'NONCOMMERCIAL_COMPLETED'};
    const phone = await send(trainer,'patch',details,action(running.version,{...content,
      draft:{...held,followUpIntent:'REQUEST_FOLLOW_UP',requestedChannel:'PHONE'}}));
    assert.equal(phone.draftReadiness.ready,false);
    assert(phone.draftReadiness.fields.includes('requestedChannel'));
    const denied = await send(trainer,'post',prefix+'submit-for-approval'+v2,
      action(phone.jobCardVersion,{note:'Telefonla takip talebi.'}),400);
    assert.equal(denied.code,'MEETING_NOT_READY');
    assert.deepEqual(await children(card.id),[]);
    assert.deepEqual(await rows('SELECT 1 FROM job_card_meeting_submissions WHERE job_card_id=$1',[card.id]),[]);
    const trained = await send(trainer,'patch',details,action(phone.jobCardVersion,{...content,
      draft:{...held,followUpIntent:'NO_ADDITIONAL_FOLLOW_UP',requestedChannel:null}}));
    assert.equal(trained.draftReadiness.cell,'G0');
    const work = await send(trainer,'post',prefix+'submit-for-approval'+v2,
      action(trained.jobCardVersion,{note:'Eğitim tamamlandı.'}));
    const train = action(work.version,{meetingSubmissionId:work.meetingSubmissionId,meetingDecision:'NON_ROUTINE_NO_FOLLOW_UP'});
    const finish = () => send(manager,'post',prefix+'approve'+v2,train);
    const done = await finish();
    assert.equal(done.status,'COMPLETED');
    await replay(finish,done);
    assert.deepEqual(await children(card.id),[]);
    assert.deepEqual(await rows('SELECT id FROM visit_cycles WHERE root_id=$1',[card.id]),[]);
    assert.deepEqual(await currentPlans(),original);
    console.log('FP-02/14 incompatible intents blocked, separate training approved, phone blocked, routine unchanged');
  }
  async function moveAndStart(root,result,minutes) {
    const worker = root.worker;
    const id = result.followUpJobCardId;
    const selected = (await get(worker,plans(root))).items.find(plan=>plan.id===id);
    assert.equal(selected.source,'ACTIVE_MEMBER');
    assert.deepEqual(selected.visitCycle,result.visitCycle);
    const path = cards+id+'/';
    // The same assignee's successor is already accepted.
    assert.equal(selected.status,'ACCEPTED');
    const newTime = new Date(Math.ceil(Date.now()/60000)*60000 + minutes*60000).toISOString();
    const data = action(selected.version,{customerId:root.customerId,type:'SALES_MEETING',
      engagementKind:'FOLLOW_UP',expectedVisitCycle:selected.visitCycle,scheduledAt:newTime});
    if (root === job) await separateTraining(root,path,data);
    const move = () => send(worker,'post',path+'bring-forward',data);
    await writing(false);
    const discovery = await worker.request.get(paused+plans(root));
    assert.equal(discovery.status(),200);
    assert.equal(discovery.headers()['x-bring-forward-enabled'],undefined);
    const before = await snapshot();
    const denied = await send(worker,'post',paused+path+'bring-forward',data,409);
    assert.equal(denied.code,'VERSION_CONFLICT');
    assert.deepEqual(await snapshot(),before);
    await writing(true);
    const moved = await move();
    await writing(false);
    await replay(() => send(worker,'post',paused+path+'bring-forward',data),moved);
    await writing(true);
    assert.equal(moved.jobCardId,id);
    assert.equal(moved.previousScheduledAt,selected.scheduledAt);
    assert.equal(moved.scheduledAt,newTime);
    assert.deepEqual(moved.visitCycle,selected.visitCycle);
    await replay(move,moved);
    const running = await send(worker,'post',path+'start',action(moved.jobCardVersion));
    return {worker,id,path,version:running.version,details:path+'meeting-details',move,moved};
  }
  const member = await moveAndStart(job,receipt,16);
  const memberMeetingAt = new Date().toISOString();
  const previewOnly = await send(staff,'patch',member.details+patch,action(member.version,{
    meetingAt:memberMeetingAt,meetingSummary:'Yeni ürün geri bildirimi alındı.',
    draft:{occurrence:'HELD',typedOutcome:'INTERESTED'}}));
  assert(previewOnly.draftReadiness.preview);
  assert.equal(previewOnly.draftReadiness.ready,false);
  assert(previewOnly.draftReadiness.fields.includes('followUpIntent'));
  await send(staff,'post',member.path+'submit-for-approval'+v2,
    action(previewOnly.jobCardVersion,{note:'İkinci ziyaret tamamlandı.'}),400);
  assert.deepEqual(await children(member.id),[]);
  const memberProposal = await send(staff,'patch',member.details+patch,action(previewOnly.jobCardVersion,{
    draft:{followUpIntent:'CONFIRM_ROUTINE_PLAN'}}));
  const confirmedMember = await send(staff,'patch',member.details+patch,action(memberProposal.jobCardVersion,{
    draft:{confirmEffect:memberProposal.draftReadiness.preview.confirmation}}));
  assert(confirmedMember.draftReadiness.ready);
  assert.equal(confirmedMember.draftReadiness.confirmed,true);
  assert.equal(confirmedMember.meetingAt,memberMeetingAt);
  // Change only intent. The meeting instant must survive the loss of confirmation.
  const nextDraft = await send(staff,'patch',member.details+patch,action(confirmedMember.jobCardVersion,{
    draft:{followUpIntent:'NO_ADDITIONAL_FOLLOW_UP'}}));
  assert.equal(nextDraft.meetingAt,memberMeetingAt);
  assert.equal(nextDraft.draftReadiness.cell,'GY');
  assert.equal(nextDraft.draftReadiness.preview,null);
  assert.equal(nextDraft.draftReadiness.confirmed,false);
  const awaited = await send(staff,'post',member.path+'submit-for-approval'+v2,
    action(nextDraft.jobCardVersion,{note:'İkinci ziyaret tamamlandı.'}));
  assert.deepEqual(await children(member.id),[]);
  const continueMember = action(awaited.version,{meetingSubmissionId:awaited.meetingSubmissionId,
    meetingDecision:'ROUTINE_CONTINUE',expectedVisitCycle:receipt.visitCycle});
  const decide = () => send(manager,'post',paused+member.path+'approve'+v2,continueMember);
  await writing(false);
  const unchanged = await snapshot();
  const invalidEnd = {...continueMember,clientActionId:uuid(),meetingDecision:'ROUTINE_END_ACCEPTED'};
  const wrong = await send(manager,'post',paused+member.path+'approve'+v2,invalidEnd,409);
  assert.equal(wrong.code,'VERSION_CONFLICT');
  // A rejected approval retains exactly one failed 049 reservation.
  const failures = await rows(`SELECT id,job_card_id,command,state,failure_code FROM job_card_lifecycle_intents
    WHERE client_action_id=$1 AND user_id=$2`,[invalidEnd.clientActionId,manager.id]);
  assert.equal(failures.length,1);
  const [{id:failedId,...failed}] = failures;
  assert.deepEqual(failed,{job_card_id:member.id,command:'APPROVE',state:'FAILED',failure_code:wrong.code});
  assert.deepEqual(await snapshot(db,[failedId]),unchanged);
  const continued = await decide();
  assert.equal(continued.visitCycle.id,receipt.visitCycle.id);
  assert.equal(continued.visitCycle.version,receipt.visitCycle.version+1);
  assert.deepEqual((await children(member.id)).map(row=>row.id),[continued.followUpJobCardId]);
  await replay(decide,continued);
  await writing(true);
  await replay(member.move,member.moved);
  console.log('FP-01b/02/14 preview alone blocked, no-extra cannot end cycle, moved member approved once with one successor');
  // The next member cannot overlap the previous visit. Exercise the end
  // branch on a separate customer and employee without advancing the clock.
  const priorToCollision = await snapshot();
  const successor = (await get(staff,plans(job))).items.find(item=>item.id===continued.followUpJobCardId);
  const collision = await send(staff,'post',cards+successor.id+'/bring-forward',
    action(successor.version,{customerId:job.customerId,type:'SALES_MEETING',engagementKind:'FOLLOW_UP',
      expectedVisitCycle:continued.visitCycle,scheduledAt:new Date(Date.parse(member.moved.scheduledAt)+600000).toISOString()}),409);
  assert.equal(collision.code,'CUSTOMER_VISIT_DUPLICATE');
  assert.deepEqual(await snapshot(),priorToCollision);
  const endRoot = await start(unrelated,'Klinik kontrolü');
  const editor = unrelated.page;
  const uiCommand = async (path,method,button) => {
    const [res] = await Promise.all([
      editor.waitForResponse(r=>new URL(r.url()).pathname===path && r.request().method()===method),
      button.click(),
    ]);
    assert.equal(res.status(),200);
    assert.equal(new URL(res.url()).searchParams.get('meetingContractVersion'),'2');
    return res.json();
  };
  const button = name => editor.getByRole('button',{name,exact:true});
  await editor.goto('/jobs/'+endRoot.id);
  await button('Görüşmeyi kaydet').click();
  await editor.locator('#meeting-occurrence').selectOption('HELD');
  await button('Şimdi').click();
  await editor.locator('#meeting-observation').selectOption('INTERESTED');
  await editor.locator('#meeting-intent').selectOption('CONFIRM_ROUTINE_PLAN');
  await editor.locator('#meeting-channel').selectOption('ON_SITE');
  const summary = 'İlk inceleme yapıldı.';
  await editor.locator('#meeting-summary').fill(summary);
  const endDraft = await uiCommand(endRoot.details,'PATCH',button('Taslağı kaydet'));
  assert.equal(endDraft.draftReadiness.cell,'G14');
  await button('Farklı zaman seç').click();
  const timeInput = editor.locator('#visit-preference');
  const suggestedLocal = await timeInput.inputValue();
  const shifted = new Date(suggestedLocal+'Z');
  shifted.setUTCDate(shifted.getUTCDate()+1);
  await timeInput.fill(shifted.toISOString().slice(0,16));
  const saveTime = button('Tercihi kaydet');
  await editor.locator('#visit-time-reason').waitFor();
  assert(await saveTime.isDisabled());
  await editor.locator('#visit-time-reason').selectOption('CUSTOMER_REQUEST');
  assert(await saveTime.isEnabled());
  await editor.locator('#visit-time-reason').selectOption('OTHER');
  assert(await saveTime.isDisabled());
  await editor.locator('#visit-time-note').fill('Klinik kapalı');
  const savePreference = async () => {
    const [res] = await Promise.all([
      editor.waitForResponse(r=>new URL(r.url()).pathname===endRoot.details+'/follow-up-time' && r.request().method()==='POST'),
      saveTime.click(),
    ]);
    assert.equal(res.status(),200);
    return (await res.json()).preference;
  };
  const changed = await savePreference();
  assert.equal(changed.reason,'OTHER');
  assert.equal(changed.explanation,'Klinik kapalı');
  await button('Önerilen zamana dön').click();
  assert.equal(await timeInput.inputValue(),suggestedLocal);
  const restored = await savePreference();
  assert.equal(restored.reason,null);
  assert.equal(restored.explanation,null);
  assert.notEqual(restored.selectedAt,changed.selectedAt);
  await button('Farklı zaman seç').waitFor();
  console.log('FP-07 UI listed reason, OTHER explanation and return to suggestion verified');
  const endReady = await uiCommand(endRoot.details,'PATCH',button('Rutin planı teyit et'));
  assert(endReady.draftReadiness.ready);
  await editor.reload();
  await button('Kontrole gönder').click();
  const endSubmit = await uiCommand(endRoot.path+'submit-for-approval','POST',
    editor.getByRole('dialog').getByRole('button',{name:'Kontrole gönder',exact:true}));
  assert.equal(endSubmit.status,'WAITING_APPROVAL');
  assert.equal((await get(manager,endRoot.details+v2)).legacy.meetingSummary,summary);
  assert.deepEqual(await children(endRoot.id),[]);
  const approveRoot = action(endSubmit.version,{meetingSubmissionId:endSubmit.meetingSubmissionId,
    meetingDecision:'ROUTINE_CONTINUE'});
  const startCycle = () => send(manager,'post',paused+endRoot.path+'approve'+v2,approveRoot);
  await writing(false);
  const endCycle = await startCycle();
  await writing(true);
  assert.deepEqual((await children(endRoot.id)).map(c=>c.id),[endCycle.followUpJobCardId]);
  await replay(startCycle,endCycle);
  console.log('FP-10 staff UI continued after reload, no re-entry, one child only on approval and replay');
  const closing = await moveAndStart(endRoot,endCycle,25);
  await editor.goto('/jobs/'+closing.id);
  await editor.getByRole('button',{name:'Görüşmeyi kaydet',exact:true}).click();
  await editor.locator('#meeting-occurrence').selectOption('NOT_HELD');
  await editor.locator('#meeting-not-held').selectOption('CONTACT_BUSY');
  await editor.locator('#meeting-intent').selectOption('REQUEST_ROUTINE_END');
  await editor.locator('#meeting-end').fill('Ürün kullanımı sona erdi.');
  await editor.locator('#meeting-summary').fill('Klinik bu ürün grubunu artık kullanmıyor.');
  const declaration = await uiCommand(closing.details,'PATCH',
    editor.getByRole('button',{name:'Taslağı kaydet',exact:true}));
  assert.equal(declaration.draftReadiness.ready,true);
  await editor.reload();
  await editor.getByRole('button',{name:'Kontrole gönder',exact:true}).click();
  const confirmation = editor.getByRole('dialog');
  await confirmation.waitFor();
  await editor.screenshot({path:join(env.ENG_UI_OUTPUT,'staff-confirm.png')});
  const pendingEnd = await uiCommand(closing.path+'submit-for-approval','POST',
    confirmation.getByRole('button',{name:'Kontrole gönder',exact:true}));
  assert.equal(pendingEnd.status,'WAITING_APPROVAL');
  console.log('Staff UI typed draft, reload and submission without repeating the summary');
  const dialog = await openReview(manager.page,closing,'Sonlandırmayı onayla','http://127.0.0.1:55413');
  await dialog.getByRole('radio',{name:'Sonlandırmayı onayla',exact:true}).check();
  const modal = manager.page.getByRole('dialog');
  const [response] = await Promise.all([
    manager.page.waitForResponse(r=>new URL(r.url()).pathname===closing.path+'approve' && r.request().method()==='POST'),
    modal.getByRole('button',{name:'Sonlandırmayı onayla',exact:true}).click(),
  ]);
  assert.equal(response.status(),200);
  assert.equal(new URL(response.url()).searchParams.get('meetingContractVersion'),'2');
  const finish = response.request().postDataJSON();
  assert.equal(finish.meetingDecision,'ROUTINE_END_ACCEPTED');
  assert.equal(finish.meetingSubmissionId,pendingEnd.meetingSubmissionId);
  assert.equal(finish.expectedVersion,pendingEnd.version);
  assert.deepEqual(finish.expectedVisitCycle,endCycle.visitCycle);
  const closed = await response.json();
  const end = () => send(manager,'post',response.url(),finish);
  await manager.page.reload();
  await manager.page.locator('[data-job-detail-section="heading"] [data-status="COMPLETED"]').waitFor();
  await replay(end,closed);
  assert.deepEqual(await children(closing.id),[]);
  await replay(closing.move,closing.moved);
  await replay(startCycle,endCycle);
  for (const actor of [manager,unrelated]) {
    const remaining = (await get(actor,plans(endRoot))).items;
    assert(!remaining.some(item=>[endRoot.id,closing.id].includes(item.id)));
  }
  for (const actor of [manager,staff]) {
    const refreshed = (await get(actor,plans(job))).items;
    assert(!refreshed.some(item=>[job.id,member.id].includes(item.id)));
    assert.deepEqual(refreshed.filter(item=>item.visitCycle?.id===continued.visitCycle.id),[successor]);
  }
  assert.deepEqual(await rows('SELECT state,current_id FROM visit_cycles WHERE root_id=$1',[endRoot.id]),
    [{state:'ENDED',current_id:null}]);
  console.log('FP-01b end approved, ended ledger, no successor after replay');
  const pair = await start(await loginWorker(seed.users.staffD),'Klinik ürün incelemesi');
  const contact = uuid();
  await rows(`INSERT INTO contacts(id,organization_id,customer_id,name,title)
    VALUES ($1,$2,$3,'Klinik yetkilisi','Dr.')`,[contact,org,pair.customerId]);
  const [{id:productId}] = await rows("SELECT id FROM products WHERE organization_id=$1 AND sku='F4-001'",[org]);
  const items = [{productId,quantity:2}];
  const met = await send(pair.worker,'patch',pair.details,action(pair.version,{metContactId:contact}));
  const at = new Date().toISOString();
  const sale = await send(pair.worker,'post',pair.path+'sales?includeSaleCapability=true',{
    clientActionId:uuid(),expectedSourceVersion:met.jobCardVersion,title:'Ürün seti',soldAt:at,saleContactId:contact,items
  },201);
  let saleVersion = sale.version;
  const held = action(met.jobCardVersion,{meetingAt:at,meetingSummary:'Klinik ürünleri değerlendirdi.',
    draft:{occurrence:'HELD',typedOutcome:'INTERESTED',requestedChannel:'ON_SITE',followUpIntent:'CONFIRM_ROUTINE_PLAN'}});
  const old = await snapshot();
  await send(pair.worker,'patch',pair.details+patch,{...held,clientActionId:env.FAIL_RECEIPT_ID},500);
  assert.deepEqual(await snapshot(),old);
  console.log('FP-15 late typed draft receipt fault rolled back across',tables.length,'tables');
  const proposed = await send(pair.worker,'patch',pair.details+patch,held);
  const pairTime = pair.details+'/follow-up-time';
  const originTime = await get(pair.worker,pairTime+'?expectedVersion='+proposed.jobCardVersion);
  const preferred = await send(pair.worker,'post',pairTime,action(proposed.jobCardVersion,{
    contextId:originTime.contextId,selectedAt:future(17),reason:'OTHER',explanation:'Klinik öğleden sonra açık'}));
  const pairDraft = await get(pair.worker,pair.details+v2);
  const readyPair = await send(pair.worker,'patch',pair.details+patch,action(preferred.jobCardVersion,{
    draft:{confirmEffect:pairDraft.draftReadiness.preview.confirmation}}));
  let visitVersion = readyPair.jobCardVersion;
  async function transition(actor,name,extra,expected) {
    const data = action(visitVersion,{expectedSaleVersion:saleVersion,...extra});
    const post = () => send(actor,'post',pair.path+name+v2,data);
    const result = await post();
    assert.equal(result.linkedSaleJobCardId,sale.jobCardId);
    assert.equal(result.status,expected);
    assert.equal(result.version,++visitVersion);
    assert.deepEqual(await rows('SELECT status,version FROM job_cards WHERE id=$1',[sale.jobCardId]),
      [{status:expected,version:++saleVersion}]);
    await replay(post,result);
    return result;
  }
  const submitPair = () => transition(pair.worker,'submit-for-approval',{note:'Görüşme ve satış hazır.'},'WAITING_APPROVAL');
  const first = await submitPair();
  await transition(manager,'request-revision',{meetingSubmissionId:first.meetingSubmissionId,
    revisionReason:'Klinik geri bildirimini ekleyin.'},'REVISION_REQUESTED');
  await transition(pair.worker,'resume',{},'IN_PROGRESS');
  const resumed = await get(pair.worker,pair.details+v2);
  assert.equal(resumed.legacy.meetingSummary,held.meetingSummary);
  assert.equal(resumed.declaration.typedOutcome,'INTERESTED');
  const newSummary = 'Klinik ürünleri değerlendirdi ve yeni set istedi.';
  const revised = await send(pair.worker,'patch',pair.details+patch,action(visitVersion,{
    meetingSummary:newSummary,draft:{typedOutcome:'INTERESTED'}}));
  visitVersion = revised.jobCardVersion;
  const revisionPage = pair.worker.page;
  await revisionPage.goto('/jobs/'+pair.id);
  await revisionPage.locator('summary').filter({hasText:'Son gönderimden sonra değişenler'}).click();
  assert.deepEqual(await revisionPage.locator('.meeting-revision-field dd').allTextContents(),
    [held.meetingSummary,newSummary]);
  await revisionPage.locator('.meeting-revision-field').scrollIntoViewIfNeeded();
  console.log('AK-05 UI highlighted only the summary with its submitted and revised values');
  await revisionPage.screenshot({path:join(env.ENG_UI_OUTPUT,'revision.png')});
  const refreshedTime = await get(pair.worker,pairTime+'?expectedVersion='+visitVersion);
  assert.deepEqual(refreshedTime.lastPreference,preferred.preference);
  await revisionPage.getByRole('button',{name:'Farklı zaman seç',exact:true}).click();
  const previousTime = revisionPage.locator('#visit-preference');
  assert.equal(await previousTime.evaluate(el=>new Date(el.value).toISOString()),preferred.preference.selectedAt);
  assert.equal(await revisionPage.locator('#visit-time-reason').inputValue(),preferred.preference.reason);
  assert.equal(await revisionPage.locator('#visit-time-note').inputValue(),preferred.preference.explanation);
  await previousTime.locator('xpath=ancestor::fieldset[1]').screenshot({path:join(env.ENG_UI_OUTPUT,'revision-time.png')});
  const [renewal] = await Promise.all([
    revisionPage.waitForResponse(r=>new URL(r.url()).pathname===pairTime && r.request().method()==='POST'),
    revisionPage.getByRole('button',{name:'Tercihi kaydet',exact:true}).click(),
  ]);
  assert.equal(renewal.status(),200);
  const renewed = await renewal.json();
  assert.equal(renewal.request().postDataJSON().contextId,refreshedTime.contextId);
  for (const key of ['selectedAt','reason','explanation']) assert.equal(renewed.preference[key],preferred.preference[key]);
  console.log('AK-05 Chrome reused the prior time, reason and explanation without edits');
  const afterChoice = await get(pair.worker,pair.details+v2);
  visitVersion = renewed.jobCardVersion;
  if (!afterChoice.draftReadiness.ready) {
    const confirmed = await send(pair.worker,'patch',pair.details+patch,action(visitVersion,{
      draft:{confirmEffect:afterChoice.draftReadiness.preview.confirmation}}));
    visitVersion = confirmed.jobCardVersion;
  }
  const secondSubmit = await submitPair();
  assert.notEqual(secondSubmit.meetingSubmissionId,first.meetingSubmissionId);
  assert.deepEqual(await children(pair.id),[]);
  const beforeTransfer = (await get(manager,pair.details+v2)).managerReview;
  assert.equal(beforeTransfer.submission.aProposedAt,preferred.preference.selectedAt);
  assert.equal(beforeTransfer.submission.timePreference.reason,'OTHER');
  assert.equal(beforeTransfer.submission.customerConfirmedAt,null);
  const handoff = '/api/users/'+pair.worker.id+'/offboarding/';
  const plan = await send(admin,'post',handoff+'preview',{});
  const replacementUserId = unrelated.id;
  assert.deepEqual(plan.jobs.map(j=>j.id).sort(),[pair.id,sale.jobCardId].sort());
  await send(admin,'post',handoff+'execute',{clientActionId:uuid(),reasonCode:'ACCESS_ENDED',planHash:plan.planHash,
    jobDecisions:plan.jobs.map(({id})=>({jobCardId:id,replacementUserId})),
    followUpDecisions:plan.followUps.map(({jobCardId})=>({jobCardId,replacementUserId})),
    customerDecisions:plan.customers.map(({id})=>({customerId:id,action:'REASSIGN',replacementUserId})),
    calendarDecisions:[],reminderDecisions:[]});
  const transferred = await get(manager,pair.details+v2);
  visitVersion = transferred.jobCardVersion;
  saleVersion = (await get(manager,cards+sale.jobCardId+'?includeSaleCapability=true')).version;
  const reviewPair = transferred.managerReview;
  assert.equal(reviewPair.submission.aProposedAssigneeId,pair.worker.id);
  assert.equal(reviewPair.currentProposal.proposedAssigneeId,replacementUserId);
  assert(reviewPair.proposalChanges>0);
  const shownAt = instant => new Intl.DateTimeFormat('tr-TR',{
    dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Istanbul'}).format(new Date(instant));
  const date = days => new Date(Date.now()+days*86400000).toISOString().slice(0,10)+'T09:00:00.000Z';
  const approval = {meetingSubmissionId:secondSubmit.meetingSubmissionId,
    meetingDecision:'ROUTINE_CONTINUE_RESCHEDULED',followUp:{type:'SALES_MEETING',
      scheduledAt:date(20),assignedTo:replacementUserId,followUpInstructions:'Ürün setini inceleyin.'},
    delivery:{assignedTo:replacementUserId,scheduledAt:date(25),items}};
  const personName = async id => (await rows('SELECT name FROM users WHERE id=$1',[id]))[0].name;
  const originalName = await personName(pair.worker.id);
  const currentName = await personName(replacementUserId);
  assert.notEqual(originalName,currentName);
  assert.equal(reviewPair.currentProposal.proposedAt,preferred.preference.selectedAt);
  async function fillLocal(input,instant) {
    const local = await input.evaluate((_,iso)=>{
      const at = new Date(iso);
      return new Date(at.getTime()-at.getTimezoneOffset()*60000).toISOString().slice(0,16);
    },instant);
    await input.fill(local);
  }
  async function previewChange(panel,name,instant) {
    await panel.getByRole('radio',{name:'Farklı tarihle onayla',exact:true}).check();
    const input = panel.locator('#manager-visit');
    await fillLocal(input,instant);
    await panel.getByRole('status').getByText('Bir takip ziyareti açılacak · '+name+' · '+shownAt(instant),{exact:true}).waitFor();
  }
  for (const actor of [manager,other]) {
    await actor.page.setViewportSize({width:1440,height:1800});
    const decision = await openReview(actor.page,pair,'Farklı tarihle onayla');
    for (const label of ['Gönderilen öneri','Güncel plan','Gönderimden sonra sorumlu değişti.']) {
      await decision.getByText(label,{exact:true}).waitFor();
    }
    // Scope each name and time to its own heading. A page-wide text match
    // would also pass if the two assignees were displayed in reverse.
    for (const [heading,position,name,instant] of [
      ['Gönderilen öneri',1,originalName,reviewPair.submission.aProposedAt],
      ['Güncel plan',2,currentName,reviewPair.currentProposal.proposedAt],
    ]) {
      const line = decision.getByRole('heading',{name:heading,exact:true})
        .locator('xpath=following-sibling::p['+position+']');
      await line.waitFor();
      assert.equal(await line.innerText(),name+' · '+shownAt(instant));
    }
    await previewChange(decision,currentName,approval.followUp.scheduledAt);
    await decision.screenshot({path:join(env.ENG_UI_OUTPUT,actor===manager?'manager-abc.png':'other-abc.png')});
    await decision.getByText(preferred.preference.explanation,{exact:true}).waitFor();
    assert(!(await decision.innerText()).includes('Bu saat müşteriyle kesinleşti.'));
    const linked = actor.page.locator('section[data-sale-pair="approve"]');
    assert.equal(await linked.locator('a[href="/jobs/'+sale.jobCardId+'"]').innerText(),'Ürün seti');
    assert((await linked.innerText()).includes('Bu onay bağlı satış kaydını da tamamlar'));
  }
  console.log('AK-06 both managers verified A and B names and times, linked sale, no preselection and C preview');
  assert.deepEqual(reviewPair.submission,beforeTransfer.submission);
  const acceptPair = () => action(visitVersion,{expectedSaleVersion:saleVersion,
    meetingSubmissionId:secondSubmit.meetingSubmissionId,meetingDecision:'ROUTINE_CONTINUE',delivery:approval.delivery});
  // Only this ID uses the advanced reservation clock in eng-accept-runtime.mjs.
  const lateApproval = {...acceptPair(),clientActionId:'00000000-0000-4000-8000-000000000009'};
  const clockBefore = (await rows('SELECT clock_timestamp() AS now'))[0].now;
  const lateResult = await send(other,'post',pair.path+'approve'+v2,lateApproval,400);
  assert.equal(lateResult.code,'FOLLOW_UP_PROPOSAL_INVALID');
  assert.equal(lateResult.error,'Takip işi planı için gelecek bir tarih zorunludur.');
  const samples = await rows(`SELECT reserved_at,clock_timestamp() AS now FROM job_card_lifecycle_intents
    WHERE client_action_id=$1 AND state='FAILED' AND failure_code=$2`,[lateApproval.clientActionId,lateResult.code]);
  assert.equal(samples.length,2);
  for (const sample of samples) {
    const realTime = sample.reserved_at.getTime()-18*86400000;
    assert(realTime>=clockBefore.getTime() && realTime<=sample.now.getTime());
    assert(sample.reserved_at.getTime()>Date.parse(preferred.preference.selectedAt));
  }
  assert.deepEqual(await children(pair.id),[]);
  console.log('FP-09 both failed reservations matched +18 days and the specific past-time rejection');
  await rows(`INSERT INTO job_cards
    (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
    VALUES ($1,'SALES_MEETING','Takvim çakışması',$2,$3,$4,'CUSTOMER_VISIT',$5::timestamptz,$5::timestamptz+interval '1 hour')`,
    [org,endRoot.customerId,replacementUserId,manager.id,preferred.preference.selectedAt]);
  const conflict = await send(manager,'post',pair.path+'approve'+v2,acceptPair(),409);
  assert.equal(conflict.code,'CALENDAR_CONFLICT');
  assert.deepEqual((await get(manager,pair.details+v2)).managerReview,reviewPair);
  assert.deepEqual(await children(pair.id),[]);
  console.log('FP-09 occupied human time rejected, original review unchanged');
  const stale = await snapshot();
  const staleData = action(visitVersion,{...approval,expectedSaleVersion:saleVersion,
    meetingSubmissionId:first.meetingSubmissionId});
  const rejected = await send(manager,'post',pair.path+'approve'+v2,staleData,409);
  assert.equal(rejected.code,'VERSION_CONFLICT');
  // SALE-002 §4.6: the only allowed changes are the two failed 049 reservations.
  const intents = await rows(`SELECT id,job_card_id,operation_key,expected_version,request_hash,
    reserved_at::text,state,failure_code,command FROM job_card_lifecycle_intents
    WHERE client_action_id=$1 AND user_id=$2 ORDER BY operation_key`,[staleData.clientActionId,manager.id]);
  assert.equal(intents.length,2);
  const [anchor,participant] = intents;
  assert.equal(anchor.job_card_id,pair.id);
  assert.equal(anchor.expected_version,visitVersion);
  assert.equal(participant.job_card_id,sale.jobCardId);
  assert.equal(participant.expected_version,saleVersion);
  assert.equal(participant.operation_key,anchor.operation_key+':participant');
  assert(anchor.request_hash && anchor.request_hash===participant.request_hash);
  assert.equal(anchor.reserved_at,participant.reserved_at);
  for (const intent of intents) {
    assert.equal(intent.state,'FAILED');
    assert.equal(intent.failure_code,rejected.code);
    assert.equal(intent.command,'APPROVE');
  }
  assert.deepEqual(await snapshot(db,intents.map(row=>row.id)),stale);
  const afterRejection = await snapshot();
  const deniedAgain = await send(manager,'post',pair.path+'approve'+v2,staleData,409);
  assert.equal(deniedAgain.code,rejected.code);
  assert(!deniedAgain.deliveryJobCardId && !deniedAgain.followUpJobCardId);
  assert.deepEqual(await snapshot(),afterRejection);
  console.log('Stale paired approval left only two failed 049 intents, no business effects on rejection or retry');
  const browserDialog = manager.page.getByRole('dialog');
  await browserDialog.getByLabel('Teslim işi aç',{exact:true}).check();
  await browserDialog.getByLabel('Teslim sorumlusu',{exact:true}).selectOption(replacementUserId);
  await fillLocal(browserDialog.locator('[data-sale-delivery] input[type=datetime-local]'),approval.delivery.scheduledAt);
  await manager.page.screenshot({path:join(env.ENG_UI_OUTPUT,'pair-approval.png')});
  const [accepted] = await Promise.all([
    manager.page.waitForResponse(r=>new URL(r.url()).pathname===pair.path+'approve' && r.request().method()==='POST'),
    browserDialog.getByRole('button',{name:'Farklı tarihle onayla',exact:true}).click(),
  ]);
  assert.equal(accepted.status(),200);
  assert.equal(new URL(accepted.url()).searchParams.get('meetingContractVersion'),'2');
  const submitted = accepted.request().postDataJSON();
  assert.equal(submitted.meetingSubmissionId,secondSubmit.meetingSubmissionId);
  assert.equal(submitted.meetingDecision,approval.meetingDecision);
  assert.equal(submitted.expectedSaleVersion,saleVersion);
  assert.equal(submitted.followUp.assignedTo,replacementUserId);
  assert.equal(submitted.followUp.scheduledAt,approval.followUp.scheduledAt);
  assert.equal(submitted.delivery.scheduledAt,approval.delivery.scheduledAt);
  const approved = await accepted.json();
  assert.equal(approved.linkedSaleJobCardId,sale.jobCardId);
  assert.equal(approved.status,'COMPLETED');
  assert.equal(approved.version,visitVersion+1);
  assert.deepEqual(await rows('SELECT status,version FROM job_cards WHERE id=$1',[sale.jobCardId]),
    [{status:'COMPLETED',version:saleVersion+1}]);
  await replay(()=>send(manager,'post',accepted.url(),submitted),approved);
  assert(approved.deliveryJobCardId && approved.followUpJobCardId);
  assert.notEqual(approved.deliveryJobCardId,approved.followUpJobCardId);
  assert.deepEqual(await rows(`SELECT id,type FROM job_cards WHERE source_job_card_id=$1
    OR delivery_source_sale_id=$2 ORDER BY type`,[pair.id,sale.jobCardId]),
    [{id:approved.deliveryJobCardId,type:'PRODUCT_DELIVERY'},{id:approved.followUpJobCardId,type:'SALES_MEETING'}]);
  await writing(false);
  const final = await get(manager,paused+pair.details+v2);
  assert.equal(final.approvedPlan.scheduledAt,approval.followUp.scheduledAt);
  assert.equal(final.approvedPlan.managerAdjusted,true);
  assert.equal(final.approvedPlan.preapprovalOperationalChange,true);
  assert.equal(final.approvedPlan.proposedAt,preferred.preference.selectedAt);
  assert.equal(final.approvedPlan.assignedTo,replacementUserId);
  assert.equal(final.approvedPlan.systemRescheduled,false);
  assert.deepEqual(await rows(`SELECT time_preference,customer_confirmed_at FROM job_card_meeting_submissions WHERE id=$1`,
    [secondSubmit.meetingSubmissionId]),[{time_preference:beforeTransfer.submission.timePreference,customer_confirmed_at:null}]);
  const staffResult = await get(unrelated,pair.details+v2);
  assert.deepEqual(staffResult.approvedPlan,final.approvedPlan);
  const finalLine = 'Planlanan ziyaret · '+currentName+' · '+shownAt(approval.followUp.scheduledAt);
  for (const actor of [manager,other]) {
    assert.deepEqual((await get(actor,pair.details+v2)).approvedPlan,final.approvedPlan);
    const readback = await actor.page.context().newPage();
    await readback.goto('/jobs/'+pair.id);
    const recordedPlan = readback.locator('.meeting-result-preview').filter({hasText:'Yönetici kararı'});
    await recordedPlan.getByText(finalLine,{exact:true}).waitFor();
    await recordedPlan.screenshot({path:join(env.ENG_UI_OUTPUT,actor===manager?'manager-c.png':'other-c.png')});
    await readback.close();
  }
  console.log('AK-06 both managers re-opened the committed C assignee and time');
  await editor.goto('/jobs/'+pair.id);
  const resultPanel = editor.locator('.meeting-result-preview').filter({hasText:'Yönetici kararı'});
  for (const label of ['Gönderilen öneri','Onay öncesinde personel değişti.','Yönetici planı değiştirdi.',
    'Planlanan ziyaret',shownAt(final.approvedPlan.proposedAt),shownAt(final.approvedPlan.scheduledAt)]) {
    await resultPanel.getByText(label).waitFor();
  }
  await resultPanel.getByText(finalLine,{exact:true}).waitFor();
  await resultPanel.scrollIntoViewIfNeeded();
  console.log('FP-09 staff saw proposed and final times, unchanged preference and no new confirmation');
  await editor.screenshot({path:join(env.ENG_UI_OUTPUT,'pair-staff-result.png')});
  // A and B differ by assignee, C also differs by time.
  assert.equal(final.approvedPlan.proposedAt,final.approvedPlan.reviewedAt);
  assert.notEqual(final.approvedPlan.scheduledAt,final.approvedPlan.proposedAt);
  console.log('AK-05/06 paired revision, stale review refused, one sale delivery and one rescheduled follow-up');
  // A separate fixed promise complements the paired preference-only case.
  await writing(true);
  const bookedBy = await syntheticWorker('Appointment Staff');
  const booked = await start(bookedBy,'Kesin randevu');
  const promised = date(12), replacement = date(13);
  const fixedDraft = await send(bookedBy,'patch',booked.details+patch,action(booked.version,{
    meetingAt:new Date().toISOString(),meetingSummary:'Klinik randevuyu teyit etti.',
    draft:{occurrence:'HELD',typedOutcome:'DECISION_PENDING',requestedChannel:'ON_SITE',
      followUpIntent:'REQUEST_FOLLOW_UP',customerConfirmedAt:promised}}));
  assert.equal(fixedDraft.draftReadiness.preview.plan.fixedAt,promised);
  const fixedReady = await send(bookedBy,'patch',booked.details+patch,action(fixedDraft.jobCardVersion,{
    draft:{confirmEffect:fixedDraft.draftReadiness.preview.confirmation}}));
  const fixedSubmission = await send(bookedBy,'post',booked.path+'submit-for-approval'+v2,
    action(fixedReady.jobCardVersion,{note:'Kesinleşen randevu.'}));
  const pendingFixed = (await get(manager,booked.details+v2)).managerReview;
  assert.equal(pendingFixed.submission.customerConfirmedAt,promised);
  assert.equal(pendingFixed.submission.aProposedAt,promised);
  assert.equal(pendingFixed.currentProposal.proposedAt,promised);
  const fixedPanel = await openReview(manager.page,booked,'Farklı tarihle onayla');
  const bookedName = await personName(bookedBy.id);
  await fixedPanel.getByText(bookedName+' · '+shownAt(promised),{exact:true}).waitFor();
  await fixedPanel.getByText('Bu saat müşteriyle kesinleşti.',{exact:true}).waitFor();
  await previewChange(fixedPanel,bookedName,replacement);
  await fixedPanel.getByText('Saat değişti. Yeni saat müşteriyle teyit edilmedi.',{exact:true}).waitFor();
  await fixedPanel.screenshot({path:join(env.ENG_UI_OUTPUT,'appointment-manager.png')});
  const [fixedResponse] = await Promise.all([
    manager.page.waitForResponse(r=>new URL(r.url()).pathname===booked.path+'approve' && r.request().method()==='POST'),
    manager.page.getByRole('dialog').getByRole('button',{name:'Farklı tarihle onayla',exact:true}).click(),
  ]);
  assert.equal(fixedResponse.status(),200);
  assert.equal(new URL(fixedResponse.url()).searchParams.get('meetingContractVersion'),'2');
  const fixedReceipt = await fixedResponse.json();
  assert.deepEqual(await children(booked.id),[{id:fixedReceipt.followUpJobCardId,scheduled_at:new Date(replacement)}]);
  await writing(false);
  for (const actor of [manager,bookedBy]) {
    const detail = await get(actor,booked.details+v2);
    assert.equal(detail.declaration.customerConfirmedAt,promised);
    assert.equal(detail.approvedPlan.proposedAt,promised);
    assert.equal(detail.approvedPlan.reviewedAt,promised);
    assert.equal(detail.approvedPlan.scheduledAt,replacement);
    assert.equal(detail.approvedPlan.managerAdjusted,true);
  }
  assert.deepEqual(await rows('SELECT customer_confirmed_at FROM job_card_meeting_submissions WHERE id=$1',
    [fixedSubmission.meetingSubmissionId]),[{customer_confirmed_at:new Date(promised)}]);
  await bookedBy.page.goto('/jobs/'+booked.id);
  const outcome = bookedBy.page.locator('.meeting-result-preview').filter({hasText:'Yönetici kararı'});
  for (const text of ['Gönderilen öneri · '+shownAt(promised),'Planlanan ziyaret · '+bookedName+' · '+shownAt(replacement),
    'Planlanan saat müşteriyle teyit edilmedi.']) await outcome.getByText(text,{exact:true}).waitFor();
  const confirmedTime = bookedBy.page.getByText('Kesinleşen zaman',{exact:true}).locator('xpath=following-sibling::dd[1]');
  await confirmedTime.waitFor();
  assert.equal(await confirmedTime.innerText(),shownAt(promised));
  await outcome.scrollIntoViewIfNeeded();
  await bookedBy.page.screenshot({path:join(env.ENG_UI_OUTPUT,'appointment-staff.png')});
  console.log('AK-06 fixed promise T preserved after manager moved to U, both screens warned U was unconfirmed');
}

async function verifyRestore() {
  const restored = new URL(uri);
  restored.pathname = '/servora_med_test_eng_restored856';
  const copy = new Pool({connectionString:restored.href});
  try {
    for (const pool of [db,copy]) {
      await checkLedgerAccess(pool);
      await assertRestoredMeetingHistory(pool);
      await assertRestoredVisitCycles(pool,'snapshot-v1');
    }
    await assertCoreBridgeReady(copy,true,true);
    const current = await readEngDecision(db);
    assert(current.version>0 && !current.enabled);
    assert.deepEqual(await readEngDecision(copy),current);
    for (const table of ['installation_module_state','operator_audit_events']) {
      const sql = 'SELECT to_jsonb(r) AS value FROM '+table+' r ORDER BY to_jsonb(r)::text';
      assert.deepEqual((await copy.query(sql)).rows,await rows(sql));
    }
    console.log('Restored operator state, audit and verified rollout decision match',current);
    assert.deepEqual(await snapshot(copy),await snapshot());
    console.log('FP-15 V13 clean restore, meeting history, cycle evidence and',tables.length,'tables matched');
  } finally {
    await copy.end();
  }
}

try {
  if (process.argv[2] === '--verify-restore') await verifyRestore();
  else await run();
} finally {
  await browser?.close();
  await pausedWeb?.close();
  await web?.close();
  await db.end();
}
