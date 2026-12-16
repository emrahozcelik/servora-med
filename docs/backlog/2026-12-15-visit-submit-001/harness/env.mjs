// VISIT-SUBMIT-001 temporary diagnostic environment. Untracked; never committed.
// Isolated PostgreSQL 17 cluster (random loopback port, trust auth inside a
// mkdtemp data dir), built server (dist/index.js), built web (vite preview of
// web/dist) with an /api proxy. Synthetic organization only.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { preview } from 'vite';

const web = fileURLToPath(new URL('../', import.meta.url));
const server = fileURLToPath(new URL('../../server/', import.meta.url));
const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const { Client } = requireServer('pg');
const postgresBin = '/opt/homebrew/opt/postgresql@17/bin';
const evidence = process.env.VS_EVIDENCE;
if (!evidence) throw new Error('VS_EVIDENCE required');

const processes = [];
let cluster = '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function port() {
  return new Promise((resolve, reject) => {
    const s = createServer(); s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const a = s.address(); s.close(() => resolve(a.port)); });
  });
}
async function command(cmd, args, options = {}) {
  const child = spawn(cmd, args, { cwd: options.cwd, env: options.env || process.env, stdio: 'inherit' });
  const [code, signal] = await once(child, 'exit');
  if (code !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${code ?? signal}`);
}
function start(label, cmd, args, options) {
  const child = spawn(cmd, args, { cwd: options.cwd, env: options.env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (b) => process.stdout.write(`[${label}] ${b}`));
  child.stderr.on('data', (b) => process.stderr.write(`[${label}] ${b}`));
  processes.push(child); return child;
}
async function ready(url, child) {
  const t = Date.now();
  while (Date.now() - t < 30000) {
    if (child.exitCode !== null) throw new Error(`${url} exited`);
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await sleep(150);
  }
  throw new Error(`${url} not ready`);
}

let previewServer;
async function teardown() {
  if (previewServer) await previewServer.close().catch(() => {});
  for (const c of processes.reverse()) {
    if (c.exitCode === null) { c.kill('SIGTERM'); await Promise.race([once(c, 'exit'), sleep(5000)]); }
  }
  if (cluster) {
    await command(`${postgresBin}/pg_ctl`, ['-D', cluster, 'stop', '-m', 'fast', '-w']).catch(() => {});
    rmSync(cluster, { recursive: true, force: true });
  }
  console.log('[env] teardown complete');
}

try {
  const pgPort = await port(); const apiPort = await port(); const webPort = await port();
  const serverOrigin = `http://127.0.0.1:${apiPort}`; const webOrigin = `http://127.0.0.1:${webPort}`;
  cluster = mkdtempSync(join(tmpdir(), 'servora-vs001-pg-'));
  await command(`${postgresBin}/initdb`, ['-D', cluster, '--auth=trust', '--username=servora_vs001', '--encoding=UTF8', '--no-locale']);
  await command(`${postgresBin}/pg_ctl`, ['-D', cluster, '-l', `${cluster}/postgres.log`, '-o', `-h 127.0.0.1 -p ${pgPort} -F -c timezone=UTC`, 'start', '-w']);
  const adminUrl = `postgresql://servora_vs001@127.0.0.1:${pgPort}/postgres`;
  const database = `servora_vs001_${randomBytes(4).toString('hex')}`;
  { const c = new Client({ connectionString: adminUrl }); await c.connect(); await c.query(`CREATE DATABASE "${database}"`); await c.end(); }
  const databaseUrl = `postgresql://servora_vs001@127.0.0.1:${pgPort}/${database}`;
  const env = {
    ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(apiPort), DATABASE_URL: databaseUrl,
    CORS_ORIGIN: webOrigin, HEALTH_SCHEMA_VERSION: '', CALENDAR_ENABLED: 'false', MESSAGING_ENABLED: 'false',
    WEB_PUSH_ENABLED: 'false', LOGIN_RATE_LIMIT_MAX: '1000', JOB_ASSIGNMENT_WINDOW_ENABLED: 'true', LATENESS_ALERTS_ENABLED: 'true', ...(process.env.VS_FLAGS_ON ? { PAST_MEETING_RECOVERY_ENABLED: 'true', JOB_OUTCOME_REVIEW_ENABLED: 'true' } : {}),
    // UI-GUARD-001 phase 5 real-build check: calendar and backup policy UI.
    // Feature flags only; no backup engine, encryption or remote storage.
    ...(process.env.VS_MODULES_ON ? { CALENDAR_ENABLED: 'true', BACKUP_ENABLED: 'true' } : {}),
    // Geolocation ON (production-like submit capture path). The Google geocoder
    // is configured with a dummy key and every outbound googleapis request is
    // refused by the preload below, so no external call can leave the host.
    ACTION_SCOPED_GEOLOCATION_ENABLED: 'true', REVERSE_GEOCODER_PROVIDER: 'google',
    GOOGLE_GEOCODING_API_KEY: 'vs001-dummy-not-a-key',
    NODE_OPTIONS: `--import ${pathToFileURL(fileURLToPath(new URL('./block-egress.mjs', import.meta.url))).href}`,
  };
  await command('node', ['dist/db/migrate.js', '--fresh-install'], { cwd: server, env });
  const admin = { email: 'vs001-admin@example.test', password: `VS001-${randomBytes(12).toString('base64url')}!` };
  await command('node', ['dist/db/bootstrap-admin.js'], { cwd: server, env: { ...env, BOOTSTRAP_ORGANIZATION_NAME: 'VS001 Sentetik Kurum', BOOTSTRAP_ADMIN_NAME: 'VS001 Admin', BOOTSTRAP_ADMIN_EMAIL: admin.email, BOOTSTRAP_ADMIN_PASSWORD: admin.password } });
  const { hashPassword } = await import(pathToFileURL(`${server}/dist/modules/auth/crypto.js`).href);
  const db = new Client({ connectionString: databaseUrl }); await db.connect();
  const org = (await db.query('SELECT organization_id FROM users WHERE email=$1', [admin.email])).rows[0].organization_id;
  async function user(name, email, role) {
    const password = `VS001-${randomBytes(12).toString('base64url')}!`;
    const id = (await db.query('INSERT INTO users (organization_id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING id', [org, name, email, await hashPassword(password), role])).rows[0].id;
    if (role === 'STAFF') await db.query('INSERT INTO staff_profiles (organization_id,user_id) VALUES ($1,$2)', [org, id]);
    return { id, email, password };
  }
  const manager = await user('VS001 Yönetici', 'vs001-manager@example.test', 'MANAGER');
  const staff = await user('VS001 Personel', 'vs001-staff@example.test', 'STAFF');
  const staff2 = await user('VS001 Personel İki', 'vs001-staff2@example.test', 'STAFF');
  const customerCols = (await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='customers'")).rows.map((r) => r.column_name);
  const assignCol = customerCols.includes('assigned_staff_user_id');
  const customers = [];
  for (let i = 1; i <= 3; i += 1) {
    const row = (await db.query(`INSERT INTO customers (organization_id,name,customer_type,status${assignCol ? ',assigned_staff_user_id' : ''}) VALUES ($1,$2,'clinic','active'${assignCol ? ',$3' : ''}) RETURNING id`, assignCol ? [org, `VS001 Sentetik Klinik ${i}`, staff.id] : [org, `VS001 Sentetik Klinik ${i}`])).rows[0];
    customers.push(row.id);
  }
  await db.end();
  const apiServer = start('api', 'node', ['dist/index.js'], { cwd: server, env });
  await ready(`${serverOrigin}/api/health`, apiServer);
  previewServer = await preview({
    root: web, configFile: `${web}/vite.config.ts`, mode: 'production', logLevel: 'warn',
    preview: { host: '127.0.0.1', port: webPort, strictPort: true, proxy: { '/api': { target: serverOrigin, changeOrigin: true } } },
  });
  // SSE: stream through a raw pipe (same approach as jobcard-idempotency harness).
  const stack = previewServer.middlewares.stack; const before = stack.length;
  previewServer.middlewares.use('/api/realtime/events', (req, res) => {
    const [suffix, query] = (req.url ?? '').split('?');
    const path = `/api/realtime/events${suffix === '/' || suffix === '' ? '' : suffix}${query ? `?${query}` : ''}`;
    const up = httpRequest(serverOrigin, { path, method: req.method, headers: { ...req.headers, host: serverOrigin.replace('http://', '') } }, (ur) => {
      res.writeHead(ur.statusCode ?? 200, ur.headers); ur.pipe(res);
    });
    req.pipe(up); up.on('error', () => { try { res.destroy(); } catch { /* gone */ } });
  });
  stack.unshift(...stack.splice(before));
  const info = { serverOrigin, webOrigin, databaseUrl, database, pgPort, cluster, organizationId: org, admin, manager, staff, staff2, customers, startedAt: new Date().toISOString(), pid: process.pid };
  writeFileSync(`${evidence}/env.json`, JSON.stringify(info, null, 2));
  console.log(`[env] READY web=${webOrigin} api=${serverOrigin} db=${database} pg=${pgPort}`);
  const stop = async () => { await teardown(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  if (existsSync(`${evidence}/STOP`)) await stop();
  setInterval(() => { if (existsSync(`${evidence}/STOP`)) void stop(); }, 1000);
} catch (error) {
  console.error('[env] FAILED', error);
  await teardown();
  process.exit(1);
}
