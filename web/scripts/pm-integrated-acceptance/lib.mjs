import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, closeSync, existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  assertAcceptanceTarget,
  checkTargets,
  findOwnedListener,
  loadIdentity,
  resolveSourceSha,
} from './env-guard.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const WORKTREE_ROOT = resolve(__dirname, '../../..');
export const SERVER_ROOT = resolve(WORKTREE_ROOT, 'server');
export const WEB_ROOT = resolve(WORKTREE_ROOT, 'web');
export const BASE_URL = process.env.PM_BASE_URL || 'http://127.0.0.1:4173';
export const ACCEPT_HOME = resolve(process.env.HOME, '.servora-acceptance/pm');
export const ACCOUNTS_ENV_PATH = resolve(ACCEPT_HOME, 'accounts.env');
export const SERVER_ENV_PATH = resolve(ACCEPT_HOME, 'server.env');
export const SERVER_PID_PATH = resolve(ACCEPT_HOME, 'server.pid');
export const SERVER_LOG_PATH = resolve(ACCEPT_HOME, 'log/server.log');
// PM_RUN_LABEL keeps a recheck from overwriting recorded evidence:
// run-a-<label>, run-b-<label>.
const RUN_LABEL = process.env.PM_RUN_LABEL ?? '';
if (RUN_LABEL && !/^[a-z0-9-]{1,32}$/.test(RUN_LABEL)) {
  throw new Error('PM_RUN_LABEL must match ^[a-z0-9-]{1,32}$');
}
export const RUN_SUFFIX = RUN_LABEL ? `-${RUN_LABEL}` : '';
export const EVIDENCE_DIR = resolve(WORKTREE_ROOT, `docs/evidence/pm-integrated-acceptance/run-a${RUN_SUFFIX}`);
export const FLEET_EVIDENCE_DIR = process.env.FLEET_EVIDENCE_DIR
  ? resolve(process.env.FLEET_EVIDENCE_DIR)
  : null;

const require = createRequire(import.meta.url);
const { Pool } = require(resolve(SERVER_ROOT, 'node_modules/pg'));

// Source SHA of the release under test (acceptance worktree HEAD). Throws
// instead of falling back to a fixed SHA.
export function resolveGitSha() {
  return resolveSourceSha(SERVER_ROOT);
}

let acceptanceGuardPassed = false;

// Fail-closed gate before passwords, direct inserts or process signals.
export async function guardAcceptanceTarget() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    // Shape checks first so a wrong URL is refused before any connection.
    checkTargets(loadIdentity(ACCEPT_HOME), {
      token: process.env.PM_ACCEPTANCE_TOKEN,
      baseUrl: BASE_URL,
      databaseUrl: process.env.DATABASE_URL,
      serverRoot: SERVER_ROOT,
    });
    const result = await assertAcceptanceTarget({
      acceptHome: ACCEPT_HOME,
      baseUrl: BASE_URL,
      databaseUrl: process.env.DATABASE_URL,
      serverRoot: SERVER_ROOT,
      query: async (sql) => (await pool.query(sql)).rows,
    });
    acceptanceGuardPassed = true;
    return result;
  } finally {
    await pool.end();
  }
}

export function generatePolicyPassword(prefix = 'PmAc') {
  // Policy: 6..128 chars, >= 1 uppercase, >= 1 digit, >= 1 symbol.
  // Explicitly avoid '#' because Node --env-file treats '#' as a comment.
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@$%^&*_-+=';
  const pick = (pool) => pool[randomBytes(1)[0] % pool.length];
  const chars = [
    ...prefix.split(''),
    pick(upper),
    pick(upper),
    pick(lower),
    pick(lower),
    pick(digits),
    pick(digits),
    pick(symbols),
    pick(symbols),
    pick(upper),
    pick(lower),
    pick(digits),
    pick(symbols),
  ];
  return chars.join('');
}

export function parseEnvFile(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1);
    out[key] = val;
  }
  return out;
}

export function writeEnvFile0600(filePath, entries) {
  const lines = Object.entries(entries).map(([k, v]) => `${k}=${v}`);
  writeFileSync(filePath, lines.join('\n') + '\n', { mode: 0o600 });
  chmodSync(filePath, 0o600);
}

export class ApiClient {
  constructor(baseUrl = BASE_URL) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  _updateCookies(headers) {
    const setCookies = typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : [];
    for (const raw of setCookies) {
      const semi = raw.indexOf(';');
      const pair = semi === -1 ? raw : raw.slice(0, semi);
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        if (value === '' || raw.toLowerCase().includes('max-age=0')) {
          this.cookies.delete(name);
        } else {
          this.cookies.set(name, value);
        }
      }
    }
  }

  _cookieHeader() {
    if (this.cookies.size === 0) return undefined;
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async request(method, path, body) {
    const headers = {
      Origin: this.baseUrl,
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

  get(path) { return this.request('GET', path); }
  post(path, body) { return this.request('POST', path, body); }
  patch(path, body) { return this.request('PATCH', path, body); }
  delete(path, body) { return this.request('DELETE', path, body); }

  async login(email, password) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await this.post('/api/auth/login', { email, password });
      if (res.status === 429 && attempt < 2) {
        const waitSec = Number(res.data?.retryAfterSeconds) || 62;
        console.log(`[api] Login rate-limited for ${email}; waiting ${waitSec}s...`);
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      assert.equal(res.status, 200, `Login failed for ${email}: status=${res.status} ${res.text}`);
      return res.data.user;
    }
    throw new Error(`Login failed after retries for ${email}`);
  }

  async logout() {
    await this.post('/api/auth/logout');
    this.cookies.clear();
  }
}

export async function ensureAccounts() {
  await guardAcceptanceTarget();
  if (existsSync(ACCOUNTS_ENV_PATH)) {
    const accounts = parseEnvFile(readFileSync(ACCOUNTS_ENV_PATH, 'utf8'));
    const requiredKeys = [
      'ADMIN_EMAIL', 'ADMIN_PASSWORD',
      'MANAGER_EMAIL', 'MANAGER_PASSWORD',
      'STAFF_EMAIL', 'STAFF_PASSWORD',
      'STAFF2_EMAIL', 'STAFF2_PASSWORD',
      'ORG2_MANAGER_EMAIL', 'ORG2_MANAGER_PASSWORD',
      'ORG2_STAFF_EMAIL', 'ORG2_STAFF_PASSWORD',
    ];
    const hasAll = requiredKeys.every((k) => Boolean(accounts[k]));
    if (hasAll) {
      // Verify all accounts can log in cleanly without mustChangePassword, reusing sessions.
      const sessions = {};
      for (const [key, prefix] of [
        ['admin', 'ADMIN'],
        ['manager', 'MANAGER'],
        ['staff', 'STAFF'],
        ['staff2', 'STAFF2'],
        ['org2Manager', 'ORG2_MANAGER'],
        ['org2Staff', 'ORG2_STAFF'],
      ]) {
        const c = new ApiClient();
        const user = await c.login(accounts[`${prefix}_EMAIL`], accounts[`${prefix}_PASSWORD`]);
        assert.equal(user.mustChangePassword, false, `${prefix} still requires password change`);
        sessions[key] = { client: c, user };
      }
      return { accounts, sessions };
    }
  }

  const seedPw = process.env.DEV_SEED_PASSWORD;
  assert(seedPw && seedPw.length > 0, 'DEV_SEED_PASSWORD must be set when accounts.env does not exist');

  const adminEmail = 'admin@servora.local';
  const managerEmail = 'manager@servora.local';
  const staffEmail = 'staff@servora.local';
  const adminPw = generatePolicyPassword('Adm');
  const managerPw = generatePolicyPassword('Mgr');
  const staffPw = generatePolicyPassword('Stf');

  const rotateSeeded = async (email, newPw) => {
    const c = new ApiClient();
    const user = await c.login(email, seedPw);
    if (user.mustChangePassword) {
      const ch = await c.post('/api/auth/change-password', {
        currentPassword: seedPw,
        newPassword: newPw,
      });
      assert.equal(ch.status, 204, `change-password failed for ${email}: ${ch.status} ${ch.text}`);
      const authed = await c.login(email, newPw);
      assert.equal(authed.mustChangePassword, false);
      return { client: c, user: authed };
    }
    throw new Error(`Seeded user ${email} did not have mustChangePassword=true and accounts.env was absent`);
  };

  const adminSession = await rotateSeeded(adminEmail, adminPw);
  const managerSession = await rotateSeeded(managerEmail, managerPw);
  const staffSession = await rotateSeeded(staffEmail, staffPw);

  // Create STAFF2 in Org 1 via real People API
  const staff2Email = 'staff2@servora.local';
  const staff2TempPw = generatePolicyPassword('Tmp');
  const staff2Pw = generatePolicyPassword('St2');

  const existingUsersRes = await adminSession.client.get('/api/users');
  assert.equal(existingUsersRes.status, 200);
  let staff2Exists = Array.isArray(existingUsersRes.data)
    ? existingUsersRes.data.some((u) => u.email === staff2Email)
    : Array.isArray(existingUsersRes.data?.items)
      ? existingUsersRes.data.items.some((u) => u.email === staff2Email)
      : false;

  let staff2Session;
  if (!staff2Exists) {
    const createRes = await adminSession.client.post('/api/users', {
      name: 'İkinci Saha Personeli',
      email: staff2Email,
      role: 'STAFF',
      temporaryPassword: staff2TempPw,
      staffProfile: {
        title: 'Saha Personeli 2',
        phone: null,
        region: 'İstanbul Anadolu',
        managerUserId: managerSession.user.id,
      },
    });
    assert.equal(createRes.status, 201, `createUser STAFF2 failed: ${createRes.status} ${createRes.text}`);

    const s2Client = new ApiClient();
    await s2Client.login(staff2Email, staff2TempPw);
    const s2Change = await s2Client.post('/api/auth/change-password', {
      currentPassword: staff2TempPw,
      newPassword: staff2Pw,
    });
    assert.equal(s2Change.status, 204, `STAFF2 change-password failed: ${s2Change.status}`);
    const s2User = await s2Client.login(staff2Email, staff2Pw);
    staff2Session = { client: s2Client, user: s2User };
  } else {
    throw new Error(`STAFF2 (${staff2Email}) already exists while accounts.env was missing`);
  }

  // Create Org 2 via tsx helper against DATABASE_URL
  const org2ManagerEmail = 'manager@org2.servora.local';
  const org2StaffEmail = 'staff@org2.servora.local';
  const org2ManagerPw = generatePolicyPassword('O2M');
  const org2StaffPw = generatePolicyPassword('O2S');

  await guardAcceptanceTarget();
  const tsxBin = resolve(SERVER_ROOT, 'node_modules/.bin/tsx');
  const createOrg2Script = resolve(__dirname, 'create-second-org.ts');
  execFileSync(tsxBin, [createOrg2Script], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      ORG2_MANAGER_EMAIL: org2ManagerEmail,
      ORG2_MANAGER_PASSWORD: org2ManagerPw,
      ORG2_STAFF_EMAIL: org2StaffEmail,
      ORG2_STAFF_PASSWORD: org2StaffPw,
    },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  // Verify Org 2 logins work through real API
  const org2MgrClient = new ApiClient();
  const org2MgrUser = await org2MgrClient.login(org2ManagerEmail, org2ManagerPw);
  const org2StfClient = new ApiClient();
  const org2StfUser = await org2StfClient.login(org2StaffEmail, org2StaffPw);

  const accounts = {
    ADMIN_EMAIL: adminEmail,
    ADMIN_PASSWORD: adminPw,
    MANAGER_EMAIL: managerEmail,
    MANAGER_PASSWORD: managerPw,
    STAFF_EMAIL: staffEmail,
    STAFF_PASSWORD: staffPw,
    STAFF2_EMAIL: staff2Email,
    STAFF2_PASSWORD: staff2Pw,
    ORG2_MANAGER_EMAIL: org2ManagerEmail,
    ORG2_MANAGER_PASSWORD: org2ManagerPw,
    ORG2_STAFF_EMAIL: org2StaffEmail,
    ORG2_STAFF_PASSWORD: org2StaffPw,
  };
  writeEnvFile0600(ACCOUNTS_ENV_PATH, accounts);
  return {
    accounts,
    sessions: {
      admin: adminSession,
      manager: managerSession,
      staff: staffSession,
      staff2: staff2Session,
      org2Manager: { client: org2MgrClient, user: org2MgrUser },
      org2Staff: { client: org2StfClient, user: org2StfUser },
    },
  };
}

export async function setupFixtures(accounts, sessions) {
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
      name: `PM Kabul Kompozit Kiti ${suffix}`,
      sku: `PM-KIT-${suffix}`,
      brand: 'Servora Dental',
      category: 'Restoratif',
      model: 'PM-200',
      unit: 'kutu',
      referencePrice: 4500,
    });
    assert.equal(p2Res.status, 201, `create product failed: ${p2Res.status} ${p2Res.text}`);
    products.push(p2Res.data);
  }
  assert(products.length >= 2, 'Expected at least 2 active products');

  // 2. Create a dedicated Org 1 Customer + Contact (müşteri yetkilisi)
  const tag = new Date().toISOString().slice(11, 19).replace(/:/g, '');
  const custRes = await manager.post('/api/customers', {
    name: `PM Kabul Diş Polikliniği ${tag}`,
    customerType: 'clinic',
    status: 'active',
    phone: '+905552223344',
    city: 'İstanbul',
    district: 'Beşiktaş',
    assignedStaffUserId: staffUser.id,
  });
  assert.equal(custRes.status, 201, `createCustomer failed: ${custRes.status} ${custRes.text}`);
  const customerId = custRes.data.id;

  const contactRes = await manager.post(`/api/customers/${customerId}/contacts`, {
    name: 'Dr. Selin Arslan',
    title: 'Klinik Sorumlusu',
    phone: '+905552223355',
    email: `selin.${tag}@pmaccept.invalid`,
  });
  assert.equal(contactRes.status, 201, `createContact failed: ${contactRes.status} ${contactRes.text}`);
  const contactId = contactRes.data.id;

  // 3. Create & complete a source GENERAL_TASK so Job A can be a follow-up SALES_MEETING
  const srcCreateRes = await manager.post('/api/job-cards', {
    clientActionId: randomUUID(),
    type: 'GENERAL_TASK',
    title: `PM Kaynak Ön Hazırlık ${tag}`,
    description: 'Takip ziyareti için tamamlanan kaynak görev',
    customerId,
    contactId,
    assignedTo: staffUser.id,
    priority: 'normal',
  });
  assert.equal(srcCreateRes.status, 201, `create source task failed: ${srcCreateRes.status} ${srcCreateRes.text}`);
  const sourceJobId = srcCreateRes.data.id;

  let srcDetail = (await staff.get(`/api/job-cards/${sourceJobId}`)).data;
  const acceptSrc = await staff.post(`/api/job-cards/${sourceJobId}/accept`, {
    clientActionId: randomUUID(),
    expectedVersion: srcDetail.version,
  });
  assert.equal(acceptSrc.status, 200);
  const startSrc = await staff.post(`/api/job-cards/${sourceJobId}/start`, {
    clientActionId: randomUUID(),
    expectedVersion: acceptSrc.data.version,
  });
  assert.equal(startSrc.status, 200);
  const submitSrc = await staff.post(`/api/job-cards/${sourceJobId}/submit-for-approval`, {
    clientActionId: randomUUID(),
    expectedVersion: startSrc.data.version,
    note: 'Kaynak görev tamamlandı.',
  });
  assert.equal(submitSrc.status, 200);
  const approveSrc = await manager.post(`/api/job-cards/${sourceJobId}/approve`, {
    clientActionId: randomUUID(),
    expectedVersion: submitSrc.data.version,
    note: 'Onaylandı.',
  });
  assert.equal(approveSrc.status, 200, `approve source task failed: ${approveSrc.status} ${approveSrc.text}`);

  // 4. Batch-create the 4 non-overlapping SALES_MEETING jobs for STAFF in Org 1.
  //    Canonical SALES_MEETING duration is 60 min.
  //    Job A starts at T0 - 57m40s => ends at T0 + 2m20s (140s future window so
  //    we can verify pre-end negative checks cleanly and wait only ~140s once!).
  //    Jobs B, C, D occupy earlier non-overlapping 60-min windows.
  const t0 = Date.now();
  const minMs = 60_000;
  const iso = (ms) => new Date(ms).toISOString();

  // Earlier acceptance runs leave meetings on the staff calendar. Each job
  // tries candidate slots and skips only CALENDAR_CONFLICT (correct server
  // behaviour, not under test); any other refusal still fails the run.
  const createInFreeSlot = async (title, candidates, post) => {
    for (const scheduledAt of candidates) {
      const res = await post(scheduledAt);
      if (res.status === 409 && res.data?.code === 'CALENDAR_CONFLICT') continue;
      assert.equal(res.status, 201, `create ${title} failed: ${res.status} ${res.text}`);
      return res.data.id;
    }
    throw new Error(`No conflict-free slot for ${title}`);
  };

  // Job A (follow-up SALES_MEETING -> S1, S5, S6, S12). Follow-up lead rule:
  // at least 15 min after the source action time; keep the wait short.
  const jobATitle = `PM S1/S5/S6/S12 Geçmiş Görüşme ${tag}`;
  const jobAId = await createInFreeSlot(
    jobATitle,
    Array.from({ length: 30 }, (_, i) => iso(t0 + (16 + i * 5) * minMs)),
    (scheduledAt) => manager.post(`/api/job-cards/${sourceJobId}/follow-ups`, {
      clientActionId: randomUUID(),
      type: 'SALES_MEETING',
      title: jobATitle,
      followUpInstructions: 'Müşteri ziyaretini tamamlayın ve sonucu kaydedin.',
      scheduledAt,
      assignedTo: staffUser.id,
      priority: 'high',
      contactId,
      engagementKind: 'SALES_MEETING',
    }),
  );

  // B, C and D must lie in the past: search backwards from t0 - 120 min.
  let nextPastOffsetMin = 120;
  const createMeeting = async (title) => {
    const candidates = Array.from({ length: 160 }, (_, i) => iso(t0 - (nextPastOffsetMin + i * 90) * minMs));
    const id = await createInFreeSlot(title, candidates, (scheduledAt) => manager.post('/api/job-cards', {
      clientActionId: randomUUID(),
      type: 'SALES_MEETING',
      title,
      description: 'PM entegre kabul senaryosu',
      customerId,
      contactId,
      assignedTo: staffUser.id,
      priority: 'normal',
      scheduledAt,
      engagementKind: 'SALES_MEETING',
    }));
    const created = (await manager.get(`/api/job-cards/${id}`)).data;
    nextPastOffsetMin = Math.round((t0 - Date.parse(created.scheduledAt)) / minMs) + 90;
    return id;
  };

  const jobBId = await createMeeting(`PM S3 Yönetici Beyanı ${tag}`);
  const jobCId = await createMeeting(`PM S1 Talepsiz Negatif ${tag}`);
  const jobDId = await createMeeting(`PM Flag Toggle ${tag}`);

  // Staff accepts all 4 jobs and opens change requests on A, B, D (NOT C)
  const acceptAndRequest = async (jobId, openCr) => {
    const d = (await staff.get(`/api/job-cards/${jobId}`)).data;
    const acc = await staff.post(`/api/job-cards/${jobId}/accept`, {
      clientActionId: randomUUID(),
      expectedVersion: d.version,
    });
    assert.equal(acc.status, 200, `accept ${jobId} failed: ${acc.status} ${acc.text}`);
    let crId = null;
    if (openCr) {
      const cr = await staff.post(`/api/job-cards/${jobId}/change-requests`, {
        clientActionId: randomUUID(),
        reasonCode: 'CUSTOMER_POSTPONED',
        reasonText: 'Müşteri görüşme saati değişti, geçmiş görüşme kaydı gerekebilir.',
      });
      assert.equal(cr.status, 201, `createChangeRequest ${jobId} failed: ${cr.status} ${cr.text}`);
      crId = cr.data.changeRequestId;
    }
    const latest = (await staff.get(`/api/job-cards/${jobId}`)).data;
    return {
      id: jobId,
      version: latest.version,
      acceptedAt: latest.workflowContext.lifecycle.acceptedAt,
      scheduledAt: latest.scheduledAt,
      scheduledEndsAt: latest.scheduledEndsAt,
      changeRequestId: crId,
    };
  };

  const jobA = await acceptAndRequest(jobAId, true);
  const jobB = await acceptAndRequest(jobBId, true);
  const jobC = await acceptAndRequest(jobCId, false);
  const jobD = await acceptAndRequest(jobDId, true);

  // 5. Org 2 fixtures: customer, contact, meeting job (Job E)
  const org2CustRes = await org2Manager.post('/api/customers', {
    name: `Org2 İzolasyon Kliniği ${tag}`,
    customerType: 'clinic',
    status: 'active',
    assignedStaffUserId: org2StaffUser.id,
  });
  assert.equal(org2CustRes.status, 201, `Org2 customer failed: ${org2CustRes.status} ${org2CustRes.text}`);
  const org2CustId = org2CustRes.data.id;

  const org2ContactRes = await org2Manager.post(`/api/customers/${org2CustId}/contacts`, {
    name: 'Dr. Can Öztürk',
    title: 'Kurucu',
  });
  assert.equal(org2ContactRes.status, 201);
  const org2ContactId = org2ContactRes.data.id;

  const org2JobRes = await org2Manager.post('/api/job-cards', {
    clientActionId: randomUUID(),
    type: 'SALES_MEETING',
    title: `Org2 İzolasyon Görüşmesi ${tag}`,
    customerId: org2CustId,
    contactId: org2ContactId,
    assignedTo: org2StaffUser.id,
    priority: 'normal',
    scheduledAt: iso(t0 - 90 * minMs),
    engagementKind: 'SALES_MEETING',
  });
  assert.equal(org2JobRes.status, 201);
  const org2JobId = org2JobRes.data.id;
  const org2JobDetail = (await org2Staff.get(`/api/job-cards/${org2JobId}`)).data;
  const org2Acc = await org2Staff.post(`/api/job-cards/${org2JobId}/accept`, {
    clientActionId: randomUUID(),
    expectedVersion: org2JobDetail.version,
  });
  assert.equal(org2Acc.status, 200);

  return {
    createdAt: new Date().toISOString(),
    org1: {
      organizationId: managerUser.organizationId,
      managerId: managerUser.id,
      staffId: staffUser.id,
      staff2Id: staff2User.id,
      customerId,
      contactId,
      productIds: products.slice(0, 2).map((p) => p.id),
      sourceGeneralTaskId: sourceJobId,
      jobA,
      jobB,
      jobC,
      jobD,
    },
    org2: {
      organizationId: org2ManagerUser.organizationId,
      managerId: org2ManagerUser.id,
      staffId: org2StaffUser.id,
      customerId: org2CustId,
      contactId: org2ContactId,
      jobId: org2JobId,
    },
  };
}

export class DbVerifier {
  constructor() {
    assert(process.env.DATABASE_URL, 'DATABASE_URL must be set for read-only DB checks');
    assert(acceptanceGuardPassed, 'DbVerifier requires guardAcceptanceTarget() to pass first');
    this.pool = new Pool({ connectionString: process.env.DATABASE_URL });
  }

  async query(sql, params = []) {
    const res = await this.pool.query(sql, params);
    return res.rows;
  }

  async close() {
    await this.pool.end();
  }
}

export async function restartFastifyWithFlag(enabledValue) {
  assert(enabledValue === 'true' || enabledValue === 'false', 'enabledValue must be true or false');
  await guardAcceptanceTarget();
  const identity = loadIdentity(ACCEPT_HOME);
  // The process to stop comes from the port and is verified as the
  // acceptance Fastify; server.pid is never trusted on its own.
  const oldPid = findOwnedListener(Number(identity.apiPort), {
    serverRoot: identity.serverRoot,
    serverEnvPath: identity.serverEnvPath,
  });
  {
    if (oldPid !== null) {
      try {
        process.kill(oldPid, 'SIGTERM');
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
          try {
            process.kill(oldPid, 0);
            await new Promise((r) => setTimeout(r, 150));
          } catch {
            break;
          }
        }
      } catch {
        // Already exited
      }
    }
  }

  const logFd = openSync(SERVER_LOG_PATH, 'a');
  const child = spawn(
    'node',
    [`--env-file=${SERVER_ENV_PATH}`, 'dist/index.js'],
    {
      cwd: SERVER_ROOT,
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        PAST_MEETING_RECOVERY_ENABLED: enabledValue,
      },
    },
  );
  closeSync(logFd);
  child.unref();
  writeFileSync(SERVER_PID_PATH, `${child.pid}\n`, 'utf8');

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.status === 200) {
        const body = await res.json();
        if (body.status === 'ok') return child.pid;
      }
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Fastify did not become healthy within 15s (PAST_MEETING_RECOVERY_ENABLED=${enabledValue})`);
}
