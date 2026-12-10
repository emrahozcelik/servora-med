import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { BASE, USERS, password } from '../../ui-010-auto-refresh/setup.mjs';

assert.equal(new URL(BASE).origin, 'http://127.0.0.1:5173');
assert.ok(process.env.OUT, 'Set OUT to the evidence directory');
const out = resolve(process.env.OUT);
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(resolve(process.cwd(), 'package.json'))('playwright');
const browser = await chromium.launch();
const viewport = { width: 1280, height: 900 };
const timezoneId = 'Europe/Istanbul';
const locale = 'tr-TR';
const evidence = { browser: browser.version(), viewport, timezoneId, locale, scenarios: {} };
const start = new Date(Date.now() + 48 * 3_600_000);
start.setUTCMinutes(0, 0, 0);
const starts = (hours) => new Date(start.getTime() + hours * 3_600_000).toISOString();
const localStart = (instant) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezoneId, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${value.year}-${value.month}-${value.day}T${value.hour}:${value.minute}`;
};

async function login(role, email) {
  const context = await browser.newContext({ viewport, timezoneId, locale, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  // Observe the real event stream without intercepting or emitting events.
  await page.addInitScript(() => {
    window.jobSignals = [];
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends NativeEventSource {
      constructor(...args) {
        super(...args);
        this.addEventListener('servora.change', (event) => {
          const data = JSON.parse(event.data);
          window.jobSignals.push(...data.resourceKeys);
        });
      }
    };
  });
  await page.goto(BASE);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password());
  const response = page.waitForResponse((r) => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
  await page.locator('input[name="password"]').press('Enter');
  const loginResponse = await response;
  assert.ok(loginResponse.ok());
  const loginBody = await loginResponse.json();
  const actor = loginBody.user ?? loginBody;
  assert.equal(actor.role, role);
  return { context, page, actor, errors };
}

async function call(page, method, path, payload) {
  const result = await page.evaluate(async ({ method, path, payload }) => {
    const response = await fetch(path, {
      method,
      ...(payload === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    });
    return { status: response.status, body: await response.json() };
  }, { method, path, payload });
  assert.ok(result.status >= 200 && result.status < 300,
    `${method} ${path.split('?')[0]} returned ${result.status} (${result.body?.code ?? 'unknown'})`);
  return result;
}

async function createTask(page, assignedTo, title) {
  return (await call(page, 'POST', '/api/job-cards', {
    clientActionId: randomUUID(),
    type: 'GENERAL_TASK',
    title,
    description: 'Sentetik UI-010 doğrulama kaydı',
    priority: 'normal',
    assignedTo,
    scheduledAt: starts(0),
  })).body;
}

async function openJob(page, id) {
  const stream = page.waitForResponse((r) => r.url().endsWith('/api/realtime/events') && r.ok());
  await page.goto(`${BASE}/jobs/${id}`);
  await page.locator('[data-job-detail="true"]').waitFor();
  await stream;
}

const detailPath = (id) => `/api/job-cards/${id}`;
const isDetail = (id) => (url) => url.pathname === detailPath(id);
const getSignals = (page, id, count) => page.waitForFunction(
  ({ id, count }) => window.jobSignals.filter((key) => key === `job-detail:${id}`).length >= count,
  { id, count },
);
const scheduleInput = (page) => page.locator('#job-scheduled-at');
async function openSchedule(page) {
  await page.locator('[data-job-schedule-summary]').getByRole('button', { name: 'Değiştir' }).click();
  await scheduleInput(page).waitFor();
  assert.ok(await scheduleInput(page).isEnabled());
}

async function capture(page, filename) {
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.screenshot({ path: resolve(out, filename), animations: 'disabled' });
}

async function accessLoss(staff, admin) {
  const { body: recipient } = await call(admin.page, 'POST', '/api/users', {
    name: 'Örnek Devir Personeli',
    email: `ui010-${randomUUID()}@example.invalid`,
    role: 'STAFF',
    temporaryPassword: `A!${randomUUID()}7z`,
    staffProfile: { title: null, phone: null, region: null, managerUserId: null },
  });
  const recipientId = recipient.user?.id ?? recipient.id;
  assert.ok(recipientId);
  const job = await createTask(admin.page, staff.actor.id, 'UI-010 erişim kaybı');
  await openJob(staff.page, job.id);
  await openJob(admin.page, job.id);
  await openSchedule(staff.page);
  const draft = localStart(starts(5));
  await scheduleInput(staff.page).fill(draft);
  assert.equal(await scheduleInput(staff.page).inputValue(), draft);
  await capture(staff.page, 'staff-plan-before-transfer.png');

  const staffWrites = [];
  staff.page.on('request', (request) => {
    if (new URL(request.url()).pathname === detailPath(job.id) && request.method() === 'PATCH') {
      staffWrites.push(request.method());
    }
  });
  const denied = staff.page.waitForResponse((response) =>
    isDetail(job.id)(new URL(response.url())) && response.request().method() === 'GET'
      && [403, 404].includes(response.status()));
  const changed = await call(admin.page, 'PATCH', detailPath(job.id), {
    expectedVersion: job.version, assignedTo: recipientId,
  });
  assert.equal(changed.body.assignedTo, recipientId);
  assert.equal(changed.body.version, job.version + 1);
  await getSignals(staff.page, job.id, 1);
  const response = await denied;
  const error = await response.json();
  await staff.page.getByText(error.error, { exact: true }).first().waitFor();
  await staff.page.locator('[data-job-detail="true"]').waitFor({ state: 'hidden' });
  assert.equal(await scheduleInput(staff.page).count(), 0);
  assert.equal(await staff.page.getByRole('button', { name: 'Tekrar dene', exact: true }).count(), 0);
  assert.deepEqual(staffWrites, []);
  await capture(staff.page, 'staff-plan-terminal-access-loss.png');
  return { transferStatus: changed.status, realtimeReadStatus: response.status(), code: error.code,
    terminal: true, editorRemoved: true, staffWrites: staffWrites.length };
}

async function scheduleRace(staff, admin) {
  const job = await createTask(admin.page, staff.actor.id, 'UI-010 plan okuma yarışı');
  await openJob(staff.page, job.id);
  await openJob(admin.page, job.id);
  const versions = [];
  let releaseFirst;
  const holdFirst = new Promise((resolve) => { releaseFirst = resolve; });
  let firstRead;
  const firstCaptured = new Promise((resolve) => { firstRead = resolve; });
  const holdTimeout = setTimeout(releaseFirst, 15_000);
  const intercept = async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    assert.ok(response.ok());
    versions.push((await response.json()).version);
    if (versions.length === 1) {
      firstRead();
      await holdFirst;
    }
    await route.fulfill({ response });
  };
  const match = isDetail(job.id);
  await staff.page.route(match, intercept);
  try {
    const first = await call(admin.page, 'PATCH', detailPath(job.id), {
      expectedVersion: job.version, scheduledAt: starts(1), title: 'İlk plan güncellemesi',
    });
    await getSignals(staff.page, job.id, 1);
    let readTimeout;
    try {
      await Promise.race([firstCaptured, new Promise((_, reject) => {
        readTimeout = setTimeout(() => reject(new Error('First canonical response was not intercepted')), 10_000);
      })]);
    } finally {
      clearTimeout(readTimeout);
    }
    assert.deepEqual(versions, [first.body.version]);
    await openSchedule(staff.page);
    const draft = localStart(starts(5));
    await scheduleInput(staff.page).fill(draft);
    const second = await call(admin.page, 'PATCH', detailPath(job.id), {
      expectedVersion: first.body.version, scheduledAt: starts(2), title: 'İkinci plan güncellemesi',
    });
    const last = await call(admin.page, 'PATCH', detailPath(job.id), {
      expectedVersion: second.body.version, scheduledAt: starts(3), title: 'En güncel plan',
    });
    await getSignals(staff.page, job.id, 3);
    releaseFirst();
    await staff.page.getByText(last.body.title, { exact: true }).first().waitFor();
    const conflict = staff.page.locator('[data-schedule-draft-refresh="conflict"]');
    await conflict.waitFor();
    assert.equal(await scheduleInput(staff.page).inputValue(), draft);
    assert.ok((await conflict.innerText()).includes(localStart(starts(0)).replace('T', ' ')));
    assert.ok((await conflict.innerText()).includes(localStart(starts(3)).replace('T', ' ')));
    assert.deepEqual(versions, [first.body.version, last.body.version]);
    await conflict.scrollIntoViewIfNeeded();
    await capture(staff.page, 'staff-plan-race-preserved-draft.png');

    await staff.page.locator('.job-schedule-edit').getByRole('button', { name: 'Vazgeç' }).click();
    await openSchedule(staff.page);
    const afterCancel = await call(admin.page, 'PATCH', detailPath(job.id), {
      expectedVersion: last.body.version, scheduledAt: starts(4),
    });
    await getSignals(staff.page, job.id, 4);
    await staff.page.waitForFunction((value) => document.querySelector('#job-scheduled-at')?.value === value,
      localStart(afterCancel.body.scheduledAt));
    assert.equal(await staff.page.locator('[data-schedule-draft-refresh="conflict"]').count(), 0);
    await capture(staff.page, 'staff-plan-untouched-followed-canonical.png');
    return { firstReadStartedBeforeEdit: true, invalidationsBeforeFirstRelease: 3,
      fetchedVersions: versions, preservedDraft: true, untouchedFieldAdopted: true };
  } finally {
    clearTimeout(holdTimeout);
    releaseFirst();
    await staff.page.unroute(match, intercept);
  }
}

try {
  const staff = await login('STAFF', USERS.staff);
  const admin = await login('ADMIN', USERS.admin);
  evidence.scenarios.accessLoss = await accessLoss(staff, admin);
  evidence.scenarios.scheduleRace = await scheduleRace(staff, admin);
  assert.deepEqual([...staff.errors, ...admin.errors], []);
  writeFileSync(resolve(out, 'observations.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify(evidence));
} finally {
  await browser.close();
}
