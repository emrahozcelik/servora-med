import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';

import {
  ACCEPT_HOME,
  ApiClient,
  BASE_URL,
  RUN_SUFFIX,
  SERVER_ENV_PATH,
  SERVER_ROOT,
  WORKTREE_ROOT,
  guardAcceptanceTarget,
  parseEnvFile,
} from './lib.mjs';
import { findOwnedListener, loadIdentity } from './env-guard.mjs';

export const EVIDENCE_DIR_B = resolve(
  WORKTREE_ROOT,
  `docs/evidence/pm-integrated-acceptance/run-b${RUN_SUFFIX}`,
);
export const GEO_SERVER_PORT = 3001;
export const GEO_BASE_URL = `http://127.0.0.1:${GEO_SERVER_PORT}`;
export const GEO_SERVER_PID_PATH = resolve(ACCEPT_HOME, 'server-geo.pid');
export const GEO_SERVER_LOG_PATH = resolve(ACCEPT_HOME, 'log/server-geo.log');

function readServerEnvSafe() {
  if (!existsSync(SERVER_ENV_PATH)) return {};
  return parseEnvFile(readFileSync(SERVER_ENV_PATH, 'utf8'));
}

/**
 * ApiClient targeting the secondary Fastify instance on 127.0.0.1:3001 while
 * preserving the configured CORS origin header so production origin checks
 * succeed without mutating server.env.
 */
export class GeoApiClient extends ApiClient {
  constructor(baseUrl = GEO_BASE_URL, origin = null) {
    super(baseUrl);
    const serverEnv = readServerEnvSafe();
    this.originHeader = origin || serverEnv.CORS_ORIGIN || BASE_URL;
  }

  async request(method, path, body) {
    const headers = {
      Origin: this.originHeader,
    };
    const cookie = this._cookieHeader();
    if (cookie) headers.Cookie = cookie;
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: payload,
    });
    this._updateCookies(res.headers);
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    return { status: res.status, data, text };
  }
}

// Stops the secondary Fastify only after verifying that the process
// listening on GEO_SERVER_PORT is the acceptance Fastify. The PID file is
// informational; a stale or foreign PID is never signalled.
async function terminateOwnedGeoServer() {
  const identity = loadIdentity(ACCEPT_HOME);
  const pid = findOwnedListener(GEO_SERVER_PORT, {
    serverRoot: identity.serverRoot,
    serverEnvPath: identity.serverEnvPath,
  });
  if (pid !== null) {
    process.kill(pid, 'SIGTERM');
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      try {
        process.kill(pid, 0);
        await new Promise((r) => setTimeout(r, 150));
      } catch {
        break;
      }
    }
    try {
      // Still the same verified process: escalate.
      process.kill(pid, 0);
      process.kill(pid, 'SIGKILL');
    } catch {
      // Exited cleanly
    }
  }
  try {
    unlinkSync(GEO_SERVER_PID_PATH);
  } catch {
    // Already removed
  }
}

export async function startGeoFastify() {
  await guardAcceptanceTarget();
  await terminateOwnedGeoServer();
  mkdirSync(dirname(GEO_SERVER_LOG_PATH), { recursive: true });
  const serverEnv = readServerEnvSafe();
  const hasProvider = Boolean((process.env.REVERSE_GEOCODER_PROVIDER || serverEnv.REVERSE_GEOCODER_PROVIDER || '').trim());
  const hasApiKey = Boolean((process.env.GOOGLE_GEOCODING_API_KEY || serverEnv.GOOGLE_GEOCODING_API_KEY || '').trim());

  const logFd = openSync(GEO_SERVER_LOG_PATH, 'a');
  const child = spawn(
    'node',
    [`--env-file=${SERVER_ENV_PATH}`, 'dist/index.js'],
    {
      cwd: SERVER_ROOT,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        PORT: String(GEO_SERVER_PORT),
        HOST: '127.0.0.1',
        ACTION_SCOPED_GEOLOCATION_ENABLED: 'true',
        PAST_MEETING_RECOVERY_ENABLED: 'true',
        ...(hasProvider ? {} : { REVERSE_GEOCODER_PROVIDER: 'google' }),
        ...(hasApiKey ? {} : { GOOGLE_GEOCODING_API_KEY: 'pm-acceptance-unused-key' }),
      },
    },
  );
  closeSync(logFd);
  child.unref();
  writeFileSync(GEO_SERVER_PID_PATH, `${child.pid}\n`, 'utf8');

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${GEO_BASE_URL}/api/health`);
      if (res.status === 200) {
        const body = await res.json();
        if (body.status === 'ok') return child.pid;
      }
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  await stopGeoFastify();
  throw new Error(`Secondary geolocation Fastify did not become healthy on ${GEO_BASE_URL} within 15s`);
}

export async function stopGeoFastify() {
  await terminateOwnedGeoServer();
}

/**
 * Reassigns a job via manager PATCH, supplying pastStartAcknowledgement if the
 * assignment-window feature flag demands one for a past scheduledAt.
 */
export async function reassignJobToStaff(managerApi, jobId, expectedVersion, newAssigneeId) {
  const res = await managerApi.patch(`/api/job-cards/${jobId}`, {
    expectedVersion,
    assignedTo: newAssigneeId,
  });
  if (res.status === 409 && res.data?.code === 'PAST_START_ACKNOWLEDGEMENT_REQUIRED') {
    const retry = await managerApi.patch(`/api/job-cards/${jobId}`, {
      expectedVersion,
      assignedTo: newAssigneeId,
      pastStartAcknowledgement: {
        code: 'CUSTOMER_CONFIRMED_LATER_TIME',
        text: 'Yönetici tarafından atama devri için müşteri durumu teyit edildi.',
      },
    });
    assert.equal(retry.status, 200, `reassignJobToStaff retry failed: ${retry.status} ${retry.text}`);
    return retry.data;
  }
  assert.equal(res.status, 200, `reassignJobToStaff failed: ${res.status} ${res.text}`);
  return res.data;
}

/**
 * Reschedules a job via manager PATCH, including deadlineExtensionReason and
 * changeRequestResolution, and handling optional pastStartAcknowledgement.
 */
export async function rescheduleJobByManager(
  managerApi,
  jobId,
  { expectedVersion, scheduledAt, changeRequestId, note = 'Yönetici yeniden planladı.' },
) {
  const payload = {
    expectedVersion,
    scheduledAt,
    deadlineExtensionReason: 'Müşteri talebiyle yeni tarih belirlendi.',
    ...(changeRequestId
      ? {
          changeRequestResolution: {
            changeRequestId,
            resolution: 'RESCHEDULED',
            note,
          },
        }
      : {}),
  };
  return managerApi.patch(`/api/job-cards/${jobId}`, payload);
}

/**
 * Records a past meeting, saves positive meeting details, and submits for
 * approval via API (used to prepare downstream scenarios S4b, S7a, S7b).
 */
export async function recordAndSubmitPastMeeting(staffApi, jobId, contactId, summaryText) {
  const detail0 = (await staffApi.get(`/api/job-cards/${jobId}`)).data;
  const acceptedMs = Date.parse(detail0.workflowContext.lifecycle.acceptedAt);
  const nowMs = Date.now();
  const meetingMs = Math.max(acceptedMs + 5_000, Math.min(nowMs - 5_000, acceptedMs + 30_000));
  assert(meetingMs >= acceptedMs && meetingMs <= Date.now(), 'Invalid prepared meetingAt window');
  const meetingAt = new Date(meetingMs).toISOString();

  const rec = await staffApi.post(`/api/job-cards/${jobId}/record-past-meeting`, {
    clientActionId: randomUUID(),
    expectedVersion: detail0.version,
    meetingAt,
  });
  assert.equal(rec.status, 200, `record-past-meeting failed for ${jobId}: ${rec.status} ${rec.text}`);

  const md = await staffApi.patch(`/api/job-cards/${jobId}/meeting-details`, {
    clientActionId: randomUUID(),
    expectedVersion: rec.data.version,
    outcome: 'POSITIVE',
    metContactId: contactId,
    meetingSummary: summaryText,
  });
  assert.equal(md.status, 200, `patch meeting-details failed for ${jobId}: ${md.status} ${md.text}`);

  const sub = await staffApi.post(`/api/job-cards/${jobId}/submit-for-approval`, {
    clientActionId: randomUUID(),
    expectedVersion: md.data.jobCardVersion,
    note: 'Geçmiş görüşme onaya gönderildi.',
  });
  assert.equal(sub.status, 200, `submit-for-approval failed for ${jobId}: ${sub.status} ${sub.text}`);
  return {
    recorded: rec.data,
    submitted: sub.data,
    meetingAt,
  };
}

export async function setupFixturesB(accounts, sessions) {
  const manager = sessions?.manager?.client ?? new ApiClient();
  const managerUser = sessions?.manager?.user ?? await manager.login(accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD);
  const staff = sessions?.staff?.client ?? new ApiClient();
  const staffUser = sessions?.staff?.user ?? await staff.login(accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD);
  const staff2 = sessions?.staff2?.client ?? new ApiClient();
  const staff2User = sessions?.staff2?.user ?? await staff2.login(accounts.STAFF2_EMAIL, accounts.STAFF2_PASSWORD);
  const org2Manager = sessions?.org2Manager?.client ?? new ApiClient();
  const org2ManagerUser = sessions?.org2Manager?.user ?? await org2Manager.login(accounts.ORG2_MANAGER_EMAIL, accounts.ORG2_MANAGER_PASSWORD);
  const org2Staff = sessions?.org2Staff?.client ?? new ApiClient();
  const org2StaffUser = sessions?.org2Staff?.user ?? await org2Staff.login(accounts.ORG2_STAFF_EMAIL, accounts.ORG2_STAFF_PASSWORD);

  // 1. Ensure at least two active products in Org 1
  const prodListRes = await manager.get('/api/products?status=active&limit=50');
  assert.equal(prodListRes.status, 200);
  const existingProducts = prodListRes.data.items ?? prodListRes.data;
  const products = [...existingProducts];
  if (products.length < 2) {
    const suffix = Date.now().toString(36).toUpperCase();
    const p2Res = await manager.post('/api/products', {
      name: `PM RunB Dental Set ${suffix}`,
      sku: `PMB-SET-${suffix}`,
      brand: 'Servora Dental',
      category: 'Restoratif',
      model: 'PMB-300',
      unit: 'kutu',
      referencePrice: 5200,
    });
    assert.equal(p2Res.status, 201, `create product failed: ${p2Res.status} ${p2Res.text}`);
    products.push(p2Res.data);
  }
  assert(products.length >= 2, 'Expected at least 2 active products');

  // 2. Create dedicated Org 1 Customer + Contact
  const tag = `B${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`;
  const custRes = await manager.post('/api/customers', {
    name: `PM Kabul B Kliniği ${tag}`,
    customerType: 'clinic',
    status: 'active',
    phone: '+905553334455',
    city: 'İstanbul',
    district: 'Kadıköy',
    assignedStaffUserId: staffUser.id,
  });
  assert.equal(custRes.status, 201, `createCustomer failed: ${custRes.status} ${custRes.text}`);
  const customerId = custRes.data.id;

  const contactRes = await manager.post(`/api/customers/${customerId}/contacts`, {
    name: 'Dr. Mert Kaya',
    title: 'Başhekim',
    phone: '+905553334466',
    email: `mert.${tag.toLowerCase()}@pmaccept.invalid`,
  });
  assert.equal(contactRes.status, 201, `createContact failed: ${contactRes.status} ${contactRes.text}`);
  const contactId = contactRes.data.id;

  const t0 = Date.now();
  const minMs = 60_000;
  let nextPastOffsetMin = 480; // start at now - 8h to stay well clear of run-a windows

  const createPlainMeeting = async ({
    title,
    candidateScheduledAts,
    accept = true,
    openCr = true,
    assignee = null,
  }) => {
    // The S8 live meeting may use the second staff so earlier runs' live
    // windows on the first staff do not block it.
    const owner = assignee ?? { client: staff, id: staffUser.id };
    let created = null;
    for (const scheduledAt of candidateScheduledAts) {
      let res = await manager.post('/api/job-cards', {
        clientActionId: randomUUID(),
        type: 'SALES_MEETING',
        title,
        description: 'PM entegre kabul Koşu B senaryosu',
        customerId,
        contactId,
        assignedTo: owner.id,
        priority: 'normal',
        scheduledAt,
        engagementKind: 'SALES_MEETING',
      });
      if (res.status === 409 && res.data?.code === 'PAST_START_ACKNOWLEDGEMENT_REQUIRED') {
        res = await manager.post('/api/job-cards', {
          clientActionId: randomUUID(),
          type: 'SALES_MEETING',
          title,
          description: 'PM entegre kabul Koşu B senaryosu',
          customerId,
          contactId,
          assignedTo: owner.id,
          priority: 'normal',
          scheduledAt,
          engagementKind: 'SALES_MEETING',
          pastStartAcknowledgement: {
            code: 'CUSTOMER_CONFIRMED_LATER_TIME',
            text: 'Kabul testi geçmiş görüşme ön kurulumu.',
          },
        });
      }
      if (res.status === 409 && res.data?.code === 'CALENDAR_CONFLICT') {
        continue;
      }
      assert.equal(res.status, 201, `create ${title} failed: ${res.status} ${res.text}`);
      created = res.data;
      break;
    }
    assert(created, `Could not find conflict-free slot for ${title}`);

    let crId = null;
    if (accept) {
      const d = (await owner.client.get(`/api/job-cards/${created.id}`)).data;
      const acc = await owner.client.post(`/api/job-cards/${created.id}/accept`, {
        clientActionId: randomUUID(),
        expectedVersion: d.version,
      });
      assert.equal(acc.status, 200, `accept ${created.id} failed: ${acc.status} ${acc.text}`);
      if (openCr) {
        const cr = await owner.client.post(`/api/job-cards/${created.id}/change-requests`, {
          clientActionId: randomUUID(),
          reasonCode: 'CUSTOMER_POSTPONED',
          reasonText: 'Müşteri görüşmesi erken gerçekleşti, geçmiş görüşme kaydı gerekiyor.',
        });
        assert.equal(cr.status, 201, `createChangeRequest ${created.id} failed: ${cr.status} ${cr.text}`);
        crId = cr.data.changeRequestId;
      }
    }

    const latest = (await owner.client.get(`/api/job-cards/${created.id}`)).data;
    return {
      id: created.id,
      title,
      version: latest.version,
      acceptedAt: latest.workflowContext.lifecycle.acceptedAt,
      scheduledAt: latest.scheduledAt,
      scheduledEndsAt: latest.scheduledEndsAt,
      changeRequestId: crId,
    };
  };

  const createPastEligibleMeeting = async (title) => {
    const candidates = [];
    // Earlier acceptance runs occupy recent past windows; search further back.
    for (let i = 0; i < 160; i += 1) {
      candidates.push(new Date(t0 - (nextPastOffsetMin + i * 90) * minMs).toISOString());
    }
    nextPastOffsetMin += 90;
    const job = await createPlainMeeting({
      title,
      candidateScheduledAts: candidates,
      accept: true,
      openCr: true,
    });
    // Advance cursor past whichever slot succeeded
    const usedAgoMin = Math.ceil((t0 - Date.parse(job.scheduledAt)) / minMs);
    if (usedAgoMin >= nextPastOffsetMin) {
      nextPastOffsetMin = usedAgoMin + 90;
    }
    return job;
  };

  const jobS2 = await createPastEligibleMeeting(`PM B S2 Bağlı Satış ${tag}`);
  const jobS4b = await createPastEligibleMeeting(`PM B S4 Satışsız Onay ${tag}`);
  const jobS7a = await createPastEligibleMeeting(`PM B S7a Revizyon ${tag}`);
  const jobS7b = await createPastEligibleMeeting(`PM B S7b Geri Çekme ${tag}`);
  const jobS7c1 = await createPastEligibleMeeting(`PM B S7c1 Yarış START ${tag}`);
  const jobS7c2 = await createPastEligibleMeeting(`PM B S7c2 Yarış MEETING_HELD ${tag}`);
  const jobS7c3 = await createPastEligibleMeeting(`PM B S7c3 Yarış Reschedule ${tag}`);
  const jobS7d = await createPastEligibleMeeting(`PM B S7d Sürüm ve Tekrar ${tag}`);
  const jobS11 = await createPastEligibleMeeting(`PM B S11 Zaman Kuralı ${tag}`);
  const jobAccess = await createPastEligibleMeeting(`PM B ACCESS Yetki ${tag}`);
  const jobLocation = await createPastEligibleMeeting(`PM B LOCATION Konum ${tag}`);
  const jobP14 = await createPastEligibleMeeting(`PM B P14 UI010 ${tag}`);

  // Normal live SALES_MEETING near now (within 30m early-start window, scheduledEndsAt > now, no CR)
  const jobS8 = await createPlainMeeting({
    title: `PM B S8 Normal Canlı Akış ${tag}`,
    candidateScheduledAts: [
      new Date(t0 + 2 * minMs).toISOString(),
      new Date(t0 - 2 * minMs).toISOString(),
      new Date(t0 + 10 * minMs).toISOString(),
      new Date(t0 + 20 * minMs).toISOString(),
      new Date(t0 - 10 * minMs).toISOString(),
    ],
    accept: true,
    openCr: false,
    assignee: { client: staff2, id: staff2User.id },
  });

  return {
    createdAt: new Date().toISOString(),
    org1: {
      organizationId: managerUser.organizationId,
      managerId: managerUser.id,
      staffId: staffUser.id,
      staff2Id: staff2User.id,
      customerId,
      contactId,
      products: products.slice(0, 2).map((p) => ({ id: p.id, name: p.name, sku: p.sku ?? null })),
      jobs: {
        jobS2,
        jobS4b,
        jobS7a,
        jobS7b,
        jobS7c1,
        jobS7c2,
        jobS7c3,
        jobS7d,
        jobS8,
        jobS11,
        jobAccess,
        jobLocation,
        jobP14,
      },
    },
    org2: {
      organizationId: org2ManagerUser.organizationId,
      managerId: org2ManagerUser.id,
      staffId: org2StaffUser.id,
    },
  };
}
