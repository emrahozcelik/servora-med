// PM release gate: manager close options for a DECLINED and an EXPIRED
// assignment offer, against the real backend (no API mocks), plus a control
// job proving that change-request closure is a separate command from job
// cancel and job completion. Acceptance environment only; synthetic data.
//
// Usage: node --env-file=<acceptance-home>/server.env run-close-options.mjs
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  RUN_SUFFIX,
  WORKTREE_ROOT,
  ApiClient,
  ensureAccounts,
  generatePolicyPassword,
  guardAcceptanceTarget,
  resolveGitSha,
} from './lib.mjs';

const MIN = 60_000;
const sourceSha = resolveGitSha();
const outDir = resolve(WORKTREE_ROOT, `docs/evidence/pm-integrated-acceptance/close-options${RUN_SUFFIX}`);
mkdirSync(outDir, { recursive: true });
await guardAcceptanceTarget();

const { sessions } = await ensureAccounts();
const manager = sessions.manager.client;
const results = [];
const record = (id, status, expected, actual) => {
  results.push({ id, status, expected, actual });
  console.log(`[close-options] ${id} ${status} — ${actual}`);
};

const health = (await manager.get('/api/health')).data;
const flags = {
  assignmentWindow: process.env.JOB_ASSIGNMENT_WINDOW_ENABLED ?? '(unset)',
  pastMeetingRecovery: process.env.PAST_MEETING_RECOVERY_ENABLED ?? '(unset)',
  overdueScanner: process.env.OVERDUE_SCANNER_ENABLED ?? '(unset)',
  geolocation: process.env.ACTION_SCOPED_GEOLOCATION_ENABLED ?? '(unset)',
  calendar: process.env.CALENDAR_ENABLED ?? '(unset)',
  webPush: process.env.WEB_PUSH_ENABLED ?? '(unset)',
};
assert.equal(flags.assignmentWindow, 'true', 'close options need JOB_ASSIGNMENT_WINDOW_ENABLED=true (production profile)');

const tag = new Date().toISOString().slice(11, 19).replace(/:/g, '');
// A fresh synthetic Staff with an empty calendar, so the expiring offer gets
// the intended ~10-minute response window. The password stays in memory.
const staffEmail = `pm-close-${tag}@pmaccept.invalid`;
const tempPw = generatePolicyPassword('ClT');
const finalPw = generatePolicyPassword('ClS');
const createdStaff = await sessions.admin.client.post('/api/users', {
  name: `Kapatma Kontrol Personeli ${tag}`, email: staffEmail, role: 'STAFF', temporaryPassword: tempPw,
  staffProfile: { title: 'Saha Personeli', phone: null, region: 'İstanbul Anadolu', managerUserId: sessions.manager.user.id },
});
assert.equal(createdStaff.status, 201, `create staff: ${createdStaff.status} ${createdStaff.text}`);
const staff = new ApiClient();
await staff.login(staffEmail, tempPw);
assert.equal((await staff.post('/api/auth/change-password', { currentPassword: tempPw, newPassword: finalPw })).status, 204);
const staffId = (await staff.login(staffEmail, finalPw)).id;
const cust = await manager.post('/api/customers', {
  name: `PM Kapatma Seçenekleri Kliniği ${tag}`, customerType: 'clinic', status: 'active',
  phone: '+905553339900', city: 'İstanbul', district: 'Üsküdar', assignedStaffUserId: staffId,
});
assert.equal(cust.status, 201, `customer ${cust.status} ${cust.text}`);
const contact = await manager.post(`/api/customers/${cust.data.id}/contacts`, {
  name: 'Dr. Seçenek Kontrol', title: 'Klinik Sorumlusu', phone: '+905553339901',
  email: `secenek.${tag}@pmaccept.invalid`,
});
assert.equal(contact.status, 201, `contact ${contact.status} ${contact.text}`);

async function createJob(title, startOffsetMin) {
  for (let i = 0; i < 10; i += 1) {
    const res = await manager.post('/api/job-cards', {
      clientActionId: randomUUID(), type: 'SALES_MEETING', title, description: 'Kapatma seçenekleri kontrolü',
      customerId: cust.data.id, contactId: contact.data.id, assignedTo: staffId, priority: 'normal',
      scheduledAt: new Date(Date.now() + (startOffsetMin + i) * MIN).toISOString(),
      engagementKind: 'SALES_MEETING',
    });
    if (res.status === 409 && res.data?.code === 'CALENDAR_CONFLICT') continue;
    assert.equal(res.status, 201, `create ${title}: ${res.status} ${res.text}`);
    return res.data;
  }
  throw new Error(`no free slot for ${title}`);
}
const detail = async (client, id) => {
  const res = await client.get(`/api/job-cards/${id}`);
  assert.equal(res.status, 200, `detail ${id}: ${res.status}`);
  return res.data;
};
const summary = (d) => ({
  status: d.status,
  version: d.version,
  offerState: d.assignmentOffer?.state ?? null,
  allowedCommands: d.workflowContext?.allowedCommands ?? null,
  allowedActions: d.workflowContext?.allowedActions ?? null,
  pastMeetingRecordAvailable: d.pastMeetingRecordAvailable,
  meetingHeldDecisionAvailable: d.meetingHeldDecisionAvailable,
});

// --- fixtures -----------------------------------------------------------------
// Declined: a normal future offer the Staff declines.
const declined = await createJob(`PM kapatma reddedilen ${tag}`, 3 * 24 * 60);
const dec = await staff.post(`/api/job-cards/${declined.id}/decline`, {
  clientActionId: randomUUID(), expectedVersion: declined.version,
  reasonCode: 'ON_LEAVE', reasonText: 'Kabul testi: o gün izinliyim.',
});
assert.equal(dec.status, 200, `decline: ${dec.status} ${dec.text}`);
// Expired: start ~70 min ahead → response deadline = max(start − 60, open + 10) ≈ now + 10 min.
const expired = await createJob(`PM kapatma süresi dolan ${tag}`, 70);
const expiredDue = Date.parse(expired.assignmentOffer?.acceptanceDueAt ?? (await detail(manager, expired.id)).assignmentOffer.acceptanceDueAt);
// Control: an ACCEPTED job with an open change request.
const control = await createJob(`PM kapatma değişiklik talebi ${tag}`, 4 * 24 * 60);
const acc = await staff.post(`/api/job-cards/${control.id}/accept`, { clientActionId: randomUUID(), expectedVersion: control.version });
assert.equal(acc.status, 200, `accept control: ${acc.status} ${acc.text}`);
const cr = await staff.post(`/api/job-cards/${control.id}/change-requests`, {
  clientActionId: randomUUID(), reasonCode: 'CUSTOMER_POSTPONED', reasonText: 'Kabul testi: müşteri erteleme istedi.',
});
assert.equal(cr.status, 201, `change request: ${cr.status} ${cr.text}`);
const changeRequestId = cr.data?.changeRequestId ?? cr.data?.id;

const waitMs = expiredDue - Date.now() + 20_000;
console.log(`[close-options] waiting ${Math.ceil(waitMs / 1000)}s for the offer deadline to pass…`);
if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));

// --- checks per recovery job --------------------------------------------------
for (const [label, job] of [['DECLINED', declined], ['EXPIRED', expired]]) {
  const before = await detail(manager, job.id);
  const s = summary(before);
  writeFileSync(resolve(outDir, `${label.toLowerCase()}-detail-summary.json`), `${JSON.stringify(s, null, 2)}\n`);
  const offerOk = label === 'DECLINED' ? s.offerState === 'DECLINED' : s.offerState === 'EXPIRED';
  record(`${label}_STATE`, s.status === 'NEW' && offerOk ? 'PASS' : 'FAIL',
    `status NEW, offer ${label}`, `status ${s.status}, offer ${s.offerState}`);
  const noCompletion = !(s.allowedCommands ?? []).some((c) => ['APPROVE', 'SUBMIT_FOR_APPROVAL', 'START', 'RECORD_PAST_MEETING'].includes(c));
  record(`${label}_NO_COMPLETION_PATH`, noCompletion && s.pastMeetingRecordAvailable === false && s.meetingHeldDecisionAvailable === false ? 'PASS' : 'FAIL',
    'no APPROVE/SUBMIT/START/RECORD_PAST_MEETING; PM and MEETING_HELD unavailable',
    `allowedCommands=${JSON.stringify(s.allowedCommands)} allowedActions=${JSON.stringify(s.allowedActions)} pm=${s.pastMeetingRecordAvailable} held=${s.meetingHeldDecisionAvailable}`);
  const approve = await manager.post(`/api/job-cards/${job.id}/approve`, { clientActionId: randomUUID(), expectedVersion: before.version });
  const pm = await staff.post(`/api/job-cards/${job.id}/record-past-meeting`, {
    clientActionId: randomUUID(), expectedVersion: before.version, meetingAt: new Date(Date.now() - 5 * MIN).toISOString(),
  });
  const afterRefusals = await detail(manager, job.id);
  record(`${label}_COMPLETION_REFUSED`, approve.status >= 400 && pm.status >= 400 && afterRefusals.version === before.version && afterRefusals.status === 'NEW' ? 'PASS' : 'FAIL',
    'approve and record-past-meeting refused; version unchanged',
    `approve ${approve.status}/${approve.data?.code}; record-past-meeting ${pm.status}/${pm.data?.code}; version ${before.version}→${afterRefusals.version}`);
  const cancel = await manager.post(`/api/job-cards/${job.id}/cancel`, {
    clientActionId: randomUUID(), expectedVersion: before.version, cancelReason: `Kabul testi: ${label} teklif yönetici tarafından kapatıldı.`,
  });
  const afterCancel = await detail(manager, job.id);
  record(`${label}_MANAGER_CANCEL`, cancel.status === 200 && afterCancel.status === 'CANCELLED' ? 'PASS' : 'FAIL',
    'manager cancel with a reason closes the job as CANCELLED',
    `cancel ${cancel.status}${cancel.data?.code ? `/${cancel.data.code}` : ''}; status ${afterCancel.status}; offer ${afterCancel.assignmentOffer?.state ?? null}`);
}

// --- control: change-request closure is not cancel or completion ----------------
const ctrlBefore = await detail(manager, control.id);
const resolveRes = await manager.post(`/api/job-cards/${control.id}/change-requests/${changeRequestId}/resolve`, {
  clientActionId: randomUUID(), resolution: 'REJECTED', note: 'Kabul testi: talep reddedildi, görüşme planlandığı gibi.',
});
const ctrlAfter = await detail(manager, control.id);
record('CHANGE_REQUEST_CLOSE_SEPARATE', resolveRes.status === 200 && ctrlAfter.status === ctrlBefore.status && ctrlAfter.status === 'ACCEPTED' ? 'PASS' : 'FAIL',
  'resolving the change request (REJECTED) leaves the job ACCEPTED: not a cancel, not a completion',
  `resolve ${resolveRes.status}${resolveRes.data?.code ? `/${resolveRes.data.code}` : ''}; job ${ctrlBefore.status}→${ctrlAfter.status}`);

const meta = {
  runner: 'run-close-options.mjs', sourceSha, releaseSha: health?.releaseSha ?? null,
  flags, finishedAt: new Date().toISOString(),
};
writeFileSync(resolve(outDir, 'results.json'), `${JSON.stringify({ meta, results }, null, 2)}\n`);
const failed = results.filter((r) => r.status !== 'PASS');
console.log(`[close-options] ${results.length - failed.length}/${results.length} PASS`);
if (failed.length) process.exitCode = 1;
