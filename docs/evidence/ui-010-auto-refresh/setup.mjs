// UI-010 pre-implementation evidence: API setup shared by the two-session probes.
// Creates a GENERAL_TASK assigned to the seeded staff user and lets that user
// open a change request, so a manager sees the F40 recovery action.
// Env: BASE (default http://127.0.0.1:5173), DEV_SEED_PASSWORD (never printed).
import { randomUUID } from 'node:crypto';

export const BASE = process.env.BASE ?? 'http://127.0.0.1:5173';
const PASSWORD = process.env.DEV_SEED_PASSWORD;
if (!PASSWORD) throw new Error('DEV_SEED_PASSWORD is required');
export const USERS = {
  admin: 'admin@servora.local',
  manager: 'manager@servora.local',
  staff: 'staff@servora.local',
};
export const password = () => PASSWORD;

export async function apiSession(email) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`login ${email} ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const me = await res.json();
  const call = async (method, path, body) => {
    const r = await fetch(`${BASE}${path}`, {
      method,
      headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    if (!r.ok) throw Object.assign(new Error(`${method} ${path} ${r.status} ${text}`), { status: r.status, json });
    return json;
  };
  return { me: me.user ?? me, call };
}

export async function createRecoveryTask(label) {
  const manager = await apiSession(USERS.manager);
  const staff = await apiSession(USERS.staff);
  const staffId = staff.me.id;
  const start = new Date(Date.now() + 26 * 3600 * 1000);
  start.setUTCMinutes(0, 0, 0);
  const job = await manager.call('POST', '/api/job-cards', {
    clientActionId: randomUUID(),
    type: 'GENERAL_TASK',
    title: `UI-010 kanıt ${label}`,
    description: 'Başlangıç açıklaması',
    assignedTo: staffId,
    priority: 'normal',
    scheduledAt: start.toISOString(),
  });
  // The seeded GENERAL_TASK has no assignment offer; a Staff change request
  // is the other F40 admission path (RESOLVE_CHANGE_REQUEST for management).
  await staff.call('POST', `/api/job-cards/${job.id}/change-requests`, {
    clientActionId: randomUUID(),
    reasonCode: 'VISIT_NOT_POSSIBLE',
    reasonText: 'Bu saatte ziyaret mümkün değil.',
  });
  const declined = await manager.call('GET', `/api/job-cards/${job.id}`);
  return { jobId: job.id, version: declined.version, changeRequest: declined.changeRequest?.status ?? null,
    resolvable: declined.workflowContext.allowedActions.includes('RESOLVE_CHANGE_REQUEST') };
}
