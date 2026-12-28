import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { PostgresMigrationStore } from '../../../server/dist/db/index.js';
import { runMigrations } from '../../../server/dist/db/migrate-runner.js';
import { PostgresInterventionHistoryReader } from '../../../server/dist/modules/job-cards/intervention-history-repository.js';
import { InterventionHistoryService } from '../../../server/dist/modules/job-cards/intervention-history.js';

const require = createRequire(new URL('../../../server/package.json', import.meta.url));
const { Pool } = require('pg');

const database = new URL(process.env.TEST_DATABASE_URL);
const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname);
if (!loopback || !/^\/servora_med_test_[a-z0-9_]+$/.test(database.pathname)) {
  throw Error('The history benchmark requires an isolated loopback test database.');
}
const now = new Date('2026-12-01T14:00:00Z');
const db = new Pool({ connectionString: database.href });
const schema = 'c1bench_' + randomUUID().replaceAll('-', '');
const pool = new Pool({ connectionString: database.href, options: '-c search_path=' + schema + ',public -c statement_timeout=10000' });

async function fixture(n) {
  const { rows: [org] } = await pool.query(
    "INSERT INTO organizations (name, timezone) VALUES ($1,'UTC') RETURNING id",
    ['C1 synthetic benchmark ' + n],
  );
  async function user(role) {
    return (await pool.query(
      "INSERT INTO users (organization_id,name,email,password_hash,role,is_active) VALUES ($1,$2,$3,'test-hash',$4,true) RETURNING id",
      [org.id,'Synthetic ' + role,randomUUID() + '@test.local',role]
    )).rows[0].id;
  }
  const staff = await user('STAFF'), manager = await user('MANAGER');
  const { rows: [customer] } = await pool.query(
    "INSERT INTO customers (organization_id,name,customer_type,status) VALUES ($1,'Synthetic clinic','clinic','active') RETURNING id",
    [org.id]
  );
  await pool.query(
    "INSERT INTO job_cards (organization_id,type,title,status,assigned_to,created_by,customer_id,engagement_kind,scheduled_at,scheduled_ends_at) " +
    "SELECT $1,'SALES_MEETING','Synthetic visit','NEW',$2,$3,$4,'CUSTOMER_VISIT',$5::timestamptz+interval '2 hours',$5::timestamptz+interval '3 hours' FROM generate_series(1,$6::int)",
    [org.id,staff,manager,customer.id,now,n]
  );
  await pool.query(`
    WITH jobs AS (SELECT id, row_number() OVER (ORDER BY id) rn FROM job_cards WHERE organization_id=$1),
    seeds AS (
      SELECT j.*, i, $4::timestamptz - ((rn%90 || ' days')::interval) - ((i*12 + rn%200 || ' minutes')::interval) due_at,
             CASE i WHEN 1 THEN 'OPEN' WHEN 2 THEN 'DECLINED'
               ELSE CASE rn%4 WHEN 0 THEN 'WITHDRAWN' WHEN 1 THEN 'RELEASED' WHEN 2 THEN 'WITHDRAWN' ELSE 'EXPIRED' END END state
        FROM jobs j CROSS JOIN generate_series(1,3) i
    )
    INSERT INTO job_card_assignment_offers
      (organization_id,job_card_id,assignee_user_id,opened_by,opened_at,opened_reason,
       acceptance_due_at,urgent_reason,state,closed_at,closed_by,close_reason,close_text)
    SELECT $1::uuid,id,$2::uuid,$3::uuid,due_at-interval '2 hours','CREATE',due_at,
      CASE WHEN state='WITHDRAWN' AND rn%4=2 THEN 'SHORT_NOTICE' END,
      state,
      CASE WHEN state='OPEN' THEN NULL
        WHEN state='EXPIRED' OR (state='WITHDRAWN' AND rn%4=0) THEN due_at+interval '5 hours'
        ELSE due_at-interval '2 minutes' END,
      CASE WHEN state IN ('OPEN','EXPIRED') THEN NULL WHEN state='WITHDRAWN' THEN $3::uuid ELSE $2::uuid END,
      CASE WHEN state='WITHDRAWN' THEN 'CANCELLED' WHEN state IN ('DECLINED','RELEASED') THEN 'OTHER' END,
      CASE WHEN state IN ('DECLINED','RELEASED') THEN 'Synthetic answer' END
    FROM seeds`,[org.id,staff,manager,now]);
  await pool.query(`
    WITH jobs AS (SELECT id, row_number() OVER (ORDER BY id) rn FROM job_cards WHERE organization_id=$1)
    INSERT INTO job_card_change_requests
      (organization_id,job_card_id,requested_by,requested_at,job_status_at_request,reason_code,
       reason_text,client_action_id,state,resolved_at,resolved_by,resolution)
    SELECT $1::uuid,id,$2::uuid,$4::timestamptz-((rn%90+1||' days')::interval),'NEW','OTHER',
      'Synthetic request',id::text,'CLOSED',$4::timestamptz-((rn%90||' days')::interval),$3::uuid,'RESCHEDULED'
      FROM jobs WHERE rn%3=0`,[org.id,staff,manager,now]);
  return {organizationId:org.id,id:manager,role:'MANAGER'};
}

let lastSql;
function instrumentation(target) {
  return new Proxy(target,{get(target, key){
    if(key==='connect') return async(...args)=>instrumentation(await target.connect(...args));
    if(key==='query') return (...args)=>{
      const sql=typeof args[0]==='string'?args[0]:args[0]?.text;
      if (sql?.includes('job_card_assignment_offers')) lastSql=typeof args[0]==='string'
        ? {text:sql,values:args[1]} : {text:sql,values:args[0].values};
      return target.query(...args);
    };
    const value=target[key]; return typeof value==='function'?value.bind(target):value;
  }});
}
function flatten(node) {
  return [{name:node['Index Name']??node['Node Type'],rows:node['Actual Rows'],loops:node['Actual Loops']}]
    .concat((node.Plans??[]).flatMap(flatten));
}
const results=[];
try {
  await db.query('CREATE SCHEMA ' + schema);
  await runMigrations({
    migrationsDirectory: fileURLToPath(new URL('../../../server/src/db/migrations', import.meta.url)),
    store:new PostgresMigrationStore(pool),
  });
  const actors=[await fixture(1200),await fixture(12000)];
  await pool.query('ANALYZE');
  const service=new InterventionHistoryService(new PostgresInterventionHistoryReader(instrumentation(pool)),()=>now);
  async function measure(actor,scenario,query){
    const samples=[];
    let page;
    for(let i=0;i<13;i++){
      const start=performance.now();
      page=await service.list(actor,query);
      if(i>=2) samples.push(performance.now()-start);
    }
    if (!lastSql) throw Error('History SQL capture missing');
    const {rows}=await pool.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) '+lastSql.text,lastSql.values);
    const plan=rows[0]['QUERY PLAN'][0];
    samples.sort((a,b)=>a-b);
    return {scenario, p50Ms:samples[5],p95Ms:samples[10], total:page.totalEpisodes, returned:page.items.length,
      bytes:Buffer.byteLength(JSON.stringify(page)),planMs:plan['Execution Time'],
      buffers:{sharedHit:plan.Plan['Shared Hit Blocks'], sharedRead:plan.Plan['Shared Read Blocks'],
        tempWritten:plan.Plan['Temp Written Blocks']}, nodes:flatten(plan.Plan)};
  }
  for (const [index,actor] of actors.entries()){
    const label=index?'large':'small';
    const narrow={fromDate:'2026-12-01',toDate:'2026-12-01',limit:'100'};
    const broad={fromDate:'2026-11-01',toDate:'2026-12-01',limit:'100'};
    results.push(await measure(actor,label+' narrow',narrow));
    const result=await service.list(actor,broad);
    results.push(await measure(actor,label+' broad first',broad));
    results.push(await measure(actor,label+' broad next',{cursor:result.nextCursor,limit:'100'}));
    results.push(await measure(actor,label+' broad request',{...broad,filter:'CHANGE_REQUEST'}));
    await pool.query(
      "UPDATE job_card_assignment_offers SET state='EXPIRED',closed_at=$2::timestamptz " +
      "WHERE organization_id=$1 AND state='OPEN' AND acceptance_due_at <= $2::timestamptz",
      [actor.organizationId,now],
    );
    const after=await measure(actor,label+' post-worker broad',broad);
    if(after.total!==result.totalEpisodes) throw Error('Expiry materialization changed cohort');
    results.push(after);
  }
  console.log('C1_BENCHMARK ' + JSON.stringify(results));
} finally {
  await pool.end();
  await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
  await db.end();
}
