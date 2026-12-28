// PM core flow under the production flag profile (assignment window, overdue
// scanner, lateness alerts, calendar, geolocation, messaging and overview all
// on), against the real backend. Acceptance environment only; synthetic data.
//
// With the assignment window on, a meeting whose planned window already ended
// cannot be created. The production path to a PM-eligible job is a meeting
// accepted in time whose fixed 60-minute window then passes, so the fixtures
// start 48 minutes in the past (acknowledged past start), are accepted at
// once and the runner waits for the window to end.
//
// Usage: node --env-file=<acceptance-home>/server.env run-prodflags.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  RUN_SUFFIX,
  WORKTREE_ROOT,
  ApiClient,
  DbVerifier,
  generatePolicyPassword,
  ensureAccounts,
  guardAcceptanceTarget,
  resolveGitSha,
} from './lib.mjs';
import { recordAndSubmitPastMeeting } from './lib-b.mjs';

const MIN = 60_000;
const PROD_FLAGS = [
  'ACTION_SCOPED_GEOLOCATION_ENABLED', 'CALENDAR_ENABLED', 'JOB_ASSIGNMENT_WINDOW_ENABLED',
  'LATENESS_ALERTS_ENABLED', 'MESSAGING_ENABLED', 'OVERDUE_REMINDER_ENABLED',
  'OVERDUE_SCANNER_ENABLED', 'OVERVIEW_DASHBOARD_ENABLED', 'WEB_PUSH_ENABLED',
];
for (const name of PROD_FLAGS) assert.equal(process.env[name], 'true', `${name} must be true (production profile)`);
assert.equal(process.env.PAST_MEETING_RECOVERY_ENABLED, 'true', 'PM flag must be on in the acceptance environment');

const sourceSha = resolveGitSha();
const outDir = resolve(WORKTREE_ROOT, `docs/evidence/pm-integrated-acceptance/prodflags${RUN_SUFFIX}`);
mkdirSync(outDir, { recursive: true });
await guardAcceptanceTarget();
const db = new DbVerifier();
const { sessions } = await ensureAccounts();
const manager = sessions.manager.client;
const results = [];
const record = (id, ok, expected, actual) => {
  results.push({ id, status: ok ? 'PASS' : 'FAIL', expected, actual });
  console.log(`[prodflags] ${id} ${ok ? 'PASS' : 'FAIL'} — ${actual}`);
};

const tag = new Date().toISOString().slice(11, 19).replace(/:/g, '');
// Fresh synthetic Staff and customer per job: earlier runs fill the seeded
// Staff calendars around "now", and two overlapping past-start meetings for
// one Staff/customer are (correctly) refused. Passwords live only in memory.
async function makeOwner(key) {
  const email = `pm-profile-${key}-${tag.toLowerCase()}@pmaccept.invalid`;
  const tempPw = generatePolicyPassword('PrT');
  const finalPw = generatePolicyPassword('PrS');
  const created = await sessions.admin.client.post('/api/users', {
    name: `Profil Saha Personeli ${key.toUpperCase()} ${tag}`, email, role: 'STAFF', temporaryPassword: tempPw,
    staffProfile: { title: 'Saha Personeli', phone: null, region: 'İstanbul Anadolu', managerUserId: sessions.manager.user.id },
  });
  assert.equal(created.status, 201, `create profile staff ${key}: ${created.status} ${created.text}`);
  const client = new ApiClient();
  await client.login(email, tempPw);
  const changed = await client.post('/api/auth/change-password', { currentPassword: tempPw, newPassword: finalPw });
  assert.equal(changed.status, 204, `profile staff ${key} change-password: ${changed.status}`);
  const id = (await client.login(email, finalPw)).id;
  const cust = await manager.post('/api/customers', {
    name: `PM Production Profili Kliniği ${key.toUpperCase()} ${tag}`, customerType: 'clinic', status: 'active',
    phone: '+905553338800', city: 'İstanbul', district: 'Ataşehir', assignedStaffUserId: id,
  });
  assert.equal(cust.status, 201, `customer ${key}: ${cust.status} ${cust.text}`);
  const contact = await manager.post(`/api/customers/${cust.data.id}/contacts`, {
    name: `Dr. Profil Kontrol ${key.toUpperCase()}`, title: 'Başhekim', phone: '+905553338801',
    email: `profil.${key}.${tag}@pmaccept.invalid`,
  });
  assert.equal(contact.status, 201, `contact ${key}: ${contact.status} ${contact.text}`);
  return { client, id, customerId: cust.data.id, contactId: contact.data.id };
}
const ownerA = await makeOwner('a');
const ownerB = await makeOwner('b');

async function createWindowMeeting(owner, title, firstStartOffsetMin) {
  let lastCode = null;
  // Same minute grid, different starts; a CALENDAR_CONFLICT moves 1 minute.
  for (let i = 0; i < 12; i += 1) {
    const body = {
      clientActionId: randomUUID(), type: 'SALES_MEETING', title, description: 'Production profili PM kabulü',
      customerId: owner.customerId, contactId: owner.contactId, assignedTo: owner.id, priority: 'normal',
      scheduledAt: new Date(Date.now() + (firstStartOffsetMin + i) * MIN).toISOString(), engagementKind: 'SALES_MEETING',
    };
    let res = await manager.post('/api/job-cards', body);
    if (res.status === 409 && res.data?.code === 'PAST_START_ACKNOWLEDGEMENT_REQUIRED') {
      res = await manager.post('/api/job-cards', {
        ...body, clientActionId: randomUUID(),
        pastStartAcknowledgement: { code: 'CUSTOMER_CONFIRMED_LATER_TIME', text: 'Kabul testi: müşteri görüşmeyi onayladı.' },
      });
    }
    if (res.status === 409 && res.data?.code === 'CALENDAR_CONFLICT') { lastCode = res.data.code; continue; }
    assert.equal(res.status, 201, `create ${title}: ${res.status} ${res.text}`);
    const acc = await owner.client.post(`/api/job-cards/${res.data.id}/accept`, { clientActionId: randomUUID(), expectedVersion: res.data.version });
    assert.equal(acc.status, 200, `accept ${title}: ${acc.status} ${acc.text}`);
    return acc.data;
  }
  throw new Error(`no free slot for ${title} (${lastCode})`);
}
const openChangeRequest = async (owner, jobId, text) => {
  const res = await owner.client.post(`/api/job-cards/${jobId}/change-requests`, {
    clientActionId: randomUUID(), reasonCode: 'CUSTOMER_POSTPONED', reasonText: text,
  });
  assert.equal(res.status, 201, `change request: ${res.status} ${res.text}`);
  return res.data?.changeRequestId ?? res.data?.id;
};
const detail = async (client, id) => (await client.get(`/api/job-cards/${id}`)).data;

// Window probe: an already-ended planned window is refused under this profile.
const probe = await manager.post('/api/job-cards', {
  clientActionId: randomUUID(), type: 'SALES_MEETING', title: `PM profil pencere sondası ${tag}`,
  customerId: ownerA.customerId, contactId: ownerA.contactId, assignedTo: ownerA.id, priority: 'normal',
  scheduledAt: new Date(Date.now() - 180 * MIN).toISOString(), engagementKind: 'SALES_MEETING',
  pastStartAcknowledgement: { code: 'OTHER', text: 'Kabul testi sondası.' },
});
record('WINDOW_ENDED_CREATE_REFUSED', probe.status === 409 && probe.data?.code === 'ASSIGNMENT_WINDOW_TOO_SHORT',
  'an assigned meeting whose 60-min window already ended cannot be created (production path is accept-then-pass)',
  `${probe.status}/${probe.data?.code}`);

const jobA = await createWindowMeeting(ownerA, `PM profil personel kaydı ${tag}`, -48);
const jobB = await createWindowMeeting(ownerB, `PM profil MEETING_HELD ${tag}`, -48);
const crA = await openChangeRequest(ownerA, jobA.id, 'Kabul testi: görüşme yapıldı, sistem kaydı gecikti.');
const crB = await openChangeRequest(ownerB, jobB.id, 'Kabul testi: yönetici görüşmenin yapıldığını teyit edecek.');
const endMs = Math.max(Date.parse(jobA.scheduledEndsAt), Date.parse(jobB.scheduledEndsAt));
const waitMs = endMs - Date.now() + 75_000; // window end + scanner/alert ticks
console.log(`[prodflags] waiting ${Math.ceil(waitMs / 1000)}s for both planned windows to end…`);
if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));

const incidents = async (jobId) => db.query(
  `SELECT delay_type, episode_no, recovered_at IS NOT NULL AS recovered FROM job_card_overdue_incidents
    WHERE job_card_id = $1 ORDER BY delay_type, episode_no`, [jobId]);
const activityCounts = async (jobId) => (await db.query(
  `SELECT count(*) FILTER (WHERE event_type = 'JOB_PAST_MEETING_RECORDED')::int AS recorded,
          count(*) FILTER (WHERE event_type = 'JOB_STARTED')::int AS started
     FROM job_card_activity_logs WHERE job_card_id = $1`, [jobId]))[0];
const crState = async (id) => (await db.query(`SELECT state, resolution FROM job_card_change_requests WHERE id = $1`, [id]))[0];

// --- A: staff records the past meeting, submits, manager approves ----------------
const aBefore = await detail(ownerA.client, jobA.id);
const lateBefore = await incidents(jobA.id);
record('A_ELIGIBLE', aBefore.status === 'ACCEPTED' && aBefore.pastMeetingRecordAvailable === true,
  'accepted meeting past its window is PM-eligible for the assignee',
  `status ${aBefore.status}; pastMeetingRecordAvailable ${aBefore.pastMeetingRecordAvailable}; offer ${aBefore.assignmentOffer?.state ?? null}; LATE_START before ${JSON.stringify(lateBefore)}`);
const flowA = await recordAndSubmitPastMeeting(ownerA.client, jobA.id, ownerA.contactId, 'Production profili: görüşme olumlu geçti.');
const aRec = (await db.query(`SELECT status, started_at, retrospective_recorded_at FROM job_cards WHERE id = $1`, [jobA.id]))[0];
const aActs = await activityCounts(jobA.id);
const lateAfter = await incidents(jobA.id);
record('A_RECORD_SUBMIT', flowA.recorded.status === 'IN_PROGRESS' && aRec.status === 'WAITING_APPROVAL'
  && aRec.started_at === null && aRec.retrospective_recorded_at !== null && aActs.recorded === 1 && aActs.started === 0
  && lateAfter.filter((i) => i.delay_type === 'LATE_START').every((i) => i.recovered),
  'record → IN_PROGRESS, submit → WAITING_APPROVAL; no START; LATE_START recovered (scanner on)',
  `record ${flowA.recorded.status}; db ${aRec.status}; started_at ${aRec.started_at}; retro ${aRec.retrospective_recorded_at !== null}; activities ${JSON.stringify(aActs)}; incidents ${JSON.stringify(lateAfter)}`);
const aSubmitted = await detail(manager, jobA.id);
const approve = await manager.post(`/api/job-cards/${jobA.id}/approve`, {
  clientActionId: randomUUID(), expectedVersion: aSubmitted.version, note: 'Production profili kabul onayı.',
});
const aFinal = await detail(manager, jobA.id);
const crAState = await crState(crA);
record('A_APPROVE', approve.status === 200 && aFinal.status === 'COMPLETED' && crAState?.state !== 'OPEN',
  'manager approval completes the job; the open change request is closed by the system',
  `approve ${approve.status}${approve.data?.code ? `/${approve.data.code}` : ''}; status ${aFinal.status}; CR ${JSON.stringify(crAState)}`);

// --- B: manager declares MEETING_HELD, staff then records ------------------------
const bBefore = await detail(manager, jobB.id);
const held = await manager.post(`/api/job-cards/${jobB.id}/change-requests/${crB}/resolve`, {
  clientActionId: randomUUID(), resolution: 'MEETING_HELD', note: 'Kabul testi: müşteri görüşmenin yapıldığını teyit etti.',
  // The reported time must lie between the current acceptance and now.
  reportedMeetingAt: new Date(Date.parse(bBefore.workflowContext.lifecycle.acceptedAt) + 30_000).toISOString(),
});
const bAfterHeld = await detail(ownerB.client, jobB.id);
record('B_MEETING_HELD', held.status === 200 && bAfterHeld.status === 'ACCEPTED' && bAfterHeld.pastMeetingRecordAvailable === true,
  'MEETING_HELD closes the request only; the job stays ACCEPTED and the assignee can still record',
  `resolve ${held.status}${held.data?.code ? `/${held.data.code} ${JSON.stringify(held.data.details ?? null)}` : ''}; status ${bAfterHeld.status}; pastMeetingRecordAvailable ${bAfterHeld.pastMeetingRecordAvailable}; CR ${JSON.stringify(await crState(crB))}`);
const bRec = await ownerB.client.post(`/api/job-cards/${jobB.id}/record-past-meeting`, {
  clientActionId: randomUUID(), expectedVersion: bAfterHeld.version,
  meetingAt: new Date(Math.min(Date.now() - 5_000, Date.parse(bAfterHeld.workflowContext.lifecycle.acceptedAt) + 30_000)).toISOString(),
});
const bActs = await activityCounts(jobB.id);
record('B_RECORD_AFTER_HELD', bRec.status === 200 && bRec.data.status === 'IN_PROGRESS' && bActs.recorded === 1 && bActs.started === 0,
  'staff records after MEETING_HELD; no START',
  `record ${bRec.status}${bRec.data?.code ? `/${bRec.data.code}` : ''}; status ${bRec.data?.status}; activities ${JSON.stringify(bActs)}; incidents ${JSON.stringify(await incidents(jobB.id))}`);

await db.close();
const health = (await manager.get('/api/health')).data;
const meta = {
  runner: 'run-prodflags.mjs', sourceSha, releaseSha: health?.releaseSha ?? null,
  flags: Object.fromEntries([...PROD_FLAGS, 'PAST_MEETING_RECOVERY_ENABLED', 'BACKUP_ENABLED', 'DEMO_DATA_CREATION_ENABLED', 'TRUSTED_PROXY', 'NODE_ENV']
    .map((n) => [n, process.env[n] ?? '(unset)'])),
  finishedAt: new Date().toISOString(),
};
writeFileSync(resolve(outDir, 'results.json'), `${JSON.stringify({ meta, results }, null, 2)}\n`);
const failed = results.filter((r) => r.status !== 'PASS');
console.log(`[prodflags] ${results.length - failed.length}/${results.length} PASS`);
if (failed.length) process.exitCode = 1;
