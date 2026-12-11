// Fail-closed target checks for the PM integrated acceptance runners.
//
// The runners change passwords, insert a second organization directly and
// stop/start Fastify processes. They may do that only against the isolated
// acceptance environment that was explicitly set up for them. The identity
// of that environment lives outside the repository in
// <ACCEPT_HOME>/acceptance-identity.json (mode 0600). The same random token
// is stored in the acceptance server.env (PM_ACCEPTANCE_TOKEN) and as the
// comment of the acceptance database, so a runner started with another env
// file, or pointed at another database, API or process, stops before it
// writes anything.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export const IDENTITY_KIND = 'servora-pm-integrated-acceptance';
const DB_COMMENT_PREFIX = 'servora-pm-acceptance:';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', '[::1]', 'localhost']);
const TOKEN_PATTERN = /^[0-9a-f-]{36}$/;

export class AcceptanceGuardError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'AcceptanceGuardError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new AcceptanceGuardError(code, message);
}

export function loadIdentity(acceptHome) {
  const path = resolve(acceptHome, 'acceptance-identity.json');
  let stat;
  try {
    stat = statSync(path);
  } catch {
    fail('ACCEPTANCE_IDENTITY_MISSING', `no identity file at ${path}`);
  }
  if ((stat.mode & 0o077) !== 0) {
    fail('ACCEPTANCE_IDENTITY_MODE', 'identity file must not be readable by group or others');
  }
  let identity;
  try {
    identity = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    fail('ACCEPTANCE_IDENTITY_INVALID', 'identity file is not valid JSON');
  }
  validateIdentity(identity);
  return identity;
}

export function validateIdentity(identity) {
  const required = [
    'kind', 'token', 'apiBaseUrl', 'apiPort', 'dbHost', 'dbPort', 'dbName', 'dbUser',
    'serverRoot', 'serverEnvPath',
  ];
  for (const key of required) {
    if (identity?.[key] === undefined || identity[key] === null || identity[key] === '') {
      fail('ACCEPTANCE_IDENTITY_INVALID', `identity field ${key} is missing`);
    }
  }
  if (identity.kind !== IDENTITY_KIND) fail('ACCEPTANCE_IDENTITY_INVALID', 'unexpected identity kind');
  if (!TOKEN_PATTERN.test(identity.token)) fail('ACCEPTANCE_IDENTITY_INVALID', 'token must be a UUID');
  if (!LOOPBACK_HOSTS.has(identity.dbHost)) fail('ACCEPTANCE_IDENTITY_INVALID', 'database host must be loopback');
  if (Number(identity.dbPort) === 5432) {
    fail('ACCEPTANCE_IDENTITY_INVALID', 'port 5432 belongs to the main PostgreSQL cluster');
  }
  if (!/^servora_med_pm_acceptance[a-z0-9_]*$/.test(identity.dbName)) {
    fail('ACCEPTANCE_IDENTITY_INVALID', 'database name must be an acceptance database');
  }
}

// Pure check of the configured targets against the identity. No I/O.
export function checkTargets(identity, { token, baseUrl, databaseUrl, serverRoot }) {
  if (token !== identity.token) {
    fail('ACCEPTANCE_TOKEN_MISMATCH', 'runner was not started with the acceptance server.env');
  }
  let api;
  try {
    api = new URL(baseUrl);
  } catch {
    fail('ACCEPTANCE_API_TARGET', 'base URL is not a URL');
  }
  if (!LOOPBACK_HOSTS.has(api.hostname) || api.origin !== new URL(identity.apiBaseUrl).origin) {
    fail('ACCEPTANCE_API_TARGET', `base URL ${api.origin} is not the acceptance web origin`);
  }
  if (!databaseUrl) fail('ACCEPTANCE_DB_TARGET', 'DATABASE_URL is not set');
  let db;
  try {
    db = new URL(databaseUrl);
  } catch {
    fail('ACCEPTANCE_DB_TARGET', 'DATABASE_URL is not a URL');
  }
  const dbName = decodeURIComponent(db.pathname.replace(/^\//, ''));
  const dbPort = Number(db.port || 5432);
  if (!LOOPBACK_HOSTS.has(db.hostname) || db.hostname !== identity.dbHost) {
    fail('ACCEPTANCE_DB_TARGET', 'database host is not the acceptance host');
  }
  if (dbPort !== Number(identity.dbPort)) {
    fail('ACCEPTANCE_DB_TARGET', `database port ${dbPort} is not the acceptance port`);
  }
  if (dbName !== identity.dbName) fail('ACCEPTANCE_DB_TARGET', `database ${dbName} is not the acceptance database`);
  if (decodeURIComponent(db.username) !== identity.dbUser) {
    fail('ACCEPTANCE_DB_TARGET', 'database role is not the acceptance role');
  }
  if (resolve(serverRoot) !== resolve(identity.serverRoot)) {
    fail('ACCEPTANCE_WORKTREE', 'runner is not running from the acceptance worktree');
  }
}

// Live database identity: connected server, database, role and the token comment.
export async function checkDatabaseIdentity(identity, query) {
  const rows = await query(
    `SELECT current_database() AS db, current_user AS role, inet_server_port() AS port,
            shobj_description(d.oid, 'pg_database') AS comment
       FROM pg_database d WHERE d.datname = current_database()`,
  );
  const row = rows?.[0];
  if (!row) fail('ACCEPTANCE_DB_IDENTITY', 'database identity query returned no row');
  if (row.db !== identity.dbName || row.role !== identity.dbUser) {
    fail('ACCEPTANCE_DB_IDENTITY', 'connected database or role differs from the identity');
  }
  if (Number(row.port) !== Number(identity.dbPort)) {
    fail('ACCEPTANCE_DB_IDENTITY', 'connected server port differs from the identity');
  }
  if (row.comment !== `${DB_COMMENT_PREFIX}${identity.token}`) {
    fail('ACCEPTANCE_DB_IDENTITY', 'database is not marked as this acceptance environment');
  }
}

// Source SHA of the release under test: the acceptance worktree HEAD. No fallback.
export function resolveSourceSha(serverRoot, exec = execFileSync) {
  let sha;
  try {
    sha = exec('git', ['rev-parse', 'HEAD'], {
      cwd: serverRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    fail('ACCEPTANCE_SOURCE_SHA', 'git rev-parse HEAD failed in the acceptance worktree');
  }
  if (!/^[0-9a-f]{40}$/.test(sha)) fail('ACCEPTANCE_SOURCE_SHA', 'git did not return a full SHA');
  return sha;
}

// The API behind the web origin must report the same release.
export async function checkApiRelease(baseUrl, sourceSha, fetchImpl = fetch) {
  let body;
  try {
    const res = await fetchImpl(`${baseUrl}/api/health`);
    if (res.status !== 200) fail('ACCEPTANCE_API_RELEASE', `health returned ${res.status}`);
    body = await res.json();
  } catch (err) {
    if (err instanceof AcceptanceGuardError) throw err;
    fail('ACCEPTANCE_API_RELEASE', 'health endpoint is not reachable');
  }
  if (body?.releaseSha !== sourceSha) {
    fail('ACCEPTANCE_API_RELEASE', `API release ${body?.releaseSha} differs from source ${sourceSha}`);
  }
}

export function defaultProbe(exec = execFileSync) {
  // A missing or failing probe tool is never read as "no process": that would
  // let ownership checks pass unverified. Only lsof's documented "nothing
  // matched" result (exit 1, empty output) counts as an empty answer.
  const run = (cmd, args, { emptyOnNoMatch = false } = {}) => {
    try {
      return exec(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (error) {
      if (emptyOnNoMatch && error?.status === 1 && !error?.signal && String(error?.stdout ?? '') === '') return '';
      fail('ACCEPTANCE_PROBE_UNAVAILABLE', `${cmd} failed (${error?.code ?? `exit ${error?.status}`})`);
    }
  };
  return {
    alive(pid) {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    },
    command: (pid) => run('ps', ['-o', 'command=', '-p', String(pid)]).trim(),
    cwd: (pid) => {
      const line = run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'])
        .split('\n').find((l) => l.startsWith('n'));
      return line ? line.slice(1) : '';
    },
    listeners: (port) => run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'], { emptyOnNoMatch: true })
      .split('\n').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 1),
  };
}

// A process may be signalled only when it is alive, runs dist/index.js from the
// acceptance server root with the acceptance env file, and listens on the
// expected port. A PID file alone is never enough.
export function verifyOwnedProcess(pid, { serverRoot, serverEnvPath, port }, probe = defaultProbe()) {
  if (!Number.isInteger(pid) || pid <= 1) fail('ACCEPTANCE_PID_INVALID', `invalid pid ${pid}`);
  if (!probe.alive(pid)) fail('ACCEPTANCE_PID_STALE', `pid ${pid} is not running`);
  const command = probe.command(pid);
  if (!command.includes(`--env-file=${serverEnvPath}`) || !/\bdist\/index\.js\b/.test(command)) {
    fail('ACCEPTANCE_PROCESS_NOT_OWNED', `pid ${pid} is not the acceptance Fastify`);
  }
  if (resolve(probe.cwd(pid) || '/') !== resolve(serverRoot)) {
    fail('ACCEPTANCE_PROCESS_NOT_OWNED', `pid ${pid} does not run from the acceptance server root`);
  }
  if (!probe.listeners(port).includes(pid)) {
    fail('ACCEPTANCE_PROCESS_NOT_OWNED', `pid ${pid} does not listen on port ${port}`);
  }
  return pid;
}

// Find the process to stop from the port, not from a PID file. Returns null
// when nothing listens; throws when the listener is not ours.
export function findOwnedListener(port, expected, probe = defaultProbe()) {
  const pids = probe.listeners(port);
  if (pids.length === 0) return null;
  if (pids.length > 1) fail('ACCEPTANCE_PROCESS_NOT_OWNED', `several processes listen on port ${port}`);
  return verifyOwnedProcess(pids[0], { ...expected, port }, probe);
}

// Full pre-write gate. Call before any password change, direct insert or
// process signal.
export async function assertAcceptanceTarget({
  acceptHome, baseUrl, databaseUrl, serverRoot, query, fetchImpl,
}) {
  const identity = loadIdentity(acceptHome);
  checkTargets(identity, {
    token: process.env.PM_ACCEPTANCE_TOKEN,
    baseUrl,
    databaseUrl,
    serverRoot,
  });
  await checkDatabaseIdentity(identity, query);
  const sourceSha = resolveSourceSha(serverRoot);
  await checkApiRelease(baseUrl, sourceSha, fetchImpl);
  // The API answered above, so its listener must be found and owned.
  const owner = findOwnedListener(Number(identity.apiPort), {
    serverRoot: identity.serverRoot,
    serverEnvPath: identity.serverEnvPath,
  });
  if (owner === null) fail('ACCEPTANCE_PROCESS_NOT_OWNED', `no verified listener on port ${identity.apiPort}`);
  return { identity, sourceSha };
}
