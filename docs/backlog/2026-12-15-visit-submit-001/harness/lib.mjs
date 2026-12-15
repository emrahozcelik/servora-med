// VISIT-SUBMIT-001 shared helpers (untracked diagnostic code).
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const requireServer = createRequire(new URL('../../server/package.json', import.meta.url));
const { Client } = requireServer('pg');

export const evidenceDir = process.env.VS_EVIDENCE;
export const envInfo = JSON.parse(readFileSync(`${evidenceDir}/env.json`, 'utf8'));
export const { serverOrigin, webOrigin } = envInfo;

const sessions = new Map();
export async function login(who) {
  const creds = envInfo[who];
  if (sessions.has(who)) return sessions.get(who);
  const r = await fetch(`${serverOrigin}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: webOrigin }, body: JSON.stringify({ email: creds.email, password: creds.password }) });
  const body = await r.json(); const cookie = r.headers.get('set-cookie')?.split(';', 1)[0];
  if (!r.ok || !cookie) throw new Error(`login ${who} ${r.status} ${JSON.stringify(body)}`);
  const s = { cookie, user: body.user }; sessions.set(who, s); return s;
}
export const trace = [];
export async function api(who, method, path, body) {
  const s = await login(who); const t0 = performance.now();
  const r = await fetch(`${serverOrigin}${path}`, { method, headers: { origin: webOrigin, cookie: s.cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let parsed = null; try { parsed = await r.json(); } catch { /* none */ }
  const ms = Math.round(performance.now() - t0);
  trace.push({ at: new Date().toISOString(), who, method, path: path.replace(/[0-9a-f-]{36}/g, ':id'), status: r.status, ms, code: parsed?.error?.code ?? parsed?.code ?? null });
  return { status: r.status, body: parsed, ms };
}
export async function db(fn) {
  const c = new Client({ connectionString: envInfo.databaseUrl }); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}
export const results = [];
export function record(id, scenario, expected, observed, status, evidence = {}) {
  results.push({ id, scenario, expected, observed, status, evidence });
  console.log(`${status.padEnd(8)} ${id} — ${observed}`);
}
export function save(name) {
  mkdirSync(evidenceDir, { recursive: true });
  writeFileSync(`${evidenceDir}/${name}.json`, JSON.stringify({ results, trace }, null, 2));
}
export const uuid = () => randomUUID();

/** Staff self-creates a CUSTOMER_VISIT (production shape: JOB_CREATED → ACCEPTED v1). */
/** Fresh synthetic STAFF per scenario: avoids calendar/active-slot coupling between scenarios. */
export async function newStaff(label = 'S') {
  const { hashPassword } = await import(new URL('../../server/dist/modules/auth/crypto.js', import.meta.url).href);
  const password = `VS001-${uuid()}!`; const n = `${process.pid}-${uuid().slice(0, 8)}`;
  const email = `vs001-staff-${n}@example.test`;
  await db(async (c) => {
    const id = (await c.query("INSERT INTO users (organization_id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,'STAFF') RETURNING id", [envInfo.organizationId, `VS001 Personel ${label}`, email, await hashPassword(password)])).rows[0].id;
    await c.query('INSERT INTO staff_profiles (organization_id,user_id) VALUES ($1,$2)', [envInfo.organizationId, id]);
  });
  const who = `staff:${n}`; envInfo[who] = { email, password }; return who;
}
let customerSeq = 0;
export async function newCustomer(staffWho = 'staff') {
  const s = await login(staffWho);
  customerSeq += 1;
  return db(async (c) => (await c.query(`INSERT INTO customers (organization_id,name,customer_type,status,assigned_staff_user_id) VALUES ($1,$2,'clinic','active',$3) RETURNING id`, [envInfo.organizationId, `VS001 Sentetik Klinik ${process.pid}-${customerSeq}`, s.user.id])).rows[0].id);
}
export async function createVisit(who = 'staff', { engagementKind = 'CUSTOMER_VISIT', title } = {}) {
  const s = await login(who);
  const scheduledAt = new Date(Date.now() + 60_000).toISOString();
  const customerId = await newCustomer(who);
  const r = await api(who, 'POST', '/api/job-cards', {
    clientActionId: uuid(), type: 'SALES_MEETING', title: title ?? `VS001 ziyaret ${Date.now()}`,
    customerId, assignedTo: s.user.id, scheduledAt, engagementKind,
  });
  if (r.status !== 201) throw new Error(`create ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
export async function start(who, job) {
  const r = await api(who, 'POST', `/api/job-cards/${job.id}/start`, { clientActionId: uuid(), expectedVersion: job.version, locationCapture: { outcome: 'unavailable', reason: 'PERMISSION_DENIED' } });
  if (r.status !== 200) throw new Error(`start ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}
export async function getJob(who, id) { return (await api(who, 'GET', `/api/job-cards/${id}?includeSubmitLocationCapability=true`)).body; }
export async function dbFacts(jobId) {
  return db(async (c) => ({
    job: (await c.query('SELECT status, version FROM job_cards WHERE id=$1', [jobId])).rows[0],
    intents: (await c.query("SELECT * FROM job_card_lifecycle_intents WHERE job_card_id=$1 ORDER BY created_at", [jobId])).rows,
    activity: (await c.query('SELECT event_type, created_at FROM job_card_activity_logs WHERE job_card_id=$1 ORDER BY created_at, id', [jobId])).rows.map((r) => r.event_type),
  }));
}
