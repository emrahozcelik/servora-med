// Release rehearsal API steps (synthetic data, isolated container only).
// Usage: node rehearsal-api.mjs <seed|check-flag-off|record|check-restored> <stateFile>
// Base URL and Origin come from REHEARSAL_BASE_URL / REHEARSAL_ORIGIN.
// Passwords live only in the 0600 state file inside the container work dir.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [step, stateFile] = process.argv.slice(2);
const BASE = process.env.REHEARSAL_BASE_URL;
const ORIGIN = process.env.REHEARSAL_ORIGIN;
assert(BASE && ORIGIN && stateFile, 'REHEARSAL_BASE_URL, REHEARSAL_ORIGIN and a state file are required');
const minMs = 60_000;

function password(prefix) {
  const pick = (pool) => pool[randomBytes(1)[0] % pool.length];
  return `${prefix}${pick('ABCDEFGHJKLMNP')}${pick('abcdefghijkm')}${pick('23456789')}${pick('!@$%*_-+=')}${randomBytes(6).toString('hex')}`;
}

class Client {
  constructor() { this.cookies = new Map(); }
  async request(method, path, body) {
    const headers = { Origin: ORIGIN };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data, text };
  }
  get(path) { return this.request('GET', path); }
  post(path, body) { return this.request('POST', path, body ?? {}); }
  async login(email, pw) {
    const res = await this.post('/api/auth/login', { email, password: pw });
    assert.equal(res.status, 200, `login ${email}: ${res.status} ${res.text}`);
    return res.data.user ?? res.data;
  }
}

const load = () => JSON.parse(readFileSync(stateFile, 'utf8'));
const save = (state) => writeFileSync(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });
const out = (obj) => console.log(JSON.stringify(obj));

async function session(state, key) {
  const c = new Client();
  const user = await c.login(state.accounts[key].email, state.accounts[key].password);
  return { c, user };
}

async function createUser(admin, managerId, role, name, email) {
  const temp = password('Tmp');
  const res = await admin.post('/api/users', {
    name, email, role, temporaryPassword: temp,
    staffProfile: role === 'STAFF'
      ? { title: 'Saha Personeli', phone: null, region: 'İstanbul', managerUserId: managerId }
      : undefined,
  });
  assert.equal(res.status, 201, `create ${role}: ${res.status} ${res.text}`);
  const final = password(role === 'STAFF' ? 'Stf' : 'Mgr');
  const c = new Client();
  await c.login(email, temp);
  const ch = await c.post('/api/auth/change-password', { currentPassword: temp, newPassword: final });
  assert.equal(ch.status, 204, `change-password ${email}: ${ch.status} ${ch.text}`);
  return { id: res.data.id, email, password: final };
}

async function createMeeting(manager, { title, customerId, contactId, assignedTo, scheduledAt }) {
  const body = {
    clientActionId: randomUUID(), type: 'SALES_MEETING', title, description: 'Yayın provası sentetik görüşmesi',
    customerId, contactId, assignedTo, priority: 'normal', scheduledAt, engagementKind: 'SALES_MEETING',
  };
  let res = await manager.post('/api/job-cards', body);
  if (res.status === 409 && res.data?.code === 'PAST_START_ACKNOWLEDGEMENT_REQUIRED') {
    res = await manager.post('/api/job-cards', {
      ...body,
      clientActionId: randomUUID(),
      pastStartAcknowledgement: { code: 'CUSTOMER_CONFIRMED_LATER_TIME', text: 'Prova: geçmiş saatli görüşme.' },
    });
  }
  assert.equal(res.status, 201, `create ${title}: ${res.status} ${res.text}`);
  return res.data.id;
}

if (step === 'seed') {
  // The admin was created by bootstrap-admin.js; its credentials are in the state file.
  const state = load();
  const { c: admin } = await session(state, 'admin');
  const manager = await createUser(admin, null, 'MANAGER', 'Prova Yönetici', 'manager@rehearsal.invalid');
  state.accounts.manager = manager;
  const staff = await createUser(admin, manager.id, 'STAFF', 'Prova Saha Personeli', 'staff@rehearsal.invalid');
  state.accounts.staff = staff;
  save(state);
  const { c: mgr } = await session(state, 'manager');
  const { c: stf } = await session(state, 'staff');
  const cust = await mgr.post('/api/customers', {
    name: 'Prova Diş Kliniği', customerType: 'clinic', status: 'active', phone: '+905550000001',
    city: 'İstanbul', district: 'Kadıköy', assignedStaffUserId: staff.id,
  });
  assert.equal(cust.status, 201, `customer: ${cust.status} ${cust.text}`);
  const contact = await mgr.post(`/api/customers/${cust.data.id}/contacts`, {
    name: 'Dr. Prova Kişi', title: 'Başhekim', phone: '+905550000002', email: 'kisi@rehearsal.invalid',
  });
  assert.equal(contact.status, 201, `contact: ${contact.status} ${contact.text}`);
  const t0 = Date.now();
  // Production profile (assignment window on): a meeting whose planned window
  // already ended cannot be created. The real path is a meeting accepted in
  // time whose 60-minute window then passes: start 48 min ago (acknowledged
  // past start), accepted now, window ends in ~12 min.
  const pastId = await createMeeting(mgr, {
    title: 'Prova geçmiş görüşme', customerId: cust.data.id, contactId: contact.data.id,
    assignedTo: staff.id, scheduledAt: new Date(t0 - 48 * minMs).toISOString(),
  });
  const futureId = await createMeeting(mgr, {
    title: 'Prova gelecek görüşme', customerId: cust.data.id, contactId: contact.data.id,
    assignedTo: staff.id, scheduledAt: new Date(t0 + 2 * 24 * 60 * minMs).toISOString(),
  });
  for (const id of [pastId, futureId]) {
    const d = (await stf.get(`/api/job-cards/${id}`)).data;
    const acc = await stf.post(`/api/job-cards/${id}/accept`, { clientActionId: randomUUID(), expectedVersion: d.version });
    assert.equal(acc.status, 200, `accept ${id}: ${acc.status} ${acc.text}`);
  }
  const cr = await stf.post(`/api/job-cards/${pastId}/change-requests`, {
    clientActionId: randomUUID(), reasonCode: 'CUSTOMER_POSTPONED',
    reasonText: 'Prova: görüşme yapıldı, kayıt gecikti.',
  });
  assert.equal(cr.status, 201, `change request: ${cr.status} ${cr.text}`);
  state.jobs = { pastId, futureId, changeRequestId: cr.data?.changeRequestId ?? cr.data?.id ?? null };
  save(state);
  out({ step, ok: true, jobs: 2, users: 3 });
} else if (step === 'check-flag-off') {
  const state = load();
  const { c: stf } = await session(state, 'staff');
  const d = await stf.get(`/api/job-cards/${state.jobs.pastId}`);
  assert.equal(d.status, 200);
  const post = await stf.post(`/api/job-cards/${state.jobs.pastId}/record-past-meeting`, {
    clientActionId: randomUUID(), expectedVersion: d.data.version,
    meetingAt: new Date(Date.parse(d.data.scheduledAt) + 10 * minMs).toISOString(),
  });
  out({
    step, status: d.data.status, pastMeetingRecordAvailable: d.data.pastMeetingRecordAvailable,
    retrospectiveRecordedAt: d.data.retrospectiveRecordedAt ?? null,
    postStatus: post.status, postCode: post.data?.code ?? null,
  });
  assert.equal(d.data.pastMeetingRecordAvailable, false);
  assert.equal(post.status, 409);
  assert.equal(post.data?.code, 'PAST_MEETING_RECOVERY_DISABLED');
} else if (step === 'record') {
  const state = load();
  const { c: stf } = await session(state, 'staff');
  let d = await stf.get(`/api/job-cards/${state.jobs.pastId}`);
  const endMs = Date.parse(d.data.scheduledEndsAt);
  if (Date.now() < endMs + 15_000) {
    await new Promise((r) => setTimeout(r, endMs + 15_000 - Date.now()));
    d = await stf.get(`/api/job-cards/${state.jobs.pastId}`);
  }
  assert.equal(d.data.pastMeetingRecordAvailable, true, `expected eligible: ${d.text.slice(0, 300)}`);
  const meetingAt = new Date(Math.max(
    Date.parse(d.data.workflowContext.lifecycle.acceptedAt),
    Date.parse(d.data.scheduledAt) + 10 * minMs,
  )).toISOString();
  const post = await stf.post(`/api/job-cards/${state.jobs.pastId}/record-past-meeting`, {
    clientActionId: randomUUID(), expectedVersion: d.data.version, meetingAt,
  });
  assert.equal(post.status, 200, `record: ${post.status} ${post.text}`);
  out({
    step, status: post.data.status, pastMeetingResultPending: post.data.pastMeetingResultPending,
    startedAt: post.data.workflowContext?.lifecycle?.startedAt ?? null,
    retrospectiveRecordedAt: post.data.retrospectiveRecordedAt,
  });
} else {
  throw new Error(`unknown step ${step}`);
}
