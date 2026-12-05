// DEMO-RETIRE/B: CRM duplicate source scan before/after migration 080.
//
// Same synthetic data, same schema: migrate 001–079, seed, measure the main
// (079) DUPLICATE_SOURCE_SQL with its data_class predicates; then apply 080 on
// that schema and measure the shipped (080) SQL. 080 drops the partial
// customers_duplicate_source_idx (WHERE data_class='BUSINESS'); the scan must
// keep an index-ordered plan through customers_organization_id_id_key.
//
// Usage (from server/, after npm run build):
//   node --env-file=.env ../docs/evidence/demo-retire-b/performance/crm-source-scan.mjs <out.json>
// Uses only TEST_DATABASE_URL (loopback test DB) and a run-owned schema that is
// dropped at the end.
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const serverDir = path.resolve(fileURLToPath(new URL('../../../../server', import.meta.url)));
const pg = createRequire(path.join(serverDir, 'package.json'))('pg');
const { PostgresMigrationStore } = await import(path.join(serverDir, 'dist/db/index.js'));
const { runMigrations } = await import(path.join(serverDir, 'dist/db/migrate-runner.js'));
const { DUPLICATE_SOURCE_SQL } = await import(path.join(serverDir, 'dist/modules/crm/duplicate-repository.js'));
const { DUPLICATE_LIMITS } = await import(path.join(serverDir, 'dist/modules/crm/duplicate-types.js'));

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('TEST_DATABASE_URL is required');
const out = process.argv[2];

// Verbatim 079 SQL (main before slice B).
const SQL_079 = `SELECT id,name,phone,status FROM customers
  WHERE organization_id=$1 AND data_class='BUSINESS' AND status IN ('prospect','active','inactive')
    AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM customers anchor
      WHERE anchor.organization_id=$1 AND anchor.id=$3 AND anchor.data_class='BUSINESS'))
  ORDER BY id LIMIT $2`;

const schema = `dr_crmscan_${randomUUID().replaceAll('-', '')}`;
const admin = new pg.Pool({ connectionString: url, max: 1 });
const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema},public`, max: 4 });
const source = path.join(serverDir, 'dist/db/migrations');
const dir079 = mkdtempSync(path.join(os.tmpdir(), 'dr-crmscan-'));
for (const file of readdirSync(source)) if (file < '080_') cpSync(path.join(source, file), path.join(dir079, file));

const org = randomUUID();
const foreign = randomUUID();
const POPULATION = 40_000;
const WARMUP = 2;
const SAMPLES = 11;
const quiet = { log() {}, info() {}, warn() {}, error: console.error };

function walk(node, acc) {
  if (node['Index Name']) acc.indexes.add(node['Index Name']);
  acc.nodes.add(node['Node Type']);
  for (const child of node.Plans ?? []) walk(child, acc);
}

async function measure(label, sql, anchor) {
  const params = [org, DUPLICATE_LIMITS.sourceCustomers + 1, anchor];
  const durations = [];
  let rows = 0;
  for (let i = 0; i < WARMUP + SAMPLES; i++) {
    const started = performance.now();
    const result = await pool.query(sql, params);
    const elapsed = performance.now() - started;
    if (i >= WARMUP) durations.push(elapsed);
    rows = result.rowCount;
  }
  const [{ 'QUERY PLAN': [plan] }] = (await pool.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`, params)).rows;
  const acc = { indexes: new Set(), nodes: new Set() };
  walk(plan.Plan, acc);
  durations.sort((a, b) => a - b);
  const pick = (p) => durations[Math.min(durations.length - 1, Math.ceil(durations.length * p) - 1)];
  return {
    label, anchor: anchor ? 'present' : 'null', rows, samples: SAMPLES,
    p50Ms: pick(0.5), p95Ms: pick(0.95),
    planningMs: plan['Planning Time'], executionMs: plan['Execution Time'],
    sharedHits: plan.Plan['Shared Hit Blocks'], sharedReads: plan.Plan['Shared Read Blocks'],
    tempReads: plan.Plan['Temp Read Blocks'], tempWrites: plan.Plan['Temp Written Blocks'],
    topNode: plan.Plan['Node Type'], nodes: [...acc.nodes].sort(), indexes: [...acc.indexes].sort(),
    plan,
  };
}

const report = { schemaOwner: 'run', population: { org: POPULATION, foreignOrg: POPULATION }, limit: DUPLICATE_LIMITS.sourceCustomers + 1 };
try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await runMigrations({ migrationsDirectory: dir079, store: new PostgresMigrationStore(pool), logger: quiet });
  await pool.query("INSERT INTO organizations(id,name) VALUES ($1,'CRM scan'),($2,'CRM scan foreign')", [org, foreign]);
  // Statuses rotate prospect/active/inactive; both orgs share the same shape.
  for (const owner of [org, foreign]) {
    await pool.query(
      `INSERT INTO customers(id,organization_id,name,customer_type,status,phone)
       SELECT gen_random_uuid(), $1, 'Klinik ' || (g/2), 'clinic',
              (ARRAY['prospect','active','inactive'])[1 + g % 3], '+90532' || lpad(g::text,7,'0')
       FROM generate_series(1,$2::int) g`, [owner, POPULATION],
    );
  }
  const anchor = (await pool.query('SELECT id FROM customers WHERE organization_id=$1 ORDER BY id OFFSET 777 LIMIT 1', [org])).rows[0].id;
  await pool.query('ANALYZE customers');
  const before = { indexes: (await pool.query("SELECT indexname FROM pg_indexes WHERE schemaname=$1 AND tablename='customers' ORDER BY 1", [schema])).rows.map(r => r.indexname) };
  before.null = await measure('079 source scan, no anchor', SQL_079, null);
  before.anchor = await measure('079 source scan, anchor', SQL_079, anchor);

  await runMigrations({ migrationsDirectory: source, store: new PostgresMigrationStore(pool), logger: quiet });
  await pool.query('ANALYZE customers');
  const after = { indexes: (await pool.query("SELECT indexname FROM pg_indexes WHERE schemaname=$1 AND tablename='customers' ORDER BY 1", [schema])).rows.map(r => r.indexname) };
  after.null = await measure('080 source scan, no anchor', DUPLICATE_SOURCE_SQL, null);
  after.anchor = await measure('080 source scan, anchor', DUPLICATE_SOURCE_SQL, anchor);

  const server = (await pool.query("SELECT current_setting('server_version') AS v, current_setting('work_mem') AS w, current_setting('jit') AS j")).rows[0];
  Object.assign(report, {
    environment: { postgres: server.v, workMem: server.w, jit: server.j, node: process.version, arch: process.arch },
    before, after,
  });
  for (const side of [before, after]) for (const key of ['null', 'anchor']) {
    if (side[key].rows !== DUPLICATE_LIMITS.sourceCustomers + 1) throw new Error(`${side[key].label}: expected limit rows`);
    if (side[key].nodes.includes('Sort') || side[key].tempWrites) throw new Error(`${side[key].label}: unbounded sort`);
  }
  if (!after.null.indexes.includes('customers_organization_id_id_key')) throw new Error('080 scan does not use customers_organization_id_id_key');
  if (after.indexes.includes('customers_duplicate_source_idx')) throw new Error('080 left customers_duplicate_source_idx');
} finally {
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
  rmSync(dir079, { recursive: true, force: true });
}

const summary = (m) => `${m.label}: rows=${m.rows} p50=${m.p50Ms.toFixed(2)}ms p95=${m.p95Ms.toFixed(2)}ms exec=${m.executionMs}ms hits=${m.sharedHits} temp=${m.tempReads}/${m.tempWrites} nodes=${m.nodes.join(',')} idx=${m.indexes.join(',')}`;
for (const m of [report.before.null, report.before.anchor, report.after.null, report.after.anchor]) console.log(summary(m));
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
