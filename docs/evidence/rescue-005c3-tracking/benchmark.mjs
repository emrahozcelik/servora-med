import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { PostgresMigrationStore } from '../../../server/dist/db/index.js';
import { runMigrations } from '../../../server/dist/db/migrate-runner.js';
import { PostgresInterventionTrackingReader } from '../../../server/dist/modules/job-cards/intervention-tracking-repository.js';
import { InterventionTrackingService } from '../../../server/dist/modules/job-cards/intervention-tracking.js';

const require = createRequire(new URL('../../../server/package.json', import.meta.url));
const { Pool } = require('pg');
const database = URL.parse(process.env.TEST_DATABASE_URL ?? '');
if (!database || !['postgres:', 'postgresql:'].includes(database.protocol)
    || !['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname)
    || !database.username || !database.password || !/^\/servora_med_test_[a-z0-9_]+$/.test(database.pathname)
    || database.search || database.hash) {
  throw Error('The tracking benchmark requires a password-bearing, isolated loopback PostgreSQL URL without options or fragments.');
}

const now = new Date('2026-12-02T12:00:00Z');
const observed = '2026-12-02T11:00:00.000Z';
const schema = 'c3bench_' + randomUUID().replaceAll('-', '');
const admin = new Pool({ connectionString: database.href });
const pool = new Pool({
  connectionString: database.href,
  options: '-c search_path=' + schema + ',public -c statement_timeout=120000',
});

async function fixture(n) {
  const { rows: [org] } = await pool.query(
    "INSERT INTO organizations (name, timezone) VALUES ($1, 'UTC') RETURNING id",
    ['C3 synthetic benchmark ' + n],
  );
  const { rows: [staff, manager] } = await pool.query(
    `INSERT INTO users (organization_id, name, email, password_hash, role, is_active)
     VALUES ($1,'Benchmark staff',$2,'test-hash','STAFF',true),
            ($1,'Benchmark manager',$3,'test-hash','MANAGER',true) RETURNING id`,
    [org.id, randomUUID() + '@test.local', randomUUID() + '@test.local'],
  );
  const { rows: [customer] } = await pool.query(
    `INSERT INTO customers (organization_id, name, customer_type, status)
     VALUES ($1,'Synthetic clinic','clinic','active') RETURNING id`, [org.id],
  );
  await pool.query(
    `INSERT INTO job_cards
       (organization_id, type, title, status, assigned_to, created_by, customer_id, scheduled_at, scheduled_ends_at)
     SELECT $1,'PRODUCT_DELIVERY','Synthetic delivery','NEW',$2,$3,$4,
            $5::timestamptz + interval '3 hours',$5::timestamptz + interval '4 hours'
       FROM generate_series(1,$6::int)`,
    [org.id, staff.id, manager.id, customer.id, now, n],
  );
  await pool.query(
    `WITH jobs AS (
       SELECT id, row_number() OVER (ORDER BY id) AS rn FROM job_cards WHERE organization_id = $1
     ), historical AS (
       INSERT INTO job_card_assignment_offers
         (id,organization_id,job_card_id,assignee_user_id,opened_by,opened_at,opened_reason,
          acceptance_due_at,state,closed_at,closed_by,close_reason,close_text)
       SELECT md5(j.id::text || ':offer:' || i)::uuid,$1::uuid,j.id,$2::uuid,$3::uuid,
              $4::text::timestamptz - i * interval '1 day',
              'REOFFER',$4::text::timestamptz - i * interval '1 day' + interval '4 hours',
              'DECLINED',$4::text::timestamptz - i * interval '1 day' + interval '1 hour',$2::uuid,'OTHER','Synthetic refusal'
         FROM jobs j CROSS JOIN generate_series(1,4) AS i
       RETURNING id, organization_id, job_card_id, opened_at
     ), opened AS (
       INSERT INTO job_card_assignment_offers
         (organization_id,job_card_id,assignee_user_id,opened_by,opened_at,opened_reason,acceptance_due_at,state)
       SELECT $1::uuid,j.id,$2::uuid,$3::uuid,$4::text::timestamptz,
              CASE WHEN j.rn % 50 = 0 THEN 'REASSIGN' ELSE 'CREATE' END,
              $5::timestamptz + interval '30 minutes' + j.rn * interval '1 microsecond','OPEN'
         FROM jobs j WHERE j.rn % 10 = 0
       RETURNING id, organization_id, job_card_id, opened_at, opened_reason
     )
     INSERT INTO job_card_activity_logs (organization_id,job_card_id,actor_id,event_type,metadata,created_at)
     SELECT h.organization_id,h.job_card_id,$3::uuid,'JOB_ASSIGNMENT_OFFER_OPENED',
            jsonb_build_object('offerId',h.id),h.opened_at FROM historical h
     UNION ALL
     SELECT o.organization_id,o.job_card_id,$3::uuid,'JOB_ASSIGNMENT_OFFER_OPENED',
            jsonb_build_object('offerId',o.id) ||
              CASE WHEN o.opened_reason = 'REASSIGN' THEN jsonb_build_object('recovery',
                jsonb_build_object('v',1,'observedAt',$4::text,'sources',
                  jsonb_build_array(jsonb_build_object('kind','OFFER','role','INTERVENED',
                                                        'id',md5(o.job_card_id::text || ':offer:1')::uuid,
                                                        'state','DECLINED'))))
                ELSE '{}'::jsonb END,
            o.opened_at
       FROM opened o`,
    [org.id, staff.id, manager.id, observed, now],
  );
  return { organizationId: org.id, id: manager.id, role: 'MANAGER' };
}

const plans = {};
let statement;
let reads = 0;
const instrumented = {
  query(text, values) {
    statement = { text, values };
    reads += 1;
    return pool.query(text, values);
  },
};
const service = new InterventionTrackingService(new PostgresInterventionTrackingReader(instrumented), () => now);

function indexes(node) {
  return [
    ...(node['Index Name'] ? [node['Index Name']] : []),
    ...(node.Plans ?? []).flatMap(indexes),
  ];
}

async function measure(actor, label, query, expectedTotal) {
  const timings = [];
  let page;
  for (let i = 0; i < 13; i += 1) {
    reads = 0;
    const start = performance.now();
    page = await service.list(actor, query);
    if (reads !== 1 || page.totalJobs !== expectedTotal || page.items.length !== 10) {
      throw Error('Unexpected benchmark query count or cohort');
    }
    if (i >= 2) timings.push(performance.now() - start);
  }
  timings.sort((a, b) => a - b);
  const { rows } = await pool.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + statement.text, statement.values);
  const plan = rows[0]['QUERY PLAN'][0];
  plans[label] = plan;
  console.log('C3_BENCHMARK ' + JSON.stringify({
    label, reads, samples: timings.length, planningMs: plan['Planning Time'], p50Ms: timings[5], p95Ms: timings[10], planMs: plan['Execution Time'],
    total: page.totalJobs, returned: page.items.length, bytes: Buffer.byteLength(JSON.stringify(page)),
    sharedHit: plan.Plan['Shared Hit Blocks'], sharedRead: plan.Plan['Shared Read Blocks'],
    tempRead: plan.Plan['Temp Read Blocks'], tempWritten: plan.Plan['Temp Written Blocks'], indexes: [...new Set(indexes(plan.Plan))],
  }));
  return page;
}

let ownsSchema = false;
try {
  const { rows: [version] } = await admin.query('SHOW server_version_num');
  if (!/^17[0-9]{4}$/.test(version.server_version_num)) throw Error('PostgreSQL 17 is required.');
  await admin.query('CREATE SCHEMA ' + schema);
  ownsSchema = true;
  await runMigrations({
    migrationsDirectory: fileURLToPath(new URL('../../../server/src/db/migrations', import.meta.url)),
    store: new PostgresMigrationStore(pool),
  });
  const cohorts = [[1200, await fixture(1200)], [12000, await fixture(12000)]];
  await pool.query('ANALYZE');
  for (const [n, actor] of cohorts) {
    const first = await measure(actor, n + ' first', { limit: '10' }, n / 50);
    if (!first.nextCursor) throw Error('Benchmark fixture did not produce a second page');
    await measure(actor, n + ' next', { limit: '10', cursor: first.nextCursor }, n / 50);
  }
} finally {
  await pool.end();
  if (ownsSchema) await admin.query('DROP SCHEMA ' + schema + ' CASCADE');
  await admin.end();
}

if (process.argv[2]) writeFileSync(process.argv[2], gzipSync(JSON.stringify(plans, null, 2)));
