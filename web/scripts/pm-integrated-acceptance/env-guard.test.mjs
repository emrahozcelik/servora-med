// Negative tests for the acceptance environment guard.
// Run: node --test web/scripts/pm-integrated-acceptance/env-guard.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  IDENTITY_KIND,
  checkApiRelease,
  checkDatabaseIdentity,
  checkTargets,
  defaultProbe,
  findOwnedListener,
  loadIdentity,
  resolveSourceSha,
  verifyOwnedProcess,
} from './env-guard.mjs';

const TOKEN = '6f1c2d3e-4a5b-4c6d-8e7f-901234567890';
const SERVER_ROOT = '/acceptance/worktree/server';
const ENV_PATH = '/acceptance/home/server.env';
const identity = {
  kind: IDENTITY_KIND,
  token: TOKEN,
  apiBaseUrl: 'http://127.0.0.1:4173',
  apiPort: 3000,
  dbHost: '127.0.0.1',
  dbPort: 55432,
  dbName: 'servora_med_pm_acceptance',
  dbUser: 'servora_pm_accept',
  serverRoot: SERVER_ROOT,
  serverEnvPath: ENV_PATH,
};
const goodTargets = {
  token: TOKEN,
  baseUrl: 'http://127.0.0.1:4173',
  databaseUrl: 'postgresql://servora_pm_accept:x@127.0.0.1:55432/servora_med_pm_acceptance',
  serverRoot: SERVER_ROOT,
};

const rejects = (fn, code) => assert.throws(fn, (err) => err.code === code, `expected ${code}`);
const rejectsAsync = (p, code) => assert.rejects(p, (err) => err.code === code, `expected ${code}`);

test('accepts the configured acceptance targets', () => {
  checkTargets(identity, goodTargets);
});

test('wrong environment: token, API, database and worktree are refused', () => {
  rejects(() => checkTargets(identity, { ...goodTargets, token: undefined }), 'ACCEPTANCE_TOKEN_MISMATCH');
  rejects(() => checkTargets(identity, { ...goodTargets, baseUrl: 'https://opnex.example' }), 'ACCEPTANCE_API_TARGET');
  rejects(() => checkTargets(identity, { ...goodTargets, baseUrl: 'http://127.0.0.1:5173' }), 'ACCEPTANCE_API_TARGET');
  rejects(() => checkTargets(identity, {
    ...goodTargets,
    databaseUrl: 'postgresql://servora_pm_accept:x@127.0.0.1:5432/servora_med_pm_acceptance',
  }), 'ACCEPTANCE_DB_TARGET');
  rejects(() => checkTargets(identity, {
    ...goodTargets,
    databaseUrl: 'postgresql://servora_pm_accept:x@127.0.0.1:55432/servora_med',
  }), 'ACCEPTANCE_DB_TARGET');
  rejects(() => checkTargets(identity, {
    ...goodTargets,
    databaseUrl: 'postgresql://servora_app:x@127.0.0.1:55432/servora_med_pm_acceptance',
  }), 'ACCEPTANCE_DB_TARGET');
  rejects(() => checkTargets(identity, {
    ...goodTargets,
    databaseUrl: 'postgresql://servora_pm_accept:x@10.0.0.5:55432/servora_med_pm_acceptance',
  }), 'ACCEPTANCE_DB_TARGET');
  rejects(() => checkTargets(identity, { ...goodTargets, databaseUrl: '' }), 'ACCEPTANCE_DB_TARGET');
  rejects(() => checkTargets(identity, { ...goodTargets, serverRoot: '/other/worktree/server' }), 'ACCEPTANCE_WORKTREE');
});

test('identity file must exist, be private and describe an isolated target', () => {
  const home = mkdtempSync(join(tmpdir(), 'pm-guard-'));
  rejects(() => loadIdentity(home), 'ACCEPTANCE_IDENTITY_MISSING');
  const path = join(home, 'acceptance-identity.json');
  writeFileSync(path, JSON.stringify(identity));
  chmodSync(path, 0o644);
  rejects(() => loadIdentity(home), 'ACCEPTANCE_IDENTITY_MODE');
  chmodSync(path, 0o600);
  assert.equal(loadIdentity(home).token, TOKEN);
  writeFileSync(path, JSON.stringify({ ...identity, dbPort: 5432 }));
  rejects(() => loadIdentity(home), 'ACCEPTANCE_IDENTITY_INVALID');
  writeFileSync(path, JSON.stringify({ ...identity, dbName: 'servora_med' }));
  rejects(() => loadIdentity(home), 'ACCEPTANCE_IDENTITY_INVALID');
});

test('database identity: unmarked or other database is refused', async () => {
  const row = { db: identity.dbName, role: identity.dbUser, port: 55432, comment: `servora-pm-acceptance:${TOKEN}` };
  await checkDatabaseIdentity(identity, async () => [row]);
  await rejectsAsync(checkDatabaseIdentity(identity, async () => [{ ...row, comment: null }]), 'ACCEPTANCE_DB_IDENTITY');
  await rejectsAsync(
    checkDatabaseIdentity(identity, async () => [{ ...row, comment: 'servora-pm-acceptance:00000000-0000-0000-0000-000000000000' }]),
    'ACCEPTANCE_DB_IDENTITY',
  );
  await rejectsAsync(checkDatabaseIdentity(identity, async () => [{ ...row, db: 'servora_med' }]), 'ACCEPTANCE_DB_IDENTITY');
  await rejectsAsync(checkDatabaseIdentity(identity, async () => [{ ...row, port: 5432 }]), 'ACCEPTANCE_DB_IDENTITY');
});

test('source SHA has no fixed fallback', () => {
  rejects(() => resolveSourceSha('/nonexistent', () => { throw new Error('not a git repo'); }), 'ACCEPTANCE_SOURCE_SHA');
  rejects(() => resolveSourceSha('/x', () => 'HEAD\n'), 'ACCEPTANCE_SOURCE_SHA');
  assert.equal(resolveSourceSha('/x', () => `${'a'.repeat(40)}\n`), 'a'.repeat(40));
});

test('API must serve the source release', async () => {
  const sha = 'b'.repeat(40);
  const health = (body, status = 200) => async () => ({ status, json: async () => body });
  await checkApiRelease('http://127.0.0.1:4173', sha, health({ releaseSha: sha }));
  await rejectsAsync(checkApiRelease('http://127.0.0.1:4173', sha, health({ releaseSha: 'c'.repeat(40) })), 'ACCEPTANCE_API_RELEASE');
  await rejectsAsync(checkApiRelease('http://127.0.0.1:4173', sha, health({}, 503)), 'ACCEPTANCE_API_RELEASE');
  await rejectsAsync(
    checkApiRelease('http://127.0.0.1:4173', sha, async () => { throw new Error('ECONNREFUSED'); }),
    'ACCEPTANCE_API_RELEASE',
  );
});

const owned = { serverRoot: SERVER_ROOT, serverEnvPath: ENV_PATH, port: 3000 };
const probeFor = (overrides = {}) => ({
  alive: () => true,
  command: () => `node --env-file=${ENV_PATH} dist/index.js`,
  cwd: () => SERVER_ROOT,
  listeners: () => [4242],
  ...overrides,
});

test('process ownership: only the verified acceptance Fastify may be signalled', () => {
  assert.equal(verifyOwnedProcess(4242, owned, probeFor()), 4242);
  rejects(() => verifyOwnedProcess(4242, owned, probeFor({ alive: () => false })), 'ACCEPTANCE_PID_STALE');
  rejects(() => verifyOwnedProcess(4242, owned, probeFor({ command: () => '/usr/bin/postgres -D /data' })), 'ACCEPTANCE_PROCESS_NOT_OWNED');
  rejects(() => verifyOwnedProcess(4242, owned, probeFor({ command: () => 'node --env-file=/other/.env dist/index.js' })), 'ACCEPTANCE_PROCESS_NOT_OWNED');
  rejects(() => verifyOwnedProcess(4242, owned, probeFor({ cwd: () => '/other/server' })), 'ACCEPTANCE_PROCESS_NOT_OWNED');
  rejects(() => verifyOwnedProcess(4242, owned, probeFor({ listeners: () => [] })), 'ACCEPTANCE_PROCESS_NOT_OWNED');
  rejects(() => verifyOwnedProcess(1, owned, probeFor()), 'ACCEPTANCE_PID_INVALID');
  assert.equal(findOwnedListener(3000, owned, probeFor({ listeners: () => [] })), null);
  rejects(() => findOwnedListener(3000, owned, probeFor({ listeners: () => [1111, 2222] })), 'ACCEPTANCE_PROCESS_NOT_OWNED');
});

test('real processes: a stale PID and a foreign live process are refused and left alone', async () => {
  const exited = spawn(process.execPath, ['-e', '0']);
  await new Promise((r) => exited.on('exit', r));
  rejects(() => verifyOwnedProcess(exited.pid, owned), 'ACCEPTANCE_PID_STALE');

  const foreign = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
  try {
    rejects(() => verifyOwnedProcess(foreign.pid, owned), 'ACCEPTANCE_PROCESS_NOT_OWNED');
    assert.doesNotThrow(() => process.kill(foreign.pid, 0), 'the foreign process must still be running');
  } finally {
    foreign.kill('SIGTERM');
  }
});

test('process probe fails closed when lsof or ps cannot run', () => {
  const throwing = (props) => () => { throw Object.assign(new Error('probe'), props); };
  const missing = defaultProbe(throwing({ code: 'ENOENT' }));
  rejects(() => missing.listeners(3000), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  rejects(() => missing.cwd(4242), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  rejects(() => missing.command(4242), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  rejects(() => findOwnedListener(3000, owned, missing), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  // lsof's documented "nothing matched": exit 1 with empty output.
  assert.deepEqual(defaultProbe(throwing({ status: 1, stdout: '' })).listeners(3000), []);
  // Exit 1 with output, other exit codes and signals are failures.
  rejects(() => defaultProbe(throwing({ status: 1, stdout: '123\n' })).listeners(3000), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  rejects(() => defaultProbe(throwing({ status: 2, stdout: '' })).listeners(3000), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  rejects(() => defaultProbe(throwing({ status: null, signal: 'SIGKILL', stdout: '' })).listeners(3000), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  // A cwd lookup never treats "no match" as success.
  rejects(() => defaultProbe(throwing({ status: 1, stdout: '' })).cwd(4242), 'ACCEPTANCE_PROBE_UNAVAILABLE');
  assert.deepEqual(defaultProbe(() => '4242\n').listeners(3000), [4242]);
});
