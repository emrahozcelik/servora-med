import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  RUN_SUFFIX,
  BASE_URL,
  DbVerifier,
  FLEET_EVIDENCE_DIR,
  WEB_ROOT,
  ensureAccounts,
  resolveGitSha,
} from './lib.mjs';
import {
  EVIDENCE_DIR_B,
  GEO_BASE_URL,
  GeoApiClient,
  reassignJobToStaff,
  recordAndSubmitPastMeeting,
  rescheduleJobByManager,
  setupFixturesB,
  startGeoFastify,
  stopGeoFastify,
} from './lib-b.mjs';

const playwrightMod = await import(
  pathToFileURL(resolve(WEB_ROOT, 'node_modules/playwright/index.mjs')).href
);
const { chromium } = playwrightMod;

const sourceSha = resolveGitSha();
mkdirSync(EVIDENCE_DIR_B, { recursive: true });
if (FLEET_EVIDENCE_DIR) mkdirSync(FLEET_EVIDENCE_DIR, { recursive: true });

function saveEvidenceFile(filename, content) {
  const target = resolve(EVIDENCE_DIR_B, filename);
  writeFileSync(target, content);
  if (FLEET_EVIDENCE_DIR) {
    copyFileSync(target, resolve(FLEET_EVIDENCE_DIR, filename));
  }
}

async function capturePng(page, filename, evidenceList) {
  const target = resolve(EVIDENCE_DIR_B, filename);
  await page.screenshot({ path: target, fullPage: true });
  if (FLEET_EVIDENCE_DIR) {
    copyFileSync(target, resolve(FLEET_EVIDENCE_DIR, filename));
  }
  evidenceList.push(filename);
}

function toIstanbulLocalMinute(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

function toIstanbulLocalMinuteCeil(isoString) {
  const ceiledMs = Math.ceil(Date.parse(isoString) / 60_000) * 60_000;
  return toIstanbulLocalMinute(ceiledMs);
}

const uiStorageStateCache = new Map();

async function openUiSession(browser, email, password, viewport, options = {}) {
  let storageState = uiStorageStateCache.get(email);
  if (!storageState) {
    const loginContext = await browser.newContext({
      viewport,
      locale: 'tr-TR',
      timezoneId: 'Europe/Istanbul',
    });
    const loginPage = await loginContext.newPage();
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await loginPage.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
        await loginPage.locator('#email').waitFor({ state: 'visible' });
        await loginPage.locator('#email').fill(email);
        await loginPage.locator('#password').fill(password);
        const [loginRes] = await Promise.all([
          loginPage.waitForResponse((r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST'),
          loginPage.getByRole('button', { name: 'Giriş yap', exact: true }).click(),
        ]);
        if (loginRes.status() === 429 && attempt < 2) {
          console.log(`[ui] Login rate-limited for ${email}; waiting 62s...`);
          await new Promise((r) => setTimeout(r, 62_000));
          continue;
        }
        assert.equal(loginRes.status(), 200, `UI login failed for ${email}: status=${loginRes.status()}`);
        await loginPage.waitForFunction(() => !window.location.pathname.startsWith('/login'), { timeout: 15_000 });
        break;
      }
      storageState = await loginContext.storageState();
      uiStorageStateCache.set(email, storageState);
    } finally {
      await loginContext.close();
    }
  }

  const context = await browser.newContext({
    viewport,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    storageState,
  });
  const page = await context.newPage();
  if (options.disableRealtimeSse) {
    await page.route('**/api/realtime/events', (route) => route.abort());
  }
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  return {
    context,
    page,
    pageErrors,
    consoleErrors,
    async goto(path, readySelector) {
      await page.goto(`${BASE_URL}${path}`, { waitUntil: 'domcontentloaded' });
      if (readySelector) {
        await page.locator(readySelector).first().waitFor({ state: 'visible', timeout: 15_000 });
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(150);
    },
    async close() {
      await context.close();
    },
  };
}

async function recordPastMeetingInUi(page, meetingLocal) {
  const trigger = page.locator('[data-past-meeting-record-trigger="true"]');
  await trigger.waitFor({ state: 'visible', timeout: 15_000 });
  await trigger.click();
  const drawer = page.locator('.past-meeting-record-drawer .form-drawer[role="dialog"]');
  await drawer.waitFor({ state: 'visible' });
  // A reopened drawer clears the previous draft in an effect right after the
  // first paint; type only after that reset so the value is not lost.
  await page.waitForFunction(() => document.querySelector('#past-meeting-at')?.value === '', null, { timeout: 5_000 });
  await drawer.locator('#past-meeting-at').fill(meetingLocal);
  await drawer.locator('button[type="submit"]').click();
  await drawer.waitFor({ state: 'hidden', timeout: 15_000 });
  await page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
}

async function saveMeetingResultInUi(page, { outcome = 'POSITIVE', contactId, summary }) {
  await page.locator('.meeting-details button.secondary-button').click();
  const drawer = page.locator('.meeting-result-drawer .form-drawer[role="dialog"]');
  await drawer.waitFor({ state: 'visible' });
  await drawer.locator('#meeting-outcome').selectOption(outcome);
  if (contactId) {
    await drawer.locator('#meeting-met-contact').selectOption(contactId);
  }
  await drawer.locator('#meeting-summary').fill(summary);
  await drawer.getByRole('button', { name: 'Görüşme sonucunu kaydet', exact: true }).click();
  await page.getByText('Görüşme sonucu kaydedildi.', { exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
  await drawer.waitFor({ state: 'hidden', timeout: 15_000 });
}

async function submitJobInUi(page, note, { expectPair = false, resubmit = false } = {}) {
  const btnName = resubmit ? 'Yeniden kontrole gönder' : 'Kontrole gönder';
  await page.getByRole('button', { name: btnName, exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ state: 'visible' });
  if (expectPair) {
    await dialog.locator('[data-sale-pair="submit"]').waitFor({ state: 'visible', timeout: 15_000 });
  }
  await dialog.locator('textarea').fill(note);
  await dialog.getByRole('button', { name: 'Kontrole gönder', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
  await page.locator('[data-job-detail-section="feedback"]').waitFor({ state: 'visible', timeout: 15_000 });
}

async function approveJobInUi(page, note, { expectPair = false, beforeConfirm } = {}) {
  await page.getByRole('button', { name: 'Kontrolü tamamla ve işi kapat', exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor({ state: 'visible' });
  if (expectPair) {
    await dialog.locator('[data-sale-pair="approve"]').waitFor({ state: 'visible', timeout: 15_000 });
  }
  if (beforeConfirm) {
    await beforeConfirm(dialog);
  }
  // The sale approval dialog also has the delivery note textarea (id …-note).
  await dialog.locator('textarea:not([id$="-note"])').first().fill(note);
  const submitBtn = dialog.locator('button[type="submit"]');
  const submitLabel = (await submitBtn.textContent()).trim();
  assert(
    submitLabel.startsWith('İşi onayla') || submitLabel === 'İşi tamamla',
    `Unexpected approve confirm label: "${submitLabel}"`,
  );
  await submitBtn.click();
  await dialog.waitFor({ state: 'hidden', timeout: 15_000 });
  await page.locator('[data-job-workflow-panel="terminal-completed"]').waitFor({ state: 'visible', timeout: 15_000 });
}


// Follow-up to Run B after the independent review (2026-12-11):
//  ACCESS-403: a version-matched POST from a non-assignee STAFF and from a
//  MANAGER must get the contract's 403 FORBIDDEN (PM contract rule 3 note),
//  with no record written. S8-STAFF: recapture /staff after it has rendered.
let db = null;
let browser = null;
const OUT = resolve(EVIDENCE_DIR_B, '..', `run-b-followup${RUN_SUFFIX}`);
mkdirSync(OUT, { recursive: true });
const out = [];
const { accounts, sessions } = await ensureAccounts();
db = new DbVerifier();
try {
  const fixtures = JSON.parse((await import('node:fs')).readFileSync(resolve(EVIDENCE_DIR_B, 'fixtures.json'), 'utf8'));
  const jobId = fixtures.org1.jobIds.jobAccess;
  const managerApi = sessions.manager.client;
  const staffApi = sessions.staff.client;
  const current = (await managerApi.get(`/api/job-cards/${jobId}`)).data;
  const meetingAt = new Date(Date.now() - 5 * 60_000).toISOString();
  const staffPost = await staffApi.post(`/api/job-cards/${jobId}/record-past-meeting`, {
    clientActionId: randomUUID(), expectedVersion: current.version, meetingAt,
  });
  const after1 = (await managerApi.get(`/api/job-cards/${jobId}`)).data;
  const managerPost = await managerApi.post(`/api/job-cards/${jobId}/record-past-meeting`, {
    clientActionId: randomUUID(), expectedVersion: after1.version, meetingAt,
  });
  const row = (await db.query(
    `SELECT assigned_to, status, version, retrospective_recorded_at, started_at FROM job_cards WHERE id = $1`, [jobId]))[0];
  const acts = (await db.query(
    `SELECT count(*)::int AS n FROM job_card_activity_logs WHERE job_card_id = $1 AND event_type = 'JOB_PAST_MEETING_RECORDED'`, [jobId]))[0].n;
  const ok = staffPost.status === 403 && staffPost.data?.code === 'FORBIDDEN'
    && managerPost.status === 403 && managerPost.data?.code === 'FORBIDDEN'
    && row.retrospective_recorded_at === null && acts === 0 && row.version === current.version;
  out.push({
    id: 'ACCESS_403', status: ok ? 'PASS' : 'FAIL', sourceSha,
    method: 'Real Fastify API + DB (no mocks)',
    expected: 'Version-matched POST by the former assignee (STAFF) and by a MANAGER -> 403 FORBIDDEN; no record, no activity, version unchanged.',
    actual: `staff POST=${staffPost.status} ${staffPost.data?.code}; manager POST=${managerPost.status} ${managerPost.data?.code}; version ${current.version}->${row.version}`,
    dbChecks: [{ purpose: 'jobAccess unchanged', result: { ...row, pastMeetingRecordedActivities: acts } }],
    evidence: [],
  });
} catch (e) {
  out.push({ id: 'ACCESS_403', status: 'FAIL', actual: String(e?.stack ?? e).slice(0, 600) });
}
browser = await chromium.launch({ headless: true });
for (const [label, email, password, ready] of [
  ['staff', accounts.STAFF_EMAIL, accounts.STAFF_PASSWORD, 'main.own-staff-profile'],
  ['manager', accounts.MANAGER_EMAIL, accounts.MANAGER_PASSWORD, 'main.workspace:not([aria-busy="true"]) h1'],
]) {
  const ui = await openUiSession(browser, email, password, { width: 1440, height: 900 });
  try {
    await ui.goto('/staff', ready);
    await ui.page.waitForFunction(() => !document.querySelector('[aria-busy="true"]') && !document.body.innerText.includes('yükleniyor'), null, { timeout: 15_000 });
    const file = `s8-staff-${label}-1440.png`;
    await ui.page.screenshot({ path: resolve(OUT, file), fullPage: true });
    const errs = ui.pageErrors.length + ui.consoleErrors.length;
    out.push({ id: `S8_STAFF_${label.toUpperCase()}`, status: errs === 0 ? 'PASS' : 'FAIL', sourceSha,
      method: 'Playwright on real web + Fastify',
      expected: '/staff renders fully (no busy/loading state) with zero page/console errors.',
      actual: `rendered; pageErrors=${ui.pageErrors.length}, consoleErrors=${ui.consoleErrors.length}`, evidence: [file] });
  } catch (e) {
    out.push({ id: `S8_STAFF_${label.toUpperCase()}`, status: 'FAIL', actual: String(e?.message ?? e).slice(0, 600) });
  } finally { await ui.close(); }
}
await browser.close();
await db.close();
writeFileSync(resolve(OUT, 'results.json'), JSON.stringify(out, null, 2) + '\n');
for (const r of out) console.log(r.id, r.status, '|', r.actual);
if (!out.every((r) => r.status === 'PASS')) process.exitCode = 1;
