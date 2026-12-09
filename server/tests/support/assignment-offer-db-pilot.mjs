import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client } from 'pg';

// Opt-in two-worker A5 pilot. Both URLs must identify the same disposable local cluster.
const server = fileURLToPath(new URL('../../', import.meta.url));
const testFile = 'tests/job-card-assignment-offer-postgres.test.ts';
const testSuites = ['JOB-010 release 2b — assignment offer', 'A5 deadline arbitration'];
const testName = 'A5: a reservation taken before the deadline wins over a finalize after it';
const connectionTimeoutMillis = 3_000;
const query_timeout = 10_000;

function fixtureUrl(value) {
  const url = new URL(value ?? '');
  if (url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' || !url.port
    || !url.password || url.search || url.hash) {
    throw new Error('Expected an explicit loopback PostgreSQL fixture URL');
  }
  return url;
}

function fixtureConfig() {
  const admin = fixtureUrl(process.env.BR5_ASSIGNMENT_PILOT_ADMIN_URL);
  const worker = fixtureUrl(process.env.BR5_ASSIGNMENT_PILOT_WORKER_URL);
  const match = /^\/br5_assignment_pilot_([a-f0-9]{12})$/.exec(admin.pathname);
  if (!match || worker.host !== admin.host || worker.pathname !== admin.pathname
    || admin.username !== `br5_a5_${match[1]}` || worker.username !== `br5_a5_worker_${match[1]}`) {
    throw new Error('Expected a dedicated fixture database and separate run-scoped roles');
  }
  return { admin, worker, runId: match[1] };
}

async function verifyRoles(client, { admin, worker }) {
  const { rows: [row] } = await client.query(`
    SELECT current_database() AS database, current_user AS username,
      pg_get_userbyid(d.datdba) = current_user AS owns_database,
      a.rolcreatedb AS admin_createdb, NOT w.rolcreatedb AS worker_restricted,
      NOT (a.rolsuper OR a.rolcreaterole OR a.rolreplication OR a.rolbypassrls OR
           w.rolsuper OR w.rolcreaterole OR w.rolreplication OR w.rolbypassrls) AS scoped,
      NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member IN (a.oid, w.oid)) AS no_memberships
    FROM pg_database d JOIN pg_roles a ON a.rolname = current_user
    JOIN pg_roles w ON w.rolname = $1
    WHERE d.datname = current_database() AND a.rolcanlogin AND w.rolcanlogin`, [worker.username]);
  if (row?.database !== admin.pathname.slice(1) || row.username !== admin.username
    || !row.owns_database || !row.admin_createdb || !row.worker_restricted || !row.scoped || !row.no_memberships) {
    throw new Error('Fixture role or database ownership check failed');
  }
}

async function databaseIdentity(client, name) {
  const { rows: [row] } = await client.query(
    'SELECT oid::text, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1', [name],
  );
  return row;
}

function log(event, details) {
  console.log(JSON.stringify({ event, ...details }));
}

function terminateWorker(child, signal) {
  if (child.pid === undefined) return;
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

function hasPassedSelectedTest(report) {
  if (report?.success !== true || report.numPassedTests !== 1 || report.numFailedTests !== 0
    || !Array.isArray(report.testResults) || report.testResults.length !== 1) return false;
  const [file] = report.testResults;
  if (file?.name !== resolve(server, testFile) || !Array.isArray(file.assertionResults)) return false;

  const selected = file.assertionResults.filter(test => test?.title === testName
    && Array.isArray(test.ancestorTitles)
    && test.ancestorTitles.length === testSuites.length
    && testSuites.every((suite, index) => suite === test.ancestorTitles[index]));
  return selected.length === 1 && selected[0].status === 'passed'
    && file.assertionResults.filter(test => test?.status === 'passed').length === 1;
}

async function runWorker(database, workerUrl, children, reportPath) {
  const url = new URL(workerUrl);
  url.pathname = `/${database}`;
  const child = spawn(process.execPath, [resolve(server, 'node_modules/vitest/vitest.mjs'), 'run',
    '--config', 'vitest.ci.config.ts', testFile, '-t', testName,
    '--reporter=dot', '--reporter=json', `--outputFile.json=${reportPath}`], {
    cwd: server,
    detached: true,
    stdio: 'inherit',
    env: { PATH: process.env.PATH, LANG: process.env.LANG, CI: 'true', NODE_ENV: 'test',
      DATABASE_URL: url.href, TEST_DATABASE_URL: url.href },
  });
  children.add(child);
  const deadline = setTimeout(() => terminateWorker(child, 'SIGKILL'), 60_000);
  try {
    log('worker_started', { database, pid: child.pid });
    const result = await new Promise((done, fail) => {
      child.once('error', fail);
      child.once('close', (code, signal) => done({ code, signal }));
    });
    log('worker_finished', { database, ...result });
    if (result.code !== 0) throw new Error(`A5 fixture worker failed: ${result.signal ?? result.code}`);

    const report = JSON.parse(await readFile(reportPath, 'utf8'));
    if (!hasPassedSelectedTest(report)) {
      throw new Error(`Expected exactly one passing A5 test for ${database}`);
    }
    log('worker_test_verified', { database, title: testName });
  } finally {
    clearTimeout(deadline);
    terminateWorker(child, 'SIGKILL');
    children.delete(child);
  }
}

async function pilot() {
  const config = fixtureConfig();
  const client = new Client({ connectionString: config.admin.href, connectionTimeoutMillis, query_timeout });
  const children = new Set();
  const owned = new Map();
  const reportDirectory = await mkdtemp(resolve(tmpdir(), 'br5-a5-'));
  let interrupted;
  const interrupt = (signal) => {
    interrupted = signal;
    for (const child of children) terminateWorker(child, signal);
  };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    await client.connect();
    await client.query("SET statement_timeout = '8s'");
    await client.query("SET lock_timeout = '3s'");
    await verifyRoles(client, config);
    for (let worker = 1; worker <= 2; worker++) {
      if (interrupted) throw new Error(`Fixture pilot interrupted: ${interrupted}`);
      const name = `br5_a5_${config.runId}_${worker}_${randomBytes(8).toString('hex')}`;
      await client.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
      const identity = await databaseIdentity(client, name);
      if (identity?.owner !== config.admin.username) throw new Error('Created fixture ownership mismatch');
      owned.set(name, identity.oid);
      await client.query(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC`);
      await client.query(`GRANT CONNECT, CREATE ON DATABASE ${name} TO ${config.worker.username}`);
      log('database_created', { name, oid: identity.oid, worker });
    }

    if (interrupted) throw new Error(`Fixture pilot interrupted: ${interrupted}`);
    const results = await Promise.allSettled([...owned.keys()].map(name =>
      runWorker(name, config.worker, children, resolve(reportDirectory, `${name}.json`))));
    const failures = results.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
    if (interrupted || failures.length) throw new AggregateError(failures, `A5 fixture pilot failed${interrupted ? `: ${interrupted}` : ''}`);
  } finally {
    try {
      const cleanup = await Promise.allSettled([...owned].map(async ([name, oid]) => {
        const began = performance.now();
        const identity = await databaseIdentity(client, name);
        if (identity?.oid !== oid || identity.owner !== config.admin.username) {
          throw new Error('Refusing to remove a database outside this pilot');
        }
        const { rows: [{ bytes }] } = await client.query('SELECT pg_database_size($1)::text AS bytes', [name]);
        await client.query(`DROP DATABASE ${name} WITH (FORCE)`);
        if (await databaseIdentity(client, name)) throw new Error('Fixture database residue after cleanup');
        log('database_removed', { name, oid, bytes, cleanupMs: Math.round(performance.now() - began) });
      }));
      const failures = cleanup.flatMap(result => result.status === 'rejected' ? [result.reason] : []);
      if (failures.length) throw new AggregateError(failures, 'A5 fixture cleanup failed');
    } finally {
      try {
        await Promise.all([client.end(), rm(reportDirectory, { recursive: true, force: true })]);
      } finally {
        process.off('SIGINT', interrupt);
        process.off('SIGTERM', interrupt);
      }
    }
  }
}

pilot().catch(error => {
  console.error(error.message);
  if (error instanceof AggregateError) {
    for (const cause of error.errors) console.error(cause.message);
  }
  process.exitCode = 1;
});
