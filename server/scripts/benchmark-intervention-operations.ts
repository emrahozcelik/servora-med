import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Pool } from 'pg';
import { PostgresInterventionOperationsReportReader } from '../src/modules/job-cards/intervention-operations-report-repository.js';
import { InterventionOperationsReportService } from '../src/modules/job-cards/intervention-operations-report.js';
import { insertProofOrg, insertProofUser, withIntentSchema } from '../tests/support/lifecycle-intent-harness.js';
import { seedInterventionOperationsProfile } from '../tests/support/intervention-operations-profile.js';
import {
  parseTestDatabaseUrl, validateTestDatabaseCredentials, validateTestDatabaseHost, validateTestDatabaseIdentity,
} from './test-env-contract.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
assert.ok(databaseUrl, 'TEST_DATABASE_URL is required');
const database = parseTestDatabaseUrl(databaseUrl);
const connection = new URL(database.raw);
assert.ok(!connection.search && !connection.hash, 'TEST_DATABASE_URL must omit benchmark connection options and fragments');
validateTestDatabaseHost(database, { ci: false });
validateTestDatabaseCredentials(database);
validateTestDatabaseIdentity(database, { ci: false });
const preflight = new Pool({ connectionString: database.raw });
try {
  const { rows: [version] } = await preflight.query('SHOW server_version_num');
  assert.match(version.server_version_num, /^17[0-9]{4}$/);
} finally {
  await preflight.end();
}

const clock = new Date('2026-12-02T12:00:00Z');
const plans: Record<string, unknown> = {};

async function fixture(pool: Pool, jobs: number, mixed: boolean) {
  const organizationId = await insertProofOrg(pool, 'Synthetic JOB-018 benchmark');
  await pool.query("UPDATE organizations SET timezone = 'UTC' WHERE id = $1", [organizationId]);
  const managerId = await insertProofUser(pool, organizationId, 'MANAGER');
  const staffId = await insertProofUser(pool, organizationId, 'STAFF');
  const manager = { organizationId, id: managerId, role: 'MANAGER' as const };
  const dataset = mixed ? (await pool.query<{ id: string }>(
    "INSERT INTO demo_datasets (organization_id, dataset_key, seed_version, created_by) VALUES ($1,'profile','v1',$2) RETURNING id",
    [organizationId, managerId],
  )).rows[0]!.id : null;
  await seedInterventionOperationsProfile(pool, { organizationId, manager, staffId }, jobs, dataset);
  await pool.query('ANALYZE job_cards, job_card_assignment_offers, job_card_activity_logs, job_card_change_requests');
  return manager;
}

await withIntentSchema(database.raw, async pool => {
  await pool.query("SET statement_timeout = '120s'");
  const { rows: [environment] } = await pool.query(
    "SELECT current_setting('server_version') AS postgres, current_setting('jit') AS jit, current_setting('work_mem') AS work_mem",
  );
  assert.match(environment.postgres, /^17\./);
  console.info('JOB018_ENV ' + JSON.stringify({ ...environment, node: process.version, arch: process.arch }));
  let reads = 0;
  let statement: { sql: string; values: unknown[] } | undefined;
  const instrumented = {
    query(sql: string, values: unknown[]) {
      reads += 1;
      statement = { sql, values };
      return pool.query(sql, values);
    },
  } as Pool;
  const service = new InterventionOperationsReportService(
    new PostgresInterventionOperationsReportReader(instrumented), () => clock,
  );

  async function measure(
    actor: Awaited<ReturnType<typeof fixture>>, label: string, query: Record<string, string>,
  ) {
    const timings: number[] = [];
    let page: Awaited<ReturnType<typeof service.list>> | undefined;
    for (let run = 0; run < 13; run += 1) {
      reads = 0;
      const start = performance.now();
      page = await service.list(actor, query);
      const elapsed = performance.now() - start;
      assert.equal(reads, 1, label);
      assert.equal(page.detail?.items.length, 25, label);
      if (run >= 2) timings.push(elapsed);
    }
    assert.ok(page?.detail && statement, label);
    const { rows } = await pool.query(
      'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + statement.sql, statement.values,
    );
    const [profile] = rows[0]['QUERY PLAN'];
    const plan = profile.Plan;
    assert.equal(plan['Actual Rows'], 1, label);
    timings.sort((a, b) => a - b);
    plans[label] = profile;
    console.info('JOB018_BENCHMARK ' + JSON.stringify({
      label, reads, samples: timings.length, p50Ms: timings[5], p95Ms: timings[10],
      planningMs: profile['Planning Time'], executionMs: profile['Execution Time'],
      jitMs: profile.JIT?.Timing.Total ?? 0, sharedHits: plan['Shared Hit Blocks'],
      sharedReads: plan['Shared Read Blocks'], tempReads: plan['Temp Read Blocks'],
      tempWrites: plan['Temp Written Blocks'], total: page.detail.total, returned: page.detail.items.length,
      bytes: Buffer.byteLength(JSON.stringify(page)),
    }));
    return page;
  }

  async function pages(
    actor: Awaited<ReturnType<typeof fixture>>, label: string, days: number, dataScope: string, metric = 'REASONS',
  ) {
    const first = await measure(actor, label + ' first', {
      fromDate: days === 31 ? '2026-11-02' : '2026-11-26', toDate: '2026-12-02', metric, dataScope,
    });
    assert.ok(first.detail?.nextCursor);
    const next = await measure(actor, label + ' next', { cursor: first.detail.nextCursor });
    assert.deepEqual(next.summary, first.summary);
    assert.equal(next.detail?.total, first.detail.total);
    assert.equal(new Set([...first.detail.items, ...next.detail!.items].map(row => row.sourceId)).size, 50);
    return first;
  }

  for (const jobs of [310, 3100]) {
    const actor = await fixture(pool, jobs, false);
    const first = await pages(actor, '006A fixture ' + jobs + ' 31d ALL', 31, 'ALL');
    assert.equal(first.summary.reasons.totalJobs, jobs);
  }
  for (const jobs of [3100, 12400]) {
    const actor = await fixture(pool, jobs, true);
    for (const days of [7, 31]) {
      const totals = [];
      for (const scope of ['ALL', 'BUSINESS', 'DEMO']) {
        const page = await pages(actor, 'mixed ' + jobs + ' ' + days + 'd ' + scope, days, scope);
        totals.push(page.summary.reasons.totalJobs);
      }
      const [all, business, demo] = totals;
      assert.equal(all, business + demo);
    }
    if (jobs === 12400) await pages(actor, 'mixed 12400 31d ALL REPEAT', 31, 'ALL', 'REPEAT');
  }
});

if (process.argv[2]) writeFileSync(process.argv[2], gzipSync(JSON.stringify(plans, null, 2)));
